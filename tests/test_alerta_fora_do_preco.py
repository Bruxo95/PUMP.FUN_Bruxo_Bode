"""0.32.572 (pedido do dono, 30/11 12:45: "só altera esses alertas… erro por fora de preço"): compra REAL recusada por preço não
aparece como "Deu erro" — vira "Fora do preço" (amarelo) com um texto simples, e o servidor avisa que vai tentar de novo."""
import json
import pathlib
import shutil
import subprocess

import pytest

JS = pathlib.Path("web/app.js").read_text(encoding="utf-8")


def test_painel_trata_fora_do_preco_como_aviso():
    assert "function foraPreco(m)" in JS and 'if (foraPreco(m)) return "alert";' in JS
    assert 'if (foraPreco(m)) return ["pensativo", "m-pensa", "Fora do preço" + real];' in JS
    src = pathlib.Path("app/pumpfun.py").read_text(encoding="utf-8")
    assert "fora do preço: {why_} — vai tentar de novo quando o preço voltar ao limite" in src


@pytest.mark.skipif(not shutil.which("node"), reason="sem node")
def test_texto_simples_do_fora_do_preco():
    a, b = JS.index("function foraPreco"), JS.index("function classify")
    msgs = ["[PUMP REAL] compra PEPO NÃO feita: jupiter: preço acima do limite da decisão do BOOST (cotação 17% além do limite) → "
            "PumpPortal pump-amm: na PumpSwap: o pool recusou (provável preço andando além do slippage) (0x1774)",
            "[PUMP REAL] compra PEPO fora do preço: preço acima do limite da decisão do BOOST (cotação 9% além do limite) — vai tentar "
            "de novo quando o preço voltar ao limite",
            "[PUMP REAL] compra X NÃO feita: saldo insuficiente"]
    code = JS[a:b] + "console.log(JSON.stringify(" + json.dumps(msgs) + ".map(m => [foraPreco(m), foraPreco(m) ? foraPrecoTxt(m) : ''])));"
    out = json.loads(subprocess.run(["node", "-e", code], capture_output=True, text=True, check=True).stdout)
    assert out[0][0] and "17% acima do limite da decisão do BOOST" in out[0][1]
    assert out[1][0] and "Vai tentar de novo" in out[1][1]
    assert out[2][0] is False                                         # outro erro continua sendo erro
