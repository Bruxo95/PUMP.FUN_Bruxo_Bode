"""Base própria da pump.fun (0.21.0): fotos do market cap de cada token novo, rótulo, criadores e mercado."""
import asyncio
import time

from tests.test_api import UA, UB, env, tok  # noqa: F401  (fixture env)

CR = "CreatorGood111111111111111111111111111111"
CR2 = "CreatorRug2222222222222222222222222222222"


def _lab():
    from app.pumpfun import PumpMarket
    from app.tokenlab import TokenLab
    m = PumpMarket()
    return TokenLab(m), m


def _life(lab, m, mint, creator, values, t0, name="", graduate_at=None):
    lab.on_create({"mint": mint, "traderPublicKey": creator, "marketCapSol": 30.0, "symbol": name[:4].upper(),
                   "name": name, "solAmount": 1.0}, t0)
    for i, (mins, mc) in enumerate(zip((1, 5, 15, 60), values)):
        t = t0 + mins * 60 + 1
        assert lab.due(t) == [mint]
        m.tokens.setdefault(mint, {})["mcap_sol"] = mc
        if graduate_at == i:
            m.tokens[mint]["pool"] = "pumpswap"
        lab.observe(t, [mint])
        if graduate_at == i:
            break








def test_creator_history_enters_the_entry_score(tmp_path):
    from tests.test_pump import _pump
    pf = _pump(tmp_path, paid=False)
    mint = "Score".ljust(40, "1") + "pump"
    pf.tokens[mint] = {"creator": CR2, "price": 1e-6}
    pf.market.creator_stats[CR2] = {"tokens": 4, "x2": 0, "rugs": 4}
    score, parts = pf.entry_score("Someone".ljust(44, "1"), mint, 1e-6, 1e-6)
    assert parts["criador"] == 0
    pf.market.creator_stats[CR2] = {"tokens": 4, "x2": 4, "rugs": 0}
    assert pf.entry_score("Someone".ljust(44, "1"), mint, 1e-6, 1e-6)[1]["criador"] == 100


