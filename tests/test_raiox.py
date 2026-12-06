"""0.31.86: Raio-X do token, veredito medido por sombras e sombras fora de "chance alta" fora do aprender com os erros."""
from app.raiox import analyze, parse, study


def _tr(t, typ, w, amt, sol):
    return {"time": 1_793_000_000_000 + t * 1000, "type": typ, "wallet": w, "amount": amt, "volumeSol": sol, "priceUsd": 0.001}


def test_xray_first_buyers_and_dump():
    js = {"trades": [_tr(0, "buy", "A", 100, 1), _tr(0, "buy", "B", 100, 1), _tr(30, "buy", "C", 50, 0.5),
                     _tr(120, "sell", "A", 100, 1.5), _tr(125, "sell", "B", 60, 0.9), _tr(4000, "sell", "C", 4, 0.04)]}
    r = analyze(parse(js))
    assert r["n"] == 6 and r["compradores"] == 3 and r["sinais"]["bloco_n"] == 2
    first = {x["wallet"]: x for x in r["primeiros"]}
    assert first["A"]["perfil"] == "vendeu tudo" and first["C"]["perfil"] == "segurou"
    assert r["sinais"]["vendas_cedo_pct"] == round(2 / 3 * 100, 1)
    assert r["despejo"]["minuto"] == 2 and r["despejo"]["primeiros_no_despejo"] == 2
    st = study({"M": r}, {"M": {"pnl_pct": -30.0, "sombra": True}})
    assert any(x["feature"] == "vendas_cedo_pct" and x["faixa"] == "50 a 75%" and x["n_sombra"] == 1 for x in st)
