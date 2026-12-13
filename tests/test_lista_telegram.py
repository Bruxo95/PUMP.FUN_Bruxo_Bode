"""Lista negra compartilhada e avisos no Telegram (0.20.0). Nenhum teste usa internet."""
import asyncio
import json
import time

import httpx

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)
from tests.test_pump import _W, _ev, _pump

_DEV = "DevRugger111111111111111111111111111111"
_BOT = "123456789:" + "A" * 35


def test_blacklist_blocks_creator_only_when_on(tmp_path):
    pf = _pump(tmp_path, paid=False)
    pf.add_manual(_W)
    m = "Black".ljust(40, "1") + "pump"
    t = time.time()
    pf.on_message(_ev("create", _DEV, m, 0, 0, 30, 3e7, symbol="BLK"), t - 5)
    pf.blacklist_add(_DEV, "dev", "teste")
    assert pf.market.bl_new == [_DEV]
    pf.on_message(_ev("buy", _W, m, 1.0, 1e6, 30, 3e7), t)                  # opção OFF: copia normalmente
    assert len(pf.positions()) == 1
    pf2 = _pump(tmp_path, paid=False, pump_blacklist_on=True)
    pf2.market = pf.market                                                  # a lista é compartilhada
    pf2.add_manual(_W)
    pf2.on_message(_ev("buy", _W, m, 1.0, 1e6, 30, 3e7), t + 1)
    assert not pf2.positions() and any("lista negra" in str(e.get("reason")) for e in pf2.feed)


def test_dev_sale_with_loss_feeds_the_blacklist(tmp_path):
    pf = _pump(tmp_path, paid=False, pump_exit_dev_sell=True)
    pf.add_manual(_W)
    m = "DevLoss".ljust(40, "1") + "pump"
    t = time.time()
    pf.on_message(_ev("create", _DEV, m, 0, 0, 30, 3e7, symbol="DL"), t - 5)
    pf.on_message(_ev("buy", _W, m, 1.0, 1e6, 30, 3e7), t)
    pf.on_message(_ev("sell", _DEV, m, 0.1, 1e5, 30, 3e7), t + 1)           # mesmo preço: fecha no prejuízo das taxas
    tr = pf.trades()[0]
    assert tr["reason"].startswith("dev vendeu") and tr["pnl_sol"] < 0
    assert pf.market.blacklist[_DEV]["tipo"] == "dev"




def test_telegram_keys_are_validated_and_messages_filtered(env):
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    assert c.post("/api/secrets", json={"name": "telegram_chat_id", "value": "abc"}, headers=A).json()["error"]
    assert c.post("/api/secrets", json={"name": "telegram_bot_token", "value": "curto"}, headers=A).json()["error"]
    assert c.post("/api/secrets", json={"name": "telegram_chat_id", "value": "987654321"}, headers=A).json()["ok"]
    assert c.post("/api/secrets", json={"name": "telegram_bot_token", "value": _BOT}, headers=A).json()["ok"]
    keys = c.get("/api/secrets", headers=A).json()["keys"]
    assert keys["telegram_bot_token"]["configured"] and _BOT not in json.dumps(keys)
    pf = hub.engines[UA]
    assert not hub.tg_wanted(pf, "Radar: HOT callout em X")                 # opção OFF
    pf.cfg.pump_tg_on = True
    assert hub.tg_wanted(pf, "Radar: HOT callout em X") and hub.tg_wanted(pf, "[PUMP SIM] fechou X (stop de perda) → -0.01")
    assert not hub.tg_wanted(pf, "[PUMP SIM] copiou X: compra")
    pf.cfg.pump_tg_all = True
    assert hub.tg_wanted(pf, "[PUMP SIM] copiou X: compra")


def test_telegram_send_uses_the_users_bot_and_chat(env):
    hub = env["hub"]
    env["c"].get("/api/pump", headers=tok(UA))
    pf = hub.engines[UA]
    seen = []

    def handler(req: httpx.Request):
        seen.append((str(req.url), json.loads(req.content)))
        return httpx.Response(200, json={"ok": True})
    hub.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    ok, err = asyncio.run(hub.tg_send_now(pf, "teste"))
    assert not ok and "Chaves pessoais" in err and seen == []
    pf.keys.set("telegram_bot_token", _BOT)
    pf.keys.set("telegram_chat_id", "987654321")
    ok, err = asyncio.run(hub.tg_send_now(pf, "aviso"))
    assert ok and seen[0][0] == f"https://api.telegram.org/bot{_BOT}/sendMessage"
    assert seen[0][1]["chat_id"] == "987654321" and seen[0][1]["text"] == "aviso"
    r = env["c"].post("/api/pump/telegram/test", headers=tok(UA)).json()
    assert r == {"ok": True} and "teste de aviso" in seen[-1][1]["text"]


def test_telegram_canal_por_nome_e_motivo_da_recusa_em_portugues(env):
    """0.32.597 (dono, 13/12: "não está funcionando… tem canais"): aceita o @nome do canal público e o ID -100…, e o teste
    diz o motivo que o Telegram deu (bot não é admin do canal, chat não encontrado, token errado)."""
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    assert c.post("/api/secrets", json={"name": "telegram_chat_id", "value": "@meu_canal_pump"}, headers=A).json()["ok"]
    assert c.post("/api/secrets", json={"name": "telegram_chat_id", "value": "-1001234567890"}, headers=A).json()["ok"]
    assert c.post("/api/secrets", json={"name": "telegram_chat_id", "value": "@x y"}, headers=A).json()["error"]
    pf = hub.engines[UA]
    pf.keys.set("telegram_bot_token", _BOT)
    pf.keys.set("telegram_chat_id", "-1001234567890")
    casos = [(403, "Forbidden: bot is not a member of the channel chat", "administrador do canal"),
             (400, "Bad Request: chat not found", "começam com -100"),
             (401, "Unauthorized", "token do bot está errado"),
             (403, "Forbidden: bot was blocked by the user", "bloqueou o bot")]
    for code, desc, esperado in casos:
        hub.http = httpx.AsyncClient(transport=httpx.MockTransport(lambda req, c_=code, d_=desc: httpx.Response(c_, json={"ok": False, "description": d_})))
        ok, err = asyncio.run(hub.tg_send_now(pf, "x", force=True))
        assert not ok and esperado in err, err
