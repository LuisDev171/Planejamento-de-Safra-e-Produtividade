-- Planejamento de Safra e Produtividade | esquema do banco (Supabase / Postgres)
-- Como usar: Supabase > SQL Editor > cole tudo > Run.
-- Cada propriedade é isolada: ninguém enxerga dados de outra propriedade (RLS).

create table if not exists public.propriedades (
  id uuid primary key default gen_random_uuid(),
  nome text not null default 'Minha propriedade',
  criado_em timestamptz not null default now()
);

create table if not exists public.perfis (
  id uuid primary key references auth.users(id) on delete cascade,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  nome text not null default '',
  role text not null default 'dono' check (role in ('dono','gerente','campo')),
  criado_em timestamptz not null default now()
);

create table if not exists public.talhoes (
  id uuid primary key,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  nome text not null,
  cultura text not null default 'Outra',
  safra text not null check (safra ~ '^[0-9]{4}/[0-9]{2}$'),
  area_ha numeric(12,2) not null check (area_ha > 0),
  plantio date,
  prod_esperada numeric(12,2) not null default 0 check (prod_esperada >= 0),
  preco_esperado numeric(12,2) not null default 0 check (preco_esperado >= 0),
  custo_planejado_ha numeric(14,2) not null default 0 check (custo_planejado_ha >= 0),
  status text not null default 'ativo' check (status in ('ativo','colhido')),
  obs text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Custo realizado, produtividade, resultado e orçamento NÃO são gravados: o app calcula a partir destes lançamentos.
create table if not exists public.apontamentos (
  id uuid primary key,
  propriedade_id uuid not null references public.propriedades(id) on delete cascade,
  talhao_id uuid not null,
  tipo text not null check (tipo in ('custo','colheita')),
  data date not null,
  categoria text not null default '',
  descricao text not null default '',
  valor numeric(14,2) not null default 0 check (valor >= 0),
  sacas numeric(14,2) not null default 0 check (sacas >= 0),
  obs text not null default '',
  deleted boolean not null default false,
  updated_at timestamptz not null default now()
);

create index if not exists talhoes_sync on public.talhoes (propriedade_id, updated_at);
create index if not exists apontamentos_sync on public.apontamentos (propriedade_id, updated_at);
create index if not exists apontamentos_talhao on public.apontamentos (talhao_id, data);

-- Funções auxiliares (security definer evita recursão nas políticas)
create or replace function public.minha_propriedade() returns uuid
language sql stable security definer set search_path = public as
$$ select propriedade_id from public.perfis where id = auth.uid() $$;

create or replace function public.meu_role() returns text
language sql stable security definer set search_path = public as
$$ select role from public.perfis where id = auth.uid() $$;

-- updated_at sempre vem do servidor (resolve relógio errado no celular)
create or replace function public.carimbo() returns trigger language plpgsql as
$$ begin new.updated_at = now(); return new; end $$;

drop trigger if exists talhoes_carimbo on public.talhoes;
create trigger talhoes_carimbo before insert or update on public.talhoes for each row execute function public.carimbo();
drop trigger if exists apontamentos_carimbo on public.apontamentos;
create trigger apontamentos_carimbo before insert or update on public.apontamentos for each row execute function public.carimbo();

-- Novo usuário: cria a propriedade dele (dono) ou entra numa existente se foi convidado.
-- Convite: ao criar o usuário no painel, preencha "User Metadata" com
--   {"propriedade_id":"<uuid>","role":"campo","nome":"João"}
create or replace function public.novo_usuario() returns trigger
language plpgsql security definer set search_path = public as
$$
declare pid uuid; r text; n text;
begin
  n := coalesce(new.raw_user_meta_data->>'nome', split_part(new.email,'@',1));
  if (new.raw_user_meta_data->>'propriedade_id') is not null then
    pid := (new.raw_user_meta_data->>'propriedade_id')::uuid;
    r := coalesce(new.raw_user_meta_data->>'role','campo');
    if r not in ('gerente','campo') then r := 'campo'; end if;   -- convite nunca cria dono
    if not exists (select 1 from public.propriedades where id = pid) then
      raise exception 'propriedade do convite não existe';
    end if;
  else
    insert into public.propriedades (nome) values ('Propriedade de ' || n) returning id into pid;
    r := 'dono';
  end if;
  insert into public.perfis (id, propriedade_id, nome, role) values (new.id, pid, n, r);
  return new;
end $$;

drop trigger if exists ao_criar_usuario on auth.users;
create trigger ao_criar_usuario after insert on auth.users for each row execute function public.novo_usuario();

-- RLS
alter table public.propriedades enable row level security;
alter table public.perfis enable row level security;
alter table public.talhoes enable row level security;
alter table public.apontamentos enable row level security;

drop policy if exists prop_ler on public.propriedades;
create policy prop_ler on public.propriedades for select using (id = public.minha_propriedade());
drop policy if exists prop_editar on public.propriedades;
create policy prop_editar on public.propriedades for update using (id = public.minha_propriedade() and public.meu_role() = 'dono');

drop policy if exists perfis_ler on public.perfis;
create policy perfis_ler on public.perfis for select using (propriedade_id = public.minha_propriedade());

drop policy if exists tl_ler on public.talhoes;
create policy tl_ler on public.talhoes for select using (propriedade_id = public.minha_propriedade());
-- Só dono e gerente planejam e editam talhões.
drop policy if exists tl_inserir on public.talhoes;
create policy tl_inserir on public.talhoes for insert with check (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'));
drop policy if exists tl_editar on public.talhoes;
create policy tl_editar on public.talhoes for update using (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'))
  with check (propriedade_id = public.minha_propriedade());

drop policy if exists ap_ler on public.apontamentos;
create policy ap_ler on public.apontamentos for select using (propriedade_id = public.minha_propriedade());
-- O perfil campo registra colheita (sacas), mas não custos nem valores.
drop policy if exists ap_inserir on public.apontamentos;
create policy ap_inserir on public.apontamentos for insert with check (
  propriedade_id = public.minha_propriedade()
  and (public.meu_role() in ('dono','gerente') or (public.meu_role() = 'campo' and tipo = 'colheita' and valor = 0)));
drop policy if exists ap_editar on public.apontamentos;
create policy ap_editar on public.apontamentos for update using (propriedade_id = public.minha_propriedade() and public.meu_role() in ('dono','gerente'))
  with check (propriedade_id = public.minha_propriedade());

-- Nunca apagamos de verdade: a exclusão é "deleted = true", para sincronizar com os aparelhos.
-- Sem política de DELETE = ninguém consegue apagar linhas pela API.
