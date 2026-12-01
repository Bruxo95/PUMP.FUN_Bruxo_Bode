"""0.32.582 (pedido do dono, 01/12: "botão desativar saída automática… e somente venderá de forma manual"): com a saída automática
desligada numa posição nenhuma regra vende; o Vender (por você) continua funcionando. Sem internet e sem transação."""
import pathlib
import time

from tests.test_pump import _W, _ev, _pump


def _pos(tmp_path):
    pf = _pump(tmp_path, paid=False)
    pf.add_manual(_W)
    m = "Manu".ljust(40, "1") + "pump"
    pf.on_message(_ev("buy", _W, m, 1.0, 1e6, 30, 3e7))
    return pf, m, pf.positions()[0]


def test_saida_automatica_off_nenhuma_regra_vende(tmp_path):
    pf, m, p = _pos(tmp_path)
    assert pf.position_rule(p["id"], "auto", False)["ok"]
    assert pf.positions()[0]["manual_exit"] is True
    pf.tokens[m]["price"] = p["price_in"] * 0.2                     # −80%: o stop de perda fecharia
    pf._check_stops(m, time.time())
    q = pf.positions()[0]
    assert q["id"] == p["id"] and "stop de perda" in q["manual_hold_why"]      # segurou e anotou a regra que pediu
    pf.on_message(_ev("sell", _W, m, 1.0, 1e6, 30, 3e7))          # o trader vendeu: também não sai
    assert pf.positions() and pf.positions()[0]["id"] == p["id"]


def test_vender_por_voce_continua_e_ligar_de_novo_volta_as_regras(tmp_path):
    pf, m, p = _pos(tmp_path)
    pf.position_rule(p["id"], "auto", False)
    pf.tokens[m]["price"] = p["price_in"] * 0.2
    pf._check_stops(m, time.time())
    assert pf.position_rule(p["id"], "auto", True)["ok"]
    q = pf.positions()[0]
    assert q["manual_exit"] is False and "manual_hold_why" not in q
    pf.position_rule(p["id"], "auto", False)
    r = pf.close_position(p["id"], 1.0)
    assert r["ok"] and not pf.positions()


def test_telas_tem_o_botao_e_o_vender_agora():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert "const autoCtl = (p, semVender)" in js and 'regra: "auto"' in js and '"Vender agora"' in js and "bmPosRow(x) +" in js
    s = pathlib.Path("web/sala.js").read_text(encoding="utf-8")
    assert "data-sauto" in s and "data-sasell" in s and "!C().obs && !C().botlive && !HOOD && !FOREX" in s and "tid, autoCtl, mcLine" in s
    a = pathlib.Path("web/salaapp.js").read_text(encoding="utf-8")
    assert "SA().autoCtl(p)" in a
