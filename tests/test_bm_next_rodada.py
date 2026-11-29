"""0.32.552 (dono, 29/11: "Próximos trades do BOOST não está mostrando o ganho; clicar no nome da moeda mostra o FICTÍCIA × REAL"):
com a contagem única a rodada sai da carteira dona da contagem (não da que você está vendo) e o nome abre a janela da moeda."""
import pathlib


def test_rodada_da_carteira_dona_e_nome_clicavel():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    i = js.index("  function renderBmNext() {"); r = js[i:js.index("\n  }\n", i)]
    assert 'const dono = key === "real";' in r and "const all = bmNextTrades(dono);" in r
    assert "cur = vis(cur);" in r and "bmNextOld(vis(rest))" in r
    assert 'data-fxmint="' in js and 'closest("[data-fxmint]")' in js


def test_cartao_inteiro_e_resultado_real_na_simulacao():
    """0.32.556 (dono, 29/11: "clicar no bloco todo"; "o seu lucro REAL seria X em vez de Y")."""
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert '" bmnx-go" : "") + \'"\' + go' in js
    assert "seu resultado REAL seria" in js


def test_porcentagem_no_cartao():
    """0.32.557 (dono, 29/11: "mostra também a porcentagem de quanto ganhou")."""
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert '" SOL" + bmNxPct(t) + "</strong>"' in js and "function bmNxPct(t)" in js


def test_botao_mudar_a_taxa_na_simulacao():
    """0.32.559 (dono, 29/11: "um botão do lado para ir à tela e ao local de trocar isso")."""
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert 'data-fxtaxa="1"' in js and 'cmpReveal("carteiras", "pump_priority_sol")' in js
