"""0.32.560 (pedido do dono, 29/11): BOOST sem a barra de partes no topo (fica só o submenu do menu lateral), status do BOOST
dentro de Regras, ordem da parte principal (em análise → descartados → próximos trades) e botão Descartar na faixa de
configuração diferente. Só tela."""
import pathlib

H = pathlib.Path("web/app.html").read_text(encoding="utf-8")
JS = pathlib.Path("web/app.js").read_text(encoding="utf-8")
CSS = pathlib.Path("web/app.css").read_text(encoding="utf-8")
SEC = H[H.index('<section class="view" data-view="boost"'):H.index("</section>", H.index('<section class="view" data-view="boost"'))]


def test_barra_escondida_e_submenu_lateral():
    assert 'id="bmTabs" aria-label="Partes do BOOST" hidden>' in SEC and "#bmTabs[hidden]{display:none!important}" in CSS
    assert 'id="navBoostSub"' in H and '#navBoostSub [data-bmgo]' in JS


def test_ordem_da_parte_principal_e_status_nas_regras():
    i_act, i_desc, i_next = SEC.index('id="bmActC"'), SEC.index("Descartados e terminados (24 h)"), SEC.index('id="bmNext"')
    assert i_act < i_desc < i_next
    assert '<div class="card" data-bmt="regras" id="bmStatusC">' in SEC
    assert SEC.index('id="bmStatusC"') < SEC.index('<div class="card" data-bmt="regras" data-nosanf>')


def test_descartar_a_faixa_de_configuracao_diferente():
    # 0.32.565: o descarte passou do navegador para a conta (servidor) — ver tests/test_comparar_descartar.py
    assert 'data-cxa="difok"' in JS and 'if (a === "difok")' in JS and "dif_ok: true" in JS
