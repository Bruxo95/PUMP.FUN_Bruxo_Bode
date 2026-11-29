"""0.32.565 (pedido do dono, 29/11: "descartei a faixa 'está diferente' e ela continua aparecendo"): o Descartar fica na conta
(servidor) e só volta quando a configuração da OUTRA pessoa mudar; vale para todo usuário, comparando só com admins."""
import pathlib

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)


def test_descartar_a_faixa_fica_na_conta_ate_a_outra_pessoa_mudar(env):
    c = env["c"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.post("/api/pump/settings", json={"pump_stop_pct": 33}, headers=B)            # B (usuário comum) diferente do admin
    q = {"user": UA, "keys": ["pump_stop_pct", "pump_tp_pct"], "escopo": "geral"}
    r = c.post("/api/pump/config/peer", json=q, headers=B).json()                  # o comum compara com o admin
    assert "valores" in r and not r["dif_ok"]                                       # 1ª vez: a faixa aparece
    assert c.post("/api/pump/config/visto", json={**q, "dif_ok": True}, headers=B).json()["ok"] is True
    assert c.post("/api/pump/config/peer", json=q, headers=B).json()["dif_ok"] is True
    c.post("/api/pump/settings", json={"pump_stop_pct": 34}, headers=B)            # mudar a SUA não traz a faixa de volta
    assert c.post("/api/pump/config/peer", json=q, headers=B).json()["dif_ok"] is True
    c.post("/api/pump/settings", json={"pump_tp_pct": 77}, headers=A)              # o admin mudou: volta
    r = c.post("/api/pump/config/peer", json=q, headers=B).json()
    assert r["aviso"] is True and r["dif_ok"] is False


def test_tela_usa_o_descarte_do_servidor_e_todo_usuario():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert "dif_ok: true" in js and "if (r.dif_ok) { bar.hidden = true;" in js
    assert 'localStorage.getItem("pf_cxdif_ok")' not in js
    assert "share-targets?cmp=1" in js and 'if (!ME || ME.view_by) { bar.hidden = true; return; }' in js
