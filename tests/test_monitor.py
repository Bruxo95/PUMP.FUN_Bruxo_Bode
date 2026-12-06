"""Etapa 6: monitor compartilhado + um motor por usuário. Simula 2 usuários seguindo carteiras diferentes (e a
mesma), sem internet."""
import asyncio
import json
import base64
import os
import time

import httpx
import pytest

from tests.fakes import FakeREST

UA = "11111111-1111-1111-1111-111111111111"
UB = "22222222-2222-2222-2222-222222222222"
WA = "TraderGood1111111111111111111111111111111"
WB = "TraderBeta1111111111111111111111111111111"


def tx(wallet, mint, sol_pre, sol_post, tok_pre, tok_post, sig):
    pre = [{"owner": wallet, "mint": mint, "uiTokenAmount": {"uiAmountString": str(tok_pre)}}] if tok_pre is not None else []
    post = [{"owner": wallet, "mint": mint, "uiTokenAmount": {"uiAmountString": str(tok_post)}}]
    return {"blockTime": 1, "transaction": {"signatures": [sig], "message": {"accountKeys": [{"pubkey": wallet}]}},
            "meta": {"err": None, "fee": 5000, "preBalances": [int(sol_pre * 1e9)], "postBalances": [int(sol_post * 1e9)],
                     "preTokenBalances": pre, "postTokenBalances": post}}


class Net:
    """Rede falsa: conta as chamadas por host/caminho."""
    def __init__(self):
        self.calls = []

    def __call__(self, req):
        self.calls.append((req.url.host, req.url.path))
        if "solanatracker" in req.url.host:
            tr = [{"wallet": f"Top{i}".ljust(44, "1"), "period": {"realized": 9000 - i}, "winRate": 0.7,
                   "counts": {"trades": 5000}} for i in range(4)]
            return httpx.Response(200, json={"traders": tr})
        if req.url.path.endswith("/swap/v1/quote"):
            return httpx.Response(200, json={"outAmount": str(int(175.5 * 1e6))})
        return httpx.Response(404)


@pytest.fixture
def setup(monkeypatch):
    from app.crypto import SecretBox
    from app.hub import PumpHub
    from app.monitor import SharedMonitor
    from app.settings import ServerConfig
    monkeypatch.setenv("SUPABASE_URL", "https://x.supabase.co")
    monkeypatch.setenv("APP_ENCRYPTION_KEY", base64.b64encode(os.urandom(32)).decode())
    cfg = ServerConfig()
    db = FakeREST()
    db.add_user(UA, "a@x.com")
    db.add_user(UB, "b@x.com")
    net = Net()
    http = httpx.AsyncClient(transport=httpx.MockTransport(net))
    hub = PumpHub(cfg, http, db, SecretBox(cfg.encryption_key))
    hub.PROFILE_TTL = 0  # 0.32.229: testes mudam o perfil direto no banco falso

    async def load():
        a, b = await hub.engine(UA), await hub.engine(UB)
        return a, b
    a, b = asyncio.run(load())
    for e in (a, b):
        c = e.cfg
        c.pump_min_mcap_usd = c.pump_min_vol_h1_usd = c.pump_max_top10_pct = c.pump_min_wallet_usd = 0
        c.pump_min_txns_h1 = 0
        c.pump_rank_every_s = 0
        c.pump_only_online = False
    mon = SharedMonitor(hub)

    async def no_fetch(*a, **k):
        return None
    mon.svc._fetch_prices = no_fetch
    mon.svc.holders_check = no_fetch
    return {"hub": hub, "mon": mon, "a": a, "b": b, "net": net}


def _run(coro):
    return asyncio.run(coro)






def _abre(mon, e, m):
    """0.32.591: a Cópia de traders saiu; a posição de teste abre pelo botão Comprar (mesmo motor de stops)."""
    mon.market.tokens.setdefault(m, {}).update(price=1e-6, symbol="T", last_t=time.time())
    r = e.manual_buy(m, target="sim")
    assert not r.get("error") and any(p["mint"] == m for p in e.positions()), r


def test_price_drop_stops_only_who_holds_the_token(setup):
    a, b, mon = setup["a"], setup["b"], setup["mon"]
    a.add_manual(WA)
    b.add_manual(WB)
    ma, mb = "StopA".ljust(40, "1") + "pump", "StopB".ljust(40, "1") + "pump"
    _abre(mon, a, ma)
    _abre(mon, b, mb)
    seen = []

    async def curve(ms, public_first=False):
        seen.append(sorted(ms))
        mon.market.tokens[ma]["price"] = mon.market.tokens[ma]["price"] * 0.4     # A despenca 60%
        return []
    mon.svc._curve_prices = curve
    _run(mon.price_once(False))
    assert seen == [sorted([ma, mb])]                                  # uma consulta para os dois
    assert not a.positions() and "stop de perda" in a.trades()[0]["reason"]
    assert len(b.positions()) == 1 and not b.trades()


def test_trailing_fast_loop_covers_all_users(setup):
    a, b, mon = setup["a"], setup["b"], setup["mon"]
    for e in (a, b):
        e.cfg.pump_extra_slip_pct = 0.0
    b.cfg.pump_trail_fast_s = 0.5
    m = "Trail".ljust(40, "1") + "pump"
    _abre(mon, a, m)
    _abre(mon, b, m)
    px0 = mon.market.tokens[m]["price"]
    mon.market.tokens[m]["price"] = px0 * 1.6
    mon.check_stops([m])                                               # liga o stop móvel nos dois
    assert all(p["trail_peak"] is not None for p in a.positions() + b.positions())

    async def curve(ms, public_first=False):
        assert public_first and ms == [m]
        mon.market.tokens[m]["price"] = px0 * 1.2                      # caiu do pico
        return []
    mon.svc._curve_prices = curve
    dt = _run(mon.trail_once())
    assert dt == 0.5 and not a.positions() and not b.positions()
    assert "stop móvel" in a.trades()[0]["reason"] and "stop móvel" in b.trades()[0]["reason"]




def test_leaderboard_cached_per_settings_and_key_is_personal(setup):
    hub, a, b, mon, net = setup["hub"], setup["a"], setup["b"], setup["mon"], setup["net"]
    a.keys.set("solanatracker_api_key", "st-chave-do-A-" + "x" * 20)
    _run(mon.lb_once())
    assert len(a.leaderboard) == 4 and b.leaderboard == [] and b.lb_status["error"] == "sem chave da Solana Tracker"
    n = sum(1 for h, _ in net.calls if "solanatracker" in h)
    assert n == 1
    hub.shared_st_key = "st-chave-do-A-" + "x" * 20                    # admin emprestou a chave
    _run(mon.lb_once())
    assert len(b.leaderboard) == 4 and sum(1 for h, _ in net.calls if "solanatracker" in h) == 1   # veio do cache
    assert len(b.followed) == 4 and b.leaderboard[0] is not a.leaderboard[0]                     # cópias separadas
    b.ban(b.leaderboard[0]["wallet"])                                  # banir em B não mexe em A
    assert a.leaderboard[0]["wallet"] in a.followed
    b.cfg.pump_lb_min_trades = 300                                     # filtro diferente → consulta própria
    _run(mon.lb_once())
    assert sum(1 for h, _ in net.calls if "solanatracker" in h) == 2


def test_real_queues_are_separate_per_user(setup):
    a, b, mon = setup["a"], setup["b"], setup["mon"]
    a.add_manual(WA)
    b.add_manual(WA)
    a.cfg.pump_real_enabled = True                                     # (só em teste; real falso)

    class FakeReal:
        jup = None

        def api_key(self):
            return ""
    a.real = FakeReal()
    m = "Real".ljust(40, "1") + "pump"
    mon.market.tokens.setdefault(m, {}).update(price=1e-6, symbol="T", last_t=time.time())
    a.manual_buy(m, target="both")
    assert a._rq is not None and a._rq.qsize() == 1 and m in a._real_buying
    assert (b._rq is None or b._rq.qsize() == 0) and not b._real_buying and b.cfg.pump_real_enabled is False


def test_tick_updates_sol_price_and_prunes_without_touching_followed(setup):
    a, mon = setup["a"], setup["mon"]
    a.add_manual(WA)
    mon.market.wallets[WA] = {"pos": {}, "closed": [], "trades": [], "last_t": 0}
    mon.market.wallets["Old".ljust(44, "1")] = {"pos": {}, "closed": [], "trades": [], "last_t": 0}
    _run(mon.tick_once())
    assert abs(mon.market.sol_usd - 175.5) < 1e-9
    mon.prune()
    assert WA in mon.market.wallets and "Old".ljust(44, "1") not in mon.market.wallets








def test_rpc_429_sets_shared_cooldown_and_low_priority_tries_less(tmp_path):
    from tests.test_pump import _pump
    pf = _pump(tmp_path)
    calls = []

    def handler(req):
        calls.append(1)
        return httpx.Response(429)
    pf.http = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    pf.market.rpc_cool_until = 0.0

    async def go():
        why = []
        import app.pumpfun as m
        real_sleep = m.asyncio.sleep

        async def fast(_s):
            await real_sleep(0)
        m.asyncio.sleep = fast
        try:
            res = await pf._get_tx("sig", why, low=True)
        finally:
            m.asyncio.sleep = real_sleep
        return res, why
    res, why = _run(go())
    assert res is None and len(calls) == 2 and why == ["HTTP 429 (limite do RPC)"] * 2
    assert pf.market.rpc_cool_until > time.time()




def test_pumpportal_drop_goes_back_to_rpc_at_once(setup, monkeypatch):
    import websockets
    mon = setup["mon"]
    mon._pp_subs = {WA}

    def boom(*a, **k):
        raise OSError("caiu")
    monkeypatch.setattr(websockets, "connect", boom)

    async def go():
        try:
            await asyncio.wait_for(mon.pumpportal_run(), 0.05)
        except asyncio.TimeoutError:
            pass
    _run(go())
    assert mon._pp_subs == set()


def test_dead_personal_key_of_other_user_does_not_break_system_key(setup):
    """0.32.71 (dono, 29/10 22:03): a chave do sistema tinha créditos, mas o ranking vinha "Insufficient credits"
    porque a consulta compartilhada usava a chave pessoal (sem créditos) de outra conta."""
    hub, a, b, mon = setup["hub"], setup["a"], setup["b"], setup["mon"]
    DEAD, SYS = "st-sem-credito-" + "x" * 20, "st-do-sistema-" + "y" * 20
    used = []

    def h(req):
        if "solanatracker" in req.url.host:
            k = req.headers.get("x-api-key")
            used.append(k)
            if k == DEAD:
                return httpx.Response(403, json={"error": "Insufficient credits"})
            tr = [{"wallet": f"Top{i}".ljust(44, "1"), "period": {"realized": 9000 - i}, "winRate": 0.7,
                   "counts": {"trades": 5000}} for i in range(3)]
            return httpx.Response(200, json={"traders": tr})
        return httpx.Response(404)
    for e in (a, b):
        e.http = httpx.AsyncClient(transport=httpx.MockTransport(h))
    a.keys.set("solanatracker_api_key", DEAD)          # outra conta, sem créditos
    hub.shared_st_key = SYS                             # B usa a do sistema
    _run(mon.lb_once(force=True))
    assert used == [DEAD, SYS]                          # tentou a sem crédito, depois a do sistema na mesma volta
    assert len(b.leaderboard) == 3 and not b.lb_status.get("error")
    assert a.lb_key() == SYS and a.lb_key_src().startswith("chave do sistema")   # A também usa a do sistema enquanto isso
    used.clear()
    _run(mon.lb_once(force=True))
    assert used == [SYS]                                # a sem créditos fica de fora por 1 h



def test_pumpportal_silenciosa_reconecta(setup, monkeypatch):
    """0.32.388: em 20/11 a PumpPortal ficou conectada (ping ok) sem mandar tokens novos nem migrações por horas; o BOOST e a
    Base pararam juntos. Sem token novo por PP_SILENT_S = derruba a conexão e conecta de novo."""
    import sys
    import types as _ty
    mon = setup["mon"]
    conexoes = []
    real_sleep = asyncio.sleep

    class WS:
        async def send(self, m):
            pass

        async def recv(self):
            await real_sleep(10)                         # conectada, mas nada chega

    class CM:
        async def __aenter__(self):
            conexoes.append(1)
            return WS()

        async def __aexit__(self, *a):
            return False
    monkeypatch.setitem(sys.modules, "websockets", _ty.SimpleNamespace(connect=lambda *a, **k: CM()))
    monkeypatch.setattr(type(mon), "PP_SILENT_S", 0.05)
    real_wait = asyncio.wait_for

    async def wf(aw, timeout):
        return await real_wait(aw, 0.02)
    monkeypatch.setattr(asyncio, "wait_for", wf)
    monkeypatch.setattr(asyncio, "sleep", lambda s, *a: real_sleep(0.01))

    async def go():
        t = asyncio.ensure_future(mon.pumpportal_run())
        for _ in range(300):                             # até 3 s (no CI a máquina pode estar lenta)
            await real_sleep(0.01)
            if mon.market.status.get("pp_silencios", 0) >= 1 and len(conexoes) >= 2:
                break
        t.cancel()
        try:
            await t
        except BaseException:
            pass
    _run(go())
    st = mon.market.status
    assert st.get("pp_silencios", 0) >= 1 and len(conexoes) >= 2          # derrubou e conectou de novo


def test_migracao_pela_blockchain_entra_no_boost(setup, monkeypatch):
    from app.monitor import SharedMonitor
    """0.32.389: a PumpPortal parou de mandar migrações em 20/11 (última 9:49). O BOOST também ouve a conta de migração da
    pump.fun direto da blockchain; o token sai dos saldos de token da transação (fora o SOL embrulhado)."""
    import sys
    import types as _ty
    mon, hub = setup["mon"], setup["hub"]
    M = "Mgrt".ljust(40, "1") + "pump"
    enviados = []
    real_sleep = asyncio.sleep
    msgs = [json.dumps({"jsonrpc": "2.0", "result": 7, "id": 1}),
            json.dumps({"method": "logsNotification", "params": {"result": {"value": {
                "signature": "SIGmig", "err": None, "logs": ["Program log: Instruction: Migrate"]}}}}),
            json.dumps({"method": "logsNotification", "params": {"result": {"value": {
                "signature": "SIGerr", "err": {"x": 1}, "logs": ["Program log: Instruction: Migrate"]}}}})]

    class WS:
        async def send(self, m):
            enviados.append(json.loads(m))

        async def recv(self):
            if msgs:
                return msgs.pop(0)
            await real_sleep(0.02)
            raise asyncio.TimeoutError                   # nada chegou: como o wait_for de 5 s

    class CM:
        async def __aenter__(self):
            return WS()

        async def __aexit__(self, *a):
            return False
    monkeypatch.setitem(sys.modules, "websockets", _ty.SimpleNamespace(connect=lambda *a, **k: CM()))
    pedidos = []

    async def get_tx(sig, *a, **k):
        pedidos.append(sig)
        return {"meta": {"postTokenBalances": [{"mint": SharedMonitor.WSOL}, {"mint": M}, {"mint": M}]}}
    monkeypatch.setattr(mon.svc, "_get_tx", get_tx)
    monkeypatch.setattr(asyncio, "sleep", lambda s, *a: real_sleep(0.01))

    mon.market.status["pp_new_t"] = time.time() - 1000   # PumpPortal fora há ~17 min → reserva liga

    async def go():
        t = asyncio.ensure_future(mon.migration_ws_run())
        for _ in range(300):
            await real_sleep(0.01)
            if M in hub.bm.items:
                break
        assert mon.market.status.get("mig_reserva") is True
        mon.market.status["pp_new_t"] = time.time()          # PumpPortal voltou → reserva desliga sozinha
        for _ in range(300):
            await real_sleep(0.01)
            if not mon.market.status.get("mig_reserva"):
                break
        t.cancel()
        try:
            await t
        except BaseException:
            pass
    _run(go())
    assert enviados and enviados[0]["method"] == "logsSubscribe"
    assert enviados[0]["params"][0]["mentions"] == [SharedMonitor.MIGRATION_ACCOUNT]
    assert pedidos == ["SIGmig"]                      # transação com erro é ignorada
    assert M in hub.bm.items and mon.market.status["mig_ws_n"] == 1
    assert mon.market.status["mig_reserva"] is False and mon.market.status["mig_ws_on"] is False


def test_reserva_nao_liga_com_a_pumpportal_funcionando(setup, monkeypatch):
    """0.32.390 (dono: economizar tokens): com a PumpPortal mandando tokens, a blockchain não é consultada."""
    import sys
    import types as _ty
    mon = setup["mon"]
    conexoes = []
    monkeypatch.setitem(sys.modules, "websockets", _ty.SimpleNamespace(connect=lambda *a, **k: conexoes.append(1)))
    real_sleep = asyncio.sleep
    monkeypatch.setattr(asyncio, "sleep", lambda s, *a: real_sleep(0.01))

    async def go():
        t = asyncio.ensure_future(mon.migration_ws_run())
        for _ in range(20):
            mon.market.status["pp_new_t"] = time.time()
            await real_sleep(0.01)
        t.cancel()
        try:
            await t
        except BaseException:
            pass
    _run(go())
    assert conexoes == [] and not mon.market.status.get("mig_reserva")
    assert mon.pp_down(time.time() + 200) and not mon.pp_down(time.time() + 100)


def test_mint_da_migracao():
    from app.monitor import SharedMonitor
    W = SharedMonitor.WSOL
    assert SharedMonitor.mint_of_migration(None) is None
    assert SharedMonitor.mint_of_migration({"meta": {"postTokenBalances": [{"mint": W}]}}) is None
    tx = {"meta": {"postTokenBalances": [{"mint": "Abc"}, {"mint": "Xyzpump"}, {"mint": W}]}}
    assert SharedMonitor.mint_of_migration(tx) == "Xyzpump"
