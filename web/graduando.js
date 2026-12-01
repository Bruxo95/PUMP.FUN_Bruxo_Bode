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

  // 0.32.586 (pedido do dono: "ver de qual moeda, quanto investi, quanto ganhei; clicar e abrir o histórico"): cada trade com
  // Investido, Voltou, Ganho/perda e tempo; total em cima; clique na linha fechada abre o detalhe
  let LAST = null;
  const hora = (t) => (t ? new Date(t * 1000).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "–");

  function positions(d) {
    LAST = d;
    const open = (d.posicoes || []).map((p) => { const r = p.pct_preco, est = p.sol_in * (1 + (r || 0) / 100);
      return "<tr><td>" + tok(p) + '</td><td><span class="up">aberta</span> · ' + esc((p.gr || {}).mode === "depois" ? "segura a graduação" : "sai antes de graduar") +
        "</td><td>" + sol(p.sol_in) + "</td><td class=\"muted\">≈ " + sol(est) + "</td><td>" + pc(r) + ' <small class="muted">pelo preço, ainda sem vender</small></td><td>' + dur(d.agora - p.open_t) +
        '</td><td class="small"><span class="muted">ainda não saiu · entrou porque: </span>' + esc((p.entrou_porque || "").replace(/^Graduando: /, "")) + '</td><td><button type="button" class="btn sm" data-grsell="' + esc(p.id) + '">Vender</button></td></tr>'; });
    const done = (d.trades || []).map((t, i) => '<tr data-grtrade="' + i + '" role="button" tabindex="0"><td>' + tok(t) + "</td><td>fechada " + ago(t.close_t, d.agora) +
      "</td><td>" + sol(t.sol_in) + "</td><td>" + sol(t.sol_out) + "</td><td>" + sgSol(t.pnl_sol) + " <small>" + pc(t.pnl_pct) + "</small></td><td>" + dur(t.close_t - t.open_t) +
      '</td><td class="small">' + esc(t.reason || "") + '</td><td><small class="muted">detalhes ▸</small></td></tr>');
    $("grPos").innerHTML = open.concat(done).join("") || '<tr><td colspan="8" class="muted">nenhuma posição do Graduando ainda</td></tr>';
    const T = d.trades || [], inv = T.reduce((a, t) => a + (t.sol_in || 0), 0), vol = T.reduce((a, t) => a + (t.sol_out || 0), 0);
    $("grHistSum").innerHTML = T.length ? "<span>Fechados: <b>" + f(T.length) + "</b></span><span>Investido: <b>" + sol(inv) + "</b></span><span>Voltou: <b>" + sol(vol) +
      "</b></span><span>Ganho/perda: <b>" + sgSol(vol - inv) + "</b> " + (inv ? pc((vol - inv) / inv * 100) : "") + "</span>" : "";
    chart(T.slice().reverse());
  }

  function detail(t) {
    if (!t) return;
    const row = (a, b) => "<dt>" + a + "</dt><dd>" + b + "</dd>";
    $("grMT").textContent = (t.symbol || "Trade") + " · trade do Graduando";
    $("grMS").textContent = "carteira fictícia própria do Graduando · " + (t.pnl_sol >= 0 ? "fechou com ganho" : "fechou com perda");
    $("grMB").innerHTML = '<dl class="grdl">' + row("Moeda", tok(t) + ' <small class="muted">' + esc(t.mint) + "</small>") +
      row("Investido", sol(t.sol_in) + ' <small class="muted">(valor da compra + taxa de rede)</small>') +
      row("Voltou na venda", sol(t.sol_out) + ' <small class="muted">(já sem as taxas da venda)</small>') +
      row("Ganho/perda", sgSol(t.pnl_sol) + " " + pc(t.pnl_pct) + ' <small class="muted">= voltou − investido</small>') +
      row("Preço subiu/caiu", pc(t.pct_preco) + (t.best_pct != null ? ' <small class="muted">(chegou a ' + pc(t.best_pct) + ")</small>" : "") +
        ' <small class="muted">(só o preço, sem taxas)</small>') +
      row("Comprou", hora(t.open_t) + (t.px_entrada ? ' <small class="muted">a ' + Number(t.px_entrada).toExponential(3) + " SOL</small>" : "")) +
      row("Vendeu", hora(t.close_t) + (t.px_saida ? ' <small class="muted">a ' + Number(t.px_saida).toExponential(3) + " SOL</small>" : "")) +
      row("Ficou com a moeda", dur(t.close_t - t.open_t)) + row("Modo", t.modo === "depois" ? "segurar a graduação" : "sair antes de graduar") +
      row("Por que comprou", esc(t.entrou_porque || "–")) + row("Por que vendeu", esc(t.reason || "–")) + "</dl>" +
      '<p class="hint" style="margin-top:10px">Dinheiro fictício: nada disso foi para a carteira de verdade.</p>';
    $("grM").hidden = false;
  }

  // gráfico: resultado somado (SOL) depois de cada trade fechado — uma linha, zero tracejado, ponto e dica com o mouse
  function chart(T) {
    const box = $("grChart");
    if (!box) return;
    if (T.length < 2) { box.innerHTML = '<p class="muted small">O gráfico aparece a partir de 2 trades fechados.</p>'; return; }
    let acc = 0;
    const P = [{ v: 0, t: null }].concat(T.map((t) => { acc += t.pnl_sol || 0; return { v: acc, t: t }; }));
    // desenha na largura real do quadro (as letras ficam do mesmo tamanho no PC e no celular)
    const W = Math.max(280, Math.round(box.clientWidth || 640)), H = 190, L = 56, R = 12, TP = 12, B = 22;
    const lo = Math.min(0, ...P.map((p) => p.v)), hi = Math.max(0, ...P.map((p) => p.v)), span = hi - lo || 1;
    const x = (i) => L + (W - L - R) * i / (P.length - 1), y = (v) => TP + (H - TP - B) * (hi - v) / span;
    const last = P[P.length - 1].v, cor = last >= 0 ? "var(--up)" : "var(--down)";
    const pts = P.map((p, i) => x(i).toFixed(1) + "," + y(p.v).toFixed(1)).join(" ");
    const tick = (v) => '<text x="' + (L - 6) + '" y="' + (y(v) + 4).toFixed(1) + '" text-anchor="end" fill="var(--muted)" font-size="11">' + (v > 0 ? "+" : "") + f(v, 3) + "</text>";
    box.innerHTML = '<svg viewBox="0 0 ' + W + " " + H + '" aria-hidden="true">' +
      '<line x1="' + L + '" x2="' + (W - R) + '" y1="' + y(0).toFixed(1) + '" y2="' + y(0).toFixed(1) + '" stroke="var(--line2)" stroke-dasharray="4 4"/>' +
      tick(hi) + (lo < 0 ? tick(lo) : "") + (hi !== 0 && lo !== 0 ? tick(0) : "") +
      '<polyline points="' + pts + '" fill="none" stroke="' + cor + '" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>' +
      '<circle cx="' + x(P.length - 1).toFixed(1) + '" cy="' + y(last).toFixed(1) + '" r="4" fill="' + cor + '" stroke="var(--card)" stroke-width="2"/>' +
      '<line class="grx" x1="0" x2="0" y1="' + TP + '" y2="' + (H - B) + '" stroke="var(--line2)" visibility="hidden"/>' +
      '<circle class="grdot" r="4" fill="var(--text)" stroke="var(--card)" stroke-width="2" visibility="hidden"/>' +
      '<text x="' + L + '" y="' + (H - 4) + '" fill="var(--muted)" font-size="11">início</text>' +
      '<text x="' + (W - R) + '" y="' + (H - 4) + '" text-anchor="end" fill="var(--muted)" font-size="11">' + f(T.length) + " trades</text>" +
      '<rect class="grhit" x="' + L + '" y="0" width="' + (W - L - R) + '" height="' + H + '" fill="transparent"/></svg><div class="grtip" hidden></div>';
    const svg = box.querySelector("svg"), tip = box.querySelector(".grtip"), cx = box.querySelector(".grx"), dot = box.querySelector(".grdot");
    const move = (ev) => {
      const r = svg.getBoundingClientRect(), e = ev.touches ? ev.touches[0] : ev, sx = (e.clientX - r.left) / r.width * W;
      const i = Math.max(0, Math.min(P.length - 1, Math.round((sx - L) / (W - L - R) * (P.length - 1)))), p = P[i];
      cx.setAttribute("x1", x(i)); cx.setAttribute("x2", x(i)); cx.setAttribute("visibility", "visible");
      dot.setAttribute("cx", x(i)); dot.setAttribute("cy", y(p.v)); dot.setAttribute("visibility", "visible");
      tip.hidden = false; tip.style.left = (x(i) / W * r.width) + "px"; tip.style.top = (y(p.v) / H * r.height) + "px";
      tip.innerHTML = p.t ? "<b>" + esc(p.t.symbol || "?") + "</b> " + sgSol(p.t.pnl_sol) + "<br>somado: " + sgSol(p.v) : "início: 0 SOL";
    };
    const out = () => { tip.hidden = true; cx.setAttribute("visibility", "hidden"); dot.setAttribute("visibility", "hidden"); };
    const hit = box.querySelector(".grhit");
    hit.addEventListener("mousemove", move); hit.addEventListener("touchstart", move, { passive: true }); hit.addEventListener("touchmove", move, { passive: true });
    hit.addEventListener("mouseleave", out);
  }

  // 0.32.587: carteira REAL só do Graduando (dinheiro de verdade)
  function realBox(d) {
    const R = d.real || {}, rs = R.resumo || {}, now = d.agora;
    const end = R.endereco ? '<a href="https://solscan.io/account/' + encodeURIComponent(R.endereco) + '" target="_blank" rel="noopener">' + esc(R.endereco.slice(0, 4) + "…" + R.endereco.slice(-4)) + "</a>" : "–";
    const k = [["Situação", !R.configurada ? '<span class="muted">sem carteira</span>' : !R.trava_geral ? '<span class="down">trava geral fechada</span>' : R.ligada ? '<span class="up">ligada</span>' : '<span class="down">desligada</span>',
      R.configurada ? "carteira " + end : "cole a chave privada abaixo"],
    ["Saldo na carteira", R.saldo_sol == null ? "–" : sol(R.saldo_sol), "SOL de verdade (blockchain)"],
    ["Resultado REAL", sgSol(rs.realizado), f(rs.trades) + " fechados · " + f(rs.ganhos) + " ganhos · " + f(rs.perdas) + " perdas"],
    ["Perda de hoje", sol(Math.max(0, rs.perda_hoje || 0)), "limite: " + sol((d.cfg || {}).pump_grr_day_loss)],
    ["Abertas agora", f(rs.abertas), sol(rs.investido_aberto) + " investidos"]];
    $("grRK").innerHTML = k.map(([l, v, s2]) => '<div class="kpi"><div class="l">' + l + '</div><div class="v">' + v + '</div><div class="s">' + s2 + "</div></div>").join("");
    $("grRKeySt").innerHTML = R.configurada ? "Configurada: " + end + ". Para trocar, cole a nova chave e salve (só sem compra REAL aberta)." :
      "Nenhuma carteira. Use uma carteira nova, só para o Graduando — nunca a mesma do bot/BOOST (a tela recusa).";
    $("grRKeyDel").hidden = !R.configurada;
    $("grRErr").textContent = (R.erros || []).length ? "Últimos avisos da REAL: " + R.erros.map((e) => e.erro + " (" + ago(e.t, now) + ")").join(" · ") : "";
    const open = (R.posicoes || []).map((p) => { const est = p.px_curva && p.price_now ? p.sol_in * p.price_now / p.px_curva : null;
      return "<tr><td>" + tok(p) + '</td><td><span class="up">aberta</span></td><td>' + sol(p.sol_in) + '</td><td class="muted">' + (est ? "≈ " + sol(est) : "–") +
        "</td><td>" + (est ? pc((est / p.sol_in - 1) * 100) + ' <small class="muted">ainda sem vender</small>' : "–") + "</td><td>" + dur(now - p.open_t) + '</td><td class="small">' +
        esc((p.entrou_porque || "").replace(/^Graduando: /, "entrou: ")) + '</td><td><button type="button" class="btn sm" data-grrsell="' + esc(p.id) + '">Vender REAL</button></td></tr>'; });
    const done = (R.trades || []).map((t) => "<tr><td>" + tok(t) + "</td><td>fechada " + ago(t.close_t, now) + "</td><td>" + sol(t.sol_in) + "</td><td>" + sol(t.sol_out) +
      "</td><td>" + sgSol(t.pnl_sol) + " <small>" + pc(t.pnl_pct) + "</small></td><td>" + dur(t.close_t - t.open_t) + '</td><td class="small">' + esc(t.reason || "") +
      "</td><td>" + (t.sig_out ? '<a class="small" href="https://solscan.io/tx/' + encodeURIComponent(t.sig_out) + '" target="_blank" rel="noopener">transação ▸</a>' : "") + "</td></tr>");
    $("grRPos").innerHTML = open.concat(done).join("") || '<tr><td colspan="8" class="muted">nenhuma compra REAL do Graduando ainda</td></tr>';
  }

  // quadro das APIs: o que cada serviço faz e o que está sendo usado agora
  function apis(d) {
    const st = d.status || {}, own = !!st.chave_propria;
    const L = [["RPC da Solana", "ler a curva de cada token (o que mais consulta)", own ? '<span class="up">chave do Graduando: configurada</span>' : '<span class="muted">sem chave própria</span>',
      esc(st.rpc_fonte || (own ? "RPC do Graduando" : "RPC público da Solana"))],
    ["DexScreener", "preço por 15 min depois de graduar", '<span class="muted">grátis, sem chave</span>', "DexScreener"],
    ["PumpPortal", "aviso de token criado", '<span class="muted">grátis, sem chave</span>', "conexão que o servidor já tem (não gasta nada a mais)"]];
    $("grApis").innerHTML = L.map((r) => "<tr><td><b>" + r[0] + "</b></td><td>" + r[1] + "</td><td>" + r[2] + "</td><td>" + r[3] + "</td></tr>").join("");
    $("grKeySt").innerHTML = own ? "Configurada. Para trocar, cole o novo endereço e salve; Remover volta para o RPC público (grátis)." :
      "Sem chave própria: o Graduando lê pelo RPC público da Solana (grátis, mais lento quando está cheio). Nunca usa o RPC do BOOST.";
    $("grKeyDel").hidden = !own;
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
      kpis(d); apis(d); gasto(d.gasto); wallet(d); realBox(d); study(d.estudo || {}); tokens(d.tokens); positions(d);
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
    const tr = t.closest && t.closest("tr[data-grtrade]");
    if (tr && LAST) detail((LAST.trades || [])[+tr.dataset.grtrade]);
    if (t.id === "grMX" || t.id === "grM") $("grM").hidden = true;
    if (t.id === "grRKeySave") {
      const v = ($("grRKey").value || "").trim();
      if (!v) { alert("Cole a chave privada da carteira só do Graduando."); return; }
      const r = await BB.api("/api/pump/graduando/carteira-real", { body: { value: v } });
      $("grRKey").value = "";
      if (r.error) alert(r.error); else { alert("Carteira do Graduando salva: " + r.endereco); load(); }
    }
    if (t.id === "grRKeyDel") {
      if (!confirm("Remover a carteira REAL do Graduando? A REAL do Graduando desliga. O SOL continua na carteira (é sua); só o robô deixa de usá-la.")) return;
      const r = await BB.api("/api/pump/graduando/carteira-real/remover", { body: {} });
      if (r.error) alert(r.error); else load();
    }
    if (t.dataset && t.dataset.grrsell) {
      if (!confirm("Vender agora esta compra REAL do Graduando (dinheiro de verdade)? A fictícia do mesmo token sai junto.")) return;
      t.disabled = true;
      const r = await BB.api("/api/pump/graduando/vender-real", { body: { id: Number(t.dataset.grrsell) } });
      if (r.error) alert(r.error);
      load();
    }
    if (t.id === "grKeySave") {
      const v = ($("grKey").value || "").trim();
      if (!v) { alert("Cole o endereço do RPC (começa com https://)."); return; }
      const r = await BB.api("/api/pump/graduando/chave", { body: { value: v } });
      $("grKey").value = "";
      if (r.error) alert(r.error); else load();
    }
    if (t.id === "grKeyDel") {
      if (!confirm("Remover o RPC do Graduando? Ele volta a ler pelo RPC público da Solana (grátis). O RPC do BOOST continua sem uso aqui.")) return;
      const r = await BB.api("/api/pump/graduando/chave/remover", { body: {} });
      if (r.error) alert(r.error); else load();
    }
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
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape" && $("grM") && !$("grM").hidden) $("grM").hidden = true;
    const tr = e.target && e.target.closest && e.target.closest("tr[data-grtrade]");
    if (tr && (e.key === "Enter" || e.key === " ") && LAST) { e.preventDefault(); detail((LAST.trades || [])[+tr.dataset.grtrade]); }
  });
  window.GRAD = { open: open, load: load };
})();
