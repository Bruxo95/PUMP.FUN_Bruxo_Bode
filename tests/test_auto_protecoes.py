"""Proteções independentes das novas automáticas; não pausam nem mudam as cópias."""
import asyncio
import copy
import time
import unittest
from datetime import datetime, timezone

from tests.test_auto_explorar import A, B, C, _pf, _row, _run


def _iso(t):
    return datetime.fromtimestamp(t, timezone.utc).isoformat()


def _history(pf, ident, mint, entered, closed=None, pnl=None, origem="explorar"):
    pf.auto_rows[str(ident)] = {"id": str(ident), "mint": mint, "origem": origem, "real": False,
                               "entrada_em": _iso(entered), "saida_em": _iso(closed) if closed is not None else None,
                               "pnl_sol": pnl}


def _zero_fees(**settings):
    return _pf(pump_ex_auto_on=True, pump_extra_slip_pct=0, pump_fee_pct=0, pump_portal_fee_pct=0,
               pump_priority_sol=0, **settings)


def _buy(pf, t):
    assert _run(pf, t=t) == [A]
    return pf.positions()[0]


def _price(pf, price, t):
    pf.tokens[A]["price"] = price
    return pf._check_stops(A, t)


def _copy_same_token(pf):
    p = copy.deepcopy(pf.positions()[0])
    for field in ("id", "auto", "origem", "auto_info", "stop_pct", "tp_pct", "trail_on", "trail_start",
                  "trail_dist", "boost_tp", "tp1_pct", "tp1_frac", "max_hold_s", "smart"):
        p.pop(field, None)
    p.update(wallet="TraderA".ljust(40, "1"), manual=False)
    pf._save_pos(p)
    return p



def _complete(coroutine):
    """Avança só corrotinas falsas sem I/O; não abre o socket local do event loop no Windows."""
    try:
        for _ in range(10):
            try:
                yielded = coroutine.send(None)
            except StopIteration as done:
                return done.value
            assert yielded is None, "o teste não deve aguardar I/O real"
        raise AssertionError("a corrotina falsa não terminou")
    finally:
        coroutine.close()


class AutoProtecoesTests(unittest.TestCase):

    def test_auto_reset_blocks_persisted_open_sim_even_without_position_cache(self):
        pf = _pf()
        t = time.time()
        _history(pf, "orphan", A, t)
        assert "feche as posições automáticas simuladas" in pf.reset_sim()["error"]
        pf.auto_rows["orphan"]["real"] = True
        assert pf.reset_sim() == {"ok": True}  # o reset é só da carteira fictícia
        assert pf.auto_rows["orphan"]["saida_em"] is None







    def test_auto_max_open_includes_persisted_orphan_real_and_pending_positions(self):
        pf = _pf(pump_ar_max_open=3)
        pf.cfg.pump_real_mirror = False   # regra antiga: real e reserva contam; com o espelho só a fictícia conta
        t = time.time()
        _history(pf, "orphan", A, t)
        pf.store.save_pos({"id": "real", "mint": B, "auto": True, "origem": "explorar", "real": True})
        pf._auto_pending[C] = t
        assert "abertas" in pf.auto_guard(t=t)


    def test_auto_hourly_limit_sums_base_explore_and_legacy_without_duplicates(self):
        pf = _pf(pump_ar_max_h=3, pump_ar_max_open=10)
        t = time.time()
        _history(pf, "1", A, t - 1800, t - 1700, 0.01, "base")
        _history(pf, "2", B, t - 900, t - 800, 0.01)
        pf.store.save_trade({"id": "2", "mint": B, "auto": True, "origem": "explorar", "opened_at": _iso(t - 900),
                             "closed_at": _iso(t - 800), "pnl_sol": 0.01})
        pf._auto_done = {C: t - 100}
        assert "por hora" in pf.auto_guard(t=t)
        assert pf.auto_guard(t=t + 1801) is None


    def test_auto_daily_loss_uses_net_result_and_resets_at_utc_midnight(self):
        pf = _pf(pump_ar_daily_loss=0.25, pump_ar_streak_n=0)
        t = datetime(2026, 10, 26, 23, 50, tzinfo=timezone.utc).timestamp()
        _history(pf, "loss", A, t - 8000, t - 4000, -0.31)
        _history(pf, "win", B, t - 7000, t - 3900, 0.05, "base")
        _history(pf, "yesterday", C, t - 100000, t - 86400, -9)
        assert "perda do dia" in pf.auto_guard(t=t)
        assert "00:00 UTC" in pf.auto_guard(t=t)
        assert pf.auto_guard(t=t + 600) is None
        pf.auto_rows["win"]["pnl_sol"] = 0.07
        assert "perda do dia" in pf.auto_guard(t=t)  # recuperou para −0,24, mas já disparou a pausa até meia-noite
        assert pf._auto_pause_until == t + 600
        assert pf.auto_guard(t=t + 600) is None and pf._auto_pause_until is None


    def test_auto_daily_limit_nets_gains_before_losses_and_survives_reload(self):
        pf = _pf(pump_ar_daily_loss=0.25, pump_ar_streak_n=0)
        t = datetime(2026, 10, 26, 12, tzinfo=timezone.utc).timestamp()
        _history(pf, "win", A, t - 8000, t - 4000, 0.07)
        _history(pf, "loss", B, t - 7000, t - 3900, -0.31)
        assert pf.auto_guard(t=t) is None  # houve perda de 0,31, mas o líquido nunca passou de −0,24
        _history(pf, "more-loss", C, t - 6000, t - 3000, -0.02)
        _history(pf, "recovered", "OtherMint", t - 5000, t - 2000, 0.4)
        reloaded = _pf(pump_ar_daily_loss=0.25, pump_ar_streak_n=0)
        reloaded.auto_rows = copy.deepcopy(pf.auto_rows)
        assert "perda do dia" in reloaded.auto_guard(t=t)
        assert reloaded._auto_pause_until == t + 12 * 3600


    def test_auto_loss_streak_pause_uses_last_loss_time_without_extending_on_reads(self):
        pf = _pf(pump_ar_daily_loss=0, pump_ar_streak_n=3, pump_ar_streak_h=1)
        t = int(time.time())
        for i, mint in enumerate((A, B, C)):
            _history(pf, str(i), mint, t - 10000 + i * 100, t - 2000 + i * 100, -0.01)
        reason = pf.auto_guard(t=t)
        assert "3 perdas seguidas" in reason
        assert pf.auto_guard(t=t + 10) == reason
        assert pf.auto_guard(t=t + 1800) is None
        _history(pf, "win", "OtherMint", t - 5000, t - 100, 0.01)
        assert pf.auto_guard(t=t) == reason  # lucro de posição que já estava aberta não cancela uma pausa ativada
        assert pf._auto_pause_until == t + 1800
        assert pf.auto_guard(t=t + 1800) is None and pf._auto_pause_until is None


    def test_auto_loss_streak_pause_survives_reload_and_later_profit(self):
        pf = _pf(pump_ar_daily_loss=0, pump_ar_streak_n=3, pump_ar_streak_h=1)
        t = int(time.time())
        for i, mint in enumerate((A, B, C)):
            _history(pf, str(i), mint, t - 10000 + i * 100, t - 2000 + i * 100, -0.01)
        _history(pf, "profit", "OtherMint", t - 5000, t - 100, 0.5)
        reloaded = _pf(pump_ar_daily_loss=0, pump_ar_streak_n=3, pump_ar_streak_h=1)
        reloaded.auto_rows = copy.deepcopy(pf.auto_rows)
        assert "3 perdas seguidas" in reloaded.auto_guard(t=t)
        assert reloaded._auto_pause_until == t + 1800
        assert reloaded.auto_guard(t=t + 1800) is None


    def test_auto_same_mint_cooldown_survives_reloaded_history(self):
        pf = _pf()
        t = int(time.time())
        _history(pf, "persisted", A, t - 86399, t - 86000, 0.01)
        assert "24 h" in pf.auto_guard(A, t)
        assert pf.auto_guard(A, t + 1) is None






















    def test_auto_losses_do_not_pause_copy_streak_or_reduce_copy_size(self):
        pf = _pf(pump_streak_on=True, pump_streak_n=3, pump_cold_on=True, pump_cold_wr=90)
        t = time.time()
        for i in range(5):
            tr = {"id": str(i), "wallet": "manual", "mint": A, "auto": True, "origem": "explorar",
                  "real": False, "closed_at": _iso(t - i), "pnl_sol": -0.01, "reason": "stop de perda (−25%)"}
            pf.store.save_trade(tr)
            pf._after_close(tr)
        assert pf._halt_until == 0 and not pf.paused() and pf.cold_market() == ""
        copy_loss = {"id": "copy", "wallet": "TraderA", "mint": B, "real": False,
                     "closed_at": _iso(t + 1), "pnl_sol": -0.01, "reason": "stop de perda (−40%)"}
        pf.store.save_trade(copy_loss)
        pf._after_close(copy_loss)
        assert pf._halt_until == 0 and pf.cold_market() == ""


