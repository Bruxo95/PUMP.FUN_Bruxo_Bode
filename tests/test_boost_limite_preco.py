"""0.32.564 (pedido do dono, AdYM 29/11: a REAL pagou +28% acima do preço que o BOOST viu ao decidir e o "stop por tempo sem
trocar" contava pelo preço da decisão, não pelo que ele pagou):
(a) limite de preço da compra REAL pela decisão do BOOST (começa desligado);
(b) o tempo no positivo × negativo (e o stop por tempo) conta pelo preço que você de fato pagou.
Tudo sem internet e sem transação."""
import asyncio
import time

from app.boostmig import BoostMig
from app.jupiter import JupiterWallet as Jupiter
from app.pumpfun import PumpFun, PumpReal
from app.settings import BM_REAL_RULES
from tests.test_boostmig import Svc, cfg, pronto  # noqa: F401
from tests.test_compra_armada import real

M = "Cap1".ljust(40, "1") + "pump"


def test_opcao_comeca_desligada_e_tem_versao_da_real():
    src = open("app/settings.py", encoding="utf-8").read()
    assert '"pump_bm_max_px_pct": (float, 0.0, 0.0, 100.0)' in src and "max_px_pct" in BM_REAL_RULES
    html = open("web/app.html", encoding="utf-8").read()
    assert 'data-cfg="pump_bm_max_px_pct"' in html and "até a 0.32.562" in html
    js = open("web/app.js", encoding="utf-8").read()
    assert '"mig_vol_usd", "max_px_pct"]' in js and '"enter_max_pct", "max_px_pct", "watch_s"' in js


def test_regras_levam_o_preco_maximo_so_com_a_opcao_ligada():
    now = time.time()
    bm = BoostMig(Svc({}), clock=lambda: now)
    b = pronto(bm, M, now - 35, now)
    b["samples"] = [[now - 1, 5e-7]]
    assert "bm_max_px" not in BoostMig.rules(cfg(), b, now)
    r = BoostMig.rules(cfg(pump_bm_max_px_pct=10), b, now)
    assert abs(r["bm_max_px"] - 5.5e-7) < 1e-15 and r["bm_max_px_pct"] == 10 and r["bm_dec_px"] == 5e-7


def test_jupiter_recusa_cotacao_acima_do_limite_e_aperta_a_slippage():
    assert Jupiter.cap_slip({"outAmount": "1000"}, 700, None) == (700, None)
    bps, why = Jupiter.cap_slip({"outAmount": "1000"}, 700, 1100)
    assert bps is None and "acima do limite" in why
    assert Jupiter.cap_slip({"outAmount": "1000"}, 700, 950) == (500, None)      # folga de 5%: slippage cai de 7% para 5%
    assert Jupiter.cap_slip({"outAmount": "1000"}, 300, 900) == (300, None)      # slippage da carteira já menor: fica


def test_compra_real_passa_o_minimo_de_tokens_para_a_jupiter():
    pr, bal, calls = real(), {"tok": 0.0}, []

    async def balances(mint, zero_ok=False):
        return 1.0, bal["tok"]

    async def jup(a, b, amount, bps, min_out=None):
        calls.append((bps, min_out))
        bal["tok"] = 90.0
        return {"ok": True, "status": "confirmada", "signature": "j"}

    async def solc(sig):
        return -0.05
    pr.balances, pr._jup, pr._sol_change = balances, jup, solc
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05, max_px=5.5e-7, cap_pct=10))
    assert r["ok"] and calls == [(1500, int(0.05 / 5.5e-7 * 1e6))]


def test_armada_que_aceita_preco_acima_do_limite_e_descartada():
    pr = real()
    pr._armed_map()[M] = {"raw": "x", "blockhash": "h", "amt": 0.05, "pool": "jupiter", "t": time.time(), "sol": 1.0, "tok": 0.0,
                          "min_out": 10}
    calls, bal = [], {"tok": 0.0}

    async def balances(mint, zero_ok=False):
        return 1.0, bal["tok"]

    async def jup(a, b, amount, bps, min_out=None):
        calls.append(min_out)
        bal["tok"] = 90.0
        return {"ok": True, "status": "confirmada", "signature": "j"}

    async def solc(sig):
        return -0.05
    pr.balances, pr._jup, pr._sol_change = balances, jup, solc
    PumpReal.pool_hint[M] = "pump-amm"
    r = asyncio.run(pr.buy(M, 0.05, max_px=5.5e-7, cap_pct=10))
    assert r["ok"] and r["tentativas"][0]["via"] == "jupiter" and calls and calls[0] > 10


def test_pumpportal_usa_a_margem_do_limite_como_teto_da_slippage():
    pr, calls, bal = real(), [], {"tok": 0.0}

    async def balances(mint, zero_ok=False):
        return 1.0, bal["tok"]

    async def tx(body, gate=None):
        calls.append(body.get("slippage"))
        if gate:
            await gate()
        bal["tok"] = 100.0
        return {"ok": True, "status": "confirmada", "signature": "s"}

    async def solc(sig):
        return -0.05
    pr.balances, pr._tx, pr._sol_change = balances, tx, solc
    PumpReal.pool_hint.pop(M, None)
    r = asyncio.run(pr.buy(M, 0.05, max_px=5.5e-7, cap_pct=4))
    assert r["ok"] and calls == [4], (r, calls)


def test_positivo_negativo_conta_pelo_preco_pago():
    """AdYM: decisão a 4,94e-7, REAL pagou 6,34e-7. Com o preço a 5,5e-7 a posição está NEGATIVA para quem pagou 6,34e-7."""
    p = {"trader_px": 4.94e-7, "px_pago": 6.34e-7, "price_in": 6.5e-7}
    PumpFun._sign_note(p, 5.5e-7, 100.0)
    assert p["sinal"]["up"] is False and p["sinal"]["neg_since"] == 100.0
    q = {"trader_px": 4.94e-7, "price_in": 6.5e-7}                         # sem preço pago (fictícia comum): como antes
    PumpFun._sign_note(q, 5.5e-7, 100.0)
    assert q["sinal"]["up"] is True


def test_limite_corrigido_pela_diferenca_entre_pool_e_jupiter():
    """0.32.575 (dono, 30/11, NAT): a Jupiter cotava 24–26% acima do preço do pool (que o BOOST lê) no mesmo instante; o limite
    de 20% recusava sempre. A armada tem as duas leituras juntas e a razão entre elas corrige o limite."""
    pf = PumpFun.__new__(PumpFun)
    pr = real()
    pf.real = pr
    pr._armed_map()[M] = {"raw": "x", "px": 1.25e-6, "px_sample": 1.0e-6, "t": time.time(), "amt": 0.05, "pool": "jupiter"}
    assert abs(pf._bm_px_gap(M) - 1.25) < 1e-9
    pr._armed_map().pop(M)
    assert abs(pf._bm_px_gap(M) - 1.25) < 1e-9                        # guardada para as novas tentativas
    pr._armed_map()[M] = {"raw": "x", "px": 0.9e-6, "px_sample": 1.0e-6, "t": time.time(), "amt": 0.05, "pool": "jupiter"}
    assert pf._bm_px_gap(M) == 1.0                                     # nunca abaixo de 1×
    src = open("app/pumpfun.py", encoding="utf-8").read()
    assert 'cap_kw = {"max_px": mx * gap' in src and 'pr["px_sample"]' in src


def test_aluguel_da_conta_do_token_fica_fora_do_preco_de_entrada(tmp_path):
    """0.32.577 (dono, Cinna 30/11 20:59: compra REAL de 0,001 SOL "nasceu" em −61% e o stop vendeu num tombo que não existia):
    o aluguel da conta do token (0,0015 SOL, volta no fechamento) não entra no preço de entrada nem no % dos stops."""
    from tests.test_boostmig import _pf, cfg as _cfg
    pf = _pf(tmp_path)
    now = time.time()
    pf.tokens[M] = {"price": 4.1e-7, "last_t": now, "symbol": "CIN", "pool": "pumpswap"}
    for k, v in vars(_cfg(pump_real_mirror=False, pump_auto_real=False)).items():
        setattr(pf.cfg, k, v)

    class Real:
        async def buy(self, mint, amt, other=False, **kw):
            return {"ok": True, "sol_spent": 0.002522, "tokens": 2463.0, "signature": "sig", "conta_nova": True}

        def today_loss(self, trades):
            return 0.0
    pf.real = Real()
    it = {"mint": M, "wallet": "w", "symbol": "CIN", "amt_sol": 0.001, "t": now, "trader_price": 4.1e-7, "origem": "manual"}
    asyncio.run(pf._real_buy_run(it))
    rp = [p for p in pf.positions() if p["mint"] == M and p.get("real")][0]
    assert rp["aluguel_sol"] == PumpFun.ATA_RENT_SOL and abs(rp["price_in"] - (0.002522 - 0.001509) / 2463) < 1e-12
    assert rp["sol_in"] == 0.002522                                    # o SOL gasto de verdade continua guardado
    assert abs(PumpFun._cost(rp) - 0.001013) < 1e-9
