"""0.32.549 (dono, 29/11: "Comparar e deixar igual não faz nada; coloca botão aplicar a opção do Bruxo"): a opção nova do BOOST
(volume mínimo dos migrados) aparece como diferente e salvar o valor da outra pessoa nela funciona; a janela fecha no botão."""
import pathlib

from tests.test_api import UA, UB, env, tok  # noqa: F401


def test_usar_o_valor_da_outra_pessoa_numa_opcao(env):
    c = env["c"]; A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    c.post("/api/pump/settings", json={"pump_bm_mig_vol_usd": 20}, headers=B)
    r = c.post("/api/pump/config/peer", json={"user": UB, "tela": "boost", "reais": 1, "escopo": "boost"}, headers=A).json()
    assert r["valores"]["pump_bm_mig_vol_usd"] == 20
    s = c.post("/api/pump/settings", json={"pump_bm_mig_vol_usd": 20, "_why": "deixou igual (Comparar)"}, headers=A).json()
    assert not s.get("errors") and not s.get("error")
    assert c.get("/api/pump", headers=A).json()["cfg"]["pump_bm_mig_vol_usd"] == 20


def test_botao_no_campo_e_janela_fecha():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert 'data-cxone="' in js and 'closest("[data-cxone]")' in js
    i = js.index('if (a === "go") {'); go = js[i:js.index("return;", i)]
    assert '$("cfgDiff").hidden = true' in go and "cxaApply(CXA.r.dif" in go     # 0.32.551: já abre a confirmação de deixar igual
    assert 'c.querySelectorAll("small").forEach((x) => x.remove())' in js           # rótulo sem a explicação colada


def test_sala_da_pump_sem_hold_guardado():
    h = pathlib.Path("web/sala.html").read_text(encoding="utf-8")
    assert ".box[hidden]{display:none}" in h
    assert "hbx.hidden = !HOOD || !HL.length;" in pathlib.Path("web/sala.js").read_text(encoding="utf-8")
