"""Aprender com os erros sozinho (0.31.12): faixa das compras automáticas que perde é bloqueada; só aperta."""
import time

from tests.test_api import UA, env, tok  # noqa: F401  (fixture env)
from tests.test_auto_explorar import _pf, _row


def _closed(pf, n, pressure, pnl, hold=4):
    for i in range(n):
        pf._save_trade({"wallet": "manual", "origem": "explorar", "auto": True, "mint": f"P{pressure}-{i}", "sol_in": 0.0505,
                        "pnl_sol": pnl, "pnl_pct": pnl / 0.0505 * 100, "hold_s": hold, "real": False,
                        "auto_info": {"pressure": pressure, "holders": 150, "curve_pct": 85, "chg_5m": 20, "risk": 3, "boost": {"active": False}}})




def test_needs_minimum_base_and_warns_when_it_learns():
    pf = _pf(pump_ex_auto_on=True, pump_ar_learn=True)
    _closed(pf, 5, 65, -0.02)
    assert pf.learned("explorar", time.time())["bloqueios"] == []                       # 5 < 6: ainda aprendendo
    _closed(pf, 1, 65, -0.02)
    st = pf.learned("explorar", time.time() + 61)
    assert st["bloqueios"] and any("Aprendi com os erros" in e["msg"] for e in pf.events)


