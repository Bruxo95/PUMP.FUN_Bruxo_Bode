"""0.32.184 (pedido do dono): Configurações em abas, menu Log geral e Usar ou descartar como página de quadrados. Sem internet."""
import re
from pathlib import Path

WEB = Path(__file__).resolve().parent.parent / "web"
H = (WEB / "app.html").read_text(encoding="utf-8")
JS = (WEB / "app.js").read_text(encoding="utf-8")


def _sec(view):
    a = H.index(f'<section class="view" data-view="{view}"')
    return H[a:H.index("</section>", a)]


def test_logs_left_config_and_admin_for_log_geral():
    lg, cfg, adm = _sec("loggeral"), _sec("carteiras"), _sec("admin")
    for el in ('id="tAudit"', 'id="tAAudit"', 'id="logs"', 'id="aAudUser"'):
        assert el in lg and el not in cfg and el not in adm
    assert 'href="#loggeral"' in H and "loggeral:" in JS


def test_every_config_card_has_a_tab():
    cfg = _sec("carteiras")
    cards = re.findall(r'<div data-ct="(\w+)"', cfg)
    assert cards and set(cards) <= {"copia", "chaves", "share", "todas", "cmp", "consultas"}
    assert set(re.findall(r'data-ct="(\w+)">', cfg)) == {"copia", "chaves", "share", "todas", "cmp", "consultas"}






def test_status_do_sistema_is_a_page_with_two_tabs():
    sis = _sec("sistema")
    assert 'id="sysM"' in sis and 'data-syt="status"' in sis and 'data-syt="uso" data-adm' in sis and 'id="sysUse"' in sis
    assert 'class="modal" id="sysM"' not in H and 'location.hash = "#sistema"' in JS and "usebad" in JS




def test_feed_and_changelog_moved_into_tabs():
    assert 'id="tFeed"' in _sec("historico") and '"feed", "Feed ao vivo"' in JS
    assert 'id="tNov"' in _sec("loggeral") and 'data-lg="chg" data-adm' in _sec("loggeral") and 'LGT === "chg"' in JS






def test_both_wallet_screens_start_the_same():
    """0.32.197 (pedido do dono): FICTÍCIA e REAL começam iguais; o que é de uma só fica embaixo, explicado."""
    cart = _sec("carteiras")
    sim = cart[cart.index('<div data-wp="sim">'):cart.index('<div data-wp="real"')]
    real = cart[cart.index('<div data-wp="real"'):cart.index('<div data-wp="espelho"')]
    labels = lambda s: re.findall(r"<label>(.*?)</label>", s[:s.index("<h2>Só na")])
    assert labels(sim) == labels(real) and len(labels(sim)) == 4
    assert "<h2>Só na FICTÍCIA</h2>" in sim and "<h2>Só na REAL</h2>" in real
    so = lambda s: s[s.index("<h2>Só na"):]
    assert "pump_sim_balance_sol" in so(sim) and "pump_real_daily_loss_sol" in so(real) and "Só aqui:" in so(sim) and "Só aqui:" in so(real)
    assert real.index('id="wKpis"') < real.index("<h2>Carteira REAL") < real.index("Use uma carteira")


def test_wallet_switches_on_top_with_ligar_modal():
    """0.32.198 (pedido do dono): chave no topo de cada carteira e janela para digitar LIGAR, sem a caixinha do navegador."""
    cart = _sec("carteiras")
    sim = cart[cart.index('<div data-wp="sim">'):cart.index('<div data-wp="real"')]
    real = cart[cart.index('<div data-wp="real"'):cart.index('<div data-wp="espelho"')]
    assert sim.index('id="simB"') < sim.index('id="wKpisS"') and real.index('id="realB"') < real.index('id="wKpis"')
    assert 'id="ligM"' in H and "prompt(" not in JS[JS.index("async function realToggle"):JS.index("async function realToggle") + 500]


def test_config_history_tab():
    cart = _sec("carteiras")
    assert 'data-wm="hist"' in cart and 'data-wp="hist"' in cart and 'id="chT"' in cart and "loadCfgHist" in JS and "data-chgo" in JS





