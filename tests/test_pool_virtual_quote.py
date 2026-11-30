"""0.32.576 (dono, 30/11 20:38: "preço fora 25%"): o preço do pool da PumpSwap = (saldo de SOL + virtual_quote_reserves da conta
do pool) ÷ saldo de token (docs da pump.fun). O BOOST lia só os saldos. Sem internet."""
import asyncio
import base64

import app.boostmig as bmod
from app.boostmig import POOL_VQ_OFF, BoostMig, pool_virtual_quote
from tests.test_boostmig import Svc, pronto

M = "Vq11".ljust(40, "1") + "pump"


def _pool(vq: int) -> dict:
    raw = bytearray(POOL_VQ_OFF + 16 + 8 + 1 + 1 + 16)
    raw[POOL_VQ_OFF:POOL_VQ_OFF + 16] = vq.to_bytes(16, "little", signed=True)
    return {"data": [base64.b64encode(bytes(raw)).decode()]}


def test_le_o_virtual_quote_com_sinal():
    assert pool_virtual_quote(_pool(20_000_000_000)) == 20_000_000_000
    assert pool_virtual_quote(_pool(-30_000_000)) == -30_000_000
    assert pool_virtual_quote({"data": [base64.b64encode(b"\0" * 200).decode()]}) == 0     # conta antiga, mais curta
    assert pool_virtual_quote(None) == 0


def test_preco_do_pool_soma_o_virtual_quote():
    now = 1_000_000.0
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 20, now)
    b["vaults"] = {"base": "B", "quote": "Q", "pool": "P", "bd": 6, "qd": 9}
    b["samples"] = []

    async def rpc(keys, enc):
        assert keys == ["B", "Q", "P"]
        return [200_000_000_000_000, 80_000_000_000, _pool(20_000_000_000)]   # 200 M tokens, 80 SOL + 20 SOL virtuais
    bm._rpc = rpc
    old = bmod.vault_amount
    bmod.vault_amount = lambda v: v if isinstance(v, int) else None
    try:
        asyncio.run(bm._pool_prices(now))
    finally:
        bmod.vault_amount = old
    assert abs(b["samples"][-1][1] - 100 / 200e6) < 1e-15 and b["pool_vq"] == 20_000_000_000      # 100 SOL ÷ 200 M, não 80
