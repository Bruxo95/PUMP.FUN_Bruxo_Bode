"""Compra automática da Base da pump.fun (0.27.0): roda no servidor, começa desligada."""
import time

from tests.test_api import UA, env, tok  # noqa: F401  (fixture env)
from tests.test_pump import _pump

A = "AutoA".ljust(40, "1") + "pump"
B = "AutoB".ljust(40, "1") + "pump"


def _row(mint, boost=True, verdict="possível", age=3.0, chance=15.0):
    return {"mint": mint, "symbol": mint[:5], "age_min": age, "boost": {"active": boost},
            "pred": {"verdict": verdict, "chance": chance}}


def _pf(tmp_path, **kw):
    kw = {"pump_ar_min_age_min": 0, "pump_ar_fresh_on": False, "pump_ar_smart_on": False, **kw}   # travas 0.31.0
    pf = _pump(tmp_path, paid=False, **kw)
    for m in (A, B):
        pf.tokens[m] = {"price": 1e-6, "symbol": m[:5], "mcap_sol": 40.0}
    return pf








def test_auto_never_buys_real_unless_allowed(tmp_path):
    pf = _pump(tmp_path, paid=True)
    pf.cfg.pump_real_enabled = True
    pf.cfg.pump_real_mirror = False                      # 0.31.37: com o espelho ligado a real copia (test_espelho_real)
    pf.tokens[A] = {"price": 1e-6, "symbol": "AUT", "mcap_sol": 40.0}
    r = pf.manual_buy(A, auto="automático: Boost ON")
    assert r["real"] in (None, "REAL desligada nesta aba (só fictícia)") and not pf._real_buying   # 0.32.61


