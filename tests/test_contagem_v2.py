"""0.32.106: contagem barata de detentores roda ao lado e só compara; a curva não conta como detentor. Sem internet."""
import asyncio
import base64

import httpx

from app.hub import PumpHub

M = "Hold".ljust(40, "1") + "pump"
URL = "https://rpc.teste/?api-key=SEGREDO"


def _acc(owner: int, amount: int = 5):
    raw = bytes([owner]) * 32 + amount.to_bytes(8, "little")
    return {"pubkey": "x", "account": {"data": [base64.b64encode(raw).decode(), "base64"]}}


def _hub(handler):
    h = PumpHub.__new__(PumpHub)
    h.system_keys = {"rpc_url": URL}
    h.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    return h






