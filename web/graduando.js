/* 0.32.583 (pedido do dono, 01/12/2026): tela do Graduando — tokens perto de completar a curva, à parte do BOOST.
   As opções (data-cfg / data-toggle) são lidas e gravadas pelo app.js, como em toda tela. Aqui só a parte ao vivo:
   status, estudo por faixa da curva, quase graduando agora e as posições/trades da aba. Sem handlers inline (CSP). */
(function () {
  "use strict";
  const $ = (id) => document.getElementById(id);
  const esc = (window.BB && BB.esc) || ((s) => String(s == null ? "" : s));
  const f = (n, d) => (n == null || isNaN(n) ? "–" : Number(n).toLocaleString("pt-BR", { minimumFractionDigits: d || 0, maximumFractionDigits: d || 0 }));
  const pc = (n) => (n == null ? "–" : '<span class="' + (n > 0 ? "up" : n < 0 ? "down" : "") + '">' + (n > 0 ? "+" : "") + f(n, 1) + "%</span>");
  const pts = (n) => (n == null ? "–" : '<span class="' + (n > 0 ? "up" : n < 0 ? "down" : "") + '">' + (n > 0 ? "+" : "") + f(n, 1) + " pts</span>");
  const dur = (s) => (s == null ? "–" : s < 90 ? f(s) + " s" : s < 5400 ? f(s / 60) + " min" : f(s / 3600, 1) + " h");
  const tok = (x) => '<a href="https://pump.fun/coin/' + encodeURIComponent(x.mint) + '" target="_blank" rel="noopener">' + esc(x.symbol || x.mint.slice(0, 6)) + "</a>";
  const vis = () => { const s = document.querySelector('section[data-view="graduando"]'); return s && !s.hidden; };
  let timer = null, busy = false, DIAS = 7;
  try { DIAS = +localStorage.getItem("pf:grdias") || 7; } catch (e) { /* */ }

  const ago = (t, now) => (t ? "há " + dur(Math.max(0, now - t)) : "nunca");

  function kpis(d) {
    const st = d.status || {}, e = d.estudo || {}, now = d.agora;
    // 0.32.585 (dono: "uma hora e nada aparecendo"): diagnóstico — tokens novos chegando, laço dando volta, último erro
    const voltaVelha = !st.volta_t || now - st.volta_t > 60;
    const k = [["Situação", !st.consulta_on ? '<span class="down">desligado</span>' : !st.ligado ? '<span class="down">parado</span>' :
      voltaVelha ? '<span class="down">laço parado</span>' : '<span class="up">observando</span>',
      !st.consulta_on ? "desligado em Configurações → Consultas" : "última volta do laço " + ago(st.volta_t, now) + " · " + f(st.voltas) + " voltas"],
    ["Tokens novos recebidos", f(st.criados), "último " + ago(st.novo_t, now) + " · PumpPortal: último " + ago(st.pp_novo_t, now)],
    ["Acompanhando", f(st.acompanhando), "tokens na curva agora"], ["Graduaram", f(st.graduaram), "vistos desde o último reinício"],
    ["Morreram", f(st.morreram), "curva parou ou não andou · " + f(st.sem_leitura) + " sem leitura da curva"],
    ["No estudo", f(e.tokens), "passaram de 50% (" + (DIAS === 1 ? "24 h" : DIAS + " dias") + ")"],
    ["Comprar sozinho", (d.cfg || {}).pump_gr_on ? '<span class="up">ON</span>' : '<span class="down">OFF</span>', "só FICTÍCIA · botão logo acima"]];
    $("grK").innerHTML = k.map(([l, v, s]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("");
    $("grSub").textContent = st.ultima_t ? "última leitura da curva " + ago(st.ultima_t, now) + " · " + f(st.consultas) + " consultas da curva" + (st.erros ? " · " + f(st.erros) + " falhas" : "") : "aguardando a primeira leitura";
    const avisos = [];
    if (st.erro) avisos.push("Último erro do laço (" + ago(st.erro_t, now) + "): " + st.erro);
    if (st.religado) avisos.push("O laço parou e foi religado " + f(st.religado) + " vez(es), a última " + ago(st.religado_t, now) + ".");
    if (st.ligado && !st.criados && st.pp_novo_t && now - st.pp_novo_t < 300) avisos.push("A PumpPortal está mandando tokens novos para o servidor, mas nenhum chegou ao Graduando.");
    if (st.ligado && (!st.pp_novo_t || now - st.pp_novo_t > 300)) avisos.push("A PumpPortal não mandou token novo nos últimos 5 min (conexão dos tokens novos do servidor; também afeta a Base e os tokens novos do BOOST).");
    if (st.ignorados_off) avisos.push(f(st.ignorados_off) + " tokens novos chegaram com o Graduando desligado (não entram).");
    $("grDiag").textContent = avisos.join(" ");
  }

  // gasto de APIs: linha por serviço (Helius, DexScreener, RPC público…), Graduando × BOOST em 1 h e 24 h
  function gasto(g) {
    g = g || {};
    const sv = (x) => { const o = {}; ((x && x.servicos) || []).forEach((r) => { o[r.api + " · " + r.tipo] = r.janelas || {}; }); return o; };
    const G = sv(g.graduando), B = sv(g.boost);
    const keys = Array.from(new Set(Object.keys(G).concat(Object.keys(B)))).sort((a, b) => ((G[b] || {})["24"] || 0) - ((G[a] || {})["24"] || 0));
    const n = (o, k, h) => ((o[k] || {})[h] || 0);
    $("grGasto").innerHTML = keys.map((k) => "<tr><td>" + esc(k) + "</td><td>" + f(n(G, k, "1")) + "</td><td><b>" + f(n(G, k, "24")) + "</b></td><td>" +
      f(n(B, k, "1")) + "</td><td>" + f(n(B, k, "24")) + "</td></tr>").join("") ||
      '<tr><td colspan="5" class="muted">nenhuma consulta contada ainda</td></tr>';
    const cred = (o) => n(o, "Helius (RPC da Solana) · créditos", "24"), lim = g.helius_limite_mes || 1000000;
    const gc = cred(G), bc = cred(B), sc = g.sistema_helius_24h || 0;
    // 0.32.585 (dono: "não está 78%, o Helius mostra 316 mil de 1 milhão"): o % aqui é PROJEÇÃO (24 h × 30), não o que já foi gasto
    const proj = (x) => "créditos em 24 h · nesse ritmo, 30 dias = " + f(x * 30) + " (" + f(x * 30 / lim * 100, 0) + "% do plano grátis)";
    const k = [["Helius do Graduando", f(gc), proj(gc)], ["Helius do BOOST", f(bc), proj(bc)],
      ["Helius do sistema todo", f(sc), proj(sc) + (g.sistema_helius_mes ? " · no mês do calendário: " + f(g.sistema_helius_mes) : "")],
      ["Graduando × BOOST", bc ? f(gc / bc * 100) + "%" : "–", "Helius do Graduando em relação ao do BOOST"]];
    $("grGastoK").innerHTML = k.map(([l, v, s]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("");
    $("grGastoHint").textContent = "O Graduando não usa a Solana Tracker: lê a curva pelo RPC do sistema (Helius, se for ele; senão o RPC público, que é grátis) e o preço depois de graduar na DexScreener (grátis). " +
      "Os % acima são PROJEÇÃO: o gasto das últimas 24 h × 30 dias. O painel do Helius mostra outra coisa: o que já foi gasto desde que o plano reiniciou (ex.: 316 mil de 1 milhão, faltando 26 dias). " +
      "Para comparar com ele, some o \"sistema todo\" de cada dia desde o reinício do plano. Plano grátis: " + f(lim) + " créditos (conferido em 04/11/2026). Se o RPC do sistema não for Helius, a linha dele não aparece. " +
      "As colunas do BOOST somam todos os laços dele (migração, leituras, compras × vendas ao vivo e análise das carteiras). Detalhe completo em Monitoramento → Status do sistema.";
  }

  function study(e) {
    const rows = (e.faixas || []).map((x) => "<tr><td>" + x.faixa + "%</td><td>" + f(x.chegaram) + "</td><td>" + f(x.graduaram) + (x.taxa != null ? " <small class=\"muted\">(" + f(x.taxa, 1) + "%)</small>" : "") +
      "</td><td>" + pc(x.ganho_ate_graduar) + "</td><td>" + pc(x.ganho_2min) + "</td><td>" + pc(x.topo_10min) + "</td><td>" + pc(x.perda_nao_graduou) +
      "</td><td><b>" + pc(x.esperado_antes) + "</b></td><td>" + dur(x.tempo_ate_graduar_s) + "</td></tr>");
    document.querySelectorAll("[data-grdias]").forEach((b) => b.classList.toggle("on", +b.dataset.grdias === DIAS));
    $("grStudy").innerHTML = rows.join("") || '<tr><td colspan="9" class="muted">ainda sem tokens no estudo</td></tr>';
    $("grStudyHint").textContent = "Mediana de cada coluna. \"Esperado (sair antes)\" = chance de graduar × ganho até graduar + chance de não graduar × perda de quem não graduou − " +
      f(e.custo_pct, 1) + "% de custo estimado (taxas de ida e volta). Positivo e com muitos tokens = a faixa vale a pena. Poucos tokens = ainda não dá para concluir.";
  }

  function tokens(L) {
    $("grTok").innerHTML = (L || []).map((x) => "<tr><td>" + tok(x) + "</td><td>" + (x.graduou_s != null ? '<span class="up">graduou há ' + dur(x.graduou_s) + "</span>" : "<b>" + f(x.prog, 1) + "%</b>") +
      "</td><td>" + pts(x.vel60) + "</td><td>" + pts(x.vel180) + "</td><td>" + (x.graduou_s != null ? "–" : dur(x.parado_s)) + "</td><td>" + dur(x.idade_s) +
      '</td><td class="small">' + esc(x.motivo || (x.graduou_s != null ? "já graduou" : "–")) + "</td></tr>").join("") ||
      '<tr><td colspan="7" class="muted">nenhum token acima de 30% da curva agora</td></tr>';
  }

  const sol = (n) => (n == null ? "–" : f(n, 4) + " SOL");
  const sgSol = (n) => (n == null ? "–" : '<span class="' + (n > 0 ? "up" : n < 0 ? "down" : "") + '">' + (n > 0 ? "+" : "") + f(n, 4) + " SOL</span>");

  function wallet(d) {
    const w = d.carteira || {}, c = d.custos || {};
    const k = [["Saldo livre", sol(w.saldo), "para novas entradas"], ["Em posições", sol(w.em_posicoes), f(w.abertas) + " aberta(s)"],
      ["Total", sol(w.total), "começou com " + f(w.inicial, 2) + " SOL"], ["Resultado", sgSol(w.resultado), "total − saldo inicial"],
      ["Trades fechados", f(w.trades), f(w.ganhos) + " ganhos · " + f(w.perdas) + " perdas"]];
    $("grW").innerHTML = k.map(([l, v, s]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + esc(s) + "</div></div>").join("");
    $("grCustos").textContent = "Custos simulados em cada compra e venda: taxa de " + f(c.taxa_pct, 2) + "%, escorregão de " + f(c.slip_pct, 1) +
      "% e " + f(c.prio_sol, 4) + " SOL de prioridade. O % das posições abertas é pelo preço (sem taxas); o dos fechados é o líquido.";
  }

  function positions(d) {
    const open = (d.posicoes || []).map((p) => "<tr><td>" + tok(p) + '</td><td><span class="up">aberta</span> há ' + dur(d.agora - p.open_t) + " · " +
      esc((p.gr || {}).mode === "depois" ? "segura a graduação" : "sai antes de graduar") + "</td><td>" + f(p.sol_in, 4) + " SOL</td><td>" + pc(p.pct_preco) +
      ' <small class="muted">pelo preço</small></td><td class="small">' + esc(p.entrou_porque || "") + '</td><td><button type="button" class="btn sm" data-grsell="' +
      esc(p.id) + '">Vender</button></td></tr>');
    const done = (d.trades || []).map((t) => "<tr><td>" + tok(t) + "</td><td>fechada há " + dur(d.agora - t.close_t) + "</td><td>" + f(t.sol_in, 4) + " SOL</td><td>" +
      pc(t.pnl_pct) + " <small>" + sgSol(t.pnl_sol) + '</small></td><td class="small">' + esc(t.reason || "") + "</td><td></td></tr>");
    $("grPos").innerHTML = open.concat(done).join("") || '<tr><td colspan="6" class="muted">nenhuma posição do Graduando ainda</td></tr>';
  }

  // no celular a tabela vira cartões com o nome da coluna (data-l) ao lado de cada valor, como nas outras telas
  function label() {
    document.querySelectorAll('section[data-view="graduando"] table').forEach((t) => {
      const L = Array.from(t.querySelectorAll("thead th")).map((th) => th.textContent.trim());
      t.querySelectorAll("tbody tr").forEach((tr) => Array.from(tr.children).forEach((td, i) => {
        if (td.tagName === "TD" && !td.hasAttribute("colspan")) td.setAttribute("data-l", L[i] || ""); }));
    });
  }

  async function load() {
    if (busy || !window.BB) return;
    busy = true;
    try {
      const d = await BB.api("/api/pump/graduando?dias=" + DIAS, { quiet: true });
      if (d.error) { $("grSub").textContent = d.error; return; }
      kpis(d); gasto(d.gasto); wallet(d); study(d.estudo || {}); tokens(d.tokens); positions(d);
      label();
    } catch (e) { $("grSub").textContent = "não deu para carregar agora"; } finally { busy = false; }
  }

  function open() {
    load();
    if (timer) clearInterval(timer);
    timer = setInterval(() => { if (vis()) load(); else { clearInterval(timer); timer = null; } }, 5000);
  }

  document.addEventListener("click", async (e) => {
    const t = e.target;
    if (!t || !window.BB) return;
    if (t.id === "grNow") load();
    if (t.dataset && t.dataset.grdias) {
      DIAS = +t.dataset.grdias;
      try { localStorage.setItem("pf:grdias", String(DIAS)); } catch (err) { /* */ }
      load();
    }
    if (t.dataset && t.dataset.grsell) {
      if (!confirm("Vender esta posição agora? (carteira fictícia do Graduando)")) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/graduando/vender", { body: { id: Number(t.dataset.grsell) } });
      if (r.error) alert(r.error);
      load();
    }
    if (t.id === "grZerar") {
      if (!confirm("Zerar a carteira fictícia do Graduando? O saldo volta ao inicial e o histórico desta aba é apagado. O BOOST e as outras carteiras não mudam.")) return;
      const r = await BB.api("/api/pump/graduando/zerar", { body: {} });
      if (r.error) alert(r.error);
      load();
    }
  });
  window.GRAD = { open: open, load: load };
})();
