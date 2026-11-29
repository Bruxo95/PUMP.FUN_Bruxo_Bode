"""0.32.151: Ajustes de Abas de trades compara com outro usuário (só leitura, só admin, sem opções da real)."""
from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)


def test_peer_config_read_only_without_real(env):
    c, hub = env["c"], env["hub"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    c.post("/api/pump/settings", json={"pump_stop_pct": 33, "pump_real_max_sol": 0.7}, headers=B)
    r = c.post("/api/pump/config/peer", json={"user": UB, "keys": ["pump_stop_pct", "pump_real_max_sol", "nao_existe"]}, headers=A).json()
    assert r["valores"] == {"pump_stop_pct": 33}                      # a real e o que não existe ficam fora
    assert hub.engines[UA].cfg.pump_stop_pct != 33                    # só leitura
    assert c.post("/api/pump/config/peer", json={"user": UA, "keys": ["pump_stop_pct"]}, headers=A).json()["error"]
    # 0.32.565: comparar com usuário comum é recusado (o admin não recebe a configuração dele); o comum compara com admins
    c.post(f"/api/admin/users/{UB}", json={"role": "user"}, headers=A)
    assert "admin" in c.post("/api/pump/config/peer", json={"user": UB, "keys": ["pump_stop_pct"]}, headers=A).json()["error"]
    rb = c.post("/api/pump/config/peer", json={"user": UA, "keys": ["pump_stop_pct"], "reais": 1, "tela": "boost"}, headers=B).json()
    assert "valores" in rb and "reais" not in rb and "pessoais" not in rb
    assert [u["user_id"] for u in c.get("/api/pump/config/share-targets", headers=B).json()["users"]] == [UA]
    assert c.get("/api/pump/config/share-targets?cmp=1", headers=A).json()["users"] == []


def test_peer_config_tela_boost(env):
    """0.32.440: Copiar tela BOOST — o servidor escolhe as opções do BOOST; fica fora a REAL e o que vale para o servidor todo."""
    c = env["c"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    c.post("/api/pump/settings", json={"pump_bm_stop_pct": 41, "pump_bmr_stop_pct": 22}, headers=B)
    r = c.post("/api/pump/config/peer", json={"user": UB, "tela": "boost", "keys": ["pump_stop_pct"]}, headers=A).json()
    v = r["valores"]
    assert v["pump_bm_stop_pct"] == 41 and v["pump_bmr_stop_pct"] == 22
    assert "pump_stop_pct" not in v                                   # só opções do BOOST
    assert all(k.startswith(("pump_bm_", "pump_bmr_")) for k in v)
    assert "pump_bm_real" not in v and "pump_bm_real_follow" not in v # ligar a REAL é de cada um
    assert "pump_bm_hist_min" not in v and "pump_bm_sybil_on" not in v  # valem para o servidor todo


def test_peer_config_shows_real_switches_read_only(env):
    """0.32.455: a comparação mostra as chaves REAL da outra conta só como ligada/desligada; valores da REAL continuam fora."""
    c, hub = env["c"], env["hub"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    c.post("/api/pump/settings", json={"pump_real_mirror": False, "pump_real_max_sol": 0.7}, headers=B)
    r = c.post("/api/pump/config/peer", json={"user": UB, "keys": ["pump_copy_enabled", "pump_real_mirror"], "reais": 1}, headers=A).json()
    assert "pump_real_mirror" not in r["valores"] and r["reais"]["pump_real_mirror"] is False
    assert set(r["reais"]) == set(hub.REAL_VIEW) and all(isinstance(v, bool) for v in r["reais"].values())
    assert "pump_real_max_sol" not in r["reais"]
    assert "reais" not in c.post("/api/pump/config/peer", json={"user": UB, "keys": ["pump_copy_enabled"]}, headers=A).json()


def test_regras_da_real_entram_no_comparar_mas_ligar_continua_de_cada_um(env):
    """0.32.533 (pedido do dono, 28/11): as regras do quadro "Só na REAL" entram no comparar/copiar/aviso; ligar a carteira, o valor
    por compra, o "Espelhar 100%" e as chaves "também na REAL" das telas continuam de cada um."""
    c, hub = env["c"], env["hub"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    c.post("/api/pump/settings", json={"pump_real_exact": True, "pump_real_min_age_min": 7, "pump_real_slippage_pct": 22}, headers=B)
    ks = ["pump_real_exact", "pump_real_min_age_min", "pump_real_slippage_pct", "pump_real_mirror", "pump_real_max_sol",
          "pump_real_enabled", "pump_bm_real", "pump_ex_real_on"]
    v = c.post("/api/pump/config/peer", json={"user": UB, "keys": ks}, headers=A).json()["valores"]
    assert v["pump_real_exact"] is True and v["pump_real_min_age_min"] == 7 and v["pump_real_slippage_pct"] == 22
    assert not {"pump_real_mirror", "pump_real_max_sol", "pump_real_enabled", "pump_bm_real", "pump_ex_real_on"} & set(v)
    assert set(hub.REAL_SHARE) <= set(hub.share_filter(list(hub.REAL_SHARE), False))
    js = open("web/app.js", encoding="utf-8").read()
    assert all(f'"{k}"' in js[js.index("const REAL_SHARE_JS"):js.index("const cfgEq")] for k in hub.REAL_SHARE)   # tela e servidor iguais
