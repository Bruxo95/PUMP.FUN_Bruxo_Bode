"""0.32.512 (pedido do dono, 28/11): Robinhood — esconder trades antigos, períodos do Histórico e últimas transações da carteira."""
import asyncio
import time
import types

from app import hoodcopy

T0 = time.time() - 3600


def _tr(i, close_t, pnl, real=False, **kw):
    return {"id": f"t{i}", "token": "0x" + "ab" * 20, "simbolo": f"TK{i}", "open_t": close_t - 60, "close_t": close_t,
            "eth_in": 0.001, "pnl_eth": pnl, "pnl_pct": pnl / 0.001 * 100, "motivo": "teste", **({"real": True} if real else {}), **kw}


def _fake():
    b = types.SimpleNamespace(trades=[_tr(1, T0, 0.0002), _tr(2, T0 - 20 * 86400, -0.0005)], dirty_book=False)
    rb = types.SimpleNamespace(trades=[_tr(3, T0, 0.0001, real=True, tx_in="0xin", tx_out="0xout", eth_out=0.0011)], pos={})
    rc = {}
    f = types.SimpleNamespace(rcfg=lambda uid: rc, book=lambda uid: b, rbook=lambda uid: rb, real={"u": rb})

    async def flush():
        return None
    f.flush = flush
    for n in ("hist_trades", "periodos", "real_txs", "hide_hist_before"):
        setattr(f, n, types.MethodType(getattr(hoodcopy.Copier, n), f))
    return f, b, rb, rc


def test_esconder_antigos_nao_apaga_e_volta():
    f, b, rb, rc = _fake()
    r = asyncio.run(f.hide_hist_before("u", False, T0 - 86400))
    assert r["escondidas"] == 1 and rc["hist_desde_sim"] == T0 - 86400
    assert [x["id"] for x in f.hist_trades("u", False)] == ["t1"] and len(b.trades) == 2        # nada apagado
    assert f.hist_trades("u", True) == rb.trades                                                 # a REAL não mexe
    asyncio.run(f.hide_hist_before("u", False, None))
    assert "hist_desde_sim" not in rc and len(f.hist_trades("u", False)) == 2


def test_periodos_em_eth_sem_os_escondidos():
    f, b, rb, rc = _fake()
    r = f.periodos("u", False)
    assert r["moeda"] == "ETH" and r["periodos"][0]["rotulo"] and abs(r["total_sol"] - (-0.0003)) < 1e-9
    asyncio.run(f.hide_hist_before("u", False, T0 - 86400))
    r = f.periodos("u", False)
    assert abs(r["total_sol"] - 0.0002) < 1e-9 and sum(p["trades"] for p in r["periodos"]) == 1


def test_ultimas_transacoes_da_real():
    f, b, rb, rc = _fake()
    L = f.real_txs("u")
    assert [x["tipo"] for x in L] == ["venda", "compra"] and L[0]["tx"] == "0xout" and L[1]["eth"] == -0.001
    assert hoodcopy.Copier.real_txs(types.SimpleNamespace(real={}), "x") == []
