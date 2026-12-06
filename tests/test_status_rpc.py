"""0.32.595 (dono, 06/12: "troquei a chave e continua não ok"): desde a 0.32.591 não há mais a conexão WebSocket das carteiras
copiadas; o Solana RPC do Status fica ok quando as leituras on-chain (getMultipleAccounts do BOOST/preços) estão saindo."""
import asyncio
import pathlib

import httpx

from tests.test_api import UA, env, tok  # noqa: F401


def test_leitura_boa_do_rpc_marca_ok_e_erro_fica_registrado(env):
    hub = env["hub"]
    hub.system_keys["rpc_url"] = "https://rpc.exemplo"
    ok = httpx.MockTransport(lambda req: httpx.Response(200, json={"jsonrpc": "2.0", "id": "bm", "result": {"value": [None]}}))
    hub.http = httpx.AsyncClient(transport=ok)
    assert asyncio.run(hub._bm_rpc_multi(["A" * 44], "base64")) == [None]
    st = hub.market.rpc_status
    assert st["rpc_ok_t"] > 0 and st["rpc_err"] is None
    bad = httpx.MockTransport(lambda req: httpx.Response(429, json={"jsonrpc": "2.0", "id": "bm", "error": {"code": 429}}))
    hub.http = httpx.AsyncClient(transport=bad)
    assert asyncio.run(hub._bm_rpc_multi(["A" * 44], "base64")) is None
    assert "429" in st["rpc_err"] and "limite" in st["rpc_err"]
    assert "rpc_ok_t" in hub.admin_status()["monitor"]["rpc"]


def test_tela_usa_a_leitura_e_nao_o_websocket():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert "const rpcLive = (RP) =>" in js and 'row("Solana RPC", (!rpcLive(RP)' in js
    assert "if (!RP.ws) return mascShow" not in js and '"Monitor " + (RP.ws ?' not in js
