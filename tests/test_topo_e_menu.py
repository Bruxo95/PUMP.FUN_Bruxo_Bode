"""0.32.554 (dono, 29/11): aviso de configuração diferente fixo no topo de todas as telas, "Deixar tudo igual" sem refresh,
"Usar ou descartar" dentro da Limpeza, menu do celular aberto no BOOST/Limpeza e Sala recarregando com versão nova."""
import pathlib

JS = pathlib.Path("web/app.js").read_text(encoding="utf-8")


def test_faixa_fixa_enquanto_diferente():
    i = JS.index("  async function checkCmpBar(force) {"); f = JS[i:JS.index("\n  }\n", i)]
    assert "if (!r.aviso) {" in f and "cmpbar-dif" in f and "if (!n) { bar.hidden = true; return; }" in f


def test_deixar_igual_atualiza_na_hora():
    i = JS.index("  async function cxaDo() {"); f = JS[i:JS.index("\n  }\n", i)]
    assert "D.cfg[k] = v" in f and "cxaDraw()" in f


def test_usar_ou_descartar_dentro_da_limpeza_e_gaveta():
    h = pathlib.Path("web/app.html").read_text(encoding="utf-8")
    i = h.index('id="navLimpSub"'); sub = h[i:h.index("</div>", i)]
    assert 'id="navGrp"' in sub
    assert "if (NAV_KEEP) NAV_KEEP = false; else closeDrawer();" in JS


def test_sala_recarrega_com_versao_nova():
    s = pathlib.Path("web/sala.js").read_text(encoding="utf-8")
    assert "js.version !== S.ver0" in s and "location.reload()" in s


def test_clicar_de_novo_no_boost_ou_limpeza_esconde_o_submenu():
    """0.32.555 (dono, 29/11: "clicar de novo no BOOST esconde o submenu; a Limpeza também")."""
    assert 'a.classList.toggle("subfechado")' in JS
    css = pathlib.Path("web/app.css").read_text(encoding="utf-8")
    assert "#navBoost.subfechado+.navsub,#navLimp.subfechado+.navsub{display:none}" in css
