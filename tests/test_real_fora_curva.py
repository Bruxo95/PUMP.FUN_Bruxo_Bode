"""0.32.330: com `pump_real_no_curve`, a REAL não compra token ainda na curva da pump.fun; depois de graduar, compra."""
import asyncio
import time

from tests.test_espelho_real import _pf

A = "Curv".ljust(40, "1") + "pump"


def _item():
    return {"mint": A, "symbol": "CRV", "wallet": "W" * 44, "t": time.time(), "trader_price": 1e-6}


def test_padrao_desligado_compra_na_curva(tmp_path):
    pf = _pf(tmp_path)
    assert pf._c("pump_real_no_curve", None) is False
    pf.tokens[A] = {"price": 1e-6, "pool": "pump"}
    asyncio.run(pf._real_buy(_item()))
    assert pf.real.calls and pf.real.calls[0][0] == "buy"


def test_ligado_fica_fora_da_curva_e_compra_graduado(tmp_path):
    pf = _pf(tmp_path)
    pf.cfg.pump_real_no_curve = True
    pf.tokens[A] = {"price": 1e-6, "pool": "pump"}
    asyncio.run(pf._real_buy(_item()))
    assert pf.real.calls == []
    assert any("curva da pump.fun" in (f.get("reason") or "") for f in pf.feed)
    pf.tokens[A]["pool"] = "pumpswap"
    asyncio.run(pf._real_buy(_item()))
    assert pf.real.calls and pf.real.calls[0][0] == "buy"


def test_compra_manual_do_boost_e_da_observacao_ignora_as_regras_da_carteira(tmp_path):
    """0.32.594 (dono, QBTC 06/12): o Comprar do BOOST e da Observação é manual — fora da curva, idade mínima, perda do dia,
    confiança e preço que fugiu não barram a REAL. A chave geral da REAL continua valendo."""
    pf = _pf(tmp_path)
    pf.cfg.pump_real_no_curve = True
    pf.cfg.pump_real_min_age_min = 30
    pf.tokens[A] = {"price": 1e-6, "pool": "pump"}
    it = {**_item(), "wallet": "manual", "trader_price": 1e-9, "pos_cfg": {"manual": True, "manual_exit": True, "bm_btn": True}}
    asyncio.run(pf._real_buy(it))
    assert pf.real.calls and pf.real.calls[0][0] == "buy"
    assert not any("curva" in (f.get("reason") or "") or "min de vida" in (f.get("reason") or "") for f in pf.feed)
    p = next(x for x in pf.positions() if x.get("real") and x["mint"] == A)
    assert p["manual_exit"] is True
    pf2 = _pf(tmp_path / "b")
    pf2.cfg.pump_real_no_curve = True
    pf2.cfg.pump_real_enabled = False
    pf2.tokens[A] = {"price": 1e-6, "pool": "pump"}
    asyncio.run(pf2._real_buy({**it}))
    assert pf2.real.calls == []                               # REAL desligada continua barrando
