"""0.32.481 (pedido do dono, 27/11): as regras do BOOST ficam salvas por usuário depois de um deploy (reinício), e a comparação
de configurações só avisa quando a configuração da OUTRA pessoa muda; descartar fica guardado na conta, não no navegador."""
import httpx
from fastapi.testclient import TestClient

from tests.test_api import SB, SECRET, UA, UB, _flush, env, net_handler, tok  # noqa: F401  (fixture env)


def _restart(env):
    from app.api import create_app
    from app.auth import Auth
    from app.crypto import SecretBox
    from app.hub import PumpHub
    _flush(env["hub"])
    http = httpx.AsyncClient(transport=httpx.MockTransport(net_handler))
    hub2 = PumpHub(env["cfg"], http, env["db"], SecretBox(env["cfg"].encryption_key))
    return TestClient(create_app(hub2, Auth(SB, "anon", http, SECRET), env["cfg"])), hub2


def test_regras_do_boost_sobrevivem_ao_deploy_por_usuario(env):
    c = env["c"]
    A, B = tok(UA), tok(UB, "b@x.com")
    rA = c.post("/api/pump/settings", json={"pump_bm_sol": 0.13, "pump_bm_stop_pct": 41, "pump_bmr_on": True,
                                            "pump_bmr_trail_dist": 5, "pump_bm_ext_on": False}, headers=A).json()
    assert not rA.get("errors")
    c.post("/api/pump/settings", json={"pump_bm_sol": 0.07, "pump_bm_stop_pct": 22}, headers=B)
    c2, _ = _restart(env)                                                  # "deploy": servidor novo lendo do banco
    a = c2.get("/api/pump", headers=A).json()["cfg"]
    b = c2.get("/api/pump", headers=B).json()["cfg"]
    assert (a["pump_bm_sol"], a["pump_bm_stop_pct"], a["pump_bmr_on"], a["pump_bmr_trail_dist"], a["pump_bm_ext_on"]) == (0.13, 41, True, 5, False)
    assert (b["pump_bm_sol"], b["pump_bm_stop_pct"]) == (0.07, 22)        # cada conta com a sua


def test_aviso_so_quando_a_outra_pessoa_muda_e_descartar_fica_na_conta(env):
    c, db = env["c"], env["db"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    c.post("/api/pump/settings", json={"pump_bm_stop_pct": 41}, headers=B)
    q = {"user": UB, "tela": "boost", "reais": 1, "escopo": "boost"}
    r = c.post("/api/pump/config/peer", json=q, headers=A).json()
    assert r["aviso"] is False                                             # 1ª vez: guarda em silêncio, mesmo com diferenças
    assert c.post("/api/pump/config/peer", json=q, headers=A).json()["aviso"] is False   # "logar de novo" não avisa
    c.post("/api/pump/settings", json={"pump_bm_stop_pct": 35}, headers=B)              # a outra pessoa mudou
    r = c.post("/api/pump/config/peer", json=q, headers=A).json()
    assert r["aviso"] is True and {"k": "pump_bm_stop_pct", "de": 41, "para": 35} in r["mudou"]
    antes = dict(env["hub"].engines[UA].cfg.user_dict())
    assert c.post("/api/pump/config/visto", json=q, headers=A).json()["ok"] is True     # descartar
    assert env["hub"].engines[UA].cfg.user_dict() == antes                               # não mexe na sua configuração
    assert c.post("/api/pump/config/peer", json=q, headers=A).json()["aviso"] is False
    c2, _ = _restart(env)                                                  # depois de um deploy continua descartado
    assert c2.post("/api/pump/config/peer", json=q, headers=A).json()["aviso"] is False
    c2.post("/api/pump/settings", json={"pump_bm_stop_pct": 30}, headers=B)              # nova alteração: avisa de novo
    assert c2.post("/api/pump/config/peer", json=q, headers=A).json()["aviso"] is True
    assert c2.post("/api/pump/config/visto", json={"escopo": "x", "user": UB}, headers=A).json()["error"]
    assert c2.post("/api/pump/config/visto", json=q, headers=B).json()["error"]          # com você mesmo, não


def test_valor_por_entrada_e_mudar_o_valor_sao_pessoais(env):
    """0.32.488 (pedido do dono): valor por entrada e "mudar o valor depois de alguns trades" do BOOST não são comparados nem
    copiados, e mudar só eles não acende o aviso."""
    c = env["c"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    q = {"user": UB, "tela": "boost", "reais": 1, "escopo": "boost"}
    r = c.post("/api/pump/config/peer", json=q, headers=A).json()
    v = r["valores"]
    assert not [k for k in v if k in ("pump_bm_sol", "pump_bmr_sol") or k.startswith(("pump_bm_step_", "pump_bmr_step_"))]
    assert "pump_bm_stop_pct" in v
    c.post("/api/pump/settings", json={"pump_bm_sol": 0.31, "pump_bm_step_on": True, "pump_bm_step_pct3": -25,
                                       "pump_bmr_sol": 0.2}, headers=B)
    r = c.post("/api/pump/config/peer", json=q, headers=A).json()
    assert r["aviso"] is False
    # 0.32.512 (dono, 28/11): não copia nem avisa, mas vem à parte para a tela mostrar "valor diferente do dele"
    assert r["pessoais"] == {"pump_bm_sol": 0.31, "pump_bmr_sol": 0.2}



def test_sem_aviso_quando_a_sua_ja_e_identica(env):
    """0.32.509 (caso do dono, 28/11): a outra pessoa mudou, mas a sua configuração já está igual à dela: o aviso não aparece."""
    c = env["c"]
    A, B = tok(UA), tok(UB, "b@x.com")
    c.get("/api/pump", headers=A)
    c.get("/api/pump", headers=B); c.post(f"/api/admin/users/{UB}", json={"role": "admin"}, headers=A)   # 0.32.565: só se compara com admin
    q = {"user": UB, "tela": "boost", "reais": 1, "escopo": "boost"}
    c.post("/api/pump/config/peer", json=q, headers=A)                    # 1ª vez: guarda em silêncio
    c.post("/api/pump/settings", json={"pump_bm_stop_pct": 33}, headers=B)
    c.post("/api/pump/settings", json={"pump_bm_stop_pct": 33}, headers=A)  # você já fez igual
    r = c.post("/api/pump/config/peer", json=q, headers=A).json()
    assert r["aviso"] is False
    c.post("/api/pump/settings", json={"pump_bm_stop_pct": 31}, headers=B)  # nova diferença: avisa
    assert c.post("/api/pump/config/peer", json=q, headers=A).json()["aviso"] is True


def test_opcao_nova_na_comparacao_nao_e_mudanca(env):
    """0.32.543 (dono, 29/11: o aviso listou 44 opções "— → ON" que a outra pessoa não mudou): opção que não estava na foto
    anterior só entrou na comparação; não acende o aviso nem aparece em "o que mudou"."""
    import asyncio
    c, hub = env["c"], env["hub"]
    c.get("/api/pump", headers=tok(UA))
    pf = hub.engines[UA]
    pf.cmp_seen = {"boost:" + UB: {"sig": "velha", "t": 1, "v": {"pump_bm_stop_pct": 40}}}
    out = {"user_id": UB, "valores": {"pump_bm_stop_pct": 40, "pump_bm_novo_x": True}}
    asyncio.run(hub._cmp_seen(UA, "boost", out, False))
    assert out["aviso"] is False and "mudou" not in out
    out = {"user_id": UB, "valores": {"pump_bm_stop_pct": 35, "pump_bm_novo_x": True}}
    asyncio.run(hub._cmp_seen(UA, "boost", out, False))
    assert out["aviso"] is True and [m["k"] for m in out["mudou"]] == ["pump_bm_stop_pct"]
