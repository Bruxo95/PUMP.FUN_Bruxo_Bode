// Confere TODAS as telas do painel no PC (1440 px) e no celular (390 px) antes do deploy.
// Pedido do dono em 2026-11-29: "testar web e mobile sempre, para não fazer deploy com algo sem funcionar"
// (na 0.32.534 um </div> a mais desmontou a tela do BOOST e só o pedaço novo tinha sido conferido).
//
// Uso:  node scripts/conferir_telas.mjs            → confere web/app.html, hood.html, bnb.html, sala.html
//       node scripts/conferir_telas.mjs --prints   → também salva um print de cada tela (fora do htdocs)
//
// Para cada <section class="view"> abre a tela sozinha, com o CSS real, sem dados nem scripts, e confere:
//   1) a página não rola para o lado (scrollWidth − largura = 0);
//   2) nenhum quadro (.card) sai da largura da tela;
//   3) o HTML da tela fecha todo <div> que abre.
// Sai com código 1 se algo falhar. Playwright e Brave do kit de vídeos (não instala nada).
import fs from "fs";
import os from "os";
import path from "path";
import { pathToFileURL, fileURLToPath } from "url";

const KIT = "C:/xampp/htdocs/insideout.iahip.org/docs/videos/node_modules/playwright/index.mjs";
const BRAVE = "C:/Program Files/BraveSoftware/Brave-Browser/Application/brave.exe";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRINTS = process.argv.includes("--prints");
const OUT = path.join(os.homedir(), "Documentos_backups_servidor", "pump", "telas");

if (!fs.existsSync(KIT)) { console.log("Playwright do kit não encontrado em " + KIT); process.exit(2); }
const { chromium } = await import(pathToFileURL(KIT).href);

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), "telas-"));
for (const f of fs.readdirSync(path.join(ROOT, "web"))) if (f.endsWith(".css")) fs.copyFileSync(path.join(ROOT, "web", f), path.join(TMP, f));

function sections(html) {
  const out = [], re = /<section class="view" data-view="([^"]+)"/g;
  let m;
  while ((m = re.exec(html))) {
    let d = 0, end = null;
    const tag = /<section[\s>]|<\/section>/g; tag.lastIndex = m.index;
    let t;
    while ((t = tag.exec(html))) { d += t[0].startsWith("<section") ? 1 : -1; if (d === 0) { end = tag.lastIndex; break; } }
    if (end) out.push([m[1], html.slice(m.index, end)]);
  }
  return out;
}
function balanced(sec) {
  const s = sec.replace(/<!--[\s\S]*?-->/g, "");
  let d = 0;
  for (const t of s.match(/<div[\s>]|<\/div>/g) || []) { d += t.startsWith("<div") ? 1 : -1; if (d < 0) return false; }
  return d === 0;
}

const ctx = await chromium.launchPersistentContext(fs.mkdtempSync(path.join(TMP, "prof-")), { executablePath: BRAVE, headless: true });
const falhas = [];
let n = 0;
for (const pagina of ["app.html", "hood.html", "bnb.html", "sala.html"]) {
  const fp = path.join(ROOT, "web", pagina); if (!fs.existsSync(fp)) continue;
  const html = fs.readFileSync(fp, "utf8");
  const head = (html.match(/<head>[\s\S]*?<\/head>/) || [""])[0].replace(/<script[\s\S]*?<\/script>/g, "").replace(/(href=")\/static\/([^"?]+)(\?[^"]*)?"/g, '$1$2"');
  for (const [view, sec] of sections(html)) {
    if (!balanced(sec)) falhas.push(`${pagina} · ${view}: <div> sem fechar ou fechando antes da hora`);
    const doc = "<!doctype html><html>" + head + '<body><main class="main">' + sec.replace(/ hidden>/, ">") + "</main></body></html>";
    const file = path.join(TMP, `${pagina}-${view}.html`); fs.writeFileSync(file, doc);
    for (const w of [1440, 390]) {
      const p = await ctx.newPage(); await p.setViewportSize({ width: w, height: 900 });
      await p.goto(pathToFileURL(file).href);
      const r = await p.evaluate(() => {
        const lat = document.documentElement.scrollWidth - innerWidth;
        const fora = [...document.querySelectorAll(".card")].filter((c) => c.offsetParent && c.getBoundingClientRect().right > innerWidth + 1).length;
        return { lat, fora };
      });
      if (r.lat > 0) falhas.push(`${pagina} · ${view} · ${w}px: rola ${r.lat}px para o lado`);
      if (r.fora) falhas.push(`${pagina} · ${view} · ${w}px: ${r.fora} quadro(s) saem da tela`);
      if (PRINTS) { fs.mkdirSync(OUT, { recursive: true }); await p.screenshot({ path: path.join(OUT, `${pagina}-${view}-${w}.png`), fullPage: true }); }
      await p.close(); n++;
    }
  }
}
await ctx.close();
console.log(`${n} telas conferidas (PC 1440 px e celular 390 px)` + (PRINTS ? ` · prints em ${OUT}` : ""));
if (falhas.length) { console.log("FALHOU:\n- " + falhas.join("\n- ")); process.exit(1); }
console.log("OK: todas as telas sem rolagem lateral, sem quadro fora da tela e com o HTML fechando certo.");
