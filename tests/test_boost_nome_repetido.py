"""0.32.561 (pedido do dono, 29/11, CEO "nome repetido — já migrou 2x nas últimas 24 h"): mesmo nome em OUTRO horário pode
entrar se passar nas regras; cópias com o mesmo nome migrando juntas (até `pump_bm_twin_min`) ficam fora e marcam o DEV como
scam, inclusive quando a cópia chega enquanto o primeiro ainda está em observação. Sem internet."""
from app import settings
from app.boostmig import BoostMig
from tests.test_boostmig import Svc, cfg, pronto

A = "Rep1".ljust(40, "1") + "pump"
B = "Rep2".ljust(40, "2") + "pump"
DEV2 = "Dev2".ljust(44, "2")


def test_padrao_novo_nao_bloqueia_nome_repetido_e_ajuste_leva_quem_estava_no_antigo():
    src = open("app/settings.py", encoding="utf-8").read()                  # o conftest põe os padrões antigos nos testes
    assert '"pump_bm_block_repeat": (bool, False, 0, 1)' in src
    assert settings.AJUSTES[6] == {"pump_bm_block_repeat": True, "pump_bmr_block_repeat": True}


def test_mesmo_nome_em_outro_horario_entra_com_o_bloqueio_desligado():
    now = 1_000_000.0
    bm = BoostMig(Svc({}), clock=lambda: now)
    old = pronto(bm, A, now - 3 * 3600, now - 3 * 3600)                # o mesmo nome migrou 3 h antes
    old["t0"] = now - 3 * 3600
    b = pronto(bm, B, now - 60, now, creator=DEV2)
    assert bm.decide(cfg(), b, now, set(), 0)[0] == "fora"                                   # ligado: como antes
    assert bm.decide(cfg(pump_bm_block_repeat=False), b, now, set(), 0)[0] == "entrar"      # desligado (padrão novo): entra


def test_copia_que_chega_durante_a_observacao_tira_o_token_e_marca_o_dev():
    now = 1_000_000.0
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, A, now - 60, now)
    c = cfg(pump_bm_block_repeat=False)
    assert bm.decide(c, b, now, set(), 0)[0] == "entrar"
    pronto(bm, B, now - 20, now, creator=DEV2)                                               # a cópia migra 40 s depois
    est, why = bm.decide(c, b, now, set(), 0)
    assert est == "fora" and "migraram juntos" in why
    bm.scam_mark(now)
    assert A in (bm.scam_devs.get(b["creator"]) or {}).get("mints", {})                      # DEV marcado como scam
