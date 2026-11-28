"""0.32.513 (pedido do dono, 28/11): no topo do BOOST, só CoinGecko e o Helius mais perto do limite."""
from app.api import api_limite


def test_so_coingecko_e_o_helius_mais_usado():
    rows = [{"api": "CoinGecko", "pct_mes": 78, "pct_projecao": 85, "pct_min": 6},
            {"api": "DexScreener", "pct_mes": None, "pct_min": 8},
            {"api": "GeckoTerminal", "pct_min": 83},
            {"api": "Helius (RPC da Solana)", "chave": "a", "pct_mes": 0, "pct_projecao": 0, "pct_min": 3},
            {"api": "Helius (RPC da Solana)", "chave": "b", "pct_mes": 2, "pct_projecao": 9, "pct_min": 1}]
    out = api_limite(rows)
    assert [x["api"] for x in out] == ["CoinGecko", "Helius"]
    assert out[0]["pct_mes"] == 78 and out[0]["pct_projecao"] == 85
    assert out[1]["pct_projecao"] == 9 and out[1]["chaves"] == 2    # a chave mais perto do limite
    assert api_limite([]) == []
