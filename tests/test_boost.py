"""Boost pago na DexScreener (0.24.0): ON/OFF na Base da pump.fun. Nenhum teste usa internet."""
import asyncio
import time

import httpx

from tests.test_api import UA, env, tok  # noqa: F401  (fixture env)

MINT = "Boost".ljust(40, "1") + "pump"


def _orders(now):
    ms = now * 1000
    return {"orders": [{"type": "tokenProfile", "status": "approved", "paymentTimestamp": ms - 3600_000},
                       {"type": "tokenAd", "status": "cancelled", "paymentTimestamp": ms - 3600_000}],
            "boosts": [{"amount": 10, "paymentTimestamp": ms - 7200_000}, {"amount": 50, "paymentTimestamp": ms - 3 * 86400_000}]}


def test_parse_orders_marks_recent_boost_and_paid_items():
    from app.pumpfun import PumpFun
    now = time.time()
    b = PumpFun.parse_orders(_orders(now), now)
    assert b["active"] and b["amount_24h"] == 10 and b["boosts_total"] == 2 and b["paid"] == ["tokenProfile"]
    old = PumpFun.parse_orders({"orders": [], "boosts": [{"amount": 10, "paymentTimestamp": (now - 2 * 86400) * 1000}]}, now)
    assert not old["active"] and old["amount_24h"] == 0
    assert PumpFun.parse_orders(None, now)["active"] is False


