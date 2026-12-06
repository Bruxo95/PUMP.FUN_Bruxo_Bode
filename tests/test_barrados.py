"""0.32.21 (pedido do dono): Comprar escolhe a carteira; barrados do Explorar que subiram entram sozinhos SÓ na fictícia.
Tudo com carteira falsa: nenhuma transação de verdade."""
import time

from tests.test_espelho_real import _pf

M = "Barr".ljust(40, "1") + "pump"


def _row(pf, why, vol=50000, chg=1.0):
    now = time.time()
    pf.tokens[M] = {"price": 1e-6 * chg, "symbol": "BAR", "mcap_sol": 40.0, "last_t": now}
    pf._ex_funnel = {M: {"first_t": now - 600, "symbol": "BAR", "px0": 1e-6, "why": why, "entrou": False, "t": now, "vol": vol}}
    return now


def test_buy_button_target_sim_or_real(tmp_path):
    pf = _pf(tmp_path)                                     # real ligada (carteira falsa)
    pf.tokens[M] = {"price": 1e-6, "symbol": "BAR", "mcap_sol": 40.0}
    r = pf.manual_buy(M, target="sim")
    assert r["sim"].startswith("comprou") and r["real"] is None and (pf._rq is None or pf._rq.qsize() == 0)
    m2 = "Barz".ljust(40, "1") + "pump"
    pf.tokens[m2] = {"price": 1e-6, "symbol": "BAZ", "mcap_sol": 40.0}
    r = pf.manual_buy(m2, target="real")
    assert r["sim"] == "não pedida (só real)" and r["real"].startswith("enviando")
    assert not [p for p in pf.positions() if p["mint"] == m2]
    kind, it = pf._rq.get_nowait()
    assert kind == "buy" and it["sim_id"] is None








def test_buy_from_barred_list_keeps_origin_label(tmp_path):
    """0.32.29: Comprar na lista de barrados guarda a origem (rótulo 'Barrado que subiu (você comprou)' em Posições)."""
    pf = _pf(tmp_path)
    pf.tokens[M] = {"price": 1e-6, "symbol": "BAR", "mcap_sol": 40.0}
    pf.manual_buy(M, target="sim", origem="barrado_btn")
    assert [p["origem"] for p in pf.positions() if p["mint"] == M] == ["barrado_btn"]






