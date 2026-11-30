"""0.32.373 (pedido do dono, 18/11/2026): BOOST da migração, trazido do hermes-jev-trader e adaptado (vários usuários, Supabase,
carteira fictícia de cada um). Tudo sem internet e com carteira falsa: nenhuma transação de verdade."""
import asyncio
import os
import time
import types

from app import boostmig as bmod
from app.boostmig import BoostMig
from app.hub import PumpHub
from tests.test_espelho_real import _pf

M = "Bst1".ljust(40, "1") + "pump"
M2 = "Bst2".ljust(40, "1") + "pump"
DEV = "Dev1".ljust(44, "1")


def run(c):
    return asyncio.new_event_loop().run_until_complete(c)


class Svc:
    def __init__(self, tokens):
        self.tokens = tokens

    async def _pumpswap_prices(self, mints, *a, **k):
        return mints


def cfg(**kw):
    base = {"pump_bm_enter_max_pct": 40, "pump_bm_block_repeat": True, "pump_bm_block_scam": True, "pump_bm_vip_skip_repeat": True,
            "pump_bm_require_safety": True, "pump_bm_watch_s": 20, "pump_bm_min_trend_pct": -3, "pump_bm_max_dd_pct": 15,
            "pump_bm_min_buy_ratio": 1.2, "pump_bm_min_buys": 80, "pump_bm_max_top10": 35, "pump_bm_max_open": 3,
            "pump_bm_exit_pct": 90, "pump_bm_no_stop": True, "pump_bm_stop_pct": 40, "pump_bm_trail_start": 15, "pump_bm_trail_dist": 5,
            "pump_bm_partial_on": True, "pump_bm_partial_at": 20, "pump_bm_partial_frac": 50}
    base.update(kw)
    return types.SimpleNamespace(**base)


def pronto(bm, mint, t0, now, **kw):
    b = bm.on_migration({"mint": mint, "txType": "migrate", "pool": "pump-amm"}, t0)
    b.update(symbol="GTAVI", name="GTA VI", creator=DEV, safety_ok=True, buys_m5=120, sells_m5=40,
             samples=[[now - 30, 1.0], [now - 25, 1.01], [now - 20, 1.02], [now - 5, 1.03], [now - 3, 1.04], [now, 1.05]])
    b.update(kw)
    return b


def test_filtros_na_ordem_do_guia():
    now = 1_000_000.0
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)                                   # 20% do BOOST
    assert bm.decide(cfg(), b, now, set(), 0)[0] == "entrar"
    assert bm.decide(cfg(pump_bm_enter_max_pct=10), b, now, set(), 0) == ("fora", "passou de 10% do BOOST sem confirmar")
    assert bm.decide(cfg(), b, now, {"gtavi"}, 0)[0] == "fora"         # já tem outro GTAVI aberto
    assert "limite de 3" in bm.decide(cfg(), b, now, set(), 3)[1]
    assert bm.decide(cfg(pump_bm_min_buys=200), b, now, set(), 0) == ("esperar", "aguardando compras: 120 de 200 nos últimos 5 min")
    b2 = pronto(bm, M2, now - 60, now, buys_m5=20, sells_m5=40)
    st, why = bm.decide(cfg(), b2, now, set(), 0)
    assert st == "fora" and "cópias" in why                            # mesmo nome migrando junto: DEV scam
    bm.items.pop(M2)
    b["samples"] = [[now - 30, 1.0], [now - 25, 1.0], [now - 20, 1.0], [now - 5, 0.9], [now - 3, 0.9], [now, 0.9]]
    assert "preço -10.0%" in bm.decide(cfg(), b, now, set(), 0)[1]
    b["samples"] = [[now - 5, 1.0]]
    assert bm.decide(cfg(), b, now, set(), 0) == ("esperar", "observando 5/20 s")
    b["safety_ok"], b["safety_why"] = False, "freeze authority ativa"
    assert bm.decide(cfg(), b, now, set(), 0)[0] == "fora"
    b.update(safety_ok=None, safety_tries=bmod.SAFETY_TRIES)
    assert bm.decide(cfg(), b, now, set(), 0) == ("fora", "não deu para conferir a trava de venda")


def test_nome_repetido_dev_scam_e_vip():
    now = 2_000_000.0
    bm = BoostMig(Svc({}), clock=lambda: now)
    velho = pronto(bm, M2, now - 3600, now)
    velho["track"] = {"n": 5, "dump_pct": -80.0, "dump_s": 240, "top_pct": 50}
    bm.scam_mark(now)
    assert DEV in bm.scam_devs and "full dump" in bm.scam_devs[DEV]["why"]
    b = pronto(bm, M, now - 30, now, symbol="OUTRO", name="Outro")
    st, why = bm.decide(cfg(), b, now, set(), 0)
    assert st == "fora" and "DEV scam" in why                          # mesmo DEV, outro nome: barrado
    assert bm.dev_action(DEV, "unscam") and DEV not in bm.scam_devs
    b.update(symbol="GTAVI", name="GTA VI", creator="Dev2".ljust(44, "1"))
    assert "nome repetido" in bm.decide(cfg(), b, now, set(), 0)[1]
    bm.dev_book["Dev2".ljust(44, "1")] = {"mints": {"x": {"pnl_sol": 0.02}}}
    assert bm.decide(cfg(), b, now, set(), 0)[0] == "entrar"           # DEV VIP pode repetir o nome


def test_trava_de_venda_e_dev_da_curva():
    ok = bmod.safety_of({"data": {"parsed": {"info": {"freezeAuthority": None, "mintAuthority": None, "extensions": []}}}})
    assert ok == {"ok": True, "why": None}
    bad = bmod.safety_of({"data": {"parsed": {"info": {"freezeAuthority": "X", "extensions": [
        {"extension": "transferFeeConfig", "state": {"newerTransferFee": {"transferFeeBasisPoints": 500}}}]}}}})
    assert bad["ok"] is False and "freeze" in bad["why"] and "5.0%" in bad["why"]
    assert bmod.safety_of(None)["ok"] is None
    from solders.pubkey import Pubkey
    pk = Pubkey.from_string(DEV)
    assert bmod.creator_of(b"\x00" * 49 + bytes(pk) + b"\x00" * 60) == DEV
    assert bmod.creator_of(b"\x00" * 200) is None


def test_topo_e_full_dump():
    b = {"t0": 0.0}
    for t, px in ((10, 1.0), (60, 2.0), (120, 0.5), (200, 0.6)):
        bmod.track_point(b, px, t)
    k = b["track"]
    assert k["top_pct"] == 100.0 and k["top_s"] == 60 and k["dump_pct"] == -75.0 and k["dump_s"] == 120 and k["dump_dur_s"] == 60


def test_entra_na_ficticia_com_as_regras_e_sai_no_boost(tmp_path):
    pf = _pf(tmp_path)                                    # execução real ligada (carteira falsa)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "name": "GTA VI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_ext_on=False, pump_bm_sg_after=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)
    fake = types.SimpleNamespace(bm=bm)
    run(PumpHub._bm_user(fake, "u1", pf, now))
    u = b["users"]["u1"]
    assert u["estado"] == "entrou", u
    p = [p for p in pf.positions() if p["mint"] == M]
    assert len(p) == 1 and p[0]["origem"] == "boostmig" and p[0]["real"] is False
    p = p[0]
    assert p["stop_pct"] == 0.0 and p["tp1_pct"] == 20 and p["trail_start"] == 15 and p["hold_why"] == "BOOST 90% (saída em 90%)"
    assert abs(p["max_hold_s"] - (bmod.JANELA_S * 0.9 - 60)) < 2
    assert pf._rq is None or pf._rq.qsize() == 0          # REAL do BOOST desligada: nada na fila real
    assert pf.aba_of(p) == "BOOST da migração"
    run(PumpHub._bm_user(fake, "u1", pf, now + 1))              # não compra de novo
    assert len([x for x in pf.positions() if x["mint"] == M]) == 1
    msgs = pf.check_timeouts(now + bmod.JANELA_S)
    assert any("BOOST 90%" in m for m in msgs) or not [x for x in pf.positions() if x["mint"] == M]
    tr = [t for t in pf.trades(50) if t.get("mint") == M][0]
    assert tr["reason"].startswith("BOOST 90%") and tr["origem"] == "boostmig"


def test_real_so_com_a_chave_da_aba(tmp_path):
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert pf._rq is not None and pf._rq.qsize() == 1     # com a chave ligada e a execução real ligada: vai para a fila real
    it = pf._rq.get_nowait()[1]
    # 0.32.512 (FlipFlop 28/11): a REAL do BOOST mostrava "você clicou em Comprar"; agora leva o motivo do BOOST e o valor
    why = pf.entry_why({**it["pos_cfg"], "wallet": "manual", "real": True})
    assert why.startswith("BOOST") and "você clicou" not in why
    assert it["pos_cfg"].get("auto") is None              # não vira "automática" (contagens e travas das automáticas)


def test_real_do_boost_sem_espelho_e_sem_base_na_real(tmp_path):
    """0.32.393 (dono, DATACENTER 20/11 22:22: "a real não comprou"): com o espelho e a "Base automática na REAL" desligados,
    o BOOST com a chave REAL ligada saía sem comprar e sem aviso. A chave do BOOST basta."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert pf._rq is not None and pf._rq.qsize() == 1


def test_migracao_e_rotas():
    sql = open(os.path.join("supabase", "migrations", "20261118000001_boost_migracao.sql"), encoding="utf-8").read()
    assert "boost_tokens" in sql and "boost_devs" in sql and sql.count("enable row level security") == 2
    mon = open(os.path.join("app", "monitor.py"), encoding="utf-8").read()
    assert '"subscribeMigration"' in mon and "bm_on_migration" in mon
    from app.settings import USER_KEYS
    assert USER_KEYS["pump_bm_on"][1] is False and USER_KEYS["pump_bm_real"][1] is False   # começa desligado


def test_rota_exige_admin(env):
    c = env["c"]
    assert c.get("/api/pump/boost-migracao").status_code == 401
    assert c.post("/api/pump/boost-migracao/dev", json={}).status_code == 401


from tests.test_api import env  # noqa: E402,F401


def test_regras_do_dev_editaveis_como_no_original():
    """0.32.375 (pedido do dono: "as regras do BOOST não têm as mesmas opções"): % do full dump, minutos, cópias, dias do scam e
    do VIP vêm da tela; o livro do VIP esquece resultados mais velhos que os dias escolhidos."""
    from app.settings import USER_KEYS
    for k, v in (("pump_bm_scam_dump_pct", 70.0), ("pump_bm_scam_dump_min", 10.0), ("pump_bm_twin_min", 10.0),
                 ("pump_bm_scam_keep_d", 7.0), ("pump_bm_vip_keep_d", 30.0), ("pump_bm_fast", True)):
        assert USER_KEYS[k][1] == v
    try:
        got = bmod.apply_cfg({"pump_bm_scam_dump_pct": 50, "pump_bm_scam_dump_min": 5, "pump_bm_vip_keep_d": 1})
        assert got["pump_bm_scam_dump_pct"] == 50 and bmod.SCAM_DUMP_MIN == 300 / 60 and bmod.VIP_KEEP_S == 86400
        now = 3_000_000.0
        bm = BoostMig(Svc({}), clock=lambda: now)
        velho = pronto(bm, M2, now - 3600, now)
        velho["track"] = {"n": 5, "dump_pct": -55.0, "dump_s": 200, "top_pct": 30}       # −55% em 3 min: com 50% já é scam
        bm.dev_book["D9"] = {"mints": {"a": {"pnl_sol": 0.01, "t": now - 2 * 86400}, "b": {"pnl_sol": 0.02, "t": now - 60}}}
        bm.scam_mark(now)
        assert DEV in bm.scam_devs and list(bm.dev_book["D9"]["mints"]) == ["b"]
    finally:
        bmod.apply_cfg({"pump_bm_scam_dump_pct": 70, "pump_bm_scam_dump_min": 10, "pump_bm_twin_min": 10, "pump_bm_scam_keep_d": 7,
                        "pump_bm_vip_keep_d": 30})
    mon = open(os.path.join("app", "monitor.py"), encoding="utf-8").read()
    assert 'p.get("origem") == "boostmig" and getattr(e.cfg, "pump_bm_fast", True)' in mon
    html = open(os.path.join("web", "app.html"), encoding="utf-8").read()
    for k in ("pump_bm_scam_dump_pct", "pump_bm_scam_dump_min", "pump_bm_twin_min", "pump_bm_scam_keep_d", "pump_bm_vip_keep_d", "pump_bm_fast"):
        assert 'data-cfg="' + k + '"' in html or 'data-toggle="' + k + '"' in html


def test_observacao_cota_compra_na_jupiter_e_ignora_preco_da_curva():
    """0.32.376 (prints do dono, 19/11: o antigo mostrava DEV e trava; o nosso não): a observação cota uma compra de 0,01 SOL na
    Jupiter a cada volta (antes usava o preço guardado, que vinha da curva congelada); RPC sem resposta não gasta tentativa."""
    now = 5_000_000.0

    class Jup:
        async def _quote(self, inp, out, amount, dexes, direct=True):
            assert inp == bmod.SOL_MINT and amount == bmod.QUOTE_LAMPORTS
            return {"outAmount": str(20_000 * 10 ** 6)}                 # 0,01 SOL → 20.000 tokens = 5e-7 SOL cada

    class S(Svc):
        market = types.SimpleNamespace(jup=Jup())

        async def token_decimals(self, m):
            return 6

        async def _rpc_multi(self, keys, enc, pf=False):
            return None

        @staticmethod
        def curve_pda(m):
            return "PDA" + m[:4]

    tk = {M: {"price": 4e-7, "last_t": now}}                             # preço congelado da curva
    bm = BoostMig(S(tk), clock=lambda: now)
    b = bm.on_migration({"mint": M, "txType": "migrate"}, now - 10)
    run(bm._samples(now))
    assert b["samples"] == [[round(now, 1), 5e-7]]
    run(bm._creators(now))
    run(bm._safety(now))
    assert b.get("creator_tries", 0) == 0 and b.get("safety_tries", 0) == 0 and bm.st["rpc_falhou"] == 2
    assert bmod.finite({"a": float("inf"), "b": [float("nan"), 1.5]}) == {"a": None, "b": [None, 1.5]}


def test_detalhes_do_dev(env):
    """0.32.377 (pedido do dono): página de cada DEV com situação, resultado por token, motivo do scam e tokens dele em 24 h."""
    now = time.time()
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 120, now)
    b["track"] = {"n": 9, "top_pct": 40.0, "top_s": 60, "dump_pct": -80.0, "dump_s": 200}
    bm.scam_mark(now)
    bm.dev_book[DEV] = {"mints": {M2: {"symbol": "OLD", "pnl_sol": 0.01, "pnl_pct": 20.0, "real": False, "t": now - 50}}}
    fake = types.SimpleNamespace(bm=bm)
    d = PumpHub.bm_dev(fake, DEV)
    assert d["scam"] and "full dump" in d["scam_info"]["why"] and d["tokens_24h"][0]["symbol"] == "GTAVI"
    assert d["tokens_24h"][0]["scam_por"] and d["resultados"][0]["symbol"] == "OLD" and d["stats"]["wins"] == 1
    c = env["c"]
    assert c.get("/api/pump/boost-migracao/dev/" + DEV).status_code == 401


def test_historico_aos_20_min_guarda_tudo_e_calcula_as_metricas():
    """0.32.378 (pedido do dono): todo token que migrou (entrando ou não) é analisado 20 min depois e guardado em boost_history;
    as métricas dizem quando sobe, quando despeja e o resultado de entrar no minuto X e sair no Y."""
    now = 6_000_000.0
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 21 * 60, now)
    for sec, px in ((15, 1.0), (60, 1.2), (120, 1.5), (180, 2.0), (300, 1.8), (600, 0.5), (900, 0.4), (1200, 0.45)):
        bmod.track_point(b, px, b["t0"] + sec)
    b["users"] = {"u1": {"estado": "fora", "motivo": "nome repetido"}}
    assert bm.due_history(now) == [M]
    r = bmod.history_row(b, now)
    assert r["top_pct"] == 100.0 and r["top_s"] == 180 and r["dump_pct"] == -80.0 and r["dump_s"] == 900
    assert r["marks"]["1"] == 20.0 and r["marks"]["3"] == 100.0 and r["marks"]["20"] == -55.0 and r["classe"] == "despejou"
    assert r["fora_motivo"] == "nome repetido" and r["entrou"] == 0 and len(r["serie"]) == 8
    out = bmod.hist_study([r, {**r, "mint": "x", "classe": "subiu", "fim_pct": 30.0, "marks": {"1": 5.0, "3": 10.0, "5": 30.0}, "scam": True}])
    assert out["n"] == 2 and out["classes"] == {"despejou": 1, "subiu": 1}
    um_tres = out["entra_sai"][0]["sai"]["3"]                                     # entra 1 min, sai 3 min
    assert um_tres["n"] == 2 and um_tres["media"] == round(((2.0 / 1.2 - 1) * 100 - 1.5 + (1.10 / 1.05 - 1) * 100 - 1.5) / 2, 1)
    assert any(g["grupo"] == "DEV scam" and g["n"] == 1 for g in out["grupos"])
    assert [c["min"] for c in out["curva"]][:3] == [1, 2, 3]

    class DB:
        rows = []

        async def insert(self, t, rows, upsert=False, on_conflict=None):
            assert t == "boost_history" and on_conflict == "mint"
            DB.rows += rows

    fake = types.SimpleNamespace(bm=bm, db=DB())
    run(PumpHub._bm_hist(fake, now))
    assert len(DB.rows) == 1 and DB.rows[0]["classe"] == "despejou" and DB.rows[0]["dados"]["serie"]
    assert bm.items[M]["hist_t"] == now and bm.due_history(now) == []
    sql = open(os.path.join("supabase", "migrations", "20261119000001_boost_historico.sql"), encoding="utf-8").read()
    assert "create table if not exists public.boost_history" in sql and "enable row level security" in sql and "delete" not in sql.lower()


def test_fim_do_boost_continua_com_compras_crescendo_e_sai_com_perda_maxima(tmp_path):
    """0.32.380 (pedido do dono): no fim do BOOST fica se as compras crescem; enquanto fica, perda máxima 25%; opção de
    segurar até +X%."""
    assert bmod.ext_decide({"stop": 25, "grow": 10, "profit": None, "ex": 90}, -5, 30)[0] is True
    assert bmod.ext_decide({"stop": 25, "grow": 10, "profit": None, "ex": 90}, -5, 3) == (False, "BOOST acabou e as compras não estão crescendo (+3% no último minuto, mínimo +10%)")
    assert bmod.ext_decide({"stop": 25, "grow": 10, "profit": None, "ex": 90}, -26, 80)[0] is False      # passou da perda máxima
    assert bmod.ext_decide({"stop": 25, "grow": None, "profit": 10, "ex": 90}, 4, None)[0] is True       # segura até +10%
    keep, why = bmod.ext_decide({"stop": 25, "grow": None, "profit": 10, "ex": 90}, 12, None)
    assert keep is False and "+12%" in why
    # crescimento: compras dos últimos 5 min agora × 1 min atrás
    now = 1_000_000.0
    b = {"buys_hist": [[now - 120, 100, 50], [now - 60, 100, 50], [now - 5, 130, 60]]}
    assert BoostMig.buy_growth(b, now) == 30.0
    assert BoostMig.buy_growth({"buys_hist": [[now - 200, 100, 0]]}, now) is None                         # leitura velha

    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "name": "GTA VI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_ext_on=True, pump_bm_ext_grow_pct=10, pump_bm_ext_stop_pct=25,
                         pump_bm_ext_max_min=20, pump_bm_hold_profit_on=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    p = [p for p in pf.positions() if p["mint"] == M][0]
    assert p["bm_ext"]["grow"] == 10 and p["max_hold_s"] == 1200      # 0.32.456: conta da compra
    growth = {"v": 40.0}
    pf.bm_growth_hook = lambda m, t: growth["v"]
    end = p["bm_ext"]["end_t"]
    assert pf.check_timeouts(end + 1) == []                       # compras crescendo: continua
    p = [p for p in pf.positions() if p["mint"] == M][0]
    assert p["stop_pct"] == 25 and p.get("bm_ext_t")              # perda máxima de 25% enquanto continua
    growth["v"] = 2.0
    msgs = pf.check_timeouts(end + 30)                            # parou de crescer: sai
    assert not [x for x in pf.positions() if x["mint"] == M], msgs
    tr = [t for t in pf.trades(50) if t.get("mint") == M][0]
    assert tr["reason"].startswith("BOOST acabou e as compras não estão crescendo")


def test_stop_de_ganho_autonomo_so_arma_no_fim_do_boost_se_negativo(tmp_path):
    """0.32.386 (pedido do dono): durante o BOOST vale o stop móvel (o autônomo de +10% não vende); no fim, negativo → segura até
    subir e aí o autônomo vende; positivo no fim → regras do BOOST."""
    def setup(sub):
        pf = _pf(tmp_path / sub)
        pf.role = "admin"
        now = time.time()
        pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "name": "GTA VI", "pool": "pumpswap"}
        for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_ext_on=False, pump_bm_hold_profit_on=False, pump_bm_sg_after=True,
                             pump_bm_ext_stop_pct=25, pump_bm_ext_max_min=20, pump_sg_on=True, pump_sg_fixo_pct=10, pump_bm_trail_start=500,
                             pump_bm_partial_on=False)).items():
            setattr(pf.cfg, k, v)
        bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
        pronto(bm, M, now - 60, now)
        run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
        p = [p for p in pf.positions() if p["mint"] == M][0]
        return pf, p, now

    def px(pf, v, t):
        pf.tokens[M].update(price=v, last_t=t)

    pf, p, now = setup("a")
    entry = p["entry_px"] if "entry_px" in p else p.get("price_in") or 1e-6
    px(pf, entry * 1.5, now + 5)
    assert not pf._check_stops(M, now + 5) or [x for x in pf.positions() if x["mint"] == M]   # +50% no BOOST: o autônomo não vende
    assert [x for x in pf.positions() if x["mint"] == M]
    end = p["bm_ext"]["end_t"]
    px(pf, entry * 0.9, end + 1)                                   # negativo no fim do BOOST: segura
    assert pf.check_timeouts(end + 1) == []
    p = [x for x in pf.positions() if x["mint"] == M][0]
    assert p.get("bm_sg_armed") and "esperando subir" in p.get("bm_ext_why", "")
    px(pf, entry * 1.5, end + 60)                                  # subiu: o autônomo vende
    pf._check_stops(M, end + 60)
    assert not [x for x in pf.positions() if x["mint"] == M]
    assert [t for t in pf.trades(50) if t.get("mint") == M][0]["reason"].startswith("stop de ganho autônomo")

    pf, p, now = setup("b")                                        # positivo no fim: sai pelas regras do BOOST
    end = p["bm_ext"]["end_t"]
    entry = p["entry_px"] if "entry_px" in p else p.get("price_in") or 1e-6
    px(pf, entry * 1.25, end + 1)
    pf.check_timeouts(end + 1)
    assert not [x for x in pf.positions() if x["mint"] == M]
    tr = [t for t in pf.trades(50) if t.get("mint") == M][0]
    assert tr["reason"].startswith("BOOST") and not tr["reason"].startswith("stop de ganho")


def test_real_do_boost_segue_a_ficticia_mesmo_sem_espelho(tmp_path):
    """0.32.387 (pedido do dono): a REAL do BOOST não decide sozinha; só vende quando a fictícia vende (inteira ou em partes)."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "name": "GTA VI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_ext_on=False, pump_bm_sg_after=False, pump_real_mirror=False, pump_bm_no_stop=False,
                         pump_bm_partial_on=False, pump_bm_trail_start=500)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    f = [p for p in pf.positions() if p["mint"] == M][0]
    r = dict(f, id="real-1", real=True, wallet="manual")             # a REAL comprada junto (sem espelho: sem sim_id)
    pf._save_pos(r)
    vendas = []
    pf._real_sell = lambda p, frac, why: vendas.append((p["id"], frac, why)) or True
    assert pf.bm_follows_sim(r) and r["id"] in [x["id"] for x in pf.real_twins(f)]
    pf.tokens[M].update(price=1e-6 * 0.3, last_t=now + 5)              # caiu 70%: o stop de 40% vende a fictícia…
    pf._check_stops(M, now + 5)
    assert vendas and vendas[0][0] == "real-1" and vendas[0][1] == 1.0  # …e a REAL vai junto, nunca antes nem sozinha
    assert not [p for p in pf.positions() if p["mint"] == M and not p.get("real")]
    setattr(pf.cfg, "pump_bm_real_follow", False)
    assert not pf.bm_follows_sim(r)


def test_real_com_regras_proprias(tmp_path):
    """0.32.394 (pedido do dono: "separar regras REAL"): com "REAL usa regras próprias", a REAL do BOOST decide a entrada com
    os filtros dela, compra o valor dela e grava o stop e a saída dela na posição; não segue a fictícia."""
    from app.boostmig import RealCfg
    from app.settings import BM_REAL_RULES
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    base = vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False, pump_bmr_on=True))
    for k, v in base.items():
        setattr(pf.cfg, k, v)
    for k in BM_REAL_RULES:                                        # a REAL começa igual à fictícia…
        if hasattr(pf.cfg, "pump_bm_" + k):
            setattr(pf.cfg, "pump_bmr_" + k, getattr(pf.cfg, "pump_bm_" + k))
    pf.cfg.pump_bmr_min_buys, pf.cfg.pump_bmr_stop_pct, pf.cfg.pump_bmr_no_stop, pf.cfg.pump_bmr_sol = 500, 20, False, 0.02
    rc = RealCfg(pf.cfg)
    assert rc.pump_bm_min_buys == 500 and rc.pump_bm_sol == 0.02 and rc.pump_bm_on is True and pf.cfg.pump_bm_min_buys == 80
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    u = b["users"]["u1"]
    assert u["estado"] == "entrou" and u["real"]["estado"] == "esperar" and "500" in u["real"]["motivo"]   # REAL pede 500 compras
    assert pf._rq is None or pf._rq.qsize() == 0
    pf.cfg.pump_bmr_min_buys = 50
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now + 1))
    assert u["real"]["estado"] == "entrou" and pf._rq.qsize() == 1
    item = pf._rq.get_nowait()[1]
    assert item["amt_sol"] == 0.02 and item["pos_cfg"]["bm_own"] is True and item["pos_cfg"]["stop_pct"] == 20
    assert item["sim_id"] is None
    f = [p for p in pf.positions() if p["mint"] == M and not p.get("real")][0]
    r = dict(f, id="real-1", real=True, wallet="manual", **item["pos_cfg"])
    pf._save_pos(r)
    assert not pf.bm_follows_sim(r) and r["id"] not in [x["id"] for x in pf.real_twins(f)]


def test_numeros_da_real_separados(env):
    """0.32.396 (pedido do dono): "Você entrou" e "Resultado" do BOOST têm números próprios da REAL; o resto é o mesmo."""
    from tests.test_api import UA, tok
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    pf = hub.engines[UA]
    hub.bm.on_migration({"mint": M, "txType": "migrate", "pool": "pump-amm"})
    pf.store.save_trade({"id": "f1", "mint": M, "origem": "boostmig", "real": False, "pnl_sol": 0.02, "closed_at": "2026-11-20T20:00:00+00:00"})
    pf.store.save_trade({"id": "r1", "mint": M, "origem": "boostmig", "real": True, "pnl_sol": -0.01, "closed_at": "2026-11-20T20:00:00+00:00"})
    pf.store.save_trade({"id": "r2", "mint": M, "origem": "boostmig", "real": True, "pnl_sol": 0.004, "closed_at": "2026-11-20T20:01:00+00:00"})
    R = c.get("/api/pump/boost-migracao", headers=A).json()["resumo"]
    assert R["fechadas"] == 1 and R["pnl_sol"] == 0.02 and R["ganhou"] == 1
    assert R["fechadas_real"] == 2 and R["ganhou_real"] == 1 and abs(R["pnl_sol_real"] + 0.006) < 1e-9 and R["entrou_real"] == 1


def test_real_do_boost_sem_idade_minima_e_mostra_o_que_aconteceu(tmp_path):
    """0.32.398 (dono, Brenter 20/11 23:34): a REAL do BOOST foi barrada pela idade mínima (token com 2,5 min) e a lista
    mostrava só "ENTROU" (da fictícia). Agora a idade mínima não vale no BOOST e a lista mostra a situação da REAL."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False,
                         pump_real_min_age_min=10)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert pf.bm_real_note[M]["estado"] == "esperar"
    it = pf._rq.get_nowait()[1]
    idade = []

    async def age(m, need):
        idade.append(m)
        return 2.5
    pf.token_age_min = age

    class Real:
        async def buy(self, mint, amt, other=False):
            return {"ok": False, "reason": "teste: sem RPC"}

        def today_loss(self, trades):
            return 0.0
    pf.real = Real()
    run(pf._real_buy_run(it))
    assert idade == []                                         # idade mínima não é conferida no BOOST
    assert pf.bm_real_note[M] == {**pf.bm_real_note[M], "estado": "fora", "motivo": "teste: sem RPC"}


def test_boost_ignora_as_regras_de_fora(tmp_path):
    """0.32.399 (dono: "todas as regras que houver fora do BOOST são desconsideradas no BOOST"): a REAL do BOOST não para nas
    vagas, no valor máximo, na perda do dia, na curva, no "preço fugiu" nem na FICTÍCIA geral desligada; e as saídas
    inteligentes gerais (dev vendeu, parado…) não vendem posição do BOOST."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap", "dev_sold_t": now + 1}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.07, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False,
                         pump_real_max_open=1, pump_real_max_sol=0.01, pump_real_daily_loss_sol=0.001, pump_real_no_curve=True,
                         pump_exit_dev_sell=True, pump_exit_stale_on=True)).items():
        setattr(pf.cfg, k, v)
    pf._save_pos({"id": "x", "mint": "Outro".ljust(40, "1") + "pump", "symbol": "X", "real": True, "sol_in": 0.01, "tokens": 1,
                  "tokens_left": 1, "price_in": 1e-6, "opened_at": "2026-11-20T20:00:00+00:00", "open_t": now, "wallet": "W"})   # vaga REAL cheia
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert pf._rq.qsize() == 1                                  # o limite de 1 posição REAL não barrou
    it = pf._rq.get_nowait()[1]
    gasto = []

    class Real:
        async def buy(self, mint, amt, other=False):
            gasto.append(amt)
            return {"ok": False, "reason": "parar aqui"}

        def today_loss(self, trades):
            return 9.0                                          # perda do dia muito acima do limite
    pf.real = Real()
    run(pf._real_buy_run(it))
    assert gasto == [0.07]                                     # valor do BOOST, não o máximo da Execução real
    f = [p for p in pf.positions() if p["mint"] == M and not p.get("real")][0]
    assert pf.smart_exit(f, now + 4000) is None                # dev vendeu / parado não vendem o BOOST


def test_ficticia_nao_espera_a_real(tmp_path):
    """0.32.568 (pedido do dono, 30/11: "a fictícia é a nossa estratégia; mesmo com a REAL ligada a fictícia não espera a REAL";
    antes, 0.32.400, ela esperava e copiava o preço da REAL e escondia o atraso): a compra REAL sai primeiro e a fictícia entra
    na MESMA volta, no preço da decisão; quando a REAL confirma, só se liga à fictícia para sair junto (preço e hora da fictícia
    não mudam). Na saída a REAL vende primeiro e a fictícia sai na hora, no preço dela."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False,
                         pump_bm_no_stop=False, pump_bm_stop_pct=20, pump_bm_partial_on=False, pump_bm_ext_on=False,
                         pump_bm_sg_after=False, pump_bm_trail_start=500)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert b["users"]["u1"]["estado"] == "entrou"
    sp = [p for p in pf.positions() if p["mint"] == M and not p.get("real")][0]      # a fictícia entrou na hora
    px0, t0 = sp["price_in"], sp["open_t"]
    assert not pf.bm_sim_after
    it = pf._rq.get_nowait()[1]

    class Real:
        async def buy(self, mint, amt, other=False):
            return {"ok": True, "sol_spent": 0.05, "tokens": 0.04, "signature": "sig"}   # REAL pagou bem mais caro

        def today_loss(self, trades):
            return 0.0
    pf.real = Real()
    run(pf._real_buy_run(it))
    rp = [p for p in pf.positions() if p["mint"] == M and p.get("real")][0]
    sp = [p for p in pf.positions() if p["mint"] == M and not p.get("real")][0]
    assert rp["sim_id"] == sp["id"] and not sp.get("entrou_com_a_real")
    assert sp["price_in"] == px0 and sp["open_t"] == t0                   # a fictícia NÃO copiou a REAL
    vendas = []
    pf._real_sell = lambda p, frac, why: vendas.append((p["id"], frac, why)) or True
    pf.tokens[M].update(price=0.5e-6, last_t=now + 5)                  # caiu: stop de 20%
    pf._check_stops(M, now + 5)
    assert vendas and vendas[0][0] == rp["id"]                         # a REAL vende primeiro…
    assert not [p for p in pf.positions() if p["id"] == sp["id"]]      # …e a fictícia já saiu, no preço dela
    tr = [t for t in pf.trades(10) if t.get("mint") == M and not t.get("real")][0]
    assert tr.get("sinal") is not None


def test_real_que_confirma_depois_da_ficticia_sair_vende_logo(tmp_path):
    """0.32.568: a fictícia pode sair enquanto a REAL ainda confirma; a REAL não fica sozinha — vende logo."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    it = pf._rq.get_nowait()[1]
    sp = [p for p in pf.positions() if p["mint"] == M and not p.get("real")][0]
    pf._sell(sp, 1.0, 1.2e-6, "teste", now + 1)
    assert not [p for p in pf.positions() if p["mint"] == M]

    class Real:
        async def buy(self, mint, amt, other=False):
            return {"ok": True, "sol_spent": 0.05, "tokens": 50000, "signature": "sig"}

        def today_loss(self, trades):
            return 0.0
    pf.real = Real()
    vendas = []
    pf._real_sell = lambda p, frac, why: vendas.append(why) or True
    run(pf._real_buy_run(it))
    assert vendas and "já tinha saído" in vendas[0]


def test_sem_execucao_real_a_ficticia_entra_na_hora(tmp_path):
    """0.32.400: se a REAL nem é enviada (Execução real desligada), a fictícia do BOOST entra na hora, como antes."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_enabled=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert b["users"]["u1"]["estado"] == "entrou" and [p for p in pf.positions() if p["mint"] == M and not p.get("real")]
    assert not pf.bm_sim_after


def test_trade_real_guarda_a_origem():
    """0.32.401: o trade REAL do BOOST guarda origem "boostmig" (sem ela o BOOST não contava o resultado da REAL)."""
    src = open(os.path.join("app", "pumpfun.py"), encoding="utf-8").read()
    i = src.index("    async def _real_do_sell_run")
    assert 'tr["origem"] = p["origem"]' in src[i:i + 9000]
    sql = open(os.path.join("supabase", "migrations", "20261121000001_boost_real_origem.sql"), encoding="utf-8").read()
    assert "update public.pump_trades" in sql and "where r.real = true" in sql and "delete" not in sql.lower()


def test_voce_entrou_volta_depois_do_reinicio(env):
    """0.32.403 (dono, 21/11 06:31: o filtro "Você entrou" ficou vazio): quem entrou vem dos trades e posições salvos (por
    carteira) e a decisão de cada conta vai para o banco junto com o token."""
    from tests.test_api import UA, tok
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    pf = hub.engines[UA]
    hub.bm.on_migration({"mint": M, "txType": "migrate", "pool": "pump-amm"})
    pf.store.save_trade({"id": "f1", "mint": M, "origem": "boostmig", "real": False, "pnl_sol": 0.01, "closed_at": "2026-11-21T05:00:00+00:00"})
    pf.store.save_trade({"id": "r1", "mint": M, "origem": "boostmig", "real": True, "pnl_sol": 0.01, "closed_at": "2026-11-21T05:00:00+00:00"})
    r = c.get("/api/pump/boost-migracao", headers=A).json()
    it = [x for x in r["itens"] if x["mint"] == M][0]
    assert it["entrou_sim"] and it["entrou_real"] and it["sua"]["estado"] == "entrou" and r["resumo"]["entrou"] == 1
    hub.bm.items[M]["users"] = {UA: {"estado": "entrou", "motivo": "entrou em 10% do BOOST", "t": 1.0}}
    d = hub.bm.dump(M)
    bm2 = BoostMig(Svc({}), clock=lambda: d["t0"] + 5)
    bm2.load([{"dados": d}], [])
    assert bm2.items[M]["users"][UA]["estado"] == "entrou"


def test_card_da_posicao_recebe_os_dados_do_boost(env):
    """0.32.427 (pedido do dono): o card da posição do BOOST mostra progresso, compras × vendas, compras no último minuto e o
    tempo no positivo × negativo ao vivo."""
    from tests.test_api import UA, tok
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    pf = hub.engines[UA]
    hub.bm.on_migration({"mint": M, "txType": "migrate", "pool": "pump-amm"})
    hub.bm.items[M].update(buys_m5=400, sells_m5=300)
    v = hub.bm_pos_view(M)
    assert v["buys_m5"] == 400 and v["progress"] >= 0 and "faltam_s" in v and hub.bm_pos_view("nada") is None
    pf._save_pos({"id": "bp1", "mint": M, "symbol": "GTAVI", "origem": "boostmig", "wallet": "manual", "sol_in": 0.05, "tokens": 50000,
                  "tokens_left": 50000, "price_in": 1e-6, "trader_px": 1e-6, "opened_at": "2026-11-21T16:00:00+00:00", "open_t": 1.0})
    pf.tokens[M] = {"price": 9e-7, "last_t": time.time()}
    p = [x for x in pf.positions() if x["id"] == "bp1"][0]
    pf._sign_note(p, 1.1e-6, 100.0)
    pf._sign_note(p, 9e-7, 110.0)
    pf._save_pos(p)
    snap = c.get("/api/pump", headers=A).json()
    sp = [x for x in snap["positions"] if x["id"] == "bp1"][0]
    assert sp["bm"]["buys_m5"] == 400 and sp["sinal_now"]["pos_s"] == 10 and sp["sinal_now"]["agora"] == "negativo"


def test_real_desligada_avisa_no_feed(tmp_path):
    """0.32.442 (dono, BRUISER 24/11): "Também na REAL" ligado com a Execução real desligada comprava só na fictícia sem avisar."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True)).items():
        setattr(pf.cfg, k, v)
    pf.cfg.pump_real_enabled = False
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    assert b["users"]["u1"]["estado"] == "entrou"                     # a fictícia entra
    feed = pf.store.feed_items()
    assert any(f.get("action") == "REAL não copiou" and "execução real desligada" in f.get("reason", "") for f in feed)


def test_tempo_maximo_no_token_conta_da_compra(tmp_path):
    """0.32.456 (pedido do dono): "tempo máximo no token" é o limite total desde a compra, não minutos extras depois do BOOST."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "name": "GTA VI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_ext_on=True, pump_bm_ext_grow_pct=10, pump_bm_ext_stop_pct=25,
                         pump_bm_ext_max_min=2, pump_bm_hold_profit_on=False, pump_bm_trail_start=500, pump_bm_partial_on=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    p = [p for p in pf.positions() if p["mint"] == M][0]
    assert p["max_hold_s"] == 120 and p["hold_why"] == "tempo máximo no token (2 min)"
    pf.bm_growth_hook = lambda m, t: 80.0                       # compras crescendo não seguram além do tempo máximo
    open_t = p["open_t"]
    assert [x for x in pf.positions() if x["mint"] == M] and not pf.check_timeouts(open_t + 100)
    pf.check_timeouts(open_t + 121)                             # 2 min depois da compra, ainda dentro do BOOST: vende
    assert not [x for x in pf.positions() if x["mint"] == M]
    tr = [t for t in pf.trades(50) if t.get("mint") == M][0]
    assert tr["reason"].startswith("tempo máximo no token")
    assert BoostMig.rules(cfg(pump_bm_ext_on=False, pump_bm_hold_profit_on=False, pump_bm_sg_after=False, pump_bm_ext_max_min=1,
                              pump_bm_exit_pct=90), {"t0": now - 10}, now)["max_hold_s"] == 60


def test_queda_de_uma_vez_marca_o_dev_mesmo_sem_preco_da_dexscreener():
    """0.32.457 (pedido do dono): tokens que caíram −70% a −95% de uma vez e o DEV não foi para a lista de scam. (a) sem a
    DexScreener o acompanhamento usa a cotação da Jupiter; (b) contagem de compras velha não entra; (c) perda da nossa posição
    de −70% ou pior até 10 min depois da migração marca o DEV."""
    now = 3_000_000.0
    tk = {M: {"bm_px": 1.0, "bm_px_t": now - 5, "vol": {"buys_m5": 50, "sells_m5": 10}, "vol_t": now - 300}}

    class S(Svc):
        async def _fetch_prices(self, *a, **k):
            return None

    bm = BoostMig(S(tk), clock=lambda: now)
    b = pronto(bm, M, now - 60, now)
    run(bm._track(now))
    assert b["track"]["n"] == 1 and not b.get("buys_hist")           # preço da Jupiter; compras de 5 min atrás ficam fora
    tk[M].update(bm_px=0.1, bm_px_t=now + 20)
    run(bm._track(now + 20))
    bm.scam_mark(now + 20)
    assert DEV in bm.scam_devs and "full dump" in bm.scam_devs[DEV]["why"]
    bm2 = BoostMig(Svc({}), clock=lambda: now)
    pronto(bm2, M, now - 60, now)
    assert not bm2.scam_from_loss(M, -50.0, now, now)                 # perda menor que 70%: não marca
    assert not bm2.scam_from_loss(M, -90.0, now + 3600, now)          # 1 h depois da migração: não marca
    assert bm2.scam_from_loss(M, -90.0, now + 120, now)
    assert "queda de -90%" in bm2.scam_devs[DEV]["why"] and DEV in bm2.dirty_devs
    assert not bm2.scam_from_loss(M, -95.0, now + 130, now)           # já marcado por esse token


def test_real_que_segue_a_ficticia_mede_positivo_negativo_e_melhor_pior(tmp_path):
    """0.32.463 (dono, 25/11: REAL do BOOST com "sem medição"): a posição vem como cópia da memória; a REAL que segue a
    fictícia passou a ser gravada a cada leitura, com o tempo no positivo × negativo e o melhor/pior momento."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_ext_on=False, pump_bm_sg_after=False, pump_real_mirror=False, pump_bm_no_stop=True,
                         pump_bm_partial_on=False, pump_bm_trail_start=500)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    f = [p for p in pf.positions() if p["mint"] == M][0]
    pf._save_pos(dict(f, id="real-1", real=True, wallet="manual"))
    ref = float(f.get("trader_px") or f.get("trader_price") or f["price_in"])
    for i, px in enumerate((ref * 1.3, ref * 0.5, ref * 1.1)):
        pf.tokens[M].update(price=px, last_t=now + 2 + i)
        pf._check_stops(M, now + 2 + i)
    r = [p for p in pf.positions() if p["id"] == "real-1"][0]
    assert pf.sign_out(r) and pf.sign_out(r)["trocas"] >= 1
    assert r["best_pct"] > 0 > r["worst_pct"]


def test_trade_real_antigo_usa_a_medicao_da_ficticia_par():
    fic = {"id": 7, "mint": M, "real": False, "best_pct": 23.0, "worst_pct": -21.9, "sinal": {"pos_s": 83, "neg_s": 20}, "closed_at": "2026-11-25T22:34:54+00:00"}
    real = {"id": 8, "mint": M, "real": True, "sim_id": None, "closed_at": "2026-11-25T22:34:55+00:00"}
    row = PumpHub._bm_twin_fill({"best_pct": None, "worst_pct": None, "sinal": None}, real, [real, fic])
    assert row["best_pct"] == 23.0 and row["sinal"]["pos_s"] == 83 and row["medido_por"] == "fictícia"
    longe = dict(real, closed_at="2026-11-25T23:34:55+00:00")
    assert "medido_por" not in PumpHub._bm_twin_fill({"best_pct": None, "sinal": None}, longe, [longe, fic])


def test_real_segue_a_ficticia_desligado_sai_pelos_stops_dela(tmp_path):
    """0.32.569 (pedido do dono, 30/11: "a saída da REAL deve ser pelas regras de stop, não exatamente igual à fictícia"): com
    "REAL segue a fictícia" desligado, a fictícia sair não vende a REAL; a REAL sai pelos stops do BOOST no preço dela."""
    pf = _pf(tmp_path)
    pf.role = "admin"
    now = time.time()
    pf.tokens[M] = {"price": 1e-6, "last_t": now, "symbol": "GTAVI", "pool": "pumpswap"}
    for k, v in vars(cfg(pump_bm_on=True, pump_bm_sol=0.05, pump_bm_real=True, pump_real_mirror=False, pump_auto_real=False,
                         pump_bm_no_stop=False, pump_bm_stop_pct=20, pump_bm_partial_on=False, pump_bm_ext_on=False,
                         pump_bm_sg_after=False, pump_bm_trail_start=500, pump_bm_real_follow=False)).items():
        setattr(pf.cfg, k, v)
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    pronto(bm, M, now - 60, now)
    run(PumpHub._bm_user(types.SimpleNamespace(bm=bm), "u1", pf, now))
    it = pf._rq.get_nowait()[1]

    class Real:
        async def buy(self, mint, amt, other=False):
            return {"ok": True, "sol_spent": 0.05, "tokens": 40000, "signature": "sig"}   # REAL pagou 1,25e-6

        def today_loss(self, trades):
            return 0.0
    pf.real = Real()
    run(pf._real_buy_run(it))
    rp = [p for p in pf.positions() if p["mint"] == M and p.get("real")][0]
    sp = [p for p in pf.positions() if p["mint"] == M and not p.get("real")][0]
    assert not pf.bm_follows_sim(rp)
    vendas = []
    pf._real_sell = lambda p, frac, why: vendas.append((p["id"], why)) or True
    pf._sell(sp, 1.0, 1.1e-6, "stop móvel (teste)", now + 2)            # a fictícia saiu: a REAL fica
    assert not [p for p in pf.positions() if p["id"] == sp["id"]] and not vendas
    pf.tokens[M].update(price=0.9e-6, last_t=now + 5)                  # −28% para a REAL (pagou 1,25e-6): stop de 20% dela
    pf._check_stops(M, now + 5)
    assert vendas and vendas[0][0] == rp["id"]
