/* Planejamento de Safra e Produtividade | dados, regras e sincronização.
   Tudo é salvo primeiro no aparelho (funciona sem internet) e sincroniza com a nuvem (Supabase) quando há login e sinal. */
var Safra = (function () {
  var K = "agro-safra-v1", D, CFG = window.AGRO_CONFIG || {}, DIA = 86400000;
  var CULTURAS = ["Soja", "Milho", "Milho safrinha", "Trigo", "Feijão", "Algodão", "Sorgo", "Café", "Cana", "Outra"];
  var CATS = ["Sementes", "Fertilizantes", "Defensivos", "Combustível", "Mão de obra", "Serviços e máquinas", "Arrendamento", "Outros"];
  var ROLES = { dono: "Dono", gerente: "Gerente", campo: "Campo" };
  var AV_ORC = 0.9, AV_PROD = 0.9, AV_DIAS = 180;
  var estado = { sync: "", msg: "", rodando: false };

  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === "x" ? r : (r & 3 | 8)).toString(16); });
  }
  function novo() { return { cfg: { nome: "" }, talhoes: [], apontamentos: [], outbox: [], lastSync: "", sess: null, modo: "" }; }
  function carregar() { try { var x = JSON.parse(localStorage.getItem(K)); if (x && x.cfg && Array.isArray(x.talhoes) && Array.isArray(x.apontamentos)) { x.outbox = x.outbox || []; return x; } } catch (e) {} return novo(); }
  function salvar() { try { localStorage.setItem(K, JSON.stringify(D)); return true; } catch (e) { return false; } }
  D = carregar();

  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); }
  function pad(n) { return String(n).padStart(2, "0"); }
  function iso(ts) { var d = new Date(ts); return d.getFullYear() + "-" + pad(d.getMonth() + 1) + "-" + pad(d.getDate()); }
  function hoje() { return iso(Date.now()); }
  function mais(data, dias) { return iso(new Date(data + "T12:00:00").getTime() + dias * DIA); }
  function dias(a, b) { return Math.round((new Date(b + "T12:00:00") - new Date(a + "T12:00:00")) / DIA); }
  function valida(s) { return /^\d{4}-\d{2}-\d{2}$/.test(s || "") && iso(new Date(s + "T12:00:00")) === s; }
  function dataBr(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) + "/" + s.slice(0, 4) : ""; }
  function curta(s) { return valida(s) ? s.slice(8) + "/" + s.slice(5, 7) : ""; }
  function num(v) { var t = String(v == null ? "" : v).trim(); if (t.indexOf(",") >= 0) t = t.replace(/\./g, "").replace(",", "."); else if (/^[1-9]\d{0,2}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, ""); var n = parseFloat(t); return isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; }
  function r2(v) { return Math.round(v * 100) / 100; }
  function rs(v) { v = r2(v); return (v < 0 ? "−" : "") + "R$ " + Math.abs(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function fmt(v, c) { return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: c == null ? 1 : c }); }
  function pct(v) { return fmt(v * 100, 1) + "%"; }
  function safraDe(d) { var y = +d.slice(0, 4), m = +d.slice(5, 7), a = m >= 7 ? y : y - 1; return a + "/" + pad((a + 1) % 100); }
  function safraAnt(s) { var a = +s.slice(0, 4) - 1; return a + "/" + pad((a + 1) % 100); }
  function safraOk(s) { var m = /^(\d{4})\/(\d{2})$/.exec(s || ""); return !!m && (+m[1] + 1) % 100 === +m[2] && +m[1] >= 1990 && +m[1] <= 2100; }

  /* ---------- perfil e permissões ---------- */
  function perfil() { return D.sess && D.sess.perfil ? D.sess.perfil : { role: "dono", nome: "", propriedade_id: "local" }; }
  function role() { return perfil().role; }
  function gestao() { var r = role(); return r === "dono" || r === "gerente"; }
  function pode(acao) { if (acao === "campo") return true; return gestao(); } // planejar, custos, valores, editar
  function propId() { return perfil().propriedade_id; }
  function nuvemConfigurada() { return !!(CFG.url && CFG.anon); }
  function logado() { return !!(D.sess && D.sess.token); }
  function modo() { return D.modo; }
  function setModo(m) { D.modo = m; salvar(); }
  function marca(tabela, id) { if (!D.outbox.some(function (o) { return o.t === tabela && o.id === id; })) D.outbox.push({ t: tabela, id: id }); }
  function agora() { return new Date().toISOString(); }

  /* ---------- situação de cada talhão, calculada a partir dos lançamentos ---------- */
  var cache = null, cv = -1, ver = 0;
  function tocou() { ver++; }
  function safras() { var s = {}; s[safraDe(hoje())] = 1; D.talhoes.forEach(function (t) { if (!t.deleted) s[t.safra] = 1; }); return Object.keys(s).sort().reverse(); }
  function talhoes(f) { f = f || {}; return D.talhoes.filter(function (t) { return !t.deleted && (!f.safra || t.safra === f.safra) && (!f.cultura || t.cultura === f.cultura) && (!f.status || t.status === f.status); }).sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); }); }
  function talhao(id) { return D.talhoes.find(function (t) { return t.id === id; }); }
  function aps(id) { return D.apontamentos.filter(function (a) { return !a.deleted && a.talhao_id === id; }).sort(function (a, b) { return a.data !== b.data ? (a.data < b.data ? -1 : 1) : a.updated_at < b.updated_at ? -1 : 1; }); }
  function calc() {
    if (cache && cv === ver) return cache;
    var out = {};
    D.talhoes.forEach(function (t) {
      if (t.deleted) return;
      var A = aps(t.id), custo = 0, sacas = 0, porCat = {}, ult = "";
      A.forEach(function (a) {
        if (a.tipo === "custo") { custo += a.valor; porCat[a.categoria] = (porCat[a.categoria] || 0) + a.valor; }
        else { sacas += a.sacas; if (!ult || a.data > ult) ult = a.data; }
      });
      custo = r2(custo); sacas = r2(sacas);
      var plan = r2(t.area_ha * t.custo_planejado_ha), prod = sacas > 0 ? r2(sacas / t.area_ha) : null, custoHa = r2(custo / t.area_ha);
      var rec = sacas > 0 ? r2(sacas * t.preco_esperado) : null;
      out[t.id] = { custo: custo, plan: plan, pctOrc: plan > 0 ? custo / plan : null, custoHa: custoHa, sacas: sacas, prod: prod, atingido: prod != null && t.prod_esperada > 0 ? prod / t.prod_esperada : null,
        custoSaca: sacas > 0 ? r2(custo / sacas) : null, receita: rec, resultado: rec != null ? r2(rec - custo) : null, equilibrio: t.preco_esperado > 0 ? r2(custoHa / t.preco_esperado) : null,
        esperadoSacas: r2(t.area_ha * t.prod_esperada), porCat: porCat, ultColheita: ult };
    });
    cache = out; cv = ver; return out;
  }
  function pos(id) { return calc()[id]; }

  function resumo(safra) {
    var L = talhoes({ safra: safra }), r = { n: L.length, area: 0, custo: 0, plan: 0, sacas: 0, areaColh: 0, receita: 0, custoColh: 0, esperado: 0, porCultura: [] }, pc = {};
    L.forEach(function (t) {
      var p = pos(t.id); r.area += t.area_ha; r.custo += p.custo; r.plan += p.plan; r.esperado += p.esperadoSacas;
      if (p.sacas > 0) { r.sacas += p.sacas; r.areaColh += t.area_ha; r.receita += p.receita; r.custoColh += p.custo; }
      var c = pc[t.cultura] = pc[t.cultura] || { cultura: t.cultura, area: 0, areaColh: 0, sacas: 0, custo: 0, n: 0 }; c.n++; c.area += t.area_ha; c.custo += p.custo; if (p.sacas > 0) { c.areaColh += t.area_ha; c.sacas += p.sacas; }
    });
    r.area = r2(r.area); r.custo = r2(r.custo); r.plan = r2(r.plan); r.sacas = r2(r.sacas); r.receita = r2(r.receita);
    r.prodMedia = r.areaColh > 0 ? r2(r.sacas / r.areaColh) : null; r.resultado = r.areaColh > 0 ? r2(r.receita - r.custoColh) : null; r.areaColh = r2(r.areaColh);
    r.porCultura = Object.keys(pc).sort().map(function (k) { var c = pc[k]; return { cultura: c.cultura, n: c.n, area: r2(c.area), custo: r2(c.custo), sacas: r2(c.sacas), prod: c.areaColh > 0 ? r2(c.sacas / c.areaColh) : null }; });
    return r;
  }
  function historico() {
    var H = {};
    D.talhoes.forEach(function (t) { if (t.deleted) return; var p = pos(t.id); if (!(p.sacas > 0)) return; var h = H[t.cultura] = H[t.cultura] || {}; var x = h[t.safra] = h[t.safra] || { sacas: 0, area: 0 }; x.sacas += p.sacas; x.area += t.area_ha; });
    return Object.keys(H).sort().map(function (c) { return { cultura: c, safras: Object.keys(H[c]).sort().reverse().map(function (s) { return { safra: s, prod: r2(H[c][s].sacas / H[c][s].area), sacas: r2(H[c][s].sacas), area: r2(H[c][s].area) }; }) }; }).filter(function (h) { return h.safras.length > 0; });
  }
  function alertas() {
    var L = [];
    talhoes().forEach(function (t) {
      var p = pos(t.id), nome = t.nome + " · " + t.cultura + " " + t.safra;
      if (t.status === "colhido" && !(p.ultColheita && dias(p.ultColheita, hoje()) <= AV_DIAS)) return;
      if (p.plan > 0 && p.custo > p.plan) L.push({ tipo: "orcamento", talhao_id: t.id, nome: nome, texto: "Custo " + rs(p.custo) + " passou do planejado (" + rs(p.plan) + ") em " + pct(p.custo / p.plan - 1), ordem: 0 });
      else if (t.status === "ativo" && p.plan > 0 && p.custo / p.plan >= AV_ORC) L.push({ tipo: "perto", talhao_id: t.id, nome: nome, texto: "Já gastou " + pct(p.pctOrc) + " do custo planejado", ordem: 1 });
      if (t.status === "colhido" && p.atingido != null && p.atingido < AV_PROD) L.push({ tipo: "produtividade", talhao_id: t.id, nome: nome, texto: "Colheu " + fmt(p.prod, 1) + " sc/ha, " + pct(p.atingido) + " dos " + fmt(t.prod_esperada, 0) + " esperados", ordem: 2 });
      if (t.status === "colhido" && p.resultado != null && p.resultado < 0) L.push({ tipo: "resultado", talhao_id: t.id, nome: nome, texto: "Resultado estimado negativo: " + rs(p.resultado), ordem: 3 });
    });
    return L.sort(function (a, b) { return a.ordem - b.ordem; });
  }

  /* ---------- cadastro e lançamentos ---------- */
  function dadosTal(d) {
    return { nome: String(d.nome || "").trim().slice(0, 40), cultura: CULTURAS.indexOf(d.cultura) >= 0 ? d.cultura : "Outra", safra: String(d.safra || "").trim(), area_ha: num(d.area_ha), plantio: String(d.plantio || "").trim(), prod_esperada: num(d.prod_esperada), preco_esperado: num(d.preco_esperado), custo_planejado_ha: num(d.custo_planejado_ha), obs: String(d.obs || "").trim().slice(0, 200) };
  }
  function checaTal(x, id) {
    if (!x.nome) return "Digite o nome do talhão."; if (!safraOk(x.safra)) return "Safra no formato 2026/27.";
    if (!(x.area_ha > 0) || x.area_ha > 100000) return "Digite a área em hectares.";
    if (x.plantio && !valida(x.plantio)) return "Data de plantio inválida.";
    if (x.prod_esperada > 100000 || x.preco_esperado > 100000 || x.custo_planejado_ha > 10000000) return "Valor grande demais.";
    if (talhoes({ safra: x.safra }).some(function (t) { return t.id !== id && t.nome.toLowerCase() === x.nome.toLowerCase(); })) return "Já existe o talhão " + x.nome + " na safra " + x.safra + ".";
    return "";
  }
  function talAdd(d) {
    if (!pode("editar")) return { erro: "Só dono ou gerente cadastra talhões." };
    var x = dadosTal(d), er = checaTal(x, ""); if (er) return { erro: er };
    var t = { id: uuid(), propriedade_id: propId(), nome: x.nome, cultura: x.cultura, safra: x.safra, area_ha: x.area_ha, plantio: x.plantio || null, prod_esperada: x.prod_esperada, preco_esperado: x.preco_esperado, custo_planejado_ha: x.custo_planejado_ha, status: "ativo", obs: x.obs, deleted: false, updated_at: agora() };
    D.talhoes.push(t); marca("talhoes", t.id); tocou(); salvar(); return { talhao: t };
  }
  function talUpd(id, d) {
    if (!pode("editar")) return { erro: "Seu perfil não pode editar talhões." }; var t = talhao(id); if (!t) return { erro: "Talhão não encontrado." };
    var x = dadosTal(d), er = checaTal(x, id); if (er) return { erro: er };
    ["nome", "cultura", "safra", "area_ha", "prod_esperada", "preco_esperado", "custo_planejado_ha", "obs"].forEach(function (k) { t[k] = x[k]; }); t.plantio = x.plantio || null;
    t.updated_at = agora(); marca("talhoes", id); tocou(); salvar(); return { talhao: t };
  }
  function talStatus(id, st) {
    if (!pode("editar")) return { erro: "Só dono ou gerente encerra a colheita." }; var t = talhao(id); if (!t) return { erro: "Talhão não encontrado." };
    if (st === "colhido" && !(pos(id).sacas > 0)) return { erro: "Registre a colheita antes de encerrar." };
    t.status = st === "colhido" ? "colhido" : "ativo"; t.updated_at = agora(); marca("talhoes", id); tocou(); salvar(); return { talhao: t };
  }
  function talDel(id) {
    if (!pode("editar")) return false; var t = talhao(id); if (!t) return false; t.deleted = true; t.updated_at = agora(); marca("talhoes", id);
    D.apontamentos.forEach(function (a) { if (a.talhao_id === id && !a.deleted) { a.deleted = true; a.updated_at = agora(); marca("apontamentos", a.id); } }); tocou(); salvar(); return true;
  }
  function apAdd(d) {
    var t = talhao(d.talhao); if (!t || t.deleted) return { erro: "Escolha o talhão." };
    var tipo = d.tipo === "colheita" ? "colheita" : d.tipo === "custo" ? "custo" : ""; if (!tipo) return { erro: "Escolha o tipo do lançamento." };
    if (tipo === "custo" && !pode("custo")) return { erro: "Só dono ou gerente lança custos." };
    if (!valida(d.data)) return { erro: "Escolha a data." }; if (d.data > hoje()) return { erro: "A data não pode ser no futuro." };
    if (t.status !== "ativo") return { erro: "A colheita deste talhão está encerrada. Reabra para lançar." };
    var a = { id: uuid(), propriedade_id: propId(), talhao_id: t.id, tipo: tipo, data: d.data, categoria: "", descricao: String(d.descricao || "").trim().slice(0, 100), valor: 0, sacas: 0, obs: String(d.obs || "").trim().slice(0, 200), deleted: false, updated_at: agora() };
    if (tipo === "custo") {
      a.valor = r2(num(d.valor)); if (!(a.valor > 0) || a.valor > 999999999) return { erro: "Digite o valor do custo." };
      a.categoria = CATS.indexOf(d.categoria) >= 0 ? d.categoria : "Outros";
    } else {
      a.sacas = r2(num(d.sacas)); if (!(a.sacas > 0) || a.sacas > 100000000) return { erro: "Digite as sacas colhidas." };
      if (t.plantio && d.data < t.plantio) return { erro: "A colheita não pode ser antes do plantio (" + dataBr(t.plantio) + ")." };
      var v = String(d.valor == null ? "" : d.valor).trim(); if (v !== "") { if (!pode("valor")) return { erro: "Só dono ou gerente informa valores." }; a.valor = 0; }
    }
    D.apontamentos.push(a); marca("apontamentos", a.id); tocou(); salvar(); return { apontamento: a };
  }
  function apDel(id) { if (!pode("editar")) return false; var a = D.apontamentos.find(function (x) { return x.id === id; }); if (!a) return false; a.deleted = true; a.updated_at = agora(); marca("apontamentos", id); tocou(); salvar(); return true; }

  function planilha(L) { return "\ufeff" + L.map(function (r) { return r.map(function (c) { c = String(c); if (/^[=+\-@]/.test(c)) c = "'" + c; return '"' + c.replace(/"/g, '""') + '"'; }).join(";"); }).join("\r\n"); }
  function vir(n) { return n == null || n === "" ? "" : String(n).replace(".", ","); }
  function csvTalhoes(safra) {
    var L = [["Safra", "Talhão", "Cultura", "Área (ha)", "Situação", "Produtividade esperada (sc/ha)", "Produtividade real (sc/ha)", "Sacas colhidas", "Custo planejado (R$)", "Custo realizado (R$)", "Custo por ha (R$)", "Custo por saca (R$)", "Preço esperado (R$/sc)", "Receita estimada (R$)", "Resultado estimado (R$)"]];
    talhoes({ safra: safra }).forEach(function (t) { var p = pos(t.id); L.push([t.safra, t.nome, t.cultura, vir(t.area_ha), t.status === "ativo" ? "Em andamento" : "Colhido", vir(t.prod_esperada), vir(p.prod), vir(p.sacas), vir(p.plan), vir(p.custo), vir(p.custoHa), vir(p.custoSaca), vir(t.preco_esperado), vir(p.receita), vir(p.resultado)]); });
    return planilha(L);
  }
  function csvApontamentos() {
    var L = [["Data", "Safra", "Talhão", "Tipo", "Categoria", "Descrição", "Valor (R$)", "Sacas", "Observação"]];
    D.apontamentos.filter(function (a) { var t = talhao(a.talhao_id); return !a.deleted && t && !t.deleted; }).sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; }).forEach(function (a) { var t = talhao(a.talhao_id); L.push([dataBr(a.data), t.safra, t.nome, a.tipo === "custo" ? "Custo" : "Colheita", a.categoria, a.descricao, vir(a.valor || ""), vir(a.sacas || ""), a.obs]); });
    return planilha(L);
  }

  /* ---------- nuvem ---------- */
  function ping(m) { estado.msg = m; if (Safra.onEstado) Safra.onEstado(); }
  function http(met, caminho, corpo, extra, semAuth) {
    var h = { "apikey": CFG.anon, "Content-Type": "application/json" };
    if (!semAuth && D.sess) h.Authorization = "Bearer " + D.sess.token;
    Object.keys(extra || {}).forEach(function (k) { h[k] = extra[k]; });
    return fetch(CFG.url.replace(/\/$/, "") + caminho, { method: met, headers: h, body: corpo ? JSON.stringify(corpo) : undefined }).then(function (r) {
      return r.text().then(function (tx) { var j = null; try { j = tx ? JSON.parse(tx) : null; } catch (e) {} if (!r.ok) { var er = new Error((j && (j.msg || j.message || j.error_description || j.error)) || ("Erro " + r.status)); er.status = r.status; throw er; } return j; });
    });
  }
  function comRenovacao(f) {
    return f().catch(function (e) {
      if (e.status === 401 && D.sess && D.sess.refresh) return renovar().then(f);
      throw e;
    });
  }
  function renovar() {
    return http("POST", "/auth/v1/token?grant_type=refresh_token", { refresh_token: D.sess.refresh }, null, true).then(function (j) { D.sess.token = j.access_token; D.sess.refresh = j.refresh_token || D.sess.refresh; salvar(); }).catch(function (e) { D.sess = null; salvar(); throw e; });
  }
  function carregarPerfil() {
    return http("GET", "/rest/v1/perfis?id=eq." + encodeURIComponent(D.sess.user.id) + "&select=nome,role,propriedade_id").then(function (l) {
      if (!l || !l[0]) throw new Error("Seu usuário ainda não está ligado a uma propriedade.");
      D.sess.perfil = l[0]; salvar();
      return http("GET", "/rest/v1/propriedades?id=eq." + l[0].propriedade_id + "&select=nome").then(function (p) { if (p && p[0]) { D.cfg.nome = p[0].nome; salvar(); } });
    });
  }
  function entrar(email, senha) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/token?grant_type=password", { email: email, password: senha }, null, true).then(function (j) {
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function criarConta(email, senha, nome) {
    if (!nuvemConfigurada()) return Promise.reject(new Error("A nuvem ainda não foi configurada."));
    return http("POST", "/auth/v1/signup", { email: email, password: senha, data: { nome: nome || "" } }, null, true).then(function (j) {
      if (!j || !j.access_token) throw new Error("Conta criada. Confirme o e-mail e depois entre.");
      D.sess = { token: j.access_token, refresh: j.refresh_token, user: { id: j.user.id, email: j.user.email } }; D.modo = "nuvem"; salvar();
      return carregarPerfil();
    }).then(function () { return sincronizar(); });
  }
  function sair() { D.sess = null; D.modo = ""; D.lastSync = ""; D.outbox = []; D.talhoes = []; D.apontamentos = []; tocou(); salvar(); }
  function pendentes() { return D.outbox.length; }

  function empurrar(tabela) {
    var ids = D.outbox.filter(function (o) { return o.t === tabela; }).map(function (o) { return o.id; });
    if (!ids.length) return Promise.resolve();
    var lista = D[tabela].filter(function (r) { return ids.indexOf(r.id) >= 0; });
    var feitos = [];
    function lote(i) {
      if (i >= lista.length) return Promise.resolve();
      var parte = lista.slice(i, i + 50);
      return comRenovacao(function () { return http("POST", "/rest/v1/" + tabela + "?on_conflict=id", parte.map(function (r) { var c = {}; Object.keys(r).forEach(function (k) { if (k !== "updated_at") c[k] = r[k]; }); return c; }), { Prefer: "resolution=merge-duplicates,return=minimal" }); })
        .then(function () { parte.forEach(function (r) { feitos.push(r.id); }); return lote(i + 50); });
    }
    return lote(0).then(function () { D.outbox = D.outbox.filter(function (o) { return !(o.t === tabela && feitos.indexOf(o.id) >= 0); }); salvar(); });
  }
  function puxar(tabela) {
    var q = "/rest/v1/" + tabela + "?select=*&order=updated_at.asc&limit=1000" + (D.lastSync ? "&updated_at=gt." + encodeURIComponent(D.lastSync) : "");
    return comRenovacao(function () { return http("GET", q); }).then(function (linhas) {
      var maior = D.lastSync;
      (linhas || []).forEach(function (r) {
        if (r.updated_at > maior) maior = r.updated_at;
        if (D.outbox.some(function (o) { return o.t === tabela && o.id === r.id; })) return;
        if (tabela === "apontamentos") { r.valor = Number(r.valor); r.sacas = Number(r.sacas); }
        if (tabela === "talhoes") { r.area_ha = Number(r.area_ha); r.prod_esperada = Number(r.prod_esperada); r.preco_esperado = Number(r.preco_esperado); r.custo_planejado_ha = Number(r.custo_planejado_ha); }
        var i = D[tabela].findIndex(function (x) { return x.id === r.id; });
        if (i >= 0) D[tabela][i] = r; else D[tabela].push(r);
        tocou();
      });
      return { maior: maior, n: (linhas || []).length };
    });
  }
  function sincronizar() {
    if (!nuvemConfigurada() || !logado() || estado.rodando) return Promise.resolve(false);
    if (typeof navigator !== "undefined" && navigator.onLine === false) { estado.sync = "offline"; ping("Sem internet. Os dados ficam salvos neste aparelho."); return Promise.resolve(false); }
    estado.rodando = true; estado.sync = "sincronizando"; ping("Sincronizando...");
    return empurrar("talhoes").then(function () { return empurrar("apontamentos"); })
      .then(function () { return puxar("talhoes"); }).then(function (a) { return puxar("apontamentos").then(function (b) { var m = a.maior > b.maior ? a.maior : b.maior; if (m > D.lastSync) D.lastSync = m; salvar(); }); })
      .then(function () { tocou(); estado.sync = "ok"; estado.rodando = false; ping("Sincronizado"); return true; })
      .catch(function (e) { estado.rodando = false; estado.sync = "erro"; ping(e.status === 401 ? "Sessão expirada. Entre de novo." : "Não sincronizou: " + e.message); return false; });
  }


  /* ---------- exemplos (só modo local) ---------- */
  function demo() {
    function dd(n) { return iso(Date.now() - n * DIA); }
    var atual = safraDe(hoje()), ant = safraAnt(atual);
    function T(nome, cult, safra, ha, prod, preco, plan, plantio) { return talAdd({ nome: nome, cultura: cult, safra: safra, area_ha: ha, prod_esperada: prod, preco_esperado: preco, custo_planejado_ha: plan, plantio: plantio ? dd(plantio) : "" }).talhao; }
    function C(t, d, cat, v, desc) { return apAdd({ talhao: t.id, tipo: "custo", data: dd(d), categoria: cat, valor: v, descricao: desc || "" }); }
    function H(t, d, sc) { return apAdd({ talhao: t.id, tipo: "colheita", data: dd(d), sacas: sc }); }
    var n0 = T("Talhão Norte", "Soja", ant, 120, 62, 130, 3400, 330), s0 = T("Talhão Sul", "Soja", ant, 85, 58, 130, 3400, 335), v0 = T("Várzea", "Milho safrinha", ant, 60, 110, 55, 2700, 210);
    C(n0, 340, "Sementes", 96000); C(n0, 335, "Fertilizantes", 168000); C(n0, 300, "Defensivos", 108000); C(n0, 290, "Combustível", 24000); C(n0, 280, "Mão de obra", 18000); C(n0, 260, "Serviços e máquinas", 12000);
    H(n0, 215, 3000); H(n0, 212, 2400); H(n0, 210, 1800);
    C(s0, 340, "Sementes", 68000); C(s0, 335, "Fertilizantes", 118000); C(s0, 300, "Defensivos", 76000); C(s0, 290, "Combustível", 16000); C(s0, 280, "Mão de obra", 12000);
    H(s0, 214, 2700); H(s0, 211, 2060);
    C(v0, 215, "Sementes", 42000); C(v0, 210, "Fertilizantes", 69000); C(v0, 180, "Defensivos", 33000); C(v0, 160, "Combustível", 15000); C(v0, 150, "Mão de obra", 12000);
    H(v0, 118, 3000); H(v0, 114, 2400);
    [n0, s0, v0].forEach(function (t) { talStatus(t.id, "colhido"); });
    var n1 = T("Talhão Norte", "Soja", atual, 120, 64, 125, 3600, 70), s1 = T("Talhão Sul", "Soja", atual, 85, 60, 125, 3600, 68), v1 = T("Várzea", "Milho", atual, 60, 115, 58, 2800, 55);
    C(n1, 80, "Sementes", 102000); C(n1, 75, "Fertilizantes", 176400); C(n1, 40, "Defensivos", 62000); C(n1, 30, "Defensivos", 52000); C(n1, 35, "Combustível", 15600); C(n1, 20, "Mão de obra", 9000);
    C(s1, 78, "Sementes", 72000); C(s1, 74, "Fertilizantes", 125000); C(s1, 38, "Defensivos", 88000); C(s1, 33, "Combustível", 17000); C(s1, 18, "Mão de obra", 9000);
    C(v1, 58, "Sementes", 21000); C(v1, 54, "Fertilizantes", 24000);
    D.cfg.nome = D.cfg.nome || "Fazenda Santa Luzia"; salvar();
  }
  function limparTudo() { D = novo(); tocou(); salvar(); }

  return { CULTURAS: CULTURAS, CATS: CATS, ROLES: ROLES, AV_ORC: AV_ORC, AV_PROD: AV_PROD, AV_DIAS: AV_DIAS, esc: esc, hoje: hoje, valida: valida, dataBr: dataBr, curta: curta, num: num, rs: rs, fmt: fmt, pct: pct, mais: mais, dias: dias, safraDe: safraDe, safraAnt: safraAnt, safraOk: safraOk,
    D: function () { return D; }, salvar: salvar, estado: estado, perfil: perfil, role: role, pode: pode, nuvemConfigurada: nuvemConfigurada, logado: logado, modo: modo, setModo: setModo,
    safras: safras, talhoes: talhoes, talhao: talhao, aps: aps, pos: pos, resumo: resumo, historico: historico, alertas: alertas,
    talAdd: talAdd, talUpd: talUpd, talStatus: talStatus, talDel: talDel, apAdd: apAdd, apDel: apDel, csvTalhoes: csvTalhoes, csvApontamentos: csvApontamentos,
    entrar: entrar, criarConta: criarConta, sair: sair, sincronizar: sincronizar, pendentes: pendentes, demo: demo, limparTudo: limparTudo, onEstado: null,
    exportar: function () { return JSON.stringify({ cfg: D.cfg, talhoes: D.talhoes, apontamentos: D.apontamentos }); },
    importar: function (t) { var x = JSON.parse(t); if (!x || !Array.isArray(x.talhoes) || !Array.isArray(x.apontamentos)) throw new Error("arquivo inválido"); D.talhoes = x.talhoes; D.apontamentos = x.apontamentos; D.cfg = x.cfg || D.cfg; D.outbox = []; D.talhoes.forEach(function (a) { marca("talhoes", a.id); }); D.apontamentos.forEach(function (e) { marca("apontamentos", e.id); }); tocou(); salvar(); } };
})();
