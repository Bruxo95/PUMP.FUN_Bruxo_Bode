"""Entradas sombra e sem contar duas vezes (0.31.72)."""
import asyncio
import time

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)




def test_same_token_two_accounts_counts_once(env):
    c, hub = env["c"], env["hub"]
    c.get("/api/pump", headers=tok(UA))
    c.get("/api/pump", headers=tok(UB, "b@x.com"))
    a, b = hub.engines[UA], hub.engines[UB]
    t = {"id": "x1", "mint": "Same".ljust(44, "1"), "origem": "explorar", "auto": True, "pnl_pct": -20.0, "pnl_sol": -0.01,
         "auto_info": {"risk": 5}, "opened_at": "2026-10-27T10:00:00+00:00", "closed_at": "2026-10-27T10:10:00+00:00"}
    a._save_trade(dict(t))
    b._save_trade(dict(t, id="x2", opened_at="2026-10-27T10:03:00+00:00"))
    lt = [x for x in a.learn_trades() if x["mint"] == t["mint"]]
    assert len(lt) == 1 and lt[0]["_mine"] is True
