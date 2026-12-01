"""0.32.589 (pedido do dono, 01/12: "colocar se foi BOOST Curva, BOOST ativo, BOOST migrado… para saber a origem, em posições")."""
import pathlib


def test_compra_do_boost_guarda_de_qual_parte_veio():
    hub = pathlib.Path("app/hub.py").read_text(encoding="utf-8")
    assert '"bm_tipo": "curva" if novo else ("ativo" if prog < 100 else "migrado")' in hub
    pf = pathlib.Path("app/pumpfun.py").read_text(encoding="utf-8")
    assert pf.count('tr["bm_tipo"], tr["bm_prog"] = p["bm_tipo"], p.get("bm_prog")') == 2


def test_cartao_da_posicao_mostra_a_etiqueta():
    js = pathlib.Path("web/app.js").read_text(encoding="utf-8")
    assert "const bmTipo = (x)" in js and '"BOOST · Curva"' in js and '"BOOST · ativo"' in js and '"BOOST · migrado"' in js
    assert "'<span class=\"tag sim\">FICTÍCIA</span>') + bmTipo(p) +" in js
