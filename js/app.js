(function () {
  var $ = function (s, r) { return (r || document).querySelector(s); }, $$ = function (s, r) { return Array.prototype.slice.call((r || document).querySelectorAll(s)); };
  var esc = Safra.esc, rs = Safra.rs, fmt = Safra.fmt, pct = Safra.pct, app = $("#app");
  var S = { tab: "safra", safra: Safra.safraDe(Safra.hoje()), tid: null, form: null, lan: null, toastT: null, syncT: null, auth: "entrar" };

  function toast(m) { var t = $("#toast"); t.textContent = m; t.hidden = false; clearTimeout(S.toastT); S.toastT = setTimeout(function () { t.hidden = true; }, 3500); }
  function marca(tab) { $$("#abas button").forEach(function (b) { if (b.dataset.tab === tab) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); }
  function ir(tab) { S.tab = tab; S.tid = S.form = null; if (tab !== "lancar") S.lan = null; marca(tab); pinta(); window.scrollTo(0, 0); }
  function precisaLogin() { return Safra.nuvemConfigurada() && !Safra.logado() && Safra.modo() !== "local"; }

  function pinta() {
    $("#negocio").textContent = Safra.D().cfg.nome || (Safra.logado() ? "" : "Neste aparelho");
    var n = Safra.alertas().length, b = $("#abas [data-tab=alertas]"); b.textContent = n ? "Alertas (" + n + ")" : "Alertas";
    chip();
    if (precisaLogin()) return telaLogin();
    if (S.form) return formTal();
    if (S.tid) return telaTal(Safra.talhao(S.tid));
    ({ safra: telaSafra, lancar: telaLancar, alertas: telaAlertas, ajustes: telaAjustes })[S.tab]();
  }
  function chip() {
    var b = $("#sync"), e = Safra.estado;
    if (!Safra.logado()) { b.hidden = true; return; }
    var n = Safra.pendentes(), txt = e.sync === "sincronizando" ? "Sincronizando" : e.sync === "offline" ? "Sem internet" + (n ? " · " + n + " a enviar" : "") : e.sync === "erro" ? "Erro ao sincronizar" : n ? n + " a enviar" : "Sincronizado";
    b.hidden = false; b.className = "sync " + (e.sync || (n ? "offline" : "ok")); b.textContent = txt; b.title = e.msg || "";
  }
  Safra.onEstado = function () { chip(); if (!precisaLogin() && !S.form && !$("#app input:focus,#app select:focus,#app textarea:focus")) pinta(); };
  function agendaSync() { clearTimeout(S.syncT); if (Safra.logado()) S.syncT = setTimeout(function () { Safra.sincronizar(); }, 600); }

  /* ---------- login ---------- */
  function telaLogin() {
    var cria = S.auth === "criar";
    app.innerHTML = '<section class="bloco login"><h1>' + (cria ? "Criar conta da fazenda" : "Entrar") + '</h1><p class="sub">' + (cria ? "A primeira conta vira Dono e cria a propriedade. Gerentes e equipe de campo são convidados depois." : "Use o e-mail e a senha que o dono cadastrou para você.") + '</p><p class="erro" id="erro" role="alert"></p>' +
      (cria ? '<label>Seu nome<input id="l-nome" autocomplete="name"></label>' : "") +
      '<label>E-mail<input id="l-email" type="email" autocomplete="username" inputmode="email"></label><label>Senha<input id="l-senha" type="password" autocomplete="' + (cria ? "new-password" : "current-password") + '"></label>' +
      '<button type="button" class="btn primary block" data-entrar>' + (cria ? "Criar conta" : "Entrar") + '</button><button type="button" class="btn leve block" data-troca>' + (cria ? "Já tenho conta" : "Primeira vez? Criar conta") + '</button><button type="button" class="btn leve block" data-local>Usar só neste aparelho</button><p class="dica">No modo "só neste aparelho" os dados não vão para a nuvem e não aparecem em outros celulares.</p></section>';
  }
  function fazLogin() {
    var em = $("#l-email").value.trim(), se = $("#l-senha").value, er = $("#erro"); er.textContent = "";
    if (!/^\S+@\S+\.\S+$/.test(em)) { er.textContent = "Digite um e-mail válido."; return; } if (se.length < 6) { er.textContent = "A senha precisa de pelo menos 6 caracteres."; return; }
    var b = $("[data-entrar]"); b.disabled = true; b.textContent = "Aguarde...";
    var p = S.auth === "criar" ? Safra.criarConta(em, se, ($("#l-nome") || {}).value) : Safra.entrar(em, se);
    p.then(function () { S.tab = "safra"; marca("safra"); pinta(); toast("Pronto, você está dentro."); }).catch(function (e) { er.textContent = e.message === "Invalid login credentials" ? "E-mail ou senha incorretos." : e.message; b.disabled = false; b.textContent = S.auth === "criar" ? "Criar conta" : "Entrar"; });
  }

  /* ---------- safra ---------- */
  function card(t, v, cls) { return '<div class="num ' + (cls || "") + '"><b>' + v + '</b><span>' + t + '</span></div>'; }
  function itemTal(t) {
    var p = Safra.pos(t.id), g = Safra.pode("editar"), dir = "";
    if (p.sacas > 0) dir = '<b>' + fmt(p.prod, 1) + ' sc/ha</b><small>' + (p.atingido != null ? pct(p.atingido) + " do esperado" : fmt(p.sacas, 0) + " sc") + '</small>';
    else if (g && p.plan > 0) dir = '<b class="' + (p.pctOrc > 1 ? "negv" : "") + '">' + pct(p.pctOrc) + '</b><small>do custo planejado</small>';
    else if (g) dir = '<b>' + rs(p.custo) + '</b><small>de custo</small>';
    return '<div class="row"><button type="button" class="item" data-tal="' + t.id + '"><span class="tx"><b>' + esc(t.nome) + '</b><small>' + esc(t.cultura) + " · " + fmt(t.area_ha, 1) + ' ha</small><span class="tag ' + (t.status === "colhido" ? "ok" : "amb") + '">' + (t.status === "colhido" ? "Colhido" : "Em andamento") + '</span></span><span class="tx" style="flex:none;text-align:right">' + dir + '</span></button></div>';
  }
  function telaSafra() {
    var g = Safra.pode("editar"), sf = Safra.safras(), r = Safra.resumo(S.safra), L = Safra.talhoes({ safra: S.safra }), H = Safra.historico();
    app.innerHTML = '<div class="topo2"><h1>Safra</h1>' + (g ? '<button type="button" class="btn primary" data-novotal>Novo talhão</button>' : "") + '</div>' +
      '<label>Safra (julho a junho)<select id="fsafra">' + sf.map(function (s) { return '<option' + (s === S.safra ? " selected" : "") + '>' + s + '</option>'; }).join("") + '</select></label>' +
      '<section class="cards">' + card("área plantada", fmt(r.area, 1) + " ha") + (g ? card("custo realizado", rs(r.custo), r.plan > 0 && r.custo > r.plan ? "bad" : "") : card("sacas colhidas", fmt(r.sacas, 0))) +
      card("produtividade média", r.prodMedia != null ? fmt(r.prodMedia, 1) + " sc/ha" : "—") + '</section>' +
      (g && r.plan > 0 ? '<p class="dica" style="margin:-4px 0 12px">Planejado para a safra: ' + rs(r.plan) + ' · já gasto ' + pct(r.custo / r.plan) + (r.resultado != null ? " · resultado estimado dos talhões já colhidos: <b>" + rs(r.resultado) + "</b>" : "") + '</p>' : "") +
      (L.length ? L.map(itemTal).join("") : '<div class="vazio"><b>' + (g ? "Planeje a safra " + S.safra : "Nenhum talhão nesta safra") + '</b><p>' + (g ? "Cadastre cada talhão com a área, a produtividade esperada e o custo planejado por hectare. Depois é só lançar custos e colheitas." : "Peça ao dono ou gerente para cadastrar os talhões.") + '</p>' + (g ? '<div class="bt" style="justify-content:center"><button type="button" class="btn primary" data-novotal>Novo talhão</button>' + (Safra.logado() ? "" : '<button type="button" class="btn" data-demo>Ver com exemplos</button>') + '</div>' : "") + '</div>') +
      (H.length ? '<h2 class="sec" style="margin-top:18px">Produtividade por cultura (sc/ha)</h2><section class="bloco"><table class="tbl">' + H.map(function (h) { return '<tr><th colspan="2" style="text-align:left">' + esc(h.cultura) + '</th></tr>' + h.safras.map(function (s) { return '<tr><td>' + s.safra + '</td><td><b>' + fmt(s.prod, 1) + '</b> sc/ha · ' + fmt(s.area, 0) + ' ha</td></tr>'; }).join(""); }).join("") + '</table></section>' : "");
  }
  function telaTal(t) {
    if (!t || t.deleted) { S.tid = null; return pinta(); }
    var p = Safra.pos(t.id), g = Safra.pode("editar"), A = Safra.aps(t.id).filter(function (a) { return g || a.tipo === "colheita"; }).reverse(), ativo = t.status === "ativo";
    var cats = Object.keys(p.porCat).sort(function (a, b) { return p.porCat[b] - p.porCat[a]; }), mx = cats.length ? p.porCat[cats[0]] : 1;
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-voltar>← Voltar</button></div><section class="bloco cab"><div class="topo2"><h1>' + esc(t.nome) + '</h1><span class="tag ' + (ativo ? "amb" : "ok") + '">' + (ativo ? "Em andamento" : "Colhido") + '</span></div><p>' + esc(t.cultura) + " · safra " + t.safra + " · " + fmt(t.area_ha, 1) + ' ha' + (t.plantio ? " · plantio " + Safra.dataBr(t.plantio) : "") + '</p>' + (t.obs ? '<p>' + esc(t.obs) + '</p>' : "") + '</section>' +
      '<section class="cards">' + card("esperado", fmt(t.prod_esperada, 1) + " sc/ha") + card("colhido", p.prod != null ? fmt(p.prod, 1) + " sc/ha" : "—", p.atingido != null && p.atingido < Safra.AV_PROD ? "bad" : p.prod != null ? "ok" : "") + card("sacas colhidas", fmt(p.sacas, 0) + " de " + fmt(p.esperadoSacas, 0)) + '</section>' +
      (p.atingido != null ? '<p class="dica" style="margin:-4px 0 12px">Atingiu <b>' + pct(p.atingido) + '</b> da produtividade esperada.</p>' : "") +
      (g ? '<section class="bloco"><h2>Planejado × realizado</h2><div class="lin" style="border:0;padding-top:0"><span>Custo planejado</span><b>' + rs(p.plan) + '</b></div><div class="lin"><span>Custo realizado</span><b class="' + (p.plan > 0 && p.custo > p.plan ? "negv" : "") + '">' + rs(p.custo) + '</b></div>' + (p.plan > 0 ? '<div class="barra' + (p.custo > p.plan ? " r" : "") + '" style="margin-top:8px"><i style="width:' + Math.min(100, Math.round(p.custo / p.plan * 100)) + '%"></i></div><p class="dica">' + pct(p.pctOrc) + ' do planejado' + (p.custo > p.plan ? ", acima em " + rs(p.custo - p.plan) : "") + '</p>' : '<p class="dica">Sem custo planejado informado.</p>') +
        '<div class="lin"><span>Custo por hectare</span><b>' + rs(p.custoHa) + '</b></div>' + (p.equilibrio != null ? '<div class="lin"><span>Ponto de equilíbrio</span><b>' + fmt(p.equilibrio, 1) + ' sc/ha</b></div>' : "") + (p.custoSaca != null ? '<div class="lin"><span>Custo por saca</span><b>' + rs(p.custoSaca) + '</b></div>' : "") + '</section>' +
        (p.receita != null ? '<section class="bloco"><h2>Resultado estimado</h2><div class="lin" style="border:0;padding-top:0"><span>Receita (' + fmt(p.sacas, 0) + ' sc × ' + rs(t.preco_esperado) + ')</span><b>' + rs(p.receita) + '</b></div><div class="lin"><span>Custo realizado</span><b>' + rs(p.custo) + '</b></div><div class="lin"><span>Resultado</span><b class="' + (p.resultado < 0 ? "negv" : "pos") + '">' + rs(p.resultado) + '</b></div><p class="dica">Usa o preço esperado que você informou, não o preço real de venda.</p></section>' : "") +
        (cats.length ? '<section class="bloco"><h2>Custo por categoria</h2>' + cats.map(function (c) { return '<div class="cl"><div class="lin2"><span>' + esc(c) + '</span><b>' + rs(p.porCat[c]) + '</b></div><div class="barra r"><i style="width:' + Math.round(p.porCat[c] / mx * 100) + '%"></i></div></div>'; }).join("") + '</section>' : "") : "") +
      '<div class="acoes">' + (ativo && g ? '<button type="button" class="btn primary" data-lan="custo">Lançar custo</button>' : "") + (ativo ? '<button type="button" class="btn ' + (g ? "" : "primary") + '" data-lan="colheita">Lançar colheita</button>' : "") + (g ? '<button type="button" class="btn" data-status="' + (ativo ? "colhido" : "ativo") + '">' + (ativo ? "Encerrar colheita" : "Reabrir talhão") + '</button>' : "") + '</div>' +
      '<h2 class="sec" style="margin-top:18px">Lançamentos</h2>' + (A.length ? A.slice(0, 80).map(function (a) { return '<div class="row"><div class="item" style="cursor:default"><span class="tx"><b>' + (a.tipo === "colheita" ? "Colheita · " + fmt(a.sacas, 1) + " sc" : esc(a.categoria) + (a.descricao ? " · " + esc(a.descricao) : "")) + '</b><small>' + Safra.curta(a.data) + (a.tipo === "custo" ? " · " + rs(a.valor) : "") + (a.obs ? " · " + esc(a.obs) : "") + '</small></span>' + (g ? '<button type="button" class="mini" data-delap="' + a.id + '" aria-label="Excluir este lançamento">Excluir</button>' : "") + '</div></div>'; }).join("") : '<div class="vazio"><p>Nenhum lançamento ainda.</p></div>') +
      (g ? '<div class="acoes" style="margin-top:14px"><button type="button" class="btn leve" data-editartal>Editar talhão</button><button type="button" class="btn leve perigo" data-deltal>Excluir talhão</button></div>' : "");
  }
  function formTal() {
    var f = S.form, t = f.id ? Safra.talhao(f.id) : null, v = function (k, d) { return esc(t ? (t[k] == null ? "" : String(t[k]).replace(".", ",")) : (d || "")); };
    app.innerHTML = '<div class="bar"><button type="button" class="btn" data-cancelar>← Voltar</button></div><section class="bloco"><h1 style="margin-bottom:12px">' + (t ? "Editar talhão" : "Novo talhão") + '</h1><p class="erro" id="erro" role="alert"></p>' +
      '<label>Nome<input id="t-nome" maxlength="40" value="' + esc(t ? t.nome : "") + '" placeholder="Talhão Norte"></label>' +
      '<div class="dupla"><label>Cultura<select id="t-cult">' + Safra.CULTURAS.map(function (c) { return '<option' + ((t ? t.cultura : "Soja") === c ? " selected" : "") + '>' + c + '</option>'; }).join("") + '</select></label><label>Safra<input id="t-safra" maxlength="7" value="' + esc(t ? t.safra : S.safra) + '" placeholder="2026/27"></label></div>' +
      '<div class="dupla"><label>Área (ha)<input id="t-area" inputmode="decimal" value="' + v("area_ha") + '"></label><label>Plantio<input id="t-plantio" type="date" value="' + esc(t && t.plantio ? t.plantio : "") + '"></label></div>' +
      '<div class="dupla"><label>Produtividade esperada (sc/ha)<input id="t-prod" inputmode="decimal" value="' + v("prod_esperada") + '"></label><label>Preço esperado (R$/sc)<input id="t-preco" inputmode="decimal" value="' + v("preco_esperado") + '"></label></div>' +
      '<label>Custo planejado (R$ por ha)<input id="t-custo" inputmode="decimal" value="' + v("custo_planejado_ha") + '"></label>' +
      '<label>Observação<textarea id="t-obs" rows="2" maxlength="200">' + esc(t ? t.obs : "") + '</textarea></label><button type="button" class="btn primary block" data-salvartal>Salvar talhão</button></section>';
  }

  /* ---------- lançar ---------- */
  function telaLancar() {
    var ativos = Safra.talhoes({ status: "ativo" }), g = Safra.pode("custo"), r = S.lan || {};
    if (!ativos.length) { app.innerHTML = '<div class="topo2"><h1>Lançar</h1></div><div class="vazio"><b>Nenhum talhão em andamento</b><p>' + (Safra.pode("editar") ? "Cadastre um talhão na aba Safra." : "Peça ao dono ou gerente para cadastrar os talhões.") + '</p></div>'; return; }
    var tid = r.talhao && ativos.some(function (x) { return x.id === r.talhao; }) ? r.talhao : ativos[0].id, tipo = r.tipo || (g ? "custo" : "colheita"); if (tipo === "custo" && !g) tipo = "colheita";
    var v = function (k, d) { return esc(r[k] == null ? (d || "") : r[k]); };
    app.innerHTML = '<div class="topo2"><h1>Lançar</h1></div><section class="bloco"><p class="erro" id="erro" role="alert"></p>' +
      '<label>Talhão<select id="a-tal">' + ativos.map(function (x) { return '<option value="' + x.id + '"' + (x.id === tid ? " selected" : "") + '>' + esc(x.nome) + " · " + esc(x.cultura) + " " + x.safra + '</option>'; }).join("") + '</select></label>' +
      '<label>O que lançar<select id="a-tipo">' + (g ? '<option value="custo"' + (tipo === "custo" ? " selected" : "") + '>Custo</option>' : "") + '<option value="colheita"' + (tipo === "colheita" ? " selected" : "") + '>Colheita</option></select></label>' +
      '<label>Data<input id="a-data" type="date" value="' + v("data", Safra.hoje()) + '" max="' + Safra.hoje() + '"></label>' +
      (tipo === "custo" ? '<label>Categoria<select id="a-cat">' + Safra.CATS.map(function (c) { return '<option' + (r.categoria === c ? " selected" : "") + '>' + c + '</option>'; }).join("") + '</select></label><label>Valor (R$)<input id="a-valor" inputmode="decimal" value="' + v("valor") + '"></label><label>Descrição<input id="a-desc" maxlength="100" value="' + v("descricao") + '" placeholder="Ex.: Adubo NPK 04-14-08"></label>' : '<label>Sacas colhidas<input id="a-sacas" inputmode="decimal" value="' + v("sacas") + '"></label>') +
      '<label>Observação<input id="a-obs" maxlength="200" value="' + v("obs") + '"></label><button type="button" class="btn primary block" data-salvarap>Salvar lançamento</button></section>';
  }
  function lerAp() { var g = function (i) { var e = $(i); return e ? e.value : undefined; }; return { talhao: g("#a-tal"), tipo: g("#a-tipo"), data: g("#a-data"), categoria: g("#a-cat"), valor: g("#a-valor"), descricao: g("#a-desc"), sacas: g("#a-sacas"), obs: g("#a-obs") }; }
  function guardaAp() { if (S.tab === "lancar" && $("#a-tal")) S.lan = lerAp(); }

  /* ---------- alertas ---------- */
  function telaAlertas() {
    var A = Safra.alertas(), tit = { orcamento: ["Custo acima do planejado", "bad"], perto: ["Custo perto do limite", ""], produtividade: ["Produtividade abaixo do esperado", ""], resultado: ["Resultado estimado negativo", "bad"] };
    var grupo = function (k) { var L = A.filter(function (a) { return a.tipo === k; }); return L.length ? '<h2 class="sec ' + tit[k][1] + '">' + tit[k][0] + '</h2>' + L.map(function (a) { return '<div class="row"><button type="button" class="item" data-tal="' + a.talhao_id + '"><span class="tx"><b>' + esc(a.nome) + '</b><small>' + esc(a.texto) + '</small></span></button></div>'; }).join("") : ""; };
    app.innerHTML = '<div class="topo2"><h1>Alertas</h1></div>' + (A.length ? grupo("orcamento") + grupo("perto") + grupo("produtividade") + grupo("resultado") : '<div class="vazio"><b>Tudo dentro do planejado</b><p>Nenhum talhão passou do custo planejado nem ficou abaixo da produtividade esperada.</p></div>');
  }

  /* ---------- ajustes ---------- */
  function telaAjustes() {
    var D = Safra.D(), p = Safra.perfil(), nuvem = Safra.logado(), vazio = !D.talhoes.filter(function (t) { return !t.deleted; }).length;
    app.innerHTML = '<div class="topo2"><h1>Ajustes</h1></div>' +
      (nuvem ? '<section class="bloco"><h2>Conta</h2><p><b>' + esc(D.sess.user.email) + '</b></p><p>Perfil: ' + esc(Safra.ROLES[p.role] || p.role) + '</p><p class="sync-i">' + esc(Safra.estado.msg || "") + (Safra.pendentes() ? " " + Safra.pendentes() + " alteração(ões) esperando envio." : "") + '</p><div class="acoes"><button type="button" class="btn primary" data-sync>Sincronizar agora</button><button type="button" class="btn leve" data-sair>Sair</button></div></section>' :
        '<section class="bloco"><h2>Dados neste aparelho</h2><p>' + (Safra.nuvemConfigurada() ? "Você está usando só neste aparelho." : "A nuvem ainda não foi configurada. Veja o README para ligar o Supabase.") + '</p>' + (Safra.nuvemConfigurada() ? '<button type="button" class="btn block" data-entrarnuvem>Entrar na nuvem</button>' : "") + '</section>') +
      (Safra.pode("editar") && !nuvem ? '<section class="bloco"><h2>Propriedade</h2><label>Nome da fazenda<input id="x-nome" maxlength="50" value="' + esc(D.cfg.nome) + '"></label><button type="button" class="btn block" data-salvarnome>Salvar nome</button></section>' : "") +
      (Safra.pode("editar") ? '<section class="bloco"><h2>Planilhas</h2><div class="acoes"><button type="button" class="btn" data-csv="talhoes">Baixar talhões da safra (CSV)</button><button type="button" class="btn" data-csv="aps">Baixar todos os lançamentos (CSV)</button></div></section>' : "") +
      (!nuvem ? '<section class="bloco"><h2>Cópia de segurança</h2><div class="acoes"><button type="button" class="btn" data-exportar>Baixar cópia dos dados</button><label class="btn" style="margin:0;cursor:pointer">Restaurar cópia<input id="x-imp" type="file" accept="application/json,.json" hidden></label>' + (vazio ? '<button type="button" class="btn leve" data-demo>Carregar exemplos</button>' : '<button type="button" class="btn leve perigo" data-limpar>Apagar tudo deste aparelho</button>') + '</div></section>' : "") +
      '<p class="dica">O app calcula custo, produtividade e resultado a partir do que é lançado e dos valores esperados que você informa. A receita é estimada com o preço esperado, não com o preço real de venda. A produção é sempre em sacas: use a mesma unidade na produtividade esperada e na colheita.</p>';
  }

  /* ---------- ações ---------- */
  function baixarArq(nome, txt, tipo) { var b = new Blob([txt], { type: tipo }), u = URL.createObjectURL(b), a = document.createElement("a"); a.href = u; a.download = nome; document.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(u); }, 1000); }
  document.addEventListener("click", function (e) {
    var el = e.target.closest("[data-tab],[data-tal],[data-novotal],[data-editartal],[data-deltal],[data-delap],[data-lan],[data-status],[data-voltar],[data-cancelar],[data-salvartal],[data-salvarap],[data-demo],[data-limpar],[data-exportar],[data-csv],[data-sync],[data-sair],[data-entrar],[data-troca],[data-local],[data-entrarnuvem],[data-salvarnome]"); if (!el) return;
    var d = el.dataset, r, has = function (k) { return el.hasAttribute(k); };
    if (d.tab) return ir(d.tab);
    if (d.tal) { S.tid = d.tal; S.tab = "safra"; marca("safra"); pinta(); return window.scrollTo(0, 0); }
    if (has("data-novotal")) { S.form = {}; pinta(); return window.scrollTo(0, 0); }
    if (has("data-editartal")) { S.form = { id: S.tid }; pinta(); return window.scrollTo(0, 0); }
    if (has("data-voltar")) { S.tid = null; return pinta(); }
    if (has("data-cancelar")) { S.form = null; return pinta(); }
    if (d.lan) { S.lan = { talhao: S.tid, tipo: d.lan }; S.tab = "lancar"; S.tid = null; marca("lancar"); pinta(); return window.scrollTo(0, 0); }
    if (has("data-salvartal")) {
      var gv = function (i) { return $(i).value; }, dd = { nome: gv("#t-nome"), cultura: gv("#t-cult"), safra: gv("#t-safra"), area_ha: gv("#t-area"), plantio: gv("#t-plantio"), prod_esperada: gv("#t-prod"), preco_esperado: gv("#t-preco"), custo_planejado_ha: gv("#t-custo"), obs: gv("#t-obs") };
      r = S.form.id ? Safra.talUpd(S.form.id, dd) : Safra.talAdd(dd); if (r.erro) { $("#erro").textContent = r.erro; return; }
      S.form = null; S.tid = r.talhao.id; S.safra = r.talhao.safra; pinta(); toast("Talhão salvo."); return agendaSync();
    }
    if (has("data-salvarap")) {
      var x = lerAp(); r = Safra.apAdd(x); if (r.erro) { $("#erro").textContent = r.erro; return; }
      var tid = x.talhao, t = Safra.talhao(tid); S.lan = null; S.tab = "safra"; marca("safra"); S.tid = tid; if (t) S.safra = t.safra; pinta(); toast("Lançamento salvo."); window.scrollTo(0, 0); return agendaSync();
    }
    if (d.status) { r = Safra.talStatus(S.tid, d.status); if (r.erro) return toast(r.erro); pinta(); toast(d.status === "colhido" ? "Colheita encerrada." : "Talhão reaberto."); return agendaSync(); }
    if (has("data-deltal")) { if (confirm("Excluir este talhão e todos os lançamentos dele?")) { Safra.talDel(S.tid); S.tid = null; pinta(); toast("Talhão excluído."); agendaSync(); } return; }
    if (d.delap) { if (confirm("Excluir este lançamento?")) { Safra.apDel(d.delap); pinta(); toast("Lançamento excluído."); agendaSync(); } return; }
    if (has("data-demo")) { Safra.demo(); pinta(); return toast("Exemplos carregados."); }
    if (has("data-limpar")) { if (confirm("Apagar todos os dados deste aparelho? Isso não pode ser desfeito.")) { Safra.limparTudo(); pinta(); toast("Dados apagados."); } return; }
    if (has("data-exportar")) return baixarArq("safra-copia.json", Safra.exportar(), "application/json");
    if (d.csv) return baixarArq(d.csv === "talhoes" ? "talhoes.csv" : "lancamentos.csv", d.csv === "talhoes" ? Safra.csvTalhoes(S.safra) : Safra.csvApontamentos(), "text/csv;charset=utf-8");
    if (has("data-sync")) { toast("Sincronizando..."); return Safra.sincronizar().then(function (ok) { pinta(); toast(ok ? "Sincronizado." : (Safra.estado.msg || "Não sincronizou.")); }); }
    if (has("data-sair")) { if (confirm("Sair da conta? Alterações ainda não enviadas serão perdidas neste aparelho.")) { Safra.sair(); S.tid = null; pinta(); } return; }
    if (has("data-troca")) { S.auth = S.auth === "criar" ? "entrar" : "criar"; return pinta(); }
    if (has("data-entrar")) return fazLogin();
    if (has("data-local")) { Safra.setModo("local"); S.tab = "safra"; return pinta(); }
    if (has("data-entrarnuvem")) { Safra.setModo(""); return pinta(); }
    if (has("data-salvarnome")) { Safra.D().cfg.nome = $("#x-nome").value.trim().slice(0, 50); Safra.salvar(); pinta(); return toast("Nome salvo."); }
  });
  document.addEventListener("change", function (e) {
    var t = e.target;
    if (t.id === "fsafra") { S.safra = t.value; return pinta(); }
    if (t.id === "a-tal" || t.id === "a-tipo") { guardaAp(); return pinta(); }
    if (t.id === "x-imp" && t.files && t.files[0]) { var fr = new FileReader(); fr.onload = function () { try { Safra.importar(fr.result); pinta(); toast("Cópia restaurada."); } catch (er) { toast("Arquivo inválido."); } }; fr.readAsText(t.files[0]); }
  });
  document.addEventListener("keydown", function (e) { if (e.key === "Enter" && (e.target.id === "l-senha" || e.target.id === "l-email")) { e.preventDefault(); fazLogin(); } });
  window.addEventListener("online", function () { Safra.sincronizar(); });
  setInterval(function () { if (!S.form && S.tab !== "lancar") Safra.sincronizar(); }, 60000);
  ir("safra"); if (Safra.logado()) Safra.sincronizar();
})();
