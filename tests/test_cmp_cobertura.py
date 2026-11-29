"""0.32.550 (dono, 29/11: "confirma que tudo do BOOST e das Carteiras é monitorado se o Bruxo trocar"): as regras da REAL do
BOOST entram na comparação geral (aviso do topo e laranja nas telas) e a aba REAL tem todas as regras que o servidor guarda."""
import json
import pathlib

from app.settings import BM_REAL_RULES


def test_aba_real_do_boost_tem_todas_as_regras_do_servidor():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    i = js.index("const BMR = ["); tela = set(json.loads(js[i + 12:js.index("]", i) + 1]))
    assert set(BM_REAL_RULES) - tela == set()


def test_comparar_monta_as_regras_da_real_antes_de_ler():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    i = js.index("  function cfgItems() {"); corpo = js[i:js.index("\n  }\n", i)]
    assert 'if (typeof bmRealInit === "function") bmRealInit();' in corpo
