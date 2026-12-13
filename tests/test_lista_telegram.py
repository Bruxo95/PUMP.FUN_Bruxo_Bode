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


def test_descobrir_o_chat_pelo_start_mandado_ao_bot(env):
    """0.32.598 (dono, 13/12: "chat not found… como configuro correto"): o botão Descobrir o chat lê as mensagens que o bot
    recebeu (getUpdates) e grava o chat mais recente como ID; sem mensagem, explica que falta o /start."""
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    pf = hub.engines[UA]
    assert "token do bot" in c.post("/api/pump/telegram/descobrir", headers=A).json()["error"]
    pf.keys.set("telegram_bot_token", _BOT)
    vazio = httpx.MockTransport(lambda req: httpx.Response(200, json={"ok": True, "result": []}))
    hub.http = httpx.AsyncClient(transport=vazio)
    assert "/start" in c.post("/api/pump/telegram/descobrir", headers=A).json()["error"]
    seen = []

    def handler(req):
        seen.append(str(req.url))
        return httpx.Response(200, json={"ok": True, "result": [
            {"update_id": 1, "message": {"chat": {"id": 5551234, "type": "private", "first_name": "Bruno"}, "text": "/start"}},
            {"update_id": 2, "channel_post": {"chat": {"id": -1009876543210, "type": "channel", "title": "Meu canal"}, "text": "oi"}}]})
    hub.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    r = c.post("/api/pump/telegram/descobrir", headers=A).json()
    assert r["ok"] and r["chat"] == {"id": "-1009876543210", "tipo": "canal", "nome": "Meu canal"} and r["outros"][0]["tipo"] == "seu chat"
    assert pf.keys.get("telegram_chat_id") == "-1009876543210" and "/getUpdates" in seen[0]
    assert _BOT not in json.dumps(r)                                     # o token nunca volta na resposta
    assert c.post("/api/pump/telegram/descobrir", headers=tok(UB, "b@x.com")).status_code == 403


def test_aviso_completo_de_compra_e_venda_no_telegram(env):
    """0.32.599 (dono, 13/12): compra e venda vão como um aviso só, com token, carteira, valores, DEV e links
    (pump.fun, DexScreener, Solscan); a linha simples não vai junto. Sem "Mandar tudo", venda normal da fictícia não vai."""
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    pf = hub.engines[UA]
    pf.keys.set("telegram_bot_token", _BOT)
    pf.keys.set("telegram_chat_id", "987654321")
    pf.cfg.pump_tg_on, pf.cfg.pump_tg_all = True, True
    sent = []
    hub.http = httpx.AsyncClient(transport=httpx.MockTransport(lambda req: (sent.append(json.loads(req.content)), httpx.Response(200, json={"ok": True}))[1]))
    M = "Tgcd".ljust(40, "1") + "pump"
    now = time.time()
    b = hub.bm.on_migration({"mint": M, "pool": "pump-amm", "symbol": "TGC"}, now - 60)
    b.update({"creator": "Dev".ljust(44, "2"), "dev_n": 3, "buys_m5": 50, "sells_m5": 20})
    hub.market.tokens[M] = {"price": 1e-6, "symbol": "TGC", "name": "Token Teste", "mcap_sol": 80.0, "last_t": now}

    async def go():
        r = pf.manual_buy(M, target="sim")
        r = await r if asyncio.iscoroutine(r) else r
        await asyncio.sleep(0.05)
        p = next(x for x in pf.positions() if x["mint"] == M)
        msg = pf._sell(p, 1.0, 1.3e-6, "por você (venda manual)", time.time())
        pf._emit(msg)
        await asyncio.sleep(0.05)
    asyncio.run(go())
    txts = [s["text"] for s in sent]
    assert len(txts) == 2, txts                                           # uma compra + uma venda, sem a linha simples repetida
    compra, venda = txts
    assert compra.startswith("🚀 <b>PUMP.FUN · Solana</b>") and venda.startswith("🚀 <b>PUMP.FUN · Solana</b>")   # 0.32.600
    assert "COMPRA" in compra and "🧪 FICTÍCIA" in compra and "<b>TGC</b> — Token Teste" in compra and "manual (você)" in compra
    assert f"https://pump.fun/coin/{M}" in compra and f"dexscreener.com/solana/{M}" in compra and "solscan.io/account/Dev" in compra
    assert "3 token(s) em 24 h" in compra and "50 compras × 20 vendas" in compra
    assert "VENDA" in venda and "Resultado:" in venda and "Motivo: por você (venda manual)" in venda and "Tempo no token" in venda
    assert all(s.get("parse_mode") == "HTML" for s in sent) and _BOT not in json.dumps(sent)
    # sem "Mandar tudo": venda normal da fictícia não vai; stop de perda vai
    assert not hub.tg_card_wanted(pf, "close", {"real": False}, {"why": "fim do BOOST"}) or pf.cfg.pump_tg_all
    pf.cfg.pump_tg_all = False
    assert not hub.tg_card_wanted(pf, "close", {"real": False}, {"why": "fim do BOOST"})
    assert hub.tg_card_wanted(pf, "close", {"real": False}, {"why": "stop de perda −25%"})
    assert hub.tg_card_wanted(pf, "close", {"real": True}, {"why": "fim do BOOST"})
    assert hub.tg_card_wanted(pf, "buy", {"real": False}, {"auto": "BOOST da migração"}) and not hub.tg_card_wanted(pf, "buy", {}, {"auto": None})
