"""0.32.238 (dono: "só o Top traders ligado e ainda consome muito Helius e Solana Tracker")."""
import asyncio
import time

import httpx

from app.pumpfun import SOL_HTTP
from tests.test_api import UA, env, tok  # noqa: F401  (fixture env)


def test_dados_de_carteira_vao_no_rpc_publico(tmp_path):
    from tests.test_pump import _pump
    pf = _pump(tmp_path)
    pf.cfg.pump_rpc_http = "https://mainnet.helius-rpc.com/?api-key=" + "h" * 30
    pf.sol_usd = 150.0
    urls = []

    def handler(req):
        urls.append(str(req.url))
        return httpx.Response(200, json={"result": {"value": 1_000_000_000} if b"getBalance" in req.content else {"value": []}})
    pf.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    assert asyncio.run(pf.wallet_value("W" * 44))["sol"] == 1.0
    assert urls and all(u.rstrip("/") == SOL_HTTP for u in urls)




