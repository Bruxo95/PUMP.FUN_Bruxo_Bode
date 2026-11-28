"""0.32.518 (pedido do dono, 28/11): desligar a REAL do BOOST todo dia às 20:55 (horário de Berlim)."""
from datetime import datetime

from app import bmcurfew
from app.settings import USER_KEYS


def _t(h, m, d=28):
    return datetime(2026, 11, d, h, m, tzinfo=bmcurfew.TZ).timestamp()


def test_comeca_desligado():
    assert USER_KEYS["pump_bm_real_curfew"][1] is False


def test_desliga_uma_vez_por_dia_as_20_55():
    assert bmcurfew.due(_t(20, 54), True, True, None) is None
    assert bmcurfew.due(_t(20, 55), True, True, None) == "2026-11-28"
    assert bmcurfew.due(_t(21, 10), True, True, "2026-11-28") is None          # já desligou hoje (a pessoa religou)
    assert bmcurfew.due(_t(21, 26), True, True, None) is None                  # fora da janela: reinício tarde não desliga
    assert bmcurfew.due(_t(20, 56, 29), True, True, "2026-11-28") == "2026-11-29"
    assert bmcurfew.due(_t(20, 55), False, True, None) is None                 # opção desligada
    assert bmcurfew.due(_t(20, 55), True, False, None) is None                 # a REAL já está desligada
