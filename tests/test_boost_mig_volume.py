"""0.32.543 (pedido do dono, 29/11, caso HAKIMI: "porque entrou se o volume era baixo"; "mínimo de minutos de migração"):
regras novas dos tokens que MIGRARAM — volume mínimo em SOL no pool no último minuto (lido da blockchain) e idade mínima do
token na hora da migração. Tudo sem internet e sem transação."""
import asyncio
import time

from app.boostmig import BoostMig
from app.settings import BM_REAL_RULES, USER_KEYS
from tests.test_boostmig import DEV, Svc, cfg, pronto  # noqa: F401

M = "Vol1".ljust(40, "1") + "pump"


def test_volume_minimo_no_pool_para_migrados():
    now = time.time()
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 35, now)
    assert bm.decide(cfg(), b, now, set(), 0)[0] == "entrar"                       # padrão 0 = sem limite
    assert bm.decide(cfg(pump_bm_mig_vol_usd=5000), b, now, set(), 0) == ("esperar", "volume no pool: aguardando a 1ª leitura do pool")
    b["q_last"] = 80.0
    b["volq"] = [[now - 400, 50.0], [now - 240, 10.0], [now - 40, 1.5], [now - 10, 2.0]]   # 0.32.551: 5 min; o de 6 min atrás não conta
    assert BoostMig.pool_vol(b, now) == 13.5
    bm.svc.sol_usd = 0
    assert bm.decide(cfg(pump_bm_mig_vol_usd=5000), b, now, set(), 0) == ("esperar", "volume no pool: aguardando o preço do SOL")
    bm.svc.sol_usd = 200.0                                                             # 13,5 SOL × US$ 200 = US$ 2.700
    assert bm.pool_vol_usd(b, now) == 2700.0
    assert bm.decide(cfg(pump_bm_mig_vol_usd=5000), b, now, set(), 0) == ("esperar", "volume no pool US$ 2.700 de US$ 5.000 nos últimos 5 min")
    assert bm.decide(cfg(pump_bm_mig_vol_usd=2500), b, now, set(), 0)[0] == "entrar"
    assert bm.view(b)["vol_pool_usd"] == 2700.0                                       # vai para a lista e os cartões


def test_volume_vem_das_leituras_do_saldo_de_sol_do_pool():
    """Cada leitura do pool (a cada 1,5 s) soma quanto o saldo de SOL do pool mudou (compra põe, venda tira)."""
    now = [1_000_000.0]
    bm = BoostMig(Svc({}), clock=lambda: now[0])
    b = pronto(bm, M, now[0] - 20, now[0])
    b["vaults"] = {"base": "B", "quote": "Q", "bd": 6, "qd": 9}
    saldos = iter([(1_000_000_000_000, 80_000_000_000), (990_000_000_000, 81_000_000_000), (995_000_000_000, 80_500_000_000)])

    async def rpc(keys, enc):
        ba, qa = next(saldos)
        return [ba, qa]
    bm._rpc = rpc
    import app.boostmig as bmod
    old = bmod.vault_amount
    bmod.vault_amount = lambda v: v
    try:
        for _ in range(3):
            asyncio.run(bm._pool_prices(now[0]))
            now[0] += 2
    finally:
        bmod.vault_amount = old
    assert b["q_last"] == 80.5 and BoostMig.pool_vol(b, now[0]) == 1.5              # +1 SOL (compra) e −0,5 SOL (venda)


def test_idade_minima_na_migracao():
    now = time.time()
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 35, now)
    b["born_t"] = b["t0"] - 179                                                     # migrou com 2 min 59 s de vida
    assert bm.decide(cfg(), b, now, set(), 0)[0] == "entrar"
    assert bm.decide(cfg(pump_bm_mig_age_min_min=5), b, now, set(), 0) == ("fora", "migrou com 3.0 min de vida (mínimo 5 min)")
    assert bm.decide(cfg(pump_bm_mig_age_min_min=2), b, now, set(), 0)[0] == "entrar"
    b.pop("born_t")
    assert bm.decide(cfg(pump_bm_mig_age_min_min=5), b, now, set(), 0) == ("esperar", "aguardando a idade do token (criação)")


def test_opcoes_comecam_desligadas_e_tem_versao_da_real():
    for k in ("mig_vol_usd", "mig_age_min_min"):
        assert USER_KEYS["pump_bm_" + k][1] == 0.0 and k in BM_REAL_RULES and USER_KEYS["pump_bmr_" + k][1] == 0.0
    html = open("web/app.html", encoding="utf-8").read()
    assert 'data-cfg="pump_bm_mig_vol_usd"' in html and 'data-cfg="pump_bm_mig_age_min_min"' in html


def test_analise_das_carteiras_para_quando_o_token_e_descartado(tmp_path):
    """0.32.551 (pedido do dono): token descartado do BOOST (fora para todo mundo) não gasta mais a Alchemy."""
    from tests.test_boostmig import Svc, _pf
    from app.hub import PumpHub
    pf = _pf(tmp_path)
    now = time.time()
    bm = BoostMig(Svc(pf.tokens), clock=lambda: now)
    b = bm.on_migration({"mint": M, "pool": "pump-amm"}, now - 30)
    hub = PumpHub.__new__(PumpHub)
    hub.bm, hub.system_keys, hub.engines = bm, {"alchemy_api_key": "k" * 20}, {"u1": pf}

    async def go():
        parada = asyncio.Event()

        async def analise():
            try:
                await asyncio.sleep(30)
            finally:
                parada.set()
        st = hub.sybil_state()
        st["rodando"], st["fase"] = M, "a"
        st["task"] = asyncio.create_task(analise())
        await asyncio.sleep(0)
        b["sybil_want"] = now
        b["users"] = {"u1": {"estado": "esperar", "motivo": "observando", "real": {"estado": "esperar"}}}
        PumpHub.sybil_tick(hub, now)
        assert st["rodando"] == M                                             # ainda no páreo: continua
        b["users"]["u1"]["estado"] = "fora"
        PumpHub.sybil_tick(hub, now)
        assert st["rodando"] == M                                             # a REAL ainda espera
        b["users"]["u1"]["real"]["estado"] = "fora"
        PumpHub.sybil_tick(hub, now)
        await asyncio.wait_for(parada.wait(), 1)
        assert st["rodando"] is None and b["sybil"]["parado"] and "descartado" in b["sybil"]["motivo"]
        PumpHub.sybil_tick(hub, now)
        assert st["rodando"] is None                                          # não volta para a fila
    asyncio.run(go())
