"""Compartilhar configuração (0.31.16 Explorar, 0.31.17 Configurações): vira um convite que a pessoa aceita ou recusa."""
from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)




def test_share_config_section_and_all_without_real_or_telegram(env):
    c, hub = env["c"], env["hub"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.post("/api/pump/settings", json={"pump_copy_sol": 0.3, "pump_stop_pct": 25, "pump_real_max_sol": 0.9, "pump_tg_on": True}, headers=A)
    c.get("/api/pump", headers=B)
    other = hub.engines[UB]
    assert any(u["user_id"] == UB for u in c.get("/api/pump/config/share-targets", headers=A).json()["users"])
    r = c.post("/api/pump/config/share", json={"to": UB, "parte": "Configurações · Cópia", "keys": ["pump_copy_sol", "pump_real_max_sol"]}, headers=A).json()
    assert r["ok"] and r["opcoes"] == 1                                   # nada da carteira real
    r = c.post("/api/pump/config/share", json={"to": UB, "all": True}, headers=A).json()
    of = c.get("/api/pump/config/offers", headers=B).json()["offers"]
    tudo = next(o for o in of if o["parte"] == "toda a configuração")
    # 0.32.533 (pedido do dono): as regras de "Só na REAL" (hub.REAL_SHARE) vão junto; ligar/valor da REAL e Telegram não
    assert not any(("real" in k and k not in hub.REAL_SHARE) or k.startswith(("pump_tg_", "pump_ex_auto_", "pump_ar_")) for k in tudo["nomes"])  # B não é admin
    assert "pump_real_max_sol" not in tudo["nomes"] and "pump_real_mirror" not in tudo["nomes"] and "pump_real_enabled" not in tudo["nomes"]
    c.post(f"/api/pump/config/offers/{tudo['id']}", json={"accept": True}, headers=B)
    assert other.cfg.pump_copy_sol == 0.3 and other.cfg.pump_stop_pct == 25 and other.cfg.pump_real_max_sol != 0.9
    assert not other.cfg.pump_tg_on
    assert any("quer compartilhar" in e["msg"] for e in other.events)
    me = hub.engines[UA]                                                   # quem enviou é avisado e fica no registro
    assert any("aceitou e aplicou seu convite" in e["msg"] for e in me.events)
    assert any(a["user_id"] == UA and a["acao"] == "convite de configuração aceito" for a in env["db"].tables["audit_log"])


def test_admin_copies_user_config_and_sees_trades(env):
    c, hub, db = env["c"], env["hub"], env["db"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.post("/api/pump/settings", json={"pump_copy_sol": 0.3, "pump_stop_pct": 22}, headers=B)
    c.get("/api/pump", headers=A)
    r = c.post(f"/api/admin/users/{UB}/copy-config", json={}, headers=A).json()
    assert r["ok"] and hub.engines[UA].cfg.pump_copy_sol == 0.3 and hub.engines[UA].cfg.pump_stop_pct == 22
    ap = c.get("/api/pump/config/applied", headers=A).json()["applied"]
    assert ap and ap[0]["antes"]["pump_copy_sol"] != 0.3                                  # "ver o que mudou" funciona
    assert not any("aceitou" in e["msg"] for e in hub.engines[UB].events)                  # B não enviou convite
    assert c.post(f"/api/admin/users/{UA}/copy-config", json={}, headers=A).json()["error"]
    assert c.post(f"/api/admin/users/{UB}/copy-config", json={}, headers=B).status_code == 403
    hub.engines[UB]._save_trade({"wallet": "W", "symbol": "WIN", "mint": "M" * 40, "sol_in": 0.1, "pnl_sol": 0.05, "pnl_pct": 50.0,
                                 "reason": "alvo", "real": False})
    t = c.get(f"/api/admin/users/{UB}/trades", headers=A).json()["trades"]
    assert t[0]["token"] == "WIN" and t[0]["pnl_sol"] == 0.05
    assert c.get(f"/api/admin/users/{UA}/trades", headers=B).status_code == 403


