"""0.32.590 (pedido do dono, 02/12: "botão de comprar quando estiver observando… regras de stop desativadas por padrão… vai para
posições normal"): o Comprar do cartão do BOOST compra o valor da carteira e a posição nasce com a saída automática desligada."""
import pathlib
import time

from tests.test_api import UA, env, tok  # noqa: F401  (fixture env)

M = "Bmbt".ljust(40, "1") + "pump"


def test_comprar_do_boost_nasce_sem_saida_automatica(env):
    c, hub = env["c"], env["hub"]
    c.get("/api/pump", headers=tok(UA))
    hub.market.tokens[M] = {"price": 1e-6, "symbol": "BTN", "mcap_sol": 30.0}
    r = c.post("/api/pump/manual-buy", json={"mint": M, "target": "sim", "origem": "boost_btn"}, headers=tok(UA)).json()
    assert r.get("ok"), r
    pf = hub.engines[UA]
    p = next(x for x in pf.positions() if x["mint"] == M)
    assert p["manual_exit"] is True and p.get("bm_btn") is True and not p.get("origem")   # posição normal, só a saída desligada
    pf.tokens[M]["price"] = 0.2e-6                                     # −80%: nenhum stop vende
    pf._check_stops(M, time.time())
    assert any(x["mint"] == M for x in pf.positions())
    assert pf.close_position(p["id"], 1.0)["ok"] and not any(x["mint"] == M for x in pf.positions())


def test_cartao_do_boost_tem_o_botao_comprar():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert 'data-orig="boost_btn">Comprar (manual)</button>' in js and 'BUY_ORIG === "boost_btn"' in js
