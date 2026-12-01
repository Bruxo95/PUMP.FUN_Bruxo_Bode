"""0.32.583 (pedido do dono, 01/12/2026): GRADUANDO — tokens perto de completar a curva, à parte do BOOST. Sem internet."""
import asyncio
import base64
import types

from app import graduando
from app.graduando import INIT_RT, Graduando, decide, exit_check, parse_curve, rules
from app.hub import PumpHub
from app.settings import USER_KEYS
from tests.test_espelho_real import _pf

M = "Grad".ljust(40, "1") + "pump"


def run(c):
    return asyncio.new_event_loop().run_until_complete(c)


def conta(prog: float, complete: bool = False, vs_sol: float = 90.0) -> bytes:
    """Conta da curva falsa: reservas reais de token pela % da curva, reservas virtuais para o preço."""
    rt = int(INIT_RT * (1 - prog / 100))
    vt = rt + 279_900_000 * 10 ** 6
    raw = bytearray(8)
    for v in (vt, int(vs_sol * 1e9), rt, int(prog * 0.85 * 1e9), 10 ** 15):
        raw += int(v).to_bytes(8, "little")
    raw += bytes([1 if complete else 0]) + bytes(32)
    return bytes(raw)


class Svc:
    def __init__(self):
        self.tokens, self.contas = {}, {}

    @staticmethod
    def curve_pda(m):
        return "pda:" + m

    @staticmethod
    def curve_quote(raw):
        return None

    async def _fetch_prices(self, mints, set_price=True):
        for m in mints:
            self.tokens.setdefault(m, {})["price"] = 2e-7


def novo_gr(now, svc):
    gr = Graduando(clock=lambda: now)
    gr.on, gr.svc = True, svc

    async def rpc(keys):
        return [{"data": [base64.b64encode(svc.contas[k[4:]]).decode()]} if k[4:] in svc.contas else None for k in keys]
    gr.rpc = rpc
    return gr


def test_curva_lida_da_conta_on_chain():
    c = parse_curve(conta(85.0))
    assert abs(c["prog"] - 85.0) < 0.01 and not c["complete"] and c["px"] > 0
    assert parse_curve(conta(100.0, complete=True))["prog"] == 100.0
    assert parse_curve(conta(50.0, vs_sol=5.0)) == {"outra_moeda": True}      # cotada em outra moeda: fora
    assert parse_curve(b"\x00" * 10) is None


def test_opcoes_proprias_e_comecam_seguras():
    assert USER_KEYS["pump_gr_on"][1] is False                 # comprar começa DESLIGADO
    assert not [k for k in USER_KEYS if k.startswith("pump_gr_") and "real" in k]   # nesta aba não existe REAL


def test_entra_na_faixa_com_a_curva_subindo_e_vende_antes_de_graduar(tmp_path):
    now = 1_800_000_000.0
    svc = Svc()
    gr = novo_gr(now - 120, svc)
    gr.on_create({"mint": M, "txType": "create", "symbol": "GRAD", "traderPublicKey": "dev"}, now - 600)
    for i, prog in enumerate((70.0, 74.0, 78.0, 82.0)):           # curva subindo ~4 pts a cada 30 s
        gr.clock = (lambda t: (lambda: t))(now - 90 + i * 30)
        svc.contas[M] = conta(prog)
        gr.items[M]["q"] = 0
        run(gr.tick(now - 90 + i * 30))
    b = gr.items[M]
    ok, why = decide(types.SimpleNamespace(pump_gr_enter_min=80, pump_gr_enter_max=93, pump_gr_speed_min=4), b, now)
    assert ok, why

    pf = _pf(tmp_path)                                            # REAL ligada na conta: o Graduando continua só fictícia
    pf.cfg.pump_gr_on, pf.cfg.pump_gr_sol, pf.cfg.pump_gr_wallet_sol = True, 0.05, 2.0
    pf.user_id = "u1"
    hub = hub_falso(gr)
    run(PumpHub._gr_user(hub, "u1", pf, now))
    w = hub.gr_wallets["u1"]
    assert len(w.pos) == 1 and w.pos[0]["gr"]["mode"] == "antes" and w.cash < 2.0
    # carteira PRÓPRIA: nada na fictícia comum (o BOOST nunca esbarra em token, vaga ou saldo do Graduando) e nada na REAL
    assert pf.positions() == [] and pf.trades(50) == []
    assert pf.real.calls == [] and (pf._rq is None or pf._rq.empty())
    run(PumpHub._gr_user(hub, "u1", pf, now + 1))                 # não compra de novo o mesmo token
    assert len(w.pos) == 1

    svc.contas[M] = conta(97.5)                                   # curva no alvo de saída (97%)
    b["q"] = 0
    gr.clock = lambda: now + 5
    run(gr.tick(now + 5))
    run(PumpHub._gr_user(hub, "u1", pf, now + 5))
    assert w.pos == [] and "antes de graduar" in w.trades[0]["reason"] and w.trades[0]["pct_preco"] > 0
    assert w.trades[0]["pnl_sol"] < w.trades[0]["sol_in"] * w.trades[0]["pct_preco"] / 100      # líquido = com taxas
    run(PumpHub.gr_save(hub))
    row = hub.db.tables["graduando_carteira"][0]
    assert row["user_id"] == "u1" and row["dados"]["trades"][0]["mint"] == M


def hub_falso(gr):
    from tests.fakes import FakeREST
    hub = types.SimpleNamespace(gr=gr, check_active=lambda uid, pf: None, db=FakeREST(), gr_wallets={})
    hub.gr_wallet = types.MethodType(PumpHub.gr_wallet, hub)
    hub._gr_px = PumpHub._gr_px
    hub._GrRealCfg = PumpHub._GrRealCfg
    hub.real_allowed, hub._blocked = False, set()
    for n in ("_gr_real_sync", "_gr_real_sell_task", "gr_real_view", "_gr_real", "_gr_real_try_buy", "_gr_real_gate"):
        setattr(hub, n, types.MethodType(getattr(PumpHub, n), hub))
    return hub


def test_carteira_vende_por_voce_zera_e_volta_do_banco(tmp_path):
    from app.graduando import Carteira
    w = Carteira(1.0)
    assert w.buy(M, "GRAD", 1e-7, 0.5, rules(types.SimpleNamespace()), "teste", 0.0, 3).startswith("comprou")
    assert w.buy("outro", "X", 1e-7, 0.6, {}, "teste", 0.0, 3) == "saldo fictício do Graduando insuficiente"
    p = w.pos[0]
    p["price_now"] = 0.7e-7
    assert "stop de perda" in w.price_exit(p, 1.0)               # −30% pelo preço, stop padrão 25%
    t = w.sell(p, 0.7e-7, "fechada por você", 2.0)
    assert t["pnl_sol"] < 0 and w.pos == [] and w.resumo()["trades"] == 1
    w2 = Carteira(5.0, w.dump())                                   # volta do banco igual
    assert w2.cash == round(w.cash, 9) and w2.trades[0]["reason"] == "fechada por você" and w2.inicial == 1.0
    w2.zerar(3.0, 9.0)
    assert w2.cash == 3.0 and w2.trades == [] and w2.dirty


def test_migracao_da_carteira_com_rls():
    sql = open("supabase/migrations/20261201000001_graduando_carteira.sql", encoding="utf-8").read()
    assert "enable row level security" in sql and "revoke all on public.graduando_carteira from anon, authenticated" in sql
    assert "drop " not in sql.lower()


def test_graduando_nao_mexe_no_motor_comum_nem_no_boost():
    import subprocess
    out = subprocess.run(["git", "grep", "-n", "-e", '"graduando"', "-e", "pump_gr_", "-e", r"graduando\.", "--", "app/pumpfun.py", "app/boostmig.py", "app/boostflow.py"],
                         capture_output=True, text=True).stdout
    assert out.strip() == ""


def test_saidas_pela_curva():
    now = 1000.0
    b = {"s": [(900.0, 85.0, 1e-7), (960.0, 90.0, 1e-7), (995.0, 81.0, 1e-7)], "last_up": 960.0, "grad_t": None}
    p = {"open_t": 900.0, "gr": {"mode": "antes", "exit_prog": 97, "drop_pts": 8, "stall_s": 0}}
    assert "caiu 9.0 pts" in exit_check(p, b, now)
    p["gr"].update(drop_pts=0, stall_s=30)
    assert "parada" in exit_check(p, b, now)
    b["grad_t"] = 990.0
    assert "graduou" in exit_check(p, b, now)                     # modo antes: graduou sem dar tempo = vende já
    p["gr"].update(mode="depois", post_s=60)
    assert exit_check(p, b, now) is None and "depois de graduar" in exit_check(p, b, 1051.0)


def test_estudo_por_faixa():
    gr = Graduando(clock=lambda: 0)
    base = {"t0": 0, "peak": 100, "prog0": 10, "prog_t": {80: 100, 90: 150}, "last_px": 1.0}
    gr.done.extend([
        dict(base, mint="a", graduou=True, grad_s=200, px_at={80: 1.0, 90: 1.2}, grad_px=1.5, px_2min=1.3, top10=2.0),
        dict(base, mint="b", graduou=False, grad_s=None, px_at={80: 1.0}, grad_px=None, px_2min=None, top10=None, last_px=0.5),
    ])
    f80 = next(f for f in gr.study()["faixas"] if f["faixa"] == 80)
    assert f80["chegaram"] == 2 and f80["graduaram"] == 1 and f80["taxa"] == 50.0
    assert f80["ganho_ate_graduar"] == 50.0 and f80["perda_nao_graduou"] == -50.0
    assert f80["esperado_antes"] == round(0.5 * 50 + 0.5 * -50 - graduando.FEES_RT_PCT, 2)


def test_estudo_salvo_no_banco_volta_depois_de_reiniciar():
    """Pedido do dono (01/12): o estudo não pode zerar no reinício/deploy, como o histórico do BOOST."""
    import time as _t
    agora = _t.time()
    gr = Graduando(clock=lambda: agora)
    hub = hub_falso(gr)
    b = gr.add(M, agora - 900, "GRAD", src="novo")
    b["s"] = [(agora - 600, 40.0, 1e-7), (agora - 300, 80.0, 2e-7), (agora - 200, 100.0, None)]
    b.update(peak=100.0, prog0=40.0, px_at={50: 1.2e-7, 80: 2e-7}, prog_t={50: agora - 500, 80: agora - 300},
             grad_t=agora - 200, grad_px=2.4e-7, post=[(agora - 60, 3e-7)])
    gr._finish(gr.items.pop(M), agora, "acompanhado")
    assert len(gr.pending) == 1
    run(PumpHub.gr_hist_save(hub))
    assert gr.pending == [] and hub.db.tables["graduando_historico"][0]["graduou"] is True

    novo = Graduando(clock=lambda: agora)                          # servidor reiniciou: memória vazia
    hub2 = types.SimpleNamespace(gr=novo, db=hub.db)
    run(PumpHub.load_gr(hub2))
    f80 = next(f for f in novo.study(agora, 7)["faixas"] if f["faixa"] == 80)
    assert f80["chegaram"] == 1 and f80["graduaram"] == 1 and f80["ganho_ate_graduar"] == 20.0
    assert novo.study(agora + 2 * 86400, 1)["tokens"] == 0       # fora do período escolhido


def test_estudo_nao_perde_linha_se_o_banco_falhar():
    gr = Graduando(clock=lambda: 0)
    hub = hub_falso(gr)
    gr.pending = [{"mint": M, "t0": 1.0, "fim": 2.0, "graduou": False, "peak": 60.0, "px_at": {}, "prog_t": {}}]
    hub.db.fail = True
    run(PumpHub.gr_hist_save(hub))
    assert len(gr.pending) == 1                                   # volta para a fila e vai na próxima volta


def test_tela_mostra_gasto_do_graduando_e_do_boost(tmp_path):
    """Pedido do dono (01/12): no topo do Graduando, quanto ele gastou de cada API (Helius principalmente) × o BOOST."""
    from app import apiusage
    us = apiusage.Usage()
    for nome, n in (("Graduando", 3), ("BOOST da migração", 5)):
        tok = apiusage.ORIGIN.set(nome)
        try:
            for _ in range(n):
                us.count("mainnet.helius-rpc.com", body=b'{"method":"getMultipleAccounts"}')
        finally:
            apiusage.ORIGIN.reset(tok)
    gr = Graduando(clock=lambda: 0)
    hub = hub_falso(gr)
    hub.usage = us
    pf = _pf(tmp_path)
    pf.user_id = "u1"
    d = run(PumpHub.gr_view(hub, pf))
    g = {x["api"] + "|" + x["tipo"]: x["janelas"]["24"] for x in d["gasto"]["graduando"]["servicos"]}
    b = {x["api"] + "|" + x["tipo"]: x["janelas"]["24"] for x in d["gasto"]["boost"]["servicos"]}
    assert g["Helius (RPC da Solana)|requisições"] == 3 and b["Helius (RPC da Solana)|requisições"] == 5
    assert d["gasto"]["helius_limite_mes"] == 1_000_000


def test_diagnostico_conta_token_ignorado_e_sem_leitura():
    """0.32.585 (dono: "uma hora e nada aparecendo"): a tela diz se os tokens chegam e por que somem."""
    gr = Graduando(clock=lambda: 1000.0)
    gr.on_create({"mint": M, "txType": "create"})                  # desligado: não entra, mas conta
    assert gr.st["ignorados_off"] == 1 and not gr.items
    gr.on = True
    gr.on_create({"mint": M, "txType": "create"})
    assert gr.st["criados"] == 1 and gr.st["novo_t"] == 1000.0

    async def sem_conta(keys):
        return [None for _ in keys]
    gr.svc, gr.rpc = Svc(), sem_conta
    gr.clock = lambda: 1200.0
    run(gr.tick(1200.0))                                          # 200 s sem nenhuma leitura da curva: sai e conta
    assert not gr.items and gr.st["sem_leitura"] == 1 and gr.st["voltas"] == 1


def test_vigia_religa_o_laco_parado():
    import time as _t

    async def caso():
        hub = types.SimpleNamespace(gr=Graduando(), _gr_beat=_t.time() - 300, _gr_task=None)
        hub.gr_loop = lambda: asyncio.sleep(3600)
        assert PumpHub.gr_watchdog(hub) is True and hub.gr.st["religado"] == 1
        hub._gr_task.cancel()
        hub._gr_beat = _t.time()
        hub._gr_task = asyncio.get_running_loop().create_task(asyncio.sleep(3600))
        assert PumpHub.gr_watchdog(hub) is False                  # laço dando volta: não mexe
        hub._gr_task.cancel()
    run(caso())


def test_rpc_do_graduando_nunca_usa_o_do_sistema():
    """0.32.586 (pedido do dono): com chave própria usa só ela; sem ela (ou falhando), o RPC público; nunca o rpc_url do BOOST."""
    class Http:
        def __init__(self, falha=()):
            self.urls, self.falha = [], set(falha)

        async def post(self, url, timeout=None, json=None):
            self.urls.append(url)
            if url in self.falha:
                raise RuntimeError("fora do ar")
            return types.SimpleNamespace(json=lambda: {"result": {"value": [None] * len(json["params"][0])}})

    SIS, MEU = "https://sistema.helius-rpc.com/?api-key=x", "https://graduando.helius-rpc.com/?api-key=y"

    def hub(keys, http):
        h = types.SimpleNamespace(gr=Graduando(), system_keys=keys, http=http, GR_PUBLIC_RPC=PumpHub.GR_PUBLIC_RPC)
        h._gr_post = types.MethodType(PumpHub._gr_post, h)
        return h
    h = hub({"rpc_url": SIS}, Http())
    assert run(PumpHub._gr_rpc(h, ["a", "b"])) == [None, None]
    assert h.http.urls == [PumpHub.GR_PUBLIC_RPC] and h.gr.st["rpc_fonte"] == "RPC público da Solana"
    h = hub({"rpc_url": SIS, "graduando_rpc_url": MEU}, Http())
    run(PumpHub._gr_rpc(h, ["a"]))
    assert h.http.urls == [MEU] and h.gr.st["rpc_fonte"] == "RPC do Graduando"
    h = hub({"rpc_url": SIS, "graduando_rpc_url": MEU}, Http(falha=[MEU]))
    run(PumpHub._gr_rpc(h, ["a"]))
    assert h.http.urls == [MEU, PumpHub.GR_PUBLIC_RPC] and SIS not in h.http.urls


def test_chave_do_graduando_fica_fora_das_chaves_do_sistema_da_administracao():
    from app.keystore import GRADUANDO_SYSTEM_NAMES, SYSTEM_NAMES
    assert "graduando_rpc_url" in GRADUANDO_SYSTEM_NAMES and "graduando_rpc_url" not in SYSTEM_NAMES


# ---------------------------------------------------------------------- 0.32.587: REAL só do Graduando (carteira própria)
class RealFalsa:
    """Motor REAL falso: registra o que pediram, nunca vai à rede."""

    def __init__(self, saldo=1.0, venda=0.03):
        self.calls, self.saldo, self.venda = [], saldo, venda
        self.wallet = types.SimpleNamespace(keypair=object(), address="GradWa11et1111111111111111111111111111111")

    async def balances(self, mint, zero_ok=False):
        return self.saldo, 0.0

    async def buy(self, mint, amt, **kw):
        self.calls.append(("buy", mint, amt))
        return {"ok": True, "sol_spent": amt + 0.002, "tokens": 1_000_000.0, "signature": "sig-compra"}

    async def sell(self, mint, frac, other=False):
        self.calls.append(("sell", mint, frac))
        return {"ok": True, "sol_received": self.venda, "signature": "sig-venda"}


def hub_real(gr, real, allowed=True):
    hub = hub_falso(gr)
    hub.real_allowed, hub._blocked = allowed, set()
    hub._gr_real = lambda pf: real
    for n in ("_gr_user", "_gr_real_gate", "_gr_real_try_buy", "_gr_real_buy", "_gr_real_sync", "_gr_real_sell_task", "_gr_real_sell",
              "gr_save", "gr_real_sell"):
        setattr(hub, n, types.MethodType(getattr(PumpHub, n), hub))
    return hub


async def _esvazia():
    for _ in range(5):
        await asyncio.sleep(0)


def _tok_na_faixa(now, svc):
    gr = novo_gr(now, svc)
    gr.on_create({"mint": M, "txType": "create", "symbol": "GRAD"}, now - 600)
    for i, prog in enumerate((70.0, 74.0, 78.0, 82.0)):
        gr.clock = (lambda t: (lambda: t))(now - 90 + i * 30)
        svc.contas[M] = conta(prog)
        gr.items[M]["q"] = 0
        run(gr.tick(now - 90 + i * 30))
    gr.clock = lambda: now
    return gr


def test_real_do_graduando_compra_e_vende_junto_com_a_ficticia(tmp_path):
    now = 1_800_000_000.0
    svc = Svc()
    gr = _tok_na_faixa(now, svc)
    pf = _pf(tmp_path)                                   # a conta tem a REAL do bot ligada: ela não pode ser usada aqui
    pf.cfg.pump_gr_on, pf.cfg.pump_grr_on, pf.cfg.pump_grr_sol = True, True, 0.02
    pf.user_id = "u1"
    real = RealFalsa()
    hub = hub_real(gr, real)

    async def caso():
        await PumpHub._gr_user(hub, "u1", pf, now)
        await _esvazia()
        w = hub.gr_wallets["u1"]
        assert len(w.pos) == 1 and len(w.real_pos) == 1 and real.calls == [("buy", M, 0.02)]
        assert pf.real.calls == [] and pf.positions() == []          # a REAL do bot (a do BOOST) não foi tocada
        svc.contas[M] = conta(97.5)                                   # a fictícia sai no alvo da curva...
        gr.items[M]["q"] = 0
        await gr.tick(now + 5)
        await PumpHub._gr_user(hub, "u1", pf, now + 5)
        await _esvazia()
        assert w.pos == [] and w.real_pos == [] and real.calls[-1] == ("sell", M, 1.0)   # ...e a REAL sai junto
        t = w.real_trades[0]
        assert t["sol_in"] == 0.022 and t["sol_out"] == 0.03 and t["pnl_sol"] == 0.008 and "junto com a fictícia" in t["reason"]
        assert any(r["acao"] == "graduando: compra REAL" for r in hub.db.tables["audit_log"])
    run(caso())


def test_real_do_graduando_respeita_as_travas(tmp_path):
    now = 1_800_000_000.0
    pf = _pf(tmp_path)
    pf.cfg.pump_grr_on, pf.cfg.pump_grr_day_loss = True, 0.05
    from app.graduando import Carteira
    w = Carteira(10.0)
    hub = hub_real(Graduando(), RealFalsa(), allowed=False)
    assert "trava geral" in PumpHub._gr_real_gate(hub, "u1", pf, w, 0.02, now)
    hub.real_allowed = True
    assert PumpHub._gr_real_gate(hub, "u1", pf, w, 0.02, now) is None
    w.real_trades = [{"close_t": now - 60, "pnl_sol": -0.06}]                  # perdeu 0,06 hoje (limite 0,05)
    assert "perda máxima do dia" in PumpHub._gr_real_gate(hub, "u1", pf, w, 0.02, now)
    pf.cfg.pump_grr_on = False
    assert PumpHub._gr_real_gate(hub, "u1", pf, w, 0.02, now) == "REAL do Graduando desligada"
    hub._gr_real = lambda pf: None
    pf.cfg.pump_grr_on = True
    w.real_trades = []
    assert "não configurada" in PumpHub._gr_real_gate(hub, "u1", pf, w, 0.02, now)
    assert USER_KEYS["pump_grr_on"][1] is False                                # começa desligada


def test_motor_real_do_graduando_so_compra_com_tudo_liberado(tmp_path):
    pf = _pf(tmp_path)
    pf.cfg.pump_real_enabled = True                                            # a Execução real da conta (BOOST) ligada não basta
    pf.cfg.pump_grr_on = False
    hub = types.SimpleNamespace(real_allowed=True)
    cfg = PumpHub._GrRealCfg(hub, pf)
    assert cfg.pump_real_enabled is False
    pf.cfg.pump_grr_on = True
    assert cfg.pump_real_enabled is True and pf.cfg.pump_real_enabled is True  # não mexe na opção da conta
    hub.real_allowed = False
    assert cfg.pump_real_enabled is False


def test_carteira_do_graduando_nao_pode_ser_a_do_bot(tmp_path):
    from solders.keypair import Keypair
    kp_bot, kp_gr = Keypair(), Keypair()
    pf = _pf(tmp_path)
    pf.user_id = "u1"
    pf.sol_wallet = types.SimpleNamespace(address=str(kp_bot.pubkey()))
    from app.keystore import KeyRing
    pf.keys = KeyRing()
    saved = {}
    hub = hub_falso(Graduando())
    hub.vault = types.SimpleNamespace(save=lambda uid, n, v: _salva(saved, n, v))
    r = run(PumpHub.gr_real_key(hub, pf, str(kp_bot)))
    assert "mesma carteira do bot" in r["error"] and not saved
    r = run(PumpHub.gr_real_key(hub, pf, str(kp_gr)))
    assert r["ok"] and r["endereco"] == str(kp_gr.pubkey()) and saved["graduando_private_key"] == str(kp_gr)
    assert "valor" not in r and str(kp_gr) not in str(r)                      # a chave nunca volta na resposta
    assert run(PumpHub.gr_real_key(hub, pf, "isso-nao-e-chave"))["error"].startswith("isso não parece")


async def _salva(d, n, v):
    d[n] = v


def test_o_banco_aceita_toda_chave_pessoal_do_cofre():
    """0.32.588: a chave da REAL do Graduando dava erro 500 ao salvar porque a regra user_secrets_nome_check não tinha o nome."""
    import glob
    import re
    from app.keystore import BNB_SECRET_NAMES, GRADUANDO_SECRET_NAMES, SECRET_NAMES
    last = ""
    for f in sorted(glob.glob("supabase/migrations/*.sql")):
        txt = open(f, encoding="utf-8").read()
        m = re.findall(r"add constraint user_secrets_nome_check check \((.*?)\);", txt, re.S)
        if m:
            last = m[-1]
    assert last, "não achei a regra user_secrets_nome_check"
    for k in {**SECRET_NAMES, **BNB_SECRET_NAMES, **GRADUANDO_SECRET_NAMES}:
        assert "'" + k + "'" in last, k + " falta na regra user_secrets_nome_check"


def test_zerar_a_ficticia_nao_apaga_a_real():
    from app.graduando import Carteira
    w = Carteira(10.0)
    w.real_trades = [{"close_t": 1.0, "pnl_sol": 0.01}]
    w.zerar(10.0, 2.0)
    assert w.real_trades and Carteira(10.0, w.dump()).real_trades[0]["pnl_sol"] == 0.01
