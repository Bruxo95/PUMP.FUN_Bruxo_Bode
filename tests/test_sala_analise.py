"""0.32.596 (pedido do dono, 12/12): na Sala da pump.fun, "Tokens em análise agora" (telão, janela de Posições sem posição,
abas ABERTAS e LOG do celular), o log do robô mostrando o que está conferindo em cada token e o descarte com o motivo."""
import pathlib


def test_sala_mostra_analise_e_descartes():
    js = pathlib.Path("web/sala.js").read_text(encoding="utf-8")
    assert "function anaUpdate(itens, first)" in js and "function anaHtml(full)" in js and "function anaStep(a, i)" in js
    assert 'tr("TOKENS EM ANÁLISE AGORA"' in js and 'tr("DESCARTADOS AGORA"' in js and 'tr("EM ANALISE AGORA"' in js
    assert "terminou o BOOST sem entrar" in js and "DEV marcado como scam" in js and "venda travada" in js
    assert "Object.assign(window.SALA, { anaHtml, anaSig:" in js                       # o modo celular usa a mesma lista
    app = pathlib.Path("web/salaapp.js").read_text(encoding="utf-8")
    assert "SA().anaHtml(false)" in app and "SA().anaHtml(true)" in app
    css = pathlib.Path("web/sala.html").read_text(encoding="utf-8")
    assert ".anabox{" in css and ".ana .awhy{" in css
