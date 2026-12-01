/* Painel do usuário — PUMP FUN COPY.
   Tudo o que a aba PUMP.FUN original mostrava, reorganizado: visão geral, top traders, posições, histórico,
   feed, execução real, configurações (com chaves pessoais) e como funciona. Sem handlers inline (CSP). */
(function () {
  "use strict";
  const FRESH_LOGIN = /[?&]code=/.test(location.search);   // 0.32.209: lido antes do login limpar o endereço
  const $ = (id) => document.getElementById(id);
  const esc = BB.esc;
  let D = null, W = null, ME = null, EV = -1, BUSY = false, RANGE = 1, MONF = "all", MODE = null, ADMIN = null;
  try { MODE = localStorage.getItem("pf:mode"); RANGE = +localStorage.getItem("pf:range") || 1; } catch (e) { /* */ }

  // ------------------------------------------------------------------ formatação
  const f = (n, d = 2) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d }));
  const s4 = (n) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("pt-BR", { maximumFractionDigits: 4 }));
  const cls = (n) => (n > 0 ? "up" : n < 0 ? "down" : "");
  const sg = (n, u = " SOL") => (n == null ? "–" : '<span class="' + cls(n) + '">' + (n > 0 ? "+" : "") + s4(n) + u + "</span>");
  const pc = (n, d = 1) => (n == null ? "–" : '<span class="' + cls(n) + '">' + (n > 0 ? "+" : "") + f(n, d) + "%</span>");
  const usd = (v, d = 0) => (v == null ? "–" : "$" + f(v, d));
  // 0.32.444 (pedido do dono): o mesmo resultado em dólar, pelo preço do SOL de agora
  const solUsd = (sol) => { const p = (D && D.sol_usd) || 0; return p && sol != null && isFinite(sol) ? '<span class="' + cls(sol) + '">' + (sol > 0 ? "+" : sol < 0 ? "−" : "") + "$" + f(Math.abs(sol * p), 2) + "</span>" : ""; };
  // 0.32.490 (pedido do dono): dólar embaixo de um valor sem sinal (investido, taxas pagas)
  const usdN = (sol) => { const p = (D && D.sol_usd) || 0; return p && sol != null && isFinite(sol) ? "$" + f(Math.abs(sol * p), 2) : ""; };
  const usdSub = (sol, neutro) => { const v = neutro ? usdN(sol) : solUsd(sol); return v ? '<small class="usdv">' + v + "</small>" : ""; };
  const usdS = (v) => (v == null ? "–" : '<span class="' + cls(v) + '">' + (v > 0 ? "+" : v < 0 ? "−" : "") + "$" + f(Math.abs(v), 0) + "</span>");
  const uk = (v) => (v == null ? "–" : v >= 1e6 ? "$" + f(v / 1e6, 2) + " M" : v >= 1e3 ? "$" + f(v / 1e3, 1) + " mil" : "$" + f(v, 0));
  // 0.32.51 (pedido do dono): preço pequeno com os zeros contados, como na pump.fun/DexScreener — 0,0₆3831 = 0,0000003831
  const ex = (n) => { n = Number(n); if (!n || !isFinite(n)) return "–";
    if (n >= 0.001) return n.toLocaleString("pt-BR", { maximumSignificantDigits: 4 });
    const z = -Math.floor(Math.log10(n)) - 1, d = Math.min(9999, Math.round(n * Math.pow(10, z + 4))).toString().replace(/0+$/, "");
    return '<span class="px" title="' + n.toExponential(3) + '">0,0<sub>' + z + "</sub>" + d + "</span>"; };
  const hms = (s) => { if (s == null) return "–"; s = Math.max(0, Math.round(s)); if (s < 60) return s + " s"; if (s < 3600) return Math.floor(s / 60) + " min " + String(s % 60).padStart(2, "0") + " s"; if (s < 86400) return Math.floor(s / 3600) + " h " + String(Math.floor((s % 3600) / 60)).padStart(2, "0") + " min"; const d = Math.floor(s / 86400); return d + (d === 1 ? " dia " : " dias ") + Math.floor((s % 86400) / 3600) + " h"; };
  const agoT = (t) => hms(Date.now() / 1000 - t);
  const agoIso = (x) => (x ? hms((Date.now() - new Date(x)) / 1000) : "–");
  const dt = (x) => { if (!x) return "–"; const d = new Date(typeof x === "number" && x < 1e11 ? x * 1000 : x);  // 0.32.89: número em segundos (Jev, Jev Trade) virava 21/01/1970
   return d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }) + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", second: "2-digit" }); };
  // 0.31.73 (pedido do dono): "manual" não é carteira — é o marcador das compras que não vieram de um trader (automáticas
  // do Explorar/Base/Maiores traders, botão Comprar, cópia de outra conta). Mostra de onde veio, sem link quebrado.
  const ORIG_NOME = { boostmig: "BOOST da migração (automática)", jevtrade: "Jev Trade (automática, só fictícia)", bruxo: "Aba do Bruxo (automática, só fictícia)", calls: "Calls quentes (automática)", explorar: "Explorar (automática)", base: "Base (automática)", elite: "Maiores traders (automática)", barrado: "Barrado que subiu (automática, só fictícia)", barrado_btn: "Barrado que subiu (você comprou)" };
  // legenda ao passar o mouse (pedido do dono: "explicar o que é Explorar")
  const ORIG_DESC = { "Barrado que subiu (automática, só fictícia)": "o robô comprou sozinho, só na fictícia, um token que o filtro do Explorar barrou mas que subiu depois", "Barrado que subiu (você comprou)": "você clicou em Comprar num token da lista Barrado que subiu, no Explorar", "Explorar (automática)": "o robô comprou sozinho um token da lista Quase graduando do Explorar: veredito chance alta e passou em todos os seus filtros e proteções",
    "Base (automática)": "compra automática da tela Base da pump.fun (ex.: token com Boost ON)",
    "Maiores traders (automática)": "compra feita quando vários dos maiores traders entraram no mesmo token",
    "botão Comprar (você)": "você clicou em Comprar", "compra automática": "compra feita pelo robô, sem copiar um trader" };
  const whoLabel = (x) => { x = x || {}; const fo = x.follow_of; if (fo) return "copiou a conta " + (fo.nome || "outra conta");
    if (ORIG_NOME[x.origem]) return ORIG_NOME[x.origem]; if ((x.auto && x.auto !== true) || x.short === "automático") return "compra automática"; return x.manual || x.wallet === "manual" ? "botão Comprar (você)" : "compra automática"; };
  const shortW = (w, x) => (w === "manual" ? whoLabel(x || { wallet: w }) : w ? w.slice(0, 4) + "…" + w.slice(-4) : "");
  // 0.32.41 (pedido do dono): etiqueta da ABA de onde veio cada trade/posição (o servidor manda o campo "aba")
  const abaTag = (x) => (x && x.aba ? '<span class="tag aba" title="aba do painel que fez esta operação">' + esc(x.aba) + "</span> " : "");
  const pfW = (w, x) => abaTag(x) + pfW0(w, x);
  const pfW0 = (w, x) => w === "manual" ? '<span class="tag ' + (String((x || {}).origem || "").startsWith("barrado") ? "barr" : "neutral") + '" title="' + esc(ORIG_DESC[whoLabel(x || { wallet: w })] || "veio da cópia de trades de outra conta") + '">' + esc(whoLabel(x || { wallet: w })) + "</span>"
    // 0.32.9: o perfil da pump.fun só existe para quem já usou o site ("page not found" para as outras); o link principal
    // vai para o Solscan, que abre qualquer carteira, e o "pf" abre o perfil da pump.fun quando existir
    : '<a href="https://solscan.io/account/' + encodeURIComponent(w) + '" target="_blank" rel="noopener" title="' + esc(w) + ' · abrir no Solscan">' + esc(shortW(w)) + "</a>" +
      ' <a class="pflink" href="https://pump.fun/profile/' + encodeURIComponent(w) + '" target="_blank" rel="noopener" title="Perfil na pump.fun (só existe se a carteira já usou o site)">pf</a>';
  // 0.32.9 (pedido do dono): idade, saldo, transações e tokens criados de uma carteira
  const factsCells = (fx) => { fx = fx || {};
    // carteira com mais de 4.000 transações: só deu para ver as mais novas, então a idade é "pelo menos"
    const age = fx.age_days == null ? "–" : fx.age_more ? '<span title="mais de 4.000 transações: a idade real é maior que isto">muito ativa · ≥ ' + (fx.age_days < 1 ? "horas" : f(fx.age_days, 0) + " dias") + "</span>"
      : fx.age_days < 1 ? "< 1 dia" : f(fx.age_days, 0) + " dias";
    return [fx.lido ? age : '<span class="muted" title="lendo na blockchain (algumas por minuto)">lendo…</span>', fx.usd == null ? "–" : "$" + f(fx.usd, 0),
      fx.txs == null ? "–" : f(fx.txs, 0) + (fx.age_more ? "+" : ""), fx.criados == null ? "–" : String(fx.criados) + (fx.rugs ? ' <span class="down" title="tokens dela que despencaram">(' + fx.rugs + " rug)</span>" : "")]; };
  // 0.32.12: nota geral 0–100 (acerto com poucos tokens pesa menos + quanto do dinheiro foi ganho) e a janela "Ver tudo"
  let SA_LOG = [], BUY_MINT = "", BUY_ORIG = "", BUY_ALL = null, LN_OPEN = [], POS_DET = null, POS_ID = null, STC_W = "", STAI_ID = "";
  // 0.32.48 (pedido do dono): histórico dos relatórios para o ChatGPT e o estado de cada um
  const SAI_TAG = { gerado: "neutral", esperando: "pause", resposta: "pause", analisado: "win" };
  async function loadStudyAi() {
    if (!$("saiT")) return;
    const r = await BB.api("/api/pump/study/ai/reports"); if (r.error) { $("saiSub").textContent = r.error; return; }
    const nv = r.novas || [];
    $("saiNew").innerHTML = nv.length ? '<div class="decbox"><b>' + nv.length + " carteira(s) nova(s) sem relatório.</b> O próximo sai sozinho com " + r.auto_min +
      ' (ou depois de 24 h). <button class="btn sm primary" id="saiNewGo">Gerar agora com as novas</button></div>' : '<p class="muted small">Todas as carteiras do estudo já estão em algum relatório.</p>';
    table("saiT", ["Gerado", "Carteiras", "Como", "Estado", ""], (r.items || []).map((x) => [dt(x.em), String(x.carteiras.length) + "<small>" + x.carteiras.slice(0, 3).map((w) => w.slice(0, 4) + "…" + w.slice(-4)).join(", ") + (x.carteiras.length > 3 ? "…" : "") + "</small>",
      x.auto ? "automático" : "você gerou", '<span class="tag ' + (SAI_TAG[x.status] || "neutral") + '">' + esc(x.status_txt) + "</span>" + (x.resposta_em ? "<small>resposta em " + dt(x.resposta_em) + "</small>" : x.copiado_em ? "<small>copiado em " + dt(x.copiado_em) + "</small>" : ""),
      '<button class="btn sm" data-saio="' + esc(x.id) + '">Abrir</button>']), "Nenhum relatório ainda.");
  }
  // 0.32.53: a resposta do ChatGPT também pode vir de um arquivo (.md/.txt), lido aqui no navegador
  document.addEventListener("change", async (ev) => { if (ev.target.id !== "staiF") return; const fl = ev.target.files && ev.target.files[0]; if (!fl) return;
    if (fl.size > 4 * 1024 * 1024) { toast("Arquivo grande demais (máx. 4 MB)."); return; }
    $("staiR").value = await fl.text(); $("staiRM").textContent = "Arquivo " + fl.name + " carregado · clique em Salvar resposta"; ev.target.value = ""; });
  async function openStudyAi(id) {
    const r = await BB.api("/api/pump/study/ai/reports/" + encodeURIComponent(id)); if (r.error) { toast(r.error); return; }
    STAI_ID = r.id; $("staiT").value = r.texto || ""; $("staiR").value = r.resposta || ""; $("staiRM").textContent = "";
    $("staiMT").textContent = "Relatório " + r.id + " · " + (r.carteiras || []).length + " carteira(s)"; $("staiMS").textContent = r.status_txt;
    $("staiAn").hidden = !r.analise; $("staiAnT").textContent = r.analise || ""; $("staiM").hidden = false; loadStudyAi();
  }
  // 0.32.220 (pedido do dono): quantas requisições de cada API esta moeda gastou desde que a posição abriu
  const nreq = (v) => v >= 100 ? f(v, 0) : v >= 10 ? f(v, 1) : f(v, 2);
  function apiUsedHtml(u, fechada) {
    const L = (u && u.apis) || [];
    if (!L.length) return '<span class="muted">nenhuma consulta contada ainda' + (u && u.parcial ? " (o servidor reiniciou depois que abriu)" : "") + "</span>";
    const tot = L.reduce((s, x) => s + (x.requisicoes || 0), 0);
    return '<div class="apiuse"><b>' + nreq(tot) + " requisições" + (fechada ? " no total" : " até agora") + "</b>" +
      L.map((x) => '<div class="apiuse-r"><span>' + esc(x.api) + "</span><span><b>" + nreq(x.requisicoes) + "</b> req." + (x.creditos ? " · " + nreq(x.creditos) + " créditos" : "") + "</span></div>").join("") +
      '<small class="muted">Uma consulta que olha várias moedas juntas (ex.: o preço da curva de 40 moedas de uma vez) conta só a parte desta moeda. Entra preço a cada ~1 s, mercado (DexScreener), cotação (Jupiter), detentores, risco e a compra e venda REAL.' + (u.parcial ? " O servidor reiniciou depois que abriu: conta só desde o reinício." : "") + "</small></div>";
  }
  function openPosDet(id, refresh) {
    const P = POS_DET && POS_DET.list.find((p) => String(p.id) === String(id));
    if (!P) { if (!refresh) toast("Essa posição já fechou."); $("posM").hidden = true; POS_ID = null; return; }
    POS_ID = id;
    const p = P, row = (k, v) => "<tr><td><b>" + k + "</b></td><td>" + v + "</td></tr>";
    $("posMT").innerHTML = (p.real ? '<span class="tag real">REAL</span> ' : '<span class="tag sim">FICTÍCIA</span> ') + esc(p.symbol || "") ;
    $("posMS").textContent = "aberta " + dt(p.opened_at) + " · origem: " + whoLabel(p);
    $("posMB").innerHTML = '<div class="kpis" style="margin:4px 0 12px">' +
      [["Ganho agora", p.pnl_now_sol == null ? "–" : sg(p.pnl_now_sol), p.pnl_now_pct == null ? "" : f(p.pnl_now_pct, 1) + "% do investido (já vendido + valor de agora, com taxas)"],
       ["Investido", s4(p.sol_in) + " SOL", ""], ["Vale agora", p.value_sol == null ? "–" : s4(p.value_sol) + " SOL", "o que ainda segura, se vendesse agora"],
       ["Já vendido", s4(p.proceeds || 0) + " SOL", (p.sells || []).length + " venda(s) parcial(is)"]]
        .map(([l, v, s]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("") + "</div>" +
      '<div class="tbl-wrap"><table class="systbl"><tbody>' +
      row("Token", pfM(p.mint, p.symbol) + (p.venue_in ? " · " + esc(p.venue_in) : "") + (p.mcap_in ? " · mcap na entrada " + f(p.mcap_in, 0) + " SOL" : "") + (p.mcap_now ? " · agora " + f(p.mcap_now, 0) + " SOL" : "")) +
      row("Origem", pfW(p.wallet, p) + thBtn(p, "Ver resultados deste trader")) +
      row("Por que entrou", esc(p.entrou_porque || (p.auto && p.auto !== true ? p.auto : "–"))) +
      row("Preço de entrada", ex(p.price_in) + (p.trader_price ? " · trader " + ex(p.trader_price) : "") + (p.lag_s != null ? " · atraso " + f(p.lag_s, 1) + " s" : "")) +
      row("Preço agora", ex(p.price_now || p.price_in) + (p.price_at ? " · há " + agoT(p.price_at) : "")) +
      row("Variação (o que segura)", pc(p.chg_pct) + (p.best_pct != null ? " · melhor " + pc(p.best_pct) : "") + (p.worst_pct != null ? " · pior " + pc(p.worst_pct) : "")) +
      row("Taxas pagas", p.fees_sol == null ? "–" : s4(p.fees_sol) + " SOL") +
      row("Nota da entrada", p.score == null ? "–" : f(p.score, 0) + " / 100") +
      row("Volume do token", POS_DET.vol(p)) +
      row("Vendas", POS_DET.soldCell(p)) +
      row("Stop móvel", p.trail_peak != null ? "ligado · pico " + pc(p.trail_peak) + " · sai em +" + f(p.trail_exit, 1) + "%" : "ainda não ligou") +
      row("Tempo de saída e regras desta posição", POS_DET.left(p)) +
      row("Antes da entrada (15 min)", p.antes ? "entrou a " + f(p.antes.pos_pct, 0) + "% da faixa (0% = fundo, 100% = topo) · tinha subido " + (p.antes.subiu_antes_pct == null ? "–" : pc(p.antes.subiu_antes_pct)) + " desde o mínimo" : "sem dado (o token não era acompanhado antes da compra)") +
      row("Consultas às APIs", apiUsedHtml(p.api, false)) +
      row("Fotos a cada 15 min", (p.snaps || []).length ? (p.snaps || []).map((x) => x.min + " min: " + (x.chg == null ? "–" : (x.chg > 0 ? "+" : "") + f(x.chg, 1) + "%") + (x.best != null ? " (pico " + f(x.best, 0) + "%)" : "")).join(" · ") : "a primeira foto sai com 15 min de posição") +
      "</tbody></table></div>";
    if ($("posM").hidden) { $("posM").hidden = false; $("posMX").focus(); }
  }
  // 0.32.26 (pedido do dono): ao lado de cada botão Comprar, diz se já tem a moeda na fictícia/real e leva até ela em Posições
  function markBought() {
    const pos = (D && D.positions) || [];
    document.querySelectorAll("[data-buy]").forEach((b) => {
      const m = b.dataset.buy, sim = pos.some((p) => p.mint === m && !p.real), real = pos.some((p) => p.mint === m && p.real);
      const key = (sim ? "s" : "") + (real ? "r" : "") + (pos.some((p) => p.mint === m && p.origem === "barrado") ? "a" : "");
      let tag = b.nextElementSibling && b.nextElementSibling.classList.contains("bought") ? b.nextElementSibling : null;
      if (!key) { if (tag) tag.remove(); return; }
      if (tag && tag.dataset.k === key) return;
      if (!tag) { tag = document.createElement("span"); tag.className = "bought"; b.after(tag); }
      tag.dataset.k = key;
      const auto = pos.some((p) => p.mint === m && !p.real && p.origem === "barrado");
      tag.innerHTML = (sim ? '<a href="#posicoes" class="tag ' + (auto ? "barr" : "sim") + '" data-gopos="' + esc(m) + '" data-gomode="sim" title="Ver esta moeda em Posições (fictícia)">' + (auto ? "✓ AUTO na FICTÍCIA ›" : "✓ na FICTÍCIA ›") + "</a>" : "") +
        (real ? ' <a href="#posicoes" class="tag real" data-gopos="' + esc(m) + '" data-gomode="real" title="Ver esta moeda em Posições (real)">✓ na REAL ›</a>' : "");
    });
  }
  setInterval(() => { try { markBought(); } catch (e) { /* nunca derruba o painel */ } }, 1500);
  const scoreTag = (d) => { if (!d || d.score == null) return "–";
    const c = d.score >= 70 ? "win" : d.score >= 45 ? "neutral" : "loss";
    return '<span class="tag ' + c + '" title="70% acerto (ajustado para poucos tokens) + 30% quanto do dinheiro foi ganho · base ' + d.score_base + ' tokens fechados">' + d.score + "</span>"; };
  // 0.32.14: "copiando" diz em qual carteira (só fictícia ou real + fictícia) e leva ao quadro "Seu resultado copiando"
  const copyState = (w) => { const y = D && (D.followed || []).find((z) => z.wallet === w); if (!y) return null;
    return y.ia_sim || !(D.real || {}).enabled || !((cfg() || {}).pump_real_mirror ?? true) ? "sim" : "both"; };
  const copyTag = (st) => '<a href="#estudo" class="tag win" data-gomine="1" title="Ir para Seu resultado copiando">' +
    (st === "both" ? "copiando · REAL e FICTÍCIA" : "copiando · só FICTÍCIA") + " ↓</a>";
  function openSaRate(valor) {
    // 0.32.16 (pedido do dono): carteiras julgadas que têm esta característica, com a nota
    const seen = new Set();
    const rows = SA_LOG.map((x, i) => [x, i]).filter(([x]) => (x.acao === "aprovou" || x.acao === "descartou") && (x.features || []).includes(valor) && !seen.has(x.wallet) && seen.add(x.wallet));
    $("saMT").textContent = valor;
    $("saMS").textContent = rows.filter(([x]) => x.acao === "aprovou").length + " aprovadas · " + rows.filter(([x]) => x.acao === "descartou").length + " descartadas · em ordem da nota · últimas 60 decisões";
    $("saMB").innerHTML = '<div class="tbl-wrap"><table id="saLT"></table></div>';
    table("saLT", ["Nota", "Carteira", "Decisão", "Resumo", "Por quê", ""], rows.map(([x, i]) => { const d = x.digest || {}, st = copyState(x.wallet);
      return [scoreTag(d), pfW(x.wallet, x), '<span class="tag ' + (x.acao === "aprovou" ? "win" : "loss") + '">' + esc(x.acao) + "</span>",
        x.digest ? (d.n_acertos || 0) + " acertos · " + (d.n_erros || 0) + " erros" + (d.pump_pct == null ? "" : " · " + d.pump_pct + "% pump.fun") : '<span class="muted">sem histórico</span>',
        '<span class="wrapcell">' + esc(x.motivo || "") + "</span>", '<span class="nowrap"><button class="btn sm" data-sadet="' + i + '">Ver tudo</button>' + (st ? " " + copyTag(st) : "") + "</span>"]; }),
      "Nenhuma carteira julgada com esta característica nas últimas 60 decisões.");
    $("saM").hidden = false; $("saMX").focus();
  }
  function openSaList(acao) {
    const NOME = { adicionou: "Adicionadas", aprovou: "Aprovadas", descartou: "Descartadas" }, seen = new Set();
    const rows = SA_LOG.map((x, i) => [x, i]).filter(([x]) => x.acao === acao && !seen.has(x.wallet) && seen.add(x.wallet));
    $("saMT").textContent = (NOME[acao] || acao) + " pela IA";
    $("saMS").textContent = rows.length + " carteiras · em ordem da nota · últimas 60 decisões";
    $("saMB").innerHTML = '<div class="tbl-wrap"><table id="saLT"></table></div>';
    table("saLT", ["Nota", "Carteira", "Resumo", "Quando", "Por quê", ""], rows.map(([x, i]) => { const d = x.digest || {}, st = copyState(x.wallet);
      return [scoreTag(d), pfW(x.wallet, x), x.digest ? (d.n_acertos || 0) + " acertos · " + (d.n_erros || 0) + " erros" + (d.pump_pct == null ? "" : " · " + d.pump_pct + "% pump.fun") : '<span class="muted">sem histórico</span>',
        dt(x.em), '<span class="wrapcell">' + esc(x.motivo || "") + "</span>", '<span class="nowrap"><button class="btn sm" data-sadet="' + i + '">Ver tudo</button>' + (st ? " " + copyTag(st) : "") + "</span>"]; }),
      "Nenhuma carteira nesta lista.");
    $("saM").hidden = false; $("saMX").focus();
  }
  function openSaDet(i) {
    const x = SA_LOG[i]; if (!x) return;
    const d = x.digest || {}, fx = x.facts || {}, [ok] = digestCells(x.digest), fc = factsCells(fx), u = d.unit === "SOL" ? " SOL" : "";
    const money = (v) => d.unit === "US$" ? "$" + f(v, 0) : s4(v) + " SOL";
    $("saMT").innerHTML = "Carteira " + pfW(x.wallet, x);
    $("saMS").textContent = x.acao + " em " + dt(x.em);
    $("saMB").innerHTML = '<div class="kpis" style="margin:4px 0 12px">' +
      [["Nota geral", d.score == null ? "–" : d.score + " / 100", d.score_base ? "base " + d.score_base + " tokens fechados" : "sem tokens fechados"],
       ["Acertos × erros", (d.n_acertos || 0) + " × " + (d.n_erros || 0), d.ganho != null ? "ganhou " + money(d.ganho) + " · perdeu " + money(d.perda) : ""],
       ["Na pump.fun", d.pump_pct == null ? "–" : d.pump_pct + "%", d.ops ? d.pump_ops + " de " + d.ops + " operações vistas" : ""],
       ["Última operação", d.ultima_op ? hms(Math.max(0, Date.now() / 1000 - d.ultima_op)) + " atrás" : "–", ""],
       ["Existe há", fc[0], ""], ["Saldo", fc[1], "SOL + USDC/USDT"], ["Transações", fc[2], ""], ["Tokens criados", fc[3], "os que a Base viu"]]
        .map(([l, v, s]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("") + "</div>" +
      '<div class="decbox ' + (x.acao === "aprovou" ? "ok" : x.acao === "descartou" ? "bad" : "") + '"><b>Por que ' + esc(x.acao) + ":</b> " + esc(x.motivo || "–") + "</div>" +
      '<div class="help"><p><b>Nota × decisão:</b> a nota mede a própria carteira (acertos, erros e quanto ganhou). A decisão da IA mede se <b>você copiando</b> teria ganho, já com o seu atraso, taxas e slippage. Por isso uma carteira com nota alta pode ser descartada: ela ganha, mas entra e sai rápido demais para quem copia chegar a tempo.</p>' +
      "<p>A nota junta o acerto (70%, ajustado para não dar nota alta com poucos tokens) e quanto do dinheiro movido foi ganho (30%). 70 ou mais = boa; abaixo de 45 = fraca.</p></div>" +
      (copyState(x.wallet) ? "<p>" + copyTag(copyState(x.wallet)) + "</p>" : "") +
      '<div class="tokcol">' + (ok || "") + "</div>" +
      (x.acao === "aprovou" && x.no_estudo ? '<p style="margin-top:12px"><button class="btn sm" data-stc="' + esc(x.wallet) + '">Copiar esta carteira</button></p>' : "");
    $("saM").hidden = false; $("saMX").focus();
  }
  const FACTS_H = ["Existe há", "Saldo (US$)", "Transações", "Tokens criados"];
  // 0.32.10 (pedido do dono): tokens que a carteira acertou/errou, com link, e quanto ela opera na pump.fun
  const tkLink = (x) => { const name = esc(x.symbol || (x.mint || "").slice(0, 6)), val = (x.realized > 0 ? "+" : "") + (x.unit === "US$" ? "$" + f(x.realized, 0) : s4(x.realized) + " SOL");
    const url = x.pump ? "https://pump.fun/coin/" + encodeURIComponent(x.mint) : "https://dexscreener.com/solana/" + encodeURIComponent(x.mint);
    return '<a href="' + url + '" target="_blank" rel="noopener" title="' + esc(x.mint) + (x.pump ? " · token da pump.fun" : " · fora da pump.fun") + '">' + name + "</a>" +
      (x.pump ? ' <span class="tag win mini">pump.fun</span>' : ' <span class="tag neutral mini">outra DEX</span>') + ' <span class="' + (x.realized >= 0 ? "up" : "down") + '">' + val + "</span>" +
      (x.sig ? ' <a href="https://solscan.io/tx/' + encodeURIComponent(x.sig) + '" target="_blank" rel="noopener" title="última transação dela neste token">tx</a>' : ""); };
  const digestCells = (d) => { if (!d) return ['<span class="muted">sem histórico ainda</span>', "–", "–"];
    const ok = (d.acertos || []).map(tkLink).join("<br>"), bad = (d.erros || []).map(tkLink).join("<br>");
    return ['<span class="wrapcell">' + (ok ? "<b>Acertou " + d.n_acertos + "</b><br>" + ok : "nenhum acerto visto") + (bad ? "<br><b>Errou " + d.n_erros + "</b><br>" + bad : "") + "</span>",
      d.pump_pct == null ? "–" : '<span title="' + d.pump_ops + " de " + d.ops + ' operações vistas em tokens da pump.fun">' + d.pump_pct + "% na pump.fun</span>" + (d.pump_pct < 50 ? '<br><small class="muted">opera mais fora</small>' : ""),
      d.ultima_op ? hms(Math.max(0, Date.now() / 1000 - d.ultima_op)) + " atrás" : "–"]; };
  const pfM = (m, s) => '<a href="https://pump.fun/coin/' + encodeURIComponent(m) + '" target="_blank" rel="noopener" title="' + esc(m) + '">' + esc(s || m.slice(0, 6)) + "</a>" +
    '<button class="tkinfo" data-tk="' + esc(m) + '" title="Ficha do token">i</button>';
  const tx = (sig) => (sig ? '<a href="https://solscan.io/tx/' + encodeURIComponent(sig) + '" target="_blank" rel="noopener">tx</a>' : "");
  const btn = (label, act, data, extra) => '<button class="btn sm ' + (extra || "") + '" data-act="' + act + '"' + Object.entries(data || {}).map(([k, v]) => " data-" + k + '="' + esc(v) + '"').join("") + ">" + label + "</button>";
  // 0.32.582 (pedido do dono, 01/12): botão "Saída automática" (verde ON / vermelho OFF) de uma posição aberta; com ela OFF aparece
  // o "Vender agora" — nenhuma regra vende, só você. Usado no BOOST e nas Posições.
  const autoCtl = (p, semVender) => { if (!p || p.selling) return p && p.selling ? '<span class="tag pause">Vendendo…</span>' : "";
    const off = !!p.manual_exit;
    return '<span class="autoctl" data-novo-ate="2026-12-15">' + btn("Saída automática: " + (off ? "OFF" : "ON"), "prule", { id: p.id, regra: "auto", on: off ? 1 : 0 }, off ? "tgl sw off" : "tgl sw on") +
      (off ? (semVender ? "" : btn("Vender agora", "close", { id: p.id, real: p.real ? 1 : 0, frac: 1 }, "pill no")) +
        '<small class="muted autowhy">' + (p.manual_hold_why ? "segurando: a regra pediu saída (" + esc(String(p.manual_hold_why).slice(0, 90)) + ")" : "só vende quando você mandar") + "</small>" : "") + "</span>"; };
  const st = (on, real) => '<span class="st ' + (on ? (real ? "real" : "on") : "off") + '">' + (on ? "ON" : "OFF") + "</span>";

  // 0.31.54 (pedido do dono: "os horários estão fora de ordem, deixe todos do mais novo para o mais velho"): toda tabela
  // com coluna de data/hora (Fechou, Entrou, Entrada, Quando, Hora, Dia…) sai ordenada do mais recente para o mais antigo
  const TCOL = /^(fechou|fechada|entrou|entrada|sa[ií]da|saiu|quando|hora|data|dia|abriu|aceita|desde|em)\b/i;
  function timeKey(html) {
    const s = String(html == null ? "" : html).replace(/<[^>]*>/g, " ");
    let m = s.match(/(\d{2})\/(\d{2})(?:\/(\d{4}))?,?\s+(\d{2}):(\d{2})(?::(\d{2}))?/);
    const now = new Date();
    if (m) { let y = m[3] ? +m[3] : now.getFullYear(); if (!m[3] && +m[2] > now.getMonth() + 2) y--; return new Date(y, +m[2] - 1, +m[1], +m[4], +m[5], +(m[6] || 0)).getTime(); }
    m = s.match(/(\d{2})\/(\d{2})\/(\d{4})/);
    if (m) return new Date(+m[3], +m[2] - 1, +m[1]).getTime();
    m = s.match(/(\d{2})-(\d{2})-(\d{2})/);
    if (m && /^\s*\d{4}-/.test(s)) { const d = new Date(s.trim().slice(0, 10)); if (!isNaN(d)) return d.getTime(); }
    m = s.match(/\b(\d{2}):(\d{2})(?::(\d{2}))?\b/);
    if (m) return (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0));
    return null;
  }
  function byTimeDesc(head, rows) {
    const col = head.findIndex((h) => TCOL.test(String(h).replace(/<[^>]*>/g, "").trim()));
    if (col < 0 || rows.length < 2) return rows;
    const keys = rows.map((r) => timeKey(r[col]));
    if (keys.filter((k) => k != null).length < Math.ceil(rows.length / 2)) return rows;
    return rows.map((r, i) => [r, keys[i], i]).sort((a, b) => (b[1] == null ? -Infinity : b[1]) - (a[1] == null ? -Infinity : a[1]) || a[2] - b[2]).map((x) => x[0]);
  }
  // Indicador "Carregando" (grade animada + cronômetro). Só redesenha se o texto mudou, então a onda não reinicia.
  function busy(id, label) {
    const el = typeof id === "string" ? $(id) : id; if (!el) return;
    const cur = el.querySelector('.lattice-loader[data-status="working"]');
    if (cur && cur.dataset.lbl === label) return;
    el.innerHTML = BB.loader(label);
  }
  function table(id, head, rows, empty) {
    const el = $(id); if (!el) return;
    if (!rows.length) { el.innerHTML = '<tr><td class="empty" colspan="' + head.length + '">' + (empty || "Nada por aqui ainda.") + "</td></tr>"; return; }
    rows = byTimeDesc(head, rows);
    // 0.32.130 (pedido do dono: sem rolagem lateral): cada célula leva o nome da coluna (data-l); no celular a linha vira um cartão
    const lab = head.map((h) => esc(String(h == null ? "" : h).replace(/<[^>]*>/g, "").trim()));
    el.innerHTML = "<thead><tr>" + head.map((h) => "<th>" + h + "</th>").join("") + "</tr></thead><tbody>" + rows.map((r) => "<tr>" + r.map((c, i) => '<td data-l="' + (lab[i] || "") + '">' + (c == null ? "" : c) + "</td>").join("") + "</tr>").join("") + "</tbody>";
  }
  // 0.32.130: tabelas montadas fora de table() também ganham o nome da coluna em cada célula
  function labelTables(root) {
    (root || document).querySelectorAll("table").forEach((t) => {
      const ths = t.querySelectorAll("thead th"); if (!ths.length) return;
      const L = Array.from(ths).map((th) => th.textContent.trim());
      t.querySelectorAll("tbody tr").forEach((tr) => Array.from(tr.children).forEach((td, i) => { if (td.tagName === "TD" && !td.hasAttribute("data-l")) td.setAttribute("data-l", L[i] || ""); }));
    });
  }
  // tabela que não cabe na largura do cartão (mesmo com o texto quebrando) vira cartões: classe tcard
  function fitTables() {
    if (window.innerWidth <= 860) return;                       // no celular o CSS já faz todas virarem cartões
    document.querySelectorAll(".view:not([hidden]) table:not(.nocard), .modal:not([hidden]) table:not(.nocard)").forEach((t) => {
      const box = t.parentElement; if (!box || !box.clientWidth) return;
      t.classList.remove("tcard");
      if (t.scrollWidth > box.clientWidth + 2) t.classList.add("tcard");
    });
  }
  window.addEventListener("resize", () => requestAnimationFrame(fitTables));
  let LT_Q = false;
  new MutationObserver(() => { if (LT_Q) return; LT_Q = true; requestAnimationFrame(() => { LT_Q = false; labelTables(); fitTables(); }); }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden"] });
  const IC = {
    wallet: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="6" width="18" height="14" rx="2"/><path d="M16 13h2M3 10h18"/></svg>',
    pnl: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 17l6-6 4 4 8-8"/><path d="M14 7h7v7"/></svg>',
    pos: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M16 7V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v2"/></svg>',
    tr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M4 4v6h6"/><path d="M4.5 15A8 8 0 1 0 6 6.5L4 10"/></svg>',
    hit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/></svg>',
    usr: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4a3.5 3.5 0 0 1 0 7M21.5 20a6.5 6.5 0 0 0-4-6"/></svg>',
    mon: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M3 12h4l3-8 4 16 3-8h4"/></svg>',
  };
  function kpis(id, items) {
    const el = $(id); if (!el) return;
    el.innerHTML = items.map((x) => '<div class="kpi' + (x[5] ? ' kpiclick" role="button" tabindex="0" data-kpi="' + x[5] + '"' : '"') + '><div class="k"><span>' + x[0] + "</span>" + (x[3] ? IC[x[3]] : "") + '</div><div class="v ' + (x[4] || "") + '">' + x[1] + '</div><div class="d">' + (x[2] || "&nbsp;") + "</div></div>").join("");
  }
  // Novidades ficam marcadas em verde ("NOVO") até a data de data-novo-ate (AAAA-MM-DD); depois somem sozinhas.
  function marcarNovos() {
    const hoje = new Date().toISOString().slice(0, 10);
    document.querySelectorAll("[data-novo-ate]").forEach((el) => el.classList.toggle("novo", el.dataset.novoAte >= hoje));
  }
  marcarNovos();
  // ------------------------------------------------------------------ relatórios (/api/pump/reports)
  let REP_DAYS = 7, REP_AT = 0, REP_MODE = null;
  // convites de configuração (0.31.17): "usuário X quer compartilhar a configuração dele" no topo do painel
  // 0.31.31 (pedido do dono em 2026-10-27): cada quadro de opções diz se está usando a configuração de outro usuário,
  // conferindo AGORA cada valor (idêntica ou mudou depois), com "Ver o que mudou" (antes de aceitar → enviado → agora).
  let APPLIED = [];
  // 0.31.37 (pedido do dono em 2026-10-27): "você tem N usuários usando a sua configuração · ver usuários"
  // 0.31.40 (pedido do dono em 2026-10-27): no Explorar, a chance de fazer os mesmos trades da conta copiada e os
  // trades depois da cópia com o horário de cada um e a diferença
  let XC = { r: null, f: "comum" };
  async function loadExCopy() {
    const o = APPLIED.find((a) => Object.keys(a.valores || {}).some((k) => k.startsWith("pump_ex_auto_") || k.startsWith("pump_ar_")));
    if (!o || !$("exCopyCard")) { if ($("exCopyCard")) $("exCopyCard").hidden = true; return; }
    const mode = realMode(); XC.mode = mode;
    const r = await BB.api("/api/pump/compare/" + encodeURIComponent(o.id) + "?origem=explorar&real=" + (mode ? 1 : 0));
    if (r.error || mode !== realMode()) { if (r.error) $("exCopyCard").hidden = true; return; }
    XC.r = r; $("exCopyCard").hidden = false; renderExCopy();
  }
  const difT = (s) => s == null ? "–" : (s === 0 ? "mesmo segundo" : (s > 0 ? "você " : "você ") + hms(Math.abs(s)) + (s > 0 ? " depois" : " antes"));
  const hora = (iso) => iso ? new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–";
  function renderExCopy() {
    const r = XC.r; if (!r) return;
    const x = r.x, y = r.y, c = r.chance || {}, pct = (v) => v == null ? "–" : f(v, 0) + "%";
    $("exCopyT").textContent = "Configuração copiada de " + x.nome + ": você × " + x.nome + (r.real ? " · carteira REAL" : " · carteira fictícia");
    $("exCopyS").textContent = "desde " + dt(r.desde) + " · só compras automáticas do Explorar · " + (r.drift_y.length ? "a sua mudou em " + r.drift_y.length + " opção(ões) depois" : "a sua continua idêntica");
    const at = (r.comum || []).filter((m) => m.atraso_s != null).map((m) => m.atraso_s).sort((a, b) => a - b), med = at.length ? at[Math.floor(at.length / 2)] : null;
    kpis("exCopyK", [["Chance de fazer os mesmos trades", pct(c.de_x_que_y_fez), (c.em_comum || 0) + " de " + (c.tokens_x || 0) + " tokens de " + esc(x.nome) + " você também fez", "hit"],
      ["Você fez e " + esc(x.nome) + " também", pct(c.de_y_que_x_fez), (c.em_comum || 0) + " de " + (c.tokens_y || 0) + " dos seus", "tr"],
      [esc(x.nome) + " depois da cópia", sg(x.pnl_sol), x.trades + " trades · acerto " + (x.acerto == null ? "–" : f(x.acerto * 100, 0) + "%"), "pnl"],
      ["Você depois da cópia", sg(y.pnl_sol), y.trades + " trades · acerto " + (y.acerto == null ? "–" : f(y.acerto * 100, 0) + "%"), "pnl"],
      ["Diferença de horário (mediana)", med == null ? "–" : difT(med), "na entrada, nos tokens que os dois fizeram", "mon"]]);
    document.querySelectorAll("#exCopyF button").forEach((b) => b.classList.toggle("on", b.dataset.xcf === XC.f));
    if (XC.f === "comum") {
      table("exCopyTbl", ["Token", "Entrada " + esc(x.nome), "Sua entrada", "Diferença na entrada", "Saída " + esc(x.nome), "Sua saída", "Diferença na saída", "Resultado " + esc(x.nome), "Seu resultado"],
        (r.comum || []).map((m) => [pfM(m.mint, m.token), esc(hora(m.abriu_x)), esc(hora(m.abriu_y)), esc(difT(m.atraso_s)), esc(hora(m.fechou_x)), esc(hora(m.fechou_y)), esc(difT(m.saida_dif_s)),
          sg(m.pnl_x) + (m.pct_x == null ? "" : "<small>" + pc(m.pct_x) + "</small>"), sg(m.pnl_y) + (m.pct_y == null ? "" : "<small>" + pc(m.pct_y) + "</small>")]), "Nenhum token que os dois fizeram depois da cópia ainda.");
    } else {
      const L = XC.f === "x" ? r.so_x : r.so_y, who = XC.f === "x" ? x.nome : "você";
      table("exCopyTbl", ["Token", "Entrada (" + esc(who) + ")", "Saída", "Resultado", "Motivo da saída", XC.f === "x" ? "Por que você não entrou" : "Por que " + esc(x.nome) + " não entrou"],
        (L || []).map((g) => [pfM(g.mint, g.token), esc(hora(g.abriu_iso)), esc(hora(g.fechou_iso)), sg(g.pnl_sol), esc((g.motivos || []).join("; ")), '<b style="color:var(--warn)">' + esc(g.por_que_nao || "–") + "</b>"]),
        XC.f === "x" ? "Você fez todos os trades que " + esc(x.nome) + " fez." : "Nenhum trade só seu.");
    }
  }
  async function loadConfigUsers() {
    let r; try { r = await BB.api("/api/pump/config/users"); } catch (e) { return; }
    const L = (r && r.users) || [], idn = L.filter((u) => u.identica).length;
    document.querySelectorAll("[data-cfgusers]").forEach((box) => {
      box.hidden = !L.length; if (!L.length) return;
      box.querySelector("[data-cfgu-t]").textContent = "Você tem " + L.length + (L.length === 1 ? " usuário usando" : " usuários usando") + " a sua configuração";
      box.querySelector("[data-cfgu-s]").textContent = idn + " com a configuração idêntica à sua agora · " + (L.length - idn) + " mudaram alguma opção depois";
      box.querySelector("[data-cfgu-list]").innerHTML = '<div class="tbl-wrap"><table><thead><tr><th>Usuário</th><th>O que copiou</th><th>Desde</th><th>Situação agora</th></tr></thead><tbody>' +
        L.map((u) => "<tr><td>" + esc(u.nome) + "</td><td>" + esc(u.parte || "") + " · " + u.opcoes + " opções</td><td>" + esc(dt(u.em)) + "</td><td>" +
          (u.mudou == null ? '<span class="tag neutral">sem dados agora</span>' : u.identica ? '<span class="tag win">Idêntica à sua</span>' : '<span class="tag pause">Mudou ' + u.mudou + (u.mudou === 1 ? " opção" : " opções") + "</span>") + "</td></tr>").join("") +
        "</tbody></table></div>";
    });
  }
  async function loadApplied() {
    try { const r = await BB.api("/api/pump/config/applied"); APPLIED = (r && r.applied) || []; } catch (e) { return; }
    renderApplied();
    if (VIEW === "explorar") loadExCopy();
  }
  // 0.32.533: mesma lista do servidor (PumpHub.REAL_SHARE): regras da REAL que entram no comparar/copiar
  const REAL_SHARE_JS = ["pump_real_exact", "pump_real_full_mirror", "pump_real_need_win", "pump_real_no_curve", "pump_real_min_age_min", "pump_real_daily_loss_sol", "pump_real_slippage_pct", "pump_real_jito_tip_sol", "pump_sg_real"];
  const cfgEq = (a, b) => (typeof a === "number" || typeof b === "number") && a !== "" && b !== "" && a != null && b != null && !isNaN(+a) && !isNaN(+b) ? Math.abs(+a - +b) < 1e-9 : String(a) === String(b);
  const cfgNow = (k) => { const c = cfg(); return isAutoCfg(k) ? autoValue(k, c) : c[k]; };
  function cardKeys(card) { return [...new Set([...card.querySelectorAll("[data-cfg],[data-toggle]")].map((e) => e.dataset.cfg || e.dataset.toggle))]; }
  function appliedFor(keys) {
    for (const o of APPLIED) { const ks = keys.filter((k) => Object.prototype.hasOwnProperty.call(o.valores, k)); if (ks.length) return [o, ks]; }
    return [null, []];
  }
  function renderApplied() {
    document.querySelectorAll('[data-view="carteiras"] .card, [data-view="explorar"] .card').forEach((card, i) => {
      const h = card.querySelector(":scope > header > div"); if (!h || card.id === "allCfgCard") return;
      let el = h.querySelector(".cfgfrom");
      const [o, ks] = APPLIED.length ? appliedFor(cardKeys(card)) : [null, []];
      if (!o) { if (el) el.remove(); return; }
      const diff = ks.filter((k) => !cfgEq(cfgNow(k), o.valores[k])).length, quem = o.de || "outro usuário";
      // 0.32.533: opções deste quadro que podem vir na cópia mas ainda não vieram (as regras da REAL liberadas agora)
      const falta = cardKeys(card).filter((k) => REAL_SHARE_JS.includes(k) && !Object.prototype.hasOwnProperty.call(o.valores, k));
      const html = (diff ? '<span class="cfgdot diff"></span>Baseada na configuração de <b>' + esc(quem) + "</b> · " + diff + " de " + ks.length + (diff === 1 ? " opção mudou" : " opções mudaram") + " depois"
        : '<span class="cfgdot ok"></span>Você está usando a configuração <b>idêntica</b> à de <b>' + esc(quem) + "</b> (" + ks.length + " opções conferidas agora)") +
        ' · aceita em ' + esc(dt(o.em)) + ' <button class="btn sm" data-cfgdiff="' + o.id + '" data-card="' + i + '">Ver o que mudou</button>' +
        (diff ? '<span class="cfgask">Sua configuração ainda está diferente da de <b>' + esc(quem) + '</b>. Quer deixar idêntica?</span><button class="btn sm primary" data-cfgsync="' + o.id + '"' + (falta.length ? ' data-extra="' + esc(falta.join(",")) + '"' : "") + '>Aplicar idêntica</button>' : "") +
        (!diff && falta.length ? '<span class="cfgask">' + falta.length + (falta.length === 1 ? " opção deste quadro ainda não vem" : " opções deste quadro ainda não vêm") + " de <b>" + esc(quem) + '</b> (regras da REAL).</span><button class="btn sm primary" data-cfgsync="' + o.id + '" data-extra="' + esc(falta.join(",")) + '">Trazer também</button>' : "");
      if (!el) { el = document.createElement("div"); el.className = "cfgfrom"; h.appendChild(el); }
      if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; el.classList.toggle("diff", !!diff); }
    });
  }
  function openCfgDiff(id, idx) {
    const o = APPLIED.find((x) => String(x.id) === String(id)); if (!o) return;
    const card = [...document.querySelectorAll('[data-view="carteiras"] .card, [data-view="explorar"] .card')][+idx];
    const keys = card ? cardKeys(card) : Object.keys(o.valores), ks = keys.filter((k) => Object.prototype.hasOwnProperty.call(o.valores, k));
    const fora = keys.filter((k) => !ks.includes(k)), quem = o.de || "outro usuário", antes = o.antes || {};
    const rows = ks.map((k) => {
      const now = cfgNow(k), igual = cfgEq(now, o.valores[k]), tinha = Object.prototype.hasOwnProperty.call(antes, k);
      const mudouAoAceitar = tinha ? !cfgEq(antes[k], o.valores[k]) : null;
      const sit = !igual ? '<span class="tag pause">Você mudou depois</span>' : mudouAoAceitar === false ? '<span class="tag sim">Já era igual</span>' : '<span class="tag win">Igual ao enviado</span>';
      return [esc(cfgLabel(k)), tinha ? esc(cfgVal(k, antes[k])) : '<span class="muted">não guardado</span>', esc(cfgVal(k, o.valores[k])), "<b>" + esc(cfgVal(k, now)) + "</b>", sit];
    });
    const nDiff = ks.filter((k) => !cfgEq(cfgNow(k), o.valores[k])).length, nMud = ks.filter((k) => Object.prototype.hasOwnProperty.call(antes, k) && !cfgEq(antes[k], o.valores[k])).length;
    $("cfgDiffT").textContent = "Configuração de " + quem;
    $("cfgDiffS").textContent = (o.parte || "") + " · aceita em " + dt(o.em);
    $("cfgDiffB").innerHTML = '<div class="kpis" style="margin:4px 0 12px"><div class="kpi"><div class="l">Opções do convite neste quadro</div><div class="v">' + ks.length + '</div></div>' +
      '<div class="kpi"><div class="l">Mudaram ao aceitar</div><div class="v">' + (Object.keys(antes).length ? nMud : "–") + '</div></div>' +
      '<div class="kpi"><div class="l">Iguais ao enviado agora</div><div class="v ' + (nDiff ? "" : "up") + '">' + (ks.length - nDiff) + '</div></div>' +
      '<div class="kpi"><div class="l">Você mudou depois</div><div class="v ' + (nDiff ? "down" : "") + '">' + nDiff + "</div></div></div>" +
      '<div class="tbl-wrap"><table id="cfgDiffTbl"></table></div>' +
      (fora.length ? '<p class="muted" style="margin-top:10px">Não vieram no convite (continuam suas): ' + esc(fora.map(cfgLabel).join(" · ")) + "</p>" : "") +
      (Object.keys(antes).length ? "" : '<p class="muted">Este convite foi aceito antes da versão 0.31.31, por isso o valor de antes não foi guardado.</p>');
    table("cfgDiffTbl", ["Opção", "Antes de aceitar", "Enviado por " + esc(quem), "Agora", "Situação"], rows, "Nada deste quadro veio no convite.");
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  // 0.31.34 (pedido do dono em 2026-10-27): Comparar config copiada — usuário X (origem) × usuário Y (copiou), depois da cópia
  let CMP = { list: [], saved: [], cur: null };
  async function loadCompare() {
    const r = await BB.api("/api/pump/compare"); if (r.error) { $("cmpHelp").textContent = r.error; return; }
    CMP.list = r.copias || []; CMP.saved = r.salvas || [];
    const keep = $("cmpSel").value;
    $("cmpSel").innerHTML = CMP.list.length ? CMP.list.map((c) => '<option value="' + c.id + '">' + esc(c.de + " → " + c.para + " · " + (c.parte || "") + " · " + dt(c.em)) + "</option>").join("")
      : '<option value="">Nenhuma configuração copiada ainda</option>';
    if (keep && CMP.list.some((c) => String(c.id) === keep)) $("cmpSel").value = keep;
    $("cmpGo").disabled = !CMP.list.length;
    table("cmpSaved", ["Salva em", "Origem", "Copiou", "Texto para IA"], CMP.saved.map((s) => [esc(dt(s.em)),
      esc(s.x.nome || "") + "<small>" + (s.x.trades || 0) + " trades · " + f(s.x.pnl_sol || 0, 4) + " SOL</small>",
      esc(s.y.nome || "") + "<small>" + (s.y.trades || 0) + " trades · " + f(s.y.pnl_sol || 0, 4) + " SOL</small>",
      '<button class="btn sm" data-cmptxt="' + s.id + '">Copiar texto</button>']), "Nenhuma análise salva ainda.");
  }
  async function runCompare() {
    const id = $("cmpSel").value; if (!id) return;
    $("cmpGo").disabled = true; $("cmpHelp").textContent = "Analisando…";
    const r = await BB.api("/api/pump/compare/" + encodeURIComponent(id)); $("cmpGo").disabled = false;
    if (r.error) { $("cmpHelp").textContent = r.error; return; }
    CMP.cur = r; const x = r.x, y = r.y, pc = (v) => v == null ? "–" : f(v * 100, 0) + "%";
    $("cmpHelp").textContent = "Desde " + dt(r.desde) + " · " + (r.parte || "") + " · " + r.opcoes + " opções copiadas";
    kpis("cxK", [[esc(x.nome) + " (origem)", sg(x.pnl_sol), x.trades + " trades · acerto " + pc(x.acerto)], [esc(y.nome) + " (copiou)", sg(y.pnl_sol), y.trades + " trades · acerto " + pc(y.acerto)],
      ["Diferença", sg((y.pnl_sol || 0) - (x.pnl_sol || 0)), "copiou − origem"], ["Tokens em comum", String(r.comum.length), r.so_x.length + " só na origem · " + r.so_y.length + " só na cópia"]]);
    $("cmpConc").innerHTML = (r.conclusoes || []).map((c) => "<p>" + esc(c) + "</p>").join("") || '<p class="muted">Sem conclusões ainda.</p>';
    const ori = (o) => (o.por_origem || []).map((g) => [esc(g.nome), String(g.trades), g.acerto == null ? "–" : f(g.acerto * 100, 0) + "%", sg(g.pnl_sol)]);
    $("cmpXo").textContent = x.nome + " por origem"; $("cmpYo").textContent = y.nome + " por origem";
    table("cmpXOri", ["Origem", "Trades", "Acerto", "Resultado"], ori(x), "Nenhum trade depois da cópia.");
    table("cmpYOri", ["Origem", "Trades", "Acerto", "Resultado"], ori(y), "Nenhum trade depois da cópia.");
    table("cmpCom", ["Token", x.nome, y.nome, "Atraso de " + esc(y.nome), "Motivo (" + esc(x.nome) + ")", "Motivo (" + esc(y.nome) + ")"], r.comum.map((c) => [pfM(c.mint, c.token), sg(c.pnl_x), sg(c.pnl_y),
      c.atraso_s == null ? "–" : (c.atraso_s > 0 ? "+" : "") + hms(Math.abs(c.atraso_s)).replace(/^/, c.atraso_s < 0 ? "−" : ""), esc(c.motivo_x), esc(c.motivo_y)]), "Nenhum token em comum ainda.");
    $("cmpOxH").textContent = "Só com " + x.nome + " (não aconteceu com " + y.nome + ")"; $("cmpOyH").textContent = "Só com " + y.nome + " (não aconteceu com " + x.nome + ")";
    const only = (L) => L.map((g) => [pfM(g.mint, g.token), String(g.trades), sg(g.pnl_sol), esc((g.motivos || []).join("; "))]);
    table("cmpOx", ["Token", "Trades", "Resultado", "Motivo da saída"], only(r.so_x), "Nada.");
    table("cmpOy", ["Token", "Trades", "Resultado", "Motivo da saída"], only(r.so_y), "Nada.");
    $("cmpDrift").textContent = "Opções que mudaram depois da cópia: " + x.nome + " " + r.drift_x.length + " · " + y.nome + " " + r.drift_y.length;
    $("cmpOut").hidden = false;
  }
  async function copyText(txt) {
    try { await navigator.clipboard.writeText(txt); toast("Texto copiado. Cole na IA que você usa."); }
    catch (e) { const w = window.open("", "_blank"); if (w) { w.document.body.innerText = txt; } else toast("Não consegui copiar."); }
  }
  async function loadOffers() {
    let r; try { r = await BB.api("/api/pump/config/offers"); } catch (e) { return; }
    const of = (r && r.offers) || [], bar = $("offerBar");
    bar.hidden = !of.length;
    bar.innerHTML = of.map((o) => o.tipo === "atualizacao" ? offerUpdate(o) : '<div class="card" style="border-color:var(--accent,#22c55e);margin-bottom:12px"><header><div><h2>' + esc(o.de || "Outro usuário") + " quer compartilhar a configuração dele</h2>" +
      '<div class="sub">' + esc(o.parte || "") + " · " + o.opcoes + " opções · " + dt(o.em) + '</div></div><div class="sp"></div>' +
      '<button class="btn sm primary" data-ofa="' + esc(String(o.id)) + '">Aceitar e aplicar</button> <button class="btn sm" data-ofr="' + esc(String(o.id)) + '">Não aceitar</button></header>' +
      offerList(o) + "</div>").join("");
  }
  // 0.31.34 (pedido do dono em 2026-10-27): a pessoa de quem você copiou alterou a configuração — o que mudou, se ela
  // ganhou ou perdeu mais depois da mudança (e você, com a configuração antiga, no mesmo período) e aplicar ou não.
  function offerUpdate(o) {
    const e = o.efeito || {}, A = e.origem_antes || {}, D = e.origem_depois || {}, V = e.voce_depois || {}, de = o.de || "outro usuário";
    const lin = (r) => !r.trades ? "nenhum trade" : r.trades + " trades · " + sg(r.pnl_sol) + " · média " + sg(r.media_sol) + "/trade · acerto " + (r.acerto == null ? "–" : f(r.acerto * 100, 0) + "%");
    const verd = !D.trades ? '<span class="tag pause">Ainda sem trades depois da mudança</span> espere alguns trades para ver se a mudança foi boa.'
      : !A.trades ? '<span class="tag sim">Sem base de antes</span> não dá para comparar com o período anterior.'
      : (D.media_sol || 0) > (A.media_sol || 0) ? '<span class="tag win">Ganhou mais depois da mudança</span> média por trade melhorou de ' + sg(A.media_sol) + " para " + sg(D.media_sol) + "."
      : '<span class="tag loss">Perdeu mais depois da mudança</span> média por trade piorou de ' + sg(A.media_sol) + " para " + sg(D.media_sol) + ".";
    const ch = (o.mudou || []).map((m) => "<tr><td>" + esc(cfgLabel(m.k)) + '</td><td class="muted">' + esc(cfgVal(m.k, m.antes)) + "</td><td>→</td><td><b>" + esc(cfgVal(m.k, m.agora)) + "</b></td></tr>").join("");
    return '<div class="card" style="border-color:var(--warn,#f5a524);margin-bottom:12px"><header><div><h2>' + esc(de) + " alterou a configuração que você copiou</h2>" +
      '<div class="sub">você usa a configuração idêntica à dele · ' + (o.mudou || []).length + " opção(ões) mudaram · " + dt(o.em) + '</div></div><div class="sp"></div>' +
      '<button class="btn sm primary" data-ofa="' + esc(String(o.id)) + '">Aplicar a mudança</button> <button class="btn sm" data-ofr="' + esc(String(o.id)) + '">Não aplicar</button></header>' +
      '<p style="margin:4px 0 8px">' + verd + "</p>" +
      '<div class="hint">' + esc(de) + " antes da mudança: " + lin(A) + "<br>" + esc(de) + " depois da mudança: " + lin(D) + "<br>Você no mesmo período (configuração antiga): " + lin(V) + "</div>" +
      (ch ? '<div class="tbl-wrap" style="margin-top:8px"><table><thead><tr><th>O que ' + esc(de) + ' mudou</th><th>Antes</th><th></th><th>Agora</th></tr></thead><tbody>' + ch + "</tbody></table></div>" : "") + "</div>";
  }
  // 0.31.22: o convite mostrava os códigos (pump_ar_stop_pct...). Pedido do dono em 2026-10-27 ("está muito sujo"):
  // agora mostra o nome que a opção tem na tela e "seu valor → valor enviado"; as iguais às suas só são contadas.
  function cfgLabel(k) {
    if (bmStepName(k)) return bmStepName(k);
    const el = document.querySelector('[data-cfg="' + k + '"]:not([data-clone])') || document.querySelector('[data-hcfg="' + k + '"]') || document.querySelector('[data-toggle="' + k + '"]:not([data-clone])');
    const clean = (s) => (s || "").replace(/\s+/g, " ").trim();
    if (!el) return clean(k.replace(/^pump_/, "").replace(/_/g, " "));
    const f = el.closest(".field"), lb = (el.id && document.querySelector('label[for="' + el.id + '"]')) || (f && f.querySelector("label"));
    // 0.32.551: o rótulo sem a explicação em <small> (antes saía "Volume mínimo no último minutotokens que migraram · …")
    const lbt = lb && (() => { const c = lb.cloneNode(true); c.querySelectorAll("small").forEach((x) => x.remove()); return c.textContent; })();
    let t = clean(lbt) || clean(el.getAttribute("aria-label"));
    if (!t) { const h = el.closest("header"), sp = el.previousElementSibling; t = clean(sp && sp.tagName === "SPAN" ? sp.textContent : h && (h.querySelector("h3,h2") || {}).textContent); }
    if (el.dataset.cfg && f && f.querySelector("[data-toggle]")) t += " (limite)";
    return t || k;
  }
  function cfgUnit(k) {
    const el = document.querySelector('[data-cfg="' + k + '"]:not([data-clone])'), sp = el && el.nextElementSibling;
    const u = sp && sp.tagName === "SPAN" ? sp.textContent.split("·")[0].trim() : "";
    return u.length <= 14 ? u : "";
  }
  function cfgVal(k, v) {
    if (bmStepVal(k, v)) return bmStepVal(k, v);
    if (v === true) return "ON";
    if (v === false) return "OFF";
    if (v === null || v === undefined || v === "") return "—";
    const u = cfgUnit(k);
    return String(v).replace(".", ",") + (u ? (u === "%" ? "%" : " " + u) : "");
  }
  function offerList(o) {
    if ((o.valores || {})._traders) {                        // 0.31.74: convite de lista de traders
      const L = o.valores._traders, mine = new Set(((D && D.manual) || []).map(String));
      const novos = L.filter((w) => !mine.has(w));
      return '<div class="hint">' + novos.length + " carteira(s) nova(s) para a sua lista de traders adicionados à mão" + (L.length - novos.length ? " · " + (L.length - novos.length) + " você já tem" : "") + ":</div>" +
        '<div class="hint">' + L.map((w) => pfW(w)).join(" · ") + "</div>";
    }
    const vals = o.valores || {}, c = cfg(), ks = Object.keys(vals);
    const mine = (k) => (isAutoCfg(k) ? autoValue(k, c) : c[k]);
    const muda = ks.filter((k) => String(mine(k)) !== String(vals[k])), iguais = ks.length - muda.length;
    if (!ks.length) return '<div class="hint muted">' + esc((o.nomes || []).map(cfgLabel).join(" · ")) + "</div>";
    const rows = muda.map((k) => "<tr><td>" + esc(cfgLabel(k)) + '</td><td class="muted">' + esc(cfgVal(k, mine(k))) + "</td><td>→</td><td><b>" + esc(cfgVal(k, vals[k])) + "</b></td></tr>").join("");
    return (muda.length ? '<div class="tbl-wrap" style="margin-top:6px"><table><thead><tr><th>O que muda</th><th>Seu valor</th><th></th><th>Valor enviado</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
      : '<div class="hint">Nenhuma opção muda: os valores enviados são iguais aos seus.</div>') +
      (iguais && muda.length ? '<div class="hint muted">Mais ' + iguais + " " + (iguais === 1 ? "opção igual à sua" : "opções iguais às suas") + " (não muda nada).</div>" : "");
  }
  const cfgShareCards = () => [...document.querySelectorAll('[data-view="carteiras"] .card')].filter((c) => c.id !== "cfShareTop" && c.querySelector("[data-cfsh]"));
  // sanfona (0.31.20): quadro com 3+ opções (ou as chaves pessoais) começa fechado; clique no título abre/fecha e a
  // escolha fica lembrada neste navegador. Execução real e relatórios ficam sempre abertos.
  function sanfona() {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem("pf_sanf") || "{}"); } catch (e) { /* */ }
    document.querySelectorAll("section.view .card").forEach((card, i) => {
      const view = card.closest("section.view").dataset.view, h = card.querySelector(":scope > header");
      // 0.32.23: data-nosanf = quadro que nunca recolhe (o funil do Explorar "sumiu" ao ganhar as opções dos barrados, 28/10)
      if (!h || card.hasAttribute("data-nosanf") || card.classList.contains("sanf") || ["real", "estudo", "tradercfg"].includes(view) || /Share$/.test(card.id || "")) return;
      if (card.id !== "secretsCard" && !card.hasAttribute("data-sanf") && card.querySelectorAll("[data-cfg],[data-toggle],[data-set]").length < 3) return;
      const key = view + ":" + ((card.querySelector("h2") || {}).textContent || i).toString().trim().slice(0, 40);
      card.classList.add("sanf"); card.classList.toggle("fechado", saved[key] !== 1);
      h.setAttribute("aria-expanded", String(saved[key] === 1)); h.title = "Clique para abrir ou fechar";
      h.addEventListener("click", (e) => {
        if (e.target.closest("button,input,select,a,label")) return;
        const open = card.classList.toggle("fechado") === false;
        h.setAttribute("aria-expanded", String(open));
        try { const s = JSON.parse(localStorage.getItem("pf_sanf") || "{}"); s[key] = open ? 1 : 0; localStorage.setItem("pf_sanf", JSON.stringify(s)); } catch (err) { /* */ }
      });
    });
  }
  // 0.31.50 (pedido do dono: "são muitas telas de ON/OFF, quero tudo num lugar"): lê do próprio painel todas as opções de
  // todas as telas. Em Configurações vira um quadro editável (os botões e campos são os mesmos data-toggle/data-cfg, então
  // salvar aqui é salvar lá); na Visão geral vira um resumo só de leitura, junto com "está copiando alguém?".
  let ALLCFG = null;
  const ADMIN_VIEWS = ["admin", "novidades", "estudo", "radar", "relatorios", "aprendizado", "novas", "fantasma", "listanegra", "base", "explorar", "elite", "comparar", "bruxo", "jev", "jevtrade", "boost"];
  function cfgItems() {
    if (ALLCFG) return ALLCFG;
    // 0.32.550 (dono, 29/11: "confirma que tudo do BOOST e das Carteiras é monitorado se o Bruxo trocar"): as regras da REAL do
    // BOOST são montadas pelo JS só ao abrir o BOOST; o Comparar lia a lista antes e as pump_bmr_* ficavam fora do aviso e do laranja
    if (typeof bmRealInit === "function") bmRealInit();
    const out = [], seen = new Set(), adm = !!(ME && ME.role === "admin");
    document.querySelectorAll("section.view").forEach((sec) => {
      const v = sec.dataset.view; if (!TITLES[v] || (ADMIN_VIEWS.includes(v) && !adm)) return;
      sec.querySelectorAll(".card").forEach((card) => {
        if (card.id === "allCfgCard" || card.id === "sumCard") return;
        const ct = ((card.querySelector("h2") || {}).textContent || "").trim();
        card.querySelectorAll("[data-toggle],[data-cfg],[data-hcfg]").forEach((el) => {
          const k = el.dataset.toggle || el.dataset.cfg || el.dataset.hcfg; if (!k || seen.has(k) || el.dataset.clone) return; seen.add(k);
          out.push({ v, vt: TITLES[v][0], ct, tc: card.hasAttribute("data-tc"), k, tog: !!el.dataset.toggle, label: cfgLabel(k), unit: el.dataset.hcfg ? "min" : el.dataset.cfg ? cfgUnit(k) : "",
            min: el.dataset.hcfg ? "1" : el.getAttribute("min"), max: el.dataset.hcfg ? "1440" : el.getAttribute("max"), step: el.dataset.hcfg ? "1" : el.getAttribute("step"), confirm: el.dataset.confirm || "" });
        });
      });
    });
    return ME ? (ALLCFG = out) : out;            // sem saber se é admin ainda, não guarda
  }
  const cfgCtl = (x) => x.tog ? '<button class="btn sm tgl" data-clone="1" data-toggle="' + esc(x.k) + '"' + (x.confirm ? ' data-confirm="' + esc(x.confirm) + '"' : "") + ">…</button>"
    : '<input class="in w100" type="number" data-clone="1" data-cfg="' + esc(x.k) + '"' + (x.min != null ? ' min="' + esc(x.min) + '"' : "") + (x.max != null ? ' max="' + esc(x.max) + '"' : "") + (x.step != null ? ' step="' + esc(x.step) + '"' : "") + ' aria-label="' + esc(x.label) + '">' + (x.unit ? ' <span class="muted">' + esc(x.unit) + "</span>" : "");
  function buildAllCfg() {
    if (!ME || !$("allCfg") || $("allCfg").dataset.ok) return;
    const items = cfgItems().filter((x) => x.v !== "carteiras"), by = {};
    items.forEach((x) => { (by[x.v] = by[x.v] || []).push(x); });
    $("allCfg").innerHTML = Object.keys(by).map((v) => {
      let last = "";
      return '<details class="allcfg"><summary><b>' + esc(by[v][0].vt) + "</b> <span class=\"muted\">" + by[v].length + ' opções</span> <span data-allid="' + esc(v) + '"></span> <a class="btn sm" href="#' + v + '">abrir a tela</a></summary>' +
        by[v].map((x) => (x.ct !== last ? '<div class="allcfg-h">' + esc((last = x.ct)) + "</div>" : "") + '<div class="allcfg-r"><span>' + esc(x.label) + "</span><span>" + cfgCtl(x) + "</span></div>").join("") + "</details>";
    }).join("") || '<p class="muted">Nenhuma opção de outra tela disponível para esta conta.</p>';
    $("allCfg").dataset.ok = "1";
    if (D) render();
  }
  // 0.31.51 (pedido do dono): confirmação "100% igual" conferindo agora cada opção que veio de outro usuário
  // 0.31.53 (pedido do dono: "o que é essa coisa diferente?"): cópia antiga cujas opções vieram de novo numa cópia mais
  // nova não conta mais (era ela que aparecia como "1 diferente"); cada cópia com diferença ganha o botão que abre o modal
  function liveCopies() {
    const L = APPLIED.slice().sort((a, b) => new Date(b.em) - new Date(a.em)), seen = new Set(), out = [];
    L.forEach((o) => { const ks = Object.keys(o.valores || {}).filter((k) => !seen.has(k)); ks.forEach((k) => seen.add(k)); if (ks.length) out.push([o, ks]); });
    return out;
  }
  function copyHtml() {
    const quem = (o) => esc(o.de || "outro usuário"), L = liveCopies();
    return L.length ? L.map(([o, ks]) => {
      const dk = ks.filter((k) => !cfgEq(cfgNow(k), o.valores[k])), pct = ks.length ? Math.round((ks.length - dk.length) / ks.length * 100) : 0;
      return "<p>" + (dk.length ? '<span class="cfgdot diff"></span>' : '<span class="cfgdot ok"></span>') + "Configuração de <b>" + quem(o) + "</b> (" + ks.length + " opções, desde " + esc(dt(o.em)) + "): " +
        (dk.length ? "<b>" + pct + "% igual · " + dk.length + " diferente(s) agora</b> <span class=\"muted\">(" + esc(dk.slice(0, 6).map(cfgLabel).join(", ")) + (dk.length > 6 ? "…" : "") + ')</span> <button class="btn sm primary" data-copydiff="' + esc(String(o.id)) + '">Ver o que está diferente</button>'
          : "<b class=\"up\">100% idêntica agora</b> (" + ks.length + " de " + ks.length + " opções conferidas)") + "</p>";
    }).join("") : "<p>Você <b>não</b> está usando a configuração de ninguém.</p>";
  }
  function openCopyDiff(id) {
    const hit = liveCopies().find(([o]) => String(o.id) === String(id)); if (!hit) return;
    const [o, ks] = hit, quem = o.de || "outro usuário", dk = ks.filter((k) => !cfgEq(cfgNow(k), o.valores[k]));
    $("cfgDiffT").textContent = "O que está diferente da configuração de " + quem;
    $("cfgDiffS").textContent = (o.parte || "") + " · copiada em " + dt(o.em) + " · " + dk.length + " de " + ks.length + " opções diferentes";
    $("cfgDiffB").innerHTML = '<div class="tbl-wrap"><table id="cfgDiffTbl"></table></div>' +
      (dk.length ? '<p style="margin-top:12px">Quer aplicar o valor de <b>' + esc(quem) + "</b> no seu, nessas " + dk.length + ' opção(ões)? O resto da sua configuração não muda.</p><p><button class="btn primary" data-copyapply="' + esc(String(o.id)) + '">Aplicar o dele no meu</button> <button class="btn" id="cfgDiffNo">Não, deixar o meu</button></p>'
        : '<p class="up" style="margin-top:12px">Tudo igual: nada para aplicar.</p>');
    table("cfgDiffTbl", ["Opção", "O seu (agora)", "O de " + esc(quem)], dk.map((k) => [esc(cfgLabel(k)), "<b>" + esc(cfgVal(k, cfgNow(k))) + "</b>", '<b class="up">' + esc(cfgVal(k, o.valores[k])) + "</b>"]), "Nenhuma diferença.");
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  // 0.31.61: copiar os TRADES de outro usuário (não só a configuração)
  let FOLLOW = null;
  async function loadFollow() {
    if (!(ME && ME.role === "admin")) return;
    const [r, t] = await Promise.all([BB.api("/api/pump/follow-user"), BB.api("/api/pump/config/share-targets")]);
    if (r.error) return;
    FOLLOW = r; $("followCard").hidden = false;
    const us = (t && t.users) || [];
    $("flSel").innerHTML = '<option value="">Escolha a conta…</option>' + us.map((u) => '<option value="' + esc(u.user_id) + '"' + (u.user_id === r.follow_user ? " selected" : "") + ">" + esc(u.nome || u.email || u.user_id) + "</option>").join("");
    $("flState").innerHTML = (r.follow_user ? '<span class="tag win">ON · Ligado</span> Copiando os trades de <b>' + esc(r.nome) + "</b>." : '<span class="tag loss">OFF · Desligado</span> Não está copiando os trades de ninguém.') +
      (r.seguidores && r.seguidores.length ? ' <span class="muted">· Copiam os SEUS trades: ' + esc(r.seguidores.join(", ")) + "</span>" : "");
  }
  // 0.32.4 (pedido do dono, 28/10): "Copiar igual" — carteiras do leaderboard da pump.fun coladas à mão
  let EQ = null, EQ_W = "", EQ_D = "";
  async function openEqDetail() {
    $("eqDT").textContent = "Acompanhar " + EQ_D.slice(0, 4) + "…" + EQ_D.slice(-4); $("eqDS").textContent = "carregando…"; $("eqD").hidden = false;
    const r = await BB.api("/api/pump/copy-equal/wallet/" + encodeURIComponent(EQ_D)); if (r.error) { $("eqDS").textContent = r.error; return; }
    const modo = !r.ligado || r.modo === "off" ? "parada" : r.modo === "both" ? "copiando na FICTÍCIA e na REAL" : "copiando na FICTÍCIA";
    $("eqDS").textContent = modo + " · última atividade: " + (r.ultima_atividade ? dt(r.ultima_atividade) : "nenhuma vista") + (r.online ? " (online)" : "");
    const aviso = !r.monitor_ok ? '<div class="decbox bad"><b>O monitor da Solana está fora:</b> ' + esc(r.monitor_erro || "sem conexão") + ". Enquanto ele não voltar, as compras desta carteira não chegam e nada é copiado (precisa do RPC próprio no Portainer).</div>"
      : !r.ouvindo ? '<div class="decbox bad"><b>Esta carteira não está sendo ouvida.</b> Clique em Copiar para ela entrar na lista.</div>'
      : '<div class="decbox ok">O monitor está ouvindo esta carteira. Cada compra ou venda dela aparece abaixo em segundos.</div>';
    $("eqDB").innerHTML = aviso + '<p class="muted small"><a href="https://solscan.io/account/' + encodeURIComponent(r.wallet) + '" target="_blank" rel="noopener">Ver a carteira no Solscan</a> (o que ela fez de verdade, para comparar)</p>' +
      "<h3>Posições abertas</h3><div class=\"tbl-wrap\"><table id=\"eqDA\" class=\"daytbl\"></table></div>" +
      "<h3>O que ela fez e o que o robô fez (24 h)</h3><div class=\"tbl-wrap\"><table id=\"eqDE\" class=\"daytbl\"></table></div>" +
      "<h3>Fechadas</h3><div class=\"tbl-wrap\"><table id=\"eqDF\" class=\"daytbl\"></table></div>";
    table("eqDA", ["Aberta", "Token", "Carteira", "Investido", "Agora"], (r.abertas || []).map((p) => [dt(p.aberta_em), pfM(p.mint, p.token), p.real ? '<span class="tag real">REAL</span>' : '<span class="tag">FICTÍCIA</span>', s4(p.investido) + " SOL", p.agora_pct == null ? "–" : pc(p.agora_pct)]), "Nenhuma posição aberta desta carteira.");
    table("eqDE", ["Quando", "Ação", "Token", "SOL dela", "Motivo"], (r.eventos || []).map((x) => [dt(x.em), esc(x.acao || ""), x.mint ? pfM(x.mint, x.token) : esc(x.token || "–"), x.sol == null ? "–" : s4(x.sol), '<span class="wrapcell">' + esc(x.motivo || "") + "</span>"]),
      r.monitor_ok ? "Nenhuma compra ou venda desta carteira vista nas últimas 24 h." : "Nada visto: o monitor está fora.");
    table("eqDF", ["Fechou", "Token", "Carteira", "Resultado", "Tempo", "Saída"], (r.fechadas || []).map((x) => [dt(x.fechou_em), pfM(x.mint, x.token), x.real ? '<span class="tag real">REAL</span>' : '<span class="tag">FICTÍCIA</span>', sg(x.pnl_sol) + "<small>" + pc(x.pnl_pct) + "</small>", x.hold_s == null ? "–" : hms(x.hold_s), '<span class="wrapcell">' + esc(x.motivo || "") + "</span>"]), "Nenhuma operação fechada ainda.");
  }
  async function loadEq() {
    let r; try { r = await BB.api("/api/pump/copy-equal"); } catch (e) { return; }
    if (!r || r.error) return;
    EQ = r;
    $("eqK").innerHTML = [["Modo", r.on ? '<span class="up">ON</span>' : '<span class="down">OFF</span>'], ["Carteiras", r.wallets.length + (r.on ? " · " + r.seguidas + " seguidas" : "")],
      ["Posições abertas", r.abertas], ["Fechadas", r.fechadas], ["Resultado (fictícia)", sg(r.pnl_sol)]]
      .map(([l, v]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + "</div></div>").join("");
    // 0.32.65 (pedido do dono): botão Copiar em cada carteira, pergunta fictícia ou REAL
    const eqTag = (w) => !r.on || w.modo === "off" ? '<span class="tag loss">parado</span>' : w.modo === "both" || r.real ? '<span class="tag win">copiando · FICTÍCIA e REAL</span>' : '<span class="tag win">copiando · FICTÍCIA</span>';
    table("eqTbl", ["Carteira", "Cópia", "Online", "Vistas 24 h", "Copiadas 24 h", "Abertas", "Fechadas", "Acerto", "Resultado", "Real", "Último motivo de não copiar"],
      r.wallets.map((w) => [pfW(w.wallet), '<span class="nowrap">' + eqTag(w) + ' <button class="btn sm primary" data-eqc="' + esc(w.wallet) + '">' + (r.on && w.modo !== "off" ? "Mudar" : "Copiar") + '</button> <button class="btn sm" data-eqd="' + esc(w.wallet) + '">Acompanhar</button></span>', w.online ? '<span class="up">sim</span>' : '<span class="muted">não</span>', w.vistas_24h, w.copiadas_24h, w.abertas, w.fechadas,
        w.fechadas ? f(w.ganhos / w.fechadas * 100, 0) + "%" : "–", sg(w.pnl_sol), w.pnl_real_sol ? sg(w.pnl_real_sol) : "–", '<span class="wrapcell">' + esc(w.ultimo_motivo || "–") + "</span>"]),
      "Nenhuma carteira na lista.");
    if (document.activeElement !== $("eqList")) $("eqList").value = r.wallets.map((w) => w.wallet).join("\n");
  }
  function renderAllCfgCopy() {
    if (!$("allCfgCopy")) return;
    const h = copyHtml();
    if ($("allCfgCopy").dataset.h !== h) { $("allCfgCopy").dataset.h = h; $("allCfgCopy").innerHTML = h; }
    const by = {};
    cfgItems().forEach((x) => { (by[x.v] = by[x.v] || []).push(x.k); });
    document.querySelectorAll("[data-allid]").forEach((el) => {
      const ks = by[el.dataset.allid] || [], live = liveCopies(), src = {};
      live.forEach(([o2, ks2]) => ks2.forEach((k) => { src[k] = o2; }));
      const cp = ks.filter((k) => src[k]), o = cp.length ? src[cp[0]] : null;
      if (!o) { el.innerHTML = '<span class="muted">· sua própria configuração</span>'; return; }
      const d = cp.filter((k) => !cfgEq(cfgNow(k), src[k].valores[k])).length;
      el.innerHTML = d ? '<span class="cfgdot diff"></span>' + (cp.length - d) + " de " + cp.length + " iguais às de " + esc(o.de || "outro usuário")
        : '<span class="cfgdot ok"></span><b class="up">100% idêntica</b> à de ' + esc(o.de || "outro usuário") + " (" + cp.length + " opções)";
    });
  }
  function renderSummary() {
    if (!$("sumCard") || !D) return;
    const c = cfg(), R = D.real || {};
    const copy = copyHtml() + (FOLLOW ? "<p>Trades: " + (FOLLOW.follow_user ? '<b class="up">copiando os trades de ' + esc(FOLLOW.nome) + "</b> (abre e fecha junto)" : "<b>não</b> está copiando os trades de ninguém") + ' <a href="#config">mudar</a></p>' : "");
    const html = copy +
      '<p class="hint">Copiar a configuração copia as <b>regras</b>, não os <b>trades</b>: a sua conta decide sozinha, com o seu próprio histórico (aprender com os erros, pausas, limites por hora). Mesmo com a configuração idêntica, os trades podem ser diferentes; veja a comparação no Explorar.</p>' +
      "<p>Execução real: <b class=\"" + (R.enabled ? "up\">LIGADA" : "down\">DESLIGADA") + "</b> · Espelhar a fictícia na real: <b class=\"" + (c.pump_real_mirror !== false ? "up\">ON · Ligado" : "down\">OFF · Desligado") + "</b></p>";
    if ($("sumCopy").dataset.h !== html) { $("sumCopy").dataset.h = html; $("sumCopy").innerHTML = html; }
    const items = cfgItems().filter((x) => x.tog), by = {};
    items.forEach((x) => { (by[x.vt] = by[x.vt] || []).push(x); });
    const h2 = Object.keys(by).map((vt) => {
      const L = by[vt], on = L.filter((x) => !!cfgNow(x.k)).length;
      return '<details class="allcfg"><summary><b>' + esc(vt) + '</b> <span class="muted">' + on + " ligado(s) de " + L.length + "</span></summary>" +
        L.map((x) => '<span class="chip ' + (cfgNow(x.k) ? "on" : "off") + '">' + (cfgNow(x.k) ? "ON" : "OFF") + " · " + esc(x.label) + "</span>").join("") + "</details>";
    }).join("");
    if ($("sumCfg").dataset.h !== h2) { $("sumCfg").dataset.h = h2; $("sumCfg").innerHTML = h2; }
  }
  function cfgShareButtons() {
    if (!(ME && ME.role === "admin")) return;
    $("cfShareTop").hidden = false;
    BB.api("/api/pump/config/share-targets").then((r) => {
      const us = (r && r.users) || [];
      $("cfAllU").innerHTML = us.length ? '<option value="">Escolha a pessoa…</option>' + us.map((u) => '<option value="' + esc(u.user_id) + '">' + esc((u.nome || "sem nome") + (u.email ? " · " + u.email : "") + (u.admin ? " · admin" : "")) + "</option>").join("")
        : '<option value="">Nenhum outro usuário cadastrado</option>';
      $("cfAllGo").disabled = !us.length;
    }).catch(() => {});
    document.querySelectorAll('[data-view="carteiras"] .card').forEach((card) => {
      const h = card.querySelector("header");
      if (!h || card.hasAttribute("data-noshare") || card.id === "secretsCard" || card.id === "cfShare" || card.id === "allCfgCard" || h.querySelector("[data-cfsh]") || !card.querySelector("[data-cfg],[data-toggle]")) return;
      if (!h.querySelector(".sp")) { const sp = document.createElement("div"); sp.className = "sp"; h.appendChild(sp); }
      const b = document.createElement("button"); b.className = "btn sm"; b.dataset.cfsh = "card"; b.textContent = "Compartilhar"; h.appendChild(b);
    });
  }
  // 0.32.118: com a real ligada o ajuste só sugere; o clique manda só o id e o servidor refaz a conta
  let TUSUG = [];
  function renderTuSug(r) {
    TUSUG = r.sugestoes || [];
    const val = (v) => (v === true ? "ligado" : v === false ? "desligado" : v == null ? "–" : String(v));
    const muda = (x) => (x.mudancas || []).map((m) => esc(cfgLabel(m.opcao)) + ": " + esc(val(m.antes)) + " → " + esc(val(m.depois))).join("<br>") || "–";
    const rows = TUSUG.map((x) => ['<button class="btn" data-tusug="' + esc(x.id) + '">Aplicar</button>', esc(x.nome), esc(x.alvo), esc(x.motivo), muda(x)]);
    const vazio = r.real_on ? "Nenhuma sugestão agora: falta base nos fantasmas, ou uma regra ainda está em teste." : "Sem sugestões: com a real desligada o ajuste aplica sozinho.";
    ["tuSug", "bgTu"].forEach((id) => { if ($(id)) table(id, ["", "Sugestão", "Vale para", "Por quê", "O que muda"], rows, vazio); });
  }
  async function loadTuneBase() { const r = await BB.api("/api/pump/tune", { quiet: true }); if (!r.error) renderTuSug(r); }
  async function loadTune() {
    const r = await BB.api("/api/pump/tune");
    if (r.error) return;
    renderTuSug(r);
    const ru = r.rules || {};
    $("tuSub").textContent = (r.on ? "LIGADO" : "DESLIGADO") + (r.real_on ? " · com a real ligada nada muda sozinho: use as sugestões" : "") + " · última volta " + (r.last_run ? dt(r.last_run) : "ainda não rodou (roda a cada 6 h)") +
      (r.testing ? " · em teste: " + (r.testing.nome || "") + " desde " + dt(r.testing.desde) : " · nenhuma regra em teste") + " · precisa de " + ru.min_trades + " trades e " + ru.min_days + " dias de fantasmas";
    const AC = { aplicou: "win", manteve: "win", desfez: "loss", pausou: "pause" };
    table("tuLog", ["Quando", "O quê", "Decisão", "Por quê"], (r.log || []).map((x) => [dt(x.em), x.tipo === "saida" ? "saída das cópias" : x.tipo === "saida_auto" ? "saída das automáticas" : "trader", '<span class="tag ' + (AC[x.acao] || "neutral") + '">' + esc(x.acao) + "</span>", esc(x.motivo || "")]),
      "Nenhuma mudança ainda: a primeira sai quando as Estratégias fantasma tiverem base (30 trades e 2 dias) ou quando um trader repetir prejuízo.");
  }
  async function loadReports() {
    loadTune();
    const rm = realMode(), r = await BB.api("/api/pump/reports?days=" + REP_DAYS + "&real=" + (rm ? 1 : 0));
    if (r.error) { toast(r.error); return; }
    REP_AT = Date.now(); REP_MODE = rm;
    const t = r.total || {}, fp = r.fee_parts || {}, pctW = (x) => (x == null ? "–" : f(x * 100, 0) + "%");
    kpis("repKpis", [["Resultado", sg(t.pnl_sol), t.trades + " trades fechados", "pnl"], ["Taxa de acerto", pctW(t.win_rate), (t.wins || 0) + " ganhos", "hit"],
      ["Média por trade", sg(t.avg_pnl_sol), "investido " + s4(t.invested_sol) + " SOL", "tr"],
      ["Atraso médio das cópias", t.avg_lag_s == null ? "–" : f(t.avg_lag_s, 1) + "<small> s</small>", "do trade do trader até a sua cópia", "mon"],
      ["Taxas pagas", s4(t.fees_sol) + "<small> SOL</small>", "pump.fun " + s4(fp.platform) + " · PumpPortal " + s4(fp.portal) + " · rede " + s4(fp.network), "wallet"]]);
    const ST2 = { copiando: '<span class="tag win">copiando</span>', pausado: '<span class="tag pause">pausado</span>', fora: '<span class="tag neutral">fora</span>' };
    table("repTr", ["Trader", "Situação", "Trades", "Acerto", "Resultado p/ você", "Média", "Taxas", "Segurou (média)", "Último"], (r.traders || []).map((x) => [pfW(x.wallet, x), ST2[x.status] || "", String(x.trades), pctW(x.win_rate), "<b>" + sg(x.pnl_sol) + "</b>", sg(x.avg_pnl_sol), s4(x.fees_sol), hms(x.avg_hold_s), dt(x.last)]), "Nenhum trade fechado no período.");
    table("repEx", ["Motivo", "Trades", "Acerto", "Resultado", "Média"], (r.exits || []).map((x) => [esc(x.reason), String(x.trades), pctW(x.win_rate), sg(x.pnl_sol), sg(x.avg_pnl_sol)]), "Nenhum trade fechado no período.");
    $("repSkSub").textContent = "quantas cópias cada filtro barrou · " + r.skips_seen + " nos últimos " + r.feed_kept + " eventos guardados";
    table("repSk", ["Motivo", "Vezes"], (r.skips || []).map((x) => [esc(x.reason), String(x.count)]), "Nenhuma cópia barrada no período.");
    table("repDay", ["Dia", "Trades", "Acerto", "Resultado", "Taxas"], (r.days_list || []).map((x) => [esc(x.day.split("-").reverse().join("/")), String(x.trades), pctW(x.win_rate), sg(x.pnl_sol), s4(x.fees_sol)]), "Nenhum trade fechado no período.");
    const wi = r.whatif || {}, cu = r.custo || {};
    $("repWiSub").textContent = wi.trades ? "estimativa com " + wi.trades + " trades · resultado real no período: " + s4(wi.real_sol) + " SOL · quando o trade passou pelo alvo e pelo stop, conta o stop" : "ainda sem trades com o dado (a partir da 0.18.0)";
    table("repWi", ["Regra", "Resultado estimado", "Diferença p/ o real"], wi.trades ? (wi.rows || []).map((x) => [esc(x.regra), sg(x.pnl_sol), sg(x.diff_sol)]) : [], "");
    kpis("repCusto", [["Entrada mais cara que o trader", cu.entry_worse_pct == null ? "–" : "+" + f(cu.entry_worse_pct, 1) + "%", "média de " + (cu.with_px || 0) + " trades (atraso + slippage)", "mon"],
      ["Taxas", cu.fees_pct == null ? "–" : f(cu.fees_pct, 1) + "%", "do valor investido · " + s4(cu.fees_sol) + " SOL", "wallet"],
      ["Antes × depois das taxas", sg(cu.gross_sol), "líquido: " + s4(cu.net_sol) + " SOL", "pnl"]]);
    const au = r.autopsy || {};
    $("autSub").textContent = (au.losses || 0) + " trades no prejuízo no período · " + s4(au.lost_sol || 0) + " SOL · as causas do dia ficam guardadas no banco para o aprendizado";
    kpis("autK", (au.causes || []).slice(0, 4).map((c) => [c.nome, sg(c.perdido_sol), c.trades + " trades", "pos"]));
    table("autCause", ["Causa", "Trades", "Perdido", "Correção recomendada"], (au.causes || []).map((c) => [esc(c.nome), String(c.trades), sg(c.perdido_sol), esc(c.correcao)]), "Nenhum trade no prejuízo no período.");
    table("autTr", ["Trader", "Trades", "Acerto", "Resultado", "Segura (média)", "Causa principal", "O que fazer"], (au.traders || []).map((x) => [pfW(x.wallet, x), String(x.trades), f(x.acerto * 100, 0) + "%", sg(x.pnl_sol), hms(x.hold_s), esc(x.causa_nome), esc(x.recomendacao)]), "Nenhum trader no vermelho.");
    table("autTrades", ["Fechou", "Token", "Trader", "Resultado", "Melhor momento", "Segurou", "Motivo", "Causa"], (au.trades || []).map((x) => [dt(x.closed_at), pfM(x.mint || "", x.symbol), pfW(x.wallet || ""),
      sg(x.pnl_sol) + (x.pnl_pct == null ? "" : "<small>" + f(x.pnl_pct, 1) + "%</small>"), x.best_pct == null ? "–" : (x.best_pct > 0 ? "+" : "") + f(x.best_pct, 1) + "%", hms(x.hold_s), esc(x.reason || ""), '<span class="tag loss">' + esc(x.causa_nome) + "</span>"]), "Nenhum.");
    table("repScore", ["Nota", "Trades", "Acerto", "Resultado", "Média por trade"], (r.by_score || []).map((x) => [esc(x.faixa), String(x.trades), pctW(x.win_rate), sg(x.pnl_sol), sg(x.avg_pnl_sol)]), "");
    const m = r.mesa || {}, pc = (v) => (v == null ? "–" : '<span class="' + (v > 0 ? "up" : v < 0 ? "down" : "") + '">' + (v > 0 ? "+" : "") + f(v, 1) + "%</span>");
    if (!m.trades) { $("repMesa").innerHTML = '<p class="muted">Ainda sem trades fechados com esse dado (começa a contar a partir da 0.18.0).</p>'; $("repMesaEx").innerHTML = ""; return; }
    kpis("repMesa", [["Melhor momento (média)", pc(m.avg_best_pct), "o máximo que as posições chegaram a ganhar", "pnl"], ["Fechou em (média)", pc(m.avg_final_pct), "pior momento médio " + f(m.avg_worst_pct, 1) + "%", "tr"],
      ["Ficou na mesa", pc(m.avg_left_pct), "diferença média entre o melhor momento e a saída", "mon"],
      ["Devolveu o lucro", String(m.gave_back), "chegaram a +30% ou mais e fecharam no zero ou pior", "hit"],
      ["Stop depois de ganhar", m.stops_were_up + " de " + m.stops, "stops de perda que antes estavam +10% ou mais", "pos"]]);
    table("repMesaEx", ["Motivo de saída", "Trades", "Melhor momento (média)", "Fechou em (média)"], (m.exits || []).map((x) => [esc(x.reason), String(x.trades), pc(x.avg_best_pct), pc(x.avg_final_pct)]), "");
  }

  // ------------------------------------------------------------------ estratégias fantasma (/api/pump/ghosts, 0.18.0)
  // ------------------------------------------------------------------ maiores traders (/api/pump/elite, 0.31.2)
  let EL_T = null, EL = null, EL_TAB = "lucro";
  function renderEliteTraders() {
    const r = EL || {}, rec = new Set(r.recommended || []), fol = new Set(r.followed || []), stu = new Set(r.studying || []);
    let rows = (r.traders || []).slice();
    const by = { lucro: (x) => -(x.realized_usd || 0), acerto: (x) => -(x.winrate || 0), top80: (x) => -(x.realized_usd || 0),
      saldo: (x) => -((x.balance || {}).usd || 0), idade: (x) => -((x.age || {}).age_days || 0) };
    if (EL_TAB === "top80") rows = rows.filter((x) => rec.has(x.wallet));
    rows.sort((a, b) => by[EL_TAB](a) - by[EL_TAB](b));
    const age = (a) => !a || a.age_days == null ? '<span class="muted">…</span>' : (a.more ? "+" : "") + f(a.age_days, a.age_days < 10 ? 1 : 0) + " dias";
    table("elTr", ["#", "Trader", "Acerto", "Lucro (ranking)", "Trades", "Saldo (SOL+USD)", "Idade da carteira", "Dias ativos", "Última ação", ""], rows.map((x, i) => [String(i + 1),
      pfW(x.wallet, x) + (x.name ? " <b>" + esc(x.name) + "</b>" : "") + (x.twitter ? ' <a href="' + esc(x.twitter) + '" target="_blank" rel="noopener">X</a>' : "") + (rec.has(x.wallet) ? ' <span class="tag win">80%+</span>' : "") + (x.bot ? ' <span class="tag loss" title="' + esc(x.bot) + '">robô</span>' : ""),
      x.winrate == null ? "–" : '<b class="' + (x.winrate >= 80 ? "up" : "") + '">' + f(x.winrate, 0) + "%</b>", x.realized_usd == null ? "–" : "$" + f(x.realized_usd, 0), x.trades == null ? "–" : f(x.trades, 0),
      x.balance ? "$" + f(x.balance.usd, 0) + "<small>" + f(x.balance.sol, 1) + " SOL</small>" : '<span class="muted">…</span>', age(x.age), x.days_active == null ? "–" : String(x.days_active),
      x.last ? (x.last.kind === "buy" ? "comprou " : "vendeu ") + esc(x.last.symbol || x.last.mint.slice(0, 6)) + "<small>" + dt(x.last.t * 1000) + "</small>" : "–",
      (fol.has(x.wallet) ? '<span class="tag win">copiando</span> ' : '<button class="btn sm" data-stc="' + esc(x.wallet) + '">Copiar</button> ') +
      (stu.has(x.wallet) ? '<span class="tag sim">em estudo</span>' : '<button class="btn sm" data-elst="' + esc(x.wallet) + '" data-name="' + esc(x.name || "") + '">Estudar</button>')]),
      EL_TAB === "top80" ? "Nenhum dos maiores traders tem 80%+ de acerto com 100+ trades agora." : "Sem ranking ainda.");
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("#elTabs button");
    if (b) { EL_TAB = b.dataset.el; document.querySelectorAll("#elTabs button").forEach((x) => x.classList.toggle("on", x === b)); renderEliteTraders(); return; }
    const t = e.target;
    if (t.dataset && t.dataset.elst) {
      const r = await BB.api("/api/pump/study", { body: { wallet: t.dataset.elst, action: "add", apelido: (t.dataset.name || "").slice(0, 40) } });
      toast(r.error ? "Não adicionou: " + r.error : "Carteira em estudo: veja em Carteiras em estudo se compensa copiar."); loadElite();
    }
  });
  const svgEsc = (s) => esc(String(s));
  // linha do lucro acumulado: uma série, com ponto e valor no fim e dica (title) em cada ponto
  function lineChart(pts) {
    if (pts.length < 2) return '<p class="muted">O gráfico aparece com 2 ou mais compras automáticas fechadas.</p>';
    const W = 640, H = 180, P = 34, xs = pts.map((p) => p.t), ys = pts.map((p) => p.v), x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys), sx = (t) => P + (W - 2 * P) * (x1 > x0 ? (t - x0) / (x1 - x0) : 1), sy = (v) => H - P + (y1 > y0 ? -(H - 2 * P) * (v - y0) / (y1 - y0) : 0);
    const d = pts.map((p, i) => (i ? "L" : "M") + sx(p.t).toFixed(1) + " " + sy(p.v).toFixed(1)).join(" "), last = pts[pts.length - 1];
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Lucro acumulado das compras automáticas"><line class="ax" x1="' + P + '" x2="' + (W - P) + '" y1="' + sy(0) + '" y2="' + sy(0) + '"/><text x="2" y="' + (sy(0) + 4) + '">0</text>' +
      '<path class="' + (last.v >= 0 ? "ln" : "lnd") + '" d="' + d + '"/>' + pts.map((p) => '<circle class="hit" cx="' + sx(p.t) + '" cy="' + sy(p.v) + '" r="9"><title>' + svgEsc(dt(p.t) + " · " + (p.label || "") + " · acumulado " + (p.v > 0 ? "+" : "") + p.v.toFixed(4) + " SOL") + "</title></circle>").join("") +
      '<circle class="dot" cx="' + sx(last.t) + '" cy="' + sy(last.v) + '" r="4"/><text x="' + Math.min(sx(last.t) + 6, W - 70) + '" y="' + (sy(last.v) - 8) + '">' + (last.v > 0 ? "+" : "") + last.v.toFixed(4) + " SOL</text></svg>";
  }
  // barras horizontais (resultado médio em 60 min por trader): positivo verde, negativo vermelho, valor escrito
  function barChart(rows) {
    if (!rows.length) return '<p class="muted">Aparece quando houver sinais encerrados.</p>';
    const W = 640, row = 26, H = rows.length * row + 10, mx = Math.max(1, ...rows.map((r) => Math.abs(r.v))), mid = 260, half = (W - mid - 70) / 2, c = mid + half;
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Resultado médio em 60 minutos por trader"><line class="ax" x1="' + c + '" x2="' + c + '" y1="0" y2="' + H + '"/>' + rows.map((r, i) => {
      const y = 5 + i * row, w = Math.max(2, Math.abs(r.v) / mx * half), x = r.v >= 0 ? c : c - w;
      return '<g class="tipg"><text x="0" y="' + (y + 15) + '">' + svgEsc(r.label.slice(0, 30)) + '</text><rect class="' + (r.v >= 0 ? "bup" : "bdn") + '" x="' + x + '" y="' + (y + 4) + '" width="' + w + '" height="14" rx="3"><title>' + svgEsc(r.label + ": " + (r.v > 0 ? "+" : "") + r.v.toFixed(1) + "% em média · " + r.n + " sinais") + '</title></rect><text x="' + (W - 60) + '" y="' + (y + 15) + '">' + (r.v > 0 ? "+" : "") + r.v.toFixed(0) + "%</text></g>";
    }).join("") + "</svg>";
  }
  // ------------------------------------------------------------------ relatório do dia (/api/pump/daily, 0.31.5, só admin)
  let DAY = "", DAY_T = null, DAY_MODE = null;
  // 0.31.45 (pedido do dono): o relatório segue o botão Fictícia/Real do topo
  const dayQ = (dia) => "?real=" + (realMode() ? 1 : 0) + (dia ? "&dia=" + encodeURIComponent(dia) : "");
  async function loadDaily() {
    if (!(ME && ME.role === "admin")) return;
    clearTimeout(DAY_T); DAY_T = setTimeout(() => { if (VIEW === "visao") loadDaily(); }, 60000);
    const mode = realMode(); DAY_MODE = mode;
    const r = await BB.api("/api/pump/daily" + dayQ(DAY));
    if (r.error || !r.report || mode !== realMode()) return;
    const RL = !!r.report.real;
    $("dayCard").hidden = false; $("dayChartCard").hidden = false;
    const rep = r.report, pts = rep.points || [], first = pts[0] || {}, last = pts[pts.length - 1] || {};
    const sel = $("daySel"), cur = DAY || r.today;
    sel.innerHTML = [r.today].concat((r.days || []).map((d) => d.dia).filter((d) => d !== r.today)).map((d) => '<option value="' + esc(d) + '"' + (d === cur ? " selected" : "") + ">" + esc(d.split("-").reverse().join("/")) + (d === r.today ? " (hoje)" : "") + "</option>").join("");
    $("daySub").textContent = (rep.closed ? "dia fechado" : "ao vivo") + " · " + pts.length + (RL ? " trades reais" : " fotos guardadas") + " · atualizado " + dt(rep.generated_at) + (RL ? " · carteira REAL" : " · carteira fictícia");
    const ch = first.saldo && last.saldo != null ? (last.saldo / first.saldo - 1) * 100 : null;
    $("dayChartSub").textContent = (RL ? "carteira REAL · resultado acumulado · " : "carteira fictícia · ") + (cur || "").split("-").reverse().join("/") + " · troque o dia no Relatório do dia abaixo";
    kpis("dayK", [["Resultado do dia", sg(rep.pnl_sol), rep.trades + " trades fechados · taxas " + s4(rep.fees_sol) + " SOL", "pnl"],
      ["Acerto do dia", rep.acerto == null ? "–" : f(rep.acerto * 100, 0) + "%", rep.wins + " ganhos", "hit"],
      RL ? ["Investido no dia", s4(rep.invested_sol) + " SOL", rep.invested_sol ? "retorno " + pc(rep.pnl_sol / rep.invested_sol * 100) : "nenhuma compra fechada", "wallet"] :
      ["Saldo no dia", ch == null ? "–" : '<span class="' + (ch >= 0 ? "up" : "down") + '">' + (ch > 0 ? "+" : "") + f(ch, 1) + "%</span>", first.saldo ? s4(first.saldo) + " → " + s4(last.saldo) + " SOL" : "", "wallet"],
      ["Devolveu lucro", String(rep.gave_back || 0), "chegaram a +30% e fecharam no zero ou pior", "mon"]]);
    $("dayChart").innerHTML = RL ? lineChart(pts.filter((p) => p.resultado != null).map((p) => ({ t: p.t * 1000, v: p.resultado, label: "resultado real " + s4(p.resultado) + " SOL" })))
      : lineChart(pts.filter((p) => p.saldo != null).map((p) => ({ t: p.t * 1000, v: p.saldo - (first.saldo || 0), label: "saldo " + s4(p.saldo) + " SOL" })));
    $("daySug").innerHTML = (rep.suggestions || []).map((s) => '<p><span class="tag ' + (s.area === "info" ? "neutral" : s.area === "código" ? "pause" : "sim") + '">' + esc(s.area) + "</span> " + esc(s.texto) + (s.base ? ' <span class="muted">(base: ' + s.base + ")</span>" : "") + "</p>").join("");
    const g = (rows) => (rows || []).map((x) => [esc(x.nome), String(x.trades), x.acerto == null ? "–" : f(x.acerto * 100, 0) + "%", sg(x.pnl_sol)]);
    table("dayOri", ["Origem", "Trades", "Acerto", "Resultado"], g(rep.by_origin), "Nenhum trade fechado neste dia.");
    table("dayExit", ["Saída", "Trades", "Acerto", "Resultado"], g(rep.by_exit), "Nenhum trade fechado neste dia.");
    $("dayMenus").innerHTML = (rep.modules || []).map((m) => "<p><b>" + esc(m.menu) + ":</b> " + esc((m.linhas || []).join(" · ")) + "</p>" +
      (m.sugestoes || []).map((s) => '<p style="margin-left:14px"><span class="tag ' + (s.area === "código" ? "pause" : "sim") + '">' + esc(s.area) + "</span> " + esc(s.texto) + (s.base ? ' <span class="muted">(base: ' + s.base + ")</span>" : "") + "</p>").join("")).join("")
      || '<p class="muted">Sem dados dos menus neste dia.</p>';
    $("dayTrH").textContent = "Trades do dia com horário (" + (rep.tz || "UTC") + ")";
    // 0.31.51 (pedido do dono): dia, hora, minuto e segundo da entrada e da saída
    const dhs = (t, hhmm) => t ? new Date(t * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", timeZone: "Europe/Berlin" }) : (hhmm || "–");
    const topRows = (L) => (L || []).map((x) => [esc(dhs(x.t_entrada, x.entrada)) + "<small>saiu " + esc(dhs(x.t_saida, x.saida)) + "</small>", pfM(x.mint || "", x.token), esc(x.origem),
      sg(x.pnl_sol) + (x.pnl_pct == null ? "" : "<small>" + (x.pnl_pct > 0 ? "+" : "") + f(x.pnl_pct, 1) + "%</small>"), x.melhor_pct == null ? "–" : (x.melhor_pct > 0 ? "+" : "") + f(x.melhor_pct, 1) + "%", esc(x.motivo || "")]);
    table("dayBest", ["Entrou (dia e hora) → saiu", "Token", "Origem", "Ganhou", "Melhor momento", "Motivo"], topRows(rep.best_trades), "Nenhum ganho neste dia.");
    table("dayWorst", ["Entrou (dia e hora) → saiu", "Token", "Origem", "Perdeu", "Melhor momento", "Motivo"], topRows(rep.worst_trades), "Nenhuma perda neste dia.");
    $("dayMissBox").hidden = !RL;
    if (RL) table("dayMiss", ["Hora", "Token", "O que houve", "Motivo"], (rep.real_misses || []).map((x) => [esc(x.hora), pfM(x.mint || "", x.token), '<span class="tag loss">' + esc(x.acao) + "</span>", esc(x.motivo)]), "Nenhuma falha da real neste dia.");
    table("dayTr", ["Entrada", "Saída", "Duração", "Token", "Origem", "Resultado", "Melhor momento", "Motivo"], (rep.trades_list || []).slice().reverse().map((x) => [esc(x.entrada), esc(x.saida), hms(x.duracao_s),
      pfM(x.mint || "", x.token), esc(x.origem), sg(x.pnl_sol) + (x.pnl_pct == null ? "" : "<small>" + (x.pnl_pct > 0 ? "+" : "") + f(x.pnl_pct, 1) + "%</small>"),
      x.melhor_pct == null ? "–" : (x.melhor_pct > 0 ? "+" : "") + f(x.melhor_pct, 1) + "%", esc(x.motivo || "")]), "Nenhum trade fechado neste dia.");
    const L = r.study || {};
    $("learnCard").hidden = false; $("lrnChartCard").hidden = false;
    $("lrnSub").textContent = (RL ? "carteira REAL · " : "") + (L.days || 0) + " dias guardados · " + (L.positive_days || 0) + " no lucro · todos juntos para estudar o que se repete";
    kpis("lrnK", [["Resultado somado", sg(L.pnl_sol), (L.days || 0) + " dias", "pnl"], ["Dias no lucro", (L.positive_days || 0) + " de " + (L.days || 0), "", "hit"],
      ["Melhor dia", L.best ? esc(L.best.split("-").reverse().join("/")) : "–", "", "tr"], ["Pior dia", L.worst ? esc(L.worst.split("-").reverse().join("/")) : "–", "", "pos"]]);
    let accD = 0;
    $("lrnChartSub").textContent = (RL ? "carteira REAL · " : "carteira fictícia · ") + (L.days || 0) + " dias guardados";
    $("lrnChart").innerHTML = lineChart((L.series || []).map((d) => { accD += d.pnl_sol || 0; return { t: new Date(d.dia + "T23:59:59Z").getTime(), v: accD, label: d.dia.split("-").reverse().join("/") + " " + (d.pnl_sol > 0 ? "+" : "") + s4(d.pnl_sol) + " SOL no dia" }; }));
    $("lrnSug").innerHTML = (L.suggestions || []).map((s) => '<p><span class="tag ' + (s.area === "info" ? "neutral" : s.area === "repetido" ? "loss" : "sim") + '">' + esc(s.area) + "</span> " + esc(s.texto) + (s.base ? ' <span class="muted">(base: ' + s.base + ")</span>" : "") + "</p>").join("");
    table("lrnRec", ["Problema", "Dias", "Último"], (L.recurring || []).map((x) => [esc(x.titulo), String(x.dias), esc((x.ultimo || "").split("-").reverse().join("/"))]), "Nada se repetiu ainda.");
    table("lrnOri", ["Origem", "Dias", "Dias no lucro", "Trades", "Resultado"], (L.origins || []).map((x) => [esc(x.nome), String(x.dias), String(x.dias_positivos), String(x.trades), sg(x.pnl_sol)]), "Sem dias guardados.");
    table("lrnDays", ["Dia", "Resultado", "Trades", "Acerto", "Saldo no fim"], (L.series || []).slice().reverse().map((d) => [esc(d.dia.split("-").reverse().join("/")), sg(d.pnl_sol), String(d.trades || 0), d.acerto == null ? "–" : f(d.acerto * 100, 0) + "%", d.equity_end == null ? "–" : s4(d.equity_end) + " SOL"]), "Sem dias guardados.");
  }
  document.addEventListener("change", (e) => { if (e.target.id === "daySel") { DAY = e.target.value; loadDaily(); } });

  let STP80 = 1, STP_T = null;
  async function loadSteps() {
    clearTimeout(STP_T); STP_T = setTimeout(() => { if (VIEW === "elite") loadSteps(); }, 5000);
    const r = await BB.api("/api/pump/elite/steps?only80=" + STP80);
    if (r.error) return;
    $("stpFol").textContent = (r.following || []).length + " de " + (r.recommended || []).length + " sugeridos sendo copiados agora";
    const act = (x) => {
      const a = x.bot_action || "";
      if (!a) return '<span class="muted">' + (x.kind === "buy" ? "não visto pelo robô" : "–") + "</span>";
      const cls = /não copiou|falhou|robô|não chegou/.test(a) ? "loss" : /aguardando|segurando/.test(a) ? "pause" : "win";
      return '<span class="tag ' + cls + '">' + esc(a) + "</span>" + (x.bot_reason ? "<small>" + esc(x.bot_reason) + "</small>" : "");
    };
    const posi = (p) => !p ? "–" : p.open ? '<span class="tag sim">aberta</span> ' + (p.chg_pct == null ? "" : '<span class="' + (p.chg_pct >= 0 ? "up" : "down") + '">' + (p.chg_pct > 0 ? "+" : "") + f(p.chg_pct, 1) + "%</span>")
      : '<span class="tag neutral">fechada</span> ' + sg(p.pnl_sol) + (p.reason ? "<small>" + esc(p.reason) + "</small>" : "");
    table("stpTbl", ["Quando", "Trader", "Fez", "Token", "SOL", "O robô", "Sua posição"], (r.steps || []).map((x) => [dt(x.t * 1000), esc(x.name),
      x.kind === "buy" ? '<span class="tag buy">Compra</span>' : '<span class="tag loss">Venda</span>', pfM(x.mint, x.symbol), s4(x.sol), act(x), posi(x.position)]),
      STP80 ? "Nenhum passo dos sugeridos (80%+) desde que o servidor ligou." : "Nenhum passo dos maiores traders desde que o servidor ligou.");
  }
  // 0.32.276: link "Top traders → Laboratório" abre a tela já na aba certa
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("[data-gotrt]");
    if (!a) return;
    TRT = a.dataset.gotrt;
    try { localStorage.setItem("pf_trt", TRT); } catch (er) { /* */ }
  }, true);
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#stpTabs button"); if (!b) return;
    STP80 = +b.dataset.stp80; document.querySelectorAll("#stpTabs button").forEach((x) => x.classList.toggle("on", x === b)); loadSteps();
  });
  async function loadElite() {
    clearTimeout(EL_T); EL_T = setTimeout(() => { if (VIEW === "elite") loadElite(); }, 20000);
    const r = await BB.api("/api/pump/elite");
    if (r.error) { toast(r.error); return; }
    const st = r.study || {}, a = st.all || {}, au = r.auto || {}, per = (au.summary || {}).period || {}, pct = (v) => (v == null ? "–" : (v > 0 ? "+" : "") + f(v, 0) + "%");
    $("elSub").textContent = (r.traders || []).length ? (r.traders || []).length + " maiores traders seguidos · atualiza a cada 20 s" : (r.has_key ? "esperando o ranking da Solana Tracker carregar" : "sem chave da Solana Tracker: cole a sua em Carteiras → Chaves (ou o admin configura a do sistema)");
    kpis("elKpis", [["Traders seguidos", String((r.traders || []).length), "os maiores por lucro realizado", "usr"], ["Sinais abertos", String((r.open || []).length), "acompanhados por 60 min", "mon"],
      ["Sinais estudados", String(st.signals || 0), a.n ? "pico médio " + pct(a.avg_peak) + " · fim " + pct(a.avg_60) : "aparecem depois de 60 min", "tr"],
      ["Compra automática", r.settings_on ? "ligada" : "desligada", "resultado: " + s4(per.pnl_sol || 0) + " SOL", "pnl"]]);
    kpis("elResK", [["Lucro acumulado", sg(per.pnl_sol || 0), (per.closed || 0) + " operações fechadas", "pnl"], ["Acerto", per.win_rate == null ? "–" : f(per.win_rate * 100, 0) + "%", "depois das taxas", "hit"],
      ["Fator de lucro", per.profit_factor == null ? "–" : f(per.profit_factor, 2), "ganhos ÷ perdas (acima de 1,3 é bom)", "tr"]]);
    const closed = (au.items || []).filter((x) => !x.open && x.saida_em).sort((x, y) => new Date(x.saida_em) - new Date(y.saida_em));
    let acc = 0;
    $("elChart").innerHTML = lineChart(closed.map((x) => { acc += x.pnl_sol || 0; return { t: new Date(x.saida_em).getTime(), v: acc, label: (x.symbol || "") + " " + (x.pnl_sol > 0 ? "+" : "") + s4(x.pnl_sol) }; }));
    table("elOps", ["Token", "Entrou", "Situação", "Resultado", "Saiu", "Por que saiu", "Duração"], (au.items || []).slice(0, 30).map((x) => [pfM(x.mint, x.symbol), dt(x.entrada_em) + "<small>" + s4(x.sol_in) + " SOL</small>",
      x.open ? '<span class="tag sim">aberta</span>' : '<span class="tag neutral">fechada</span>', x.pnl_sol == null ? (x.pnl_pct == null ? "–" : pct(x.pnl_pct)) : sg(x.pnl_sol) + "<small>" + pct(x.pnl_pct) + "</small>", dt(x.saida_em), esc(x.motivo_saida || ""), hms(x.duration_s)]), "Nenhuma compra automática ainda.");
    const buy = (m, s) => '<button class="btn sm primary" data-buy="' + esc(m) + '" data-sym="' + esc(s || "") + '">Comprar</button>';
    table("elOpen", ["Token", "Sinal", "Traders", "SOL deles", "Desde", "Agora", "Pico", ""], (r.open || []).map((s) => [pfM(s.mint, s.symbol), esc(s.reason), esc((s.names || []).join(", ")), s4(s.sol), dt(s.created_at), pct(s.now_pct), pct(s.peak_pct), buy(s.mint, s.symbol)]), "Nenhum sinal agora.");
    $("elSug").innerHTML = (r.suggestions || []).map((s) => '<p><span class="tag ' + (s.tipo === "info" ? "neutral" : "sim") + '">' + esc(s.tipo) + "</span> " + esc(s.texto) + (s.base ? ' <span class="muted">(base: ' + s.base + ")</span>" : "") + "</p>").join("");
    $("elStSub").textContent = "o que aconteceu em 60 min depois de cada sinal · " + (st.signals || 0) + " sinais encerrados";
    kpis("elStK", [["Chegaram a +30%", a.n ? f(a.hit30_pct, 0) + "%" : "–", "em algum momento dos 60 min", "hit"], ["Caíram 30% ou mais", a.n ? f(a.dump30_pct, 0) + "%" : "–", "em algum momento", "pos"], ["Pico médio", pct(a.avg_peak), "maior alta depois do sinal", "pnl"], ["Fim (60 min)", pct(a.avg_60), "onde estava depois de 1 hora", "tr"]]);
    table("elByN", ["Traders no token", "Sinais", "Chegou a +30%", "Caiu 30%+", "Fim (60 min)"], ["1", "2", "3+"].map((k) => { const b = (st.by_n || {})[k] || {}; return [k, String(b.n || 0), b.n ? f(b.hit30_pct, 0) + "%" : "–", b.n ? f(b.dump30_pct, 0) + "%" : "–", pct(b.avg_60)]; }), "");
    const trs = (st.traders || []).filter((x) => x.n >= 1).slice(0, 12);
    $("elBars").innerHTML = barChart(trs.map((x) => ({ label: x.name, v: x.avg_60 || 0, n: x.n })));
    table("elTrSt", ["Trader", "Sinais", "Chegou a +30%", "Caiu 30%+", "Pico médio", "Fim (60 min)", "Vende em até 5 min"], trs.map((x) => [esc(x.name), String(x.n), f(x.hit30_pct, 0) + "%", f(x.dump30_pct, 0) + "%", pct(x.avg_peak), pct(x.avg_60), f(x.sells_fast_pct, 0) + "%"]), "Sem sinais encerrados ainda.");
    table("elFeed", ["Quando", "Trader", "Operação", "Token", "SOL"], (r.feed || []).slice(0, 40).map((x) => [dt(x.t * 1000), esc(x.name), x.kind === "buy" ? '<span class="tag buy">Compra</span>' : '<span class="tag loss">Venda</span>', pfM(x.mint, x.symbol), s4(x.sol)]), "Ainda nenhuma negociação vista desde que o servidor ligou.");
    EL = r; renderEliteTraders();
    table("elClosed", ["Token", "Traders", "Quando", "5 min", "15 min", "60 min", "Pico", "Queda máx."], (r.closed || []).map((s) => [pfM(s.mint, s.symbol), esc((s.names || []).join(", ")), dt(s.created_at), pct((s.marks || {})["5"]), pct((s.marks || {})["15"]), pct((s.marks || {})["60"]), pct(s.peak_pct), pct(s.low_pct)]), "Nenhum sinal encerrado ainda.");
  }

  // ------------------------------------------------------------------ explorar (/api/pump/explore, 0.28.0)
  let EX = null, EX_TAB = "graduating", EX_T = null;
  const EX_AUTO = { data: null, at: 0, updatedAt: 0, stale: false, busy: false, pending: false, revision: 0, days: 30, error: "", saving: false, values: {} };
  const AUTO_PRESETS = {
    filters: { pump_ex_auto_min_pressure: 60, pump_ex_auto_min_holders: 100, pump_ex_auto_max_risk: 6, pump_ex_auto_curve_min: 60, pump_ex_auto_curve_max: 95, pump_ex_auto_max_chg5: 150 },
    protections: { pump_ar_sol: 0.05, pump_ar_max_open: 3, pump_ar_max_h: 4, pump_ar_daily_loss: 0.25, pump_ar_streak_n: 3, pump_ar_streak_h: 1, pump_ar_stop_pct: 25, pump_ar_tp1_pct: 40, pump_ar_tp1_frac: 50, pump_ar_trail_start: 40, pump_ar_trail_dist: 15, pump_ar_tp_pct: 150, pump_ar_max_hold_min: 30, pump_ar_smart: true }
  };
  const isAutoCfg = (key) => key.startsWith("pump_ex_auto_") || key.startsWith("pump_ar_");
  const autoValue = (key, c) => Object.prototype.hasOwnProperty.call(EX_AUTO.values, key) ? EX_AUTO.values[key] : c[key];
  const autoNum = (v) => typeof v === "number" && Number.isFinite(v) ? v : null;
  const autoDate = (v) => v && Number.isFinite(new Date(v).getTime()) ? esc(dt(v)) : "n/d";
  const autoRate = (v) => autoNum(v) == null ? "n/d" : f(v * 100, 1) + "%";
  const autoFactor = (s) => s.profit_factor_unbounded ? "sem perdas" : autoNum(s.profit_factor) == null ? "n/d" : f(s.profit_factor, 2);
  function autoControls() {
    document.querySelectorAll('[data-view="explorar"] [data-cfg], [data-view="explorar"] [data-toggle], [data-auto-preset], [data-view="explorar"] [data-set]').forEach((el) => {
      const key = el.dataset.cfg || el.dataset.toggle || el.dataset.set;
      if (el.dataset.autoPreset || key && isAutoCfg(key)) el.disabled = EX_AUTO.saving || !D;
    });
  }
  async function loadAutoTrades(force) {
    if (EX_AUTO.busy) { if (force) EX_AUTO.pending = true; return; }
    if (EX_AUTO.saving || !force && Date.now() - EX_AUTO.at < 10000) return;
    EX_AUTO.busy = true; EX_AUTO.at = Date.now();
    const revision = EX_AUTO.revision, days = EX_AUTO.days;
    try {
      const r = await BB.api("/api/pump/auto-trades?origem=explorar&days=" + days);
      if (revision !== EX_AUTO.revision) { EX_AUTO.pending = true; return; }
      if (!r.status || !Array.isArray(r.items)) { EX_AUTO.error = r.error || "resposta do histórico indisponível"; }
      else { EX_AUTO.data = r; EX_AUTO.updatedAt = Date.now(); EX_AUTO.stale = false; EX_AUTO.error = ""; }
    } catch (e) {
      if (revision === EX_AUTO.revision) EX_AUTO.error = e.message || "falha de conexão";
    } finally {
      EX_AUTO.busy = false;
      if (VIEW === "explorar") renderAutoTrades();
      if (EX_AUTO.pending && !EX_AUTO.saving) { EX_AUTO.pending = false; if (VIEW === "explorar") loadAutoTrades(true); }
    }
  }
  function renderAutoState() {
    autoControls();
    const c = cfg(), enabled = !!autoValue("pump_ex_auto_on", c), r = EX_AUTO.data, status = r && r.status || {};
    const stale = !EX_AUTO.updatedAt || Date.now() - EX_AUTO.updatedAt > 30000;
    let text, tone = "muted";
    if (EX_AUTO.saving) text = "Salvando as opções das automáticas…";
    else if (!D) text = "Carregando as entradas automáticas";
    else if (!enabled) text = "Desligada · nenhuma nova entrada automática do Explorar. Posições abertas continuam protegidas.";
    else if (EX_AUTO.error || stale) { text = "Estado aguardando atualização" + (EX_AUTO.error ? ": " + EX_AUTO.error : ".") + " As entradas dependem das travas do motor."; tone = "warn"; }
    else if (status.paused || status.ready === false) {
      text = "Pausada: " + (status.reason || "aguardando o histórico para operar com segurança"); tone = "warn";
      if (autoNum(status.until) != null && status.until * 1000 > Date.now()) text += " · até " + new Date(status.until * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", timeZoneName: "short" });
    } else { text = "Ativa · " + f(autoNum(status.open) || 0, 0) + " posições automáticas abertas · " + f(autoNum(status.entries_h) || 0, 0) + " entradas na última hora."; tone = "up"; }
    $("exAutoState").className = "auto-state " + tone;
    if (EX_AUTO.saving || !D) busy("exAutoState", EX_AUTO.saving ? "Salvando as opções das automáticas" : "Carregando as entradas automáticas");
    else $("exAutoState").textContent = text;
    const real = D && D.real || {};
    $("exAutoMode").textContent = c.pump_auto_real && real.enabled && real.allowed
      ? "A cópia REAL das automáticas já está ligada nos controles existentes. Cada operação REAL aparece identificada; os resumos abaixo usam só o simulado."
      : "Modo simulado para estas entradas. Para considerar dinheiro real, primeiro acompanhe o critério do histórico abaixo.";
    $("exAutoBoost").textContent = c.pump_manual_boost_on ? "Boost ON no token: vende todo o restante em +" + f(autoNum(c.pump_manual_boost_tp) == null ? 80 : c.pump_manual_boost_tp, 0) + "%. Usa a regra de Boost já configurada no botão Comprar." : "A saída por Boost está desligada na configuração existente do botão Comprar.";
  }
  function autoAfter(row, key) {
    if (row.open) return key.replace("m", " min") + ": aguarda a saída";
    const after = row.depois && typeof row.depois === "object" ? row.depois : {};
    if (!Object.prototype.hasOwnProperty.call(after, key)) return key.replace("m", " min") + ": aguardando foto";
    const v = autoNum(after[key]);
    if (v == null) return key.replace("m", " min") + ": foto indisponível";
    return key.replace("m", " min") + ": " + (v > 0 ? "subiu " : v < 0 ? "caiu " : "não variou ") + pc(v) + " depois que saiu";
  }
  function renderAutoTrades() {
    renderAutoState();
    const r = EX_AUTO.data, notice = $("exAutoReadiness");
    document.querySelectorAll("[data-auto-days]").forEach((b) => { b.classList.toggle("on", +b.dataset.autoDays === EX_AUTO.days); b.setAttribute("aria-pressed", String(+b.dataset.autoDays === EX_AUTO.days)); });
    if (!r) {
      $("exAutoKpis").innerHTML = "";
      if (EX_AUTO.error) $("exAutoTradesSub").textContent = "Não foi possível carregar: " + EX_AUTO.error; else busy("exAutoTradesSub", "Carregando as operações automáticas");
      notice.textContent = "Ainda não recomendado para dinheiro real: aguardando o histórico das automáticas."; notice.className = "auto-readiness muted";
      table("exAutoTrades", ["Token", "Entrou", "Situação", "Resultado", "Saiu", "Por que saiu", "Duração", "Melhor momento", "Depois que saiu"], [], EX_AUTO.error ? "Histórico indisponível. A tela tentará atualizar novamente." : BB.loader("Carregando as operações"));
      return;
    }
    const sums = r.summary || {}, day = sums.day || {}, period = sums.period || {}, ready = r.readiness || {};
    const stale = EX_AUTO.error || Date.now() - EX_AUTO.updatedAt > 30000;
    $("exAutoTradesSub").textContent = "Explorar · últimos " + EX_AUTO.days + " dias · resumos só do simulado, após taxas · " + (stale ? "dados desatualizados: " + (EX_AUTO.error || "aguardando atualização") : r.error || "atualizado " + dt(EX_AUTO.updatedAt));
    kpis("exAutoKpis", [["Hoje (UTC) · simulado", sg(autoNum(day.pnl_sol)), f(autoNum(day.closed) || 0, 0) + " operações fechadas", "pnl"],
      ["Período · simulado", sg(autoNum(period.pnl_sol)), f(autoNum(period.closed) || 0, 0) + " operações fechadas em " + EX_AUTO.days + " dias", "tr"],
      ["Acerto · simulado", autoRate(period.win_rate), "hoje: " + autoRate(day.win_rate), "hit"],
      ["Fator de lucro · simulado", autoFactor(period), "hoje: " + autoFactor(day), "pnl"]]);
    const readyText = ready.reason || "Ainda não recomendado para dinheiro real: histórico insuficiente.";
    notice.textContent = (stale || r.error ? "Ainda não recomendado para dinheiro real: histórico incompleto ou desatualizado. " : "") + readyText + " · " + f(autoNum(ready.closed_sim) || 0, 0) + " fechadas em " + f(autoNum(ready.days_sim) || 0, 0) + " dias de simulado · acerto " + autoRate(ready.win_rate) + " · fator " + autoFactor(ready) + (ready.recommended && !stale && !r.error ? ". A execução real continua dependendo dos controles existentes." : "");
    notice.className = "auto-readiness " + (ready.recommended && !stale && !r.error ? "up" : "warn");
    // 0.31.19: ganhou × perdeu, pedido do dono ("mostrar trades que ganhou, que perdeu e a porcentagem")
    // 0.31.39: a pedido do dono os ganhos acima de 20× continuam na conta (na 0.31.38 saíam); só aparecem marcados
    const allClosed = r.items.filter((x) => !x.open && !x.real && autoNum(x.pnl_sol) != null), SUS = allClosed.filter((x) => x.suspeito);
    const closed = allClosed, opn = r.items.filter((x) => x.open && !x.real);
    $("exAutoSus").hidden = true;
    $("exAutoSus").textContent = SUS.length ? SUS.length + (SUS.length === 1 ? " trade suspeito ficou" : " trades suspeitos ficaram") + " FORA da conta (" + SUS.map((x) => String(x.symbol || "") + " " + pc(autoNum(x.pnl_pct))).join(", ") + ", somando " + s4(SUS.reduce((a, x) => a + (autoNum(x.pnl_sol) || 0), 0)) + " SOL). Ganho acima de 20× num token da pump.fun quase sempre é preço lido errado; use o filtro Suspeitos para conferir." : "";
    autoBlocks("exAutoWL", "exAutoEx", closed, opn);
    const FL = EX_AUTO.filt || "all", rows = r.items.filter((x) => FL === "all" || (FL === "sus" ? !!x.suspeito : FL === "open" ? x.open : !x.open && (FL === "win" ? x.pnl_sol > 0 : x.pnl_sol <= 0)));
    document.querySelectorAll("[data-auto-filt]").forEach((b) => b.classList.toggle("on", b.dataset.autoFilt === FL));
    autoTable("exAutoTrades", rows, "Nenhuma operação automática do Explorar neste período. Começa desligada; ao ligar, só entra quando todos os filtros passam.");
    renderRealAuto(r);
  }
  // 0.31.44 (pedido do dono): o mesmo quadro para a carteira REAL — só as linhas reais do Explorar, já com taxas
  function renderRealAuto(r) {
    const R = (r.items || []).filter((x) => x.real), closed = R.filter((x) => !x.open && autoNum(x.pnl_sol) != null), opn = R.filter((x) => x.open);
    const today = new Date().toISOString().slice(0, 10), dayC = closed.filter((x) => x.saida_em && new Date(x.saida_em).toISOString().slice(0, 10) === today);
    const st = (a) => { const g = a.reduce((s, x) => s + Math.max(0, x.pnl_sol), 0), l = -a.reduce((s, x) => s + Math.min(0, x.pnl_sol), 0);
      return { pnl_sol: g - l, closed: a.length, win_rate: a.length ? a.filter((x) => x.pnl_sol > 0).length / a.length : null, profit_factor: l ? g / l : null, profit_factor_unbounded: g > 0 && !l }; };
    const P = st(closed), Dd = st(dayC), real = D && D.real || {};
    $("exRealSub").textContent = "Explorar · últimos " + EX_AUTO.days + " dias · só as compras reais, já com taxas";
    $("exRealNote").textContent = real.enabled ? "Execução real LIGADA: cada compra fictícia do Explorar também é feita na carteira real, com o valor e os limites da carteira real." : "Execução real desligada agora. Aqui aparecem as compras reais já feitas no período.";
    $("exRealNote").className = "auto-readiness " + (real.enabled ? "up" : "muted");
    kpis("exRealKpis", [["Hoje (UTC) · real", sg(Dd.pnl_sol), Dd.closed + " operações fechadas", "pnl"],
      ["Período · real", sg(P.pnl_sol), P.closed + " operações fechadas em " + EX_AUTO.days + " dias", "tr"],
      ["Acerto · real", autoRate(P.win_rate), "hoje: " + autoRate(Dd.win_rate), "hit"],
      ["Fator de lucro · real", autoFactor(P), "hoje: " + autoFactor(Dd), "pnl"]]);
    autoBlocks("exRealWL", "exRealEx", closed, opn);
    const FL = EX_AUTO.rfilt || "all", rows = R.filter((x) => FL === "all" || (FL === "open" ? x.open : !x.open && (FL === "win" ? x.pnl_sol > 0 : x.pnl_sol <= 0)));
    document.querySelectorAll("[data-real-filt]").forEach((b) => b.classList.toggle("on", b.dataset.realFilt === FL));
    autoTable("exRealTrades", rows, "Nenhuma compra real do Explorar neste período.");
  }
  function autoBlocks(wlId, exId, closed, opn) {
    const W = closed.filter((x) => x.pnl_sol > 0), L = closed.filter((x) => x.pnl_sol <= 0);
    const sum = (a, k) => a.reduce((s, x) => s + (autoNum(x[k]) || 0), 0), avg = (a, k) => (a.length ? sum(a, k) / a.length : null);
    const share = (a) => (closed.length ? f(a.length / closed.length * 100, 0) + "% das fechadas" : "sem fechadas");
    const big = (a, best) => a.reduce((m, x) => (m == null || (best ? x.pnl_sol > m.pnl_sol : x.pnl_sol < m.pnl_sol) ? x : m), null);
    const bw = big(W, true), bl = big(L, false);
    kpis(wlId, [["Ganhou", '<span class="up">' + W.length + "</span>", share(W) + " · " + sg(sum(W, "pnl_sol")) + " · média " + pc(avg(W, "pnl_pct")), "hit"],
      ["Perdeu", '<span class="down">' + L.length + "</span>", share(L) + " · " + sg(sum(L, "pnl_sol")) + " · média " + pc(avg(L, "pnl_pct")), "mon"],
      ["Maior ganho", bw ? pc(autoNum(bw.pnl_pct)) : "–", bw ? esc(String(bw.symbol || "")) + " · " + sg(bw.pnl_sol) : "nenhum ainda", "pnl"],
      ["Maior perda", bl ? pc(autoNum(bl.pnl_pct)) : "–", bl ? esc(String(bl.symbol || "")) + " · " + sg(bl.pnl_sol) : "nenhuma ainda", "pnl"],
      ["Abertas agora", String(opn.length), opn.length ? "estimativa " + sg(sum(opn, "pnl_sol")) : "nenhuma", "pos"]]);
    // a conta que o Bruxo faz de cabeça: perda média por erro (e no stop × stop configurado), ganho médio por acerto e
    // ganho esperado por trade (acerto × ganho médio − erro × perda média), com todos os trades
    const stopCfg = autoNum(autoValue("pump_ar_stop_pct", cfg())), ST = L.filter((x) => /^stop de perda/i.test(String(x.motivo_saida || "")));
    const wr = closed.length ? W.length / closed.length : null, aw = avg(W, "pnl_sol"), al = avg(L, "pnl_sol");
    const exp = closed.length ? sum(closed, "pnl_sol") / closed.length : null;
    kpis(exId, [["Ganho médio por acerto", aw == null ? "–" : sg(aw), W.length ? "média " + pc(avg(W, "pnl_pct")) + " · " + W.length + " acertos" : "sem acertos", "hit"],
      ["Perda média por erro", al == null ? "–" : sg(al), L.length ? "média " + pc(avg(L, "pnl_pct")) + " · " + L.length + " erros" : "sem erros", "mon"],
      ["Perda real no stop", ST.length ? pc(avg(ST, "pnl_pct")) : "–", (stopCfg ? "stop configurado −" + f(stopCfg, 0) + "%" : "stop configurado n/d") + (ST.length ? " · " + ST.length + " saídas no stop" + (avg(ST, "pnl_pct") < -(stopCfg || 0) - 5 ? " · escorregou" : "") : ""), "mon"],
      ["Ganho esperado por trade", exp == null ? "–" : sg(exp), wr == null ? "sem fechadas" : (exp > 0 ? "positivo: perde pouco e ganha mais" : "negativo: as perdas pesam mais") + " · " + closed.length + " trades", "pnl"]]);
  }
  function autoTable(id, rows, empty) {
    const PV = { lixo: "loss", fraco: "neutral", "possível": "sim", "chance alta": "win", suspeito: "pause" };
    table(id, ["Token", "Entrou", "Situação", "Resultado", "Saiu", "Por que saiu", "Duração", "Melhor momento", "Depois que saiu"], rows.map((row) => {
      const mint = String(row.mint || ""), partials = Array.isArray(row.partial_exits) ? row.partial_exits.length : 0;
      return [pfM(mint, String(row.symbol || "")) + '<small><span class="tag ' + (row.real ? 'real">REAL' : 'sim">FICTÍCIA') + "</span> · Explorar</small>",
        autoDate(row.entrada_em) + "<small>" + s4(autoNum(row.sol_in)) + " SOL</small>" + '<span class="tag ' + (PV[row.veredito] || "neutral") + '">' + esc(String(row.veredito || "n/d")) + "</span><small>chance: " + (autoNum(row.chance) == null ? "n/d" : f(row.chance, 0) + "%") + "</small>",
        '<span class="tag ' + (row.open ? 'sim">aberta' : 'neutral">fechada') + "</span>" + (partials ? "<small>" + partials + " venda(s) em partes</small>" : ""),
        sg(autoNum(row.pnl_sol)) + "<small>" + pc(autoNum(row.pnl_pct)) + (row.open ? " · estimativa em aberto" : "") + "</small>",
        row.open ? "–" : autoDate(row.saida_em), esc(String(row.motivo_saida || (row.open ? partials ? "venda em partes; restante protegido" : "aguardando saída" : "n/d"))),
        hms(autoNum(row.duration_s)), pc(autoNum(row.best_pct)) + "<small>pior: " + pc(autoNum(row.worst_pct)) + "</small>",
        '<div class="auto-after">' + autoAfter(row, "15m") + "<small>" + autoAfter(row, "60m") + "</small></div>"];
    }), empty);
  }
  // 0.31.66 (pedido do dono): primeiro o que é igual para todas as contas (BASE GERAL), depois quanto disso é da sua conta
  // 0.31.68: só a BASE GERAL (igual em todas as contas); quanto veio desta conta fica na dica do mouse (o dono achou confuso)
  const baseTag = (n, sua) => '<span class="tag pause" title="' + (sua || 0) + ' destas operações aconteceram nesta conta">BASE GERAL ' + (n || 0) + "</span>";
  // 0.31.71 (pedido do dono): Base geral — o cérebro do robô
  // 0.31.85 (pedido do dono): evoluções do cérebro — relatório de cada uma, comparação e voltar para uma anterior
  let EVO = null;
  const pctN = (v) => v == null ? "–" : f(v * 100, 0) + "%";
  async function loadEvo() {
    const r = await BB.api("/api/pump/base/evolucoes"); if (r.error || !$("evoTbl")) return;
    EVO = r; const L = r.evolucoes || [], fz = r.congelado;
    $("evoSub").textContent = L.length + " evoluções · " + (fz ? "sua conta está CONGELADA na E" + fz.numero : "sua conta está no automático (aprende e aplica sozinho)");
    $("evoAuto").hidden = !fz;
    $("evoFreeze").innerHTML = fz ? '<div class="help" style="border-color:var(--warn,#f5a623)"><p><b>Cérebro congelado na E' + fz.numero + "</b> desde " + dt(fz.desde) + ": o Explorar usa as " + (fz.bloqueios || []).length + " faixa(s) bloqueada(s) daquela evolução e o Ajuste automático está parado.</p></div>" : "";
    table("evoTbl", ["Evolução", "Desde", "O que mudou", "Faixas bloqueadas", "Operações", "Acerto", "Lucro", "Por operação", "Barrados", "Real", ""], L.map((x, i) => [
      "<b>E" + x.numero + "</b>" + (i === 0 ? ' <span class="tag win">atual</span>' : "") + (fz && fz.numero === x.numero ? ' <span class="tag neutral">congelado</span>' : ""),
      dt(x.em), '<span class="wrapcell">' + (x.mudancas || []).map(esc).join("<br>") + "</span>", String(x.bloqueios), String(x.operacoes), pctN(x.acerto), sg(x.lucro_sol),
      x.por_trade == null ? "–" : sg(x.por_trade), String(x.sombras), x.real_operacoes ? x.real_operacoes + " · " + sg(x.real_lucro_sol) : "–",
      '<button class="btn sm" data-evorep="' + x.numero + '">Relatório</button> ' + (fz && fz.numero === x.numero ? "" : '<button class="btn sm" data-evoback="' + x.numero + '">Voltar para esta</button>')]),
      "As evoluções começam na próxima foto da Base geral (até 30 min depois de o servidor subir).");
    const opts = L.map((x) => '<option value="' + x.numero + '">E' + x.numero + " · " + dt(x.em) + "</option>").join("");
    const a = $("evoA").value, b = $("evoB").value;
    $("evoA").innerHTML = opts; $("evoB").innerHTML = opts;
    if (a) $("evoA").value = a; else if (L[1]) $("evoA").value = L[1].numero;
    if (b) $("evoB").value = b; else if (L[0]) $("evoB").value = L[0].numero;
  }
  async function showEvo(n) {
    const r = await BB.api("/api/pump/base/evolucoes/" + n); if (r.error) { toast(r.error); return; }
    $("evoOut").innerHTML = "<h3>Relatório da E" + n + "</h3><p class=\"muted\">de " + dt(r.em) + " até " + (r.ate ? dt(r.ate) : "agora") + " · " + f(r.dias || 0, 1) + " dia(s)</p>" +
      '<div class="kpis" id="evoK"></div><div class="grid2"><div><h4>O que aprendeu</h4><div class="tbl-wrap"><table id="evoL" class="daytbl"></table></div></div><div><h4>Por que perdeu</h4><div class="tbl-wrap"><table id="evoM" class="daytbl"></table></div></div></div>' +
      '<h4>Piores operações</h4><div class="tbl-wrap"><table id="evoP" class="daytbl"></table></div><h4>Ajustes automáticos da sua conta no período</h4><div class="tbl-wrap"><table id="evoJ" class="daytbl"></table></div>';
    kpis("evoK", [["Operações", String(r.operacoes), r.ganhos + " ganhos · " + r.perdas + " perdas", "tr"], ["Acerto", pctN(r.acerto), "média " + (r.media_pct == null ? "–" : pc(r.media_pct)), "hit"],
      ["Lucro", sg(r.lucro_sol), r.por_trade == null ? "–" : sg(r.por_trade) + " por operação", "pnl"],
      ["Barrados (sombras)", String(r.sombras), r.sombras ? "média se tivesse entrado " + pc(r.sombras_media_pct) + " · " + r.sombras_ganhariam + " ganhariam" : "–", "mon"],
      ["Real", String(r.real_operacoes), r.real_operacoes ? sg(r.real_lucro_sol) : "sem operações reais", "wallet"]]);
    table("evoL", ["O que mudou"], (r.aprendeu || []).map((x) => ['<span class="wrapcell">' + esc(x) + "</span>"]), "–");
    table("evoM", ["Motivo", "Vezes"], (r.motivos_perda || []).map((x) => ['<span class="wrapcell">' + esc(x.motivo) + "</span>", String(x.n)]), "Nenhuma perda no período.");
    table("evoP", ["Fechou", "Token", "Resultado", "%", "Motivo"], (r.piores || []).map((x) => [dt(x.closed_at), esc(x.symbol || "?"), sg(x.pnl_sol), pc(x.pnl_pct), '<span class="wrapcell">' + esc(x.reason || "") + "</span>"]), "Nenhuma perda no período.");
    table("evoJ", ["Quando", "Ação", "Motivo"], (r.ajustes || []).map((x) => [dt(x.em), esc(x.acao), '<span class="wrapcell">' + esc(x.motivo || "") + "</span>"]), "Nenhum ajuste automático no período.");
    $("evoOut").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  async function compareEvo() {
    const a = $("evoA").value, b = $("evoB").value; if (!a || !b) return;
    const r = await BB.api("/api/pump/base/evolucoes/comparar?a=" + a + "&b=" + b); if (r.error) { toast(r.error); return; }
    const money = { lucro_sol: 1, por_trade: 1, real_lucro_sol: 1 }, pcts = { acerto: 1 }, pp = { media_pct: 1, sombras_media_pct: 1 };
    const fmt = (k, v) => v == null ? "–" : money[k] ? sg(v) : pcts[k] ? pctN(v) : pp[k] ? pc(v) : f(v, 0);
    const dif = (k, v) => v == null ? "–" : money[k] ? sg(v) : pcts[k] ? (v > 0 ? "+" : "") + f(v * 100, 0) + " pts" : pp[k] ? (v > 0 ? "+" : "") + f(v, 1) + " pts" : (v > 0 ? "+" : "") + f(v, 0);
    // 0.32.24 (pedido do dono): veredito de melhora com %, variação de cada linha e explicação no mouse
    const V = r.veredito || {}, vc = V.resultado === "melhorou" ? "ok" : V.resultado === "piorou" ? "bad" : "";
    const per = (d) => (r[d] || {}).em ? dt(r[d].em) + " até " + ((r[d] || {}).ate ? dt(r[d].ate) : "agora") : "";
    $("evoOut").innerHTML = "<h3>E" + a + " × E" + b + "</h3>" +
      '<div class="decbox ' + vc + '"><b>' + (V.resultado === "melhorou" ? "Melhorou" : V.resultado === "piorou" ? "Piorou" : V.resultado === "igual" ? "Igual" : "Ainda não dá para dizer") +
      (V.pct != null ? " (" + (V.pct > 0 ? "+" : "") + f(V.pct, 1) + "%)" : "") + "</b> — " + esc(V.texto || "") + "</div>" +
      '<p class="muted">E' + a + ": " + esc(per("a")) + " · E" + b + ": " + esc(per("b")) + " · a diferença é E" + b + " − E" + a + ". Passe o mouse no nome de cada linha para ver o que ela significa.</p>" +
      '<div class="tbl-wrap"><table id="evoC" class="daytbl"></table></div>';
    const vd = (x) => x.melhor === "melhorou" ? '<span class="up" title="nesta linha, a E' + b + ' foi melhor">melhorou</span>' : x.melhor === "piorou" ? '<span class="down" title="nesta linha, a E' + b + ' foi pior">piorou</span>' : '<span class="muted" title="esta linha é só informação, ou não mudou">–</span>';
    table("evoC", ["", "E" + a, "E" + b, "Diferença", "Variação", "Melhorou?"], (r.linhas || []).map((x) => ['<span class="hovhelp" title="' + esc(x.explica || "") + '">' + esc(x.nome) + "</span>",
      fmt(x.chave, x.a), fmt(x.chave, x.b), dif(x.chave, x.diferenca), x.pct == null ? "–" : (x.pct > 0 ? "+" : "") + f(x.pct, 1) + "%", vd(x)]), "–");
  }
  // 0.32.73 (pedido do dono): relatório do Copiar igual a cada 6 h — no Copiar igual e o aprendizado na Base geral
  const ER_VC = { manter: "win", observar: "pause", parar: "loss", "poucos dados": "neutral", ganhando: "win", perdendo: "loss", "sem dados": "neutral" };
  const erTag = (v) => '<span class="tag ' + (ER_VC[v] || "neutral") + '">' + esc(v || "–") + "</span>";
  async function loadEqRep() {
    if (!$("erW") && !$("bgEq")) return;
    const r = await BB.api("/api/pump/copy-equal/reports" + (realMode() ? "?real=1" : "")); if (r.error) return;
    const L = r.aprendizado || {};
    if ($("bgEq")) {
      $("bgEqSub").textContent = (L.relatorios || 0) + " relatórios guardados · " + (L.n || 0) + " operações · " + s4(L.pnl_sol || 0) + " SOL";
      table("bgEq", ["Carteira", "Períodos com lucro", "Operações", "Acerto", "Resultado", "Veredito"], (L.carteiras || []).map((c) => [pfW(c.wallet), c.positivos + " de " + c.periodos,
        String(c.n), c.acerto == null ? "–" : c.acerto + "%", sg(c.pnl_sol), erTag(c.veredito)]), "Ainda sem relatórios de 6 h com operações (o 1º sai 10 min depois de subir e depois a cada 6 h).");
    }
    if (!$("erW")) return;
    const A = r.agora || {}, T = A.total || {};
    $("erSub").textContent = "ganhos, perdas, cada operação e o veredito de cada carteira · carteira " + (realMode() ? "REAL" : "FICTÍCIA") + " · último guardado: " + (r.ultimo ? dt(r.ultimo.em) : "ainda nenhum");
    $("erV").innerHTML = erTag(A.veredito) + " " + esc(A.por_que || "");
    kpis("erK", [["Resultado 6 h", sg(T.pnl_sol || 0), (T.n || 0) + " fechadas · " + (A.abertas || []).length + " abertas", "tr"], ["Acerto", T.acerto == null ? "–" : T.acerto + "%", T.n ? T.ganhos + " ganhos · " + T.perdas + " perdas" : "sem operações", "hit"],
      ["Compras vistas", String(A.vistas || 0), (A.copiadas || 0) + " copiadas", "mon"], ["Fator", T.fator == null ? "–" : f(T.fator, 2), "ganhos ÷ perdas", "pnl"]]);
    table("erW", ["Carteira", "Modo", "Vistas / copiadas", "Fechadas", "Acerto", "Resultado", "Melhor / pior", "Tempo médio", "Veredito", "Por que não copiou"], (A.carteiras || []).map((c) => [pfW(c.wallet),
      c.modo === "off" ? '<span class="dim">parado</span>' : c.modo === "both" ? "FICTÍCIA e REAL" : "FICTÍCIA", c.vistas + " / " + c.copiadas, String(c.n) + (c.abertas ? "<small>" + c.abertas + " abertas</small>" : ""),
      c.acerto == null ? "–" : c.acerto + "%", sg(c.pnl_sol), (c.melhor ? esc(c.melhor.symbol || "") + " " + pc(c.melhor.pnl_pct) : "–") + (c.pior ? "<small>" + esc(c.pior.symbol || "") + " " + pc(c.pior.pnl_pct) + "</small>" : ""),
      c.tempo_medio_s == null ? "–" : hms(c.tempo_medio_s), erTag(c.veredito) + '<small class="wrapcell">' + esc(c.por_que || "") + "</small>",
      '<span class="wrapcell">' + ((c.nao_copiou || []).map((m) => m.n + "× " + esc(m.motivo)).join("<br>") || "–") + "</span>"]), "Nenhuma carteira na lista.");
    table("erOps", ["Abriu", "Fechou", "Carteira", "Token", "Investido", "Resultado", "Pico", "Tempo", "Saída", "Veredito"], (A.operacoes || []).map((o) => [dt(o.abriu), dt(o.fechou), pfW(o.wallet), pfM(o.mint, o.symbol),
      s4(o.investido) + " SOL", sg(o.pnl_sol) + "<small>" + (o.pnl_pct == null ? "" : pc(o.pnl_pct)) + "</small>", o.pico_pct == null ? "–" : pc(o.pico_pct), o.hold_s == null ? "–" : hms(o.hold_s),
      '<span class="wrapcell">' + esc(o.saida || "") + "</span>", '<span class="wrapcell">' + esc(o.veredito || "") + "</span>"]), "Nenhuma operação fechada nas últimas 6 h.");
    table("erHist", ["Relatório de", "Veredito", "Vistas / copiadas", "Fechadas", "Acerto", "Resultado"], (r.historico || []).map((h) => [dt(h.em), erTag(h.veredito), (h.vistas || 0) + " / " + (h.copiadas || 0),
      String((h.total || {}).n || 0), (h.total || {}).acerto == null ? "–" : h.total.acerto + "%", sg((h.total || {}).pnl_sol || 0)]), "O 1º relatório é guardado 10 min depois de o sistema subir; depois a cada 6 h.");
  }
  // 0.32.41 (pedido do dono): relatório de cada aba a cada 30 min, maiores ganhos/perdas com veredito e o aprendizado
  async function loadTabReports() {
    const r = await BB.api("/api/pump/tab-reports"); if (r.error || !$("trAbas")) return;
    const A = r.agora || {}, VC = { ganhando: "win", "atenção": "pause", perdendo: "loss", "poucos dados": "neutral" };
    const vt = (v) => '<span class="tag ' + (VC[v] || "neutral") + '">' + esc(v) + "</span>";
    const g = (x) => x.n ? x.n + " · " + x.ganhos + "✓ " + x.perdas + "✗ · " + sg(x.pnl_sol) : '<span class="dim">–</span>';
    const T = A.total24 || {};
    kpis("trK", [["Resultado 24 h", sg(T.pnl_sol || 0), (T.n || 0) + " fechadas", "tr"], ["Acerto 24 h", T.acerto == null ? "–" : T.acerto + "%", "todas as abas", "hit"],
      ["Abas perdendo", String((A.abas || []).filter((a) => a.veredito === "perdendo").length), "de " + (A.abas || []).length, "usr"],
      ["Relatórios guardados", String((r.aprendizado || {}).relatorios || 0), r.ultimo ? "último " + dt(r.ultimo.em) : "o 1º sai 2 min depois de subir", "mon"]]);
    table("trAbas", ["Aba", "Últimos 30 min", "24 h", "Acerto", "Veredito", "O que está errado e como corrigir"], (A.abas || []).map((a) => ["<b>" + esc(a.aba) + "</b>", g(a.h30), g(a.h24),
      a.h24.acerto == null ? "–" : a.h24.acerto + "%", vt(a.veredito) + '<small class="wrapcell">' + esc(a.por_que) + "</small>",
      (a.causas || []).slice(0, 3).map((c) => "<b>" + c.n + "×</b> " + esc(c.texto) + " (" + sg(-c.sol) + ')<br><span class="muted small">→ ' + esc(c.corrigir) + "</span>").join("<br>") || '<span class="dim">sem perdas</span>']),
      "Nenhum trade fechado nas últimas 24 h.");
    const big = (L) => L.map((b) => [esc(b.symbol || "") + "<small>" + esc(b.aba) + " · " + dt(b.closed_at) + "</small>", sg(b.pnl_sol) + "<small>" + (b.pnl_pct == null ? "" : pc(b.pnl_pct)) + (b.best_pct == null ? "" : " · pico " + pc(b.best_pct)) + "</small>",
      '<span class="wrapcell">' + esc(b.veredito) + '</span><small class="wrapcell">' + esc(b.reason || "") + "</small>"]);
    table("trWin", ["Maior ganho", "Ganhou", "Veredito"], big(A.maiores_ganhos || []), "Sem ganhos em 24 h.");
    table("trLoss", ["Maior perda", "Perdeu", "Veredito"], big(A.maiores_perdas || []), "Sem perdas em 24 h.");
    $("trStuck").innerHTML = (A.parados || []).length ? '<div class="decbox bad" style="margin-top:10px"><b>Posições com preço parado há mais de 1 h:</b> ' + A.parados.map((p) => esc(p.symbol || "") + " (" + esc(p.aba) + ", " + p.horas + " h)").join(", ") + "</div>" : "";
    const L = r.aprendizado || {};
    table("trLearn", ["Aba", "Relatórios", "Vereditos", "Último", "Causas que se repetem (3+ relatórios)"], (L.abas || []).map((a) => [esc(a.aba), String(a.relatorios),
      Object.entries(a.vereditos || {}).map(([k, v]) => vt(k) + " " + v).join(" "), a.ultimo ? vt(a.ultimo.veredito) + "<small>" + sg(a.ultimo.pnl24) + " em 24 h</small>" : "–",
      (a.repetem || []).map((c) => esc(c.texto) + ' <span class="muted small">→ ' + esc(c.corrigir) + "</span>").join("<br>") || '<span class="dim">nada se repete ainda</span>']), "Ainda sem relatórios guardados.");
    table("trCause", ["Causa das perdas (todas as abas, 7 dias)", "Perdas", "SOL perdido", "Como corrigir"], (L.causas || []).map((c) => [esc(c.texto), String(c.n), sg(-c.sol), esc(c.corrigir)]), "Sem perdas registradas.");
  }

  // 0.32.79 (pedido do dono): marcas de 1, 5, 10 e 25 min e quanto o token caiu (ou subiu) depois do pico
  // 0.32.82 (pedido do dono): a idade era a da COMPRA; a pump.fun mostra a de agora. Mostra as duas e a hora em que nasceu.
  function bxAge(s) {
    if (s.age_min == null) return "–";
    const born = s.created_t || (s.t ? s.t - s.age_min * 60 : null);
    const now = born ? (Date.now() / 1000 - born) : null;
    return f(s.age_min, 1) + " min<small>na compra</small>" + (born ? "<small>nasceu " + new Date(born * 1000).toLocaleTimeString("pt-BR") + " · agora " + hms(Math.max(0, now)) + "</small>" : "");
  }
  // 0.32.82: detentores no sinal e 1/5/10/25 min depois (RPC do sistema; "–" = não deu para contar)
  function bxHold(s) {
    const H = s.holders || {}, ks = ["0", "1", "5", "10", "25"], last = ks.filter((k) => H[k] != null).pop();
    if (last == null) return Object.keys(H).length ? '<span class="dim">sem dado</span>' : '<span class="dim">medindo</span>';
    const ev = ks.slice(1).map((k) => (H[k] == null ? "–" : H[k])).join(" / ");
    return "<b>" + H[last] + "</b><small>no sinal " + (H["0"] == null ? "–" : H["0"]) + "</small><small>1/5/10/25 min: " + ev + "</small>";
  }
  function bxMarks(s) { return ["1", "5", "10", "25"].map((m) => (s.marks || {})[m] == null ? "–" : pc(s.marks[m])).join(" / "); }
  function bxAfterPeak(s) {
    const M = s.marks || {}, ks = Object.keys(M).filter((k) => M[k] != null).sort((a, b) => +a - +b);
    if (s.peak_pct == null || !ks.length) return '<span class="dim">–</span>';
    const k = ks[ks.length - 1], last = M[k], d = ((1 + last / 100) / (1 + s.peak_pct / 100) - 1) * 100;
    return (Math.abs(d) < 0.05 ? '<span class="dim">no pico</span>' : pc(d)) + "<small>aos " + k + " min: " + pc(last) + "</small>";
  }
  // 0.32.80 (pedido do dono): relatórios da Aba do Bruxo (30 min e 1 dia) e o aprendizado na Base geral
  let BR_P = "agora", BR = null;
  const BR_VC = { ganhando: "win", perdendo: "loss", "poucos dados": "neutral", "sem dados": "neutral" };
  const brTag = (v) => '<span class="tag ' + (BR_VC[v] || "neutral") + '">' + esc(v || "–") + "</span>";
  function renderBrDays(L) {
    $("bgBxSub").textContent = (L.dias || []).length + " dias guardados · " + s4(L.pnl_sol || 0) + " SOL somados";
    $("bgBxL").innerHTML = (L.licoes_repetidas || []).length ? '<div class="decbox"><b>Lições que se repetem:</b><br>' + L.licoes_repetidas.map((x) => esc(x.licao) + ' <span class="muted small">(' + x.dias + " dias)</span>").join("<br>") + "</div>" : "";
    table("bgBx", ["Dia", "Veredito", "Sinais / entrou", "Operações", "Acerto", "Resultado", "Dobraram (sinais)", "Pico mediano", "Dobraram (lançamentos)"], (L.dias || []).map((d) => [esc(String(d.dia || "").split("-").reverse().join("/")), brTag(d.veredito),
      (d.sinais || 0) + " / " + (d.entrou || 0), String(d.operacoes || 0), d.acerto == null ? "–" : d.acerto + "%", sg(d.pnl_sol || 0), d.dobrou_pct == null ? "–" : d.dobrou_pct + "%", d.pico_mediano == null ? "–" : pc(d.pico_mediano), d.lanc_dobrou_pct == null ? "–" : d.lanc_dobrou_pct + "%"]),
      "O 1º relatório de 1 dia é guardado na virada do dia (UTC).");
  }
  function renderBr() {
    if (!BR || !$("brK")) return;
    document.querySelectorAll("#brSeg button").forEach((b) => b.classList.toggle("on", b.dataset.brp === BR_P));
    const A = BR[BR_P] || {}, S = A.sinais || {}, E = A.estudo || {}, LA = A.lancamento || {}, O = A.operacoes || {};
    $("brSub").textContent = (BR_P === "hoje" ? "hoje desde 00:00 UTC" : "últimos 30 min") + " · último guardado: " + (BR.ultimo ? dt(BR.ultimo.em) : "ainda nenhum") + " · carteira FICTÍCIA";
    $("brV").innerHTML = brTag(A.veredito) + " " + esc(A.por_que || "");
    kpis("brK", [["Sinais de top trader", String(S.n || 0), (S.entrou || 0) + " entrou" + (S.pico_entrou != null ? " · pico " + pc(S.pico_entrou) : "") + (S.pico_nao_entrou != null ? " · não entrou " + pc(S.pico_nao_entrou) : ""), "mon"],
      ["Dobraram (sinais)", E.dobrou_pct == null ? "–" : E.dobrou_pct + "%", "pico mediano " + (E.pico_mediano == null ? "–" : pc(E.pico_mediano)) + " · −30% antes " + (E.stop_antes_pct == null ? "–" : E.stop_antes_pct + "%"), "hit"],
      ["Lançamentos", String(LA.n || 0), "dobraram " + (LA.dobrou_pct == null ? "–" : LA.dobrou_pct + "%") + " · pico " + (LA.pico_mediano == null ? "–" : pc(LA.pico_mediano)), "usr"],
      ["Operações", sg(O.pnl_sol || 0), (O.n || 0) + " fechadas · " + (O.acerto == null ? "–" : O.acerto + "%") + " · " + (A.abertas || 0) + " abertas", "pnl"]]);
    $("brL").innerHTML = (A.licoes || []).length ? '<div class="decbox ok"><b>Lições:</b><br>' + A.licoes.map(esc).join("<br>") + "</div>" : "";
    table("brG", ["Origem", "Fechadas", "Acerto", "Resultado", "Maior causa das perdas"], (O.grupos || []).map((g) => [esc(g.nome), String(g.n), g.acerto == null ? "–" : g.acerto + "%", sg(g.pnl_sol),
      (g.causas || []).slice(0, 2).map((c) => c.n + "× " + esc(c.texto) + '<br><span class="muted small">→ ' + esc(c.corrigir) + "</span>").join("<br>") || '<span class="dim">sem perdas</span>']), "Nenhuma operação fechada no período.");
    table("brB", ["Origem", "Token", "Resultado", "Pico", "Tempo", "Saída", "Veredito"], (A.maiores_ganhos || []).concat(A.maiores_perdas || []).map((o) => [esc(o.origem), pfM(o.mint, o.symbol), sg(o.pnl_sol) + "<small>" + (o.pnl_pct == null ? "" : pc(o.pnl_pct)) + "</small>",
      o.pico_pct == null ? "–" : pc(o.pico_pct), o.hold_s == null ? "–" : hms(o.hold_s), '<span class="wrapcell">' + esc(o.saida || "") + "</span>", '<span class="wrapcell">' + esc(o.veredito || "") + "</span>"]), "Nenhuma operação fechada no período.");
    table("brH", ["Relatório", "Tipo", "Veredito", "Sinais / entrou", "Lançamentos", "Operações", "Acerto", "Resultado", "Lições"], (BR.dias || []).concat(BR.historico || []).map((h) => [dt(h.em), h.tipo === "dia" ? "<b>1 dia</b>" : "30 min", brTag(h.veredito),
      (h.sinais || 0) + " / " + (h.entrou || 0), String(h.lanc || 0), String(h.operacoes || 0), h.acerto == null ? "–" : h.acerto + "%", sg(h.pnl_sol || 0), String(h.licoes || 0)]), "O 1º relatório é guardado 5 min depois de o sistema subir; depois a cada 30 min.");
  }
  async function loadBxReports() {
    if (!$("brK") && !$("bgBx")) return;
    const r = await BB.api("/api/pump/bruxo/reports"); if (r.error) return;
    BR = r; if ($("bgBx")) renderBrDays(r.aprendizado || {}); renderBr();
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-brp]"); if (b) { BR_P = b.dataset.brp; renderBr(); } });

  // 0.32.83 (pedido do dono): aba JEV — o Jev opina (modo sombra) em cada sinal da Aba do Bruxo; aqui o que ele decidiu e o que teria dado
  const JV_ACT = { entrar: ["entrar", "win"], esperar: ["esperar", "neutral"], evitar: ["evitar", "loss"] };
  const jvTag = (a) => '<span class="tag ' + ((JV_ACT[a] || [])[1] || "neutral") + '">' + esc((JV_ACT[a] || [a || "–"])[0]) + "</span>";
  function jvChart(C) {
    const S = [["todos", "jvs3"], ["regra", "jvs2"], ["jev", "jvs1"], ["detentores", "jvs4"]].map(([k, c]) => [c, (C || {})[k] || []]);
    const all = S.flatMap((x) => x[1]);
    if (all.length < 2) return '<p class="muted">O gráfico aparece com 2 ou mais tokens medidos na marca escolhida.</p>';
    const W = 640, H = 200, P = 36, xs = all.map((p) => p[0]), ys = all.map((p) => p[1]), x0 = Math.min(...xs), x1 = Math.max(...xs);
    const y0 = Math.min(0, ...ys), y1 = Math.max(0, ...ys), sx = (t) => P + (W - 2 * P) * (x1 > x0 ? (t - x0) / (x1 - x0) : 1), sy = (v) => H - P + (y1 > y0 ? -(H - 2 * P) * (v - y0) / (y1 - y0) : 0);
    let out = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="SOL acumulado: Jev, regra, todos e detentores"><line class="ax" x1="' + P + '" x2="' + (W - P) + '" y1="' + sy(0) + '" y2="' + sy(0) + '"/><text x="2" y="' + (sy(0) + 4) + '">0</text>';
    S.forEach(([c, pts], i) => {
      if (!pts.length) return;
      out += '<path class="' + c + '" d="' + pts.map((p, j) => (j ? "L" : "M") + sx(p[0]).toFixed(1) + " " + sy(p[1]).toFixed(1)).join(" ") + '"/>';
      const l = pts[pts.length - 1];
      out += '<text class="' + c + 't" x="' + Math.min(sx(l[0]) + 4, W - 70) + '" y="' + (sy(l[1]) - 6 - i * 12) + '">' + (l[1] > 0 ? "+" : "") + l[1].toFixed(3) + "</text>";
    });
    return out + "</svg>";
  }
  function jvProb(j) {
    const p = j.p || {};
    return ["entrar", "esperar", "evitar"].map((k) => '<span class="' + (k === j.acao ? "" : "dim") + '">' + k.slice(0, 3) + " " + Math.round((p[k] || 0) * 100) + "%</span>").join(" · ");
  }
  // 0.32.373 (pedido do dono): BOOST da migração — token graduou para a PumpSwap; entra no começo dos ~5 min e sai antes do fim
  // 0.32.423 (pedido do dono): tempo no POSITIVO × NEGATIVO (somando todas as trocas) e quantas trocas houve
  function bmSinal(z) {
    if (!z) return '<span class="dim" title="medido de segundo em segundo só nas posições abertas a partir da versão 0.32.423">sem medição</span>';
    return '<span class="up">+ ' + hms(z.pos_s || 0) + '</span> · <span class="down">− ' + hms(z.neg_s || 0) + "</span>" +
      '<small class="bmwhy">' + (z.trocas || 0) + " troca(s)" + (z.neg_pct != null ? " · " + z.neg_pct + "% no negativo" : "") + (z.aprox ? " · aprox. (leituras a cada ~20 s)" : "") + "</small>";
  }
  const BM_EST = { entrou: ["entrou", "win"], esperar: ["observando", "neutral"], fora: ["fora", "loss"], entrar: ["entrando", "win"] };
  const bmBar = (x, ex) => { const p = Math.max(0, Math.min(100, x.progress || 0));
    return '<span class="bmbar' + (p >= 100 ? " done" : p > ex ? " late" : "") + '" title="' + f(p, 0) + '% do BOOST"><i style="width:' + p + '%"></i><b style="left:' + ex + '%"></b></span> ' + f(p, 0) + "%"; };
  const bmDev = (x) => { if (!x.creator) return '<span class="bmdev">DEV: lendo…</span>';
    const r = x.dev_rec || {}, h = x.dev_hist || [];
    return '<span class="bmdev">' + (x.scam ? "💀 " : x.vip ? "👑 " : "") + "DEV " + bmDevLink(x.creator) + " · " + (x.dev_n || 1) + " token(s) em 24 h" +
      (r.n ? " · nosso resultado " + r.wins + "×" + r.losses + " (" + s4(r.pnl_sol || 0) + " SOL)" : "") +
      (h.length ? " · antes: " + h.slice(0, 3).map((o) => esc(o.symbol || "?") + (o.dump_pct != null ? " dump " + f(o.dump_pct, 0) + "%" : "") + (o.lock ? " (trava)" : "")).join(", ") : "") + "</span>"; };
  // 0.32.432 (pedido do dono): token novo ainda na curva × token que migrou (BOOST), volume de 5 min e boost pago
  const bmKind = (x) => ' <span class="tag ' + (x.kind === "novo" ? "warn" : "neutral") + '">' + (x.kind === "novo" ? "NOVO · curva" : x.novo_info ? "MIGROU · era novo" : "MIGROU") + "</span>" +
    (x.vol_m5 != null ? ' <small class="muted">vol. 5 min US$ ' + f(x.vol_m5, 0) + "</small>" : "") + (x.boost_pago ? ' <span class="tag win" title="boost pago na DexScreener">⚡ boost ' + x.boost_pago + "</span>" : "");
  const bmIni = (x) => dt(x.t0) + '<br><small class="muted">' + (x.kind === "novo" ? "criado" + (x.novo_add_s != null ? " · na lista com " + f(x.novo_add_s, 0) + " s" : "") : "migrou" + (x.born_t ? " com " + hms(Math.max(0, x.t0 - x.born_t)) + " de vida" : "")) + "</small>";
  const bmTrk = (k) => !k || !k.n ? '<span class="dim">–</span>' : pc(k.top_pct, 0) + " aos " + hms(k.top_s || 0) +
    (k.dump_pct != null && k.dump_pct < 0 ? '<br><small>dump ' + pc(k.dump_pct, 0) + " aos " + hms(k.dump_s || 0) + "</small>" : "");
  let BM = null, BM_T = null, BMT = "tokens";
  try { BMT = localStorage.getItem("pf_bmt") || "tokens"; } catch (e) { /* */ }
  // 0.32.374 (pedido do dono): submenus do BOOST (Tokens · Seus trades · Regras · DEV status · Como funciona)
  function bmTab(t) {
    if (t) { BMT = t; try { localStorage.setItem("pf_bmt", t); } catch (e) { /* */ } }
    if (!document.querySelector('#bmTabs [data-bmt="' + BMT + '"]')) BMT = "tokens";
    if (LA && !["tokens", "regras", "como"].includes(BMT)) BMT = "tokens";   // as outras abas são só do clássico
    document.querySelectorAll("#bmTabs [data-bmt]").forEach((b) => b.classList.toggle("on", b.dataset.bmt === BMT));
    document.querySelectorAll("#navBoostSub [data-bmgo]").forEach((b) => b.classList.toggle("on", b.dataset.bmgo === BMT));   // 0.32.545: submenu do menu lateral
    if (typeof navCrumb === "function" && VIEW === "boost") navCrumb();
    document.querySelectorAll('section[data-view="boost"] [data-bmt]:not(button)').forEach((c) => c.classList.toggle("ctoff", c.dataset.bmt !== BMT || (!!c.dataset.bmd && c.dataset.bmd !== BMD)));
    document.querySelectorAll("#bmDevTabs [data-bmdt]").forEach((b) => b.classList.toggle("on", b.dataset.bmdt === BMD));
    if (BMT === "hist" && VIEW === "boost") loadBmHist();
  }
  let BMD = "vip";
  try { BMD = localStorage.getItem("pf_bmd") || "vip"; } catch (e) { /* */ }
  function bmDevTab(t) { BMD = t; try { localStorage.setItem("pf_bmd", t); } catch (e) { /* */ } bmTab(); }
  // 0.32.378 (pedido do dono): histórico de todo token que migrou (analisado aos 20 min) e as métricas
  const BM_CL = { despejou: ["DESPEJOU", "loss"], subiu: ["SUBIU", "win"], lateral: ["LATERAL", "neutral"], caiu: ["CAIU", "loss"], "sem preço": ["SEM PREÇO", "neutral"] };
  const bmCl = (c) => { const x = BM_CL[c] || [c || "–", "neutral"]; return '<span class="tag ' + x[1] + '">' + esc(x[0]) + "</span>"; };
  const bmMin = (s) => s == null ? "–" : s < 60 ? Math.round(s) + " s" : f(s / 60, 1) + " min";
  let BMH = null, BMH_T = null;
  function bmCurve(C) {
    const pts = (C || []).filter((x) => x.med != null);
    if (pts.length < 2) return '<p class="muted">O gráfico aparece quando houver tokens analisados (cada um entra 20 min depois de migrar).</p>';
    const W = 640, H = 200, P = 36, xs = pts.map((p) => p.min), all = pts.flatMap((p) => [p.p25, p.p75, p.med, 0]).filter((v) => v != null);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...all), y1 = Math.max(...all);
    const sx = (t) => P + (W - 2 * P) * (x1 > x0 ? (t - x0) / (x1 - x0) : 1), sy = (v) => H - P - (H - 2 * P) * (y1 > y0 ? (v - y0) / (y1 - y0) : 0.5);
    const band = pts.map((p, i) => (i ? "L" : "M") + sx(p.min).toFixed(1) + " " + sy(p.p75).toFixed(1)).join(" ") + " " + pts.slice().reverse().map((p) => "L" + sx(p.min).toFixed(1) + " " + sy(p.p25).toFixed(1)).join(" ") + " Z";
    let out = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Variação mediana do preço por minuto depois da migração"><line class="ax" x1="' + P + '" x2="' + (W - P) + '" y1="' + sy(0) + '" y2="' + sy(0) + '"/><text x="2" y="' + (sy(0) + 4) + '">0%</text>';
    out += '<path class="bmband" d="' + band + '"/><path class="jvs1" d="' + pts.map((p, i) => (i ? "L" : "M") + sx(p.min).toFixed(1) + " " + sy(p.med).toFixed(1)).join(" ") + '"/>';
    pts.forEach((p) => { out += '<circle class="bmdot" cx="' + sx(p.min).toFixed(1) + '" cy="' + sy(p.med).toFixed(1) + '" r="3"/><text x="' + (sx(p.min) - 8).toFixed(1) + '" y="' + (H - 10) + '">' + p.min + "m</text>"; });
    return out + "</svg>";
  }
  function renderBmHist() {
    const r = BMH; if (!r) return;
    const K = r.kpi || {}, C = r.classes || {};
    $("bmHSub").textContent = "todo token que migra (entrando ou não) é analisado " + f(r.hist_min || 20, 0) + " min depois da migração e guardado para sempre · " + (r.n || 0) + " tokens no período · " + (r.com_preco || 0) + " com preço";
    kpis("bmHK", [["Tokens analisados", String(r.n || 0), (r.com_preco || 0) + " com preço", "tr"],
      ["Topo (mediana)", K.top_med == null ? "–" : pc(K.top_med, 0), "aos " + bmMin(K.top_s_med) + " da migração", "pnl"],
      ["Despejaram", K.despejou == null ? "–" : K.despejou + "%", "caíram 70%+ do topo · dump típico aos " + bmMin(K.dump_s_med), "hit"],
      ["Terminaram acima", K.fim_pos == null ? "–" : K.fim_pos + "%", "aos " + f(r.hist_min || 20, 0) + " min · mediana " + (K.fim_med == null ? "–" : pc(K.fim_med, 0)), "pos"]]);
    $("bmHCl").innerHTML = Object.keys(BM_CL).filter((k) => C[k]).map((k) => bmCl(k) + " " + C[k]).join(" · ");
    $("bmHC").innerHTML = bmCurve(r.curva);
    table("bmHCt", ["Minuto", "Tokens", "25%", "Mediana", "75%", "Acima do início"], (r.curva || []).map((x) => [x.min + " min", String(x.n), pc(x.p25, 0), "<b>" + pc(x.med, 0) + "</b>", pc(x.p75, 0), x.pos + "%"]), "Sem tokens analisados no período.");
    table("bmHDu", ["Quando", "Tokens", "%"], (r.quando_dump || []).map((x) => [x.faixa, String(x.n), '<span class="bmbarh"><i style="width:' + x.pct + '%"></i></span> ' + x.pct + "%"]), "–");
    const tt = (r.quando_topo || []).reduce((a, x) => a + x.n, 0) || 1;
    table("bmHTo", ["Quando", "Tokens", "%"], (r.quando_topo || []).map((x) => [x.faixa, String(x.n), '<span class="bmbarh"><i style="width:' + Math.round(x.n / tt * 100) + '%"></i></span> ' + Math.round(x.n / tt * 100) + "%"]), "–");
    const sais = ["3", "4", "5", "7", "10", "15", "20"];
    $("bmHMSub").textContent = "resultado médio de todos os tokens, já com " + f(r.custo_pct || 1.5, 1) + "% de custo de ida e volta · (% positivos) · ajuda a escolher o % de entrada e de saída do BOOST (5 min = 100%)";
    table("bmHM", ["Entra \\ sai"].concat(sais.map((x) => x + " min")), (r.entra_sai || []).map((l) => ["<b>" + l.entra + " min</b>"].concat(sais.map((x) => {
      const c = (l.sai || {})[x]; return c ? pc(c.media, 1) + '<small class="bmwhy">' + c.pos + "% positivos · " + c.n + "</small>" : '<span class="dim">–</span>'; }))), "Sem dados ainda.");
    table("bmHG", ["Grupo", "Tokens", "Topo (mediana)", "Fim (mediana)", "Despejaram", "Terminaram acima"], (r.grupos || []).map((g) => [esc(g.grupo), String(g.n), pc(g.top_med, 0), pc(g.fim_med, 0), g.despejou + "%", g.fim_pos + "%"]), "–");
    table("bmHDv", ["DEV", "Tokens", "Despejaram", "Topo (mediana)", "Fim (mediana)", "Nomes", "Último"], (r.devs || []).map((d) => [bmDevLink(d.creator), String(d.n), d.despejou_pct + "%", pc(d.top_med, 0), pc(d.fim_med, 0),
      '<span class="wrapcell">' + (d.symbols || []).map(esc).join(", ") + "</span>", dt(d.ult)]), "Nenhum DEV com 2+ tokens no período.");
    const F = $("bmHF").value;
    const L = (r.lista || []).filter((x) => !F || (F === "entrou" ? x.entrou > 0 : x.classe === F));
    table("bmHL", ["Token", "Migrou", "Classe", "Topo", "Dump", "Aos 1 min", "Aos 5 min", "Fim", "Positivo × negativo (desde o início · leituras a cada ~20 s)", "Compras × vendas", "Trava", "Scam", "Carteiras", "Entrou / resultado"], L.map((x) => {
      const M = x.marks || {};
      return ['<a href="#" class="bmdl" data-bmtok="' + esc(x.mint) + '">' + esc(x.symbol || x.mint.slice(0, 6)) + "</a>" + (x.creator ? '<small class="bmwhy">DEV ' + bmDevLink(x.creator) + "</small>" : ""), dt(x.t0), bmCl(x.classe),
        x.top_pct == null ? "–" : pc(x.top_pct, 0) + '<small class="bmwhy">aos ' + bmMin(x.top_s) + "</small>", x.dump_pct == null ? "–" : pc(x.dump_pct, 0) + '<small class="bmwhy">aos ' + bmMin(x.dump_s) + "</small>",
        M["1"] == null ? "–" : pc(M["1"], 0), M["5"] == null ? "–" : pc(M["5"], 0), x.fim_pct == null ? "–" : pc(x.fim_pct, 0), bmSinal(x.sinal), x.buys_m5 == null ? "–" : x.buys_m5 + " × " + (x.sells_m5 || 0),
        x.safety_ok === false ? '<span class="down">TRAVA</span>' : x.safety_ok === true ? '<span class="up">não</span>' : '<span class="dim">–</span>', x.scam ? '<span class="down">sim</span>' : "não", bmSy(x.sybil, x.mint),
        x.entrou ? x.entrou + " conta(s)" + (x.pnl_sol != null ? " · " + sg(x.pnl_sol) : "") : '<span class="dim">ninguém</span>'];
    }), "Nenhum token analisado no período ainda: o primeiro aparece 20 min depois da primeira migração.");
  }
  async function loadBmHist() {
    clearTimeout(BMH_T); BMH_T = setTimeout(() => { if (VIEW === "boost" && BMT === "hist") loadBmHist(); }, 60000);
    const r = await BB.api("/api/pump/boost-migracao/historico?dias=" + ($("bmHD").value || 7), { quiet: true });
    if (r.error) { $("bmHSub").textContent = r.error; return; }
    BMH = r; renderBmHist();
  }
  async function openBmTok(m) {
    ovShow("Token", "carregando…", "");
    const d = await BB.api("/api/pump/boost-migracao/historico/" + encodeURIComponent(m));
    if (d.error) { $("jtMS").textContent = d.error; return; }
    $("jtMT").textContent = d.symbol || m.slice(0, 6);
    $("jtMS").innerHTML = bmCl(d.classe) + " · migrou " + dt(d.t0) + " · analisado " + f(d.minutos || 20, 0) + " min depois · " + pfM(m, "abrir na pump.fun") + (d.creator ? " · DEV " + bmDevLink(d.creator) : "");
    const se = d.serie || [], p0 = d.p0;
    const pts = se.filter((p) => p[1] > 0 && p0).map((p) => [p[0] / 60, (p[1] / p0 - 1) * 100]);
    let svg = '<p class="muted">Sem preço suficiente para o gráfico.</p>';
    if (pts.length > 1) {
      const W = 640, H = 200, P = 36, xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]).concat([0]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const sx = (t) => P + (W - 2 * P) * (x1 > x0 ? (t - x0) / (x1 - x0) : 1), sy = (v) => H - P - (H - 2 * P) * (y1 > y0 ? (v - y0) / (y1 - y0) : 0.5);
      svg = '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Preço do token depois da migração"><line class="ax" x1="' + P + '" x2="' + (W - P) + '" y1="' + sy(0) + '" y2="' + sy(0) + '"/><text x="2" y="' + (sy(0) + 4) + '">0%</text><path class="jvs1" d="' +
        pts.map((p, i) => (i ? "L" : "M") + sx(p[0]).toFixed(1) + " " + sy(p[1]).toFixed(1)).join(" ") + '"/>' +
        (d.top_s != null && d.top_pct != null ? '<circle class="bmdot up" cx="' + sx(d.top_s / 60).toFixed(1) + '" cy="' + sy(d.top_pct).toFixed(1) + '" r="4"/>' : "") +
        [0, 5, 10, 15, 20].filter((m2) => m2 >= x0 && m2 <= x1).map((m2) => '<text x="' + (sx(m2) - 8).toFixed(1) + '" y="' + (H - 10) + '">' + m2 + "m</text>").join("") + "</svg>";
    }
    $("jtMB").innerHTML = '<div class="kpis" id="bmTK"></div><div class="chartbox">' + svg + '</div><h3 class="small">Cada minuto</h3><div class="tablewrap"><table id="bmTM" class="daytbl"></table></div>' +
      '<h3 class="small">Na hora da análise</h3><div class="tablewrap"><table id="bmTI" class="daytbl"></table></div>';
    kpis("bmTK", [["Topo", d.top_pct == null ? "–" : pc(d.top_pct, 0), "aos " + bmMin(d.top_s), "pnl"], ["Dump", d.dump_pct == null ? "–" : pc(d.dump_pct, 0), "aos " + bmMin(d.dump_s) + " · durou " + bmMin(d.dump_dur_s), "hit"],
      ["Fim", d.fim_pct == null ? "–" : pc(d.fim_pct, 0), "aos " + f(d.minutos || 20, 0) + " min · fundo " + (d.fundo_pct == null ? "–" : pc(d.fundo_pct, 0)), "tr"],
      ["Nós", d.entrou ? d.entrou + " conta(s)" : "ninguém entrou", d.pnl_sol != null ? sg(d.pnl_sol) + " " + pc(d.pnl_pct) : (d.fora_motivo || ""), "pos"]]);
    const M = d.marks || {};
    table("bmTM", ["Minuto"].concat(Object.keys(M).map((k) => k + " min")), [["variação"].concat(Object.keys(M).map((k) => M[k] == null ? "–" : pc(M[k], 0)))], "–");
    table("bmTI", ["Compras × vendas 5 min", "Mcap", "10 maiores", "Trava", "Scam", "Tokens do DEV em 24 h", "Observação", "Saída (se entrou)"], [[d.buys_m5 == null ? "–" : d.buys_m5 + " × " + (d.sells_m5 || 0),
      d.mcap_sol == null ? "–" : f(d.mcap_sol, 0) + " SOL", d.top10_pct == null ? "–" : f(d.top10_pct, 0) + "%", d.safety_ok === false ? '<span class="down">' + esc(d.safety_why || "TRAVA") + "</span>" : d.safety_ok ? "não" : "não conferido",
      d.scam ? '<span class="down">' + esc(d.scam_why || "sim") + "</span>" : "não", d.dev_n == null ? "–" : String(d.dev_n), d.trend_pct == null ? "–" : "preço " + pc(d.trend_pct) + " · queda " + pc(d.drawdown_pct),
      esc(d.saida || "–")]], "–");
  }
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-bmtok]"); if (!a) return; e.preventDefault(); openBmTok(a.dataset.bmtok); });
  document.addEventListener("change", (e) => { if (e.target.id === "bmHD") loadBmHist(); if (e.target.id === "bmHF") renderBmHist(); });
  const bmDevLink = (c, ico) => '<a href="#" class="bmdl" data-bmdev1="' + esc(c) + '" title="Ver todos os detalhes deste DEV">' + (ico || "") + esc(shortW(c)) + "</a>";
  const bmAgo = (t) => t ? dt(t) + '<small class="bmwhy">há ' + hms(Math.max(0, Date.now() / 1000 - t)) + "</small>" : "–";
  async function openBmDev(c) {
    ovShow("DEV " + shortW(c), "carregando…", "");
    const r = await BB.api("/api/pump/boost-migracao/dev/" + encodeURIComponent(c));
    if (r.error) { $("jtMS").textContent = r.error; return; }
    const S = r.stats || {}, X = r.scam_info;
    const tags = (r.vip ? '<span class="tag win">👑 VIP</span> ' : "") + (r.scam ? '<span class="tag loss">💀 SCAM</span> ' : "") + (!r.vip && !r.scam ? '<span class="tag neutral">sem marca</span>' : "");
    $("jtMS").innerHTML = tags + ' <a href="https://solscan.io/account/' + encodeURIComponent(c) + '" target="_blank" rel="noopener">' + esc(c) + "</a>";
    $("jtMB").innerHTML = '<div class="kpis" id="bmDK"></div>' +
      (X ? '<div class="bmdbox"><b>Por que é scam:</b> ' + esc(X.why || "") + '<br><small class="muted">marcado ' + dt(X.t) + " · sai da lista " + dt(X.expira_t) + " (guarda " + r.guarda_scam_dias + " dias)</small></div>" : "") +
      '<h3 class="small">Tokens dele nas últimas 24 h</h3><div class="tablewrap"><table id="bmDT" class="daytbl"></table></div>' +
      '<h3 class="small">Nosso resultado com ele (guardado por ' + r.guarda_vip_dias + ' dias)</h3><div class="tablewrap"><table id="bmDR" class="daytbl"></table></div>' +
      (X ? '<h3 class="small">Tokens que marcaram como scam</h3><div class="tablewrap"><table id="bmDS" class="daytbl"></table></div>' : "");
    kpis("bmDK", [["Tokens em 24 h", String((r.tokens_24h || []).length), "migraram para a PumpSwap", "tr"],
      ["Nosso resultado", S.n ? sg(S.pnl_sol || 0) : "–", S.n ? (S.wins || 0) + " ganhos × " + (S.losses || 0) + " perdas" : "nenhum BOOST fechado com ele", "pnl"],
      ["Acerto", S.n ? Math.round((S.wins || 0) / S.n * 100) + "%" : "–", (S.n || 0) + " resultado(s)", "hit"],
      ["Situação", r.scam ? "💀 scam" : r.vip ? "👑 VIP" : "–", r.scam ? "barrado no BOOST" : r.vip ? "pode repetir nome" : "sem marca", "pos"]]);
    table("bmDT", ["Token", "Migrou", "BOOST", "Trava", "Topo", "Dump", "Compras × vendas", "Mcap", "Contas que entraram", "Resultado"], (r.tokens_24h || []).map((x) => [
      "<b>" + pfM(x.mint, x.symbol || x.name) + "</b>" + (x.scam_por ? '<small class="bmwhy down">' + esc(x.scam_por) + "</small>" : ""), dt(x.t0), f(x.progress, 0) + "%",
      x.safety_ok === true ? '<span class="up">sem trava</span>' : x.safety_ok === false ? '<span class="down">TRAVA</span>' : '<span class="dim">não conferido</span>',
      x.top_pct == null ? "–" : pc(x.top_pct, 0) + '<small class="bmwhy">aos ' + hms(x.top_s || 0) + "</small>",
      x.dump_pct == null ? "–" : pc(x.dump_pct, 0) + '<small class="bmwhy">aos ' + hms(x.dump_s || 0) + "</small>",
      x.buys_m5 == null ? "–" : x.buys_m5 + " × " + (x.sells_m5 || 0), x.mcap_sol == null ? "–" : f(x.mcap_sol, 0) + " SOL", String(x.entraram || 0),
      x.resultado && x.resultado.pnl_sol != null ? sg(x.resultado.pnl_sol) + " <small>" + pc(x.resultado.pnl_pct) + "</small>" : "–"]), "Nenhum token dele nas últimas 24 h.");
    table("bmDR", ["Fechou", "Token", "Resultado", "%", "Carteira"], (r.resultados || []).map((x) => [dt(x.t), pfM(x.mint, x.symbol), sg(x.pnl_sol), pc(x.pnl_pct), x.real ? "REAL" : "FICTÍCIA"]),
      "Nenhum BOOST fechado com este DEV.");
    if (X) table("bmDS", ["Quando", "Token", "Motivo"], (X.tokens || []).map((x) => [dt(x.t), pfM(x.mint, x.symbol), '<span class="wrapcell">' + esc(x.why || "") + "</span>"]), "–");
  }
  // situação de cada token como etiqueta colorida (as cores do painel: verde = bom, laranja = atenção, vermelho = golpe)
  const bmSit = (x) => { const p = x.progress || 0, st = String(x.status || "");
    if (x.safety_ok === false) return '<span class="tag loss">TRAVA DE VENDA</span><small class="bmwhy">' + esc(x.safety_why || "") + "</small>";
    if (/scam/i.test(st)) return '<span class="tag loss">DEV SCAM</span><small class="bmwhy">' + esc(st.replace(/^DEV scam — /, "")) + "</small>";
    if (x.kind === "novo" && p < 100) return '<span class="tag warn">NA CURVA</span><small class="bmwhy">' + hms(Math.round((p / 100) * ((BM && BM.janela_s) || 300))) + " de vida</small>";
    if (p < 100) return '<span class="tag bmlive">ATIVO</span><small class="bmwhy">faltam ' + hms(Math.max(0, ((100 - p) / 100) * ((BM && BM.janela_s) || 300))) + "</small>";
    return '<span class="tag neutral">TERMINOU</span>'; };
  // 0.32.382: carteiras ligadas ao DEV (Alchemy) — etiqueta e janela com cada carteira
  const BM_SYN = { alto: ["ALERTA", "loss"], "médio": ["ATENÇÃO", "pause"], baixo: ["OK", "win"], "sem dados": ["SEM DADOS", "neutral"] };
  function bmSy(s, m, st, x) {
    if (!s) return '<span class="dim">' + (st && !st.chave ? "sem chave Alchemy" : st && !st.ligado ? "desligado" : st && st.rodando === m ? "analisando…" :
      st && x && x.sybil_want && (x.progress || 0) < 100 ? "na fila (antes de entrar)" : st && x && (x.progress || 0) < 100 ? "só antes de entrar" : "–") + "</span>";
    const N = BM_SYN[s.nivel] || [s.nivel || "?", "neutral"];
    return '<a href="#" class="bmdl" data-bmsy="' + esc(m) + '" title="' + esc(s.motivo || "") + '"><span class="tag ' + N[1] + '">' + N[0] + "</span></a>" +
      (s.real_dev_pct != null && s.nivel !== "sem dados" ? '<small class="bmwhy">DEV real ' + f(s.real_dev_pct, 1) + "% · bundle " + f(s.bundle_pct || 0, 1) + "%" +
        (s.sniper_pct != null ? " · snipers " + f(s.sniper_pct, 1) + "% · top 10 " + f(s.top10_pct || 0, 0) + "%" : "") + (s.micro_pct ? " · repetidas " + f(s.micro_pct, 0) + "%" : "") + "</small>" : "") +
      (s.parcial ? '<small class="bmwhy">parcial · ' + s.parcial + " carteira(s) na fila</small>" : "");
  }
  async function openBmSy(m) {
    ovShow("Carteiras ligadas ao DEV", "carregando…", "");
    const d = await BB.api("/api/pump/boost-migracao/carteiras/" + encodeURIComponent(m));
    if (d.error) { $("jtMS").textContent = d.error; return; }
    const s = d.sybil;
    $("jtMT").textContent = "Carteiras · " + (d.symbol || m.slice(0, 6));
    if (!s) { $("jtMS").textContent = "Ainda não analisado."; $("jtMB").innerHTML = ""; return; }
    const N = BM_SYN[s.nivel] || [s.nivel, "neutral"];
    $("jtMS").innerHTML = '<span class="tag ' + N[1] + '">' + N[0] + "</span> " + esc(s.motivo || "") + " · " + pfM(m, "abrir na pump.fun") + (d.creator ? " · DEV " + bmDevLink(d.creator) : "") + " · analisado " + dt(s.t) +
      (s.primeiro_s != null ? " · primeiro resultado " + f(s.primeiro_s, 0) + " s depois da migração" : "") + (s.parcial ? ' · <span class="dim">parcial: ' + s.parcial + " carteira(s) na fila (termina quando não houver token novo)</span>" : s.completo_s != null ? " · completo aos " + hms(s.completo_s) : "");
    $("jtMB").innerHTML = '<div class="kpis" id="bmSyK"></div><h3 class="small">Maiores detentores (só carteiras de pessoas; pool e programas ficam de fora)</h3><div class="tablewrap"><table id="bmSyW" class="daytbl"></table></div>' +
      '<h3 class="small">Mesma origem do dinheiro (2+ carteiras)</h3><div class="tablewrap"><table id="bmSyG" class="daytbl"></table></div>' +
      '<p class="small muted">Bundle = recebeu o token até 2 blocos depois do lançamento. Sniper = recebeu do 3º ao 25º bloco (~10 s) e ainda segura. Ligada ao DEV = o DEV mandou o primeiro SOL, ou a mesma carteira que financiou o DEV, ou outra carteira do grupo. "Mesma origem" sem ligação com o DEV pode ser uma corretora. Carteira com 200+ transações = antiga (origem não procurada).</p>';
    kpis("bmSyK", [["DEV real", pc(s.real_dev_pct || 0, 1).replace("+", ""), "DEV + ligadas + bundle", "hit"], ["Só o DEV", pc(s.dev_pct || 0, 1).replace("+", ""), (s.cluster_n || 0) + " carteira(s) ligada(s) ao DEV", "tr"],
      ["Bundle", pc(s.bundle_pct || 0, 1).replace("+", ""), (s.bundle_n || 0) + " carteira(s) no bloco da criação", "pnl"], ["Mesma origem", pc(s.funder_max_pct || 0, 1).replace("+", ""), (s.funder_max_n || 0) + " carteiras · " + (s.novas_n || 0) + " nova(s) (<1 dia)", "pos"],
      ["Snipers segurando", s.sniper_pct == null ? "–" : pc(s.sniper_pct, 1).replace("+", ""), (s.sniper_n || 0) + " carteira(s) até ~10 s do lançamento", "pnl"],
      ["10 maiores", s.top10_pct == null ? "–" : pc(s.top10_pct, 1).replace("+", ""), "só pessoas (sem curva e pool)", "tr"],
      ["Valores repetidos", s.micro_pct == null ? "–" : pc(s.micro_pct, 0).replace("+", ""), s.micro_lidas ? (s.micro_n ? s.micro_n + " de " + s.micro_lidas + " com " + f(s.micro_sol, 3) + " SOL" : "de " + s.micro_lidas + " transações lidas") : "não lidas", "pos"]]);
    const sol = (w) => '<a href="https://solscan.io/account/' + encodeURIComponent(w) + '" target="_blank" rel="noopener">' + esc(shortW(w)) + "</a>";
    table("bmSyW", ["Carteira", "% do total", "Marcas", "Quem mandou o 1º SOL", "Bloco (desde o lançamento)", "Idade"], (s.carteiras || []).map((w) => [sol(w.w), f(w.pct, 2) + "%",
      (w.tags || []).map((t) => '<span class="tag ' + (t === "dev" || t === "ligada ao dev" || t === "bundle" || t === "sniper" ? "loss" : t === "nova" ? "pause" : "neutral") + '">' + esc(t) + "</span>").join(" ") || '<span class="dim">–</span>',
      w.funder ? sol(w.funder) : (w.pend ? '<span class="dim">na fila</span>' : w.antiga ? '<span class="dim">antiga</span>' : "–"), w.bloco == null ? "–" : "+" + w.bloco, w.idade_h == null ? (w.antiga ? "200+ transações" : "–") : (w.idade_h < 48 ? f(w.idade_h, 1) + " h" : f(w.idade_h / 24, 0) + " dias")]), "Nenhuma carteira de pessoa entre os maiores.");
    table("bmSyG", ["Origem", "Carteiras", "% do total", "Ligada ao DEV"], (s.grupos || []).map((g) => [sol(g.funder), String(g.n), f(g.pct, 2) + "%", g.dev ? '<span class="down">sim</span>' : "não"]), "Nenhuma origem comum.");
  }
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-bmsy]"); if (!a) return; e.preventDefault(); openBmSy(a.dataset.bmsy); });
  function renderBmSySt() {
    const S = (BM || {}).sybil, el = $("bmSySt"); if (!el || !S) return;
    el.innerHTML = "Alchemy: " + (S.chave ? '<b class="up">chave configurada</b>' : '<b class="down">sem chave</b> (Administração → Chaves do sistema)') + " · análise " + (S.ligado ? "ligada" : "desligada") +
      " · " + S.hora + " de " + S.max_h + " na última hora · " + (S.chamadas || 0) + " pedidos desde que o servidor subiu" + (S.rodando ? " · analisando agora" : "") + (S.pendentes ? " · " + S.pendentes + " carteira(s) na fila" : "") + (S.ritmo_s ? " · 1 pedido a cada " + f(S.ritmo_s, 2) + " s" : "") +
      (S.ultimo ? " · último: " + esc(S.ultimo.symbol || S.ultimo.mint.slice(0, 6)) + " (" + esc(S.ultimo.nivel) + ")" : "") + (S.ultimo_erro ? ' · <span class="down">erro: ' + esc(S.ultimo_erro) + "</span>" : "");
  }
  // 0.32.534 (pedido do dono, 29/11: "liguei a REAL aqui, avisou que a outra estava desligada, mas eu não fui ligar; tem que ficar
  // avisando que ainda falta"): no bloco "Ligar o BOOST", a linha diz o tempo todo se a REAL do BOOST compra de verdade e o que falta
  function bmRealStatus(c, R) {
    const el = $("bmRealSt"); if (!el) return;
    const bm = !!c.pump_bm_real, wal = !!R.wallet_configured, geral = !!R.enabled, entra = !!c.pump_bm_on;
    let cls, html;
    if (!bm) { cls = "neu"; html = "REAL do BOOST desligada: entradas só na FICTÍCIA."; }
    else if (!wal) { cls = "bad"; html = "⛔ <b>Falta configurar a carteira REAL.</b> Nada compra na REAL. " + '<button type="button" class="btn sm primary" data-goreal="1">Configurar →</button>'; }
    else if (!geral) { cls = "bad"; html = "⛔ <b>Falta ligar a chave geral da REAL.</b> Sem ela, nada compra na REAL (nem o BOOST). " + '<button type="button" class="btn sm primary" data-goreal="1">Ligar a chave geral →</button>'; }
    else if (!entra) { cls = "warn"; html = "⚠️ REAL pronta, mas o \"Entrar sozinho\" está desligado: o BOOST não decide entrar."; }
    else { cls = "ok"; html = "✅ <b>Comprando na REAL:</b> chave geral ligada e BOOST na REAL ligado."; }
    if (el.dataset.h !== cls + html) { el.dataset.h = cls + html; el.className = "bmrealst " + cls; el.innerHTML = laNomes(html); }
  }
  // 0.32.442 (dono, BRUISER 24/11): "Também na REAL" ligado sem a Execução real ligada (ou sem carteira) não compra nada na REAL
  function bmRealWarn() {
    const el = $("bmRealW"); if (!el) return;
    // 0.32.534: a chave geral vem de D.real.enabled (o pump_real_enabled não vem nas opções da tela)
    const c = cfg() || {}, R = (D && D.real) || {}, why = !c.pump_bm_real ? "" : !R.wallet_configured ? "a carteira REAL não está configurada"
      : !R.enabled ? "a chave geral da REAL (Carteiras → REAL) está desligada" : !c.pump_bm_on ? "\"Entrar sozinho (FICTÍCIA)\" está desligado: o BOOST só decide entrar com ele ligado" : "";
    bmRealStatus(c, R);
    el.hidden = !why;
    if (why) el.innerHTML = laNomes('<div class="cmpbar bmrw"><span>⛔ <b>"Também na REAL" está ligado, mas nada vai comprar na REAL</b>: ' + why + '. As entradas do BOOST ficam só na FICTÍCIA.</span>' +
      (/Execução|carteira/.test(why) ? '<a class="btn sm primary" href="#carteiras" data-gowal="real">Abrir Carteiras → REAL</a>' : "") + "</div>");
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("[data-gowal]"); if (!a) return;
    e.preventDefault(); WALT = a.dataset.gowal; try { localStorage.setItem("pf_walt", WALT); } catch (er) { /* */ }
    if (location.hash !== "#carteiras") location.hash = "#carteiras"; else walTab(WALT);
  });
  function renderBm() {
    const r = BM; if (!r) return;
    bmRealWarn();
    bmSolNote();
    bmRulesExplain();
    bmPanicDraw();
    renderBmSySt();
    renderBmQ(r);
    renderBmNext();
    const R = r.resumo || {}, ex = Number((cfg() || {}).pump_bm_exit_pct || 80);
    $("bmSub").dataset.warn = r.ws ? "" : "PumpPortal desconectada: nenhuma migração chega";   // 0.32.532: só o aviso que para o BOOST
    $("bmSub").title = (r.ws ? "ouvindo as migrações (PumpPortal)" : "PumpPortal desconectada: nenhuma migração chega") +
      " · " + (r.ultima_migracao_s == null ? "nenhuma migração desde que o servidor subiu" : "última há " + hmsTxt(r.ultima_migracao_s)) +
      " · janela de " + Math.round((r.janela_s || 300) / 60) + " min · " + ((r.monitor || {}).cotacoes || 0) + " cotações Jupiter" +
      ((r.novos || {}).on ? " · tokens novos: " + ((r.monitor || {}).novos_vistos || 0) + " vistos, " + ((r.monitor || {}).novos_entraram_lista || 0) + " passaram do volume, " + ((r.monitor || {}).novos_sem_dados || 0) + " sem dados na DexScreener" : "") +
      ((r.monitor || {}).rpc_falhou ? " · RPC sem resposta " + r.monitor.rpc_falhou + "x" : "") + ((r.monitor || {}).reserva ? " · lido pela reserva Alchemy " + r.monitor.reserva + "x" : "") + ((r.monitor || {}).erro ? " · erro: " + r.monitor.erro : "") +
      (r.pp_novo_s != null ? " · último token novo da PumpPortal há " + hmsTxt(r.pp_novo_s) : "") + (r.pp_silencios ? " · reconectou " + r.pp_silencios + "x por silêncio" : "") + (r.mig_reserva ? " · PumpPortal fora: reserva pela blockchain LIGADA" + (r.mig_ws ? " (" + r.mig_ws + ")" : (r.mig_ws_err ? " com erro: " + r.mig_ws_err : " conectando…")) + " · tenta a PumpPortal de novo a cada 10 min" : (r.mig_reserva_n ? " · reserva pela blockchain desligada (PumpPortal ok)" : "")) + (r.mig_ws_n ? " · " + r.mig_ws_n + " migração(ões) pela blockchain" + (r.mig_ws_s != null ? ", última há " + hmsTxt(r.mig_ws_s) : "") : "") +
      (!r.ws && r.pp_erro ? " · " + r.pp_erro : "") +
      (r.fluxo ? (r.fluxo.on ? " · compras × vendas ao vivo pela blockchain (" + (r.fluxo.fonte || "RPC") + "): " + (r.fluxo.assinados || 0) + " token(s) agora, " + (r.fluxo.trades || 0) + " compras/vendas contadas" : (r.fluxo.erro ? " · compras ao vivo com erro: " + esc(r.fluxo.erro) : "")) : "");
    const ativos = (r.itens || []).filter((x) => (x.progress || 0) < 100).length;
    // 0.32.396 (pedido do dono): "Você entrou" e "Resultado" seguem o botão FICTÍCIA / REAL do topo; o resto é o mesmo para as duas
    const RM = realMode(); loadBmPer(); renderBmWal();
    const NV = r.novos || {};
    kpis("bmK", [["Migrações", String(R.migracoes_24h || 0), "últimas 24 h · " + ativos + " com BOOST ativo agora", "tr"],
      ["Tokens novos", String(R.novos_24h || 0), NV.on ? "volume ≥ US$ " + f(NV.vol, 0) + " até " + f((NV.age_s || 0) / 60, 1) + " min · " + (NV.candidatos || 0) + " olhando agora" : "desligado (Regras → Entrada)", "tr"],
      RM ? ["Você entrou (REAL)", String(R.entrou_real || 0), (R.abertas_real || 0) + " aberta(s) na REAL", "pos"]
        : ["Você entrou (FICTÍCIA)", String(R.entrou || 0), (R.abertas || 0) + " aberta(s) na FICTÍCIA", "pos"],
      RM ? ["Resultado (REAL)", sg(R.pnl_sol_real || 0) + ' <small class="usdv">' + solUsd(R.pnl_sol_real || 0) + "</small>", (R.fechadas_real || 0) + " fechadas · " + (R.ganhou_real || 0) + " ganharam", "pnl"]
        : ["Resultado (FICTÍCIA)", sg(R.pnl_sol || 0) + ' <small class="usdv">' + solUsd(R.pnl_sol || 0) + "</small>", (R.fechadas || 0) + " fechadas · " + (R.ganhou || 0) + " ganharam", "pnl"],
      ["DEVs", (R.vip_devs || 0) + " 👑 · " + (R.scam_devs || 0) + " 💀", "VIP · scam", "hit"]]);
    const TL = { tokens: (LA ? "Ao vivo · " : "BOOST · ") + (r.itens || []).filter((x) => (x.progress || 0) < 100 && (((x.sua || {}).estado !== "fora") || (x.sua_real && x.sua_real.estado && x.sua_real.estado !== "fora"))).length + " em análise", trades: "Seus trades do BOOST (" + (r.trades || []).filter((t) => !!t.real === RM).length + (RM ? " REAL" : " FICTÍCIA") + ")",
      dev: "DEV status (" + (R.vip_devs || 0) + " 👑 · " + (R.scam_devs || 0) + " 💀)" };
    document.querySelectorAll("#bmTabs [data-bmt]").forEach((b) => { if (TL[b.dataset.bmt]) b.textContent = TL[b.dataset.bmt]; });
    if (LA) { const N = { tokens: "Ao vivo", regras: "Configuração", como: "?" }; document.querySelectorAll("#bmTabs [data-bmt]").forEach((x) => { if (N[x.dataset.bmt]) x.textContent = N[x.dataset.bmt]; }); }
    // 0.32.560 (pedido do dono: a barra de partes do BOOST saiu da tela): o número de cada parte vai para o submenu do menu lateral
    document.querySelectorAll("#navBoostSub [data-bmgo]").forEach((b) => { const m = (TL[b.dataset.bmgo] || "").match(/(\d+)/); const nb = b.querySelector(".nb") || b.appendChild(Object.assign(document.createElement("b"), { className: "nb" })); nb.textContent = m ? m[1] : ""; });
    const F = $("bmF").value || "todos";
    const its = (r.itens || []).filter((x) => { const e = (x.sua || {}).estado;
      return F === "todos" || (F === "novo" && x.kind === "novo") || (F === "mig" && x.kind !== "novo") || (F === "ativo" && (x.progress || 0) < 100) || (F === "entrou" && (RM ? x.entrou_real : (x.entrou_sim || e === "entrou"))) || (F === "esperar" && e === "esperar") ||
        (F === "fora" && e === "fora") || (F === "scam" && (x.scam || x.safety_ok === false)); });
    // 0.32.527 (pedido do dono): situação da compra REAL armada (montada e assinada antes; na hora de entrar só é enviada)
    const ARM_EST = { armada: ["PRONTA", "win"], armando: ["ARMANDO", "neutral"], usada: ["USADA", "win"], recusada: ["RECUSADA", "loss"], "não armou": ["NÃO ARMOU", "neutral"], descartada: ["DESCARTADA", "neutral"] };
    const bmArm = (a) => { if (!a || !a.estado) return '<span class="dim">–</span>'; const E = ARM_EST[a.estado] || [a.estado, "neutral"];
      return '<span class="tag ' + E[1] + '">' + esc(E[0]) + "</span>" + (a.estado === "armada" && a.idade_s != null ? '<br><span class="small muted">montada há ' + f(a.idade_s, 0) + " s · vale mais " + f(a.vence_s || 0, 0) + " s</span>" : "") +
        (a.motivo ? '<br><span class="wrapcell small muted">' + esc(a.motivo) + "</span>" : ""); };
    // 0.32.545 (pedido do dono, 29/11: "BOOST principal com os tokens em análise em cards; quando ficar fora vai direto para os
    // descartados, mesmo com o BOOST ativo"): as mesmas células servem para o cartão e para a tabela — nenhuma informação fica de fora
    const BM_COLS = ["Token", "Início", "BOOST", "Situação", "Você", "Compra armada (REAL)", "Trava de venda", "Carteiras", "Compras × vendas 5 min", "Topo / dump", "Resultado"];
    const bmCells = (x) => {
      const u = x.sua || {}, E = BM_EST[u.estado] || [u.estado ? u.estado : "–", "neutral"], res = x.result;
      return ["<b>" + pfM(x.mint, x.symbol || x.name) + "</b>" + (x.name && x.symbol && x.name !== x.symbol ? ' <small class="muted">' + esc(x.name) + "</small>" : "") + bmKind(x) + bmDev(x), bmIni(x), bmBar(x, ex), bmSit(x),
        (u.estado ? '<span class="tag ' + E[1] + '">' + esc(E[0]) + "</span> " : "") + '<span class="wrapcell small">' + esc(u.motivo || ((cfg() || {}).pump_bm_on ? "" : "BOOST desligado para você")) + "</span>" +
          (x.sua_real && x.sua_real.estado ? '<br><span class="small muted">REAL:</span> <span class="tag ' + (BM_EST[x.sua_real.estado] || ["", "neutral"])[1] + '">' + esc((BM_EST[x.sua_real.estado] || [x.sua_real.estado])[0]) + '</span> <span class="wrapcell small">' + esc(x.sua_real.motivo || "") + "</span>" : ""),
        bmArm(x.armada),
        x.safety_ok === true ? '<span class="up">sem trava</span>' : x.safety_ok === false ? '<span class="down">TRAVA</span>' : '<span class="dim">' + (x.safety_why || (x.progress || 0) > 60 ? "não conferido" : "conferindo…") + "</span>",
        bmSy(x.sybil, x.mint, r.sybil, x),
        x.buys_m5 == null ? "–" : (x.buys_m5 || 0) + " × " + (x.sells_m5 || 0) + (x.buys_src === "blockchain" ? ' <span class="tag up" title="Contado ao vivo pela blockchain desde que o token entrou no BOOST (0.32.458)">ao vivo</span>' : "") +
          (x.vol_pool_usd != null && x.estado !== "terminou" ? '<br><span class="small muted" data-novo-ate="2026-12-13">volume US$ ' + f(x.vol_pool_usd, 0) + " em 5 min no pool</span>" : ""), bmTrk(x.track),
        (res ? sg(res.pnl_sol) + " <small>" + pc(res.pnl_pct) + (res.real ? " · REAL" : "") + "</small>" : "–") +
          ((RM ? x.sinal_real : x.sinal_sim) ? "<br>" + bmSinal(RM ? x.sinal_real : x.sinal_sim) : "")];
    };
    // 0.32.582 (pedido do dono): posição aberta do token (FICTÍCIA e REAL) com o botão Saída automática e, com ela OFF, Vender agora
    const bmPosRow = (x) => { const P = ((D && D.positions) || []).filter((p) => p.mint === x.mint && p.origem === "boostmig");
      if (!P.length || (ME && ME.view_by)) return "";
      return '<div class="bmpos">' + P.map((p) => '<div class="bmpos-r"><span class="tag ' + (p.real ? "real" : "neutral") + '">' + (p.real ? "REAL" : "FICTÍCIA") + "</span> <b class=\"" +
        ((p.pnl_now_pct || 0) >= 0 ? "up" : "down") + '">' + (p.pnl_now_pct == null ? "–" : pc(p.pnl_now_pct)) + "</b> " + autoCtl(p) + "</div>").join("") + "</div>"; };
    const bmAtivo = (x) => { if ((x.progress || 0) >= 100) return false;
      const e = (x.sua || {}).estado, er = (x.sua_real || {}).estado;
      return e !== "fora" || (!!er && er !== "fora"); };
    const ativosL = (r.itens || []).filter(bmAtivo), desc = its.filter((x) => !bmAtivo(x));
    if ($("bmActS")) $("bmActS").textContent = ativosL.length ? ativosL.length + " token(s) com o BOOST ativo e ainda no páreo para você · quando um fica fora, vai para os descartados abaixo" : "nenhum token sendo analisado agora";
    if ($("bmAct")) {
      const card = (x) => { const c = bmCells(x), u = x.sua || {}, E = BM_EST[u.estado] || [u.estado || "analisando", "neutral"];
        const row = (i) => '<div class="bmtk-r"><dt>' + BM_COLS[i] + "</dt><dd>" + c[i] + "</dd></div>";
        return '<article class="bmtk ' + esc(E[1]) + '"><header class="bmtk-h"><div class="bmtk-n">' + c[0] + '</div><span class="tag ' + E[1] + '">' + esc(E[0]) + "</span></header>" +
          '<div class="bmtk-b">' + c[2] + '<div class="bmtk-t small muted">' + c[1] + "</div></div>" +
          bmPosRow(x) + '<dl class="bmtk-g">' + [3, 4, 5, 6, 7, 8, 9, 10].map(row).join("") + "</dl></article>"; };
      const h = ativosL.map(card).join("") || '<p class="muted bmtk-vz">Nenhum token em análise agora. Os que migrarem aparecem aqui na hora; os que ficarem fora vão para "Descartados".</p>';
      if ($("bmAct").dataset.h !== h) { $("bmAct").dataset.h = h; $("bmAct").innerHTML = h; }
    }
    table("bmT", BM_COLS, desc.slice(0, 150).map(bmCells), (r.itens || []).length ? "Nenhum token descartado neste filtro." : "Nenhum token nas últimas 24 h ainda. Aparecem aqui os que migram para a PumpSwap e os novos (curva) que passam do volume mínimo.");
    // 0.32.401 (pedido do dono): os trades do BOOST da REAL e da FICTÍCIA não se misturam — segue o botão FICTÍCIA / REAL do topo
    const bmTrs = (r.trades || []).filter((t) => !!t.real === RM); BM_TRS = bmTrs;
    if ($("bmTrSub")) $("bmTrSub").textContent = (RM ? "Só a carteira REAL" : "Só a carteira FICTÍCIA") + " · resultado líquido (já com taxas) · troque no botão Fictícia / Real do topo";
    // 0.32.463 (pedido do dono): o maior positivo e o maior negativo de cada trade, para ver se dava para ter saído com resultado
    const bmPk = (t) => t.best_pct == null && t.worst_pct == null ? '<span class="dim">sem medição</span>' : bmPkV(t);
    const bmPkV = (t) =>
      '<span class="up">' + pc(t.best_pct) + '</span> / <span class="down">' + pc(t.worst_pct) + "</span>" +
      (t.best_pct != null && t.pnl_pct != null && t.best_pct - t.pnl_pct >= 5 ? '<small class="muted">deixou ' + f(t.best_pct - t.pnl_pct, 1) + " pts na mesa</small>" : "");
    const bmBy = (t) => t.medido_por ? ' <small class="muted" title="Trade REAL de antes da 0.32.463: a REAL não guardava esta medição; o número é da FICTÍCIA par (mesma entrada e saída)">pela fictícia</small>' : "";
    table("bmTr", ["Fechou", "Token", "Aplicado → sem taxas*", "Resultado", "Melhor / pior momento", "Tempo", "Positivo × negativo", "Motivo da saída"], bmTrs.map((t, i) => [dt(t.closed_at), pfM(t.mint, t.symbol) + ' <button class="btn sm bmtd" type="button" data-bmtd="' + i + '" title="Abrir os detalhes deste trade (a mesma janela do Histórico)">Detalhes</button>' + (t.real ? ' <span class="tag real">REAL</span>' : ""),
      hAplicTxt(t) + " SOL" + (t.bm_pct == null ? "" : "<br>" + bmReforco(t)), sg(t.pnl_sol) + " <small>" + pc(t.pnl_pct) + "</small>", bmPk(t) + bmBy(t), t.hold_s == null ? "–" : hms(t.hold_s), bmSinal(t.sinal) + (t.sinal ? bmBy(t) : ""), '<span class="wrapcell">' + esc(t.reason || "") + "</span>"]),
      RM ? "Nenhum trade do BOOST na REAL ainda." : "Nenhum trade do BOOST na FICTÍCIA ainda.");
    table("bmVip", ["DEV", "Situação", "Tokens com resultado", "Ganhos", "Perdas", "Acerto", "Saldo", "Melhor", "Pior", "Último", "Tokens em 24 h", "Ações"],
      (r.vip || []).slice(0, 200).map((d) => [bmDevLink(d.creator, d.vip ? "👑 " : ""), d.scam ? '<span class="tag loss">SCAM</span>' : d.vip ? '<span class="tag win">VIP</span>' : '<span class="tag neutral">não é VIP</span>',
        String(d.n || 0) + (d.real_n ? ' <small class="muted">(' + d.real_n + " REAL)</small>" : ""), '<span class="up">' + (d.wins || 0) + "</span>", '<span class="down">' + (d.losses || 0) + "</span>",
        d.acerto == null ? "–" : d.acerto + "%", sg(d.pnl_sol || 0), d.best_pct == null ? "–" : pc(d.best_pct), d.worst_pct == null ? "–" : pc(d.worst_pct),
        d.ultimo && d.ultimo.symbol ? esc(d.ultimo.symbol) + " " + pc(d.ultimo.pnl_pct) + '<small class="bmwhy">' + dt(d.ultimo.t) + "</small>" : "–", String(d.n24 || 0),
        '<button class="btn sm" type="button" data-bmdev1="' + esc(d.creator) + '">Detalhes</button> <button class="btn sm" type="button" data-bmdev="unvip" data-cr="' + esc(d.creator) + '">Apagar histórico</button>']),
      "Nenhum resultado guardado ainda: o DEV entra aqui quando um BOOST com token dele fecha.");
    table("bmScam", ["DEV", "Motivo", "Tokens marcados", "Nomes", "Tokens em 24 h", "Primeira marca", "Última marca", "Sai da lista", "Já foi VIP", "Ações"],
      (r.scam || []).slice(0, 300).map((d) => [bmDevLink(d.creator, "💀 "), '<span class="wrapcell">' + esc(d.why || "") + "</span>", String(d.n || 0),
        '<span class="wrapcell">' + (d.tokens || []).map((t) => esc(t.symbol || "?")).join(", ") + "</span>", String(d.n24 || 0), bmAgo(d.first_t), bmAgo(d.t), dt(d.expira_t),
        d.vip_antes ? "sim" : "não",
        '<button class="btn sm" type="button" data-bmdev1="' + esc(d.creator) + '">Detalhes</button> <button class="btn sm" type="button" data-bmdev="unscam" data-cr="' + esc(d.creator) + '">Tirar da lista</button>']),
      "Nenhum DEV marcado como scam.");
    $("bmVipSub").textContent = (r.vip || []).filter((d) => d.vip).length + " VIP de " + (r.vip || []).length + " DEVs com resultado · VIP = 1+ ganho e saldo positivo · clique no DEV para ver tudo";
    $("bmScamSub").textContent = (r.scam || []).length + " DEVs · os próximos tokens deles são barrados, mesmo com outro nome · clique no DEV para ver tudo";
  }
  const hmsTxt = (s) => (s < 60 ? Math.round(s) + " s" : hms(s));
  // 0.32.435 (pedido do dono: economizar a API): consultas do BOOST por grupo — as mesmas chaves de Configurações → Consultas
  const BMQ = [["pump_q_boost_novos", "novos", "Tokens novos (curva)"], ["pump_q_boost_ativo", "ativo", "BOOST ativo (migrou)"], ["pump_q_boost_migrou", "migrou", "Depois do BOOST (migraram)"], ["pump_q_boost_fluxo", "fluxo", "Compras × vendas ao vivo (blockchain)"]];
  function renderBmQ(r) {
    const el = $("bmQ"), q = (r || {}).consultas || ((r || {}).novos || {}).consultas; if (!el || !q) return;   // 0.32.436: a API manda no topo
    const adm = !!(ME && ME.role === "admin" && !ME.view_by);
    el.innerHTML = '<span class="small muted">Consultas (servidor todo):</span>' + BMQ.map(([k, g, n]) => '<span class="bmqi"><span class="small">' + n + "</span>" +
      '<button type="button" class="btn sm tgl sw' + (q[g] ? " on" : "") + '" role="switch" aria-checked="' + (q[g] ? "true" : "false") + '" aria-label="Consultas: ' + n + '" data-bmq="' + k + '"' + (adm ? "" : " disabled") + ">" + (q[g] ? "Ligado" : "Desligado") + "</button></span>").join("");
  }
  document.addEventListener("click", async (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-bmq]") : null; if (!t) return;
    e.preventDefault(); e.stopPropagation();
    const x = BMQ.find((y) => y[0] === t.dataset.bmq), on = t.getAttribute("aria-checked") === "true"; if (!x) return;
    if (on && !confirm("Desligar as consultas de " + x[2] + "?\n\nVale para o servidor todo (todos os usuários). O BOOST não lê nem entra nesses tokens enquanto estiver desligado. Posições abertas seguem normais.")) return;
    const r = await BB.api("/api/pump/settings", { body: { [x[0]]: !on } });
    toast(r.error || ("Consultas de " + x[2] + (on ? ": desligadas" : ": ligadas")));
    setTimeout(loadBm, 3500);
  }, true);
  // 0.32.394 (pedido do dono): regras próprias do BOOST para a REAL (pump_bmr_*) — a aba "Regras da REAL" é uma cópia das regras
  // da fictícia com as chaves trocadas; só ficam as regras por conta (as do servidor e as chaves de ligar ficam só na fictícia).
  // 0.32.550: mig_age_min_min e mig_vol_sol (0.32.543) já tinham versão REAL no servidor (BM_REAL_RULES); faltavam aqui na aba REAL
  const BMR = ["sol", "step_on", "step_mode", "step_mix3", "step_mix4", "step_mix5", "step_mix6", "step_mix7", "step_mix8", "step_pct3", "step_pct4", "step_pct5", "step_pct6", "step_pct7", "step_pct8", "max_open", "enter_max_pct", "mig_age_max_min", "new_vol_usd", "new_age_max_min", "exit_pct", "watch_s", "min_trend_pct", "max_dd_pct", "min_buy_ratio", "min_buys",
    "block_repeat", "block_scam", "vip_skip_repeat", "require_safety", "max_top10", "no_stop", "stop_pct", "trail_start",
    "trail_dist", "partial_on", "partial_at", "partial_frac", "ext_on", "ext_grow_pct", "ext_stop_pct", "ext_max_min",
    "sg_after", "hold_profit_on", "hold_profit_pct", "tneg_on", "tneg_sum_s", "tneg_streak_on", "tneg_streak_s", "tneg_stop_pct", "cut_on", "sybil_required", "cut_bundle_pct", "cut_sniper_pct", "cut_funder_pct", "cut_micro_pct", "mig_age_min_min", "mig_vol_usd", "max_px_pct"];
  // 0.32.481: lembra se você estava vendo as regras da REAL ou da FICTÍCIA. Antes, depois de um deploy a página recarregava
  // sempre na FICTÍCIA e as regras da REAL que você tinha mudado pareciam ter "voltado".
  let BMRS = (() => { try { return localStorage.getItem("pf_bmrs") === "real" ? "real" : "sim"; } catch (e) { return "sim"; } })();
  function bmRealInit() {
    const card = document.querySelector('.card[data-bmt="regras"]:not(#bmSyCard)'), orig = card && card.querySelector(".bmrules:not(.bmreal)");
    if (!orig || card.querySelector(".bmreal")) return;
    const cl = orig.cloneNode(true);
    cl.classList.add("bmreal"); cl.hidden = true;
    cl.querySelectorAll(".bmrow").forEach((row) => {
      const el = row.querySelector("[data-cfg],[data-toggle]"), k = el && (el.dataset.cfg || el.dataset.toggle);
      if (!k || !k.startsWith("pump_bm_") || !BMR.includes(k.slice(8))) { row.remove(); return; }
      const nk = "pump_bmr_" + k.slice(8);
      row.querySelectorAll("[data-cfg]").forEach((x) => { x.dataset.cfg = nk; });
      row.querySelectorAll("[data-toggle]").forEach((x) => { x.dataset.toggle = nk; x.setAttribute("aria-label", "REAL: " + (x.getAttribute("aria-label") || "")); });
      row.querySelectorAll("[id]").forEach((x) => { x.id = x.id.replace("pump_bm_", "pump_bmr_"); });
      row.querySelectorAll("label[for]").forEach((x) => { x.htmlFor = x.htmlFor.replace("pump_bm_", "pump_bmr_"); x.innerHTML = x.innerHTML.replace("(FICTÍCIA)", "(REAL)").replace("Valor por entrada", "Valor por entrada (REAL)"); });
      row.querySelectorAll("small").forEach((x) => { if (/servidor todo/.test(x.textContent)) x.remove(); });
      row.querySelectorAll("[data-bmstep]").forEach((x) => { x.dataset.bmstep = "pump_bmr_"; });
    });
    cl.querySelectorAll(".bmnote").forEach((x) => { x.textContent = "Valor e vagas da REAL do BOOST (as travas da Execução real não valem aqui). Só valem com \"REAL usa regras próprias\" ligado."; });
    orig.after(cl);
  }
  // 0.32.514 (dono, 28/11: "mudo o Valor por entrada para 0,11 e a REAL continua 0,05"): com "REAL usa regras próprias" ligado a
  // REAL usa o "Valor por entrada (REAL)" da aba REAL, não este. A nota diz isso ao lado do campo e deixa usar o mesmo valor na REAL.
  function bmSolNote() {
    const inp = document.querySelector(".bmrules:not(.bmreal) #bmi_pump_bm_sol"), row = inp && inp.closest(".bmrow"); if (!row) return;
    document.querySelectorAll(".bmreal .bmsolnote").forEach((x) => x.remove());
    let el = row.nextElementSibling && row.nextElementSibling.classList.contains("bmsolnote") ? row.nextElementSibling : null;
    const c = cfg() || {}, on = !!c.pump_bmr_on, a = +c.pump_bm_sol || 0, b = +c.pump_bmr_sol || 0;
    bmRealSolNote(c, on, a, b);
    if (!el) { el = document.createElement("div"); el.className = "bmsolnote small"; el.dataset.novoAte = "2026-12-12"; row.after(el); }
    if (!on) {     // 0.32.535: com a REAL copiando a FICTÍCIA, este valor vale para as duas
      const h0 = "Vale para a <b>FICTÍCIA e para a REAL</b> (a REAL está copiando as regras da FICTÍCIA).";
      if (el.dataset.h !== h0) { el.dataset.h = h0; el.innerHTML = h0; el.classList.remove("dif"); el.classList.add("both"); }
      return;
    }
    el.classList.remove("both");
    const html = (a !== b ? "⚠️ <b>A REAL não usa este valor.</b> " : "") + 'Com "REAL usa regras próprias" ligado, a REAL entra com <b>' + s4(b) + " SOL</b> (aba REAL → Valor por entrada (REAL))" +
      (c.pump_bm_real ? "" : ' <span class="muted">· a REAL do BOOST está desligada</span>') + ". " +
      (a !== b ? '<button type="button" class="btn sm primary" data-bmsol="same">Usar ' + s4(a) + " SOL também na REAL</button> " : "") +
      '<button type="button" class="btn sm" data-bmsol="go">Ver o valor da REAL</button>';
    if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; el.classList.toggle("dif", a !== b); }
  }
  // 0.32.535 (pedido do dono, 29/11: "coloquei 0,06 na REAL e entra 0,11; deixar explicado"): nota embaixo do Valor por entrada (REAL)
  function bmRealSolNote(c, on, a, b) {
    const inp = document.querySelector(".bmreal #bmi_pump_bmr_sol"), row = inp && inp.closest(".bmrow"); if (!row) return;
    let el = row.nextElementSibling && row.nextElementSibling.classList.contains("bmrsolnote") ? row.nextElementSibling : null;
    if (!el) { el = document.createElement("div"); el.className = "bmrsolnote small"; row.after(el); }
    const h = on ? "✅ <b>Vale para a REAL:</b> cada entrada da REAL do BOOST vai com " + s4(b) + " SOL."
      : "⚠️ <b>Não vale agora:</b> a REAL entra com <b>" + s4(a) + " SOL</b> (valor da FICTÍCIA), porque \"REAL usa regras próprias\" está desligado.";
    if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; el.classList.toggle("ok", on); }
  }
  // 0.32.535: (1) frase de quem manda na REAL, acima das regras; (2) aba REAL apagada, com aviso e botão, quando não vale
  function bmRulesExplain() {
    const c = cfg() || {}, on = !!c.pump_bmr_on, note = $("bmRSNote"); if (!note) return;
    const v = (p) => s4(+c[p + "sol"] || 0) + " SOL", st = (p) => (c[p + "stop_pct"] != null ? "stop " + f(+c[p + "stop_pct"], 0) + "%" : "");
    const h = on ? '<span class="bmwho own">A REAL usa as <b>próprias regras</b>: entra com <b>' + v("pump_bmr_") + "</b>" + (st("pump_bmr_") ? ", " + st("pump_bmr_") : "") + ". A FICTÍCIA continua com " + v("pump_bm_") + ".</span>"
      : '<span class="bmwho">A REAL está usando as regras da <b>FICTÍCIA</b>: entra com <b>' + v("pump_bm_") + "</b>" + (st("pump_bm_") ? ", " + st("pump_bm_") : "") + ". A aba REAL não vale agora.</span>";
    if (note.dataset.h !== h) { note.dataset.h = h; note.innerHTML = h; }
    const tab = document.querySelector('#bmRS [data-bmrs="real"]');
    if (tab) { const t = on ? "Regras da REAL" : "Regras da REAL (não valem agora)"; if (tab.lastChild && tab.lastChild.nodeType === 3) { if (tab.lastChild.textContent !== t) tab.lastChild.textContent = t; } }
    const r = document.querySelector('.card[data-bmt="regras"]:not(#bmSyCard) .bmreal'); if (!r) return;
    r.classList.toggle("bmoff", !on);
    let box = r.querySelector(":scope > .bmoffbox");
    if (!on && !box) { box = document.createElement("div"); box.className = "bmoffbox"; box.innerHTML = "<b>Estas regras não valem agora.</b> A REAL está copiando a FICTÍCIA. Dá para preparar os valores aqui, mas eles só contam com \"REAL usa regras próprias\" ligado. " + '<button type="button" class="btn sm primary" data-bmuseown="1">Usar regras próprias na REAL</button>'; r.prepend(box); }
    if (on && box) box.remove();
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-bmuseown]")) return;
    e.preventDefault();
    const t = document.querySelector('[data-toggle="pump_bmr_on"]'); if (t) t.click();     // mesmo caminho do botão (pede a confirmação dele)
  });
  function bmGoRealSol() {
    bmRealShow("real");
    const i = document.querySelector(".bmreal #bmi_pump_bmr_sol");
    if (i) { i.scrollIntoView({ block: "center" }); i.focus(); i.closest(".bmrow").classList.add("flash"); setTimeout(() => i.closest(".bmrow").classList.remove("flash"), 2000); }
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-bmsol]"); if (!b) return;
    e.preventDefault();
    if (b.dataset.bmsol === "go") { bmGoRealSol(); return; }
    const v = +(cfg() || {}).pump_bm_sol;
    if (!(v >= 0.001 && v <= 5)) return;
    if (!confirm("Usar " + s4(v) + " SOL por entrada também na REAL do BOOST (dinheiro de verdade)?")) return;
    await setCfg({ pump_bmr_sol: v, _why: "valor da REAL do BOOST igual ao da fictícia" });
    bmSolNote();
  });
  // link "Onde muda o valor" do BOOST em Carteiras → REAL abre direto o valor da REAL
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("[data-gobmr]"); if (!a) return;
    BMRS = "real"; try { localStorage.setItem("pf_bmrs", "real"); } catch (er) { /* */ }
    setTimeout(bmGoRealSol, 600);
  });
  function bmRealShow(w) {
    BMRS = w === "real" ? "real" : "sim";
    try { localStorage.setItem("pf_bmrs", BMRS); } catch (e) { /* */ }
    document.querySelectorAll("#bmRS [data-bmrs]").forEach((b) => { b.classList.toggle("on", b.dataset.bmrs === BMRS); b.setAttribute("aria-selected", String(b.dataset.bmrs === BMRS)); });
    // 0.32.515 (pedido do dono, 28/11: "quase não dá para ver"): barra e regras com a cor da carteira — FICTÍCIA roxo, REAL amarelo
    const bar = $("bmRSBar"); if (bar) { bar.classList.toggle("real", BMRS === "real"); bar.classList.toggle("sim", BMRS !== "real"); }
    const card = document.querySelector('.card[data-bmt="regras"]:not(#bmSyCard)'); if (!card) return;
    const o = card.querySelector(".bmrules:not(.bmreal)"), r = card.querySelector(".bmreal");
    if (o) o.hidden = BMRS === "real"; if (r) r.hidden = BMRS !== "real";
    bmRulesExplain();
  }
  function bmCopy(dir) {
    const c = cfg() || {}, body = {};
    BMR.forEach((k) => { const a = "pump_bm_" + k, b = "pump_bmr_" + k; if (dir === "sr") body[b] = c[a]; else body[a] = c[b]; });
    if (!confirm(dir === "sr" ? "Copiar as regras da FICTÍCIA para a REAL?\n\nAs regras da REAL do BOOST ficam iguais às da fictícia (valor, entrada, stop e saída)."
      : "Copiar as regras da REAL para a FICTÍCIA?\n\nAs regras da fictícia do BOOST ficam iguais às da REAL (valor, entrada, stop e saída).")) return;
    setCfg(body).then(() => { if (VIEW === "boost") loadBm(); });
  }
  document.addEventListener("click", (e) => {
    const s = e.target.closest("#bmRS [data-bmrs]"); if (s) { bmRealShow(s.dataset.bmrs); return; }
    if (e.target.id === "bmCpSR") bmCopy("sr"); else if (e.target.id === "bmCpRS") bmCopy("rs");
  });
  // 0.32.465 (pedido do dono, 25/11: "muita informação, botão"): as regras viram blocos que abrem e fecham, com o resumo do que
  // está valendo; a opção que depende de uma chave desligada some. Só a tela: as chaves e os campos são os mesmos.
  const BM_SECS = [["ligar", "Ligar e valor", ["on", "real", "real_curfew", "real_wake", "real_curfew_off", "panic_on", "panic_ini", "panic_fim", "panic_pct", "real_follow", "armada", "sol", "step_on", "max_open"]],
    ["entrada", "Quando entrar", ["mig_on", "mig_age_max_min", "mig_age_min_min", "enter_max_pct", "max_px_pct", "watch_s", "min_trend_pct", "max_dd_pct", "min_buy_ratio", "min_buys", "mig_vol_usd"]],
    ["novos", "Tokens novos (curva)", ["new_on", "new_vol_usd", "new_age_max_min"]],
    ["corte", "Corte pelas carteiras", ["cut_on", "sybil_required", "cut_bundle_pct", "cut_sniper_pct", "max_top10", "cut_funder_pct", "cut_micro_pct"]],
    ["golpe", "Proteção contra golpe", ["require_safety", "block_repeat", "block_scam", "scam_dump_pct", "scam_dump_min", "twin_min", "scam_keep_d", "vip_skip_repeat", "vip_keep_d"]],
    ["fim", "Fim do BOOST", ["exit_pct", "ext_on", "ext_grow_pct", "hold_profit_on", "hold_profit_pct", "sg_after", "ext_stop_pct", "ext_max_min"]],
    ["perda", "Stop de perda", ["no_stop", "stop_pct", "tneg_on", "tneg_sum_s", "tneg_streak_on", "tneg_streak_s", "tneg_stop_pct"]],
    ["lucro", "Proteger o lucro", ["trail_start", "trail_dist", "partial_on", "partial_at", "partial_frac"]],
    ["avancado", "Avançado", ["hist_min", "fast"]]];
  // opção → chaves que precisam estar ligadas (uma basta) para ela aparecer; "!" = precisa estar desligada
  const BM_DEP = { mig_age_max_min: ["mig_on"], mig_age_min_min: ["mig_on"], mig_vol_usd: ["mig_on"], new_vol_usd: ["new_on"], new_age_max_min: ["new_on"], scam_dump_pct: ["block_scam"], scam_dump_min: ["block_scam"],
    scam_keep_d: ["block_scam"], vip_keep_d: ["vip_skip_repeat"], ext_grow_pct: ["ext_on"], hold_profit_pct: ["hold_profit_on"], ext_stop_pct: ["ext_on", "hold_profit_on", "sg_after"],
    stop_pct: ["!no_stop"], tneg_sum_s: ["tneg_on"], tneg_streak_s: ["tneg_streak_on"], tneg_stop_pct: ["tneg_on", "tneg_streak_on"], partial_at: ["partial_on"], partial_frac: ["partial_on"],
    cut_bundle_pct: ["cut_on"], cut_sniper_pct: ["cut_on"], cut_funder_pct: ["cut_on"], cut_micro_pct: ["cut_on"] };
  const bmKey = (row) => { const el = row.querySelector("[data-cfg],[data-toggle]"); return ((el && (el.dataset.cfg || el.dataset.toggle)) || "").replace(/^pump_bmr?_/, ""); };
  let BMOPEN = null;
  function bmOpenSet() {
    if (!BMOPEN) { try { BMOPEN = new Set(JSON.parse(localStorage.getItem("pf_bms") || '["ligar","fim"]')); } catch (e) { BMOPEN = new Set(["ligar", "fim"]); } }
    return BMOPEN;
  }
  function bmOrg(box) {
    if (!box || box.dataset.org) return;
    box.dataset.org = "1";
    const rows = [...box.querySelectorAll(".bmrow")], note = box.querySelector(".bmnote"), by = {}, frag = document.createDocumentFragment();
    rows.forEach((r) => { by[bmKey(r)] = r; });
    BM_SECS.forEach(([id, nome, keys]) => {
      const L = keys.map((k) => by[k]).filter(Boolean);
      if (id === "avancado") rows.forEach((r) => { if (!BM_SECS.some((s) => s[2].includes(bmKey(r)))) L.push(r); });   // opção nova nunca some
      if (!L.length) return;
      const d = document.createElement("details"); d.className = "bmsec"; d.dataset.bms = id; d.open = bmOpenSet().has(id);
      d.innerHTML = "<summary><b>" + nome + '</b><span class="bmsum"></span></summary><div class="bmsec-b"></div>';
      L.forEach((r) => d.lastChild.appendChild(r));
      if (id === "ligar" && note) d.lastChild.appendChild(note);
      frag.appendChild(d);
    });
    box.innerHTML = ""; box.classList.add("bmorg"); box.appendChild(frag);
  }
  function bmSum(id, g, real) {
    const n = (v) => String(v).replace(".", ",");
    if (id === "ligar") return (real ? "" : "fictícia " + (g("on") ? "ligada" : "desligada") + " · real " + (g("real") ? "ligada" : "desligada") + " · ") + n(g("sol")) + " SOL por entrada" + (g("step_on") ? " · muda " + bmStepWhen(g("step_mode"), (k) => g(k)) : "") + " · até " + g("max_open") + " posições";
    if (id === "entrada") return g("mig_on") ? "até " + n(g("enter_max_pct")) + "% do BOOST · observa " + n(g("watch_s")) + " s · mín. " + g("min_buys") + " compras" + (Number(g("mig_vol_usd")) > 0 ? " · volume ≥ US$ " + n(g("mig_vol_usd")) + " em 5 min" : "") + (Number(g("mig_age_min_min")) > 0 ? " · migrou com ≥ " + n(g("mig_age_min_min")) + " min" : "") + (Number(g("max_px_pct")) > 0 ? " · REAL até +" + n(g("max_px_pct")) + "% do preço da decisão" : "") : "migrações desligadas";
    if (id === "novos") return g("new_on") ? "ligado · volume US$ " + n(g("new_vol_usd")) + " · até " + n(g("new_age_max_min")) + " min" : "desligado";
    if (id === "golpe") { const L = []; if (g("block_scam")) L.push("DEV scam"); if (g("block_repeat")) L.push("nome repetido"); if (g("require_safety")) L.push("sem trava conferida"); return L.length ? "barra: " + L.join(", ") : "nada barrado"; }
    if (id === "corte") { const L = []; if (g("cut_on")) { if (+g("cut_bundle_pct")) L.push("bundle " + n(g("cut_bundle_pct")) + "%"); if (+g("cut_sniper_pct")) L.push("snipers " + n(g("cut_sniper_pct")) + "%"); if (+g("cut_funder_pct")) L.push("mesma origem " + n(g("cut_funder_pct")) + "%"); if (+g("cut_micro_pct")) L.push("repetidas " + n(g("cut_micro_pct")) + "%"); } if (+g("max_top10")) L.push("top 10 " + n(g("max_top10")) + "%"); return L.length ? "corta acima de: " + L.join(", ") : "desligado"; }
    if (id === "fim") { const F = []; if (g("ext_on")) F.push("compras crescendo"); if (g("hold_profit_on")) F.push("até +" + n(g("hold_profit_pct")) + "%"); if (g("sg_after")) F.push("stop de ganho no fim"); return "sai aos " + n(g("exit_pct")) + "% · " + (F.length ? "pode ficar: " + F.join(", ") : "não fica depois do fim") + " · máx. " + n(g("ext_max_min")) + " min"; }
    if (id === "perda") { const T = []; if (g("tneg_on")) T.push(n(g("tneg_sum_s")) + " s somados"); if (g("tneg_streak_on")) T.push(n(g("tneg_streak_s")) + " s seguidos"); return (g("no_stop") ? "sem stop no começo" : "stop −" + n(g("stop_pct")) + "%") + (T.length ? " · liga −" + n(g("tneg_stop_pct")) + "% após " + T.join(" ou ") + " no negativo" : ""); }
    if (id === "lucro") return "stop móvel em +" + n(g("trail_start")) + "% (sai " + n(g("trail_dist")) + " pts abaixo)" + (g("partial_on") ? " · vende " + n(g("partial_frac")) + "% em +" + n(g("partial_at")) + "%" : "");
    return "histórico e velocidade do preço";
  }
  function bmOrgSync() {
    const card = document.querySelector('.card[data-bmt="regras"]:not(#bmSyCard)'), c = cfg();
    if (!card || !c || c.pump_bm_sol === undefined) return;
    card.querySelectorAll(":scope > .bmrules").forEach((box) => {
      bmOrg(box);
      const real = box.classList.contains("bmreal"), g = (k) => (real && c["pump_bmr_" + k] !== undefined ? c["pump_bmr_" + k] : c["pump_bm_" + k]);
      box.querySelectorAll(".bmrow").forEach((row) => { const dep = BM_DEP[bmKey(row)]; if (dep) row.hidden = !dep.some((d) => (d[0] === "!" ? !g(d.slice(1)) : !!g(d))); });
      box.querySelectorAll(".bmsec").forEach((s) => { const t = bmSum(s.dataset.bms, g, real), el = s.querySelector(".bmsum"); if (el.textContent !== t) el.textContent = t; });
    });
    bmStepDraw();
  }
  // 0.32.471 (pedido do dono, 26/11): mudar o valor depois de 3, 4 ou 5 compras (ou misturando por sorteio). A chave fica
  // abaixo do valor; ligar abre a janela com as opções; a linha mostra em que ponto está e como está a pessoa comparada.
  // o valor diferente é uma % ACIMA do valor por entrada (pedido do dono, 26/11): 10, 25, 50, 75 ou 100
  // 0.32.488 (pedido do dono): também negativo, para entrar com menos ("caso eu me arrependa"); cada "depois de N" tem o seu
  const BM_PCTS = [-50, -25, -10, 10, 25, 50, 75, 100];
  const BM_PASSOS = [3, 4, 5, 6, 7, 8];                 // 0.32.515 (pedido do dono): depois de 6, 7 e 8 também
  const bmSg = (x) => ((+x || 0) > 0 ? "+" : "") + (+x || 0) + "%";
  const BMST = { p: "pump_bm_", mode: 3, mix: { 3: true, 4: true, 5: true }, pct: { 3: 10, 4: 10, 5: 10 }, seed: [] };
  const bmUp = (base, pct) => +(+base * (1 + (+pct || 0) / 100)).toFixed(6);
  const bmNum = (v) => String(+(+v || 0).toFixed(4)).replace(".", ",");
  const bmStepList = (mode, g) => (+mode === 0 ? BM_PASSOS.filter((n) => g("step_mix" + n)) : [+mode].filter((n) => n >= 3));
  const bmAnd = (L) => (L.length > 1 ? L.slice(0, -1).join(", ") + " ou " + L[L.length - 1] : String(L[0] || ""));
  function bmStepWhen(mode, g) { const L = bmStepList(mode, g); return +mode === 0 ? "depois de " + bmAnd(L) + " trades (sorteio)" : "depois de " + bmAnd(L) + " trades"; }
  // frase curta do que uma conta está usando; V = as opções dela, p = prefixo (fictícia ou REAL)
  function bmStepText(V, p) {
    const g = (k) => V[p + k]; if (!g("step_on")) return "desligado";
    const L = bmStepList(g("step_mode"), g); if (!L.length) return "desligado";
    return "ligado · " + bmStepWhen(g("step_mode"), g) + " → " + L.map((n) => bmSg(g("step_pct" + n)) + " (" + bmNum(bmUp(g("sol"), g("step_pct" + n))) + " SOL)").join(" / ") + " · normal " + bmNum(g("sol")) + " SOL";
  }
  function bmStepDraw() {
    const c = cfg(); if (!c || c.pump_bm_step_on === undefined) return;
    document.querySelectorAll(".bmsteprow").forEach((row) => {
      const btn = row.querySelector("[data-bmstep]"), p = btn.dataset.bmstep, on = !!c[p + "step_on"], key = p === "pump_bmr_" ? "real" : "sim";
      btn.hidden = !on;
      const st = ((BM && BM.rodizio) || {})[key];
      let me = on ? bmStepText(c, p) : "desligado · toda compra usa o valor por entrada";
      if (on && st) me += st.especial ? " · a próxima compra vai com " + bmSg(st.pct_especial) + " (" + bmNum(st.prox_sol) + " SOL)"
        : " · agora " + st.feitos + " de " + st.alvo + " (depois vem " + bmSg(st.pct_especial) + ")";
      const m = row.querySelector(".bmstepme"), t = "Você: " + me; if (m.textContent !== t) m.textContent = t;
      const o = row.querySelector(".bmsteppeer"), V = null;               // 0.32.488: é pessoal, não mostra a de outra pessoa
      o.hidden = !V || V[p + "step_on"] === undefined;
      if (!o.hidden) { const x = BMC.r.nome + ": " + bmStepText(V, p) + (p === "pump_bmr_" && !V.pump_bmr_on ? " (sem regras próprias da REAL: usa as da fictícia)" : ""); if (o.textContent !== x) o.textContent = x; }
    });
    renderBmNext();
  }
  function bmStepRead() {
    const v = (id) => { const e = $(id); return e ? parseFloat(String(e.value).replace(",", ".")) : NaN; };
    const L = bmStepList(BMST.mode, (k) => BMST.mix[k.slice(-1)]);
    const base = v("bmst0");
    return { L, base, sol: { 3: bmUp(base, BMST.pct[3]), 4: bmUp(base, BMST.pct[4]), 5: bmUp(base, BMST.pct[5]) } };
  }
  const bmStepOk = (r) => r.base >= 0.001 && r.base <= 5 && r.L.length > 0;
  function bmStepSync() {
    const mix = BMST.mode === 0, r = bmStepRead();
    document.querySelectorAll("[data-bmstm]").forEach((b) => b.classList.toggle("on", +b.dataset.bmstm === BMST.mode));
    document.querySelectorAll("[data-bmstx]").forEach((b) => { const on = !!BMST.mix[b.dataset.bmstx]; b.classList.toggle("primary", on); b.setAttribute("aria-pressed", String(on)); });
    if ($("bmstMix")) $("bmstMix").hidden = !mix;
    BM_PASSOS.forEach((n) => { const row = $("bmstR" + n); if (row) row.hidden = !r.L.includes(n); });
    const ok = bmStepOk(r);
    document.querySelectorAll("[data-bmstp]").forEach((b) => { const [n, p] = b.dataset.bmstp.split(":"), on = BMST.pct[n] === +p; b.classList.toggle("primary", on); b.setAttribute("aria-pressed", String(on)); });
    BM_PASSOS.forEach((n) => { const el = $("bmstS" + n); if (el) el.textContent = ok ? "= " + bmNum(r.sol[n]) + " SOL" : ""; });
    $("bmstErr").hidden = ok;
    if (!ok) { $("bmstSeq").innerHTML = ""; $("bmstNext").textContent = ""; return; }
    let out = "", k = 0, c = 0;
    const len = () => (mix ? r.L[BMST.seed[k % BMST.seed.length] % r.L.length] : r.L[0]);
    for (let i = 1; i <= 15; i++) {
      const n = len(), esp = c === n;
      out += '<span class="' + (esp ? (BMST.pct[n] < 0 ? "esp neg" : "esp") : "") + '">trade ' + i + (esp ? " · " + bmSg(BMST.pct[n]) : "") + "<b>" + bmNum(esp ? r.sol[n] : r.base) + "</b></span>";
      if (esp) { c = 0; k++; } else c++;
    }
    $("bmstSeq").innerHTML = out;
    $("bmstNext").textContent = (mix ? "A cada rodada o robô sorteia entre " + bmAnd(r.L) + " (acima, um exemplo)." : r.L[0] + " trades normais, 1 com o outro valor, e recomeça.") + " Só conta compra que entrou de verdade.";
  }
  function bmStepOpen(p) {
    const c = cfg() || {}, on = !!c[p + "step_on"], base = +c[p + "sol"] || 0.05, real = p === "pump_bmr_";
    BMST.p = p; BMST.mode = c[p + "step_mode"] === 0 ? 0 : (+c[p + "step_mode"] || 3);
    BM_PASSOS.forEach((n) => { BMST.mix[n] = n <= 5 ? c[p + "step_mix" + n] !== false : c[p + "step_mix" + n] === true; });
    BM_PASSOS.forEach((n) => { const x = +c[p + "step_pct" + n]; BMST.pct[n] = BM_PCTS.includes(x) ? x : 10; });
    BMST.seed = Array.from({ length: 15 }, () => Math.floor(Math.random() * 60));
    const inp = (id, v) => '<span class="bmin"><input id="' + id + '" class="in" type="number" min="0.001" max="5" step="0.01" value="' + v + '"><em>SOL</em></span>';
    const aviso = real ? "Vale só para a carteira <b>REAL</b> do BOOST (dinheiro de verdade)." : c.pump_bmr_on ? "Vale só para a <b>FICTÍCIA</b>. A REAL tem a dela na aba Regras da REAL."
      : c.pump_bm_real ? "<b>Atenção:</b> a REAL do BOOST está ligada e usa estas mesmas regras: os valores abaixo valem para <b>dinheiro de verdade</b>." : "Vale para a FICTÍCIA do BOOST (e para a REAL, se você ligar a REAL sem regras próprias).";
    const V = null;                                                       // 0.32.488: pessoal, sem a de outra pessoa
    BMC.view = "step";
    $("cfgDiffT").textContent = "Mudar o valor depois de alguns trades" + (real ? " · REAL" : "");
    $("cfgDiffS").textContent = on ? 'ligado · trocar o "quando mudar" recomeça a contagem' : "nada muda até você clicar em Ligar";
    $("cfgDiffB").innerHTML = '<div class="decbox">' + aviso + "</div>" +
      '<p class="small bmstwho">Você: <b>' + esc(bmStepText(c, p)) + "</b>" + (V ? "" : "") + "</p>" +
      '<div class="bmrow"><label for="bmst0">Valor por entrada (normal)</label>' + inp("bmst0", base) + "</div>" +
      '<div class="bmrow"><span>Quando mudar</span><div class="seg bmstseg">' + BM_PASSOS.map((n) => [n, "Depois de " + n]).concat([[0, "Misturar (sorteio)"]]).map((m) => '<button type="button" data-bmstm="' + m[0] + '">' + m[1] + "</button>").join("") + "</div></div>" +
      '<div class="bmrow" id="bmstMix"><span>Entram no sorteio<small>marque 2 ou mais</small></span><span class="bmstbtns">' + BM_PASSOS.map((n) => '<button type="button" class="btn sm" data-bmstx="' + n + '">' + n + "</button>").join("") + "</span></div>" +
      BM_PASSOS.map((n) => '<div class="bmrow bmstpr" id="bmstR' + n + '"><span>Depois de ' + n + ' trades: quanto muda<small id="bmstS' + n + '"></small></span><span class="bmstbtns" role="group" aria-label="Porcentagem depois de ' + n + ' trades">' +
        BM_PCTS.map((x) => '<button type="button" class="btn sm' + (x < 0 ? " neg" : "") + '" data-bmstp="' + n + ":" + x + '">' + bmSg(x) + "</button>").join("") + "</span></div>").join("") +
      '<p class="down small" id="bmstErr" hidden>Preencha o valor por entrada entre 0,001 e 5 SOL.</p>' +
      '<p class="small bmsth">Exemplo dos próximos 15 trades (SOL)</p><div class="bmseq" id="bmstSeq"></div><p class="small muted" id="bmstNext"></p>' +
      '<p class="cxm-act"><button type="button" class="btn primary" data-bmstgo="1">' + (on ? "Salvar" : "Ligar") + '</button> <button type="button" class="btn" data-bmc="cancel">Cancelar</button></p>';
    $("cfgDiff").hidden = false; bmStepSync(); $("cfgDiffX").focus();
  }
  async function bmStepSave() {
    const r = bmStepRead(), p = BMST.p;
    if (!bmStepOk(r)) { toast("Valor por entrada entre 0,001 e 5 SOL."); return; }
    const body = { [p + "sol"]: r.base, [p + "step_mode"]: BMST.mode, [p + "step_on"]: true };
    BM_PASSOS.forEach((n) => { body[p + "step_mix" + n] = !!BMST.mix[n]; });
    r.L.forEach((n) => { body[p + "step_pct" + n] = BMST.pct[n]; });
    $("cfgDiff").hidden = true; BMC.view = null;
    await setCfg(body); await poll(true);
    if (VIEW === "boost") { loadBm(); bmcBar(true); }
  }
  document.addEventListener("input", (e) => { if (/^bmst0$/.test(e.target.id || "")) bmStepSync(); });
  document.addEventListener("click", (e) => {
    const at = (s) => e.target.closest && e.target.closest(s);
    let b;
    if ((b = at("[data-bmstm]"))) { BMST.mode = +b.dataset.bmstm; bmStepSync(); }
    else if ((b = at("[data-bmstp]"))) { const [n, p] = b.dataset.bmstp.split(":"); BMST.pct[n] = +p; bmStepSync(); }
    else if ((b = at("[data-bmstx]"))) {
      const n = b.dataset.bmstx; if (BMST.mix[n] && BM_PASSOS.filter((x) => BMST.mix[x]).length <= 2) { toast("O sorteio precisa de pelo menos 2."); return; }
      BMST.mix[n] = !BMST.mix[n]; bmStepSync();
    } else if (at("[data-bmstgo]")) bmStepSave();
    else if ((b = at("[data-bmstep]"))) { e.preventDefault(); bmStepOpen(b.dataset.bmstep); }
  });
  // ligar a chave abre a janela (desligar segue o caminho normal)
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest('[data-toggle="pump_bm_step_on"],[data-toggle="pump_bmr_step_on"]');
    if (!b || b.disabled || (cfg() || {})[b.dataset.toggle]) return;
    e.preventDefault(); e.stopImmediatePropagation();
    bmStepOpen(b.dataset.toggle.replace("step_on", ""));
  }, true);
  // 0.32.474/475 (pedido do dono): etiqueta do trade que entrou com o valor a mais ("BOOST EXTRA +25%", piscando com setas
  // subindo — modelo A escolhido por ele); com a opção ligada, os outros aparecem como "Normal". Sem a opção, nada.
  const BM_UP = '<span class="bmup" aria-hidden="true"><i></i><i></i></span>';
  function bmReforco(t) {
    if (!t || t.bm_pct == null) return "";
    if (+t.bm_pct < 0) return '<span class="tag bmless" title="Entrou com ' + (-t.bm_pct) + '% a menos que o valor por entrada">BOOST ' + (+t.bm_pct) + "%</span>";
    return +t.bm_pct > 0 ? '<span class="tag bmextra" title="Entrou com ' + (+t.bm_pct) + "% a mais que o valor por entrada" + (t.bm_passo ? " (depois de " + (+t.bm_passo) + " compras normais)" : "") + '">' + BM_UP + "BOOST EXTRA +" + (+t.bm_pct) + "%</span>"
      : '<span class="tag neutral" title="Entrou com o valor por entrada normal">Normal</span>';
  }
  // quadrado "Próximos trades": as compras normais da rodada e onde entra o BOOST EXTRA. Só mostra o que o servidor contou.
  // 0.32.476 (pedido do dono): os que passaram mostram ganhou/perdeu em SOL e dólar; "Ver mais" abre as 2 rodadas anteriores.
  let BMN_MORE = false;
  // compras do BOOST desta carteira (fechadas e abertas) feitas com o rodízio ligado, da mais antiga para a mais nova
  function bmNextTrades(real) {
    const T = ((BM && BM.trades) || []).filter((t) => !!t.real === real && t.bm_pct != null);
    const P = ((D && D.positions) || []).filter((p) => p.origem === "boostmig" && !!p.real === real && p.bm_step)
      .map((p) => ({ mint: p.mint, symbol: p.symbol, sol_in: p.sol_in, pnl_sol: p.pnl_now_sol, pnl_pct: p.pnl_now_pct, opened_at: p.opened_at, bm_pct: p.bm_step.pct || 0, bm_passo: p.bm_step.passo, aberto: true }));
    return T.concat(P).sort((a, b) => new Date(a.opened_at) - new Date(b.opened_at));
  }
  const bmUsd = (sol) => { const p = (D && D.sol_usd) || 0; return p && sol != null ? "$" + f(sol * p, 2) : ""; };
  // um quadradinho; t = o trade daquela compra (quando já existe)
  // 0.32.557 (dono, 29/11: "mostra também a porcentagem de quanto ganhou"): % do trade (o salvo; senão resultado ÷ investido)
  function bmNxPct(t) {
    const p = t.pnl_pct != null ? +t.pnl_pct : +t.sol_in ? +t.pnl_sol / +t.sol_in * 100 : null;
    return p == null || !isFinite(p) ? "" : ' <span class="bmnx-pct">(' + (p > 0 ? "+" : "") + f(p, 1) + "%)</span>";
  }
  function bmNextQ(cl, top, sol, feito, t, bot) {
    let res = "";
    if (t && t.pnl_sol != null) {
      const v = +t.pnl_sol, nome = t.aberto ? "Aberto" : v > 0 ? "Ganhou" : v < 0 ? "Perdeu" : "Zerou";
      // 0.32.552 (dono, 29/11: "clicar no nome da moeda mostra o FICTÍCIA × REAL"): o nome abre a janela daquela moeda
      res = '<div class="bmnx-r ' + cls(v) + '"><em>' + nome + (t.symbol ? ' · <button type="button" class="bmnx-coin" data-fxmint="' + esc(t.mint || "") + '" title="ver FICTÍCIA × REAL desta moeda">' + esc(t.symbol) + "</button>" : "") + "</em><strong>" + (v > 0 ? "+" : "") + s4(v) + " SOL" + bmNxPct(t) + "</strong>" + (solUsd(v) ? "<strong>" + solUsd(v) + "</strong>" : "") + "</div>";
    }
    // 0.32.556 (dono, 29/11: "clicar no bloco todo abre o FICTÍCIA × REAL"): o cartão inteiro de um trade feito abre a janela da moeda
    const go = t && t.mint && !t.aberto ? ' data-fxmint="' + esc(t.mint) + '" role="button" tabindex="0" title="ver FICTÍCIA × REAL desta moeda"' : "";
    return '<div class="bmnx ' + cl + (feito ? " feito" : "") + (go ? " bmnx-go" : "") + '"' + go + '><small>' + top + "</small><b>" + bmNum(sol) + " SOL</b>" + (bmUsd(sol) ? "<i>" + bmUsd(sol) + "</i>" : "") + "<span>" + (feito ? "✓ feito" : bot) + "</span>" + res + "</div>";
  }
  function bmNextOld(rest) {
    const rodadas = []; let g = [];
    rest.forEach((t) => { g.push(t); if (+t.bm_pct !== 0) { rodadas.push(g); g = []; } });
    if (g.length) rodadas.push(g);
    if (!rodadas.length) return '<div class="sub bmnx-t">Ainda não há rodada anterior para mostrar.</div>';
    return rodadas.slice(-2).reverse().map((r, k) => '<div class="sub bmnx-t">' + (k ? "2 rodadas atrás" : "Rodada anterior") + '</div><div class="bmnext">' +
      r.map((t, i) => bmNextQ(+t.bm_pct !== 0 ? (+t.bm_pct < 0 ? "ref neg" : "ref") : "", +t.bm_pct > 0 ? BM_UP + "BOOST EXTRA +" + (+t.bm_pct) + "%" : +t.bm_pct < 0 ? "BOOST " + (+t.bm_pct) + "%" : "Normal " + (i + 1) + (t.bm_passo ? " de " + (+t.bm_passo) : ""),
        t.sol_in, !t.aberto, t, "agora")).join("") + "</div>").join("");
  }
  function renderBmNext() {
    const card = $("bmNext"), c = cfg(); if (!card || !c) return;
    const rm = realMode(), own = !!c.pump_bmr_on, key = rm && own ? "real" : "sim", p = key === "real" ? "pump_bmr_" : "pump_bm_";
    const st = ((BM && BM.rodizio) || {})[key], on = !!c[p + "step_on"] && !!st;
    card.hidden = !on; if (!on) return;
    const base = c[p + "sol"], alvo = +st.alvo, feitos = Math.min(+st.feitos, alvo), devia = st.especial && feitos < alvo;
    // os trades desta rodada são os que vieram depois do último BOOST EXTRA; com a contagem única seguindo a REAL, a fictícia
    // cuja compra REAL falhou não entrou na conta
    // 0.32.552 (dono, 29/11: "não está mostrando o ganho" — só o 1º de 5 tinha resultado): com a contagem única (REAL sem regras
    // próprias) a rodada é a da FICTÍCIA, mas a tela vendo a REAL montava a rodada pelos trades da REAL, cujo BOOST EXTRA tinha caído
    // em outra moeda (opengoat REAL +25% × Taurus FICTÍCIA +25%). A rodada sai da carteira dona da contagem e cada cartão mostra o
    // resultado da carteira que você está vendo (o trade irmão, mesma moeda).
    const dono = key === "real";
    const all = bmNextTrades(dono);
    let fim = all.length; while (fim && !(+all[fim - 1].bm_pct !== 0)) fim--;
    let cur = all.slice(fim);
    if (!dono && !own && c.pump_bm_real && c.pump_real_enabled) { const R = new Set(bmNextTrades(true).map((t) => t.mint)); cur = cur.filter((t) => R.has(t.mint)); }
    const V = rm === dono ? [] : ((BM && BM.trades) || []).filter((t) => !!t.real === rm).concat(((D && D.positions) || []).filter((p) => p.origem === "boostmig" && !!p.real === rm)
      .map((p) => ({ mint: p.mint, symbol: p.symbol, sol_in: p.sol_in, pnl_sol: p.pnl_now_sol, pnl_pct: p.pnl_now_pct, opened_at: p.opened_at, aberto: true })));
    const dt0 = (a, t) => Math.abs(new Date(a.opened_at) - new Date(t.opened_at));
    const vis = (L) => rm === dono ? L : L.map((t) => { const x = V.filter((y) => y.mint === t.mint).sort((a, b) => dt0(a, t) - dt0(b, t))[0]; return x ? { ...x, bm_pct: t.bm_pct, bm_passo: t.bm_passo } : t; });
    const rest = all.slice(0, fim);
    cur = vis(cur);
    const n = devia ? 0 : st.especial ? alvo : Math.max(0, feitos);
    cur = n ? cur.slice(-n) : [];
    let out = "";
    if (!devia) for (let i = 0; i < alvo; i++) {
      const feito = st.especial || i < feitos, prox = !st.especial && i === feitos, t = feito ? cur[i] : null;
      out += bmNextQ(prox ? "prox" : "", "Normal " + (i + 1) + " de " + alvo, t ? t.sol_in : base, feito, t, prox ? "PRÓXIMO" : "depois");
    }
    const falta = alvo - feitos;
    const neg = +st.pct_especial < 0;                               // 0.32.488: com % negativo a compra diferente entra com menos
    out += bmNextQ("ref" + (neg ? " neg" : "") + (st.especial ? " prox" : ""), neg ? "BOOST " + (+st.pct_especial) + "%" : BM_UP + "BOOST EXTRA +" + (+st.pct_especial) + "%", st.sol_especial, false, null, st.especial ? "PRÓXIMO" : "daqui a " + falta + (falta > 1 ? " compras" : " compra"));
    const aviso = !c.pump_bm_on ? "BOOST desligado: a contagem fica parada. " : rm && !c.pump_bm_real ? "A REAL do BOOST está desligada. " : "";
    const sub = aviso + (devia ? "O BOOST EXTRA anterior não saiu: ele é a próxima compra." : st.especial ? "A próxima compra é a do BOOST EXTRA." : "Falta" + (falta > 1 ? "m " + falta + " compras normais" : " 1 compra normal") + " para o BOOST EXTRA.") +
      (+c[p + "step_mode"] === 0 ? " Sorteio: nesta rodada saiu \"depois de " + alvo + "\"; a próxima é sorteada depois do BOOST EXTRA." : " Depois do BOOST EXTRA, recomeça.") +
      (!own && c.pump_bm_real ? " A FICTÍCIA e a REAL usam a mesma contagem." : "");
    $("bmNextT").textContent = "Próximos trades do BOOST" + (key === "real" ? " (REAL)" : "");
    if ($("bmNextS").textContent !== sub) $("bmNextS").textContent = sub;
    if ($("bmNextB").dataset.h !== out) { $("bmNextB").dataset.h = out; $("bmNextB").innerHTML = out; }
    const H = $("bmNextH"), M = $("bmNextM"), old = BMN_MORE ? bmNextOld(vis(rest)) : "";
    H.hidden = !BMN_MORE;
    if (H.dataset.h !== old) { H.dataset.h = old; H.innerHTML = old; }
    M.textContent = BMN_MORE ? "Ver menos" : "Ver mais";
    M.setAttribute("aria-expanded", String(BMN_MORE));
  }
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("#bmNextM")) { BMN_MORE = !BMN_MORE; renderBmNext(); } });
  document.addEventListener("keydown", (e) => { if ((e.key === "Enter" || e.key === " ") && e.target.matches && e.target.matches(".bmnx-go")) { e.preventDefault(); e.target.click(); } });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-fxmint]"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const m = b.dataset.fxmint, ach = () => (bmFxPairs().pares || []).findIndex((x) => x.s.mint === m || x.r.mint === m);
    let i = ach();
    if (i < 0 && BMFX.per !== "7d") { BMFX.per = "7d"; i = ach(); }       // fechou antes de hoje: procura nos 7 dias
    if (i < 0) { toast("Esta moeda ainda não tem FICTÍCIA e REAL fechadas para comparar."); return; }
    BMFX.L = bmFxPairs().pares; openFxDetail(i);
  });
  // nomes e valores destas opções nas tabelas de comparar, copiar e histórico (elas só têm campo na janela)
  function bmStepName(k) {
    const m = /^pump_bmr?_step_(mode|mix|pct)([3-8])?$/.exec(k); if (!m) return "";
    return m[1] === "mode" ? "Mudar o valor: quando" : m[1] === "mix" ? "Mudar o valor: o " + m[2] + " entra no sorteio" : "Mudar o valor: % a mais depois de " + m[2] + " trades";
  }
  function bmStepVal(k, v) {
    if (/^pump_bmr?_step_mode$/.test(k)) return +v === 0 ? "misturar (sorteio)" : "depois de " + v + " trades";
    if (/^pump_bmr?_step_pct[3-8]$/.test(k)) return "+" + (+v || 0) + "%";
    return "";
  }
  document.addEventListener("toggle", (e) => {
    const d = e.target; if (LA || !d.classList || !d.classList.contains("bmsec")) return;   // no A os blocos ficam abertos sem mudar o que o clássico lembra
   
    const S = bmOpenSet(); if (d.open) S.add(d.dataset.bms); else S.delete(d.dataset.bms);
    try { localStorage.setItem("pf_bms", JSON.stringify([...S])); } catch (err) { /* */ }
  }, true);
  // 0.32.465 (pedido do dono: "salvar o histórico para voltar se eu esquecer o que fiz"): as versões que mexeram nas regras do
  // BOOST, na própria tela, com o botão de desfazer cada uma. O histórico é o de sempre (guardado no banco a cada mudança).
  const bmHLabel = (k) => (k.startsWith("pump_bmr_") ? "REAL · " : "") + String(cfgLabel(k)).replace(/^REAL: /, "");
  async function bmHistOpen() {
    ovShow("Histórico das regras do BOOST", "carregando…", "");
    const r = await BB.api("/api/pump/config/historico", { quiet: true }).catch(() => null);
    if (!r || r.error) { $("jtMS").textContent = (r && r.error) || "Não consegui carregar."; return; }
    const V = r.versoes || [], has = new Set(V.map((v) => v.n));
    const L = V.map((v) => ({ v, m: (v.mudou || []).filter((x) => /^pump_bmr?_/.test(x.k)) })).filter((x) => x.m.length);
    $("jtMS").textContent = "Toda mudança é guardada sozinha. Desfazer mostra antes o que vai mudar; a chave da REAL nunca volta por aqui.";
    $("jtMB").innerHTML = L.length ? L.map(({ v, m }) => {
      const ks = m.filter((x) => x.volta !== false).map((x) => x.k);
      return '<section class="bmhv"><header><b>Versão ' + v.n + "</b>" + (v.n === r.atual ? ' <span class="tag win">atual</span>' : "") + '<span class="muted small">' + esc(dt(v.em)) + " · " + esc(v.origem || "–") + "</span></header>" +
        '<ul class="chlist">' + m.map((x) => "<li>" + esc(bmHLabel(x.k)) + ": " + chVal(x.de, x.k) + " → <b>" + chVal(x.para, x.k) + "</b></li>").join("") + "</ul>" +
        (ks.length && has.has(v.n - 1) ? '<button type="button" class="btn sm" data-bmundo="' + (v.n - 1) + '" data-keys="' + esc(ks.join(",")) + '">Desfazer esta mudança</button>' : "") + "</section>";
    }).join("") : '<p class="muted">Nenhuma mudança nas regras do BOOST guardada ainda.</p>';
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#bmHistBtn")) { bmHistOpen(); return; }
    const u = e.target.closest("[data-bmundo]"); if (u) { chAsk("n=" + encodeURIComponent(u.dataset.bmundo), { n: +u.dataset.bmundo }, u.dataset.keys.split(",")); return; }
    const a = e.target.closest("[data-bmall]");
    if (a) { document.querySelectorAll('.card[data-bmt="regras"] details.bmsec').forEach((d) => { d.open = a.dataset.bmall === "1"; }); const m = a.closest("details.bmmore"); if (m) m.open = false; return; }
    document.querySelectorAll("details.bmmore[open]").forEach((m) => { if (!m.contains(e.target) || e.target.closest(".bmmore-m button")) m.open = false; });
  });
  // 0.32.465 (pedido do dono): recomeçar a carteira FICTÍCIA com outro saldo sem apagar o histórico, com volta
  function simSinceDraw() {
    const el = $("simSince"); if (!el) return;
    const s = D && D.wallet && D.wallet.since; el.hidden = !s; if (!s) return;
    const h = "Contando desde <b>" + esc(dt(s)) + '</b>. Os trades de antes continuam no Histórico. <button type="button" class="btn sm" id="simUndo">Voltar a contar como antes</button>';
    if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; }
  }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("#simRestart")) {
      ovShow("Recomeçar a carteira FICTÍCIA", "nada é apagado",
        '<div class="field"><label for="simVal">Começar com</label><div class="row"><input class="in w100" id="simVal" type="number" min="0.01" step="0.5" value="1"><span class="muted">SOL</span></div></div>' +
        '<ul class="chlist"><li>O saldo, o resultado e o gráfico da carteira passam a contar de agora.</li><li>Os trades e os períodos de antes continuam no Histórico.</li><li>Posições abertas agora terminam normalmente, mas não entram no saldo novo.</li><li>A carteira REAL não muda. Dá para voltar em Carteiras → FICTÍCIA.</li></ul>' +
        '<div class="row" style="margin-top:12px"><button type="button" class="btn primary" id="simGo">Recomeçar</button></div>');
      return;
    }
    const go = e.target.closest("#simGo"), undo = e.target.closest("#simUndo"); if (!go && !undo) return;
    if (undo && !confirm("Voltar a contar a carteira fictícia como antes do recomeço (saldo inicial e data de antes)?")) return;
    const body = undo ? { undo: true } : { sol: +String($("simVal").value).replace(",", ".") };
    (go || undo).disabled = true;
    const r = await BB.api("/api/pump/sim-restart", { body });
    (go || undo).disabled = false;
    if (r.error) { toast(r.error); return; }
    if (go) $("jtM").hidden = true;
    toast(undo ? "A carteira fictícia voltou a contar como antes." : "Carteira fictícia recomeçada com " + s4(r.sol) + " SOL.");
    BMPH.t = {}; BMP.t = {}; await poll(true); if (VIEW === "boost") loadBm();
  });
  // 0.32.440 (pedido do dono): "Copiar tela BOOST" — escolher qualquer usuário, ver as diferenças, salvar, ver o que foi
  // alterado e reverter; no topo do BOOST sempre diz se a sua está idêntica à da pessoa escolhida. Ficam fora a carteira REAL
  // (ligar a REAL é de cada um) e as opções que valem para o servidor todo. Revertendo, voltam os valores de antes da cópia.
  const BMC = { users: null, peer: null, r: null, t: 0, sel: null, view: null, cand: null };
  const bmcLabel = (k) => (k.startsWith("pump_bmr_") ? "REAL · " : "") + cfgLabel(k);
  const bmcVal = (k, v) => cxVal({ k, unit: cfgUnit(k) }, v);
  const bmcUndo = () => { try { return JSON.parse(localStorage.getItem("pf_bmc_undo") || "null"); } catch (e) { return null; } };
  async function bmcUsers() {
    if (!BMC.users) { try { BMC.users = ((await BB.api("/api/pump/config/share-targets?cmp=1", { quiet: true })) || {}).users || []; } catch (e) { BMC.users = []; } }
    return BMC.users;
  }
  function bmcPick(users) {
    let p = ""; try { p = localStorage.getItem("pf_bmcp") || ""; } catch (e) { /* */ }
    return users.some((u) => u.user_id === p) ? p : cxaPick(users);
  }
  async function bmcFetch(uid) {
    const r = await BB.api("/api/pump/config/peer", { body: { user: uid, tela: "boost", reais: 1, escopo: "boost" }, quiet: true }).catch(() => null);
    if (!r || r.error) return r || { error: "não consegui comparar agora" };
    const V = r.valores || {};
    r.keys = Object.keys(V); r.dif = r.keys.filter((k) => !abcSame(cfgNow(k), V[k]));
    return r;
  }
  // 0.32.464 (pedido do dono): se a pessoa comparada desligou o BOOST (ou só a REAL) e o seu está ligado, o aviso diz isso
  // e pergunta se quer desligar o seu. Nada desliga sozinho; "Manter ligado" guarda a resposta até a situação mudar.
  // A REAL dela só compra com as três ligadas: entrar sozinho, "Também na REAL" e a Execução real.
  function bmcPeer(r) {
    const sim = !!(r.valores || {}).pump_bm_on, R = r.reais || {};
    return { sim, real: sim && !!R.pump_bm_real && !!R.pump_real_enabled, semExec: !R.pump_real_enabled };
  }
  function bmcOffKind(r) {
    if (!r || r.error || !r.reais) return "";
    const p = bmcPeer(r), c = cfg() || {};
    return !p.sim && c.pump_bm_on ? "all" : !p.real && c.pump_bm_real ? "real" : "";
  }
  function bmcOffBox(r) {
    const k = bmcOffKind(r);
    let kept = ""; try { kept = localStorage.getItem("pf_bmc_keepon") || ""; if (!k && kept && r && !r.error) localStorage.removeItem("pf_bmc_keepon"); } catch (e) { /* */ }
    if (!k || kept === r.user_id + "|" + k) return "";
    const c = cfg() || {}, p = bmcPeer(r), nm = "<b>" + esc(r.nome) + "</b>";
    const msg = k === "all" ? "⛔ " + nm + " está com o BOOST <b>desligado</b>. O seu está ligado (" + (c.pump_bm_real ? "FICTÍCIA e REAL" : "FICTÍCIA") + "). <b>Quer desligar o seu também?</b>"
      : "⛔ " + nm + " está com a REAL do BOOST <b>desligada</b>" + (p.sim && p.semExec ? " (Execução real desligada)" : "") + ". A sua está ligada. <b>Quer desligar a sua REAL também?</b>";
    return '<div class="cmpbar bmcmp-off" role="alert"><span>' + msg + '<small>Posições já abertas continuam e saem pelas regras de saída.</small></span>' +
      '<button type="button" class="btn sm primary" data-bmc="peeroff">' + (k === "all" ? "Desligar o meu BOOST" : "Desligar a minha REAL") + "</button>" +
      '<button type="button" class="btn sm" data-bmc="peerkeep">' + (k === "all" ? "Manter ligado" : "Manter ligada") + "</button></div>";
  }
  // 0.32.513 (pedido do dono, 28/11: "uma pequena informação lá em cima de quanta % está usando, para não estourar o limite"):
  // só CoinGecko e o Helius mais perto do limite; rota leve, no máximo 1 leitura por minuto
  const APIL = { t: 0, r: null };
  // 0.32.532 (pedido do dono, 28/11: "aqui em cima no BOOST eu só quero a informação de porcentagem de uso"): o subtítulo do BOOST
  // mostra só o uso das APIs (Helius e CoinGecko, com a barrinha da tela do admin); o texto técnico de antes fica no "i" (title).
  // Se a PumpPortal cair (nenhuma migração chega), o aviso aparece na frente, porque aí o BOOST para.
  async function bmApiLim() {
    const el = $("bmSub"); if (!el) return;
    const old = $("bmApiLim"); if (old) old.hidden = true;
    if (!ME || ME.role !== "admin" || ME.view_by) return;
    if (Date.now() - APIL.t > 60000) { APIL.t = Date.now(); APIL.r = await BB.api("/api/admin/api-usage/limite", { quiet: true }).catch(() => null); }
    const L = (APIL.r && APIL.r.apis) || [];
    const bar = (p) => p == null ? '<span class="muted">sem limite</span>' : '<span class="apibar ' + (p >= 80 ? "down" : p >= 50 ? "warn" : "up") + '"><span class="trk"><i style="width:' + Math.min(100, Math.max(2, +p)) + '%"></i></span><b>' + f(p, 0) + "%</b></span>";
    const one = (x) => '<span class="bmapi"><b>' + esc(x.api) + '</b><span class="muted">mês</span>' + bar(x.pct_mes == null ? null : +x.pct_mes) +
      (x.pct_projecao != null && +x.pct_projecao > +x.pct_mes ? '<small class="muted">fecha em ' + f(+x.pct_projecao, 0) + "%</small>" : "") + '<span class="muted">por minuto</span>' + bar(x.pct_min == null ? null : +x.pct_min) + "</span>";
    const warn = el.dataset.warn ? '<span class="bmwarn">⛔ ' + esc(el.dataset.warn) + "</span>" : "";
    const html = warn + (L.length ? '<span class="bmapis">' + L.map(one).join("") + "</span>" : '<span class="muted">carregando o uso das APIs…</span>');
    if (el.dataset.h !== html || !el.querySelector(".bmapis,.bmwarn,.muted")) { el.dataset.h = html; el.innerHTML = html; }   // o erro da rota troca o texto
  }
  async function bmcPeerOff() {
    const r = BMC.r, k = bmcOffKind(r); if (!k) return;
    const c = cfg() || {}, body = k === "all" ? { pump_bm_on: false } : {};
    if (c.pump_bm_real) body.pump_bm_real = false;
    const res = await BB.api("/api/pump/settings", { body: { ...body, _why: (k === "all" ? "desligou o BOOST" : "desligou a REAL do BOOST") + " como " + r.nome } });
    if (res.error) { toast(res.error); return; }
    toast(k === "all" ? "Seu BOOST foi desligado." : "Sua REAL do BOOST foi desligada.");
    await poll(true); if (VIEW === "boost") loadBm(); bmcBar(true);
  }
  async function bmcBar(force) {
    const box = $("bmCmp"); if (!box) return;
    bmApiLim();
    if (!ME || ME.role !== "admin" || ME.view_by) { box.hidden = true; return; }
    box.hidden = false;
    if (force || !BMC.r || Date.now() - BMC.t > 60000) {
      try { const users = await bmcUsers(), pick = BMC.peer || bmcPick(users);
        if (pick) { BMC.peer = pick; BMC.r = await bmcFetch(pick); BMC.t = Date.now(); }
      } catch (e) { BMC.r = { error: "não consegui comparar agora" }; BMC.t = Date.now(); }
    }
    const r = BMC.r, u = bmcUndo();
    if (r && !r.error) r.dif = r.keys.filter((k) => !abcSame(cfgNow(k), (r.valores || {})[k]));   // sua config pode ter mudado na tela
    const undo = u && u.vals && Object.keys(u.vals).length ? "<small>Última cópia: de " + esc(u.de || "?") + " em " + dt(u.t) + " · " + Object.keys(u.vals).length + ' opções · <a href="#boost" data-bmc="changed">ver o que mudou</a> · <a href="#boost" data-bmc="undo">reverter</a></small>' : "";
    const off = bmcOffBox(r);
    const stp = r && !r.error && (r.valores || {}).pump_bm_step_on !== undefined ? " · mudar o valor: " + esc(r.nome) + " " + (r.valores.pump_bm_step_on ? "ligado" : "desligado") + ", você " + ((cfg() || {}).pump_bm_step_on ? "ligado" : "desligado") : "";
    const peerNow = (r && !r.error && r.reais ? " · " + esc(r.nome) + " agora: BOOST " + (bmcPeer(r).sim ? "ligado" : "desligado") + " · REAL " + (bmcPeer(r).real ? "ligada" : "desligada") : "") + stp;
    const val = bmcValLine(r);
    bmStepDraw();
    // 0.32.481 (pedido do dono, 27/11): as diferenças não aparecem mais sozinhas a cada login. Fica só o botão Comparar; o aviso
    // aparece quando a configuração da OUTRA pessoa mudou desde a última vez que você olhou/descartou (guardado na conta, no
    // servidor, vale em qualquer navegador e celular). Descartar = some até ela mudar de novo; nada da sua config muda.
    const cmpBtn = '<button type="button" class="btn sm primary" data-bmc="open">Comparar configurações</button>';
    if (!r || r.error || !r.aviso) {
      const why = !r ? "Nenhum outro usuário para comparar." : r.error ? esc(r.error) : "";
      box.innerHTML = '<div class="cmpbar bmcmp-bar quiet"><span class="muted small">' + (why || "Comparar a sua configuração do BOOST com a de outro usuário (e copiar, se quiser).") + " " + undo + "</span>" + cmpBtn + "</div>" + val;
      return;
    }
    box.innerHTML = '<div class="cmpbar bmcmp-bar notif" role="status"><span><span class="dif">🔔 <b>' + esc(r.nome) + "</b> alterou a configuração do BOOST</span>" +
      (r.visto_t ? ' <span class="muted small">desde que você olhou (' + dt(r.visto_t * 1000) + ")</span>" : "") + cmpMudou(r.mudou, bmcLabel, bmcVal) +
      '<small class="muted">Agora: ' + (r.dif.length ? r.dif.length + " diferença" + (r.dif.length > 1 ? "s" : "") + " com a sua" : "igual à sua") + peerNow + ". " + undo + "</small></span>" +
      '<button type="button" class="btn sm primary" data-bmc="see">Ver e comparar</button>' +
      '<button type="button" class="btn sm" data-bmc="skip" title="Some até ' + esc(r.nome) + ' mudar de novo. Não muda nada na sua configuração.">Descartar</button></div>' + val + off;
  }
  // 0.32.512 (dono, 28/11: "troquei o valor da minha entrada e lá em cima não avisou; ele entra com 0,10"): o valor por entrada é
  // seu (não é copiado nem conta como diferença), mas a linha mostra o seu e o da outra pessoa, na FICTÍCIA e na REAL. Com "REAL
  // usa regras próprias" ligado a REAL entra com o valor da aba Regras da REAL, não com o da fictícia (caso FlipFlop/BNB).
  function bmcValLine(r) {
    if (!r || r.error || !r.pessoais) return "";
    const c = cfg() || {}, P = r.pessoais, V = r.valores || {}, n = (x) => (+x || 0);
    const meuR = c.pump_bmr_on ? c.pump_bmr_sol : c.pump_bm_sol, deleR = V.pump_bmr_on ? P.pump_bmr_sol : P.pump_bm_sol;
    const f = (x) => n(x).toLocaleString("pt-BR", { maximumFractionDigits: 4 }) + " SOL";
    const dS = n(c.pump_bm_sol) !== n(P.pump_bm_sol), dR = !!c.pump_bm_real && n(meuR) !== n(deleR);
    const real = c.pump_bm_real ? " · REAL: você <b>" + f(meuR) + "</b>" + (c.pump_bmr_on ? " (aba Regras da REAL)" : "") + ", " + esc(r.nome) + " " + f(deleR) : "";
    const aviso = c.pump_bm_real && c.pump_bmr_on && n(c.pump_bmr_sol) !== n(c.pump_bm_sol)
      ? "<small>Atenção: a sua REAL usa regras próprias e entra com " + f(c.pump_bmr_sol) + ", não com o valor da FICTÍCIA (" + f(c.pump_bm_sol) + "). Stop e saídas da REAL também vêm da aba Regras da REAL.</small>" : "";
    return '<div class="cmpbar bmcmp-val' + (dS || dR ? " dif" : " quiet") + '" role="status"><span>' + (dS || dR ? "⚠️ <b>Valor por entrada diferente (você × " + esc(r.nome) + ")</b> · " : "Valor por entrada igual (você × " + esc(r.nome) + ") · ") +
      "FICTÍCIA: você <b>" + f(c.pump_bm_sol) + "</b>, " + esc(r.nome) + " " + f(P.pump_bm_sol) + real +
      '<small class="muted">O valor é seu: não é copiado. Mude em Regras do BOOST → Valor por entrada.</small>' + aviso + "</span></div>";
  }
  // 0.32.481: lista curta do que a outra pessoa mudou (de → para), para os avisos de comparação
  function cmpMudou(m, lab, val) {
    if (!m || !m.length) return "";
    const nm = (k) => (k.startsWith("_real:") ? "REAL: " + lab(k.slice(6)) : lab(k)), vv = (k, v) => (val ? val(k.replace(/^_real:/, ""), v) : esc(v === true ? "ligada" : v === false ? "desligada" : v == null ? "–" : String(v)));
    return '<span class="cmpmud">' + m.slice(0, 4).map((x) => "<span><b>" + esc(nm(x.k)) + "</b>: " + vv(x.k, x.de) + " → " + vv(x.k, x.para) + "</span>").join("") + (m.length > 4 ? "<span>e mais " + (m.length - 4) + "</span>" : "") + "</span>";
  }
  async function cmpVisto(escopo, body) {
    const r = await BB.api("/api/pump/config/visto", { body: Object.assign({ escopo }, body), quiet: true }).catch(() => null);
    if (!r || r.error) toast((r && r.error) || "Não consegui descartar agora.");
    return !!(r && r.ok);
  }
  function bmcTable(keys, a, b, ha, hb) {
    return '<div class="tbl-wrap"><table class="daytbl nocard cxm"><thead><tr><th>Opção</th><th>' + ha + "</th><th>" + hb + "</th></tr></thead><tbody>" +
      keys.map((k) => "<tr><td>" + esc(bmcLabel(k)) + "</td><td>" + bmcVal(k, a(k)) + '</td><td class="cxm-new">' + bmcVal(k, b(k)) + "</td></tr>").join("") + "</tbody></table></div>";
  }
  async function bmcOpen(uid) {
    const users = await bmcUsers();
    BMC.sel = uid || BMC.sel || BMC.peer || bmcPick(users); BMC.view = "pick"; BMC.cand = null;
    $("cfgDiffT").textContent = "Copiar tela BOOST";
    $("cfgDiffS").textContent = "escolha de quem copiar · nada muda até você clicar em Salvar";
    const list = users.length ? '<div class="bmc-users">' + users.map((u) => '<button type="button" class="bmc-user' + (u.user_id === BMC.sel ? " on" : "") + '" data-bmcu="' + esc(u.user_id) + '"><b>' + esc(u.nome || u.email || "usuário") + "</b><small>" + esc(u.email || "") + (u.admin ? " · admin" : "") + "</small></button>").join("") + "</div>" : '<p class="muted">Nenhum outro usuário.</p>';
    $("cfgDiffB").innerHTML = list + '<div id="bmcR" class="small">' + (BMC.sel ? "comparando…" : "") + "</div>";
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
    if (!BMC.sel) return;
    const sel = BMC.sel, r = await bmcFetch(sel);
    if (BMC.view !== "pick" || BMC.sel !== sel || !$("bmcR")) return;
    BMC.cand = r;
    if (r.error) { $("bmcR").innerHTML = '<span class="down">' + esc(r.error) + "</span>"; return; }
    const V = r.valores || {}, nm = esc(r.nome);
    $("bmcR").innerHTML = !r.dif.length ? '<div class="abcmp-ok">✓ Sua configuração do BOOST já é idêntica à de <b>' + nm + "</b> (" + r.keys.length + " opções).</div>"
      : '<div class="decbox">À esquerda o que <b>você</b> usa hoje; à direita o de <b>' + nm + "</b>. Salvando, " + r.dif.length + " opç" + (r.dif.length > 1 ? "ões mudam" : "ão muda") + " e o resto fica igual. Dá para reverter depois (no topo do BOOST e em Carteiras → Histórico de config). Não copia: ligar a REAL do BOOST e as opções que valem para o servidor todo.</div>" +
        bmcTable(r.dif, cfgNow, (k) => V[k], "O seu (agora)", "O de " + nm) +
        '<p class="cxm-act"><button class="btn primary" data-bmc="save">Salvar: copiar a tela BOOST de ' + nm + '</button> <button class="btn" data-bmc="skipm" title="Mantém a sua configuração como está, sem copiar nada">Descartar · manter a minha</button> <button class="btn" data-bmc="cancel">Cancelar</button></p>';
  }
  async function bmcSave() {
    const r = BMC.cand; if (!r || r.error || !r.dif.length) return;
    const V = r.valores || {}, vals = {}, antes = {};
    r.dif.forEach((k) => { vals[k] = V[k]; antes[k] = cfgNow(k); });
    if ($("bmcR")) $("bmcR").innerHTML = "salvando…";
    const res = await BB.api("/api/pump/settings", { body: { ...vals, _why: "copiou a tela BOOST de " + r.nome } });
    if (res.error) { toast(res.error); return; }
    const errs = Object.keys(res.errors || {});
    errs.forEach((k) => { delete vals[k]; delete antes[k]; });
    const u = { t: Date.now(), de: r.nome, de_id: r.user_id, vals: antes, para: vals };
    try { localStorage.setItem("pf_bmc_undo", JSON.stringify(u)); localStorage.setItem("pf_bmcp", r.user_id); } catch (e) { /* */ }
    BMC.peer = r.user_id;
    await poll(true);
    cmpVisto("boost", { user: r.user_id, tela: "boost", reais: 1 });     // 0.32.481: copiou = já viu como está a dela
    bmcChanged(u, errs);
    bmcBar(true);
  }
  function bmcChanged(u, errs) {
    u = u || bmcUndo(); if (!u || !u.vals) return;
    BMC.view = "changed";
    const keys = Object.keys(u.vals), para = u.para || {};
    $("cfgDiffT").textContent = "O que foi alterado";
    $("cfgDiffS").textContent = keys.length + " opç" + (keys.length > 1 ? "ões copiadas" : "ão copiada") + " de " + (u.de || "?") + " em " + dt(u.t);
    $("cfgDiffB").innerHTML = (errs && errs.length ? '<p class="down small">Não aplicadas (valor fora do limite): ' + errs.map((k) => esc(bmcLabel(k))).join(", ") + "</p>" : "") +
      (keys.length ? bmcTable(keys, (k) => u.vals[k], (k) => (k in para ? para[k] : cfgNow(k)), "Antes", "Agora") : '<p class="muted">Nada mudou.</p>') +
      '<p class="cxm-act">' + (keys.length ? '<button class="btn" data-bmc="undo">Reverter · voltar como estava</button> ' : "") + '<button class="btn primary" data-bmc="cancel">Ok</button></p>';
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  function bmcAskUndo() {
    const u = bmcUndo(); if (!u || !u.vals) return;
    BMC.view = "undo";
    const keys = Object.keys(u.vals);
    $("cfgDiffT").textContent = "Reverter a cópia da tela BOOST";
    $("cfgDiffS").textContent = keys.length + " opç" + (keys.length > 1 ? "ões voltam" : "ão volta") + " ao valor de antes da cópia de " + dt(u.t);
    $("cfgDiffB").innerHTML = bmcTable(keys, cfgNow, (k) => u.vals[k], "Agora", "Volta para") +
      '<p class="cxm-act"><button class="btn primary" data-bmc="undogo">Reverter</button> <button class="btn" data-bmc="cancel">Cancelar</button></p>';
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  async function bmcUndoGo() {
    const u = bmcUndo(); if (!u || !u.vals) return;
    const res = await BB.api("/api/pump/settings", { body: { ...u.vals, _why: "reverteu a cópia da tela BOOST de " + (u.de || "outra conta") } });
    if (res.error) { toast(res.error); return; }
    try { localStorage.removeItem("pf_bmc_undo"); } catch (e) { /* */ }
    $("cfgDiff").hidden = true; BMC.view = null; toast("Revertido: " + Object.keys(u.vals).length + " opções voltaram.");
    await poll(true); bmcBar(true);
  }
  document.addEventListener("click", async (e) => {
    const u = e.target.closest && e.target.closest("[data-bmcu]");
    if (u) { e.preventDefault(); bmcOpen(u.dataset.bmcu); return; }
    const t = e.target.closest && e.target.closest("[data-bmc]"); if (!t) return;
    e.preventDefault();
    const a = t.dataset.bmc;
    if (a === "open") bmcOpen();
    else if (a === "see") bmcOpen(BMC.peer);
    else if (a === "save") bmcSave();
    else if (a === "changed") bmcChanged();
    else if (a === "undo") bmcAskUndo();
    else if (a === "undogo") bmcUndoGo();
    else if (a === "cancel") { $("cfgDiff").hidden = true; BMC.view = null; bmcBar(true); }
    else if (a === "skip" || a === "skipm") {
      const r = a === "skipm" ? BMC.cand : BMC.r;
      $("cfgDiff").hidden = true; BMC.view = null;
      if (r && !r.error && await cmpVisto("boost", { user: r.user_id, tela: "boost", reais: 1 })) {
        toast("Descartado. Só volta a avisar quando " + r.nome + " mudar a configuração do BOOST de novo.");
        if (BMC.r && BMC.r.user_id === r.user_id) BMC.r.aviso = false;
      }
      bmcBar();
    }
    else if (a === "peeroff") bmcPeerOff();
    else if (a === "peerkeep") { const k = bmcOffKind(BMC.r); if (k) { try { localStorage.setItem("pf_bmc_keepon", BMC.r.user_id + "|" + k); } catch (er) { /* */ } } bmcBar(); }
  });
  // 0.32.441 (pedido do dono): ao ligar "Também na REAL" do BOOST, a confirmação mostra com quanto a pessoa comparada (o
  // Bruxo) entra na REAL e deixa escolher: o mesmo valor ou outro. O valor vai para a opção que manda na REAL da sua conta:
  // "Valor por entrada (REAL)" com "REAL usa regras próprias" ligado; senão o "Valor por entrada" (que também é o da FICTÍCIA).
  const bmRealSol = (v) => (v.pump_bmr_on ? v.pump_bmr_sol : v.pump_bm_sol);
  // 0.32.521 (pedido do dono, 28/11: "botão modo pânico, abre um pequeno modal: a partir das 16:55 os trades reduzem 70%, com
  // opção de escolher o horário"): o servidor aplica na entrada do BOOST (FICTÍCIA e REAL); aqui só mostra e grava as opções.
  const pnHM = (m) => String(Math.floor((+m || 0) / 60) % 24).padStart(2, "0") + ":" + String((+m || 0) % 60).padStart(2, "0");
  const toMin = (v) => { const x = /^(\d{1,2}):(\d{2})$/.exec(String(v || "")); return x ? (+x[1] % 24) * 60 + (+x[2] % 60) : null; };
  function bmPanicDraw() {
    const b = $("bmPanicBtn"), st = $("bmPanicSt"); if (!b || !st) return;
    const c = cfg() || {}, on = !!c.pump_bm_panic_on;
    const t = on ? "−" + (+c.pump_bm_panic_pct || 70) + "% das " + pnHM(c.pump_bm_panic_ini ?? 1075) + " às " + pnHM(c.pump_bm_panic_fim ?? 480) : "desligado";
    if (st.textContent !== t) st.textContent = t;
    b.classList.toggle("on", on);
  }
  function bmPanicOpen() {
    const c = cfg() || {}, pct = +c.pump_bm_panic_pct || 70, on = !!c.pump_bm_panic_on;
    BMC.view = "panic";
    $("cfgDiffT").textContent = "🚨 Modo pânico";
    $("cfgDiffS").textContent = "BOOST · entra com menos no horário escolhido (horário de Berlim)";
    $("cfgDiffB").innerHTML = '<div class="decbox">No horário escolhido, <b>cada entrada do BOOST</b> (FICTÍCIA e REAL) vai com a porcentagem abaixo <b>a menos</b> que o valor por entrada, para evitar perdas grandes. Posições abertas não mudam.</div>' +
      '<div class="bmrow"><span>Modo pânico</span><span class="seg" id="bmpOn"><button type="button" data-bmpon="1"' + (on ? ' class="on"' : "") + '>Ligado</button><button type="button" data-bmpon="0"' + (on ? "" : ' class="on"') + ">Desligado</button></span></div>" +
      '<div class="bmrow"><label for="bmpIni">A partir de</label><input class="in" id="bmpIni" type="time" value="' + pnHM(c.pump_bm_panic_ini ?? 1075) + '"></div>' +
      '<div class="bmrow"><label for="bmpFim">Até</label><input class="in" id="bmpFim" type="time" value="' + pnHM(c.pump_bm_panic_fim ?? 480) + '"></div>' +
      '<div class="bmrow"><span>Reduzir a entrada em</span><span class="bmstbtns" id="bmpPct">' + [50, 60, 70, 80, 90].map((x) => '<button type="button" class="btn sm' + (x === pct ? " primary" : "") + '" data-bmpp="' + x + '">−' + x + "%</button>").join("") + "</span></div>" +
      '<p class="small muted" id="bmpEx"></p>' +
      '<p class="cxm-act"><button class="btn primary" data-bmpsave="1">Salvar</button> <button class="btn" data-bmc="cancel">Cancelar</button></p>';
    BMC.panic = { on, pct };
    bmPanicEx();
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  function bmPanicEx() {
    const c = cfg() || {}, P = BMC.panic || {}, base = +(c.pump_bmr_on && c.pump_bm_real ? c.pump_bmr_sol : c.pump_bm_sol) || 0, ex = $("bmpEx"); if (!ex) return;
    ex.innerHTML = "Exemplo: entrada de " + s4(+c.pump_bm_sol || 0) + " SOL vira <b>" + s4((+c.pump_bm_sol || 0) * (1 - P.pct / 100)) + " SOL</b>" +
      (c.pump_bmr_on && c.pump_bm_real ? " na FICTÍCIA e " + s4(base) + " → <b>" + s4(base * (1 - P.pct / 100)) + " SOL</b> na REAL" : "") + ". Se o fim for antes do início, passa da meia-noite.";
  }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("#bmPanicBtn")) { bmPanicOpen(); return; }
    const o = e.target.closest("[data-bmpon]"); if (o && BMC.panic) { BMC.panic.on = o.dataset.bmpon === "1"; document.querySelectorAll("#bmpOn button").forEach((x) => x.classList.toggle("on", x === o)); return; }
    const p = e.target.closest("[data-bmpp]"); if (p && BMC.panic) { BMC.panic.pct = +p.dataset.bmpp; document.querySelectorAll("#bmpPct button").forEach((x) => x.classList.toggle("primary", x === p)); bmPanicEx(); return; }
    if (!e.target.closest("[data-bmpsave]") || !BMC.panic) return;
    const ini = toMin(($("bmpIni") || {}).value), fim = toMin(($("bmpFim") || {}).value);
    if (ini == null || fim == null) { toast("Escolha o horário de início e de fim."); return; }
    $("cfgDiff").hidden = true; BMC.view = null;
    await setCfg({ pump_bm_panic_on: BMC.panic.on, pump_bm_panic_ini: ini, pump_bm_panic_fim: fim, pump_bm_panic_pct: BMC.panic.pct, _why: "modo pânico do BOOST" });
    bmPanicDraw();
  });
  async function bmRealAsk(btn) {
    const c = cfg() || {}, mine = c.pump_bmr_on ? "pump_bmr_sol" : "pump_bm_sol", now = +c[mine] || 0.05;
    let r = BMC.r;
    if (!r || r.error) { try { await bmcBar(true); } catch (e) { /* */ } r = BMC.r; }
    const V = (r && !r.error && r.valores) || null, his = V ? +bmRealSol(V) : null, nm = V ? esc(r.nome) : "";
    BMC.view = "real";
    $("cfgDiffT").textContent = "Ligar o BOOST na REAL";
    $("cfgDiffS").textContent = "dinheiro de verdade · só funciona com a Execução real ligada";
    // 0.32.530 (pedido do dono, 28/11: "liga no BOOST mas não liga na REAL, está confuso"): a janela diz se a carteira REAL está
    // ligada; se não estiver, avisa e leva até o botão dela (que pisca), e depois mostra o que compra na REAL.
    const RR = (D && D.real) || {}, semReal = !RR.wallet_configured ? "a carteira REAL não está configurada" : !RR.enabled ? "a carteira REAL está desligada" : "";
    const realBox = semReal ? '<div class="realoff"><b>⛔ Atenção: ' + semReal + ".</b> Ligando só o BOOST, <b>nada compra na REAL</b> até você ligar a carteira REAL.<br>" +
      '<button type="button" class="btn primary" data-goreal="1">Ir ligar a carteira REAL →</button></div>' : '<div class="realok">✅ A carteira REAL está <b>ligada</b>: com "Também na REAL" o BOOST compra nela.</div>';
    $("cfgDiffB").innerHTML = realBox + '<div class="decbox">' + esc(btn.dataset.confirm || "Cada entrada do BOOST também compra na carteira REAL (dinheiro de verdade).") + "</div>" +
      (V ? '<p class="bmrq"><b>' + nm + "</b> está entrando com <b>" + s4(his) + " SOL</b> por entrada na REAL" + ((r.reais || {}).pump_bm_real ? "" : ' <span class="muted">(com a REAL do BOOST desligada)</span>') + ". Você hoje: <b>" + s4(now) + " SOL</b>.</p>" : '<p class="muted">Não consegui ler o valor de outro usuário agora.</p>') +
      '<div class="bmrq-opts">' +
      (V ? '<label><input type="radio" name="bmrq" value="same" checked> Copiar o mesmo de ' + nm + " (" + s4(his) + " SOL)</label>" : "") +
      '<label><input type="radio" name="bmrq" value="other"' + (V ? "" : " checked") + '> Valor diferente: <input class="in" id="bmrqV" type="number" min="0.001" max="5" step="0.01" value="' + now + '" aria-label="Valor por entrada na REAL"> SOL</label></div>' +
      (c[mine.replace("sol", "step_on")] ? '<p class="small"><b>"Mudar o valor" está ligado:</b> ' + esc(bmStepText(c, mine.replace("sol", ""))) + ".</p>" : "") +
      (mine === "pump_bm_sol" ? '<p class="small muted">Com "REAL usa regras próprias" desligado, este valor também vale para a FICTÍCIA do BOOST.</p>' : "") +
      '<p class="cxm-act"><button class="btn primary" data-bmrq="go">Ligar a REAL</button> <button class="btn" data-bmc="cancel">Cancelar</button></p>';
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
    if (LA) $("cfgDiffB").innerHTML = laNomes($("cfgDiffB").innerHTML);
    BMC.realHis = his; BMC.realKey = mine;
  }
  let REAL_GUIDE = false;
  function realFlash() {
    const b = $("realB"); if (!b) return;
    b.scrollIntoView({ block: "center" });
    b.classList.add("flashme");
    let tip = $("realTip"); if (!tip) { tip = document.createElement("div"); tip.id = "realTip"; tip.className = "realtip"; b.parentElement.after(tip); }
    tip.innerHTML = "👉 <b>Ligue aqui a carteira REAL.</b> Sem ela, nenhuma tela compra com dinheiro de verdade (nem o BOOST).";
    tip.hidden = false;
  }
  function realGuideDone() {
    if (!REAL_GUIDE) return; REAL_GUIDE = false;
    const b = $("realB"), tip = $("realTip"); if (b) b.classList.remove("flashme");
    const c = cfg() || {};
    if (tip) { tip.innerHTML = "✅ <b>Carteira REAL ligada.</b> BOOST também na REAL: <b>" + (c.pump_bm_real ? "ligado" : "desligado") + "</b>" + (c.pump_bm_on ? "" : " (o BOOST está com \"Entrar sozinho\" desligado)") + ". Abaixo, o que cada tela compra na REAL agora."; tip.classList.add("ok"); }
    const box = $("rwAmt"); if (box) { box.scrollIntoView({ block: "center" }); box.classList.add("flashok"); setTimeout(() => box.classList.remove("flashok"), 4000); }
  }
  document.addEventListener("click", (e) => {
    if (!e.target.closest("[data-goreal]")) return;
    e.preventDefault(); $("cfgDiff").hidden = true; BMC.view = null; REAL_GUIDE = true;
    WALT = "real"; try { localStorage.setItem("pf_walt", WALT); } catch (er) { /* */ }
    if (location.hash !== "#carteiras") location.hash = "#carteiras"; else walTab(WALT);
    setTimeout(realFlash, 500);
  });
  async function bmRealGo() {
    const pick = (document.querySelector('input[name="bmrq"]:checked') || {}).value;
    const v = pick === "same" ? BMC.realHis : parseFloat(($("bmrqV") || {}).value);
    if (!(v >= 0.001 && v <= 5)) { toast("Valor entre 0.001 e 5 SOL."); return; }
    $("cfgDiff").hidden = true; BMC.view = null;
    await setCfg({ pump_bm_real: true, [BMC.realKey]: v });
    if (VIEW === "boost") { loadBm(); bmcBar(true); }
  }
  document.addEventListener("click", (e) => {
    const g = e.target.closest && e.target.closest('[data-bmrq="go"]');
    if (g) { e.preventDefault(); bmRealGo(); return; }
    const b = e.target.closest && e.target.closest('[data-toggle="pump_bm_real"]');
    if (!b || b.disabled || (cfg() || {}).pump_bm_real) return;           // desligar segue o caminho normal
    e.preventDefault(); e.stopImmediatePropagation();
    bmRealAsk(b);
  }, true);
  async function loadBm() {
    bmRealInit(); bmRealShow(BMRS); bmOrgSync();
    bmcBar();
    clearTimeout(BM_T); BM_T = setTimeout(() => { if (VIEW === "boost") loadBm(); }, 5000);
    if (document.hidden) return;
    const r = await BB.api("/api/pump/boost-migracao", { quiet: true }); if (r.error) { $("bmSub").textContent = r.error; return; }
    BM = r; renderBm(); loadBmPer();
  }
  // 0.32.454 (pedido do dono): saldo da carteira em SOL e dólar e a evolução dela dentro do BOOST (FICTÍCIA ou REAL do topo).
  // Na REAL a linha é o resultado acumulado dos trades REAL fechados (a carteira de verdade não tem "saldo inicial" guardado).
  let BMWR = 7; try { BMWR = +localStorage.getItem("pf_bmwr") || 7; } catch (e) { /* */ }
  document.addEventListener("click", (e) => { const b = e.target.closest && e.target.closest("[data-bmwr]"); if (!b) return; BMWR = +b.dataset.bmwr; try { localStorage.setItem("pf_bmwr", BMWR); } catch (er) { /* */ } renderBmWal(); });
  let BMCV = null;
  function bmTip(ev) {
    const el = $("bmCurve"), c = BMCV, sv = el && el.querySelector("svg"); if (!c || !sv) return;
    const r = sv.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left;
    if (cx < 0 || cx > r.width) { bmTipOff(); return; }
    const k = r.width / c.Wd, t = c.t0 + Math.max(0, Math.min(1, (cx / k - c.P) / (c.Wd - c.P - 8))) * (c.t1 - c.t0);
    let i = 0; for (let j = 0; j < c.S.length; j++) { if (c.S[j][0] <= t) i = j; else break; }
    const v = c.S[i][1], p = (D && D.sol_usd) || 0, x = c.X(t) * k, y = c.Y(v) * (r.height / c.Hh);
    const L = $("bmCl"), Dt = $("bmCd"), T = $("bmCt"); if (!L) return;
    L.hidden = Dt.hidden = T.hidden = false;
    L.style.left = x + "px"; L.style.height = r.height + "px"; Dt.style.left = x + "px"; Dt.style.top = y + "px";
    T.innerHTML = "<b>" + new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" }) + "</b>" +
      "<span>" + (c.est ? "Saldo estimado" : "Saldo") + " <b>" + s4(v) + " SOL</b></span>" + (p ? "<span>Em dólar <b>" + usd(v * p, 2) + "</b></span>" : "") +
      "<span>Desde o início do período " + sg(v - c.base, " SOL") + "</span>" + (p ? '<span class="muted">dólar pelo preço do SOL de agora</span>' : "");
    T.style.left = Math.min(Math.max(0, x + 12), r.width - T.offsetWidth - 4) + "px";
  }
  function bmTipOff() { ["bmCl", "bmCd", "bmCt"].forEach((id) => { if ($(id)) $(id).hidden = true; }); }
  document.addEventListener("mousemove", (e) => { if (e.target.closest && e.target.closest("#bmCurve")) bmTip(e); else if (BMCV && $("bmCt") && !$("bmCt").hidden) bmTipOff(); });
  document.addEventListener("touchstart", (e) => { if (e.target.closest && e.target.closest("#bmCurve")) bmTip(e); }, { passive: true });
  function renderBmWal() {
    if (!$("bmWalK") || !D) return;
    const rm = realMode(), Wt = (rm ? D.real_wallet : D.wallet) || {}, p = D.sol_usd || 0, R = (BM && BM.resumo) || {};
    const bal = rm ? (W && W.sol != null ? +W.sol : null) : Wt.equity_sol;
    $("bmWalT").textContent = "Carteira " + (rm ? "REAL" : "FICTÍCIA");
    $("bmWalS").textContent = rm ? "saldo na blockchain · a linha é o saldo estimado: o de agora menos o resultado dos trades REAL fechados depois (depósitos e saques não entram) · passe o mouse para ver cada momento" : "saldo fictício · a linha é o saldo depois de cada trade fechado (todas as telas) · passe o mouse para ver cada momento";
    // 0.32.460 (pedido do dono): endereço da carteira REAL com botão nas cores da Solana, abre no Solscan
    const addr = rm ? (W && W.address) || (D.real && D.real.address) : null, ab = $("bmWalA");
    if (ab) { ab.hidden = !addr; if (addr) { ab.href = "https://solscan.io/account/" + encodeURIComponent(addr); ab.title = addr + " · abrir no Solscan"; ab.innerHTML = '<i></i>SOL <b>' + esc(addr.slice(0, 4) + "…" + addr.slice(-4)) + "</b> ↗"; } }
    document.querySelectorAll("#bmWalR [data-bmwr]").forEach((b) => b.classList.toggle("on", +b.dataset.bmwr === BMWR));
    const bm = rm ? R.pnl_sol_real : R.pnl_sol;
    kpis("bmWalK", [["Saldo da carteira", bal == null ? "–" : s4(bal) + "<small> SOL</small>", bal != null && p ? "≈ " + usd(bal * p, 2) : rm && !(W && W.configured) ? "carteira não configurada" : "", "wallet"],
      ["Resultado da carteira", sg(Wt.pnl_sol || 0, "") + ' <small class="usdv">' + solUsd(Wt.pnl_sol || 0) + "</small>", (Wt.count || 0) + " trades fechados · todas as telas", "pnl"],
      ["Resultado do BOOST", sg(bm || 0, "") + ' <small class="usdv">' + solUsd(bm || 0) + "</small>", "só os trades do BOOST", "pnl"]]);
    bmPerNow();
    const el = $("bmCurve"), pts = ((rm ? D.real_curve : D.curve) || []).map((x) => [new Date(x[0]).getTime(), +x[1]]);
    const t1 = Date.now(), t0 = t1 - BMWR * 86400000, start = rm ? 0 : +Wt.start_sol || 0;
    const before = pts.filter((x) => x[0] < t0); let base = before.length ? before[before.length - 1][1] : start;
    let S = [[t0, base]].concat(pts.filter((x) => x[0] >= t0)); S.push([t1, S[S.length - 1][1]]);
    // 0.32.455 (pedido do dono): na REAL a linha vira o SALDO estimado em cada momento = saldo de agora menos o resultado dos trades
    // fechados depois (depósitos e saques fora do robô não entram na conta)
    const est = rm && bal != null;
    if (est) { const sh = bal - S[S.length - 1][1]; S = S.map((x) => [x[0], x[1] + sh]); base += sh; }
    if (S.length <= 2) { el.innerHTML = '<p class="muted small">Nenhum trade fechado no período.</p>'; el.dataset.sig = ""; BMCV = null; return; }
    const sig = [rm, BMWR, S.length, S[S.length - 2][0], S[S.length - 1][1], el.clientWidth].join("|");   // redesenhar a cada 5 s apagava a dica do mouse
    if (el.dataset.sig === sig) return; el.dataset.sig = sig;
    const Wd = el.clientWidth || 600, Hh = 180, P = 52, ys = S.map((x) => x[1]);
    let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 0.01) { lo -= 0.005; hi += 0.005; } const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const X = (t) => P + (t - t0) / (t1 - t0) * (Wd - P - 8), Y = (v) => 8 + (hi - v) / (hi - lo) * (Hh - 30);
    let d = ""; S.forEach((x, i) => { d += i ? " H" + X(x[0]).toFixed(1) + " V" + Y(x[1]).toFixed(1) : "M" + X(x[0]).toFixed(1) + " " + Y(x[1]).toFixed(1); });
    const fim = S[S.length - 1][1], col = fim >= base ? "#22c55e" : "#ef4444";
    const grid = [0, 1, 2].map((i) => { const v = lo + (hi - lo) * i / 2; return '<line x1="' + P + '" x2="' + Wd + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#1e1e22"/><text x="2" y="' + (Y(v) + 4) + '" font-size="10.5" fill="#5d5d66" font-family="JetBrains Mono,monospace">' + v.toFixed(3) + "</text>"; }).join("");
    const lab = (t) => { const z = new Date(t); return BMWR <= 1 ? z.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : z.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); };
    el.innerHTML = '<svg viewBox="0 0 ' + Wd + " " + Hh + '" preserveAspectRatio="none" role="img" aria-label="Evolução da carteira">' + grid +
      '<line x1="' + P + '" x2="' + Wd + '" y1="' + Y(base) + '" y2="' + Y(base) + '" stroke="#5d5d66" stroke-dasharray="3 4" opacity=".6"/>' +
      '<path d="' + d + " V" + (Hh - 22) + " H" + X(t0) + 'Z" fill="' + col + '" opacity=".12"/><path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2"/>' +
      '<text x="' + P + '" y="' + (Hh - 4) + '" font-size="10.5" fill="#5d5d66">' + lab(t0) + '</text><text x="' + (Wd - 44) + '" y="' + (Hh - 4) + '" font-size="10.5" fill="#5d5d66">' + lab(t1) + "</text></svg>" + '<i class="cline" id="bmCl" hidden></i><i class="cdot" id="bmCd" hidden></i><div class="ctip" id="bmCt" hidden></div>' +
      '';
    BMCV = { S, X, Y, t0, t1, Wd, Hh, P, base, est };
    el.innerHTML += '<div class="bmcres"><span>Início do período <b>' + s4(base) + " SOL</b></span><span>Agora <b>" + s4(fim) + " SOL</b></span><span>Diferença <b>" + sg(fim - base, " SOL") + "</b> " + solUsd(fim - base) + "</span></div>";
  }
  // 0.32.444 (pedido do dono): ganhos do BOOST em 24, 12, 6 e 1 h, como na Visão geral (trades fechados, FICTÍCIA ou REAL do topo)
  const BMP = { r: {}, t: {} };
  async function loadBmPer() {
    const rm = realMode();
    if (!BMP.r[rm] || Date.now() - (BMP.t[rm] || 0) > 30000) {
      let r = null; try { r = await BB.api("/api/pump/result-tabs?real=" + (rm ? 1 : 0), { quiet: true }); } catch (e) { /* */ }
      if (r && !r.error) { BMP.r[rm] = (r.abas || []).find((a) => a.aba === "BOOST da migração") || {}; BMP.t[rm] = Date.now(); }
    }
    const A = BMP.r[rm]; if (!A || realMode() !== rm) return;
    kpis("bmPer", [24, 12, 6, 1].map((h) => { const q = (A.periodos || []).find((x) => x.horas === h) || {};
      return ["BOOST " + h + " h (" + (rm ? "REAL" : "FICTÍCIA") + ")", sg(q.saldo_sol || 0, "") + ' <small class="usdv">' + solUsd(q.saldo_sol || 0) + "</small>",
        q.trades ? pc(q.investido_sol ? q.saldo_sol / q.investido_sol * 100 : null) + " sobre o investido · " + q.trades + " fechados · " + (q.ganhos || 0) + " ganharam" : "sem trades fechados", "pnl"]; }));
  }
  // 0.32.459 (pedido do dono): períodos diários do BOOST (01, 02, 03…). Fecham à meia-noite (Berlim) e ficam no histórico; saem dos
  // trades fechados da conta (/api/pump/boost-periodos), então nada se perde ao reiniciar. Botão abre a janela com cada período.
  const BMPH = { r: {}, t: {}, busy: false };
  let BM_TRS = [];
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-bmtd]"); if (b && BM_TRS[+b.dataset.bmtd]) { e.preventDefault(); openTradeDet(BM_TRS[+b.dataset.bmtd]); } });
  async function bmPerData(force) {
    const rm = realMode();
    if (!force && BMPH.r[rm] && Date.now() - (BMPH.t[rm] || 0) < 30000) return BMPH.r[rm];
    let r = null; try { r = await BB.api("/api/pump/boost-periodos?real=" + (rm ? 1 : 0), { quiet: true }); } catch (e) { /* */ }
    if (r && !r.error) { BMPH.r[rm] = r; BMPH.t[rm] = Date.now(); }
    return BMPH.r[rm] || null;
  }
  async function bmPerNow() {
    if (!$("bmPerNow") || BMPH.busy) return; BMPH.busy = true;
    try {
      const rm = realMode(), r = await bmPerData(false); if (!r || rm !== realMode()) return;
      const p = (r.periodos || [])[0];
      $("bmPerNow").innerHTML = p ? "Período <b>" + p.rotulo + "</b> em andamento · " + (p.trades ? sg(p.saldo_sol, " SOL") + " · " + p.trades + " trades" : "sem trades ainda") + " · fecha à meia-noite (Berlim)" : "Período 01 começa no primeiro trade fechado do BOOST.";
    } finally { BMPH.busy = false; }
  }
  // 0.32.469 (pedido do dono): horário do período, dica no gráfico (SOL e dólar) e as moedas ao passar em Acertos / Erros
  let PER_PLOT = [];
  const perHm = (t) => new Date(t * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Berlin" });
  function perHoras(p) {
    const S = p.serie || [];
    return (p.fechado ? "das " + perHm(p.ini) + " às " + perHm(p.fim - 60) : "das " + perHm(p.ini) + " até agora (" + perHm(Date.now() / 1000) + ")") +
      (S.length ? " · " + (S.length > 1 ? "trades fechados das " + perHm(S[0][0]) + " às " + perHm(S[S.length - 1][0]) : "1 trade, fechado às " + perHm(S[0][0])) : "");
  }
  function perCoins(p, win) {
    const L = (p.serie || []).filter((x) => (win ? x[2] > 0 : x[2] <= 0)).sort((a, b) => (win ? b[2] - a[2] : a[2] - b[2]));
    if (!L.length) return "";
    return '<div class="perpop" role="tooltip"><small>' + (win ? "Moedas com ganho" : "Moedas com perda") + "</small><ul>" +
      L.map((x) => "<li><span><b>" + esc(x[3] || "–") + "</b><i>" + perHm(x[0]) + "</i></span><span><em>" + sg(x[2], " SOL") + " " + pc(x[4]) + "</em><i>" + solUsd(x[2]) + "</i></span></li>").join("") + "</ul></div>";
  }
  function perTip(ev) {
    const el = ev.target.closest && ev.target.closest("[data-perplot]");
    document.querySelectorAll("[data-perplot]").forEach((o) => { if (o !== el) o.querySelectorAll(".cline,.cdot,.ctip").forEach((n) => { n.hidden = true; }); });
    const c = el && PER_PLOT[+el.dataset.perplot], sv = c && el.querySelector("svg"); if (!sv) return;
    const r = sv.getBoundingClientRect(), cx = (ev.touches ? ev.touches[0].clientX : ev.clientX) - r.left, kx = r.width / c.w, ky = r.height / c.h;
    let i = 0, best = Infinity;
    c.S.forEach((x, j) => { const d = Math.abs(c.X(x[0]) * kx - cx); if (d < best) { best = d; i = j; } });
    const x = c.S[i], px = c.X(x[0]) * kx, py = c.Y(x[1]) * ky, p = (D && D.sol_usd) || 0;
    const L = el.querySelector(".cline"), Dt = el.querySelector(".cdot"), T = el.querySelector(".ctip");
    L.hidden = Dt.hidden = T.hidden = false;
    L.style.left = px + "px"; L.style.height = r.height + "px"; Dt.style.left = px + "px"; Dt.style.top = py + "px";
    const row = (l, v) => "<span>" + l + " <b>" + v + "</b></span>", dol = (v) => (p ? " · " + solUsd(v) : "");
    T.innerHTML = "<b>" + (i ? esc(x[3] || "–") + " · " + perHm(x[0]) : "Início do período") + "</b>" +
      (i ? row("Este trade", sg(x[2], " SOL") + dol(x[2])) : "") +
      row("Acumulado", sg(x[1], " SOL") + dol(x[1])) +
      (c.ini == null ? "" : row("Carteira", s4(c.ini + x[1]) + " SOL" + (p ? " · " + usd((c.ini + x[1]) * p, 2) : ""))) +
      (p ? '<span class="muted">dólar pelo preço do SOL de agora</span>' : "");
    T.style.left = Math.max(0, Math.min(px - T.offsetWidth / 2, r.width - T.offsetWidth)) + "px";
  }
  document.addEventListener("mousemove", perTip);
  document.addEventListener("touchstart", perTip, { passive: true });
  function perSpark(serie, w, h, ini) {
    if (!serie || serie.length < 1) return '<p class="muted small">Sem trades neste período.</p>';
    const S = [[serie[0][0] - 1, 0]].concat(serie), xs = S.map((x) => x[0]), ys = S.map((x) => x[1]);
    const t0 = Math.min(...xs), t1 = Math.max(...xs) || t0 + 1; let lo = Math.min(0, ...ys), hi = Math.max(0, ...ys); if (hi - lo < 1e-6) { hi += 0.01; lo -= 0.01; }
    const X = (t) => 4 + (t - t0) / ((t1 - t0) || 1) * (w - 8), Y = (v) => 4 + (hi - v) / (hi - lo) * (h - 8);
    let d = ""; S.forEach((x, i) => { d += (i ? " L" : "M") + X(x[0]).toFixed(1) + " " + Y(x[1]).toFixed(1); });
    const col = ys[ys.length - 1] >= 0 ? "#22c55e" : "#ef4444";
    const n = PER_PLOT.push({ S, X, Y, w, h, ini }) - 1;
    return '<div class="perplot" data-perplot="' + n + '"><svg class="perspark" viewBox="0 0 ' + w + " " + h + '" preserveAspectRatio="none" role="img" aria-label="Resultado acumulado do período"><line x1="4" x2="' + (w - 4) + '" y1="' + Y(0).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '" stroke="#5d5d66" stroke-dasharray="3 4" opacity=".6"/>' +
      '<path d="' + d + " L" + X(t1).toFixed(1) + " " + Y(0).toFixed(1) + " L" + X(t0).toFixed(1) + " " + Y(0).toFixed(1) + 'Z" fill="' + col + '" opacity=".14"/><path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="2" vector-effect="non-scaling-stroke"/></svg><i class="cline" hidden></i><i class="cdot" hidden></i><div class="ctip" hidden></div></div>';
  }
  // 0.32.477 (pedido do dono, 27/11): em que horas o BOOST ganha e perde (melhor, médio, pior, só perda, ficar de fora), em cada
  // período e no geral. A conta é do servidor (boostperiodos.horarios); aqui só mostra.
  const perH = (h) => String(h % 24).padStart(2, "0") + "h";
  const perFx = (a, b) => "das " + perH(a) + " às " + perH(b === undefined ? a + 1 : b);
  function perHorarios(H, geral) {
    if (!H) return "";
    const nt = (x) => x.trades + (x.trades > 1 ? " trades" : " trade") + " · " + x.ganhos + (x.ganhos === 1 ? " ganhou" : " ganharam") + (geral ? " · " + x.dias + (x.dias > 1 ? " dias" : " dia") : "");
    const box = (l, x, vazio) => '<div class="perk"><small>' + l + "</small><b>" + (x ? perFx(x.hora) : "–") + "</b><span>" +
      (x ? sg(x.saldo_sol, " SOL") + (solUsd(x.saldo_sol) ? " · " + solUsd(x.saldo_sol) : "") + "<br>" + nt(x) : vazio) + "</span></div>";
    const chips = (t, L, c, vazio) => '<div class="perhl"><small>' + t + "</small>" + (L.length ? '<ul class="perchips">' + L.map((x) => '<li class="' + c + '"><b>' + perH(x.hora) + "–" + perH(x.hora + 1) + "</b><span>" + sg(x.saldo_sol, " SOL") + (solUsd(x.saldo_sol) ? " · " + solUsd(x.saldo_sol) : "") + "</span>" +
      "<i>" + x.ganhos + " de " + x.trades + (x.trades > 1 ? " ganharam" : " ganhou") + (geral ? " · " + x.dias + (x.dias > 1 ? " dias" : " dia") : "") + "</i></li>").join("") + "</ul>" : '<p class="muted small">' + vazio + "</p>") + "</div>";
    const fora = (H.evitar || []).map((x) => perFx(x[0], x[1]));
    const resumo = fora.length
      ? '<div class="peravoid"><small>' + (geral ? "Resumo: horas para NÃO participar" : "Neste período, ficar de fora") + "</small><b>" + fora.join(" · ") + "</b><span>Esses horários somaram " + sg(H.evitar_sol, " SOL") + " (" + solUsd(H.evitar_sol) + ") em " + H.evitar_trades + (H.evitar_trades > 1 ? " trades" : " trade") +
        ". Sem eles o resultado seria " + sg(H.sem_evitar_sol, " SOL") + " (" + solUsd(H.sem_evitar_sol) + ") em vez de " + sg(H.total_sol, " SOL") + ". Também ficariam de fora " + H.evitar_ganhos + (H.evitar_ganhos === 1 ? " trade que ganhou" : " trades que ganharam") + ".</span></div>"
      : '<div class="peravoid ok"><small>' + (geral ? "Resumo: horas para NÃO participar" : "Neste período, ficar de fora") + "</small><b>Nenhum horário</b><span>" + (geral && H.regra ? "Nenhuma hora no prejuízo tem ainda a base mínima (" + H.regra.trades + " trades em " + H.regra.dias + " dias, perdendo em 2 de cada 3)." : "Nenhuma hora fechou no prejuízo.") + "</span></div>";
    // 0.32.478 (pedido do dono, 27/11): o quadro aberto deixava a janela grande e poluída. Agora fica fechado numa linha
    // (melhor, pior, ficar de fora) com a faixa das 24 horas, e a seta abre o detalhe.
    const pill = (c, t) => '<span class="perpill ' + c + '">' + t + "</span>";
    const topo = (H.melhor ? pill("up", "melhor " + perH(H.melhor.hora) + "–" + perH(H.melhor.hora + 1)) : "") +
      (H.pior && (!H.melhor || H.pior.hora !== H.melhor.hora) ? pill(H.pior.saldo_sol < 0 ? "down" : "neutral", "pior " + perH(H.pior.hora) + "–" + perH(H.pior.hora + 1)) : "") +
      (fora.length ? pill("down", "ficar de fora: " + fora.length + (fora.length > 1 ? " faixas" : " faixa")) : "");
    return '<details class="perhr"><summary><span class="perhrt"><b>' + (geral ? "Horários no geral (todos os períodos)" : "Horários deste período") + "</b>" + topo +
      '<span class="sp"></span><i class="perarw" aria-hidden="true"></i></span>' + perFaixa(H.horas || [], geral) + "</summary>" +
      '<div class="perhr3">' + box("Melhor horário", H.melhor, "") + box("Horário médio", H.medio, "precisa de 3 horas com trade") + box("Pior horário", H.pior, "só uma hora com trade") + "</div>" +
      '<p class="muted small">Média por hora com trade: ' + sg(H.media_hora_sol, " SOL") + ". O horário médio é o do meio, do melhor para o pior.</p>" +
      chips("Horas que mais dão lucro", H.lucro || [], "up", "Nenhuma hora no lucro.") +
      chips(geral ? "Horas que deram prejuízo em todos os dias (2 ou mais)" : "Horas só com perda (nenhum ganho)", H.sempre_perda || [], "down", geral ? "Nenhuma hora perdeu em todos os dias." : "Nenhuma hora ficou só com perda.") +
      resumo + (geral && (H.observar || []).length ? chips("No prejuízo, mas ainda com poucos dados ou sem repetir (só observar)", H.observar, "warn", "") : "") +
      '<details class="perdet"><summary>Ver hora por hora</summary><ul>' + (H.horas || []).map((x) => "<li><span>" + perFx(x.hora) + ' <small class="muted">' + nt(x) + "</small></span><span>" + sg(x.saldo_sol, "") + " <small>" + solUsd(x.saldo_sol) + "</small></span></li>").join("") + "</ul></details>" +
      (geral ? '<p class="muted small">Horário de Berlim, pela hora em que a compra entrou. É o que já aconteceu: não garante o que vai acontecer, e tirar horários olhando o passado sempre parece melhor do que será. Só mostra: o BOOST continua comprando em qualquer hora.</p>' : "") + "</details>";
  }
  // 0.32.478: faixa das 24 horas (verde ganhou, vermelho perdeu, cinza sem trade); a cor fica mais forte quanto maior o valor
  // perto da maior hora do quadro. Classes em vez de style="" porque a CSP do painel não deixa estilo inline.
  function perFaixa(horas, geral) {
    const M = {}; let mx = 0;
    horas.forEach((x) => { M[x.hora % 24] = x; mx = Math.max(mx, Math.abs(x.saldo_sol || 0)); });
    let h = '<span class="perfx" role="img" aria-label="Resultado por hora do dia">';
    for (let i = 0; i < 24; i++) {
      const x = M[i], v = x ? x.saldo_sol || 0 : 0, n = x && mx ? Math.min(4, Math.max(1, Math.ceil(Math.abs(v) / mx * 4))) : 0;
      const t = perH(i) + "–" + perH(i + 1) + (x ? " · " + (v > 0 ? "+" : "") + s4(v) + " SOL · " + x.ganhos + " de " + x.trades + (x.trades > 1 ? " ganharam" : " ganhou") + (geral ? " · " + x.dias + (x.dias > 1 ? " dias" : " dia") : "") : " · sem trade");
      h += '<i class="' + (x ? (v >= 0 ? "u" : "d") + n : "z") + '" title="' + t + '"></i>';
    }
    return h + '</span><span class="perfxh" aria-hidden="true"><i>00h</i><i>06h</i><i>12h</i><i>18h</i><i>24h</i></span>';
  }
  // 0.32.526 (pedido do dono, 28/11: "investido 20 dólares e foi ganho 2 ou 3, e diz ganho x% do valor investido no dia"):
  // uma frase em dólar (e SOL) logo abaixo do título do período. Investido = soma das entradas do dia (o mesmo SOL pode voltar a entrar).
  // 0.32.530 (pedido do dono, 28/11): em "Ver os N trades", hora da compra → hora da venda (as transações), quanto segurou e o investido
  function perTimes(t) {
    const hm = (x) => new Date(x * 1000).toLocaleTimeString("pt-BR", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit" });
    if (!t.closed) return "";
    const seg = t.opened ? Math.max(0, t.closed - t.opened) : null;
    return '<small class="pertm">' + (t.opened ? "comprou " + hm(t.opened) + " → " : "") + "vendeu " + hm(t.closed) + (seg != null ? " · " + hms(seg) : "") + (t.sol_in ? " · " + s4(t.sol_in) + " SOL" : "") + "</small>";
  }
  // 0.32.536 (pedido do dono, 29/11: "eu não investi $350, aposto 0,10, ganho e reaposto os mesmos 0,10"): o % principal é sobre
  // a CARTEIRA do começo do dia; as entradas, o valor médio e o máximo em jogo ao mesmo tempo dizem o que foi apostado de verdade.
  // A soma das entradas vira "girou" (o mesmo SOL entra várias vezes).
  function perInvLine(p, preco, ini) {
    const inv = +p.investido_sol || 0, r = +p.saldo_sol || 0; if (!p.trades) return "";
    const d = (v) => (preco ? usd(Math.abs(v) * preco, 2) : s4(Math.abs(v)) + " SOL"), up = r >= 0, cl = up ? "up" : "down", sgn = up ? "+" : "−";
    const pctW = ini > 0 ? r / ini * 100 : null, med = inv / p.trades, jogo = +p.em_jogo_max_sol || 0;
    return '<div class="perinv ' + (up ? "pos" : "neg") + '"><p>' + (p.fechado ? "Neste dia" : "Hoje") + " você " + (up ? "ganhou" : "perdeu") + ' <b class="' + cl + '">' + d(r) + "</b> <small>(" + sg(r, " SOL") + ")</small>" +
      (pctW != null ? ' = <b class="' + cl + '">' + sgn + f(Math.abs(pctW), 1) + "% da carteira</b> <small>(começou o dia com " + s4(ini) + " SOL)</small>" : "") + ".</p>" +
      '<p class="perinv2"><b>' + p.trades + "</b> entrada" + (p.trades > 1 ? "s" : "") + " de cerca de <b>" + s4(med) + " SOL</b>" +
      (jogo ? " · no máximo <b>" + s4(jogo) + " SOL em jogo ao mesmo tempo</b>" : "") + ' · <span class="muted">o dinheiro girou ' + s4(inv) + " SOL no dia (o mesmo SOL entra várias vezes)</span></p></div>";
  }
  function perCard(p, anchor) {
    const velho = !!p.antes_do_recomeco, delta = p.saldo_carteira_sol == null ? p.saldo_sol || 0 : p.saldo_carteira_sol;     // 0.32.465
    const ini = anchor == null || velho ? null : anchor + (p.antes_sol || 0), fim = ini == null ? null : ini + delta, cp = ini ? (fim - ini) / ini * 100 : null;
    const preco = (D && D.sol_usd) || 0, bal = (v) => s4(v) + " SOL" + (preco ? '<small class="perusd muted">≈ ' + usd(v * preco, 2) + "</small>" : "");
    const res = (v) => '<small class="perusd">' + solUsd(v) + "</small>";                                 // 0.32.465 (pedido do dono): dólar
    const dia = new Date(p.ini * 1000).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
    const kp = (l, v, s, pop) => '<div class="perk' + (pop ? ' hov" tabindex="0' : "") + '"><small>' + l + "</small><b>" + v + "</b>" + (s ? "<span>" + s + "</span>" : "") + (pop || "") + "</div>";
    // 0.32.478 (pedido do dono): faixa de cor na lateral (verde lucro, vermelho prejuízo) e o número em destaque, para um período
    // não se misturar com o outro.
    const lado = !p.trades ? "zero" : (p.saldo_sol || 0) >= 0 ? "pos" : "neg";
    return '<section class="percard ' + lado + (p.fechado ? "" : " now") + '"><header><span class="pernum">' + p.rotulo + '</span><h3>Período ' + p.rotulo + '</h3><span class="muted">' + dia + '</span><span class="muted small perhoras">' + perHoras(p) + "</span>" +
      (p.fechado ? '<span class="tag neutral">ENCERRADO</span>' : '<span class="tag win">EM ANDAMENTO</span>') + '<span class="sp"></span><b class="perres">' + (p.trades ? sg(p.saldo_sol, " SOL") + res(p.saldo_sol) : '<span class="muted">sem trades</span>') + "</b></header>" + perInvLine(p, preco, ini) +
      '<div class="perg">' +
      kp("Carteira no início", ini == null ? "–" : bal(ini), velho ? "antes do recomeço da carteira" : ini == null ? "carteira REAL: saldo do começo não é guardado" : p.recomecou_em ? "recomeçada em " + esc(dt(p.recomecou_em)) : "") +
      kp("Carteira no fim", fim == null ? "–" : bal(fim), cp == null ? "" : pc(cp) + " no período") +
      kp("Resultado do BOOST", p.trades ? sg(p.saldo_sol, "") + " SOL" + res(p.saldo_sol) : "–", (ini > 0 && p.trades ? pc((p.saldo_sol || 0) / ini * 100) + " da carteira" : "") + (p.investido_sol ? '<small class="perusd muted">girou ' + s4(p.investido_sol) + " SOL no dia</small>" : "")) +
      kp("Trades", String(p.trades), (p.acerto == null ? "" : p.acerto + "% de acerto") + (p.trades && p.investido_sol ? '<small class="perusd muted">entradas de ~' + s4(p.investido_sol / p.trades) + " SOL" + (p.em_jogo_max_sol ? " · máx. " + s4(p.em_jogo_max_sol) + " SOL em jogo" : "") + "</small>" : "")) +
      kp("Acertos", '<span class="up">' + p.ganhos + "</span>", p.ganhos ? "soma dos ganhos <b class=\"up\">+" + f(p.pct_ganhos_soma, 1) + "%</b> · " + sg(p.ganhos_sol, " SOL") + res(p.ganhos_sol) : "", p.ganhos ? perCoins(p, true) : "") +
      kp("Erros", '<span class="down">' + p.perdas + "</span>", p.perdas ? "soma das perdas <b class=\"down\">" + f(p.pct_perdas_soma, 1) + "%</b> · " + sg(p.perdas_sol, " SOL") + res(p.perdas_sol) : "", p.perdas ? perCoins(p, false) : "") +
      kp("Melhor trade", p.melhor ? esc(p.melhor.symbol || "") : "–", p.melhor ? sg(p.melhor.sol, " SOL") + " (" + pc(p.melhor.pct) + ")" + res(p.melhor.sol) : "") +
      kp("Pior trade", p.pior ? esc(p.pior.symbol || "") : "–", p.pior ? sg(p.pior.sol, " SOL") + " (" + pc(p.pior.pct) + ")" + res(p.pior.sol) : "") + "</div>" +
      '<div class="perchart"><small class="muted">resultado acumulado do período, trade a trade</small>' + perSpark(p.serie, 420, 70, ini) + "</div>" + perHorarios(p.horarios, false) +
      (p.lista && p.lista.length ? '<details class="perdet"><summary>Ver os ' + p.lista.length + " trades</summary><ul>" + p.lista.slice().reverse().map((t) => "<li><span>" + pfM(t.mint || "", t.symbol) + perTimes(t) + "</span><span>" + sg(t.pnl_sol, "") + " <small>" + pc(t.pnl_pct) + "</small> <small>" + solUsd(t.pnl_sol) + "</small></span></li>").join("") + "</ul></details>" : "") + "</section>";
  }
  // 0.32.516 (pedido do dono, 28/11: "quanto falta, em %, SOL e dólar, para voltar ao que eu tinha no período 3, no 2…"):
  // compara o saldo de agora com o saldo do começo de cada período. % = quanto a carteira de agora ainda precisa subir.
  function perIni(p, anchor) { return anchor == null || p.antes_do_recomeco ? null : anchor + (p.antes_sol || 0); }
  function perFalta(alvo, agora) {
    if (alvo == null || agora == null || !(agora > 0)) return null;
    const d = alvo - agora;
    return { d, pct: d / agora * 100 };
  }
  function perRecup(L, anchor) {
    const ord = L.slice().sort((a, b) => a.ini - b.ini), last = ord[ord.length - 1];
    if (!last) return "";
    const li = perIni(last, anchor), agora = li == null ? null : li + (last.saldo_carteira_sol == null ? last.saldo_sol || 0 : last.saldo_carteira_sol);
    if (agora == null) return "";
    const preco = (D && D.sol_usd) || 0;
    const rows = ord.map((p) => {
      const ini = perIni(p, anchor), fx = perFalta(ini, agora); if (!fx) return "";
      const dia = new Date(p.ini * 1000).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", timeZone: "Europe/Berlin" });
      const falta = fx.d > 1e-9;
      return '<li class="' + (falta ? "falta" : "ok") + '"><span class="perrc-n"><b>Período ' + esc(p.rotulo) + "</b> <small class=\"muted\">" + dia + " · começou com " + s4(ini) + " SOL</small></span>" +
        (falta ? '<span class="perrc-v">faltam <b>' + s4(fx.d) + " SOL</b>" + (preco ? " ≈ " + usd(fx.d * preco, 2) : "") + ' · <b class="down">+' + f(fx.pct, 1) + "%</b> na carteira</span>"
          : '<span class="perrc-v up">✔ já passou: ' + sg(-fx.d, " SOL") + (preco ? " ≈ " + usd(-fx.d * preco, 2) : "") + "</span>") + "</li>";
    }).join("");
    const pico = ord.reduce((m, p) => { const v = perIni(p, anchor); return v != null && (m == null || v > m) ? v : m; }, null), fp = perFalta(pico, agora);
    // 0.32.526 (pedido do dono, 28/11): vira sanfona e vem fechada; o resumo mostra quanto falta para o maior saldo
    const resumo = fp && fp.d > 1e-9 ? '<span class="down small">faltam ' + s4(fp.d) + " SOL (+" + f(fp.pct, 1) + "%) para o maior saldo</span>" : '<span class="up small">no maior saldo</span>';
    return '<details class="percard perrc"><summary><h3>Para voltar ao saldo de cada período</h3>' + resumo + '<span class="sp"></span><span class="muted small">carteira agora: <b>' + s4(agora) + " SOL</b>" + (preco ? " ≈ " + usd(agora * preco, 2) : "") + "</span></summary>" +
      (fp && fp.d > 1e-9 ? '<p class="perrc-top">Para voltar ao <b>maior saldo</b> (' + s4(pico) + " SOL) faltam <b>" + s4(fp.d) + " SOL</b>" + (preco ? " ≈ " + usd(fp.d * preco, 2) : "") + ': a carteira precisa subir <b class="down">+' + f(fp.pct, 1) + "%</b>.</p>"
        : '<p class="perrc-top up">A carteira está no maior saldo desde o período 01.</p>') +
      "<ul>" + rows + '</ul><small class="muted">% = quanto a carteira de agora precisa subir para ficar igual ao saldo do começo daquele período. Dólar pela cotação do SOL de agora.</small></details>';
  }
  async function openBmPer() {
    const rm = realMode();
    ovShow("Histórico dos períodos do BOOST · " + (rm ? "REAL" : "FICTÍCIA"), "carregando…", "");
    const r = await bmPerData(true);
    if (!r) { $("jtMS").textContent = "Não consegui carregar os períodos."; return; }
    const bal = rm ? (typeof W !== "undefined" && W && W.sol != null ? +W.sol : null) : null, Wt = (rm ? D.real_wallet : D.wallet) || {};
    const anchor = rm ? (bal == null ? null : bal - (r.total_sol || 0)) : (+Wt.start_sol || 0);
    $("jtMS").textContent = "Cada período é um dia e fecha à meia-noite (horário de Berlim). O 01 começa no primeiro trade do BOOST. Resultado líquido, já com taxas. O dólar é pela cotação do SOL de agora.";
    const L = r.periodos || [];
    PER_PLOT = [];
    const tot = L.reduce((a, p) => a + (p.saldo_sol || 0), 0), g = L.reduce((a, p) => a + (p.ganhos || 0), 0), e = L.reduce((a, p) => a + (p.perdas || 0), 0);
    const gs = L.reduce((a, p) => a + (p.ganhos_sol || 0), 0), es = L.reduce((a, p) => a + (p.perdas_sol || 0), 0);   // 0.32.490: em dólar também
    $("jtMB").innerHTML = L.length ? '<div class="perhead"><div><small>Períodos</small><b>' + L.length + '</b></div><div><small>Resultado de todos</small><b>' + sg(tot, " SOL") + '<small class="perusd">' + solUsd(tot) + '</small></b></div><div><small>Acertos</small><b class="up">' + g + '</b><small class="perusd">' + sg(gs, " SOL") + (solUsd(gs) ? " · " + solUsd(gs) : "") + '</small></div><div><small>Erros</small><b class="down">' + e + '</b><small class="perusd">' + sg(es, " SOL") + (solUsd(es) ? " · " + solUsd(es) : "") + "</small></div></div>" + perRecup(L, anchor) + (r.horarios ? '<section class="percard pergeral">' + perHorarios(r.horarios, true) + "</section>" : "") + L.map((p) => perCard(p, anchor)).join("")
      : '<p class="muted">Ainda não há trade fechado do BOOST nesta carteira. O período 01 começa no primeiro.</p>';
  }
  document.addEventListener("click", (e) => { if (e.target.closest("#bmPerBtn")) openBmPer(); });
  // 0.32.537 (pedido do dono, 29/11: "guardar o histórico de entradas e saídas para comparar com a REAL e ver os tempos", num botão
  // que abre uma janela para a tela não crescer): junta, por moeda, o trade da FICTÍCIA e o da REAL do BOOST (os dois já guardados)
  let BMFX = { per: "hoje", open: null };
  const fxT = (x) => (x ? Date.parse(x) / 1000 : null);
  const fxHM = (t) => (t ? new Date(t * 1000).toLocaleTimeString("pt-BR", { timeZone: "Europe/Berlin", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–");
  function bmFxPairs() {
    const T = ((BM && BM.trades) || []).filter((t) => t.opened_at && t.closed_at);
    const now = Date.now() / 1000, hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const inPer = (t) => BMFX.per === "hoje" ? new Date(fxT(t.closed_at) * 1000).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" }) === hoje
      : now - fxT(t.closed_at) <= (BMFX.per === "24h" ? 86400 : 7 * 86400);
    const S = T.filter((t) => !t.real && inPer(t)), R = T.filter((t) => t.real && inPer(t)), usados = new Set(), pares = [], soS = [];
    S.forEach((s) => {
      const r = R.find((x) => !usados.has(x) && x.mint === s.mint && Math.abs(fxT(x.opened_at) - fxT(s.opened_at)) < 900);
      if (r) { usados.add(r); pares.push({ s, r }); } else soS.push(s);
    });
    return { pares: pares.sort((a, b) => fxT(b.s.opened_at) - fxT(a.s.opened_at)), soS, soR: R.filter((x) => !usados.has(x)) };
  }
  function bmFxWhy(mint) {
    const it = ((BM && BM.itens) || []).find((x) => x.mint === mint), u = it && it.sua_real;
    return u && u.motivo ? u.motivo : "sem motivo guardado";
  }
  // 0.32.538 (pedido do dono, 29/11: "explicação minuciosa: quanto tempo para montar, enviar, a Solana rodar, o lag do servidor;
  // memória, pico, se mudar de servidor ou aumentar memória/processamento ajudaria; as etapas do começo ao fim"): as etapas da
  // compra REAL com os tempos que ela já guarda (`lat`, `buy_tries`) e dicas tiradas desses números. Trades antes da 0.32.538 não
  // têm a parte "enviar × rede" nem a foto do servidor.
  // 0.32.540 (pedido do dono, 29/11: "se eu pagar tanto a mais de SOL, quanto melhora; em cada transação uma simulação"): para
  // esta compra, o que custaria e o que poderia mudar com mais taxa de prioridade ou o envio rápido. São ESTIMATIVAS: a Solana não
  // garante o bloco; o melhor caso é entrar no bloco seguinte (~0,4 s) + a conferência do servidor (~0,25 s). O ganho em preço
  // usa o ritmo desta moeda (quanto a REAL pagou a mais pelos segundos de atraso). Nada aqui muda configuração.
  function fxSim(x, L, atraso) {
    const c = cfg() || {}, usdp = (D && D.sol_usd) || 0, prio = +c.pump_priority_sol || 0, inv = +x.r.sol_in || 0;
    const rede = L.rede_ms != null ? +L.rede_ms : L.confirmar_ms != null ? +L.confirmar_ms - (+L.enviar_ms || 0) : null;
    if (rede == null || !inv) return "";
    const pp = x.s.price_in && x.r.price_in ? (x.r.price_in / x.s.price_in - 1) * 100 : null;   // % que a REAL pagou a mais
    const ritmo = pp != null && atraso > 0 ? pp / atraso : null;                              // % de preço por segundo nesta moeda
    const MELHOR = 650, fmt = (v) => f(v / 1000, 2) + " s · " + Math.round(v).toLocaleString("pt-BR") + " ms", sol = (v) => s4(v) + " SOL" + (usdp ? " ($" + f(v * usdp, 2) + ")" : "");
    const CH = { "Como foi": ["–", ""], "Prioridade 0,0005 SOL": ["média", "warn"], "Prioridade 0,001 SOL": ["maior", "up"], "Envio rápido (Jito/Helius Sender)": ["a maior", "up"] };
    const opt = (nome, taxa, gorj, nota) => {
      const extra = Math.max(0, taxa - prio) + gorj, ida = (taxa + gorj) * 2;                // compra + venda
      const novo = taxa > prio || gorj ? Math.min(rede, MELHOR) : rede;   // só o MELHOR caso; quanto melhora de verdade, o tempo medido depois dirá
      const ganhoS = Math.max(0, (rede - novo) / 1000), ganhoPct = ritmo != null ? ritmo * ganhoS : null, ganhoSol = ganhoPct != null ? inv * ganhoPct / 100 : null;
      const vale = ganhoSol != null && extra > 0 ? (ganhoSol > extra * 2 ? "up" : "down") : "";
      return "<tr><td>" + nome + (nota ? "<small>" + nota + "</small>" : "") + "</td><td class=\"mono\">" + (taxa ? s4(taxa) : "–") + (gorj ? " + gorjeta " + s4(gorj) : "") + "</td>" +
        '<td class="mono">' + (extra ? "+" + sol(extra * 2) + "<small>por trade (compra + venda)</small>" : '<span class="muted">o de hoje</span>') + "</td>" +
        '<td class="mono">' + fmt(novo) + (novo < rede ? "<small>" + (nome === "Como foi" ? "" : "mesmo piso nas 3 opções · ") + "até " + fmt(rede - novo) + " mais rápido</small>" : "<small>medido</small>") + "</td>" +
        '<td class="' + ((CH[nome] || [])[1] || "") + '">' + ((CH[nome] || ["–"])[0]) + "</td>" +
        '<td class="mono ' + vale + '">' + (ganhoSol != null && novo < rede ? "≈ " + s4(ganhoSol) + " SOL<small>" + f(ganhoPct, 1) + "% de preço · máximo, igual nas 3 · " + (vale === "up" ? "compensaria" : "não compensaria") + "</small>" +
          // 0.32.556 (dono, 29/11: "explicar melhor o 22,9%: o seu lucro REAL seria X em vez de Y"): o resultado desta compra REAL
          // refeito com a economia no preço menos a taxa a mais (compra + venda)
          (x.r.pnl_sol != null ? "<small>seu resultado REAL seria <b class=\"" + cls(+x.r.pnl_sol + ganhoSol - extra * 2) + "\">" + (+x.r.pnl_sol + ganhoSol - extra * 2 >= 0 ? "+" : "") + s4(+x.r.pnl_sol + ganhoSol - extra * 2) + " SOL</b> em vez de <b>" + (+x.r.pnl_sol >= 0 ? "+" : "") + s4(+x.r.pnl_sol) + " SOL</b></small>" : "") : '<span class="muted">–</span>') + "</td></tr>";
    };
    // 0.32.558 (dono, 29/11: "um botão do lado para ir à tela e ao local de trocar isso"): leva a Carteiras → REAL → Só na REAL
    // → Proteções e envio, no campo da taxa de prioridade (aberto e piscando)
    return '<div class="fxsim"><div class="fxsim-h"><b>Simulação nesta compra: e se pagasse mais para entrar mais rápido?</b><button type="button" class="btn sm primary" data-fxtaxa="1">Mudar a taxa →</button></div>' +
      '<p class="small muted">A rede levou <b>' + fmt(rede) + "</b>. Hoje a taxa de prioridade é <b>" + s4(prio) + " SOL</b> por transação" + (ritmo != null ? "; nesta moeda o preço subia cerca de <b>" + f(ritmo, 1) + "% por segundo</b> (a REAL pagou " + (pp >= 0 ? "+" : "") + f(pp, 1) + "% a mais em " + f(atraso, 0) + " s)" : "") + ".</p>" +
      // 0.32.556: em palavras, de onde sai o "% de preço" da última coluna
      (ritmo != null && pp > 0 ? '<p class="small">Como ler: a REAL entrou <b>' + f(atraso, 1) + " s</b> depois da FICTÍCIA e pagou <b>" + f(pp, 1) + "% mais caro</b> por token. Se a rede levasse ~650 ms em vez de " + fmt(rede) + ", a REAL chegaria mais cedo e pagaria menos: o \"% de preço\" é essa diferença, e \"seu resultado REAL seria\" é o lucro desta compra refeito com ela, já descontada a taxa a mais. É o melhor caso (teto); não é garantido.</p>" : "") +
      // 0.32.547 (dono, 29/11: "o 10× aumenta em cima do 5×? o envio rápido soma 33,8 em cima?"): o teto é o mesmo nas três; dito antes da tabela
      '<p class="fxsimpiso"><b>Não somam:</b> as três opções param no mesmo teto de <b>~650 ms</b> (o bloco seguinte da Solana). Por isso o tempo e a economia são iguais nas três: é o <b>máximo</b> que dava para ganhar nesta compra. Pagar 10× não é "5× + um extra"; é uma ou outra. O que muda entre elas é só o <b>custo</b> e a <b>chance</b> de chegar perto desse teto.</p>' +
      '<div class="tbl-wrap"><table class="daytbl nocard fxsimt"><thead><tr><th>Opção</th><th>Taxa por transação</th><th>Custo a mais</th><th>Rede (melhor caso)</th><th>Chance de chegar perto do piso</th><th>Economia no preço (melhor caso)</th></tr></thead><tbody>' +
      opt("Como foi", prio, 0, "") + opt("Prioridade 0,0005 SOL", Math.max(prio, 0.0005), 0, "5× a de hoje") + opt("Prioridade 0,001 SOL", Math.max(prio, 0.001), 0, "10× a de hoje") +
      opt("Envio rápido (Jito/Helius Sender)", prio, 0.001, "ainda não existe no robô: precisa ser feito") + "</tbody></table></div>" +
      '<p class="small muted">Estimativas no MELHOR caso: ~650 ms é o PISO (bloco seguinte ~0,4 s + conferência ~0,25 s) e vale igual para as três opções — elas não somam nem descem abaixo disso. O que muda entre elas é a CHANCE de chegar perto do piso (mais taxa = mais chance). O ganho vale em cada compra, mas é no máximo a diferença entre o tempo medido e o piso. Quanto melhora de verdade aparece nos tempos medidos depois de mudar. "Compensaria" quando a economia no preço desta compra passa do custo a mais. Mudar a taxa: Carteiras → REAL → Só na REAL → Proteções e envio.</p></div>';
  }
  function fxSteps(x, atraso) {
    const L = x.r.lat || {}, T = x.r.buy_tries || [], S = L.srv || {}, ms = (v) => (v == null ? null : +v);
    const fmt = (v) => (v == null ? "–" : v >= 1000 ? f(v / 1000, 2) + " s" : Math.round(v) + " ms");
    const fmt2 = (v) => (v == null ? "–" : f(v / 1000, 2) + " s · " + Math.round(v).toLocaleString("pt-BR") + " ms");   // 0.32.541: segundos e ms
    const steps = [];
    const add = (nome, v, o, tip) => { if (v != null) steps.push([nome, v, o, tip || ""]); };
    add("Decisão do BOOST → pedido na fila do servidor", ms(L.fila_ms), "o BOOST decidiu e a compra entrou na fila da carteira REAL",
      ms(L.fila_ms) >= 200 ? "Como melhorar: esta é a parte do servidor. Se a CPU estava ocupada, mais processamento ou menos tarefas no mesmo servidor tiram até <b>" + fmt2(ms(L.fila_ms)) + "</b>." : "");
    if (L.armada) add("Compra armada (já montada antes)", ms(L.armada_idade_ms), "a transação estava pronta havia esse tempo; não precisou montar na hora");
    // 0.32.541 (pedido do dono, 29/11): em cada etapa lenta, o que melhoraria e quanto daria para ganhar (estimativa)
    const tipMontar = (v) => L.armada ? "" : "Como melhorar: <b>compra armada</b> (BOOST → Regras → Compra REAL armada) pula esta etapa → ganho de até <b>" + fmt2(v) + "</b>. " +
      "Montar a transação no próprio servidor, sem a PumpPortal (precisa ser feito): estimativa de 200–500 ms a menos. Mais memória ou CPU <b>não ajuda</b> aqui: é espera de resposta pela internet.";
    add("Montar a transação na PumpPortal", ms(L.pumpportal_ms), "pedido HTTP à PumpPortal, que devolve a transação pronta", ms(L.pumpportal_ms) >= 300 ? tipMontar(ms(L.pumpportal_ms)) : "");
    add("Cotar na Jupiter", ms(L.jup_cotar_ms), "preço da troca pela Jupiter");
    add("Montar a transação na Jupiter", ms(L.jup_montar_ms), "a Jupiter devolve a transação pronta", ms(L.jup_montar_ms) >= 300 ? tipMontar(ms(L.jup_montar_ms)) : "");
    add("Conferir o saldo da carteira", ms(L.saldo_ms), "corre junto com a montagem; só espera se ela terminar antes");
    add("Simular antes de assinar (segurança)", ms(L.simular_ms), "só quando a transação precisa de simulação", ms(L.simular_ms) >= 300 ? "É uma trava de segurança (confere a transação antes de assinar): tirar não é recomendado." : "");
    add("Enviar ao RPC da Solana", ms(L.enviar_ms), "o servidor entrega a transação assinada à rede");
    const tipRede = (v) => v > 650 ? "Como melhorar: taxa de prioridade maior ou envio rápido (Jito/Helius Sender) → ganho de <b>até " + fmt2(v - 650) + "</b> (o piso é ~650 ms: bloco seguinte + conferência; o ganho real depende da rede). Servidor maior, memória ou CPU <b>não ajudam</b>: quem decide é a Solana." : "Já está perto do piso (~650 ms): não há muito a ganhar.";
    add("A rede incluir no bloco e confirmar", ms(L.rede_ms), "tempo da Solana (blocos de ~0,4 s) + a conferência do servidor a cada 0,25 s", ms(L.rede_ms) != null ? tipRede(ms(L.rede_ms)) : "");
    if (L.rede_ms == null) add("Enviar + rede confirmar", ms(L.confirmar_ms), "envio e confirmação juntos (compra anterior à 0.32.538)");
    if (T.length > 1) add("Tentativas por outras rotas", ms(L.tentativas_ms), T.length + " tentativas: " + T.map((t) => t.via + " " + fmt(t.ms) + (t.erro ? " (" + t.erro + ")" : "")).join(" → "));
    const tot = ms(L.total_ms), max = Math.max(1, ...steps.map((z) => z[1]));
    const rows = steps.map((z) => '<div class="fxst"><span>' + esc(z[0]) + "<small>" + esc(z[2]) + '</small></span><span class="fxsb"><i style="width:' + Math.max(2, z[1] / max * 100) + '%"></i></span><b>' + fmt2(z[1]) + "</b>" +
      (z[3] ? '<div class="fxtip">' + z[3] + "</div>" : "") + "</div>").join("");
    const srv = S.mem_proc_mb != null || S.carga_1m != null ? '<div class="fxsrv"><b>Servidor na hora</b>' +
      (S.mem_proc_mb != null ? "<span>programa: <b>" + f(S.mem_proc_mb, 0) + " MB</b>" + (S.mem_pico_mb != null ? " · pico desde que subiu: " + f(S.mem_pico_mb, 0) + " MB" : "") + "</span>" : "") +
      (S.mem_usada_pct != null ? "<span>memória da máquina: <b>" + f(S.mem_usada_pct, 0) + "% em uso</b> de " + f((S.mem_total_mb || 0) / 1024, 1) + " GB</span>" : "") +
      (S.carga_1m != null ? "<span>carga da CPU: <b>" + f(S.carga_1m, 2) + "</b> para " + S.cpus + " núcleo(s)" + (S.carga_1m / (S.cpus || 1) >= 0.8 ? ' <span class="warn">(ocupada)</span>' : " (com folga)") + "</span>" : "") + "</div>"
      : '<div class="fxsrv muted">Memória e CPU do servidor: só nas compras a partir da versão 0.32.538.</div>';
    const dicas = [];
    const slow = steps.filter((z) => z[1] >= 600).sort((p, q) => q[1] - p[1]);
    if (ms(L.fila_ms) >= 300) dicas.push("A compra esperou " + fmt(L.fila_ms) + " na fila do servidor antes de começar.");
    if (ms(L.pumpportal_ms) >= 600 || ms(L.jup_montar_ms) >= 600) dicas.push("Montar a transação levou " + fmt(Math.max(ms(L.pumpportal_ms) || 0, ms(L.jup_montar_ms) || 0)) + ". A compra armada pula essa etapa quando está pronta.");
    if (ms(L.rede_ms) >= 1500 || (L.rede_ms == null && ms(L.confirmar_ms) >= 2000)) dicas.push("A rede levou " + fmt(L.rede_ms ?? L.confirmar_ms) + " para incluir e confirmar. Aqui quem decide é a Solana: uma taxa de prioridade maior ou o envio por um serviço rápido (Jito/Helius Sender) ajudam; servidor maior não.");
    if (T.length > 1) dicas.push("A primeira rota falhou e a compra tentou outra: isso somou " + fmt(L.tentativas_ms) + ".");
    const busy = S.carga_1m != null && S.carga_1m / (S.cpus || 1) >= 0.8, full = S.mem_usada_pct != null && S.mem_usada_pct >= 85;
    if (busy) dicas.push("A CPU estava ocupada na hora: mais processamento (ou menos tarefas no mesmo servidor) pode tirar alguns milissegundos das etapas do servidor.");
    if (full) dicas.push("A memória da máquina estava quase cheia: aumentar a memória evita lentidão.");
    if (!busy && !full && (S.carga_1m != null || S.mem_usada_pct != null)) dicas.push("CPU e memória estavam com folga: trocar de servidor ou aumentar memória/processamento não mudaria este tempo.");
    if (!dicas.length) dicas.push(slow.length ? "A etapa mais lenta foi " + slow[0][0].toLowerCase() + " (" + fmt(slow[0][1]) + ")." : "Todas as etapas foram rápidas.");
    return '<div class="fxsteps"><div class="fxsth"><b>Etapas da compra REAL</b><span>do BOOST decidir até a compra confirmar: <b>' + fmt(tot) + "</b> · a REAL entrou <b>" + (atraso >= 0 ? "+" : "") + f(atraso, 0) + " s</b> depois da FICTÍCIA</span></div>" +
      (steps.length ? rows : '<p class="muted small">Esta compra não guardou os tempos de cada etapa.</p>') + srv +
      '<div class="fxdica"><b>O que daria para melhorar</b><ul>' + dicas.map((d) => "<li>" + esc(d) + "</li>").join("") + "</ul></div>" + fxSim(x, L, atraso) + "</div>";
  }
  function openBmFx() {
    const P = bmFxPairs(), L = P.pares, cl = (v) => (v >= 0 ? "up" : "down"), sgp = (v, d = 1) => (v > 0 ? "+" : "") + f(v, d);
    const atr = L.map((x) => fxT(x.r.opened_at) - fxT(x.s.opened_at)), dp = L.filter((x) => x.s.price_in && x.r.price_in).map((x) => (x.r.price_in / x.s.price_in - 1) * 100);
    const med = (A) => (A.length ? A.reduce((a, b) => a + b, 0) / A.length : null), pior = L.filter((x) => (x.r.pnl_pct || 0) < (x.s.pnl_pct || 0)).length;
    const tS = L.reduce((a, x) => a + (x.s.pnl_sol || 0), 0), tR = L.reduce((a, x) => a + (x.r.pnl_sol || 0), 0);
    const chip = (k, t) => '<button type="button" class="btn sm chip' + (BMFX.per === k ? " on" : "") + '" data-bmfxp="' + k + '">' + t + "</button>";
    const kp = (l, v, s, c) => '<div class="kpi"><div class="l">' + l + '</div><div class="v ' + (c || "") + '">' + v + '</div><div class="s">' + s + "</div></div>";
    const mot = (t) => String(t.reason || "").split(" (")[0];
    const rows = L.map((x, i) => {
      const a = fxT(x.s.opened_at), b = fxT(x.r.opened_at), sa = fxT(x.s.closed_at), sb = fxT(x.r.closed_at), d = (x.r.pnl_pct || 0) - (x.s.pnl_pct || 0);
      const pp = x.s.price_in && x.r.price_in ? (x.r.price_in / x.s.price_in - 1) * 100 : null, ds = Math.round(sb - sa);
      let h = '<tr class="fxr" data-bmfxi="' + i + '" role="button" tabindex="0"><td data-l="Moeda"><b class="fxcoin" style="' + fxCor(x.s.symbol || x.s.mint) + '"><i></i>' + esc(x.s.symbol || "?") + '</b><small class="muted">▸ abrir detalhes</small></td>' +
        '<td data-l="Entrada FICT → REAL" class="mono">' + fxHM(a) + " → " + fxHM(b) + '<small><span class="warn">' + sgp(b - a, 0) + " s</span>" + (pp != null ? ' · preço <span class="' + (pp > 0 ? "warn" : "up") + '">' + sgp(pp) + "%</span>" : "") + "</small></td>" +
        '<td data-l="Saída FICT → REAL" class="mono">' + fxHM(sa) + " → " + fxHM(sb) + "<small>" + (ds < 0 ? "REAL " + -ds + " s antes" : ds > 0 ? "REAL " + ds + " s depois" : "mesmo segundo") + (mot(x.s) !== mot(x.r) ? ' · <span class="warn">motivo diferente</span>' : "") + "</small></td>" +
        '<td data-l="Resultado FICT / REAL" class="mono"><span class="' + cl(x.s.pnl_pct || 0) + '">' + pc(x.s.pnl_pct) + '</span> / <span class="' + cl(x.r.pnl_pct || 0) + '">' + pc(x.r.pnl_pct) + "</span><small>" + s4(x.s.pnl_sol) + " / " + s4(x.r.pnl_sol) + " SOL</small></td>" +
        '<td data-l="Diferença" class="mono"><span class="' + cl(d) + '">' + sgp(d) + " pt</span><small>" + (d >= 0 ? "REAL melhor" : "REAL pior") + "</small></td></tr>";
      return h;
    }).join("");
    const lista = (A, real) => A.length ? "<ul>" + A.slice(0, 30).map((t) => "<li>" + esc(t.symbol || "?") + ' · <span class="muted">' + fxHM(fxT(t.opened_at)) + "</span>" + (real ? "" : ' · <span class="warn">' + esc(bmFxWhy(t.mint)) + "</span>") + "</li>").join("") + "</ul>" : '<p class="muted small">nenhuma no período</p>';
    BMFX.L = L;
    ovShow("FICTÍCIA × REAL · BOOST", "as moedas que as duas compraram, lado a lado · clique numa moeda para abrir os detalhes · horário de Berlim",
      '<div class="fxper">' + chip("hoje", "Hoje") + chip("24h", "24 h") + chip("7d", "7 dias") + "</div>" +
      '<div class="kpis fxk">' + kp("Atraso médio da REAL", med(atr) == null ? "–" : sgp(med(atr), 1) + " s", "na entrada", "warn") + kp("REAL pagou a mais", med(dp) == null ? "–" : sgp(med(dp)) + "%", "preço médio de entrada", "warn") +
        kp("REAL saiu pior", L.length ? pior + " de " + L.length : "–", L.length ? L.length - pior + " melhor ou igual" : "") + kp("Total FICTÍCIA", sg(tS, " SOL"), L.length + " trades", cl(tS)) + kp("Total REAL", sg(tR, " SOL"), L.length + " trades", cl(tR)) + "</div>" +
      (L.length ? '<div class="tbl-wrap"><table class="daytbl fxt nocard"><thead><tr><th>Moeda</th><th>Entrada FICT → REAL</th><th>Saída FICT → REAL</th><th>Resultado FICT / REAL</th><th>Diferença</th></tr></thead><tbody>' + rows + "</tbody></table></div>"
        : '<p class="muted">Nenhuma moeda que as duas compraram no período.</p>') +
      '<div class="fxtwo"><div><b>Só a FICTÍCIA entrou</b> <span class="muted">· ' + P.soS.length + "</span>" + lista(P.soS, false) + '</div><div><b>Só a REAL entrou</b> <span class="muted">· ' + P.soR.length + "</span>" + lista(P.soR, true) + "</div></div>" +
      '<p class="muted small">Entrada da REAL = hora em que a compra confirmou na blockchain (trades antes da 0.32.525 podem ter a hora do pedido). Preço da FICTÍCIA = o preço que o painel lia na hora. Só os últimos 150 trades de cada carteira.</p>');
  }
  // 0.32.543 (pedido do dono, 29/11: "aumentar a tela para os lados, uma cor para cada moeda e, ao clicar, um modal melhor
  // para ler"): a janela da lista usa quase toda a largura; cada moeda tem uma cor fixa (tirada do nome); o detalhe abre numa
  // janela própria, grande, por cima da lista
  function fxCor(nome) {
    let h = 0; for (const ch of String(nome || "?")) h = (h * 31 + ch.charCodeAt(0)) % 360;
    return "--fxc:hsl(" + h + ",80%,68%)";
  }
  function fxDetail(x) {
    const cl = (v) => (v >= 0 ? "up" : "down"), sgp = (v, d = 1) => (v > 0 ? "+" : "") + f(v, d), mot = (t) => String(t.reason || "").split(" (")[0];
    const a = fxT(x.s.opened_at), b = fxT(x.r.opened_at), sa = fxT(x.s.closed_at), sb = fxT(x.r.closed_at);
    const pp = x.s.price_in && x.r.price_in ? (x.r.price_in / x.s.price_in - 1) * 100 : null;
        const t0 = Math.min(a, b), t1 = Math.max(sa, sb), span = Math.max(1, t1 - t0), P0 = (t) => Math.min(97, Math.max(3, (t - t0) / span * 100));
        const bar = (cls, nm, o, c, why, sells) => '<div class="fxln"><span class="tag ' + cls + '">' + nm + '</span><div class="fxbar"><i class="fxsp ' + cls + '" style="left:' + P0(o) + "%;width:" + Math.max(1, P0(c) - P0(o)) + '%"></i>' +
          '<span class="fxdot st" style="left:' + P0(o) + '%">compra ' + fxHM(o) + "</span>" + (sells || []).slice(0, -1).map((y) => '<span class="fxdot sm" style="left:' + P0(fxT(y.at)) + '%" title="' + esc(y.why || "") + '">' + f((y.frac || 0) * 100, 0) + "%</span>").join("") +
          '<span class="fxdot end" style="left:' + P0(c) + '%">' + esc(why) + " " + fxHM(c) + "</span></div></div>";
        return '<div class="fxbox fxbig">' + bar("sim", "FICTÍCIA", a, sa, mot(x.s), x.s.sells) + bar("real", "REAL", b, sb, mot(x.r), x.r.sells) + fxSteps(x, b - a) +
          '<small class="muted">REAL entrou ' + sgp(b - a, 0) + " s depois" + (pp != null ? " e pagou " + sgp(pp) + "% no preço" : "") + " · " + (mot(x.s) === mot(x.r) ? "saíram pelo mesmo motivo" : "saíram por motivos diferentes") + "</small></div>";
        }
  function openFxDetail(i) {
    const x = (BMFX.L || [])[i]; if (!x) return;
    let m = $("fxM");
    if (!m) {
      m = document.createElement("div"); m.className = "modal fxmodal"; m.id = "fxM"; m.hidden = true; m.setAttribute("role", "dialog"); m.setAttribute("aria-modal", "true"); m.setAttribute("aria-labelledby", "fxMT");
      m.innerHTML = '<div class="modal-box"><header><div><h2 id="fxMT"></h2><div class="sub" id="fxMS"></div></div><span class="sp"></span><button type="button" class="btn sm" id="fxMP">← anterior</button><button type="button" class="btn sm" id="fxMN">próxima →</button><button type="button" class="btn" id="fxMX">Fechar</button></header><div id="fxMB"></div></div>';
      document.body.appendChild(m);
      m.addEventListener("click", (e) => { if (e.target === m || e.target.id === "fxMX") m.hidden = true; if (e.target.id === "fxMP") openFxDetail(BMFX.det - 1); if (e.target.id === "fxMN") openFxDetail(BMFX.det + 1); });
      document.addEventListener("keydown", (e) => { if (!m.hidden && e.key === "Escape") { e.stopPropagation(); m.hidden = true; } }, true);
    }
    BMFX.det = i;
    const d = (x.r.pnl_pct || 0) - (x.s.pnl_pct || 0);
    $("fxMT").innerHTML = '<b class="fxcoin" style="' + fxCor(x.s.symbol || x.s.mint) + '"><i></i>' + esc(x.s.symbol || "?") + '</b> <span class="muted">· FICTÍCIA × REAL</span>';
    $("fxMS").innerHTML = "FICTÍCIA " + pc(x.s.pnl_pct) + " · REAL " + pc(x.r.pnl_pct) + ' · diferença <b class="' + (d >= 0 ? "up" : "down") + '">' + (d > 0 ? "+" : "") + f(d, 1) + " pt</b> · moeda " + (i + 1) + " de " + BMFX.L.length + " · horário de Berlim";
    $("fxMB").innerHTML = fxDetail(x);
    $("fxMP").disabled = i <= 0; $("fxMN").disabled = i >= BMFX.L.length - 1;
    m.hidden = false; $("fxMX").focus();
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#bmFxBtn")) { BMFX.open = null; openBmFx(); $("jtM").classList.add("mwide"); return; }
    const p = e.target.closest("[data-bmfxp]"); if (p) { BMFX.per = p.dataset.bmfxp; openBmFx(); $("jtM").classList.add("mwide"); return; }
    const r = e.target.closest("[data-bmfxi]"); if (r) openFxDetail(+r.dataset.bmfxi);
  });
  document.addEventListener("keydown", (e) => { const r = e.target.closest && e.target.closest("[data-bmfxi]"); if (r && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); r.click(); } });
  document.addEventListener("change", (e) => { if (e.target.id === "bmF") renderBm(); });
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-bmdev1]"); if (!a) return; e.preventDefault(); openBmDev(a.dataset.bmdev1); });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-bmdev]"); if (!b) return;
    if (!confirm(b.dataset.bmdev === "unscam" ? "Tirar este DEV da lista scam? Os próximos tokens dele voltam a poder entrar." : "Apagar o histórico de resultados deste DEV? Ele deixa de ser VIP.")) return;
    const r = await BB.api("/api/pump/boost-migracao/dev", { body: { creator: b.dataset.cr, action: b.dataset.bmdev } });
    if (r.error) { toast(r.error); return; }
    BM = r; renderBm(); toast(b.dataset.bmdev === "unscam" ? "DEV tirado da lista scam." : "Histórico do DEV apagado.");
  });
  // 0.32.87 (áudio do Bruxo, 30/10): Jev Trade — o Jev faz o trade inteiro, só em simulação
  const JT_ACT = { entrar: "win", esperar: "neutral", desistir: "loss", segurar: "neutral", vender_25: "win", vender_50: "win", vender_tudo: "loss" };
  const jtTag = (d) => !d ? "–" : '<span class="tag ' + (JT_ACT[d.acao] || "neutral") + '">' + esc(String(d.acao || "–").replace("_", " ")) + "</span>";
  // 0.32.90 (pedido do dono): o nome abre o token na pump.fun; "leituras" abre a janela com cada minuto e decisão
  const jtTk = (x) => pfM(x.mint, x.symbol) + ' <a href="#" class="small muted" data-jt="' + esc(x.mint) + '" title="Cada leitura e decisão do Jev">leituras</a>';
  // 0.32.90: detentores só em número — aos 5 min (1ª leitura) → agora, e a diferença
  const jtEv = (x) => {
    if (x.h0 == null && x.h == null) return '<span class="dim">–</span>';
    const d = x.h0 != null && x.h != null ? x.h - x.h0 : null;
    return "<b>" + (x.h0 == null ? "–" : x.h0) + " → " + (x.h == null ? "–" : x.h) + "</b>" +
      (d == null ? "" : ' <span class="' + (d > 0 ? "up" : d < 0 ? "down" : "dim") + '">(' + (d > 0 ? "+" : "") + d + ")</span>");
  };
  // 0.32.91 (Bruxo): regra de entrada e tempo corrido de cada token em observação
  const jtRule = (x) => { const R = x.regra || {}; if (R.cresc == null) return '<span class="dim">' + esc(R.motivo || "esperando leitura") + "</span>";
    return '<span class="' + (R.cresc > 0 ? "up" : "dim") + '">detentores ' + (R.cresc > 0 ? "+" : "") + f(R.cresc, 0) + '%</span> · <span class="' + (R.px_pct > 0 ? "up" : "down") + '">preço ' + (R.px_pct > 0 ? "+" : "") + f(R.px_pct, 0) + "%</span>" + (R.subindo === false ? ' <span class="down">parou ou caiu</span>' : "") + "<small>precisa: detentores subindo em cada leitura por 2 min (qualquer alta) · preço positivo (qualquer alta)</small>"; };
  const jtTime = (x) => "há " + hms(x.obs_s || 0) + "<small>" + (x.leituras || 0) + " leituras · última há " + (x.ultima_s == null ? "–" : x.ultima_s + " s") + " · próxima em " + (x.prox_s == null ? "–" : x.prox_s + " s") + "</small>" +
    (x.prazo_s == null ? "" : '<small class="' + (x.prazo_s < 60 ? "down" : "") + '">prazo: ' + hms(x.prazo_s) + "</small>");
  // 0.32.92 (pedido do dono, caso hunch): mostrar quando o token NASCEU, com quantos minutos entrou na lista e quando saiu
  const hhmm = (t) => t ? new Date((t < 1e11 ? t * 1000 : t)).toLocaleTimeString("pt-BR") : "–";
  const jtBorn = (x) => x.created_t ? dt(x.created_t) : dt(x.t);
  const jtList = (x) => { const age = x.created_t ? (x.t - x.created_t) / 60 : null;
    return "entrou " + hhmm(x.t) + (age == null ? "" : " <small>(com " + f(age, 1) + " min de vida)</small>") +
      (x.fechou_t ? "<small>saiu " + hhmm(x.fechou_t) + " · " + hms(Math.max(0, x.fechou_t - x.t)) + " na lista</small>" : ""); };
  let JT_T = null;
  async function loadJt() {
    clearTimeout(JT_T); JT_T = setTimeout(() => { if (VIEW === "jevtrade") loadJt(); }, 20000);
    const r = await BB.api("/api/pump/jev-trade?horas=" + ($("jtH").value || 24)); if (r.error) { $("jtSub").textContent = r.error; return; }
    const D = r.hoje || {}, E = r.estudo || {}, Lm = r.limites || {}, I = E.igual || {}, T = E.todos || {};
    $("jtSub").textContent = !r.chave ? "sem a chave do Jev: nada é chamado (Administração → Chaves do sistema)" : r.rpc_falhou ? "o RPC não contou detentores: configure o RPC próprio em Administração → Chaves do sistema" :
      !r.ativo ? "desligado" : "ligado · só simulação · " + (D.leituras || 0) + " de " + (Lm.leituras || 0) + " leituras de detentores hoje · " + (D.calls || 0) + " perguntas ao Jev" + (D.erros ? " · " + D.erros + " erros" : "");
    kpis("jtK", [["Hoje", (D.com_40 || 0) + " com " + (Lm.min_detentores || 40) + "+", (D.conferidos || 0) + " conferidos · " + (D.abaixo || 0) + " abaixo · " + (D.parados || 0) + " parados", "tr"],
      ["Resultado do Jev", sg(E.sol || 0), (E.fechadas || 0) + " fechadas · média " + (E.media_pct == null ? "–" : pc(E.media_pct)) + "<br>com custo de " + f(E.custo_real_pct, 1) + "%: " + sg(E.sol_real || 0) + "<br>com slippage (" + f(E.custo_slip_pct, 1) + "%): " + sg(E.sol_slip || 0), "pnl"],
      ["Acerto", E.acerto == null ? "–" : E.acerto + "%", "fator " + (E.fator == null ? "–" : f(E.fator, 2)) + (E.suspeitos ? " · " + E.suspeitos + " preço suspeito" : ""), "hit"],
      ["Régua fixa, mesmas entradas", sg(I.sol || 0), (I.n || 0) + " medidas · média " + (I.media_pct == null ? "–" : pc(I.media_pct)) + "<br>com custo de " + f(E.custo_real_pct, 1) + "%: " + sg(I.sol_real || 0) + "<br>com slippage (" + f(E.custo_slip_pct, 1) + "%): " + sg(I.sol_slip || 0), "mon"],
      ["Régua fixa, todos os 40+", sg(T.sol || 0), (T.n || 0) + " medidos · média " + (T.media_pct == null ? "–" : pc(T.media_pct)), "mon"]]);
    $("jtL").textContent = E.leitura || "";
    const FL = r.filtros || {}, DE = FL._de || {};
    if (FL.min_holders != null) {
      $("jtWSub").textContent = FL.min_holders + "+ detentores (conferido de " + f(FL.age_min, 1) + " a " + f(FL.age_max, 1) + " min de vida) · leitura a cada minuto · entra se os detentores sobem em cada leitura por " + f(FL.janela_min, 0) + " min" + (FL.cresc_pct > 0 ? " e somam +" + f(FL.cresc_pct, 0) + "%" : " (qualquer alta)") + ", com o preço positivo · prazo de " + f(FL.prazo_min, 0) + " min";
      const quem = Object.keys(DE).length ? " · alterado por: " + Object.entries(DE).map((e) => e[0].replace(/_/g, " ") + " (" + e[1] + ")").join(", ") : " · padrão (ninguém mudou)";
      $("jtFNow").textContent = "Em uso agora: " + FL.min_holders + "+ detentores, " + f(FL.age_min, 1) + "–" + f(FL.age_max, 1) + " min de vida, janela " + f(FL.janela_min, 0) + " min, alta mínima " + (FL.cresc_pct > 0 ? "+" + f(FL.cresc_pct, 0) + "%" : "qualquer") + ", prazo " + f(FL.prazo_min, 0) + " min · stop −" + f(FL.stop_pct, 0) + "%, empate após +" + f(FL.empate_apos, 0) + "%, vende " + f(FL.parcial_frac, 0) + "% em +" + f(FL.parcial_em, 0) + "%, stop móvel após +" + f(FL.trail_apos, 0) + "% (−" + f(FL.trail_pct, 0) + "% do pico), detentores −" + f(FL.saida_detentores_pct, 0) + "%" + (FL.parado_min > 0 ? ", mercado parado " + f(FL.parado_min, 1) + " min (preço < " + f(FL.parado_pct, 1) + "%) sai" : ", regra do mercado parado desligada") + quem;
    }
    $("jtC").innerHTML = jvChart({ jev: (E.curva || {}).jev, regra: (E.curva || {}).igual });
    const RP = r.regra_passado || {};
    kpis("jtRK", [["Tokens com leituras", String((RP.analisados || 0)), (RP.sem_leituras || 0) + " com uma leitura só · Jev Trade + sinais da Aba do Bruxo com 40+", "mon"],
      ["A regra entraria", String(RP.entradas || 0), (RP.medidas || 0) + " com resultado", "tr"],
      ["Acerto", RP.acerto == null ? "–" : RP.acerto + "%", "média " + (RP.media_pct == null ? "–" : pc(RP.media_pct)), "hit"],
      ["Resultado (0,1 SOL cada)", sg(RP.sol || 0), "estimativa, com 4% de taxas", "pnl"]]);
    table("jtR", ["Hora", "Token", "Fonte", "Entraria aos", "Resultado", "Pico", "Saída"], (RP.itens || []).map((x) => [dt(x.t), pfM(x.mint, x.symbol), esc(x.fonte || ""), x.m == null ? "–" : f(x.m, 1) + " min",
      x.res == null ? "–" : pc(x.res), x.pico == null ? "–" : pc(x.pico), esc(x.motivo || "–")]), "A regra ainda não ligaria em nenhum token com leituras guardadas.");
    if ($("jtOSub")) $("jtOSub").textContent = (r.abertas || []).length + " aberta(s) · " + (r.olhando || []).length + " em observação · atualiza sozinho a cada 20 s" + (r.ativo ? "" : " · Jev Trade parado (veja os botões abaixo)");
    table("jtO", ["Nasceu", "Token", "Entrou", "Por que entrou", "Detentores 5 min → agora", "Agora", "Pico", "Stop", "Restante", "Jev"], (r.abertas || []).map((x) => [jtBorn(x), jtTk(x), hhmm(x.entrada.t) + (x.created_t ? " <small>com " + f((x.entrada.t - x.created_t) / 60, 1) + " min de vida</small>" : ""),
      '<span class="wrapcell small">' + esc(x.por || "pelo Jev") + "</span>", jtEv(x), x.agora_pct == null ? "–" : pc(x.agora_pct), x.peak == null ? "–" : pc(x.peak), pc(x.stop), Math.round((x.left || 0) * 100) + "%", jtTag(x.decisao)]), "Nenhuma posição aberta.");
    table("jtW", ["Nasceu", "Token", "Na lista", "Detentores 5 min → agora", "Regra (2 min)", "Tempo", "Pico", "Jev"], (r.olhando || []).map((x) => [jtBorn(x), jtTk(x), jtList(x), jtEv(x), jtRule(x), jtTime(x), x.h_peak == null ? "–" : String(x.h_peak), jtTag(x.decisao)]), "Nenhum token em observação.");
    table("jtF", ["Nasceu", "Token", "Na lista", "Detentores 5 min → fim", "Entrou", "Resultado", "Pico", "Régua fixa", "Vendas", "Por que acabou"], (r.fechadas || []).map((x) => [jtBorn(x), jtTk(x), jtList(x), jtEv(x), x.entrada ? "sim" : "não", x.res == null ? "–" : pc(x.res), x.peak == null ? "–" : pc(x.peak),
      x.regua == null ? (x.regua_todos == null ? "–" : pc(x.regua_todos)) : pc(x.regua), String(x.vendas || 0), '<span class="wrapcell">' + esc(x.motivo || "–") + "</span>"]), "Nada encerrado no período.");
    table("jtM2", ["Motivo", "Vezes", "Média"], (E.motivos || []).map((m) => [esc(m.motivo), String(m.n), pc(m.media_pct)]), "Sem saídas ainda.");
  }
  async function openJt(mint) {
    $("jtMT").textContent = "Token"; $("jtMS").textContent = "carregando…"; $("jtMB").innerHTML = ""; $("jtM").hidden = false; $("jtMX").focus();
    const x = await BB.api("/api/pump/jev-trade/" + encodeURIComponent(mint)); if (x.error) { $("jtMS").textContent = x.error; return; }
    $("jtMT").textContent = x.symbol || mint; $("jtMS").textContent = x.estado + (x.motivo ? " · " + x.motivo : "") + (x.res == null ? "" : " · resultado " + f(x.res, 1) + "%");
    $("jtMB").innerHTML = '<h3 class="small">Leituras por minuto</h3><div class="tbl-wrap"><table id="jtMH" class="daytbl"></table></div><h3 class="small">Decisões do Jev</h3><div class="tbl-wrap"><table id="jtMD" class="daytbl"></table></div>';
    table("jtMH", ["Idade (min)", "Detentores", "Valor de mercado (SOL)"], (x.hist || []).map((a) => [String(a.m), a.h == null ? "–" : String(a.h), a.mc == null ? "–" : String(a.mc)]), "Sem leituras.");
    table("jtMD", ["Idade (min)", "Fase", "Decisão", "Stop", "Resultado na hora"], (x.decisoes || []).map((d) => [String(d.m), esc(d.fase), jtTag(d), esc(String(d.stop || "–").replace("_", " ")), d.pct == null ? "–" : pc(d.pct)]), "Sem decisões.");
  }
  document.addEventListener("click", (e) => {
    const a = e.target.closest("[data-jt]"); if (a) { e.preventDefault(); openJt(a.dataset.jt); }
    if (e.target.id === "jtMX") $("jtM").hidden = true;
    if (e.target.id === "jtNow") loadJt();
  });
  document.addEventListener("change", (e) => { if (e.target.id === "jtH") loadJt(); });
  document.addEventListener("change", (e) => { if (e.target.id === "bdU") { BD.peer = e.target.value; try { localStorage.setItem("pf_bdu", BD.peer); } catch (x) { /* */ } loadBuyDiff(); } });

  // 0.32.86 (áudio do Bruxo, 30/10): detentores no início e evolução minuto a minuto × o que o token fez; só mede, nunca compra
  // 0.32.88 (pedido do dono): cada cartão abre a conta, em palavras e token por token
  let JV_D = {};
  const JD_INFO = {
    tokens: ["Tokens com detentores", "todos", (D) => "Dos " + (D.sinais || 0) + " sinais do período (top trader comprou ou lançamento estudado), " + (D.medidos || 0) + " têm pelo menos uma contagem de detentores. Os outros " + (D.sem_dados || 0) + " ficam fora de todas as contas deste quadro."],
    ligou: ["A regra ligou", "regra", (D) => "A regra liga quando o token tem " + D.min_h + "+ detentores, duas altas seguidas e crescimento de pelo menos " + D.cresc_pct + "% nas 3 últimas leituras, até os 10 min. Aqui estão os tokens em que isso aconteceu, no minuto em que ligou."],
    regra: ["Seguindo a regra", "regra", (D) => "Quanto teria dado entrar SÓ nos tokens em que a regra ligou. Cada entrada usa 0,1 SOL fictício, no preço do minuto em que a regra ligou. A saída é aos " + D.saida_min + " min (ou aos 25 min, se a regra ligou depois disso), ou no −30% se vier antes. Já desconta 4% de taxas. Nada foi comprado."],
    todos: ["Todos os sinais", "todos", (D) => "Quanto teria dado entrar em TODOS os tokens com detentores lidos, sem filtro nenhum, com 0,1 SOL fictício. A entrada é no preço do sinal, antes da regra, e a saída é aos " + D.saida_min + " min ou no −30%, com 4% de taxas. Serve de comparação: a regra só vale a pena se ganhar disto de forma consistente."],
    regra_jev: ["Regra + Jev mandou entrar", "regra_jev", (D) => "Só os tokens em que a regra ligou E o Jev respondeu \"entrar\". Mesma conta de Seguindo a regra. Mostra se juntar os dois é melhor que a regra sozinha."] };
  function openJd(k) {
    const I = JD_INFO[k], D = JV_D, G = (D.detalhe || {})[I[1]]; if (!G) return;
    const L = G.itens || [], sl = G.sol || 0.1;
    $("jtMT").textContent = I[0]; $("jtMS").textContent = (G.medidos || 0) + " tokens medidos" + (G.n > G.medidos ? " · " + (G.n - G.medidos) + " ainda medindo" : "");
    $("jtMB").innerHTML = '<p class="muted small" style="margin:0 0 10px">' + esc(I[2](D)) + '</p><div class="kpis" id="jdK"></div><p class="small" id="jdN"></p><div class="tbl-wrap"><table id="jdT" class="daytbl"></table></div>';
    kpis("jdK", [["Ganhos somados", sg(G.ganhos_sol || 0), "", "pnl"], ["Perdas somadas", sg(G.perdas_sol || 0), "", "pnl"],
      ["Token típico (mediana)", G.mediana_pct == null ? "–" : pc(G.mediana_pct), "metade foi melhor, metade pior", "hit"],
      ["Sem os 3 maiores ganhos", sg(G.sem_top3_sol || 0), "os 3 maiores somam " + s4(G.top3_sol || 0) + " SOL", "mon"]]);
    const av = [];
    if ((G.top3_sol || 0) > 0 && (G.sem_top3_sol || 0) < 0) av.push("O total positivo vem de poucos tokens: sem os 3 maiores, o resultado fica negativo.");
    if (G.suspeitos) av.push(G.suspeitos + " ganho(s) acima de 20× na lista: confira se o preço era verdadeiro antes de confiar no total.");
    if (G.medidos < 20) av.push("Ainda são poucos tokens: o número é só uma pista.");
    $("jdN").textContent = av.join(" ");
    table("jdT", ["Token", "Entrou aos", "Resultado", "Em SOL", "Pico do token"], L.map((x) => [pfM(x.mint, x.symbol), x.ligou == null ? "sinal" : x.ligou + " min", x.res == null ? '<span class="dim">medindo</span>' : pc(x.res), x.res == null ? "–" : sg(x.res * sl / 100, ""), x.pico == null ? "–" : pc(x.pico)]), "Nenhum token.");
    $("jtM").hidden = false; $("jtMX").focus();
  }
  const kpiOpen = (k) => (JD_INFO[k] ? openJd(k) : openOv(k));
  document.addEventListener("click", (e) => { if (e.target.closest("button")) return; const b = e.target.closest("[data-kpi]"); if (b) kpiOpen(b.dataset.kpi); });
  document.addEventListener("keydown", (e) => { if (e.key === "Enter" && e.target.dataset && e.target.dataset.kpi) kpiOpen(e.target.dataset.kpi); });
  // 0.32.103 (pedido do dono): o token da lista dos detentores abre tudo que sabemos dele
  function openJl(mint) {
    const x = (JV_D.linhas || []).find((y) => y.mint === mint); if (!x) return;
    const mod = (a, b) => (a != null && b != null ? a + " compras × " + b + " vendas" : "–");
    $("jtMT").textContent = x.symbol || mint; $("jtMS").textContent = (x.kind === "lancamento" ? "lançamento" : "top trader") + " · " + dt(x.t);
    $("jtMB").innerHTML = '<p class="small">' + pfM(x.mint, x.symbol) + '</p><div class="kpis" id="jlK"></div><h3 class="small">Detentores por minuto</h3><div class="tbl-wrap"><table id="jlT" class="daytbl"></table></div>';
    kpis("jlK", [["Regra", x.ligou == null ? "não ligou" : "ligou aos " + x.ligou + " min", "Jev: " + esc(x.jev || "sem resposta"), "hit"], ["Resultado", x.res == null ? "–" : pc(x.res), "pico " + (x.pico == null ? "–" : pc(x.pico)), "pnl"],
      ["Compras × vendas (5 min)", mod(x.b5, x.s5), "agora, DexScreener", "tr"], ["Valor médio por negócio", usd(x.medio_usd, 2), "muito baixo costuma ser robô", "mon"],
      ["Top 10 detentores", x.top10 == null ? "–" : f(x.top10, 1) + "%", "fatia nas 10 maiores carteiras", "usr"], ["Fatia do criador", x.dev_pct == null ? "–" : f(x.dev_pct, 1) + "%", "o que o monitor viu", "usr"]]);
    table("jlT", ["Minuto", "Detentores"], (x.evol || []).map((p) => [p[0] + " min", "<b>" + p[1] + "</b>"]), "Sem leituras.");
    $("jtM").hidden = false; $("jtMX").focus();
  }
  document.addEventListener("click", (e) => { const a = e.target.closest("[data-jvl]"); if (a) { e.preventDefault(); openJl(a.dataset.jvl); } });
  let JV_R = {};
  function jvHold(D) {
    JV_D = D;
    const R = D.regra || {}, T = D.todos || {}, C = D.regra_jev || {};
    const nota = (g) => "acerto " + (g.acerto == null ? "–" : g.acerto + "%") + " · média " + (g.media_pct == null ? "–" : pc(g.media_pct));
    const notaR = (g) => nota(g) + "<br>com custo de " + f(D.custo_real_pct, 1) + "%: " + sg(g.sol_real || 0) + "<br>com slippage (" + f(D.custo_slip_pct, 1) + "%): " + sg(g.sol_slip || 0);
    kpis("jvDK", [["Tokens com detentores", String(D.medidos || 0), "de " + (D.sinais || 0) + " sinais no período", "mon", "", "tokens"],
      ["A regra ligou", String(R.n || 0), (R.medidos || 0) + " entradas medidas · " + (R.dobrou || 0) + " dobraram", "hit", "", "ligou"],
      ["Seguindo a regra", sg(R.sol || 0), notaR(R), "pnl", "", "regra"],
      ["Todos os sinais", sg(T.sol || 0), notaR(T), "pnl", "", "todos"],
      ["Regra + Jev mandou entrar", String(C.n || 0), nota(C), "tr", "", "regra_jev"]]);
    $("jvDL").textContent = !D.sinais ? "Ainda sem sinais neste período." : !D.medidos ? "Nenhum sinal com detentores lidos: a contagem precisa do RPC próprio (Administração → Chaves do sistema); o RPC público não conta." : (D.leitura || "");
    const head = (a) => [a, "Tokens", "Medidos", "Subiu", "Dobrou", "Média", "Pico mediano"];
    const row = (g) => [esc(g.faixa), String(g.n), String(g.medidos), g.acerto == null ? "–" : g.acerto + "%", String(g.dobrou), g.media_pct == null ? "–" : pc(g.media_pct), g.pico_mediano == null ? "–" : pc(g.pico_mediano)];
    const H5 = JV_R.h5 || {}, ic = (v, x) => (v == null ? "–" : f(v, 1) + "%<small>" + (x ? "de " + f(x[0], 1) + " a " + f(x[1], 1) + "%" : "") + "</small>");
    $("jvH5L").textContent = (H5.leitura || "") + " · " + (H5.medidos || 0) + " medidos, " + (H5.aguardando || 0) + " aguardando. Só tokens vivos aos 5 min e conferidos, não o mercado inteiro. O 2× é visto nas fotos de 15 e 60 min.";
    table("jvH5", ["Detentores aos 5 min", "Tokens", "Graduou", "Dobrou"], [...(H5.grupos || []), ...(H5.faixas || [])].map((x) => [esc(x.faixa), String(x.n), ic(x.graduou_pct, x.graduou_ic), ic(x.dobrou_pct, x.dobrou_ic)]), "Aparece cerca de 1 hora depois das primeiras conferências.");
    table("jvDF", head("No início"), (D.faixas || []).map(row), "Aparece com as primeiras leituras.");
    table("jvDE", head("Até os 5 min"), (D.evolucao || []).map(row), "Aparece com tokens de 5 min ou mais.");
    const Lh = D.linhas || [], nowS = Date.now() / 1000;
    $("jvDTn").textContent = "· " + Lh.length + (D.show ? " com " + D.show + "+ detentores" : "") + " de " + (D.medidos || 0) + " · clique no token para ver tudo";
    table("jvDT", ["Hora", "Token", "Detentores", "Crescimento", "Volume 24 h", "Valor de mercado", "Resultado"], Lh.map((x) => [dt(x.t), '<a href="#" data-jvl="' + esc(x.mint) + '">' + esc(x.symbol || String(x.mint).slice(0, 6)) + "</a>",
      (x.h0 !== x.h ? x.h0 + " → " : "") + "<b>" + x.h + "</b><small> há " + hms(nowS - x.h_t) + "</small>", x.cresc_pct == null ? "–" : pc(x.cresc_pct, 0), usd(x.vol24, 0),
      (x.mc0 == null ? "–" : f(x.mc0, 0)) + " → " + (x.mc == null ? "–" : f(x.mc, 0)) + " SOL", x.res != null ? pc(x.res) : x.ligou == null ? '<span class="dim">não ligou</span>' : '<span class="dim">medindo</span>']), "Nenhum token com " + (D.show || 1) + "+ detentores neste período. Troque em Mostrar na lista.");
  }
  async function loadJev() {
    if (!$("jvK")) return;
    const F = $("jvF").value || "ao_vivo";
    const r = await BB.api("/api/pump/jev?horas=" + ($("jvH").value || 24) + "&saida=" + ($("jvX").value || 10) + "&fonte=" + F + "&hold_min=" + ($("jvHM").value || 40) + "&hold_cresc=" + ($("jvHG").value || 10) + "&hold_show=" + $("jvHS").value); if (r.error) { $("jvSub").textContent = r.error; return; } JV_R = r;
    jvHold(r.detentores || {});
    jvPast(r.passado || {}, r.chave);
    const E = r.estudo || {}, U = r.uso || {}, T = E.total || {}, A = E.por_acao || {};
    $("jvSub").textContent = !r.chave ? "sem a chave do Jev: cole em Administração → Chaves do sistema" : !r.ativo ? "chave configurada, mas o Jev está desligado" : "ligado · só opina, nunca compra · carteira FICTÍCIA";
    const ae = A.entrar || {};
    kpis("jvK", [["Tokens analisados", String(E.n || 0), F === "ao_vivo" ? (U.calls || 0) + " perguntas hoje (limite " + (r.limite_dia || 0) + ")" + (U.erros ? " · " + U.erros + " erros" : "") : "casos passados · " + esc(($("jvF").selectedOptions[0] || {}).textContent || ""), "mon"],
      ["Jev mandou entrar", String(ae.n || 0), "acerto " + (ae.acerto == null ? "–" : ae.acerto + "%") + " · média " + (ae.media_pct == null ? "–" : ae.media_pct + "%"), "hit"],
      ["Se seguisse o Jev", sg(T.jev || 0), (F === "base" ? "" : "nossa regra: " + s4(T.regra || 0) + " · ") + "todos: " + s4(T.todos || 0) + (E.total_real ? "<br>com custo de " + f(E.custo_real_pct, 1) + "%: " + sg(E.total_real.jev || 0) + "<br>com slippage (" + f(E.custo_slip_pct, 1) + "%): " + sg(E.total_slip.jev || 0) : ""), "pnl"],
      ["Velocidade e custo", U.ms_medio == null ? "–" : U.ms_medio + " ms", (r.modelo ? esc(r.modelo) + " · " : "") + (U.custo_usd == null ? "sem uso hoje" : "≈ US$ " + U.custo_usd + " hoje" + (U.ultimo_erro ? " · último erro: " + esc(U.ultimo_erro) : "")), "tr"]]);
    { const V = r.contagem_v2; $("jvDV").textContent = !V ? "" : "Teste da contagem barata (só compara, não muda nada): " + (V.n || 0) + " comparações hoje · " + (V.iguais || 0) + " iguais · " + (V.perto || 0) + " com diferença de até 1 · maior diferença " + (V.dif_max || 0) + " · " + (V.n ? f(V.paginas / V.n, 1) : "–") + " páginas por contagem" + (V.erros ? " · " + V.erros + " erros (" + V.ultimo_erro + ")" : ""); }
    $("jvC").innerHTML = jvChart(F === "ao_vivo" ? Object.assign({}, E.curva, { detentores: ((r.detentores || {}).regra || {}).curva }) : E.curva);
    table("jvA", ["Decisão", "Tokens", "Medidos", "Subiu", "Dobrou", "−30% antes", "Média", "SOL (0,1/entrada)"], ["entrar", "esperar", "evitar"].map((k) => { const g = A[k] || {};
      return [jvTag(k), String(g.n || 0), String(g.medidos || 0), g.acerto == null ? "–" : g.acerto + "%", String(g.dobrou || 0), String(g.stop || 0), g.media_pct == null ? "–" : pc(g.media_pct), sg(g.sol || 0)]; }), "Nada ainda.");
    table("jvB", ["Chance de \"entrar\"", "Tokens", "Subiram"], (E.calibracao || []).map((b) => [esc(b.faixa), String(b.n), b.subiu_pct + "%"]), "Aparece quando houver tokens medidos.");
    if (F !== "ao_vivo") { jvPastTable(r.linhas || []); return; }
    table("jvT", ["Hora", "Token", "Tipo", "Idade", "Jev", "Chances", "Nota / armadilha", "Regra", "Preço 1 / 5 / 10 / 25 min", "Pico", "Detentores", "Resultado"], (r.linhas || []).map((x) => { const j = x.jev || {};
      const dec = j.pendente ? '<span class="dim">perguntando…</span>' : j.erro ? '<span class="down" title="' + esc(j.erro) + '">erro</span>' : jvTag(j.acao) + (j.ms ? "<small>" + j.ms + " ms</small>" : "");
      return [dt(x.t), pfM(x.mint, x.symbol), x.kind === "lancamento" ? "lançamento" : esc((x.names || []).join(", ")), bxAge(x), dec, j.acao ? jvProb(j) : "–",
        j.acao ? (j.qualidade == null ? "–" : f(j.qualidade, 1) + "/4") + "<small>armadilha " + (j.armadilha == null ? "–" : Math.round(j.armadilha * 100) + "%") + "</small>" : "–",
        x.kind === "lancamento" ? '<span class="dim">só estudo</span>' : x.entrou_regra ? '<span class="tag win">entrou</span>' : '<span class="dim">não entrou</span>',
        bxMarks(x), x.peak_pct == null ? "–" : pc(x.peak_pct) + (x.peak_s ? "<small>aos " + hms(x.peak_s) + "</small>" : ""), bxHold(x), x.res == null ? '<span class="dim">medindo</span>' : pc(x.res)]; }),
      r.chave ? "Ainda nenhum sinal analisado pelo Jev neste período." : "Cole a chave do Jev em Administração → Chaves do sistema.");
  }
  // 0.32.84 (pedido do dono): estudo do passado — o Jev analisa os casos guardados desde o início
  const JV_FONTE = { bruxo: "Aba do Bruxo", explorar: "Explorar", base: "Base (lançamento)" };
  function jvPast(P, chave) {
    const b = $("jvPOn"); if (!b) return;
    b.classList.toggle("on", !!P.on); b.classList.toggle("off", !P.on); b.setAttribute("aria-checked", P.on ? "true" : "false");
    b.textContent = P.on ? "Ligado" : "Desligado";
    $("jvPSub").textContent = !chave ? "precisa da chave do Jev (Administração → Chaves do sistema)" : (P.on ? "rodando" : "parado") + (P.msg ? " · " + P.msg : "");
    const fe = P.feitos || {}, to = P.total || {};
    kpis("jvPK", Object.keys(P.fontes || JV_FONTE).map((k) => [JV_FONTE[k] || k, String(fe[k] || 0), to[k] ? "de " + to[k] + " casos guardados" + (to[k] ? " · " + Math.min(100, Math.round((fe[k] || 0) / to[k] * 100)) + "%" : "") : "aguardando leitura", "hit"])
      .concat([["Perguntas hoje", String(P.calls_dia || 0), "limite " + (P.limite_dia || 0) + "/dia" + (P.erros ? " · " + P.erros + " erros" : "") + (P.ultimo_erro ? " · " + esc(P.ultimo_erro) : ""), "tr"]]));
  }
  function jvPastTable(L) {
    const rs = (x) => { const R = x.res_all || {}; return Object.keys(R).sort((a, b) => +a - +b).map((k) => k + " min " + pc(R[k])).join("<br>") || "–"; };
    table("jvT", ["Hora", "Fonte", "Token", "Jev", "Chances", "Nota / armadilha", "Nossa regra", "Resultado (com taxas)", "Pico", "Na saída escolhida"], L.map((x) => { const j = x.jev || {};
      return [dt(x.t), esc(JV_FONTE[x.fonte] || x.fonte || ""), pfM(x.mint, x.symbol), j.acao ? jvTag(j.acao) : '<span class="down">erro</span>', j.acao ? jvProb(j) : "–",
        j.acao ? (j.qualidade == null ? "–" : f(j.qualidade, 1) + "/4") + "<small>armadilha " + (j.armadilha == null ? "–" : Math.round(j.armadilha * 100) + "%") + "</small>" : "–",
        x.regra == null ? '<span class="dim">–</span>' : x.regra ? '<span class="tag win">entraria</span>' : '<span class="dim">não</span>', rs(x), x.pico == null ? "–" : pc(x.pico), x.res == null ? "–" : pc(x.res)]; }),
      "Nenhum caso passado analisado ainda. Ligue \"Estudar o passado\" acima.");
  }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("#jvNow")) loadJev();
    const b = e.target.closest("#jvPOn"); if (!b) return;
    const on = b.getAttribute("aria-checked") !== "true";
    const r = await BB.api("/api/pump/jev/passado", { body: { on } });
    if (r.error) toast(r.error); loadJev();
  });
  document.addEventListener("change", (e) => { if (["jvH", "jvX", "jvF", "jvHM", "jvHG", "jvHS"].includes(e.target.id)) loadJev(); });
  let BX_T = null;
  // 0.32.81 (pedido do dono): atualizar a tela sozinho liga/desliga e o tempo é escolhido (fica neste navegador)
  const BXR = { on: true, s: 20 };
  try { const v = JSON.parse(localStorage.getItem("pf_bx_ref") || "null"); if (v) { BXR.on = v.on !== false; BXR.s = Math.min(600, Math.max(5, +v.s || 20)); } } catch (e) { /* sem armazenamento */ }
  function bxRefUi() {
    const b = $("bxAuto"); if (!b) return;
    b.classList.toggle("on", BXR.on); b.classList.toggle("off", !BXR.on); b.setAttribute("aria-checked", BXR.on ? "true" : "false");
    b.textContent = BXR.on ? "Ligado" : "Desligado";
    if (document.activeElement !== $("bxEvery")) $("bxEvery").value = BXR.s;
  }
  function bxRefSave() { try { localStorage.setItem("pf_bx_ref", JSON.stringify(BXR)); } catch (e) { /* só não lembra */ } }
  function bxSchedule() { clearTimeout(BX_T); if (BXR.on) BX_T = setTimeout(() => { if (VIEW === "bruxo") loadBruxo(); }, BXR.s * 1000); }
  document.addEventListener("click", (e) => {
    if (e.target.closest("#bxAuto")) { BXR.on = !BXR.on; bxRefSave(); bxRefUi(); bxSchedule(); }
    if (e.target.closest("#bxNow")) loadBruxo();
  });
  document.addEventListener("change", (e) => {
    if (e.target.id !== "bxEvery") return;
    BXR.s = Math.min(600, Math.max(5, Math.round(+e.target.value || 20))); e.target.value = BXR.s; bxRefSave(); bxRefUi(); bxSchedule();
  });
  async function loadBruxo() {
    const r = await BB.api("/api/pump/bruxo"); if (r.error || !$("bxSig")) return;
    const R = r.resultado || {}, S = r.estudo || {}, B = r.media_inicial || {};
    $("bxSub").textContent = (r.on ? "LIGADA na fictícia" : "desligada (só estudando)") + (r.real ? " · também na REAL" : " · REAL desligada") + " · sinais chegam na hora pelo monitor";
    $("bxBase").textContent = "Média inicial dos tokens novos: " + (B.m1 == null ? "aprendendo (" + (B.n1 || 0) + " de 30 tokens)" : f(B.m1, 1) + " SOL/min no 1º min") + (B.m5 == null ? "" : " · " + f(B.m5, 1) + " SOL/min nos 5 primeiros");
    kpis("bxK", [["Sinais em 24 h", String((r.sinais || []).length), "compras de top trader em moeda nova", "mon"], ["Entrou", String((r.sinais || []).filter((s) => s.entrou).length), "nas últimas 24 h", "hit"],
      ["Resultado da aba", sg(R.pnl_sol || 0), (R.n || 0) + " fechadas · acerto " + (R.acerto == null ? "–" : R.acerto + "%"), "tr"], ["Abertas", String((r.abertas || []).length), "fictícia", "usr"]]);
    kpis("bxSt", [["Sinais estudados", String(S.n || 0), "acompanhados 30 min", "mon"], ["Pico típico", S.pico_mediano == null ? "–" : pc(S.pico_mediano), "mediana", "hit"],
      ["Tempo até o pico", S.tempo_ate_pico_mediano_s == null ? "–" : hms(S.tempo_ate_pico_mediano_s), "mediana", "tr"], ["Dobraram", S.dobrou_pct == null ? "–" : S.dobrou_pct + "%", (S.dobrou || 0) + " sinais · em " + (S.tempo_ate_dobrar_mediano_s == null ? "–" : hms(S.tempo_ate_dobrar_mediano_s)), "hit"],
      ["−30% antes de dobrar", S.stop_antes_pct == null ? "–" : S.stop_antes_pct + "%", (S.stop_e_depois_dobrou || 0) + " bateram −30% e DEPOIS dobraram", "usr"], ["Melhor minuto", S.melhor_minuto == null ? "–" : S.melhor_minuto + " min", "maior mediana", "mon"]]);
    $("bxTips").innerHTML = (S.dicas || []).map((d) => '<div class="decbox">' + esc(d) + "</div>").join("") || '<p class="muted small">As dicas aparecem com 15 sinais terminados.</p>';
    table("bxMk", ["Minutos depois", "Sinais", "Mediana", "Subindo"], Object.entries(S.marcas || {}).map(([m, v]) => [m + " min", String(v.n), pc(v.mediana), v.subindo + "%"]), "Ainda sem sinais terminados.");
    table("bxAge", ["Idade na compra", "Sinais", "Dobraram", "−30% antes", "Pico mediano"], Object.entries(S.por_idade || {}).map(([k, v]) => [esc(k), String(v.n), v.dobrou_pct + "%", String(v.stop_antes), pc(v.pico_mediano)]), "Ainda sem sinais terminados.");
    const F = (s) => s.filtros || {};
    table("bxSig", ["Quando", "Token", "Top trader", "Idade", "Detentores", "Ritmo", "Top 10", "Criador", "Entrou?", "Pico em 30 min", "Preço 1 / 5 / 10 / 25 min", "Depois do pico"], (r.sinais || []).map((s) => [dt(s.em), pfM(s.mint, s.symbol) +
      '<div style="margin-top:4px"><button class="btn sm primary" data-buy="' + esc(s.mint) + '" data-sym="' + esc(s.symbol || "") + '">Comprar</button></div>',
      esc((s.names || []).join(", ")) + "<small>" + s4(s.sol_traders) + " SOL</small>", bxAge(s), bxHold(s),
      F(s).flow == null ? "–" : f(F(s).flow, 1) + "<small>média " + (F(s).flow_base == null ? "–" : f(F(s).flow_base, 1)) + "</small>", F(s).top10 == null ? "–" : f(F(s).top10, 0) + "%",
      F(s).dev_pct == null ? "–" : f(F(s).dev_pct, 1) + "%", s.entrou ? '<span class="tag win">entrou</span>' : '<small class="wrapcell">' + esc(s.motivo || "–") + "</small>",
      s.peak_pct == null ? '<span class="dim">medindo</span>' : pc(s.peak_pct) + "<small>em " + hms(s.peak_s || 0) + "</small>",
      bxMarks(s), bxAfterPeak(s)]), "Nenhum top trader comprou moeda nova nas últimas 24 h.");
    table("bxWhy", ["Motivo", "Sinais"], (r.nao_entrou || []).map((x) => [esc(x.motivo), String(x.n)]), "–");
    // 0.32.59: lançamento sem trader (só estudo)
    const LN = r.lancamento || {}, LS = LN.estudo || {};
    $("lnSub").textContent = (LN.on ? "estudando" : "desligado") + " · tokens no 1º minuto de vida, sem esperar trader · nunca compra";
    kpis("lnK", [["Lançamentos estudados", String(LS.n || 0), (LN.sinais || []).length + " nas últimas 24 h", "mon"], ["Pico típico", LS.pico_mediano == null ? "–" : pc(LS.pico_mediano), "mediana", "hit"],
      ["Dobraram", LS.dobrou_pct == null ? "–" : LS.dobrou_pct + "%", (LS.dobrou || 0) + " · em " + (LS.tempo_ate_dobrar_mediano_s == null ? "–" : hms(LS.tempo_ate_dobrar_mediano_s)), "hit"],
      ["−30% antes de dobrar", LS.stop_antes_pct == null ? "–" : LS.stop_antes_pct + "%", "dos estudados", "usr"]]);
    LN_OPEN = (LN.sinais || []).filter((s) => !s.done).map((s) => ({ mint: s.mint, symbol: s.symbol }));
    if ($("lnBuyAll")) { $("lnBuyAll").textContent = "Comprar todas" + (LN_OPEN.length ? " (" + LN_OPEN.length + ")" : ""); $("lnBuyAll").disabled = !LN_OPEN.length; }
    table("lnT", ["Quando", "Token", "Idade", "Detentores", "Compra do criador", "Pico em 30 min", "Preço 1 / 5 / 10 / 25 min", "Depois do pico"], (LN.sinais || []).map((s) => [dt(s.em), pfM(s.mint, s.symbol) + ' <button class="btn sm primary" data-buy="' + esc(s.mint) + '" data-sym="' + esc(s.symbol || "") + '" data-orig="lancamento">Comprar</button>', bxAge(s), bxHold(s),
      (s.filtros || {}).dev_buy == null ? "–" : s4(s.filtros.dev_buy) + " SOL", s.peak_pct == null ? '<span class="dim">medindo</span>' : pc(s.peak_pct) + "<small>em " + hms(s.peak_s || 0) + "</small>",
      bxMarks(s), bxAfterPeak(s)]), "Nenhum lançamento estudado ainda.");
    const rows = (r.abertas || []).map((p) => ["aberta", pfM(p.mint, p.symbol), s4(p.sol_in) + " SOL", pc(p.chg_pct || 0), "–", esc((p.bruxo || {}).names ? p.bruxo.names.join(", ") : "")])
      .concat((r.trades || []).map((t) => [dt(t.closed_at), pfM(t.mint, t.symbol), s4(t.sol_in) + " SOL", sg(t.pnl_sol) + "<small>" + (t.pnl_pct == null ? "" : pc(t.pnl_pct)) + "</small>",
        t.sinal_pico == null ? "–" : pc(t.sinal_pico) + "<small>em " + hms(t.sinal_pico_s || 0) + "</small>", '<small class="wrapcell">' + esc(t.reason || "") + "</small>"]));
    table("bxTr", ["Fechou", "Token", "Investido", "Resultado", "Pico do token (30 min)", "Motivo / trader"], rows, "Nenhuma operação da aba ainda.");
    if ($("bxLast")) $("bxLast").textContent = "atualizada às " + new Date().toLocaleTimeString("pt-BR") + (BXR.on ? " · próxima em " + BXR.s + " s" : " · atualização automática desligada");
    bxRefUi(); bxSchedule();
  }

  async function loadBaseGeral() {
    loadEvo();
    loadTabReports();
    loadEqRep();
    loadBxReports();
    const r = await BB.api("/api/pump/base-geral");
    if (r.error) { $("bgSub").textContent = r.error; return; }
    // 0.32.33 (pedido do dono): aprendizado das posições — entrou/saiu na hora certa
    const PL = r.posicoes || {}, pcv = (v) => v == null ? "–" : v + "%";
    $("plSub").textContent = (PL.n || 0) + " posições fechadas analisadas · últimos 14 dias · todas as contas";
    $("plDicas").innerHTML = (PL.dicas || []).map((d) => '<div class="decbox">' + esc(d) + "</div>").join("");
    const LH = ["", "Posições", "Acerto", "Média", "Saiu cedo", "Saída certa", "Deixou na mesa (média)", "Entrou no topo"];
    const lrow = (x) => [esc(x.nome), String(x.n), pcv(x.acerto), x.media_pct == null ? "–" : pc(x.media_pct), pcv(x.saiu_cedo_pct), pcv(x.saida_certa_pct), x.na_mesa_pct == null ? "–" : "+" + f(x.na_mesa_pct, 0) + "%", x.com_antes ? pcv(x.entrou_no_topo_pct) + "<small>" + x.com_antes + " com dado</small>" : "–"];
    table("plO", LH, (PL.por_origem || []).map(lrow), "Nenhuma posição analisada ainda (começa a contar nesta versão; cada uma leva 1 h depois de fechar).");
    table("plS", LH, (PL.por_saida || []).map(lrow), "–");
    table("plR", ["Fechou", "Token", "Origem", "Saída", "Resultado", "Entrada", "Depois da saída (15/30/60 min)", "Veredito"], (PL.recentes || []).map((d) => [dt(d.closed_at), esc(d.symbol || "?"), esc(d.origem_nome || ""), esc(d.saida_tipo || ""), pc(d.pnl_pct),
      '<span class="wrapcell">' + esc(d.entrada || "") + "</span>", ["15", "30", "60"].map((k) => (d.depois || {})[k] == null ? "–" : pc((d.depois || {})[k], 0)).join(" · "), '<span class="wrapcell">' + esc(d.saida || "") + "</span>"]), "–");
    const m = r.maturidade || {}, s = r.resumo || {}, L = r.learned || {}, G = r.ghosts || {};
    $("bgSub").textContent = (s.contas || 0) + " conta(s) ensinando · " + (s.operacoes || 0) + " compras automáticas fechadas · " + (s.dias || 0) + " dia(s) de histórico";
    kpis("bgK", [["Maturidade da base", f(m.total || 0, 0) + "%", "quanto de dado já tem para decidir", "hit"],
      ["Operações na base", String(s.operacoes || 0), "acerto " + (s.acerto == null ? "–" : f(s.acerto * 100, 0) + "%") + " · " + sg(s.resultado || 0), "tr"],
      ["Resultado médio por trade", s.media_trade == null ? "–" : sg(s.media_trade), "todas as contas, já com taxas", "pnl"],
      ["Faixas", (s.bloqueadas || []).length + " bloqueadas", (s.aprendendo || 0) + " aprendendo · " + Math.max(0, (s.faixas || 0) - (s.bloqueadas || []).length - (s.aprendendo || 0)) + " ok", "mon"],
      ["Melhor regra de saída", esc(s.melhor_regra || "–"), s.melhor_por_trade == null ? "" : sg(s.melhor_por_trade) + " por trade", "pos"]]);
    $("bgParts").innerHTML = (m.partes || []).map((p) => '<div style="margin:10px 0"><div class="row" style="justify-content:space-between"><b>' + esc(p.nome) + "</b><span>" + f(p.pct, 0) + "% <span class=\"muted\">(peso " + f(p.peso * 100, 0) + "%)</span></span></div>" +
      '<div style="height:8px;border-radius:99px;background:var(--line,rgba(255,255,255,.08));margin:6px 0"><div style="height:8px;border-radius:99px;background:var(--up);width:' + Math.min(100, p.pct) + '%"></div></div><small class="muted">' + esc(p.falta) + "</small></div>").join("");
    const F = (r.fotos || []).map((x) => ({ t: new Date(x.em).getTime(), d: x.data || {} }));
    $("bgChM").innerHTML = F.length >= 2 ? lineChart(F.map((x) => ({ t: x.t, v: x.d.maturidade || 0, label: f(x.d.maturidade || 0, 0) + "% de maturidade" }))) : '<p class="muted">O gráfico aparece a partir da 2ª foto (uma a cada 30 min).</p>';
    $("bgChR").innerHTML = F.length >= 2 ? lineChart(F.map((x) => ({ t: x.t, v: x.d.media_trade || 0, label: s4(x.d.media_trade || 0) + " SOL por trade" }))) : '<p class="muted">O gráfico aparece a partir da 2ª foto (uma a cada 30 min).</p>';
    $("bgNext").innerHTML = (r.por_vir || []).length ? (r.por_vir || []).map((x) => "<p>• " + esc(x) + "</p>").join("") : '<p class="muted">Nada perto de mudar agora.</p>';
    const TT = { bloqueou: "loss", liberou: "win", melhor_regra: "sim", inicio: "neutral" };
    const rows = (r.log || []).map((x) => [esc(dt(x.em)), '<span class="tag ' + (TT[x.tipo] || "neutral") + '">' + esc(x.tipo.replace("_", " ")) + "</span>", '<span class="wrapcell" style="max-width:640px">' + esc(x.texto) + "</span>"])
      .concat((r.ajustes || []).map((x) => [esc(dt(x.em)), '<span class="tag pause">ajuste: ' + esc(x.acao) + "</span>", '<span class="wrapcell" style="max-width:640px">' + esc((x.nome ? x.nome + " · " : "") + (x.motivo || "")) + "</span>"]));
    table("bgLog", ["Quando", "O quê", "Detalhe"], rows, "O log começa na primeira foto da base (até 3 min depois de o servidor subir).");
    $("bgLSub").textContent = (L.fechadas || 0) + " operações (compras automáticas + entradas sombra: tokens chance alta barrados, medidos 15 min depois, com 4% de custo) · " + (L.bloqueios || []).length + " faixas bloqueadas · bloqueia com " + (L.min_n || 6) + "+ operações, acerto < 35% e média < −5%";
    // 0.31.84: regra nova (Wilson) só como sombra — mostra o que mudaria, sem bloquear nada
    const Wl = L.wilson || {};
    if ($("bgWil")) $("bgWil").innerHTML = "<p><b>Regra nova em teste (sombra, não bloqueia nada):</b> bloquear só quando o acerto <b>máximo provável</b> da faixa (90% de confiança) fica abaixo de " + f((Wl.max || 0.5) * 100, 0) + "% e a média é ruim. Com poucas operações o acerto real pode estar muito longe do medido (2 ganhos em 6 = entre 12% e 65%). Hoje ela <b>liberaria " + (Wl.liberaria || 0) + "</b> e <b>bloquearia " + (Wl.bloquearia || 0) + "</b> faixa(s) diferente(s) da regra atual. Você decide se troca.</p>";
    const WTAG = { igual: '<span class="muted">igual</span>', liberaria: '<span class="tag win">liberaria</span>', bloquearia: '<span class="tag loss">bloquearia</span>' };
    table("bgL", ["Número da entrada", "Faixa", "Operações", "Delas, sombra", "Acerto", "Acerto provável", "Média", "Resultado", "Rumo à confiança (30)", "Situação", "Regra nova (sombra)"], (L.faixas || []).map((x) => [esc(x.nome), esc(x.faixa), String(x.n), x.n_sombra ? '<span class="tag neutral">SOMBRA ' + x.n_sombra + "</span>" : "–", f(x.acerto * 100, 0) + "%",
      x.acerto_max == null ? "–" : f(x.acerto_min * 100, 0) + "% a " + f(x.acerto_max * 100, 0) + "%",
      (x.media_pct > 0 ? "+" : "") + f(x.media_pct, 1) + "%", sg(x.pnl_sol), f(Math.min(100, x.n / 30 * 100), 0) + "%",
      x.bloqueada ? '<span class="tag loss">bloqueada</span>' : x.n < (L.min_n || 6) ? '<span class="tag neutral">aprendendo (' + x.n + "/" + (L.min_n || 6) + ")</span>" : '<span class="tag win">ok</span>', WTAG[x.wilson] || "–"]), "Ainda sem compras automáticas fechadas.");
    table("bgS", ["Sinal", "Faixa", "Operações", "Delas, sombra", "Acerto", "Média", "Resultado"], (r.sinais || []).map((x) => [esc(x.nome), esc(x.faixa), String(x.n),
      x.n_sombra ? '<span class="tag neutral">SOMBRA ' + x.n_sombra + "</span>" : "–", f(x.acerto * 100, 0) + "%", (x.media_pct > 0 ? "+" : "") + f(x.media_pct, 1) + "%", sg(x.pnl_sol)]),
      "Ainda sem compras ou sombras com estes sinais (começam a ser anotados a partir desta versão).");
    table("bgV", ["Veredito", "Tokens medidos", "Ganhariam", "Acerto", "Média em 15 min", "Pico médio", "Picos de 50%+"], (r.veredito || []).map((x) => [esc(x.veredito), String(x.n), String(x.ganharia),
      f(x.acerto * 100, 0) + "%", pc(x.media_pct), x.pico_medio_pct == null ? "–" : pc(x.pico_medio_pct), String(x.pico_50)]), "As sombras de todos os vereditos começam a ser medidas nesta versão (15 min depois de cada token barrado).");
    if ($("bgXSub")) $("bgXSub").textContent = (r.raiox_n || 0) + " tokens com Raio-X · primeiros compradores, compras em bloco e despejo, cruzados com o que aconteceu";
    table("bgX", ["Sinal do começo do token", "Faixa", "Tokens", "Delas, sombra", "Acerto", "Média"], (r.raiox || []).map((x) => [esc(x.nome), esc(x.faixa), String(x.n),
      x.n_sombra ? '<span class="tag neutral">SOMBRA ' + x.n_sombra + "</span>" : "–", f(x.acerto * 100, 0) + "%", pc(x.media_pct)]), "Ainda sem Raio-X cruzado com resultado.");
    $("bgGSub").textContent = "desde " + (G.since ? dt(G.since) : "–") + " · " + f(r.ghost_days || 0, 1) + " dia(s) · o Ajuste automático precisa de 20+ trades e 2 dias";
    table("bgG", ["Regra de saída", "Trades", "Acerto", "Resultado", "Por trade", "Rumo aos 20 trades"], (G.variants || []).map((v) => [(v.id === G.best ? '<span class="tag win">melhor</span> ' : "") + esc(v.nome), String(v.trades || 0),
      v.win_rate == null ? "–" : f(v.win_rate * 100, 0) + "%", sg(v.pnl_sol || 0), v.trades ? s4(v.pnl_sol / v.trades) : "–", f(Math.min(100, (v.trades || 0) / 20 * 100), 0) + "%"]), "Sem trades nos fantasmas ainda.");
  }
  // 0.31.77 (pedido do dono): os pools do token (PumpSwap, Meteora…) com volume e compras × vendas de 24 h, e a média por
  // negócio — média de centavos com quase só compras é sinal de robô fazendo compras falsas (caso LILY)
  const DEX = { pumpswap: "PumpSwap", pumpfun: "pump.fun", meteora: "Meteora", meteoradbc: "Meteora DBC", raydium: "Raydium", orca: "Orca" };
  function poolsCell(P) {
    if (!P || !P.length) return "";
    return P.map((p) => { const n = (p.buys24 || 0) + (p.sells24 || 0), avg = n ? p.vol24 / n : null;
      // 0.31.93 (pedido do dono: tabela sem rolagem lateral): curto na tela; volume, par e liquidez na dica do mouse
      return '<small title="' + esc(DEX[p.dex] || p.dex || "?") + ": volume $" + f(p.vol24 || 0, 0) + " · " + (p.buys24 || 0) + " compras × " + (p.sells24 || 0) + " vendas" + esc(p.quote ? " · par com " + p.quote : "") + " · liquidez $" + f(p.liq || 0, 0) + '">' + esc(DEX[p.dex] || p.dex || "?") +
        (avg != null ? ' · <span class="' + (avg < 5 && n >= 20 ? "down" : "muted") + '">$' + f(avg, avg < 10 ? 2 : 0) + "/neg.</span>" : "") + "</small>"; }).join("");
  }
  // 0.32.124: Laboratório do Top traders; o veredito vem sempre da faixa de confiança
  // 0.32.332 (pedido do dono, 13/11/2026: "estratégia autônoma de stop de ganho, ganhou 10% saiu fora"): o que o robô decidiu em
  // cada aba e por quê. O admin vê também a conta por nível e onde a entrada perde (só mede).
  const SG_ACAO = { aplicar: ["win", "usa"], inicio: ["sim", "começo (+10%)"], manter: ["neutral", "sem alvo"] };
  const SG_FONTE = { fixo: "nível fixo escolhido por você", inicio: "sem histórico ainda: começa no +10%", aplicar: "escolhido pelo robô com o histórico",
    manter: "o histórico mostrou que, nesta aba, um alvo fixo rende menos que as suas regras", desligado: "desligado em Carteiras → Regras",
    fora: "não vale nesta aba (regras próprias)", "Explorar sem stop de ganho": "Explorar fica de fora até você ligar", "segue a fictícia": "sai junto com a fictícia (espelho)",
    "REAL sem stop de ganho próprio": "REAL sem par: chave desligada em Carteiras → REAL" };
  let SG_T = 0;
  async function loadSg(force) {
    const box = $("sgView"); if (!box || (!force && Date.now() - SG_T < 60000)) return;
    SG_T = Date.now();
    let r; try { r = await BB.api("/api/pump/stop-ganho", { quiet: true }); } catch (e) { return; }
    if (!r || r.error) { box.innerHTML = '<span class="muted small">Não carregou agora.</span>'; return; }
    const abas = r.abas || [];
    if (!abas.length) { box.innerHTML = '<p class="muted small">Ainda não há operações fictícias fechadas nos últimos ' + r.janela_dias + ' dias: toda aba começa no +' + f(r.inicial, 0) + "%.</p>"; return; }
    const tag = (a) => { const x = SG_ACAO[a.acao] || ["neutral", a.acao]; return '<span class="tag ' + x[0] + '">' + x[1] + "</span>"; };
    const conf = (a) => a.chance == null ? (a.confianca ? esc(a.confianca) : "–") : esc(a.confianca) + " · " + Math.round(a.chance * 100) + "%";
    let h = '<p class="small muted">Conta com as operações fictícias dos últimos ' + r.janela_dias + " dias de todas as contas (precisa de " + r.min_n + " em " + r.min_dias +
      " dias por aba). Ganho por operação = quantos pontos o alvo rende a mais que sem alvo, já com 1 ponto de folga para atraso e slippage. Sombras seguindo o que teria acontecido sem o alvo: <b>" +
      r.sombras_abertas + "</b> agora, " + r.sombras_feitas + " desde que o servidor ligou.</p>";
    h += '<div class="tblwrap"><table class="tbl"><thead><tr><th>Aba</th><th>Operações</th><th>Decisão</th><th>Nível</th><th>Ganho por operação</th><th>Média sem alvo</th><th>Confiança</th><th>Nesta conta</th></tr></thead><tbody>' +
      abas.map((a) => "<tr><td>" + esc(a.aba) + "</td><td>" + (a.n || 0) + " em " + (a.dias || 0) + " dias</td><td>" + tag(a) + "</td><td>" + (a.nivel == null ? "–" : "+" + f(a.nivel, 0) + "%") +
        "</td><td>" + (a.ganho == null ? "–" : pc(a.ganho)) + "</td><td>" + pc(a.media_sem) + "</td><td>" + conf(a) + "</td><td>" +
        (a.aplica ? '<span class="tag win">vale</span>' : '<span class="tag neutral" title="' + esc(SG_FONTE[a.fonte] || "") + '">não vale</span>') + "</td></tr>" +
        '<tr class="sgwhy"><td colspan="8" class="small muted">' + esc(a.motivo || "") + "</td></tr>").join("") + "</tbody></table></div>";
    const ruins = abas.flatMap((a) => (a.faixas || []).filter((x) => x.ruim).map((x) => Object.assign({ aba: a.aba }, x)));
    const det = abas.filter((a) => (a.tabela || []).length);
    if (det.length) {
      h += '<details class="sgdet"><summary>Conta por nível em cada aba</summary>' + det.map((a) => '<p class="pc-lbl">' + esc(a.aba) + "</p>" +
        '<div class="tblwrap"><table class="tbl"><thead><tr><th>Nível</th><th>Chegaram lá</th><th>Média com o alvo</th><th>Ganho por operação</th><th>Dias melhores</th></tr></thead><tbody>' +
        a.tabela.map((x) => "<tr" + (x.nivel === a.nivel ? ' class="sgsel"' : "") + "><td>+" + f(x.nivel, 0) + "%</td><td>" + f(x.chegou_pct, 0) + "%</td><td>" + pc(x.media) + "</td><td>" + pc(x.ganho) +
          "</td><td>" + x.dias_melhor + "</td></tr>").join("") + "</tbody></table></div>").join("") + "</details>";
    }
    if (ruins.length) {
      h += '<details class="sgdet"><summary>Onde a entrada perde (' + ruins.length + ')</summary><p class="small muted">Faixas com 15+ operações em 4+ dias, média de −5% ou pior mesmo com o alvo e no máximo 30% chegando lá. Com a chave acima ligada, a cópia não entra nelas (uma em cada cinco passa, para medir).</p><ul class="pc-list">' +
        ruins.slice(0, 20).map((x) => "<li><b>" + esc(x.aba) + "</b> · " + esc(x.nome) + " " + esc(x.faixa) + ": " + x.n + " operações, média " + pc(x.media) + ", " + f(x.ganhou, 0) + "% no lucro</li>").join("") + "</ul></details>";
    }
    box.innerHTML = h;
  }
  async function loadTopLab() {
    const r = await BB.api("/api/pump/top-lab", { quiet: true }); if (r.error || !$("tlK")) return;
    const fx = (x) => (x.lo == null ? "–" : f(x.lo, 1) + "% a " + f(x.hi, 1) + "%");
    const vd = (v) => '<span class="tag ' + ({ provado: "win", ruim: "loss", promissor: "sim", "pode estar barrando ganhos": "pause", "filtro ajudou": "win" }[v] || "neutral") + '">' + esc(v) + "</span>";
    kpis("tlK", [["Resultado", pc(r.pct), sg(r.saldo_sol, "") + " SOL em " + r.trades + " trades", "pnl"], ["Dias com trades", String(r.dias), "faixa de confiança pede 5", "tr"],
      ["Sem os 3 maiores", sg(r.sem_top3_sol, ""), "os 3 maiores somam " + s4(r.top3_sol) + " SOL", "hit"], ["Faixa por trade", fx(r.ci), "com 95% de confiança", "pnl"]]);
    $("tlR").textContent = r.leitura || "";
    // 0.32.275 (pedido do dono): o acerto sozinho engana; ganho médio × perda médio, o acerto que empata e a média por cópia
    $("tlPay").innerHTML = "";
    if (r.trades) {
      const ac = Math.round((r.traders || []).reduce((a, x) => a + x.acerto * x.trades, 0) / r.trades);
      $("tlPay").innerHTML = "Nesta aba: acerto <b>" + ac + "%</b> · ganho médio <b class=\"up\">+" + f(r.ganho_med_pct, 1) + "%</b> · perda média <b class=\"down\">−" + f(r.perda_med_pct, 1) +
        "%</b> → para empatar precisa de <b>" + (r.acerto_empate == null ? "–" : r.acerto_empate + "%") + "</b> de acerto · média por cópia <b>" + pc(r.por_copia_pct) +
        "</b>. A tabela vem ordenada pela média por cópia (o que de fato dá resultado), não pelo acerto.";
    }
    // 0.32.328: liga de candidatos (vagas pelo resultado de quem copia)
    const lg = r.liga || {};
    if ($("tlLiga")) $("tlLiga").innerHTML = !lg.ligada ? '<span class="muted">Liga desligada: as vagas seguem a ordem do ranking.</span>'
      : lg.comprovados == null ? '<span class="muted">A liga monta a lista na próxima atualização do ranking (até 10 min).</span>'
      : '<span class="tag win">' + lg.comprovados + " comprovados</span> <span class=\"tag neutral\">" + lg.em_teste + " em teste</span> <span class=\"tag loss\">" + lg.rebaixados + " fora</span>" +
        ((lg.fora || []).length ? '<ul class="tlfora">' + lg.fora.map((x) => "<li>" + pfW(x.wallet, {}) + " · " + esc(x.motivo) + "</li>").join("") + "</ul>" : "");
    const regra = (x) => { const g = x.regra || {}; if (!g.n && !(g.real || g.ficticia)) return '<span class="muted">–</span>';
      return g.real ? '<span class="tag pause" title="' + esc(g.real) + '">' + (/sem base/.test(g.real) ? "sem base (" + g.n + ")" : "fora da REAL") + "</span>" : '<span class="tag win">copia na REAL</span>'; };
    table("tlT", ["Trader", "Veredito", "Média por cópia", "Acerto", "Ganho médio", "Perda média", "Empata com", "Fator", "Saldo", "Trades", "Regra", ""], (r.traders || []).map((x) => [pfW(x.wallet, {}), vd(x.veredito),
      "<b>" + pc(x.por_copia_pct) + "</b>", x.acerto + "%", '<span class="up">+' + f(x.ganho_med_pct, 1) + "%</span>", '<span class="down">−' + f(x.perda_med_pct, 1) + "%</span>",
      x.acerto_empate == null ? "–" : '<span class="' + (x.acerto >= x.acerto_empate ? "up" : "down") + '" title="acerto que empata com esse ganho e essa perda médios">' + x.acerto_empate + "%</span>",
      x.fator == null ? "–" : '<span class="' + (x.fator >= 1 ? "up" : "down") + '" title="quanto os ganhos pagam das perdas (1 = empate)">' + f(x.fator, 2) + "</span>",
      sg(x.saldo_sol, ""), x.trades + "<small>" + x.dias + " dias</small>", regra(x),
      x.veredito === "ruim" ? '<button class="btn sm" data-tlpause="' + esc(x.wallet) + '">Pausar 48 h</button>' : ""]), "Ainda não há cópias fechadas nesta aba.");
    const op = r.opcoes || {}; $("tlO1").textContent = op.pump_size_by_trader ? "ligada" : "desligada"; $("tlO2").textContent = op.pump_size_by_score ? "ligada" : "desligada";
    table("tlL", ["Entrando depois de", "Trades", "Fictícia", "Estimada", "Diferença", "Faixa"], (r.late || []).map((x) => [x.segundos + " s", String(x.n), pc(x.ficticia_pct), pc(x.honesta_pct), pc(x.perda_pct), fx(x)]), "");
    const B = r.barradas || {};
    $("tlBS").textContent = "Cada compra barrada é acompanhada por 15 min a partir do preço de 5 s depois, com stop de 30% e 4% de custos. " + (B.prontas || 0) + " prontas · " + (B.abertas || 0) + " em acompanhamento" + (B.fora ? " · " + B.fora + " ficaram de fora por falta de vaga" : "") + ".";
    table("tlB", ["Motivo", "Veredito", "Compras", "Dias", "Ganhariam", "Média", "Faixa"], (B.motivos || []).map((x) => ['<span class="shv" title="' + esc(x.exemplo) + '">' + esc(x.motivo) + "</span>", vd(x.veredito), String(x.n), String(x.dias), String(x.ganharia), pc(x.media_pct), fx(x)]), "Nenhuma compra barrada acompanhada ainda.");
    const S = r.saidas || {}, Y = S.yours || {}, Ya = Y.trades ? Y.pnl_sol / Y.trades : null;
    $("tlGS").textContent = "Mostra todas as cópias de trader, de todas as contas. As suas regras: " + (Ya == null ? "ainda sem base" : s4(Ya) + " SOL por trade em " + Y.trades + " trades") + ". Trocar de regra é pelas Sugestões do Ajuste automático, na Base geral.";
    table("tlG", ["Regra", "Por trade", "Trades", "Acerto"], (S.variants || []).map((v) => ['<span class="shv">' + esc(v.nome) + "</span>", sg(v.avg_sol, ""), String(v.trades), v.win_rate == null ? "–" : f(v.win_rate * 100, 0) + "%"]), "Os fantasmas ainda não têm base.");
  }
  // 0.32.167 (pedido do dono: "configuração 100% igual ao Bruxo e as compras são diferentes"): moeda a moeda, por que a outra conta
  // não comprou. A diferença vem da lista de traders de cada conta, que não faz parte da configuração.
  let BD = { peer: "", h: 24, r: null };
  try { BD.h = +localStorage.getItem("pf_bdh") || 24; BD.peer = localStorage.getItem("pf_bdu") || ""; } catch (e) { /* */ }
  async function loadBuyDiff() {
    if (!$("bdU")) return;
    if (!ABC_USERS) { try { ABC_USERS = ((await BB.api("/api/pump/config/share-targets?cmp=1", { quiet: true })) || {}).users || []; } catch (e) { ABC_USERS = []; } }
    const ids = ABC_USERS.map((u) => u.user_id);
    if (!ids.includes(BD.peer)) BD.peer = (ABC_USERS.find((u) => /bruxo/i.test((u.nome || "") + " " + (u.email || ""))) || ABC_USERS[0] || {}).user_id || "";
    $("bdU").innerHTML = ABC_USERS.map((u) => '<option value="' + esc(u.user_id) + '"' + (u.user_id === BD.peer ? " selected" : "") + ">" + esc(u.nome || u.email) + "</option>").join("");
    document.querySelectorAll("#bdH button").forEach((b) => b.classList.toggle("on", +b.dataset.bdh === BD.h));
    if (!BD.peer) { kpis("bdK", []); $("bdNote").textContent = "Nenhum outro usuário admin para comparar."; return; }
    busy("bdK", "Comparando");
    const peer = BD.peer, r = await BB.api("/api/pump/buy-diff?peer=" + encodeURIComponent(peer) + "&horas=" + BD.h, { quiet: true });
    if (peer !== BD.peer || !$("bdK")) return;
    if (r.error) { $("bdK").innerHTML = '<div class="empty">' + esc(r.error) + "</div>"; return; }
    BD.r = r; drawBuyDiff();
  }
  function drawBuyDiff() {
    const r = BD.r, nm = esc(r.outro || "a outra conta"), n = r.n || {}, names = r.nomes || {};
    const who = (w) => w && w !== "manual" ? pfW0(w, { wallet: w }) + (names[w] ? ' <span class="muted small">' + esc(names[w]) + "</span>" : "") : "–";
    const res = (x) => x.aberta ? '<span class="muted">aberta</span>' : x.pnl_sol == null ? "–" : sg(x.pnl_sol, "") + " · " + pc(x.pnl_pct || 0);
    $("bdSub").textContent = "você × " + (r.outro || "outra conta") + " · últimas " + (BD.h >= 72 ? "72 h" : BD.h + " h") + " · carteira FICTÍCIA";
    kpis("bdK", [["As duas compraram", String(n.ambos || 0), "a mesma moeda", "hit"],
      ["Só " + nm, String(n.so_outro || 0), "moedas que você não comprou", "mon"],
      ["Só você", String(n.so_eu || 0), "moedas que " + nm + " não comprou", "tr"],
      ["Traders copiados", (r.copiados || {}).eu + " × " + (r.copiados || {}).outro, "você × " + nm, "usr"]]);
    const tr = (r.traders_so_outro || []).map((x) => [who(x.wallet), '<span class="tag neutral">só ' + nm + "</span>", '<span class="wrapcell">' + esc(x.fonte) + "</span>",
      '<span class="wrapcell">você: ' + esc(x.por_que_nao) + "</span>", /^pausado/.test(x.por_que_nao) ? '<button class="btn sm" data-bdres="' + esc(x.wallet) + '">Retomar</button>'
        : /^banido/.test(x.por_que_nao) ? "–" : '<button class="btn sm primary" data-bdadd="' + esc(x.wallet) + '">Copiar também</button>'])
      .concat((r.traders_so_eu || []).map((x) => [who(x.wallet), '<span class="tag neutral">só você</span>', '<span class="wrapcell">' + esc(x.fonte) + "</span>", '<span class="wrapcell">' + nm + ": " + esc(x.por_que_nao) + "</span>", "–"]));
    table("bdTr", ["Trader", "Quem copia", "Por que copia", "Por que a outra não copia", ""], tr, "As duas contas copiam os mesmos traders agora.");
    bdMineDraw();
    // 0.32.203 (pedido do dono): Copiar todos também retoma os pausados (banidos continuam fora)
    const nAdd = (r.traders_so_outro || []).filter((x) => !/^banido/.test(x.por_que_nao)).length;
    $("bdBS").innerHTML = "Moedas que só " + nm + " comprou" + (nAdd > 1 ? ' <button class="btn sm" data-bdadd="*" style="margin-left:8px">Copiar também os ' + nAdd + " traders dele</button>" : "");
    const row = (x) => [dt(x.t), "<b>" + esc(x.symbol) + "</b>", esc(x.aba), who(x.wallet), res(x), '<span class="wrapcell">' + esc(x.por_que_nao) + "</span>"];
    table("bdB", ["Hora", "Moeda", "Aba", "Trader", "Resultado de " + nm, "Por que você não comprou"], (r.so_outro || []).map(row), "Nenhuma moeda só de " + nm + " neste período.");
    table("bdA", ["Hora", "Moeda", "Aba", "Trader", "Seu resultado", "Por que " + nm + " não comprou"], (r.so_eu || []).map(row), "Nenhuma moeda só sua neste período.");
    $("bdNote").textContent = "O motivo de cada compra vista fica guardado na memória desde o último reinício do servidor" + (r.diag_desde ? " (" + dt(r.diag_desde) + ")" : "") + ". Compras de antes disso aparecem com o motivo da lista de traders.";
  }
  // 0.32.202 (pedido do dono): o trader adicionado pelo Copiar também saía da tabela sem aviso. Agora fica num quadro
  // "você está copiando", com Desfazer (tira da SUA lista manual; só os que entraram por este botão).
  function bdAddedGet() { try { return JSON.parse(localStorage.getItem("pf_bdadd") || "{}") || {}; } catch (e) { return {}; } }
  function bdAddedSet(o) { try { localStorage.setItem("pf_bdadd", JSON.stringify(o)); } catch (e) { /* */ } }
  async function bdAdd(w, resumeOnly) {
    const L = w === "*" ? (BD.r.traders_so_outro || []).filter((x) => !/^banido/.test(x.por_que_nao)) : (BD.r.traders_so_outro || []).filter((x) => x.wallet === w);
    const ws = L.length ? L : [{ wallet: w, por_que_nao: resumeOnly ? "pausado" : "" }];
    const nP = ws.filter((x) => /^pausado/.test(x.por_que_nao)).length;
    if (w === "*" && !confirm("Copiar os " + ws.length + " traders na SUA conta?" + (nP ? " " + nP + " estão pausados e serão retomados." : "") + " Eles passam pelos seus filtros normais.")) return;
    const A = bdAddedGet(), nm = (BD.r && BD.r.outro) || "a outra conta", names = (BD.r && BD.r.nomes) || {};
    for (const x of ws) {
      const pa = /^pausado/.test(x.por_que_nao);
      const r = await BB.api("/api/pump/wallets", { body: { wallet: x.wallet, action: pa ? "resume" : "add" } });
      if (!r.error) A[x.wallet] = { t: Date.now(), de: nm, nome: names[x.wallet] || "", retomado: pa };
    }
    bdAddedSet(A);
    toast(ws.length + (ws.length === 1 ? " trader copiado" : " traders copiados") + (nP ? " (" + nP + " retomado" + (nP > 1 ? "s" : "") + ")" : "") + ": agora você copia igual a " + nm);
    await poll(true); loadBuyDiff();
  }
  async function bdUndo(w) {
    const A = bdAddedGet(), ws = w === "*" ? Object.keys(A) : [w];
    if (!ws.length || !confirm(ws.length === 1 ? "Parar de copiar este trader? Se foi adicionado, sai da SUA lista manual; se foi retomado, volta a ficar pausado." : "Parar de copiar os " + ws.length + " traders? Os adicionados saem da SUA lista manual e os retomados voltam a ficar pausados.")) return;
    for (const x of ws) { await BB.api("/api/pump/wallets", { body: { wallet: x, action: (A[x] || {}).retomado ? "pause" : "remove" } }); delete A[x]; }
    bdAddedSet(A); toast(ws.length === 1 ? "Desfeito" : "Desfeito: " + ws.length + " traders");
    await poll(true); loadBuyDiff();
  }
  function bdMineDraw() {
    if (!$("bdMineBox")) return;
    const A = bdAddedGet(), man = new Set(((D && D.manual) || []).map(String));
    if (D && D.manual) Object.keys(A).forEach((w) => { if (!A[w].retomado && !man.has(w)) delete A[w]; });
    bdAddedSet(A);
    const L = Object.entries(A).sort((a, b) => b[1].t - a[1].t);
    $("bdMineBox").hidden = !L.length;
    if (!L.length) return;
    $("bdMineS").innerHTML = "Traders que você passou a copiar pelo Copiar também (" + L.length + ")" + (L.length > 1 ? ' <button class="btn sm" data-bdundo="*" style="margin-left:8px">Desfazer todos</button>' : "");
    table("bdMine", ["Trader", "Situação", "Desde", ""], L.map(([w, x]) => [pfW0(w, { wallet: w }) + (x.nome ? ' <span class="muted small">' + esc(x.nome) + "</span>" : ""),
      '<span class="tag win">= igual</span> <span class="wrapcell">você está copiando este trader de ' + esc(x.de) + (x.retomado ? " (estava pausado: retomado)" : "") + "</span>", dt(x.t),
      '<button class="btn sm" data-bdundo="' + esc(w) + '">Desfazer</button>']), "–");
  }
  async function loadCopyDiag() {
    const r = await BB.api("/api/pump/copy-diag"); if (r.error || !$("cdK")) return;
    const fl = r.filtros || {};
    $("cdSub").textContent = "desde o último reinício do servidor (" + f(r.desde_reinicio || 0, 1) + " h de dados) · " + (r.seguidos || 0) + " traders copiados · compra mínima do trader: " + f(fl.pump_min_trader_sol || 0, 2) + " SOL · máx. " + (fl.pump_max_open || "–") + " posições";
    kpis("cdK", [["Compras vistas", String(r.vistas || 0), "dos traders copiados", "tr"], ["Copiadas", String(r.copiadas || 0), r.vistas ? f(r.copiadas / r.vistas * 100, 0) + "% das vistas" : "–", "hit"],
      ["Não copiadas", String((r.vistas || 0) - (r.copiadas || 0)), (r.motivos || [])[0] ? "mais comum: " + esc(r.motivos[0].motivo.slice(0, 60)) : "–", "mon"]]);
    table("cdM", ["Por que não copiou", "Vezes"], (r.motivos || []).filter((m) => m.motivo !== "copiou").map((m) => ['<span class="wrapcell">' + esc(m.motivo) + "</span>", String(m.n)]),
      r.vistas ? "Copiou todas as compras vistas." : "Nenhuma compra dos traders copiados chegou ao robô neste período: eles não compraram, ou o monitor não recebeu as transações (confira Monitor ON na Visão geral).");
    table("cdT", ["Trader", "Vistas", "Copiadas", "Motivo principal"], (r.traders || []).map((x) => [pfW(x.wallet), String(x.vistas), String(x.copiadas), '<span class="wrapcell">' + esc(x.principal || "–") + "</span>"]), "–");
  }
  // 0.31.90 (pedido do dono): menu "Logs dos robôs" — os 4 logs num lugar só, guardados para ver depois
  let LOGTAB = "explorar";
  function showLogTab(tab) {
    LOGTAB = tab;
    document.querySelectorAll("#logTabs [data-logtab]").forEach((b) => b.classList.toggle("on", b.dataset.logtab === tab));
    document.querySelectorAll("[data-logpane]").forEach((p) => { p.hidden = p.dataset.logpane !== tab; });
    if (tab === "explorar") loadExLog(); else loadRobotLog(tab);
    loadRobotDays(tab);
  }
  // 0.31.94 (pedido do dono): calls quentes pela blockchain
  let CL_T = null;
  async function loadCalls() {
    const r = await BB.api("/api/pump/calls"); if (r.error || !$("clT")) return;
    const A = r.agora || [], C = r.callers || [], V = r.por_veredito || [];
    const PVc = { "chance alta": "win", "possível": "neutral", "fraco": "pause", "lixo": "loss" };
    kpis("clK", [["Calls na última hora", String(A.length), (r.total || 0) + " guardadas", "mon"], ["Chance alta agora", String(A.filter((x) => x.veredito.verdict === "chance alta").length), "veredito da call", "hit"],
      ["Calls medidas", String(r.medidas || 0), "resultado de quem seguiu em 15 min", "tr"], ["Callers com nota", String(C.filter((x) => x.nota != null).length), "5+ calls medidas", "usr"]]);
    table("clT", ["Token", "Caller", "Veredito", "Há", "Caller pagou", "MC na call", "Desde a entrada", "Pico", "Caller vendeu"], A.map((x) => [pfM(x.mint, x.symbol) +
      '<div style="margin-top:4px"><button class="btn sm primary" data-buy="' + esc(x.mint) + '" data-sym="' + esc(x.symbol || "") + '">Comprar</button></div>',
      pfW(x.wallet) + "<small>" + esc(x.label || "") + " · " + esc(x.fonte || "") + (x.caller != null ? " · nota " + f(x.caller, 0) : "") + "</small>",
      '<span class="tag ' + (PVc[x.veredito.verdict] || "neutral") + '">' + esc(x.veredito.verdict) + " " + x.veredito.chance + '%</span><small class="wrapcell">' + (x.veredito.why || []).map(esc).join(" · ") + "</small>",
      hms(Date.now() / 1000 - x.t), s4(x.sol) + " SOL", x.mcap_sol != null ? f(x.mcap_sol, 0) + " SOL" : "–", x.agora_pct == null ? '<span class="dim">aguardando 1 min</span>' : pc(x.agora_pct),
      x.pico == null ? "–" : pc(x.pico), x.despejo_s != null ? '<span class="down">despejou em ' + hms(x.despejo_s) + "</span>" : x.venda_s != null ? "vendeu parte em " + hms(x.venda_s) : "–"]),
      "Nenhuma call na última hora (as carteiras acompanhadas não compraram).");
    table("clC", ["Caller", "Calls", "Medidas", "Acerto de quem segue", "Média 15 min", "Picos 50%+", "Despeja", "Nota"], C.map((x) => [pfW(x.wallet) + "<small>" + esc(x.label || "") + " · " + esc(x.fonte || "") + "</small>",
      String(x.calls), String(x.medidas), x.acerto == null ? "–" : f(x.acerto * 100, 0) + "%", x.media_pct == null ? "–" : pc(x.media_pct), String(x.picos50 || 0),
      f(x.despejo_pct || 0, 0) + "%", x.nota == null ? '<span class="dim">aprendendo</span>' : "<b>" + f(x.nota, 0) + "</b>"]), "Ainda sem calls.");
    table("clV", ["Veredito na hora da call", "Calls medidas", "Acerto", "Média 15 min"], V.map((x) => [esc(x.veredito), String(x.n), f(x.acerto * 100, 0) + "%", pc(x.media_pct)]), "Ainda sem calls medidas (15 min depois da primeira).");
    clearTimeout(CL_T); CL_T = setTimeout(() => { if (VIEW === "calls") loadCalls(); }, 20000);
  }
  // 0.31.91 (pedido do dono): aprendizado dos logs — resumo de cada dia, sem prazo
  async function loadRobotDays(mod) {
    if (!$("rd_" + mod)) return;
    const r = await BB.api("/api/pump/robot-log/dias?modulo=" + mod); if (r.error) return;
    const T = r.tendencia || {}, tr = document.querySelector('[data-rdtr="' + mod + '"]');
    if (tr) tr.innerHTML = T.dias ? "<p>Em <b>" + T.dias + " dia(s)</b> registrados: " + T.entradas_total + " entrada(s), média de " + f(T.entradas_media_dia, 1) + " por dia, " + T.dias_sem_entrada + " dia(s) sem nenhuma entrada." + (T.motivo_principal ? " O que mais barrou no período todo: <b>" + esc(T.motivo_principal) + "</b>." : "") + "</p>" : "<p>O primeiro resumo aparece no dia seguinte ao primeiro registro (dias fechados, em UTC).</p>";
    table("rd_" + mod, ["Dia", "Registros", "Analisados", mod === "copia" ? "Copiou" : "Entrou", "O que mais barrou", "Outros motivos"], (r.dias || []).map((d) => { const x = d.data || {}, M = x.motivos || [];
      return [esc(String(d.dia || "").split("-").reverse().join("/")), String(x.registros || 0), String(x.analisados || 0) + (x.sem_preco ? "<small>" + x.sem_preco + " sem preço</small>" : ""),
        (x.entradas ? '<b class="up">' + x.entradas + "</b><small>" + (x.nomes || []).slice(0, 5).map(esc).join(", ") + "</small>" : "0"),
        M[0] ? '<span class="wrapcell">' + esc(M[0].motivo) + " (" + f(M[0].pct, 0) + "%)</span>" : "–",
        '<span class="wrapcell">' + M.slice(1, 4).map((m) => esc(m.motivo) + " (" + f(m.pct, 0) + "%)").join("<br>") + "</span>"]; }), "Ainda sem dias fechados.");
  }
  // 0.31.89 (pedido do dono): o mesmo log de análise para os outros robôs (cópia de traders, Base, Maiores traders)
  const RLH = { copia: 24, base: 24, elite: 24, calls: 24 };
  async function loadRobotLog(mod) {
    const box = document.querySelector('[data-rlog="' + mod + '"]'); if (!box) return;
    const r = await BB.api("/api/pump/robot-log?modulo=" + mod + "&horas=" + RLH[mod]); if (r.error) { box.innerHTML = '<p class="muted">' + esc(r.error) + "</p>"; return; }
    const R = r.resumo || {}, B = r.blocos || [], M = R.motivos || [], top = M[0], h = RLH[mod];
    document.querySelectorAll('[data-rlh^="' + mod + ':"]').forEach((b) => b.classList.toggle("on", +b.dataset.rlh.split(":")[1] === h));
    const item = mod === "copia" ? "compras de traders" : mod === "elite" ? "sinais" : "tokens";
    box.innerHTML = '<div class="help"><p><b>Diagnóstico:</b> ' + (R.ligado === false ? "este robô está <b>DESLIGADO</b> nesta conta. " : "") +
      (B.length ? "em " + h + " h o robô analisou " + (R.analisados || 0) + " " + item + " e " + (mod === "copia" ? "copiou " : "comprou ") + (R.entradas || 0) + ((R.nomes || []).length ? " (" + R.nomes.slice(0, 8).map(esc).join(", ") + ")" : "") + ". " +
        (top ? "O que mais barrou: <b>" + esc(top.motivo) + "</b> (" + f(top.pct, 0) + "% das recusas)." : "") : "ainda sem registros (o log começa nesta versão).") + "</p>" +
      ((R.dicas || []).length ? "<p><b>O que dá para ajustar:</b></p><ul>" + R.dicas.map((d) => "<li>" + esc(d) + "</li>").join("") + "</ul>" : "") + "</div>" +
      '<div class="grid2"><div><h4>Por que não ' + (mod === "copia" ? "copiou" : "comprou") + '</h4><div class="tbl-wrap"><table id="rlM_' + mod + '" class="daytbl"></table></div></div>' +
      '<div><h4>A cada 5 min</h4><div class="tbl-wrap tall"><table id="rlB_' + mod + '" class="daytbl"></table></div></div></div>';
    table("rlM_" + mod, ["Motivo", "Vezes", "% das recusas"], M.map((m) => ['<span class="wrapcell">' + esc(m.motivo) + "</span>", String(m.n), f(m.pct, 0) + "%"]), "Nenhuma recusa no período.");
    table("rlB_" + mod, ["Quando", "Analisou", "Entrou", "Principal motivo", "Exemplos"], B.map((b) => [dt(b.em), String(b.analisados || 0), (b.entrou || []).length ? '<b class="up">' + b.entrou.map(esc).join(", ") + "</b>" : "–",
      '<span class="wrapcell">' + esc(b.gargalo || "–") + "</span>", '<span class="wrapcell">' + (b.itens || []).slice(0, 4).map((x) => esc(x.s) + ": " + esc(x.motivo)).join("<br>") + "</span>"]), "Ainda sem registros.");
  }
  // 0.32.64 (pedido do dono): clicar em "Chance alta" abre os tokens, um por linha, com o que aconteceu com cada um
  async function openChance() {
    $("chaMT").textContent = "Chance alta · últimas " + EXLOGH + " h";
    $("chaMS").textContent = "carregando…"; $("chaMB").innerHTML = ""; $("chaM").hidden = false; $("chaMX").focus();
    const r = await BB.api("/api/pump/explore/chance-alta?horas=" + EXLOGH);
    if (r.error) { $("chaMS").textContent = r.error; return; }
    const R = r.resumo || {}, L = r.tokens || [];
    $("chaMS").textContent = R.tokens + " tokens diferentes (o cartão soma as vezes em cada lista de 5 min) · " + R.entrou + " comprados · " + R.barrados + " barrados";
    const res = (x) => !x.op ? "–" : (x.op.aberta ? '<span class="tag">aberta</span> ' : "") + (x.op.pnl_pct == null ? "–" : pc(x.op.pnl_pct)) +
      (x.op.pnl_sol != null ? "<small>" + sg(x.op.pnl_sol) + " SOL</small>" : "") + (x.op.saiu ? '<small class="wrapcell">' + esc(x.op.saiu) + "</small>" : "") + (x.op.hold_s != null ? "<small>" + hms(x.op.hold_s) + "</small>" : "");
    $("chaMB").innerHTML = '<div class="kpis" id="chaK"></div>' +
      (R.motivos && R.motivos.length ? '<p class="muted small" style="margin:8px 0">O que mais barrou: ' + R.motivos.map((m) => esc(m.motivo) + " (" + m.n + ")").join(" · ") + "</p>" : "") +
      '<div class="tbl-wrap"><table id="chaT" class="daytbl"></table></div>' +
      '<p class="muted small">Agora = variação desde que o robô viu o token (preço atual). Pico e 15 min = medição das sombras (token barrado acompanhado 15 min; "ganharia" = acima de +4%, as taxas). Tokens comprados mostram o resultado da operação fictícia.</p>';
    kpis("chaK", [["Tokens", String(R.tokens || 0), (R.entrou || 0) + " comprados · " + (R.barrados || 0) + " barrados", "tr"],
      ["Subiram desde que viu", R.com_preco ? R.subiram_agora + " de " + R.com_preco : "–", R.media_agora_pct == null ? "sem preço" : "média " + pc(R.media_agora_pct), "hit"],
      ["Em 15 min (barrados)", R.medidos_15 ? R.ganhariam_15 + " de " + R.medidos_15 + " ganhariam" : "–", R.media_15_pct == null ? "medindo" : "média " + pc(R.media_15_pct), "mon"],
      ["Pico de +50%", String(R.pico_50 || 0), "nos primeiros 15 min", "pnl"]]);
    table("chaT", ["Visto", "Token", "Listas", "Decisão", "Agora", "Pico / 15 min", "Curva · holders · idade", "Resultado"], L.map((x) => [
      dt(x.first_em) + (x.visto_s ? "<small>por " + hms(x.visto_s) + "</small>" : ""),
      pfM(x.mint, x.symbol) + ' <button class="btn sm primary" data-buy="' + esc(x.mint) + '" data-sym="' + esc(x.symbol || "") + '">Comprar</button>' + (x.graduou ? "<small>graduado</small>" : ""),
      String(x.listas || 0),
      x.entrou ? '<b class="up">comprou</b>' : '<span class="wrapcell">' + esc(x.motivo || "barrado") + "</span>",
      x.agora_pct == null ? "–" : pc(x.agora_pct),
      (x.pico15_pct == null ? "–" : pc(x.pico15_pct)) + " / " + (x.ret15_pct == null ? '<span class="dim">medindo</span>' : pc(x.ret15_pct)),
      [x.curva_pct == null ? null : f(x.curva_pct, 0) + "% curva", x.holders == null ? null : x.holders + " holders", x.idade_min == null ? null : hms(x.idade_min * 60)].filter(Boolean).join(" · ") || "–",
      res(x)]), "Nenhum token com chance alta no período.");
  }
  document.addEventListener("click", (e) => {
    if (e.target.closest("[data-chance]")) { e.preventDefault(); openChance(); }
    if (e.target.closest("#chaMX")) $("chaM").hidden = true;
  });
  // 0.31.88 (pedido do dono): log de análise do Explorar — o que o robô fez em cada lista e por que não comprou
  let EXLOGH = 24;
  async function loadExLog() {
    if (!$("exLogC")) return;
    const r = await BB.api("/api/pump/explore/log?horas=" + EXLOGH); if (r.error) { $("exLogSub").textContent = r.error; return; }
    const R = r.resumo || {}, C = r.ciclos || [], M = R.motivos || [];
    document.querySelectorAll("[data-exlogh]").forEach((b) => b.classList.toggle("on", +b.dataset.exlogh === EXLOGH));
    const top = M[0];
    $("exLogDiag").innerHTML = "<p><b>Diagnóstico:</b> " + (!R.ligado ? "a entrada automática do Explorar está <b>DESLIGADA</b> nesta conta. " : "") +
      (R.lista_erro ? "a lista do Explorar está com erro: " + esc(R.lista_erro) + ". " : "") +
      (C.length ? "em " + EXLOGH + " h o robô analisou " + C.length + " listas, " + R.analisados + " tokens (" + R.chance_alta + " com chance alta) e comprou " + (R.entradas || []).length + " token(s)" + ((R.entradas || []).length ? " (" + R.entradas.slice(0, 8).map(esc).join(", ") + ")" : "") + ". " +
        (R.sem_preco ? R.sem_preco + " ficaram sem análise por não ter preço recente (o robô só analisa token com preço lido há até 30 s). " : "") +
        (top ? "O que mais barrou: <b>" + esc(top.motivo) + "</b> (" + f(top.pct, 0) + "% das recusas)." : "")
        : "ainda sem listas registradas (o log começa nesta versão; a 1ª aparece em até 5 min).") + "</p>";
    kpis("exLogK", [["Listas analisadas", String(C.length), "a cada 5 min", "mon"], ["Tokens analisados", String(R.analisados || 0), (R.sem_preco || 0) + " sem preço recente", "tr"],
      ["Chance alta", String(R.chance_alta || 0), '<a href="#" data-chance="1">o veredito liberou · ver os tokens</a>', "hit"], ["Compras", String((R.entradas || []).length), (R.entradas || []).slice(0, 3).map(esc).join(", ") || "nenhuma", "pnl"]]);
    table("exLogM", ["Motivo", "Vezes", "% das recusas"], M.map((m) => ['<span class="wrapcell">' + esc(m.motivo) + "</span>", String(m.n), f(m.pct, 0) + "%"]), "Nenhuma recusa no período.");
    table("exLogF", ["Filtro que barrou", "Tokens medidos", "Ganhariam", "Média em 15 min", "Picos 50%+"], (r.filtros || []).slice(0, 15).map((x) => ['<span class="wrapcell">' + esc(x.motivo) + "</span>", String(x.n) + (x.chance_alta ? "<small>" + x.chance_alta + " chance alta</small>" : ""),
      x.ganhariam + " (" + f(x.acerto * 100, 0) + "%)", pc(x.media_pct), String(x.pico_50)]), "As sombras ainda estão sendo medidas (15 min depois de cada token barrado).");
    table("exLogC", ["Lista de", "Na lista", "Analisados", "Sem preço", "Chance alta", "Comprou", "Principal motivo", "Chance alta barrados"], C.map((c) => [dt(c.em), String(c.na_lista || 0), String(c.analisados || 0), String(c.sem_preco || 0), String(c.chance_alta || 0),
      (c.entrou || []).length ? '<b class="up">' + c.entrou.map(esc).join(", ") + "</b>" : "–", '<span class="wrapcell">' + esc(c.gargalo || "–") + "</span>",
      '<span class="wrapcell">' + (c.chance_alta_barrados || []).slice(0, 6).map((x) => esc(x.symbol || "?") + ": " + esc(x.motivo)).join("<br>") + "</span>"]), "Ainda sem listas registradas.");
  }
  // 0.32.528 (pedido do dono, 28/11: "tela do admin com rolagem quase infinita; Helius e Solana Tracker abrem todas as chaves de
  // uma vez"): abas (Usuários, Chaves do sistema, Status geral, Uso das APIs) e, no uso das APIs, uma linha por API que abre as
  // chaves dela. A linha da API mostra a chave MAIS perto do limite (é ela que estoura primeiro) e a soma das chamadas.
  let ADMT = (() => { try { return localStorage.getItem("pf_admt") || "usuarios"; } catch (e) { return "usuarios"; } })();
  const API_OPEN = new Set();
  function admTab(t) {
    ADMT = ["usuarios", "chaves", "status", "apis"].includes(t) ? t : "usuarios";
    try { localStorage.setItem("pf_admt", ADMT); } catch (e) { /* */ }
    document.querySelectorAll("#admTabs [data-admt]").forEach((b) => { const on = b.dataset.admt === ADMT; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    document.querySelectorAll("[data-admp]").forEach((c) => { c.hidden = c.dataset.admp !== ADMT; });
  }
  function admBadge(id, txt, cls) { const e = $(id); if (!e) return; e.textContent = txt == null ? "" : String(txt); e.className = cls || ""; }
  document.addEventListener("click", (e) => {
    const t = e.target.closest("#admTabs [data-admt]"); if (t) { admTab(t.dataset.admt); return; }
    const g = e.target.closest("[data-apig]");
    if (g) { const k = g.dataset.apig; API_OPEN.has(k) ? API_OPEN.delete(k) : API_OPEN.add(k); apiDraw(); return; }
    if (e.target.closest("#apiUAll")) { const all = API_LAST && API_LAST.groups.every((x) => x.L.length < 2 || API_OPEN.has(x.k));
      (API_LAST ? API_LAST.groups : []).forEach((x) => { if (x.L.length > 1) all ? API_OPEN.delete(x.k) : API_OPEN.add(x.k); }); apiDraw(); }
  });
  document.addEventListener("keydown", (e) => { const g = e.target.closest && e.target.closest("[data-apig]"); if (g && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); g.click(); } });
  let API_LAST = null;
  async function loadApiUsage() {
    const r = await BB.api("/api/admin/api-usage"); if (r.error || !$("apiU")) return;
    const by = {}, order = [];
    (r.apis || []).forEach((x) => { const k = String(x.api || "?"); if (!by[k]) { by[k] = []; order.push(k); } by[k].push(x); });
    const hi = (x) => Math.max(+x.pct_mes || 0, +x.pct_projecao || 0, +x.pct_min || 0);
    const groups = order.map((k) => { const L = by[k].slice().sort((a, b) => hi(b) - hi(a) || (b.mes || 0) - (a.mes || 0)); const V = L.filter((x) => !x.antigo);   // 0.32.545: o contado antes de separar por chave não soma nem é "a mais usada"
      return { k, L, top: V[0] || L[0], hi: hi(V[0] || L[0]), mes: V.reduce((a, x) => a + (+x.mes || 0), 0), usadas: V.filter((x) => (x.mes || 0) > 0).length, nk: V.length }; });
    groups.sort((a, b) => b.hi - a.hi || b.mes - a.mes);
    API_LAST = { groups };
    apiDraw();
  }
  function apiDraw() {
    const el = $("apiU"); if (!el || !API_LAST) return;
    const G = API_LAST.groups;
    const bar = (p) => p == null ? '<span class="muted">sem limite</span>' : '<span class="apibar ' + (p >= 80 ? "down" : p >= 50 ? "warn" : "up") + '"><span class="trk"><i style="width:' + Math.min(100, Math.max(2, +p)) + '%"></i></span><b>' + f(p, 0) + "%</b></span>";
    const cells = (x, mes) => '<td data-l="Chamadas no mês" class="num">' + f(mes == null ? x.mes : mes, 0) + '</td><td data-l="Limite/mês" class="num">' + (x.limite_mes ? f(x.limite_mes, 0) : "–") + '</td><td data-l="Uso do mês">' + (x.antigo ? '<span class="muted">não conta</span>' : bar(x.pct_mes)) +
      '</td><td data-l="Mês fecha em">' + (x.limite_mes ? bar(x.pct_projecao) : "–") + '</td><td data-l="Pico/min hoje" class="num">' + (x.pico_min ?? "–") + (x.limite_min ? '<span class="muted"> / ' + f(x.limite_min, 0) + "</span>" : "") + '</td><td data-l="Uso por minuto">' + (x.antigo ? '<span class="muted">–</span>' : bar(x.pct_min)) + "</td>";
    const head = "<thead><tr><th>API</th><th>Chamadas no mês</th><th>Limite grátis/mês</th><th>Uso do mês</th><th>O mês fecha em</th><th>Pico por minuto</th><th>Uso por minuto</th></tr></thead>";
    if (!G.length) { el.innerHTML = head + '<tbody><tr><td class="empty" colspan="7">Ainda sem chamadas contadas.</td></tr></tbody>'; return; }
    el.innerHTML = head + G.map((g) => {
      const multi = g.L.length > 1, open = multi && API_OPEN.has(g.k), lvl = g.hi >= 80 ? "down" : g.hi >= 50 ? "warn" : "up";
      const name = '<span class="apidot ' + lvl + '"></span><b>' + esc(g.k) + "</b>" + (multi ? '<span class="apin">' + g.nk + " chaves" + (g.usadas < g.nk ? " · " + g.usadas + " em uso" : "") + "</span>" : (g.top.chave ? '<span class="apin">' + esc(g.top.chave) + "</span>" : ""));
      const row = '<tr class="apig' + (multi ? " multi" : "") + (open ? " open" : "") + '"' + (multi ? ' data-apig="' + esc(g.k) + '" role="button" tabindex="0" aria-expanded="' + open + '"' : "") + '><td data-l="API">' + (multi ? '<span class="apich">▸</span>' : '<span class="apich"></span>') + name +
        (multi ? '<span class="apimax">mais usada: ' + esc(g.top.chave || "sem chave (padrão)") + "</span>" : "") + "</td>" + cells(g.top, g.mes) + "</tr>";
      return row + (open ? g.L.map((x) => '<tr class="apik' + (x.antigo ? " apiold" : "") + '"><td data-l="Chave"><span class="apich"></span>' + esc(x.chave || "sem chave (padrão)") + "</td>" + cells(x) + "</tr>").join("") : "");
    }).join("");
    const alto = G.filter((g) => g.hi >= 80), al = $("apiUAl");
    if (al) { al.hidden = !alto.length; al.innerHTML = alto.length ? "⚠️ <b>Perto do limite:</b> " + alto.map((g) => esc(g.k) + " " + f(g.hi, 0) + "%").join(" · ") : ""; }
    admBadge("admTnA", alto.length ? "⚠ " + alto.length : "", alto.length ? "down" : "");
  }
  function renderFunnel() {
    const F = (EX && EX.funnel) || null; if (!F || !$("exFunK")) return;
    kpis("exFunK", [["Tokens olhados", String(F.vistos), (F.chance_alta || 0) + " com chance alta", "tr"], ["Entraram", String(F.entrou), F.vistos ? f(F.entrou / F.vistos * 100, 0) + "% dos olhados" : "–", "hit"],
      ["Barrados", String(F.barrados), F.barrados_com_preco + " com preço para comparar", "mon"],
      ["Barrados que subiram 50%+", String(F.subiram_50), (F.cairam_30 || 0) + " caíram 30%+ · " + (F.subiram_50 > F.cairam_30 ? "o filtro pode estar barrando coisa boa" : "o filtro está barrando mais coisa ruim"), "pnl"]]);
    table("exFunM", ["Por que foi barrado", "Tokens"], (F.motivos || []).map((m) => ['<span class="wrapcell">' + esc(m.motivo) + "</span>", String(m.n)]), "Nada barrado nas últimas 24 h (ou entrada automática desligada).");
    // 0.31.92 (pedido do dono): botão Comprar ao lado do token barrado (mesmo botão e regras do Comprar da Base)
    // 0.32.22 (pedido do dono: "entrar bem cedo; a maioria subiu mas também teve queda"): pico e pior queda desde que foi visto,
    // e quanto teria dado entrar quando ele subia +10/+20/+30/+50%
    table("exFunCedo", ["Entrar quando subir", "Entradas simuladas", "Acerto", "Média por entrada (já com ~4% de taxas)", "Com 0,05 SOL cada", "Ainda abertas"],
      (F.cedo || []).map((x) => ["+" + x.gatilho + "%", String(x.entradas), x.acerto == null ? "–" : x.acerto + "%", x.media_pct == null ? "–" : pc(x.media_pct), x.soma_005 == null ? "–" : sg(x.soma_005), String(x.abertas)]),
      "Ainda sem barrados medidos (o preço ao vivo deles começou agora).");
    const ast = (b) => b.seguranca ? '<span class="tag loss" title="barrado por segurança: o automático nunca entra">nunca (segurança)</span>' : b.auto_st === "entrou" ? '<span class="tag barr">✓ AUTO entrou</span>'
      : b.auto_st ? '<span class="muted small wrapcell">' + esc(b.auto_st) + "</span>" : '<span class="muted small">abaixo do gatilho</span>';
    table("exFunUp", ["Barrado que subiu", "Agora (desde que foi visto)", "Pico", "Pior queda", "Motivo", "Automático", ""], (F.top_subiram || []).map((b) => [pfM(b.mint, b.symbol), '<span class="up">+' + f(b.chg_pct, 0) + "%</span>", b.hi == null ? "–" : pc(b.hi, 0), b.lo == null ? "–" : pc(b.lo, 0), '<span class="wrapcell">' + esc(b.motivo || "") + "</span>", ast(b),
      '<button class="btn sm primary" data-buy="' + esc(b.mint) + '" data-sym="' + esc(b.symbol || "") + '" data-orig="barrado_btn">Comprar</button>']), "Nenhum barrado subiu 50% ou mais.");
  }
  async function saveAutoCfg(body) {
    if (EX_AUTO.saving) return;
    EX_AUTO.saving = true; EX_AUTO.revision++; EX_AUTO.values = { ...body }; if (D) render(); else renderAutoState();
    try {
      const r = await BB.api("/api/pump/settings", { body: body }), errs = Object.entries(r.errors || {});
      if (r.applied && D) D.cfg = Object.assign({}, D.cfg || {}, r.applied);
      EX_AUTO.values = r.applied || {};
      toast(r.error || (errs.length ? "Não aplicado: " + errs.map((e) => e[0].replace("pump_", "") + " (" + e[1] + ")").join(", ") : "Opções das automáticas salvas."));
      await poll(true);
    } catch (e) { toast("Não foi possível salvar as automáticas: " + (e.message || "falha de conexão")); }
    finally {
      EX_AUTO.saving = false; EX_AUTO.values = {}; EX_AUTO.pending = false; EX_AUTO.revision++;
      if (VIEW === "explorar") { render(); loadAutoTrades(true); }
    }
  }
  async function loadExplore() {
    clearTimeout(EX_T); EX_T = setTimeout(() => { if (VIEW === "explorar") loadExplore(); }, 60000);
    const r = await BB.api("/api/pump/explore");
    if (r.error && !r.lists) { toast(r.error); return; }
    EX = r; renderExplore(); renderFunnel();
  }
  function renderExplore() {
    const r = EX || {};
    $("exSub").textContent = r.error ? "Solana Tracker: " + r.error : r.at ? "atualizado " + dt(r.at * 1000) + " · a cada " + Math.round(r.every_s / 60) + " min · " + r.watching + " tokens em observação para aprender" : "primeira leitura em até 5 min";
    const PV = { lixo: "loss", fraco: "neutral", "possível": "sim", "chance alta": "win" };
    const rows = EX_TAB === "movers" ? r.movers || [] : ((r.lists || {})[EX_TAB] || []);
    const usd = (v) => (v == null ? "–" : "$" + f(v, v >= 1000 ? 0 : 2));
    const pc = (v) => (v == null ? "–" : '<span class="' + (v >= 0 ? "up" : "down") + '">' + (v > 0 ? "+" : "") + f(v, 0) + "%</span>");
    const frs = (x) => !x.fresh ? '<span class="muted">…</span>' : '<span class="' + (x.fresh.pct >= (cfg().pump_ar_fresh_max_pct || 30) ? "down" : "") + '">' + x.fresh.n + " de " + x.fresh.of + "</span>";
    // 0.31.55: o motivo quebra linha (o texto longo do "aprendi com os erros" criava rolagem lateral)
    const aut = (x) => !x.auto ? "–" : (x.auto.ok ? '<span class="tag win">compra</span>' : '<span class="tag neutral">não</span>') + '<small class="wrapcell">' + esc(x.auto.motivo) + "</small>";
    table("exTbl", ["Token", "Veredito", "Automático", "Mcap", "Vol. 24 h", "Curva", "Holders", "Compras × vendas", "5 min / 1 h", "Risco", "Cart. novas", "Traders", "Boost"], rows.map((x) => [pfM(x.mint, x.symbol) +
      '<div style="margin-top:4px"><button class="btn sm primary" data-buy="' + esc(x.mint) + '" data-sym="' + esc(x.symbol || "") + '">Comprar</button></div>',
      '<span class="tag ' + (PV[x.pred.verdict] || "neutral") + '" title="' + esc((x.pred.why || []).join(" · ")) + '">' + esc(x.pred.verdict) + '</span><small class="muted">' + esc((x.pred.why || [])[0] || "") + "</small>", aut(x),
      usd(x.mcap_usd), usd(x.vol24_usd) + poolsCell(x.pools), x.curve_pct == null ? "–" : f(x.curve_pct, 0) + "%", x.holders == null ? "–" : f(x.holders, 0),
      x.pressure == null ? "–" : f(x.buys || 0, 0) + " × " + f(x.sells || 0, 0) + "<small>" + f(x.pressure, 0) + "% compras</small>", pc(x.chg_5m) + "<small>1 h " + pc(x.chg_1h) + "</small>",
      x.risk == null ? "–" : f(x.risk, 0) + "/10", frs(x), x.smart ? '<span class="up">' + x.smart + "</span>" : "0", x.boost && x.boost.active ? '<span class="tag win">ON</span>' : '<span class="tag neutral">OFF</span>']), r.error ? "Sem dados: " + esc(r.error) : "Nada nesta lista agora.");
    const cp = r.compare_auto || {};
    $("cmpSub").textContent = (cp.ganhou || 0) + " ganharam × " + (cp.perdeu || 0) + " perderam · mediana dos números do momento da compra";
    kpis("cmpK", [["Entrou no topo", String(cp.entrou_no_topo || 0), "perdas que nunca passaram de +1%", "mon"],
      ["Stop escorregou (média)", cp.stop_medio_escorregou == null ? "–" : f(cp.stop_medio_escorregou, 1) + " pts", "além do stop configurado", "pnl"],
      ["Por que as perdas saíram", esc(((cp.saidas_perdas || [])[0] || ["–"])[0]), (cp.saidas_perdas || []).map((x) => esc(x[0]) + " " + x[1]).join(" · ") || "sem perdas", "hit"]]);
    const cv = (v) => (v == null ? "–" : f(v, 1));
    table("cmpTbl", ["Número", "Nas que ganharam", "Nas que perderam"], (cp.numeros || []).map((x) => [esc(x.nome), '<span class="up">' + cv(x.ganhou) + "</span>", '<span class="down">' + cv(x.perdeu) + "</span>"]), "Ainda sem operações fechadas.");
    table("cmpStops", ["Token", "Stop", "Saiu em", "Escorregou"], (cp.stops || []).map((x) => [pfM(x.mint || "", x.symbol), "−" + f(x.stop, 0) + "%", pc(x.saiu), f(x.escorregou, 1) + " pts"]), "Nenhuma saída por stop ainda.");
    const ga = r.ghosts_auto || {}, gy = ga.yours || {};
    $("gaSub").textContent = "desde " + (ga.since ? dt(ga.since) : "a próxima compra automática") + " · suas regras: " + (gy.trades || 0) + " trades, " + s4(gy.pnl_sol || 0) + " SOL · o Ajuste automático troca a regra com 20+ trades e 2+ dias";
    table("gaTbl", ["Regra de saída", "Trades", "De onde", "Acerto", "Resultado", "Por trade", "Abertas"], [gy].concat(ga.variants || []).filter((x) => x && x.nome).map((x) => [(x.id === ga.best ? '<span class="tag win">melhor</span> ' : "") + esc(x.nome), String(x.trades || 0),
      x.id === "suas" ? '<span class="tag sim">SUA CONTA</span>' : baseTag(x.trades, x.n_sua),
      x.win_rate == null ? "–" : f(x.win_rate * 100, 0) + "%", sg(x.pnl_sol || 0), x.trades ? s4(x.pnl_sol / x.trades) : "–", String(x.open || 0)]), "Sem dados ainda.");
    const al = r.learned_auto || {};
    $("alSub").textContent = (al.fechadas || 0) + " compras automáticas fechadas (" + (al.fechadas_suas == null ? al.fechadas || 0 : al.fechadas_suas) + " suas + " + ((al.fechadas || 0) - (al.fechadas_suas == null ? al.fechadas || 0 : al.fechadas_suas)) + " de CONHECIMENTO das outras contas) · " + (al.bloqueios || []).length + " faixas bloqueadas · " + (al.morte_rapida || 0) + " perdas em até 60 s depois da compra (entrou no topo)" + (r.learn_on ? "" : " · aprender sozinho DESLIGADO");
    table("alTbl", ["Número da entrada", "Faixa", "Operações", "De onde", "Acerto", "Média", "Resultado", "Situação"], (al.faixas || []).map((x) => [esc(x.nome), esc(x.faixa), String(x.n),
      baseTag(x.n, x.n_sua), f(x.acerto * 100, 0) + "%",
      (x.media_pct > 0 ? "+" : "") + f(x.media_pct, 1) + "%", sg(x.pnl_sol), x.bloqueada ? '<span class="tag loss">bloqueada</span>' : x.n < al.min_n ? '<span class="tag neutral">aprendendo (' + x.n + "/" + al.min_n + ")</span>" : '<span class="tag win">ok</span>']),
      "Ainda sem compras automáticas fechadas para aprender.");
    table("exLs", ["Curva quando apareceu", "Tokens", "Graduaram"], (r.learned || []).map((x) => [esc(x.faixa), String(x.n), f(x.grad_pct, 0) + "%"]), "Ainda aprendendo: cada token espera até 6 h para contar.");
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#exTabs button"); if (!b) return;
    EX_TAB = b.dataset.ex; document.querySelectorAll("#exTabs button").forEach((x) => x.classList.toggle("on", x === b)); renderExplore();
  });

  // ------------------------------------------------------------------ base da pump.fun (/api/pump/base, 0.21.0)
  let BS_T = null;
  async function loadBase() {
    clearTimeout(BS_T); BS_T = setTimeout(() => { if (VIEW === "base") loadBase(); }, 20000);
    const r = await BB.api("/api/pump/base");
    if (r.error) { toast(r.error); return; }
    const d = r.day || {}, L = d.labels || {}, pc = (a, b) => (b ? f(a / b * 100, 0) + "%" : "–");
    $("bsSub").textContent = "observando desde " + dt(r.since) + " · " + r.live + " tokens em observação agora · até " + r.max_per_min + " novos por minuto" + (r.dropped ? " (" + r.dropped + " ficaram de fora por limite)" : "");
    kpis("bsKpis", [["Tokens fechados (24 h)", String(d.finished || 0), "com as 4 fotos ou graduados", "tr"], ["Subiram", pc(d.up || 0, d.finished), (L.graduou || 0) + " graduaram · " + (L["5x"] || 0) + " deram 5x · " + (L["2x"] || 0) + " deram 2x", "hit"],
      ["Despencaram", pc(L.despencou || 0, d.finished), "subiram e caíram mais da metade", "pos"], ["Morreram", pc(L.morreu || 0, d.finished), "ficaram parados no market cap inicial", "mon"]]);
    const hr = (k) => new Date(k).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
    table("bsHours", ["Hora", "Criados", "Observados", "Fechados", "Subiram", "Graduaram", "Despencaram", "Morreram"], (r.hours || []).slice().reverse().map((h) => [hr(h.hora), String(h.created), String(h.tracked), String(h.finished),
      h.up_pct == null ? "–" : f(h.up_pct, 1) + "%", String(h.grad), h.rug_pct == null ? "–" : f(h.rug_pct, 1) + "%", h.dead_pct == null ? "–" : f(h.dead_pct, 1) + "%"]), "Ainda sem dados: a primeira hora fecha em até 60 min.");
    const ls = r.lessons || {};
    $("bsLsSub").textContent = (r.kept || 0) + " tokens guardados (até " + r.keep_days + " dias) · " + (ls.tokens || 0) + " com resultado · em média " + (ls.base_up_pct == null ? "–" : f(ls.base_up_pct, 1) + "%") + " sobem (graduou, 5x ou 2x)";
    $("bsLsBest").innerHTML = (ls.best || []).length ? "<p><b>Sinais fortes até agora</b> (pelo menos " + ls.min_n + " tokens e o dobro da média subindo):</p>" + ls.best.map((b) => "<p>" + esc(b.sinal) + ' → <span class="up">' + f(b.up_pct, 0) + "% subiram</span> · " + f(b.rug_pct, 0) + "% despencaram · " + b.n + " tokens</p>").join("")
      : '<p class="muted">Ainda sem sinal forte: precisa de pelo menos ' + (ls.min_n || 30) + " tokens numa faixa e o dobro da média subindo. Com algumas horas de dados as tabelas abaixo começam a dizer o que funciona.</p>";
    $("bsLs").innerHTML = (ls.tables || []).map((tb, i) => '<div><h3 style="margin:6px 0">' + esc(tb.nome) + '</h3><div class="tbl-wrap"><table id="bsLs' + i + '"></table></div></div>').join("");
    (ls.tables || []).forEach((tb, i) => table("bsLs" + i, ["Faixa", "Tokens", "Subiram", "Despencaram"], tb.linhas.map((x) => [esc(String(x.faixa) + (tb.nome.startsWith("Hora") ? "h" : "")), String(x.n), '<span class="' + (ls.base_up_pct != null && x.up_pct >= ls.base_up_pct * 2 && x.n >= 30 ? "up" : "") + '">' + f(x.up_pct, 1) + "%</span>", f(x.rug_pct, 1) + "%"]), "Sem dados ainda."));
    table("bsWords", ["Palavra", "Subiram", "Criados"], (r.words || []).map((w) => [esc(w.word), String(w.up), String(w.all)]), "Nenhuma palavra repetida entre os que subiram.");
    const bst = (b) => !b || b.t == null && !b.active ? '<span class="muted">…</span>' : b.active ? '<span class="tag win" title="o time do token está pagando boost na DexScreener">Boost ON' + (b.amount_24h ? " · " + b.amount_24h + "x" : "") + "</span>" + (b.paid && b.paid.length ? '<small>pagou: ' + esc(b.paid.join(", ")) + "</small>" : "")
      : '<span class="tag neutral">Boost OFF</span>' + (b.paid && b.paid.length ? '<small>pagou: ' + esc(b.paid.join(", ")) + "</small>" : "");
    const buy = (m, s) => '<button class="btn sm primary" data-buy="' + esc(m) + '" data-sym="' + esc(s || "") + '">Comprar</button>';
    table("bsMine", ["Token", "Situação", "Investiu", "Resultado", "Boost pago", "Quando", ""], (r.mine || []).map((x) => [pfM(x.mint, x.symbol) + (x.real ? ' <span class="tag real">REAL</span>' : ' <span class="tag sim">FICTÍCIA</span>'),
      x.open ? '<span class="tag sim">aberta</span>' : '<span class="tag neutral">fechada</span><small>' + esc(x.reason || "") + "</small>", s4(x.sol_in) + " SOL",
      x.open ? (x.chg_pct == null ? "–" : '<span class="' + (x.chg_pct >= 0 ? "up" : "down") + '">' + (x.chg_pct > 0 ? "+" : "") + f(x.chg_pct, 1) + "%</span>") : sg(x.pnl_sol) + "<small>" + f(x.pnl_pct || 0, 1) + "%</small>",
      bst(x.boost), dt(x.open ? x.opened_at : x.closed_at), x.open ? '<a class="btn sm" href="#posicoes">Ver posição</a>' : ""]), "Você ainda não comprou nada por esta tela.");
    const PV = { lixo: "loss", fraco: "neutral", "possível": "sim", "chance alta": "win", suspeito: "pause" };
    const pred = (p) => !p ? "–" : '<span class="tag ' + (PV[p.verdict] || "neutral") + '" title="' + esc((p.why || []).join(" · ")) + '">' + esc(p.verdict) + "</span>" + (p.chance == null ? "" : "<small>" + f(p.chance, 0) + "% de chance</small>") + '<small class="muted">' + esc((p.why || [])[0] || "") + "</small>";
    const hideT = !!cfg().pump_base_hide_trash;
    const rise = (r.rising || []).filter((x) => !(hideT && x.pred && (x.pred.verdict === "lixo" || x.pred.verdict === "suspeito")));
    const frs2 = (x) => !x.fresh ? '<span class="muted">…</span>' : x.fresh.n + " de " + x.fresh.of;
    table("bsRise", ["Token", "Previsão", "Ganho", "Market cap início → última foto", "Idade", "Criador", "Carteiras novas", "Traders bons", "Boost pago", ""], rise.map((x) => [pfM(x.mint, x.symbol), pred(x.pred), '<span class="up">+' + f(x.gain_pct, 0) + "%</span>",
      f(x.mcap0, 0) + " → " + f(x.mcap, 0) + " SOL", f(x.age_min, 0) + " min · " + x.fotos + "/4 fotos",
      x.creator_stats ? x.creator_stats.tokens + " tokens · " + x.creator_stats.x2 + " subiram · " + x.creator_stats.rugs + " despencaram" : "novo", frs2(x), String(x.smart || 0), bst(x.boost), buy(x.mint, x.symbol)]), hideT && (r.rising || []).length ? "Só lixo agora (desligue \"Esconder lixo\" para ver)." : "Nenhum token em observação subiu ainda.");
    table("bsUp", ["Token", "Rótulo", "Market cap inicial → pico", "Criado", "Boost pago", ""], (r.recent_up || []).map((x) => [pfM(x.mint, x.symbol), '<span class="tag win">' + esc(x.label) + "</span>", f(x.mcap0 || 0, 0) + " → " + (x.label === "graduou" ? "graduou (~410)" : f(x.peak || 0, 0)) + " SOL", dt(x.created_at), bst(x.boost), buy(x.mint, x.symbol)]), "Nenhum ainda.");
    const crt = (L2) => (L2 || []).map((c) => [pfW(c.creator), String(c.tokens), String(c.x2), String(c.rugs), c.bundles ? '<span class="down">' + c.bundles + "</span>" : "0"]);
    table("bsBad", ["Criador", "Tokens", "Subiram", "Despencaram", "Bundle (robô)"], crt(r.bad_creators), "Nenhum criador com 2+ tokens ainda.");
    table("bsGood", ["Criador", "Tokens", "Subiram", "Despencaram", "Bundle (robô)"], crt(r.good_creators), "Nenhum ainda.");
  }

  // ------------------------------------------------------------------ lista negra (/api/pump/blacklist, 0.20.0)
  async function loadBlacklist() {
    const r = await BB.api("/api/pump/blacklist");
    if (r.error) { toast(r.error); return; }
    $("blSub").textContent = r.count + " endereços · a opção \"Não copiar quem está na lista negra\" está " + (r.on ? "LIGADA" : "DESLIGADA") + " para você";
    table("blTbl", ["Endereço", "Tipo", "Motivo", "Desde", ""], (r.items || []).map((x) => [pfW(x.endereco), x.tipo === "dev" ? "criador" : "carteira", esc(x.motivo || ""), dt(x.criado_em),
      '<button class="btn sm" data-blr="' + esc(x.endereco) + '">Tirar</button>']), "Lista vazia.");
  }
  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.id === "blAdd") {
      const raw = $("blAddr").value.trim(), a = (raw.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/) || [""])[0];
      const r = await BB.api("/api/pump/blacklist", { body: { endereco: a, tipo: $("blTipo").value, motivo: $("blMot").value.trim(), action: "add" } });
      toast(r.error ? "Não adicionou: " + r.error : "Adicionado à lista negra."); if (!r.error) { $("blAddr").value = ""; $("blMot").value = ""; }
      return loadBlacklist();
    }
    if (t.dataset.blr) { if (!confirm("Tirar da lista negra?")) return; const r = await BB.api("/api/pump/blacklist", { body: { endereco: t.dataset.blr, action: "remove" } }); toast(r.error || "Removido."); return loadBlacklist(); }
    // 0.32.21 (pedido do dono): o Comprar pergunta em qual carteira — só fictícia, só real ou nas duas
    if (t.dataset.buy) {
      const c0 = cfg(), real = !!(D && D.real && D.real.enabled);
      const regras = "Stop −" + c0.pump_manual_stop_pct + "% · alvo " + (c0.pump_manual_tp_pct > 0 ? "+" + c0.pump_manual_tp_pct + "%" : "sem alvo") + (c0.pump_manual_trail_on ? " · stop móvel em +" + c0.pump_manual_trail_start + "% (−" + c0.pump_manual_trail_dist + " pts)" : "") + (c0.pump_manual_boost_on ? " · com Boost ON vende em +" + c0.pump_manual_boost_tp + "%" : "");
      BUY_MINT = t.dataset.buy; BUY_ORIG = t.dataset.orig || ""; BUY_ALL = null;
      $("buyMT").textContent = "Comprar " + (t.dataset.sym || "este token");
      $("buyMS").textContent = regras;
      $("buyMB").innerHTML = "<p>Carteira fictícia: <b>" + c0.pump_manual_sol + " SOL</b></p><p>Carteira REAL: " + (real ? "<b>até " + c0.pump_real_max_sol + " SOL</b> (execução real ligada)" : '<span class="down">execução real desligada</span>') + "</p>";
      $("buyReal").disabled = $("buyBoth").disabled = !real;
      $("buyM").hidden = false; return;
    }
    // 0.32.81 (pedido do dono): "Comprar todas" os lançamentos ainda acompanhados (menos de 30 min), perguntando a carteira
    if (t.id === "lnBuyAll") {
      if (!LN_OPEN.length) return;
      const c0 = cfg(), real = !!(D && D.real && D.real.enabled);
      BUY_ALL = LN_OPEN.slice(); BUY_ORIG = "lancamento";
      $("buyMT").textContent = "Comprar todas (" + BUY_ALL.length + " lançamentos)";
      $("buyMS").textContent = "os lançamentos com menos de 30 min da lista · regras do botão Comprar (Base da pump.fun → Botão Comprar)";
      $("buyMB").innerHTML = "<p>Carteira fictícia: <b>" + c0.pump_manual_sol + " SOL</b> cada · total " + s4(c0.pump_manual_sol * BUY_ALL.length) + " SOL</p><p>Carteira REAL: " + (real ? "<b>até " + c0.pump_real_max_sol + " SOL</b> cada" : '<span class="down">execução real desligada</span>') + "</p>" +
        '<p class="muted small">' + BUY_ALL.map((x) => esc(x.symbol || x.mint.slice(0, 6))).join(", ") + "</p>";
      $("buyReal").disabled = $("buyBoth").disabled = !real;
      $("buyM").hidden = false; return;
    }
    if (t.id === "buyMX") { $("buyM").hidden = true; return; }
    if (t.dataset.posdet) { openPosDet(t.dataset.posdet); return; }
    if (t.id === "posMX") { $("posM").hidden = true; POS_ID = null; return; }
    const gp = t.closest && t.closest("[data-gopos]");
    if (gp) {
      e.preventDefault();
      const m = gp.dataset.gopos;
      if ((gp.dataset.gomode === "real") !== realMode()) { MODE = gp.dataset.gomode; try { localStorage.setItem("pf:mode", MODE); } catch (x) { /* */ } }
      location.hash = "#posicoes";
      setTimeout(() => { const a = document.querySelector('section[data-view="posicoes"] [title="' + m + '"]'); const tr = a && a.closest(".pcard, tr");
        if (tr) { tr.scrollIntoView({ behavior: "smooth", block: "center" }); tr.classList.add("flash"); setTimeout(() => tr.classList.remove("flash"), 2500); } else toast("A posição ainda não apareceu; atualiza em alguns segundos."); }, 700);
      return;
    }
    if (t.dataset.buygo) {
      const tg = t.dataset.buygo;
      if (tg !== "sim" && !confirm("Confirmar compra na carteira REAL (dinheiro de verdade)?")) return;
      t.disabled = true;
      if (BUY_ALL) {                                   // 0.32.78: Comprar todas, um de cada vez
        let ok = 0; const err = [];
        for (const x of BUY_ALL) { const q = await BB.api("/api/pump/manual-buy", { body: { mint: x.mint, target: tg, origem: BUY_ORIG } });
          if (q.error || (q.sim && !/^comprou|^ok|abriu/i.test(String(q.sim)) && tg === "sim")) err.push((x.symbol || "?") + ": " + (q.error || q.sim)); else ok++; }
        t.disabled = false; $("buyM").hidden = true; BUY_ALL = null;
        toast(ok + " compradas" + (err.length ? " · " + err.length + " não: " + err.slice(0, 3).join(" · ") : "")); await poll(true); markBought(); return;
      }
      const r = await BB.api("/api/pump/manual-buy", { body: { mint: BUY_MINT, target: tg, origem: BUY_ORIG } });
      t.disabled = false; $("buyM").hidden = true;
      toast(r.error ? "Não comprou: " + r.error : "Fictícia: " + r.sim + (r.real ? " · Real: " + r.real : ""));
      await poll(true); markBought(); return;
    }
    if (t.id === "tgTest") { const r = await BB.api("/api/pump/telegram/test", { body: {} }); toast(r.error ? "Não enviou: " + r.error : "Enviado. Confira o Telegram."); }
  });

  let GH = null;
  async function loadGhosts() {
    const r = await BB.api("/api/pump/ghosts");
    if (r.error) { toast(r.error); return; }
    GH = r;
    const pctW = (x) => (x == null ? "–" : f(x * 100, 0) + "%"), roi = (v) => (v == null ? "–" : (v > 0 ? "+" : "") + f(v, 1) + "%");
    const best = (r.variants || []).find((v) => v.id === r.best), y = r.yours || {};
    $("ghSub").textContent = r.since ? "base geral: todas as contas desde " + dt(r.since) + " · cada cópia fictícia também é \"copiada\" por " + (r.variants || []).length + " regras de saída · compare pelo resultado POR TRADE" : "começa a contar na próxima cópia fictícia";
    kpis("ghKpis", [["Suas regras atuais", sg(y.pnl_sol), y.trades + " trades · retorno " + roi(y.roi_pct), "pnl"],
      ["Melhor variante", best ? sg(best.pnl_sol) : "–", best ? esc(best.nome) : "ainda sem trades fechados", "hit"],
      ["Diferença por trade", best && y.trades && best.trades ? sg(best.pnl_sol / best.trades - y.pnl_sol / y.trades) : "–", "melhor variante − suas regras (por trade; a variante soma todas as contas)", "tr"]]);
    const rows = [y].concat(r.variants || []);
    const src = (v) => v.id === "suas" ? '<span class="tag sim">SUA CONTA</span>' : baseTag(v.trades, v.n_sua);
    table("ghTbl", ["Regra de saída", "Trades", "De onde", "Abertas", "Acerto", "Resultado", "Por trade", "Retorno", "Melhor momento (média)"], rows.map((v) => [
      (v.id === "suas" ? "<b>" + esc(v.nome) + "</b>" : esc(v.nome)) + (v.id === r.best ? ' <span class="tag win">melhor</span>' : ""), String(v.trades), src(v), String(v.open), pctW(v.win_rate),
      "<b>" + sg(v.pnl_sol) + "</b>", v.trades ? s4(v.pnl_sol / v.trades) : "–", roi(v.roi_pct), v.avg_best_pct == null ? "–" : "+" + f(v.avg_best_pct, 1) + "%"]), "");
    const sel = $("ghSel"), cur = sel.value;
    sel.innerHTML = (r.variants || []).map((v) => '<option value="' + esc(v.id) + '">' + esc(v.nome) + "</option>").join("");
    if (cur) sel.value = cur;
    ghRecent();
  }
  function ghRecent() {
    const rec = ((GH && GH.recent) || {})[$("ghSel").value] || [];
    table("ghRec", ["Quando", "Token", "Saída", "Resultado", "Melhor momento"], rec.map((x) => [dt(x.at), pfM(x.mint, x.symbol), esc(x.why), sg(x.pnl_sol) + (x.pnl_pct == null ? "" : "<small> " + f(x.pnl_pct, 1) + "%</small>"), "+" + f(x.best, 1) + "%"]), "Nenhum fechamento ainda nesta variante.");
  }
  document.addEventListener("change", (e) => { if (e.target.id === "ghSel") ghRecent(); });
  // ---- revisão dos ganhos falsos (0.32.1, pedido do dono): só leitura e marca, nada some dos totais
  async function loadFalseGains(again) {
    $("fgTbl").innerHTML = '<tr><td class="empty">Conferindo na blockchain…</td></tr>';
    const r = await BB.api("/api/pump/false-gains" + (again ? "?check=1&n=" + Date.now() : ""));
    if (r.error) { $("fgTbl").innerHTML = '<tr><td class="empty">' + esc(r.error) + "</td></tr>"; return; }
    $("fgSub").textContent = "todas as contas · conferido " + dt(r.feito) + (r.consultou_precos ? "" : " · sem chave da Solana Tracker: preço de mercado não consultado");
    kpis("fgK", [["Trades de 20×+", String(r.total), "ganho ou melhor momento", "tr"], ["Falsos prováveis", String(r.falsos), "curva em outra moeda ou mercado não subiu", "mon"],
      ["Não confirmados", String(r.nao_confirmados), "sem base para dizer", "hit"], ["Falsos depois da " + esc(r.correcao), String(r.depois_da_correcao), r.depois_da_correcao ? "caso novo: avisar" : "nenhum caso novo", r.depois_da_correcao ? "mon" : "hit"]]);
    const pc = (v) => (v == null ? "–" : (v > 0 ? "+" : "") + f(v, 1) + "%");
    table("fgTbl", ["Fechou", "Conta", "Carteira", "Token", "Registrado", "Melhor", "Veredito", "Verdadeiro", "Versão"], (r.items || []).map((x) => [esc(dt(x.closed_at)), esc(x.conta),
      x.real ? '<span class="tag loss">REAL</span>' : '<span class="tag sim">FICTÍCIA</span>', pfM(x.mint, x.symbol), pc(x.pnl_pct) + "<small>" + sg(x.pnl_sol) + "</small>", pc(x.best_pct),
      '<span class="tag ' + (x.falso === true ? "loss" : x.falso === false ? "win" : "neutral") + '">' + esc(x.veredito) + "</span>",
      pc(x.resultado_verdadeiro_pct) + (x.fonte_verdadeiro ? "<small>" + esc(x.fonte_verdadeiro) + "</small>" : ""), esc(x.versao || "–") + (x.depois_da_correcao ? " <small>depois da correção</small>" : "")]),
      "Nenhum trade de +1.900% ou mais em nenhuma conta.");
    table("fgImp", ["Conta", "Falsos", "Total fictícia", "Só os falsos", "Sem os falsos", "Versões afetadas"], (r.impacto || []).map((m) => [esc(m.conta), String(m.trades), sg(m.total_sol), sg(m.falsos_sol), "<b>" + sg(m.sem_falsos_sol) + "</b>", esc(m.versoes.join(", "))]),
      "Nenhum ganho falso pesando nos totais.");
    $("fgOnde").innerHTML = "<p><b>Onde esses ganhos ainda pesam</b></p>" + (r.onde_pesa || []).map((s) => "<p>" + esc(s) + "</p>").join("");
  }
  document.addEventListener("click", async (e) => {
    if (e.target.closest("#fgRun")) return loadFalseGains(true);
    if (e.target.closest("#fgAi")) return await BB.download("/api/pump/false-gains/ai", "revisao-ganhos-falsos.md");
  });
  // ---- abas de Relatórios (0.31.7): números, PDFs do dia e mudanças da IA
  let REP_TAB = "num";
  async function loadRepTab() {
    $("repNum").hidden = REP_TAB !== "num"; $("repPdf").hidden = REP_TAB !== "pdf"; $("repIa").hidden = REP_TAB !== "ia"; $("repVer").hidden = REP_TAB !== "ver"; $("repFg").hidden = REP_TAB !== "fg";
    if (REP_TAB === "fg") return loadFalseGains(false);
    if (REP_TAB === "ver") {
      const rm = realMode(), r = await BB.api("/api/pump/versions?real=" + (rm ? 1 : 0));
      if (r.error) { $("verTbl").innerHTML = '<tr><td class="empty">' + esc(r.error) + "</td></tr>"; return; }
      const k = rm ? "real" : "sim", VC = { ajudou: "win", piorou: "loss", igual: "neutral", "pouca base": "neutral", "primeira medida": "sim" };
      $("verSub").textContent = "carteira " + (rm ? "REAL" : "fictícia") + " · " + r.versoes.length + " versões · ajudou " + r.ajudou + " · piorou " + r.piorou + " · precisa de " + r.min_trades + " trades por versão para comparar";
      kpis("verK", [["Total fictícia", sg(r.total_sim), "todas as versões", "pnl"], ["Total real", sg(r.total_real), "todas as versões", "pnl"],
        ["Melhor versão", esc(r.melhor || "–"), "maior média por trade", "hit"], ["Pior versão", esc(r.pior || "–"), "menor média por trade", "mon"]]);
      $("verSug").innerHTML = "<p><b>O que ajudou e o que melhorar</b></p>" + (r.sugestoes || []).map((s) => "<p>" + esc(s) + "</p>").join("");
      table("verTbl", ["Versão", "Entrou", "O que mudou", "No ar", "Trades", "Resultado", "Média por trade", "Acerto", "Ajudou?", "Acumulado"],
        r.versoes.slice().reverse().filter((v) => v[k].trades || v === r.versoes[r.versoes.length - 1]).map((v) => [esc(v.versao), esc(dt(v.inicio)), esc(v.titulo), hms(v.horas * 3600), String(v[k].trades),
          sg(v[k].pnl_sol), v[k].media == null ? "–" : sg(v[k].media) + (v.dif_media == null ? "" : "<small>" + (v.dif_media > 0 ? "+" : "") + s4(v.dif_media) + " vs " + esc(v.comparada_com) + "</small>"),
          v[k].acerto == null ? "–" : f(v[k].acerto * 100, 0) + "%", '<span class="tag ' + (VC[v.veredito] || "neutral") + '">' + esc(v.veredito) + "</span>", sg(rm ? v.acumulado_real : v.acumulado_sim)]),
        "Nenhum trade fechado ainda.");
    }
    if (REP_TAB === "pdf") {
      const r = await BB.api("/api/pump/daily");
      if (r.error) { $("pdfTbl").innerHTML = '<tr><td class="empty">' + esc(r.error) + "</td></tr>"; return; }
      const days = [{ dia: r.today, pnl_sol: r.report.pnl_sol, trades: r.report.trades, acerto: r.report.acerto, sugestoes: (r.report.suggestions || []).length, closed: false }]
        .concat((r.days || []).filter((d) => d.dia !== r.today));
      table("pdfTbl", ["Dia", "Resultado", "Trades", "Acerto", "Sugestões", "", ""], days.map((d) => [esc(d.dia.split("-").reverse().join("/")) + (d.dia === r.today ? " <small>em andamento</small>" : ""),
        sg(d.pnl_sol), String(d.trades || 0), d.acerto == null ? "–" : f(d.acerto * 100, 0) + "%", String(d.sugestoes || 0),
        '<button class="btn sm" data-pdfopen="' + esc(d.dia) + '">Abrir PDF</button> <button class="btn sm" data-pdfdl="' + esc(d.dia) + '">Baixar PDF</button>',
        '<button class="btn sm primary" data-aitxt="' + esc(d.dia) + '">Texto para IA</button>']), "Nenhum relatório ainda.");
    }
    if (REP_TAB === "ia") {
      const r = await BB.api("/api/pump/changes");
      const ch = (r.changes || []).filter((c) => !c.erro), tot = ch.reduce((a, c) => a + (c.projecao_sol_dia || 0), 0);
      kpis("iaK", [["Mudanças registradas", String(ch.length), "relatórios das IAs", "tr"], ["Projeção somada", sg(tot) , "SOL por dia, se todas acertarem", "pnl"],
        ["Com resultado medido", String(ch.filter((c) => c.real && c.real.dias_depois).length), "7 dias antes × depois", "hit"]]);
      const pd = (v) => (v == null ? "–" : sg(v) + "<small>/dia</small>");
      table("iaTbl", ["Versão", "Data", "Autor", "Baseado em", "Projeção", "Antes", "Depois", "Diferença real", ""], (r.changes || []).map((c) => c.erro ? [esc(c.nome), "–", "–", '<span class="down">' + esc(c.erro) + "</span>", "–", "–", "–", "–", ""] :
        [esc(c.versao), esc(c.data.split("-").reverse().join("/")), esc(c.autor), esc(c.baseado_em), pd(c.projecao_sol_dia) + "<small>" + esc(c.projecao_texto) + "</small>",
          pd(c.real.antes_sol_dia) + "<small>" + c.real.dias_antes + " dias</small>", pd(c.real.depois_sol_dia) + "<small>" + c.real.dias_depois + " dias</small>", pd(c.real.diferenca_sol_dia),
          '<button class="btn sm" data-chview="' + esc(c.nome) + '">Ver</button> <button class="btn sm" data-chpdf="' + esc(c.nome) + '">PDF</button>']), "Nenhuma mudança registrada ainda.");
    }
  }
  document.addEventListener("click", async (e) => {
    const tb = e.target.closest("#repTabs button");
    if (tb) { REP_TAB = tb.dataset.rt; document.querySelectorAll("#repTabs button").forEach((x) => x.classList.toggle("on", x === tb)); return loadRepTab(); }
    if (e.target.closest("#verAi")) return await BB.download("/api/pump/versions/ai?real=" + (realMode() ? 1 : 0), "resultado-por-versao-para-ia.md");
    const t = e.target, d = t.dataset || {};
    try {
      if (d.pdfopen) return await BB.download("/api/pump/daily/pdf" + dayQ(d.pdfopen), "", true);
      if (d.pdfdl) return await BB.download("/api/pump/daily/pdf" + dayQ(d.pdfdl), "relatorio-" + d.pdfdl + (realMode() ? "-real" : "") + ".pdf");
      if (d.aitxt) return await BB.download("/api/pump/daily/ai" + dayQ(d.aitxt), "relatorio-" + d.aitxt + (realMode() ? "-real" : "") + "-para-ia.md");
      if (d.chpdf) return await BB.download("/api/pump/changes/" + encodeURIComponent(d.chpdf) + "?pdf=1", "mudanca-" + d.chpdf + ".pdf");
      if (d.chview) { const c = await BB.api("/api/pump/changes/" + encodeURIComponent(d.chview)); $("iaTxt").innerHTML = "<p><b>" + esc(c.versao + " · " + c.data) + "</b></p>" + esc(c.texto || c.error || "").split("\n").map((l) => "<p>" + l + "</p>").join(""); }
    } catch (err) { toast("Não abriu: " + err.message); }
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#repDays button"); if (!b) return;
    REP_DAYS = +b.dataset.d; document.querySelectorAll("#repDays button").forEach((x) => x.classList.toggle("on", x === b)); loadReports();
  });

  // ------------------------------------------------------------------ aprendizado diário (/api/pump/aprendizado)
  let AP_AT = 0, AP_MODE = null, AP_SUG = [];
  async function loadLearning() {
    const rm = realMode(), r = await BB.api("/api/pump/aprendizado?real=" + (rm ? 1 : 0));
    if (r.error) { toast(r.error); return; }
    AP_AT = Date.now(); AP_MODE = rm; AP_SUG = r.suggestions || [];
    $("apSub").textContent = "atualizado " + dt(r.generated_at) + " · o que os top traders fizeram e o que as suas cópias fizeram";
    $("apSum").innerHTML = (r.summary || []).map((s) => "<p>" + esc(s) + "</p>").join("");
    $("apSug").innerHTML = AP_SUG.length ? AP_SUG.map((s, i) => '<div class="sug"><div><span class="tag neutral">base: ' + s.base + " casos</span> " + esc(s.text) + "</div>" +
      (s.action ? '<button class="btn sm" data-ap="' + i + '">Aplicar</button>' : "") + "</div>").join("")
      : '<p class="muted">Nenhuma sugestão por enquanto: ainda não há casos suficientes ou nada fora do normal. As sugestões aparecem quando os números têm base mínima.</p>';
    const tt = r.traders_today || {}, w = tt.winners || {}, l = tt.losers || {}, mm = hms;
    kpis("apKpis", [["Tokens fechados", String(tt.tokens_closed || 0), (tt.watched || 0) + " carteiras acompanhadas", "tr"],
      ["Com lucro", String(w.n || 0), "seguraram " + mm(w.hold_med_s) + " (mediana)", "hit"],
      ["Market cap na entrada (acertos)", w.mcap_in_med == null ? "–" : f(w.mcap_in_med, 0) + "<small> SOL</small>", "erros: " + (l.mcap_in_med == null ? "–" : f(l.mcap_in_med, 0) + " SOL"), "pnl"]]);
    $("apTtSub").textContent = "carteiras que você copia + top do ranking, vistas pelo monitor · " + (tt.traders || []).length + " negociaram";
    table("apTr", ["Trader", "Tokens", "Acerto", "Resultado dele", "Segurou (mediana)", "Market cap na entrada", "Saldo"], (tt.traders || []).map((x) => [pfW(x.wallet, x) + (x.followed ? ' <span class="tag win">copiando</span>' : ""), String(x.closed),
      f(x.win_rate * 100, 0) + "%", sg(x.pnl_sol), mm(x.hold_med_s), x.mcap_in_med == null ? "–" : f(x.mcap_in_med, 0) + " SOL", x.wallet_usd == null ? "–" : "$" + f(x.wallet_usd, 0)]), "Sem tokens fechados pelos traders nas últimas 24 h.");
    const off = -new Date().getTimezoneOffset() / 60, hrs = (tt.trades_by_hour_utc || []).map((n, h) => ({ h: (h + off + 24) % 24, n }));
    const top = hrs.filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 8);
    table("apHr", ["Hora", "Negociações"], top.map((x) => [String(x.h).padStart(2, "0") + "h", String(x.n)]), "Sem negociações registradas.");
    table("apRich", ["Carteira", "Saldo"], (tt.richest || []).map((x) => [pfW(x.wallet, x), "$" + f(x.usd, 0)]), "Saldo das carteiras ainda não consultado.");
    $("apLim").innerHTML = (r.limits || []).map((s) => "<p>" + esc(s) + "</p>").join("");
    const hi = r.history || {};
    $("apHiSub").textContent = r.history_error ? r.history_error : hi.days ? hi.days + " dias guardados desde " + esc(String(hi.first).split("-").reverse().join("/")) + " · consistência vale mais que um dia bom" : "o primeiro dia é guardado em até 30 min";
    table("apHiTr", ["Trader", "Dias com lucro", "Resultado somado", "Tokens"], (hi.traders || []).map((x) => [pfW(x.wallet, x) + (x.followed ? ' <span class="tag win">copiando</span>' : ""), x.days_positive + " de " + x.days_seen, sg(x.pnl_sol), String(x.tokens)]), "Ainda sem dias guardados.");
    table("apHiDay", ["Dia", "Suas cópias", "Acerto", "Resultado"], (hi.mine_by_day || []).map((x) => [esc(String(x.dia).split("-").reverse().join("/")), String(x.trades || 0), x.win_rate == null ? "–" : f(x.win_rate * 100, 0) + "%", sg(x.pnl_sol)]), "Ainda sem dias guardados.");
  }
  document.addEventListener("click", async (e) => {
    const b = e.target.closest("[data-ap]"); if (!b) return;
    const s = AP_SUG[+b.dataset.ap]; if (!s || !s.action) return;
    if (!confirm("Aplicar esta sugestão?\n\n" + s.text)) return;
    const a = s.action;
    const r = a.type === "pause" ? await BB.api("/api/pump/wallets", { body: { wallet: a.wallet, action: "pause", hours: a.hours } })
      : a.type === "add" ? await BB.api("/api/pump/wallets", { body: { wallet: a.wallet, action: "add" } })
      : await BB.api("/api/pump/settings", { body: a.values });
    toast(r.error ? "Não aplicou: " + r.error : "Aplicado.");
    poll(true); loadLearning();
  });

  // ------------------------------------------------------------------ ficha do token (/api/pump/token/{mint})
  async function openToken(m) {
    $("tkCard").hidden = false; busy("tkT", "Carregando o token"); $("tkM").textContent = m; $("tkB").innerHTML = "";
    const r = await BB.api("/api/pump/token/" + encodeURIComponent(m));
    if (r.error) { $("tkB").innerHTML = '<p class="muted">' + esc(r.error) + "</p>"; return; }
    $("tkT").innerHTML = esc(r.symbol || "Token") + (r.name ? ' <span class="muted">' + esc(r.name) + "</span>" : "") +
      ' <a class="muted" href="https://pump.fun/coin/' + encodeURIComponent(m) + '" target="_blank" rel="noopener">abrir na pump.fun ↗</a>';
    if (!r.seen) { $("tkB").innerHTML = '<p class="muted">O sistema ainda não acompanhou este token.</p>'; return; }
    const v = r.vol || {}, ch = r.chg || {}, fl = r.flow || {}, rk = r.risk;
    const bar = (a, b, la, lb) => { const t = (a || 0) + (b || 0), p = t ? (a / t) * 100 : 50;
      return '<div class="tkbar"><div class="row2"><span class="up">' + la + '</span><span class="down">' + lb + '</span></div><div class="track"><i style="width:' + f(p, 1).replace(",", ".") + '%"></i></div></div>'; };
    const win = (k, lab) => { const b = v["buys_" + k], s = v["sells_" + k], u = fl[k] || {};
      return '<div class="tkwin"><div class="k">' + lab + (ch[k] != null ? ' · <span class="' + (ch[k] >= 0 ? "up" : "down") + '">' + (ch[k] > 0 ? "+" : "") + f(ch[k], 1) + "%</span>" : "") + "</div>" +
        (b != null ? bar(b, s, f(b, 0) + " compras", f(s, 0) + " vendas") : "") +
        (u.buy_vol != null ? bar(u.buy_vol, u.sell_vol, "$" + f(u.buy_vol, 0) + " vol. compra", "$" + f(u.sell_vol, 0) + " vol. venda") : "") +
        (u.buyers != null ? bar(u.buyers, u.sellers, f(u.buyers, 0) + " compradores", f(u.sellers, 0) + " vendedores") : "") + "</div>"; };
    const hold = (r.holders || []).map((h) => '<div class="tkh"><span>' + pfW(h.owner) + (h.creator ? ' <span class="tag loss">criador</span>' : "") + (h.followed ? ' <span class="tag win">seu trader</span>' : "") +
      '</span><div class="track"><i style="width:' + Math.min(100, h.pct * 3).toFixed(1) + '%"></i></div><b class="mono">' + f(h.pct, 1) + "%</b></div>").join("");
    $("tkB").innerHTML =
      '<div class="cfgs">' + [["Market cap", r.mcap_usd ? "$" + f(r.mcap_usd, 0) : r.mcap_sol ? f(r.mcap_sol, 0) + " SOL" : "–"], ["Liquidez", r.liq_usd ? "$" + f(r.liq_usd, 0) : "–"],
        ["Curva", r.graduated ? "graduou (PumpSwap)" : r.curve_pct != null ? f(r.curve_pct, 0) + "%" : "–"], ["Idade", r.age_min != null ? f(r.age_min, 0) + " min" : "–"],
        ["Pressão de compra", r.pressure != null ? f(r.pressure, 0) + "% · " + esc(r.pressure_src) : "–"], ["10 maiores carteiras", r.top10_pct != null ? f(r.top10_pct, 0) + "%" : "–"],
        ["Risco", rk ? (rk.rugged ? "sem liquidez (rug)" : (rk.score != null ? rk.score + "/10" : "–") + (rk.danger && rk.danger.length ? " · " + rk.danger.join(", ") : "")) : "não checado"]]
        .map((x) => '<div><span class="k">' + x[0] + '</span><span class="v">' + esc(x[1]) + "</span></div>").join("") + "</div>" +
      "<h3>Compras × vendas</h3>" + win("m5", "5 min") + win("h1", "1 h") + win("h24", "24 h") +
      (!r.flow ? '<p class="muted small">Compradores/vendedores únicos e volume de compra × venda aparecem quando a Solana Tracker responder para este token.</p>' : "") +
      "<h3>Maiores carteiras</h3>" + (hold || '<p class="muted">Ainda não consultado.</p>') +
      ((r.traders_in || []).length ? "<h3>Seus traders neste token</h3>" + r.traders_in.map((x) => "<div>" + pfW(x.wallet, x) + " · investiu " + s4(x.invested_sol) + " SOL · " + (x.chg_pct == null ? "–" : f(x.chg_pct, 1) + "%") + "</div>").join("") : "") +
      ((r.my_trades || []).length ? "<h3>Suas operações neste token</h3>" + r.my_trades.map((t) => "<div>" + dt(t.closed_at) + " · " + sg(t.pnl_sol) + " · " + esc(t.reason || "") + "</div>").join("") : "") +
      (ME && ME.role === "admin" ? '<h3>Raio-X das negociações</h3><p class="muted small">Primeiras 500 negociações: compras × vendas por minuto, quem comprou primeiro e quanto segurou, e o despejo. Gasta 1 consulta da Solana Tracker (guardado por 6 h).</p><button class="btn sm" data-xray="' + esc(m) + '">Fazer Raio-X</button><div id="xrOut"></div>' : "");
  }
  // 0.31.86 (pedido do dono): Raio-X do token — gráfico de compras × vendas por minuto, primeiros compradores e despejo
  async function showXray(m, btn) {
    if (btn) btn.disabled = true;
    const r = await BB.api("/api/pump/raiox/" + encodeURIComponent(m)); if (btn) btn.disabled = false;
    const out = $("xrOut"); if (!out) return;
    if (r.error) { out.innerHTML = '<p class="muted">' + esc(r.error) + "</p>"; return; }
    if (!r.n) { out.innerHTML = '<p class="muted">Nenhuma negociação encontrada.</p>'; return; }
    const M = (r.minutos || []).slice(0, 90), mx = Math.max(0.0001, ...M.map((b) => Math.max(b.sol_compra, b.sol_venda)));
    const W = 600, H = 160, bw = W / Math.max(M.length, 1);
    const bars = M.map((b, i) => '<rect x="' + (i * bw + 1).toFixed(1) + '" y="' + (80 - b.sol_compra / mx * 76).toFixed(1) + '" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + (b.sol_compra / mx * 76).toFixed(1) + '" rx="2" fill="var(--up,#22c55e)"><title>min ' + b.min + ": " + b.compras + " compras, " + f(b.sol_compra, 2) + " SOL</title></rect>" +
      '<rect x="' + (i * bw + 1).toFixed(1) + '" y="82" width="' + Math.max(1, bw - 2).toFixed(1) + '" height="' + (b.sol_venda / mx * 76).toFixed(1) + '" rx="2" fill="var(--down,#ef4444)"><title>min ' + b.min + ": " + b.vendas + " vendas, " + f(b.sol_venda, 2) + " SOL</title></rect>").join("");
    const s = r.sinais || {}, d = r.despejo || {};
    out.innerHTML = '<p class="small"><span class="up">▮ compras (SOL)</span> · <span class="down">▮ vendas (SOL)</span> · cada barra = 1 minuto desde a 1ª negociação · ' + r.n + " negociações" + (r.completo ? "" : " (as primeiras 500)") + "</p>" +
      '<svg viewBox="0 0 ' + W + " " + H + '" style="width:100%;height:auto;display:block" role="img" aria-label="compras e vendas por minuto"><line x1="0" y1="81" x2="' + W + '" y2="81" stroke="var(--line2,#333)"/>' + bars + "</svg>" +
      '<div class="cfgs">' + [["Primeiros que venderam em até 5 min", s.vendas_cedo_pct == null ? "–" : f(s.vendas_cedo_pct, 0) + "%"], ["Compras em bloco no 1º segundo", String(s.bloco_n ?? "–")],
        ["Vendas nos 5 maiores vendedores", s.top5_venda_pct == null ? "–" : f(s.top5_venda_pct, 0) + "%"], ["Primeiros seguraram (mediana)", s.segurou_mediana_min == null ? "–" : f(s.segurou_mediana_min, 1) + " min"],
        ["Maior despejo", "minuto " + d.minuto + ": " + f(d.sol_venda || 0, 2) + " SOL vendidos × " + f(d.sol_compra || 0, 2) + " comprados · " + (d.carteiras || 0) + " carteiras (" + (d.primeiros_no_despejo || 0) + " dos primeiros)"]]
        .map((x) => '<div><span class="k">' + x[0] + '</span><span class="v">' + esc(x[1]) + "</span></div>").join("") + "</div>" +
      '<h4>Primeiros compradores</h4><div class="tbl-wrap"><table id="xrF" class="daytbl"></table></div>';
    table("xrF", ["Carteira", "Entrou", "SOL", "Vendeu", "Segurou", "Resultado", "Perfil"], (r.primeiros || []).map((x) => [pfW(x.wallet), "+" + hms(x.entrou_s), f(x.sol, 3), f(x.vendeu_pct, 0) + "%",
      hms(x.segurou_s), sg(x.lucro_sol), esc(x.perfil)]), "–");
  }
  document.addEventListener("click", (e) => {
    const xb = e.target.closest("[data-xray]"); if (xb) { e.preventDefault(); showXray(xb.dataset.xray, xb); return; }
    const b = e.target.closest(".tkinfo"); if (b) { e.preventDefault(); openToken(b.dataset.tk); return; }
    if (e.target.id === "tkX" || e.target.id === "tkCard") $("tkCard").hidden = true;
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") $("tkCard").hidden = true; });

  // ------------------------------------------------------------------ radar de KOLs (/api/pump/radar)
  const RADAR = { data: null, at: 0, updatedAt: 0, stale: false, error: "", busy: false, pending: false, revision: 0, dirty: false, saving: false };
  const radarDate = (v) => dt(typeof v === "number" ? v * 1000 : v);
  const radarOutdated = () => RADAR.stale || !RADAR.updatedAt || Date.now() - RADAR.updatedAt > 8000;
  const RADAR_LABELS = { hot: "HOT", selling: "Participantes vendendo", watch: "Em observação", stale: "Esfriou", incomplete: "Dados incompletos" };
  function radarCallout(w, r) {
    const c = w.callout || {}, mon = r.monitor || {}, selling = w.status === "selling" || w.seller_count > 0;
    let state = Object.prototype.hasOwnProperty.call(RADAR_LABELS, c.state) ? c.state : "watch";
    const reasons = Array.isArray(c.reasons) ? c.reasons.filter((s) => typeof s === "string").slice(0, 5) : [];
    if (!c.state || (state === "hot" && (!reasons.length || !r.callout_policy))) {
      state = "watch"; reasons.unshift("Classificação dos destaques ainda não disponível nesta leitura.");
    }
    if (state === "hot" && selling) state = "selling";
    if (radarOutdated() || !mon.running || !mon.connected || r.truncated) {
      state = "incomplete";
      const warnings = [];
      if (radarOutdated()) warnings.push("A tela está sem uma leitura atual; os destaques HOT ficam suspensos até atualizar.");
      if (!mon.running || !mon.connected) warnings.push("Monitor desconectado; movimentos podem estar ausentes.");
      if (r.truncated) warnings.push("A memória do radar atingiu o limite; primeiras entradas ou movimentos podem estar ausentes.");
      if (selling) warnings.push("Há vendas observadas de participantes nesta onda.");
      reasons.unshift(...warnings);
    }
    return { state: state, label: RADAR_LABELS[state], reasons: [...new Set(reasons)].slice(0, 5),
      rank: Number.isInteger(c.rank) && c.rank > 0 ? c.rank : null };
  }
  function invalidateRadar(message) {
    RADAR.stale = true; RADAR.error = message || "falha de conexão";
    if (RADAR.data) renderRadar();
    else { $("radarStatus").textContent = "Não foi possível atualizar o radar: " + RADAR.error; $("radarStatus").className = "radar-status warn"; }
  }
  function radarControls() {
    const r = RADAR.data, disabled = !r || RADAR.saving;
    ["radarToggle", "radarMin", "radarWindow", "radarSave"].forEach((id) => { $(id).disabled = disabled; });
    const b = $("radarToggle"), on = !!(r && r.enabled);
    b.textContent = RADAR.saving ? "Salvando…" : on ? "Ligado" : "Desligado";
    b.className = "btn tgl sw " + (on ? "on" : "off"); b.setAttribute("aria-checked", String(on));
    if (r && !RADAR.dirty && !RADAR.saving) { $("radarMin").value = r.min_wallets; $("radarWindow").value = r.window_min; }
    $("radarDraft").hidden = !RADAR.dirty;
  }
  // 0.31.96 (pedido do dono): compras das carteiras em estudo e ondas guardadas (das calls no banco)
  function renderRadarCalls(r) {
    if (!$("rdBuys") || !r) return;
    const B = r.compras || [], W = r.ondas_guardadas || [], L = r.lista || [];
    // 0.31.97 (pedido do dono): a lista das carteiras, não só o número
    const cp = (x, k) => String(((x.compras || {})[k]) || 0);
    if ($("rdList")) table("rdList", ["Carteira", "Apelido", "Na lista desde", "Online", "Compras 24 h", "48 h", "3 dias", "7 dias", "Última compra"], L.map((x) => [pfW(x.wallet), esc(x.apelido || "–"),
      x.desde ? dt(x.desde) : "–", x.online == null ? "–" : x.online ? '<span class="tag win">online</span>' : '<span class="tag neutral">offline</span>', cp(x, "24h"), cp(x, "48h"), cp(x, "3d"), cp(x, "7d"),
      x.ultima ? pfM(x.ultima.mint, x.ultima.symbol) + "<small>há " + hms(Date.now() / 1000 - x.ultima.t) + (x.ultima.sol != null ? " · " + s4(x.ultima.sol) + " SOL" : "") + "</small>" : '<span class="dim">nenhuma em 7 dias</span>']),
      "Sua lista está vazia: adicione carteiras em Carteiras em estudo.");
    $("rdBuysSub").textContent = B.length + " compras de " + (r.carteiras_n || 0) + " carteiras nas últimas 24 h · guardadas no banco";
    table("rdBuys", ["Quando", "Carteira", "Token", "Pagou", "MC na call", "Desde a entrada", "Pico", "Vendeu"], B.map((x) => [dt(new Date(x.t * 1000).toISOString()),
      pfW(x.wallet) + "<small>" + esc(x.nome || "") + "</small>", pfM(x.mint, x.symbol) + '<div style="margin-top:4px"><button class="btn sm primary" data-buy="' + esc(x.mint) + '" data-sym="' + esc(x.symbol || "") + '">Comprar</button></div>',
      s4(x.sol) + " SOL", x.mcap_sol != null ? f(x.mcap_sol, 0) + " SOL" : "–", x.resultado != null ? pc(x.resultado) + "<small>15 min, com custo</small>" : '<span class="dim">medindo</span>',
      x.pico == null ? "–" : pc(x.pico), x.despejo_s != null ? '<span class="down">despejou em ' + hms(x.despejo_s) + "</span>" : x.venda_s != null ? "vendeu parte" : "–"]),
      (r.carteiras_n ? "Nenhuma das suas carteiras comprou nas últimas 24 h (desde que as calls começaram a ser guardadas, na 0.31.94)." : "Sua lista está vazia: adicione carteiras em Carteiras em estudo."));
    table("rdWaves", ["Token", "Carteiras", "Em quanto tempo", "SOL somado", "Quem"], W.map((w) => [pfM(w.mint, w.symbol), String(w.carteiras.length),
      hms(w.fim - w.inicio) + "<small>" + dt(new Date(w.inicio * 1000).toISOString()) + "</small>", s4(w.sol),
      '<span class="wrapcell">' + w.carteiras.map((c) => esc(c.label || c.wallet.slice(0, 4)) + (c.despejou ? ' <span class="down">(despejou)</span>' : "")).join(", ") + "</span>"]),
      "Nenhuma onda nas últimas 24 h (2+ carteiras suas no mesmo token dentro da janela).");
  }
  function renderRadar() {
    const r = RADAR.data; radarControls(); if (!r) return;
    renderRadarCalls(r);
    const waves = r.enabled ? r.waves || [] : [], mon = r.monitor || {}, connected = !!(mon.running && mon.connected);
    const outdated = radarOutdated(), callouts = waves.map((w) => radarCallout(w, r)), policy = r.callout_policy || {};
    const status = $("radarStatus");
    status.className = "radar-status " + (!r.enabled ? "muted" : !connected || outdated || r.truncated ? "warn" : "up");
    status.textContent = !r.enabled ? "Radar desligado. Ligue para receber avisos de compras em conjunto."
      : outdated ? (RADAR.error ? "Não foi possível atualizar o radar: " + RADAR.error + ". " : "Aguardando uma leitura atual do radar. ") + "Destaques HOT suspensos; mostrando a última leitura."
      : !connected ? "Monitor desconectado. Os dados abaixo podem estar incompletos; aguardando reconexão."
      : r.truncated ? "Memória incompleta: limite de dados atingido. Os destaques HOT ficam suspensos."
      : r.wallet_count < r.min_wallets ? "Adicione mais carteiras ao estudo: são necessárias " + r.min_wallets + " e sua lista tem " + r.wallet_count + "."
      : "Radar ligado · Hot callouts ordenam as ondas e mostram o motivo de cada destaque.";
    $("radarSince").textContent = "Observação desde " + radarDate(r.observed_since) + " · atualização da tela a cada 4 s."
      + (RADAR.updatedAt ? " Última leitura da tela: " + dt(RADAR.updatedAt) + "." : "")
      + (r.truncated ? " Limite de eventos atingido: parte da memória pode estar ausente." : "");
    kpis("radarKpis", [["Carteiras da sua lista", f(r.wallet_count, 0), "gerenciadas em Carteiras em estudo", "usr"],
      ["Ondas nesta janela", f(waves.length, 0), "mínimo " + f(r.min_wallets, 0) + " carteiras em " + f(r.window_min, 0) + " min", "mon"],
      ["HOT agora", f(callouts.filter((c) => c.state === "hot").length, 0), outdated || !connected || r.truncated ? "aguardando dados atuais e completos" : "convergência recente sem vendas observadas", "hit"],
      ["Ondas com vendas", f(waves.filter((w) => w.status === "selling").length, 0), "participantes já começaram a vender", "tr"]]);
    $("radarSub").textContent = (outdated ? "última ordem recebida · " : "ondas por prioridade · ") + "janela de " + f(r.window_min, 0) + " min · " + f(r.event_count, 0) + " eventos da sua lista · cada carteira conta uma vez";
    $("radarPolicy").textContent = policy.entry_window_s != null && policy.last_buy_max_age_s != null && policy.stale_after_s != null && policy.min_buy_pressure_pct != null
      ? "HOT exige pelo menos " + f(r.min_wallets, 0) + " carteiras distintas com primeira entrada observada nos últimos " + hms(policy.entry_window_s)
        + ", última compra há no máximo " + hms(policy.last_buy_max_age_s) + ", pressão de compra observada de pelo menos " + f(policy.min_buy_pressure_pct, 0)
        + "% e fluxo em SOL positivo, sem vendas observadas dos participantes. Sem compra por mais de " + hms(policy.stale_after_s)
        + ", a onda esfria. " + (policy.entry_memory_s != null ? "A primeira entrada é conferida na memória de " + hms(policy.entry_memory_s) + " do radar, para uma recompra não parecer uma carteira nova. " : "Repetir a compra da mesma carteira não renova sua entrada. ")
        + "Participantes e volumes usam a janela de compras salva acima. Monitor desconectado, memória incompleta ou tela sem atualizar suspendem HOT."
      : "Os critérios dos destaques ainda não chegaram nesta leitura. Nenhuma onda será marcada HOT sem a classificação atual do radar.";
    if (!waves.length) {
      $("radarWaves").innerHTML = '<div class="radar-empty">' + (!r.enabled ? "Ligue o radar para acompanhar as ondas."
        : r.wallet_count < r.min_wallets ? 'Sua lista ainda não tem carteiras suficientes. <a href="#estudo">Adicionar carteiras ao estudo</a>.'
        : !connected ? "Aguardando o monitor conectar para observar novas operações."
        : "Nenhuma onda com esses critérios por enquanto. As compras precisam ser de carteiras diferentes, no mesmo token e dentro da janela.") + "</div>";
      return;
    }
    $("radarWaves").innerHTML = waves.map((w, i) => {
      const selling = w.status === "selling", mint = String(w.mint || ""), participants = w.wallets || [];
      const callout = callouts[i], tone = { hot: "win", selling: "pause", watch: "buy", stale: "neutral", incomplete: "neutral" }[callout.state];
      const pressure = w.buy_pressure == null ? "–" : f(w.buy_pressure, 0) + "%";
      const stat = (label, value) => "<div><dt>" + label + "</dt><dd>" + value + "</dd></div>";
      return '<article class="radar-wave ' + callout.state + '"><div class="radar-wave-head"><div class="radar-wave-title"><span class="radar-rank" title="Posição na ordem de atenção recebida">#' + f(callout.rank || i + 1, 0) + '</span><h3>' + pfM(mint, String(w.symbol || "")) + '</h3></div><span class="tag ' + tone + '">'
        + esc(callout.label) + '</span></div><div class="radar-callout"><strong>' + (outdated ? "Motivos da última leitura" : "Por que está aqui") + '</strong><ul class="radar-reasons">'
        + callout.reasons.map((reason) => "<li>" + esc(reason) + "</li>").join("") + '</ul></div><dl class="radar-stats">'
        + stat("Carteiras distintas", f(w.wallet_count, 0)) + stat("Compras observadas", s4(w.buy_sol) + " SOL <small>" + f(w.buy_count, 0) + " operações</small>")
        + stat("Vendas após a compra", s4(w.sell_sol) + " SOL <small>" + f(w.seller_count, 0) + (w.seller_count === 1 ? " participante" : " participantes") + "</small>")
        + stat("Saldo do fluxo", sg(w.net_sol)) + stat("Pressão de compra", pressure)
        + stat("Primeira compra na janela", esc(radarDate(w.first_buy)) + "<small>há " + hms(w.age_s) + "</small>")
        + '</dl><div class="radar-wallets"><span class="muted small">Participantes:</span>' + participants.map((p) => {
          const sold = p.last_sell != null, title = "Primeira compra: " + radarDate(p.first_buy) + " · comprou " + s4(p.buy_sol) + " SOL · vendeu " + s4(p.sell_sol) + " SOL";
          return '<span class="radar-wallet' + (sold ? " sold" : "") + '" title="' + esc(title) + '">' + pfW(String(p.wallet || "")) + (sold ? '<span class="small">vendeu</span>' : "") + "</span>";
        }).join("") + '</div><div class="small muted radar-last">Último movimento: ' + esc(radarDate(w.last_trade)) + "</div></article>";
    }).join("");
  }
  async function loadRadar(force) {
    if (RADAR.data && !RADAR.stale && radarOutdated()) { RADAR.stale = true; renderRadar(); }
    if (RADAR.saving) return;
    if (RADAR.busy) { if (force) RADAR.pending = true; return; }
    if (!force && Date.now() - RADAR.at < 4000) return;
    RADAR.busy = true; RADAR.at = Date.now(); const revision = RADAR.revision;
    try {
      const r = await BB.api("/api/pump/radar");
      if (revision !== RADAR.revision) return;
      if (r.error) throw new Error(r.error);
      RADAR.data = r; RADAR.updatedAt = Date.now(); RADAR.stale = false; RADAR.error = ""; renderRadar();
    } catch (e) {
      if (revision === RADAR.revision) {
        invalidateRadar(e.message || "falha de conexão");
      }
    } finally {
      RADAR.busy = false;
      if (RADAR.pending) { RADAR.pending = false; loadRadar(true); }
    }
  }
  async function saveRadar(body, criteria) {
    if (RADAR.saving || !RADAR.data) return;
    RADAR.saving = true; RADAR.revision += 1; radarControls();
    try {
      const r = await BB.api("/api/pump/settings", { body: body }), errors = Object.values(r.errors || {});
      if (r.error || errors.length) throw new Error(r.error || errors.join("; "));
      const applied = r.applied || {}, fields = { pump_radar_enabled: "enabled", pump_radar_min_wallets: "min_wallets", pump_radar_window_min: "window_min" };
      Object.keys(fields).forEach((key) => { if (Object.prototype.hasOwnProperty.call(applied, key)) RADAR.data[fields[key]] = applied[key]; });
      if (criteria) RADAR.dirty = false;
      RADAR.stale = true; RADAR.error = "";
      toast(criteria ? "Critérios do radar salvos." : body.pump_radar_enabled ? "Radar ligado." : "Radar desligado.");
    } catch (e) { toast("Não salvou o radar: " + (e.message || "falha de conexão")); }
    finally { RADAR.saving = false; renderRadar(); await loadRadar(true); }
  }
  $("radarToggle").addEventListener("click", () => saveRadar({ pump_radar_enabled: !RADAR.data.enabled }, false));
  ["radarMin", "radarWindow"].forEach((id) => $(id).addEventListener("input", () => { RADAR.dirty = true; $("radarDraft").hidden = false; }));
  $("radarForm").addEventListener("submit", (e) => {
    e.preventDefault(); if (!$("radarForm").reportValidity()) return;
    const n = Number($("radarMin").value), windowMin = Number($("radarWindow").value);
    if (!Number.isInteger(n) || n < 2 || n > 30 || !Number.isInteger(windowMin) || windowMin < 1 || windowMin > 30) { toast("Use 2 a 30 carteiras e uma janela de 1 a 30 minutos, com números inteiros."); return; }
    saveRadar({ pump_radar_min_wallets: n, pump_radar_window_min: windowMin }, true);
  });

  // ------------------------------------------------------------------ carteiras em estudo (/api/pump/study)
  const money = (v, u) => (v == null ? "–" : (u === "US$" ? (v < 0 ? "−$" : "$") + f(Math.abs(v), Math.abs(v) < 10 ? 2 : 0) : s4(v) + " SOL"));
  const mny = (v, u) => (v == null ? "–" : '<span class="' + (v > 0 ? "up" : v < 0 ? "down" : "") + '">' + (v > 0 ? "+" : "") + money(v, u) + "</span>");
  // 0.32.211 (pedido do dono: "muito scroll"): a tela de estudo em abas; Decisões da IA com sub-abas por decisão
  let STT = "ia", SA_F = "", ST_R = null;
  try { STT = localStorage.getItem("pf_stt") || "ia"; SA_F = localStorage.getItem("pf_saf") || ""; } catch (e) { /* */ }
  function stTab(t) {
    if (t) { STT = t; try { localStorage.setItem("pf_stt", t); } catch (e) { /* */ } }
    document.querySelectorAll("#stTabs [data-stt]").forEach((b) => b.classList.toggle("on", b.dataset.stt === STT));
    document.querySelectorAll('section[data-view="estudo"] .card[data-stt]').forEach((c) => c.classList.toggle("ctoff", c.dataset.stt !== STT));
  }
  function drawLucro(r) {
    if (!$("stLu")) return;
    const lu = r.lucro || {}, cop = new Set(lu.copiando || []), mine = {};
    ((r.mine || {}).rows || []).filter((x) => !x.real).forEach((x) => { mine[x.wallet] = x; });
    const sim = {}; (r.ranking || []).forEach((x) => { sim[x.wallet] = x; });
    const ws = (r.wallets || []).filter((x) => ((sim[x.wallet] || {}).pnl_30d || 0) > 0 || ((mine[x.wallet] || {}).pnl_sol || 0) > 0);
    ws.sort((a, b) => ((sim[b.wallet] || {}).pnl_30d || 0) - ((sim[a.wallet] || {}).pnl_30d || 0));
    const tot = ws.reduce((s, x) => s + ((mine[x.wallet] || {}).pnl_sol || 0), 0);
    kpis("stLuK", [["Deram lucro", String(ws.length), "de " + (r.wallets || []).length + " carteiras em estudo", "hit"],
      ["Copiando pela chave", String(cop.size), lu.on ? "só na FICTÍCIA · lista refeita a cada 30 min" : "chave desligada", "usr"],
      ["Seu resultado com elas", sg(tot), "cópias de verdade (fictícia), desde que começou", "pnl"]]);
    table("stLu", ["Carteira", "Simulação 30 d", "Por dia (7 d)", "Acerto copiando", "Sua cópia (fictícia)", "Situação", ""], ws.map((x) => { const s = sim[x.wallet] || {}, m = mine[x.wallet];
      const st = cop.has(x.wallet) ? '<span class="tag win">copiando pela chave</span>' : x.followed ? '<span class="tag win">copiando</span>'
        : (s.n_30d || 0) < (lu.min_tokens || 3) ? '<span class="tag neutral">poucos tokens (' + (s.n_30d || 0) + ")</span>" : '<span class="tag neutral">fora da cópia</span>';
      return [pfW(x.wallet, x) + (x.apelido ? " <b>" + esc(x.apelido) + "</b>" : ""), s.pnl_30d == null ? "–" : "<b>" + sg(s.pnl_30d) + "</b><small>" + (s.n_30d || 0) + " tokens</small>",
        s.per_day_7d == null ? "–" : sg(s.per_day_7d), s.win_rate == null ? "–" : f(s.win_rate * 100, 0) + "%",
        m ? sg(m.pnl_sol) + "<small>" + m.trades + " trades</small>" : '<span class="dim">–</span>', st,
        '<button class="btn sm" data-stp="' + esc(x.wallet) + '">Perfil</button>']; }),
      "Nenhuma carteira do estudo deu lucro ainda (simulação de 30 dias ou cópia de verdade).");
  }
  const SA_AC = { adicionou: "neutral", aprovou: "win", descartou: "loss", parou_de_copiar: "loss", sugere_parar: "pause", copiou_lucro: "win" };
  function drawSaLog() {
    if (!$("saLog")) return;
    const AC = SA_AC, base = ["descartou", "adicionou", "aprovou", "copiou_lucro"];
    document.querySelectorAll("#saF [data-saf]").forEach((b) => {
      const n = SA_LOG.filter((x) => !b.dataset.saf || (b.dataset.saf === "outras" ? !base.includes(x.acao) : x.acao === b.dataset.saf)).length;
      b.classList.toggle("on", b.dataset.saf === SA_F); b.textContent = b.textContent.replace(/ \(\d+\)$/, "") + " (" + n + ")"; });
    const keep = (x) => !SA_F || (SA_F === "outras" ? !base.includes(x.acao) : x.acao === SA_F);
    table("saLog", ["Quando", "Carteira", "Decisão", "Nota", "Resumo", "Última operação", "Saldo (US$)", ""], SA_LOG.map((x, i) => [x, i]).filter((p) => keep(p[0])).map(([x, i]) => { const d = x.digest || {}, fx = x.facts || {};
      const copying = copyState(x.wallet);
      return [dt(x.em), pfW(x.wallet, x), '<span class="tag ' + (AC[x.acao] || "neutral") + '">' + esc(x.acao) + "</span>", scoreTag(d),
        x.digest ? '<span class="nowrap">' + (d.n_acertos || 0) + " acertos · " + (d.n_erros || 0) + " erros" + (d.pump_pct == null ? "" : " · " + d.pump_pct + "% pump.fun") + "</span>" : '<span class="muted">sem histórico ainda</span>',
        d.ultima_op ? hms(Math.max(0, Date.now() / 1000 - d.ultima_op)) + " atrás" : "–", fx.usd == null ? "–" : "$" + f(fx.usd, 0),
        '<span class="nowrap"><button class="btn sm" data-sadet="' + i + '">Ver tudo</button>' + (x.acao === "aprovou" && x.no_estudo ? (copying ? " " + copyTag(copying) : ' <button class="btn sm" data-stc="' + esc(x.wallet) + '" title="Aprovou = continua no estudo. Este botão passa a copiar.">Copiar</button>') : "") + "</span>"]; }),
      "Nenhuma decisão ainda. Clique em Rodar agora ou espere a próxima volta.");
  }
  // o quadrado "Estudo · deram lucro" do Usar ou descartar abre a tela de estudo já na aba Deram lucro
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest(".uscard[data-stgo]");
    if (a && !e.target.closest("[data-toggle]")) { STT = a.dataset.stgo; try { localStorage.setItem("pf_stt", STT); } catch (x) { /* */ } }
  }, true);
  async function loadStudy() {
    stTab();
    const r = await BB.api("/api/pump/study");
    ST_R = r;
    if (r.error && !(r.wallets || []).length) { $("stList").innerHTML = '<tbody><tr><td class="muted">' + esc(r.error) + "</td></tr></tbody>"; return; }
    const VD = { "compensa copiar": "win", "não compensa": "loss", "no limite": "pause", "poucos dados": "neutral" };
    const pr = r.params || {};
    $("stRkSub").textContent = "quanto VOCÊ teria ganho copiando com " + s4(pr.amt) + " SOL por cópia nos últimos 30 dias · atraso " + f(pr.lag_s, 1) + " s" + (pr.lag_measured ? " (medido nas suas cópias)" : " (estimado)") + (pr.delay_s ? " + espera " + f(pr.delay_s, 0) + " s" : "") + " · taxas e slippage do simulado";
    table("stRank", ["#", "Carteira", "Você copiando (30 d)", "Por dia (7 d)", "Acerto copiando", "Rápido demais p/ copiar", "Veredito", ""], (r.ranking || []).map((x, i) => [String(i + 1),
      pfW(x.wallet, x) + (x.apelido ? " <b>" + esc(x.apelido) + "</b>" : ""), "<b>" + sg(x.pnl_30d) + "</b><small>" + x.n_30d + " tokens</small>", sg(x.per_day_7d),
      x.win_rate == null ? "–" : f(x.win_rate * 100, 0) + "%", x.fast_pct == null ? "–" : f(x.fast_pct * 100, 0) + "%", '<span class="tag ' + (VD[x.verdict] || "neutral") + '">' + esc(x.verdict) + "</span>",
      x.followed ? '<span class="tag win">copiando</span>' : '<button class="btn sm" data-stc="' + esc(x.wallet) + '">Copiar</button>']), "Ainda sem tokens fechados suficientes para calcular.");
    $("stSub").textContent = "o sistema acompanha e aprende com a carteira, sem copiar · " + (r.wallets || []).length + " de " + r.limit +
      (r.key ? " · histórico pela Solana Tracker" : " · sem chave da Solana Tracker: só o que o monitor ver daqui em diante");
    const mm = hms;
    table("stList", ["Carteira", "Ganho/hora (24 h)", "Ganho/dia (média 7 d)", "Acerto", "Segura (mediana)", "Tokens fechados", ...FACTS_H, ""], (r.wallets || []).map((x) => { const s = x.summary || {};
      return [pfW(x.wallet, x) + (x.apelido ? " <b>" + esc(x.apelido) + "</b>" : "") + (x.followed ? ' <span class="tag win">copiando</span>' : ""), mny(s.per_hour, s.unit), mny(s.per_day_7d, s.unit),
        s.win_rate == null ? "–" : f(s.win_rate * 100, 0) + "%", mm(s.hold_med_s), s.closed == null ? "–" : String(s.closed), ...factsCells(x.facts),
        '<button class="btn sm" data-stp="' + esc(x.wallet) + '">Perfil</button> <button class="btn sm" data-stai="' + esc(x.wallet) + '" title="Relatório desta carteira com o prompt para o ChatGPT">Relatório + prompt</button> <button class="btn sm" data-sts="' + esc(x.wallet) + '">Compartilhar</button> ' + (x.followed ? "" : '<button class="btn sm" data-stc="' + esc(x.wallet) + '">Copiar</button> ') + '<button class="btn sm" data-str="' + esc(x.wallet) + '">Remover</button>']; }),
      "Nenhuma carteira em estudo. Cole um endereço acima.");
    const sa = r.auto || {}, sc = sa.counts || {}, nAuto = (r.wallets || []).filter((x) => String(x.apelido || "").startsWith(sa.tag || "auto · ")).length;
    $("saSub").textContent = (sa.on ? "LIGADO" : "DESLIGADO") + " · " + nAuto + " de " + (sa.max || 0) + " carteiras automáticas no estudo · última volta " + (sa.last_run ? dt(sa.last_run) : "ainda não rodou (roda a cada 30 min)");
    kpis("saK", [["Adicionadas", String(sc.adicionou || 0), "pela IA, desde o início", "pos"], ["Aprovadas", String(sc.aprovou || 0), "compensa copiar", "hit"], ["Descartadas", String(sc.descartou || 0), "não compensa ou paradas", "mon"]]);
    // 0.32.15 (pedido do dono): clicar no cartão abre a lista das carteiras com a nota
    ["adicionou", "aprovou", "descartou"].forEach((a, i) => { const k = $("saK").children[i]; if (k) { k.dataset.saact = a; k.classList.add("clickable"); k.title = "Clique para ver as carteiras"; } });
    table("saRates", ["Característica", "Aprovadas", "Julgadas", "Chance de compensar (aprendida)"], (sa.rates || []).map((x) => ['<button class="linkbtn" data-sarate="' + esc(x.valor) + '" title="Ver as carteiras com esta característica">' + esc(x.valor) + " ›</button>", String(x.aprovadas), String(x.julgadas), f(x.taxa * 100, 0) + "%"]),
      "Ainda sem carteiras julgadas: a primeira decisão sai quando uma carteira tiver 5 tokens fechados.");
    // 0.32.12 (pedido do dono: "está muito espremida"): uma linha por decisão; o resto abre em "Ver tudo"
    // 0.32.14 (pedido do dono): ordem pela nota (maior primeiro; sem nota no fim, depois a mais recente)
    SA_LOG = (sa.log || []).slice().sort((a, b) => ((b.digest || {}).score ?? -1) - ((a.digest || {}).score ?? -1) || String(b.em).localeCompare(String(a.em)));
    drawSaLog(sa);
    drawLucro(r);
    const mi = r.mine || {}, tt = mi.total || {}, ts = tt.sim || {}, tr = tt.real || {};

    const roi = (v) => (v == null ? "–" : '<span class="' + (v >= 0 ? "up" : "down") + '">' + (v > 0 ? "+" : "") + f(v, 1) + "%</span>");
    kpis("stMineK", [["Fictícia: seu resultado", sg(ts.pnl_sol), (ts.trades || 0) + " trades · acerto " + (ts.win_rate == null ? "–" : f(ts.win_rate * 100, 0) + "%"), "pnl"],
      ["Fictícia: retorno", roi(ts.roi_pct), "sobre o valor investido", "tr"],
      ["Real: seu resultado", sg(tr.pnl_sol), (tr.trades || 0) + " trades" + (tr.trades ? " · retorno " + (tr.roi_pct == null ? "–" : f(tr.roi_pct, 1) + "%") : ""), "wallet"]]);
    const dg = (d) => !d ? "–" : d.buys_seen + " compras vistas · " + d.copied + " copiadas" + (d.top_skips && d.top_skips.length ? "<small>não copiou: " + d.top_skips.map((s) => esc(s.reason) + " (" + s.n + ")").join(" · ") + "</small>" : "");
    // 0.32.17 (pedido do dono): fictícia e real em tabelas separadas; a real diz se copia ou se está "só fictícia (teste)"
    const mrow = (x) => [pfW(x.wallet, x) + (x.apelido ? " <b>" + esc(x.apelido) + "</b>" : "") + (x.followed ? ' <span class="tag win">copiando</span>' : ""),
      dt(x.since), String(x.trades), x.win_rate == null ? "–" : f(x.win_rate * 100, 0) + "%",
      "<b>" + sg(x.pnl_sol) + "</b><small>investiu " + s4(x.invested_sol) + " SOL</small>", roi(x.roi_pct),
      x.open ? x.open + " · " + s4(x.open_sol) + " SOL" + (x.open_chg == null ? "" : " · " + (x.open_chg > 0 ? "+" : "") + f(x.open_chg, 1) + "%") : "–", dt(x.last)];
    const MH = ["Carteira", "Desde", "Trades", "Acerto", "Seu resultado", "Retorno", "Abertas agora", "Último"];
    table("stMine", [...MH, "O que aconteceu"], (mi.rows || []).filter((x) => !x.real).map((x) => [...mrow(x), dg(x.diag)]),
      "Você ainda não copiou nenhuma destas carteiras. Clique em Copiar numa delas e o resultado aparece aqui.");
    table("stMineR", [...MH, "Situação na real"], (mi.rows || []).filter((x) => x.real).map((x) => [...mrow(x),
      x.real_state === "copia na real" ? '<span class="tag real">copia na real</span>' : '<span class="tag sim">' + esc(x.real_state || "–") + "</span>"]),
      "Nenhuma carteira do estudo copiada na real.");
  }
  // compartilhar uma carteira em estudo com outro usuário (0.17.1): ela entra na lista de estudo da pessoa
  async function openShare(w) {
    const r = await BB.api("/api/pump/study/share-targets");
    const us = r.users || [];
    $("stShW").textContent = w.slice(0, 4) + "…" + w.slice(-4); $("stShare").dataset.w = w;
    $("stShU").innerHTML = us.length ? us.map((u) => '<option value="' + esc(u.user_id) + '">' + esc((u.nome || "sem nome") + (u.email ? " · " + u.email : "")) + "</option>").join("")
      : '<option value="">Nenhum outro usuário cadastrado</option>';
    $("stShGo").disabled = !us.length; $("stShare").hidden = false;
    $("stShare").scrollIntoView({ behavior: "smooth", block: "center" });
  }
  async function openStudy(w) {
    const r = await BB.api("/api/pump/study/" + encodeURIComponent(w));
    $("stProf").hidden = false; $("stPT").innerHTML = "Perfil · " + pfW(w);
    if (r.error) { $("stK").innerHTML = '<p class="muted">' + esc(r.error) + "</p>"; return; }
    const m = r.main || r.live || {}, u = m.unit, mm = hms;
    $("stPS").textContent = "fonte: " + (m.source || "sem dados ainda") + " · " + r.trades_seen + " operações vistas pelo monitor";
    kpis("stK", [["Ganho por minuto", mny(m.per_min, u), "média das últimas 24 h", "pnl"], ["Ganho por hora", mny(m.per_hour, u), (m.n_24h || 0) + " tokens fechados em 24 h", "pnl"],
      ["Ganho por dia", mny(m.per_day_7d, u), "média dos últimos 7 dias", "pnl"], ["Últimos 7 / 30 dias", mny(m.pnl_7d, u) + "<small> / " + money(m.pnl_30d, u) + "</small>", (m.n_7d || 0) + " / " + (m.n_30d || 0) + " tokens", "tr"],
      ["Acerto", m.win_rate == null ? "–" : f(m.win_rate * 100, 0) + "%", (m.closed || 0) + " fechados", "hit"], ["Segura (mediana)", mm(m.hold_med_s), m.invested_med != null ? "aposta mediana " + money(m.invested_med, u) : "", "pos"]]);
    const cp = r.copy;
    if (cp) {
      const as = cp.assumptions || {};
      kpis("stCK", [["Você copiando (30 d)", sg(cp.pnl_30d), cp.n_30d + " tokens · " + s4(cp.amt) + " SOL por cópia", "pnl"], ["Por dia (7 d)", sg(cp.per_day_7d), "média por dia", "pnl"],
        ["Acerto copiando", cp.win_rate == null ? "–" : f(cp.win_rate * 100, 0) + "%", "a carteira: " + (cp.trader_win_rate == null ? "–" : f(cp.trader_win_rate * 100, 0) + "%"), "hit"],
        ["Rápido demais", cp.fast_pct == null ? "–" : f(cp.fast_pct * 100, 0) + "%", "saiu antes do seu atraso + espera", "mon"]]);
      $("stCN").textContent = "Veredito: " + cp.verdict + ". Premissas: taxa " + f(as.fee_pct_each_side, 2) + "% e slippage " + f(as.slip_pct_each_side, 2) + "% em cada lado, prioridade " + s4(as.prio_sol) + " SOL por operação, atraso " + f(as.lag_s, 1) + " s" + (as.lag_measured ? " (medido)" : " (estimado)") + (as.delay_s ? " + espera " + f(as.delay_s, 0) + " s" : "") + ". Estimativa: quando a carteira sai antes de você entrar, conta só a perda de taxas e slippage — na prática costuma ser pior.";
    } else { $("stCK").innerHTML = '<p class="muted">Ainda sem tokens vendidos por inteiro para calcular.</p>'; $("stCN").textContent = ""; }
    table("stDay", ["Dia", "Resultado"], (m.days || []).map((d) => [esc(d[0].split("-").reverse().join("/")), mny(d[1], u)]), "Sem dias ainda.");
    const off = -new Date().getTimezoneOffset() / 60, hrs = (m.buys_by_hour_utc || []).map((n, h) => ({ h: (h + off + 24) % 24, n })).filter((x) => x.n).sort((a, b) => b.n - a.n).slice(0, 8);
    table("stHr", ["Hora", "Compras"], hrs.map((x) => [String(x.h).padStart(2, "0") + "h", String(x.n)]), "Sem dados de horário.");
    table("stBest", ["Token", "Resultado", "ROI", "Investiu", "Segurou"], (m.best || []).map((p) => [pfM(p.token, p.symbol), mny(p.realized, u), p.roi == null ? "–" : f(p.roi, 0) + "%", money(p.invested, u), mm(p.hold_s)]), "Sem histórico da Solana Tracker.");
    table("stRec", ["Quando", "Token", "Operação", "SOL", "Market cap"], (r.recent || []).map((t) => [dt(t.at), pfM(t.mint), t.side === "buy" ? '<span class="tag buy">Compra</span>' : '<span class="tag loss">Venda</span>', s4(t.sol), t.mcap_sol == null ? "–" : f(t.mcap_sol, 0) + " SOL"]), "O monitor ainda não viu operações desta carteira.");
    $("stNotes").innerHTML = (r.notes || []).map((s) => "<p>" + esc(s) + "</p>").join("");
    $("stProf").scrollIntoView({ behavior: "smooth", block: "start" });
  }
  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (t.id === "stAdd") {
      const raw = $("stW").value.trim(), w = (raw.match(/[1-9A-HJ-NP-Za-km-z]{32,44}/) || [""])[0];
      const r = await BB.api("/api/pump/study", { body: { wallet: w, action: "add", apelido: $("stA").value.trim() } });
      toast(r.error ? "Não adicionou: " + r.error : r.already ? "Essa carteira já está no estudo." : "Carteira adicionada ao estudo. O histórico chega em alguns segundos.");
      if (!r.error) { $("stW").value = ""; $("stA").value = ""; setTimeout(loadStudy, 4000); }
      return loadStudy();
    }
    if (t.dataset.exsh) {
      const part = t.dataset.exsh, r = await BB.api("/api/pump/study/share-targets"), us = r.users || [];
      const NM = { tudo: "toda a configuração do Explorar", filtros: "os filtros de entrada", protecoes: "as proteções das automáticas" };
      $("exShT").textContent = "Compartilhar " + NM[part]; $("exShare").dataset.part = part;
      $("exShU").innerHTML = us.length ? us.map((u) => '<option value="' + esc(u.user_id) + '">' + esc((u.nome || "sem nome") + (u.email ? " · " + u.email : "")) + "</option>").join("")
        : '<option value="">Nenhum outro admin cadastrado</option>';
      $("exShGo").disabled = !us.length; $("exShare").hidden = false;
      $("exShare").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (t.id === "exShX") { $("exShare").hidden = true; return; }
    if (t.id === "exShGo") {
      const to = $("exShU").value; if (!to) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/explore/share", { body: { to, part: $("exShare").dataset.part } });
      t.disabled = false;
      toast(r.error ? "Não compartilhou: " + r.error : "Convite enviado (" + r.opcoes + " opções). A pessoa decide se aceita.");
      if (!r.error) $("exShare").hidden = true;
      return;
    }
    if (t.dataset.cfsh) {
      // 0.31.18: escolhe uma, várias ou todas as seções da tela (pedido do dono: "enviar todas, não só uma")
      const cards = cfgShareCards(), mine = t.closest(".card");
      $("cfShSecs").innerHTML = '<label><input type="checkbox" id="cfShAll"' + (t.dataset.cfsh === "all" ? " checked" : "") + "> <b>Marcar todas</b></label>" +
        cards.map((c, i) => '<label><input type="checkbox" data-cfsec="' + i + '"' + (t.dataset.cfsh === "all" || c === mine ? " checked" : "") + "> " + esc(((c.querySelector("h2") || {}).textContent || "seção").trim()) + "</label>").join("");
      const r = await BB.api("/api/pump/config/share-targets"), us = r.users || [];
      $("cfShT").textContent = "Compartilhar configurações (marque as seções)";
      $("cfShU").innerHTML = us.length ? us.map((u) => '<option value="' + esc(u.user_id) + '">' + esc((u.nome || "sem nome") + (u.email ? " · " + u.email : "") + (u.admin ? " · admin" : "")) + "</option>").join("")
        : '<option value="">Nenhum outro usuário cadastrado</option>';
      $("cfShGo").disabled = !us.length; $("cfShare").hidden = false;
      if (VIEW === "carteiras") { walTab("ambas"); cfgTab("share"); }          // 0.32.184: o painel fica na aba Compartilhar
      $("cfShare").scrollIntoView({ behavior: "smooth", block: "center" });
      return;
    }
    if (t.id === "cfShX") { $("cfShare").hidden = true; return; }
    if (t.id === "cfShAll") { document.querySelectorAll("[data-cfsec]").forEach((x) => { x.checked = t.checked; }); return; }
    if (t.dataset.cfsec) { const xs = [...document.querySelectorAll("[data-cfsec]")]; $("cfShAll").checked = xs.every((x) => x.checked); return; }
    if (t.id === "cfAllGo") {
      // 0.31.32 (pedido do dono em 2026-10-27): enviar toda a configuração direto do topo, sem abrir o painel de seções
      const to = $("cfAllU").value; if (!to) { toast("Escolha para quem enviar."); return; }
      t.disabled = true;
      const r = await BB.api("/api/pump/config/share", { body: { to, parte: "toda a configuração", all: true, keys: [] } });
      t.disabled = false;
      toast(r.error ? "Não enviou: " + r.error : "Convite enviado com toda a configuração (" + r.opcoes + " opções). A pessoa decide se aceita.");
      return;
    }
    if (t.id === "cfShGo") {
      const to = $("cfShU").value, sh = $("cfShare"); if (!to) return;
      const cards = cfgShareCards(), sel = [...document.querySelectorAll("[data-cfsec]")].filter((x) => x.checked).map((x) => cards[+x.dataset.cfsec]).filter(Boolean);
      if (!sel.length) { toast("Marque pelo menos uma seção."); return; }
      const keys = [];
      sel.forEach((card) => card.querySelectorAll("[data-cfg],[data-toggle],[data-set]").forEach((el) => { const k = el.dataset.cfg || el.dataset.toggle || el.dataset.set; if (k && !keys.includes(k)) keys.push(k); }));
      const all = sel.length === cards.length, parte = all ? "toda a configuração" : "Configurações · " + sel.map((c) => ((c.querySelector("h2") || {}).textContent || "seção").trim()).join(", ");
      t.disabled = true;
      const r = await BB.api("/api/pump/config/share", { body: { to, parte, all, keys } });
      t.disabled = false;
      toast(r.error ? "Não enviou: " + r.error : "Convite enviado (" + r.opcoes + " opções). A pessoa decide se aceita.");
      if (!r.error) sh.hidden = true;
      return;
    }
    if (t.dataset.ofa || t.dataset.ofr) {
      const id = t.dataset.ofa || t.dataset.ofr, ok = !!t.dataset.ofa;
      if (ok && !confirm("Aplicar essa configuração na sua conta? Os valores atuais dessas opções serão trocados.")) return;
      const r = await BB.api("/api/pump/config/offers/" + encodeURIComponent(id), { body: { accept: ok } });
      toast(r.error ? "Não deu: " + r.error : ok ? "Configuração aplicada (" + r.opcoes + " opções)." : "Convite recusado.");
      loadApplied();
      return loadOffers();
    }
    if (t.id === "cmpGo") { runCompare(); return; }
    if (t.id === "cmpSave") {
      const id = $("cmpSel").value; if (!id) return;
      t.disabled = true; const r = await BB.api("/api/pump/compare/" + encodeURIComponent(id) + "/save", { body: {} }); t.disabled = false;
      toast(r.error ? "Não salvou: " + r.error : "Análise salva no banco para a IA estudar."); if (!r.error) loadCompare(); return;
    }
    if (t.id === "cmpCopy") { const id = $("cmpSel").value; if (!id) return; const r = await BB.api("/api/pump/compare/" + encodeURIComponent(id) + "/ai"); if (r.error) { toast(r.error); return; } copyText(r.texto); return; }
    if (t.dataset.cmptxt) { const s = CMP.saved.find((x) => String(x.id) === t.dataset.cmptxt); if (s) copyText(s.texto || ""); return; }
    if (t.dataset.xcf) { XC.f = t.dataset.xcf; renderExCopy(); return; }
    if (t.dataset.utf) { UTR.f = t.dataset.utf; renderUserTrades(); return; }
    if (t.id === "uTrX" || t.id === "uTrades") { $("uTrades").hidden = true; return; }
    if (t.hasAttribute && t.hasAttribute("data-cfgu-ver")) {
      const box = t.closest("[data-cfgusers]"), l = box.querySelector("[data-cfgu-list]");
      l.hidden = !l.hidden; t.textContent = l.hidden ? "Ver usuários" : "Esconder"; return;
    }
    if (t.dataset.cfgsync) {
      // 0.31.35: deixa as opções desta cópia iguais às de quem enviou AGORA (valores atuais dele)
      const o = APPLIED.find((x) => String(x.id) === t.dataset.cfgsync) || {}, quem = o.de || "outro usuário";
      // 0.32.533: pode trazer também opções do quadro que ainda não vieram (data-extra) e avisa quando inclui regras da REAL
      const extra = (t.dataset.extra || "").split(",").filter(Boolean), temReal = extra.length > 0 || Object.keys(o.valores || {}).some((k) => REAL_SHARE_JS.includes(k));
      if (!confirm("Deixar a sua configuração idêntica à de " + quem + "?\n\nAs opções que vieram dele passam a ter os valores que ele usa AGORA." +
        (temReal ? "\n\nInclui REGRAS DA CARTEIRA REAL (dinheiro de verdade): cópia exata, espelho total, lucro antes da REAL, fora da curva, idade mínima, perda do dia, slippage, gorjeta e stop de ganho." : "") +
        "\n\nNão vêm: ligar a carteira REAL, o valor por compra, o \"Espelhar 100%\", as chaves \"também na REAL\" das telas, chaves e Telegram.")) return;
      t.disabled = true; const r = await BB.api("/api/pump/config/applied/" + encodeURIComponent(t.dataset.cfgsync) + "/sync", { body: { extra } }); t.disabled = false;
      toast(r.error ? "Não aplicou: " + r.error : "Pronto: configuração idêntica à de " + quem + " (" + r.opcoes + " opções).");
      if (!r.error) { await poll(true); loadApplied(); }
      return;
    }
    if (t.dataset.cfgdiff) { openCfgDiff(t.dataset.cfgdiff, t.dataset.card); return; }
    if (t.dataset.copydiff) { openCopyDiff(t.dataset.copydiff); return; }
    if (t.id === "apiURef") { loadApiUsage(); return; }
    if (t.id === "cdRef") { loadCopyDiag(); return; }
    if (t.dataset.ct && t.closest("#cfgTabs")) { cfgTab(t.dataset.ct); return; }
    if (t.dataset.wm && t.closest("#walTabs")) { walTab(t.dataset.wm); if (t.dataset.wm === "espelho") loadMirror(); if (t.dataset.wm === "hist") loadCfgHist(); return; }
    if (t.dataset.usm) { US.rm = t.dataset.usm === "real"; try { localStorage.setItem("pf_usm", t.dataset.usm); } catch (e) { /* */ } loadUsar(); return; }
    if (t.dataset.lg && t.closest("#lgTabs")) { lgTab(t.dataset.lg); return; }
    if (t.dataset.bdh) { BD.h = +t.dataset.bdh; try { localStorage.setItem("pf_bdh", BD.h); } catch (e) { /* */ } loadBuyDiff(); return; }
    if (t.dataset.bdadd) { bdAdd(t.dataset.bdadd); return; }
    if (t.dataset.bdundo) { bdUndo(t.dataset.bdundo); return; }
    if (t.dataset.stt && t.closest("#stTabs")) { stTab(t.dataset.stt); return; }
    if (t.dataset.saf !== undefined && t.closest("#saF")) { SA_F = t.dataset.saf; try { localStorage.setItem("pf_saf", SA_F); } catch (x) { /* */ } drawSaLog(); return; }
    if (t.dataset.rsync) { if (t.dataset.rsync === "ver") openRealSync(); else applyRealSync(); return; }
    if (t.dataset.rsundo) { rsUndo(+t.dataset.rsundo); return; }
    if (t.dataset.rshist) { e.preventDefault(); CHF = "carteiras"; walTab("hist"); loadCfgHist(); return; }
    if (t.dataset.chf && t.closest("#chF")) { CHF = t.dataset.chf; loadCfgHist(); return; }
    if (t.dataset.trt && t.closest("#trTabs")) { trTab(t.dataset.trt); return; }
    if (t.dataset.bmt && t.closest("#bmTabs")) { bmTab(t.dataset.bmt); return; }
    if (t.dataset.bmdt && t.closest("#bmDevTabs")) { bmDevTab(t.dataset.bmdt); return; }
    if (t.dataset.bdres) { bdAdd(t.dataset.bdres, true); return; }
    if (t.id === "exLogRef") { loadExLog(); return; }
    const ltb = t.closest && t.closest("[data-logtab]"); if (ltb) { LOGTAB = ltb.dataset.logtab; if (VIEW === "logs") { e.preventDefault(); showLogTab(LOGTAB); } return; }
    if (t.dataset.rlh) { const [md, hh] = t.dataset.rlh.split(":"); RLH[md] = +hh; loadRobotLog(md); return; }
    if (t.dataset.exlogh) { EXLOGH = +t.dataset.exlogh; loadExLog(); return; }
    if (t.dataset.evorep) { showEvo(t.dataset.evorep); return; }
    if (t.id === "evoCmp") { compareEvo(); return; }
    if (t.dataset.evoback) {
      if (!confirm("Voltar o cérebro da SUA conta para a evolução E" + t.dataset.evoback + "?\n\nO Explorar passa a usar as faixas bloqueadas daquela evolução, as regras de saída voltam a ser as de antes dos ajustes automáticos feitos depois dela e o Ajuste automático fica parado até você clicar em Voltar ao automático.")) return;
      const r = await BB.api("/api/pump/base/evolucoes/" + t.dataset.evoback + "/voltar", { body: {} });
      toast(r.error || "Cérebro voltou para a E" + t.dataset.evoback + (r.saida_restaurada && r.saida_restaurada.length ? " (regras de saída restauradas)" : "") + ".");
      loadEvo(); poll(true); return;
    }
    if (t.id === "evoAuto") {
      if (!confirm("Voltar ao automático? O cérebro volta a usar o que aprendeu agora e o Ajuste automático volta a funcionar.")) return;
      const r = await BB.api("/api/pump/base/automatico", { body: {} }); toast(r.error || "Cérebro de volta ao automático."); loadEvo(); return;
    }
    if (t.dataset.feedf) { FEEDF = t.dataset.feedf; renderFeed(); return; }
    if (t.id === "trShGo") {
      const to = $("trShU").value; if (!to) { toast("Escolha a pessoa."); return; }
      t.disabled = true; const r = await BB.api("/api/pump/traders/share", { body: { to } }); t.disabled = false;
      toast(r.error || "Lista enviada (" + r.carteiras + " carteiras). A pessoa recebe um convite no topo do painel."); if (!r.error) $("trShBox").hidden = true; return;
    }
    if (t.id === "trShBtn") {
      const box = $("trShBox"); box.hidden = !box.hidden; if (box.hidden) return;
      const r = await BB.api("/api/pump/config/share-targets"), us = (r && r.users) || [];
      $("trShU").innerHTML = us.length ? '<option value="">Escolha a pessoa…</option>' + us.map((u) => '<option value="' + esc(u.user_id) + '">' + esc((u.nome || "sem nome") + (u.email ? " · " + u.email : "")) + "</option>").join("") : '<option value="">Nenhum outro usuário</option>';
      $("trShN").textContent = ((D && D.manual) || []).length + " carteira(s) adicionada(s) à mão serão enviadas como convite: a pessoa aceita ou não.";
      return;
    }
    if (t.id === "eqSave" || t.id === "eqSeed") {
      const ws = t.id === "eqSeed" ? ((EQ && EQ.padrao) || []) : $("eqList").value.split(/[\s,;]+/).filter(Boolean);
      const r = await BB.api("/api/pump/copy-equal", { body: { wallets: ws } });
      toast(r.error || ("Lista salva: " + r.wallets.length + " carteiras" + (r.invalidas && r.invalidas.length ? " · ignorados (não são endereço): " + r.invalidas.length : "")));
      $("eqList").blur(); loadEq(); return;
    }
    if (t.closest && t.closest("#sysBox")) { openSys(); return; }
    if (t.dataset.syt && t.closest("#sysTabs")) { sysTab(t.dataset.syt); return; }
    if (t.dataset.sam) { SAM = t.dataset.sam === "real"; loadAbaLucro(); return; }
    // 0.32.19: Configuração do Trader
    if (t.id === "tcSave") { await poll(true); toast("Configurações gravadas (cada campo já grava ao mudar)."); return; }
    if (t.id === "bmReset") {          // 0.32.373: regras do BOOST de volta ao padrão do guia
      if (!confirm("Voltar as regras do BOOST " + (BMRS === "real" ? "da REAL" : "da FICTÍCIA") + " ao padrão do guia? Dá para desfazer em Histórico e voltar.")) return;
      const P = { pump_bm_sol: 0.05, pump_bm_max_open: 3, pump_bm_enter_max_pct: 40, pump_bm_exit_pct: 80, pump_bm_watch_s: 60, pump_bm_min_trend_pct: -3,
        pump_bm_max_dd_pct: 15, pump_bm_min_buy_ratio: 1.2, pump_bm_min_buys: 100, pump_bm_max_top10: 35, pump_bm_stop_pct: 40, pump_bm_trail_start: 10,
        pump_bm_trail_dist: 5, pump_bm_partial_at: 15, pump_bm_partial_frac: 50, pump_bm_no_stop: false, pump_bm_partial_on: true, pump_bm_block_repeat: true,
        pump_bm_vip_skip_repeat: true, pump_bm_block_scam: true, pump_bm_require_safety: true, pump_bm_scam_dump_pct: 70, pump_bm_scam_dump_min: 10,
        pump_bm_twin_min: 10, pump_bm_scam_keep_d: 7, pump_bm_vip_keep_d: 30, pump_bm_fast: true, pump_bm_hist_min: 20, pump_bm_ext_on: true, pump_bm_ext_grow_pct: 10, pump_bm_ext_stop_pct: 25, pump_bm_ext_max_min: 20, pump_bm_real_follow: true, pump_bm_armada: true, pump_bm_sg_after: true, pump_bm_hold_profit_on: false, pump_bm_hold_profit_pct: 10, pump_bm_sybil_on: true, pump_bm_alchemy_backup: true, pump_bm_sybil_alert: true, pump_bm_sybil_top: 15, pump_bm_sybil_max_h: 30, pump_bm_sybil_alert_pct: 20, pump_bm_sybil_bundle_pct: 25, pump_bm_sybil_early_buys: 80, pump_bm_sybil_early_s: 0, pump_bm_sybil_limit_s: 20, pump_bm_tneg_on: true, pump_bm_tneg_sum_s: 60, pump_bm_tneg_streak_on: true, pump_bm_tneg_streak_s: 30, pump_bm_tneg_stop_pct: 25, pump_bm_new_on: true, pump_bm_new_vol_usd: 2000, pump_bm_new_age_max_min: 2, pump_bm_mig_on: true, pump_bm_mig_age_max_min: 0,
        pump_bm_step_on: false, pump_bm_step_mode: 3, pump_bm_step_mix3: true, pump_bm_step_mix4: true, pump_bm_step_mix5: true, pump_bm_step_pct3: 10, pump_bm_step_pct4: 10, pump_bm_step_pct5: 10,
        pump_bm_step_mix6: false, pump_bm_step_mix7: false, pump_bm_step_mix8: false, pump_bm_step_pct6: 10, pump_bm_step_pct7: 10, pump_bm_step_pct8: 10 };
      // 0.32.394: na aba "Regras da REAL" o padrão vai para as regras da REAL
      const body = BMRS === "real" ? Object.fromEntries(Object.entries(P).filter(([k]) => BMR.includes(k.slice(8))).map(([k, v]) => ["pump_bmr_" + k.slice(8), v])) : P;
      setCfg(body).then(() => { if (VIEW === "boost") loadBm(); });
      return;
    }
    if (t.id === "jtFReset") {          // 0.32.102: filtros do Jev Trade de volta à regra padrão
      setCfg({ pump_jt_min_holders: 40, pump_jt_age_min: 5, pump_jt_age_max: 8, pump_jt_janela_min: 2, pump_jt_cresc_pct: 0, pump_jt_prazo_min: 7,
        pump_jt_stop_pct: 25, pump_jt_empate_pct: 50, pump_jt_parcial_pct: 100, pump_jt_parcial_frac: 50, pump_jt_trail_apos: 30,
        pump_jt_trail_pct: 25, pump_jt_saida_det_pct: 15, pump_jt_parado_min: 3, pump_jt_parado_pct: 5 }).then(() => { if (VIEW === "jevtrade") loadJt(); });
      return;
    }
    if (t.id === "tcReset") {
      if (!confirm("Restaurar os Padrões Pump.fun na SUA conta?\n\nCompra 0,1 SOL (fictícia e REAL), slippage real 15%, priority 0,005 SOL, stop −25%, stop móvel em +30% saindo 15 pontos abaixo do pico, stop por tempo 180 s, 1º alvo +100% vende 50%, 2º alvo +300% vende 25% (moonbag 25%), sair quando o dev vende, market cap máximo 100 SOL e curva de 0% a 85%.\n\nA compra REAL passa a ser 0,1 SOL.")) return;
      setCfg({ pump_copy_sol: 0.1, pump_real_max_sol: 0.1, pump_real_slippage_pct: 15, pump_priority_sol: 0.005, pump_real_jito_tip_sol: 0.001,
        pump_stop_pct: 25, pump_trail_enabled: true, pump_trail_start_pct: 30, pump_trail_dist_pct: 15, pump_timestop_on: true, pump_timestop_s: 180, pump_timestop_gain_pct: 0,
        pump_tp1_on: true, pump_tp1_pct: 100, pump_tp1_frac_pct: 50, pump_tp2_pct: 300, pump_tp2_frac_pct: 25, pump_tp_pct: 0,
        pump_exit_dev_sell: true, pump_max_mcap_sol: 100, pump_entry_curve_on: true, pump_entry_curve_min: 0, pump_entry_curve_max: 85 });
      toast("Padrões Pump.fun gravados na sua conta."); return;
    }
    const sk = t.closest && t.closest("[data-saact]"); if (sk) { openSaList(sk.dataset.saact); return; }
    if (t.dataset.sarate) { openSaRate(t.dataset.sarate); return; }
    if (t.dataset.sadet) { openSaDet(+t.dataset.sadet); return; }
    if (t.dataset.gomine) { e.preventDefault(); $("saM").hidden = true; const c = $("stMineCard"); if (c) c.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (t.id === "saMX") { $("saM").hidden = true; return; }
    if (t.dataset.rpclog) { openRpcLog(t.dataset.rpclog); return; }
    if (t.dataset.rpcback) { sysTab("status"); openSys(); return; }
    if (t.id === "flOn" || t.id === "flOff") {
      const uid = t.id === "flOn" ? $("flSel").value : "";
      if (t.id === "flOn" && !uid) { toast("Escolha a conta primeiro."); return; }
      if (t.id === "flOn" && !confirm("A sua conta vai abrir e fechar os mesmos trades dessa conta, na fictícia e — se a sua Execução real estiver ligada — na real, com o valor e os limites da SUA carteira real. Confirmar?")) return;
      const r = await BB.api("/api/pump/follow-user", { body: { user_id: uid } });
      toast(r.error || (uid ? "Copiando os trades de " + r.nome + "." : "Parou de copiar os trades."));
      loadFollow(); return;
    }
    if (t.id === "cfgDiffNo") { $("cfgDiff").hidden = true; return; }
    if (t.dataset.copyapply) {
      const hit = liveCopies().find(([o]) => String(o.id) === String(t.dataset.copyapply)); if (!hit) return;
      const [o, ks] = hit, body = {};
      ks.filter((k) => !cfgEq(cfgNow(k), o.valores[k])).forEach((k) => { body[k] = o.valores[k]; });
      if (!Object.keys(body).length) { $("cfgDiff").hidden = true; return; }
      t.disabled = true;
      await setCfg(body);
      $("cfgDiff").hidden = true; toast("Aplicado: " + Object.keys(body).length + " opção(ões) iguais às de " + (o.de || "outro usuário") + ".");
      return;
    }
    if (t.id === "cfgDiffX" || t.id === "cfgDiff") { $("cfgDiff").hidden = true; return; }
    if (t.dataset.autoFilt) { EX_AUTO.filt = t.dataset.autoFilt; renderAutoTrades(); return; }
    if (t.dataset.realFilt) { EX_AUTO.rfilt = t.dataset.realFilt; renderAutoTrades(); return; }
    if (t.dataset.htab) { HIST.tab = t.dataset.htab; renderHistory(); navFeedMark(); return; }
    if (t.dataset.hres) { HIST.res = t.dataset.hres; HIST.n = 24; renderHistory(); return; }
    if (t.dataset.hh !== undefined && t.closest("#hPer")) { HIST.h = +t.dataset.hh; HIST.n = 24; renderHistory(); return; }
    if (t.dataset.haba != null) { HIST.aba = t.dataset.haba; HIST.w = ""; HIST.n = 24; renderHistory(); return; }
    if (t.dataset.hw) { HIST.w = HIST.w === t.dataset.hw ? "" : t.dataset.hw; HIST.n = 24; renderHistory(); return; }
    if (t.dataset.hrel) { t.disabled = true; const r = await BB.api("/api/pump/trader-report", { body: { aba: HIST.aba, real: realMode() } }); t.disabled = false; if (r.error) { toast(r.error); return; } toast("Relatório salvo na Base geral"); openTrRep(r, null); return; }
    if (t.dataset.trv) { ovShow("Relatório", "carregando…", ""); const r = await BB.api("/api/pump/trader-report/item?id=" + encodeURIComponent(t.dataset.trv)); if (r.error) { $("jtMS").textContent = r.error; return; } openTrRep(r, t.dataset.trem); return; }
    if (t.id === "hMore") { HIST.n += 24; renderHistory(); return; }
    if (t.dataset.abaopen != null) { openAba(+t.dataset.abaopen); return; }
    if (t.dataset.abtab && ABM) { ABM.tab = t.dataset.abtab; ABM.all = false; abaRows(); return; }
    if (t.dataset.abmore && ABM) { ABM.all = true; abaRows(); return; }
    if (t.dataset.abafoco) {
      const a = ABAS_TR.find((x) => x[1] === t.dataset.abafoco);
      if (!confirm("Deixar comprando só " + a[0] + "?\n\nAs outras abas param de abrir compras novas. As posições abertas continuam com stop e venda normais. As opções REAL de cada aba não mudam.")) return;
      abasBackup(); const b = {}; abasKeys().forEach((k) => { b[k] = k === a[1]; }); return abasSet(b);
    }
    if (t.id === "abOff") {
      if (!confirm("Parar as compras novas de todas as abas?\n\nAs posições abertas continuam com stop e venda normais.")) return;
      abasBackup(); const b = {}; abasKeys().forEach((k) => { b[k] = false; }); return abasSet(b);
    }
    if (t.id === "abUndo") {
      let b = null; try { b = JSON.parse(localStorage.getItem(ABAS_MEM) || "null"); } catch (e) { b = null; }
      if (!b) return; if (!confirm("Voltar as abas como estavam antes do último clique?")) return;
      try { localStorage.removeItem(ABAS_MEM); } catch (e) { /* segue */ }
      return abasSet(b);
    }
    if (t.dataset.tlpause) {
      if (!confirm("Pausar este trader por 48 h?\n\nAs cópias dele param nas carteiras FICTÍCIA e REAL até acabar a pausa.")) return;
      const r = await BB.api("/api/pump/wallets", { body: { wallet: t.dataset.tlpause, action: "pause", hours: 48 } });
      toast(r.error ? r.error : "Trader pausado por 48 h"); return loadTopLab();
    }
    if (t.dataset.tusug) {
      const x = TUSUG.find((y) => y.id === t.dataset.tusug); if (!x) return;
      const txt = x.tipo === "trader" ? "A cópia desse trader para nas carteiras FICTÍCIA e REAL até acabar a pausa." : "A regra de saída muda nas carteiras FICTÍCIA e REAL (" + x.alvo + "). Não liga nem desliga a execução real.";
      if (!confirm("Aplicar esta sugestão?\n\n" + x.nome + "\n\n" + txt)) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/tune/apply", { body: { id: x.id } });
      toast(r.error ? r.error : "Aplicado: " + r.nome);
      return loadTuneBase();
    }
    if (t.id === "tuRun") {
      t.disabled = true;
      const r = await BB.api("/api/pump/tune/run", { body: {} });
      t.disabled = false;
      toast(r.error ? "Não rodou: " + r.error : !r.ok ? "Ajuste automático: " + (r.motivo || "desligado") : (r.acoes || []).length ? "Ajuste automático: " + r.acoes.join(", ") : r.testando ? "Ajuste automático: regra em teste, ainda sem base para decidir." : "Ajuste automático: nada para mudar agora.");
      return loadTune();
    }
    if (t.id === "saRun") {
      t.disabled = true;
      const r = await BB.api("/api/pump/study/auto/run", { body: {} });
      t.disabled = false;
      toast(r.error ? "Não rodou: " + r.error : !r.ok ? "Estudo automático desligado." : "Estudo automático: " + r.adicionou + " adicionadas, " + r.aprovou + " aprovadas, " + r.descartou + " descartadas.");
      return loadStudy();
    }
    if (t.id === "stPX") { $("stProf").hidden = true; return; }
    if (t.dataset.stp) return openStudy(t.dataset.stp);
    if (t.dataset.sts) return openShare(t.dataset.sts);
    if (t.id === "stShX") { $("stShare").hidden = true; return; }
    if (t.id === "stShGo") {
      const to = $("stShU").value; if (!to) return;
      const r = await BB.api("/api/pump/study/share", { body: { wallet: $("stShare").dataset.w, to } });
      toast(r.error ? "Não compartilhou: " + r.error : r.already ? "Essa pessoa já estuda essa carteira." : "Carteira compartilhada. Ela já aparece nas Carteiras em estudo da pessoa.");
      if (!r.error) $("stShare").hidden = true;
      return;
    }
    // 0.32.65 (pedido do dono): Copiar igual por carteira — pergunta fictícia ou REAL
    if (t.dataset.eqc) { EQ_W = t.dataset.eqc; const real = !!(D && D.real && D.real.enabled);
      $("eqMS").textContent = EQ_W === "*" ? "TODAS as " + ((EQ && EQ.wallets) || []).length + " carteiras da lista · copia toda compra e venda delas, na hora e sem filtros"
        : EQ_W.slice(0, 4) + "…" + EQ_W.slice(-4) + " · copia TODA compra e venda dela, na hora e sem filtros";
      $("eqMB").innerHTML = "<p>Carteira fictícia: <b>" + (cfg().pump_eq_sol || 0.05) + " SOL</b> por compra; vende a mesma parte quando ela vende.</p><p>Carteira REAL: " + (real ? "<b>até " + cfg().pump_real_max_sol + " SOL</b> por compra" : '<span class="down">execução real desligada</span> (o botão REAL fica guardado e só vale quando você ligar)') + "</p>" +
        '<p class="muted small">Só copia o que o monitor VÊ: se o Status do sistema mostra o Solana RPC com erro (429), as compras dela não chegam e nada é copiado.</p>';
      $("eqM").hidden = false; return; }
    if (t.id === "eqMX") { $("eqM").hidden = true; return; }
    // 0.32.70 (pedido do dono): acompanhar o que a carteira copiada está fazendo
    if (t.dataset.eqd || t.id === "eqDR") { if (t.dataset.eqd) EQ_D = t.dataset.eqd; return openEqDetail(); }
    if (t.id === "eqDX") { $("eqD").hidden = true; return; }
    if (t.dataset.eqgo) { const md = t.dataset.eqgo; if (md === "both" && !confirm((EQ_W === "*" ? "Copiar TODAS as carteiras" : "Copiar esta carteira") + " também na carteira REAL (dinheiro de verdade)?")) return;
      const r = await BB.api("/api/pump/copy-equal/mode", { body: { wallet: EQ_W, mode: md } }); $("eqM").hidden = true;
      toast(r.error || (EQ_W === "*" ? (md === "off" ? "Parou de copiar todas." : r.n + " carteiras copiando " + (md === "both" ? "na fictícia e na REAL." : "na fictícia.")) : md === "off" ? "Parou de copiar esta carteira." : (md === "both" ? "Copiando na fictícia e na REAL" + (r.real_ligada ? "." : " (a REAL só sai quando a Execução real estiver ligada).") : "Copiando na fictícia.") + (r.ligou_modo ? " O Copiar igual foi ligado." : "")));
      poll(true); return loadEq(); }
    // 0.32.38 (pedido do dono): o Copiar do estudo pergunta em qual carteira copiar
    if (t.dataset.stc) { STC_W = t.dataset.stc; const real = !!(D && D.real && D.real.enabled);
      $("stcMS").textContent = STC_W.slice(0, 4) + "…" + STC_W.slice(-4) + " · copia toda compra e venda dela com os filtros de Configurações";
      $("stcMB").innerHTML = "<p>Carteira fictícia: <b>" + (cfg().pump_copy_sol || 0.1) + " SOL</b> por cópia.</p><p>Carteira REAL: " + (real ? "<b>até " + cfg().pump_real_max_sol + " SOL</b> por cópia" : '<span class="down">execução real desligada</span>') + "</p>" +
        '<p class="muted small">A IA acompanha o resultado de verdade: com 8+ trades no prejuízo e acerto abaixo de 40% ela avisa (e para de copiar as que ela mesma aprovou).</p>';
      $("stcBoth").disabled = !real; $("stcM").hidden = false; return; }
    if (t.id === "stcMX") { $("stcM").hidden = true; return; }
    // 0.32.47 (pedido do dono): relatório da carteira em estudo + prompt para o ChatGPT fazer a varredura das transações
    if (t.dataset.stai !== undefined && t.closest("[data-stai]") === t) { STAI_ID = ""; $("staiT").value = "Gerando o relatório…"; $("staiR").value = ""; $("staiRM").textContent = ""; $("staiAn").hidden = true; $("staiM").hidden = false;
      const r = await BB.api("/api/pump/study/ai" + (t.dataset.stai ? "?wallet=" + encodeURIComponent(t.dataset.stai) : ""));
      $("staiT").value = r.error || r.text || "–"; STAI_ID = r.id || "";
      $("staiMT").textContent = "Relatório " + (r.id || "") + " · " + (r.carteiras || 0) + " carteira(s)"; $("staiMS").textContent = "guardado no histórico · copie e mande para o ChatGPT"; loadStudyAi(); return; }
    if (t.dataset.saio) { openStudyAi(t.dataset.saio); return; }
    if (t.id === "saiNewGo") { const b = $("staiM"); STAI_ID = ""; $("staiT").value = "Gerando o relatório das carteiras novas…"; $("staiR").value = ""; $("staiAn").hidden = true; b.hidden = false;
      const r = await BB.api("/api/pump/study/ai/reports/novas", { body: {} }); if (r.error) { $("staiT").value = r.error; return; } openStudyAi(r.id); return; }
    if (t.id === "staiX") { $("staiM").hidden = true; return; }
    if (t.id === "staiCp") { const ta = $("staiT"); ta.select(); try { await navigator.clipboard.writeText(ta.value); } catch (e) { document.execCommand("copy"); }
      if (STAI_ID) { await BB.api("/api/pump/study/ai/reports/" + encodeURIComponent(STAI_ID), { body: { acao: "copiado" } }); $("staiMS").textContent = "copiado · esperando a resposta do ChatGPT para processar"; loadStudyAi(); }
      toast("Copiado e guardado no histórico. Esperando a resposta do ChatGPT."); return; }
    if (t.id === "staiRS") { if (!STAI_ID) return; const r = await BB.api("/api/pump/study/ai/reports/" + encodeURIComponent(STAI_ID), { body: { acao: "resposta", texto: $("staiR").value } });
      if (r.error) { $("staiRM").textContent = r.error; return; }
      // 0.32.53 (pedido do dono): salvou → fecha a janela e o histórico mostra "esperando o Claude analisar"
      $("staiM").hidden = true; toast("Resposta salva (relatório " + STAI_ID + "). Esperando o Claude analisar."); loadStudyAi(); return; }
    if (t.dataset.stcgo) { const tg = t.dataset.stcgo; if (tg === "both" && !confirm("Copiar também na carteira REAL (dinheiro de verdade)?")) return;
      const r = await BB.api("/api/pump/study/copy", { body: { wallet: STC_W, target: tg } }); $("stcM").hidden = true;
      toast(r.error || (tg === "both" ? "Copiando na fictícia e na REAL." : "Copiando só na fictícia.")); poll(true); return loadStudy(); }
    if (t.dataset.str) { if (!confirm("Remover do estudo?")) return; await BB.api("/api/pump/study", { body: { wallet: t.dataset.str, action: "remove" } }); $("stProf").hidden = true; return loadStudy(); }
  });

  // ------------------------------------------------------------------ novidades (só admin: /api/admin/novidades, lista em app/novidades.json)
  let NOV = null, NOV_TIPO = "";
  async function loadNovidades() {
    if (!NOV) {
      const r = await BB.api("/api/admin/novidades");
      if (r.error || !r.itens) { $("tNov").innerHTML = '<tbody><tr><td class="muted">Não consegui carregar a lista de novidades.</td></tr></tbody>'; return; }
      NOV = r.itens;
    }
    const hoje = Date.now(), TAG = { novo: "win", melhoria: "buy", "segurança": "pause", "correção": "trail" };
    const rows = NOV.filter((x) => !NOV_TIPO || x.tipo === NOV_TIPO);
    $("tNov").innerHTML = "<thead><tr><th>Versão</th><th>Data e hora</th><th>Tipo</th><th>Onde fica</th><th>O que é e o que faz</th></tr></thead><tbody>" +
      rows.map((x) => {
        const recente = hoje - new Date(x.data + "T00:00:00").getTime() < 14 * 86400000;
        return '<tr class="' + (recente ? "nov-recente" : "") + '"><td class="mono">' + esc(x.versao) +
          '</td><td class="mono">' + (x.inicio ? esc(new Date(x.inicio).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", second: "2-digit" })) : esc(x.data.split("-").reverse().join("/"))) + '</td><td><span class="tag ' + (TAG[x.tipo] || "neutral") + '">' + esc(x.tipo) +
          "</span>" + (x.area && x.area.length ? '<div class="novarea">' + x.area.map((a) => '<span class="tag neutral">' + esc(a) + "</span>").join("") + "</div>" : "") +
          "</td><td>" + esc(x.onde) + "</td><td><b>" + esc(x.titulo) + '</b><br><span class="muted">' + esc(x.oque) + "</span>" +
          (x.arquivos && x.arquivos.length ? '<div class="novfiles">Código mexido: ' + x.arquivos.map((f) => "<code>" + esc(f) + "</code>").join(" ") + "</div>" : "") + "</td></tr>";
      }).join("") + "</tbody>";
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#novTipo button"); if (!b) return;
    NOV_TIPO = b.dataset.t; document.querySelectorAll("#novTipo button").forEach((x) => x.classList.toggle("on", x === b)); loadNovidades();
  });

  function toast(m) {
    const d = document.createElement("div"); d.textContent = m;
    // 0.32.216 (pedido do dono): o "Salvo." de quando muda a configuração aparece verde e maior, com entrada e saída suaves
    if (/^Salvo\.?$/.test(String(m))) { d.className = "tsaved"; d.textContent = "✓ Salvo"; $("toasts").prepend(d); setTimeout(() => d.remove(), 2600); return; }
    $("toasts").prepend(d); setTimeout(() => d.remove(), 8000);
  }
  const cfg = () => (D && D.cfg) || {};
  const realMode = () => (MODE ? MODE === "real" : !!(D && D.real && D.real.enabled));

  // ------------------------------------------------------------------ navegação
  const TITLES = { visao: ["Visão geral", "sua carteira e o que o bot fez"], traders: ["Top traders", "quem está sendo copiado e por quê"], posicoes: ["Posições", "o que está aberto agora"],
    historico: ["Histórico", "trades fechados, líquidos de taxas"], relatorios: ["Relatórios", "o que está dando certo e errado nas cópias"],
    aprendizado: ["Aprendizado diário", "o que os top traders fazem e o que dá para ajustar"],
    tradershist: ["Traders copiados", "todo o histórico de cada trader que você copiou: ganhos, perdas e cada trade"], semanas: ["Semana × fim de semana", "o resultado de segunda a sexta comparado com sábado e domingo, guardado"], abas: ["Abas de trades", "liga e desliga as compras de cada aba em um clique"], igual: ["Copiar igual", "toda compra e venda das carteiras da lista, sem filtros e sem espera"], elite: ["Maiores traders", "o que os maiores ganhadores fazem, sinais, estudo e compra automática"], explorar: ["Explorar", "novos, quase graduando, graduados e os que mais sobem"], basegeral: ["Base geral", "o cérebro do robô: o que aprendeu com todas as contas, maturidade e evolução"], logs: ["Logs dos robôs", "o que cada robô analisou, fez e por que não fez · guardado sem prazo"], calls: ["Calls quentes", "compras de quem chama, veredito e nota de cada caller"], bruxo: ["Aba do Bruxo", "top trader comprou moeda nova: entrar junto, sair rápido"], jevtrade: ["Jev Trade", "o Jev decide entrada, stop, venda parcial e saída nos tokens novos, em simulação"], boost: ["BOOST da migração", "token graduou para a PumpSwap: entra no começo dos ~5 min de compra e sai antes do fim"], jev: ["JEV (modo sombra)", "cada decisão do Jev nos sinais da Aba do Bruxo e o que teria dado"], base: ["Base da pump.fun", "a vida de cada token novo, criadores e mercado por hora"], listanegra: ["Lista negra", "criadores e carteiras que ninguém copia"], fantasma: ["Estratégias fantasma", "várias regras de saída testadas ao mesmo tempo, só no simulado"], novas: ["Opções novas de cópia", "em teste: ligue para usar ou deixe desligado para descartar"], estudo: ["Carteiras em estudo", "entender o que as carteiras fazem e quanto ganham"], radar: ["Radar de KOLs", "ondas de compras e primeiras vendas nas carteiras em estudo"],
    carteiras: ["Carteiras", "ligar, desligar e quanto entrar na FICTÍCIA e na REAL; as regras das duas ficam num lugar só"], sistema: ["Status do sistema", "conexões, funil das transações e quanto cada serviço usou"], loggeral: ["Log geral", "registro de segurança da sua conta e, para o admin, de todas as contas e o log do servidor"],
usar: ["Usar ou descartar", "telas novas em teste: abra cada uma e decida se fica"], limpeza: ["Limpeza", "telas que saíram do menu para ele ficar mais limpo"], admin: ["Administração", "usuários, sistema e logs"],
    graduando: ["Graduando", "tokens perto de completar a curva: entrar antes de graduar e sair na hora certa (só fictícia)"],
    comparar: ["Comparar config copiada", "usuário X × usuário Y depois de copiar a configuração: ganhos, perdas e o que aconteceu"], ajuda: ["Como funciona", ""] };
  // 0.32.219 (pedido do dono): Feed ao vivo no menu, abaixo de Posições; abre o Histórico na aba Feed
  function navFeedMark() {
    const f = VIEW === "historico" && HIST.tab === "feed";
    document.querySelectorAll('#nav a[data-v="feed"]').forEach((a) => a.classList.toggle("on", f));
    if (f) document.querySelectorAll('#nav a[data-v="historico"]').forEach((a) => a.classList.remove("on"));
  }
  let VIEW = "visao";
  // layout A (pedido do dono, 29/11): visual claro com só BOOST, Histórico, Carteiras e Administração; a escolha é de web/layout.js
  const LA = !!(document.documentElement && document.documentElement.dataset && document.documentElement.dataset.layout === "a");
  const laMenus = () => (ME && ME.role === "admin" ? ["boost", "historico", "carteiras", "admin"] : ["historico", "carteiras"]);
  const laPosView = () => laMenus()[0];             // sem o menu Posições, as abertas aparecem na 1ª tela do usuário
  const laAviso = () => { if (LA) setTimeout(() => document.dispatchEvent(new Event("pf:render")), 0); };
  // arruma as telas do layout A: as posições abertas entram no BOOST (ou no Histórico), o BOOST abre em 2 colunas e as
  // partes de cada tela sobem para o topo. Só move quadros que já existem: botões e números são os mesmos.
  function laSetup() {
    if (!LA) return;
    $("shell").classList.remove("mini");
    const tela = (v) => document.querySelector('section.view[data-view="' + v + '"]');
    const pos = $("posCards").closest(".card"), hist = tela("historico"), adm = tela("admin");
    pos.classList.add("a-pos"); pos.dataset.nosanf = "1"; pos.querySelector("header h2").childNodes[0].textContent = "Comprado agora ";
    if (laPosView() === "boost") laSetupBoost(); else hist.prepend(pos);
    hist.prepend($("hTabs"));
    adm.prepend($("admTabs"));
    laSetupCarteiras(tela("carteiras"));
  }
  // Carteiras enxuta (pedido do dono, 29/11: "reveja as outras telas, deixe tudo bem organizado"): Fictícia, Real e Regras e
  // chaves, com o essencial. Nada muda de valor: o que sai da tela continua valendo e é ajustado no visual clássico.
  function laSetupCarteiras(sec) {
    const some = (x) => x && x.classList.add("a-fora"), titulo = (c) => ((c.querySelector("header h2") || {}).textContent || "").trim();
    const nomes = { sim: "Fictícia", real: "Real", ambas: "Regras e chaves" };
    $("walTabs").querySelectorAll("[data-wm]").forEach((b) => { if (nomes[b.dataset.wm]) b.textContent = nomes[b.dataset.wm]; });
    const campos = (c, keys) => c.querySelectorAll(".field").forEach((x) => { if (!keys.some((k) => x.querySelector('[data-cfg="' + k + '"],[data-toggle="' + k + '"]'))) some(x); });
    sec.querySelectorAll('[data-wp="sim"] .card').forEach((c) => {
      c.classList.add("a-wal");
      if (/^Só na/.test(titulo(c))) { campos(c, ["pump_sim_balance_sol"]); c.querySelector("header h2").textContent = "Recomeçar a carteira fictícia"; some(c.querySelector("header .sub")); }
      else campos(c, ["pump_copy_enabled", "pump_copy_sol", "pump_max_open"]);
    });
    sec.querySelectorAll('[data-wp="real"] .card').forEach((c) => {
      if (!c.id && /^Carteira REAL/.test(titulo(c))) { c.classList.add("a-wal"); campos(c, ["pump_copy_enabled", "pump_real_max_sol", "pump_real_max_open"]); }
    });
    const so = $("realOnlyCard");
    if (so) { so.querySelector("header h2").textContent = "Proteções da REAL"; some(so.querySelector("header .sub")); so.querySelectorAll("details.rgrp").forEach((d) => { if (/^Espelho/.test(d.querySelector("summary").textContent.trim())) some(d); }); }
    sec.querySelectorAll('.card[data-ct="copia"]').forEach((c) => { if (!/^[BC]\./.test(titulo(c))) some(c); });
    const nota = document.createElement("p"); nota.className = "a-nota muted"; nota.textContent = "Aqui ficam só os ajustes essenciais. Os outros continuam valendo e são ajustados no tema Clássico.";
    $("walTabs").after(nota);
    const enxuga = () => ["wKpisS", "wKpis"].forEach((id) => { if ($(id)) $(id).querySelectorAll(".kpi").forEach((k) => k.classList.toggle("a-fora", /USDC|Compras possíveis/.test(k.textContent))); });
    ["wKpisS", "wKpis"].forEach((id) => { if ($(id)) new MutationObserver(enxuga).observe($(id), { childList: true }); });
  }
  // BOOST simples (pedido do dono, 29/11: "o BOOST bem simples, o complicado numa aba de configuração"): "Ao vivo" responde se
  // está ligado, quanto ganhou e os últimos trades; "Configuração" fica com o essencial. O resto continua no visual clássico.
  function laSetupBoost() {
    const el = (tag, cls, html) => { const x = document.createElement(tag); x.className = cls; if (html) x.innerHTML = html; return x; };
    const status = $("bmStatusC"), wal = $("bmWal"), regras = $("bmRSBar").closest(".card"), next = $("bmNext");
    $("bmActC").classList.add("a-fora"); $("bmT").closest(".card").classList.add("a-fora");
    document.querySelectorAll('section[data-view="boost"] .card[data-bmt="regras"]').forEach((c) => { if (c !== status && c !== regras && c !== next) c.classList.add("a-fora"); });
    status.dataset.bmt = "tokens"; status.dataset.nosanf = "1"; status.classList.add("a-liga");
    status.querySelector("header h2").textContent = "BOOST";
    const nome = (k, t) => { const b = status.querySelector('[data-toggle="' + k + '"]'); if (b) b.parentElement.querySelector("span").textContent = t; };
    nome("pump_bm_on", "Ligar o BOOST"); nome("pump_bm_real", "Comprar na REAL (dinheiro de verdade)");
    status.append(el("div", "a-aviso a-semmoeda", "⚠️ O BOOST está sem receber moedas agora. Ele volta sozinho quando a conexão voltar."),
      el("div", "a-aviso a-panico", "🚨 Modo pânico ligado: no horário escolhido o BOOST entra com menos."),
      el("div", "a-aviso a-realon", '<span>⚠️ "Comprar na REAL" está ligado (dinheiro de verdade).</span><button type="button" class="btn sm" data-areal="1">Ver a REAL</button>'));
    status.querySelectorAll(".a-aviso").forEach((x) => { x.hidden = true; });
    const ult = el("div", "card a-ult", '<header><div><h2>Últimos trades</h2></div><div class="sp"></div><button type="button" class="btn sm" data-aver="1">Ver todos</button></header><div id="aUlt"></div>');
    ult.dataset.bmt = "tokens"; ult.dataset.nosanf = "1";
    // 0.32 · pedido do dono (29/11): a carteira ocupa a tela toda "como era antigamente" (com Histórico dos períodos e FICTÍCIA ×
    // REAL embaixo), sem o quadro "Comprado agora"; os últimos trades vêm abaixo, também na largura toda
    wal.dataset.bmt = "tokens";
    // aviso que só aparece com compra REAL aberta (pedido do dono, 29/11: "sim, coloca"): é o único lugar do A para vendê-la
    const agora = el("div", "card a-agora", '<header><div><h2>⚠️ Comprado agora (dinheiro de verdade)</h2></div></header><div id="aAgora"></div>');
    agora.dataset.bmt = "tokens"; agora.dataset.nosanf = "1"; agora.hidden = true;
    $("bmTabs").after(agora, status, wal, ult);
    // Configuração: as regras essenciais, a proteção (horário da REAL e modo pânico) e os próximos trades
    const prot = el("div", "card a-prot", '<header><div><h2>Proteção</h2><div class="sub">horário da REAL e modo pânico</div></div></header><div class="bmctl"></div>');
    prot.dataset.bmt = "regras"; prot.dataset.nosanf = "1";
    prot.lastElementChild.append(status.querySelector(".bmsched"), status.querySelector(".bmp-pan"));
    regras.classList.add("a-regras"); regras.dataset.nosanf = "1"; regras.querySelector("header h2").textContent = "Configuração";
    regras.querySelector("header .sub").textContent = "o essencial · os outros ajustes ficam no tema Clássico e continuam valendo";
    const lado = el("div", "a-cfg"); lado.dataset.bmt = "regras"; regras.before(lado); lado.append(regras, prot);   // 0.32 (dono, 29/11): um quadro ao lado do outro
    next.dataset.bmt = "regras"; lado.after(next);
    const l = document.querySelector('#navBoostSub [data-bmgo="tokens"]'); if (l) l.textContent = "Ao vivo";
    const r = document.querySelector('#navBoostSub [data-bmgo="regras"]'); if (r) r.textContent = "Configuração";
    $("bmTabs").querySelector('[data-bmt="tokens"]').textContent = "Ao vivo";
    $("bmTabs").querySelector('[data-bmt="regras"]').textContent = "Configuração";
    const como = $("bmTabs").querySelector('[data-bmt="como"]'); como.textContent = "?"; como.title = "Como funciona"; como.setAttribute("aria-label", "Como funciona");
  }
  const LA_ESS = ["sol", "max_open", "no_stop", "stop_pct", "exit_pct"];
  const LA_ABERTA = new Set();                       // posições com "Detalhes" aberto (a lista é redesenhada a cada 2 s)
  const laNomes = (h) => (LA ? h.replace(/"Entrar sozinho(?: \(FICTÍCIA\))?"/g, '"Ligar o BOOST"').replace(/"Também na REAL"/g, '"Comprar na REAL"') : h);
  const laBoostTrades = (rm) => ((D && D.trades) || []).filter((t) => !!t.real === rm && (t.origem === "boostmig" || /boost/i.test(t.aba || "")))
    .sort((a, b) => String(b.closed_at).localeCompare(String(a.closed_at)));
  function laBoost() {
    if (!LA || !D || laPosView() !== "boost") return;
    const c = cfg() || {}, rm = realMode(), st = $("bmStatusC");
    st.dataset.mode = rm ? "real" : "sim";
    // todas as compras REAIS abertas (qualquer tela), com a Fictícia ou a Real escolhida no topo; fictícia nunca entra
    const R = (D.positions || []).filter((p) => !!p.real);
    document.querySelector(".a-agora").hidden = !R.length;
    hSet("aAgora", R.map(laAgora).join(""));
    st.querySelector(".a-semmoeda").hidden = !(BM && BM.ws === false);
    st.querySelector(".a-panico").hidden = !c.pump_bm_panic_on;
    st.querySelector(".a-realon").hidden = rm || !c.pump_bm_real;
    const regras = document.querySelector(".a-regras");
    if (regras) {
      regras.classList.toggle("a-propria", !!c.pump_bmr_on);              // só com regras próprias da REAL aparece a escolha
      if (!c.pump_bmr_on && BMRS === "real") bmRealShow("sim");
      regras.querySelectorAll(".bmrow").forEach((r) => r.classList.toggle("a-ess", LA_ESS.includes(bmKey(r))));
      regras.querySelectorAll(".bmsec").forEach((d) => { const tem = !!d.querySelector(".a-ess"); d.classList.toggle("a-fora", !tem); if (tem && !d.open) d.open = true; });
    }
    const L = laBoostTrades(rm).slice(0, 5);
    hSet("aUlt", L.length ? L.map((t) => '<div class="a-t"><b>' + esc(t.symbol || "?") + '</b><small class="muted">' + dt(t.closed_at) + '</small><span class="' + (t.pnl_sol > 0 ? "up" : "down") + '"><b>' + pc(t.pnl_pct) + "</b> " + sg(t.pnl_sol, " SOL") + "</span></div>").join("")
      : '<div class="empty">Nenhum trade do BOOST nesta carteira ainda.</div>');
  }
  const laAgora = (p) => { const pct = p.pnl_now_pct, up = (pct != null ? pct : p.chg_pct || 0) >= 0;
    return '<article class="a-p is-real"><div class="a-p-n">' + pfM(p.mint, p.symbol) + "<small>" + s4(p.sol_in) + " SOL investidos</small></div>" +
      '<div class="a-p-g ' + (up ? "up" : "down") + '"><b>' + (pct == null ? "–" : pc(pct)) + "</b><small>" + (p.pnl_now_sol == null ? "" : sg(p.pnl_now_sol, " SOL")) + "</small></div>" +
      (p.selling ? '<span class="tag pause">Vendendo…</span>' : btn("Vender", "close", { id: p.id, real: 1, frac: 1 }, "pill no")) +
      (p.sell_error ? '<div class="pc-err down">' + esc(p.sell_error) + "</div>" : "") + "</article>"; };
  // posição em uma linha: ganho, valor, quando sai e Vender; tudo o mais fica em "Detalhes"
  function laPos(p, c) {
    const open = p.open_t || (p.opened_at ? new Date(p.opened_at).getTime() / 1000 : null), h = p.hold_s;
    const rest = h != null && open && h < 3e8 ? h - (Date.now() / 1000 - open) : null;
    const sai = h != null && h >= 3e8 ? "sem limite de tempo" : rest == null ? "aberta há " + agoIso(p.opened_at) : rest > 0 ? "sai em até " + hms(rest) : "saindo";
    const pct = p.pnl_now_pct, up = (pct != null ? pct : p.chg_pct || 0) >= 0, id = String(p.id);
    return '<article class="a-p' + (p.real ? " is-real" : "") + '"><div class="a-p-n">' + pfM(p.mint, p.symbol) + (p.real ? ' <span class="tag real">REAL</span>' : "") + "<small>" + s4(p.sol_in) + " SOL · " + sai + "</small></div>" +
      '<div class="a-p-g ' + (up ? "up" : "down") + '"><b>' + (pct == null ? "–" : pc(pct)) + "</b><small>" + (p.pnl_now_sol == null ? "" : sg(p.pnl_now_sol, " SOL")) + "</small></div>" +
      (p.selling ? '<span class="tag pause">Vendendo…</span>' : btn("Vender", "close", { id: p.id, real: p.real ? 1 : 0, frac: 1 }, "pill no")) +
      (p.sell_error ? '<div class="pc-err down">' + esc(p.sell_error) + "</div>" : "") +
      '<details class="a-mais" data-apid="' + esc(id) + '"' + (LA_ABERTA.has(id) ? " open" : "") + "><summary>Detalhes</summary>" + (LA_ABERTA.has(id) ? posCard(p, c) : "") + "</details></article>";
  }
  document.addEventListener("toggle", (e) => {
    const d = e.target; if (!d.classList || !d.classList.contains("a-mais") || d.open === LA_ABERTA.has(d.dataset.apid)) return;
    if (d.open) LA_ABERTA.add(d.dataset.apid); else LA_ABERTA.delete(d.dataset.apid);
    renderPositions();
  }, true);
  document.addEventListener("click", (e) => {
    if (!LA || !e.target.closest) return;
    if (e.target.closest("[data-areal]")) { document.querySelector('#modeSeg [data-mode="real"]').click(); return; }
    if (e.target.closest("[data-aver]")) { const t = laBoostTrades(realMode())[0]; HIST.tab = "tr"; HIST.aba = (t && t.aba) || ""; HIST.w = ""; location.hash = "#historico"; }
  });
  function route() {
    let v = (location.hash || "#visao").slice(1);
    // 0.32.193 (pedido do dono): Execução real, Configurações e Configuração do Trader viraram Carteiras; Feed foi para o
    // Histórico e Changelog para o Log geral. Os links antigos continuam levando ao lugar novo.
    const MOVED = { real: "carteiras", config: "carteiras", tradercfg: "carteiras", feed: "historico", novidades: "loggeral" };
    if (MOVED[v]) {
      if (v === "real") WALT = "real";
      if (v === "tradercfg") { WALT = "ambas"; CFT = "copia"; }
      if (v === "config") { WALT = "ambas"; CFT = "chaves"; }
      if (v === "feed") { HIST.tab = "feed"; setTimeout(navFeedMark, 0); }
      if (v === "novidades") LGT = "chg";
      v = MOVED[v];
      try { history.replaceState(null, "", "#" + v); } catch (e) { /* */ }
    }
    if (LA && !laMenus().includes(v)) { if (v && v !== "visao") toast("Essa tela só existe no tema Clássico (troque no menu da sua foto)."); v = laMenus()[0]; try { history.replaceState(null, "", "#" + v); } catch (e) { /* */ } }
    VIEW = TITLES[v] ? v : "visao";
    // Administração e o menu "Usar ou descartar" (0.17.3, pedido do dono em 2026-10-25) são só do admin
    if (["admin", "novidades", "estudo", "radar", "relatorios", "aprendizado", "novas", "fantasma", "listanegra", "base", "explorar", "elite", "igual", "comparar", "basegeral", "abas", "logs", "calls", "bruxo", "graduando"].includes(VIEW) && !(ME && ME.role === "admin")) VIEW = "visao";
    document.querySelectorAll(".view").forEach((s) => (s.hidden = s.dataset.view !== VIEW));
    document.querySelectorAll("#nav a").forEach((a) => a.classList.toggle("on", a.dataset.v === VIEW)); navFeedMark();
    document.querySelectorAll("#tabbar [data-tv]").forEach((a) => a.classList.toggle("on", a.dataset.tv === VIEW));
    if ($("tbMenu")) $("tbMenu").classList.toggle("on", !["visao", "traders", "posicoes", "historico"].includes(VIEW));
    // 0.32.184: as telas do Usar ou descartar acendem o link dele no menu
    if (USAR_V.includes(VIEW) && $("navGrp")) { $("navGrp").classList.add("on"); if ($("navLimp")) $("navLimp").classList.add("on"); }   // 0.32.553: dentro da Limpeza
    document.querySelectorAll('#navLimpSub [data-limgo]').forEach((a) => a.classList.toggle("on", LIMPA_V.includes(VIEW) || VIEW === "limpeza"));
    // 0.32.444 (pedido do dono): Top traders, Posições, Feed, Semana × fim de semana e Como funciona foram para o menu Limpeza
    if (LIMPA_V.includes(VIEW) && $("navLimp")) $("navLimp").classList.add("on");
    const laB = LA && VIEW === "boost", laSubTxt = { historico: "o que o robô já comprou e vendeu", carteiras: "ligar, desligar e proteger o seu dinheiro" }[VIEW];
    $("pgTitle").textContent = laB ? "BOOST" : TITLES[VIEW][0]; $("pgSub").textContent = laB ? "o robô compra e vende sozinho moedas que acabaram de migrar" : (LA && laSubTxt) || TITLES[VIEW][1];
    navGroups(); navCrumb();
    // 0.32.553 (dono, 29/11: "depois de aberto o menu BOOST, clicar no nome BOOST fecha tudo"): no celular, tocar em BOOST ou
    // Limpeza deixa a gaveta aberta para escolher a parte no submenu (antes fechava e o submenu nunca aparecia)
    if (NAV_KEEP) NAV_KEEP = false; else closeDrawer();
    if (VIEW === "visao") { loadDaily(); loadApplied(); buildAllCfg(); loadFollow(); loadWk(true); }
    if (VIEW === "semanas") loadWk(true);
    if (VIEW === "tradershist") loadTH(true);
    if (VIEW === "carteiras") { drawRealTabs(); drawTabGate(); buildAllCfg(); loadFollow(); loadSecrets(); loadApplied(); loadConfigUsers(); loadCmpAll().then(() => cfgTab()); loadQ().then(() => cfgTab()); cfgTab(); walTab(); walletLoad(true); loadMirror(); loadSg(); if (WALT === "hist") loadCfgHist(); }
    if (VIEW === "admin") { admTab(ADMT); loadApiUsage(); loadAdmin(); loadSysKeys(); loadUsers(); }
    if (VIEW === "loggeral") lgTab();
    if (VIEW === "sistema") { sysTab(); openSys(); }
    if (VIEW === "graduando" && window.GRAD) window.GRAD.open();     // 0.32.583: web/graduando.js
    if (VIEW === "usar") loadUsar(true);
    if (VIEW === "relatorios") loadReports();
    if (VIEW === "fantasma") loadGhosts();
    if (VIEW === "listanegra") loadBlacklist();
    if (VIEW === "base") loadBase();
    if (VIEW === "explorar") { loadExplore(); renderAutoTrades(); loadAutoTrades(true); loadApplied(); loadConfigUsers(); }
    if (VIEW === "comparar") loadCompare();
    if (VIEW === "basegeral") loadBaseGeral();
    if (VIEW === "logs") showLogTab(LOGTAB);
    if (VIEW === "calls") loadCalls();
    if (VIEW === "bruxo") { loadBruxo(); loadBxReports(); }
    if (VIEW === "jev") loadJev();
    if (VIEW === "jevtrade") loadJt();
    if (VIEW === "boost") { bmTab(); loadBm(); }
    if (VIEW === "basegeral") { loadRsBase(); loadBrainShadow(); loadTuneBase(); loadTrBase(); }
    if (VIEW === "abas") loadAbas();
    if (VIEW === "traders") trTab();
    if (VIEW === "elite") { loadElite(); loadSteps(); }
    if (VIEW === "igual") { loadEq(); loadEqRep(); }
    if (VIEW === "aprendizado") loadLearning();
    if (VIEW === "estudo") { loadStudy(); loadStudyAi(); }
    if (VIEW === "radar") loadRadar(true);
    render();
    laAviso();
    window.scrollTo(0, 0);
  }
  function closeDrawer() { $("side").classList.remove("open"); $("scrim").classList.remove("open"); }
  // 0.32.558 (pedido do dono, 29/11: reestruturação da navegação): menu em grupos que abrem e fecham (o grupo da tela aberta
  // abre sozinho; o resto fica como você deixou) e o caminho no topo ("Trading › BOOST › Regras")
  function navGroups() {
    document.querySelectorAll("#nav .navg").forEach((g) => {
      let fechado = false; try { fechado = localStorage.getItem("pf_navg_" + g.dataset.g) === "0"; } catch (e) { /* */ }
      if (g.querySelector("a.on")) fechado = false;
      g.classList.toggle("fechado", fechado);
      const h = g.querySelector(".navgh"); if (h) h.setAttribute("aria-expanded", String(!fechado));
    });
  }
  function navCrumb() {
    const el = $("crumb"); if (!el) return;
    const T = (v) => (TITLES[v] || [v])[0], parts = [];
    const lk = document.querySelector('#nav a[data-v="' + VIEW + '"]:not([hidden])');
    const grp = (a) => { const g = a && a.closest(".navg"); return g ? g.querySelector(".navgh span").textContent : ""; };
    if (lk) { parts.push(grp(lk)); if (lk.closest(".navsub")) parts.push(T("limpeza")); }
    else if (USAR_V.includes(VIEW)) parts.push(grp($("navLimp")), T("limpeza"), T("usar"));
    else if (LIMPA_V.includes(VIEW)) parts.push(grp($("navLimp")), T("limpeza"));
    parts.push(T(VIEW));
    if (VIEW === "boost") { const b = document.querySelector("#navBoostSub a.on"); if (b && b.dataset.bmgo !== "tokens") parts.push(b.textContent); }
    const h = parts.filter(Boolean).map((p, i, a) => i === a.length - 1 ? "<b>" + esc(p) + "</b>" : esc(p)).join(' <i aria-hidden="true">›</i> ');
    if (el.innerHTML !== h) el.innerHTML = h;
  }
  document.addEventListener("click", (e) => {
    const h = e.target.closest && e.target.closest(".navgh"); if (!h) return;
    const g = h.closest(".navg"), fechado = !g.classList.contains("fechado");
    g.classList.toggle("fechado", fechado); h.setAttribute("aria-expanded", String(!fechado));
    try { localStorage.setItem("pf_navg_" + g.dataset.g, fechado ? "0" : "1"); } catch (er) { /* */ }
  });
  let NAV_KEEP = false;
  // 0.32.555 (dono, 29/11: "clicar de novo no BOOST esconde o submenu dele"): já na tela, clicar no nome abre/fecha o submenu;
  // entrar na tela vindo de outra abre de novo
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("#navBoost,#navLimp"); if (!a) return;
    if (a.classList.contains("on")) { e.preventDefault(); e.stopImmediatePropagation(); a.classList.toggle("subfechado"); a.setAttribute("aria-expanded", String(!a.classList.contains("subfechado"))); return; }
    a.classList.remove("subfechado"); a.setAttribute("aria-expanded", "true");
  }, true);
  document.addEventListener("click", (e) => {
    const a = e.target.closest && e.target.closest("#navBoost,#navLimp");
    if (a && $("side").classList.contains("open")) { NAV_KEEP = true; setTimeout(() => { NAV_KEEP = false; }, 1500); }
  }, true);

  // ------------------------------------------------------------------ notificações (som + aviso)
  let NTF = false, NTF_AT = 0;
  try { NTF = localStorage.getItem("ntf") === "1"; } catch (e) { /* */ }
  // 0.32.52 (pedido do dono): voz em português nos trades que fecham — o próprio navegador fala (speechSynthesis), nada instalado.
  // {pct} vira o % do resultado. As frases ficam só neste navegador.
  const VOZ_PAD = { win: "Deu lucro, porra! Mais {pct} por cento.", loss: "Porra, deu merda! Menos {pct} por cento.", buy: "Opa, comprei umas coisas aqui, vamo ver no que dá!" };
  let VOZ = false, VOZ_F = { ...VOZ_PAD };
  // 0.32.54 (dono: "só bip, a voz não funciona"): a Voz vem LIGADA (antes começava desligada); o navegador só deixa falar depois
  // de um clique na página (destravado no 1º clique); a fala fica guardada numa variável (o Chrome descartava antes de falar)
  try { const v = localStorage.getItem("ntf_voz"); VOZ = v === null ? true : v === "1"; VOZ_F = { ...VOZ_PAD, ...JSON.parse(localStorage.getItem("ntf_voz_f") || "{}") }; } catch (e) { VOZ = true; }
  let VOZES = [], VOZ_OK = false;
  function loadVoices() { try { VOZES = window.speechSynthesis ? window.speechSynthesis.getVoices() : []; } catch (e) { VOZES = []; } }
  try { if (window.speechSynthesis) { loadVoices(); window.speechSynthesis.addEventListener("voiceschanged", loadVoices); } } catch (e) { /* */ }
  function ptVoice() { return VOZES.find((v) => /pt-BR/i.test(v.lang) && /natural|online|google/i.test(v.name)) || VOZES.find((v) => /pt-BR/i.test(v.lang)) || VOZES.find((v) => /^pt/i.test(v.lang)) || null; }
  function unlockVoice() {
    if (VOZ_OK || !window.speechSynthesis) return; VOZ_OK = true;
    try { const u = new SpeechSynthesisUtterance(" "); u.volume = 0; window.speechSynthesis.speak(u); } catch (e) { /* */ }
  }
  ["pointerdown", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, unlockVoice, { passive: true }));
  function say(text) {
    try { const S = window.speechSynthesis; if (!S || !text) return false;
      if (!VOZES.length) loadVoices();
      const u = new SpeechSynthesisUtterance(text), v = ptVoice();
      if (v) u.voice = v; u.lang = "pt-BR"; u.rate = 1.05; u.volume = 1;
      (window.__fala = window.__fala || []).push(u); u.onend = u.onerror = () => { window.__fala = (window.__fala || []).filter((x) => x !== u); };
      if (S.paused) S.resume(); S.speak(u); return true; } catch (e) { return false; }
  }
  function sayTrade(k, msg) {
    if (VOZ && /compra (automática|manual)|comprou/i.test(msg || "") && !/NÃO feita|não copiou|pausad/i.test(msg || "")) { say(VOZ_F.buy || VOZ_PAD.buy); return; }
    if (!VOZ || (k !== "win" && k !== "loss")) return;
    const m = /→\s*[+\-−]?[0-9.]+\s*SOL\s*\(([+\-−]?[0-9.]+)%\)/.exec(msg || "");
    const pct = m ? Math.round(Math.abs(Number(m[1].replace("−", "-")))) : "";
    say(String(VOZ_F[k] || "").replace("{pct}", pct));
  }
  // 0.31.51 (pedido do dono): o sino mostra quantas notificações chegaram desde a última vez que você olhou; clicar abre a
  // lista (o que foi, quando). O som e o aviso do navegador ligam e desligam dentro da lista.
  let NTFL = [], NTFU = 0;
  // 0.32.74 (pedido do dono): o que os traders copiados fazem (Monitor ao vivo) também no sino e no Histórico
  const MON_AC = { entrou: '<span class="tag win">Entrou</span>', aumentou: '<span class="tag win">Aumentou</span>', saiu: '<span class="tag loss">Saiu</span>', "vendeu parte": '<span class="tag pause">Vendeu parte</span>' };
  const MON_H = ["Hora", "Há", "Trader", "Ação", "Token", "SOL", "Preço", "Mcap", "Resultado dele", ""];
  function monRow(e) {
    return [dt(e.t * 1000), agoT(e.t), pfW(e.wallet, e), MON_AC[e.action] || esc(e.action), pfM(e.mint, e.symbol), s4(e.sol), ex(e.price), e.mcap_sol == null ? "–" : f(e.mcap_sol, 0) + " SOL",
      e.kind === "sell" ? (e.pnl_pct == null ? '<span class="dim">entrada não vista</span>' : pc(e.pnl_pct)) + (e.sold_pct != null ? "<small>" + e.sold_pct + "% da posição</small>" : "") : '<span class="dim">–</span>', tx(e.signature)];
  }
  let HMONF = "all", NTAB = "meus", NTF_TSEEN = 0, NTF_TNEW = 0;
  function renderHMon() {
    if (!$("hMon") || !D) return;
    document.querySelectorAll("#hMonSeg button").forEach((b) => b.classList.toggle("on", b.dataset.hf === HMONF));
    const L = (D.live || []).filter((e) => HMONF === "all" || e.kind === HMONF);
    $("hMonSub").textContent = (D.live || []).length + " movimentos · os últimos 200 vistos pelo monitor (recomeça quando o sistema atualiza)";
    table("hMon", MON_H, L.map(monRow), "Nenhum movimento dos traders copiados visto ainda.");
  }
  function ntfTraders() {
    if (!D) return;
    const L = D.live || [], last = L.length ? L[0].t : 0;
    if (!NTF_TSEEN) NTF_TSEEN = last || 1;                       // ao abrir o painel, o que já existia não conta como novo
    else if (last > NTF_TSEEN) { NTF_TNEW += L.filter((e) => e.t > NTF_TSEEN).length; NTF_TSEEN = last; }
    if ($("ntfTabT")) $("ntfTabT").textContent = "Traders copiados" + (NTF_TNEW ? " (" + (NTF_TNEW > 99 ? "99+" : NTF_TNEW) + " novos)" : "");
    if (NTAB === "traders" && !$("ntfP").hidden) ntfList();
  }
  function ntfBtn() {
    const b = $("ntfB");
    b.innerHTML = '🔔<span class="ntfl"> Notificações: ' + (NTF ? "ON" : "OFF") + "</span>" + (NTFU ? ' <span class="ntfc">' + (NTFU > 99 ? "99+" : NTFU) + "</span>" : "");
    b.className = "btn tgl ntf " + (NTF ? "on" : "off");
    if ($("ntfS")) { $("ntfS").textContent = "Som e aviso"; $("ntfS").className = "btn sm tgl sw " + (NTF ? "on" : "off"); $("ntfS").setAttribute("role", "switch"); $("ntfS").setAttribute("aria-checked", String(NTF)); }
  }
  function ntfPush(e, unread) {
    NTFL.unshift({ at: e.at, msg: e.msg, k: classify(e.msg), real: /REAL/.test(e.msg) }); NTFL = NTFL.slice(0, 100);
    if (unread) NTFU++;
    ntfBtn(); if (!$("ntfP").hidden) ntfList();
  }
  // 0.32.34 (pedido do dono): clicar numa notificação abre o que aconteceu — a posição aberta, ou o trade fechado com o motivo
  function ntfSymbol(msg) {
    const m = /fechou (\S+) copiado|compra (?:automática|manual)[^:]*: (\S+)|copiou [^:]+: compra (\S+)|\] (\S+): (?:vendendo|trader saiu|saída)|compra (\S+) NÃO feita|fechou ([^\s(]+)|^(?:\[PUMP (?:SIM|REAL)\]\s*)?([^\s:(]+): (?:vendeu|saída|vendendo|trader saiu|comprou)/i.exec(msg || "");
    return m ? (m[1] || m[2] || m[3] || m[4] || m[5] || m[6] || m[7]) : null;
  }
  // 0.32.201 (pedido do dono): ganho antes das taxas, taxas pagas e líquido de cada trade. Trade antigo sem taxa guardada fica "–"
  const hGross = (t) => (t.gross_sol != null ? t.gross_sol : t.fees_sol != null ? (t.pnl_sol || 0) + t.fees_sol : null);
  // 0.32.580 (pedido do dono, 30/11: "0,05 deu 10% positivo: mostrar 0,055*"): o valor que a pessoa aplicou (sem o aluguel da
  // conta do token, que volta) e quanto ele virou SEM taxas, com * — nos Detalhes ficam as taxas e o resultado final com elas.
  const hAplic = (t) => (t.valor_aplicado != null ? +t.valor_aplicado : Math.max(0, (t.sol_in || 0) - (t.aluguel_sol || t.conta_devolvida_sol || 0)));
  const hSem = (t) => { const g = hGross(t); return g == null ? null : hAplic(t) + g; };
  const hAplicTxt = (t) => { const v = hSem(t), g = hGross(t);
    return s4(hAplic(t)) + (v == null ? "" : ' → <b class="hc-st ' + (g >= 0 ? "up" : "down") + '" title="Sem taxas. Abra Detalhes para ver as taxas e o resultado final com elas.">' + s4(v) + "*</b>"); };
  const hFees = (g, fee, net) => '<div class="abc-n hc-f"><div><small>' + (g != null && g < 0 ? "Perda geral" : "Ganho geral") + "</small><b>" + (g == null ? "–" : sg(g, "") + usdSub(g)) + "</b></div><div><small>Taxas pagas</small><b>" + (fee == null ? "–" : s4(fee) + usdSub(fee, true)) + "</b></div><div><small>Líquido</small><b>" + sg(net, "") + usdSub(net) + "</b></div></div>";
  function openTradeDet(t) {
    const row = (k, v) => "<tr><td><b>" + k + "</b></td><td>" + v + "</td></tr>", gross = hGross(t), fp = t.fee_parts || {};
    const partes = [["plataforma", fp.platform], ["PumpPortal", fp.portal], ["rede", fp.network]].filter((x) => x[1] > 0).map((x) => x[0] + " " + s4(x[1])).join(" · ");
    $("posMT").innerHTML = (t.real ? '<span class="tag real">REAL</span> ' : '<span class="tag sim">FICTÍCIA</span> ') + esc(t.symbol || "") + " · fechada " +
      '<span class="tag ' + ((t.pnl_sol || 0) > 0 ? "win" : "loss") + '">' + ((t.pnl_sol || 0) > 0 ? "LUCRO +" : "PREJUÍZO ") + s4(t.pnl_sol) + " SOL · aplicou " + s4(hAplic(t)) + " SOL</span>" + (t.bm_pct == null ? "" : " " + bmReforco(t));
    $("posMS").textContent = "abriu " + dt(t.opened_at) + " · fechou " + dt(t.closed_at) + " · origem: " + whoLabel(t);
    $("posMB").innerHTML = '<div class="kpis" style="margin:4px 0 12px">' +
      [["Aplicado → sem taxas*", '<span class="hc-apl">' + hAplicTxt(t) + " SOL</span>", hSem(t) == null ? "" : "* o que o valor aplicado virou só pelo preço, antes das taxas"], ["Resultado final", sg(t.pnl_sol), (t.pnl_pct == null ? "" : f(t.pnl_pct, 1) + "% do aplicado, já com todas as taxas")], ["Saiu → voltou da carteira", '<span class="hc-apl">' + s4(t.sol_in) + " → " + s4(t.sol_out) + "</span>", (t.sol_in - hAplic(t) > 0.000001 ? "saiu = aplicado + aluguel da conta do token (volta) + taxas da compra" : "SOL")], ["Segurou", hms(t.hold_s), ""]]
        .map(([l, v, s]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("") + "</div>" +
      (t.entrou_porque ? '<div class="decbox"><b>Por que entrou:</b> ' + esc(t.entrou_porque) + "</div>" : "") +
      '<div class="decbox ' + ((t.pnl_sol || 0) > 0 ? "ok" : "bad") + '"><b>Por que saiu:</b> ' + esc(t.reason || "–") + "</div>" +
      '<div class="tbl-wrap"><table class="systbl"><tbody>' +
      row("Token", pfM(t.mint, t.symbol) + (t.venue ? " · " + esc(t.venue) : "")) +
      row("Origem", pfW(t.wallet, t) + thBtn(t, "Ver resultados deste trader")) +
      row("Preço de entrada → saída", ex(t.price_in) + " → " + ex(t.price_out)) +
      row("Melhor e pior momento", (t.best_pct == null ? "–" : pc(t.best_pct)) + " · " + (t.worst_pct == null ? "–" : pc(t.worst_pct))) +
      mcRows(t) +
      row(gross != null && gross < 0 ? "Perda geral (antes das taxas)" : "Ganho geral (antes das taxas)", gross == null ? "–" : sg(gross)) +
      row("Taxas pagas", t.fees_sol == null ? "–" : s4(t.fees_sol) + " SOL" + (partes ? " · " + partes : "") + (t.real ? '<br><span class="muted small">estimativa pelas porcentagens de cada taxa; o líquido é a diferença real de SOL na carteira</span>' : "")) +
      (fp.slippage > 0 ? row("Slippage simulado", s4(fp.slippage) + ' SOL <span class="muted small">já está no preço, fora das taxas</span>') : "") +
      row("Líquido", sg(t.pnl_sol)) +
      row("Atraso da entrada", t.lag_s == null ? "–" : f(t.lag_s, 1) + " s") +
      row("Consultas às APIs", t.api ? apiUsedHtml(t.api, true) : '<span class="muted">não guardado (trade fechado antes da versão 0.32.220)</span>') +
      row("Vendas", (t.sells || []).length ? (t.sells || []).map((s) => dt(s.at) + " · " + f((s.frac || 0) * 100, 0) + "% · " + s4(s.sol) + " SOL" + (s.why ? " · " + esc(s.why) : "")).join("<br>") : "–") +
      "</tbody></table></div>" + '<p class="muted small" style="margin-top:8px">No Histórico ficam todas as fechadas; em Base geral → Aprendizado das posições, se saiu cedo ou na hora certa (1 h depois de fechar).</p>';
    POS_ID = null; $("posM").hidden = false; $("posMX").focus();
  }
  // 0.32.522 (pedido do dono, 28/11: "quanto já tinha dentro da moeda antes da nossa entrada, quanto antes do rug pull e quanto
  // nós investimos"): market cap (valor de todos os tokens da moeda) na entrada, no pico (entrada × melhor momento, antes de cair)
  // e na saída, e o nosso investimento em % disso. Dados que o trade já guarda; trade antigo sem market cap mostra "não guardado".
  function mcRows(t) {
    const r = (l, v) => "<tr><td><b>" + l + "</b></td><td>" + v + "</td></tr>";
    const p = (D && D.sol_usd) || 0, sol = (v) => f(v, v >= 100 ? 0 : 1) + " SOL" + (p ? ' <span class="muted small">≈ ' + usd(v * p, 0) + "</span>" : "");
    const a = +t.mcap_in || 0, b = +t.mcap_out || 0, pk = a && t.best_pct != null ? a * (1 + t.best_pct / 100) : 0, nos = +t.sol_in || 0;
    if (!a) return r("Na moeda antes de entrarmos", '<span class="muted">não guardado neste trade</span>');
    return r("Na moeda antes de entrarmos", sol(a) + ' <span class="muted small">market cap (valor de todos os tokens) quando entramos</span>') +
      (pk ? r("No pico, antes de cair", sol(pk) + " " + pc(pk / a * 100 - 100) + ' <span class="muted small">pelo melhor momento do trade</span>') : "") +
      (b ? r("Na saída", sol(b) + " " + pc(b / a * 100 - 100) + (pk && b < pk ? ' <span class="muted small">' + pc(b / pk * 100 - 100) + " desde o pico</span>" : "")) : "") +
      r("Nós investimos", s4(nos) + " SOL" + (p ? ' <span class="muted small">≈ ' + usd(nos * p, 2) + "</span>" : "") + (nos ? ' <span class="muted small">· ' + f(nos / a * 100, 2) + "% do market cap da entrada</span>" : ""));
  }
  function openNtf(i) {
    const n = NTFL[i]; if (!n) return;
    const sym = ntfSymbol(n.msg), real = /^\[PUMP REAL\]/.test(n.msg || "");
    if (!sym) { toast(n.msg); return; }
    const same = (x) => String(x.symbol || "").toLowerCase() === sym.toLowerCase() && !!x.real === real;
    const p = (D && D.positions || []).find(same);
    if (p) { POS_DET = POS_DET || { list: D.positions, left: () => "–", soldCell: () => "–", vol: () => "–" }; if (!POS_DET.list.includes(p)) POS_DET.list = D.positions; openPosDet(p.id); return; }
    const t = (D && D.trades || []).find(same) || (D && D.recent_closed || []).find(same);
    if (t) { openTradeDet(t); return; }
    toast("Não achei a operação de " + sym + " (talvez já tenha saído da lista); veja no Histórico.");
  }
  // 0.32.51 (pedido do dono): "deu lucro?" logo de cara — resultado e quanto foi investido (o investido sai do próprio %)
  function ntfMoney(msg) {
    const num = (x) => Number(String(x).replace("−", "-"));
    const m = /→\s*([+\-−]?[0-9.]+)\s*SOL\s*\(([+\-−]?[0-9.]+)%\)/.exec(msg || "");
    if (m) { const pnl = num(m[1]), pct = num(m[2]), inv = pct ? Math.abs(pnl / (pct / 100)) : null;
      return { pnl, pct, inv, out: inv ? inv + pnl : null, up: pnl > 0 }; }
    // 0.32.517 (pedido do dono, 28/11): venda em partes ("realizou 50% em +24.3% líquido → 0.0892 SOL") ganha o resultado em
    // destaque, como o fechamento; a parte vendida é a que entrou nessa venda (recebido ÷ (1 + %))
    const pt = /vend(?:eu|endo)\s+([0-9.]+)%[^]*?em\s+([+\-−]?[0-9.]+)%\s*líquido\)(?:\s*→\s*([0-9.]+)\s*SOL)?/i.exec(msg || "");
    if (pt) { const frac = num(pt[1]), pct = num(pt[2]), out = pt[3] != null ? num(pt[3]) : null, inv = out != null ? out / (1 + pct / 100) : null;
      return { part: true, frac, pct, out, inv, pnl: inv != null ? out - inv : null, up: pct > 0, wait: out == null }; }
    // compra da fictícia ("compra automática: X 0.110 SOL") e da REAL ("comprou X: 0.1554 SOL")
    const b = /compra (?:automática|manual)[^:]*:\s*\S+\s+([0-9.]+)\s*SOL/i.exec(msg || "") || /comprou\s+[^:]+:\s*([0-9.]+)\s*SOL/i.exec(msg || "");
    return b ? { buy: num(b[1]) } : null;
  }
  // 0.32.56 (pedido do dono): a notificação diz de qual aba veio o trade (Explorar, barrados, Aba do Bruxo, Top traders…)
  function ntfAba(n) {
    const sym = ntfSymbol(n.msg); if (!sym) return "";
    const real = /^\[PUMP REAL\]/.test(n.msg || ""), same = (x) => String(x.symbol || "").toLowerCase() === sym.toLowerCase() && !!x.real === real;
    const x = (D && D.positions || []).find(same) || (D && D.recent_closed || []).find(same) || (D && D.trades || []).find(same);
    return x && x.aba ? ' <span class="tag aba">' + esc(x.aba) + "</span>" : "";
  }
  function ntfList() {
    document.querySelectorAll("#ntfTab button").forEach((b) => b.classList.toggle("on", b.dataset.ntab === NTAB));
    if (NTAB === "traders") {
      NTF_TNEW = 0; if ($("ntfTabT")) $("ntfTabT").textContent = "Traders copiados";
      const L = (D && D.live) || [];
      $("ntfL").innerHTML = L.length ? L.slice(0, 100).map((e) => '<div class="ntfc k-' + (e.kind === "sell" ? "sell" : "buy") + '"><div class="nc-top"><span class="nc-tk">' + pfM(e.mint, e.symbol) + '</span><span class="tag aba">TRADER</span><span class="sp"></span><time>' + esc(dt(e.t * 1000)) + "</time></div>" +
        '<div class="nc-act">' + (MON_AC[e.action] || '<span class="tag">' + esc(e.action) + "</span>") + '<span class="muted">' + pfW(e.wallet, e) + "</span></div>" +
        '<div class="nc-money"><b>' + s4(e.sol) + " SOL</b>" + (e.kind === "sell" && e.pnl_pct != null ? "<span>resultado dele " + pc(e.pnl_pct) + "</span>" : "") + "</div></div>").join("")
        : '<p class="muted">Nenhum movimento dos traders copiados ainda (aparece quando um deles compra ou vende).</p>';
      return;
    }
    const KN = { buy: ["Compra", "sim"], win: ["Lucro", "win"], loss: ["Prejuízo", "loss"], sell: ["Venda", "neutral"], alert: ["Aviso", "pause"], error: ["Erro", "loss"], stop: ["Stop", "loss"], trader: ["Traders", "neutral"] };
    // 0.32.459 (pedido do dono): cada notificação é um cartão — moeda grande, resultado em destaque, REAL/FICTÍCIA, aba e a explicação embaixo
    const ICO = { win: "▲", part: "▲", loss: "▼", buy: "＋", sell: "–", alert: "!", error: "!", stop: "▼" };
    $("ntfL").innerHTML = NTFL.length ? NTFL.map((n) => { const kk = /compra autom|comprou|compra manual/i.test(n.msg) && !/NÃO feita|não copiou/i.test(n.msg) && !n.k ? ["Compra", "sim"] : KN[n.k] || ["Aviso", "neutral"];
      const isReal = /^\[PUMP REAL\]/.test(n.msg || ""), mk = mascKind(n.msg), M = ntfMoney(n.msg);
      const kind = M && M.part && M.up ? "part" : /compra autom|comprou|compra manual/i.test(n.msg) && !n.k ? "buy" : (n.k || "info");
      const nome = mk ? String(mk[2]).replace(/ \(REAL\)$/, "") : kk[0], sym = ntfSymbol(n.msg);
      const when = n.at ? new Date(n.at).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "";
      const money = !M ? "" : M.buy != null ? '<div class="nc-money buy"><b>Investiu ' + s4(M.buy) + ' SOL</b></div>'
        : M.part ? '<div class="nc-money part ' + (M.up ? "up" : "down") + '">' + (M.pnl != null ? "<b>" + (M.pnl >= 0 ? "+" : "") + s4(M.pnl) + " SOL</b>" : "<b>Realizando " + f(M.frac, 0) + "%</b>") +
          '<span class="nc-pct">' + (M.up ? "+" : "") + f(M.pct, 1) + "%</span>" +
          "<small>" + (M.wait ? "vendendo " + f(M.frac, 0) + "% da posição…" : "vendeu " + f(M.frac, 0) + "% da posição · recebeu " + s4(M.out) + " SOL" + (M.inv != null ? " (entrou " + s4(M.inv) + ")" : "")) + "</small></div>"
        : '<div class="nc-money ' + (M.up ? "up" : "down") + '"><b>' + (M.up ? "+" : "") + s4(M.pnl) + " SOL</b><span>" + (M.up ? "+" : "") + f(M.pct, 1) + "%</span>" + (M.inv ? "<small>investiu " + s4(M.inv) + " → recebeu " + s4(M.out) + " SOL</small>" : "") + "</div>";
      return '<div class="ntfc k-' + kind + (isReal ? " is-real" : "") + '" data-ntfi="' + NTFL.indexOf(n) + '" title="Clique para ver o que aconteceu">' +
        '<div class="nc-top"><span class="nc-ico">' + (ICO[kind] || "•") + '</span><span class="nc-tk">' + (sym ? esc(sym) : esc(nome)) + '</span>' + (isReal ? '<span class="tag real">REAL</span>' : '<span class="tag sim">FICTÍCIA</span>') + '<span class="sp"></span><time>' + esc(when) + "</time></div>" +
        '<div class="nc-act"><span class="tag ' + kk[1] + '">' + esc(nome) + "</span>" + ntfAba(n) + "</div>" + money +
        (foraPreco(n.msg) ? '<div class="nc-why">' + esc(foraPrecoTxt(n.msg)) + '</div><div class="nc-why muted"><small>' + esc(String(n.msg || "").replace(/^\[PUMP (SIM|REAL)\]\s*/, "")) + "</small></div></div>"
          : '<div class="nc-why">' + esc(String(n.msg || "").replace(/^\[PUMP (SIM|REAL)\]\s*/, "")) + "</div></div>"); }).join("")
      : '<p class="muted">Nenhuma notificação ainda.</p>';
  }
  function tone(C, t0, fr, dur, type, vol) { const o = C.createOscillator(), g = C.createGain(); o.type = type; o.frequency.setValueAtTime(fr, t0); g.gain.setValueAtTime(0.0001, t0); g.gain.exponentialRampToValueAtTime(vol, t0 + 0.012); g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); o.connect(g); g.connect(C.destination); o.start(t0); o.stop(t0 + dur + 0.02); }
  // 0.31.75: sem isso o som ficava mudo quando "Som e aviso" já vinha ligado (o navegador exige um clique na página)
  function unlockAudio() {
    try { const C = window.__ac || (window.__ac = new (window.AudioContext || window.webkitAudioContext)()); if (C.state === "suspended") C.resume(); } catch (e) { /* sem áudio */ }
  }
  ["pointerdown", "keydown", "touchstart"].forEach((ev) => document.addEventListener(ev, unlockAudio, { passive: true }));
  function play(kind, vol) {
    try {
      const C = window.__ac || (window.__ac = new (window.AudioContext || window.webkitAudioContext)()); if (C.state === "suspended") C.resume();
      const t = C.currentTime + 0.01, v = vol || 0.35;
      const S = { buy: [[0, 880, 0.09, "triangle"], [0.09, 1320, 0.16, "triangle"]], win: [[0, 1046, 0.1, "sine"], [0.1, 1318, 0.1, "sine"], [0.2, 1568, 0.1, "sine"], [0.3, 2093, 0.28, "sine"]],
        loss: [[0, 523, 0.16, "sawtooth"], [0.16, 392, 0.3, "sawtooth"]], sell: [[0, 1320, 0.09, "triangle"], [0.09, 990, 0.16, "triangle"]],
        alert: [[0, 1760, 0.07, "square"], [0.12, 1760, 0.07, "square"], [0.24, 2349, 0.12, "square"]], error: [[0, 220, 0.18, "square"], [0.22, 180, 0.28, "square"]] }[kind] || [[0, 1000, 0.1, "sine"]];
      S.forEach((x) => tone(C, t + x[0], x[1], x[2], x[3], v * (x[3] === "square" || x[3] === "sawtooth" ? 0.35 : 1)));
    } catch (e) { /* sem áudio */ }
  }
  // 0.32.572 (pedido do dono, 30/11: "só altera esses alertas… erro por fora de preço"): compra REAL que não saiu porque o preço
  // fugiu (limite da decisão do BOOST, slippage 6001/0x1774) não é erro — é "Fora do preço", em amarelo, com texto simples.
  function foraPreco(m) {
    m = String(m || "");
    return /\] compra .*(N[ÃA]O feita|fora do pre[çc]o)/i.test(m) && /acima do limite|fora do pre[çc]o|pre[çc]o j[áa]|6001|slippage|0x1774|0x1771|pre[çc]o andando/i.test(m);
  }
  function foraPrecoTxt(m) {
    m = String(m || "");
    const sym = (m.match(/\] compra (\S+)/) || [])[1] || "o token", p = m.match(/(?:cota[çc][ãa]o|pre[çc]o j[áa]) ([0-9]+)%/i);
    return "A REAL não comprou " + sym + " porque o preço já estava " + (p ? p[1] + "% " : "") + "acima do limite" +
      (/limite/i.test(m) ? " da decisão do BOOST" : " (slippage)") + "." + (/tentar de novo|tentando/i.test(m) ? " Vai tentar de novo se o preço voltar ao da 1ª tentativa ou abaixo, com as compras subindo (até 25% do BOOST)." : "");
  }
  function classify(m) {
    m = String(m || "");
    if (foraPreco(m)) return "alert";
    if (/^Radar\b/i.test(m)) return "alert";
    if (/^Top traders atualizados/i.test(m)) return "trader";
    if (/PAUSADO|parece robô/.test(m)) return "alert";
    if (/segurando/i.test(m)) return null;
    if (/falhou|N[ÃA]O feita|N[ÃA]O feito|n[ãa]o comprou|n[ãa]o vendeu|(^|[^a-z])erro([^a-z]|$)|ATEN[ÇC][ÃA]O/i.test(m)) return "error";
    if (/fechou|vendeu|saiu|stop|alvo/i.test(m)) { const tail = m.split("→").pop(); const mm = tail.match(/([+−-]) ?[$]?[0-9]/); if (mm) return mm[1] === "+" ? "win" : "loss"; return "sell"; }
    if (/comprou|copiou [^:]*: compra|copiou compra|entrou|\] compra (automática|manual)/i.test(m)) return "buy";   // 0.31.75: automáticas
    if (/PAUSADO|robô/i.test(m)) return "alert";
    return null;
  }
  // 0.31.56 (pedido do dono): notificação (sino, som, aviso) só dos trades da PRÓPRIA conta ([PUMP SIM] / [PUMP REAL]);
  // ranking de traders, Radar, aprendizado e outros avisos não entram
  const OWN_TRADE = /^\[PUMP (SIM|REAL)\]/;
  function onEvent(e) {
    const k = classify(e.msg); const real = /REAL/.test(e.msg);
    mascReact(e.msg);
    if (!OWN_TRADE.test(e.msg || "") || /pausad/i.test(e.msg || "")) return;      // "compra automática pausada" não é trade
    ntfPush(e, true);
    if (real || k === "error") toast(e.msg.slice(0, 180));
    sayTrade(k, e.msg);
    if (!NTF || !k || k === "trader") return;
    const now = Date.now(); if (now - NTF_AT < 1200 && k !== "error") return; NTF_AT = now;
    play(k, real ? 0.55 : 0.28);
    try { if (document.hidden && window.Notification && Notification.permission === "granted") new Notification({ buy: "Compra", win: "Lucro", loss: "Prejuízo", sell: "Venda", alert: "Aviso", error: "Erro" }[k] + (real ? " (REAL)" : ""), { body: e.msg.slice(0, 200), silent: true }); } catch (x) { /* */ }
  }

  // ------------------------------------------------------------------ mascote (Visão geral)
  // Humor = como a carteira está; cada notificação faz ele reagir por alguns segundos e depois volta ao humor.
  const MASC = {
    rindo: ["rindo", "m-pula", "ok"], feliz: ["acenando", "m-balanca", "ok"], pensativo: ["ideia", "m-pensa", ""],
    triste: ["triste", "m-murcha", "bad"], chorando: ["chorando", "m-soluca", "bad"], bravo: ["bravo", "m-treme", "warn"],
    timido: ["timido", "m-balanca", ""], oi: ["acenando", "m-balanca", ""],
  };
  const M = { pose: "", anim: "", until: 0, t: null };
  function mascSrc(n) { const im = $("mascImg"); return im ? im.getAttribute("src").replace(/\/[a-z]+\.webp/, "/" + n + ".webp") : ""; }
  (function preload() { if ($("mascImg")) ["rindo", "acenando", "ideia", "triste", "chorando", "bravo", "timido"].forEach((n) => { const i = new Image(); i.src = mascSrc(n); }); })();
  function mascShow(key, anim, title, sub, pop) {
    const box = $("masc"), im = $("mascImg"); if (!box || !im) return;
    const [pose, a0, tone] = MASC[key]; const an = anim || a0;
    $("mascT").textContent = title; $("mascS").textContent = sub || "";
    box.classList.remove("ok", "bad", "warn"); if (tone) box.classList.add(tone);
    if (pop) { box.classList.remove("pop"); void box.offsetWidth; box.classList.add("pop"); }
    if (pose === M.pose && an === M.anim) return;
    clearTimeout(M.t2);
    if (pose !== M.pose) { im.src = mascSrc(pose); im.className = "m-entra"; M.t2 = setTimeout(() => { im.className = an; }, 350); }
    else im.className = an;
    M.pose = pose; M.anim = an;
  }
  function mascMood() {
    if (!D || Date.now() < M.until) return;
    const rm = realMode(), Wt = (rm ? D.real_wallet : D.wallet) || {}, RP = D.rpc || {};
    if (!RP.ws) return mascShow("bravo", "m-pensa", "Monitor parado", "sem o monitor eu não vejo os traders; já tentando reconectar");
    let pct = null;
    if (rm) { const base = W && W.sol ? W.sol : 0; const day = D.real_curve || []; const since = Date.now() - 86400000; let d = 0; day.forEach((p, i) => { if (new Date(p[0]) >= since) d += p[1] - (i ? day[i - 1][1] : 0); }); if (base) pct = (d / base) * 100; }
    else if (Wt.start_sol) pct = (Wt.pnl_sol / Wt.start_sol) * 100;
    const txt = pct == null ? "" : (pct >= 0 ? "+" : "") + pct.toFixed(1).replace(".", ",") + "%" + (rm ? " em 24 h" : " desde o início");
    if (!Wt.count && !Wt.open) return mascShow("oi", "", "Oi! Tudo pronto", "esperando o primeiro trade dos traders copiados");
    if (pct == null) return mascShow("pensativo", "", "Pensando…", "ainda sem saldo para comparar");
    if (pct >= 5) return mascShow("rindo", "", "Tá voando!", "carteira " + txt);
    if (pct >= 1) return mascShow("feliz", "", "Indo bem", "carteira " + txt);
    if (pct > -1) return mascShow("pensativo", "", "Hmm, no zero a zero", "carteira " + txt + (Wt.open ? " · " + Wt.open + " posições abertas" : ""));
    if (pct > -5) return mascShow("triste", "", "Meio pra baixo", "carteira " + txt);
    return mascShow("chorando", "", "Dia difícil…", "carteira " + txt);
  }
  // Lê a notificação e diz QUAL ação foi (título curto) e como o mascote reage. A mais específica vem primeiro.
  function mascKind(msg) {
    const m = String(msg || ""), real = /\[PUMP REAL\]/.test(m) ? " (REAL)" : "";
    const pc = (m.split("→")[1] || "").match(/\(([+−-]?[0-9]+(?:[.,][0-9]+)?)%\)/);
    const pct = pc ? " " + (/^[+−-]/.test(pc[1]) ? "" : "+") + pc[1].replace(".", ",") + "%" : "";
    const neg = /→\s*[−-]/.test(m), pos = /→\s*\+/.test(m);
    if (/^Radar\b/i.test(m)) return /vend/i.test(m) ? ["pensativo", "m-pensa", "Venda na onda"] : /\bHOT\b/i.test(m) ? ["pensativo", "m-pula", "HOT no radar"] : ["pensativo", "m-pula", "Onda no radar"];
    if (/^Top traders atualizados/i.test(m)) return ["timido", "m-balanca", "Troquei os traders"];
    if (/PAUSADO/.test(m)) return ["bravo", "m-treme", "Trader pausado"];
    if (/parece robô/i.test(m)) return ["bravo", "m-treme", "Robô detectado"];
    if (/voltou a ser copiado/i.test(m)) return ["feliz", "m-balanca", "Trader voltou"];
    if (/DESLIGADA/.test(m)) return ["bravo", "m-pensa", "Modo real desligado"];
    if (foraPreco(m)) return ["pensativo", "m-pensa", "Fora do preço" + real];
    if (/N[ÃA]O feit|falhou|(^|[^a-z])erro([^a-z]|$)|ATEN[ÇC][ÃA]O/i.test(m)) return ["bravo", "m-treme", "Deu erro" + real];
    if (/adiada|pendente/i.test(m)) return ["pensativo", "m-pensa", "Venda aguardando" + real];
    if (/segurando/i.test(m)) return ["pensativo", "m-pensa", "Segurando a posição"];
    if (/\] compra (automática|manual)/i.test(m)) return ["pensativo", "m-pula", (/automática/i.test(m) ? "Compra automática" : "Compra manual") + real];
    if (/: compra |\] comprou /i.test(m)) return ["pensativo", "m-pula", "Compra copiada" + real];
    if (/fechou/i.test(m)) {
      if (pos) return ["rindo", "m-pula-forte", (/stop móvel/i.test(m) ? "Stop móvel no lucro" : /gradua/i.test(m) ? "Saiu antes da graduação" : "Venda com lucro") + pct + real];
      if (neg) return [/stop/i.test(m) ? "chorando" : "triste", "m-treme", (/stop de perda|stop/i.test(m) ? "Stop de perda" : /tempo/i.test(m) ? "Saiu por tempo" : "Venda com prejuízo") + pct + real];
      return ["feliz", "m-balanca", "Posição fechada" + real];
    }
    if (/vendeu [0-9]+%|vendendo [0-9]+%/i.test(m)) { const q = m.match(/vend(?:eu|endo) ([0-9]+%)/i); return ["feliz", /em partes/i.test(m) ? "m-pula" : "m-balanca", (/em partes/i.test(m) ? "Realizou lucro " : "Venda parcial ") + (q ? q[1] : "") + real]; }
    if (/removida/i.test(m)) return ["timido", "m-balanca", "Posição removida"];
    return null;
  }
  // Várias notificações juntas: mostra uma de cada vez (2,5 s cada); a última fica 6 s e ele volta ao humor da carteira.
  function mascReact(msg) {
    const R = mascKind(msg); if (!R) return;
    M.q = (M.q || []).concat([[R, String(msg || "")]]).slice(-5);
    if (!M.busy) mascNext();
  }
  function mascNext() {
    const it = (M.q || []).shift();
    if (!it) { M.busy = false; M.until = 0; mascMood(); return; }
    M.busy = true; M.until = Date.now() + 7000;
    const [R, msg] = it;
    mascShow(R[0], R[1], R[2], msg.replace(/^Pump\.fun:\s*/, "").replace(/^\[PUMP (SIM|REAL)\]\s*/, "").slice(0, 110), true);
    clearTimeout(M.t); M.t = setTimeout(mascNext, M.q.length ? 2500 : 6000);
  }
  window.BB.mascote = mascReact;   // para testar a reação no console: BB.mascote("[PUMP SIM] fechou X … → +0.01 SOL (+5.0%)")

  // ------------------------------------------------------------------ dados
  async function poll(force) {
    // O intervalo do painel continua expirando os destaques mesmo se uma consulta ficar pendurada.
    if (VIEW === "radar" && RADAR.data && !RADAR.stale && radarOutdated()) { RADAR.stale = true; renderRadar(); }
    if (VIEW === "explorar" && EX_AUTO.data && !EX_AUTO.stale && Date.now() - EX_AUTO.updatedAt > 30000) { EX_AUTO.stale = true; renderAutoTrades(); }
    if (BUSY && !force) return; BUSY = true;
    try {
      const r = await BB.api("/api/pump?ev=" + Math.max(EV, 0));
      if (r.error) { $("sysS").textContent = r.error; if (VIEW === "radar") invalidateRadar(r.error); return; }
      D = r;
      const evs = r.events || [];
      if (EV < 0) { EV = evs.length ? evs[evs.length - 1].id : 0; evs.filter((e) => OWN_TRADE.test(e.msg || "") && !/pausad/i.test(e.msg || "")).slice(-30).forEach((e) => ntfPush(e, false)); }
      else evs.forEach((e) => { if (e.id > EV) { EV = e.id; onEvent(e); } });
      render();
    } catch (e) { if (VIEW === "radar") invalidateRadar(e.message || "falha de conexão"); } finally { BUSY = false; }
  }
  async function loadMirror() {
    const r = await BB.api("/api/pump/real/mirror"); if (r.error || !$("rmT")) return;
    const L = r.pairs || [], G = r.resumo || {}, pts = (v) => (v == null ? "–" : (v > 0 ? "+" : "") + f(v, 1) + (v === 0 ? "" : "") + " pts");
    kpis("rmG", [["Pares medidos", String(G.pares || 0), (G.sem_par_48h || 0) + " sem par nas últimas 48 h", "tr"], ["Mesmos trades", sg(G.real_sol || 0), "na real · na fictícia " + sg(G.fict_sol || 0), "pnl"],
      ["Diferença típica", pts(G.dif_mediana), "real − fictícia, mediana por trade", "mon"], ["Entrada e saída", (G.entrada_mediana == null ? "–" : pc(G.entrada_mediana)) + " · " + (G.saida_mediana == null ? "–" : pc(G.saida_mediana)), "preço da real contra a fictícia", "hit"],
      ["Lucro que sumiu", String(G.ganhou_fict_perdeu_real || 0), "ganhou na fictícia e perdeu na real" + (G.atraso_mediano_s == null ? "" : " · atraso " + hms(G.atraso_mediano_s)), "pos"]]);
    $("rmGL").textContent = G.leitura || "";
    table("rmV", ["Tentativa de venda", "Vezes", "Entrou", "Sem confirmação", "Tempo típico"], (G.vendas || []).map((x) => [esc(x.degrau), String(x.tentativas), x.entrou + " (" + x.entrou_pct + "%)", String(x.pendente), x.ms_mediano == null ? "–" : f(x.ms_mediano / 1000, 1) + " s"]), "Sem vendas reais registradas ainda.");
    kpis("rmK", [["Trades reais do espelho", String(L.length), "com par na fictícia: " + L.filter((x) => x.sim_pct != null).length, "tr"], ["Resultado real", sg(r.real_sol), "soma dos trades reais acima", "pnl"],
      ["Diferença média", r.media_dif_pct == null ? "–" : (r.media_dif_pct > 0 ? "+" : "") + f(r.media_dif_pct, 1) + " pts", "real − fictícia, em % por trade", "mon"]]);
    table("rmT", ["Fechou", "Token", "Fictícia", "Real", "Diferença", "Atraso", "Saída real / fictícia"], L.map((x) => [esc(dt(x.fechou)), pfM(x.mint || "", x.token),
      x.sim_pct == null ? '<span class="muted">sem par</span>' : sg(x.sim_sol) + "<small>" + pc(x.sim_pct) + "</small>", sg(x.real_sol) + "<small>" + pc(x.real_pct) + "</small>",
      x.dif_pct == null ? "–" : (x.dif_pct > 0 ? '<span class="up">+' : '<span class="down">') + f(x.dif_pct, 1) + " pts</span>", (x.atraso_s == null ? "–" : hms(x.atraso_s)) + (x.lat ? "<small>PumpPortal " + f(x.lat.montar_ms || 0, 0) + " ms · blockchain " + f(x.lat.confirmar_ms || 0, 0) + " ms</small>" : ""), esc((x.motivo_real || "") + (x.motivo_sim ? " / " + x.motivo_sim : ""))]),
      "Nenhum trade real do espelho fechado ainda.");
    const M = r.misses || { lista: [], por_motivo: [] };
    $("rmMissS").hidden = !M.total && r.real_on && r.mirror_on;
    $("rmMissS").textContent = !r.real_on ? "A Execução real está DESLIGADA: nada da fictícia vai para a real." : !r.mirror_on ? "\"Espelhar 100% a carteira fictícia\" está DESLIGADO." :
      M.total + (M.total === 1 ? " trade da fictícia ficou" : " trades da fictícia ficaram") + " sem par na real nas últimas 48 h" + (M.perdido_sol ? " (os que ganharam somaram " + s4(M.perdido_sol) + " SOL na fictícia)" : "") + ". Veja o motivo e a dica abaixo.";
    table("rmMissR", ["Motivo (o que mais aconteceu)", "Vezes", "Resultado na fictícia", "O que fazer"], (M.por_motivo || []).map((g) => [esc(g.motivo), String(g.n), sg(g.sim_sol), esc(g.dica || "")]), "Nenhum: tudo o que a fictícia fez foi para a real.");
    table("rmMiss", ["Fechou", "Token", "Origem", "Fictícia", "Por que não foi para a real"], (M.lista || []).map((x) => [esc(dt(x.fechou)), pfM(x.mint || "", x.token), esc(x.origem), sg(x.sim_sol) + "<small>" + pc(x.sim_pct) + "</small>", '<b style="color:var(--warn)">' + esc(x.motivo) + "</b>" + (x.dica ? "<small>" + esc(x.dica) + "</small>" : "")]), "Nada para mostrar.");
  }
  async function walletLoad(force) { try { W = await BB.api("/api/pump/wallet" + (force ? "?force=1" : "")); if (VIEW === "carteiras") renderReal(); } catch (e) { /* */ } }

  async function setCfg(body) {
    if (Object.keys(body).every(isAutoCfg)) return saveAutoCfg(body);
    const r = await BB.api("/api/pump/settings", { body: body });
    const errs = Object.entries(r.errors || {});
    toast(r.error || (errs.length ? "Não aplicado: " + errs.map((e) => e[0].replace("pump_", "") + " (" + e[1] + ")").join(", ") : "Salvo."));
    poll(true);
    if (Object.keys(body).some((k) => k.startsWith("pump_sg_"))) loadSg(true);     // 0.32.332: a tabela diz se vale nesta conta
  }

  // ------------------------------------------------------------------ render geral
  let SYS_HTML = null;
  // 0.32.223 (pedido do dono: "se não estiver ok, um botão para eu clicar e corrigir"): leva até o lugar onde se troca a chave
  // ou o RPC daquele serviço. O Solana RPC NÃO é a Solana Tracker: é o RPC (Helius etc.) do monitor compartilhado.
  const SYS_FIX = {
    rpc: { adm: true, key: "rpc_url", txt: "Trocar o RPC" },
    pp: { adm: true, key: "pumpportal_api_key", txt: "Trocar a chave" },
    st: { adm: false, key: "solanatracker_api_key", txt: "Trocar a chave" },
    jup: { adm: false, key: "jupiter_api_key", txt: "Trocar a chave" },
  };
  const fixBtn = (k) => { const x = SYS_FIX[k]; if (!x || (x.adm && !(ME && ME.role === "admin"))) return ""; return ' <button class="btn sm primary sysfix" data-sysfix="' + k + '">Corrigir · ' + x.txt + "</button>"; };
  const rpcWhy = (e) => /429/.test(String(e || "")) ? '<br><span class="muted small">429 = o provedor do RPC recusou por excesso de pedidos (plano grátis no limite ou chave sem créditos). Cole outra URL de RPC (ex.: uma conta nova na Helius) em Chaves do sistema → RPC próprio; o monitor reconecta sozinho com ela.</span>' : "";
  async function sysFix(k) {
    const x = SYS_FIX[k]; if (!x) return;
    if (x.adm) {
      location.hash = "#admin";
      await new Promise((r) => setTimeout(r, 400));
      await loadSysKeys();
    } else {
      location.hash = "#carteiras"; WALT = "ambas"; walTab("ambas"); cfgTab("chaves");
      await new Promise((r) => setTimeout(r, 400));
      const ed = document.querySelector('[data-act="secret-edit"][data-k="' + x.key + '"]'); if (ed) ed.click();
      await new Promise((r) => setTimeout(r, 300));
    }
    const inp = document.querySelector((x.adm ? '[data-syskey="' : '[data-secret="') + x.key + '"]');
    const box = inp && (inp.closest(".secret") || inp.closest(".card"));
    if (box) { box.scrollIntoView({ block: "center", behavior: "smooth" }); box.classList.add("flashfix"); setTimeout(() => box.classList.remove("flashfix"), 3000); }
    if (inp) setTimeout(() => inp.focus(), 500);
    toast(x.adm ? "Cole a nova URL/chave e clique em Salvar. Vale para todo o robô." : "Cole a sua chave nova e clique em Salvar.");
  }
  document.addEventListener("click", (e) => { const t = e.target.closest && e.target.closest("[data-sysfix]"); if (t) { e.preventDefault(); sysFix(t.dataset.sysfix); } });
  function sysDetail(D, RP, PPs, A, RL, up, perH, okb, ago) {
    const row = (k, st, v) => "<tr><td><b>" + k + "</b></td><td>" + st + "</td><td>" + v + "</td></tr>";
    // 0.32.7 (pedido do dono): cada linha do funil abre a lista do que aconteceu
    const open = (k, tipo) => '<button class="linkbtn" data-rpclog="' + tipo + '">' + k + " ›</button>";
    const late = RP.queued ? Math.round((RP.stale || 0) / RP.queued * 100) : 0;
    const AR = A.rpc || {}, STC = A.solana_tracker_cota || {};
    return '<div class="tbl-wrap"><table class="systbl"><thead><tr><th>Serviço</th><th>Situação</th><th>Detalhe</th></tr></thead><tbody>' +
      // 0.32.235 (pedido do dono: "o RPC estourou e o status ficou ok"): conectado não basta; estourou o limite grátis, recusando
      // leituras ou nenhuma leitura virando trade = vermelho, com o motivo
      row("Solana RPC", (!RP.ws ? okb(false, RP.error) : AR.ok === false ? '<span class="down">' + (AR.estourou ? "estourou" : "não ok") + "</span>" : okb(true)) + (RP.ws && AR.ok !== false ? "" : fixBtn("rpc")),
        (RP.ws ? (RP.subs || 0) + " carteiras · " + (RP.parsed || 0) + " trades" + perH(RP.parsed) + " · último " + ago(RP.last_event) : esc(RP.error || "aguardando o monitor compartilhado") + rpcWhy(RP.error)) +
        (AR.motivos || []).map((m) => '<br><span class="down">⚠ ' + esc(m) + "</span>").join("") +
        (RP.prov ? '<br><span class="muted small">usando: <b>' + esc(RP.prov) + "</b> · " + esc(RP.fonte || "") + "</span>" : "") +
        (D.rpc_prio && D.rpc_prio.operacoes_real ? '<br><span class="muted small">prioridade da REAL: ' + D.rpc_prio.operacoes_real + " operação(ões) REAL · " + D.rpc_prio.esperas + " consulta(s) esperaram (média " + String(D.rpc_prio.espera_media_s).replace(".", ",") + " s)</span>" : "") +
        (D.rpc_prio && D.rpc_prio.leituras && (D.rpc_prio.leituras.leve || D.rpc_prio.leituras.completa) ? '<br><span class="muted small">leituras da REAL: ' + (D.rpc_prio.leituras.leve || 0) + " leves · " + (D.rpc_prio.leituras.completa || 0) + " completas</span>" : "")) +
      row("PumpPortal", okb(PPs.ws, PPs.error) + (PPs.ws || PPs.pp_falha === "servidor" ? "" : fixBtn("pp")), PPs.ws ? "tokens novos " + (PPs.new_tokens || 0) + perH(PPs.new_tokens) + " · último " + ago(PPs.last_event) + (PPs.pp_sem_chave ? " · <b>conectada sem a chave</b> (com a chave o servidor deles estava recusando)" : "")
        : esc(PPs.error || "desconectado") + (PPs.pp_falha === "servidor" ? '<br><small class="muted">Erro 5xx = o servidor da PumpPortal está fora do ar ou recusando conexões. <b>Não é a chave</b>: trocar não resolve. O robô tenta de novo sozinho (também sem a chave) e as migrações do BOOST seguem pela blockchain enquanto isso.</small>' : PPs.pp_falha === "chave" ? '<br><small class="muted">A PumpPortal recusou a chave.</small>' : "")) +
      // 0.32.18 (pedido do dono): trades das copiadas pela PumpPortal paga (0,01 SOL a cada 10 mil trades, na carteira da chave do sistema)
      row("Trades das copiadas pela PumpPortal", '<button class="btn sm tgl" data-toggle="pump_pp_copy" data-confirm="O que faz: sem isto, o robô recebe um aviso da carteira e ainda precisa pedir a transação ao RPC, que pode atrasar ou falhar. Com isto, a PumpPortal entrega a compra ou venda já pronta (só pump.fun e PumpSwap). Benefício: cópia mais rápida, menos trades perdidos e menos créditos de RPC. Se a PumpPortal parar de entregar, o robô volta sozinho para o RPC em até 2 min. Custo em SOL de verdade: 0,01 SOL a cada 10 mil trades, cerca de 0,005 SOL por dia com 200 trades por hora, da carteira ligada à chave PumpPortal do sistema, que precisa ter saldo. Vale para todas as contas. Ligar?">…</button>',
        (PPs.acct_subs ? PPs.acct_subs + " carteiras assinadas · " + f(PPs.acct_trades || 0, 0) + " trades recebidos (≈ " + ((PPs.acct_trades || 0) / 1e6).toFixed(4) + " SOL)" + (PPs.acct_last ? " · último " + ago(PPs.acct_last) : "") + (RP.pp_skip ? " · " + f(RP.pp_skip, 0) + " leituras do RPC economizadas" : "") + (!cfg().pump_pp_copy ? " · ligado por outro admin" : "") + (PPs.acct_trades ? "" : " · nenhum trade entregue ainda: confira se a carteira da chave tem pelo menos 0,02 SOL; enquanto isso o robô lê pelo RPC") + (PPs.pp_msg ? " · última mensagem da PumpPortal (" + ago(PPs.pp_msg_t) + "): " + esc(PPs.pp_msg) : "")
          : "desligado · ligado, as compras e vendas das carteiras copiadas chegam prontas, sem gastar o RPC (só pump.fun/PumpSwap; cobra 0,01 SOL a cada 10 mil trades da carteira da chave PumpPortal do sistema)")) +
      row("Preços", okb(!RP.price_error, RP.price_error), esc(RP.price_error || "–")) +
      row("Jupiter", okb((A.jupiter || {}).ok !== false, (A.jupiter || {}).error) + ((A.jupiter || {}).ok === false ? fixBtn("jup") : ""), esc((A.jupiter || {}).error || "–")) +
      row("Solana Tracker", (STC.estourou ? '<span class="down">estourou</span>' : okb((A.solana_tracker || {}).ok, (A.solana_tracker || {}).error || "sem chave")) + ((A.solana_tracker || {}).ok ? "" : fixBtn("st")), ((A.solana_tracker || {}).fonte ? "<b>usando: " + esc(A.solana_tracker.fonte) + "</b> · " : "") + esc((A.solana_tracker || {}).error || "–") +
        (STC.estourou ? '<br><span class="down">⚠ ' + esc(STC.motivo) + "</span>" : "")) +
      row("Banco", okb((A.banco || {}).ok !== false, (A.banco || {}).error), esc((A.banco || {}).error || "–")) +
      row("Carteira real", RL.wallet_configured ? '<span class="up">configurada</span>' : '<span class="down">não configurada</span>', "execução " + (RL.enabled ? "ON" : "OFF")) +
      "</tbody></table></div>" +
      '<h3 style="margin:16px 0 6px;font-size:13px">Transações da Solana (funil)</h3><div class="tbl-wrap"><table class="systbl"><tbody>' +
      row("Avisos recebidos", "", f(RP.notifs || 0, 0)) + row("Foram para leitura", "", f(RP.queued || 0, 0) + (RP.queued_hi ? " · das copiadas " + f(RP.queued_hi, 0) : "")) +
      row(open("Viraram trade", "trade"), "", f(RP.parsed || 0, 0)) + row(open("Não eram trade", "nao_trade"), "", f(RP.not_trade || 0, 0)) +
      row(open("Atrasados (+2 min na fila)", "atrasado"), late >= 20 ? '<span class="down">' + late + "%</span>" : late + "%", f(RP.stale || 0, 0) + (RP.stale_hi ? " · das copiadas " + f(RP.stale_hi, 0) : "")) +
      row(open("Falhas de leitura", "falha"), (RP.tx_errors || 0) > (RP.parsed || 0) ? '<span class="down">mais falhas que trades</span>' : "", f(RP.tx_errors || 0, 0)) + (RP.dropped ? row("Fila cheia", "", f(RP.dropped, 0)) : "") + (RP.limited || RP.skipped_bot ? row("Pulados de propósito", "", f(RP.limited || 0, 0) + " acima de 6/min de carteira não copiada" + (RP.skipped_bot ? " · " + f(RP.skipped_bot, 0) + " de robôs não copiados" : "")) : "") + row("Reconexões", "", f(RP.reconnects || 0, 0)) +
      "</tbody></table></div><p class=\"muted\" style=\"margin-top:8px\">Clique numa linha com › para ver as últimas 300 de cada tipo (motivo, carteira, transação).</p>";
  }
  // 0.32.185 (pedido do dono): quanto cada serviço usou em 1, 6, 12 e 24 h, desde o início e no mês (requisições, créditos do
  // Helius e mensagens das conexões ao vivo), com a % do limite grátis. Só admin (rota /api/admin/api-usage).
  let USE = null, USE_AT = 0;
  async function loadUse() {
    if (!(ME && ME.role === "admin") || Date.now() - USE_AT < 20000) return;
    USE_AT = Date.now();
    try { USE = await BB.api("/api/admin/api-usage", { quiet: true }); } catch (e) { USE = { error: String(e) }; }
    if (VIEW === "sistema" && $("sysUse")) $("sysUse").innerHTML = useHtml();
    if (VIEW === "sistema" && $("sysAba")) $("sysAba").innerHTML = abaUseHtml();
  }
  // 0.32.188/0.32.189 (pedido do dono): Uso por aba = os mesmos quadrados do Usar ou descartar, cada um com o lucro de 1/6/12/24 h e o
  // que gastou de cada serviço (soma dos laços do servidor que trabalham para aquela tela). Em cima, a tabela geral (laranja/vermelho).
  const USAR_ORIG = { tradershist: ["Cópia de traders", "Ranking (Top traders)", "Top traders (laboratório)"],
    explorar: ["Explorar", "Explorar (sombras)", "Explorar (carteiras novas)"], basegeral: ["Base geral", "Ajuste automático"],
    logs: ["Logs dos robôs"], bruxo: ["Aba do Bruxo"], jevtrade: ["Jev Trade"], boost: ["BOOST da migração"], jev: ["JEV (sombra)"], calls: ["Calls quentes"],
    estudo: ["Carteiras em estudo"], relatorios: ["Relatórios", "Relatório do dia"], aprendizado: ["Aprendizado diário"],
    fantasma: ["Estratégias fantasma"], igual: ["Copiar igual"], base: ["Base da pump.fun", "Boost e dados das carteiras"] };
  // Abas de trades = todas as telas que compram
  USAR_ORIG.abas = [...new Set([].concat(USAR_ORIG.tradershist, USAR_ORIG.explorar, USAR_ORIG.bruxo, USAR_ORIG.jevtrade, USAR_ORIG.boost, USAR_ORIG.calls,
    USAR_ORIG.estudo, USAR_ORIG.igual, USAR_ORIG.base, ["Execução real"]))];
  let SAM = null;
  async function loadAbaLucro() {
    if (SAM == null) SAM = realMode();
    document.querySelectorAll("#sysAM [data-sam]").forEach((b) => b.classList.toggle("on", (b.dataset.sam === "real") === SAM));
    const rm = SAM;
    if (!US.r[rm] || Date.now() - US.at > 60000) {
      let r; try { r = await BB.api("/api/pump/result-tabs?real=" + (rm ? 1 : 0), { quiet: true }); } catch (e) { r = null; }
      if (r && !r.error) { US.r[rm] = r; US.at = Date.now(); }
    }
    if ($("sysAba") && SAM === rm) $("sysAba").innerHTML = abaUseHtml();
  }
  function usoSoma(orig) {
    const g = {};
    (USE.por_aba || []).filter((x) => orig.includes(x.aba)).forEach((x) => x.servicos.forEach((s) => {
      const k = s.api + "|" + s.tipo, d = g[k] || (g[k] = { api: s.api, tipo: s.tipo, janelas: { 1: 0, 6: 0, 12: 0, 24: 0 }, desde_inicio: 0 });
      ["1", "6", "12", "24"].forEach((h) => { d.janelas[h] += s.janelas[h] || 0; }); d.desde_inicio += s.desde_inicio || 0;
    }));
    return Object.values(g).sort((a, b) => b.janelas["24"] - a.janelas["24"]);
  }
  // 0.32.190 (pedido do dono): cada tela mostra sempre quanto gastou de cada serviço principal, mesmo quando é zero
  const USO_BASE = [["Helius (RPC da Solana)", "requisições"], ["Helius (RPC da Solana)", "créditos"], ["Solana Tracker", "requisições"],
    ["DexScreener", "requisições"], ["Jupiter", "requisições"], ["PumpPortal", "requisições"]];
  function usoTabela(L) {
    const HS = ["Serviço", "O quê", "1 h", "6 h", "12 h", "24 h", "Desde o início"];
    L = L.slice();
    USO_BASE.forEach(([api, tipo]) => { if (!L.some((s) => s.api === api && s.tipo === tipo)) L.push({ api, tipo, janelas: { 1: 0, 6: 0, 12: 0, 24: 0 }, desde_inicio: 0 }); });
    return '<div class="tbl-wrap"><table class="systbl"><thead><tr>' + HS.map((h) => "<th>" + h + "</th>").join("") + "</tr></thead><tbody>" +
      L.map((s) => "<tr>" + [esc(s.api), esc(s.tipo), f(s.janelas["1"], 0), f(s.janelas["6"], 0), f(s.janelas["12"], 0), f(s.janelas["24"], 0), f(s.desde_inicio, 0)]
        .map((c, i) => '<td data-l="' + HS[i] + '">' + c + "</td>").join("") + "</tr>").join("") + "</tbody></table></div>";
  }
  function abaUseHtml() {
    if (!(ME && ME.role === "admin")) return "";
    if (!USE) return '<p class="muted">carregando…</p>';
    if (USE.error) return '<p class="down">' + esc(USE.error) + "</p>";
    const rm = !!SAM, R = US.r[rm], abas = (R && R.abas) || [];
    const usados = new Set();
    const cards = [...document.querySelectorAll("#usGrid .uscard")].map((c) => {
      const v = c.dataset.us, orig = USAR_ORIG[v] || [], nome = USAR_ABAS[v];
      orig.forEach((o) => usados.add(o));
      const P = nome ? [1, 6, 12, 24].map((h) => [h, usPer(abas, nome, h)]) : null, d = P && P[3][1], sinal = d && d.n ? Math.sign(d.s) : 0;
      const luc = P ? '<div class="usg">' + P.map(([h, p]) => "<div><small>" + h + " h</small><b>" + (p.n ? pc(p.pct) : "–") + "</b><em>" + (p.n ? sg(p.s, "") + " · " + p.n + " tr" : "sem trade") + "</em></div>").join("") + "</div>"
        : '<div class="usg"><div class="usno">esta tela não compra: sem lucro próprio</div></div>';
      const gasto = orig.length ? usoTabela(usoSoma(orig)) : '<p class="muted small" style="margin:6px 0 0">Sem laço próprio no servidor: só gasta quando você abre a tela (conta em Telas do painel).</p>';
      const html = '<div class="uscard sysabac' + (sinal > 0 ? " uspos" : sinal < 0 ? " usneg" : "") + '"><span class="usic">' + ((c.querySelector(".usic") || {}).innerHTML || "") + "</span><b>" +
        esc((c.querySelector("b") || {}).textContent || v) + '</b><small>lucro da tela (' + (rm ? "REAL" : "FICTÍCIA") + ")</small>" + luc + '<small style="margin-top:6px">o que gastou</small>' + gasto + "</div>";
      return [html, sinal, d && d.n ? -d.s : 0];
    }).sort((a, b) => (b[1] - a[1]) || (a[2] - b[2]));
    const resto = (USE.por_aba || []).filter((x) => !usados.has(x.aba));
    // 0.32.191 (pedido do dono): a tabela geral fica só em "Uso de cada serviço"; aqui, só as telas
    return '<div class="usgrid sysaba">' + cards.map((x) => x[0]).join("") + "</div>" +
      (resto.length ? '<h3 style="margin:18px 0 8px;font-size:13px">Outras partes do robô (não são telas)</h3>' + resto.map((x) => '<div class="card sysrest"><b>' + esc(x.aba) + "</b>" + usoTabela(x.servicos) + "</div>").join("") : "") +
      '<p class="muted" style="margin-top:8px">Cada parte do robô que roda sozinha conta os pedidos que fez; a tela soma as partes dela. "Telas do painel" = pedidos feitos quando alguém abre ou clica numa tela. ' +
      "O painel da BNB é outro projeto e não entra nesta conta. As janelas de 1 a 24 h ficam guardadas a partir de 04/11 16 h (a separação por tela começou nesse dia).</p>";
  }
  function useHtml() {
    if (!(ME && ME.role === "admin")) return "";
    if (!USE) return '<p class="muted">carregando…</p>';
    if (USE.error) return '<p class="down">' + esc(USE.error) + "</p>";
    const L = USE.janelas || [];
    // 0.32.187 (pedido do dono): o que passou do limite fica em vermelho; perto dele (80%+), em laranja
    const tom = (p) => p == null ? "muted" : p >= 100 ? "usebad" : p >= 80 ? "usewarn" : "muted";
    const cel = (x) => !x ? "–" : f(x.n, 0) + (x.pct != null ? ' <small class="' + tom(x.pct) + '">' + f(x.pct, x.pct < 1 ? 3 : 1) + "%</small>" : "");
    const pior = (r) => Math.max(r.pct_mes || 0, ...["1", "6", "12", "24"].map((k) => (r.janelas[k] || {}).pct || 0));
    const lim = (r) => r.limite_mes ? f(r.limite_mes, 0) + (r.tipo === "créditos" ? " créditos" : "") + "/mês" : r.limite_min ? f(r.limite_min, 0) + "/min" : "sem limite publicado";
    const H = ["Serviço", "O quê", "1 h", "6 h", "12 h", "24 h", "Desde o início", "No mês", "Limite grátis"];
    const rows = L.map((r) => ["<b>" + esc(r.api) + "</b>" + (pior(r) >= 100 ? ' <span class="tag loss">estourou</span>' : pior(r) >= 80 ? ' <span class="tag pause">perto do limite</span>' : ""), esc(r.tipo) + (r.custo_sol ? ' <small class="muted">≈ ' + r.custo_sol["24"] + " SOL em 24 h</small>" : ""),
      cel(r.janelas["1"]), cel(r.janelas["6"]), cel(r.janelas["12"]), cel(r.janelas["24"]), f(r.desde_inicio || 0, 0),
      r.mes == null ? "–" : (r.mes_minimo ? "≥ " : "") + f(r.mes, 0) + (r.pct_mes != null ? ' <small class="' + tom(r.pct_mes) + '">' + f(r.pct_mes, r.pct_mes < 1 ? 3 : 1) + "%</small>" : ""), lim(r), pior(r)]);
    const bad = L.filter((r) => pior(r) >= 100).map((r) => r.api + " (" + r.tipo + ")");
    return (bad.length ? '<div class="alert usealert"><b>Passou do limite grátis:</b> ' + esc(bad.join(" · ")) + ". Quando passa, o serviço pode recusar pedidos (erro 429 ou \"sem créditos\") até virar o mês ou até trocar de plano.</div>" : '<p class="up" style="margin:0 0 10px">Nenhum serviço passou do limite grátis.</p>') +
      '<div class="tbl-wrap"><table class="systbl usetbl"><thead><tr>' + H.map((h) => "<th>" + h + "</th>").join("") + "</tr></thead><tbody>" +
      (rows.length ? rows.map((r) => '<tr class="' + (r[9] >= 100 ? "userow-bad" : r[9] >= 80 ? "userow-warn" : "") + '">' + r.slice(0, 9).map((c, i) => '<td data-l="' + H[i] + '">' + c + "</td>").join("") + "</tr>").join("") : '<tr><td colspan="9" class="empty">Nada contado ainda desde o início.</td></tr>') +
      "</tbody></table></div>" +
      '<p class="muted" style="margin-top:8px">A % ao lado de cada número: com limite por mês (Solana Tracker 10 mil consultas POR CHAVE — no mês aparece a chave em uso que mais gastou, e chave trocada deixa de contar; Helius 1 milhão de créditos), é quanto do mês aquele período gastou; com limite por minuto, é o uso médio desse limite no período. ' +
      "Helius: a chamada comum gasta 1 crédito e a getProgramAccounts (contagem de detentores) gasta 10 (helius.dev/pricing, conferido em 04/11). " +
      "Mensagens do WebSocket não têm preço publicado, então aparecem só em quantidade. PumpPortal: as mensagens de trades das copiadas custam 0,01 SOL a cada 10 mil. " +
      "1 h a 24 h = guardados no banco a cada 5 min (não zeram na atualização); Desde o início = desde a última atualização do sistema; No mês = guardado no banco. Helius, créditos do mês com ≥: as requisições de antes de 04/11 não tinham os créditos separados, então conta pelo menos 1 por requisição.</p>";
  }
  const RPC_T = { falha: "Falhas de leitura", atrasado: "Atrasados (+2 min na fila)", nao_trade: "Não eram trade", trade: "Viraram trade" };
  const RPC_HELP = {
    falha: "O monitor pediu a transação ao RPC da Solana e não recebeu. HTTP 429 = o RPC público recusou por excesso de pedidos (limite grátis). 'result vazio' = a transação ainda não estava disponível. Cada falha tenta 4 vezes antes de desistir.",
    atrasado: "O aviso esperou mais de 2 minutos na fila antes de ser lido e foi descartado (copiar tão tarde não faz sentido). Se a maioria for de 'estudo / maiores traders', as cópias não são afetadas: elas têm fila própria.",
    nao_trade: "A transação foi lida, mas não era compra ou venda de token (transferência, criação de conta, etc.).",
    trade: "A transação virou compra ou venda. 'lido X s depois do aviso' mostra o atraso até o sistema saber do trade." };
  let SYS_SUB = null;
  async function openRpcLog(tipo) {
    SYS_SUB = tipo;
    if (SYT !== "status") sysTab("status");
    $("sysMT").textContent = RPC_T[tipo] || tipo;
    $("sysMB").innerHTML = '<p class="muted">' + BB.loader("Carregando o status do sistema") + "</p>";
    let r; try { r = await BB.api("/api/pump/monitor/leituras?tipo=" + encodeURIComponent(tipo)); } catch (e) { r = { error: String(e) }; }
    if (SYS_SUB !== tipo) return;
    if (!r || r.error) { $("sysMB").innerHTML = '<p class="down">' + esc((r && r.error) || "erro") + '</p><button class="btn sm" data-rpcback="1">‹ Voltar</button>'; return; }
    const tm = (t) => t ? new Date(t * 1000).toLocaleTimeString("pt-BR") : "–";
    const sol = (s) => s ? '<a href="https://solscan.io/tx/' + encodeURIComponent(s) + '" target="_blank" rel="noopener noreferrer">' + esc(s.slice(0, 8)) + "…</a>" : "–";
    $("sysMB").innerHTML = '<div class="row" style="margin-bottom:10px"><button class="btn sm" data-rpcback="1">‹ Voltar ao status</button><button class="btn sm" data-rpclog="' + tipo + '">Atualizar</button></div>' +
      '<div class="help"><p>' + esc(RPC_HELP[tipo] || "") + "</p></div>" +
      '<p class="muted">Na fila agora: ' + r.fila.copiadas + " das copiadas · " + r.fila.outras + " das outras (estudo / maiores traders) · só memória, zera a cada atualização do sistema</p>" +
      '<h3 style="margin:12px 0 6px;font-size:13px">Por motivo (últimas ' + r.linhas.length + ")</h3><div class=\"tbl-wrap\"><table id=\"rlM\" class=\"systbl\"></table></div>" +
      (tipo === "falha" && r.motivos_falha_total.length ? '<h3 style="margin:12px 0 6px;font-size:13px">Cada tentativa que falhou (desde a atualização)</h3><div class="tbl-wrap"><table id="rlW" class="systbl"></table></div>' : "") +
      '<h3 style="margin:12px 0 6px;font-size:13px">Por carteira</h3><div class="tbl-wrap"><table id="rlC" class="systbl"></table></div>' +
      '<h3 style="margin:12px 0 6px;font-size:13px">Últimas leituras</h3><div class="tbl-wrap"><table id="rlL" class="systbl"></table></div>';
    table("rlM", ["Motivo", "Quantas"], r.motivos.map((m) => ['<span class="wrapcell">' + esc(m.motivo) + "</span>", String(m.n)]), "Nada registrado ainda.");
    if ($("rlW")) table("rlW", ["Motivo da tentativa", "Quantas"], r.motivos_falha_total.map((m) => [esc(m.motivo), String(m.n)]), "–");
    table("rlC", ["Carteira", "Tipo", "Quantas"], r.por_carteira.map((c) => [pfW(c.wallet), c.copiada ? '<span class="tag win">copiada</span>' : '<span class="tag neutral">estudo / maiores</span>', String(c.n)]), "–");
    table("rlL", ["Hora", "Carteira", "Copiada", "Motivo", "Detalhe", "Transação"], r.linhas.map((x) => [tm(x.t), pfW(x.wallet), x.copiada ? "sim" : "não",
      '<span class="wrapcell">' + esc(x.motivo) + "</span>", '<span class="wrapcell">' + esc(x.extra || "") + "</span>", sol(x.sig)]), "Nada registrado ainda.");
  }
  // 0.32.187 (pedido do dono): o status do sistema é uma página (#sistema) com duas abas, não mais um modal
  let SYT = "status";
  try { SYT = localStorage.getItem("pf_syt") || "status"; } catch (e) { /* */ }
  function sysTab(t) {
    if (t) { SYT = t; try { localStorage.setItem("pf_syt", t); } catch (e) { /* */ } }
    const adm = !!(ME && ME.role === "admin");
    if (!adm) SYT = "status";
    document.querySelectorAll("#sysTabs [data-syt]").forEach((b) => { b.hidden = b.hasAttribute("data-adm") && !adm; b.classList.toggle("on", b.dataset.syt === SYT); });
    document.querySelectorAll("[data-sytp]").forEach((p) => { p.hidden = p.dataset.sytp !== SYT; });
    if (SYT === "aba") { $("sysAS").textContent = "quanto cada aba gastou de cada serviço e quanto ela deu de lucro · contando desde " + ((D && D.started_at) || "–"); USE_AT = 0; loadUse(); loadAbaLucro(); }
    if (SYT === "uso") { if ($("sysUse") && !$("sysUse").innerHTML) $("sysUse").innerHTML = useHtml(); $("sysUS").textContent = "requisições, créditos e mensagens ao vivo · contando desde " + ((D && D.started_at) || "–"); USE_AT = 0; loadUse(); }
  }
  function openSys() {
    if (LA) return;                            // a tela Status do sistema não faz parte do layout A: o quadro do menu só informa
    if (VIEW !== "sistema") { location.hash = "#sistema"; return; }
    if (!SYS_HTML) return;
    SYS_SUB = null; $("sysMT").textContent = "Status do sistema";
    $("sysMS").textContent = "contando desde " + ((D && D.started_at) || "–") + " · os números zeram a cada atualização do sistema";
    $("sysMB").innerHTML = SYS_HTML();
    loadUse();
  }
  function render() {
    if (!D) return;
    if (VIEW === "carteiras") cfgTab();                  // 0.32.184: a aba aparece quando o cartão dela aparece
    if (VIEW === "usar" && Date.now() - US.at > 60000) loadUsar();
    if (VIEW === "usar" || VIEW === "traders") usCmpBar();
    const fh = $("feeHint"); if (fh) fh.hidden = !!cfg().pump_swap_fee_official;
    const c = cfg(), R = D.real || {}, RP = D.rpc || {};
    const rm = realMode();
    document.querySelectorAll("#modeSeg button").forEach((b) => b.classList.toggle("on", b.dataset.mode === (rm ? "real" : "sim")));
    document.querySelectorAll("[data-mtag]").forEach((e) => { e.textContent = rm ? "REAL" : "FICTÍCIA"; e.className = "tag " + (rm ? "real" : "sim"); });
    $("nbTr").textContent = (D.followed || []).length || "";
    $("nbPos").textContent = (D.positions || []).filter((p) => !!p.real === rm).length || "";
    if ($("tbPos")) $("tbPos").textContent = $("nbPos").textContent;
    $("nbReal").textContent = R.enabled ? "ON" : "";
    $("sysDot").className = "dot " + (RP.ws ? "on" : "off");
    $("sysT").textContent = "Monitor " + (RP.ws ? "ON" : "OFF");
    // 0.31.83 (sugestão do Bruxo): status completo do monitor embaixo do menu
    const PPs = D.status || {}, ago = (t) => t ? "há " + hms(Math.max(0, Date.now() / 1000 - t)) : "–";
    // 0.32.3 (sugestão do Bruxo, comparação com a plataforma antiga): os contadores recomeçam a cada atualização do sistema,
    // então mostra desde quando e por hora; o funil dos avisos da Solana e o estado de cada API (ok / não ok)
    const up = D.uptime_s || 0, perH = (n) => (up > 300 ? " (" + f((n || 0) / up * 3600, 0) + "/h)" : "");
    const okb = (ok, why) => (ok ? '<span class="up">ok</span>' : '<span class="down" title="' + esc(why || "") + '">não ok</span>');
    const A = D.apis || {}, RL = D.real || {};
    // 0.32.4 (pedido do dono: "está horrível ali"): no menu fica só uma linha; o status completo abre numa janela
    const probs = [["Solana RPC", RP.ws && (A.rpc || {}).ok !== false], ["PumpPortal", PPs.ws], ["Preços", !RP.price_error], ["Jupiter", (A.jupiter || {}).ok !== false],
      ["Solana Tracker", (A.solana_tracker || {}).ok], ["Banco", (A.banco || {}).ok !== false]].filter((x) => !x[1]).map((x) => x[0]);
    $("sysS").innerHTML = (RP.ws ? (RP.subs || 0) + " carteiras · " : "") + (probs.length ? '<span class="down">' + probs.length + " com problema</span>" : '<span class="up">tudo ok</span>') + (LA ? "" : " · detalhes");
    $("sysBox").title = probs.length ? "Com problema: " + probs.join(", ") : "Tudo ok · clique para ver o status completo";
    SYS_HTML = () => sysDetail(D, RP, PPs, A, RL, up, perH, okb, ago);
    if (VIEW === "sistema" && !SYS_SUB) openSys();
    // controles de configuração (inputs, liga/desliga)
    document.querySelectorAll("[data-cfg]").forEach((el) => { if (document.activeElement !== el) el.value = (isAutoCfg(el.dataset.cfg) ? autoValue(el.dataset.cfg, c) : c[el.dataset.cfg]) ?? ""; });
    // 0.31.70 (pedido do dono): campo em HORAS para uma opção guardada em minutos (ex.: tempo máximo das automáticas)
    document.querySelectorAll("[data-hcfg]").forEach((el) => { const v = isAutoCfg(el.dataset.hcfg) ? autoValue(el.dataset.hcfg, c) : c[el.dataset.hcfg];
      if (document.activeElement !== el && v != null) el.value = +(v / 60).toFixed(2);
      if (el.id === "exAutoHold" && v != null) $("exAutoHoldN").textContent = "= " + f(v, 0) + " min · máximo 24 h"; });
    abasSync(); keysSync(); bmOrgSync();                 // 0.32.465: blocos e resumos do BOOST acompanham a chave na hora
    document.querySelectorAll("[data-toggle]").forEach((b) => { const on = !!(isAutoCfg(b.dataset.toggle) ? autoValue(b.dataset.toggle, c) : c[b.dataset.toggle]); const sc = tglScope(b.dataset.toggle, c); b.textContent = (on ? "Ligado" : "Desligado") + " · " + sc[0]; b.title = sc[1]; b.classList.add("tgl", "sw"); b.setAttribute("role", "switch"); b.setAttribute("aria-checked", String(on)); b.classList.toggle("on", on); b.classList.toggle("off", !on); if (isAutoCfg(b.dataset.toggle)) b.setAttribute("aria-pressed", String(on)); });
    if (APPLIED.length && (VIEW === "carteiras" || VIEW === "explorar")) { try { renderApplied(); } catch (e) { /* nunca derruba o painel */ } }
    if (VIEW === "carteiras" || VIEW === "explorar") { try { renderCfgVer(); } catch (e) { /* nunca derruba o painel */ } }
    try { cmpMark(); } catch (e) { /* 0.32.539: marca laranja das opções diferentes; nunca derruba o painel */ }
    if (VIEW === "carteiras") { try { realOnlySum(); } catch (e) { /* nunca derruba o painel */ } }
    $("delayN").textContent = (c.pump_copy_delay_s > 0 ? "só copia se o trader ainda estiver no token depois de " + c.pump_copy_delay_s + " s (entra no preço de então)" : "copia na hora") + ((D.pending || []).length ? " · " + D.pending.length + " aguardando" : "");
    $("trailN").textContent = "ex.: chegou a +" + c.pump_trail_start_pct + "% líquido → stop móvel ligado; subiu até +50% → sai se voltar a +" + Math.max(50 - c.pump_trail_dist_pct, c.pump_trail_min_lock_pct || 0) + "% (nunca abaixo de +" + (c.pump_trail_min_lock_pct || 0) + "%)";
    if ($("tcMoon")) { const a = c.pump_tp1_on ? +c.pump_tp1_frac_pct || 0 : 0, b = c.pump_tp1_on && +c.pump_tp2_pct ? +c.pump_tp2_frac_pct || 0 : 0;
      $("tcMoon").textContent = Math.max(0, 100 - a - b) + "%" + (c.pump_tp_pct > 0 ? " até o alvo fixo de +" + c.pump_tp_pct + "%" : " · segue no stop móvel"); }
    // 0.32.32 (pedido do dono): por que as automáticas do Explorar entram ou não na REAL
    if ($("exRealDiag") && VIEW === "explorar") {
      const R = D.real || {}, why = [];
      if (!R.wallet_configured) why.push('<span class="down">carteira real não configurada</span>');
      if (!R.enabled) why.push('<span class="down">Execução real desligada</span> (<a href="#real">Carteiras → REAL</a>)');
      if (!c.pump_ex_real_on) why.push('<span class="down">"Também na carteira REAL" desligado</span>');
      if (c.pump_real_mirror === false && !c.pump_auto_real) why.push('<span class="down">espelho da real desligado</span>');
      const amtR = +c.pump_ar_real_sol > 0 ? Math.min(+c.pump_ar_real_sol, +c.pump_real_max_sol) : +c.pump_real_max_sol;
      const last = (D.feed || []).filter((e) => e.wallet === "manual" && /^REAL/.test(e.action || "")).slice(0, 3);
      $("exRealDiag").innerHTML = (why.length ? "A real NÃO entra agora: " + why.join(" · ") : '<span class="up">A real entra</span> junto com cada entrada automática, com ' + s4(amtR) + " SOL (máx. " + s4(c.pump_real_max_sol) + " por compra, " + (c.pump_real_max_open || 5) + " posições reais).") +
        (last.length ? "<br>Últimas na real: " + last.map((e) => esc((e.symbol || "?") + ": " + e.action + (e.reason ? " — " + e.reason : ""))).join(" · ") : "");
    }
    ntfTraders();                                   // 0.32.74: contador "novos" da aba Traders copiados do sino
    $("foot").textContent = "versão " + (D.version || "") + (D.started_at ? " · no ar desde " + D.started_at : "") + " · SOL $" + f(D.sol_usd, 2);
    if (VIEW === "visao") { renderOverview(); renderSummary(); if (DAY_MODE !== null && DAY_MODE !== realMode()) loadDaily(); loadWk(); loadRealWhy(); }
    if (VIEW === "abas") loadRealWhy();
    if (VIEW === "semanas") loadWk();
    if (VIEW === "tradershist") loadTH();
    if (VIEW === "explorar" && XC.mode !== undefined && XC.mode !== realMode()) loadExCopy();
    if (VIEW === "carteiras") { renderAllCfgCopy(); renderReal(); renderSimW(); renderRealSync(); drawTabGate(); }
    else if (VIEW === "traders") renderTraders();
    else if (VIEW === "posicoes") renderPositions();
    else if (VIEW === "historico") { renderHistory(); renderErrs(); renderHMon(); renderFeed(); }
    else if (VIEW === "relatorios" && (Date.now() - REP_AT > 30000 || REP_MODE !== realMode())) loadReports();
    else if (VIEW === "aprendizado" && (Date.now() - AP_AT > 60000 || AP_MODE !== realMode())) loadLearning();
    else if (VIEW === "radar") loadRadar(false);
    else if (VIEW === "explorar") { renderAutoState(); loadAutoTrades(false); }
    if (LA && laPosView() !== "boost" && VIEW === laPosView()) renderPositions();   // posições no A: só para quem não tem o BOOST
    if (LA && VIEW === "boost") laBoost();
    laAviso();
  }

  // 0.32.104 (pedido do dono: "sempre avisar o que está ligando"): cada chave diz onde vale. Aba nova com chave REAL entra em TGL_REAL.
  const NL2 = String.fromCharCode(10, 10);
  const TGL_REAL = ["pump_bm_real_curfew", "pump_bm_real_wake", "pump_bmr_on", "pump_bmr_step_on", "pump_bm_real_follow", "pump_bm_armada", "pump_tab_gate_on", "pump_real_no_curve", "pump_real_mirror", "pump_real_full_mirror", "pump_real_need_win", "pump_edge_real_only", "pump_real_exact", "pump_ex_real_on", "pump_auto_real", "pump_el_real", "pump_calls_real", "pump_bx_real", "pump_jt_real", "pump_bm_real", "pump_bar_real", "pump_eq_real", "pump_st_real", "pump_st_lucro_real", "pump_copy_other_real", "pump_sg_real"];
  const TGL_ENTRY = { pump_ex_auto_on: "pump_ex_real_on", pump_auto_on: "pump_auto_real", pump_el_auto_on: "pump_el_real", pump_calls_auto_on: "pump_calls_real", pump_bx_on: "pump_bx_real", pump_jt_on: "pump_jt_real", pump_jt_wallet: "pump_jt_real", pump_bm_on: "pump_bm_real", pump_bm_new_on: "pump_bm_real", pump_bm_mig_on: "pump_bm_real",
    pump_bar_auto_on: "pump_bar_real", pump_eq_on: "pump_eq_real", pump_st_auto_copy: "pump_st_real", pump_copy_enabled: 1, pump_top_on: 1, pump_st_copy_on: "pump_st_real", pump_st_lucro_on: "pump_st_lucro_real", pump_el_copy80: 1, pump_copy_other: "pump_copy_other_real" };
  const TGL_NOBUY = ["pump_bm_alchemy_backup", "pump_bm_sybil_on", "pump_bm_sybil_alert", "pump_bm_fast", "pump_pp_copy", "pump_jev_on", "pump_tg_on", "pump_tg_all", "pump_lanc_on", "pump_base_hide_trash", "pump_st_auto_on", "pump_tune_on", "pump_swap_fee_official"];
  function tglScope(k, c) {
    if (TGL_REAL.includes(k)) return ["REAL", "só a carteira REAL (dinheiro de verdade), e só com a Execução real ligada"];
    if (TGL_NOBUY.includes(k)) return ["SEM COMPRA", "não compra nada, nem na fictícia nem na real: só muda dados, avisos ou contas"];
    if (k in TGL_ENTRY) { const r = TGL_ENTRY[k], both = !!(D && D.real && D.real.enabled) && (r === 1 || !!c[r]); return both ? ["FICTÍCIA e REAL", "compra na FICTÍCIA e na REAL (a Execução real e a opção REAL desta aba estão ligadas)"] : ["FICTÍCIA", "compra só na FICTÍCIA (a REAL está desligada aqui)"]; }
    return ["REGRA", "regra de filtro ou de saída: não compra sozinha, vale para as compras que já acontecem"];
  }
  // ------------------------------------------------------------------ visão geral
  // 0.32.103 (pedido do dono): cada cartão abre o que há por trás dele; a conta segue o botão FICTÍCIA/REAL do topo
  function ovShow(t, sub, html) { $("jtM").classList.remove("mwide"); $("jtMT").textContent = t; $("jtMS").textContent = sub; $("jtMB").innerHTML = html; $("jtM").hidden = false; $("jtMX").focus(); }
  const ovTrades = (id, L) => table(id, ["Fechou", "Token", "Aba", "Resultado", "%", "Motivo"], L.map((t) => [dt(t.closed_at), pfM(t.mint, t.symbol), esc(t.aba || "–"), sg(t.pnl_sol, ""), pc(t.pnl_pct), '<span class="wrapcell">' + esc(t.reason || "–") + "</span>"]), "Nenhum trade ainda.");
  // 0.32.127 (pedido do dono): um botão por aba e foco em uma só. Aqui só mexe nas chaves de COMPRA; as chaves REAL de cada aba ficam como estão
  const ABAS_TR = [["Top traders", "pump_top_on", "pump_real_mirror", "traders"], ["Explorar", "pump_ex_auto_on", "pump_ex_real_on", "explorar"], ["Explorar · barrados", "pump_bar_auto_on", "pump_bar_real", "explorar"],
    ["Base da pump.fun", "pump_auto_on", "pump_auto_real", "base"], ["Maiores traders", "pump_el_auto_on", "pump_el_real", "elite"], ["Maiores traders (80%+)", "pump_el_copy80", "pump_real_mirror", "elite"],
    ["Calls quentes", "pump_calls_auto_on", "pump_calls_real", "calls"], ["Aba do Bruxo", "pump_bx_on", "pump_bx_real", "bruxo"], ["Jev Trade", "pump_jt_wallet", "pump_jt_real", "jevtrade"], ["BOOST da migração", "pump_bm_on", "pump_bm_real", "boost"],
    ["Copiar igual", "pump_eq_on", "pump_eq_real", "igual"], ["Carteiras em estudo", "pump_st_copy_on", "pump_st_real", "estudo"],
    ["Estudo · deram lucro", "pump_st_lucro_on", "pump_st_lucro_real", "estudo"]];
  const ABAS_MEM = "pf_abas_antes";
  // 0.32.277 (pedido do dono, 10/11/2026: "onde ficaram as chaves? não quero espalhado"): a chave REAL de cada tela, reunida em
  // Carteiras → REAL. É cópia (data-clone) da mesma opção; o aviso de confirmação vem da chave original da tela.
  // 0.32.325 (pedido do dono: "sim, faz a trava"): o que cada tela já provou na fictícia e se está liberada para a REAL
  let TGV_SIG = "";
  function drawTabGate() {
    const box = $("tgView"); if (!box || !D) return;
    const xs = D.tab_gate || [], on = !!(cfg() || {}).pump_tab_gate_on, sig = JSON.stringify([xs, on]);
    if (sig === TGV_SIG) return;
    TGV_SIG = sig;
    if (!xs.length) { box.innerHTML = '<span class="muted small">Nenhuma tela fechou operação na fictícia no período: por enquanto nenhuma compra na REAL.</span>'; return; }
    box.innerHTML = xs.map((x) => '<span class="tgv ' + (x.liberada ? "ok" : "no") + '"><b>' + esc(x.aba) + "</b><span>" +
      (x.sem_trava ? "sem trava (usa só a chave REAL dela)" : x.liberada ? "liberada para a REAL" : x.n < x.precisa ? "em prova: " + x.n + " de " + x.precisa : "no prejuízo: fora da REAL") +
      " · " + (x.sol > 0 ? "+" : "") + String(x.sol).replace(".", ",") + " SOL em " + x.n + "</span></span>").join("") +
      (on ? "" : '<span class="muted small">Trava desligada: a lista é só informativa.</span>');
  }
  function drawRealTabs() {
    const box = $("realTabs"); if (!box || box.dataset.ok) return;
    const by = {};
    ABAS_TR.forEach(([nome, , real, view]) => { if (real && real !== "pump_real_mirror") (by[real] = by[real] || { nomes: [], view }).nomes.push(nome); });
    box.innerHTML = '<div class="form">' + Object.entries(by).map(([k, x]) => {
      const org = document.querySelector('[data-toggle="' + k + '"]:not([data-clone])'), conf = org && org.dataset.confirm;
      return '<div class="field"><label>' + esc(x.nomes.join(" · ")) + '</label><div class="row"><button class="btn sm tgl" data-clone="1" data-toggle="' + esc(k) + '"' +
        (conf ? ' data-confirm="' + esc(conf) + '"' : "") + '>…</button> <a class="small" href="#' + esc(x.view) + '">abrir a tela</a></div></div>';
    }).join("") + '<p class="muted small">"Top traders" e "Maiores traders (80%+)" vão para a REAL pelo "Espelhar 100%" acima.</p></div>';
    box.dataset.ok = "1";
    render();
  }
  // 0.32.129 (pedido do dono): as regras de cada aba aqui dentro. São cópias dos campos das outras telas (mesma opção); as opções REAL ficam fora
  const ABAS_TOPX = ["pump_copy_sol", "pump_extra_slip_pct", "pump_portal_fee_pct", "pump_priority_sol", "pump_hold_until_profit", "pump_hold_min_profit_pct", "pump_min_trader_sol", "pump_copy_delay_s", "pump_max_open", "pump_top_n", "pump_only_online", "pump_online_min", "pump_min_winrate"];
  const ABAS_OPT = { "Top traders": (x) => x.tc || ABAS_TOPX.includes(x.k), "Explorar": (x) => x.v === "explorar" && !/^pump_bar_/.test(x.k), "Explorar · barrados": (x) => /^pump_bar_/.test(x.k), "Base da pump.fun": (x) => x.v === "base",
    "Maiores traders": (x) => x.v === "elite", "Calls quentes": (x) => x.v === "calls", "Aba do Bruxo": (x) => x.v === "bruxo", "Jev Trade": (x) => x.v === "jevtrade", "BOOST da migração": (x) => x.v === "boost", "Copiar igual": (x) => x.v === "igual", "Carteiras em estudo": (x) => x.v === "estudo" };
  const abasKeys = () => ABAS_TR.map((a) => a[1]);
  function abasBackup() { const c = cfg(), b = {}; abasKeys().forEach((k) => { b[k] = !!(isAutoCfg(k) ? autoValue(k, c) : c[k]); }); try { localStorage.setItem(ABAS_MEM, JSON.stringify(b)); } catch (e) { /* sem navegador guardando, só não dá para voltar */ } }
  async function abasSet(body) {
    const auto = {}, rest = {};
    Object.entries(body).forEach(([k, v]) => { (isAutoCfg(k) ? auto : rest)[k] = v; });
    if (Object.keys(rest).length) await setCfg(rest);
    if (Object.keys(auto).length) await setCfg(auto);
    loadAbas();
  }
  // 0.32.131 (opção B aprovada pelo dono no PDF): quadrados agrupados, desligadas recolhidas e Ajustes numa janela só
  const ABAS_COPIA = ["Top traders", "Maiores traders (80%+)", "Copiar igual", "Carteiras em estudo"];
  const ABA_TAB = { s: "Saída", e: "Entrada", l: "Valores e limites" };
  const ABA_LIST = 8;
  const ABA_SAI = /stop|trail|tp\d?_|_tp|hold|exit|timestop|curve_exit|cx_|sell|stale|be_after|parado/;
  const ABA_LIM = /max_open|max_h$|per_hour|loss|pause|streak|cold|(copy|auto|ar|eq|el|bx|jt|calls|bar|lanc|wallet|manual)_sol$/;
  const ABA_ORD = [/hold_until|follow_sell/, /stop_pct/, /trail/, /tp1/, /_tp_pct|tp_pct/, /max_hold/];
  const ABA_DICA = [[/hold_until_profit/, "Ligado: se estiver no prejuízo, segura até ficar positivo. Desligado: vende junto com o trader."], [/follow_sell/, "Vende quando o trader vende."], [/stop_pct/, "Vende se cair esse percentual."],
    [/trail_enabled/, "Depois de subir, protege o lucro."], [/tp1_on/, "Vende uma parte no lucro."], [/max_hold/, "Fecha a posição depois desse tempo."]];
  let ABAS_R = [], ABAS_SIG = "", ABM = null, ABAS_W = {};
  const abaRank = (x) => { const i = ABA_ORD.findIndex((r) => r.test(x.k)); return i < 0 ? 99 : i; };
  const abaTabOf = (x) => (ABA_SAI.test(x.k) ? "s" : ABA_LIM.test(x.k) ? "l" : "e");
  const abaSig = () => abasKeys().map((k) => (cfgNow(k) ? 1 : 0)).join("") + ABAS_TR.map((a) => (cfg()[a[2]] ? 1 : 0)).join("") + (realMode() ? "r" : "f") + (cfg().pump_real_enabled ? "R" : "") + ((D && D.real && D.real.wallet_configured) ? "W" : "");
  function abaOpts(i) {
    const [nome, k] = ABAS_TR[i], f = ABAS_OPT[nome], L = f ? cfgItems().filter((x) => f(x) && x.k !== k && !/real|jito/.test(x.k)) : [];
    return L.map((x, n) => [x, n]).sort((a, b) => abaRank(a[0]) - abaRank(b[0]) || a[1] - b[1]).map((a) => a[0]);
  }
  function abaBox(a, i) {
    const [nome, k, rk] = a, x = ABAS_R.find((y) => y.aba === nome), d = x && x.periodos.find((p) => p.horas === 24), rm = realMode(), n = ((D && D.positions) || []).filter((p) => !!p.real === rm && p.aba === nome).length, c = cfg();
    return '<div class="abc"><div class="abc-t"><b>' + esc(nome) + "</b>" + (c.pump_real_enabled && (c[rk] || rk === "pump_real_mirror") ? '<span class="tag loss" title="esta aba pode comprar na carteira REAL">REAL</span>' : "") + '<span class="sp"></span><button class="btn sm tgl sw" data-toggle="' + k + '" data-clone="1">…</button></div>' +
      '<div class="abc-d">' + esc(ABA_INFO[nome] || "") + '</div><div class="abc-n"><div><small>24 h</small><b>' + (d && d.trades ? pc(d.pct) : "–") + "</b></div><div><small>Trades</small><b>" + (d ? d.trades : 0) + "</b></div><div><small>Abertas</small><b>" + n + "</b></div></div>" +
      // 0.32.150 (pedido do dono): resultado de 12, 6 e 1 h dentro do quadrado (% e trades fechados)
      '<div class="abc-h">' + [12, 6, 1].map((h) => { const q = x && x.periodos.find((p) => p.horas === h); return "<div><small>" + h + " h</small><b>" + (q && q.trades ? pc(q.pct) : "–") + "</b><small>" + (q ? q.trades : 0) + " trades</small></div>"; }).join("") + "</div>" +
      // 0.32.161 (pedido do dono): a aba nos dias de semana × nos fins de semana (todos os trades fechados)
      '<div class="abc-h abc-w">' + [["Dias de semana", "semana"], ["Fim de semana", "fds"]].map(([t, k2]) => { const q = (ABAS_W[nome] || {})[k2]; return "<div><small>" + t + "</small><b>" + (q && q.trades ? pc(q.pct) : "–") + "</b><small>" + (q ? q.trades : 0) + " trades" + (q && q.acerto != null ? " · acerto " + q.acerto + "%" : "") + "</small></div>"; }).join("") + "</div>" +
      '<div class="abc-b"><button class="btn sm" data-abafoco="' + k + '">Só esta</button><button class="btn sm primary" data-abaopen="' + i + '">Ajustes</button></div></div>';
  }
  function abasDraw() {
    if (!$("abGrid")) return;
    ABAS_SIG = abaSig();
    const L = ABAS_TR.map((a, i) => [a, i]), n = L.filter(([a]) => cfgNow(a[1])).length, rm = realMode(), np = ((D && D.positions) || []).filter((p) => !!p.real === rm).length;
    const grp = (t, s, G) => '<div class="abg"><b>' + t + '</b> <span class="muted">' + s + '</span></div><div class="abgrid">' + G.map(([a, i]) => abaBox(a, i)).join("") + "</div>";
    // 0.32.148 (pedido do dono): quadro em cima dizendo se a carteira REAL está ligada e quais abas compram nela
    const c = cfg(), R = (D && D.real) || {}, on = !!c.pump_real_enabled, rl = L.filter(([a]) => cfgNow(a[1]) && (c[a[2]] || a[2] === "pump_real_mirror")).map(([a]) => a[0]);   // 0.32.158: sem espelho, as cópias de trader vão direto para a real
    $("abReal").className = "card abreal " + (on ? "on" : "off");
    $("abReal").hidden = !rm;                         // 0.32.149 (pedido do dono): só no modo Real
    $("abReal").innerHTML = '<div class="abr-l"><small>Carteira REAL</small><b>' + (on ? "LIGADA" : "DESLIGADA") + "</b></div><div class=\"abr-t\">" +
      (on ? (rl.length ? "Compram com dinheiro de verdade: <b>" + rl.map(esc).join(", ") + "</b>." : "Ligada, mas nenhuma aba ligada está com a opção REAL: nada compra na real agora.") + (R.wallet_configured === false ? ' <span class="down">Carteira real não configurada.</span>' : "")
        : "Nenhuma aba compra na carteira real. As abas ligadas abaixo compram só na FICTÍCIA.") +
      '</div><button type="button" class="btn tgl sw ' + (on ? "on" : "off") + '" data-realall="1" role="switch" aria-checked="' + on + '" aria-label="Execução real">' + (on ? "Ligado" : "Desligado") + "</button>";
    $("abSum").innerHTML = "<b>" + n + " de " + ABAS_TR.length + " abas</b> comprando · " + np + (np === 1 ? " posição aberta" : " posições abertas");
    $("abGrid").innerHTML = grp("Copiam carteiras", "repetem o que uma carteira faz", L.filter(([a]) => ABAS_COPIA.includes(a[0]))) + grp("Compram sozinhas", "decidem pelas próprias regras", L.filter(([a]) => !ABAS_COPIA.includes(a[0])));
    let tem = false; try { tem = !!localStorage.getItem(ABAS_MEM); } catch (e) { /* idem */ }
    $("abUndo").hidden = !tem;
  }
  // 0.32.156 (pedido do dono): os números de cada aba seguem o botão FICTÍCIA/REAL; ao trocar, busca de novo (antes só redesenhava
  // e o modo REAL mostrava os percentuais da fictícia)
  let ABAS_RM = null;
  function abasSync() { if (VIEW !== "abas") return; if (ABAS_RM !== null && ABAS_RM !== realMode()) { ABAS_RM = realMode(); loadAbas(); return; } if (abaSig() !== ABAS_SIG) abasDraw(); }
  async function loadAbas() {
    if (!$("abGrid")) return;
    const rm = realMode(); ABAS_RM = rm;
    const r = await BB.api("/api/pump/result-tabs?real=" + (rm ? 1 : 0), { quiet: true });
    if (rm !== realMode()) return;
    ABAS_R = r.abas || []; ABAS_W = r.semanas || {}; abasDraw();
    if (D) render();
  }
  function abaRows() {
    const m = ABM; if (!m || !$("abRows")) return;
    const L = m.L.filter((x) => abaTabOf(x) === m.tab), V = m.all ? L : L.slice(0, ABA_LIST), val = cfgNow;
    $("abTabs").innerHTML = Object.keys(ABA_TAB).map((t) => '<button class="btn sm chip' + (t === m.tab ? " on" : "") + '" data-abtab="' + t + '">' + ABA_TAB[t] + " · " + m.L.filter((x) => abaTabOf(x) === t).length + "</button>").join("");
    let last = "";
    $("abRows").innerHTML = (V.length ? V.map((x) => { const d = (ABA_DICA.find((y) => y[0].test(x.k)) || [])[1]; const h = m.all && x.ct !== last ? '<div class="allcfg-h">' + esc((last = x.ct)) + "</div>" : "";
      return h + '<div class="allcfg-r"><span>' + esc(x.label) + (d ? "<small>" + esc(d) + "</small>" : "") + "</span><span>" + cfgCtl(x) + "</span></div>"; }).join("") : '<p class="muted small">Esta aba não tem opções aqui.</p>') +
      (L.length > V.length ? '<button class="btn sm abmore" data-abmore="1">Ver todas as ' + L.length + " opções</button>" : "");
    if (D) render();
    return val;
  }
  function openAba(i) {
    const nota = ABAS_OPT[ABAS_TR[i][0]] ? "" : ABAS_TR[i][0] + " usa as regras de Top traders.", j = nota ? 0 : i, [nome] = ABAS_TR[j], L = abaOpts(j), x = ABAS_R.find((y) => y.aba === ABAS_TR[i][0]), M = ((x && x.motivos) || []).slice().sort((a, b) => b.sol - a.sol), d = x && x.periodos.find((p) => p.horas === 24);
    const fmt = (y) => { const v = cfgNow(y.k); return esc(y.label) + ": " + (v === true ? "ligado" : v === false ? "desligado" : (typeof v === "number" ? s4(v) : esc(String(v))) + (y.unit ? " " + esc(y.unit) : "")); };
    const res = L.filter((y) => abaTabOf(y) === "s").slice(0, 4).map(fmt).join(" · ");
    ABM = { L, tab: "s", all: false };
    ovShow(ABAS_TR[i][0], "Ajustes desta aba", (nota ? '<p class="small" style="margin:0 0 8px">' + esc(nota) + "</p>" : "") + (res ? '<div class="abres"><b>Como ' + (nota ? esc(nome) : "esta aba") + " sai hoje:</b> " + res + "</div>" : "") + '<div class="abcmp" id="abCmp"></div><div class="kpis" id="abK"></div><div class="posabas abtabs" id="abTabs"></div><div id="abRows"></div><p class="muted small" style="margin:10px 0 0">São as mesmas opções da tela da aba: mudar aqui muda lá. As opções da carteira REAL ficam só nas telas originais.</p>');
    kpis("abK", [["24 h", d && d.trades ? pc(d.pct) : "–", d ? d.trades + " trades" : "sem trades", "pnl"], ["Melhor saída", M[0] ? sg(M[0].sol, "") : "–", M[0] ? esc(M[0].nome) + " · " + M[0].n + " trades" : "sem dados", "hit"], ["Pior saída", M.length > 1 ? sg(M[M.length - 1].sol, "") : "–", M.length > 1 ? esc(M[M.length - 1].nome) + " · " + M[M.length - 1].n + " trades" : "sem dados", "mon"]]);
    abaRows();
    abaCmpInit(L); ABC.nome = ABAS_TR[i][0];
  }
  // 0.32.151 (pedido do dono): Ajustes compara a aba com a de outro usuário (padrão: quem te mandou a configuração por último,
  // senão o Bruxo), mostra o que está diferente, deixa igual com um clique e compartilha a sua por convite
  let ABC = null, ABC_USERS = null;
  async function abaCmpInit(L) {
    ABC = { L, peer: null, r: null };
    if (!$("abCmp")) return;
    if (!ABC_USERS) { try { ABC_USERS = ((await BB.api("/api/pump/config/share-targets?cmp=1", { quiet: true })) || {}).users || []; } catch (e) { ABC_USERS = []; } }
    let pick = ""; try { pick = localStorage.getItem("pf_abcmp") || ""; } catch (e) { /* */ }
    const ids = ABC_USERS.map((u) => u.user_id), ap = (APPLIED || []).find((a) => a.de_user && ids.includes(a.de_user));
    if (!ids.includes(pick)) pick = (ap && ap.de_user) || (ABC_USERS.find((u) => /bruxo/i.test(u.nome + " " + u.email)) || ABC_USERS[0] || {}).user_id || "";
    const opts = (sel) => ABC_USERS.map((u) => '<option value="' + esc(u.user_id) + '"' + (u.user_id === sel ? " selected" : "") + ">" + esc(u.nome || u.email) + "</option>").join("");
    $("abCmp").innerHTML = '<div class="abcmp-h"><b>Comparar com</b><select class="in" id="abCmpU" aria-label="Comparar com o usuário">' + opts(pick) + '</select><span class="sp"></span>' +
      '<b>Compartilhar a minha com</b><select class="in" id="abShU" aria-label="Compartilhar com o usuário">' + opts(pick) + '</select><button class="btn sm" data-abshare="1">Enviar</button></div><div id="abCmpR" class="small">' + (pick ? "comparando…" : "Nenhum outro usuário para comparar.") + "</div>";
    if (pick) abaCmpLoad(pick);
  }
  async function abaCmpLoad(uid) {
    if (!ABC || !$("abCmpR")) return;
    ABC.peer = uid; try { localStorage.setItem("pf_abcmp", uid); } catch (e) { /* */ }
    const r = await BB.api("/api/pump/config/peer", { body: { user: uid, keys: ABC.L.map((x) => x.k) }, quiet: true });
    if (!ABC || ABC.peer !== uid || !$("abCmpR")) return;
    ABC.r = r; ABC.pend = null; abaCmpDraw();
  }
  const abcSame = (a, b) => (typeof a === "number" || typeof b === "number") ? Math.abs(+a - +b) < 1e-9 : a === b;
  // 0.32.152 (pedido do dono): antes de trocar, mostra o que vai mudar; o "Desfazer" volta as opções de antes (guardadas neste navegador)
  const abcFv = (v, x) => v === true ? "ligado" : v === false ? "desligado" : v == null ? "–" : (typeof v === "number" ? s4(v) : esc(String(v))) + (x.unit ? " " + esc(x.unit) : "");
  const abcUndoKey = () => "pf_abundo:" + (ABC && ABC.nome);
  // 0.32.154 (pedido do dono): sem troca feita aqui, o desfazer usa a última configuração aceita por convite (o servidor guarda os
  // valores de antes de aceitar), só nas opções desta aba que ainda estão diferentes do que eram
  function abcUndoGet() {
    let u = null; try { u = JSON.parse(localStorage.getItem(abcUndoKey()) || "null"); } catch (e) { u = null; }
    if (u && u.vals && Object.keys(u.vals).length) return u;
    const ks = new Set(((ABC && ABC.L) || []).map((x) => x.k));
    for (const a of APPLIED || []) {
      const vals = {}; Object.entries(a.antes || {}).forEach(([k, v]) => { if (ks.has(k) && !abcSame(cfgNow(k), v)) vals[k] = v; });
      if (Object.keys(vals).length) return { t: a.em, de: a.de, vals, convite: true };
    }
    return null;
  }
  function abcPlan(vals, tipo, titulo) {
    const rows = ABC.L.filter((x) => x.k in vals && !abcSame(cfgNow(x.k), vals[x.k]));
    if (!rows.length) { toast("Nada a mudar: já está assim."); return; }
    ABC.pend = { tipo, titulo, vals: Object.fromEntries(rows.map((x) => [x.k, vals[x.k]])), rows };
    abaCmpDraw();
  }
  function abaCmpDraw() {
    const r = ABC && ABC.r; if (!r || !$("abCmpR")) return;
    if (r.error) { $("abCmpR").innerHTML = '<span class="down">' + esc(r.error) + "</span>"; return; }
    const V = r.valores || {}, fv = abcFv, u = abcUndoGet(), pd = ABC.pend;
    const undo = u && u.vals && Object.keys(u.vals).length ? '<div class="abcmp-undo">' + (u.convite ? "Configuração de " + esc(u.de || "?") + " aceita em " + dt(u.t) : "Última troca: " + dt(u.t) + " (igual à de " + esc(u.de || "?") + ")") + " · " + Object.keys(u.vals).length + ' opç' + (Object.keys(u.vals).length > 1 ? "ões" : "ão") + ' mudaram <button class="btn sm" data-abundo="1">Desfazer · voltar como estava</button></div>'
      : '<div class="abcmp-undo">Nada para desfazer nesta aba: nenhuma troca feita aqui nem configuração aceita mudou estas opções.</div>';
    if (pd) {
      $("abCmpR").innerHTML = '<div class="abcmp-pend"><b>' + esc(pd.titulo) + "</b> · vai mudar " + pd.rows.length + " opç" + (pd.rows.length > 1 ? "ões" : "ão") + ":</div>" +
        '<div class="tbl-wrap"><table class="daytbl"><thead><tr><th>Opção</th><th>Agora</th><th>Vai ficar</th></tr></thead><tbody>' +
        pd.rows.map((x) => "<tr><td>" + esc(x.label) + "</td><td>" + fv(cfgNow(x.k), x) + "</td><td><b>" + fv(pd.vals[x.k], x) + "</b></td></tr>").join("") + "</tbody></table></div>" +
        '<div class="abcmp-act"><button class="btn sm primary" data-abok="1">Confirmar</button><button class="btn sm" data-abcancel="1">Cancelar</button></div>';
      return;
    }
    const L = ABC.L.filter((x) => x.k in V), dif = L.filter((x) => !abcSame(cfgNow(x.k), V[x.k])), nm = esc(r.nome);
    $("abCmpR").innerHTML = undo + (!dif.length ? '<div class="abcmp-ok">✓ Idêntica à de <b>' + nm + "</b> · " + L.length + " opções iguais</div>"
      : '<div class="abcmp-dif"><b>' + dif.length + " diferente" + (dif.length > 1 ? "s" : "") + "</b> da de " + nm + " (" + (L.length - dif.length) + ' iguais) <button class="btn sm primary" data-abequal="1">Deixar igual à de ' + nm + "</button></div>" +
        '<div class="tbl-wrap"><table class="daytbl"><thead><tr><th>Opção</th><th>Sua</th><th>De ' + nm + "</th></tr></thead><tbody>" +
        dif.map((x) => "<tr><td>" + esc(x.label) + "</td><td>" + fv(cfgNow(x.k), x) + "</td><td><b>" + fv(V[x.k], x) + "</b></td></tr>").join("") + "</tbody></table></div>");
  }
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "abCmpU") abaCmpLoad(e.target.value); });
  document.addEventListener("click", async (e) => {
    const t = e.target.closest && e.target.closest("[data-abequal],[data-abshare],[data-abundo],[data-abok],[data-abcancel]"); if (!t || !ABC) return;
    if (t.dataset.abequal) abcPlan((ABC.r && ABC.r.valores) || {}, "igual", "Deixar igual à de " + ABC.r.nome);
    else if (t.dataset.abundo) { const u = abcUndoGet(); if (u) abcPlan(u.vals, "undo", "Desfazer · voltar como estava antes de " + (u.convite ? "aceitar a de " + (u.de || "?") + " (" + dt(u.t) + ")" : dt(u.t))); }
    else if (t.dataset.abcancel) { ABC.pend = null; abaCmpDraw(); }
    else if (t.dataset.abok) {
      const pd = ABC.pend; if (!pd) return;
      const antes = Object.fromEntries(pd.rows.map((x) => [x.k, cfgNow(x.k)]));
      ABC.pend = null;
      await setCfg(pd.vals);
      try { if (pd.tipo === "undo") localStorage.removeItem(abcUndoKey()); else localStorage.setItem(abcUndoKey(), JSON.stringify({ t: Date.now(), de: ABC.r.nome, vals: antes })); } catch (er) { /* sem armazenamento */ }
      setTimeout(abaCmpDraw, 1500); abaCmpDraw();
    } else {
      const to = $("abShU") && $("abShU").value; if (!to) return;
      const r = await BB.api("/api/pump/config/share", { body: { to, keys: ABC.L.map((x) => x.k), parte: (ABC.nome || "Aba") + " · ajustes" } });
      toast(r.error || "Convite enviado (" + r.opcoes + " opções). A pessoa aceita ou recusa no topo do painel.");
    }
  });
  // 0.32.218 (pedido do dono: "o Bruxo parece diferente e não recebo aviso nenhum"): toda a configuração comparada com a de
  // outro usuário (padrão: de quem você copiou por último, senão o Bruxo), em Carteiras → Regras de todas → Comparar, e um
  // aviso no topo quando houver diferença. Só leitura até você clicar em Deixar igual (o Histórico de config guarda a versão).
  const CXA = { users: null, peer: null, r: null, t: 0 };
  async function cxaUsers() {
    // 0.32.565 (pedido do dono): compara só com ADMINS (o admin não recebe a configuração de usuário comum)
    if (!CXA.users) { try { CXA.users = ((await BB.api("/api/pump/config/share-targets?cmp=1", { quiet: true })) || {}).users || []; } catch (e) { CXA.users = []; } }
    return CXA.users;
  }
  function cxaPick(users) {
    let pick = ""; try { pick = localStorage.getItem("pf_abcmp") || ""; } catch (e) { /* */ }
    const ids = users.map((u) => u.user_id), ap = (APPLIED || []).find((a) => a.de_user && ids.includes(a.de_user));
    if (!ids.includes(pick)) pick = (ap && ap.de_user) || (users.find((u) => /bruxo/i.test((u.nome || "") + " " + (u.email || ""))) || users[0] || {}).user_id || "";
    return pick;
  }
  async function cxaFetch(uid) {
    const L = cfgItems(); if (!L.length || !uid) return null;
    const r = await BB.api("/api/pump/config/peer", { body: { user: uid, keys: L.map((x) => x.k), escopo: "geral" }, quiet: true });
    if (r && !r.error) r.sent = L.map((x) => x.k);
    if (!r || r.error) { CXA.r = r; return r; }
    const V = r.valores || {};
    r.L = L.filter((x) => x.k in V); r.dif = r.L.filter((x) => !abcSame(cfgNow(x.k), V[x.k]));
    r.sig = r.user_id + ":" + r.dif.map((x) => x.k + "=" + JSON.stringify(V[x.k]) + "/" + JSON.stringify(cfgNow(x.k))).join("|");
    CXA.peer = uid; CXA.r = r; CXA.t = Date.now();
    return r;
  }
  const cxaGroups = (dif) => { const g = {}; dif.forEach((x) => { const n = x.vt + (x.ct ? " · " + x.ct : ""); (g[n] = g[n] || []).push(x); }); return g; };
  // 0.32.379 (pedido do dono: "focar a API no BOOST"): uma chave por laço de consulta do servidor (vale para todos)
  let QS = [];
  async function loadQ() {
    const card = $("qCard"); if (!card) return;
    const adm = !!(ME && ME.role === "admin" && !ME.view_by); card.hidden = !adm; if (!adm) return;
    const r = await BB.api("/api/pump/consultas", { quiet: true }).catch(() => null);
    if (!r || !r.itens) { $("qList").textContent = (r && r.error) || "Não consegui ler as consultas."; return; }
    QS = r.itens;
    const on = QS.filter((x) => x.on).length;
    $("qList").innerHTML = '<div class="small muted" style="margin-bottom:8px">' + on + " de " + QS.length + " ligadas</div>" + QS.map((x) =>
      '<div class="qrow' + (x.on ? "" : " qoff") + '"><div class="qtxt"><b>' + esc(x.nome) + "</b><small>Desligada para: " + esc(x.para) + "</small>" +
      (x.de ? '<small class="muted">mudou por último: ' + esc(x.de) + (x.quando ? " · " + dt(x.quando) : "") + "</small>" : "") + "</div>" +
      '<button type="button" class="btn sm tgl sw' + (x.on ? " on" : "") + '" role="switch" aria-checked="' + (x.on ? "true" : "false") + '" aria-label="' + esc(x.nome) + '" data-qk="' + esc(x.key) + '">' + (x.on ? "Ligado" : "Desligado") + "</button></div>").join("");
  }
  async function setQ(body, msg) {
    const r = await BB.api("/api/pump/settings", { body: body });
    const errs = Object.entries(r.errors || {});
    toast(r.error || (errs.length ? "Não aplicado: " + errs.map((e) => e[0]).join(", ") : msg));
    poll(true); setTimeout(loadQ, 400);
  }
  document.addEventListener("click", (e) => {
    const t = e.target && e.target.closest ? e.target.closest("[data-qk],#qOnly,#qAll") : null; if (!t) return;
    e.preventDefault(); e.stopPropagation();
    if (t.id === "qOnly") {
      if (!confirm("Desligar as consultas de TODAS as abas, menos o BOOST?\n\nVale para o servidor todo (todos os usuários). A cópia de Top traders, o Explorar, a Base, o Estudo, a Aba do Bruxo, o Jev Trade, o JEV, as Calls, o Raio-X e os Maiores traders param. Posições abertas seguem normais.")) return;
      const b = {}; QS.forEach((x) => { b[x.key] = x.key.startsWith("pump_q_boost"); }); setQ(b, "Só o BOOST consultando"); return;
    }
    if (t.id === "qAll") { const b = {}; QS.forEach((x) => { b[x.key] = true; }); setQ(b, "Todas as consultas ligadas"); return; }
    const x = QS.find((q) => q.key === t.dataset.qk); if (!x) return;
    if (x.on && !confirm("Desligar " + x.nome + "?\n\nVale para o servidor todo (todos os usuários).\nPara: " + x.para + ".")) return;
    setQ({ [x.key]: !x.on }, x.nome + (x.on ? ": desligada" : ": ligada"));
  }, true);
  async function loadCmpAll(force) {
    const card = $("cmpAllCard"); if (!card) return;
    const adm = !!(ME && !ME.view_by); card.hidden = !adm; if (!adm) return;     // 0.32.565: todo usuário (compara com admins)
    const users = await cxaUsers(), pick = CXA.peer || cxaPick(users);
    const opts = users.map((u) => '<option value="' + esc(u.user_id) + '"' + (u.user_id === pick ? " selected" : "") + ">" + esc(u.nome || u.email) + "</option>").join("");
    if (!$("cxaU")) $("cxAll").innerHTML = '<div class="abcmp-h"><b>Comparar com</b><select class="in" id="cxaU" aria-label="Comparar com o usuário"></select><span class="sp"></span><button class="btn sm" data-cxa="reload">Comparar de novo</button></div><div id="cxaR" class="small"></div>';
    $("cxaU").innerHTML = opts || '<option value="">ninguém</option>';
    if (!pick) { $("cxaR").textContent = "Nenhum outro usuário para comparar."; return; }
    if (force || !CXA.r || CXA.peer !== pick || Date.now() - CXA.t > 60000) { $("cxaR").textContent = "comparando…"; await cxaFetch(pick); }
    cxaDraw();
  }
  function cxaDraw() {
    const r = CXA.r; if (!$("cxaR") || !r) return;
    if (r.error) { $("cxaR").innerHTML = '<span class="down">' + esc(r.error) + "</span>"; return; }
    const V = r.valores || {}, nm = esc(r.nome), g = cxaGroups(r.dif);
    let undo = null; try { undo = JSON.parse(localStorage.getItem("pf_cxundo") || "null"); } catch (e) { undo = null; }
    const un = undo && undo.vals && Object.keys(undo.vals).length ? '<div class="abcmp-undo">Última troca daqui: ' + dt(undo.t) + " (igual à de " + esc(undo.de || "?") + ") · " + Object.keys(undo.vals).length + ' opções <button class="btn sm" data-cxa="undo">Desfazer · voltar como estava</button> <a class="btn sm ghost" href="#carteiras" data-cxa="hist">ver no Histórico de config</a></div>' : "";
    $("cxaR").innerHTML = un + (!r.dif.length ? '<div class="abcmp-ok">✓ Idêntica à de <b>' + nm + "</b> · " + r.L.length + " opções conferidas</div>"
      : '<div class="abcmp-dif"><b>' + r.dif.length + " diferente" + (r.dif.length > 1 ? "s" : "") + "</b> da de " + nm + " (" + (r.L.length - r.dif.length) + ' iguais) <button class="btn sm primary" data-cxa="all">Deixar tudo igual à de ' + nm + "</button></div>" +
        Object.keys(g).map((n, i) => '<details class="cxa-g" open><summary><b>' + esc(n) + '</b> <span class="muted">' + g[n].length + " diferente" + (g[n].length > 1 ? "s" : "") + '</span> <button class="btn sm" data-cxa="grp" data-i="' + i + '">Deixar igual só aqui</button> <a class="btn sm ghost" href="#' + esc(g[n][0].v) + '">abrir a tela</a></summary>' +
          '<div class="tbl-wrap"><table class="daytbl"><thead><tr><th>Opção</th><th>Sua</th><th>De ' + nm + "</th></tr></thead><tbody>" +
          g[n].map((x) => "<tr><td>" + esc(cxLabel(x)) + "</td><td>" + cxVal(x, cfgNow(x.k)) + "</td><td><b>" + cxVal(x, V[x.k]) + "</b></td></tr>").join("") + "</tbody></table></div></details>").join("")) +
      '<p class="muted small">Ficam fora da comparação: carteira REAL, chaves e Telegram. Os botões ON/OFF dentro de cada posição valem só para aquela posição e também não entram aqui.</p>';
  }
  // 0.32.221 (pedido do dono: "abrir o modal como todas fazem, ver o meu e o do Bruxo antes"): a troca abre a janela com
  // o seu × o dele, por tela e com o que cada valor quer dizer. Aplicar grava uma versão no Histórico de config; o Desfazer
  // volta para a versão de antes pelo próprio histórico (o servidor guarda), não só pelo navegador.
  const CX_NOME = { pump_ex_min_age_min: "Idade MÍNIMA do token para o Explorar entrar", pump_ex_max_age_min: "Idade MÁXIMA do token para o Explorar entrar" };
  const cxLabel = (x) => CX_NOME[x.k] || x.label;
  function cxVal(x, v) {
    if (bmStepVal(x.k, v)) return bmStepVal(x.k, v);
    if (x.k === "pump_ex_min_age_min" && +v < 0) return "usa a mínima geral";
    if (x.k === "pump_ex_max_age_min" && +v === 0) return "sem limite";
    if (v === true) return '<span class="tag win">ligado</span>';
    if (v === false) return '<span class="tag loss">desligado</span>';
    return abcFv(v, x);
  }
  function cxaModal(pend) {
    CXA.pend = pend;
    const g = cxaGroups(pend.rows), nm = esc(pend.de), undo = pend.tipo === "undo";
    $("cfgDiffT").textContent = undo ? "Voltar como estava" : pend.titulo;
    $("cfgDiffS").textContent = pend.rows.length + " opç" + (pend.rows.length > 1 ? "ões vão" : "ão vai") + " mudar · o resto da sua configuração não muda";
    $("cfgDiffB").innerHTML = '<div class="decbox">' + (undo ? "Estas opções voltam ao valor que tinham antes da troca de " + dt(pend.t) + "."
        : "À esquerda o valor que <b>você</b> usa hoje; à direita o de <b>" + nm + "</b>, que passa a valer se você aplicar.") +
      " Antes de mudar, a sua configuração atual fica salva no <b>Histórico de config</b> (Carteiras → Histórico de config) e dá para voltar a qualquer hora.</div>" +
      Object.keys(g).map((n) => '<h3 class="cxm-h">' + esc(n) + "</h3>" + '<div class="tbl-wrap"><table class="daytbl nocard cxm"><thead><tr><th>Opção</th><th>' + (undo ? "Agora" : "O seu (agora)") + "</th><th>" + (undo ? "Volta para" : "O de " + nm) + "</th></tr></thead><tbody>" +
        g[n].map((x) => "<tr><td>" + esc(cxLabel(x)) + "</td><td>" + cxVal(x, cfgNow(x.k)) + '</td><td class="cxm-new">' + cxVal(x, pend.vals[x.k]) + "</td></tr>").join("") + "</tbody></table></div>").join("") +
      '<p class="cxm-act"><button class="btn primary" data-cxa="apply">' + (undo ? "Voltar como estava" : "Aplicar o de " + nm + " no meu") + '</button> <button class="btn" data-cxa="cancel">' + (undo ? "Cancelar" : "Não, deixar o meu") + "</button></p>";
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  function cxaApply(rows, titulo) {
    const V = (CXA.r && CXA.r.valores) || {}; if (!rows.length) return;
    cxaModal({ tipo: "igual", titulo, de: CXA.r.nome, rows, vals: Object.fromEntries(rows.map((x) => [x.k, V[x.k]])) });
  }
  async function cxaDo() {
    const pd = CXA.pend; if (!pd) return;
    CXA.pend = null; $("cfgDiff").hidden = true;
    const antes = Object.fromEntries(pd.rows.map((x) => [x.k, cfgNow(x.k)]));
    let r;
    if (pd.tipo === "undo" && pd.n > 1) {
      r = await BB.api("/api/pump/config/historico/voltar", { body: { n: pd.n - 1, keys: Object.keys(pd.vals) } });
      toast(r.error || "Voltou como estava (" + (r.mudou || 0) + " opções).");
    } else {
      r = await BB.api("/api/pump/settings", { body: { ...pd.vals, _why: pd.tipo === "undo" ? "desfez a troca do Comparar" : "deixou igual à de " + pd.de + " (Comparar)" } });
      const errs = Object.entries(r.errors || {});
      toast(r.error || (errs.length ? "Não aplicado: " + errs.map((e) => e[0].replace("pump_", "") + " (" + e[1] + ")").join(", ") : "Salvo."));
    }
    if (!r.error && pd.tipo !== "undo") {
      let n = null;
      try { const h = await BB.api("/api/pump/config/historico", { quiet: true }); n = (h && h.atual) || null; } catch (e) { /* */ }
      try { localStorage.setItem("pf_cxundo", JSON.stringify({ t: Date.now(), de: pd.de, vals: antes, n })); } catch (e) { /* */ }
      if (CXA.r && !CXA.r.error) cmpVisto("geral", { user: CXA.r.user_id, keys: CXA.r.sent || [] });   // 0.32.481: já viu
    } else if (!r.error) { try { localStorage.removeItem("pf_cxundo"); } catch (e) { /* */ } }
    // 0.32.553 (dono, 29/11: "cliquei para deixar tudo igual e não atualizou, tive que dar refresh"): o que foi salvo já vale na
    // tela na hora (a comparação lia a configuração antiga até o próximo poll); depois confere de novo com o servidor
    if (!r.error && D && D.cfg) {
      const bad = new Set(Object.keys(r.errors || {}));
      Object.entries(pd.vals).forEach(([k, v]) => { if (!bad.has(k)) D.cfg[k] = v; });
      if (CXA.r && !CXA.r.error) { const V = CXA.r.valores || {}; CXA.r.dif = (CXA.r.L || []).filter((x) => !abcSame(cfgNow(x.k), V[x.k])); }
      try { if ($("cxaR")) cxaDraw(); cmpMark(); checkCmpBar(false); } catch (e) { /* */ }
    }
    await poll(true);
    loadCmpAll(true).then(() => checkCmpBar(true));
  }
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "cxaU") { try { localStorage.setItem("pf_abcmp", e.target.value); } catch (er) { /* */ } CXA.peer = e.target.value; loadCmpAll(true).then(() => checkCmpBar(true)); } });
  document.addEventListener("click", async (e) => {
    const t = e.target.closest && e.target.closest("[data-cxa]"); if (!t) return;
    const a = t.dataset.cxa;
    if (a === "reload") { loadCmpAll(true); return; }
    // 0.32.549 (dono, 29/11: "clico em Comparar e deixar igual e não acontece nada"): a janela "O que mudou" ficava aberta por cima
    if (a === "go") {
      // 0.32.551 (dono, 29/11: "Comparar e deixar igual ainda não funciona; o Deixar tudo igual de baixo deixa aplicar"): vai a
      // Carteiras → Comparar e já abre a confirmação de deixar igual (a mesma do "Deixar tudo igual"), em vez de só trocar a tela
      e.preventDefault(); $("cfgDiff").hidden = true; WALT = "ambas"; CFT = "cmp";
      if (location.hash !== "#carteiras") location.hash = "#carteiras";
      walTab("ambas"); cfgTab("cmp");
      if (CXA.r && !CXA.r.error && (CXA.r.dif || []).length) cxaApply(CXA.r.dif, "Deixar tudo igual à de " + CXA.r.nome);
      else loadCmpAll(true);
      return;
    }
    if (a === "mudou") { e.preventDefault(); cmpMudouModal(); return; }
    if (a === "difok") {                  // 0.32.560: descartar a faixa "está diferente" (volta se a diferença mudar)
      const r = CXA.r; $("cmpBar").hidden = true; CXA.mark = false; cmpMark();
      if (r && !r.error && await cmpVisto("geral", { user: r.user_id, keys: r.sent || [], dif_ok: true })) {
        r.dif_ok = true; r.aviso = false;
        toast("Descartado. Só volta quando " + r.nome + " mudar a configuração. Para ver, use Carteiras → Comparar.");
      }
      return;
    }
    if (a === "ok") {                     // 0.32.481: descartar fica na conta (servidor); só volta quando a outra pessoa mudar
      const r = CXA.r; $("cmpBar").hidden = true; CXA.mark = false; cmpMark();
      if (r && !r.error && await cmpVisto("geral", { user: r.user_id, keys: r.sent || [] })) { r.aviso = false; toast("Descartado. Só volta a avisar quando " + r.nome + " mudar a configuração de novo."); }
      return;
    }
    if (a === "undo") {
      let u = null; try { u = JSON.parse(localStorage.getItem("pf_cxundo") || "null"); } catch (er) { u = null; }
      if (!u || !u.vals) return;
      const L = cfgItems(), rows = Object.keys(u.vals).map((k) => L.find((x) => x.k === k) || { k, label: cfgLabel(k), vt: "Outras", ct: "", unit: "" });
      cxaModal({ tipo: "undo", titulo: "Voltar como estava", de: u.de, t: u.t, n: u.n, rows, vals: u.vals }); return;
    }
    if (a === "apply") { cxaDo(); return; }
    if (a === "hist") { e.preventDefault(); WALT = "hist"; walTab("hist"); if (typeof loadCfgHist === "function") loadCfgHist(); return; }
    if (a === "cancel") { CXA.pend = null; $("cfgDiff").hidden = true; return; }
    e.preventDefault();
    if (!CXA.r || !CXA.r.dif) return;
    if (a === "all") cxaApply(CXA.r.dif, "Deixar tudo igual à de " + CXA.r.nome);
    if (a === "grp") { const g = cxaGroups(CXA.r.dif), n = Object.keys(g)[+t.dataset.i]; if (n) cxaApply(g[n], "Deixar igual à de " + CXA.r.nome + ": " + n); }
  });
  const cmpItem = (r, k) => (r.L || []).find((y) => y.k === k) || ((typeof cfgItems === "function" ? cfgItems() : []).find((y) => y.k === k)) || { k, label: cfgLabel(k), vt: "Outras opções", ct: "", v: "" };
  const cmpWho = (it) => esc(it.vt || "Outras opções") + (it.ct && it.ct !== it.vt ? " › " + esc(it.ct) : "");
  // linhas do aviso: cada tela › quadro com o que mudou (de → para)
  function cmpWhere(r) {
    const M = (r.mudou || []).filter((m) => !String(m.k).startsWith("_real:")), R = (r.mudou || []).filter((m) => String(m.k).startsWith("_real:"));
    const g = {}; M.forEach((m) => { const it = cmpItem(r, m.k), n = cmpWho(it); (g[n] = g[n] || []).push([it, m]); });
    const val = (k, v) => esc(cfgVal(k, v));
    const lines = Object.entries(g).slice(0, 4).map(([n, L]) => '<span class="cmpw"><b>' + n + "</b>: " + L.slice(0, 3).map(([it, m]) => esc(it.label) + " " + val(m.k, m.de) + " → <b>" + val(m.k, m.para) + "</b>").join(" · ") + (L.length > 3 ? " · e mais " + (L.length - 3) : "") + "</span>");
    if (R.length) lines.push('<span class="cmpw"><b>Chaves REAL</b>: ' + R.slice(0, 3).map((m) => esc(cfgLabel(m.k.slice(6))) + " " + (m.para ? "ligada" : "desligada")).join(" · ") + "</span>");
    const resto = Object.keys(g).length - 4;
    return lines.length ? '<span class="cmpws">' + lines.join("") + (resto > 0 ? '<span class="cmpw muted">e mais ' + resto + " tela(s)</span>" : "") + "</span>" : "";
  }
  // janela "Ver o que mudou": por tela › quadro, o que a outra pessoa mudou, o valor dela agora e o seu, com o botão de ir à tela
  function cmpMudouModal() {
    const r = CXA.r; if (!r || r.error) return;
    const V = r.valores || {}, keys = [...new Set([...(r.mudou || []).filter((m) => m.de != null).map((m) => m.k).filter((k) => !String(k).startsWith("_real:")), ...(r.dif || []).map((x) => x.k)])];
    const mud = Object.fromEntries((r.mudou || []).map((m) => [m.k, m]));
    const g = {}; keys.forEach((k) => { const it = cmpItem(r, k), n = cmpWho(it); (g[n] = g[n] || { it, L: [] }).L.push(k); });
    const val = (k, v) => esc(cfgVal(k, v));
    const html = Object.entries(g).map(([n, G]) => '<div class="cmpmg"><div class="cmpmh"><b>' + n + '</b><span class="sp"></span>' +
      (G.it.v ? '<button type="button" class="btn sm" data-cxgo="' + esc(G.it.v) + '" data-k="' + esc(G.L.find((k) => !abcSame(cfgNow(k), V[k])) || G.L[0]) + '">Abrir a tela →</button>' : "") + "</div>" +
      '<div class="tbl-wrap"><table class="daytbl nocard"><thead><tr><th>Opção</th><th>Antes (' + esc(r.nome) + ")</th><th>Agora (" + esc(r.nome) + ")</th><th>Sua</th><th></th></tr></thead><tbody>" +
      G.L.map((k) => { const m = mud[k], dif = !abcSame(cfgNow(k), V[k]);
        return "<tr" + (dif ? ' class="cmpdifrow"' : "") + "><td>" + esc(cmpItem(r, k).label) + "</td><td>" + (m ? val(k, m.de) : '<span class="muted">–</span>') + "</td><td><b>" + val(k, V[k]) + "</b></td><td>" + val(k, cfgNow(k)) + "</td><td>" +
          (dif ? '<span class="tag pause">diferente</span>' : '<span class="tag win">igual</span>') + "</td></tr>"; }).join("") + "</tbody></table></div></div>").join("");
    $("cfgDiffT").textContent = "O que " + r.nome + " mudou";
    $("cfgDiffS").textContent = (r.visto_t ? "desde que você olhou (" + dt(r.visto_t * 1000) + ") · " : "") + (r.dif || []).length + " opção(ões) diferente(s) da sua agora · em laranja nas telas";
    $("cfgDiffB").innerHTML = (html || '<p class="muted">Nada para mostrar.</p>') +
      '<p class="cxm-act"><a class="btn primary" href="#carteiras" data-cxa="go">Comparar e deixar igual</a> <button class="btn" data-bmc="cancel">Fechar</button></p>';
    $("cfgDiff").hidden = false; $("cfgDiffX").focus();
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-cxgo]"); if (!b) return;
    e.preventDefault(); $("cfgDiff").hidden = true; CXA.mark = true;
    const v = b.dataset.cxgo, k = b.dataset.k, ja = location.hash === "#" + v;
    if (!ja) location.hash = "#" + v;
    setTimeout(() => cmpReveal(v, k), ja ? 50 : 700);
  });
  // 0.32.543 (dono, 29/11: "Abrir a tela não abre e não mostra o campo"): o campo podia estar numa aba (BOOST, Carteiras,
  // Top traders) ou num bloco fechado; agora a aba certa é escolhida, o que estiver fechado abre e o campo fica marcado e pisca
  function cmpReveal(v, k) {
    const sec = document.querySelector('section.view[data-view="' + v + '"]'); if (!sec) return;
    const sel = '[data-cfg="' + k + '"]:not([data-clone]),[data-toggle="' + k + '"]:not([data-clone]),[data-hcfg="' + k + '"]';
    let el = [...sec.querySelectorAll(sel)].find((x) => !x.closest(".bmreal")) || sec.querySelector(sel); if (!el) return;
    for (let a = el.parentElement; a && a !== sec; a = a.parentElement) {
      if (a.dataset.bmt && !a.matches("button") && typeof bmTab === "function") bmTab(a.dataset.bmt);
      if (a.dataset.ct && a.classList.contains("card") && typeof cfgTab === "function") cfgTab(a.dataset.ct);
      if (a.dataset.wp && typeof walTab === "function") walTab(a.dataset.wp);
      if (a.dataset.trt && a.classList.contains("card") && typeof trTab === "function") trTab(a.dataset.trt);
      if (a.tagName === "DETAILS") a.open = true;
      if (a.classList.contains("fechado")) a.classList.remove("fechado");
      if (a.classList.contains("bmreal") && typeof bmRealShow === "function") bmRealShow("real");
    }
    cmpMark();
    const row = el.closest(".bmrow,.field,.jtsw,.qrow") || el.parentElement;
    if (row && !row.classList.contains("cmpdiff")) {      // igual à da outra pessoa: mostra mesmo assim qual é o campo
      row.classList.add("cmpshow"); setTimeout(() => row.classList.remove("cmpshow"), 6000);
    }
    (row || el).scrollIntoView({ block: "center", behavior: "smooth" });
    (row || el).classList.add("cmpflash"); setTimeout(() => (row || el).classList.remove("cmpflash"), 2600);
  }
  // opções diferentes da outra pessoa marcadas em laranja na tela, com "<nome>: valor · você: valor"
  function cmpDifSig(r) {
    const V = (r && r.valores) || {};
    return (r && r.user_id || "") + "|" + ((r && r.dif) || []).map((x) => x.k + "=" + JSON.stringify(V[x.k]) + "/" + JSON.stringify(cfgNow(x.k))).sort().join(",");
  }
  function cmpMark() {
    const r = CXA.r, on = !!(CXA.mark && r && !r.error && r.dif && r.dif.length);
    const want = new Map(on ? r.dif.map((x) => [x.k, x]) : []);
    document.querySelectorAll(".cmpdiff").forEach((row) => { if (!want.has(row.dataset.cmpk)) { row.classList.remove("cmpdiff"); delete row.dataset.cmpk; const t = row.querySelector(":scope .cmpdiffb"); if (t) t.remove(); } });
    if (!on) return;
    const V = r.valores || {};
    want.forEach((x, k) => {
      document.querySelectorAll('[data-cfg="' + k + '"]:not([data-clone]),[data-toggle="' + k + '"]:not([data-clone]),[data-hcfg="' + k + '"]').forEach((el) => {
        const row = el.closest(".bmrow,.field,.jtsw,.qrow") || el.parentElement; if (!row) return;
        row.classList.add("cmpdiff"); row.dataset.cmpk = k;
        let t = row.querySelector(":scope .cmpdiffb");
        const txt = "≠ " + r.nome + ": " + cfgVal(k, V[k]) + " · você: " + cfgVal(k, cfgNow(k));
        if (!t) { t = document.createElement("small"); t.className = "cmpdiffb"; row.appendChild(t); }
        // 0.32.549 (dono, 29/11: "coloca botão aplicar a opção do Bruxo; não existe e não consigo fazer nada"): no próprio campo
        // marcado, um botão que usa o valor da outra pessoa só nesta opção (abre a confirmação, que guarda no Histórico de config)
        if (t.dataset.txt !== txt) {
          t.dataset.txt = txt;
          t.innerHTML = "<span>" + esc(txt) + '</span> <button type="button" class="btn sm primary" data-cxone="' + esc(k) + '">Usar o de ' + esc(r.nome) + " (" + esc(cfgVal(k, V[k])) + ")</button>";
        }
      });
    });
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-cxone]"); if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const r = CXA.r, x = r && (r.dif || []).find((y) => y.k === b.dataset.cxone); if (!x) return;
    cxaApply([x], "Usar o de " + r.nome + ": " + (x.label || cfgLabel(x.k)));
  });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-fxtaxa]"); if (!b) return;
    e.preventDefault();
    if ($("fxM")) $("fxM").hidden = true; if ($("jtM")) $("jtM").hidden = true;
    const ja = location.hash === "#carteiras"; if (!ja) location.hash = "#carteiras";
    setTimeout(() => cmpReveal("carteiras", "pump_priority_sol"), ja ? 50 : 700);
  });
  async function checkCmpBar(force) {
    const bar = $("cmpBar"); if (!bar) return;
    if (!ME || ME.view_by) { bar.hidden = true; return; }      // 0.32.565: todo usuário vê a faixa (comparando com um admin)
    try {
      if (force || !CXA.r || Date.now() - CXA.t > 240000) { const users = await cxaUsers(); await cxaFetch(CXA.peer || cxaPick(users)); }
    } catch (e) { return; }
    // 0.32.481 (pedido do dono): este aviso só aparece quando a configuração da OUTRA pessoa mudou desde a última vez que você
    // olhou/descartou (fica guardado na sua conta). Diferenças que você já conhece não aparecem a cada login: para ver, use
    // Carteiras → Comparar.
    const r = CXA.r;
    if (!r || r.error) { bar.hidden = true; return; }
    // 0.32.553 (dono, 29/11: "tem que mostrar em qualquer aba, no topo, que está diferente; para sempre aparecer, assim sempre vou
    // saber"): enquanto a sua configuração estiver diferente da outra pessoa, fica uma faixa no topo de todas as telas, mesmo
    // depois de descartar o aviso da mudança; some sozinha quando ficar igual
    if (!r.aviso) {
      const n = (r.dif || []).length;
      if (!n) { bar.hidden = true; return; }
      // 0.32.560 (pedido do dono, 29/11: "colocar um botão descartar"): descartada, a faixa e as marcas laranja somem até a
      // diferença mudar (outra opção ficar diferente ou algum valor mudar); fica guardado neste navegador
      // 0.32.565 (dono, 29/11: "descartei e continua aparecendo"): o descarte fica na CONTA (servidor) e só volta quando a
      // configuração da outra pessoa mudar — mudar a sua não traz a faixa de volta
      if (r.dif_ok) { bar.hidden = true; CXA.mark = false; cmpMark(); return; }
      CXA.mark = true;
      const g = cxaGroups(r.dif), nomes = Object.keys(g), onde = nomes.slice(0, 3).map((x) => "<b>" + esc(x) + "</b> (" + g[x].length + ")").join(" · ") + (nomes.length > 3 ? " · e mais " + (nomes.length - 3) : "");
      bar.innerHTML = '<div class="cmpbar cmpbar-dif" role="status"><span>⚠ Sua configuração está <b>diferente da de ' + esc(r.nome) + "</b> em " + n + " opç" + (n > 1 ? "ões" : "ão") +
        '<small class="muted">' + onde + " · marcadas em laranja nas telas</small></span>" +
        '<button class="btn sm primary" data-cxa="mudou">Ver o que está diferente</button><a class="btn sm" href="#carteiras" data-cxa="go">Comparar e deixar igual</a>' +
        '<button class="btn sm ghost" data-cxa="difok" title="Esconde esta faixa e as marcas laranja até a diferença mudar. Não muda nada na sua configuração.">Descartar</button></div>';
      bar.hidden = false; cmpMark();
      if ($("cxaR") && VIEW === "carteiras") cxaDraw();
      return;
    }
    const lab = (k) => { const x = (r.L || []).find((y) => y.k === k); return x ? x.label : cfgLabel(k); };
    // 0.32.539 (pedido do dono, 29/11: "dizer a tela e o menu de cada mudança, botão de ver o que mudou e, na tela, o que está
    // diferente em laranja"): as mudanças vêm agrupadas por tela › quadro; "Ver o que mudou" abre a janela com tudo; as opções
    // diferentes ficam marcadas em laranja nas telas até você descartar
    CXA.mark = true;
    bar.innerHTML = '<div class="cmpbar notif" role="status"><span>🔔 <b>' + esc(r.nome) + "</b> alterou a configuração dela" +
      (r.visto_t ? ' <small class="muted">desde que você olhou (' + dt(r.visto_t * 1000) + ")</small>" : "") + cmpWhere(r) +
      '<small class="muted">Agora: ' + (r.dif.length ? r.dif.length + " opç" + (r.dif.length > 1 ? "ões diferentes" : "ão diferente") + " da sua (marcadas em laranja nas telas)" : "igual à sua") + "</small></span>" +
      '<button class="btn sm primary" data-cxa="mudou">Ver o que mudou</button><a class="btn sm" href="#carteiras" data-cxa="go">Comparar tudo</a><button class="btn sm ghost" data-cxa="ok" title="Some até a outra pessoa mudar de novo. Não muda nada na sua configuração.">Descartar</button></div>';
    bar.hidden = false;
    if ($("cxaR") && VIEW === "carteiras") cxaDraw();
  }
  // 0.32.123 (pedido do dono): resultado por aba. Vem do servidor porque o painel só recebe os últimos 300 trades
  let OV_ABAS = [];
  const ABA_INFO = { "BOOST da migração": "Entra no começo dos ~5 min depois que o token migra para a PumpSwap e sai antes do fim.", "Explorar": "Compra sozinha tokens quase graduando que passam nos filtros do Explorar.", "Explorar · barrados": "Tokens que o Explorar barrou e continuaram subindo.",
    "Base da pump.fun": "Compra sozinha tokens novos da Base com Boost ou chance alta.", "Maiores traders": "Compra quando os maiores traders entram no mesmo token.", "Maiores traders (80%+)": "Copia as carteiras sugeridas com 80% ou mais de acerto.",
    "Calls quentes": "Compra a partir das calls com nota alta.", "Aba do Bruxo": "Entra quando um top trader compra um token novo.", "Lançamento sem trader": "Tokens novos com ritmo forte, sem trader por trás.",
    "Jev Trade": "Observa os detentores do token e entra pela regra do Bruxo.", "Top traders": "Copia os traders do ranking e da sua lista.", "Copiar igual": "Copia as carteiras escolhidas, sem filtros.",
    "Carteiras em estudo": "Copia as carteiras em estudo liberadas.", "Estudo · deram lucro": "Copia as carteiras do estudo que deram lucro (REAL só com a chave dela ligada).", "Botão Comprar": "Compras feitas por você no botão.", "Copiar trades de usuário": "Repete as operações de outra conta." };
  const ovPer = (h) => (h === 1 ? "Última hora" : "Últimas " + h + " h");
  // 0.32.125 (pedido do dono): a conta na ordem de quem lê: investi 1, ganhei 0,20, perdi 0,10, fiquei com 1,10
  const OV_CONTA = ["Investido", "Ganhou", "Perdeu", "Resultado total", "%"];
  const ovTotal = (x) => (x.investido_sol || 0) + (x.saldo_sol || 0);
  const ovConta = (x) => (x.investido_sol ? [s4(x.investido_sol) + " SOL", sg(x.ganhos_sol, ""), sg(x.perdas_sol, ""), "<b>" + s4(ovTotal(x)) + " SOL</b>", pc(x.saldo_sol / x.investido_sol * 100)] : ["–", "–", "–", "–", "–"]);
  async function loadOvAbas(rm) {
    const r = await BB.api("/api/pump/result-tabs?real=" + (rm ? 1 : 0), { quiet: true }); if (!$("ovA")) return;
    OV_ABAS = r.abas || [];
    table("ovA", ["Aba", "%", "Investido", "Ganhou", "Perdeu", "Resultado total", "Últimas 24 h", "Trades", "Acerto"], OV_ABAS.map((a, i) => { const d = a.periodos.find((p) => p.horas === 24) || {}, c = ovConta(a);
      return ['<button class="linkbtn" data-ovaba="' + i + '">' + esc(a.aba) + "</button>", c[4], c[0], c[1], c[2], c[3], d.trades ? pc(d.pct) + "<small>" + d.trades + " trades</small>" : "–", a.trades + "<small>" + a.ganhos + " ganhos · " + a.perdas + " perdas</small>", a.acerto + "%"]; }),
      r.error ? "Não consegui carregar agora." : "Nenhum trade fechado ainda.");
  }
  // 0.32.126 (pedido do dono): cada motivo de saída vira uma aba, com as moedas e os horários
  function ovMot(i, j) {
    const a = OV_ABAS[i], M = (a && a.motivos) || [], m = M[j]; if (!a || !$("ovAMt")) return;
    $("ovAMt").innerHTML = ['<button class="btn sm chip' + (m ? "" : " on") + '" data-ovmot="' + i + ':-1">Todos · ' + a.trades + "</button>"].concat(M.map((x, k) =>
      '<button class="btn sm chip' + (k === j ? " on" : "") + '" data-ovmot="' + i + ":" + k + '">' + esc(x.nome) + " · " + x.n + ' <span class="' + (x.sol >= 0 ? "up" : "down") + '">' + sg(x.sol, "") + "</span></button>")).join("");
    if (!m) {
      $("ovAMs").textContent = "Clique em um motivo para ver as moedas e os horários.";
      table("ovAM", ["Motivo", "Trades", "Acerto", "Média", "Saldo"], M.map((x, k) => ['<button class="linkbtn shv" data-ovmot="' + i + ":" + k + '">' + esc(x.nome) + "</button>", String(x.n), x.acerto + "%", pc(x.media_pct), sg(x.sol, "")]), "Sem dados.");
      return;
    }
    const L = m.itens || [];
    $("ovAMs").textContent = m.n + " trades · " + m.acerto + "% de acerto · média por trade " + f(m.media_pct, 1) + "%" + (L.length < m.n ? " · mostrando os " + L.length + " mais recentes" : "");
    table("ovAM", ["Saiu", "Token", "Entrou", "Tempo", "Investido", "Resultado", "%", "Pico"], L.map((t) => [dt(t.closed_at), pfM(t.mint, t.symbol), dt(t.opened_at), t.hold_s == null ? "–" : hms(t.hold_s), s4(t.sol_in) + " SOL", sg(t.pnl_sol, ""), pc(t.pnl_pct), t.best_pct == null ? "–" : pc(t.best_pct)]), "Sem trades.");
  }
  function openOvAba(i) {
    const a = OV_ABAS[i]; if (!a) return;
    const rm = realMode(), T = (D.trades || []).filter((t) => !!t.real === rm && t.aba === a.aba), P = (D.positions || []).filter((p) => !!p.real === rm && p.aba === a.aba);
    const d = a.periodos.find((p) => p.horas === 24) || {};
    const txt = "Você colocou " + s4(a.investido_sol) + " SOL em " + a.trades + " trades, ganhou " + s4(a.ganhos_sol) + ", perdeu " + s4(Math.abs(a.perdas_sol)) + " e ficou com " + s4(ovTotal(a)) + " SOL." + (d.trades ? " Nas últimas 24 h foram " + d.trades + " trades." : " Nenhum trade fechou nas últimas 24 h.") + (P.length ? " " + (P.length === 1 ? "Há 1 posição aberta, que ainda não entra" : "Há " + P.length + " posições abertas, que ainda não entram") + " na conta." : "");
    ovShow(a.aba, "carteira " + (rm ? "REAL" : "FICTÍCIA"), '<p class="small"><a href="#" data-kpi-back="ov_resultado">‹ Voltar ao Resultado</a></p><p class="muted small" style="margin:0 0 10px">' + esc(ABA_INFO[a.aba] || "") + " " + esc(txt) + '</p><div class="kpis" id="ovK"></div><h3 class="small">Por período</h3><div class="tbl-wrap"><table id="ovAP" class="daytbl"></table></div><h3 class="small" data-novo-ate="2026-11-15">Por que saiu</h3><div class="posabas" id="ovAMt"></div><p class="muted small" id="ovAMs" style="margin:6px 0"></p><div class="tbl-wrap"><table id="ovAM" class="daytbl"></table></div><h3 class="small">Últimos trades</h3><div class="tbl-wrap"><table id="ovT" class="daytbl"></table></div>' + (T.length ? "" : '<p class="muted small">Esta aba não tem trades entre os últimos 300 da carteira.</p>'));
    kpis("ovK", [["Investido", s4(a.investido_sol) + " SOL", "soma de cada trade", "wallet"], ["Ganhou", sg(a.ganhos_sol, ""), a.ganhos + " trades · " + a.acerto + "% de acerto", "hit"], ["Perdeu", sg(a.perdas_sol, ""), a.perdas + " trades", "mon"], ["Resultado total", s4(ovTotal(a)) + " SOL", pc(a.pct) + " sobre o investido", "pnl"]]);
    table("ovAP", ["Período", ...OV_CONTA, "Trades"], a.periodos.map((p) => [ovPer(p.horas), ...ovConta(p), p.trades + "<small>" + p.ganhos + " ganhos · " + p.perdas + " perdas</small>"]), "");
    marcarNovos(); ovMot(i, -1);
    ovTrades("ovT", T.slice(0, 20));
  }
  function openOvH(k) {
    const km = k.match(/^ov(\d+)_(.*)$/) || [], hh = +km[1], tp = km[2] || "";   // 0.32.145: 1 h também
    const rm = realMode(), Wt = (rm ? D.real_wallet : D.wallet) || {}, p = (Wt.periodos || []).find((x) => x.horas === hh) || {}, nome = "carteira " + (rm ? "REAL" : "FICTÍCIA") + " · últimas " + hh + " h";
    const lim = Date.now() - hh * 3600000, T = (D.trades || []).filter((t) => !!t.real === rm && new Date(t.closed_at).getTime() >= lim);
    const tb = (id) => '<div class="tbl-wrap"><table id="' + id + '" class="daytbl"></table></div>';
    const nota = T.length < (p.trades || 0) ? '<p class="muted small">A lista mostra os últimos ' + T.length + " de " + p.trades + " trades de " + hh + " h. Os totais contam todos.</p>" : "";
    const conta = [["Investido", s4(p.investido_sol || 0) + " SOL", "soma de cada trade", "wallet"], ["Ganhou", sg(p.ganhos_sol || 0, ""), (p.ganhos || 0) + " trades", "hit"], ["Perdeu", sg(p.perdas_sol || 0, ""), (p.perdas || 0) + " trades", "mon"],
      ["Resultado total", s4((p.investido_sol || 0) + (p.saldo_sol || 0)) + " SOL", p.investido_sol ? pc(p.saldo_sol / p.investido_sol * 100) + " sobre o investido" : "sem trades", "pnl"]];
    const G = {}; T.forEach((t) => { const a = t.aba || "Outros", g = (G[a] = G[a] || { n: 0, w: 0, sol: 0, inv: 0 }); g.n++; g.w += t.pnl_sol > 0 ? 1 : 0; g.sol += t.pnl_sol || 0; g.inv += t.sol_in || 0; });
    const abas = () => table("ovA", ["Aba", "%", "Investido", "Resultado", "Trades", "Acerto"], Object.entries(G).sort((a, b) => b[1].sol - a[1].sol).map(([a, g]) => [esc(a), g.inv ? pc(g.sol / g.inv * 100) : "–", s4(g.inv) + " SOL", sg(g.sol, ""), String(g.n), f(g.w / g.n * 100, 0) + "%"]), "Nenhum trade fechado nas últimas " + hh + " h.");
    if (tp === "resultado") {
      ovShow("Resultado " + hh + " h", nome, '<div class="kpis" id="ovK"></div><h3 class="small">Por aba</h3>' + tb("ovA") + '<h3 class="small">Últimos trades</h3>' + nota + tb("ovT"));
      kpis("ovK", conta); abas(); ovTrades("ovT", T.slice(0, 30));
    } else if (tp === "trades") {
      ovShow("Trades fechados " + hh + " h", (p.trades || 0) + " na " + nome, nota + tb("ovT"));
      ovTrades("ovT", T);
    } else if (tp === "acerto") {
      const best = T.reduce((a, b) => (!a || b.pnl_sol > a.pnl_sol ? b : a), null), worst = T.reduce((a, b) => (!a || b.pnl_sol < a.pnl_sol ? b : a), null);
      ovShow("Taxa de acerto " + hh + " h", nome, '<div class="kpis" id="ovK"></div><h3 class="small">Por aba</h3>' + nota + tb("ovA"));
      kpis("ovK", [["Acerto", p.trades ? f(p.ganhos / p.trades * 100, 0) + "%" : "–", (p.ganhos || 0) + " ganhos · " + (p.perdas || 0) + " perdas", "hit"], conta[1], conta[2], ["Melhor trade", best ? sg(best.pnl_sol, "") : "–", best ? esc(best.symbol || "") : "", "tr"], ["Pior trade", worst ? sg(worst.pnl_sol, "") : "–", worst ? esc(worst.symbol || "") : "", "tr"]]);
      abas();
    } else if (tp === "traders") {
      const by = {}; T.filter((t) => t.wallet && t.wallet !== "manual").forEach((t) => { const b = (by[t.wallet] = by[t.wallet] || { t, n: 0, w: 0, sol: 0 }); b.n++; b.w += t.pnl_sol > 0 ? 1 : 0; b.sol += t.pnl_sol || 0; });
      ovShow("Traders copiados " + hh + " h", (p.traders || 0) + " com trades fechados · " + nome, '<p class="small"><a href="#traders" data-jtclose="1">Abrir a tela de Top traders</a></p>' + nota + tb("ovT"));
      table("ovT", ["Trader", "Trades", "Acerto", "Resultado"], Object.values(by).sort((a, b) => b.sol - a.sol).map((b) => [pfW(b.t.wallet, b.t), String(b.n), f(b.w / b.n * 100, 0) + "%", sg(b.sol, "")]), "Nenhum trader copiado fechou trade nas últimas " + hh + " h.");
    }
  }
  // 0.32.146 (pedido do dono): linhas de período escondíveis, efeito sanfona; KPH = horas escondidas
  let KPH = [];
  try { KPH = JSON.parse(localStorage.getItem("pf_kph") || "[]") || []; } catch (e) { KPH = []; }
  function kphApply() {
    [24, 12, 6, 1].forEach((h) => { const el = $("kpis" + h); if (el) el.classList.toggle("kphide", KPH.includes(h)); });
    document.querySelectorAll("#kpHSeg button").forEach((b) => b.classList.toggle("on", !KPH.includes(+b.dataset.kph)));
    const a = $("kpHAll"); if (a) a.textContent = KPH.length === 4 ? "Mostrar tudo" : "Esconder tudo";
  }
  function openOv(k) {
    if (/^ov(1|6|12|24)_/.test(k)) { openOvH(k); return; }
    if (/^wk_/.test(k)) { openWk(k.slice(3)); return; }
    if (k === "ov_monitor") { openSys(); return; }
    if (k === "ov_real") { openRealPlaces(); return; }
    const rm = realMode(), Wt = (rm ? D.real_wallet : D.wallet) || {}, nome = rm ? "REAL" : "FICTÍCIA";
    const T = (D.trades || []).filter((t) => !!t.real === rm), P = (D.positions || []).filter((p) => !!p.real === rm);
    const tb = (id) => '<div class="tbl-wrap"><table id="' + id + '" class="daytbl"></table></div>';
    if (k === "ov_carteira") {
      const addr = D.real && D.real.address;
      ovShow(rm ? "Carteira real" : "Saldo fictício", "carteira " + nome, '<p class="muted small" style="margin:0 0 10px">' + (rm ? "O saldo em SOL lido da blockchain. Não inclui o valor dos tokens que estão em posições abertas." : "Dinheiro de mentira: o valor inicial, mais o que já ganhou ou perdeu, mais as posições abertas no preço de agora.") + '</p><div class="kpis" id="ovK"></div>' + (rm && addr ? '<p class="small">Endereço: <a href="https://solscan.io/account/' + encodeURIComponent(addr) + '" target="_blank" rel="noopener">' + esc(addr) + "</a></p>" : ""));
      kpis("ovK", [rm ? ["Saldo", W && W.sol != null ? s4(W.sol) + " SOL" : "–", "na blockchain", "wallet"] : ["Valor total", s4(Wt.equity_sol) + " SOL", "início " + s4(Wt.start_sol) + " SOL", "wallet"], ["Em posições abertas", s4(Wt.open_value_sol) + " SOL", (Wt.open || 0) + " posições", "pos"], ["Resultado", sg(Wt.pnl_sol, ""), "fechado " + sg(Wt.realized_sol, ""), "pnl"]]);
    } else if (k === "ov_resultado") {
      ovShow("Resultado", "carteira " + nome, '<p class="muted small" style="margin:0 0 10px">Tudo que já fechou, mais as posições abertas no preço de agora. A coluna 24 h do cartão soma só os trades fechados nas últimas 24 horas.</p><h3 class="small">Por período</h3>' + tb("ovP") + '<p class="muted small">Resultado total = Investido + Ganhou − Perdeu. Investido soma o valor de cada trade, então o mesmo SOL pode contar mais de uma vez. Posições abertas e vendas parciais de posições ainda abertas não entram.' + (rm ? " Na carteira real, o saldo de antes não aparece porque depósitos e saques mudam a conta." : "") + '</p><h3 class="small" data-novo-ate="2026-11-15">Por aba</h3>' + tb("ovA") + '<p class="muted small">A mesma conta, separada por aba. Clique no nome da aba para ver os detalhes.</p><div class="kpis" id="ovK"></div><h3 class="small">Últimos trades</h3>' + tb("ovT"));
      marcarNovos(); loadOvAbas(rm);
      table("ovP", ["Período", ...OV_CONTA, "Trades", "Saldo antes", ""], (Wt.periodos || []).map((p) => [ovPer(p.horas), ...ovConta(p), p.trades + "<small>" + p.ganhos + " ganhos · " + p.perdas + " perdas</small>", rm ? "–" : s4(p.saldo_antes) + " SOL", p.trades ? '<button type="button" class="btn sm" data-rsh="' + p.horas + '">Estudar</button>' : "–"]), "Sem dados.");
      kpis("ovK", [["Lucro total", sg(Wt.pnl_sol, ""), "fechado + posições abertas", "pnl"], ["Já fechado", sg(Wt.realized_sol, ""), (Wt.count || 0) + " trades", "tr"], ["Ganhos somados", sg(Wt.gains_sol, ""), (Wt.wins || 0) + " trades", "hit"], ["Perdas somadas", sg(Wt.losses_sol, ""), (Wt.losses || 0) + " trades", "mon"]]);
      ovTrades("ovT", T.slice(0, 30));
      rsPaint(); rsMarks(rm);
    } else if (k === "ov_pos") {
      ovShow("Posições abertas", P.length + " na carteira " + nome, '<p class="small"><a href="#posicoes" data-jtclose="1">Abrir a tela de Posições</a></p>' + tb("ovT"));
      table("ovT", ["Token", "Aba", "Investido", "Agora", "Aberta há"], P.map((p) => [pfM(p.mint, p.symbol), esc(p.aba || "–"), s4(p.sol_in) + " SOL", p.pnl_now_pct == null ? "–" : pc(p.pnl_now_pct), hms(Date.now() / 1000 - (p.open_t || Date.now() / 1000))]), "Nenhuma posição aberta.");
    } else if (k === "ov_trades") {
      ovShow("Trades fechados", (Wt.count || 0) + " na carteira " + nome + (T.length < (Wt.count || 0) ? " · mostrando os últimos " + T.length : ""), tb("ovT"));
      ovTrades("ovT", T);
    } else if (k === "ov_acerto") {
      const G = {}; T.forEach((t) => { const a = t.aba || "Outros", g = G[a] = G[a] || { n: 0, w: 0, sol: 0 }; g.n++; g.w += t.pnl_sol > 0 ? 1 : 0; g.sol += t.pnl_sol || 0; });
      const best = T.reduce((a, b) => (!a || b.pnl_sol > a.pnl_sol ? b : a), null), worst = T.reduce((a, b) => (!a || b.pnl_sol < a.pnl_sol ? b : a), null);
      ovShow("Taxa de acerto", "carteira " + nome, '<p class="muted small" style="margin:0 0 10px">De cada 100 trades fechados, quantos deram lucro depois das taxas. O número sozinho não basta: compare os ganhos somados com as perdas somadas.' + (T.length < (Wt.count || 0) ? " A tabela usa os últimos " + T.length + " trades." : "") + '</p><div class="kpis" id="ovK"></div><h3 class="small">Por aba</h3>' + tb("ovT"));
      kpis("ovK", [["Acerto", Wt.win_rate == null ? "–" : f(Wt.win_rate * 100, 0) + "%", (Wt.wins || 0) + " ganhos · " + (Wt.losses || 0) + " perdas", "hit"], ["Ganhos × perdas", sg(Wt.gains_sol, ""), "perdas " + sg(Wt.losses_sol, ""), "pnl"],
        ["Melhor trade", best ? sg(best.pnl_sol, "") : "–", best ? esc(best.symbol || "") : "", "tr"], ["Pior trade", worst ? sg(worst.pnl_sol, "") : "–", worst ? esc(worst.symbol || "") : "", "tr"]]);
      table("ovT", ["Aba", "Trades", "Acerto", "Resultado"], Object.entries(G).sort((a, b) => a[1].sol - b[1].sol).map(([a, g]) => [esc(a), String(g.n), f(g.w / g.n * 100, 0) + "%", sg(g.sol, "")]), "Nenhum trade ainda.");
    } else if (k === "ov_traders") {
      const Fo = D.followed || [], Pa = D.paused || [];
      ovShow("Traders copiados", Fo.length + " copiados · " + Pa.length + " pausados", '<p class="small"><a href="#traders" data-jtclose="1">Abrir a tela de Top traders</a></p>' + tb("ovT") + (Pa.length ? '<h3 class="small">Pausados</h3>' + tb("ovU") : ""));
      table("ovT", ["Trader", "Origem"], Fo.map((x) => [pfW(x.wallet, x), x.manual ? "lista manual" : "ranking"]), "Nenhum trader copiado.");
      if (Pa.length) table("ovU", ["Trader", "Motivo"], Pa.map((x) => [pfW(x.wallet, x), '<span class="wrapcell">' + esc(x.reason || "–") + "</span>"]), "");
    }
  }
  // 0.32.114 (pedido do dono): estudar o período e guardar para a Base geral. Na visualização de outra conta só mostra, não grava.
  let RS_MK = {};
  function rsPaint() {
    document.querySelectorAll("[data-rsh]").forEach((b) => { const em = RS_MK[b.dataset.rsh]; if (!em) return;
      b.classList.add("rsdone"); b.innerHTML = "✓ Estudado<small>" + esc(dt(em)) + "</small>"; b.title = "Enviado para a Base geral. Clique para estudar de novo."; });
  }
  async function rsMarks(rm) { const r = await BB.api("/api/pump/result-study/marcas?real=" + (rm ? 1 : 0), { quiet: true }); if (!r.error) { RS_MK = r; rsPaint(); } }
  function renderRs(E, guard) {
    const tb = (id) => '<div class="tbl-wrap"><table id="' + id + '" class="daytbl"></table></div>';
    $("jtMB").innerHTML = (guard ? '<p class="small"><a href="#" data-kpi-back="ov_resultado">‹ Voltar ao Resultado</a></p>' : "") + '<div class="kpis" id="rsK"></div><h3 class="small">O que este período ensina</h3><ul class="small" id="rsL"></ul>' +
      '<h3 class="small">Por aba</h3>' + tb("rsA") + '<h3 class="small">Por motivo de saída</h3>' + tb("rsM") + '<h3 class="small">Por tempo de posição</h3>' + tb("rsT") + '<h3 class="small">Maiores ganhos</h3>' + tb("rsG") + '<h3 class="small">Maiores perdas</h3>' + tb("rsP") + (guard ? '<h3 class="small">Estudos guardados</h3>' + tb("rsH") : "") + '<p class="muted small">Só mede: não muda filtro, compra ou venda. A Base geral soma os dias fechados, que o robô grava sozinho, para não contar o mesmo trade duas vezes.</p>';
    kpis("rsK", [["Saldo do período", sg(E.saldo_sol, ""), (E.trades || 0) + " trades", "pnl"], ["Retorno sobre o investido", E.retorno_pct == null ? "–" : pc(E.retorno_pct), s4(E.investido_sol) + " SOL investidos", "tr"],
      ["Acerto", (E.acerto || 0) + "%", E.acerto_empate == null ? "" : "para empatar: " + E.acerto_empate + "%", "hit"], ["Ganhos × perdas", sg(E.ganhos_sol, ""), "perdas " + sg(E.perdas_sol, ""), "mon"]]);
    $("rsL").innerHTML = (E.licoes || []).map((x) => "<li>" + esc(x) + "</li>").join("") || "<li>Sem lições neste período.</li>";
    const g = (id, a, L) => table(id, [a, "Trades", "Acerto", "Média", "Resultado"], (L || []).map((x) => [esc(x.nome), String(x.n), x.acerto + "%", pc(x.media_pct), sg(x.sol, "")]), "Sem dados.");
    g("rsA", "Aba", E.por_aba); g("rsM", "Motivo", E.por_motivo); g("rsT", "Tempo", E.por_tempo);
    const it = (id, L) => table(id, ["Token", "Aba", "Resultado", "%", "Motivo"], (L || []).map((x) => [pfM(x.mint || "", x.symbol), esc(x.aba || "–"), sg(x.sol, ""), pc(x.pct), '<span class="wrapcell">' + esc(x.motivo || "–") + "</span>"]), "Nenhum.");
    it("rsG", E.melhores); it("rsP", E.piores);
    if (guard) table("rsH", ["Guardado", "Tipo", "Trades", "Acerto", "Saldo"], guard.map((x) => [dt(x.em), x.origem === "dia" ? "dia " + esc(x.dia || "") : (x.horas || "?") + " h", String(x.trades || 0), (x.acerto || 0) + "%", sg(x.saldo_sol, "")]), "O primeiro estudo será guardado agora.");
  }
  async function openRs(h) {
    const rm = realMode(), nome = rm ? "REAL" : "FICTÍCIA", view = document.body.classList.contains("viewas");
    ovShow("Estudo: " + (h === 1 ? "última hora" : "últimas " + h + " h"), "carregando…", "");
    const s = view ? null : await BB.api("/api/pump/result-study", { body: { horas: h, real: rm }, quiet: true });   // primeiro guarda, para só dizer "enviado" se gravou
    const r = await BB.api("/api/pump/result-study?horas=" + h + "&real=" + (rm ? 1 : 0)); if (r.error) { $("jtMS").textContent = r.error; return; }
    renderRs(r.estudo || {}, r.guardados || []);
    $("jtMS").innerHTML = "carteira " + nome + (view ? " · visualização: não guarda" : s && s.ok ? ' · <span class="tag win">✓ Estudado e enviado para a Base geral</span>' : ' · <span class="tag loss">não guardou: ' + esc((s && s.error) || "erro") + "</span>");
    if (s && s.ok) RS_MK[h] = new Date().toISOString();
  }
  async function openRsItem(id) {
    ovShow("Estudo guardado", "carregando…", "");
    const E = await BB.api("/api/pump/result-study/item?id=" + encodeURIComponent(id)); if (E.error) { $("jtMS").textContent = E.error; return; }
    renderRs(E, null); $("jtMS").textContent = (E.real ? "carteira REAL" : "carteira FICTÍCIA") + " · " + (E.horas === 1 ? "última hora" : "últimas " + E.horas + " h") + " · " + dt(E.fim);
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-rsh]"); if (b) { openRs(+b.dataset.rsh); return; }
    const v = e.target.closest("[data-rsv]"); if (v) { openRsItem(v.dataset.rsv); return; }
    const oa = e.target.closest("[data-ovaba]"); if (oa) { openOvAba(+oa.dataset.ovaba); return; }
    const om = e.target.closest("[data-ovmot]"); if (om) { const [ai, mi] = om.dataset.ovmot.split(":").map(Number); ovMot(ai, mi); return; }
    const ht = e.target.closest("[data-htrade]"); if (ht && !e.target.closest("a,button")) { const x = HIST_L[+ht.dataset.htrade]; if (x) openTradeDet(x); return; }
    const k = e.target.closest("[data-kpi-back]"); if (k) { e.preventDefault(); openOv(k.dataset.kpiBack); }
  });
  // 0.32.117: cérebro em sombra; o veredito vem da faixa de confiança por dia, nunca só do total em SOL
  async function loadBrainShadow() {
    const r = await BB.api("/api/pump/base-geral/sombra", { quiet: true }); if (r.error || !$("bgSh")) return;
    $("bgShSub").textContent = "carteira FICTÍCIA · todas as contas · " + (r.fechadas || 0) + " trades fechados · faixa com " + r.min_n + "+ fechadas, acerto abaixo de " + r.max_acerto + "% e média abaixo de " + r.max_media + "%";
    const L = r.abas || [];
    const cell = (x) => x.n ? x.n + " trades · " + x.ganhos + " ganhos" : "nenhum";
    const sol = (v) => '<span class="' + (v > 0 ? "up" : v < 0 ? "down" : "") + '">' + s4(v) + " SOL</span>";
    const vd = (x) => '<span class="shv">' + esc(x) + "</span>";
    const rows = [];
    L.forEach((a) => [["Regra atual", a.atual], ["Regra rígida", a.wilson]].forEach(([nome, x]) => rows.push([esc(a.aba), nome, vd(x.leitura), cell(x), s4(x.poupado_sol) + " SOL", s4(x.perderia_sol) + " SOL", sol(x.efeito_sol), a.fechadas + " · " + s4(a.saldo_sol) + " SOL"])));
    table("bgSh", ["Aba", "Regra", "Veredito", "Teria barrado", "Perdas evitadas", "Ganhos perdidos", "Efeito", "Fechados · saldo"], rows, "Ainda não há trades fechados nas outras abas.");
    const F = []; L.forEach((a) => (a.faixas || []).forEach((x) => F.push([esc(a.aba), esc(x.sinal), esc(x.faixa), String(x.n), x.acerto + "%", x.media_pct + "%", x.wilson ? "atual e rígida" : "atual"])));
    table("bgShF", ["Aba", "Sinal", "Faixa", "Trades", "Acerto", "Média", "Regra"], F, "Nenhuma faixa ruim com base mínima por enquanto.");
    table("bgShL", ["Aba", "Limite por hora", "Veredito", "Cortaria", "Perdas evitadas", "Ganhos perdidos", "Efeito", "Pico por hora"], (r.limites || []).map((x) => [esc(x.aba), String(x.limite), vd(x.leitura), cell(x), s4(x.poupado_sol) + " SOL", s4(x.perderia_sol) + " SOL", sol(x.efeito_sol), String(x.pico_hora)]), "Nenhuma aba passou desses limites até agora.");
    const sem = (b) => b.n ? b.n + " trades · " + (b.acerto == null ? "–" : b.acerto + "%") + " · " + (b.media == null ? "–" : f(b.media, 1) + "%") + (b.lo == null ? "" : " (" + f(b.lo, 1) + "% a " + f(b.hi, 1) + "%)") : "sem trades";
    const EVT = { melhorou: "win", piorou: "loss" };
    table("bgEv", ["Aba", "Veredito", "Últimos 7 dias", "7 dias antes", "Saldo recente", "Leitura"], (r.evolucao || []).map((x) => [esc(x.aba), '<span class="tag ' + (EVT[x.veredito] || "") + '">' + esc(x.veredito) + "</span>", sem(x.recente), sem(x.antes), sol(x.recente.saldo_sol), esc(x.leitura)]), "Ainda não há trades fechados nas últimas duas semanas.");
  }
  async function loadRsBase() {
    const rm = realMode(), r = await BB.api("/api/pump/result-study/learn?real=" + (rm ? 1 : 0), { quiet: true }); if (r.error || !$("bgRsA")) return;
    $("bgRsSub").textContent = (rm ? "carteira REAL" : "carteira FICTÍCIA") + " · todas as contas · " + (r.dias || 0) + " dias · " + (r.trades || 0) + " trades · " + s4(r.saldo_sol || 0) + " SOL";
    const VD = { "lucro repetido": "win", "perda repetida": "loss" };
    const g = (id, a, L) => table(id, [a, "Dias com lucro", "Trades", "Acerto", "Média", "Resultado", "Veredito"], (L || []).map((x) => [esc(x.nome), x.dias_positivos + " de " + x.dias, String(x.n), x.acerto + "%", x.media_pct == null ? "–" : pc(x.media_pct), sg(x.sol, ""), '<span class="tag ' + (VD[x.veredito] || "neutral") + '">' + esc(x.veredito) + "</span>"]), "Aparece depois do primeiro dia fechado.");
    g("bgRsA", "Aba", r.por_aba); g("bgRsM", "Motivo de saída", r.por_motivo); g("bgRsT", "Tempo de posição", r.por_tempo);
    const DM = r.dias_mercado || [];
    $("bgRsFS").textContent = "Dados de mercado: pumpdata.fun. Frio = criações e volume abaixo da mediana dos 14 dias anteriores. Só se sabe depois que o dia fecha, então serve para estudar, não para decidir entrada." + (DM.length ? " Últimos dias: " + DM.slice(-7).map((x) => x.dia.slice(8) + " " + x.tipo).join(" · ") + "." : "");
    table("bgRsF", ["Mercado", "Dias", "Trades", "Acerto", "Saldo", "Retorno"], (r.mercado || []).map((x) => [esc(x.tipo), String(x.dias), String(x.trades), x.acerto == null ? "–" : x.acerto + "%", sg(x.saldo_sol, ""), x.retorno_pct == null ? "–" : pc(x.retorno_pct)]), "Aparece depois do primeiro dia fechado.");
    const b = await BB.api("/api/pump/result-study/base?real=" + (rm ? 1 : 0), { quiet: true }); if (b.error || !$("bgRsS")) return;
    const L = b.estudos || [];
    $("bgRsSSub").textContent = (rm ? "carteira REAL" : "carteira FICTÍCIA") + " · " + L.length + " estudos guardados pelo botão Estudar";
    table("bgRsS", ["Quando", "Conta", "Período", "Trades", "Acerto", "Saldo", "Investido", "Retorno", ""], L.map((x) => [dt(x.em), esc(x.conta), x.horas === 1 ? "última hora" : "últimas " + x.horas + " h", String(x.trades || 0), (x.acerto || 0) + "%", sg(x.saldo_sol, ""), s4(x.investido_sol) + " SOL", x.retorno_pct == null ? "–" : pc(x.retorno_pct), '<button type="button" class="btn sm" data-rsv="' + esc(x.id) + '">Ver estudo</button>']), "Nenhum estudo guardado ainda. Em Visão geral → Resultado, clique em Estudar.");
  }
  // 0.32.103 (pedido do dono): chave geral da REAL; desligar é na hora, ligar continua pedindo a confirmação de sempre
  async function openRealPlaces() {
    ovShow("Execução real", "carregando…", "");
    const r = await BB.api("/api/pump/real/lugares"); if (r.error) { $("jtMS").textContent = r.error; return; }
    $("jtMS").textContent = r.enabled ? "LIGADA" + (r.on_at ? " desde " + dt(r.on_at) : "") : "DESLIGADA em todas as abas" + (r.off_at ? " desde " + dt(r.off_at) : "");
    $("jtMB").innerHTML = '<p class="muted small" style="margin:0 0 10px">' + (r.enabled ? "A chave geral está ligada: cada aba compra na REAL conforme a própria opção." : "Nenhuma compra real sai de nenhuma aba.") +
      " Desligar não vende nada: " + (r.abertas ? "as " + r.abertas + " posições reais abertas continuam" : "posições reais abertas continuam") + " com stop e venda normais. A opção de cada aba fica guardada, e ao religar tudo volta como estava.</p>" + '<div class="tbl-wrap"><table id="rlT" class="daytbl"></table></div>';
    table("rlT", ["Aba", "O que faz", "Opção da aba", "Compra na REAL agora"], (r.lugares || []).map((x) => [esc(x.aba), esc(x.o_que), x.opcao == null ? "–" : x.opcao ? "ligada" : "desligada",
      !r.enabled ? '<span class="tag loss">bloqueada</span>' : x.opcao === false ? '<span class="dim">não</span>' : '<span class="tag win">sim</span>']), "");
  }
  async function realAll(places = true) {
    const was = !!(D && D.real && D.real.enabled);
    if (was) { const r = await BB.api("/api/pump/real", { body: { enabled: false } }); if (r.error) { toast(r.error); return; } await poll(true); if (places) openRealPlaces(); } else { await realToggle(); }
  }
  // 0.32.149: a chave do quadro de Abas de trades é a mesma da tela Execução real (mesma rota; ligar pede a confirmação de sempre)
  document.addEventListener("click", (e) => { if (e.target.closest("#realAll")) realAll(); if (e.target.closest("[data-realall]")) realAll(false); if (e.target.closest("[data-jtclose]")) $("jtM").hidden = true; });
  // 0.32.163 (pedido do dono): "Traders copiados" — tudo o que a conta copiou de cada carteira, guardado; botão nas posições e nos trades
  const TH = { rm: null, at: 0, r: null, one: null, aba: "ficticia", all: false };
  const thBtn = (x, label) => x && x.wallet && x.wallet !== "manual" ? ' <button type="button" class="btn sm ghost thbtn" data-th="' + esc(x.wallet) + '" data-thc="' + (x.real ? "real" : "ficticia") + '">' + (label || "Resultados do trader") + "</button>" : "";
  async function loadTH(force) {
    const rm = realMode();
    if (!force && TH.rm === rm && Date.now() - TH.at < 60000) return;
    TH.rm = rm; TH.at = Date.now();
    const r = await BB.api("/api/pump/trader-hist?real=" + (rm ? 1 : 0), { quiet: true });
    if (!r || r.error || rm !== realMode()) return;
    TH.r = r; renderTH();
  }
  const thName = (x) => (x.nome ? solW(x.wallet, esc(x.nome)) + "<small>" + esc(shortW(x.wallet)) + "</small>" : solW(x.wallet, esc(shortW(x.wallet))));
  const thRank = (k) => k ? "#" + (k.rank || "–") + (k.winrate != null ? " · acerto " + f(k.winrate, 0) + "%" : "") + (k.realized_usd != null ? " · lucro " + usd(k.realized_usd, 0) : "") : '<span class="dim">fora do ranking</span>';
  // 0.32.251 (pedido do dono): se a carteira está sendo copiada agora, na carteira do botão FICTÍCIA/REAL, e o motivo
  const TH_NOW = { sim: ["win", "Copiando"], so_ficticia: ["pause", "Só na FICTÍCIA"], parado: ["pause", "Parado"], nao: ["neutral", "Não copia"] };
  const thNow = (a) => { const s = TH_NOW[(a || {}).estado]; return s ? '<span class="tag ' + s[0] + '">' + s[1] + "</span><small>" + esc(a.por || "") + "</small>" : "–"; };
  // 0.32.253 (pedido do dono): voltar a copiar ou pausar direto da lista. Copiar igual ignora a pausa: quem desliga é a tela dele.
  const thAct = (w, a) => { if (!a || a.eq) return ""; const off = a.estado === "nao";
    return '<button type="button" class="btn sm ' + (off ? "primary" : "ghost") + ' thact" data-thact="' + (off ? "copy" : "pause") + '" data-w="' + esc(w) + '">' + (off ? "Voltar a copiar" : "Pausar") + "</button>"; };
  async function thDo(act, w) {
    if (act === "copy" && D && D.real && D.real.enabled && !confirm("A carteira REAL está ligada. " + shortW(w) + " pode voltar a ser copiada também na REAL, com dinheiro de verdade. Continuar?")) return;
    const r = await BB.api("/api/pump/wallets", { body: { wallet: w, action: act } });
    if (!r || r.error) { toast((r && r.error) || "Não consegui salvar."); return; }
    const a = r.agora || {}, on = [["ficticia", "FICTÍCIA"], ["real", "REAL"]].filter(([k]) => (a[k] || {}).estado === "sim").map((x) => x[1]);
    toast(act === "pause" ? "Pausado até você voltar a copiar. As posições abertas dele seguem até fechar."
      : on.length ? "Voltou a copiar: " + on.join(" e ") + "." : "Ainda não está copiando: " + ((a.ficticia || {}).por || "confira a coluna Copiando agora") + ".");
    poll(true); await loadTH(true);
    if (TH.one && TH.one.wallet === w && !$("jtM").hidden) { TH.one.agora = a; drawTH(); }
  }
  function renderTH() {
    const r = TH.r; if (!r || !$("thT")) return;
    const q = (($("thQ") || {}).value || "").trim().toLowerCase(), sort = ($("thSort") || {}).value || "saldo";
    let L = (r.traders || []).concat((r.guardados || []).map((g) => Object.assign({}, g, { guardado: true })));
    if (q) L = L.filter((x) => (x.wallet + " " + (x.nome || "")).toLowerCase().includes(q));
    const key = { saldo: (x) => -(x.saldo_sol || 0), perda: (x) => x.saldo_sol || 0, trades: (x) => -(x.trades || 0), acerto: (x) => -(x.acerto ?? -1), ultimo: (x) => -(x.ultimo || 0) }[sort];
    const NOW_O = { sim: 0, so_ficticia: 1, parado: 2, nao: 3 };
    L.sort(sort === "agora" ? (a, b) => (NOW_O[(a.agora || {}).estado] ?? 4) - (NOW_O[(b.agora || {}).estado] ?? 4) || (b.saldo_sol || 0) - (a.saldo_sol || 0) : (a, b) => key(a) - key(b));
    const nNow = (r.traders || []).concat(r.guardados || []).filter((x) => (x.agora || {}).estado === "sim").length;
    const tot = (r.traders || []).reduce((s, x) => ({ n: s.n + (x.trades || 0), sol: s.sol + (x.saldo_sol || 0), g: s.g + (x.ganhos || 0), pos: s.pos + ((x.saldo_sol || 0) > 0 ? 1 : 0) }), { n: 0, sol: 0, g: 0, pos: 0 });
    const best = (r.traders || [])[0];
    kpis("thK", [["Traders copiados", String((r.traders || []).length), tot.pos + " no lucro · " + ((r.traders || []).length - tot.pos) + " no prejuízo", "usr"],
      ["Copiando agora", String(nNow), "desta lista, na carteira " + (realMode() ? "REAL" : "FICTÍCIA"), "usr"],
      ["Trades", String(tot.n), tot.n ? f(tot.g / tot.n * 100, 0) + "% de acerto" : "–", "tr"],
      ["Resultado somado", sg(tot.sol, ""), "copiando todos eles, já com taxas", "pnl"],
      ["Melhor trader", best ? sg(best.saldo_sol, "") : "–", best ? esc(best.nome || shortW(best.wallet)) + " · " + best.trades + " trades" : "", "hit"]]);
    table("thT", ["Trader", "Copiando agora", "Trades", "Acerto", "Resultado", "%", "Último", "Abas", "Ranking", ""], L.map((x) => [thName(x) + (x.guardado ? ' <span class="tag neutral" title="só no guardado (os trades não estão mais na carteira)">guardado</span>' : ""),
      thNow(x.agora) + thAct(x.wallet, x.agora), String(x.trades || 0) + (x.falsos ? '<small class="dim">+' + x.falsos + " falso(s)</small>" : ""), x.acerto != null ? x.acerto + "%" : "–", sg(x.saldo_sol || 0, ""), pc(x.pct),
      x.ultimo ? "há " + hms(Date.now() / 1000 - x.ultimo) : "–", esc(Object.keys(x.abas || {}).slice(0, 2).join(", ")), thRank(x.ranking),
      '<button type="button" class="btn sm thbtn" data-th="' + esc(x.wallet) + '" data-thc="' + (realMode() ? "real" : "ficticia") + '">Resultados do trader</button>']), "Nenhum trader copiado com trade fechado ainda.");
  }
  async function openTH(wallet, aba) {
    $("posM").hidden = true; POS_ID = null;                    // o detalhe da posição fecha; o do trader abre no lugar
    ovShow("Trader " + shortW(wallet), "carregando…", "");
    const r = await BB.api("/api/pump/trader-hist/w/" + encodeURIComponent(wallet));
    if (!r || r.error) { $("jtMS").textContent = (r && r.error) || "não consegui abrir"; return; }
    TH.one = r; TH.aba = aba === "real" ? "real" : "ficticia"; TH.all = false; drawTH();
  }
  function drawTH() {
    const r = TH.one; if (!r) return;
    const b = r[TH.aba] || {}, tb = (id) => '<div class="tbl-wrap"><table id="' + id + '" class="daytbl"></table></div>';
    const tabs = [["ficticia", "FICTÍCIA"], ["real", "REAL"]].map(([k, n]) => '<button class="btn sm chip' + (TH.aba === k ? " on" : "") + '" data-thab="' + k + '">' + n + " · " + ((r[k] || {}).trades || 0) + "</button>").join("");
    const dias = Object.entries(r.ranking_dias || {}).sort((a, c) => (a[0] < c[0] ? 1 : -1)).slice(0, 14);
    ovShow(r.nome || shortW(r.wallet), "tudo o que você copiou desta carteira",
      '<p class="small">' + solW(r.wallet, "Abrir a carteira no Solscan") + ' · <a href="https://pump.fun/profile/' + encodeURIComponent(r.wallet) + '" target="_blank" rel="noopener">perfil na pump.fun</a> · Ranking: ' + thRank(r.ranking) +
        ' · <a href="#tradershist" data-jtclose="1"><b>Ver todos os traders copiados →</b></a></p>' +
      '<p class="small">Copiando agora (' + (TH.aba === "real" ? "REAL" : "FICTÍCIA") + "): " + thNow((r.agora || {})[TH.aba]).replace("<small>", " ").replace("</small>", "") + thAct(r.wallet, (r.agora || {})[TH.aba]) + "</p>" +
      '<div class="posabas">' + tabs + '</div><div class="kpis" id="ovK"></div>' +
      ((b.abertas || []).length ? '<h3 class="small">Abertas agora</h3>' + tb("ovTHo") : "") +
      '<h3 class="small">Todos os trades</h3>' + tb("ovTHt") +
      ((b.total_lista || 0) > 200 && !TH.all ? '<button class="btn sm" data-thall="1">Mostrar todos os ' + b.total_lista + "</button>" : "") +
      ((b.por_dia || []).length ? '<h3 class="small">Por dia</h3>' + tb("ovTHd") : "") +
      (dias.length ? '<h3 class="small">O trader no ranking, dia a dia</h3>' + tb("ovTHr") : ""));
    kpis("ovK", [["Resultado", sg(b.saldo_sol || 0, ""), b.pct != null ? pc(b.pct) + " sobre " + s4(b.investido_sol || 0) + " SOL" : "sem trade fechado", "pnl"],
      ["Trades", String(b.trades || 0), '<span class="up">' + (b.ganhos || 0) + " ganhos</span> · <span class=\"down\">" + (b.perdas || 0) + " perdas</span>" + (b.falsos ? " · " + b.falsos + " falso(s) fora" : ""), "tr"],
      ["Acerto", b.acerto != null ? b.acerto + "%" : "–", (b.dias || 0) + " dias com trade" + (b.primeiro ? " · desde " + dt(b.primeiro) : ""), "hit"],
      ["Melhor / pior", b.melhor ? sg(b.melhor.sol, "") + " / " + sg((b.pior || {}).sol, "") : "–", b.melhor ? esc(b.melhor.symbol || "") + " · " + esc((b.pior || {}).symbol || "") : "", "mon"]]);
    if ((b.abertas || []).length) table("ovTHo", ["Abriu", "Moeda", "Aba", "Investido", "Variação"], b.abertas.map((p) => [dt(p.opened_at), p.mint ? pfM(p.mint, p.symbol) : esc(p.symbol || "?"), esc(p.aba || ""), s4(p.sol_in || 0), pc(p.chg_pct)]), "");
    const T = TH.all ? (b.trades_lista || []) : (b.trades_lista || []).slice(0, 200);
    table("ovTHt", ["Fechou", "Moeda", "Aba", "Investido", "%", "Resultado", "Por que saiu"], T.map((x) => [dt(x.closed_at), (x.mint ? pfM(x.mint, x.symbol) : esc(x.symbol || "?")) + (x.falso ? ' <span class="tag neutral">ganho falso</span>' : ""),
      esc(x.aba || ""), s4(x.sol_in || 0), pc(x.pnl_pct), sg(x.pnl_sol, ""), esc(x.reason || "")]), "Nenhum trade nesta carteira.");
    if ((b.por_dia || []).length) table("ovTHd", ["Dia", "Trades", "Resultado"], b.por_dia.map((d) => [esc(d.dia.split("-").reverse().join("/")), String(d.trades), sg(d.saldo_sol, "")]), "");
    if (dias.length) table("ovTHr", ["Dia", "Posição", "Acerto", "Lucro realizado", "Trades"], dias.map(([d, k]) => [esc(d.split("-").reverse().join("/")), "#" + (k.rank || "–"), k.winrate != null ? f(k.winrate, 0) + "%" : "–", k.realized_usd != null ? usd(k.realized_usd, 0) : "–", String(k.trades ?? "–")]), "");
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-th],[data-thab],[data-thall],[data-thact]"); if (!t) return;
    e.preventDefault(); e.stopPropagation();
    if (t.dataset.thact) thDo(t.dataset.thact, t.dataset.w);
    else if (t.dataset.th) openTH(t.dataset.th, t.dataset.thc);
    else if (t.dataset.thab) { TH.aba = t.dataset.thab; TH.all = false; drawTH(); }
    else { TH.all = true; drawTH(); }
  }, true);
  document.addEventListener("input", (e) => { if (e.target && e.target.id === "thQ") renderTH(); });
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "thSort") renderTH(); });
  // 0.32.161 (pedido do dono): dias de semana × fins de semana — linha na Visão geral, janela de cada bloco e tela própria
  const WK = { rm: null, at: 0, r: null };
  async function loadWk(force) {
    const rm = realMode();
    if (!force && WK.rm === rm && Date.now() - WK.at < 60000) return;
    WK.rm = rm; WK.at = Date.now();
    const r = await BB.api("/api/pump/weekparts?real=" + (rm ? 1 : 0), { quiet: true });
    if (!r || r.error || rm !== realMode()) return;
    WK.r = r; renderWk();
  }
  const wkSub = (b) => b && b.trades ? pc(b.pct) + " · " + b.trades + " trades" + (b.acerto != null ? " · acerto " + b.acerto + "%" : "") : "sem trades fechados";
  const wkAll = () => { const r = WK.r || {}, live = r.blocos || [], ks = new Set(live.map((b) => b.key)); return live.concat((r.guardados || []).filter((b) => b && b.key && !ks.has(b.key))); };
  const wkName = (x) => (x.nome ? solW(x.wallet, esc(x.nome)) + "<small>" + esc(shortW(x.wallet)) + "</small>" : solW(x.wallet, esc(shortW(x.wallet))));
  const wkCell = (q) => q && q.trades ? sg(q.saldo_sol, "") + "<small>" + q.trades + " trades · acerto " + q.acerto + "% · " + pc(q.pct) + "</small>" : '<span class="dim">–</span>';
  function renderWk() {
    const r = WK.r; if (!r) return;
    const L = r.blocos || [], pick = (tp, n) => L.filter((b) => b.tipo === tp)[n];
    if ($("kpisWk")) {
      const c = (t, b) => [t + (b ? " · " + b.rotulo : ""), b ? sg(b.saldo_sol, "") : "–", wkSub(b), "pnl", "", b ? "wk_" + b.key : ""];
      const f0 = pick("fds", 0), s0 = pick("semana", 0);
      kpis("kpisWk", [c(f0 && !f0.fechado ? "Este fim de semana" : "Último fim de semana", f0), c(s0 && !s0.fechado ? "Esta semana" : "Última semana", s0),
        c("Fim de semana anterior", pick("fds", 1)), c("Semana anterior", pick("semana", 1))]);
    }
    if (!$("wkK") || VIEW !== "semanas") return;
    const R = r.resumo || {}, s = R.semana || {}, f = R.fds || {};
    const best = s.por_dia_sol == null || f.por_dia_sol == null ? "falta um dos dois" : s.por_dia_sol >= f.por_dia_sol ? "melhor: dias de semana" : "melhor: fim de semana";
    kpis("wkK", [["Dias de semana (seg–sex)", sg(s.saldo_sol || 0, ""), wkSub(s) + (s.dias ? " · " + s.dias + " dias" : ""), "pnl"],
      ["Fins de semana (sáb–dom)", sg(f.saldo_sol || 0, ""), wkSub(f) + (f.dias ? " · " + f.dias + " dias" : ""), "pnl"],
      ["Por dia · dias de semana", s.por_dia_sol != null ? sg(s.por_dia_sol, "") : "–", best, "hit"],
      ["Por dia · fim de semana", f.por_dia_sol != null ? sg(f.por_dia_sol, "") : "–", "resultado ÷ dias com trade", "hit"]]);
    const saved = new Set((r.guardados || []).map((b) => b && b.key));
    table("wkB", ["Período", "Tipo", "Trades", "Acerto", "Resultado", "%", "Por dia", "Guardado", ""], wkAll().map((b) => [esc(b.rotulo || b.key), esc(b.nome || (b.tipo === "fds" ? "Fim de semana" : "Dias de semana")),
      String(b.trades || 0), b.acerto != null ? b.acerto + "%" : "–", sg(b.saldo_sol || 0, ""), pc(b.pct), b.por_dia_sol != null ? sg(b.por_dia_sol, "") : "–",
      saved.has(b.key) ? '<span class="up">✓</span>' : (b.fechado === false ? '<span class="dim">em andamento</span>' : '<span class="dim">guarda em até 1 h</span>'),
      '<button class="btn sm" data-wkb="' + esc(b.key) + '">Ver</button>']), "Nenhum trade fechado ainda.");
    table("wkA", ["Aba", "Dias de semana", "Fim de semana", "Melhor"], (R.abas || []).map((x) => [esc(x.aba), wkCell(x.semana), wkCell(x.fds),
      !(x.semana || {}).trades || !(x.fds || {}).trades ? '<span class="dim">falta um dos dois</span>' : ((x.semana.pct || 0) >= (x.fds.pct || 0) ? "dias de semana" : "fim de semana")]), "Nenhum trade fechado ainda.");
    table("wkT", ["Trader", "Dias de semana", "Fim de semana"], (R.traders || []).map((x) => [wkName(x), wkCell(x.semana), wkCell(x.fds)]), "Nenhum trader copiado com trade fechado.");
    wkCharts(r);
  }
  // 0.32.166 (pedido do dono: "dividir por dia da semana e pelas horas do dia, e um gráfico como o da Visão geral para ver o progresso
  // ou o regresso"): linha do acumulado dia a dia e barras por bloco, por dia da semana e por hora. Mouse ou toque mostra cada número.
  const WKC = {};
  const ddm = (iso) => String(iso || "").split("-").reverse().slice(0, 2).join("/");
  const tipRow = (k, v) => "<span>" + k + " <b>" + v + "</b></span>";
  function wkCharts(r) {
    const R = r.resumo || {}, S = R.serie || [];
    wkLine("wkLine", S);
    if ($("wkLineRes")) {
      const best = S.reduce((m, p) => (!m || p.saldo_sol > m.saldo_sol ? p : m), null), worst = S.reduce((m, p) => (!m || p.saldo_sol < m.saldo_sol ? p : m), null);
      $("wkLineRes").innerHTML = S.length ? [["Dias com trade", String(S.length)], ["Melhor dia", sg(best.saldo_sol, "") + " · " + best.nome.slice(0, 3) + " " + ddm(best.dia)],
        ["Pior dia", sg(worst.saldo_sol, "") + " · " + worst.nome.slice(0, 3) + " " + ddm(worst.dia)], ["Acumulado", sg(S[S.length - 1].acumulado_sol, "")]].map((x) => "<div><small>" + x[0] + "</small><b>" + x[1] + "</b></div>").join("") : "";
    }
    const DW = R.dias_semana || [];
    wkBars("wkDow", DW.map((d) => ({ label: d.nome.slice(0, 3), v: d.por_dia_sol || 0, n: d.trades, fds: d.fds,
      tip: "<b>" + d.nome + "</b>" + tipRow("Média por dia", sg(d.por_dia_sol || 0, "")) + tipRow("Total", sg(d.saldo_sol || 0, "")) + tipRow("Trades", String(d.trades)) + tipRow("Acerto", d.acerto != null ? d.acerto + "%" : "–") + tipRow("Dias", String(d.dias || 0)) })), 1);
    table("wkDowT", ["Dia", "Trades", "Acerto", "Resultado", "Média por dia", "%"], DW.map((d) => [esc(d.nome) + (d.fds ? ' <span class="tag sim">fim de semana</span>' : ""), String(d.trades), d.acerto != null ? d.acerto + "%" : "–",
      sg(d.saldo_sol || 0, ""), d.por_dia_sol != null ? sg(d.por_dia_sol, "") + "<small>" + (d.dias || 0) + " dias</small>" : "–", pc(d.pct)]), "");
    const HR = R.horas || [], hh = (h) => String(h).padStart(2, "0");
    wkBars("wkHr", HR.map((x) => ({ label: hh(x.hora), v: x.saldo_sol || 0, n: x.trades,
      tip: "<b>" + hh(x.hora) + ":00 – " + hh(x.hora) + ":59</b>" + tipRow("Resultado", sg(x.saldo_sol || 0, "")) + tipRow("Trades", String(x.trades)) + tipRow("Acerto", x.acerto != null ? x.acerto + "%" : "–") + tipRow("Sobre o investido", x.pct != null ? f(x.pct, 1) + "%" : "–") })), 3);
    const comT = HR.filter((x) => x.trades), bestH = comT.slice().sort((a, b) => b.saldo_sol - a.saldo_sol).filter((x) => x.saldo_sol > 0).slice(0, 3), worstH = comT.slice().sort((a, b) => a.saldo_sol - b.saldo_sol).filter((x) => x.saldo_sol < 0).slice(0, 3);
    if ($("wkHrS")) $("wkHrS").innerHTML = comT.length ? "Melhores horas: " + (bestH.map((x) => "<b>" + hh(x.hora) + "h</b> " + sg(x.saldo_sol, "")).join(" · ") || "nenhuma no lucro") +
      "<br>Piores horas: " + (worstH.map((x) => "<b>" + hh(x.hora) + "h</b> " + sg(x.saldo_sol, "")).join(" · ") || "nenhuma no prejuízo") : "Sem trades fechados ainda.";
    table("wkHrT", ["Hora", "Trades", "Acerto", "Resultado", "%"], comT.map((x) => [hh(x.hora) + ":00", String(x.trades), x.acerto != null ? x.acerto + "%" : "–", sg(x.saldo_sol, ""), pc(x.pct)]), "Sem trades fechados ainda.");
    const BL = wkAll().slice().sort((a, b) => (a.ini || 0) - (b.ini || 0));
    wkBars("wkBlk", BL.map((b) => ({ label: (b.tipo === "fds" ? "FDS " : "Sem ") + ddm(String(b.key || "").slice(0, 10)), v: b.saldo_sol || 0, n: b.trades || 0, fds: b.tipo === "fds",
      tip: "<b>" + esc(b.nome || "") + "</b><span>" + esc(b.rotulo || "") + "</span>" + tipRow("Resultado", sg(b.saldo_sol || 0, "")) + tipRow("Trades", String(b.trades || 0)) + tipRow("Acerto", b.acerto != null ? b.acerto + "%" : "–") + tipRow("Por dia", b.por_dia_sol != null ? sg(b.por_dia_sol, "") : "–") })));
  }
  const wkEmpty = (el, txt) => { el.innerHTML = '<div class="empty" style="padding-top:60px">' + txt + "</div>"; };
  function wkLine(id, S) {
    const el = $(id); if (!el) return;
    if (!S.length) { WKC[id] = null; wkEmpty(el, "A linha aparece a partir do primeiro trade fechado."); return; }
    const Wd = el.clientWidth || 600, H = el.clientHeight || 240, P = 54, B = 22, n = S.length, Wp = Wd - P - 10;
    const ys = [0].concat(S.map((p) => p.acumulado_sol)); let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 0.01) { lo -= 0.005; hi += 0.005; }
    const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const X = (i) => P + (n === 1 ? Wp / 2 : (i / (n - 1)) * Wp), Y = (v) => 10 + ((hi - v) / (hi - lo)) * (H - B - 14), bw = n > 1 ? Wp / (n - 1) : 40;
    const col = S[n - 1].acumulado_sol >= 0 ? "#22c55e" : "#ef4444";
    const shade = S.map((p, i) => (p.fds ? '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="10" width="' + bw.toFixed(1) + '" height="' + (H - B - 14) + '" fill="rgba(154,164,255,.10)"/>' : "")).join("");
    const grid = [0, 1, 2, 3].map((i) => { const v = lo + ((hi - lo) * i) / 3; return '<line x1="' + P + '" x2="' + Wd + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#1e1e22"/><text x="4" y="' + (Y(v) + 4) + '" font-size="10.5" fill="#5d5d66" font-family="JetBrains Mono,monospace">' + v.toFixed(3) + "</text>"; }).join("");
    const path = S.map((p, i) => (i ? "L" : "M") + X(i).toFixed(1) + " " + Y(p.acumulado_sol).toFixed(1)).join(" ");
    const xl = (n === 1 ? [0] : [0, Math.floor((n - 1) / 2), n - 1]).map((i) => '<text x="' + Math.min(Wd - 40, Math.max(P, X(i) - 16)) + '" y="' + (H - 4) + '" font-size="10.5" fill="#5d5d66">' + ddm(S[i].dia) + "</text>").join("");
    const dots = n <= 45 ? S.map((p, i) => '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(p.acumulado_sol).toFixed(1) + '" r="2.5" fill="' + (p.saldo_sol >= 0 ? "#22c55e" : "#ef4444") + '"/>').join("") : "";
    el.innerHTML = '<svg viewBox="0 0 ' + Wd + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Resultado acumulado dia a dia">' + shade + grid +
      '<line x1="' + P + '" x2="' + Wd + '" y1="' + Y(0) + '" y2="' + Y(0) + '" stroke="#5d5d66" stroke-dasharray="3 4" opacity=".6"/>' +
      '<path d="' + path + '" fill="none" stroke="' + col + '" stroke-width="2"/>' + dots + xl + '</svg><i class="cline" hidden></i><i class="cdot" hidden></i><div class="ctip" hidden></div>';
    WKC[id] = { kind: "line", S, X, Y, P, Wd, Wp, H, B, n };
  }
  function wkBars(id, rows, every) {
    const el = $(id); if (!el) return;
    if (!rows.some((r) => r.n)) { WKC[id] = null; wkEmpty(el, "Aparece quando houver trades fechados."); return; }
    const Wd = el.clientWidth || 600, H = el.clientHeight || 190, P = 50, B = 22, n = rows.length, slot = (Wd - P - 6) / n, bw = Math.max(3, Math.min(46, slot - 2));
    const mx = Math.max(0.0001, ...rows.map((r) => Math.abs(r.v))), neg = rows.some((r) => r.v < 0), pos = rows.some((r) => r.v > 0);
    let lo = neg ? -mx : 0, hi = pos ? mx : 0; if (lo === hi) { lo = -1; hi = 1; } const pad = (hi - lo) * 0.08; lo -= neg ? pad : 0; hi += pos ? pad : 0;
    const Y = (v) => 8 + ((hi - v) / (hi - lo)) * (H - B - 12), y0 = Y(0), step = every || Math.max(1, Math.ceil(n / Math.max(1, Math.floor((Wd - P) / 44))));
    const body = rows.map((r, i) => {
      const x = P + i * slot, bx = x + (slot - bw) / 2, yv = Y(r.v), y = Math.min(yv, y0), h = Math.max(r.n ? 1.5 : 0, Math.abs(yv - y0));
      return (r.fds ? '<rect x="' + x.toFixed(1) + '" y="8" width="' + slot.toFixed(1) + '" height="' + (H - B - 12) + '" fill="rgba(154,164,255,.10)"/>' : "") +
        (r.n ? '<rect x="' + bx.toFixed(1) + '" y="' + y.toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + h.toFixed(1) + '" rx="3" fill="' + (r.v >= 0 ? "#22c55e" : "#ef4444") + '"/>' : "") +
        (i % step === 0 ? '<text x="' + (x + slot / 2).toFixed(1) + '" y="' + (H - 5) + '" font-size="10" fill="#5d5d66" text-anchor="middle">' + esc(r.label) + "</text>" : "");
    }).join("");
    const yl = [hi, lo].filter((v) => v !== 0).map((v) => '<text x="4" y="' + (Y(v) + 4) + '" font-size="10.5" fill="#5d5d66" font-family="JetBrains Mono,monospace">' + v.toFixed(3) + "</text>").join("");
    el.innerHTML = '<svg viewBox="0 0 ' + Wd + " " + H + '" preserveAspectRatio="none" role="img" aria-label="Resultado por grupo">' + body +
      '<line x1="' + P + '" x2="' + Wd + '" y1="' + y0 + '" y2="' + y0 + '" stroke="#5d5d66" opacity=".7"/>' + yl + '<text x="4" y="' + (y0 + 4) + '" font-size="10.5" fill="#5d5d66" font-family="JetBrains Mono,monospace">0</text>' +
      '</svg><i class="cline" hidden></i><div class="ctip" hidden></div>';
    WKC[id] = { kind: "bars", rows, P, Wd, H, B, slot };
  }
  function wkTip(el, clientX) {
    const c = WKC[el.id]; if (!c) return;
    const r = el.getBoundingClientRect(), x = (clientX - r.left) * (c.Wd / r.width), tip = el.querySelector(".ctip"), line = el.querySelector(".cline"), dot = el.querySelector(".cdot");
    let px, html;
    if (c.kind === "line") {
      const i = Math.max(0, Math.min(c.n - 1, c.n === 1 ? 0 : Math.round((x - c.P) / (c.Wp / (c.n - 1))))), p = c.S[i];
      px = c.X(i);
      html = "<b>" + p.nome + " " + ddm(p.dia) + (p.fds ? " · fim de semana" : "") + "</b>" + tipRow("Resultado do dia", sg(p.saldo_sol, "")) + tipRow("Acumulado", sg(p.acumulado_sol, "")) +
        tipRow("Trades", String(p.trades)) + tipRow("Acerto", p.acerto != null ? p.acerto + "%" : "–");
      if (dot) { dot.hidden = false; dot.style.left = px + "px"; dot.style.top = c.Y(p.acumulado_sol) + "px"; }
    } else {
      const i = Math.max(0, Math.min(c.rows.length - 1, Math.floor((x - c.P) / c.slot)));
      px = c.P + (i + 0.5) * c.slot; html = c.rows[i].tip;
    }
    tip.innerHTML = html; tip.hidden = false;
    if (line) { line.hidden = false; line.style.left = px + "px"; line.style.height = (c.H - c.B) + "px"; }
    tip.style.left = px > c.Wd / 2 ? Math.max(0, px - tip.offsetWidth - 12) + "px" : px + 12 + "px";
  }
  function wkTipHide() { document.querySelectorAll(".wkc .ctip, .wkc .cline, .wkc .cdot").forEach((x) => { x.hidden = true; }); }
  ["pointermove", "pointerdown"].forEach((ev) => document.addEventListener(ev, (e) => {
    const el = e.target.closest && e.target.closest(".wkc");
    if (el) { document.querySelectorAll(".wkc").forEach((x) => { if (x !== el) x.querySelectorAll(".ctip, .cline, .cdot").forEach((y) => { y.hidden = true; }); }); wkTip(el, e.clientX); }
    else if (document.querySelector(".wkc .ctip:not([hidden])")) wkTipHide();
  }));
  let WK_RS = null;
  window.addEventListener("resize", () => { clearTimeout(WK_RS); WK_RS = setTimeout(() => { if (VIEW === "semanas" && WK.r) wkCharts(WK.r); }, 200); });
  function openWk(key) {
    const b = wkAll().find((x) => x.key === key); if (!b) return;
    const tb = (id) => '<div class="tbl-wrap"><table id="' + id + '" class="daytbl"></table></div>';
    ovShow((b.nome || "Período") + " · " + (b.rotulo || b.key), "carteira " + (realMode() ? "REAL" : "FICTÍCIA") + (b.fechado === false ? " · em andamento" : " · fechado"),
      '<div class="kpis" id="ovK"></div><h3 class="small">Por aba</h3>' + tb("ovWA") + '<h3 class="small">Traders</h3>' + tb("ovWT") + '<p class="small"><a href="#semanas" data-jtclose="1">Abrir a tela Semana × fim de semana</a></p>');
    kpis("ovK", [["Resultado", sg(b.saldo_sol || 0, ""), pc(b.pct) + " sobre " + s4(b.investido_sol || 0) + " SOL", "pnl"],
      ["Trades", String(b.trades || 0), '<span class="up">' + (b.ganhos || 0) + " ganhos</span> · <span class=\"down\">" + (b.perdas || 0) + " perdas</span>", "tr"],
      ["Acerto", b.acerto != null ? b.acerto + "%" : "–", b.por_dia_sol != null ? "por dia " + sg(b.por_dia_sol, "") + " SOL" : "", "hit"],
      ["Melhor / pior", b.melhor ? sg(b.melhor.sol, "") + " / " + sg((b.pior || {}).sol, "") : "–", b.melhor ? esc(b.melhor.symbol || "") + " · " + esc((b.pior || {}).symbol || "") : "", "mon"]]);
    table("ovWA", ["Aba", "Trades", "Acerto", "Resultado", "%"], (b.abas || []).map((x) => [esc(x.aba), String(x.trades), x.acerto != null ? x.acerto + "%" : "–", sg(x.saldo_sol, ""), pc(x.pct)]), "Sem trades.");
    table("ovWT", ["Trader", "Trades", "Acerto", "Resultado", "%"], (b.traders || []).map((x) => [wkName(x), String(x.trades), x.acerto != null ? x.acerto + "%" : "–", sg(x.saldo_sol, ""), pc(x.pct)]), "Nenhum trader copiado neste período.");
  }
  document.addEventListener("click", (e) => { const t = e.target.closest && e.target.closest("[data-wkb]"); if (t) openWk(t.dataset.wkb); });
  function renderOverview() {
    const c = cfg(), R = D.real || {}, rm = realMode(), Wt = (rm ? D.real_wallet : D.wallet) || {}, st0 = D.status || {}, RP = D.rpc || {};
    const pnlPct = Wt.start_sol ? (Wt.pnl_sol / Wt.start_sol) * 100 : null;
    kpis("kpis", [
      [rm ? "Carteira real" : "Saldo fictício", rm ? (W && W.sol != null ? s4(W.sol) + "<small> SOL</small>" : "–") : s4(Wt.equity_sol) + "<small> SOL</small>", rm ? (W && W.configured ? "na blockchain" : "carteira não configurada") : (D.sol_usd ? "≈ " + usd(Wt.equity_sol * D.sol_usd, 2) : "início " + s4(Wt.start_sol) + " SOL"), "wallet", "", "ov_carteira"],
      ["Resultado", sg(Wt.pnl_sol, ""), pnlPct != null ? pc(pnlPct) + " desde o início" : "", "pnl", "", "ov_resultado"],
      ["Posições abertas", String(Wt.open || 0), "valor " + s4(Wt.open_value_sol) + " SOL · máx. " + (rm ? c.pump_real_max_open : c.pump_max_open), "pos", "", "ov_pos"],
      ["Trades fechados", String(Wt.count || 0), '<span class="up">' + (Wt.wins || 0) + " ganhos</span> · <span class=\"down\">" + (Wt.losses || 0) + " perdas</span>", "tr", "", "ov_trades"],
      ["Taxa de acerto", Wt.win_rate == null ? "–" : f(Wt.win_rate * 100, 0) + "%", "ganhos " + s4(Wt.gains_sol) + " · perdas " + s4(Wt.losses_sol), "hit", "", "ov_acerto"],
      ["Traders copiados", String(st0.followed || 0), (D.paused || []).length ? D.paused.length + " pausados" : (st0.wallets_seen || 0) + " carteiras vistas", "usr", "", "ov_traders"],
      ["Monitor", RP.ws ? '<span class="up">ON</span>' : '<span class="down">OFF</span>', RP.ws ? (RP.subs || 0) + " carteiras · real " + (R.enabled ? "LIGADO" : "OFF") : esc(RP.error || "aguardando"), "mon", "", "ov_monitor"],
      ["Execução real", R.enabled ? '<span class="up">LIGADA</span>' : '<span class="down">DESLIGADA</span>', (R.enabled ? (R.on_at ? "desde " + dt(R.on_at) : "ligada") : (R.off_at ? "desde " + dt(R.off_at) : "nenhuma compra real")) +
        '<br><button type="button" class="btn sm tgl sw ' + (R.enabled ? "on" : "off") + '" id="realAll" role="switch" aria-checked="' + !!R.enabled + '" aria-label="Execução real em todas as abas">' + (R.enabled ? "Ligado" : "Desligado") + "</button>", "wallet", "", "ov_real"],
    ]);
    // 0.32.137 (pedido do dono): uma linha própria de quadrados, só com as últimas 24 h; o clique abre a mesma janela, só com esse período
    // 0.32.162 (pedido do dono: "por que 6 h e 1 h não aparecem?"): período sem trade fechado diz há quanto tempo foi o último
    const lastC = (D.trades || []).filter((t) => !!t.real === rm && t.closed_at).reduce((m, t) => Math.max(m, new Date(t.closed_at).getTime() || 0), 0);
    const semTr = "sem trades fechados" + (lastC ? " · o último fechou há " + hms((Date.now() - lastC) / 1000) : "");
    [24, 12, 6, 1].forEach((h) => { const p = (Wt.periodos || []).find((x) => x.horas === h) || {}, o = "ov" + h + "_";
      kpis("kpis" + h, [["Resultado " + h + " h", sg(p.saldo_sol || 0, ""), p.investido_sol ? pc(p.saldo_sol / p.investido_sol * 100) + " sobre o investido" : semTr, "pnl", "", o + "resultado"],
        ["Trades fechados " + h + " h", String(p.trades || 0), '<span class="up">' + (p.ganhos || 0) + " ganhos</span> · <span class=\"down\">" + (p.perdas || 0) + " perdas</span>", "tr", "", o + "trades"],
        ["Taxa de acerto " + h + " h", p.trades ? f(p.ganhos / p.trades * 100, 0) + "%" : "–", "ganhos " + s4(p.ganhos_sol || 0) + " · perdas " + s4(p.perdas_sol || 0), "hit", "", o + "acerto"],
        ["Traders copiados " + h + " h", String(p.traders || 0), "com trades fechados", "usr", "", o + "traders"]]); });
    $("curveSub").textContent = "SOL · " + (rm ? "real" : "simulado");
    document.querySelectorAll("#rangeSeg button").forEach((b) => b.classList.toggle("on", +b.dataset.r === RANGE));
    kphApply();
    drawCurve(rm ? 0 : Wt.start_sol, rm ? D.real_curve : D.curve);
    renderOps(rm);
    renderCfgStatus();
    mascMood();
  }

  function drawCurve(start, pts) {
    const el = $("curve"); const Wd = el.clientWidth || 600, H = el.clientHeight || 260, P = 54, B = 22;
    pts = (pts || []).map((p) => [new Date(p[0]).getTime(), p[1]]);
    const t0 = Date.now() - RANGE * 86400000;
    const before = pts.filter((p) => p[0] < t0); let base = before.length ? before[before.length - 1][1] : start;
    let S = [[t0, base]].concat(pts.filter((p) => p[0] >= t0)); S.push([Date.now(), S[S.length - 1][1]]);
    if (S.length <= 2 && !pts.length) { el.innerHTML = '<div class="empty" style="padding-top:90px">A carteira começa com ' + s4(start) + " SOL. A linha aparece a partir do primeiro trade fechado.</div>"; $("curveRes").innerHTML = ""; CURVE = null; return; }
    // 0.32.142: a escala segue o período; com a inicial sempre incluída, a linha de 12 h ficava achatada no fundo
    const ys = S.map((p) => p[1]); let lo = Math.min(...ys), hi = Math.max(...ys); if (hi - lo < 0.01) { lo -= 0.005; hi += 0.005; }
    const pad = (hi - lo) * 0.12; lo -= pad; hi += pad;
    const X = (t) => P + ((t - t0) / (Date.now() - t0)) * (Wd - P - 10), Y = (v) => 10 + ((hi - v) / (hi - lo)) * (H - B - 14);
    const up = S[S.length - 1][1] >= base, col = up ? "#22c55e" : "#ef4444";
    let path = ""; S.forEach((p, i) => { const x = X(p[0]).toFixed(1), y = Y(p[1]).toFixed(1); path += i ? " H" + x + " V" + y : "M" + x + " " + y; });
    const grid = [0, 1, 2, 3].map((i) => { const v = lo + ((hi - lo) * i) / 3; return '<line x1="' + P + '" x2="' + Wd + '" y1="' + Y(v) + '" y2="' + Y(v) + '" stroke="#1e1e22"/><text x="4" y="' + (Y(v) + 4) + '" font-size="10.5" fill="#5d5d66" font-family="JetBrains Mono,monospace">' + v.toFixed(3) + "</text>"; }).join("");
    const xl = [0, 0.5, 1].map((k) => { const t = t0 + k * (Date.now() - t0); const d = new Date(t); const lab = RANGE <= 1 ? d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) : d.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" }); return '<text x="' + Math.min(Wd - 40, Math.max(P, X(t) - 16)) + '" y="' + (H - 4) + '" font-size="10.5" fill="#5d5d66">' + lab + "</text>"; }).join("");
    el.innerHTML = '<svg viewBox="0 0 ' + Wd + " " + H + '" preserveAspectRatio="none"><defs><linearGradient id="cg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="' + col + '" stop-opacity=".25"/><stop offset="1" stop-color="' + col + '" stop-opacity="0"/></linearGradient></defs>' + grid +
      '<line x1="' + P + '" x2="' + Wd + '" y1="' + Y(base) + '" y2="' + Y(base) + '" stroke="#5d5d66" stroke-dasharray="3 4" opacity=".6"/>' +
      '<path d="' + path + " V" + (H - B) + " H" + X(t0) + 'Z" fill="url(#cg)"/><path d="' + path + '" fill="none" stroke="' + col + '" stroke-width="2"/>' + xl + '</svg><i class="cline" id="cLine" hidden></i><i class="cdot" id="cDot" hidden></i><div class="ctip" id="cTip" hidden></div>';
    // 0.32.135 (pedido do dono): cada ponto guarda o ganho e a perda somados desde o começo do período mostrado
    let g = 0, l = 0;
    const C = S.map((p, i) => { const d = i ? p[1] - S[i - 1][1] : 0; if (d > 0) g += d; else l += d; return { t: p[0], v: p[1], g, l }; });
    CURVE = { C, base, t0, t1: Date.now(), Wd, P, X, Y, H, B };
    const fim = C[C.length - 1];
    $("curveRes").innerHTML = [["Início", s4(base) + " SOL"], ["Ganhou", sg(fim.g, "")], ["Perdeu", sg(fim.l, "")], ["Agora", s4(fim.v) + " SOL" + (base ? " " + pc((fim.v - base) / base * 100) : "")]].map((x) => "<div><small>" + x[0] + "</small><b>" + x[1] + "</b></div>").join("");
    if (CURVE_X != null) curveTip(CURVE_X);
  }
  let CURVE = null, CURVE_X = null;
  function curveTip(x) {
    const c = CURVE, tip = $("cTip"); if (!c || !tip) return;
    const t = c.t0 + Math.max(0, Math.min(1, (x - c.P) / (c.Wd - c.P - 10))) * (c.t1 - c.t0);
    let i = 0; while (i + 1 < c.C.length && c.C[i + 1].t <= t) i++;
    const p = c.C[i], px = c.X(t);
    tip.innerHTML = "<b>" + esc(new Date(t).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })) + "</b><span>Saldo <b>" + s4(p.v) + " SOL</b></span><span>Ganhou " + sg(p.g, "") + "</span><span>Perdeu " + sg(p.l, "") + "</span><span>Resultado " + sg(p.v - c.base, "") + "</span>";
    tip.hidden = false; $("cLine").hidden = false; $("cDot").hidden = false;
    $("cLine").style.left = px + "px"; $("cLine").style.height = (c.H - c.B) + "px";
    $("cDot").style.left = px + "px"; $("cDot").style.top = c.Y(p.v) + "px";
    tip.style.left = px > c.Wd / 2 ? Math.max(0, px - tip.offsetWidth - 12) + "px" : px + 12 + "px";
  }
  function curveHide() { CURVE_X = null; ["cTip", "cLine", "cDot"].forEach((id) => { if ($(id)) $(id).hidden = true; }); }
  document.addEventListener("pointermove", (e) => { const el = e.target.closest && e.target.closest("#curve"); if (el && CURVE) { const r = el.getBoundingClientRect(); CURVE_X = (e.clientX - r.left) * (CURVE.Wd / r.width); curveTip(CURVE_X); } else if (CURVE_X != null) curveHide(); });
  document.addEventListener("pointerdown", (e) => { const el = e.target.closest && e.target.closest("#curve"); if (el && CURVE) { const r = el.getBoundingClientRect(); CURVE_X = (e.clientX - r.left) * (CURVE.Wd / r.width); curveTip(CURVE_X); } else if (CURVE_X != null) curveHide(); });

  function opTag(kind) {
    return { buy: '<span class="tag buy">Compra</span>', win: '<span class="tag win">Venda c/ lucro</span>', loss: '<span class="tag loss">Venda c/ prejuízo</span>', stop: '<span class="tag stop">Stop</span>',
      trail: '<span class="tag trail">Stop móvel</span>', err: '<span class="tag err">Erro</span>', pause: '<span class="tag pause">Pausado</span>',
      skip: '<span class="tag pause">Real não comprou</span>' }[kind];
  }
  // 0.32.162 (pedido do dono: "por que só a fictícia está funcionando?"): a lista segue o botão FICTÍCIA/REAL. Antes misturava as
  // duas carteiras; no modo REAL mostrava as vendas da fictícia. No REAL entram também as vezes em que a real ficou de fora, com o motivo.
  function renderOps(rm) {
    const out = [];
    (D.trades || []).forEach((t) => {
      if (!!t.real !== rm) return;
      const r = String(t.reason || ""); const k = /stop móvel/.test(r) ? "trail" : /^stop de perda/.test(r) ? "stop" : t.pnl_sol > 0 ? "win" : "loss";
      out.push({ at: t.closed_at, k, real: !!t.real, t: (t.symbol || "?") + " · " + r, m: "copiado de " + shortW(t.wallet, t), amt: sg(t.pnl_sol) + '<div class="m">' + pc(t.pnl_pct) + "</div>", ref: { trade: t }, w: t.wallet });
    });
    (D.feed || []).forEach((e) => {
      const a = String(e.action || ""); let k = null;
      const isReal = /REAL/.test(a) || a === "FICTÍCIA desfeita";
      if (a === "copiou compra" || a === "REAL comprou" || a === "comprou (automático)" || a === "comprou (manual)") k = "buy"; else if (/falhou/.test(a)) k = "err";
      else if (a === "REAL não copiou" || a === "FICTÍCIA desfeita") k = "skip"; else if (/pausad/.test(String(e.reason || ""))) k = "pause";
      if (!k || (k !== "pause" && isReal !== rm)) return;
      out.push({ at: e.at, k, real: k === "pause" ? null : isReal, t: (e.symbol || "?") + " · " + (k === "buy" ? (e.wallet === "manual" ? a : "copiou " + shortW(e.wallet, e)) : e.reason),
        m: (e.wallet === "manual" ? "" : "trader " + shortW(e.wallet, e)) + (e.sol != null && e.wallet !== "manual" ? " · ele usou " + s4(e.sol) + " SOL" : ""), amt: "", ref: { feed: e }, w: e.wallet });
    });
    (D.paused || []).forEach((p) => out.push({ at: p.at, k: "pause", real: null, t: shortW(p.wallet, p) + " · " + (p.reason || "pausado"), m: p.until ? "volta em " + hms(p.until - Date.now() / 1000) : "até você retomar", amt: "", w: p.wallet }));
    out.sort((a, b) => new Date(b.at) - new Date(a.at));
    const L = out.slice(0, rm ? 12 : 9);
    // 0.32.164 (pedido do dono): cada operação com Detalhes (a posição aberta ou o trade fechado) e Resultados do trader. A lista só
    // é redesenhada quando muda (ou a cada 15 s, para o "há X min"): redesenhar a cada 2 s fazia o clique no botão falhar.
    if (Object.keys(OPS_M).length > 300) Object.keys(OPS_M).forEach((k) => delete OPS_M[k]);
    L.forEach((o) => { o.key = [o.at, o.k, o.real, o.t].join("|"); OPS_M[o.key] = o; });
    const sig = rm + "§" + L.map((o) => o.key).join("§");
    if (sig === OPS_SIG.s && Date.now() - OPS_SIG.t < 15000 && $("ops").innerHTML) return;
    OPS_SIG.s = sig; OPS_SIG.t = Date.now();
    const btns = (o) => '<div class="opb">' + (o.ref ? '<button type="button" class="btn sm ghost" data-opdet="' + esc(o.key) + '">Detalhes</button>' : "") +
      thBtn(o.w ? { wallet: o.w, real: o.real } : null) + "</div>";
    $("ops").innerHTML = L.length ? L.map((o) => '<div class="op"><div style="min-width:0"><div class="t">' + esc(o.t) + '</div><div class="m">há ' + agoIso(o.at) + " · " + esc(o.m) + "</div>" + btns(o) + '</div><div><div class="tags">' + opTag(o.k) + (o.real == null ? "" : o.real ? '<span class="tag real">REAL</span>' : '<span class="tag sim">FICTÍCIA</span>') + '</div><div class="amt">' + o.amt + "</div></div></div>").join("")
      : '<div class="empty">' + (rm ? "Nenhuma operação na carteira REAL ainda. O quadro \"A REAL agora\", acima, diz se ela pode comprar e por que ficou de fora." : "Ainda não houve operação. Quando um trader copiado comprar, aparece aqui.") + "</div>";
  }

  const OPS_M = {}, OPS_SIG = { s: "", t: 0 };
  function openOpDet(key) {
    const o = OPS_M[key]; if (!o || !o.ref) return;
    if (o.ref.trade) { openTradeDet(o.ref.trade); return; }
    const e = o.ref.feed, real = !!o.real;
    const same = (x) => x.mint === e.mint && !!x.real === real && (e.wallet === "manual" || !x.wallet || x.wallet === e.wallet);
    const p = (D && D.positions || []).find(same);
    if (p) { POS_DET = POS_DET || { list: D.positions, left: () => "–", soldCell: () => "–", vol: () => "–" }; if (!POS_DET.list.includes(p)) POS_DET.list = D.positions; openPosDet(p.id); return; }
    const t = (D && D.trades || []).find(same) || (D && D.recent_closed || []).find(same);
    if (t) { openTradeDet(t); return; }
    toast(o.k === "skip" || o.k === "err" ? (e.symbol || "?") + ": " + (e.reason || e.action) : "Essa operação já saiu da lista; veja no Histórico.");
  }
  document.addEventListener("click", (e) => { const t = e.target.closest && e.target.closest("[data-opdet]"); if (t) { e.preventDefault(); openOpDet(t.dataset.opdet); } });

  // 0.32.162 (pedido do dono): "A REAL agora" — se a carteira real pode comprar, o que a trava e, nas últimas 6 h, quantas compras a
  // fictícia fez, quantas a real fez e por que a real ficou de fora em cada token. Aparece no modo REAL (Visão geral e Abas de trades).
  const RW = { at: 0, r: null };
  async function loadRealWhy(force) {
    if (!realMode()) { ["rwCard", "abRealWhy"].forEach((id) => { if ($(id)) $(id).hidden = true; }); return; }
    if (!force && Date.now() - RW.at < 30000) { renderRealWhy(); return; }
    RW.at = Date.now();
    const r = await BB.api("/api/pump/real/why", { quiet: true });
    if (r && !r.error) { RW.r = r; renderRealWhy(); }
  }
  function realWhyHtml(r) {
    const extra = [];
    if (W && W.sol != null && r.valor_sol && W.sol < r.valor_sol + 0.005) extra.push("saldo da carteira real (" + s4(W.sol) + " SOL) menor que o valor de cada compra (" + s4(r.valor_sol) + " SOL)");
    const agora = (r.agora || []).concat(extra), ok = !agora.length;
    const last = r.ultima_real_t ? "última compra REAL há " + hms(Date.now() / 1000 - r.ultima_real_t) : "nenhuma compra REAL registrada";
    const top = (r.motivos || []).slice(0, 4);
    return '<div class="rw-h ' + (ok ? "ok" : "bad") + '"><b>' + (ok ? "✓ A REAL pode comprar agora" : "✗ A REAL não está comprando agora") + "</b>" +
      (ok ? '<span class="muted small">espelho ' + (r.espelho ? "ligado" : "desligado") + (r.exata ? " · cópia exata ligada" : "") + " · " + r.abertas + " de " + r.max_abertas + " posições reais · perda de hoje " + s4(r.perda_hoje) + (r.max_perda ? " de " + s4(r.max_perda) : "") + " SOL</span>"
        : "<ul>" + agora.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul>") + "</div>" +
      '<div class="rw-n">Últimas ' + r.horas + " h: <b>" + r.compras_ficticia + "</b> compras na FICTÍCIA · <b>" + r.compras_real + "</b> na REAL · <b>" + r.nao_copiou_real + "</b> vezes a REAL ficou de fora · " + last + "</div>" +
      (top.length ? '<ul class="rw-m">' + top.map((g) => "<li><b>" + g.n + "×</b> " + esc(g.motivo) + (g.tokens.length ? ' <small class="muted">(' + g.tokens.map(esc).join(", ") + ")</small>" : "") + "</li>").join("") + "</ul>" : "") +
      ((r.itens || []).length ? '<button type="button" class="btn sm" data-rwall="1">Ver cada token</button>' : "");
  }
  function renderRealWhy() {
    const r = RW.r, show = !!r && realMode();
    ["rwCard", "abRealWhy"].forEach((id) => { const el = $(id); if (!el) return; el.hidden = !show; if (show) { const h = realWhyHtml(r); if (el.dataset.h !== h) { el.dataset.h = h; el.innerHTML = h; } } });
  }
  function openRealWhy() {
    const r = RW.r; if (!r) return;
    const tip = (m) => { const g = (r.motivos || []).find((x) => x.motivo === String(m).slice(0, 160)); return g && g.dica ? "<small>" + esc(g.dica) + "</small>" : ""; };
    ovShow("Por que a REAL ficou de fora", "últimas " + r.horas + " h · do mais novo para o mais antigo", '<div class="tbl-wrap"><table id="ovRW" class="daytbl"></table></div>');
    table("ovRW", ["Quando", "Token", "O que houve", "Motivo"], (r.itens || []).map((x) => [dt(x.at), x.mint ? pfM(x.mint, x.token) : esc(x.token || "?"), esc(x.acao), esc(x.motivo) + tip(x.motivo)]), "Nada nas últimas horas.");
  }
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest("[data-rwall]")) openRealWhy(); });

  function renderCfgStatus() {
    const c = cfg(), R = D.real || {}, n = (v) => (v == null ? "–" : f(v, v % 1 ? 2 : 0));
    const it = [["Execução REAL", R.enabled ? "compra " + n(c.pump_real_max_sol) + " SOL" : "—", st(R.enabled, 1)], ["Cópia automática", (D.followed || []).length + " traders", st(D.copy_enabled)],
      ["Fictício: valor por cópia", n(c.pump_copy_sol) + " SOL", ""], ["Esperar antes de copiar", c.pump_copy_delay_s > 0 ? n(c.pump_copy_delay_s) + " s" : "na hora", st(c.pump_copy_delay_s > 0)],
      ["Fora da pump.fun (fictício)", "pool ≥ $" + n(c.pump_other_min_liq_usd), st(c.pump_copy_other)], ["Fora da pump.fun (real)", "via Jupiter", st(c.pump_copy_other_real, 1)],
      ["Segurar até lucro", "após taxas", st(c.pump_hold_until_profit)], ["Stop móvel", "+" + n(c.pump_trail_start_pct) + "% · −" + n(c.pump_trail_dist_pct) + " pts · " + n(c.pump_trail_fast_s) + " s", st(c.pump_trail_enabled)],
      ["Stop de perda", "−" + n(c.pump_stop_pct) + "%", st(c.pump_stop_pct > 0)], ["Pausa automática", n(c.pump_autopause_stops) + " stops/24 h → " + n(c.pump_autopause_hours) + " h", st(c.pump_autopause_stops > 0 && c.pump_autopause_hours > 0)],
      ["Traders pausados", String((D.paused || []).length), ""], ["Tempo máximo", n(c.pump_max_hold_h) + " h", st(c.pump_max_hold_h > 0)], ["Alvo fixo", c.pump_tp_pct > 0 ? "+" + n(c.pump_tp_pct) + "%" : "—", st(c.pump_tp_pct > 0)],
      ["Acerto mínimo do trader", "> " + n(c.pump_min_winrate) + "%", st(c.pump_min_winrate > 0)], ["Trades mínimos do trader", "≥ " + n(c.pump_lb_min_trades), st(c.pump_lb_min_trades > 0)],
      ["Saldo mínimo do trader", "$" + n(c.pump_min_wallet_usd), st(c.pump_min_wallet_usd > 0)], ["Compra mínima do trader", n(c.pump_min_trader_sol) + " SOL", st(c.pump_min_trader_sol > 0)],
      ["Market cap mínimo", "$" + n(c.pump_min_mcap_usd), st(c.pump_min_mcap_usd > 0)], ["Volume 1 h mínimo", "$" + n(c.pump_min_vol_h1_usd), st(c.pump_min_vol_h1_usd > 0)],
      ["Negociações 1 h mínimas", n(c.pump_min_txns_h1), st(c.pump_min_txns_h1 > 0)], ["10 maiores carteiras máx.", n(c.pump_max_top10_pct) + "%", st(c.pump_max_top10_pct > 0)], ["Venda em partes", c.pump_tp1_on && c.pump_tp1_pct > 0 ? "+" + n(c.pump_tp1_pct) + "% → " + n(c.pump_tp1_frac_pct) + "%" : "OFF", st(c.pump_tp1_on && c.pump_tp1_pct > 0)],
      ["Sair antes da graduação", c.pump_curve_exit_on && c.pump_curve_exit_pct > 0 ? "curva " + n(c.pump_curve_exit_pct) + "%" : "OFF", st(c.pump_curve_exit_on && c.pump_curve_exit_pct > 0)],
      ["Pressão de compra mín.", c.pump_buy_pressure_on && c.pump_min_buy_pressure_pct > 0 ? n(c.pump_min_buy_pressure_pct) + "%" : "OFF", st(c.pump_buy_pressure_on && c.pump_min_buy_pressure_pct > 0)],
      ["Velocidade mín. da curva", c.pump_curve_speed_on && c.pump_min_curve_speed > 0 ? n(c.pump_min_curve_speed) + "%/min" : "OFF", st(c.pump_curve_speed_on && c.pump_min_curve_speed > 0)],
      ["Token já graduado", c.pump_skip_graduated ? "não copia" : "copia", st(!!c.pump_skip_graduated)],
      ["Valor conforme o trader", c.pump_size_by_trader ? "ligado" : "desligado", st(!!c.pump_size_by_trader)],
      ["Preço subiu desde o trader (máx.)", c.pump_chase_on && c.pump_max_chase_pct > 0 ? n(c.pump_max_chase_pct) + "%" : "OFF", st(c.pump_chase_on && c.pump_max_chase_pct > 0)], ["Risco do token máx.", c.pump_risk_check ? n(c.pump_max_risk_score) + "/10" : "não checa", st(!!c.pump_risk_check)],
      ["Compra automática", c.pump_auto_on ? [c.pump_auto_boost ? "boost" : "", c.pump_auto_chance ? "chance alta" : ""].filter(Boolean).join(" + ") || "sem regra" : "desligada", st(!!c.pump_auto_on)],
      ["Lista negra", c.pump_blacklist_on ? "não copia" : "desligada", st(!!c.pump_blacklist_on)], ["Telegram", c.pump_tg_on ? (c.pump_tg_all ? "tudo" : "só importantes") : "desligado", st(!!c.pump_tg_on)],
      ["Sair quando o dev vende", c.pump_exit_dev_sell ? "ligado" : "desligado", st(!!c.pump_exit_dev_sell)], ["Sair quando gradua", c.pump_exit_migrate ? "ligado" : "desligado", st(!!c.pump_exit_migrate)],
      ["Sair com pressão virando", c.pump_exit_pressure_on ? "< " + n(c.pump_exit_pressure_pct) + "%" : "OFF", st(!!c.pump_exit_pressure_on)], ["Sair com outras vendendo", c.pump_exit_kol_on ? n(c.pump_exit_kol_n) + " carteiras" : "OFF", st(!!c.pump_exit_kol_on)],
      ["Nota mínima", c.pump_score_min_on ? n(c.pump_score_min) : "OFF", st(!!c.pump_score_min_on)], ["Valor pela nota", c.pump_size_by_score ? "ligado" : "desligado", st(!!c.pump_size_by_score)],
      ["Pausa por perdas seguidas", c.pump_streak_on ? n(c.pump_streak_n) + " → " + n(c.pump_streak_h) + " h" : "OFF", st(!!c.pump_streak_on)], ["Mercado frio", c.pump_cold_on ? "< " + n(c.pump_cold_wr) + "%" : "OFF", st(!!c.pump_cold_on)],
      ["Posições máx.", "fictício " + n(c.pump_max_open) + " · real " + n(c.pump_real_max_open), ""], ["Perda máx. no dia (real)", n(c.pump_real_daily_loss_sol) + " SOL", st(c.pump_real_daily_loss_sol > 0)], ["Período do top", n(c.pump_lb_days) + " dias", ""]];
    // opções da tela "Opções novas de cópia" (menu Usar ou descartar) só aparecem para o admin (0.17.3)
    const NOVAS = ["Compra automática", "Lista negra", "Telegram", "Sair quando o dev vende", "Sair quando gradua", "Sair com pressão virando", "Sair com outras vendendo", "Nota mínima", "Valor pela nota", "Pausa por perdas seguidas", "Mercado frio", "Venda em partes", "Sair antes da graduação", "Pressão de compra mín.", "Velocidade mín. da curva", "Token já graduado", "Valor conforme o trader", "Preço subiu desde o trader (máx.)", "Risco do token máx."];
    $("cfgS").innerHTML = it.filter((x) => (ME && ME.role === "admin") || !NOVAS.includes(x[0])).map((x) => '<div><span class="k">' + x[0] + '</span><span class="v">' + esc(x[1]) + x[2] + "</span></div>").join("");
  }

  // ------------------------------------------------------------------ top traders
  const ST = { online: '<span class="tag win">● online</span>', inativo: '<span class="tag pause">● inativo</span>', "sem atividade": '<span class="tag neutral">○ sem atividade</span>', robô: '<span class="tag loss">robô</span>' };
  function stat(a, last) {
    a = a || {};
    if (a.status === "sem atividade" && last) { const s = (Date.now() - last) / 1000; return (s < 600 ? ST.online : s < 86400 ? ST.inativo : ST["sem atividade"]) + "<small>último trade há " + hms(s) + "</small>"; }
    return (ST[a.status] || "–") + (a.bot_reason ? "<small>" + esc(a.bot_reason) + "</small>" : a.last ? "<small>tx há " + agoT(a.last) + (a.pump_last ? " · pump há " + agoT(a.pump_last) : "") + "</small>" : "");
  }
  // 0.32.204 (pedido do dono): aba "Copiados manualmente" = toda a lista manual da conta, com a origem de cada carteira
  function renderManual() {
    if (!$("tMan")) return;
    const M = ((D && D.manual) || []).map(String), A = bdAddedGet(), names = D.wallet_names || {};
    const fol = {}; (D.followed || []).forEach((r) => { fol[r.wallet] = r; });
    const pau = {}; (D.paused || []).forEach((r) => { pau[r.wallet] = r; });
    const n = { on: 0, off: 0, p: 0 };
    const rows = M.map((w) => {
      const r = fol[w] || {}, a = r.act || {}, p = pau[w], cp = r.copied, lbn = (r.lb || {}).name || names[w];
      const orig = A[w] ? '<span class="tag neutral">de ' + esc(A[w].de) + "</span><small>Copiar também · " + dt(A[w].t) + "</small>"
        : r.ia_sim ? '<span class="tag pause">IA · estudo</span><small>só fictícia</small>' : '<span class="tag neutral">você</span>';
      const on = a.status === "online";
      const st = p ? '<span class="tag pause">⏸ Pausado</span><small>' + esc(p.reason || "") + "</small>" : on ? '<span class="tag win">Copiando · ativo</span>' : '<span class="tag neutral">Copiando · inativo</span>';
      if (p) n.p++; else if (on) n.on++; else n.off++;
      return [pfW(w, r) + (lbn ? "<small>" + esc(lbn) + "</small>" : ""), orig, st, a.last ? "há " + agoT(a.last) : '<span class="dim">nenhuma desde a conexão</span>',
        cp ? sg(cp.pnl_sol) + "<small>" + cp.n + " trades</small>" : '<span class="dim">–</span>',
        (p ? btn("Retomar", "w", { a: "resume", w: w }, "tgl on") : btn("Pausar", "w", { a: "pause", w: w })) + " " + btn("Tirar", "w", { a: "remove", w: w })];
    });
    $("manSub").textContent = M.length + " carteiras · " + n.on + " ativas agora · " + n.off + " inativas · " + n.p + " pausadas";
    table("tMan", ["Carteira", "Origem", "Situação", "Última transação", "Copiado", "Ações"], rows, "Nenhuma carteira na sua lista manual. Cole o endereço acima e clique em Adicionar carteira.");
  }
  let LBOFF = "copiados";            // quadro "Traders inativos": copiados (padrão) ou todos do ranking
  function renderTraders() {
    const c = cfg(), L = D.leaderboard || [], ls = D.lb_status || {};
    document.querySelectorAll("#lbDays button").forEach((b) => b.classList.toggle("on", +b.dataset.d === +(c.pump_lb_days || 7)));
    $("lbKey").hidden = !!ls.key_set;
    $("lbSub").textContent = ls.key_set ? L.length + " traders · Solana Tracker (app pump.fun)" + (ls.own_key === false ? " · usando a chave do sistema (visualização)" : "") + (ls.at ? " · atualizado há " + agoIso(ls.at) : "") + " · copiando pelo " + (ls.source || "") : "precisa da chave grátis da Solana Tracker";
    // 0.32.43 (pedido do dono): aqui só os traders ATIVOS (online); os inativos ficam no quadro "Traders inativos" mais abaixo
    const lbRow = (r) => [String(r.rank), pfW(r.wallet, r) + (r.name ? "<small>" + esc(r.name) + "</small>" : ""), stat(r.act, r.last_trade),
      r.wallet_usd == null ? '<span class="dim">…</span>' : usd(r.wallet_usd), usdS(r.realized_usd), r.roi == null ? "–" : pc(r.roi, 0), r.winrate == null ? "–" : f(r.winrate, 0) + "%", r.trades == null ? "–" : String(r.trades), r.tokens == null ? "–" : String(r.tokens), r.days_active == null ? "–" : String(r.days_active), r.last_trade ? agoIso(r.last_trade) : "–",
      r.paused ? '<span class="tag pause">Pausado</span>' : r.followed ? '<span class="tag win">Copiando</span>' : r.eligible ? (c.pump_only_online && !r.online ? '<span class="tag pause">Apto · fora (inativo)</span>' : '<span class="tag neutral">Apto</span>') : '<span class="dim" style="white-space:normal;display:block;max-width:260px">' + esc((r.flags || []).join(" · ")) + "</span>",
      r.paused ? btn("Retomar", "w", { a: "resume", w: r.wallet }, "tgl on") : r.followed ? btn("Pausar", "w", { a: "pause", w: r.wallet }) : r.manual ? "" : btn("Copiar", "w", { a: "add", w: r.wallet })];
    const LBCOLS = ["#", "Trader", "Status", "Saldo", "Lucro", "ROI", "Acerto", "Trades", "Tokens", "Dias", "Último trade", "Situação", ""];
    const isOn = (r) => !!r.online && !((r.act || {}).status === "robô");
    const LA = L.filter(isOn), LO = L.filter((r) => !isOn(r));
    table("tLb", LBCOLS, LA.map(lbRow),
      ls.key_set ? (ls.error ? '<span class="down">Erro da Solana Tracker: ' + esc(ls.error) + "</span>" : (L.length ? "Nenhum trader do ranking está ativo agora (negociou nos últimos " + (c.pump_online_min || 10) + " min). Os inativos estão no quadro abaixo; assim que algum voltar a negociar, ele aparece aqui." : BB.loader("Buscando o ranking"))) : "A lista aparece assim que a chave da Solana Tracker for salva.");
    const Fall = D.followed || [], fOff = Fall.filter((r) => ((r.act || {}).status !== "online") && !(L.find((x) => x.wallet === r.wallet && x.online)));
    const topA = LA.filter((r) => r.top_active).length, nTop = c.pump_top_n || 10;
    $("lbAct").innerHTML = '<span class="tag win">● ' + LA.length + " ativos agora</span> " + '<span class="tag neutral">copiando ' + topA + " de " + nTop + " vagas dos top ativos</span> " +
      (LO.length || fOff.length ? '<button class="btn sm chip" data-lboff="1">' + LO.length + " inativos no ranking · " + fOff.length + " copiados inativos ↓</button>" : "") + (c.pump_only_online ? "" : ' <span class="tag pause">"Só copiar traders online" está desligado</span>');
    // quadro dos inativos: copiados que estão inativos (padrão) ou todos os inativos do ranking
    document.querySelectorAll("#lbOffSeg button").forEach((b) => b.classList.toggle("on", b.dataset.off === LBOFF));
    $("lbOffSub").textContent = LBOFF === "copiados" ? fOff.length + " carteiras copiadas sem negociar nos últimos " + (c.pump_online_min || 10) + " min · manuais, do estudo e quem ainda tem posição aberta continuam copiadas" : LO.length + " traders do ranking inativos agora · voltam para a lista de cima quando negociarem";
    if (LBOFF === "copiados") table("tLbOff", ["Carteira", "Origem", "Última transação", "Lucro (top)", "Copiado", "Por que ainda copia", "Ações"], fOff.map((r) => { const a = r.act || {}, lb = r.lb || {}, cp = r.copied, held = (D.positions || []).some((p) => p.wallet === r.wallet);
        return [pfW(r.wallet, r), r.manual ? (r.ia_sim ? '<span class="tag pause">Manual · IA · só fictícia</span>' : '<span class="tag pause">Manual</span>') : '<span class="tag neutral">' + esc(r.source || "") + "</span>",
          a.last ? "há " + agoT(a.last) : '<span class="dim">nenhuma desde a conexão</span>', lb.realized_usd != null ? usdS(lb.realized_usd) : "–", cp ? sg(cp.pnl_sol) + "<small>" + cp.n + " trades</small>" : '<span class="dim">–</span>',
          held ? "tem posição aberta (para copiar a venda)" : r.manual ? "carteira manual (você ou a IA adicionou)" : "–",
          (r.manual ? btn("Tirar", "w", { a: "remove", w: r.wallet }) + " " : "") + btn("Pausar", "w", { a: "pause", w: r.wallet })]; }), "Nenhuma carteira copiada está inativa.");
    else table("tLbOff", LBCOLS, LO.map(lbRow), "Nenhum trader do ranking está inativo.");
    $("lbNote").innerHTML = (ls.error && ls.key_set && L.length ? '<span class="down">Erro da Solana Tracker: ' + esc(ls.error) + "</span><br>" : "") + "Ranking por lucro realizado em US$ no período. Os " + (c.pump_top_n || 10) + " melhores aptos e ATIVOS são copiados, em vagas próprias (as carteiras manuais não tiram essas vagas). Só copia quem tem acerto ACIMA de " + (c.pump_min_winrate || 50) + "% e pelo menos " + (c.pump_lb_min_trades || 0) + " trades no período. Robôs, devs de token e corretoras ficam de fora. " + (c.pump_only_online ? "Só copia quem está ONLINE (negociou nos últimos " + (c.pump_online_min || 10) + " min): a cada 10 min quem ficou inativo sai e entra o melhor do top que estiver online. " : "") + "O ranking é consultado a cada 10 min.";
    const F = (D.followed || []).filter((r) => !fOff.includes(r));
    $("folSub").textContent = F.length + " ativas agora" + (fOff.length ? " · " + fOff.length + " copiadas inativas no quadro Traders inativos" : "") + ((D.paused || []).length ? " · " + D.paused.length + " pausadas" : "") + " · manuais primeiro";
    table("tFol", ["#", "Carteira", "Origem", "Status", "Última transação", "Trades pump.fun", "Fora da pump.fun", "Lucro (top)", "Copiado", "Ações"],
      F.map((r, i) => { const cp = r.copied, a = r.act || {}, lb = r.lb || {}; return [String(i + 1), pfW(r.wallet, r), (r.manual ? (r.ia_sim && !r.prova ? '<span class="tag pause" title="Aprovada pelo estudo automático: copiada só na carteira fictícia">Manual · IA · só fictícia</span>' : '<span class="tag pause">Manual</span>') : r.source === "leaderboard" ? '<span class="tag win">Top #' + lb.rank + "</span>" : '<span class="tag neutral">Ranking próprio</span>') + (r.prova ? ' <span class="tag pause" title="Sem cópia fictícia com lucro nas últimas 24 h: copia só na fictícia até uma fechar com lucro; depois vai também para a REAL">só fictícia até dar lucro</span>' : ""),
        (ST[a.status] || "–") + (a.bot_reason ? "<small>" + esc(a.bot_reason) + "</small>" : a.tx_min ? "<small>" + a.tx_min + " tx/min</small>" : ""), a.last ? "há " + agoT(a.last) + (a.pump_last ? "<small>pump.fun há " + agoT(a.pump_last) + "</small>" : "") : '<span class="dim">nenhuma desde a conexão</span>',
        String(a.pump || 0), a.other ? a.other + " tx<small>" + (r.other_copied || 0) + " de token · " + (r.ignored || 0) + " ignoradas</small>" : "0", lb.realized_usd != null ? usdS(lb.realized_usd) + "<small>" + (lb.winrate != null ? f(lb.winrate, 0) + "% acerto" : "") + "</small>" : "–",
        cp ? sg(cp.pnl_sol) + "<small>" + cp.n + " trades</small>" : '<span class="dim">–</span>',
        (r.manual ? btn("Tirar", "w", { a: "remove", w: r.wallet }) + " " : "") + btn("Pausar", "w", { a: "pause", w: r.wallet }) + " " + btn("Banir", "w", { a: "ban", w: r.wallet }, "tgl off")]; })
        .concat((D.paused || []).map((r) => { const a = r.act || {}, lb = r.lb || {}, cp = r.copied; return ["–", pfW(r.wallet, r), '<span class="tag pause">⏸ Pausado</span>', ST[a.status] || "–", esc(r.reason || "") + "<small>" + (r.until ? "volta em " + hms(r.until - Date.now() / 1000) : "até você retomar") + "</small>", "–", "–", lb.realized_usd != null ? usdS(lb.realized_usd) : "–", cp ? sg(cp.pnl_sol) : "–", btn("Retomar", "w", { a: "resume", w: r.wallet }, "tgl on")]; })),
      fOff.length ? "Nenhuma carteira copiada está ativa agora. As " + fOff.length + " copiadas inativas estão no quadro Traders inativos, logo abaixo." : "Nenhum trader copiado ainda — salve a chave da Solana Tracker ou adicione uma carteira manual.");
    renderManual();
    // monitor
    document.querySelectorAll("#monSeg button").forEach((b) => b.classList.toggle("on", b.dataset.f === MONF));
    const RP = D.rpc || {}, Lv = (D.live || []).filter((e) => MONF === "all" || e.kind === MONF);
    $("monSub").innerHTML = (RP.ws ? '<span class="up">● conectado</span>' : '<span class="down">● desconectado</span>') + " · " + Fall.length + " carteiras · " + (D.live || []).length + " eventos";
    table("tMon", MON_H, Lv.map(monRow), Fall.length ? "Aguardando a próxima compra ou venda dos traders copiados…" : "Nenhum trader copiado ainda.");
    table("tTP", ["Trader", "Token", "Investiu", "Preço médio", "Agora", "Variação", "Valor", "Mcap", "Segurando há"], (D.trader_pos || []).map((p) => [pfW(p.wallet, p), pfM(p.mint, p.symbol) + (p.dev ? ' <span class="tag pause" title="Esta carteira CRIOU o token: o valor é a compra do criador no lançamento. O robô não copia lançamentos, só compras em tokens que já existem.">criou o token</span>' : ""), s4(p.invested_sol) + " SOL", ex(p.avg_price), ex(p.price), pc(p.chg_pct), p.value_sol == null ? "–" : s4(p.value_sol) + " SOL", p.mcap_sol == null ? "–" : f(p.mcap_sol, 0) + " SOL", hms(p.held_s)]),
      "Nenhuma posição aberta vista ainda (aparece quando um trader copiado compra).");
    // ranking próprio
    const rr = D.ranking || [];
    $("rkSub").textContent = rr.length + " carteiras com ≥ " + c.pump_min_closed + " tokens fechados em " + (c.pump_rank_hours || 24) + " h";
    table("tRk", ["Carteira", "Lucro 24h", "Acerto", "Segura", "Trades/h", "Abertos", "Situação", ""], rr.slice(0, 40).map((r) => [pfW(r.wallet, r), sg(r.pnl_sol), f(r.winrate, 0) + "% (" + r.wins + "/" + r.closed + ")", hms(r.hold_s), String(r.trades_h), String(r.open),
      r.followed ? '<span class="tag win">Copiando</span>' : r.eligible ? '<span class="tag neutral">Apta</span>' : '<span class="dim">' + esc((r.flags || []).join(" · ")) + "</span>", r.followed ? "" : btn("Copiar", "w", { a: "add", w: r.wallet })]),
      "O ranking próprio enche com o tempo (ele precisa ver os trades de todos os tokens novos).");
    $("rkNote").innerHTML = (D.paid_stream ? "" : "<b>Sem dados:</b> o ranking próprio precisa ver os trades de todos os tokens novos, e a PumpPortal cobra por isso. Por isso o bot copia pelos Top traders acima. ") + "Filtros: acerto ≥ " + c.pump_min_winrate + "%, segura ≥ " + c.pump_min_hold_s + " s (abaixo disso é robô sniper), até " + c.pump_max_trades_h + " trades/h, sem dev." +
      ((D.banned || []).length ? "<br>Banidas: " + D.banned.map((w) => pfW(w) + " " + btn("liberar", "w", { a: "unban", w: w })).join(" · ") : "");
  }

  // ------------------------------------------------------------------ posições / histórico / feed
  // ------------------------------------------------------------------ card de posição (0.32.40)
  const POS_OPEN = new Set();          // "Mais detalhes" abertos continuam abertos quando a tela atualiza (a cada 2 s)
  document.addEventListener("toggle", (e) => { const d = e.target; if (d && d.classList && d.classList.contains("pc-more")) { if (d.open) POS_OPEN.add(d.dataset.pid); else POS_OPEN.delete(d.dataset.pid); } }, true);
  function posSpark(p) {
    const pts = (p.snaps || []).filter((x) => x.chg != null).map((x) => [x.min, x.chg]);
    const open = p.open_t || (p.opened_at ? new Date(p.opened_at).getTime() / 1000 : null);
    if (open && p.chg_pct != null) pts.push([(Date.now() / 1000 - open) / 60, p.chg_pct]);
    if (pts.length < 2) return "";
    pts.unshift([0, 0]);
    const W = 96, H = 30, x0 = pts[0][0], x1 = pts[pts.length - 1][0] || 1, ys = pts.map((q) => q[1]);
    let lo = Math.min(0, ...ys), hi = Math.max(0, ...ys); if (hi - lo < 1) hi = lo + 1;
    const X = (v) => ((v - x0) / (x1 - x0 || 1)) * (W - 2) + 1, Y = (v) => H - 2 - ((v - lo) / (hi - lo)) * (H - 4);
    const d = pts.map((q, k) => (k ? "L" : "M") + X(q[0]).toFixed(1) + " " + Y(q[1]).toFixed(1)).join(" ");
    return '<svg class="pc-spark ' + ((p.chg_pct || 0) >= 0 ? "up" : "down") + '" viewBox="0 0 ' + W + " " + H + '" aria-hidden="true"><line x1="0" x2="' + W + '" y1="' + Y(0).toFixed(1) + '" y2="' + Y(0).toFixed(1) + '"/><path d="' + d + '"/></svg>';
  }
  // 0.32.427 (pedido do dono): no card, ao vivo — tempo no positivo × negativo, stop por tempo e dados do BOOST
  function posLive(p) {
    const z = p.sinal_now, r = p.bm_tneg, b = p.bm, st = (k, v, w) => "<div" + (w ? ' class="wide"' : "") + "><dt>" + k + "</dt><dd>" + v + "</dd></div>";
    const it = [];
    if (z) {
      it.push(st("Positivo × negativo", '<span class="up">+ ' + hms(z.pos_s || 0) + '</span> · <span class="down">− ' + hms(z.neg_s || 0) + "</span>"));
      it.push(st("Agora", (z.agora === "positivo" ? '<span class="up">positivo</span>' : '<span class="down">negativo' + (z.seguidos_s ? " há " + hms(z.seguidos_s) : "") + "</span>") +
        ' <span class="dim">· ' + (z.trocas || 0) + " troca(s)</span>"));
    }
    if (r) {
      const arm = p.bm_tneg_why ? '<span class="down">armado</span> <span class="dim">· ' + esc(p.bm_tneg_why) + "</span>"
        : [r.sum_s ? "somado " + hms((z && z.neg_s) || 0) + " / " + hms(r.sum_s) : null, r.streak_s ? "seguidos " + hms((z && z.seguidos_s) || 0) + " / " + hms(r.streak_s) : null].filter(Boolean).join(" · ");
      it.push(st("Stop por tempo (−" + f(r.stop, 0) + "%)", arm || "–", true));
    }
    if (b) {
      const g = b.growth_pct;
      it.push(st("BOOST", f(b.progress || 0, 0) + "%" + (b.faltam_s ? ' <span class="dim">· faltam ' + hms(b.faltam_s) + "</span>" : ' <span class="dim">· acabou</span>')));
      it.push(st("Compras × vendas 5 min", b.buys_m5 == null ? "–" : (b.buys_m5 || 0) + " × " + (b.sells_m5 || 0)));
      it.push(st("Compras no último minuto", g == null ? "–" : '<span class="' + (g >= 0 ? "up" : "down") + '">' + (g >= 0 ? "▲ +" : "▼ ") + f(g, 1) + "%</span>"));
      const tk = b.track || {};
      it.push(st("Desde a migração", tk.now_pct == null ? "–" : "agora " + pc(tk.now_pct) + ' <span class="dim">· topo ' + pc(tk.top_pct) + " · queda do topo " + pc(tk.dump_pct) + "</span>", true));
    }
    return it.length ? '<p class="pc-lbl">Ao vivo</p><dl class="pc-grid pc-live">' + it.join("") + "</dl>" : "";
  }
  function posCard(p, c) {
    const open = p.open_t || (p.opened_at ? new Date(p.opened_at).getTime() / 1000 : null), now = Date.now() / 1000;
    const chg = p.chg_pct, pnl = p.pnl_now_sol, up = (pnl != null ? pnl : chg || 0) >= 0;
    // regras que valem nesta posição (as dela; senão as gerais da conta)
    const stopV = p.stop_pct != null ? p.stop_pct : c.pump_stop_pct, stopOff = !!p.off_stop || !stopV;
    const trOn = (p.trail_on != null ? p.trail_on : c.pump_trail_enabled) && !p.off_trail;
    const trS = p.trail_start != null ? p.trail_start : c.pump_trail_start_pct, trD = p.trail_dist != null ? p.trail_dist : c.pump_trail_dist_pct;
    const tp1 = p.tp1_pct != null ? p.tp1_pct : (c.pump_tp1_on ? c.pump_tp1_pct : null), tp1F = p.tp1_frac != null ? (p.tp1_frac <= 1 ? p.tp1_frac * 100 : p.tp1_frac) : c.pump_tp1_frac_pct;
    const tpV = p.tp_pct != null ? p.tp_pct : c.pump_tp_pct;
    // 0.32.218 (pedido do dono: "onde esses botões são configurados?"): diz de onde vem cada regra e se o OFF é só desta posição
    const own = p.stop_pct != null || p.trail_on != null || p.tp1_pct != null || p.trail_start != null;
    const abaR = ABAS_TR.find((a) => a[0] === p.aba), srcTela = own ? (abaR ? abaR[3] : p.aba === "Botão Comprar" ? "base" : "carteiras") : "carteiras";
    const srcNome = own ? "regras da aba " + (p.aba || "de origem") + " (gravadas na posição quando ela abriu)" : "Carteiras → Regras (configuração de cópia)";
    const offWhy = (soPos) => soPos ? "desligado só nesta posição" : "desligado na configuração · " + (own ? "aba " + (p.aba || "de origem") : "Carteiras → Regras");
    // faixa: stop (esquerda) … 0 … alvo (direita), com o agora e o pico
    const lo = stopOff ? Math.min(-50, (p.worst_pct || 0) * 1.1) : -stopV;
    const hi = Math.max(tpV || 0, tp1 || 0, trS || 0, p.sg_nivel || 0, (p.best_pct || 0) * 1.1, (chg || 0) * 1.1, 30);
    const at = (v) => Math.max(0, Math.min(100, ((v - lo) / (hi - lo)) * 100)).toFixed(1);
    const range = chg == null ? "" : '<div class="pc-range" title="faixa entre o stop de perda e o alvo; ● = agora, ▲ = pico">' +
      '<div class="pc-bar"><span class="pc-zero" style="left:' + at(0) + '%"></span>' +
      (p.trail_exit != null ? '<span class="pc-trx" style="left:' + at(p.trail_exit) + '%" title="stop móvel: sai em +' + f(p.trail_exit, 1) + '%"></span>' : "") +
      (p.best_pct != null ? '<span class="pc-peak" style="left:' + at(p.best_pct) + '%" title="pico ' + f(p.best_pct, 1) + '%"></span>' : "") +
      '<span class="pc-now ' + (chg >= 0 ? "up" : "down") + '" style="left:' + at(chg) + '%"></span></div>' +
      '<div class="pc-rl"><span>' + (stopOff ? "sem stop" : "stop −" + f(stopV, 0) + "%") + "</span><span>" + (p.sg_nivel != null ? "stop de ganho +" + f(p.sg_nivel, 0) + "%" : tpV ? "alvo +" + f(tpV, 0) + "%" : p.best_pct != null ? "pico " + pc(p.best_pct) : "") + "</span></div></div>";
    // tempo de saída
    const h = p.hold_s, rest = h != null && open ? h - (now - open) : null;
    const leftTxt = h == null || !open ? "–" : h >= 3e8 ? '<b class="up">sem limite</b>' : rest > 0 ? "<b>" + hms(rest) + "</b>" : '<b class="down">vencido · saindo</b>';
    const sw = (regra, off) => btn(off ? "OFF" : "ON", "prule", { id: p.id, regra: regra, on: off ? 1 : 0 }, "tgl sw " + (off ? "off" : "on"));
    const rule = (nome, val, ctl) => '<div class="pc-rule"><div><b>' + nome + "</b><small>" + val + "</small></div>" + ctl + "</div>";
    const tags = (p.real ? '<span class="tag real">REAL</span>' : '<span class="tag sim">FICTÍCIA</span>') + (p.hold_profit ? ' <span class="tag pause" title="desde ' + esc(dt(p.hold_since)) + '">Segurando até lucro</span>' : "") + (p.selling ? ' <span class="tag pause">Vendendo…</span>' : "") +
      // 0.32.160 (cópia exata): a fictícia espera a real comprar ou vender e acompanha o resultado dela
      (p.exit_wait ? ' <span class="tag pause" title="a saída acontece quando a compra real confirmar">Esperando a compra REAL</span>' : "") +
      (p.exit_follow ? ' <span class="tag pause" title="sai no mesmo preço que a venda real conseguir">Saindo junto com a REAL</span>' : "") + (p.trail_peak != null ? ' <span class="tag trail">Stop móvel armado</span>' : "");
    const st = (k, v) => "<div><dt>" + k + "</dt><dd>" + v + "</dd></div>";
    const v = p.vol || {};
    const sells = (p.sells || []).map((x) => "<li>" + dt(x.at) + " · " + f((x.frac || 0) * 100, 0) + "% · " + s4(x.sol) + " SOL" + (x.why ? " · " + esc(x.why) : "") + "</li>").join("");
    const id = String(p.id);
    return '<article class="pcard ' + (up ? "is-up" : "is-down") + (p.real ? " is-real" : "") + '" data-pid="' + esc(id) + '">' +
      '<header class="pc-h"><div class="pc-tk">' + pfM(p.mint, p.symbol) + " " + tags + '</div><button class="btn sm ghost" data-posdet="' + esc(id) + '">Detalhes</button>' +
      '<div class="pc-sub">' + pfW(p.wallet, p) + ' · aberta há <b>' + agoIso(p.opened_at) + "</b></div>" + (thBtn(p) ? '<div class="pc-th">' + thBtn(p) + "</div>" : "") + "</header>" +
      '<div class="pc-box"><div><small>Ganho agora</small><b class="pc-big ' + (up ? "up" : "down") + '">' + (pnl == null ? "–" : (pnl > 0 ? "+" : "") + s4(pnl) + " SOL") + "</b><small>" + (p.pnl_now_pct == null ? "" : pc(p.pnl_now_pct) + " do investido") + "</small></div>" +
      '<div class="pc-var"><small>Variação</small><b>' + pc(chg) + "</b>" + posSpark(p) + "</div></div>" + range + posLive(p) +
      '<dl class="pc-grid">' + st("Investido", s4(p.sol_in) + " SOL") + st("Vale agora", p.value_sol == null ? "–" : s4(p.value_sol) + " SOL") +
      st("Já vendido", s4(p.proceeds || 0) + " SOL") + st("Melhor / pior", pc(p.best_pct) + " / " + pc(p.worst_pct)) +
      st("Mcap", (p.mcap_in ? f(p.mcap_in, 0) : "–") + " → " + (p.mcap_now ? f(p.mcap_now, 0) : "–") + " SOL") + st("Volume 1 h", v.h1 == null ? "–" : uk(v.h1) + ' <span class="dim">' + (v.buys_h1 || 0) + "c/" + (v.sells_h1 || 0) + "v</span>") +
      st("Requisições de API", (p.api && p.api.apis && p.api.apis.length) ? '<button class="linkbtn" data-posdet="' + esc(id) + '" title="' + esc(p.api.apis.map((x) => x.api + ": " + nreq(x.requisicoes)).join(" · ")) + '">' + nreq(p.api.apis.reduce((a, x) => a + (x.requisicoes || 0), 0)) + " req.</button> <span class=\"dim\">" + esc(p.api.apis.slice(0, 2).map((x) => x.api.split(" ")[0]).join(", ")) + "</span>" : "–") + "</dl>" +
      '<div class="pc-sec"><div><small>Sai por tempo em</small>' + leftTxt + (h != null && h < 3e8 ? '<small class="dim">limite ' + hms(h) + "</small>" : "") + "</div>" +
      (p.selling ? "" : '<div class="pc-chips">' + btn("+30 min", "hold", { id: p.id, add: 30 }, "chip") + btn("+1 h", "hold", { id: p.id, add: 60 }, "chip") + btn("Sem limite", "hold", { id: p.id, add: "none" }, "chip") + "</div>") + "</div>" +
      (p.selling ? "" : '<div class="pc-rules"><div class="pc-src">Regras vêm de: <a href="#' + srcTela + '">' + esc(srcNome) + '</a> · o ON/OFF abaixo muda só esta posição</div>' +
        rule("Stop de ganho", p.sg_nivel != null ? "vende tudo em +" + f(p.sg_nivel, 0) + "% líquido · " + esc(SG_FONTE[p.sg_fonte] || "") : esc(SG_FONTE[p.sg_fonte] || "–"), "") +
        rule("Stop de perda", stopOff ? offWhy(!!p.off_stop) : "sai em −" + f(stopV, 0) + "%" + (p.be_after ? " · vira 0% depois de +" + f(p.be_after, 0) + "%" : ""), sw("stop", stopOff)) +
        rule("Stop móvel", !trOn ? offWhy(!!p.off_trail) : p.trail_peak != null ? "armado · pico " + f(p.trail_peak, 1) + "% · sai em +" + f(p.trail_exit, 1) + "%" : "liga em +" + f(trS, 0) + "% · sai " + (p.trail_rel ? f(p.trail_rel, 0) + "% abaixo do pico do preço" : f(trD, 0) + " pts abaixo do pico"), sw("trail", !trOn)) +
        rule("Venda em partes", p.tp1_done ? "já vendeu " + f(tp1F, 0) + "% em +" + f(tp1, 0) + "%" : tp1 ? (p.off_tp1 ? offWhy(true) : "vende " + f(tp1F, 0) + "% em +" + f(tp1, 0) + "%") : offWhy(false), p.tp1_done ? '<span class="tag win">feita</span>' : sw("tp1", !!p.off_tp1 || !tp1)) + "</div>") +
      (p.selling ? "" : '<div class="pc-auto">' + autoCtl(p, true) + '</div><div class="pc-act">' + btn("Vender 25%", "close", { id: p.id, real: p.real ? 1 : 0, frac: 0.25 }, "pill") + btn("Vender 50%", "close", { id: p.id, real: p.real ? 1 : 0, frac: 0.5 }, "pill") +
        btn(p.real ? "Vender tudo" : "Fechar 100%", "close", { id: p.id, real: p.real ? 1 : 0, frac: 1 }, "pill no") + "</div>") +
      (p.sell_error ? '<div class="pc-err down">' + esc(p.sell_error) + "</div>" : "") +
      '<details class="pc-more" data-pid="' + esc(id) + '"' + (POS_OPEN.has(id) ? " open" : "") + "><summary>Mais detalhes</summary>" +
      '<dl class="pc-grid">' + st("Preço de entrada", ex(p.price_in)) + st("Preço agora", ex(p.price_now || p.price_in) + (p.price_at ? ' <span class="dim">há ' + agoT(p.price_at) + "</span>" : "")) +
      st("Taxas pagas", p.fees_sol == null ? "–" : s4(p.fees_sol) + " SOL") + st("Nota da entrada", p.score == null ? "–" : f(p.score, 0) + " / 100") +
      st("Atraso na cópia", p.lag_s == null ? "–" : f(p.lag_s, 1) + " s") + st("Volume 5 min / 24 h", uk(v.m5) + " / " + uk(v.h24)) +
      st("Onde comprou", esc(p.venue_in || "–")) + st("Antes da entrada", p.antes ? f(p.antes.pos_pct, 0) + "% da faixa de 15 min" : "sem dado") +
      // 0.32.431 (pedido do dono): quanto levou cada parte da compra REAL, em milissegundos
      (p.lat && p.lat.total_ms != null ? st("Velocidade da compra", "<b>" + f(p.lat.total_ms / 1000, 2) + " s</b>" + '<small class="dim">' +
        [["fila", p.lat.fila_ms], ["PumpPortal", p.lat.pumpportal_ms], ["saldo", p.lat.saldo_ms], ["simular", p.lat.simular_ms], ["Jupiter cotar", p.lat.jup_cotar_ms], ["Jupiter montar", p.lat.jup_montar_ms], ["enviar+confirmar", p.lat.confirmar_ms], ["todas as tentativas", p.lat.tentativas_ms]]
          .filter((x) => x[1] != null).map((x) => x[0] + " " + x[1] + " ms").join(" · ") + (p.lat.armada ? " · compra armada (montada " + f((p.lat.armada_idade_ms || 0) / 1000, 1) + " s antes)" : "") + "</small>") : "") +
      // 0.32.524 (pedido do dono): cada tentativa da compra REAL — rota, tempo e motivo
      ((p.buy_tries || []).length ? st("Tentativas da compra", '<small class="dim">' + p.buy_tries.map((x, i) => (i + 1) + ". " + esc(x.via || "?") + " · " + f(x.ms || 0, 0) + " ms · " + esc(x.res || "") + (x.erro ? " (" + esc(String(x.erro).slice(0, 80)) + ")" : "")).join("<br>") + "</small>") : "") + "</dl>" +
      (p.auto && p.auto !== true ? '<p class="pc-why">' + esc(p.auto) + "</p>" : "") +
      (sells ? '<p class="pc-lbl">Vendas parciais</p><ul class="pc-list">' + sells + "</ul>" : "") +
      ((p.snaps || []).length ? '<p class="pc-lbl">Fotos a cada 15 min</p><p class="pc-why">' + p.snaps.map((x) => x.min + " min: " + (x.chg == null ? "–" : (x.chg > 0 ? "+" : "") + f(x.chg, 1) + "%")).join(" · ") + "</p>" : "") +
      "</details></article>";
  }
  // 0.32.104 — Posições: busca, ordem, filtro por aba de origem e resumo (estado guardado neste navegador)
  const POSF = { q: "", sort: "ganho_pct", res: "todas", aba: "", h: 0 };
  try { Object.assign(POSF, JSON.parse(localStorage.getItem("pf_posf") || "{}")); } catch (e) { /* sem armazenamento */ }
  const posSave = () => { try { localStorage.setItem("pf_posf", JSON.stringify(POSF)); } catch (e) { /* */ } };
  const posAba = (p) => p.aba || (p.wallet && p.wallet !== "manual" ? "Top traders" : "Outras");
  const posPct = (p) => p.pnl_now_pct != null ? p.pnl_now_pct : (p.chg_pct != null ? p.chg_pct : null);
  const posOpenT = (p) => p.open_t || (p.opened_at ? new Date(p.opened_at).getTime() / 1000 : 0);
  const posLeft = (p) => { const h = p.hold_s; if (h == null || h >= 3e8) return Infinity; return h - (Date.now() / 1000 - posOpenT(p)); };
  function posView(P) {
    // resumo por aba (antes dos filtros de aba e resultado, depois da busca)
    const q = (POSF.q || "").trim().toLowerCase();
    // 0.32.147 (pedido do dono): só as posições abertas na última 1/6/12/24 h (0 = todas)
    const hc = POSF.h ? Date.now() / 1000 - POSF.h * 3600 : 0;
    const Q = P.filter((p) => (!q || [p.symbol, p.mint, p.wallet, posAba(p), p.auto].some((v) => v && String(v).toLowerCase().includes(q))) && (!hc || posOpenT(p) >= hc));
    const by = {};
    Q.forEach((p) => { const a = posAba(p), s = by[a] || (by[a] = { n: 0, sol: 0, inv: 0, g: 0, l: 0 }); s.n++; s.sol += p.pnl_now_sol || 0; s.inv += p.sol_in || 0; (posPct(p) || 0) >= 0 ? s.g++ : s.l++; });
    if (POSF.aba && !by[POSF.aba]) POSF.aba = "";
    const abas = Object.keys(by).sort((a, b) => by[b].n - by[a].n);
    $("posAbas").innerHTML = ['<button class="btn sm chip' + (POSF.aba ? "" : " on") + '" data-posaba="">Todas · ' + Q.length + "</button>"].concat(abas.map((a) =>
      '<button class="btn sm chip' + (POSF.aba === a ? " on" : "") + '" data-posaba="' + esc(a) + '">' + esc(a) + " · " + by[a].n + ' <span class="' + (by[a].sol >= 0 ? "up" : "down") + '">' + sg(by[a].sol) + "</span></button>")).join("");
    let V = POSF.aba ? Q.filter((p) => posAba(p) === POSF.aba) : Q.slice();
    if (POSF.res === "ganho") V = V.filter((p) => (posPct(p) || 0) > 0);
    else if (POSF.res === "perda") V = V.filter((p) => (posPct(p) || 0) < 0);
    else if (POSF.res === "parcial") V = V.filter((p) => (p.sells || []).length || p.proceeds > 0);
    const key = { ganho_pct: (p) => -(posPct(p) ?? -1e9), ganho_sol: (p) => -(p.pnl_now_sol ?? -1e9), perda_pct: (p) => (posPct(p) ?? 1e9),
      novas: (p) => -posOpenT(p), antigas: (p) => posOpenT(p), saida: posLeft, investido: (p) => -(p.sol_in || 0), pico: (p) => -(p.best_pct ?? -1e9) }[POSF.sort] || ((p) => -(posPct(p) ?? -1e9));
    V.sort((a, b) => key(a) - key(b));
    const tot = V.reduce((s, p) => s + (p.pnl_now_sol || 0), 0), inv = V.reduce((s, p) => s + (p.sol_in || 0), 0);
    const win = V.filter((p) => (posPct(p) || 0) > 0), los = V.filter((p) => (posPct(p) || 0) < 0);
    const best = V.reduce((b, p) => (posPct(p) ?? -1e9) > (posPct(b) ?? -1e9) ? p : b, V[0]), worst = V.reduce((b, p) => (posPct(p) ?? 1e9) < (posPct(b) ?? 1e9) ? p : b, V[0]);
    kpis("posK", [["Mostrando", String(V.length), "de " + P.length + " abertas" + (POSF.h ? " · abertas na última" + (POSF.h > 1 ? "s " + POSF.h + " h" : " 1 h") : "") + (POSF.aba ? " · " + POSF.aba : ""), "tr"],
      ["Ganho agora", sg(tot), "sobre " + s4(inv) + " SOL investidos" + (inv ? " (" + pc(tot / inv * 100) + ")" : ""), "pnl"],
      ["Ganhando × perdendo", win.length + " × " + los.length, V.length ? f(win.length / V.length * 100, 0) + "% no verde" : "–", "hit"],
      ["Melhor / pior", V.length ? pc(posPct(best)) + " / " + pc(posPct(worst)) : "–", V.length ? esc(best.symbol || "") + " · " + esc(worst.symbol || "") : "", "mon"]]);
    // 0.32.462 (pedido do dono: "posições não está mostrando melhor/pior… pegue as informações para mostrar"): sem posição
    // aberta os quadrados ficavam vazios. Segunda linha com as FECHADAS no mesmo período, aba e busca (trades do painel).
    const rm = realMode(), tc = hc;
    const C = (D.trades || []).filter((t) => !!t.real === rm && !String(t.reason || "").startsWith("desfeita") && t.pnl_sol != null &&
      (!tc || (t.closed_at ? new Date(t.closed_at).getTime() / 1000 : 0) >= tc) && (!POSF.aba || (t.aba || "Outras") === POSF.aba) &&
      (!q || [t.symbol, t.mint, t.wallet, t.aba].some((v) => v && String(v).toLowerCase().includes(q))));
    const ctot = C.reduce((s, t) => s + (t.pnl_sol || 0), 0), cinv = C.reduce((s, t) => s + (t.sol_in || 0), 0);
    const cw = C.filter((t) => t.pnl_sol > 0), cl = C.filter((t) => t.pnl_sol < 0);
    const cb = C.reduce((b, t) => (t.pnl_pct ?? -1e9) > (b.pnl_pct ?? -1e9) ? t : b, C[0]), cp = C.reduce((b, t) => (t.pnl_pct ?? 1e9) < (b.pnl_pct ?? 1e9) ? t : b, C[0]);
    const per = POSF.h ? (POSF.h > 1 ? "nas últimas " + POSF.h + " h" : "na última 1 h") : "nos últimos " + (D.trades || []).length + " trades do painel";
    $("posKCt").textContent = "Fechadas " + per + (POSF.aba ? " · " + POSF.aba : "") + (rm ? " · REAL" : " · FICTÍCIA");
    kpis("posKC", [["Fechadas", String(C.length), C.length ? "última " + dt(C.reduce((m, t) => (t.closed_at || "") > (m || "") ? t.closed_at : m, "")) : "nenhuma no período", "tr"],
      ["Resultado", sg(ctot), "sobre " + s4(cinv) + " SOL investidos" + (cinv ? " (" + pc(ctot / cinv * 100) + ")" : ""), "pnl", ctot > 0 ? "up" : ctot < 0 ? "down" : ""],
      ["Ganhou × perdeu", cw.length + " × " + cl.length, C.length ? f(cw.length / C.length * 100, 0) + "% de acerto · ganhos " + sg(cw.reduce((s, t) => s + t.pnl_sol, 0)) + " · perdas " + sg(cl.reduce((s, t) => s + t.pnl_sol, 0)) : "–", "hit"],
      ["Melhor / pior", C.length ? pc(cb.pnl_pct) + " / " + pc(cp.pnl_pct) : "–", C.length ? esc(cb.symbol || "") + " " + sg(cb.pnl_sol) + " · " + esc(cp.symbol || "") + " " + sg(cp.pnl_sol) : "", "mon"]]);
    table("posAbaT", ["Aba de origem", "Abertas", "Ganhando", "Perdendo", "Investido", "Ganho agora"], abas.map((a) => [esc(a), String(by[a].n), String(by[a].g), String(by[a].l), s4(by[a].inv) + " SOL", '<b class="' + (by[a].sol >= 0 ? "up" : "down") + '">' + sg(by[a].sol) + "</b>"]), "");
    if ($("posQ") && document.activeElement !== $("posQ")) $("posQ").value = POSF.q || "";
    if ($("posSort")) $("posSort").value = POSF.sort;
    document.querySelectorAll("[data-posres]").forEach((b) => b.classList.toggle("on", b.dataset.posres === POSF.res));
    document.querySelectorAll("[data-posh]").forEach((b) => b.classList.toggle("on", +b.dataset.posh === +(POSF.h || 0)));
    return V;
  }
  document.addEventListener("input", (e) => { if (e.target && e.target.id === "posQ") { POSF.q = e.target.value; posSave(); renderPositions(); } });
  document.addEventListener("change", (e) => { if (e.target && e.target.id === "posSort") { POSF.sort = e.target.value; posSave(); renderPositions(); } });
  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-posaba],[data-posres],[data-posh]");
    if (!b) return;
    if (b.dataset.posh != null) POSF.h = +b.dataset.posh; else if (b.dataset.posaba != null) POSF.aba = b.dataset.posaba; else POSF.res = b.dataset.posres;
    posSave(); renderPositions();
  });
  function renderPositions() {
    const c = cfg(), rm = realMode(), P = (D.positions || []).filter((p) => !!p.real === rm);
    $("posSub").textContent = (rm ? "REAL · " : "FICTÍCIO · ") + P.length + " de " + (rm ? c.pump_real_max_open : c.pump_max_open) + " · " + s4(rm ? c.pump_real_max_sol : c.pump_copy_sol) + " SOL cada" + (rm ? " (valores medidos na carteira)" : " · slippage extra " + c.pump_extra_slip_pct + "%") + " · variação já líquida de taxas";
    const vol = (p) => { const v = p.vol; if (!v) return '<span class="dim">aguardando</span>'; return "<b>" + uk(v.h1) + '</b> <span class="dim">1 h</span><small>5 min ' + uk(v.m5) + " · 24 h " + uk(v.h24) + "</small><small>" + (v.buys_h1 || 0) + " compras · " + (v.sells_h1 || 0) + " vendas</small>"; };
    // 0.31.69 (sugestão do Bruxo): quanto falta para a saída por tempo máximo e botões para estender esta posição
    const left = (p) => {
      const h = p.hold_s, open = p.open_t || (p.opened_at ? new Date(p.opened_at).getTime() / 1000 : null);
      if (h == null || !open) return "–";
      if (h >= 3e8) return '<span class="tag win">sem limite</span>' + holdBtns(p);
      const rest = h - (Date.now() / 1000 - open);
      const src = p.hold_src === "posição" ? (p.auto ? ' <a href="#explorar">Explorar → Proteções</a>' : " desta posição") : ' <a href="#config">Configurações</a>';
      return (rest > 0 ? "<b>faltam " + hms(rest) + "</b>" : '<b class="down">vencido · saindo</b>') + "<small>limite " + hms(h) + " ·" + src + "</small>" + holdBtns(p);
    };
    // 0.31.87 (Bruxo, áudio de 28/10): desligar stop de perda, stop móvel e venda em partes só desta posição
    const ruleBtn = (p, regra, nome, off) => btn(nome, "prule", { id: p.id, regra: regra, on: off ? 1 : 0 }, off ? "tgl sw off" : "tgl sw on");
    const holdBtns = (p) => p.selling ? "" : '<span class="row" style="gap:4px;margin-top:4px">' + btn("+30 min", "hold", { id: p.id, add: 30 }) + btn("+1 h", "hold", { id: p.id, add: 60 }) + btn("Sem limite", "hold", { id: p.id, add: "none" }) + "</span>" +
      '<span class="row" style="gap:4px;margin-top:4px;flex-wrap:wrap">' + ruleBtn(p, "stop", "Stop de perda", p.off_stop) + ruleBtn(p, "trail", "Stop móvel", p.off_trail) + ruleBtn(p, "tp1", "Venda em partes", p.off_tp1 || p.tp1_done) + "</span>";
    // 0.31.87 (Bruxo): venda parcial aparece na posição (quanto, quando, em quanto de lucro)
    const soldCell = (p) => !(p.sells || []).length ? "–" : s4(p.proceeds) + " SOL" + p.sells.map((s) => "<small>" + dt(s.at) + " · " + f((s.frac || 0) * 100, 0) + "% · " + s4(s.sol) + " SOL" + (s.why ? '<span class="wrapcell"> · ' + esc(s.why) + "</span>" : "") + "</small>").join("");
    // 0.32.28 (pedido do dono: "diminuir a rolagem, deixar só o principal e um botão para abrir o resto"): linha curta com o
    // ganho do momento; o resto (preços, volume, vendas, tempo de saída e regras desta posição) fica na janela Detalhes
    const tags = (p) => (p.trail_peak != null ? '<span class="tag trail" title="pico ' + f(p.trail_peak, 1) + "% · sai em +" + f(p.trail_exit, 1) + '%">Stop móvel</span>' : "") + (p.hold_profit ? '<span class="tag pause" title="desde ' + esc(dt(p.hold_since)) + '">Segurando até lucro</span>' : "") + (p.selling ? '<span class="tag pause">Vendendo…</span>' : "");
    const leftShort = (p) => { const h = p.hold_s, open = p.open_t || (p.opened_at ? new Date(p.opened_at).getTime() / 1000 : null); if (h == null || !open) return "–"; if (h >= 3e8) return "sem limite"; const rest = h - (Date.now() / 1000 - open); return rest > 0 ? "em " + hms(rest) : '<b class="down">saindo</b>'; };
    POS_DET = { list: P, left, soldCell, vol, holdBtns };
    // 0.32.104 (pedido do dono): ordenar (ganhos primeiro), filtrar por aba de origem, busca e resumo por aba
    const V = LA ? P : posView(P);       // no layout A não há barra de filtro: filtro salvo no clássico não pode esconder posição
    // 0.32.40 (pedido do dono: "no celular fica ruim de ver"): cada posição vira um card com tudo à vista —
    // ganho e variação ao vivo, faixa stop ↔ alvo, tempo de abertura e de saída e os botões de alteração.
    $("posCards").innerHTML = V.length ? V.map((p) => (LA ? laPos(p, c) : posCard(p, c))).join("") : '<div class="empty">' + (!P.length ? (LA ? "Nada comprado agora." : rm ? "Nenhuma posição REAL aberta." : "Nenhuma posição aberta. Quando um trader copiado comprar, a cópia aparece aqui.") : "Nenhuma posição com esses filtros.") + "</div>";
    if (!$("posM").hidden && POS_ID != null) openPosDet(POS_ID, true);
    // 0.32.33 (pedido do dono): as que acabaram de fechar, com o motivo (stop, alvo, tempo…)
    if ($("tClosedNow")) table("tClosedNow", ["Fechou", "Token", "Origem", "Investido", "Resultado", "%", "Segurou", "Motivo"], (D.recent_closed || []).filter((t) => !!t.real === rm).map((t) => [dt(t.closed_at), pfM(t.mint, t.symbol), pfW(t.wallet, t), s4(t.sol_in) + " SOL", "<b>" + sg(t.pnl_sol) + "</b>", pc(t.pnl_pct), hms(t.hold_s),
      '<span class="wrapcell">' + esc(t.reason || "") + "</span>"]), "Nenhuma posição fechou nas últimas 3 h.");
  }
  // redesenho do Histórico (pedido do dono): resumo em cima, um assunto por vez e trades em quadrados, como a tela Abas de trades
  const HIST = { tab: "tr", res: "all", aba: "", w: "", n: 24, h: 0 }, HIST_H = {};
  // 0.32.214 (pedido do dono): ganhos da última 1, 6, 12 e 24 h no Histórico; clicar mostra só as moedas daquele período
  const H_PER = [1, 6, 12, 24];
  const hAge = (t) => (Date.now() - (Date.parse(t.closed_at || "") || 0)) / 3600000;
  let HIST_L = [], HIST_C = {};
  const HIST_T = { key: "", at: 0, data: null, busy: false };
  async function histTr(rm) {
    const key = HIST.aba + "|" + rm;
    if (!HIST.aba || HIST_T.busy || (HIST_T.key === key && Date.now() - HIST_T.at < 60000)) return;
    HIST_T.busy = true;
    const r = await BB.api("/api/pump/traders-aba?aba=" + encodeURIComponent(HIST.aba) + "&real=" + (rm ? 1 : 0), { quiet: true });
    HIST_T.busy = false;
    if (!r.error) { HIST_T.key = key; HIST_T.at = Date.now(); HIST_T.data = r; if (VIEW === "historico") renderHistory(); }
  }
  // 0.32.153 (pedido do dono): a carteira abre no Solscan e o botão Trades mostra cada moeda com o ganho dela
  let TRREP = null;
  const solW = (w, t) => '<a href="https://solscan.io/account/' + encodeURIComponent(w) + '" target="_blank" rel="noopener" title="' + esc(w) + ' · abrir no Solscan">' + t + "</a>";
  function openTrList(qual, i) {
    const R = TRREP && TRREP.R, x = R && (R[qual] || [])[i]; if (!x) return;
    const L = x.lista || [], nm = x.nome || shortW(x.wallet);
    ovShow("Trades · " + nm, (R.real ? "carteira REAL" : "carteira FICTÍCIA") + " · " + R.aba + " · " + (qual === "h24" ? "últimas 24 h" : "todo o tempo"),
      '<p class="small"><a href="#" data-trback="1">‹ Voltar ao relatório</a> · ' + solW(x.wallet, "abrir a carteira no Solscan") + '</p><div class="kpis" id="ovK2"></div><div class="tbl-wrap"><table id="ovTL" class="daytbl"></table></div>' +
      (x.trades > L.length ? '<p class="muted small">Mostrando os ' + L.length + " mais recentes de " + x.trades + " trades.</p>" : ""));
    kpis("ovK2", [["Resultado", sg(x.saldo_sol, ""), pc(x.pct) + " sobre " + s4(x.investido_sol) + " SOL", "pnl"], ["Trades", String(x.trades), '<span class="up">' + x.ganhos + " ganhos</span> · <span class=\"down\">" + x.perdas + " perdas</span>", "tr"], ["Acerto", x.acerto + "%", x.dias + " dias com trade", "hit"]]);
    table("ovTL", ["Fechou", "Moeda", "Investido", "%", "Resultado", "Por que saiu"], L.map((t) => [dt(t.closed_at), t.mint ? pfM(t.mint, t.symbol) : esc(t.symbol || "?"), s4(t.sol_in || 0), pc(t.pnl_pct), sg(t.pnl_sol, ""), esc(t.reason || "")]),
      x.lista === undefined ? "Este relatório é antigo e não guardou os trades. Gere de novo pelo Histórico." : "Nenhum trade.");
  }
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-trlist],[data-trback]"); if (!t) return;
    e.preventDefault();
    if (t.dataset.trback) { if (TRREP) openTrRep(TRREP.R, TRREP.quando); } else { const [q, i] = t.dataset.trlist.split(":"); openTrList(q, +i); }
  });
  // 0.32.155 (pedido do dono): mais positivo sempre em cima e botão "Só positivos" (lembrado neste navegador)
  let TRPOS = false; try { TRPOS = localStorage.getItem("pf_trpos") === "1"; } catch (e) { /* */ }
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-trpos]"); if (!t || !TRREP) return;
    TRPOS = t.dataset.trpos === "1"; try { localStorage.setItem("pf_trpos", TRPOS ? "1" : "0"); } catch (er) { /* */ }
    openTrRep(TRREP.R, TRREP.quando);
  });
  function openTrRep(R, quando) {
    const ord = (L) => (L || []).slice().sort((a, b) => (b.saldo_sol || 0) - (a.saldo_sol || 0));
    R = Object.assign({}, R, { todo: ord(R.todo), h24: ord(R.h24) });
    TRREP = { R, quando };
    const nome = (x) => (x.nome ? solW(x.wallet, esc(x.nome)) + "<small>" + esc(shortW(x.wallet)) + "</small>" : solW(x.wallet, esc(shortW(x.wallet))));
    const VD = { provado: "win", ruim: "loss", promissor: "sim" };
    const tab = (id, L0) => { const L = L0.map((x, i) => [x, i]).filter(([x]) => !TRPOS || (x.saldo_sol || 0) > 0); table(id, ["Trader", "Veredito", "Trades", "Acerto", "%", "Resultado", "Melhor", "Pior", ""], L.map(([x, i]) => [nome(x), '<span class="tag ' + (VD[x.veredito] || "neutral") + '">' + esc(x.veredito) + "</span>", x.trades + "<small>" + x.dias + " dias</small>", x.acerto + "%", pc(x.pct), sg(x.saldo_sol, ""), esc(x.melhor.symbol || "") + "<small>" + sg(x.melhor.sol, "") + "</small>", esc(x.pior.symbol || "") + "<small>" + sg(x.pior.sol, "") + "</small>", '<button class="btn sm" data-trlist="' + (id === "ovU" ? "h24" : "todo") + ":" + i + '">Trades</button>']), TRPOS ? "Nenhum trader positivo neste período." : "Nenhum trader neste período."); };
    const tb = (id) => '<div class="tbl-wrap"><table id="' + id + '" class="daytbl"></table></div>';
    ovShow("Relatório · " + R.aba, (R.real ? "carteira REAL" : "carteira FICTÍCIA") + (quando ? " · " + dt(quando) : ""), '<div class="kpis" id="ovK"></div><h3 class="small">O que este relatório mostra</h3><ul class="small trlic">' + (R.licoes || []).map((x) => "<li>" + esc(x) + "</li>").join("") + '</ul><div class="seg trposseg"><button data-trpos="0"' + (TRPOS ? "" : ' class="on"') + '>Todos</button><button data-trpos="1"' + (TRPOS ? ' class="on"' : "") + '>Só positivos</button></div><h3 class="small">Todo o tempo</h3>' + tb("ovT") + '<h3 class="small">Últimas 24 h</h3>' + tb("ovU"));
    const k = (t, x) => [t, sg(x.saldo_sol, ""), x.trades + " trades · " + x.traders + " traders", "pnl"];
    kpis("ovK", [k("Todo o tempo", R.total), k("Últimas 24 h", R.total24)]);
    tab("ovT", R.todo); tab("ovU", R.h24);
  }
  async function loadTrBase() {
    if (!$("bgTr")) return;
    const r = await BB.api("/api/pump/trader-report/base?real=" + (realMode() ? 1 : 0), { quiet: true }); if (r.error) return;
    const L = r.relatorios || [], VD = { provado: "win", ruim: "loss", promissor: "sim" };
    table("bgTrT", ["Trader", "Contas", "Trades", "Acerto", "Resultado", "Vereditos"], (r.traders || []).map((x) => [(x.nome ? esc(x.nome) + "<small>" + esc(shortW(x.wallet)) + "</small>" : esc(shortW(x.wallet))), String(x.contas), String(x.trades), x.acerto + "%", sg(x.saldo_sol, ""), Object.entries(x.vereditos).map(([v, n]) => '<span class="tag ' + (VD[v] || "neutral") + '">' + esc(v) + " " + n + "</span>").join(" ")]), "Nenhum relatório ainda.");
    table("bgTr", ["Quando", "Conta", "Aba", "Trades", "Resultado", "24 h", "Origem", ""], L.map((x) => [dt(x.em), esc(x.conta), esc(x.aba), String((x.total || {}).trades || 0), sg((x.total || {}).saldo_sol, ""), sg((x.total24 || {}).saldo_sol, ""), x.origem === "dia" ? "automático" : "botão", '<button class="btn sm" data-trv="' + esc(x.id) + '" data-trem="' + esc(x.em) + '">Abrir</button>']), "Nenhum relatório ainda. Gere pelo Histórico, escolhendo uma aba.");
  }
  const hSet = (id, h) => { if (HIST_H[id] !== h && $(id)) { HIST_H[id] = h; $(id).innerHTML = h; } };
  const soma0 = (L) => L.reduce((x, t) => x + (t.sol_in || 0), 0);
  // 0.32.138 (pedido do dono): quem é o trader; o nome vem do ranking da Solana Tracker e só existe para quem tem perfil público
  const hWho = (t) => { const w = t.wallet, n = (D.wallet_names || {})[w]; return '<div class="hc-t">' + (!w || w === "manual" ? '<span class="muted">' + esc(whoLabel(t)) + "</span>" : (n ? "<b>" + esc(n) + "</b> " : "") + pfW0(w, t) + (HIST_C[w] && HIST_C[w].n > 1 ? ' <span class="hc-n">' + HIST_C[w].n + " trades</span>" : "")) + "</div>"; };
  function renderHistory() {
    const rm = realMode(), W = (rm ? D.real_wallet : D.wallet) || {}, A = (D.trades || []).filter((t) => !!t.real === rm);
    if (LA && !["tr", "err"].includes(HIST.tab)) HIST.tab = "tr";         // as outras abas (cópia de traders) são do clássico
    const res = (t) => HIST.res === "all" || (HIST.res === "win") === (t.pnl_sol > 0);
    const inH = (t) => !HIST.h || hAge(t) <= HIST.h;
    const T = A.filter((t) => res(t) && inH(t) && (!HIST.aba || t.aba === HIST.aba) && (!HIST.w || t.wallet === HIST.w)), V = T.slice(0, HIST.n);
    const g = T.filter((t) => t.pnl_sol > 0), p = T.filter((t) => !(t.pnl_sol > 0)), soma = (L) => L.reduce((x, t) => x + (t.pnl_sol || 0), 0), inv = soma0(T);
    const PS = []; (D.positions || []).filter((x) => !!x.real === rm).forEach((x) => (x.sells || []).forEach((y) => PS.push([dt(y.at), pfM(x.mint, x.symbol), pfW(x.wallet, x), f((y.frac || 0) * 100, 0) + "%", s4(y.sol) + " SOL",
      '<span class="wrapcell">' + esc(y.why || "") + "</span>", y.signature ? '<a href="https://solscan.io/tx/' + encodeURIComponent(y.signature) + '" target="_blank" rel="noopener">ver ↗</a>' : "–"])));
    const by = {}; A.forEach((t) => { const key = t.wallet === "manual" ? "manual:" + whoLabel(t) : t.wallet, b = (by[key] = by[key] || { t, n: 0, w: 0, p: 0, inv: 0, g: 0, gn: 0, fee: 0, fn: 0 }), gr = hGross(t); b.n++; b.w += t.pnl_sol > 0; b.p += t.pnl_sol || 0; b.inv += t.sol_in || 0; if (gr != null) { b.g += gr; b.gn++; } if (t.fees_sol != null) { b.fee += t.fees_sol; b.fn++; } });
    const BY = Object.values(by).sort((x, y) => y.p - x.p), abas = [...new Set(A.map((t) => t.aba).filter(Boolean))].sort(), errs = (D.feed || []).filter((e) => ERR_ACT.test(String(e.action || ""))).length;
    // 0.32.444 (pedido do dono): o resumo virou quadrados, cada um com o valor em dólar
    const hasF = T.some((t) => t.fees_sol != null), gross = T.reduce((x, t) => x + (hGross(t) ?? (t.pnl_sol || 0)), 0), fees = T.reduce((x, t) => x + (t.fees_sol || 0), 0);
    const sq = (k, v, u, d) => '<div class="hsq"><small>' + k + "</small><b>" + v + "</b><span>" + (u || "") + (d ? " · " + d : "") + "</span></div>";
    hSet("hSum", LA ? '<div class="hsqs">' + sq("Resultado", sg(soma(T), " SOL"), solUsd(soma(T)), inv ? pc(soma(T) / inv * 100) : "") +
      sq("Trades", String(T.length), "", T.length ? f(g.length / T.length * 100, 0) + "% de acerto" : "") + sq("Ganhou", sg(soma(g), ""), solUsd(soma(g))) + sq("Perdeu", sg(soma(p), ""), solUsd(soma(p))) + "</div>" : '<div class="hsqs">' + sq("Trades", String(T.length), "", A.length < (W.count || 0) ? "últimos " + A.length + " de " + W.count : g.length + " ganharam") +
      sq("Ganhou", sg(soma(g), ""), solUsd(soma(g))) + sq("Perdeu", sg(soma(p), ""), solUsd(soma(p))) +
      sq("Resultado", sg(soma(T), " SOL"), solUsd(soma(T)), inv ? pc(soma(T) / inv * 100) : "") +
      (hasF ? sq("Antes das taxas", sg(gross, ""), solUsd(gross)) + sq("Taxas pagas", s4(fees) + " SOL", solUsd(-fees)) : "") + "</div>");
    const abaPct = (L) => (soma0(L) ? pc(soma(L) / soma0(L) * 100) : "–");       // mesma base do resumo: os trades carregados no painel
    const ch = (attr, v, on, txt) => '<button class="btn sm chip' + (on ? " on" : "") + '" ' + attr + '="' + esc(v) + '">' + txt + "</button>";
    hSet("hTabs", [["tr", "Trades", A.length], ["by", "Por trader", BY.length], ["mov", "Movimentos", (D.live || []).length], ["par", "Vendas parciais", PS.length], ["feed", "Feed ao vivo", (D.feed || []).length], ["err", "Erros", errs]].filter((x) => !LA || x[0] === "tr" || x[0] === "err").map((x) => ch("data-htab", x[0], HIST.tab === x[0], x[1] + " · " + x[2])).join(""));
    document.querySelectorAll("[data-hp]").forEach((e) => { e.hidden = e.dataset.hp !== HIST.tab; });
    const perTxt = (h) => { if (LA) return h + " h"; const L = A.filter((t) => hAge(t) <= h && (!HIST.aba || t.aba === HIST.aba)); return h + " h " + (L.length ? sg(soma(L), "") + " · " + abaPct(L) : "<span class=\"muted\">sem trade</span>"); };
    hSet("hPer", ch("data-hh", "0", !HIST.h, LA ? "Tudo" : "Todo o período") + H_PER.map((h) => ch("data-hh", String(h), HIST.h === h, perTxt(h))).join(""));
    hSet("hFil", [["all", "Todos"], ["win", "Ganhos"], ["loss", "Perdas"]].map((x) => ch("data-hres", x[0], HIST.res === x[0], x[1])).join("") + (LA && abas.length < 2 && !HIST.aba ? "" : '<span class="hsep"></span>' + ch("data-haba", "", !HIST.aba, "Todas as abas" + (LA ? "" : " " + abaPct(A))) + abas.map((x) => ch("data-haba", x, HIST.aba === x, esc(x) + (LA ? "" : " " + abaPct(A.filter((t) => t.aba === x))))).join("")));
    // 0.32.140 (pedido do dono): traders repetidos em todo o tempo e, abaixo, nas últimas 24 h; a conta vem do servidor, com todos os trades
    histTr(rm);
    const TR = HIST_T.key === HIST.aba + "|" + rm ? HIST_T.data : null, NW = {};
    ((TR && TR.todo) || []).forEach((b) => { NW[b.wallet] = { n: b.trades }; });
    const rp = (L) => L.filter((b) => b.trades >= 2).map((b) => '<button class="hrep' + (HIST.w === b.wallet ? " on" : "") + '" data-hw="' + esc(b.wallet) + '">' + (b.nome ? "<b>" + esc(b.nome) + "</b>" : "") + '<span class="mono">' + esc(shortW(b.wallet)) + "</span><span><b>" + b.trades + " trades</b> · " + b.acerto + "% · " + sg(b.saldo_sol, "") + "</span></button>").join("");
    hSet("hRep", LA || !HIST.aba || !TR ? "" : '<div class="abg hrep-h"><b>Traders repetidos</b> <span class="muted">clique para ver só os trades dele</span>' + (ME && ME.role === "admin" ? '<span class="sp"></span><button class="btn sm" data-hrel="1">Gerar relatório</button>' : "") + "</div>" +
      '<div class="hrep-s">Todo o tempo</div><div class="hreps">' + (rp(TR.todo) || '<span class="muted small">Nenhum trader com 2 trades ou mais.</span>') + '</div><div class="hrep-s">Últimas 24 h</div><div class="hreps">' + (rp(TR.h24) || '<span class="muted small">Nenhum trader com 2 trades ou mais nas últimas 24 h.</span>') + "</div>");
    HIST_C = NW; HIST_L = V;
    // 0.32.522 (pedido do dono, 28/11: "dividir também o histórico por período"): um período = um dia, fecha à meia-noite de
    // Berlim (igual ao Histórico dos períodos do BOOST). O cabeçalho soma TODOS os trades do dia com o filtro de agora.
    const dayK = (t) => new Date(t.closed_at).toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const DAYS = {}; T.forEach((t) => { const k = dayK(t), d = (DAYS[k] = DAYS[k] || { n: 0, w: 0, p: 0, inv: 0 }); d.n++; d.w += t.pnl_sol > 0; d.p += t.pnl_sol || 0; d.inv += t.sol_in || 0; });
    const hoje = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Berlin" });
    const perHead = (k) => { const d = DAYS[k], [y, m, dd] = k.split("-"), wd = new Date(k + "T12:00:00Z").toLocaleDateString("pt-BR", { weekday: "long", timeZone: "UTC" });
      return '<div class="hper ' + (d.p >= 0 ? "pos" : "neg") + '"><b>' + (k === hoje ? "Hoje" : "Período") + " " + dd + "/" + m + '</b><span class="muted">' + wd.charAt(0).toUpperCase() + wd.slice(1) + (k === hoje ? " · em andamento" : "") + '</span><span class="sp"></span>' +
        "<span>" + d.n + " trade" + (d.n > 1 ? "s" : "") + " · " + f(d.w / d.n * 100, 0) + '% de acerto</span><b class="hper-r">' + sg(d.p, " SOL") + '<small class="usdv">' + solUsd(d.p) + "</small>" + (d.inv ? " <small>" + pc(d.p / d.inv * 100) + "</small>" : "") + "</b></div>"; };
    let lastK = "";
    hSet("hCards", V.map((t, i) => { const k = dayK(t), hd = k !== lastK ? perHead(k) : ""; lastK = k; if (LA) return hd + laTrade(t, i); return hd + '<div class="abc hc" data-htrade="' + i + '" role="button" tabindex="0"><div class="abc-t"><b>' + esc(t.symbol || "?") + '</b><span class="sp"></span><b class="hc-r">' + sg(t.pnl_sol, "") + '<small class="usdv">' + solUsd(t.pnl_sol) + "</small></b></div>" +
      '<div class="hc-a">' + abaTag(t) + (t.bm_pct == null ? "" : " " + bmReforco(t)) + "</div>" + hWho(t) + '<div class="abc-d hc-m">' + esc(t.reason || "") + '</div><div class="abc-n"><div><small>%</small><b>' + pc(t.pnl_pct) + "</b></div><div><small>Aplicado → sem taxas*</small><b>" + hAplicTxt(t) + usdSub(hAplic(t), true) + "</b></div><div><small>Segurou</small><b>" + hms(t.hold_s) + "</b></div></div>" + hFees(hGross(t), t.fees_sol, t.pnl_sol) + '<div class="muted small">' + dt(t.closed_at) + "</div></div>"; }).join("") || '<p class="muted">' + (HIST.w ? "Os trades deste trader são mais antigos que os " + A.length + " carregados no painel." : "Nenhum trade com esse filtro.") + "</p>");
    $("hMore").hidden = T.length <= V.length; $("hMore").textContent = "Ver mais (" + (T.length - V.length) + " restantes)";
    hSet("hByC", BY.map((b) => '<div class="abc"><div class="abc-t"><div class="hc-w">' + abaTag(b.t) + hWho(b.t) + '</div><span class="sp"></span><b class="hc-r">' + sg(b.p, "") + '<small class="usdv">' + solUsd(b.p) + '</small></b></div><div class="abc-n"><div><small>%</small><b>' + (b.inv ? pc(b.p / b.inv * 100) : "–") + "</b></div><div><small>Trades</small><b>" + b.n + "</b></div><div><small>Acerto</small><b>" + f((b.w / b.n) * 100, 0) + "%</b></div></div>" + hFees(b.gn ? b.g : null, b.fn ? b.fee : null, b.p) + "</div>").join("") || '<p class="muted">Sem trades fechados ainda.</p>');
    if ($("tPart")) table("tPart", ["Quando", "Token", "Trader", "Vendeu", "Recebeu", "Motivo", "Transação"], PS, "Nenhuma venda parcial em posição aberta.");
  }
  // layout A: cada trade em uma linha (moeda, hora e motivo, investido, tempo, resultado); tocar abre todos os detalhes
  const laTrade = (t, i) => '<div class="a-h" data-htrade="' + i + '" role="button" tabindex="0"><b>' + esc(t.symbol || "?") + '</b><span class="a-h-m">' + new Date(t.closed_at).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) +
    " · " + esc(t.reason || "") + '</span><span class="a-h-i">' + s4(t.sol_in) + ' SOL</span><span class="a-h-s">' + hms(t.hold_s) + '</span><span class="a-h-r ' + (t.pnl_sol > 0 ? "up" : "down") + '"><b>' + pc(t.pnl_pct) + "</b><small>" + sg(t.pnl_sol, " SOL") + "</small></span></div>";
  // 0.31.55 (pedido do dono): no Histórico também aparecem os erros e desistências (compra real recusada, preço suspeito…)
  const ERR_ACT = /^(REAL falhou|REAL não copiou|preço suspeito)$/;
  function renderErrs() {
    const L = (D.feed || []).filter((e) => ERR_ACT.test(String(e.action || "")));
    $("hErrSub").textContent = L.length + " nos registros recentes · o motivo e a dica ficam também no Relatório do dia (modo Real)";
    table("hErr", ["Quando", "Token", "O que houve", "Motivo"], L.map((e) => [dt(e.at), pfM(e.mint || "", e.symbol),
      '<span class="tag ' + (e.action === "preço suspeito" ? "pause" : "loss") + '">' + esc(e.action) + "</span>" + (/^REAL/.test(e.action) || e.real ? ' <span class="tag real">REAL</span>' : ' <span class="tag sim">FICTÍCIA</span>'),
      '<span class="wrapcell">' + esc(e.reason || "") + "</span>"]), "Nenhum erro ou falha nos registros recentes.");
  }
  // 0.31.79 (pedido do dono): o Feed mostra por padrão só o que os TRADERS fizeram; as compras automáticas (Explorar, Base,
  // botão Comprar) ficam no botão "Tudo"
  let FEEDF = "traders";
  function renderFeed() {
    const all = D.feed || [], L = FEEDF === "all" ? all : all.filter((e) => e.wallet && e.wallet !== "manual");
    if ($("feedSub")) $("feedSub").textContent = FEEDF === "all" ? "tudo o que o bot registrou, inclusive compras automáticas" : L.length + " registros de traders · " + (all.length - L.length) + " das compras automáticas ficam em \"Tudo\"";
    document.querySelectorAll("[data-feedf]").forEach((b) => b.classList.toggle("on", b.dataset.feedf === FEEDF));
    table("tFeed", ["Hora", "Trader", "Token", "Trader fez", "SOL", "Mcap", "O bot"], L.map((e) => [dt(e.at), pfW(e.wallet, e), pfM(e.mint, e.symbol), e.kind === "buy" ? '<span class="tag buy">Compra</span>' : '<span class="tag loss">Venda</span>', s4(e.sol), e.mcap_sol == null ? "–" : f(e.mcap_sol, 0) + " SOL",
      '<span style="white-space:normal;display:block;max-width:420px" class="' + (e.action === "não copiou" ? "dim" : "") + '"><b>' + esc(e.action) + "</b>: " + esc(e.reason) + "</span>"]), "O feed enche quando os traders copiados fizerem algo.");
  }

  // 0.32.194 (pedido do dono): os mesmos quadrados da REAL na aba FICTÍCIA
  // 0.32.205 (pedido do dono): a carteira REAL avisa quando está diferente da FICTÍCIA e aplica a configuração da fictícia
  // num clique. Só as opções que existem nas duas com nomes diferentes; o resto (stops, alvos, filtros) já é o mesmo.
  // Aplicar nunca liga a carteira REAL: só copia os valores.
  const SIM2REAL = [["pump_copy_sol", "pump_real_max_sol", "SOL por compra", "n"], ["pump_max_open", "pump_real_max_open", "Posições ao mesmo tempo", "n"],
    ["pump_copy_other", "pump_copy_other_real", "Copiar também fora da pump.fun", "b"]];
  function realSyncDiff() {
    const c = cfg(), fmt = (v, t) => t === "b" ? (v ? "Ligado" : "Desligado") : v == null ? "–" : String(v).replace(".", ",");
    return SIM2REAL.map(([s, r, nm, t]) => { const a = c[s], b = c[r], same = t === "b" ? !!a === !!b : Number(a) === Number(b);
      return { s, r, nm, t, a, b, same, fa: fmt(a, t), fb: fmt(b, t) }; });
  }
  function renderRealSync() {
    const el = $("rSync"); if (!el || !D) return;
    const L = realSyncDiff(), dif = L.filter((x) => !x.same);
    el.className = "rsync " + (dif.length ? "diff" : "same");
    const RK = SIM2REAL.map((x) => x[1]), ap = CHV.versoes.find((v) => v.origem === "aplicou a configuração da FICTÍCIA na REAL");
    const last = ap ? '<div class="rs-v muted small">Aplicada na <b>versão ' + ap.n + "</b> · " + esc(dt(ap.em)) + ' <button class="btn sm" data-rsundo="' + ap.n + '">Desfazer esta aplicação</button>' + ' <a href="#carteiras" data-rshist="1">Histórico de config</a></div>' : "";
    el.innerHTML = '<div class="rs-t">' + (dif.length ? "<b>Sua configuração REAL está diferente da FICTÍCIA</b> em " + dif.length + (dif.length === 1 ? " opção: " : " opções: ") + dif.map((x) => esc(x.nm)).join(", ") + "."
      : "<b>Sua configuração REAL está igual à FICTÍCIA.</b> Stops, alvos e filtros são os mesmos nas duas (Valem para as duas).") + "</div>" +
      '<div class="rs-b">' + (dif.length ? '<button class="btn sm" data-rsync="ver">Ver o que está diferente</button>' : "") +
      '<button class="btn sm' + (dif.length ? " primary" : "") + '" data-rsync="aplicar"' + (dif.length ? "" : " disabled") + ">Aplicar a configuração da fictícia</button></div>" + last;
    el.dataset.rk = RK.join(",");
  }
  function openRealSync() {
    const L = realSyncDiff();
    $("jtMT").textContent = "REAL × FICTÍCIA"; $("jtMS").textContent = L.filter((x) => !x.same).length + " de " + L.length + " opções diferentes";
    $("jtMB").innerHTML = '<div class="tbl-wrap"><table id="rsT" class="daytbl"></table></div><p class="muted small" style="margin:10px 0 0">Stops, alvos, filtros e o resto das regras ficam em Valem para as duas: já são os mesmos nas duas carteiras. Aplicar copia só os valores da FICTÍCIA para a REAL; não liga a carteira REAL.</p>' +
      '<div class="row" style="margin-top:12px"><button class="btn sm primary" data-rsync="aplicar">Aplicar a configuração da fictícia</button></div>';
    table("rsT", ["Opção", "FICTÍCIA", "REAL (agora)", ""], L.map((x) => [esc(x.nm), esc(x.fa), esc(x.fb), x.same ? '<span class="tag win">igual</span>' : '<span class="tag pause">diferente</span>']), "–");
    $("jtM").hidden = false;
  }
  async function rsUndo(n) {
    const v = CHV.versoes.find((x) => x.n === n), M = ((v && v.mudou) || []).filter((m) => SIM2REAL.some((s) => s[1] === m.k));
    if (!confirm("Desfazer a aplicação da versão " + n + "? A REAL volta aos valores de antes:\n\n" + (M.map((m) => (cfgLabel(m.k) || m.k) + ": " + chVal(m.para) + " → " + chVal(m.de)).join("\n") || "–") +
      "\n\nA carteira REAL continua como está (ligada ou desligada).")) return;
    const r = await BB.api("/api/pump/config/real-da-ficticia/desfazer", { body: { n } });
    toast(r.error || (r.mudou ? "Desfeito: a REAL voltou aos valores de antes da versão " + n : "Nada para desfazer: a REAL já tem esses valores"));
    await poll(true); CHV.sig = null; CHV.t = 0; await loadCfgHist(); renderRealSync();
  }
  async function applyRealSync() {
    const dif = realSyncDiff().filter((x) => !x.same); if (!dif.length) return;
    if (!confirm("Aplicar na carteira REAL os valores da FICTÍCIA?\n\n" + dif.map((x) => x.nm + ": " + x.fb + " → " + x.fa).join("\n") +
      "\n\nA carteira REAL continua como está (ligada ou desligada). Fica salvo no Histórico de config e dá para voltar.")) return;
    const r = await BB.api("/api/pump/config/real-da-ficticia", { body: {} });
    const errs = Object.entries(r.erros || {});
    toast(r.error || (errs.length ? "Não aplicado: " + errs.map((e) => e[0].replace("pump_", "") + " (" + e[1] + ")").join(", ") : "REAL igual à FICTÍCIA" + (r.versao ? ": salvo como versão " + r.versao + " (dá para voltar)" : "")));
    await poll(true); CHV.sig = null; CHV.t = 0; await loadCfgHist(); renderRealSync();
    if (!$("jtM").hidden && $("jtMT").textContent === "REAL × FICTÍCIA") $("jtM").hidden = true;
  }
  function renderSimW() {
    const c = cfg(), w = (D && D.wallet) || {}, p = (D && D.sol_usd) || 0, cash = +w.cash_sol || 0, sol = +c.pump_copy_sol || 0;
    const on = c.pump_sim_on !== false, sb = $("simB");
    sb.textContent = on ? "Ligado" : "Desligado"; sb.className = "btn tgl sw " + (on ? "on" : "off"); sb.setAttribute("aria-checked", String(on));
    $("simBarS").textContent = on ? "ligada · dinheiro de mentira, para medir sem risco" : "desligada · não abre compra nova; as abertas seguem até sair. As telas automáticas (Explorar, Base…) também não compram na REAL; a cópia de traders continua na REAL, se ela estiver ligada";
    simSinceDraw();
    kpis("wKpisS", [["Saldo da carteira", s4(cash) + " SOL", p ? "≈ $" + f(cash * p, 2) : "", "wallet"],
      ["USDC na carteira", "0 SOL", "a carteira fictícia só usa SOL", "pnl"],
      ["Compras possíveis", sol ? String(Math.max(0, Math.floor(cash / (sol * 1.02 + (+c.pump_priority_sol || 0))))) : "–", "de " + s4(sol) + " SOL", "pos"],
      ["Resultado fictício", sg(w.pnl_sol, ""), (w.count || 0) + " trades · " + (w.open || 0) + " abertas", "tr"]]);
    $("simInfo").innerHTML = '<div class="cfgs" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr))">' +
      [["Carteira", on ? '<span class="up">ligada</span>' : '<span class="down">desligada</span>'], ["Saldo inicial", s4(c.pump_sim_balance_sol) + " SOL"], ["Em posições", s4(w.open_value_sol || 0) + " SOL"], ["Posições abertas", w.open || 0], ["Trades fechados", w.count || 0]]
        .map((x) => '<div><span class="k">' + x[0] + '</span><span class="v">' + x[1] + "</span></div>").join("") + "</div>";
  }

  // 0.32.444 (pedido do dono: "0,008 aqui e 0,10 no BOOST, está confuso"): o valor que cada tela usa na REAL, igual ao servidor
  // (PumpFun._real_buy_run): BOOST = Valor por entrada das Regras do BOOST (o da REAL se ela usa regras próprias); Explorar = valor
  // próprio, nunca acima do da cópia; o resto = "SOL por compra de trader copiado" (pode ficar menor pela confiança no trader).
  // 0.32.455 (pedido do dono: "pra mim fala REAL ligada e a cópia está desligada"): cada linha diz se a tela COMPRA e se vai para a
  // REAL. A cópia de traders vai para a REAL sempre que a carteira REAL está ligada (o "Espelhar 100%" só muda o jeito: com ele a
  // REAL acompanha a fictícia, sem ele compra direto).
  function realLines(c) {
    const on = !!((D && D.real) || {}).enabled, mx = +c.pump_real_max_sol || 0, ar = +c.pump_ar_real_sol || 0, bm = +(c.pump_bmr_on ? c.pump_bmr_sol : c.pump_bm_sol) || 0;
    const any = (ks) => ks.some((k) => !!c[k]);
    return [
      { n: "Cópia de traders", d: "Top traders, Maiores traders, Carteiras em estudo, Copiar igual", v: mx, buy: !!c.pump_copy_enabled, real: on, h: "#traders",
        bk: "chave Cópia de traders (Top traders)", rk: "carteira REAL ligada", w: "Top traders → Cópia de traders → SOL por compra na REAL" },
      { n: "BOOST da migração", d: (c.pump_bmr_on ? "usa as Regras da REAL do BOOST" : "usa as Regras da FICTÍCIA do BOOST") + (c[c.pump_bmr_on ? "pump_bmr_step_on" : "pump_bm_step_on"] ? " · muda o valor depois de alguns trades" : ""), v: bm, buy: !!c.pump_bm_on, real: on && !!c.pump_bm_real, h: "#boost",
        bk: "BOOST → Entrar sozinho", rk: "BOOST → Também na REAL", w: "BOOST → Regras do BOOST → Valor por entrada" + (c.pump_bmr_on ? " (Regras da REAL)" : "") },
      { n: "Explorar", d: ar > 0 ? "valor próprio, nunca acima do da cópia de traders" : "sem valor próprio: usa o da cópia de traders", v: ar > 0 ? Math.min(ar, mx) : mx, buy: !!c.pump_ex_auto_on, real: on && !!c.pump_ex_real_on, h: "#explorar",
        bk: "Explorar → compra automática", rk: "Explorar → também na REAL", w: "Explorar → Proteções → valor na real" },
      { n: "As outras telas", d: "Base, Aba do Bruxo, Jev Trade, Calls e o botão Comprar", v: mx, buy: any(["pump_auto_on", "pump_bx_on", "pump_jt_wallet", "pump_calls_auto_on"]), real: on && any(["pump_auto_real", "pump_bx_real", "pump_jt_real", "pump_calls_real"]), h: "#traders",
        bk: "a chave de cada tela", rk: "o \"também na REAL\" de cada tela", w: "o mesmo da cópia de traders (Top traders → Cópia de traders)" }];
  }
  const rlState = (x) => !x.buy ? ["off", "não compra"] : x.real ? ["on", "comprando na REAL"] : ["sim", "só na FICTÍCIA"];
  let RWA_SIG = "";
  function renderRwAmt(c, p) {
    const L = realLines(c), sig = JSON.stringify([L.map((x) => [x.v, x.buy, x.real, x.d]), p]);
    const tg = $("realTags");
    if (tg && tg.dataset.sig !== sig) {
      tg.dataset.sig = sig;
      tg.innerHTML = L.map((x) => { const s = rlState(x); return '<span class="rtg ' + s[0] + '" title="' + esc(x.d) + '"><b>' + esc(x.n) + "</b> " + s4(x.v) + " SOL · " + s[1] + "</span>"; }).join("");
    }
    const box = $("rwAmt"); if (!box || sig === RWA_SIG) return; RWA_SIG = sig;
    box.innerHTML = '<div class="rwamt">' + L.map((x) => { const s = rlState(x);
      return '<a class="rwa" href="' + x.h + '"' + (x.h === "#traders" ? ' data-gotrt="top"' : x.h === "#boost" && c.pump_bmr_on ? " data-gobmr=\"1\"" : "") + '><div><b>' + esc(x.n) + '</b> <span class="tag ' + (s[0] === "on" ? "win" : s[0] === "sim" ? "sim" : "neutral") + '">' + s[1] + "</span><small>" + esc(x.d) + "</small>" +
        '<small>Compra: ' + (x.buy ? '<span class="up">ligada</span>' : '<span class="down">desligada</span>') + " (" + esc(x.bk) + ") · REAL: " + (x.real ? '<span class="up">ligada</span>' : '<span class="down">desligada</span>') + " (" + esc(x.rk) + ")</small></div>" +
        '<div class="rwa-v"><b>' + s4(x.v) + " SOL</b><small>" + (p ? "≈ $" + f(x.v * p, 2) : "") + "</small></div><div class=\"rwa-w\">Onde muda o valor: " + esc(x.w) + " →</div></a>"; }).join("") + "</div>" +
      '<p class="muted small" style="margin:8px 0 0">"Comprando na REAL" = a tela está ligada e a REAL dela também, com a carteira REAL ligada. As travas da REAL (lucro na fictícia, idade mínima do token, perda do dia) ainda podem barrar uma compra.</p>';
  }
  // ------------------------------------------------------------------ execução real
  function renderReal() {
    const c = cfg(), R = D ? D.real || {} : {}, w = W || {}, p = w.sol_usd || (D && D.sol_usd) || 0, Rw = (D && D.real_wallet) || {};
    const Al = R.alertas || [];
    $("rwAlert").hidden = !Al.length;
    $("rwAlert").innerHTML = Al.length ? "<b>Saída da carteira que não é do robô:</b> " + Al.map((a) => dt(a.t) + " · " + s4(a.sol) + " SOL" + (a.tokens ? " e " + a.tokens + " token(s)" : "") + ' · <a href="https://solscan.io/tx/' + encodeURIComponent(a.sig) + '" target="_blank" rel="noopener">ver</a>').join("<br>") + "<br>Se não foi você, tire o saldo e troque de carteira agora." : "";
    $("rwGuard").textContent = "Vigia da carteira: confere a cada minuto se saiu SOL ou token numa transação que não é do robô e avisa aqui, no sino e no Telegram. Só avisa, não bloqueia." + (R.vigia_at ? " Última conferência: " + dt(R.vigia_at) + "." : "");
    kpis("wKpis", w.configured ? [["Saldo da carteira", w.sol == null ? "–" : s4(w.sol) + " SOL", p && w.sol != null ? "≈ $" + f(w.sol * p, 2) : esc(w.error || ""), "wallet"],
      ["USDC na carteira", w.usdc_in_sol == null ? "–" : s4(w.usdc_in_sol) + " SOL", "$" + f(w.usdc || 0, 2) + " USDC — troque por SOL para usar", "pnl"],
      ["Compras possíveis", w.sol == null || !c.pump_real_max_sol ? "–" : String(Math.max(0, Math.floor((w.sol - (w.reserve_sol || 0.02)) / (c.pump_real_max_sol * 1.02 + 0.0006)))), "de " + s4(c.pump_real_max_sol) + " SOL (guarda 0,02 SOL p/ taxas)", "pos"],
      ["Resultado real", sg(Rw.pnl_sol, ""), (Rw.count || 0) + " trades · " + (Rw.open || 0) + " abertas", "tr"]]
      : [["Saldo da carteira", "–", "cole a chave no topo desta aba", "wallet"], ["USDC na carteira", "–", "carteira não configurada", "pnl"], ["Compras possíveis", "–", "de " + s4(c.pump_real_max_sol) + " SOL", "pos"],
        ["Resultado real", sg(Rw.pnl_sol, ""), (Rw.count || 0) + " trades · " + (Rw.open || 0) + " abertas", "tr"]]);
    const b = $("realB"); b.textContent = R.enabled ? "Ligado" : "Desligado"; b.title = R.enabled ? "Clique para desligar" : "Clique para ligar"; b.className = "btn tgl sw " + (R.enabled ? "on" : "off"); b.setAttribute("aria-checked", String(!!R.enabled));
    $("realSub").textContent = R.enabled ? "LIGADA — compras de verdade · quanto cada tela compra:" : "desligada · nada compra na REAL · valores de cada tela quando ligar:";
    $("realInfo").innerHTML = '<div class="cfgs" style="grid-template-columns:repeat(auto-fill,minmax(200px,1fr))">' +
      [["Carteira do bot", R.wallet_configured ? '<span class="up">configurada</span>' : '<span class="down">não configurada</span>'], ["Endereço", R.address ? '<a href="https://solscan.io/account/' + encodeURIComponent(R.address) + '" target="_blank" rel="noopener">' + esc(shortW(R.address)) + "</a>" : "–"],
        ["Chave PumpPortal (opcional)", R.api_key_set ? "salva" : "não"], ["Trava do servidor", R.allowed ? '<span class="up">liberado</span>' : '<span class="down">travado (.env)</span>'], ["Fila real", ((D && D.real_pending) || {}).queue || 0]]
        .map((x) => '<div><span class="k">' + x[0] + '</span><span class="v">' + x[1] + "</span></div>").join("") + "</div>";
    renderRwAmt(c, p);
    $("rMaxN").textContent = "Só a cópia de traders (e as telas sem valor próprio). O BOOST e o Explorar têm o valor deles: veja o quadro em Carteiras → REAL. Cada cópia real compra no máximo este valor (+ taxa da pump.fun, 0,5% da PumpPortal e taxa de rede)." + (p && c.pump_real_max_sol ? " ≈ $" + f(c.pump_real_max_sol * p, 2) : "");
    $("rLossU").textContent = p && c.pump_real_daily_loss_sol ? "≈ $" + f(c.pump_real_daily_loss_sol * p, 2) : "";
    // 0.32.255 (dono: "limita em 20 sendo que configurei 40"): o 40 era da REAL e o 20 da FICTÍCIA; com o espelho, a REAL
    // só abre quando a fictícia abre, então o menor dos dois manda
    const rmh = $("rMaxHint");
    if (rmh) {
      const fo = +c.pump_max_open || 0, ro = +c.pump_real_max_open || 0;
      rmh.innerHTML = "Só a carteira REAL. A FICTÍCIA tem o limite próprio (hoje <b>" + fo + "</b>) na aba FICTÍCIA." +
        (c.pump_real_mirror !== false && fo < ro ? ' <span class="down">Com "Espelhar 100%" ligado a REAL só abre quando a fictícia abre: na prática o limite é ' + fo + ". Suba o da FICTÍCIA para " + ro + " ou mais.</span>" : "");
    }
    $("cvN").textContent = p ? "1 SOL = $" + f(p, 2) + " · 1 USDC = " + s4(1 / p) + " SOL" : "aguardando preço do SOL";
  }
  function conv(src) { const p = (W && W.sol_usd) || (D && D.sol_usd) || 0; if (!p) return; if (src === "u") { const u = +$("cvU").value || 0; $("cvS").value = u ? (u / p).toFixed(4) : ""; } else { const x = +$("cvS").value || 0; $("cvU").value = x ? (x * p).toFixed(2) : ""; } }
  async function swap(b) {
    const u = +$("cvU").value || 0; if (!u) { toast("Digite quantos USDC quer trocar."); return; }
    b.disabled = true; $("swN").textContent = "Cotando…";
    const q = await BB.api("/api/pump/swap/quote?usdc=" + u);
    if (q.error) { $("swN").textContent = q.error; b.disabled = false; return; }
    $("swN").textContent = "Cotação: " + f(q.usdc, 2) + " USDC → " + s4(q.sol_out) + " SOL (" + (q.venue || "") + ", impacto " + f(q.impact_pct || 0, 3) + "%)";
    if (!confirm("Trocar " + f(q.usdc, 2) + " USDC por cerca de " + s4(q.sol_out) + " SOL na carteira do bot (via " + (q.venue || "Jupiter") + ")?\n\nIsto é uma transação REAL.")) { b.disabled = false; return; }
    $("swN").textContent = "Enviando a troca…";
    const r = await BB.api("/api/pump/swap", { body: { usdc: u, confirm: true } }); b.disabled = false;
    if (r.ok) { $("swN").textContent = "Feito: recebeu " + s4(r.sol_received) + " SOL · saldo agora " + s4(r.sol_balance) + " SOL"; $("cvU").value = ""; $("cvS").value = ""; }
    else $("swN").textContent = "Não trocou: " + (r.error || r.reason || r.status || "erro");
    walletLoad(true);
  }
  // 0.32.199 (pedido do dono): histórico da configuração, com Voltar para uma versão
  const chVal = (v, k) => (k && bmStepVal(k, v) ? bmStepVal(k, v) : v === true ? "Ligado" : v === false ? "Desligado" : v == null ? "–" : esc(String(v).replace(".", ",")));
  const chItem = (x) => esc(cfgLabel(x.k) || x.k) + ": " + chVal(x.de) + " → " + chVal(x.para);
  // 0.32.200 (pedido do dono): cada versão diz quais abas mudaram, e dá para voltar só as abas escolhidas ou tudo
  let CHMAP = null, CHM = null;
  const CHV = { versoes: [], sig: null, t: 0 };
  function chAba(k) {
    if (!CHMAP && ME) { CHMAP = {}; cfgItems().forEach((x) => { const ct = (x.ct || "").replace(/\s+/g, " ").replace(/(REAL|FICTÍCIA) \1$/, "$1"); CHMAP[x.k] = x.v === "carteiras" ? (ct || x.vt) : x.vt + (ct ? " · " + ct : ""); }); }
    return (CHMAP && CHMAP[k]) || "Outras opções";
  }
  function chGroups(L) {
    const by = {};
    L.forEach((x) => { const a = chAba(x.k); (by[a] = by[a] || []).push(x); });
    return Object.keys(by).sort((a, b) => (a === "Outras opções") - (b === "Outras opções") || a.localeCompare(b, "pt-BR")).map((aba) => ({ aba, items: by[aba], keys: by[aba].map((x) => x.k) }));
  }
  const chWhat = (M) => chGroups(M).map((g) => '<div class="chg"><b>' + esc(g.aba) + '</b><span class="wrapcell">' + g.items.slice(0, 3).map(chItem).join(" · ") + (g.items.length > 3 ? " · e mais " + (g.items.length - 3) : "") + "</span></div>").join("");
  const chKeysOf = (card) => [...new Set([...card.querySelectorAll("[data-cfg]:not([data-clone]),[data-toggle]:not([data-clone]),[data-hcfg]")].map((e) => e.dataset.cfg || e.dataset.toggle || e.dataset.hcfg))];
  // No topo de cada quadro: em que versão ele mudou por último e o botão de voltar só ele para a versão de antes
  // 0.32.533 (pedido do dono, 28/11: "Só na REAL muito longa"): resumo de cada bloco fechado, para ver o que vale sem abrir
  function realOnlySum() {
    const c = cfg() || {}; if (!$("rgS1")) return;
    const on = (k) => !!c[k], chip = (t, v) => '<span class="rgc ' + (v === true ? "on" : v === false ? "off" : "") + '">' + t + (v === true ? " ON" : v === false ? " OFF" : "") + "</span>";
    const n = (v, d) => (v == null || v === "" ? "–" : String(+v).replace(".", ",")) + (d || "");
    const set = (id, h) => { const e = $(id); if (e && e.dataset.h !== h) { e.dataset.h = h; e.innerHTML = h; } };
    set("rgS1", chip("Espelhar 100%", on("pump_real_mirror")) + chip("Cópia exata", on("pump_real_exact")) + chip("Espelho total", on("pump_real_full_mirror")) +
      chip("Lucro antes", on("pump_real_need_win")) + chip("Só quem dá resultado", on("pump_edge_on")) +
      (on("pump_tab_gate_on") ? chip("Trava por tela: " + n(c.pump_tab_gate_n) + " em " + n(c.pump_tab_gate_days) + " d") : chip("Trava por tela", false)) +
      chip("Idade mín. " + n(c.pump_real_min_age_min, " min")) + chip("Fora da curva", on("pump_real_no_curve")));
    const T = [...document.querySelectorAll("#realTabs [data-toggle]")], ligadas = T.filter((b) => b.classList.contains("on")).length;
    set("rgS2", T.length ? chip(ligadas + " de " + T.length + " telas ligadas na REAL") : "");
    set("rgS3", chip("Perda do dia " + n(c.pump_real_daily_loss_sol, " SOL")) + chip("Slippage " + n(c.pump_real_slippage_pct, "%")) +
      chip("Prioridade " + n(c.pump_priority_sol, " SOL")) + chip("Gorjeta " + n(c.pump_real_jito_tip_sol, " SOL")) + chip("Stop de ganho", on("pump_sg_real")));
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#rHintTgl"); if (!b) return;
    const card = $("realOnlyCard"), hide = !card.classList.toggle("hidehints");
    b.textContent = hide ? "Esconder explicações" : "Mostrar explicações"; b.setAttribute("aria-pressed", String(hide));
    try { localStorage.setItem("pf_rhint", hide ? "1" : "0"); } catch (er) { /* */ }
  });
  try { if (localStorage.getItem("pf_rhint") === "1") document.addEventListener("DOMContentLoaded", () => { const c = $("realOnlyCard"), b = $("rHintTgl"); if (c && b) { c.classList.remove("hidehints"); b.textContent = "Esconder explicações"; b.setAttribute("aria-pressed", "true"); } }); } catch (e) { /* */ }
  function renderCfgVer() {
    const sig = JSON.stringify(cfg());
    if (sig !== CHV.sig && Date.now() - CHV.t > 5000) { CHV.sig = sig; CHV.t = Date.now(); loadCfgHist(); }
    const has = new Set(CHV.versoes.map((v) => v.n)), view = document.body.classList.contains("viewas");
    document.querySelectorAll('[data-view="carteiras"] .card, [data-view="explorar"] .card').forEach((card) => {
      const h = card.querySelector(":scope > header > div"); if (!h || card.id === "allCfgCard") return;
      let el = h.querySelector(".cfgver");
      const ks = view ? [] : chKeysOf(card), v = ks.length ? CHV.versoes.find((x) => (x.mudou || []).some((m) => m.volta !== false && ks.includes(m.k))) : null;
      if (!v || !has.has(v.n - 1)) { if (el) el.remove(); return; }
      const html = "Esta aba mudou na <b>versão " + v.n + "</b> · " + esc(dt(v.em)) + ' <button type="button" class="btn sm" data-chver="' + (v.n - 1) + '">Voltar para a versão ' + (v.n - 1) + "</button>";
      if (!el) { el = document.createElement("div"); el.className = "cfgver"; h.appendChild(el); }
      if (el.dataset.h !== html) { el.dataset.h = html; el.innerHTML = html; }
    });
  }
  // 0.32.206 (pedido do dono): filtro "Carteiras (REAL × FICTÍCIA)" = versões que mexeram nas opções que existem nas duas carteiras
  let CHF = "tudo";
  const CHF_KEYS = new Set(["pump_copy_sol", "pump_real_max_sol", "pump_max_open", "pump_real_max_open", "pump_copy_other", "pump_copy_other_real", "pump_copy_enabled", "pump_other_min_liq_usd"]);
  async function loadCfgHist() {
    const r = await BB.api("/api/pump/config/historico", { quiet: true }); if (!r || r.error) { if ($("chT")) table("chT", ["Versão"], [], (r && r.error) || "Não consegui carregar."); return; }
    CHV.versoes = r.versoes || []; CHV.atual = r.atual;
    document.querySelectorAll("#chF [data-chf]").forEach((b) => b.classList.toggle("on", b.dataset.chf === CHF));
    const VV = CHF === "carteiras" ? (r.versoes || []).filter((v) => v.origem === "aplicou a configuração da FICTÍCIA na REAL" || (v.mudou || []).some((m) => CHF_KEYS.has(m.k))) : (r.versoes || []);
    // 0.32.530 (pedido do dono, 28/11: "tira as abas e o que mudou da tabela, rolagem gigante; clicando no que aconteceu abre uma
    // janela com tudo"): a linha fica só com versão, quando e o que aconteceu; o detalhe completo abre no clique
    table("chT", ["Versão", "Quando", "O que aconteceu", ""], VV.map((v) => {
      const M = v.mudou || [], atual = v.n === r.atual, G = M.length ? chGroups(M) : [];
      return ["<b>" + v.n + "</b>" + (atual ? ' <span class="tag win">atual</span>' : ""), dt(v.em),
        M.length ? '<button type="button" class="chdet" data-chdet="' + v.n + '"><span>' + esc(v.origem || "mudou") + '</span><small>' + chOpts(M.length) + " em " + G.length + (G.length === 1 ? " aba" : " abas") + " · " + esc(G.slice(0, 2).map((g) => g.aba).join(", ")) + (G.length > 2 ? "…" : "") + " ▸</small></button>" : esc(v.origem || "–"),
        (v.origem === "aplicou a configuração da FICTÍCIA na REAL" ? '<button type="button" class="btn sm" data-rsundo="' + v.n + '">Desfazer esta aplicação</button> ' : "") +
        (atual ? "" : '<button type="button" class="btn sm" data-chback="' + v.n + '">Voltar para esta</button>')];
    }), CHF === "carteiras" ? "Nenhuma mudança nas opções das carteiras FICTÍCIA e REAL ainda." : "Nenhuma versão guardada ainda. A primeira aparece assim que o servidor carregar a sua conta.");
    const A = r.aceitas || [];
    $("chACard").hidden = !A.length;
    table("chA", ["Quando", "Configuração aceita", "Abas", ""], A.map((a) => [dt(a.em), esc((a.de || "outra conta") + (a.parte ? " · " + a.parte : "")), '<span class="wrapcell">' + esc(chGroups((a.keys || []).map((k) => ({ k }))).map((g) => g.aba).join(" · ") || "–") + " (" + a.n + (a.n === 1 ? " opção" : " opções") + ")</span>", '<button type="button" class="btn sm" data-choffer="' + a.id + '">Voltar para antes</button>']));
  }
  const chOpts = (n) => n + (n === 1 ? " opção" : " opções");
  function chDetail(n) {
    const v = CHV.versoes.find((x) => x.n === +n); if (!v) return;
    const G = chGroups(v.mudou || []);
    ovShow("Versão " + v.n + " · " + (v.origem || "mudou"), dt(v.em) + " · " + chOpts((v.mudou || []).length) + " em " + G.length + (G.length === 1 ? " aba" : " abas"),
      G.map((g) => '<div class="chgrp"><b>' + esc(g.aba) + '</b> <span class="muted">' + chOpts(g.items.length) + '</span></div><ul class="chlist">' + g.items.map((x) => "<li>" + chItem(x) + "</li>").join("") + "</ul>").join("") +
      '<div class="row" style="margin-top:12px;gap:8px;flex-wrap:wrap">' + (v.n === CHV.atual ? '<span class="tag win">esta é a versão atual</span>' : '<button type="button" class="btn primary" data-chback="' + v.n + '">Voltar para esta versão</button>') + "</div>");
  }
  document.addEventListener("click", (e) => { const b = e.target.closest("[data-chdet]"); if (b) { e.preventDefault(); chDetail(b.dataset.chdet); } });
  async function chAsk(q, body, only) {
    const d = await BB.api("/api/pump/config/historico/diff?" + q); if (!d || d.error) { toast((d && d.error) || "Não consegui comparar."); return; }
    const inOnly = (x) => !only || only.includes(x.k), M = (d.mudaria || []).filter(inOnly), F = (d.fora || []).filter(inOnly), G = chGroups(M), marcar = !only && G.length > 1;
    CHM = { body, G, only: !!only };
    const grupo = (g, i) => (marcar ? '<label class="chgrp"><input type="checkbox" data-chsel="' + i + '"> <b>' + esc(g.aba) + '</b> <span class="muted">' + chOpts(g.items.length) + "</span></label>" : '<div class="chgrp"><b>' + esc(g.aba) + '</b> <span class="muted">' + chOpts(g.items.length) + "</span></div>") +
      '<ul class="chlist">' + g.items.map((x) => "<li>" + chItem(x) + "</li>").join("") + "</ul>";
    const botoes = !M.length ? "" : only ? '<button type="button" class="btn primary" data-chgo="only">Voltar estas opções</button>'
      : (marcar ? '<button type="button" class="btn primary" data-chgo="sel" id="chSel" disabled>Marque as abas para voltar</button> ' : "") + '<button type="button" class="btn' + (marcar ? "" : " primary") + '" data-chgo="all">Voltar tudo (' + chOpts(M.length) + ")</button>";
    ovShow("Voltar: " + d.nome, !M.length ? "nenhuma opção muda" : only ? "só estas opções · " + chOpts(M.length) : chOpts(M.length) + " em " + G.length + (G.length === 1 ? " aba" : " abas") + (marcar ? " · escolha quais voltar ou volte tudo" : ""),
      (M.length ? G.map(grupo).join("") : '<p class="muted">' + (only ? "Estas opções já estão iguais a essa versão." : "Esta versão já é igual à configuração de agora.") + "</p>") +
      (F.length ? '<p class="muted small">' + F.length + " opção(ões) ficam como estão: valores e chaves da REAL, Telegram e a chave da FICTÍCIA nunca voltam por aqui.</p>" : "") +
      (botoes ? '<div class="row" style="margin-top:12px;flex-wrap:wrap;gap:8px">' + botoes + "</div>" : ""));
  }
  const chChecked = () => [...document.querySelectorAll("[data-chsel]:checked")].flatMap((c) => CHM.G[+c.dataset.chsel].keys);
  document.addEventListener("change", (e) => {
    if (!e.target.dataset || e.target.dataset.chsel === undefined || !$("chSel")) return;
    const n = chChecked().length;
    $("chSel").disabled = !n; $("chSel").textContent = n ? "Voltar as abas marcadas (" + chOpts(n) + ")" : "Marque as abas para voltar";
  });
  document.addEventListener("click", async (e) => {
    const t = e.target.closest && e.target.closest("[data-chback],[data-choffer],[data-chver],[data-chgo]"); if (!t) return;
    if (t.dataset.chback) return chAsk("n=" + encodeURIComponent(t.dataset.chback), { n: +t.dataset.chback });
    if (t.dataset.choffer) return chAsk("offer=" + encodeURIComponent(t.dataset.choffer), { offer: +t.dataset.choffer });
    if (t.dataset.chver) return chAsk("n=" + encodeURIComponent(t.dataset.chver), { n: +t.dataset.chver }, chKeysOf(t.closest(".card")));
    const modo = t.dataset.chgo, keys = modo === "sel" ? chChecked() : modo === "only" ? CHM.G.flatMap((g) => g.keys) : null;
    if (keys && !keys.length) return;
    t.disabled = true;
    const r = await BB.api("/api/pump/config/historico/voltar", { body: Object.assign({}, CHM.body, keys ? { keys } : {}) });
    $("jtM").hidden = true;
    toast(r.error || "Configuração voltou: " + r.nome + " (" + chOpts(r.mudou) + ").");
    await poll(true); CHV.sig = null; CHV.t = 0; loadCfgHist(); if (typeof loadApplied === "function") loadApplied();
  });
  // 0.32.198 (pedido do dono): janela para digitar LIGAR, no lugar da caixinha do navegador
  let LIG = null;
  function askLigar(titulo, html) {
    if (LIG) LIG(false);
    $("ligMT").textContent = titulo; $("ligB").innerHTML = html; $("ligI").value = ""; $("ligGo").disabled = true; $("ligGo").textContent = titulo;
    $("ligM").hidden = false; setTimeout(() => $("ligI").focus(), 30);
    return new Promise((res) => { LIG = (v) => { LIG = null; $("ligM").hidden = true; res(v); }; });
  }
  const ligOk = () => ($("ligI").value || "").trim().toUpperCase() === "LIGAR";
  document.addEventListener("input", (e) => { if (e.target.id === "ligI") $("ligGo").disabled = !ligOk(); });
  document.addEventListener("keydown", (e) => { if (e.target.id === "ligI" && e.key === "Enter" && ligOk() && LIG) LIG(true); if (e.key === "Escape" && LIG) LIG(false); });
  document.addEventListener("click", (e) => { if (!LIG) return; if (e.target.id === "ligGo") LIG(true); else if (e.target.id === "ligX" || e.target.id === "ligM") LIG(false); });
  async function simToggle() {
    const c = cfg();
    if (c.pump_sim_on === false) {
      const ok = await askLigar("Ligar a carteira FICTÍCIA", "<p>Ela volta a abrir compras novas de <b>" + esc(s4(c.pump_copy_sol)) + " SOL</b> fictícios, nas abas que estiverem ligadas. Não gasta dinheiro de verdade.</p>");
      if (!ok) { toast("Carteira FICTÍCIA continua desligada."); return; }
      await setCfg({ pump_sim_on: true }); toast("Carteira FICTÍCIA ligada.");
    } else {
      await setCfg({ pump_sim_on: false }); toast("Carteira FICTÍCIA desligada: não abre compra nova. As posições abertas seguem até sair.");
    }
    poll(true);
  }
  async function realToggle() {
    const R = (D && D.real) || {}, c = cfg();
    if (!R.enabled) {
      const ok = await askLigar("Ligar a carteira REAL", "<p>As compras passam a usar <b>dinheiro de verdade</b>: até <b>" + esc(s4(c.pump_real_max_sol)) + " SOL</b> cada, até " + esc(c.pump_real_max_open) + " posições. Continua ligada até você desligar, mesmo se o servidor reiniciar.</p>");
      if (!ok) { toast("Carteira REAL continua desligada."); return; }
      const r = await BB.api("/api/pump/real", { body: { enabled: true, confirm: "LIGAR" } }); toast(r.error || "Carteira REAL ligada.");
      if (!r.error) { await poll(true); realGuideDone(); return; }      // 0.32.530: veio do aviso do BOOST, mostra o que ficou ligado
    } else { const r = await BB.api("/api/pump/real", { body: { enabled: false } }); toast(r.error || "Execução real desligada."); }
    poll(true);
  }

  // ------------------------------------------------------------------ chaves / admin / auditoria
  const KEY_HINT = { telegram_bot_token: "Crie um bot no Telegram com o @BotFather e cole o token aqui. Usado só para mandar os avisos para você.",
    telegram_chat_id: "Mande uma mensagem para o @userinfobot e cole o número (Id). Depois mande /start para o seu bot.", solanatracker_api_key: "Grátis em solanatracker.io → Data API. Usada para o ranking oficial dos top traders.",
    pumpportal_api_key: "Opcional. Só para dados extras pagos da PumpPortal.",
    wallet_private_key: "Chave privada (base58 da Phantom/Solflare ou os 64 números do id.json) de uma carteira NOVA só para o bot. Fica criptografada e só é usada no servidor para assinar.",
    rpc_url: "Opcional. Endereço https:// de um RPC próprio (Helius, QuickNode…) — mais rápido e sem limite do público.",
    jupiter_api_key: "Opcional. Aumenta o limite de cotações da Jupiter para a sua carteira.",
    jev_api_key: "Chave da API do Jev (TypeSafe AI). Só opina nos sinais da Aba do Bruxo (modo sombra, nunca compra). Veja a aba JEV.",
    alchemy_api_key: "Chave da Alchemy (Solana). Usada SÓ para analisar as carteiras ligadas ao DEV nos tokens do BOOST (bundle e mesma origem). Pode colar a chave ou o endereço https://solana-mainnet.g.alchemy.com/v2/…" };
  // 0.31.25: passo a passo de cada chave, para quem nunca fez (pedido do dono em 2026-10-27: "muito usuário sem
  // experiência"). Os nomes dos botões nos sites de fora podem mudar; por isso o texto diz o que procurar.
  const KEY_HOW = {
    solanatracker_api_key: { custo: "Tem plano grátis.", ganha: "Ranking oficial dos top traders, checagem de risco do token e a tela Explorar com a sua própria cota.",
      passos: ["Clique em \"Criar minha chave →\" (abre o site da Solana Tracker).", "Crie a conta (e-mail ou Google) e escolha o plano grátis (Free).",
        "No painel do site, abra Data API. A sua chave (API key) aparece ali.", "Clique para copiar a chave, volte aqui, cole no campo abaixo e clique em Salvar.",
        "Pronto quando aparecer \"Usando: sua chave\" em verde."] },
    pumpportal_api_key: { custo: "Opcional. A chave é grátis, mas os dados extras da PumpPortal são pagos.", ganha: "Dados extras do stream pago da PumpPortal (ranking próprio). Sem ela, o painel funciona normalmente.",
      passos: ["Clique em \"Criar minha chave →\" (abre a PumpPortal).", "Clique para gerar a chave (API key). O site também cria uma carteira junto: guarde tudo que ele mostrar, porque ele não mostra de novo.",
        "Copie só a API key, cole no campo abaixo e clique em Salvar.", "Não cole aqui a chave privada da carteira que a PumpPortal criou."] },
    jupiter_api_key: { custo: "Opcional. Tem plano grátis.", ganha: "Mais cotações por minuto (preço dos tokens) só para você.",
      passos: ["Clique em \"Criar minha chave →\" (abre o portal da Jupiter).", "Entre com a sua conta (e-mail ou Google).",
        "Procure API Keys e clique para criar uma chave nova. Abre a janela \"Create API Key\".",
        "Em Name, dê um nome de 5 a 32 letras (ex.: pumpfuncopy). \"api\" é curto demais.",
        "Escolha \"Server key\" (a da esquerda). É ela que usa o seu limite próprio; quem chama a Jupiter é o nosso servidor.",
        "Não escolha \"Publishable key\": ela usa o mesmo limite de quem não tem chave, então não melhora nada aqui.",
        "Clique em Create e copie a chave na hora (o site pode não mostrar de novo).",
        "Cole no campo abaixo e clique em Salvar. A chave fica criptografada e nunca volta para a tela."] },
    rpc_url: { custo: "Opcional. A Helius tem plano grátis.", ganha: "Leitura da rede Solana mais rápida e sem os limites do servidor público.",
      passos: ["Clique em \"Criar um RPC →\" (abre o painel da Helius).", "Crie a conta (e-mail, Google ou GitHub). O plano grátis basta.",
        "Na tela inicial (ou em RPCs/Endpoints), copie o endereço da Mainnet. Ele começa com https://mainnet.helius-rpc.com/?api-key=",
        "Cole o endereço inteiro no campo abaixo e clique em Salvar.", "Use sempre o da Mainnet, não o da Devnet."] },
    wallet_private_key: { custo: "Grátis. Só é usada no modo real (dinheiro de verdade).", ganha: "Permite o modo real e a troca USDC→SOL. No simulado não precisa.",
      passos: ["NUNCA use a sua carteira principal. Crie uma carteira NOVA só para o bot e coloque nela pouco saldo.",
        "Na Phantom (ou Solflare): clique na conta lá em cima → Adicionar/Criar conta nova.",
        "Na conta nova: Configurações → Gerenciar contas → a conta nova → Mostrar chave privada. Digite a senha da Phantom.",
        "Copie a chave privada, cole no campo abaixo e clique em Salvar. O endereço público aparece aqui para você conferir.",
        "Ninguém do suporte pede essa chave. Cole só aqui no painel, nunca em conversa."] },
    telegram_bot_token: { custo: "Grátis.", ganha: "Avisos do bot no seu Telegram (compras, stops, convites…).",
      passos: ["Clique no link (abre o @BotFather no Telegram) e toque em Iniciar.", "Mande /newbot.",
        "Escolha um nome (ex.: Meu PUMP) e depois um usuário que termine em bot (ex.: meupump123_bot).",
        "O BotFather responde com o token (números:letras). Copie, cole no campo abaixo e clique em Salvar.",
        "Abra o seu bot novo (link na resposta do BotFather) e toque em Iniciar. Sem isso ele não consegue mandar mensagem para você."] },
    alchemy_api_key: { custo: "Tem plano grátis (limite mensal de unidades de uso; cada token analisado gasta ~50 pedidos).", ganha: "O BOOST passa a mostrar quanto do token está de verdade com o DEV: carteiras financiadas por ele ou pela mesma origem e as que compraram no bloco da criação (bundle). Avisa e vai para o relatório.",
      passos: ["Clique em \"Criar minha chave →\" (abre o painel da Alchemy) e entre ou crie a conta.", "Crie um app (Create new app) e escolha a rede Solana (Mainnet).", "Copie a API key do app (ou o endereço https://solana-mainnet.g.alchemy.com/v2/…).",
        "Cole no campo abaixo e clique em Salvar. A chave fica criptografada e nunca volta para a tela.", "Em BOOST → Regras → Carteiras ligadas ao DEV aparece \"chave configurada\"; o próximo token que migrar já é analisado."] },
    jev_api_key: { custo: "Pago por uso, bem barato (cerca de US$ 0,04 por milhão de tokens de entrada; cada pergunta usa poucas centenas).", ganha: "O Jev dá a opinião dele (entrar/esperar/evitar) em cada sinal da Aba do Bruxo. A aba JEV mostra se ele acerta.",
      passos: ["Clique em \"Criar minha chave →\" (abre o site da TypeSafe AI).", "Entre com a sua conta e abra a parte de API keys.", "Crie uma chave nova e copie na hora.",
        "Cole no campo abaixo e clique em Salvar. A chave fica criptografada e nunca volta para a tela.", "Na aba JEV, os tokens começam a aparecer no próximo sinal da Aba do Bruxo."] },
    telegram_chat_id: { custo: "Grátis.", ganha: "Diz ao bot para quem mandar os avisos.",
      passos: ["Clique no link (abre o @userinfobot no Telegram) e toque em Iniciar.", "Ele responde com o seu Id (só números).",
        "Copie o número, cole no campo abaixo e clique em Salvar.", "Com as duas chaves salvas (token e Id), os avisos podem ser ligados."] },
  };
  function keyHow(k) {
    const h = KEY_HOW[k]; if (!h) return "";
    return '<details class="keyhow"><summary>Como fazer (passo a passo)</summary><div class="hint"><b>Custo:</b> ' + esc(h.custo) + "<br><b>O que melhora:</b> " + esc(h.ganha) + "</div>" +
      "<ol>" + h.passos.map((p) => "<li>" + esc(p) + "</li>").join("") + "</ol></details>";
  }
  const KEY_SHORT = { solanatracker_api_key: "Solana Tracker", pumpportal_api_key: "PumpPortal", wallet_private_key: "Carteira do bot", rpc_url: "RPC",
    jupiter_api_key: "Jupiter", telegram_bot_token: "Bot Telegram", telegram_chat_id: "Id Telegram", alchemy_api_key: "Alchemy", jev_api_key: "Jev" };
  const KEY_NEED = { solanatracker_api_key: "Recomendada", wallet_private_key: "Só modo real", pumpportal_api_key: "Opcional", rpc_url: "Opcional",
    jupiter_api_key: "Opcional", telegram_bot_token: "Para avisos", telegram_chat_id: "Para avisos", alchemy_api_key: "Carteiras do BOOST", jev_api_key: "Teste (sombra)" };
  const KEY_EDIT = {}; let KEY_SAVED = "", KEY_ERR_SIG = "";
  // 0.32.157 (pedido do dono): o erro que o Monitor mostra (ex.: Solana Tracker sem créditos) aparece também no cartão da chave
  function keyErr(k) {
    if (k !== "solanatracker_api_key") return null;
    const a = (D && D.apis && D.apis.solana_tracker) || {};
    const f = a.fonte || "";
    if (/a sua está sem créditos|sua chave \(sem créditos\)/i.test(f) || (/^sua chave/i.test(f) && /insufficient credits/i.test(a.error || "")))
      return "Os créditos do mês acabaram nesta chave (plano da Solana Tracker). " + (/^chave do sistema/i.test(f) ? "Por enquanto o painel está usando a chave do sistema." : "Sem créditos o ranking e os dados da Solana Tracker param até virar o mês ou você trocar de plano.");
    if (a.ok === false && a.error && /^sua chave/i.test(f)) return "A Solana Tracker recusou esta chave: " + a.error;
    return null;
  }
  function keysSync() {
    if (VIEW !== "config") return;
    const sig = String(keyErr("solanatracker_api_key") || "");
    if (sig !== KEY_ERR_SIG) { KEY_ERR_SIG = sig; loadSecrets(); }
  }
  async function loadSecrets() {
    const r = await BB.api("/api/secrets"); if (r.error) return;
    const w = r.wallet || {};
    // 0.31.27 (pedido do dono em 2026-10-27: "tudo junto, não dá para saber se foi configurado"): cada chave vira um
    // bloco com faixa colorida e estado em uma frase; configurada esconde o campo (botão Trocar), e o resumo fica no topo.
    const ks = Object.entries(r.keys), nOk = ks.filter(([, v]) => v.configured).length;
    KEY_ERR_SIG = String(keyErr("solanatracker_api_key") || "");
    const st = (v, k) => v.configured && keyErr(k) ? ["err", "✗ Configurada, com erro", keyErr(k)]
      : v.configured ? ["ok", "✓ Configurada", "A sua chave está salva e em uso."]
      : v.system ? ["sys", "Usando a chave do sistema", "Funciona só para ver os dados. Cole a sua para ter a sua própria cota."]
      : ["none", "Não configurada", "Nada salvo ainda."];
    $("secretsSum").innerHTML = '<div class="keysum"><b>' + nOk + " de " + ks.length + "</b> chaves configuradas" +
      ks.map(([k, v]) => '<span class="keychip ' + st(v, k)[0] + '">' + (st(v, k)[0] === "err" ? "✗ " : v.configured ? "✓ " : "") + esc(KEY_SHORT[k] || v.label) + "</span>").join("") + "</div>";
    // 0.32.444 (pedido do dono: "está confuso"): a chave da carteira fica só no topo de Carteiras → REAL; aqui vira atalho
    const block = ([k, v]) => {
      const [cls, title, sub] = st(v, k), open = !v.configured || KEY_EDIT[k];
      const extra = (k === "wallet_private_key" && w.address ? '<div class="keyinfo">Endereço público: <span class="mono">' + esc(w.address) + "</span></div>" : "") +
        (k === "rpc_url" && w.rpc_set ? '<div class="keyinfo">Servidor: <span class="mono">' + esc(w.rpc_host || "") + "</span></div>" : "");
      return '<div class="secret key-' + cls + (KEY_SAVED === k ? " just" : "") + '" id="key-' + k + '">' +
        '<div class="keyhead"><div><div class="name">' + esc(v.label) + (KEY_NEED[k] ? ' <span class="keyneed">' + esc(KEY_NEED[k]) + "</span>" : "") + "</div>" +
        '<div class="muted keydesc">' + esc(KEY_HINT[k] || "") + (v.link ? ' <a href="' + esc(v.link) + '" target="_blank" rel="noopener">' + (k === "wallet_private_key" ? "Criar uma carteira nova →" : k === "rpc_url" ? "Criar um RPC →" : "Criar minha chave →") + "</a>" : "") + "</div></div>" +
        '<div class="keystate"><div class="kst">' + title + '</div><div class="muted">' + (KEY_SAVED === k ? "Salva agora há pouco." : sub) + "</div></div></div>" + extra +
        (open ? '<div class="row keyrow"><input class="in" type="password" autocomplete="new-password" spellcheck="false" data-secret="' + k + '" placeholder="' + (v.configured ? "cole a chave nova para trocar" : "cole a sua chave aqui") + '">' +
          btn("Salvar", "secret-save", { k: k }, "primary") + (v.configured ? btn("Cancelar", "secret-edit", { k: k, off: "1" }) : "") + "</div>"
          : '<div class="row keyrow">' + btn("Trocar chave", "secret-edit", { k: k }) + btn("Remover", "secret-del", { k: k }, "tgl off") + "</div>") +
        keyHow(k) + "</div>";
    };
    $("secrets").innerHTML = ks.map(([k, v]) => k !== "wallet_private_key" ? block([k, v])
      : '<div class="secret key-' + st(v, k)[0] + '"><div class="keyhead"><div><div class="name">' + esc(v.label) + '</div><div class="muted keydesc">A chave da carteira fica no topo de Carteiras → REAL.</div></div>' +
        '<div class="keystate"><div class="kst">' + st(v, k)[1] + '</div><a class="btn sm" href="#carteiras" data-gowal="real">Abrir Carteiras → REAL</a></div></div></div>').join("");
    const wk = ks.find(([k]) => k === "wallet_private_key");
    if ($("rwKey")) $("rwKey").innerHTML = wk ? block(wk) : '<p class="muted">Chave da carteira indisponível.</p>';
  }
  async function loadSysKeys() {
    const r = await BB.api("/api/admin/keys"); if (r.error) return;
    { const K = Object.values(r.keys || {}), ok = K.filter((v) => v && (v.configured || v.configurada || v.set)).length; admBadge("admTnC", K.length ? ok + "/" + K.length : "", ok < K.length ? "warn" : ""); }   // 0.32.528
    $("sysKeys").innerHTML = Object.entries(r.keys).map(([k, v]) => '<div class="secret"><div><div class="name">' + esc(v.label) + '</div><div class="muted" style="font-size:12.5px">' + esc(KEY_HINT[k] || "") +
      (v.link ? ' <a href="' + esc(v.link) + '" target="_blank" rel="noopener">Onde criar →</a>' : "") + (v.updated_at ? "<br>Atualizada em " + dt(v.updated_at) : "") + "</div>" + keyHow(k) + "</div>" +
      "<div>" + (v.configured ? '<span class="tag win">Configurada: sim</span>' : '<span class="tag loss">Configurada: não</span>') + "</div>" +
      '<div class="row"><input class="in" type="password" autocomplete="new-password" spellcheck="false" data-syskey="' + k + '" placeholder="' + (v.configured ? "colar nova para trocar" : "colar aqui") + '">' +
      btn("Salvar", "syskey-save", { k: k }, "primary") + (v.configured ? btn("Remover", "syskey-del", { k: k }, "tgl off") : "") + "</div></div>").join("");
  }
  // 0.32.184 (pedido do dono): Configurações em abas e menu Log geral (registro de segurança e logs do servidor saíram de
  // Configurações e da Administração). A aba escolhida fica neste navegador.
  const USAR_V = ["usar", "estudo", "relatorios", "aprendizado", "fantasma", "elite", "igual", "base", "listanegra", "comparar", "novas",
    "tradershist", "explorar", "abas", "basegeral", "logs", "bruxo", "jevtrade", "jev", "calls"];
  const LIMPA_V = ["limpeza", "traders", "semanas", "ajuda"];
  let CFT = "copia", LGT = "conta", WALT = "sim";
  try { CFT = localStorage.getItem("pf_cfgtab") || "copia"; LGT = localStorage.getItem("pf_lgtab") || "conta"; WALT = ["real", "ambas", "espelho", "hist"].includes(localStorage.getItem("pf_walt")) ? localStorage.getItem("pf_walt") : "sim"; } catch (e) { /* */ }
  function cfgTab(t) {
    if (t) { CFT = t; try { localStorage.setItem("pf_cfgtab", t); } catch (e) { /* */ } }
    const sec = document.querySelector('section[data-view="carteiras"]'); if (!sec) return;
    const vis = (k) => !(LA && k !== "copia" && k !== "chaves") && [...sec.querySelectorAll('.card[data-ct="' + k + '"]')].some((c) => !c.hidden);   // A: sem as outras telas
    document.querySelectorAll("#cfgTabs [data-ct]").forEach((b) => { b.hidden = !vis(b.dataset.ct); });
    if (!vis(CFT)) CFT = "copia";
    document.querySelectorAll("#cfgTabs [data-ct]").forEach((b) => b.classList.toggle("on", b.dataset.ct === CFT));
    sec.querySelectorAll('.card[data-ct]').forEach((c) => c.classList.toggle("ctoff", c.dataset.ct !== CFT));
  }
  // 0.32.193: FICTÍCIA ou REAL dentro de Carteiras (só escolhe o que mostrar; quem vale é o botão Fictícia/Real do topo)
  function walTab(t) {
    if (t) { WALT = t; try { localStorage.setItem("pf_walt", t); } catch (e) { /* */ } }
    if (LA && !["sim", "real", "ambas"].includes(WALT)) WALT = "sim";
    document.querySelectorAll("#walTabs [data-wm]").forEach((b) => b.classList.toggle("on", b.dataset.wm === WALT));
    document.querySelectorAll("[data-wp]").forEach((p) => { p.hidden = p.dataset.wp !== WALT; });
  }
  // 0.32.202 (pedido do dono: "muito longo o scroll"): os quadros do Top traders viraram abas; cada aba só carrega o que mostra
  let TRT = "top";
  try { TRT = localStorage.getItem("pf_trt") || "top"; } catch (e) { /* */ }
  function trTab(t) {
    if (t) { TRT = t; try { localStorage.setItem("pf_trt", t); } catch (e) { /* */ } }
    const adm = !!(ME && ME.role === "admin");
    document.querySelectorAll("#trTabs [data-trt]").forEach((b) => { b.hidden = b.hasAttribute("data-adm") && !adm; });
    if (!document.querySelector('#trTabs [data-trt="' + TRT + '"]:not([hidden])')) TRT = "top";
    document.querySelectorAll("#trTabs [data-trt]").forEach((b) => b.classList.toggle("on", b.dataset.trt === TRT));
    document.querySelectorAll('section[data-view="traders"] .card[data-trt]').forEach((c) => c.classList.toggle("ctoff", c.dataset.trt !== TRT));
    if (TRT === "porque") loadCopyDiag();
    if (TRT === "lab") loadTopLab();
    if (TRT === "dif") loadBuyDiff();
  }
  function lgTab(t) {
    if (t) { LGT = t; try { localStorage.setItem("pf_lgtab", t); } catch (e) { /* */ } }
    const adm = !!(ME && ME.role === "admin");
    if (!adm) LGT = "conta";
    document.querySelectorAll("#lgTabs [data-lg]").forEach((b) => { b.hidden = b.hasAttribute("data-adm") && !adm; b.classList.toggle("on", b.dataset.lg === LGT); });
    document.querySelectorAll("[data-lgp]").forEach((p) => { p.hidden = p.dataset.lgp !== LGT; });
    if (LGT === "conta") loadAudit();
    if (LGT === "contas") { if (!$("aAudUser").options.length || $("aAudUser").options.length < 2) loadUsers(); loadAAudit(); }
    if (LGT === "srv") { LOG_AFTER = 0; $("logs").innerHTML = ""; loadLogs(); }
    if (LGT === "chg") loadNovidades();
  }
  // 0.32.186 (pedido do dono): cada quadrado do Usar ou descartar mostra o resultado das abas que ele compra em 1, 6, 12 e 24 h
  // (FICTÍCIA ou REAL, botão no topo); quem dá lucro em 24 h fica em cima e mais verde, quem perde fica embaixo.
  const US_SO_FICT = [];          // 0.32.212: abas que nunca compram na REAL (0.32.213: Estudo · deram lucro ganhou chave REAL)
  const USAR_ABAS = { copia: ["Top traders", "Cópia de traders"], estudo: ["Carteiras em estudo"], estudolucro: ["Estudo · deram lucro"], elite: ["Maiores traders", "Maiores traders (80%+)"], igual: ["Copiar igual"],
    base: ["Base da pump.fun"], explorar: ["Explorar", "Explorar · barrados"], bruxo: ["Aba do Bruxo", "Lançamento sem trader"],
    jevtrade: ["Jev Trade"], boost: ["BOOST da migração"], calls: ["Calls quentes"], tradershist: ["Top traders"], abas: "*" };
  let US = { rm: null, at: 0, r: {} };
  try { const x = localStorage.getItem("pf_usm"); if (x) US.rm = x === "real"; } catch (e) { /* */ }
  // a chave fica dentro do link do quadrado: clicar nela liga ou desliga, sem abrir a tela
  document.addEventListener("click", (e) => { if (e.target.closest && e.target.closest(".uscard [data-toggle]")) e.preventDefault(); }, true);
  async function loadUsar(force) {
    if (US.rm == null) US.rm = realMode();
    const rm = US.rm;
    document.querySelectorAll("#usMode [data-usm]").forEach((b) => b.classList.toggle("on", (b.dataset.usm === "real") === rm));
    document.querySelectorAll("#usGrid [data-adm]").forEach((c) => { c.hidden = !(ME && ME.role === "admin"); });
    if (force || !US.r[rm] || Date.now() - US.at > 60000) {
      let r; try { r = await BB.api("/api/pump/result-tabs?real=" + (rm ? 1 : 0), { quiet: true }); } catch (e) { r = null; }
      if (US.rm !== rm) return;
      if (r && !r.error) { US.r[rm] = r; US.at = Date.now(); }
    }
    drawUsar();
  }
  // 0.32.444 (pedido do dono): no topo do Usar ou descartar, se as telas estão ligadas e desligadas igual às do Bruxo (ou de quem for escolhido).
  // 0.32.455 (pedido do dono: "meu estava ligado e o do Bruxo não e não acusou"): além da compra de cada tela, entram as chaves
  // REAL (o servidor devolve só ligada/desligada, em "reais"). A carteira REAL ligada/desligada só aparece, não se copia.
  const REAL_NOME = { pump_real_mirror: "Espelhar 100% a fictícia na REAL (Top traders e 80%+)" };
  const USC_L = () => {
    const L = [["Cópia de traders", "pump_copy_enabled"]].concat(ABAS_TR.map((a) => [a[0], a[1]]));
    ABAS_TR.forEach((a) => { if (!L.some((x) => x[1] === a[2])) L.push([REAL_NOME[a[2]] || a[0] + " · também na REAL", a[2], true]); });
    return L.filter((x, i) => L.findIndex((y) => y[1] === x[1]) === i);
  };
  const USC = { r: null, t: 0, peer: null, html: {}, open: {} };
  const TR_CMP = ["pump_copy_enabled", "pump_top_on", "pump_el_copy80", "pump_real_mirror"];
  async function usCmpBar(force) {
    if (!ME || ME.role !== "admin" || ME.view_by) { ["usCmp", "trCmp"].forEach((id) => { if ($(id)) $(id).hidden = true; }); return; }
    const L0 = USC_L(), keys = L0.map((x) => x[1]);
    if ((force || !USC.r || Date.now() - USC.t > 60000) && !USC.busy) {
      USC.busy = true;
      try {
        const users = await cxaUsers(); USC.users = users; USC.peer = USC.peer || cxaPick(users);
        if (USC.peer) { USC.r = await BB.api("/api/pump/config/peer", { body: { user: USC.peer, keys, reais: 1, escopo: "chaves" }, quiet: true }); USC.keys = keys; USC.t = Date.now(); }
      } catch (e) { USC.r = { error: "não consegui comparar agora" }; USC.t = Date.now(); }
      USC.busy = false;
    }
    if (!USC.r && USC.busy) return;
    const r = USC.r, V = Object.assign({}, (r && r.valores) || {}, (r && r.reais) || {});
    const L = L0.filter((x) => x[1] in V), dif = L.filter((x) => !!cfgNow(x[1]) !== !!V[x[1]]);
    usCmpDraw("usCmp", r, V, L, dif);
    usCmpDraw("trCmp", r, V, L.filter((x) => TR_CMP.includes(x[1])), dif.filter((x) => TR_CMP.includes(x[1])));
    // no quadrado de cada tela, um aviso quando ela está diferente
    document.querySelectorAll("#usGrid .uscard").forEach((c) => {
      const nomes = USAR_ABAS[c.dataset.us]; let el = c.querySelector(".uscmpc");
      const keysOf = Array.isArray(nomes) ? ABAS_TR.filter((a) => nomes.includes(a[0])).flatMap((a) => [a[1], a[2]]).concat(nomes.includes("Cópia de traders") ? ["pump_copy_enabled"] : []) : [];
      const d = USC.open.usCmp ? dif.filter((x) => keysOf.includes(x[1])) : [];     // 0.32.481: só com a comparação aberta
      if (!d.length) { if (el) el.remove(); return; }
      if (!el) { el = document.createElement("div"); el.className = "uscmpc"; c.insertBefore(el, c.querySelector("i")); }
      el.textContent = "≠ " + (r.nome || "outro") + ": " + d.map((x) => x[0] + (V[x[1]] ? " ligada" : " desligada")).join(" · ");
    });
  }
  function usCmpDraw(id, r, V, L, dif) {
    const box = $(id); if (!box) return;
    box.hidden = false;
    const nm = r && !r.error ? esc(r.nome || "outro usuário") : "";
    const sel = (USC.users || []).length > 1 ? ' <select class="in" data-uscu aria-label="Comparar com">' + USC.users.map((u) => '<option value="' + esc(u.user_id) + '"' + (u.user_id === USC.peer ? " selected" : "") + ">" + esc(u.nome || u.email || "usuário") + "</option>").join("") + "</select>" : "";
    const fechar = ' <button type="button" class="btn sm ghost" data-uscopen="' + id + '" data-close="1">Fechar</button>';
    const st = (on) => on ? '<span class="up">ligada</span>' : '<span class="down">desligada</span>';
    const rc = (r && r.reais) || {}, cart = "pump_real_enabled" in rc ? '<span class="muted small"> · carteira REAL de ' + nm + ": " + st(rc.pump_real_enabled) + " · a sua: " + st(!!(D && D.real && D.real.enabled)) + "</span>" : "";
    let html;
    // 0.32.481 (pedido do dono): fechado por padrão (sem lista de diferenças a cada login). Abre no botão; o aviso aparece só
    // quando as chaves da OUTRA pessoa mudaram desde que você olhou/descartou.
    const lab = (k) => (USC_L().find((x) => x[1] === k) || [k])[0];
    if (r && !r.error && !USC.open[id]) {
      html = r.aviso ? '<div class="cmpbar bmcmp-bar notif" role="status"><span><span class="dif">🔔 <b>' + nm + "</b> ligou ou desligou chaves</span>" +
          (r.visto_t ? ' <span class="muted small">desde que você olhou (' + dt(r.visto_t * 1000) + ")</span>" : "") + cmpMudou(r.mudou, (k) => lab(k)) + "</span>" +
          '<button type="button" class="btn sm primary" data-uscopen="' + id + '">Ver e comparar</button><button type="button" class="btn sm" data-uscskip="1" title="Some até ' + nm + ' mudar de novo">Descartar</button></div>'
        : '<div class="cmpbar bmcmp-bar quiet"><span class="muted small">Comparar as chaves ligadas e desligadas com as de outro usuário.</span><button type="button" class="btn sm primary" data-uscopen="' + id + '">Comparar configurações</button></div>';
      if (USC.html[id] !== html) { USC.html[id] = html; box.innerHTML = html; }
      return;
    }
    if (!r) html = '<div class="cmpbar bmcmp-bar"><span class="muted">Nenhum outro usuário para comparar.</span></div>';
    else if (r.error) html = '<div class="cmpbar bmcmp-bar"><span class="down">' + esc(r.error) + "</span>" + sel + "</div>";
    else if (!dif.length) html = '<div class="cmpbar bmcmp-bar ok"><span><span class="ok">✓ Ligadas e desligadas <b>igual</b> às de <b>' + nm + '</b></span> <span class="muted small">(' + L.length + " chaves conferidas, compra e REAL)</span>" + cart + "</span>" + sel + fechar + "</div>";
    else html = '<div class="cmpbar bmcmp-bar"><span><span class="dif">⚠ <b>' + dif.length + " chave" + (dif.length > 1 ? "s" : "") + "</b> diferente" + (dif.length > 1 ? "s" : "") + " de <b>" + nm + '</b></span> <span class="muted small">(' + (L.length - dif.length) + " iguais)</span>" + cart + "</span>" + sel +
      '<button type="button" class="btn sm primary" data-usc="all" data-uscbox="' + id + '">Deixar igual a ' + nm + "</button>" + fechar + "</div>" +
      '<div class="usdif">' + dif.map((x) => '<div class="usdifr"><b>' + esc(x[0]) + (x[2] ? ' <span class="tag real">REAL</span>' : "") + "</b><span>" + nm + ": " + st(V[x[1]]) + " · você: " + st(cfgNow(x[1])) + '</span><button type="button" class="btn sm" data-usc="' + esc(x[1]) + '">' + (V[x[1]] ? "Ligar" : "Desligar") + " também</button></div>").join("") + "</div>";
    if (USC.html[id] !== html) { USC.html[id] = html; box.innerHTML = html; }
  }
  document.addEventListener("click", async (e) => {
    const o = e.target.closest && e.target.closest("[data-uscopen],[data-uscskip]"); if (!o) return;
    e.preventDefault();
    if (o.dataset.uscopen) { USC.open[o.dataset.uscopen] = !o.dataset.close; USC.html = {}; usCmpBar(); return; }
    const r = USC.r; if (!r || r.error) return;
    if (await cmpVisto("chaves", { user: r.user_id, keys: USC.keys || [], reais: 1 })) { r.aviso = false; USC.html = {}; toast("Descartado. Só volta a avisar quando " + (r.nome || "a outra pessoa") + " mudar de novo."); usCmpBar(); }
  });
  document.addEventListener("change", (e) => { if (e.target.matches && e.target.matches("[data-uscu]")) { USC.peer = e.target.value; try { localStorage.setItem("pf_abcmp", USC.peer); } catch (er) { /* */ } usCmpBar(true); } });
  document.addEventListener("click", async (e) => {
    const b = e.target.closest && e.target.closest("[data-usc]"); if (!b) return;
    const r = USC.r, V = Object.assign({}, (r && r.valores) || {}, (r && r.reais) || {}); if (!r || r.error) return;
    const L = USC_L(), only = b.dataset.uscbox === "trCmp" ? TR_CMP : null;
    const ks = b.dataset.usc === "all" ? L.map((x) => x[1]).filter((k) => k in V && (!only || only.includes(k)) && !!cfgNow(k) !== !!V[k]) : [b.dataset.usc];
    if (!ks.length) return;
    const vals = {}; ks.forEach((k) => { vals[k] = !!V[k]; });
    const nome = (k) => (L.find((x) => x[1] === k) || [k])[0], liga = ks.filter((k) => vals[k] && L.some((x) => x[1] === k && x[2]));
    if (!confirm("Deixar igual a " + (r.nome || "outro usuário") + "?\n\n" + ks.map((k) => nome(k) + ": " + (vals[k] ? "ligar" : "desligar")).join("\n") +
      (liga.length ? "\n\nAtenção: isso LIGA compra na carteira REAL (dinheiro de verdade) em: " + liga.map(nome).join(", ") + "." : "") +
      "\n\nA carteira REAL em si (ligada/desligada) não muda. Fica salvo no Histórico de config e dá para voltar.")) return;
    const res = await BB.api("/api/pump/settings", { body: { ...vals, _why: "deixou as chaves iguais às de " + (r.nome || "outro usuário") } });
    if (!res.error) cmpVisto("chaves", { user: r.user_id, keys: USC.keys || [], reais: 1 });   // 0.32.481
    toast(res.error || "Salvo: " + ks.length + " chave" + (ks.length > 1 ? "s" : "") + " igual" + (ks.length > 1 ? "is" : "") + " às de " + (r.nome || "outro usuário") + ".");
    await poll(true); usCmpBar();
  });
  function usPer(abas, nome, h) {
    let s = 0, inv = 0, n = 0;
    (abas || []).forEach((a) => { if (nome === "*" || nome.includes(a.aba)) { const p = (a.periodos || []).find((q) => q.horas === h); if (p) { s += p.saldo_sol || 0; inv += p.investido_sol || 0; n += p.trades || 0; } } });
    return { s, inv, n, pct: inv ? s / inv * 100 : null };
  }
  function drawUsar() {
    const r = US.r[US.rm], abas = r && (r.abas || r.itens || r);
    $("usSub").textContent = "resultado dos trades fechados de cada tela · carteira " + (US.rm ? "REAL" : "FICTÍCIA") + (r ? "" : " · carregando…");
    const grid = $("usGrid"); if (!grid) return;
    // 0.32.196 (pedido do dono): liga e desliga a compra direto no quadrado. É a mesma chave de Abas de trades (cópia data-clone); a chave REAL de cada aba não muda
    let novas = false;
    grid.querySelectorAll(".uscard").forEach((c) => {
      const nomes = USAR_ABAS[c.dataset.us];
      if (!Array.isArray(nomes) || c.querySelector(".ustg")) return;
      const tr = ABAS_TR.filter((a) => nomes.includes(a[0]));
      let h = tr.map((a) => '<div class="ustg"><span>' + esc(a[0]) + '</span><button type="button" class="btn sm tgl sw" data-toggle="' + esc(a[1]) + '" data-clone="1" aria-label="' + esc(a[0]) + '">…</button></div>').join("");
      // 0.32.212 (pedido do dono): no modo REAL o quadro mostra também a chave REAL de cada aba (a mesma de Carteiras → REAL e da tela da aba)
      const vistos = new Set();
      h += tr.map((a) => {
        if (US_SO_FICT.includes(a[0])) return '<div class="ustg ustr" hidden><span>' + esc(a[0]) + ' na REAL</span><span class="muted small">só FICTÍCIA: esta aba nunca compra na REAL</span></div>';
        if (!a[2] || vistos.has(a[2])) return "";
        vistos.add(a[2]);
        const nm = a[2] === "pump_real_mirror" ? "Espelho na REAL (Top traders e 80%+)" : a[0] + " na REAL";
        return '<div class="ustg ustr" hidden><span>' + esc(nm) + '</span><button type="button" class="btn sm tgl sw" data-toggle="' + esc(a[2]) + '" data-clone="1" data-usreal="' + esc(nm) + '" aria-label="' + esc(nm) + '">…</button></div>';
      }).join("");
      if (h) { c.querySelector(".usg").insertAdjacentHTML("afterend", h); novas = true; }
    });
    if (novas && D) render();
    const realOn = !!(D && D.real && D.real.enabled);
    grid.querySelectorAll(".ustr").forEach((e) => { e.hidden = !US.rm; });
    grid.querySelectorAll(".uscard").forEach((c) => {
      let n = c.querySelector(".usrnote");
      if (!US.rm || realOn || !c.querySelector(".ustr button")) { if (n) n.remove(); return; }
      if (!n) { n = document.createElement("div"); n.className = "usrnote muted small"; n.textContent = "A carteira REAL está desligada: as chaves REAL só compram quando ela estiver ligada (Carteiras → REAL)."; c.querySelector("i").before(n); }
    });
    const L = [...grid.querySelectorAll(".uscard")].map((c) => {
      const v = c.dataset.us, nome = USAR_ABAS[v], box = c.querySelector(".usg");
      if (!nome) { box.innerHTML = '<div class="usno">esta tela não compra: sem resultado próprio</div>'; c.classList.remove("uspos", "usneg"); c.style.background = ""; return [c, 0, 1]; }
      const P = [1, 6, 12, 24].map((h) => [h, usPer(Array.isArray(abas) ? abas : [], nome, h)]);
      box.innerHTML = P.map(([h, p]) => "<div><small>" + h + " h</small><b>" + (p.n ? pc(p.pct) : "–") + "</b><em>" + (p.n ? sg(p.s, "") + " · " + p.n + " tr" : "sem trade") + "</em></div>").join("");
      const d = P[3][1], sinal = d.n ? Math.sign(d.s) : 0;
      c.classList.toggle("uspos", sinal > 0); c.classList.toggle("usneg", sinal < 0);
      const k = Math.min(1, Math.abs(d.pct || 0) / 30);          // quanto mais lucro (até +30%), mais verde
      c.style.background = sinal > 0 ? "linear-gradient(180deg,rgba(34,197,94," + (0.06 + 0.16 * k).toFixed(3) + "),var(--panel) 75%)"
        : sinal < 0 ? "linear-gradient(180deg,rgba(239,68,68," + (0.04 + 0.08 * k).toFixed(3) + "),var(--panel) 75%)" : "";
      return [c, sinal, sinal > 0 ? -d.s : sinal < 0 ? -d.s : 0];
    });
    // lucro em cima (maior primeiro), telas sem resultado no meio, prejuízo embaixo (o pior por último)
    L.sort((a, b) => (b[1] - a[1]) || (a[2] - b[2])).forEach(([c]) => grid.appendChild(c));
  }
  async function loadAudit() {
    const L = await BB.api("/api/audit"); if (!Array.isArray(L)) return;
    table("tAudit", ["Quando", "Ação", "Detalhe"], L.map((a) => [dt(a.at), esc(a.acao), '<span style="white-space:normal">' + esc(a.detalhe || "") + "</span>"]), "Nenhuma ação registrada ainda.");
  }
  async function loadAdmin() {
    const A = (ADMIN = await BB.api("/api/admin/status")); if (A.error) return;
    const m = A.monitor || {}, rpc = m.rpc || {}, pp = m.pumpportal || {}, j = m.jupiter || {};
    { const ruim = !rpc.ws || (A.db_errors || []).length > 0; admBadge("admTnS", ruim ? "⚠" : "ok", ruim ? "down" : "up"); }   // 0.32.528
    $("adminS").innerHTML = [["Usuários cadastrados", A.users_total], ["Motores carregados", A.users_loaded], ["Com execução real ON", A.real_on], ["Trava do real (.env)", A.real_allowed ? "liberado" : "travado"],
      ["Monitor Solana", rpc.ws ? "conectado · " + (rpc.subs || 0) + " carteiras" : rpc.error || "desconectado"], ["Trades lidos / erros", (rpc.parsed || 0) + " / " + (rpc.tx_errors || 0)], ["PumpPortal (tokens novos)", pp.ws ? "conectado · " + (pp.new_tokens || 0) : pp.error || "desconectado"],
      ["Jupiter", j && j.on ? "ok " + (j.latency_ms || "") + " ms" : (j && j.error) || "–"], ["Preço do SOL", m.sol_usd ? "$" + f(m.sol_usd, 2) : "–"], ["Chaves do sistema", Object.entries(A.system_keys || {}).filter((x) => x[1]).map((x) => ({ solanatracker_api_key: "Solana Tracker", pumpportal_api_key: "PumpPortal", jupiter_api_key: "Jupiter", rpc_url: "RPC próprio", jev_api_key: "Jev", alchemy_api_key: "Alchemy" }[x[0]])).join(", ") || "nenhuma"], ["No ar há", hms(A.uptime_s)],
      ["Erros de gravação no banco", (A.db_errors || []).length ? A.db_errors.map((e) => e.user + ": " + (e.error || e.queued + " gravações na fila")).join(" · ") : "nenhum"],
      // 0.32.225: histórico no Postgres da VPS (erro completo em Administração → Logs)
      ["Arquivo (Postgres da VPS)", !(A.arquivo && A.arquivo.ligado) ? "desligado" : A.arquivo.ok === false ? "falhou (veja os Logs)" : A.arquivo.ok ? "ok" : "esperando a 1ª volta"],
      ["Movidas para o arquivo", Object.values((A.arquivo || {}).movidas || {}).reduce((a, b) => a + b, 0).toLocaleString("pt-BR") + " linhas"]]
      .map((x) => '<div><span class="k">' + x[0] + '</span><span class="v">' + esc(x[1]) + "</span></div>").join("");
  }

  // ------------------------------------------------------------------ administração: usuários, registro e logs
  let USERS = [], LOG_AFTER = 0, LOG_LV = "INFO", LOG_LIVE = true;
  async function loadUsers() {
    const r = await BB.api("/api/admin/users"); if (r.error) { toast(r.error); return; }
    USERS = r.users || []; USERS.me = r.me; renderUsers();
    const sel = $("aAudUser"), cur = sel.value;
    sel.innerHTML = '<option value="">Todos os usuários</option>' + USERS.map((u) => '<option value="' + esc(u.user_id) + '">' + esc(u.email || u.user_id.slice(0, 8)) + "</option>").join("");
    sel.value = cur;
    const day = Date.now() - 86400000, A = ADMIN || {};
    admBadge("admTnU", USERS.length);   // 0.32.528
    kpis("aKpis", [["Usuários", String(USERS.length), USERS.filter((u) => u.role === "admin").length + " admin", "usr"],
      ["Ativos em 24 h", String(USERS.filter((u) => u.ultimo_acesso && new Date(u.ultimo_acesso) > day).length), "abriram o painel", "mon"],
      ["Bloqueados", String(USERS.filter((u) => u.bloqueado).length), "não copiam nem entram", "hit"],
      ["Com real ON", String(USERS.filter((u) => u.stats && u.stats.real_enabled).length), A.real_allowed ? "trava do servidor: liberado" : "trava do servidor: travado", "pnl"],
      ["Copiando agora", String(USERS.filter((u) => u.stats && u.stats.copy_enabled && u.stats.followed).length), "cópia ligada e com traders", "tr"],
      ["Erros de banco", String((A.db_errors || []).length), (A.db_errors || []).length ? "veja o status geral" : "nenhum", "pos"]]);
    $("nbAdm").textContent = USERS.filter((u) => u.bloqueado).length || "";
  }
  // 0.31.33: trades da carteira fictícia de um usuário (Admin → Usuários → Ver trades ganhos)
  let UTR = { uid: "", list: [], f: "win" };
  async function openUserTrades(uid, filt) {
    const u = USERS.find((x) => x.user_id === uid) || {};
    UTR = { uid, list: [], f: filt || "win" };
    $("uTrT").textContent = "Trades de " + (u.nome || u.email || "usuário"); busy("uTrS", "Carregando os trades da carteira fictícia");
    $("uTrTbl").innerHTML = ""; $("uTrK").innerHTML = ""; $("uTrades").hidden = false;
    const r = await BB.api("/api/admin/users/" + encodeURIComponent(uid) + "/trades");
    if (r.error) { $("uTrS").textContent = r.error; return; }
    UTR.list = r.trades || []; renderUserTrades();
  }
  function renderUserTrades() {
    const L = UTR.list, W = L.filter((x) => (x.pnl_sol || 0) > 0), P = L.filter((x) => (x.pnl_sol || 0) <= 0);
    const sum = (a) => a.reduce((s, x) => s + (x.pnl_sol || 0), 0);
    document.querySelectorAll("#uTrF button").forEach((b) => b.classList.toggle("on", b.dataset.utf === UTR.f));
    $("uTrS").textContent = "carteira fictícia · " + L.length + " trades fechados · acerto " + (L.length ? f(W.length / L.length * 100, 0) + "%" : "–");
    kpis("uTrK", [["Ganhos", W.length, sg(sum(W))], ["Perdas", P.length, sg(sum(P))], ["Resultado", sg(sum(L)), L.length + " trades"]]);
    const rows = (UTR.f === "win" ? W : UTR.f === "loss" ? P : L).slice().sort((a, b) => UTR.f === "loss" ? (a.pnl_sol || 0) - (b.pnl_sol || 0) : UTR.f === "win" ? (b.pnl_sol || 0) - (a.pnl_sol || 0) : String(b.fechado).localeCompare(String(a.fechado)));
    table("uTrTbl", ["Fechou", "Token", "Origem", "Entrou", "Resultado", "Melhor momento", "Duração", "Motivo"], rows.map((x) => [esc(dt(x.fechado)), pfM(x.mint || "", x.token), esc(x.origem || ""),
      x.sol_in == null ? "–" : f(x.sol_in, 3) + " SOL", sg(x.pnl_sol) + (x.pnl_pct == null ? "" : "<small>" + (x.pnl_pct > 0 ? "+" : "") + f(x.pnl_pct, 1) + "%</small>"),
      x.melhor_pct == null ? "–" : (x.melhor_pct > 0 ? "+" : "") + f(x.melhor_pct, 1) + "%", x.hold_s == null ? "–" : hms(x.hold_s), esc(x.motivo || "")]),
      UTR.f === "win" ? "Nenhum trade ganho ainda." : UTR.f === "loss" ? "Nenhuma perda." : "Nenhum trade fechado.");
  }
  function renderUsers() {
    const q = ($("aFind").value || "").toLowerCase().trim(), me = USERS.me;
    const L = USERS.filter((u) => !q || (String(u.email || "") + " " + String(u.nome || "")).toLowerCase().indexOf(q) >= 0);
    const key = (on, label) => '<span class="tag ' + (on ? "win" : "neutral") + '" title="' + label + (on ? ": configurada" : ": não configurada") + '">' + label + "</span>";
    table("tUsers", ["Usuário", "Categoria", "Situação", "Último acesso", "Desde", "Cópia", "Fictício", "Real", "Chaves", "Ações"], L.map((u) => {
      const S = u.stats || {}, k = S.keys || {}, mine = u.user_id === me;
      return ['<div class="who">' + (u.avatar_url ? '<img alt="" referrerpolicy="no-referrer" src="' + esc(u.avatar_url) + '">' : '<span class="ph">' + esc((u.nome || u.email || "?").slice(0, 1).toUpperCase()) + "</span>") +
          "<div>" + esc(u.nome || "—") + (mine ? ' <span class="tag neutral">você</span>' : "") + "<small>" + esc(u.email || u.user_id) + "</small></div></div>",
        '<select class="in" data-urole="' + esc(u.user_id) + '"><option value="user"' + (u.role !== "admin" ? " selected" : "") + '>Usuário</option><option value="admin"' + (u.role === "admin" ? " selected" : "") + ">Admin</option></select>",
        u.bloqueado ? '<span class="tag loss">Bloqueado</span>' : '<span class="tag win">Ativo</span>',
        u.ultimo_acesso ? "há " + agoIso(u.ultimo_acesso) + "<small>" + dt(u.ultimo_acesso) + "</small>" : '<span class="dim">nunca</span>',
        u.criado_em ? new Date(u.criado_em).toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit", year: "2-digit" }) : "–",
        u.stats ? st(S.copy_enabled) + "<small>" + S.followed + " traders</small>" : '<span class="dim">–</span>',
        u.stats ? sg(S.pnl_sol) + "<small>" + S.trades + " trades · " + S.open + " abertas" + (S.win_rate != null ? " · " + f(S.win_rate * 100, 0) + "%" : "") + "</small>" +
          (S.trades ? btn("Ver trades ganhos", "u-trades", { uid: u.user_id }) : "") : "–",
        u.stats ? st(S.real_enabled, 1) + (S.real_trades ? " " + sg(S.real_pnl_sol) : "") + "<small>" + (S.wallet ? "carteira configurada" : "sem carteira") + "</small>" : "–",
        u.stats ? '<div class="keys">' + key(k.solanatracker_api_key, "Tracker") + key(k.wallet_private_key, "Carteira") + key(k.rpc_url, "RPC") + "</div>" + (S.db_error ? '<small class="down">banco: ' + esc(S.db_error) + "</small>" : "") : '<span class="dim">–</span>',
        '<div style="display:flex;flex-direction:column;gap:4px;align-items:stretch">' + (mine ? "" : u.bloqueado ? btn("Desbloquear", "u-block", { uid: u.user_id, v: "0" }, "tgl on") : btn("Bloquear", "u-block", { uid: u.user_id, v: "1" }, "tgl off")) +
          (S.real_enabled ? btn("Desligar real", "u-realoff", { uid: u.user_id }, "tgl off") : "") + (mine ? "" : btn("Visualizar tela", "u-view", { uid: u.user_id }) + btn("Copiar config", "u-copycfg", { uid: u.user_id })) + btn("Registro", "u-audit", { uid: u.user_id }) + "</div>"];
    }), "Nenhum usuário encontrado.");
  }
  async function adminUser(uid, body, msg) {
    const r = await BB.api("/api/admin/users/" + encodeURIComponent(uid), { body: body });
    toast(r.error ? "Não alterou: " + r.error : (r.changed && r.changed.length ? msg || "Alterado: " + r.changed.join("; ") : "Nada mudou."));
    loadUsers(); loadAAudit(); loadAdmin();
  }
  async function loadAAudit() {
    const u = $("aAudUser").value;
    const L = await BB.api("/api/admin/audit?limit=300" + (u ? "&user_id=" + encodeURIComponent(u) : "")); if (!Array.isArray(L)) return;
    table("tAAudit", ["Quando", "Usuário", "Ação", "Detalhe"], L.map((a) => [dt(a.at), esc(a.email || (a.user_id || "").slice(0, 8)), esc(a.acao), '<span style="white-space:normal;display:block;max-width:520px">' + esc(a.detalhe || "") + "</span>"]), "Nada registrado ainda.");
  }
  async function loadLogs() {
    const r = await BB.api("/api/admin/logs?after=" + LOG_AFTER + "&level=" + LOG_LV + "&q=" + encodeURIComponent($("logQ").value || "")); if (r.error) return;
    const el = $("logs"), atEnd = el.scrollTop + el.clientHeight >= el.scrollHeight - 30;
    (r.logs || []).forEach((x) => { LOG_AFTER = Math.max(LOG_AFTER, x.id); const d = document.createElement("div"); d.className = x.level;
      d.innerHTML = '<span class="t">' + new Date(x.t * 1000).toLocaleString("pt-BR") + '</span><span class="n">' + esc(x.level) + " · " + esc(x.name) + "</span>" + esc(x.msg); el.appendChild(d); });
    while (el.childNodes.length > 1500) el.removeChild(el.firstChild);
    if (atEnd) el.scrollTop = el.scrollHeight;
    $("logSub").textContent = (r.total || 0) + " registros guardados · " + (r.warnings || 0) + " avisos · " + (r.errors || 0) + " erros · chaves mascaradas";
    document.querySelectorAll("#logLv button").forEach((b) => b.classList.toggle("on", b.dataset.lv === LOG_LV));
  }
  function logsReset() { LOG_AFTER = 0; $("logs").innerHTML = ""; loadLogs(); }

  // ------------------------------------------------------------------ busca (⌘K / Ctrl+K)
  let CK = [], CKI = 0;
  function ckOpen() { if (LA) return; $("cmdk").hidden = false; $("cmdkIn").value = ""; ckFill(""); setTimeout(() => $("cmdkIn").focus(), 0); }
  function ckClose() { $("cmdk").hidden = true; }
  function ckFill(q) {
    q = q.trim().toLowerCase(); const items = [], seen = new Set();
    const add = (it) => { if (seen.has(it.key)) return; seen.add(it.key); items.push(it); };
    if (D) {
      (D.positions || []).concat(D.trades || []).forEach((p) => add({ key: "t" + p.mint, label: (p.symbol || "?") + " · " + shortW(p.mint), tag: "Token", url: "https://pump.fun/coin/" + p.mint, hay: (p.symbol + " " + p.mint).toLowerCase() }));
      (D.followed || []).forEach((r) => add({ key: "w" + r.wallet, label: shortW(r.wallet, r) + (r.lb && r.lb.name ? " · " + r.lb.name : ""), tag: "Copiando", url: "https://pump.fun/profile/" + r.wallet, hay: (r.wallet + " " + ((r.lb || {}).name || "")).toLowerCase() }));
      (D.leaderboard || []).forEach((r) => add({ key: "w" + r.wallet, label: "#" + r.rank + " " + shortW(r.wallet, r) + (r.name ? " · " + r.name : ""), tag: "Top", url: "https://pump.fun/profile/" + r.wallet, hay: (r.wallet + " " + (r.name || "")).toLowerCase() }));
    }
    Object.entries(TITLES).forEach(([k, v]) => add({ key: "p" + k, label: v[0], tag: "Página", hash: k, hay: v[0].toLowerCase() }));
    CK = items.filter((it) => !q || it.hay.indexOf(q) >= 0).slice(0, 30);
    if (/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(q.trim()) || /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(($("cmdkIn").value || "").trim())) {
      const w = $("cmdkIn").value.trim(); CK.unshift({ key: "add", label: "Copiar a carteira " + shortW(w), tag: "Adicionar", add: w });
    }
    CKI = 0; ckDraw();
  }
  function ckDraw() { $("cmdkList").innerHTML = CK.length ? CK.map((it, i) => '<li data-i="' + i + '" class="' + (i === CKI ? "on" : "") + '">' + esc(it.label) + '<span class="tag neutral">' + esc(it.tag) + "</span></li>").join("") : '<li class="dim">Nada encontrado</li>'; }
  async function ckGo(i) {
    const it = CK[i]; if (!it) return; ckClose();
    if (it.hash) location.hash = it.hash; else if (it.add) wallet("add", it.add); else if (it.url) window.open(it.url, "_blank", "noopener");
  }

  // ------------------------------------------------------------------ ações
  async function wallet(a, w, hours) {
    w = (w || "").trim(); if (!w) return;
    if (a === "ban" && !confirm("Banir " + shortW(w) + "? Ele nunca será copiado (até você liberar).")) return;
    const r = await BB.api("/api/pump/wallets", { body: { wallet: w, action: a, hours: hours } });
    toast(r.error || { add: "Carteira adicionada à cópia.", remove: "Carteira manual removida.", ban: "Carteira banida.", unban: "Carteira liberada.", pause: "Trader PAUSADO (entra o próximo do top).", resume: "Trader retomado." }[a]);
    if (a === "add" && !r.error) { $("addW").value = ""; if ($("manW")) $("manW").value = ""; }
    poll(true);
  }
  document.addEventListener("click", async (ev) => {
    const t = ev.target.closest("button,[data-act]"); if (!t) return;
    if (t.dataset.autoPreset && AUTO_PRESETS[t.dataset.autoPreset]) { setCfg({ ...AUTO_PRESETS[t.dataset.autoPreset] }); return; }
    if (t.dataset.autoDays && [7, 30, 90].includes(+t.dataset.autoDays)) {
      if (+t.dataset.autoDays === EX_AUTO.days) return;
      EX_AUTO.days = +t.dataset.autoDays; EX_AUTO.revision++; EX_AUTO.data = null; EX_AUTO.error = "";
      renderAutoTrades(); loadAutoTrades(true); return;
    }
    if (t.dataset.toggle && t.dataset.usreal && !cfg()[t.dataset.toggle]) {
      // 0.32.212: ligar a REAL de uma aba pelo quadro do Usar ou descartar pede LIGAR, como a carteira REAL
      const c = cfg(), real = !!(D && D.real && D.real.enabled);
      const ok = await askLigar("Ligar " + t.dataset.usreal, "<p>Esta aba passa a comprar também com <b>dinheiro de verdade</b>, com os valores e limites da carteira REAL (até <b>" + esc(s4(c.pump_real_max_sol)) + " SOL</b> por compra, até " + esc(c.pump_real_max_open) + " posições).</p>" +
        (real ? "<p>A carteira REAL está <b>ligada</b>: as compras começam na hora.</p>" : "<p>A carteira REAL está <b>desligada</b>: nada é comprado até você ligá-la em Carteiras → REAL.</p>"));
      if (!ok) return;
      setCfg({ [t.dataset.toggle]: true }); toast("Ligado · " + t.dataset.usreal); return;
    }
    if (t.dataset.toggle) { const k = t.dataset.toggle, on = !cfg()[k], sc = tglScope(k, cfg()); if (on && t.dataset.confirm && !confirm("VALE PARA: " + sc[1] + NL2 + t.dataset.confirm)) return; setCfg({ [k]: on }); toast((on ? "Ligado" : "Desligado") + " · " + sc[1]); if (k === "pump_base_hide_trash") setTimeout(loadBase, 700); return; }
    if (t.dataset.set) { setCfg({ [t.dataset.set]: +t.dataset.val }); return; }
    if (t.dataset.mode) { MODE = t.dataset.mode; try { localStorage.setItem("pf:mode", MODE); } catch (e) { /* */ } render(); if (VIEW === "boost" && BM) renderBm(); return; }
    if (t.dataset.kph) {           // 0.32.146: mostrar/esconder as linhas de 24/12/6/1 h (lembra no navegador)
      const all = [24, 12, 6, 1], k = t.dataset.kph;
      KPH = k === "all" ? (KPH.length === all.length ? [] : all.slice()) : (KPH.includes(+k) ? KPH.filter((h) => h !== +k) : KPH.concat(+k));
      try { localStorage.setItem("pf_kph", JSON.stringify(KPH)); } catch (e) { /* */ }
      kphApply(); return;
    }
    if (t.dataset.r) { RANGE = +t.dataset.r; try { localStorage.setItem("pf:range", RANGE); } catch (e) { /* */ } render(); return; }
    if (t.dataset.f) { MONF = t.dataset.f; render(); return; }
    if (t.dataset.off && t.closest("#lbOffSeg")) { LBOFF = t.dataset.off; render(); return; }
    if (t.dataset.lboff) { const k = $("lbOffCard"); if (k) k.scrollIntoView({ behavior: "smooth", block: "start" }); return; }
    if (t.dataset.d && t.closest("#lbDays")) { toast("Buscando top traders (" + t.dataset.d + " dias)…"); const r = await BB.api("/api/pump/leaderboard", { body: { days: +t.dataset.d } }); toast(r.error ? "Leaderboard: " + r.error : "Leaderboard atualizado: " + (r.count || 0) + " traders"); poll(true); return; }
    if (t.dataset.goto) { $("menu").hidden = true; location.hash = t.dataset.goto; return; }
    const a = t.dataset.act; if (!a) return;
    if (a === "w") return wallet(t.dataset.a, t.dataset.w);
    if (a === "prule") {
      const on = t.dataset.on === "1", nome = { stop: "o stop de perda", trail: "o stop móvel", tp1: "a venda em partes", auto: "a saída automática" }[t.dataset.regra];
      // 0.32.582 (pedido do dono): saída automática OFF = nenhuma regra vende; só o Vender agora
      if (t.dataset.regra === "auto" && !on && !confirm("Desligar a saída automática desta posição (e do par REAL/FICTÍCIA)?\n\nNenhuma regra vai vender (stop de perda, stop móvel, alvo, tempo, BOOST, trader vendeu). Ela só sai quando você apertar \"Vender agora\".")) return;
      if (!on && t.dataset.regra !== "auto" && !confirm("Desligar " + nome + " só desta posição (e do par REAL/FICTÍCIA)?" + (t.dataset.regra === "stop" ? "\n\nSem stop de perda a posição pode cair até zero; ela só sai pelo tempo máximo, alvo ou se você fechar." : ""))) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/positions/rule", { body: { id: t.dataset.id, regra: t.dataset.regra, on: on } });
      toast(r.error || (nome.charAt(2).toUpperCase() + nome.slice(3) + (on ? " ligado" : " desligado") + " nesta posição."));
      poll(true); return;
    }
    if (a === "hold") {
      const none = t.dataset.add === "none";
      if (none && !confirm("Tirar o limite de tempo desta posição? Ela só sai pelas outras regras (stop, alvo, stop móvel) ou se você fechar.")) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/positions/hold", { body: { id: t.dataset.id, add_min: none ? "none" : +t.dataset.add } });
      toast(r.error || (none ? "Posição sem limite de tempo." : "Tempo estendido: +" + t.dataset.add + " min."));
      poll(true); return;
    }
    if (a === "u-block") { const blk = t.dataset.v === "1", u = USERS.find((x) => x.user_id === t.dataset.uid) || {};
      if (!confirm((blk ? "Bloquear " : "Desbloquear ") + (u.email || "este usuário") + "?" + (blk ? "\n\nA conta para de copiar na hora, a execução real dele desliga e ele não consegue mais entrar no painel." : ""))) return;
      return adminUser(t.dataset.uid, { bloqueado: blk }); }
    if (a === "u-realoff") { if (!confirm("Desligar a execução REAL deste usuário agora?")) return; return adminUser(t.dataset.uid, { real_off: true }, "Execução real do usuário desligada."); }
    if (a === "u-view") {
      // 0.31.36 (pedido do dono em 2026-10-27): ver a tela do usuário como ele vê, só leitura e sem registrar
      try { sessionStorage.setItem("pf_viewas", t.dataset.uid); } catch (e) { toast("O navegador bloqueou a visualização."); return; }
      location.hash = "#visao"; location.reload(); return;
    }
    if (a === "u-copycfg") {
      // 0.31.33 (pedido do dono em 2026-10-27): copiar toda a configuração do usuário para a sua conta
      const u = USERS.find((x) => x.user_id === t.dataset.uid) || {}, nome = u.nome || u.email || "este usuário";
      if (!confirm("Copiar TODA a configuração de " + nome + " para a SUA conta?\n\nOs seus valores atuais dessas opções serão trocados. Não vai nada da carteira real, chaves ou Telegram, e a conta de " + nome + " não muda.\nDepois, em Configurações e Explorar, o botão \"Ver o que mudou\" mostra antes × agora.")) return;
      t.disabled = true; const r = await BB.api("/api/admin/users/" + encodeURIComponent(t.dataset.uid) + "/copy-config", { body: {} }); t.disabled = false;
      toast(r.error ? "Não copiou: " + r.error : "Configuração de " + nome + " copiada para a sua conta (" + r.opcoes + " opções).");
      if (!r.error) { poll(true); loadApplied(); }
      return;
    }
    if (a === "u-trades") return openUserTrades(t.dataset.uid, "win");
    if (a === "u-audit") { $("aAudUser").value = t.dataset.uid; LGT = "contas"; location.hash = "#loggeral"; return; }
    if (a === "addw") return wallet("add", $("addW").value);
    if (a === "addman") return wallet("add", $("manW").value);
    if (a === "close") {
      const fr = +(t.dataset.frac || 1), pct = Math.round(fr * 100), real = t.dataset.real === "1";
      const q = fr >= 1 ? (real ? "VENDER de verdade esta posição REAL agora (100%)?" : "Fechar esta posição fictícia agora no preço atual?")
        : (real ? "VENDER de verdade " + pct + "% desta posição REAL agora?" : "Vender " + pct + "% desta posição fictícia agora no preço atual?" + "\n\nSe ela tem par na carteira REAL, a real não vende junto (só vende junto ao fechar 100%).");
      if (!confirm(q)) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/close", { body: { id: t.dataset.id, frac: fr } }); toast(r.error || r.msg || (fr >= 1 ? "Fechada." : "Vendido " + pct + "%.")); return poll(true);
    }
    if (a === "reset") { if (!confirm("APAGAR para sempre as posições, os trades fictícios e o Feed? Não tem volta.\n\nPara só recomeçar o saldo sem apagar, use \"Recomeçar (guarda o histórico)\".")) return; const r = await BB.api("/api/pump/reset", { body: {} }); toast(r.error || "Carteira fictícia zerada."); return poll(true); }
    if (a === "swap") return swap(t);
    if (a === "swapmax") { $("cvU").value = Math.floor(((W && W.usdc) || 0) * 100) / 100; return conv("u"); }
    if (a === "secret-save") {
      const k = t.dataset.k, inp = document.querySelector('[data-secret="' + k + '"]'), v = (inp.value || "").trim(); if (!v) { toast("Cole a chave no campo primeiro."); return; }
      t.disabled = true; const r = await BB.api("/api/secrets", { body: { name: k, value: v } }); inp.value = ""; t.disabled = false;
      toast(r.error ? "Não salvou: " + r.error : "Chave salva (criptografada)." + (r.count != null ? " " + r.count + " top traders carregados." : "") + (r.address ? " Carteira " + shortW(r.address) : ""));
      if (!r.error) { KEY_EDIT[k] = false; KEY_SAVED = k; setTimeout(() => { if (KEY_SAVED === k) { KEY_SAVED = ""; loadSecrets(); } }, 8000); }
      loadSecrets(); loadAudit(); poll(true); walletLoad(true); return;
    }
    if (a === "syskey-save") {
      const k = t.dataset.k, inp = document.querySelector('[data-syskey="' + k + '"]'), v = (inp.value || "").trim(); if (!v) { toast("Cole a chave no campo primeiro."); return; }
      t.disabled = true; const r = await BB.api("/api/admin/keys", { body: { name: k, value: v } }); inp.value = ""; t.disabled = false;
      toast(r.error ? "Não salvou: " + r.error : "Chave do sistema salva (criptografada). Quem não tem chave própria já usa ela para visualizar.");
      loadSysKeys(); loadAdmin(); loadAAudit(); poll(true); return;
    }
    if (a === "syskey-del") { if (!confirm("Remover esta chave do sistema? Quem não tem chave própria deixa de ver o que depende dela.")) return; const r = await BB.api("/api/admin/keys/remove", { body: { name: t.dataset.k } }); toast(r.error || "Chave do sistema removida."); loadSysKeys(); loadAdmin(); loadAAudit(); poll(true); return; }
    if (a === "secret-edit") { KEY_EDIT[t.dataset.k] = !t.dataset.off; await loadSecrets(); const i = document.querySelector('[data-secret="' + t.dataset.k + '"]'); if (i) i.focus(); return; }
    if (a === "secret-del") { if (!confirm("Remover esta chave? Ela será apagada do banco.")) return; const r = await BB.api("/api/secrets/remove", { body: { name: t.dataset.k } }); toast(r.error || "Chave removida."); loadSecrets(); loadAudit(); poll(true); return; }
  });
  document.addEventListener("change", (ev) => {
    const el = ev.target; if (!el.dataset) return;
    if (el.dataset.cfg) {
      if (isAutoCfg(el.dataset.cfg) && (!el.value.trim() || !el.checkValidity())) { el.reportValidity(); toast("Confira o limite desse campo antes de salvar."); return; }
      setCfg({ [el.dataset.cfg]: +el.value });
    }
    if (el.dataset.hcfg) {
      const h = +el.value;
      if (!(h > 0) || h > 24) { toast("Use de 0,02 a 24 horas."); return; }
      setCfg({ [el.dataset.hcfg]: Math.max(1, Math.round(h * 60)) });
    }
    if (el.dataset.urole) { const u = USERS.find((x) => x.user_id === el.dataset.urole) || {}, role = el.value;
      if (!confirm("Mudar " + (u.email || "este usuário") + " para " + (role === "admin" ? "ADMIN (vê o status geral, logs e gerencia usuários)" : "USUÁRIO comum") + "?")) { el.value = u.role; return; }
      adminUser(el.dataset.urole, { role: role }); }
    if (el.id === "aAudUser") loadAAudit();
  });

  // ------------------------------------------------------------------ início
  async function boot() {
    document.querySelectorAll("[data-logo]").forEach((e) => (e.innerHTML = BB.logo));
    $("boot").innerHTML = BB.loader("Carregando o painel", { grid: 4, pattern: "sweep", font: 15, cell: 7, glow: true });
    const bootFail = (m) => { BB.loaderEnd($("boot"), "error"); $("boot").insertAdjacentHTML("beforeend", '<p class="muted" style="margin-top:14px;text-align:center">' + esc(m) + "</p>"); };
    let s;
    try { s = await BB.session(); } catch (e) { bootFail(e.message || String(e)); return; }
    if (!s) { location.href = "/"; return; }
    // 0.32.209 (pedido do dono): voltando do login do Google (?code=…), o admin sempre vê a escolha da rede
    if (FRESH_LOGIN) { try { sessionStorage.removeItem("pf_hub"); } catch (e) { /* */ } }
    if (location.search) history.replaceState(null, "", location.pathname + location.hash);
    ME = await BB.api("/api/me");
    if (ME.error) { bootFail(ME.error); return; }
    // 0.32.169 (pedido do dono): o admin escolhe o projeto (pump.fun ou BNB) em /entrar a cada vez que abre o site;
    // usuário comum vai direto a este painel (a BNB é só do admin)
    let hub = "x"; try { hub = sessionStorage.getItem("pf_hub"); } catch (e) { /* navegador sem sessionStorage: segue no painel */ }
    if (ME.role === "admin" && !ME.view_by && !hub) { location.replace("/entrar"); return; }
    BB.loaderEnd($("boot"), "done");
    $("boot").hidden = true; $("shell").hidden = false;
    if (ME.view_by) {
      // 0.31.36: faixa "você está vendo a tela de X" + painel só leitura (o servidor recusa qualquer alteração)
      document.body.classList.add("viewas");
      $("viewBar").hidden = false;
      $("viewBar").innerHTML = '<div class="viewbar"><span>👁 Você está vendo a tela de <b>' + esc(ME.nome || ME.email || "usuário") + "</b>" + (ME.email ? " · " + esc(ME.email) : "") +
        ' — somente visualização: nada pode ser alterado e as chaves não aparecem.</span><button class="btn sm primary" id="viewExit">Sair da visualização</button></div>';
      $("viewExit").onclick = () => { try { sessionStorage.removeItem("pf_viewas"); } catch (e) { /* */ } location.hash = "#admin"; location.reload(); };
    }
    $("ver").textContent = "versão " + ME.version;
    $("mName").textContent = ME.nome || "Sua conta"; $("mMail").textContent = ME.email || ""; $("mRole").textContent = ME.role === "admin" ? "administrador" : "usuário";
    const av = $("avatarB"); av.innerHTML = ME.avatar ? '<img alt="" referrerpolicy="no-referrer" src="' + esc(ME.avatar) + '">' : esc((ME.nome || ME.email || "?").slice(0, 1).toUpperCase());
    $("kbdHint").textContent = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘K" : "Ctrl K";
    av.onclick = (e) => { e.stopPropagation(); $("menu").hidden = !$("menu").hidden; };
    document.addEventListener("click", (e) => { if (!e.target.closest("#menu")) $("menu").hidden = true; });
    $("logoutB").onclick = BB.logout;
    $("burger").onclick = () => { $("side").classList.add("open"); $("scrim").classList.add("open"); };
    if ($("tbMenu")) $("tbMenu").onclick = () => { $("side").classList.add("open"); $("scrim").classList.add("open"); };
    // 0.32.78: aberto pelo atalho da tela de início do iPhone/Android (modo app)
    try { if (window.navigator.standalone || matchMedia("(display-mode: standalone)").matches) document.documentElement.classList.add("pwa"); } catch (e) { /* navegador antigo */ }
    // computador: botão no topo do menu recolhe para só ícones (fica lembrado neste navegador)
    document.querySelectorAll("#nav a").forEach((a) => { a.title = a.textContent.trim().replace(/NOVO$/, "").replace(/\d+$/, "").trim(); });
    const setMini = (on) => {
      $("shell").classList.toggle("mini", on);
      $("sideTgl").title = $("sideTgl").ariaLabel = on ? "Abrir o menu" : "Recolher o menu";
      try { localStorage.setItem("pf_menu_mini", on ? "1" : "0"); } catch (e) { /* sem armazenamento: só não lembra */ }
    };
    let mini = false;
    try { mini = localStorage.getItem("pf_menu_mini") === "1"; } catch (e) { mini = false; }
    setMini(mini);
    $("sideTgl").onclick = () => setMini(!$("shell").classList.contains("mini"));
    $("scrim").onclick = closeDrawer;
    $("ntfB").onclick = () => { const p = $("ntfP"); p.hidden = !p.hidden; if (!p.hidden) { NTFU = 0; ntfList(); } ntfBtn(); };
    $("ntfX").onclick = () => { $("ntfP").hidden = true; };
    // 0.32.51 (pedido do dono): clicar no fundo escuro de qualquer janela (fora da caixa) ou Esc fecha a janela
    document.addEventListener("mousedown", (ev) => { const m = ev.target; if (m && m.classList && m.classList.contains("modal") && !m.hidden) { m.hidden = true; if (m.id === "posM") POS_ID = null; } });
    document.addEventListener("keydown", (ev) => { if (ev.key !== "Escape") return; const open = [...document.querySelectorAll(".modal")].filter((m) => !m.hidden);
      if (open.length) { const m = open[open.length - 1]; m.hidden = true; if (m.id === "posM") POS_ID = null; } });
    // 0.32.45 (pedido do dono): clicar fora do quadro (ou Esc) fecha as notificações; clique numa janela aberta por ele não fecha
    document.addEventListener("click", (ev) => { const p = $("ntfP"); if (!p || p.hidden) return;
      if (ev.target.closest("#ntfP, #ntfB, .modal") || !document.body.contains(ev.target)) return; p.hidden = true; });
    document.addEventListener("keydown", (ev) => { if (ev.key === "Escape" && $("ntfP") && !$("ntfP").hidden) $("ntfP").hidden = true; });
    document.querySelectorAll("#ntfTab button").forEach((b) => { b.onclick = (ev) => { ev.stopPropagation(); NTAB = b.dataset.ntab; ntfList(); }; });
    document.querySelectorAll("#hMonSeg button").forEach((b) => { b.onclick = () => { HMONF = b.dataset.hf; renderHMon(); }; });
    $("ntfC").onclick = () => { NTFL = []; NTFU = 0; ntfList(); ntfBtn(); };
    $("ntfL").addEventListener("click", (ev) => { const it = ev.target.closest("[data-ntfi]"); if (it && !ev.target.closest("a")) openNtf(+it.dataset.ntfi); });
    // 0.32.52: botão e frases da voz
    const vozBtn = () => { const b = $("ntfV"); if (!b) return; b.className = "btn sm tgl sw " + (VOZ ? "on" : "off"); b.setAttribute("role", "switch"); b.setAttribute("aria-checked", String(VOZ)); $("ntfVF").hidden = !VOZ; };
    if ($("ntfV")) { $("ntfVw").value = VOZ_F.win; $("ntfVl").value = VOZ_F.loss; $("ntfVb").value = VOZ_F.buy || VOZ_PAD.buy; vozBtn();
      $("ntfV").onclick = () => { VOZ = !VOZ; try { localStorage.setItem("ntf_voz", VOZ ? "1" : "0"); } catch (e) { /* */ } vozBtn(); if (VOZ) say(VOZ_F.win.replace("{pct}", "28")); };
      $("ntfVT").onclick = () => { loadVoices(); const v = ptVoice(), ok = say(VOZ_F.win.replace("{pct}", "28"));
        $("ntfVI").textContent = !window.speechSynthesis || !ok ? "Este navegador não fala. Use o Chrome ou o Edge."
          : v ? "Voz: " + v.name : (VOZES.length ? "Sem voz em português neste navegador (fala com sotaque). No Chrome ou no Edge tem voz em português." : "O navegador ainda não carregou as vozes; clique de novo."); };
      ["ntfVw", "ntfVl", "ntfVb"].forEach((id) => $(id).addEventListener("change", () => { VOZ_F = { win: $("ntfVw").value || VOZ_PAD.win, loss: $("ntfVl").value || VOZ_PAD.loss, buy: $("ntfVb").value || VOZ_PAD.buy };
        try { localStorage.setItem("ntf_voz_f", JSON.stringify(VOZ_F)); } catch (e) { /* */ } say(VOZ_F[{ ntfVw: "win", ntfVl: "loss", ntfVb: "buy" }[id]].replace("{pct}", "30")); })); }
    $("ntfS").onclick = () => { NTF = !NTF; try { localStorage.setItem("ntf", NTF ? "1" : "0"); } catch (e) { /* */ } ntfBtn(); if (NTF) { play("buy", 0.4); try { if (window.Notification && Notification.permission === "default") Notification.requestPermission(); } catch (e) { /* */ } } toast("Notificações " + (NTF ? "LIGADAS" : "DESLIGADAS")); };
    ntfBtn();
    $("realB").onclick = realToggle;
    $("simB").onclick = simToggle;
    $("navAdmin").hidden = ME.role !== "admin";
    if ($("navBoost")) $("navBoost").hidden = ME.role !== "admin";      // 0.32.373: menu BOOST (admin)
    if ($("navGrad")) $("navGrad").hidden = ME.role !== "admin";        // 0.32.583: menu Graduando (admin)
    $("navGrp").hidden = false;                    // 0.32.186: abre para todos; os quadrados só do admin ficam escondidos
    if ($("navExp")) $("navExp").hidden = ME.role !== "admin";            // 0.32.186: foi para o Usar ou descartar
    if ($("navBaseG")) $("navBaseG").hidden = ME.role !== "admin";
    if ($("navAbas")) $("navAbas").hidden = ME.role !== "admin";
    if ($("navLogs")) $("navLogs").hidden = ME.role !== "admin";
    if ($("navCalls")) $("navCalls").hidden = ME.role !== "admin";
    if ($("navBruxo")) $("navBruxo").hidden = ME.role !== "admin";
    if ($("navJev")) $("navJev").hidden = ME.role !== "admin";
    if ($("menuHub")) $("menuHub").hidden = ME.role !== "admin" || !!ME.view_by;
    if ($("navJt")) $("navJt").hidden = ME.role !== "admin";
    $("aFind").oninput = renderUsers;
    $("logQ").oninput = () => { clearTimeout(window.__lq); window.__lq = setTimeout(logsReset, 400); };
    $("logLv").onclick = (e) => { const b = e.target.closest("button[data-lv]"); if (b) { LOG_LV = b.dataset.lv; logsReset(); } };
    $("logLive").onclick = () => { LOG_LIVE = !LOG_LIVE; $("logLive").className = "btn sm tgl sw " + (LOG_LIVE ? "on" : "off"); $("logLive").setAttribute("aria-checked", String(LOG_LIVE)); };
    $("cvU").oninput = () => conv("u"); $("cvS").oninput = () => conv("s");
    $("searchBtn").onclick = ckOpen; $("searchBtn").onkeydown = (e) => { if (e.key === "Enter") ckOpen(); };
    $("cmdk").onclick = (e) => { if (e.target.id === "cmdk") ckClose(); const li = e.target.closest("li[data-i]"); if (li) ckGo(+li.dataset.i); };
    $("cmdkIn").oninput = (e) => ckFill(e.target.value);
    document.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); $("cmdk").hidden ? ckOpen() : ckClose(); return; }
      if ($("cmdk").hidden) return;
      if (e.key === "Escape") ckClose(); else if (e.key === "ArrowDown") { CKI = Math.min(CK.length - 1, CKI + 1); ckDraw(); e.preventDefault(); } else if (e.key === "ArrowUp") { CKI = Math.max(0, CKI - 1); ckDraw(); e.preventDefault(); } else if (e.key === "Enter") ckGo(CKI);
    });
  // menu "Usar ou descartar" (0.17.2): agrupa o que é novo e ainda em teste; abre/fecha e lembra a escolha
    $("addW").onkeydown = (e) => { if (e.key === "Enter") wallet("add", $("addW").value); };
    if ($("manW")) $("manW").onkeydown = (e) => { if (e.key === "Enter") wallet("add", $("manW").value); };
    laSetup();
    window.addEventListener("hashchange", route);
    window.addEventListener("resize", () => { if (VIEW === "visao" && D) renderOverview(); });
    route();
    await poll(true);
    walletLoad(false);
    cfgShareButtons();
    sanfona();
    loadOffers();
    setInterval(loadOffers, 30000);
    setTimeout(() => checkCmpBar(true), 4000);
    setInterval(() => checkCmpBar(false), 60000);
    setInterval(() => poll(false), 2000);
    setInterval(() => walletLoad(false), 20000);
    setInterval(() => { if (VIEW === "loggeral" && LGT === "srv" && LOG_LIVE) loadLogs(); }, 4000);
    setInterval(() => { if (VIEW === "admin") { loadUsers(); loadAdmin(); } }, 30000);
  }
  boot();
})();

// 0.32.545 (pedido do dono, 29/11): submenu do BOOST no menu lateral e atalhos para botões de outra aba do BOOST
document.addEventListener("click", (e) => {
  const g = e.target.closest && e.target.closest("[data-bmgo]");
  if (g) { e.preventDefault(); try { localStorage.setItem("pf_bmt", g.dataset.bmgo); } catch (er) { /* */ }
    document.querySelector('#bmTabs [data-bmt="' + g.dataset.bmgo + '"]')?.click();
    if (location.hash !== "#boost") location.hash = "#boost";
    document.getElementById("side")?.classList.remove("open"); document.getElementById("scrim")?.classList.remove("open"); return; }
  const p = e.target.closest && e.target.closest("[data-bmproxy]");
  if (p) { e.preventDefault(); document.getElementById(p.dataset.bmproxy)?.click(); }
});
