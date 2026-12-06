"""Entradas do Explorar: só simulado por padrão e todos os filtros são obrigatórios."""
import copy
import time
import unittest

from app.pumpfun import PumpFun
from app.settings import PumpSettings
from app.store import MemStore

A = "AutoA".ljust(40, "1") + "pump"
B = "AutoB".ljust(40, "1") + "pump"
C = "AutoC".ljust(40, "1") + "pump"
CREATOR = "DevA".ljust(40, "1")


def _pf(**settings):
    cfg = PumpSettings()
    # travas da 0.31.0 (idade, carteiras novas, trader bom) têm testes próprios em test_auto_seguranca.py
    settings = {"pump_ar_min_age_min": 0, "pump_ar_fresh_on": False, "pump_ar_smart_on": False, "pump_ar_learn": False, **settings}
    for key, value in settings.items():
        setattr(cfg, key, value)
    pf = PumpFun(cfg, MemStore())
    pf.role = "admin"
    for mint in (A, B, C):
        pf.tokens[mint] = {"price": 1e-6, "symbol": mint[:5], "mcap_sol": 30.0}
    return pf


def _row(mint=A, **changes):
    row = {"mint": mint, "cat": "graduating", "pressure": 60.0, "holders": 100,
           "curve_pct": 80.0, "risk": 6.0, "chg_5m": 15.0, "creator": CREATOR,
           "boost": {"active": False}, "pred": {"verdict": "chance alta", "why": ["pressão boa"]}}
    row.update(changes)
    return row


def _run(pf, row=None, t=None):
    return pf.explore_auto_check({"graduating": [row if row is not None else _row()]}, t=t)


def _reject(**changes):
    pf = _pf(pump_ex_auto_on=True)
    assert _run(pf, _row(**changes)) == []
    assert not pf.positions() and not pf.auto_rows



class AutoExplorarTests(unittest.TestCase):







































    def test_explore_auto_rechecks_history_gate_inside_purchase(self):
        pf = _pf(pump_ex_auto_on=True)
        pf.auto_ready = False
        before = copy.deepcopy(pf.wallet())
        result = pf.manual_buy(A, auto="automático: chance alta", origem="explorar")
        assert "histórico" in result["error"] and pf.wallet() == before
        assert not pf.positions() and not pf.auto_rows


    def test_manual_and_legacy_base_keep_their_own_existing_rules(self):
        pf = _pf(pump_manual_sol=0.2, pump_ar_sol=0.9)
        assert pf.manual_buy(A)["ok"]
        assert pf.manual_buy(B, auto="automático: Boost ON")["ok"]
        for p in pf.positions():
            assert abs(p["sol_in"] - 0.2005) < 1e-9 and p["stop_pct"] == 30
            assert "origem" not in p and "tp1_pct" not in p
        assert not pf.auto_rows
