"""0.32.538 (pedido do dono, 29/11): foto do servidor na compra REAL e as etapas indo para a janela FICTÍCIA × REAL."""
import pathlib

from app import srvstat


def test_foto_do_servidor_nunca_quebra():
    s = srvstat.snapshot()
    assert s["cpus"] >= 1
    assert all(isinstance(v, (int, float)) for v in s.values())


def test_etapas_vao_para_a_tela_do_boost():
    hub = pathlib.Path("app/hub.py").read_text(encoding="utf-8")
    assert '"lat", "buy_tries")}' in hub
    pf = pathlib.Path("app/pumpfun.py").read_text(encoding="utf-8")
    assert "srv=srvstat.snapshot()" in pf and 'lat["enviar_ms"], lat["rede_ms"]' in pf
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert "function fxSteps(" in js and "fxSteps(x, b - a)" in js
