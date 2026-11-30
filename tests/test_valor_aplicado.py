"""0.32.580 (pedido do dono, 30/11: "0,05 deu 10% positivo: colocar 0,055* — o * para nos detalhes olhar as taxas e o resultado
final"): o valor aplicado (sem aluguel) e o que ele virou sem taxas aparecem no Histórico e no BOOST."""
import pathlib


def test_trade_guarda_o_valor_aplicado():
    src = pathlib.Path("app/pumpfun.py").read_text(encoding="utf-8")
    assert '"valor_aplicado": round(float(amt), 6)' in src and src.count('"valor_aplicado": p.get("valor_aplicado")') == 2


def test_tela_mostra_aplicado_e_sem_taxas_com_asterisco():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert "const hAplic = (t)" in js and "const hSem = (t)" in js and 's4(v) + "*</b>"' in js
    assert '"Aplicado → sem taxas*"' in js and "hAplicTxt(t) + usdSub(hAplic(t), true)" in js
    assert '["Resultado final", sg(t.pnl_sol)' in js
