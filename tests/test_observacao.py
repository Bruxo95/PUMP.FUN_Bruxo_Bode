"""0.32.592 (pedido do dono, 06/12): botão Observar no BOOST e a aba Observação (abaixo de Posições) com cartões de Comprar, Vender e
Remover. A compra de lá nasce sem saída automática (só vende quando ele mandar) e tudo é manual. Sem internet e sem transação."""
import pathlib
import time

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)

M = "Bsrv".ljust(40, "1") + "pump"


def test_observar_comprar_vender_e_remover(env):
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    assert c.post("/api/pump/obs", json={"mint": M, "action": "add"}, headers=tok(UB, "b@x.com")).status_code == 403   # só admin
    hub.market.tokens[M] = {"price": 1e-6, "symbol": "OBS", "mcap_sol": 40.0, "last_t": time.time()}
    assert c.post("/api/pump/obs", json={"mint": M, "symbol": "OBS", "action": "add"}, headers=A).json()["ok"]
    assert c.post("/api/pump/obs", json={"mint": M, "action": "add"}, headers=A).json()["n"] == 1      # não duplica
    hub.market.tokens[M]["price"] = 1.2e-6
    v = c.get("/api/pump/obs", headers=A).json()
    it = v["itens"][0]
    assert it["mint"] == M and it["symbol"] == "OBS" and abs(it["chg_pct"] - 20.0) < 0.01 and it["posicoes"] == []
    r = c.post("/api/pump/manual-buy", json={"mint": M, "target": "sim", "origem": "obs_btn"}, headers=A).json()
    assert r.get("ok"), r
    pf = hub.engines[UA]
    p = next(x for x in pf.positions() if x["mint"] == M)
    assert p["manual_exit"] is True and not p.get("origem")              # vai para Posições como as outras, sem stops
    pf.tokens[M]["price"] = 0.1e-6
    pf._check_stops(M, time.time())
    assert any(x["mint"] == M for x in pf.positions())                    # −90% e nenhuma regra vendeu
    it = c.get("/api/pump/obs", headers=A).json()["itens"][0]
    assert len(it["posicoes"]) == 1 and it["posicoes"][0]["manual_exit"] is True
    assert c.post("/api/pump/close", json={"id": p["id"], "frac": 1}, headers=A).json().get("ok")
    assert not any(x["mint"] == M for x in pf.positions())
    assert c.post("/api/pump/obs", json={"mint": M, "action": "remove"}, headers=A).json()["n"] == 0
    assert c.post("/api/pump/obs", json={"mint": "x;y", "action": "add"}, headers=A).json()["error"]


def test_observacao_fica_salva_e_preco_segue_ao_vivo(env):
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    c.post("/api/pump/obs", json={"mint": M, "symbol": "OBS", "action": "add"}, headers=A)
    saved = env["db"].tables["user_settings"]
    row = next(r for r in saved if r["user_id"] == UA)
    assert any(x["mint"] == M for x in (row.get("settings") or {}).get("_obs", []))
    from app.monitor import SharedMonitor
    mon = SharedMonitor.__new__(SharedMonitor)
    mon.hub = hub
    assert M in SharedMonitor.held(mon)["trader"]                       # entra na leitura de preços


def test_telas_tem_o_botao_observar_e_a_aba():
    html = pathlib.Path("web/app.html").read_text(encoding="utf-8")
    assert 'data-view="observacao"' in html and 'id="navObs"' in html and 'id="tbObs"' in html and 'id="tbBoost"' in html
    assert "<span>Traders</span>" not in html                            # a barra do celular tinha um item quebrado
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert '"👁 Observar", "obsadd"' in js and 'data-orig="obs_btn">Comprar</button>' in js and '"Remover da Observação", "obsrm"' in js
    assert 'btn("Vender", "close", { id: p.id' in js and "+ obsBtn(x) +" in js


def test_cartao_traz_a_analise_do_boost_e_a_evolucao(env):
    """0.32.593 (pedido do dono, 06/12): embaixo do cartão, tudo o que o BOOST analisou e a evolução desde que observou."""
    c, hub = env["c"], env["hub"]
    A = tok(UA)
    c.get("/api/pump", headers=A)
    now = time.time()
    b = hub.bm.on_migration({"mint": M, "pool": "pump-amm", "symbol": "OBS"}, now - 60)
    b.update({"buys_m5": 40, "sells_m5": 12, "serie": [[0, 1e-6], [30, 1.1e-6], [60, 1.2e-6]], "buys_hist": [[now - 30, 30, 10], [now, 40, 12]],
              "creator": "Dev".ljust(44, "1"), "dev_n": 2, "top10_pct": 31.5})
    hub.market.tokens[M] = {"price": 1e-6, "symbol": "OBS", "mcap_sol": 40.0, "last_t": now}
    c.post("/api/pump/obs", json={"mint": M, "action": "add"}, headers=A)
    pf = hub.engines[UA]
    hub.market.tokens[M]["price"] = 1.5e-6
    hub.obs_sample(pf, now + 10)                       # antes de 30 s não grava outra
    hub.obs_sample(pf, now + 40)
    it = c.get("/api/pump/obs", headers=A).json()["itens"][0]
    bm = it["bm"]
    assert bm["buys_m5"] == 40 and bm["sells_m5"] == 12 and bm["dev_n"] == 2 and bm["top10_pct"] == 31.5 and bm["progress"] > 0
    assert len(bm["serie"]) == 3 and len(bm["buys_hist"]) == 2 and "sua" in bm
    H = it["hist"]
    assert len(H) == 2 and H[-1]["px"] == 1.5e-6 and H[-1]["b"] == 40 and H[-1]["s"] == 12
    c.post("/api/pump/obs", json={"mint": M, "action": "remove"}, headers=A)
    hub.obs_sample(pf, now + 100)
    assert M not in pf.obs_hist                         # saiu da lista = a evolução some da memória
