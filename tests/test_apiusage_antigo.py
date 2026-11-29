"""0.32.545 (dono, 29/11: "o painel diz 99% do Helius e no Helius usei só 88 mil"): o que foi contado no mês antes de separar
por chave não é uma chave nem um limite: aparece sem %, não soma e não vira "a chave mais usada" no topo do BOOST."""
import time
from datetime import datetime, timezone

from app.api import api_limite
from app.apiusage import Usage


def test_contado_antes_de_separar_por_chave_nao_conta_no_limite():
    u, now = Usage(), time.time()
    mes = datetime.fromtimestamp(now, timezone.utc).strftime("%Y-%m")
    u.month[(mes, "Helius (RPC da Solana)", None)] = 986_657            # antes de separar por chave
    u.month[(mes, "Helius (RPC da Solana)", "aadf44c2")] = 52_721
    rows = u.view(now=now)
    velho = next(r for r in rows if r.get("antigo"))
    assert velho["pct_mes"] is None and velho["pct_projecao"] is None and "não é uma chave" in velho["chave"]
    h = next(x for x in api_limite(rows) if x["api"] == "Helius")
    assert h["pct_mes"] < 10                                              # a chave de verdade (5%), não 99%
