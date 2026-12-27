# Planejamento de Safra e Produtividade

Planejamento por talhão: área, produtividade esperada e custo planejado por hectare, contra o que realmente foi gasto e colhido. Mostra o resultado estimado, avisa quando o custo passa do planejado e compara a produtividade entre safras. Funciona sem internet e sincroniza entre aparelhos.

![Safra](prints/1-safra.jpg)

## O que faz
- **Talhões por safra** (julho a junho, no formato 2026/27) com cultura, área em hectares, data de plantio, **produtividade esperada** (sc/ha), **preço esperado** (R$/sc) e **custo planejado** (R$/ha).
- **Lançamento de custos** por categoria (sementes, fertilizantes, defensivos, combustível, mão de obra, serviços e máquinas, arrendamento, outros).
- **Lançamento de colheita** em sacas, quantas vezes for preciso (cada carga ou dia).
- **Planejado × realizado:** custo gasto contra o planejado, custo por hectare, custo por saca e **ponto de equilíbrio** em sc/ha.
- **Produtividade:** sc/ha colhida, quanto isso é da esperada e média da safra.
- **Resultado estimado** = sacas colhidas × preço esperado − custo realizado.
- **Encerrar colheita** do talhão, e reabrir se precisar.
- **Alertas:** custo acima do planejado, custo com 90% do planejado ou mais, produtividade abaixo de 90% do esperado e resultado estimado negativo (nos talhões já colhidos, por 180 dias após a última colheita).
- **Comparação entre safras:** produtividade por cultura em cada safra.
- **Perfis:** `dono` e `gerente` fazem tudo e veem valores. `campo` só **lança colheita (sacas)** e vê a produção. Não vê custos, não planeja, não edita e não exclui.
- **Planilhas CSV** dos talhões da safra e de todos os lançamentos.
- **Offline primeiro**, com sincronização por Supabase (opcional).

## Como o resultado é calculado
O custo realizado, a produtividade, o resultado e o percentual do planejado **não ficam gravados no talhão**: são calculados a partir dos lançamentos. Por isso corrigir ou excluir um lançamento errado refaz tudo, e dois aparelhos nunca brigam por um total.

## Usar só neste aparelho
Abra `index.html` por um servidor estático (por exemplo `python3 -m http.server`) ou publique no GitHub Pages. Sem configurar a nuvem, o app roda no modo local e guarda os dados no navegador. Em **Ajustes > Carregar exemplos** você vê o app preenchido.

## Ligar a nuvem (Supabase)
1. Crie um projeto gratuito em supabase.com.
2. Em **SQL Editor**, cole `supabase/schema.sql` e execute.
3. Em **Authentication > Providers > Email**, desligue o cadastro aberto se quiser que só o dono convide pessoas.
4. Em **Project Settings > API**, copie a *Project URL* e a chave *anon* para `js/config.js`:
   ```js
   window.AGRO_CONFIG = { url: "https://SEU-PROJETO.supabase.co", anon: "SUA_CHAVE_ANON" };
   ```
5. No app, **Primeira vez? Criar conta**. A primeira conta vira **dono**.
6. Para convidar alguém, crie o usuário em **Authentication > Users** com este *user metadata*:
   ```json
   { "propriedade_id": "ID-DA-PROPRIEDADE", "role": "campo", "nome": "Marcos" }
   ```
   O convidado nunca vira dono. O ID da propriedade está na tabela `propriedades`.

A chave `anon` pode ficar no código. A proteção está nas regras de linha (RLS) do `schema.sql`: cada propriedade só vê os próprios dados, e o perfil campo não consegue criar talhão, lançar custo nem gravar valores.

## Sincronização
Cada registro tem um `id` único. Alterações vão para uma fila e são enviadas em lotes, depois o app baixa o que mudou. Se duas pessoas editarem o mesmo registro, vale a última edição que chegar ao servidor. Exclusões são lógicas (`deleted = true`).

## Testes
`tests/test_safra.py` roda 47 verificações no Chromium (Playwright): validação de safra, área e datas, custo contra planejado, colheita antes do plantio, produtividade, resultado estimado, ponto de equilíbrio, encerrar e reabrir, alertas, comparação entre safras, números digitados com ponto de milhar (90.000), CSV, XSS, login, perfis, offline, sessão expirada e bloqueio de custo para o perfil campo no servidor. A parte de nuvem usa `tests/mock_supabase.py`, que imita o Supabase com as mesmas regras.

```
pip install playwright && playwright install chromium
python3 tests/test_safra.py
```

O `schema.sql` e as regras por perfil também foram testados em um Postgres 16 local.

## Limites (leia antes de usar)
- **Não foi testado em um Supabase de verdade.** Os testes usaram servidor simulado e Postgres local. Na primeira configuração, confira login, um lançamento e a sincronização com dois aparelhos.
- **A receita é estimada.** Usa o preço esperado que você informa, não o preço real de venda, o frete nem o desconto de umidade e impureza.
- **A produção é em sacas.** Use sempre a mesma unidade na produtividade esperada e na colheita. Para cana ou café, por exemplo, informe tudo na unidade que você usa.
- **Só entra o custo lançado.** Depreciação, juros e custos da propriedade que não foram rateados entre os talhões não aparecem.
- O perfil campo não vê custos na tela, mas o servidor ainda entregaria os valores a quem pedisse direto na API. Esconder de verdade exige separar os valores em outra tabela.
- Última edição vence em conflito de edição; não há fusão campo a campo.
- Não é recomendação agronômica nem de comercialização: as metas são as que você digita.

## Estrutura
```
index.html  css/  js/ (config.js, data.js, app.js)  sw.js  manifest.webmanifest  icons/
supabase/schema.sql   tests/   prints/
```
