"""Folha de estilo clara do layout A (Lavanda), gerada a partir de web/app.css.

Pedido do dono em 2026-11-29: o visual escuro continua como está e o usuário pode escolher o claro. Em vez de manter uma
segunda cópia de ~1.700 linhas de CSS (que ficaria velha a cada tela nova), o servidor troca só as cores do app.css na
hora de subir; o formato do layout A fica em web/lavanda.css. Nada aqui muda o visual clássico.
"""
from __future__ import annotations

import colorsys
import re

INK, INK2, MUTED = "#26235c", "#55527f", "#6f6c99"
BG, CARD, SOFT, LINE, LINE2, PRI = "#f6f5ff", "#ffffff", "#f1f0fd", "#e4e2f8", "#dedcf6", "#6c63e6"

COLOR = re.compile(r"#[0-9a-fA-F]{8}\b|#[0-9a-fA-F]{6}\b|#[0-9a-fA-F]{3,4}\b|rgba?\([^()]*\)")
BLOCK = re.compile(r"([^{}]*)\{([^{}]*)\}")
STRONG_VAR = re.compile(r"var\(--(up|down|real|warn|sim|info)\s*[,)]")


def _parse(c: str):
    """(r, g, b, a) de 0 a 1; None se não der para ler."""
    try:
        if c.startswith("#"):
            h = c[1:]
            if len(h) in (3, 4):
                h = "".join(x * 2 for x in h)
            v = [int(h[i:i + 2], 16) / 255 for i in range(0, len(h), 2)]
            return v[0], v[1], v[2], v[3] if len(v) == 4 else 1.0
        p = [x for x in re.split(r"[,\s/]+", c[c.index("(") + 1:-1]) if x]
        r, g, b = (float(x) / 255 for x in p[:3])
        a = 1.0
        if len(p) > 3:
            a = float(p[3][:-1]) / 100 if p[3].endswith("%") else float(p[3])
        return r, g, b, a
    except (ValueError, IndexError):
        return None


def _rgba(hex_: str, a: float) -> str:
    if a >= 0.995:
        return hex_
    r, g, b, _ = _parse(hex_)
    return f"rgba({round(r * 255)},{round(g * 255)},{round(b * 255)},{round(a, 3)})"


def _hsl(h: float, l: float, s: float, a: float) -> str:
    r, g, b = colorsys.hls_to_rgb(h, l, s)
    return _rgba(f"#{round(r * 255):02x}{round(g * 255):02x}{round(b * 255):02x}", a)


def _kind(prop: str) -> str:
    if prop in ("color", "fill", "stroke", "-webkit-text-fill-color", "caret-color", "text-decoration-color"):
        return "text"
    if prop.startswith(("border", "outline", "column-rule")):
        return "border"
    if "shadow" in prop or prop == "filter":
        return "shadow"
    return "bg"


def _map(c: str, kind: str, sel: str, body: str, strong: str) -> str:
    v = _parse(c)
    if v is None:
        return c
    r, g, b, a = v
    h, l, s = colorsys.rgb_to_hls(r, g, b)
    neutral = s < 0.25 or l > 0.97 or l < 0.03
    if kind == "text":
        if strong == "amber":
            return c
        if strong:
            return "#ffffff" if neutral else c
        if neutral:
            if l >= 0.75:
                return _rgba(INK, max(a, 0.6))
            if l >= 0.55:
                return _rgba(INK2, a)
            if l >= 0.2:
                return _rgba(MUTED, a)
            return "#ffffff"                     # no clássico, texto escuro fica em cima de botão claro (aqui, roxo)
        return _hsl(h, min(l, 0.34), min(s, 0.85), a)
    if kind == "shadow":
        return _rgba("#3c348c", a * 0.25) if l < 0.25 else c
    if kind == "border":
        if neutral:
            if l > 0.85:
                return _rgba(INK, min(a * 1.3, 0.3)) if a < 0.9 else PRI
            return _rgba(LINE, a) if l < 0.5 else c
        return _hsl(h, 0.85, min(s, 0.7), a) if l < 0.22 else c
    # fundos
    overlay = l < 0.2 and a < 0.97 and re.search(r"modal|scrim|overlay|backdrop|position:\s*fixed;[^}]*inset:\s*0", sel + body)
    if overlay:
        return _rgba("#3c348c", min(a, 0.8) * 0.45)
    if neutral:
        if a < 0.8:
            if l > 0.8:
                return _rgba(INK, a)
            return _rgba("#3c348c", a * 0.2) if l < 0.2 else c
        if l < 0.05:
            return _rgba(BG, a)
        if l < 0.075:
            return _rgba(CARD, a)
        if l < 0.2:
            return _rgba(SOFT, a)
        if l < 0.5:
            return _rgba(LINE2, a)
        if l > 0.85 and not re.search(r"::?(after|before)|knob|thumb|qr", sel):
            return _rgba(PRI, a)
        return c
    return _hsl(h, 0.94, min(s, 0.7), a) if l < 0.22 else c


def _strong_bg(decls: list[tuple[str, str]]) -> str:
    """O bloco pinta o próprio fundo com cor forte? Então o texto por cima continua contrastando."""
    for prop, val in decls:
        if not prop.startswith("background"):
            continue
        if STRONG_VAR.search(val):
            return "forte"
        for c in COLOR.findall(val):
            v = _parse(c)
            if not v:
                continue
            h, l, s = colorsys.rgb_to_hls(*v[:3])
            if v[3] > 0.6 and s > 0.35 and 0.2 < l < 0.68:
                return "amber" if 0.07 < h < 0.17 else "forte"
    return ""


def _split(body: str) -> list[str]:
    """Separa as declarações no ';' que não esteja dentro de aspas ou parênteses."""
    out, cur, depth, quote = [], "", 0, ""
    for ch in body:
        if quote:
            quote = "" if ch == quote else quote
        elif ch in "\"'":
            quote = ch
        elif ch == "(":
            depth += 1
        elif ch == ")":
            depth -= 1
        elif ch == ";" and depth <= 0:
            out.append(cur)
            cur = ""
            continue
        cur += ch
    out.append(cur)
    return out


def claro(css: str) -> str:
    css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)

    def block(m: re.Match) -> str:
        sel, body = m.group(1), m.group(2)
        if sel.strip() == ":root":            # as variáveis claras vêm do lavanda.css
            return m.group(0)
        decls = []
        for d in _split(body):
            prop, sep, val = d.partition(":")
            if sep:
                decls.append((prop.strip(), val.strip()))
        strong = _strong_bg(decls)
        out = []
        for prop, val in decls:
            kind = _kind(prop)
            if prop.startswith("--"):
                first = COLOR.search(val)
                v = _parse(first.group(0)) if first else None
                kind = "text" if v and colorsys.rgb_to_hls(*v[:3])[1] > 0.5 else "bg"
            val = COLOR.sub(lambda c: _map(c.group(0), kind, sel, body, strong), val)
            out.append(f"{prop}:{val}")
        return sel + "{" + ";".join(out) + "}"

    return "/* gerado de app.css por app/tema_claro.py (layout A) */\n" + BLOCK.sub(block, css)
