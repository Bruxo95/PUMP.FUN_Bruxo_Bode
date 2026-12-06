"""Relatório de cada menu dentro do relatório do dia (0.31.9)."""
import time

from tests.test_api import UA, W, env, tok  # noqa: F401  (fixture env)
from tests.test_daily import _iso, _trades




def test_menus_go_into_daily_pdf_ai_and_study(env):
    c, hub = env["c"], env["hub"]
    c.get("/api/pump", headers=tok(UA))
    _trades(hub.engines[UA], time.time())
    r = c.get("/api/pump/daily", headers=tok(UA)).json()
    assert r["report"]["modules"] and any(m["menu"] == "Top traders (cópias)" for m in r["report"]["modules"])
    t = c.get("/api/pump/daily/ai", headers=tok(UA)).text
    assert "Relatório de cada menu" in t and "Top traders (cópias)" in t
    from app.daily import study
    rep = {"dia": "2026-10-20", "pnl_sol": -0.1, "suggestions": [],
           "modules": [{"menu": "Explorar", "sugestoes": [{"area": "lógica", "tipo": "menu:Explorar:x", "titulo": "Explorar: x", "texto": "t", "base": 5}]}]}
    st = study([rep, {**rep, "dia": "2026-10-21"}])
    assert st["recurring"][0]["tipo"] == "menu:Explorar:x" and st["recurring"][0]["dias"] == 2 and st["recurring"][0]["titulo"] == "Explorar: x"
