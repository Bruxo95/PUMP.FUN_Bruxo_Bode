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


def test_religar_as_8_so_o_que_o_horario_desligou():
    """0.32.519 (pedido do dono, 28/11): religa às 08:00 (Berlim), uma vez por dia, só se foi o horário das 20:55 que desligou."""
    assert USER_KEYS["pump_bm_real_wake"][1] is False and USER_KEYS["pump_bm_real_curfew_off"][1] is False
    h, m = bmcurfew.RELIGA_HORA, bmcurfew.RELIGA_MINUTO
    assert (h, m) == (8, 0)
    assert bmcurfew.due(_t(7, 59, 29), True, True, None, h, m) is None
    assert bmcurfew.due(_t(8, 0, 29), True, True, None, h, m) == "2026-11-29"
    assert bmcurfew.due(_t(8, 10, 29), True, True, "2026-11-29", h, m) is None
    assert bmcurfew.due(_t(8, 0, 29), True, False, None, h, m) is None         # desligada à mão: não religa
    assert bmcurfew.due(_t(8, 0, 29), False, True, None, h, m) is None         # opção desligada


def test_modo_panico():
    """0.32.521 (pedido do dono, 28/11): no horário escolhido (padrão 16:55 → 08:00, Berlim) a entrada do BOOST vai com 70% a menos."""
    assert USER_KEYS["pump_bm_panic_on"][1] is False and USER_KEYS["pump_bm_panic_pct"][1] == 70
    ini, fim = USER_KEYS["pump_bm_panic_ini"][1], USER_KEYS["pump_bm_panic_fim"][1]
    assert (ini, fim) == (16 * 60 + 55, 8 * 60)
    assert bmcurfew.panic_on(_t(16, 54), True, ini, fim) is False
    assert bmcurfew.panic_on(_t(16, 55), True, ini, fim) is True
    assert bmcurfew.panic_on(_t(3, 0, 29), True, ini, fim) is True          # passa da meia-noite
    assert bmcurfew.panic_on(_t(8, 0, 29), True, ini, fim) is False
    assert bmcurfew.panic_on(_t(18, 0), False, ini, fim) is False           # desligado
    assert bmcurfew.panic_on(_t(12, 0), True, 600, 780) is True and bmcurfew.panic_on(_t(14, 0), True, 600, 780) is False
    assert bmcurfew.panic_amount(0.13, 70) == 0.039 and bmcurfew.panic_amount(0.1, 5) == 0.09   # mínimo 10%
