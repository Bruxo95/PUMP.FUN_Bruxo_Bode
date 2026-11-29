"""0.32.542 (dono, 29/11: "quebrou tudo"): um </div> a mais no topo do BOOST (0.32.534) fechava o quadro cedo e desmontava a
tela inteira. Toda tela (section.view) de cada página precisa abrir e fechar o mesmo número de <div>, sem fechar antes de abrir."""
import pathlib
import re


def _check(nome):
    s = pathlib.Path("web", nome).read_text(encoding="utf-8")
    s = re.sub(r"<!--.*?-->", "", s, flags=re.S)
    for m in re.finditer(r'<section class="view" data-view="([^"]+)"', s):
        dep, fim = 0, None                                  # fim do <section> certo (pode ter <section> dentro)
        for t in re.finditer(r"<section[\s>]|</section>", s[m.start():]):
            dep += 1 if t.group(0).startswith("<section") else -1
            if dep == 0:
                fim = m.start() + t.start()
                break
        assert fim is not None, f"{nome} · tela {m.group(1)}: <section> sem fechar"
        d = 0
        for t in re.finditer(r"<div[\s>]|</div>", s[m.start():fim]):
            d += 1 if t.group(0).startswith("<div") else -1
            assert d >= 0, f"{nome} · tela {m.group(1)}: </div> antes da hora"
        assert d == 0, f"{nome} · tela {m.group(1)}: {d:+d} <div> sem fechar"


def test_paginas_com_div_fechando_certo():
    for nome in ("app.html", "hood.html", "bnb.html"):
        if pathlib.Path("web", nome).exists():
            _check(nome)
