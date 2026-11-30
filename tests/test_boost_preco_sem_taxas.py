"""0.32.578 (dono, 30/11 21:12: "taxas, aluguel etc. não podem interferir no preço na hora de compra e venda e no %; verifique todo
o BOOST"): no BOOST o % dos stops é só preço (preço de agora ÷ preço de mercado da entrada) e o preço é o do pool, o mesmo da
entrada. Sem internet."""
import time

from app.pumpfun import PumpFun

M = "Tx11".ljust(40, "1") + "pump"


def _pf():
    import types
    pf = PumpFun.__new__(PumpFun)
    pf.market = types.SimpleNamespace(tokens={})
    return pf


def test_percentual_do_boost_e_so_preco():
    pf = _pf()
    real = {"origem": "boostmig", "real": True, "mint": M, "px_pago": 4.0e-7, "price_in": 1.0e-6, "sol_in": 0.0025,
            "aluguel_sol": 0.0015, "tokens": 2463, "tokens_left": 2463}
    assert abs(pf._chg_pct(real, 4.4e-7) - 10.0) < 1e-9                 # +10% de preço = +10%, sem taxa nem aluguel
    fic = {"origem": "boostmig", "mint": M, "trader_px": 4.0e-7, "price_in": 4.06e-7}
    assert abs(pf._chg_pct(fic, 4.0e-7)) < 1e-9                         # no preço da decisão = 0%, não −3%
    fic.pop("trader_px")
    assert abs(pf._chg_pct(fic, 4.06e-7)) < 1e-9                        # sem os preços de mercado, usa o price_in


def test_boost_usa_o_preco_do_pool_se_estiver_fresco():
    pf = _pf()
    p = {"origem": "boostmig", "mint": M}
    pf.tokens[M] = {"price": 5.0e-7, "bm_px": 4.2e-7, "bm_px_t": time.time()}
    assert pf._bm_px(p, 5.0e-7) == 4.2e-7
    pf.tokens[M]["bm_px_t"] = time.time() - 10                           # velho: usa o outro leitor
    assert pf._bm_px(p, 5.0e-7) == 5.0e-7
    assert pf._bm_px({"origem": "explorar", "mint": M}, 5.0e-7) == 5.0e-7   # outras abas: como antes


def test_regra_no_claude_md():
    txt = open("CLAUDE.md", encoding="utf-8").read()
    assert "taxas, aluguel e rede nunca entram no preço" in txt


def test_preco_de_mercado_da_real_do_boost_e_o_do_pool_na_confirmacao():
    """0.32.579 (CATEPAW): o preço de entrada da REAL do BOOST não depende mais da taxa de rede estimada."""
    src = open("app/pumpfun.py", encoding="utf-8").read()
    assert 'p["px_pago"] = float(tkf["bm_px"])' in src and '"px_pago": p.get("px_pago"), "aluguel_sol"' in src
    assert PumpFun._pct_lbl({"origem": "boostmig"}) == "pelo preço" and PumpFun._pct_lbl({}) == "líquido"


def test_resultado_de_agora_nao_nasce_negativo_pelo_aluguel():
    """0.32.579 (dono, CATEPAW 30/11: "entrou com −65% na hora da compra"): o aluguel volta no fechamento; fica fora da base
    do % e conta no valor de agora."""
    src = open("app/pumpfun.py", encoding="utf-8").read()
    assert 'val + al - p["sol_in"]' in src and 'p["pnl_now_sol"] / base * 100' in src
    assert src.count('"pnl_pct": round(pnl / (self._cost(p) or p["sol_in"]) * 100, 2)') == 2
