"""0.32.524 (pedido do dono, 28/11: "a REAL tem que entrar no mesmo segundo da fictícia"): compra REAL do BOOST
(1) guarda cada tentativa (rota, ms, motivo), (2) não espera vaga na fila REAL, (3) escolhe a próxima rota pelo motivo
da falha e (4) pode sair "armada" (montada, conferida e assinada antes; na hora só envia). Sem internet, sem transação."""
import asyncio
import time
import types

from app.hub import PumpHub
from app.pumpfun import PumpFun, PumpReal

M = "Arm1".ljust(40, "1") + "pump"


def real(**cfg):
    pr = PumpReal.__new__(PumpReal)
    pr.wallet = type("W", (), {"keypair": object(), "address": "Me"})()
    pr.cfg = type("C", (), {"pump_real_enabled": True, "pump_real_slippage_pct": 15, "pump_other_slip_pct": 1.0,
                            "pump_priority_sol": 0.0001, **cfg})()
    return pr


def wire(pr, bal, calls, tx_res, jup_ok=True):
    async def balances(mint, zero_ok=False):
        return 1.0, bal["tok"]

    async def tx(body, gate=None):
        calls.append(("pp", body["pool"], body.get("slippage")))
        if gate:
            await gate()
        r = tx_res.pop(0)
        if r.get("ok"):
            bal["tok"] = 100.0
        return r

    async def jup(a, b, amount, bps):
        calls.append(("jupiter", bps))
        if jup_ok:
            bal["tok"] = 500.0
            return {"ok": True, "status": "confirmada", "signature": "j"}
        return {"ok": False, "status": "falhou", "reason": "0x1771"}

    async def solc(sig):
        return -0.05 if sig else None
    pr.balances, pr._tx, pr._jup, pr._sol_change = balances, tx, jup, solc


def test_pumpswap_compra_primeiro_pela_jupiter_e_guarda_as_tentativas():
    """0.32.526 (AID, DEBTCAT, PEPMAS, LEOPOLD: a PumpPortal recusou todas na PumpSwap com 0x1774): Jupiter primeiro."""
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [])
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and [c[0] for c in calls] == ["jupiter"] and calls[0][1] == 1500
    assert [x["via"] for x in r["tentativas"]] == ["jupiter"] and r["tentativas"][0]["res"] == "comprou"
    assert isinstance(r["tentativas"][0]["ms"], int) and r["t_conf"] > 0


def test_jupiter_sem_comprar_tenta_a_pumpportal_na_pumpswap_uma_vez():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"ok": True, "status": "confirmada", "signature": "s"}], jup_ok=False)
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and [c[0] for c in calls] == ["jupiter", "pp"] and calls[1][1] == "pump-amm"
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"status": "falhou", "reason": "{'Custom': 6004}"}], jup_ok=False)
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05))
    assert not r["ok"] and len(r["tentativas"]) == 2


def test_curva_completa_vai_para_a_pumpswap():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"status": "falhou", "reason": "{'Custom': 6005}"}, {"ok": True, "status": "confirmada", "signature": "s"}])
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and [c[:2] for c in calls] == [("pp", "auto"), ("pp", "pump-amm")]
    assert len(r["tentativas"]) == 2 and r["tentativas"][1]["res"] == "comprou"


def test_erro_que_nao_vale_repetir_para_na_primeira():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"status": "falhou", "reason": "saldo insuficiente"}])
    r = asyncio.run(pr.buy(M, 0.05))
    assert not r["ok"] and len(calls) == 1 and len(r["tentativas"]) == 1 and r["tentativas"][0]["erro"]


def test_compra_armada_so_envia():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [])
    sent = []

    async def prepare(body, gate=None):
        calls.append(("prepare", body["pool"]))
        return {"prepared": True, "raw": "RAW", "blockhash": "BH", "simulated": True, "lat": {"montar_ms": 300}}

    async def send(prd):
        sent.append(prd)
        bal["tok"] = 77.0
        return {"status": "confirmada", "signature": "sa", "ok": True, "lat": dict(prd["lat"], confirmar_ms=900)}
    pr._prepare, pr._send_prepared = prepare, send
    assert asyncio.run(pr.arm_buy(M, 0.05, "auto")) == "armada"
    assert pr.armed_fresh(M) and asyncio.run(pr.arm_buy(M, 0.05, "auto")) == "já armada"
    PumpReal.pool_hint.pop(M, None)                   # token na curva (PumpPortal)
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and r["tokens"] == 77.0 and sent[0]["raw"] == "RAW"
    assert calls == [("prepare", "auto")]                       # nada de PumpPortal na hora: só o envio
    assert r["tentativas"][0]["via"] == "compra armada auto" and r["lat"]["armada"] is True
    assert not pr.armed_fresh(M)                                      # usada uma vez só


def test_compra_armada_vencida_ou_outro_valor_nao_e_usada():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"ok": True, "status": "confirmada", "signature": "s"}, {"ok": True, "status": "confirmada", "signature": "s"}])
    pr._armed = {M: {"raw": "R", "blockhash": "B", "amt": 0.05, "pool": "auto", "t": time.time() - 40, "sol": 1.0, "tok": 0.0}}
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and calls[0][0] == "pp" and r["tentativas"][0]["via"] == "PumpPortal auto"
    pr._armed = {M: {"raw": "R", "blockhash": "B", "amt": 0.10, "pool": "auto", "t": time.time(), "sol": 1.0, "tok": 0.0}}
    bal["tok"] = 0.0
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["tentativas"][0]["via"] == "PumpPortal auto"


def test_compra_armada_que_falha_monta_de_novo_na_mesma_rota():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"ok": True, "status": "confirmada", "signature": "s"}])

    async def send(prd):
        return {"status": "falhou", "signature": "x", "ok": False, "reason": "Blockhash not found", "lat": {}}
    pr._send_prepared = send
    pr._armed = {M: {"raw": "R", "blockhash": "B", "amt": 0.05, "pool": "auto", "t": time.time(), "sol": 1.0, "tok": 0.0}}
    PumpReal.pool_hint.pop(M, None)
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and [x["via"] for x in r["tentativas"]] == ["compra armada auto", "PumpPortal auto"]


def test_armar_nao_monta_sem_saldo_ou_com_a_real_desligada():
    pr = real()

    async def balances(mint, zero_ok=False):
        return 0.03, 0.0
    pr.balances = balances
    assert asyncio.run(pr.arm_buy(M, 0.05, "auto")).startswith("saldo insuficiente")
    pr2 = real(pump_real_enabled=False)
    assert asyncio.run(pr2.arm_buy(M, 0.05, "auto")).startswith("execução real desligada")


def test_compra_real_do_boost_nao_espera_vaga_na_fila():
    stub = types.SimpleNamespace(REAL_PARALLEL=0, _rq=asyncio.Queue(), positions=lambda: [], done=[])

    async def rb(it):
        stub.done.append(it["mint"])
    stub._real_buy = rb
    stub._real_run = types.MethodType(PumpFun._real_run, stub)
    stub._emit = lambda *a: None

    async def go():
        stub._rq = asyncio.Queue()
        stub._rq.put_nowait(("buy", {"mint": "A", "pos_cfg": {"origem": "boostmig"}}))
        stub._rq.put_nowait(("buy", {"mint": "B", "pos_cfg": {"origem": "explorar"}}))
        loop = asyncio.ensure_future(PumpFun.real_loop(stub))
        await asyncio.sleep(0.05)
        loop.cancel()
    asyncio.run(go())
    assert stub.done == ["A"]                 # com zero vagas, só a do BOOST saiu


def hub_stub():
    return PumpHub.__new__(PumpHub)


def test_boost_arma_quando_falta_pouco_e_desarma_quando_sai():
    armed, dis = [], []
    cfg = types.SimpleNamespace(pump_real_enabled=True, pump_bm_armada=True, pump_bm_sol=0.07, pump_bm_panic_on=False)
    pf = types.SimpleNamespace(cfg=cfg, bm_arm=lambda m, a, p, px_now=None: armed.append((m, a, p)), bm_disarm=dis.append)
    legs = [("sim", cfg)]
    h = hub_stub()
    h._bm_arm_check(pf, M, {"kind": "novo"}, {"estado": "esperar", "motivo": "aguardando compras: 50 de 80 nos últimos 5 min"}, legs, False, time.time())
    assert armed == [(M, 0.07, "auto")]
    # 0.32.527: token que migrou (PumpSwap) arma a compra da Jupiter só no último passo (análise das carteiras ou cotação)
    h._bm_arm_check(pf, M, {"kind": "mig"}, {"estado": "esperar", "motivo": "observando 10/30 s"}, legs, False, time.time())
    assert len(armed) == 1
    h._bm_arm_check(pf, M, {"kind": "mig"}, {"estado": "esperar", "motivo": "passou nos filtros em 8% do BOOST · conferindo as carteiras (Alchemy) antes de entrar, faltam 6 s"}, legs, False, time.time())
    assert armed[-1] == (M, 0.07, "jupiter")
    h._bm_arm_check(pf, M, {"kind": "novo"}, {"estado": "esperar", "motivo": "aguardando o DEV do token"}, legs, False, time.time())
    assert len(armed) == 2                                             # longe de passar: não arma
    h._bm_arm_check(pf, M, {}, {"estado": "fora", "motivo": "DEV scam"}, legs, False, time.time())
    assert dis == [M]
    cfg.pump_bm_armada = False
    h._bm_arm_check(pf, M, {"kind": "novo"}, {"estado": "esperar", "motivo": "observando 1/30 s"}, legs, False, time.time())
    assert len(armed) == 2


def test_boost_com_regras_proprias_usa_o_estado_da_real():
    armed = []
    cfg = types.SimpleNamespace(pump_real_enabled=True, pump_bm_armada=True, pump_bm_sol=0.05)
    rc = types.SimpleNamespace(pump_bm_sol=0.12, pump_bm_panic_on=False)
    pf = types.SimpleNamespace(cfg=cfg, bm_arm=lambda m, a, p, px_now=None: armed.append((m, a, p)), bm_disarm=lambda m: None)
    uu = {"estado": "fora", "motivo": "x", "real": {"estado": "esperar", "motivo": "10 maiores com 35% (máximo 30%)"}}
    hub_stub()._bm_arm_check(pf, M, {"kind": "novo"}, uu, [("real", rc), ("sim", cfg)], True, time.time())
    assert armed == [(M, 0.12, "auto")]


def test_opcao_comeca_ligada_e_aparece_nas_regras():
    from app.settings import USER_KEYS
    assert USER_KEYS["pump_bm_armada"][1] is True
    html = open("web/app.html", encoding="utf-8").read()
    assert 'data-toggle="pump_bm_armada"' in html


def test_compra_real_pela_jupiter_usa_uma_cotacao_e_nao_espera_a_fila():
    """0.32.525 (AID, 28/11 21:43: Jupiter levou 9,4 s): uma cotação só (rota da Jupiter), sem esperar a fila de 50/min."""
    from app import jupiter as J
    q = J.JupiterQuoter(None)
    q.jup_limit._next = time.monotonic() + 30               # fila cheia: uma chamada normal esperaria 30 s
    seen = []

    async def quote(inp, out, amount, dexes, direct=True, urgent=False):
        seen.append(("quote", dexes, urgent))
        await q._jup_wait(urgent)
        return {"outAmount": "1000", "inAmount": str(amount)}
    q._quote = quote
    jw = J.JupiterWallet.__new__(J.JupiterWallet)
    jw.dex = q

    async def swap_tx(quote_, prio=None, amount=None, out_mint=None, urgent=False):
        seen.append(("swap", urgent))
        return "RAW", "BH"

    async def send(raw, fast=False):
        seen.append(("send", fast))
        return "sig", "confirmada", None
    jw._swap_tx, jw._send_and_confirm = swap_tx, send
    t0 = time.monotonic()
    r = asyncio.run(jw.fast_swap(J.SOL, M, 50_000_000, 1500))
    assert r["ok"] and time.monotonic() - t0 < 1.0
    assert seen == [("quote", None, True), ("swap", True), ("send", True)] and "jup_cotar_ms" in r["lat"]


def test_pumpreal_usa_a_jupiter_rapida_na_compra():
    pr = real()
    calls = []

    class FakeJ:
        async def fast_swap(self, inp, out, amount, slip_bps, prio=None):
            calls.append(("fast", slip_bps))
            return {"ok": True, "status": "confirmada", "signature": "s", "lat": {"confirmar_ms": 500}}

        async def _dex_swap(self, *a, **k):
            calls.append(("lento",))
            return {"ok": True}
    pr.jup = FakeJ()
    from app.pumpfun import SOL_MINT
    r = asyncio.run(pr._jup(SOL_MINT, M, 50_000_000, 1500))
    assert r["ok"] and calls == [("fast", 1500)] and r["lat"]["confirmar_ms"] == 500
    asyncio.run(pr._jup(M, SOL_MINT, 10, 1500))             # venda continua pelo caminho de antes
    assert calls[-1] == ("lento",)


def test_saldo_baixo_nao_envia_pela_jupiter_e_e_lido_em_paralelo():
    """0.32.526: na compra pela Jupiter o saldo é lido junto com a cotação e conferido só antes de enviar."""
    pr = real()
    order = []

    async def balances(mint, zero_ok=False):
        order.append("saldo")
        return 0.03, 0.0

    class FakeJ:
        async def fast_swap(self, inp, out, amount, slip_bps, prio=None, gate=None):
            order.append("cotou")
            why = await gate()
            if why:
                return {"ok": False, "status": "não executou", "reason": why, "gate": True}
            order.append("enviou")
            return {"ok": True}
    pr.balances, pr.jup = balances, FakeJ()
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05))
    assert not r["ok"] and "saldo insuficiente" in r["reason"] and "enviou" not in order and "cotou" in order


def test_compra_real_do_boost_comeca_sem_passar_pela_fila():
    """0.32.526: com o laço da REAL rodando, a compra do BOOST vira tarefa na hora (não espera a volta do BOOST terminar)."""
    ran = []
    stub = types.SimpleNamespace(_rq=None, _real_loop_on=True)

    async def run(kind, it, lock, sem):
        ran.append((kind, it["mint"], sem))
    stub._real_run = run

    async def go():
        PumpFun._rq_put(stub, ("buy", {"mint": "A", "pos_cfg": {"origem": "boostmig"}}))
        PumpFun._rq_put(stub, ("buy", {"mint": "B", "pos_cfg": {"origem": "explorar"}}))
        await asyncio.sleep(0)
    asyncio.run(go())
    assert ran == [("buy", "A", None)] and stub._rq.qsize() == 1      # a do BOOST já rodou; a outra ficou na fila


def test_compra_armada_da_jupiter_na_pumpswap():
    """0.32.527 (pedido do dono: armar quando começa a análise das carteiras): na PumpSwap a armada é a troca da Jupiter."""
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [])

    class FakeJ:
        async def prepare_swap(self, inp, out, amount, slip_bps, prio=None, urgent=False):
            calls.append(("prep", slip_bps, urgent))
            return {"ok": True, "raw": "JRAW", "blockhash": "BH", "lat": {"jup_cotar_ms": 30}}

        async def send_prepared(self, raw, blockhash):
            calls.append(("send", raw))
            bal["tok"] = 90.0
            return {"ok": True, "status": "confirmada", "signature": "js", "lat": {"confirmar_ms": 900}}
    pr.jup = FakeJ()
    assert asyncio.run(pr.arm_buy(M, 0.05, "jupiter")) == "armada"
    assert pr.arm_info()[M]["estado"] == "armada" and calls == [("prep", 1500, False)]
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and calls[-1] == ("send", "JRAW") and r["tentativas"][0]["via"] == "compra armada Jupiter"
    assert r["lat"]["armada"] is True and pr.arm_info()[M]["estado"] == "usada"


def test_compra_armada_da_jupiter_recusada_monta_de_novo_e_depois_pumpportal():
    pr, bal, calls = real(), {"tok": 0.0}, []
    wire(pr, bal, calls, [{"ok": True, "status": "confirmada", "signature": "p"}], jup_ok=False)

    async def send_prepared(raw, blockhash):
        return {"ok": False, "status": "falhou", "reason": "0x1771", "lat": {}}
    pr.jup = types.SimpleNamespace(send_prepared=send_prepared)
    pr._armed = {M: {"raw": "J", "blockhash": "B", "amt": 0.05, "pool": "jupiter", "t": time.time(), "sol": 1.0, "tok": 0.0}}
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05))
    assert r["ok"] and [x["via"] for x in r["tentativas"]] == ["compra armada Jupiter", "jupiter", "PumpPortal pump-amm"]
    assert pr.arm_info()[M]["estado"] == "recusada"


def test_status_da_compra_armada_para_a_coluna():
    pr = real()
    pf = types.SimpleNamespace(real=pr)
    pr._arm_note(M, "armada", "0.05 SOL · Jupiter", "jupiter")
    pr._armed = {M: {"t": time.time() - 5}}
    st = PumpFun.bm_arm_status(pf, M)
    assert st["estado"] == "armada" and 4 <= st["idade_s"] <= 6 and st["vence_s"] > 20
    pf._bm_arm_why = {"Outro": ("limite de 3 compras armadas", time.time())}
    assert PumpFun.bm_arm_status(pf, "Outro")["estado"] == "não armou"
    assert PumpFun.bm_arm_status(pf, "Nada") is None


def test_pumpswap_arma_quando_a_analise_das_carteiras_ja_comecou_cedo():
    """0.32.528 (monitor, 28/11 23:25): a análise começa cedo e o token entra sem passar por "conferindo as carteiras"."""
    armed = []
    cfg = types.SimpleNamespace(pump_real_enabled=True, pump_bm_armada=True, pump_bm_sol=0.0625, pump_bm_panic_on=False)
    pf = types.SimpleNamespace(cfg=cfg, bm_arm=lambda m, a, p, px_now=None: armed.append((m, a, p)), bm_disarm=lambda m: None)
    h = hub_stub()
    h._bm_arm_check(pf, M, {"kind": "mig"}, {"estado": "esperar", "motivo": "aguardando compras: 120 de 150 nos últimos 5 min"}, [("sim", cfg)], False, time.time())
    assert armed == []
    h._bm_arm_check(pf, M, {"kind": "mig", "sybil_want": time.time()}, {"estado": "esperar", "motivo": "aguardando compras: 120 de 150 nos últimos 5 min"}, [("sim", cfg)], False, time.time())
    assert armed == [(M, 0.0625, "jupiter")]


def test_armada_e_refeita_quando_o_preco_anda_mais_que_metade_da_slippage():
    """0.32.569 (dono, 30/11): 6 de 9 armadas de 29/11 recusadas por slippage (6001) porque o preço andou desde a montagem."""
    pr = real()
    M2 = "Drf1".ljust(40, "1") + "pump"
    pr._armed_map()[M2] = {"raw": "x", "blockhash": "h", "amt": 0.05, "pool": "jupiter", "t": time.time(), "px": 1e-6, "slip_pct": 8.0}
    assert pr.armed_fresh(M2)                                          # sem preço de agora: vale o tempo
    pr.__dict__.setdefault("_arm_px", {})[M2] = 1.03e-6
    assert pr.armed_fresh(M2)                                          # andou 3% (metade da slippage = 4%)
    pr._arm_px[M2] = 1.05e-6
    assert not pr.armed_fresh(M2)                                      # andou 5%: refaz
