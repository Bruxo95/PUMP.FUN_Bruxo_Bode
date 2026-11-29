"""0.32.566 (dono, 29/11 22:00: PINKJAK e DOUBT mostravam ENTROU no cartão do BOOST, mas a REAL não comprou — o "Também na
REAL" do BOOST tinha sido desligado pelo horário das 20:55): o cartão diz que a REAL ficou de fora e por quê."""
import time

from tests.test_api import UA, env, tok  # noqa: F401  (fixture env)

M = "Off1".ljust(40, "1") + "pump"


def test_cartao_mostra_real_de_fora_quando_o_boost_real_esta_desligado(env):
    c, hub = env["c"], env["hub"]
    c.get("/api/pump", headers=tok(UA))
    pf = hub.engines[UA]
    now = time.time()
    b = hub.bm.on_migration({"mint": M, "pool": "pump-amm"}, now - 30)
    b["users"] = {UA: {"estado": "entrou", "motivo": "entrou em 9% do BOOST"}}
    pf.cfg.pump_real_enabled, pf.cfg.pump_bm_real, pf.cfg.pump_bm_real_curfew_off = True, False, True
    v = next(x for x in hub.bm_state(pf, UA)["itens"] if x["mint"] == M)
    assert v["sua_real"]["estado"] == "fora" and "20:55" in v["sua_real"]["motivo"]
    pf.cfg.pump_bm_real_curfew_off = False
    v = next(x for x in hub.bm_state(pf, UA)["itens"] if x["mint"] == M)
    assert v["sua_real"]["estado"] == "fora" and "BOOST real desligado" in v["sua_real"]["motivo"]
    pf.cfg.pump_real_enabled = False                                   # quem não usa a REAL não vê o aviso
    v = next(x for x in hub.bm_state(pf, UA)["itens"] if x["mint"] == M)
    assert "sua_real" not in v
