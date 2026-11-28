"""0.32.518 (pedido do dono, 28/11/2026): "desligar a REAL do BOOST todo dia às 20:55 (horário de Berlim)".
0.32.519: e religar às 08:00 (opção à parte). Religa só a REAL que o horário das 20:55 desligou: se a pessoa desligou à mão
(ou religou e desligou de novo), não religa.

Com a opção ligada, quando o relógio de Berlim passa das 20:55 o "Também na REAL" do BOOST é desligado uma vez por dia.
Posições já abertas seguem e saem pelas regras de saída. Para religar, a pessoa liga de novo na tela. Só funções puras.
"""
from __future__ import annotations

from datetime import datetime, timezone

try:
    from zoneinfo import ZoneInfo
    TZ = ZoneInfo("Europe/Berlin")
except Exception:                                      # sem tzdata: UTC (o Docker tem tzdata)
    TZ = timezone.utc

HORA, MINUTO = 20, 55
JANELA_MIN = 30          # só age entre 20:55 e 21:25: um reinício depois disso não desliga de novo o que a pessoa religou


RELIGA_HORA, RELIGA_MINUTO = 8, 0


def due(now: float, on: bool, real_on: bool, last_day: str | None, hora: int = HORA, minuto: int = MINUTO) -> str | None:
    """Devolve o dia (AAAA-MM-DD de Berlim) se é hora de agir agora (desligar: real_on = REAL ligada; religar: real_on = a
    REAL está desligada pelo horário); senão None."""
    if not on or not real_on:
        return None
    d = datetime.fromtimestamp(now, TZ)
    mins = d.hour * 60 + d.minute - (hora * 60 + minuto)
    day = d.strftime("%Y-%m-%d")
    if 0 <= mins < JANELA_MIN and last_day != day:
        return day
    return None


def berlin_min(now: float) -> int:
    d = datetime.fromtimestamp(now, TZ)
    return d.hour * 60 + d.minute


def panic_on(now: float, on: bool, ini: int, fim: int) -> bool:
    """0.32.521 (modo pânico): True das `ini` às `fim` (minutos do dia em Berlim; passa da meia-noite se fim < ini).
    ini == fim = o dia todo."""
    if not on:
        return False
    m, ini, fim = berlin_min(now), int(ini) % 1440, int(fim) % 1440
    if ini == fim:
        return True
    return ini <= m < fim if ini < fim else (m >= ini or m < fim)


def panic_amount(amt: float, pct: float) -> float:
    """Valor da entrada com `pct`% a menos (10 a 90)."""
    p = max(10.0, min(90.0, float(pct)))
    return round(float(amt) * (1 - p / 100), 6)

