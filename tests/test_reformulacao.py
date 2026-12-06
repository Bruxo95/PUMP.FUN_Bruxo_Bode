"""0.32.591 (pedido do dono, 06/12: "retira o graduando… remova a limpeza e tudo o que está nela… boa performance e rapidez nas
consultas"): o que saiu não volta por engano e o painel não reenvia os trades a cada 2 s."""
import pathlib
import re

from app import consultas

TELAS_FORA = ["abas", "ajuda", "aprendizado", "base", "basegeral", "bruxo", "calls", "comparar", "elite", "estudo", "explorar",
              "fantasma", "graduando", "igual", "jev", "jevtrade", "limpeza", "listanegra", "logs", "novas", "radar", "relatorios",
              "semanas", "traders", "tradershist", "usar"]


def test_telas_da_limpeza_e_graduando_sairam():
    html = pathlib.Path("web/app.html").read_text(encoding="utf-8")
    vistas = set(re.findall(r'data-view="([a-z]+)"', html))
    assert vistas == {"sistema", "visao", "posicoes", "observacao", "historico", "carteiras", "loggeral", "admin", "boost"}
    assert not any(f'href="#{v}"' in html for v in TELAS_FORA)
    assert not pathlib.Path("app/graduando.py").exists() and not pathlib.Path("web/graduando.js").exists()
    for m in ("bruxo", "jev", "jevtrade", "calls", "elite", "explore", "study", "tokenlab", "radar", "autotune", "autostudy"):
        assert not pathlib.Path(f"app/{m}.py").exists(), m


def test_consultas_das_telas_que_sairam_ficam_desligadas():
    assert set(consultas.KEYS) == {"pump_q_boost", "pump_q_boost_novos", "pump_q_boost_ativo", "pump_q_boost_migrou", "pump_q_boost_fluxo"}
    for k in ("pump_q_top", "pump_q_estudo", "pump_q_explorar", "pump_q_graduando", "pump_q_elite", "pump_q_base"):
        assert not consultas.on(k), k                  # mesmo com a chave antiga ligada no banco


def test_servidor_so_liga_os_lacos_do_que_ficou():
    hub = pathlib.Path("app/hub.py").read_text(encoding="utf-8")
    start = hub[hub.index("    async def start(self)"):hub.index("    async def stop(self)")]
    for fora in ("gr_loop", "learning_loop", "ghosts_loop", "study_auto_loop", "tune_loop", "base_loop", "shadow_loop", "top_loop",
                 "calls_loop", "bruxo_loop", "jt_loop", "xray_loop", "rlog_loop", "eq_report_loop", "result_loop"):
        assert fora not in start, fora
    mon = pathlib.Path("app/monitor.py").read_text(encoding="utf-8")
    ini = mon[mon.index("    def start(self)"):mon.index("    def stop(self)")]
    for fora in ("rpc_run", "tx_worker", "lb_loop", "lab_loop", "explore_loop", "fresh_loop"):
        assert fora not in ini, fora


def test_painel_nao_reenvia_os_trades_quando_nao_mudaram(tmp_path):
    from tests.test_pump import _pump
    pf = _pump(tmp_path, paid=False)
    a = pf.snapshot()
    assert "trades" in a and a["trades_same"] is False and a["trades_ver"]
    b = pf.snapshot(a["trades_ver"])
    assert b["trades_same"] is True and "trades" not in b and "recent_closed" not in b
    pf._save_trade({"mint": "M", "symbol": "M", "pnl_sol": 0.0, "sol_in": 0.1, "closed_at": "2026-12-06T10:00:00+00:00"})
    c = pf.snapshot(a["trades_ver"])
    assert c["trades_same"] is False and c["trades"]
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert '"&tv=" + encodeURIComponent(D.trades_ver' in js and "r.trades = D.trades" in js
    sala = pathlib.Path("web/sala.js").read_text(encoding="utf-8")
    assert "js.trades_same && S.trades0" in sala
