/* Escolha do visual (pedido do dono em 2026-11-29): "classico" é o escuro de sempre, com todos os menus; "a" é o claro
   (Lavanda), só com BOOST, Histórico, Carteiras e Administração. A escolha fica neste navegador e não muda nenhuma
   configuração da conta: o que estava ligado continua ligado. Carrega no <head> para a tela não piscar escura. */
(function () {
  "use strict";
  const root = document.documentElement;
  let L = "classico";
  try { if (localStorage.getItem("pf_layout") === "a") L = "a"; } catch (e) { /* sem armazenamento: fica o clássico */ }

  document.addEventListener("click", (e) => {
    const b = e.target.closest && e.target.closest("[data-layout-set]");
    if (!b) return;
    e.preventDefault();
    if (b.dataset.layoutSet === L) { const m = document.getElementById("menu"); if (m) m.hidden = true; return; }   // já é o tema em uso
    try { localStorage.setItem("pf_layout", b.dataset.layoutSet); } catch (er) { return; }
    location.hash = b.dataset.layoutSet === "a" ? "#boost" : "#visao";
    location.reload();
  });
  // marca no menu da conta o tema em uso (este arquivo carrega no <head>: espera a página existir)
  document.addEventListener("DOMContentLoaded", () => {
    document.querySelectorAll(".temas [data-layout-set]").forEach((b) => b.setAttribute("aria-checked", String(b.dataset.layoutSet === L)));
  });
  if (L !== "a") return;

  root.dataset.layout = "a";
  const css = document.getElementById("appcss");
  if (css) css.href = css.getAttribute("href").replace("/static/app.css", "/tema/claro.css");
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.content = "#ffffff";

  // as partes de cada tela: no computador viram submenu à esquerda; no celular, a lista que sobe ao tocar no menu atual
  const PARTES = { boost: "#bmTabs [data-bmt]", historico: "#hTabs button", carteiras: "#walTabs [data-wm]", admin: "#admTabs [data-admt]" };
  const NOMES = { boost: "BOOST", historico: "Histórico", carteiras: "Carteiras", admin: "Administração" };
  const $ = (id) => document.getElementById(id);
  const atual = () => { const s = document.querySelector(".view:not([hidden])"); return s ? s.dataset.view : ""; };
  const botoes = (v) => (PARTES[v] ? [...document.querySelectorAll(PARTES[v])].filter((b) => getComputedStyle(b).display !== "none") : []);
  const texto = (b) => b.textContent.replace(/\s+/g, " ").replace(/NOVO/g, "").trim();
  function itens(v) {
    return botoes(v).map((b, i) => {
      const x = document.createElement("button");
      x.type = "button"; x.dataset.apart = v + ":" + i; x.textContent = texto(b) === "?" ? "Como funciona" : texto(b);
      if (b.classList.contains("on")) x.className = "on";
      return x.outerHTML;
    }).join("");
  }
  function sync() {
    const v = atual();
    [["boost", "navBoost"], ["admin", "navAdmin"]].forEach(([view, id]) => {
      const tab = document.querySelector('#tabbar a.so-a[data-tv="' + view + '"]'), link = $(id);
      if (tab && link) tab.hidden = link.hidden;
    });
    document.querySelectorAll("#nav .a-sub").forEach((d) => { d.hidden = d.dataset.av !== v; });
    if (!PARTES[v] || v === "boost") return;              // o BOOST já tem o submenu dele no menu
    const link = document.querySelector('#nav a[data-v="' + v + '"]');
    if (!link) return;
    let sub = document.querySelector('#nav .a-sub[data-av="' + v + '"]');
    if (!sub) { sub = document.createElement("div"); sub.className = "navsub a-sub"; sub.dataset.av = v; link.after(sub); }
    const html = itens(v);
    if (sub.dataset.h !== html) { sub.dataset.h = html; sub.innerHTML = html; }
  }
  function fechar() { const s = $("aSheet"), f = $("aScrim"); if (s) s.hidden = true; if (f) f.hidden = true; }
  function abrir(v) {
    const s = $("aSheet"); if (!s || !botoes(v).length) return;
    $("aSheetT").textContent = NOMES[v] || "";
    $("aSheetL").innerHTML = itens(v);
    // a lista fica logo acima da barra de baixo, que continua tocável: dá para pular de menu com um toque
    const barra = ($("tabbar") ? $("tabbar").offsetHeight : 0) + "px";
    s.dataset.v = v; s.style.bottom = barra; $("aScrim").style.bottom = barra;
    s.hidden = false; $("aScrim").hidden = false;
  }
  let pend = false, abrirDepois = "";
  const depois = () => { if (pend) return; pend = true; setTimeout(() => { pend = false; sync(); }, 0); };
  document.addEventListener("pf:render", depois);
  document.addEventListener("click", (e) => {
    const t = e.target.closest && e.target.closest("[data-apart]");
    if (t) { const [v, i] = t.dataset.apart.split(":"); const b = botoes(v)[+i]; fechar(); if (b) b.click(); depois(); return; }
    if (e.target.id === "aScrim" || (e.target.closest && e.target.closest("#aSheetX"))) { fechar(); return; }
    const tab = e.target.closest && e.target.closest("#tabbar a.so-a");
    if (tab) {
      // um toque só (pedido do dono, 30/11: "tenho que clicar 2 vezes no mobile para abrir o menu"): o toque troca de tela e já
      // mostra as partes dela; tocar de novo no mesmo menu fecha
      const v = tab.dataset.tv, aberta = $("aSheet") && !$("aSheet").hidden && $("aSheet").dataset.v === v;
      if (v === atual()) { e.preventDefault(); if (aberta) fechar(); else abrir(v); }
      else abrirDepois = v;                       // abre quando a tela nova aparecer (hashchange)
    }
    depois();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") fechar(); });
  window.addEventListener("hashchange", () => {
    fechar(); depois();
    const v = abrirDepois; abrirDepois = "";
    if (v) setTimeout(() => { if (atual() === v) abrir(v); }, 80);     // espera o painel desenhar a tela e as partes dela
  });
})();
