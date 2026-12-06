"""Maiores traders (0.31.2): sinais quando os maiores traders entram no mesmo token, acompanhamento de 60 min,
estudo, sugestões, compra automática (simulada) e saída junto com o trader."""
import time

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)
from tests.test_auto_explorar import _pf

T1, T2, T3 = ("Top1".ljust(44, "1"), "Top2".ljust(44, "1"), "Top3".ljust(44, "1"))
MINT = "Elite".ljust(40, "1") + "pump"
CFG = {"min_wallets": 2, "window_min": 10, "big_sol": 5.0}


def _elite():
    from app.elite import Elite
    from app.pumpfun import PumpMarket
    el = Elite(PumpMarket())
    lb = [{"wallet": w, "name": n, "realized_usd": u, "base_flags": []} for w, n, u in ((T1, "Solstice", 287000), (T2, "Moon", 200000), (T3, "J777", 198000))]
    lb.append({"wallet": "Bot".ljust(44, "1"), "realized_usd": 999999, "base_flags": ["robô"]})
    assert el.refresh_names([lb], 15) == [T1, T2, T3]                     # robô fica fora
    return el


def _ev(kind, mint=MINT, sol=1.0, tok=1e6):
    return {"txType": kind, "mint": mint, "solAmount": sol, "tokenAmount": tok}














def test_wallet_age_reads_the_oldest_transaction(tmp_path):
    import asyncio
    import json
    import httpx
    from tests.test_pump import _pump
    pf = _pump(tmp_path, paid=False)
    now = time.time()
    calls = []

    def handler(req):
        p = json.loads(req.content)["params"]
        calls.append(p[1].get("before"))
        if p[1].get("before") is None:
            return httpx.Response(200, json={"result": [{"signature": f"s{i}", "blockTime": now - i} for i in range(1000)]})
        return httpx.Response(200, json={"result": [{"signature": "velha", "blockTime": now - 30 * 86400}]})
    pf.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    a = asyncio.run(pf.wallet_age(T1))
    assert a["age_days"] == 30.0 and a["more"] is False and calls == [None, "s999"]

    def busy(req):
        p = json.loads(req.content)["params"]
        return httpx.Response(200, json={"result": [{"signature": f"x{i}", "blockTime": now - 86400} for i in range(1000)]})
    pf.http = httpx.AsyncClient(transport=httpx.MockTransport(busy))
    b = asyncio.run(pf.wallet_age(T1, pages=2))
    assert b["more"] is True and b["age_days"] == 1.0                      # muito ativa: "pelo menos 1 dia"




