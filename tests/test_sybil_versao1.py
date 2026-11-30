"""0.32.574 (dono, 30/11 13:24: log "Alchemy getTransaction: Transaction version (1) is not supported"): a Solana tem transações
versão 1 (SIMD-0385); os pedidos saem com maxSupportedTransactionVersion 1 e, se o RPC pedir uma versão maior, tentam de novo.
Também: análise cancelada não deixa "Task exception was never retrieved" no log. Sem internet."""
import asyncio
import json
import pathlib

import httpx

from app import sybil


def test_pedidos_com_versao_1():
    for f in ("app/sybil.py", "app/monitor.py"):
        assert '"maxSupportedTransactionVersion": 0' not in pathlib.Path(f).read_text(encoding="utf-8")


def test_rpc_tenta_de_novo_com_a_versao_pedida():
    pedidos = []

    def handler(req):
        body = json.loads(req.content)
        pedidos.append(body["params"][1]["maxSupportedTransactionVersion"])
        if body["params"][1]["maxSupportedTransactionVersion"] < 2:
            return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "error": {"code": -32015, "message":
                "Transaction version (2) is not supported by the requesting client. Please try the request again with the following configuration parameter: maxSupportedTransactionVersion 2"}})
        return httpx.Response(200, json={"jsonrpc": "2.0", "id": 1, "result": {"ok": True}})

    async def go():
        async with httpx.AsyncClient(transport=httpx.MockTransport(handler)) as http:
            async def no_sleep(_s):
                return None
            rpc = sybil.Rpc(http, "https://x", sleep=no_sleep)
            return await rpc.call("getTransaction", ["sig", {"encoding": "json", "maxSupportedTransactionVersion": 1}])
    assert asyncio.run(go()) == {"ok": True} and pedidos == [1, 2]


def test_analise_cancelada_nao_deixa_erro_sem_dono():
    vistos = []

    async def go():
        loop = asyncio.get_running_loop()
        loop.set_exception_handler(lambda lp, ctx: vistos.append(ctx.get("message")))

        async def falha():
            await asyncio.sleep(0.01)
            raise sybil.RpcError("x")
        t = asyncio.ensure_future(sybil._until([falha(), falha()], float("inf"), lambda: 0.0))
        await asyncio.sleep(0)
        t.cancel()
        try:
            await t
        except asyncio.CancelledError:
            pass
        await asyncio.sleep(0.05)
        import gc
        gc.collect()
        await asyncio.sleep(0)
    asyncio.run(go())
    assert not [v for v in vistos if v and "never retrieved" in v]
