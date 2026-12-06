"""Comparar configuração copiada: usuário X (origem) × usuário Y (copiou) depois da cópia (0.31.34)."""
import time
from datetime import datetime, timezone

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)


def _t(pf, sym, mint, pnl, why="alvo"):
    pf._save_trade({"wallet": "W", "symbol": sym, "mint": mint, "sol_in": 0.1, "pnl_sol": pnl, "pnl_pct": pnl * 1000,
                    "reason": why, "real": False, "opened_at": _iso(time.time() - 60), "closed_at": _iso(time.time() + 5)})


def _iso(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat()






def test_origin_change_creates_update_offer_with_effect(env):
    c, hub, db = env["c"], env["hub"], env["db"]
    import asyncio
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=B)
    assert c.post(f"/api/admin/users/{UB}/copy-config", json={}, headers=A).json()["ok"]   # A usa a config idêntica à de B
    assert asyncio.run(hub.config_watch()) == 0                                            # nada mudou ainda
    c.post("/api/pump/settings", json={"pump_stop_pct": 33}, headers=B)                      # B altera
    assert asyncio.run(hub.config_watch()) == 1
    assert asyncio.run(hub.config_watch()) == 0                                            # não repete a mesma alteração
    of = c.get("/api/pump/config/offers", headers=A).json()["offers"]
    up = [o for o in of if o["tipo"] == "atualizacao"][0]
    assert up["mudou"][0]["k"] == "pump_stop_pct" and up["mudou"][0]["agora"] == 33 and "efeito" in up
    assert any("alterou a configuração" in e["msg"] for e in hub.engines[UA].events)
    c.post(f"/api/pump/config/offers/{up['id']}", json={"accept": False}, headers=A)        # não aplica
    assert hub.engines[UA].cfg.pump_stop_pct != 33 and asyncio.run(hub.config_watch()) == 0
    c.post("/api/pump/settings", json={"pump_stop_pct": 35}, headers=B)                      # mudou de novo: avisa outra vez
    assert asyncio.run(hub.config_watch()) == 1
    up = [o for o in c.get("/api/pump/config/offers", headers=A).json()["offers"] if o["tipo"] == "atualizacao"][0]
    c.post(f"/api/pump/config/offers/{up['id']}", json={"accept": True}, headers=A)         # aplica
    assert hub.engines[UA].cfg.pump_stop_pct == 35 and asyncio.run(hub.config_watch()) == 0


def test_no_update_when_receiver_changed_own_config(env):
    c, hub = env["c"], env["hub"]
    import asyncio
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=B)
    c.post(f"/api/admin/users/{UB}/copy-config", json={}, headers=A)
    c.post("/api/pump/settings", json={"pump_copy_sol": 0.77}, headers=A)                    # A se afastou por conta própria
    c.post("/api/pump/settings", json={"pump_stop_pct": 33}, headers=B)
    assert asyncio.run(hub.config_watch()) == 0


def test_sync_makes_config_identical_to_origin_now(env):
    c, hub = env["c"], env["hub"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=B)
    c.post(f"/api/admin/users/{UB}/copy-config", json={}, headers=A)
    c.post("/api/pump/settings", json={"pump_stop_pct": 44}, headers=A)                      # A ficou diferente
    c.post("/api/pump/settings", json={"pump_copy_sol": 0.5}, headers=B)                     # e B também mudou
    oid = c.get("/api/pump/config/applied", headers=A).json()["applied"][0]["id"]
    r = c.post(f"/api/pump/config/applied/{oid}/sync", json={}, headers=A).json()
    assert r["ok"] and hub.engines[UA].cfg.pump_stop_pct == hub.engines[UB].cfg.pump_stop_pct
    assert hub.engines[UA].cfg.pump_copy_sol == 0.5
    ap = c.get("/api/pump/config/applied", headers=A).json()["applied"]
    assert "idêntica" in ap[0]["parte"] and ap[0]["antes"]["pump_stop_pct"] == 44
    assert c.post(f"/api/pump/config/applied/{oid}/sync", json={}, headers=B).json()["error"]   # só quem recebeu


def test_config_users_lists_who_uses_my_config(env):
    c = env["c"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=B)
    c.post(f"/api/admin/users/{UB}/copy-config", json={}, headers=A)                   # A usa a config de B
    us = c.get("/api/pump/config/users", headers=B).json()["users"]
    assert len(us) == 1 and us[0]["identica"] is True
    c.post("/api/pump/settings", json={"pump_stop_pct": 44}, headers=A)
    us = c.get("/api/pump/config/users", headers=B).json()["users"]
    assert us[0]["identica"] is False and us[0]["mudou"] == 1
    assert c.get("/api/pump/config/users", headers=A).json()["users"] == []







def test_compare_real_mode_uses_only_real_trades():
    """0.31.50: no modo Real a comparação usa só os trades da carteira real das duas contas."""
    from app.compare import compare
    em = "2026-10-27T10:00:00+00:00"
    sim = {"mint": "M" * 40, "symbol": "SIM", "pnl_sol": 1.0, "closed_at": "2026-10-27T11:00:00+00:00", "opened_at": em}
    real = dict(sim, mint="R" * 40, symbol="REAL", pnl_sol=0.02, real=True)
    r = compare({"em": em, "valores": {}}, [sim, real], [], {}, {}, "X", "Y", real=True)
    assert r["real"] is True and r["x"]["trades"] == 1 and r["x"]["pnl_sol"] == 0.02
    assert compare({"em": em, "valores": {}}, [sim, real], [], {}, {}, "X", "Y")["x"]["pnl_sol"] == 1.0
