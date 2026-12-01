"""Layout A (pedido do dono em 2026-11-29): o escuro continua padrão; o claro é opcional e só tem BOOST, Histórico,
Carteiras e Administração."""
import pathlib
import re

from app.tema_claro import claro

WEB = pathlib.Path("web")
HTML = (WEB / "app.html").read_text(encoding="utf-8")
JS = (WEB / "app.js").read_text(encoding="utf-8")
LAYOUT = (WEB / "layout.js").read_text(encoding="utf-8")
LAVANDA = (WEB / "lavanda.css").read_text(encoding="utf-8")


def test_classic_is_default_and_switch_exists_both_ways():
    assert 'let L = "classico"' in LAYOUT and 'if (L !== "a") return;' in LAYOUT
    assert HTML.count('data-layout-set="a"') >= 2 and HTML.count('data-layout-set="classico"') >= 2
    assert '<link id="appcss" rel="stylesheet" href="/static/app.css?v=__V__">' in HTML


def test_light_layout_has_only_the_four_requested_menus():
    assert '["boost", "historico", "carteiras", "admin"] : ["historico", "carteiras"]' in JS
    barra = HTML[HTML.index('id="tabbar"'):HTML.index("</nav>", HTML.index('id="tabbar"'))]
    assert re.findall(r'class="so-a" href="#(\w+)"', barra) == ["boost", "historico", "carteiras", "admin"]
    for escondido in ('data-g="painel"', 'data-g="monitor"', 'data-v="posicoes"', "#navLimp"):
        assert escondido in LAVANDA


def test_light_live_screen_is_wallet_then_last_trades():
    # pedido do dono (29/11): carteira inteira com os dois botões embaixo, sem "Comprado agora", e os últimos trades abaixo
    assert '$("bmTabs").after(agora, next, status, wal, ult);' in JS
    assert "#bmWal :is(#bmWalS,.bmper)" not in LAVANDA
    assert 'laPosView() !== "boost" && VIEW === laPosView()) renderPositions();' in JS


def test_light_layout_without_boost_still_shows_open_positions():
    assert "const V = LA ? P : posView(P);" in JS and "else hist.prepend(pos);" in JS


def test_light_stylesheet_has_no_dark_surfaces():
    css = claro((WEB / "app.css").read_text(encoding="utf-8"))
    corpo = re.sub(r":root\{[^}]*\}", "", css)
    escuros = re.findall(r"background(?:-color)?:\s*(#(?:0[0-9a-f]){3}|#1[0-9a-f]1[0-9a-f]1[0-9a-f]|#000)\b", corpo)
    assert not escuros, escuros
    assert css.count("{") == css.count("}") and ".tabbar{display:none}" in css


def test_color_rules():
    out = claro(".a{background:#111113;color:#ededed;border:1px solid #1e1e22}.k::after{background:#fff}"
                ".b{background:#b91c1c;color:#fff}.c{color:#fbbf24}")
    assert ".a{background:#ffffff;color:#26235c;border:1px solid #e4e2f8}" in out
    assert ".k::after{background:#fff}" in out                     # a bolinha do liga/desliga continua branca
    assert ".b{background:#b91c1c;color:#ffffff}" in out          # texto branco sobre vermelho continua branco
    assert "#fbbf24" not in out                                    # amarelo claro vira escuro no fundo branco


def test_light_boost_is_simple_and_keeps_real_money_controls():
    assert '!["tokens", "regras"].includes(BMT)' in JS                    # só Ao vivo e Configuração (30/11: sem "Como funciona")
    assert '#navBoostSub [data-bmgo="como"]' in LAVANDA
    assert "LA_ESS" not in JS and ".bmrow:not(" not in LAVANDA               # 30/11: a Configuração tem todas as regras
    assert "dir.append(prot, ...outros); lado.append(regras, dir);" in JS
    assert 'btn("Vender", "close", { id: p.id, real: p.real ? 1 : 0, frac: 1 }' in JS     # mesmo caminho, com a confirmação
    assert 'st.querySelector(".a-realon").hidden = rm || !c.pump_bm_real;' in JS          # REAL ligada aparece na fictícia


def test_light_history_and_wallets_show_only_the_essentials():
    assert 'if (LA) Object.assign(HIST, { tab: "tr", res: "all", aba: "", w: "", h: 0 });' in JS   # sem filtro escondendo trade
    assert ":is(#hTabs,#hPer,#hFil,#hRep,.origleg){display:none!important}" in LAVANDA and "laTrade" not in JS
    assert 'historico: "#hTabs button"' not in LAYOUT
    assert 'if (LA && !["sim", "real", "ambas"].includes(WALT)) WALT = "sim";' in JS
    for fica in ("#realB", "#rwKeyCard", "#realOnlyCard"):                  # nunca somem as chaves e proteções da REAL
        assert fica + "{display:none" not in LAVANDA.replace(" ", "")


def test_open_real_buy_is_always_visible_with_a_sell_button():
    # pedido do dono (29/11): aviso só com compra REAL aberta, em qualquer carteira escolhida no topo; vender pede confirmação
    assert 'const R = (D.positions || []).filter((p) => !!p.real);' in JS
    assert 'document.querySelector(".a-agora").hidden = !R.length;' in JS
    assert 'btn("Vender", "close", { id: p.id, real: 1, frac: 1 }' in JS


def test_theme_is_chosen_by_name_in_the_account_menu():
    menu = HTML[HTML.index('id="menu"'):HTML.index('id="logoutB"')]
    assert "<b>Clássico</b>" in menu and "<b>Lavanda</b>" in menu
    assert menu.count('role="radio"') == 2 and 'data-layout-set="classico"' in menu and 'data-layout-set="a"' in menu
    assert "if (b.dataset.layoutSet === L)" in LAYOUT                      # tocar no tema em uso não recarrega a página


def test_mobile_menu_opens_with_one_tap():
    # pedido do dono (30/11): um toque na barra de baixo troca de tela e já mostra as partes; a barra continua tocável
    assert "else abrirDepois = v;" in LAYOUT and "if (atual() === v) abrir(v);" in LAYOUT
    assert "s.style.bottom = barra;" in LAYOUT


def test_notification_count_is_readable():
    # pedido do dono (30/11): o número das notificações em verde escuro
    assert '.ntf .ntfc{display:inline-block' in LAVANDA and "background:#0f6b45;color:#fff" in LAVANDA
