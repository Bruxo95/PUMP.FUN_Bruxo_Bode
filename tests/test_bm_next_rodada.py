"""0.32.552 (dono, 29/11: "Próximos trades do BOOST não está mostrando o ganho; clicar no nome da moeda mostra o FICTÍCIA × REAL"):
com a contagem única a rodada sai da carteira dona da contagem (não da que você está vendo) e o nome abre a janela da moeda."""
import pathlib


def test_rodada_da_carteira_dona_e_nome_clicavel():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    i = js.index("  function renderBmNext() {"); r = js[i:js.index("\n  }\n", i)]
    assert 'const dono = key === "real";' in r and "const all = bmNextTrades(dono);" in r
    assert "cur = vis(cur);" in r and "bmNextOld(vis(rest))" in r
    assert 'data-fxmint="' in js and 'closest("[data-fxmint]")' in js
