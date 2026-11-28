"""Robinhood Chain, etapa 2 (0.32.279): cópia dos traders do ranking. Fictícia em ETH por conta de admin e REAL (desligada).

Pedido do dono em 10/11/2026 ("faz 1 a 4"): 1) cópia FICTÍCIA em ETH, 2) checagem de token golpe (hoodsafe), 3) preço das
posições abertas (stop e tempo máximo), 4) compra e venda REAL (hoodreal), que começa desligada e só liga com LIGAR.

Regra de cópia, igual à da BNB e ao Copiar igual da Solana: quando um trader que o ranking copiaria compra, a fictícia compra o
valor fixo; quando ele vende, vende a mesma parte. Sai também pelo tempo máximo e pelo stop opcional. A taxa do pool (lida no
evento Swap de cada troca) vale nos dois lados; gás e slippage configuráveis. Só pools da Uniswap V4 pagos em ETH: é o que a
REAL consegue comprar, então a fictícia mede a mesma coisa.

Preço das posições: o de cada troca do token lida na rede (ETH ÷ quantidade) e, para o token parado, a cotação de venda do
Quoter oficial da V4 a cada PRICE_S (uma consulta por token, no máximo PRICE_MAX por volta).
Isolado: memória e tabelas hood_* próprias; nada da Solana nem da BNB é usado ou alterado.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
import uuid
from datetime import datetime, timezone

from . import evm, hoodreal, hoodsafe, stopganho
from .dormant_buy import T_V4_INIT, v4_key_from_log, v4_pool_id, v4_quote_data

log = logging.getLogger("hood.copy")

HOOD_KEY_NAME = "hood_private_key"
ZERO = "0x" + "0" * 40
GT = "https://api.geckoterminal.com/api/v2/networks/robinhood/pools/"
FRESH_S = 90                 # só copia compra lida até 90 s depois de acontecer (a releitura depois de reiniciar não copia)
PRICE_S, PRICE_MAX = 30, 20
KEEP_TRADES = 3000
# 0.32.284 (pedido do dono, 10/11/2026: "botão aqui pra já clicar e começar a copiar"): cada conta escolhe traders à mão
# (manual, até MANUAL_MAX), copiados mesmo sem passar na regra do ranking; auto_top = copiar também o "Copiando agora".
MANUAL_MAX = 50
# 0.32.287 (pedido do dono: "3 botões: copiar REAL, copiar FICTÍCIA ou as 2"): modo por trader escolhido (sim, real, ambas)
MODOS = ("sim", "real", "ambas")
# 0.32.290 (pedido do dono, 11/11/2026: "sair quando o desenvolvedor sai da moeda ... stop móvel com as mesmas regras ... botão de
# ativar"): sair_trader / sair_dev (saldo do trader e do dev lidos na rede) e stop móvel igual ao da Solana (liga ao passar de
# trail_ativa_pct de lucro líquido; sai se cair trail_dist_pct pontos do pico, travando no mínimo TRAIL_MIN_LOCK).
# 0.32.302 (pedido do dono, 11/11: "um botão bloquear e uma aba dos honeypot"): carteiras que esta conta bloqueou; nunca são copiadas
BLOCK_MAX = 500
# 0.32.322 (pedido do dono, 11/11/2026: "por que estamos sempre no negativo ... faz tudo de 1 a 6, se precisa alterar configuração
# também faz"). A revisão achou a cópia cortando o ganho cedo e deixando a perda correr: stop desligado, "trader saiu: só vende no
# lucro" segurando o perdedor até o tempo máximo, stop móvel saindo a 10 pontos do pico. Padrões novos: stop de 30%, vende junto
# com o trader mesmo no prejuízo, stop móvel liga em +25% e sai 20 pontos abaixo do pico. Gás medido na rede em 11/11: 0,02 gwei,
# ~0,000004 a 0,000008 ETH por transação (o padrão antigo cobrava 0,00002). Opções novas: max_acima_pct (não entra se o preço de
# agora já está X% acima do que o trader pagou), max_atraso_s (não copia compra velha) e pausa_trader (para de copiar pelo
# "Copiando agora" quem deu prejuízo nas últimas cópias). cfg_v marca quem já recebeu o ajuste (upgrade_cfg).
CFG_V = 2
CFG_DEFAULT = {"on": True, "auto_top": True, "manual": [], "modo": {}, "bloqueados": [], "tokens_bloqueados": [], "eth_por_compra": 0.01, "max_abertas": 10, "max_hold_h": 6.0, "stop_pct": 30.0,
               "slip_pct": 2.0, "gas_eth": 0.000008, "saldo_inicial": 0.5, "so_verificado": False, "so_lp_presa": True, "sair_liquidez": True, "sair_travado": True, "um_por_token": True, "sair_trader": True, "trader_so_lucro": False, "sair_dev": True,
               "trail_on": True, "trail_ativa_pct": 25.0, "trail_dist_pct": 20.0,
               "max_acima_pct": 15.0, "max_atraso_s": 45.0, "pausa_trader": True,
               # 0.32.332 (pedido do dono, 13/11/2026): stop de ganho autônomo (app/stopganho.py); 0 = o robô escolhe o nível
               "sg_on": True, "sg_fixo_pct": 0.0,
               # 0.32.489 (pedido do Bruxo, áudio de 27/11): desligar a cópia dos top traders na FICTÍCIA e comprar na FICTÍCIA pelas
               # entradas do Caçador (sombra), com % de entrada e de saída próprios
               # 0.32.494 (pedido do dono: "poder desligar o A, B ou C"): cz_ents = as entradas que compram (uma ou mais de "abc")
               # 0.32.495 (pedido do dono: "posso querer ligar somente a REAL"): cz_real_ents = entradas que compram na REAL (começa vazio)
               # 0.32.503 (pedido do dono: "nunca vender 100%, fazer hold de 10% a 90%"): no alvo do Caçador vende (100 − X)% e guarda X%
               "cz_hold_on": False, "cz_hold_pct": 20.0,
               "copia_traders": True, "cz_on": False, "cz_entrada": "b", "cz_ents": "b", "cz_real_ents": "", "cz_eth": 0.002, "cz_entrada_max_pct": 0.0,
               "cz_alvo_pct": 100.0, "cz_stop_pct": 50.0, "cz_max_h": 24.0,
               # 0.32.511 (pedido do dono, 28/11: "o pico chegou a +86% e só sai no alvo de 100%; quero sair 25%, 50%..."): saída em partes
               # do Caçador. Até 4 degraus "quando subir X% vende Y% da posição"; o alvo continua vendendo o resto. Começa desligada.
               # cz_parc_be: depois da 1ª venda em partes, o resto sai se voltar a 0% (empate)
               "cz_parc_on": False, "cz_parc_be": False, "cz_p1_pct": 25.0, "cz_p1_venda": 25.0, "cz_p2_pct": 50.0, "cz_p2_venda": 25.0,
               "cz_p3_pct": 0.0, "cz_p3_venda": 0.0, "cz_p4_pct": 0.0, "cz_p4_venda": 0.0,
               # 0.32.523 (dono, 28/11: "por que a fictícia ganhou tanto?"): a FICTÍCIA do Caçador "comprava" no segundo do sinal, no
               # preço do começo do pool; a REAL leva de 35 s a 2 min para a transação entrar e pagou de 2,7× a 38× mais (ARAKUNI +1.524%
               # na fictícia e nunca acima de +1% na REAL). Agora a FICTÍCIA espera este atraso e entra no preço do pool nessa hora
               # (cotação do Quoter) ou no preço que a REAL pagou, se ela já comprou. 0 = o jeito antigo (preço do sinal).
               "cz_sim_atraso_s": 45.0, "cfg_v": CFG_V}
# valores que eram o padrão até a 0.32.321 → quem ainda está neles (não escolheu outro) passa para o padrão novo, uma vez só
CFG_OLD = {"stop_pct": 0.0, "trader_so_lucro": True, "trail_ativa_pct": 20.0, "trail_dist_pct": 10.0, "gas_eth": 0.00002}
REAL_OLD = {"real_stop_pct": 0.0, "real_trader_so_lucro": True, "real_trail_ativa_pct": 20.0, "real_trail_dist_pct": 10.0}
PAUSA_N, PAUSA_DIAS = 3, 7       # pausa_trader: 3+ cópias fechadas em 7 dias com a soma no prejuízo
AJUSTE = "ajuste da versão 0.32.322 (saídas que cortavam o ganho e seguravam a perda)"
# 0.32.310: mínimo de 0,0001 ETH por compra, para a FICTÍCIA poder ficar igual a uma REAL pequena
CFG_LIMITS = {"eth_por_compra": (0.0001, 5), "max_abertas": (1, 100), "max_hold_h": (0.1, 168), "stop_pct": (0, 100),
              "slip_pct": (0, 50), "gas_eth": (0, 0.01), "saldo_inicial": (0.001, 1000), "trail_ativa_pct": (1, 10000),
              "trail_dist_pct": (1, 1000), "max_acima_pct": (0, 500), "max_atraso_s": (5, 90), "sg_fixo_pct": (0, 500),
              "cz_eth": (0.0001, 5), "cz_entrada_max_pct": (0, 100000), "cz_alvo_pct": (1, 100000), "cz_stop_pct": (0, 100),
              "cz_max_h": (0.1, 168), "cz_hold_pct": (10, 90),
              "cz_p1_pct": (0, 100000), "cz_p2_pct": (0, 100000), "cz_p3_pct": (0, 100000), "cz_p4_pct": (0, 100000),
              "cz_p1_venda": (0, 100), "cz_p2_venda": (0, 100), "cz_p3_venda": (0, 100), "cz_p4_venda": (0, 100),
              "cz_sim_atraso_s": (0, 300)}
CFG_BOOLS = ("on", "auto_top", "so_verificado", "so_lp_presa", "sair_liquidez", "sair_travado", "um_por_token", "sair_trader", "trader_so_lucro", "sair_dev", "trail_on", "pausa_trader", "sg_on",
             "copia_traders", "cz_on", "cz_hold_on", "cz_parc_on", "cz_parc_be")
CZ_ENTRADAS = ("a", "b", "c")
TRAIL_MIN_LOCK = 2.0
LIQ_EXIT = 0.30              # 0.32.327: retirada de 30% ou mais da liquidez de um pool com posição aberta = sai
# 0.32.319: histórico da configuração. Nunca entra: ligar a fictícia, ligar a REAL e o saldo inicial (voltar nunca liga nada)
TELA = "você mudou na tela"
HIST_SKIP = ("on", "saldo_inicial", "real_on", "on_since", "cfg_v")
HIST_MAX, HIST_JUNTA_S = 200, 600


def _iso(t: float) -> str:
    return datetime.fromtimestamp(t, timezone.utc).isoformat()


def _ts(s) -> float:
    try:
        return datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
    except (TypeError, ValueError):
        return 0.0


def _cfg_diff(a: dict, b: dict) -> list[dict]:
    """O que mudou de a para b. Listas (traders, bloqueios) vão como quantos entraram e saíram."""
    out = []
    for k in sorted(set(a) | set(b)):
        x, y = a.get(k), b.get(k)
        if x == y:
            continue
        if isinstance(x, (list, dict)) or isinstance(y, (list, dict)):
            xs, ys = set(x or []), set(y or [])
            if isinstance(x, dict) or isinstance(y, dict):
                xs, ys = {f"{i}={v}" for i, v in (x or {}).items()}, {f"{i}={v}" for i, v in (y or {}).items()}
            out.append({"k": k, "lista": True, "entrou": len(ys - xs), "saiu": len(xs - ys), "de": len(x or []), "para": len(y or [])})
        else:
            out.append({"k": k, "de": x, "para": y})
    return out
# Acompanhar o trader e o dev: saldo do token na carteira deles (balanceOf) a cada FOLLOW_S, até FOLLOW_MAX tokens por volta.
# 0.32.322: o saldo do TRADER é conferido a cada 20 s (era 60): ~28% das trocas saem por rotas que a leitura não decodifica, e a
# venda dele nesses casos só aparece no saldo. O dev e a leitura do contrato continuam a cada DEV_S.
FOLLOW_S, FOLLOW_MAX, DEV_S = 20, 25, 60
TRADER_OUT = 0.05            # trader com 5% ou menos do maior saldo visto = saiu da moeda
DEV_OUT = 0.50               # dev que vendeu metade ou mais do maior saldo visto = saiu da moeda
OLD_POS_S = 600              # posição de antes desta regra (sem saldo lido): trader com saldo zero também conta como saída
# Preço reserva pela DexScreener (pedido do dono: "não está indo com a realidade do gráfico"): token sem preço novo há DEX_STALE
# (Quoter falhou, pool sem liquidez, golpe) usa o preço do par em ETH da DexScreener; o nome e o símbolo vêm junto.
DEX_URL = "https://api.dexscreener.com/tokens/v1/robinhood/"
EXPLORER = "https://robinhoodchain.blockscout.com"
DEX_S, DEX_STALE, DEX_BATCH = 60, 120, 30
ZERO_READS, ZERO_MIN_AGE_S = 3, 300
NO_SELL_S = 24 * 3600
RUG_TRIES = 8                      # 0.32.505: tentativas de achar o criador do token do rug pull (uma a cada 30 min no Blockscout)
RUG_EVERY_S = 120
SEL_SYMBOL = "0x95d89b41"
WETH = "0x0bd7d308f8e1639fab988df18a8011f41eacad73"
SEL_BAL = "0x70a08231"


def trail_hit(cfg: dict, best: float, pct: float, pre: str = "") -> str | None:
    """Stop móvel (mesma regra da Solana): ligado e o pico passou de ativa% → sai se cair dist pontos do pico (no mínimo +2%)."""
    if not cfg.get(pre + "trail_on"):
        return None
    ativa, dist = float(cfg.get(pre + "trail_ativa_pct") or 20), float(cfg.get(pre + "trail_dist_pct") or 10)
    if best < ativa:
        return None
    sai = max(best - dist, TRAIL_MIN_LOCK)
    if pct <= sai:
        return f"stop móvel: pico {best:+.0f}%, saiu em {pct:+.0f}%"
    return None


DYNAMIC_FEE = 0x800000      # Uniswap V4: marca de "taxa dinâmica" no campo fee da PoolKey (não é a taxa)
FEE_MAX = 0.10


def pool_fee(key: list | None, swap_fee=None) -> float:
    """Taxa do pool em fração (0,01 = 1%). 0.32.281 (caso PONS do dono, 10/11/2026: +543.649% de mentira): no pool de taxa
    dinâmica o campo fee da chave é a marca 0x800000, que lida como taxa dava 838%; a conta da posição ficou negativa × negativa
    e virou lucro. Agora: taxa fixa da chave; senão a taxa cobrada na troca do trader (evento Swap); senão 1%. Nunca acima de 10%."""
    f = key[2] if key and len(key) > 2 else None
    if isinstance(f, int) and not f & DYNAMIC_FEE and 0 <= f < 1_000_000:
        return min(FEE_MAX, f / 1e6)
    if isinstance(swap_fee, int) and 0 <= swap_fee < 1_000_000:
        return min(FEE_MAX, swap_fee / 1e6)
    return 0.01


def repair(p: dict) -> bool:
    """Posição gravada com a taxa errada (0.32.279/280): refaz a quantidade com a taxa certa e zera o pico. True se mexeu."""
    fee = p.get("fee")
    if isinstance(fee, (int, float)) and 0 <= fee <= FEE_MAX and (p.get("tokens") or 0) > 0:
        return False
    f = pool_fee(p.get("key"))
    old_t, old_l = p.get("tokens") or 0, p.get("tokens_left") or 0
    frac = old_l / old_t if old_t and old_l and (old_l > 0) == (old_t > 0) else 1.0
    tokens = max(0.0, (p["eth_in"] - p.get("fees_gas", 0.0)) * (1 - f) / p["px_in"]) if p.get("px_in") else 0.0
    p.update(fee=f, tokens=tokens, tokens_left=tokens * frac, best_pct=0.0, worst_pct=0.0, corrigido="taxa do pool refeita (0.32.281)")
    return True


def upgrade_cfg(raw: dict | None) -> tuple[dict, dict | None, bool]:
    """Configuração gravada antes da 0.32.322 (sem cfg_v): o que ainda está no padrão antigo vai para o novo. Devolve
    (cfg da fictícia, cfg da REAL ou None, mudou). O que a pessoa escolheu diferente do padrão antigo fica como está."""
    raw = dict(raw or {})
    rc = raw.get("real") if isinstance(raw.get("real"), dict) else None
    try:
        feito = int(raw.get("cfg_v") or 1) >= CFG_V
    except (TypeError, ValueError):
        feito = False
    if feito:
        return raw, rc, False
    mudou = False
    for k, old in CFG_OLD.items():
        if raw.get(k, old) == old:
            raw[k] = CFG_DEFAULT[k]
            mudou = True
    if rc is not None:
        rc = dict(rc)
        for k, old in REAL_OLD.items():
            if rc.get(k, old) == old:
                rc[k] = hoodreal.REAL_DEFAULT[k]
                mudou = True
        raw["real"] = rc
    raw["cfg_v"] = CFG_V
    return raw, rc, mudou


def entry_block(cfg: dict, tr: dict, t: float, acima: float | None, origem: str, trades: list[dict]) -> str | None:
    """0.32.322: motivos de não entrar que valem para a FICTÍCIA e para a REAL. A compra pelo botão não passa por aqui."""
    if origem in ("botao", "cacador"):            # 0.32.489: a compra do Caçador tem as regras dela (entrada máx. %)
        return None
    lag = t - (tr.get("t") or t)
    if lag > cfg.get("max_atraso_s", 45):          # o atraso conta a leitura da rede e a conferência do token
        return f"compra do trader lida {lag:.0f} s depois (máx. {cfg.get('max_atraso_s', 45):g} s): o preço já andou"
    mx = cfg.get("max_acima_pct") or 0
    if mx and acima is not None and acima > mx:
        return f"o preço já está {acima:.0f}% acima do que o trader pagou (máx. {mx:g}%)"
    if origem == "top" and cfg.get("pausa_trader"):
        xs = [x for x in trades if x.get("wallet") == tr["wallet"] and (x.get("close_t") or 0) >= t - PAUSA_DIAS * 86400]
        soma = sum(x.get("pnl_eth") or 0.0 for x in xs)
        if len(xs) >= PAUSA_N and soma < 0:
            return f"trader em pausa: {len(xs)} cópias em {PAUSA_DIAS} dias somam {soma:+.5f} ETH (clique em copiar nele para forçar)"
    return None


CAUSAS = (("stop de ganho", "Stop de ganho"), ("stop de", "Stop de perda"), ("stop móvel", "Stop móvel"), ("tempo máximo", "Tempo máximo"),
          ("trader", "Trader vendeu ou saiu"), ("dev", "Dev vendeu ou saiu"),
          ("liquidez", "Pool sem liquidez (rug pull)"), ("trava do criador", "Token com trava: saiu no lucro"),
          ("você", "Vendido por você"), ("fictícia", "Seguiu a fictícia"))


def causa(motivo: str | None) -> str:
    m = (motivo or "").lower()
    if "vendeu ao ficar positivo" in m:
        return "Esperou ficar positivo"
    return next((nome for chave, nome in CAUSAS if chave in m), "Outros")


def _media(xs: list[dict]) -> float | None:
    return sum(x.get("pnl_pct") or 0.0 for x in xs) / len(xs) if xs else None


def why_lost(trades: list[dict], now: float, dias: int = 7) -> dict:
    """0.32.322 (quadro "Por que perdeu"): fechadas dos últimos dias por motivo de saída, por trader e por atraso da entrada,
    com o quanto as taxas pesaram e quantas chegaram a estar no lucro e fecharam no prejuízo. Só mede."""
    xs = [x for x in trades if (x.get("close_t") or 0) >= now - dias * 86400]

    def grupo(chave) -> list[dict]:
        g: dict = {}
        for x in xs:
            k = chave(x)
            if k is None:
                continue
            d = g.setdefault(k, {"k": k, "n": 0, "ganhos": 0, "pnl": 0.0, "investido": 0.0, "taxas": 0.0, "pior": 0.0})
            d["n"] += 1
            d["ganhos"] += 1 if (x.get("pnl_eth") or 0) > 0 else 0
            d["pnl"] += x.get("pnl_eth") or 0.0
            d["investido"] += x.get("eth_in") or 0.0
            d["taxas"] += taxa(x)
            d["pior"] = min(d["pior"], x.get("pnl_pct") or 0.0)
        out = sorted(g.values(), key=lambda d: d["pnl"])
        for d in out:
            d.update(pnl=round(d["pnl"], 6), investido=round(d["investido"], 6), taxas=round(d["taxas"], 6),
                     pct=round(100 * d["pnl"] / d["investido"], 1) if d["investido"] else 0.0, pior=round(d["pior"], 1))
        return out

    def atraso(x) -> str | None:
        lag = x.get("lag_s")
        if lag is None:
            return None
        return "até 10 s" if lag <= 10 else "10 a 30 s" if lag <= 30 else "mais de 30 s"
    inv, pnl, tx = sum(x.get("eth_in") or 0.0 for x in xs), sum(x.get("pnl_eth") or 0.0 for x in xs), sum(taxa(x) for x in xs)
    perd = [x for x in xs if (x.get("pnl_eth") or 0) <= 0]
    gan = [x for x in xs if (x.get("pnl_eth") or 0) > 0]
    devolveu = [x for x in perd if (x.get("best_pct") or 0) >= 10]
    g, p = _media(gan), _media(perd)
    return {"dias": dias, "n": len(xs), "pnl": round(pnl, 6), "investido": round(inv, 6), "taxas": round(tx, 6),
            "taxas_pct": round(100 * tx / inv, 1) if inv else 0.0,
            "ganho_medio_pct": None if g is None else round(g, 1), "perda_media_pct": None if p is None else round(p, 1),
            "acerto": round(100 * len(gan) / len(xs), 1) if xs else None,
            # acerto que empata a conta com o ganho e a perda médios de hoje
            "acerto_empate": round(100 * -p / (g - p), 1) if g is not None and p is not None and g - p > 0 else None,
            "devolveu": len(devolveu), "devolveu_eth": round(sum(x.get("pnl_eth") or 0.0 for x in devolveu), 6),
            "motivos": grupo(lambda x: causa(x.get("motivo"))), "traders": grupo(lambda x: x.get("wallet"))[:15],
            "atraso": grupo(atraso)}


def clean_cfg(raw: dict | None, base: dict | None = None) -> dict:
    out = dict(base or CFG_DEFAULT)
    out["manual"] = list(out.get("manual") or [])
    out["modo"] = dict(out.get("modo") or {})
    out["bloqueados"] = list(out.get("bloqueados") or [])
    out["tokens_bloqueados"] = list(out.get("tokens_bloqueados") or [])
    for k, v in (raw or {}).items():
        if k == "modo" and isinstance(v, dict):
            out["modo"] = {str(w).lower(): m for w, m in v.items() if m in MODOS}
        elif k in CFG_BOOLS:
            out[k] = bool(v)
        elif k == "cfg_v":
            out[k] = CFG_V if str(v) == str(CFG_V) else 1
        elif k == "cz_entrada":
            if str(v).lower() in CZ_ENTRADAS:
                out[k] = str(v).lower()
        elif k in ("cz_ents", "cz_real_ents"):
            out[k] = "".join(c for c in "abc" if c in str(v or "").lower())
        elif k in ("bloqueados", "tokens_bloqueados"):
            ws = [str(x).strip().lower() for x in (v if isinstance(v, list) else [])]
            out[k] = list(dict.fromkeys(x for x in ws if len(x) == 42 and x.startswith("0x")
                                                   and all(ch in "0123456789abcdef" for ch in x[2:])))[:BLOCK_MAX]
        elif k == "manual":
            ws = [str(x).strip().lower() for x in (v if isinstance(v, list) else [])]
            out["manual"] = list(dict.fromkeys(x for x in ws if len(x) == 42 and x.startswith("0x")
                                               and all(ch in "0123456789abcdef" for ch in x[2:])))[:MANUAL_MAX]
        elif k in CFG_LIMITS:
            try:
                val = float(v)
            except (TypeError, ValueError):
                continue
            if val != val:
                continue
            lo, hi = CFG_LIMITS[k]
            val = min(hi, max(lo, val))
            out[k] = int(val) if isinstance(CFG_DEFAULT[k], int) else round(val, 6)
    out["modo"] = {w: m for w, m in out["modo"].items() if w in out["manual"]}
    if raw and "cz_ents" not in raw and "cz_entrada" in raw:    # configuração de antes da 0.32.494: só uma entrada
        out["cz_ents"] = out.get("cz_entrada") or "b"
    return out


def cz_steps(cfg: dict) -> list[tuple[float, float]]:
    """0.32.511: degraus da saída em partes do Caçador, do menor para o maior: (subiu X%, vende Y% da posição comprada).
    Degrau com X ou Y zero não vale; a soma das vendas nunca passa de 100%."""
    if not cfg.get("cz_parc_on"):
        return []
    out, tot = [], 0.0
    for nv, vd in sorted((float(cfg.get(f"cz_p{i}_pct") or 0), float(cfg.get(f"cz_p{i}_venda") or 0)) for i in range(1, 5)):
        if nv > 0 and vd > 0 and tot < 100:
            vd = min(vd, 100 - tot)
            out.append((nv, vd))
            tot += vd
    return out


def cz_parcial(p: dict, cfg: dict, pct: float) -> tuple[float, str] | None:
    """0.32.511: próximo degrau da saída em partes que esta posição do Caçador alcançou → (parte do que SOBROU a vender, motivo).
    Os degraus valem também para posições já abertas (lê a configuração de agora); o feito fica em p["cz"]["parc_feito"]."""
    cz = p.get("cz") or {}
    if pct >= float(cz.get("alvo") or 1e18):
        return None                                 # no alvo quem vende é a regra do alvo (o resto, ou o hold)
    feito = cz.setdefault("parc_feito", [])
    tot, left = float(p.get("tokens") or 0), float(p.get("tokens_left") or 0)
    if tot <= 0 or left <= 0:
        return None
    for nv, vd in cz_steps(cfg):
        if nv in feito or pct < nv:
            continue
        feito.append(nv)
        return min(1.0, vd / 100 * tot / left), f"Caçador: saída em partes +{nv:g}% · vendeu {vd:g}% da posição ({pct:+.1f}%)"
    return None


def cz_empate(p: dict, cfg: dict, pct: float) -> str | None:
    """0.32.511: com cz_parc_be, depois da 1ª venda em partes o resto sai se voltar a 0%."""
    if cfg.get("cz_parc_on") and cfg.get("cz_parc_be") and (p.get("cz") or {}).get("parc_feito") and pct <= 0:
        return f"Caçador: voltou ao empate depois de vender em partes ({pct:+.1f}%)"
    return None


class Book:
    """Carteira fictícia em ETH de uma conta."""

    def __init__(self, user_id: str, cfg: dict | None = None, cash: float | None = None):
        self.user_id = user_id
        self.cfg = clean_cfg(cfg)
        self.cash = self.cfg["saldo_inicial"] if cash is None else float(cash)
        self.pos: dict[str, dict] = {}
        self.trades: list[dict] = []
        self.events: list[dict] = []
        self.dirty_pos: set = set()
        self.closed_pos: set = set()
        self.new_trades: list[dict] = []
        self.dirty_book = False
        self.close_hook = None                     # 0.32.306: avisa a cópia quando a posição fecha (espelho da REAL)
        self.risky: dict = {}                      # 0.32.314: token → motivo (criador pode travar a venda), da cópia
        self.sg_dec = None                         # 0.32.332: decisão do stop de ganho autônomo (da cópia, todas as contas)
        self.sombra_hook = None                    # 0.32.332: abre a sombra quando o stop de ganho vende

    def ev(self, t: float, wallet: str, token: str, acao: str, motivo: str = "") -> None:
        self.events.insert(0, {"t": t, "wallet": wallet, "token": token, "acao": acao, "motivo": motivo})
        del self.events[200:]

    def mode_of(self, wallet: str, auto: bool) -> str | None:
        """Onde esta conta copia o trader: 'sim', 'real' ou 'ambas' (escolhido no botão; o Copiando agora vale nas duas) ou None."""
        if wallet in (self.cfg.get("bloqueados") or []):
            return None
        if wallet in (self.cfg.get("manual") or []):
            return (self.cfg.get("modo") or {}).get(wallet, "ambas")
        if auto and self.cfg.get("auto_top", True):
            return "ambas"
        return None

    def follows(self, wallet: str, auto: bool) -> str | None:
        """Por que a FICTÍCIA desta conta copia o trader: 'manual' (botão), 'top' (Copiando agora) ou None."""
        if not self.cfg.get("copia_traders", True):      # 0.32.489: cópia dos top traders desligada só na FICTÍCIA
            return None
        m = self.mode_of(wallet, auto)
        if m not in ("sim", "ambas"):
            return None
        return "manual" if wallet in (self.cfg.get("manual") or []) else "top"

    def real_follows(self, wallet: str, auto: bool) -> bool:
        return self.mode_of(wallet, auto) in ("real", "ambas")

    def value_now(self, p: dict) -> float:
        px = p.get("px_now")
        if px is None:                               # 0.32.315: 0 é preço de verdade (pool sem liquidez)
            px = p["px_in"]
        return p["tokens_left"] * px * (1 - (p.get("fee") or 0) - self.cfg["slip_pct"] / 100) - self.cfg["gas_eth"]

    def pnl_now(self, p: dict) -> tuple[float, float]:
        v = p["proceeds"] + max(0.0, self.value_now(p)) - p["eth_in"]
        return v, (100 * v / p["eth_in"] if p["eth_in"] else 0.0)

    def sg_nivel(self, p: dict) -> float | None:
        """0.32.332: nível do stop de ganho desta posição (None = não age). A compra pelo botão segue a regra que você escolheu."""
        if not self.cfg.get("sg_on") or p.get("aba") in ("botao", "cacador", "hold"):
            nv, fonte = None, "desligado" if not self.cfg.get("sg_on") else "fora"
        else:
            nv, fonte = stopganho.nivel_de(self.sg_dec() if self.sg_dec else None, self.cfg.get("sg_fixo_pct") or 0)
        if p.get("sg_nivel") != nv or p.get("sg_fonte") != fonte:
            p["sg_nivel"], p["sg_fonte"] = nv, fonte
        return nv

    def buy(self, tr: dict, px: float, t: float, key: list, origem: str = "top", trader_px: float | None = None,
            acima: float | None = None) -> dict | None:
        """px = preço de AGORA no pool (0.32.322: cotação do Quoter depois da compra do trader); trader_px = o que ele pagou;
        acima = quanto px está acima de trader_px, em %."""
        c = self.cfg
        why = None
        amt = c["cz_eth"] if origem == "cacador" else c["eth_por_compra"]
        if tr["token"] in (c.get("tokens_bloqueados") or []):
            why = "moeda bloqueada por você (Dinheiro entrando → Honeypot e bloqueadas)"
        elif origem in ("top", "manual") and not c.get("copia_traders", True):
            why = "cópia dos top traders desligada na FICTÍCIA"
        elif not c["on"] and origem != "botao":
            why = "cópia fictícia desligada nesta conta"
        elif not px or px <= 0:
            why = "sem preço do token"
        elif any(p["wallet"] == tr["wallet"] and p["token"] == tr["token"] for p in self.pos.values()):
            why = "já tem a posição deste trader neste token"
        elif c.get("um_por_token") and origem != "cacador" and any(p["token"] == tr["token"] and p.get("aba") not in ("cacador", "hold") for p in self.pos.values()):
            # 0.32.301 (pedido do dono: "não entrar mais de 1 vez no mesmo contrato do token se já estiver na posição")
            why = "já tem posição neste token (de outro trader): uma entrada por token"
        elif len([p for p in self.pos.values() if not p.get("hold")]) >= c["max_abertas"]:
            why = f"limite de {c['max_abertas']} posições abertas"
        elif self.cash < amt + c["gas_eth"]:
            why = "saldo fictício insuficiente"
        why = why or entry_block(c, tr, t, acima, origem, self.trades)
        if why:
            self.ev(t, tr["wallet"], tr["token"], "não copiou", why)
            return None
        fee_r = pool_fee(key, tr.get("fee"))
        px_in = px * (1 + c["slip_pct"] / 100)
        fee = amt * fee_r
        tokens = (amt - fee) / px_in
        p = {"id": uuid.uuid4().hex[:16], "wallet": tr["wallet"], "token": tr["token"], "open_t": t, "px_in": px_in,
             "trader_px": trader_px or px, "acima_pct": None if acima is None else round(acima, 1),
             "trader_eth": tr.get("eth"), "tokens": tokens, "tokens_left": tokens, "fee": fee_r,
             "eth_in": round(amt + c["gas_eth"], 9), "proceeds": 0.0, "fees": fee + c["gas_eth"], "px_now": px, "px_t": t,
             "best_pct": 0.0, "worst_pct": 0.0, "lag_s": round(max(0.0, t - tr["t"]), 1), "tx_in": tr.get("tx"), "aba": origem,
             "key": key}
        self.cash -= amt + c["gas_eth"]
        self.pos[p["id"]] = p
        self.dirty_pos.add(p["id"])
        self.dirty_book = True
        self.ev(t, tr["wallet"], tr["token"], "copiou compra", f"{amt:g} ETH, {p['lag_s']:.0f} s depois do trader")
        return p

    def sell(self, p: dict, frac: float, px: float | None, t: float, motivo: str) -> dict | None:
        """Vende a parte frac (0–1) da posição; 0,95 ou mais vende tudo. Devolve o trade quando fecha."""
        c = self.cfg
        if px is None:
            px = p.get("px_now") or p["px_in"]
        # 0.32.315 (pedido do dono, 11/11: "ficou -15 s"): o preço que fecha pode vir de um trade lido com atraso, de antes da compra
        # da fictícia; a hora do fechamento nunca fica antes da abertura
        t = max(t, p["open_t"])
        frac = 1.0 if frac >= 0.95 else max(0.0, frac)
        q = p["tokens_left"] * frac
        if q <= 0:
            return None
        # 0.32.507 (regra do dono: "com a REAL ligada, a compra e a venda da REAL começam sempre antes da fictícia, nunca depois"):
        # a venda REAL presa a esta posição (espelho) é disparada antes de a fictícia registrar a dela
        if self.close_hook:
            try:
                self.close_hook(self.user_id, p, motivo, 1.0 if frac >= 1.0 else frac)
            except Exception as e:                 # o espelho nunca derruba a venda da fictícia
                log.warning("Robinhood: espelho da REAL falhou na venda: %s", str(e)[:120])
        pre = {"tokens": p["tokens_left"], "proceeds": p["proceeds"]}      # 0.32.332: a sombra parte daqui
        gas = c["gas_eth"] if px > 0 else 0.0       # baixa com preço 0 não envia transação: sem gás
        gross = q * px * (1 - c["slip_pct"] / 100)
        fee = gross * (p.get("fee") or 0)
        got = gross - fee - gas
        p["tokens_left"] -= q
        p["proceeds"] += got
        p["fees"] += fee + gas
        p["px_now"], p["px_t"] = px, t
        self.cash += got
        self.dirty_book = True
        if frac < 1.0:
            p.setdefault("vendas", []).append({"t": t, "frac": round(frac, 4), "eth": round(got, 6), "motivo": motivo})
            self.dirty_pos.add(p["id"])
            self.ev(t, p["wallet"], p["token"], "vendeu parte", f"{frac * 100:.0f}% · {motivo}")
            return None
        pnl = p["proceeds"] - p["eth_in"]
        tr = {**{k: p.get(k) for k in ("id", "wallet", "token", "open_t", "px_in", "trader_px", "eth_in", "fees",
                                        "best_pct", "worst_pct", "lag_s", "tx_in", "aba", "vendas", "nome", "simbolo", "px_src", "acima_pct", "cz", "hold", "hold_de")},
              "close_t": t, "px_out": px, "eth_out": round(p["proceeds"], 9), "pnl_eth": round(pnl, 9),
              "pnl_pct": round(100 * pnl / p["eth_in"], 2) if p["eth_in"] else 0.0, "motivo": motivo,
              "taxas_eth": round(p.get("fees") or 0.0, 9)}
        if p.get("sg_hits"):
            tr["sg_hits"] = p["sg_hits"]
        if str(motivo).startswith(stopganho.MOTIVO):    # 0.32.332: o stop de ganho vendeu; a sombra segue o "e se"
            tr["sg"] = {"nivel": p.get("sg_nivel"), "fonte": p.get("sg_fonte"), "saiu": True}
            if self.sombra_hook and px > 0:
                try:
                    self.sombra_hook(self.user_id, p, tr, pre, px, t)
                except Exception as e:
                    log.warning("Robinhood: sombra do stop de ganho não abriu: %s", str(e)[:120])
        elif p.get("sg_nivel") is not None:
            tr["sg"] = {"nivel": p.get("sg_nivel"), "fonte": p.get("sg_fonte"), "saiu": False}
        self.pos.pop(p["id"], None)
        self.dirty_pos.discard(p["id"])
        self.closed_pos.add(p["id"])
        self.trades.insert(0, tr)
        del self.trades[KEEP_TRADES:]
        self.new_trades.append(tr)
        self.ev(t, p["wallet"], p["token"], "fechou", f"{motivo} · {pnl:+.5f} ETH")
        return tr

    def trader_exit(self, p: dict, frac: float, px: float | None, t: float, motivo: str) -> dict | None:
        """Venda puxada pelo trader (vendeu ou saiu da moeda). 0.32.292 (pedido do dono: "sair somente se estiver positivo +
        taxas, se não aguarda ficar positivo"): com trader_so_lucro, no prejuízo (já com taxa do pool, folga e gás) não vende;
        guarda a parte em p["espera"] e vende quando o resultado passar de zero. Stop de perda e tempo máximo continuam valendo."""
        if px:
            p["px_now"], p["px_t"] = px, t
        if self.cfg.get("trader_so_lucro") and self.pnl_now(p)[1] <= 0:
            ant = (p.get("espera") or {}).get("frac") or 0.0
            p["espera"] = {"frac": round(1.0 if frac >= 0.95 else 1 - (1 - ant) * (1 - frac), 4), "motivo": motivo, "t": t}
            self.dirty_pos.add(p["id"])
            if not ant:
                self.ev(t, p["wallet"], p["token"], "segurando", f"{motivo} · no prejuízo, espera ficar positivo")
            return None
        if p.get("espera"):
            ant = p.pop("espera")["frac"]
            frac = 1.0 if frac >= 0.95 else 1 - (1 - ant) * (1 - frac)
        return self.sell(p, frac, px, t, motivo)

    def on_price(self, token: str, px: float, t: float) -> list[dict]:
        out = []
        for p in list(self.pos.values()):
            if p["token"] != token or px <= 0:
                continue
            p["px_now"], p["px_t"] = px, t
            _, pct = self.pnl_now(p)
            p["best_pct"], p["worst_pct"] = max(p["best_pct"], pct), min(p["worst_pct"], pct)
            stopganho.marcar(p, pct, t)
            self.dirty_pos.add(p["id"])
            if p.get("hold"):                           # 0.32.503: o hold (moonbag) só sai quando você vende
                continue
            cz = p.get("cz")
            if cz:                                      # 0.32.489: posição do Caçador sai só pelo alvo, pelo stop e pelo tempo dela
                why = (f"Caçador: alvo +{cz['alvo']:g}%" if pct >= cz["alvo"] else
                       f"Caçador: stop −{cz['stop']:g}%" if cz["stop"] and pct <= -cz["stop"] else None)
                h = float(self.cfg.get("cz_hold_pct") or 0) if self.cfg.get("cz_hold_on") else 0.0
                why = why or cz_empate(p, self.cfg, pct)
                if not why and (pp := cz_parcial(p, self.cfg, pct)):     # 0.32.511: saída em partes antes do alvo
                    r = self.sell(p, pp[0], px, t, pp[1])
                    self.dirty_pos.add(p["id"])
                    if r:
                        out.append(r)
                    continue
                if why and h and pct >= cz["alvo"]:     # 0.32.503: no alvo vende (100 − h)% e guarda h% como hold
                    r = self.split_hold(p, h, px, t, why)
                    if r:
                        out.append(r)
                elif why:
                    r = self.sell(p, 1.0, px, t, why)
                    if r:
                        out.append(r)
                continue
            why = f"stop de {self.cfg['stop_pct']:.0f}%" if self.cfg["stop_pct"] and pct <= -self.cfg["stop_pct"] else \
                trail_hit(self.cfg, p["best_pct"], pct)
            if not why:                                 # 0.32.332 (pedido do dono): stop de ganho autônomo
                sgn = self.sg_nivel(p)
                if sgn is not None and pct >= sgn:
                    why = f"{stopganho.MOTIVO}: +{sgn:g}% ({pct:+.1f}% líquido)"
            frac = 1.0
            if not why and pct > 0 and self.cfg.get("sair_travado") and p["token"] in self.risky:
                why = "token com trava do criador (" + str(self.risky[p["token"]])[:60] + "): saiu no lucro"
            if not why and p.get("espera") and (pct > 0 or not self.cfg.get("trader_so_lucro")):
                e = p.pop("espera")
                why, frac = f"{e['motivo']} · vendeu ao ficar positivo ({pct:+.1f}%)", e["frac"]
            if why:
                r = self.sell(p, frac, px, t, why)
                if r:
                    out.append(r)
        return out

    def timeouts(self, t: float) -> list[dict]:
        def lim(p):
            return float((p.get("cz") or {}).get("max_h") or self.cfg["max_hold_h"]) * 3600
        return [r for p in list(self.pos.values()) if not p.get("hold") and t - p["open_t"] >= lim(p)
                for r in [self.sell(p, 1.0, None, t, f"tempo máximo de {lim(p) / 3600:g} h")] if r]

    def split_hold(self, p: dict, h: float, px: float, t: float, motivo: str) -> dict | None:
        """0.32.503 (pedido do dono: "nunca vender 100%; vende 90 e segura 10, caso o token exploda"): fecha (100 − h)% como um trade
        (o Histórico mostra "vendeu 80% · hold de 20%") e abre a parte guardada como posição de hold, com o custo proporcional, que só
        sai quando você vende (Carteira → Shitcoin hold)."""
        h = max(10.0, min(90.0, float(h)))
        hold_tokens = p["tokens_left"] * h / 100
        if hold_tokens <= 0 or not p.get("tokens"):
            return self.sell(p, 1.0, px, t, motivo)
        cost = p["eth_in"] * hold_tokens / p["tokens"]
        p["tokens_left"] -= hold_tokens
        p["eth_in"] = round(p["eth_in"] - cost, 9)
        tr = self.sell(p, 1.0, px, t, f"{motivo} · vendeu {100 - h:g}% e guardou {h:g}% (hold)")
        if not tr:
            return None
        hid = uuid.uuid4().hex[:16]
        tr["hold_pct"], tr["hold_id"] = h, hid
        q = {"id": hid, "wallet": p["wallet"], "token": p["token"], "open_t": t, "px_in": p["px_in"], "trader_px": p.get("trader_px"),
             "tokens": hold_tokens, "tokens_left": hold_tokens, "fee": p.get("fee"), "eth_in": round(cost, 9), "proceeds": 0.0,
             "fees": 0.0, "px_now": px, "px_t": t, "best_pct": 0.0, "worst_pct": 0.0, "lag_s": 0.0, "aba": "hold", "key": p.get("key"),
             "hold": h, "hold_de": {"trade": tr.get("id"), "entrada": (p.get("cz") or {}).get("entrada"), "open_t": p["open_t"]},
             "nome": p.get("nome"), "simbolo": p.get("simbolo")}
        self.pos[hid] = q
        self.dirty_pos.add(hid)
        self.dirty_book = True
        self.ev(t, p["wallet"], p["token"], "guardou hold", f"{h:g}% guardado ({hold_tokens:.6g} tokens) depois do alvo")
        return tr

    def sell_hold(self, p: dict, frac: float, px: float | None, t: float, motivo: str) -> dict | None:
        """0.32.505 (pedido do dono, 28/11: "vender o hold escolhendo a parte; toda venda de hold fica no Histórico"): vende a parte frac
        do hold e grava essa parte como um trade fechado (custo proporcional); o resto continua guardado. 95% ou mais vende tudo."""
        if frac >= 0.95 or not p.get("tokens_left"):
            return self.sell(p, 1.0, px, t, motivo)
        hook, self.close_hook = self.close_hook, None
        try:
            got0, fee0, cost = p["proceeds"], p["fees"], p["eth_in"] * frac
            self.sell(p, frac, px, t, motivo)
        finally:
            self.close_hook = hook
        got, fees = p["proceeds"] - got0, p["fees"] - fee0
        p["proceeds"], p["fees"] = got0, fee0
        p["eth_in"] = round(p["eth_in"] - cost, 9)
        if p.get("vendas"):
            p["vendas"].pop()
        tr = hold_part(p, frac, cost, got, fees, t, motivo, px)
        self.trades.insert(0, tr)
        del self.trades[KEEP_TRADES:]
        self.new_trades.append(tr)
        self.dirty_pos.add(p["id"])
        return tr

    def wallet(self, now: float, closed: list | None = None) -> dict:
        open_val = sum(max(0.0, self.value_now(p)) for p in self.pos.values())
        total = self.cash + open_val
        ini = self.cfg["saldo_inicial"]
        closed = self.trades if closed is None else closed       # 0.32.512: sem os trades antigos escondidos
        wins = [x for x in closed if x["pnl_eth"] > 0]
        return {"saldo": round(self.cash, 6), "em_posicoes": round(open_val, 6), "total": round(total, 6),
                "inicial": ini, "resultado": round(total - ini, 6), "resultado_pct": round(100 * (total - ini) / ini, 2) if ini else 0,
                "abertas": len(self.pos), "fechadas": len(closed), "acerto": round(100 * len(wins) / len(closed), 1) if closed else None,
                "realizado": round(sum(x["pnl_eth"] for x in closed), 6), "periodos": periods(closed, now),
                "taxas": round(sum(taxa(x) for x in closed) + sum(p.get("fees") or 0.0 for p in self.pos.values()), 6),
                "taxas_fechadas": round(sum(taxa(x) for x in closed), 6)}


def hold_part(p: dict, frac: float, cost: float, got: float, fees: float, t: float, motivo: str, px, real: bool = False) -> dict:
    """Trade da parte vendida de um hold (0.32.505): mesmo formato do fechamento, com id próprio e hold_parte = a fração vendida."""
    pnl = got - cost
    tr = {**{k: p.get(k) for k in ("wallet", "token", "open_t", "px_in", "trader_px", "best_pct", "worst_pct", "lag_s", "tx_in", "nome",
                                    "simbolo", "px_src", "hold", "hold_de")},
          "id": ("r" if real else "") + uuid.uuid4().hex[:15], "aba": "hold", "eth_in": round(cost, 9), "fees": round(fees, 9),
          "close_t": t, "px_out": px, "eth_out": round(got, 9), "pnl_eth": round(pnl, 9), "pnl_pct": round(100 * pnl / cost, 2) if cost else 0.0,
          "motivo": motivo, "taxas_eth": round(max(0.0, fees), 9), "hold_parte": round(frac, 4), "hold_pos": p["id"]}
    if real:
        tr["real"] = True
        tr["tx_out"] = p.get("tx_last")
    return tr


def taxa(x: dict) -> float:
    """Taxas pagas num trade fechado (0.32.294, pedido do Bruxo): taxa do pool nos dois lados + gás. Trade antigo sem o campo usa `fees`."""
    v = x.get("taxas_eth")
    return float(v if v is not None else (x.get("fees") or 0.0))


def periods(trades: list[dict], now: float) -> list[dict]:
    out = []
    for h in (1, 6, 12, 24):
        xs = [x for x in trades if x["close_t"] >= now - h * 3600]
        out.append({"h": h, "n": len(xs), "ganhos": sum(1 for x in xs if x["pnl_eth"] > 0), "taxas": round(sum(taxa(x) for x in xs), 6),
                    "pnl": round(sum(x["pnl_eth"] for x in xs), 6), "investido": round(sum(x["eth_in"] for x in xs), 6),
                    "traders": len({x["wallet"] for x in xs})})
    return out


class Copier:
    """Cópia da Robinhood: carteiras fictícias, conferência do token, preço das posições e carteira REAL. watch = HoodWatch."""

    def __init__(self, watch, http, db=None):
        self.w, self.http, self.db = watch, http, db
        self.books: dict[str, Book] = {}
        self.real: dict[str, hoodreal.RealBook] = {}
        self.real_cfg: dict[str, dict] = {}
        self.vault = None
        self.real_allowed = False
        self._keys: dict[str, tuple] = {}
        # 0.32.283: a REAL envia e confere pelo RPC oficial da rede (a transação não passa por servidor de terceiros antes)
        self.chain = hoodreal.Chain(lambda m, p: watch.rpc(m, p, getattr(watch, "official", None)))
        self.safe = hoodsafe.Safety(self._call, http)
        self.safe.rpc = lambda m, p: watch.rpc(m, p)
        from .hoodgas import HoodGas
        self.gas = HoodGas(self)                     # 0.32.286: saldo da carteira e abastecer de outra rede (Relay)
        self.keys: dict[str, list | None] = {}      # id do pool → chave conferida (None = procurado e não achado)
        self._key_at: dict[str, float] = {}
        self._px_at: dict[str, float] = {}
        self._checking: set = set()
        self._tasks: set = set()
        self._rbal_at = 0.0
        self.meta: dict[str, dict] = {}             # token → {"nome", "simbolo"} (DexScreener)
        self.no_sell: dict[str, float] = {}         # 0.32.309: token → quando a venda foi recusada pelo pool
        self.no_sell_sym: dict[str, float] = {}     # símbolo → idem (cópias com o mesmo nome)
        self.no_sell_dev: dict[str, float] = {}     # criador → idem
        self.risky: dict[str, str] = {}             # 0.32.314: token aberto com trava do criador (venda travada ou contrato perigoso)
        self.key_why: dict[str, str] = {}           # 0.32.321: pool → por que não tem chave
        self._q_fail: dict[str, int] = {}
        self.no_liq: dict[str, float] = {}          # 0.32.315: token → última conferência com o pool SEM liquidez (rug pull)
        # 0.32.504 (pedido do dono: "rug pull bloqueados: bloquear os endereços e nunca mais entrar se esse cara criar de novo"):
        # endereço (quem criou o token e quem tinha a liquidez) → {t, token, simbolo, papel, manual}; vale para todas as contas, para sempre
        self.rug: dict[str, dict] = {}
        self._rug_todo: dict[str, int] = {}          # 0.32.505: token → tentativas de achar o criador
        self._rug_sym: dict[str, str] = {}
        self._rug_at = 0.0
        self.lp_pullers: dict[str, int] = {}        # 0.32.327: contrato (não o PositionManager) → quantas vezes tirou liquidez de um pool
        self._liq_seen: dict[str, float] = {}       # pool → última saída por retirada (não repete a mesma em 60 s)
        self.safe.pullers = self.lp_pullers
        self.dev: dict[str, str] = {}               # token → carteira de quem criou ("" = não achou)
        self._dev_at: dict[str, float] = {}
        self._px_ok: dict[str, float] = {}          # última vez que o Quoter deu preço
        self._dex_at = self._follow_at = 0.0
        self._follow_i = 0
        self.stat = {"compras_vistas": 0, "copiadas": 0, "barradas": 0, "sem_pool": 0, "pool_procurado": 0}
        self.hist: dict[str, list] = {}             # 0.32.319: versões da configuração por conta (a mais nova primeiro)
        # 0.32.332 (pedido do dono, 13/11/2026): stop de ganho autônomo — cérebro com as fictícias de todas as contas e a sombra
        self.sombra = stopganho.Sombras(salvar=self._sg_salvar)
        self._sg_hit: tuple | None = None
        self._sg_rows: list = []

    # ------------------------------------------------------------------ util
    async def _call(self, to: str, data: str, frm: str | None = None) -> str:
        p = {"to": to, "data": data}
        if frm:
            p["from"] = frm
        return await self.w.rpc("eth_call", [p, "latest"]) or "0x"

    _spawned = 0

    def _sim_after(self, n0: int, fn) -> None:
        """0.32.507: se alguma compra/venda REAL foi disparada agora, a parte da fictícia espera a vez (call_soon): as tarefas REAL já
        estão na fila e começam antes. Sem REAL disparada (ou fora do laço), roda na hora."""
        if self._spawned != n0:
            try:
                asyncio.get_running_loop().call_soon(fn)
                return
            except RuntimeError:
                pass
        fn()

    def _spawn(self, coro) -> None:
        self._spawned += 1
        t = asyncio.ensure_future(coro)
        self._tasks.add(t)
        t.add_done_callback(self._tasks.discard)

    def book(self, uid: str) -> Book:
        b = self.books.get(uid)
        if b is None:
            b = self.books[uid] = Book(uid)
            b.dirty_book = True
        b.close_hook = self._sim_closed
        b.risky = self.risky
        self._sg_wire(b)
        return b

    # ------------------------------------------------------------------ 0.32.332: stop de ganho autônomo
    def _sg_wire(self, b: Book) -> None:
        b.sg_dec = lambda: self.sg_brain().get("cópia")
        b.sombra_hook = self._sg_abrir

    def sg_brain(self) -> dict:
        """{grupo: decisão} com as operações FICTÍCIAS fechadas de todas as contas nos últimos 14 dias. 'cópia' = Copiando agora e
        os traders que você escolheu; a compra pelo botão fica em 'botão' (só aparece, não usa alvo). Refeito a cada 10 min."""
        now = time.time()
        if self._sg_hit and now - self._sg_hit[0] < stopganho.CACHE_S:
            return self._sg_hit[1]
        itens = []
        for uid, b in list(self.books.items()):
            for x in b.trades:
                tf, t0 = x.get("close_t"), x.get("open_t")
                if not tf or now - float(tf) > stopganho.JANELA_S:
                    continue
                r = stopganho.linha(x.get("pnl_pct"), x.get("best_pct"), tf, x.get("sg"),
                                    {"hora": stopganho.hora_berlim(t0), "atraso": x.get("lag_s"), "acima": x.get("acima_pct")})
                if r is not None:
                    itens.append((uid, "botão" if x.get("aba") == "botao" else "cópia", x.get("token"), t0, r))
        rows = stopganho.dedup(itens)
        out = stopganho.decidir_grupos(rows, antes=self._sg_hit[1] if self._sg_hit else None)
        self._sg_hit, self._sg_rows = (now, out), rows
        return out

    def sg_view(self, uid: str) -> dict:
        """Para a tela da Carteira: o que o cérebro decidiu e onde a entrada perde (só mede)."""
        b = self.books.get(uid) or Book(uid)
        decs = self.sg_brain()
        abas = stopganho.tela(decs, float(b.cfg.get("sg_fixo_pct") or 0), bool(b.cfg.get("sg_on")), fora=("botão",))
        for a in abas:
            a["faixas"] = stopganho.faixas([r for r in self._sg_rows if r.get("grupo") == a["aba"]], a["nivel"])
        return {"ligado": bool(b.cfg.get("sg_on")), "real": bool(self.rcfg(uid).get("real_sg_on")), "fixo": float(b.cfg.get("sg_fixo_pct") or 0),
                "inicial": stopganho.INICIAL, "janela_dias": stopganho.JANELA_S // 86400, "min_n": stopganho.MIN_N, "min_dias": stopganho.MIN_DIAS,
                "folga": stopganho.FOLGA, "abas": abas, "sombras_abertas": len(self.sombra.abertas), "sombras_feitas": self.sombra.feitas}

    def _sg_abrir(self, uid: str, p: dict, tr: dict, pre: dict, px: float, t: float) -> None:
        """O stop de ganho vendeu: a sombra segue o preço com as regras normais desta conta (stop, stop móvel, venda do trader e
        espera no prejuízo, tempo máximo) para saber o que teria acontecido sem ele."""
        b = self.books.get(uid)
        if b is None:
            return
        c = b.cfg
        trail = [float(c.get("trail_ativa_pct") or 20), float(c.get("trail_dist_pct") or 10), TRAIL_MIN_LOCK] if c.get("trail_on") else None
        best = float(p.get("best_pct") or 0)
        self.sombra.abrir(tr, {"token": p["token"], "wallet": p["wallet"], "t": t, "ate": float(p["open_t"]) + float(c["max_hold_h"]) * 3600,
                               "tokens": float(pre["tokens"]), "mult": 1 - float(p.get("fee") or 0) - float(c["slip_pct"]) / 100,
                               "fixo": float(c["gas_eth"]), "custo": 0.0, "inv": float(p["eth_in"]), "realizado": float(pre["proceeds"]),
                               "base": "total", "stop": float(c.get("stop_pct") or 0), "trail": trail, "alvo": 0.0, "segue": True,
                               "segura": 0.0 if c.get("trader_so_lucro") else None, "segurando": bool(p.get("espera")),
                               "pico": best if trail and best >= trail[0] else None, "best": best, "px": px})

    def _sg_salvar(self, tr: dict) -> None:
        """A sombra terminou: o trade volta para a fila de gravação (upsert pelo id) com o resultado sem o stop de ganho."""
        for b in self.books.values():
            if any(x is tr for x in b.trades):
                if not any(x is tr for x in b.new_trades):
                    b.new_trades.append(tr)
                return

    # ------------------------------------------------------------------ 0.32.309: token com venda travada
    def flag_no_sell(self, token: str, simbolo: str | None) -> None:
        """Pedido do dono (caso HOLD, 11/11): o pool não aceita a venda. O token e todo token com o mesmo símbolo (o golpe lança
        cópias com o mesmo nome) ficam barrados para novas compras por NO_SELL_S, na FICTÍCIA e na REAL."""
        now = time.time()
        self.no_sell[token] = now
        self.risky[token] = "venda travada no pool"
        if self.dev.get(token):                     # o mesmo criador costuma lançar a mesma armadilha de novo
            self.no_sell_dev[self.dev[token]] = now
        sym = (simbolo or (self.meta.get(token) or {}).get("simbolo") or "").strip().upper()
        if sym:
            self.no_sell_sym[sym] = now
        if len(self.no_sell) > 2000:
            for k in list(self.no_sell)[:500]:
                self.no_sell.pop(k, None)

    def no_sell_why(self, token: str, simbolo: str | None) -> str | None:
        now = time.time()
        if now - self.no_sell.get(token, 0) < NO_SELL_S:
            return "a venda deste token é recusada pelo pool (golpe ou pool sem ETH)"
        sym = (simbolo or "").strip().upper()
        if sym and now - self.no_sell_sym.get(sym, 0) < NO_SELL_S:
            return f"outro token chamado {sym} travou a venda: as cópias com o mesmo nome ficam barradas por 24 h"
        return None

    def mark_no_liq(self, token: str, simbolo: str | None = None) -> None:
        """0.32.315 (casos TEXEL e mihao, 11/11): o criador tirou toda a liquidez do pool. A venda é impossível na REAL e na FICTÍCIA:
        o preço passa a ser 0 (antes ficava o último da DexScreener, de antes da retirada: mostrava -11% num token que vale 0); a
        FICTÍCIA dá baixa em 0 (o que de verdade aconteceria) e a REAL fica aberta, conferindo de novo a cada 10 min."""
        now = time.time()
        novo = token not in self.no_liq
        self.no_liq[token] = now
        self.flag_no_sell(token, simbolo)
        self.risky[token] = "o criador tirou a liquidez do pool"
        for _, p, _ in self._positions(token):
            p["px_now"], p["px_t"], p["px_src"] = 0.0, now, "sem_liquidez"
        for rb in list(self.real.values()):
            for p in [x for x in rb.pos.values() if x["token"] == token]:
                p["sell_error"] = ("o criador tirou toda a liquidez do pool (rug pull): não há ETH para receber e o token vale 0. "
                                   "Confere de novo a cada 10 min; o botão Vender dá baixa da posição")
                p["sell_retry_at"] = now + hoodreal.NO_LIQ_RETRY_S
                p.setdefault("retry_frac", 1.0)
                rb.dirty_pos.add(p["id"])
                if novo:
                    rb.ev(now, p["wallet"], token, "REAL falhou ao vender", "o criador tirou toda a liquidez do pool (rug pull)")
        for b in self.books.values():
            for p in [x for x in list(b.pos.values()) if x["token"] == token]:
                b.sell(p, 1.0, 0.0, now, "o criador tirou toda a liquidez do pool (rug pull): perda total")
        if novo:
            log.warning("Robinhood: o criador tirou a liquidez do pool de %s…", token[:10])
            self._spawn(self._rug_mark(token, simbolo))

    # ------------------------------------------------------------------ 0.32.504: rug pull bloqueados
    def _lp_owner(self, token: str) -> str | None:
        """Quem ficou com a posição de liquidez na criação do pool (do Caçador, quando ele viu o pool nascer)."""
        hu = getattr(self.w, "hunter", None)
        for p in list((getattr(hu, "pools", None) or {}).values()) + list((getattr(hu, "done", None) or [])[-3000:]):
            if p.get("token") == token and (p.get("checks") or {}).get("lp_dono"):
                return p["checks"]["lp_dono"]
        return None

    async def _rug_mark(self, token: str, simbolo: str | None) -> None:
        now = time.time()
        try:
            dev = await asyncio.wait_for(self._dev_of(token, now), 8)
        except Exception:
            dev = ""
        sym = simbolo or (self.meta.get(token) or {}).get("simbolo") or ""
        novos = 0
        # 0.32.505 (casos ETHEREM e JEFFLE, 28/11: o Blockscout não respondeu e nada entrou na lista): o próprio token entra sempre;
        # sem o criador, tenta de novo (rug_tick) até RUG_TRIES vezes
        tk = str(token or "").lower()
        if tk.startswith("0x") and len(tk) == 42 and tk not in self.rug:
            self.rug[tk] = {"t": round(now), "token": token, "simbolo": sym, "papel": "token do rug pull", "manual": False}
            novos += 1
        if dev:
            self._rug_todo.pop(tk, None)
        else:
            n = self._rug_todo.get(tk, 0) + 1
            if n >= RUG_TRIES:
                self._rug_todo.pop(tk, None)
            else:
                self._rug_todo[tk] = n
        for addr, papel in ((dev, "criou o token"), (self._lp_owner(token), "tinha a liquidez")):
            a = str(addr or "").lower()
            if a.startswith("0x") and len(a) == 42 and a not in self.rug:
                self.rug[a] = {"t": round(now), "token": token, "simbolo": sym, "papel": papel, "manual": False}
                novos += 1
        if novos:
            await self.rug_save()

    def rug_due(self) -> set:
        """Tokens que já fizeram rug pull (para a varredura não repetir)."""
        return {str(r.get("token") or "").lower() for r in self.rug.values() if r.get("token")}

    def rug_scan_old(self) -> int:
        """0.32.505: posições e trades fechados por rug pull antes da lista existir (ou com o criador não achado) entram na fila."""
        feitos, n = self.rug_due(), 0
        for b in list(self.books.values()) + list(self.real.values()):
            for x in list(b.trades) + list(b.pos.values()):
                m = str(x.get("motivo") or x.get("sell_error") or "")
                tk = str(x.get("token") or "").lower()
                if ("rug pull" in m or "tirou toda a liquidez" in m or x.get("px_src") == "sem_liquidez") and tk.startswith("0x")                         and len(tk) == 42 and tk not in feitos and tk not in self._rug_todo:
                    self._rug_todo[tk] = 0
                    self._rug_sym[tk] = x.get("simbolo") or ""
                    n += 1
        return n

    async def rug_tick(self, now: float) -> None:
        if now - self._rug_at < RUG_EVERY_S or not self._rug_todo:
            return
        self._rug_at = now
        for tk in list(self._rug_todo):
            if tk in self.dev and not self.dev[tk] and now - self._dev_at.get(tk, 0) < 1800:
                continue                           # o Blockscout falhou há pouco: espera os 30 min do _dev_of
            await self._rug_mark(tk, self._rug_sym.get(tk) or None)
            break

    def rug_why(self, dev: str | None = None, lp: str | None = None, token: str | None = None) -> str | None:
        r = self.rug.get(str(token or "").lower())
        if r:
            return f"este token já fez rug pull ({r.get('simbolo') or (r.get('token') or '')[:10]}): bloqueado para sempre"
        for a, papel in ((dev, "quem criou"), (lp, "quem tem a liquidez")):
            r = self.rug.get(str(a or "").lower())
            if r:
                return f"{papel} este token já fez rug pull ({r.get('simbolo') or (r.get('token') or '')[:10]}): endereço bloqueado para sempre"
        return None

    async def rug_check(self, token: str, lp: str | None = None) -> str | None:
        if not self.rug:
            return None
        try:
            dev = await asyncio.wait_for(self._dev_of(token, time.time()), 4)
        except Exception:
            dev = ""
        return self.rug_why(dev, lp or self._lp_owner(token), token)

    async def rug_save(self) -> None:
        if self.db is None:
            return
        try:
            await self.db.insert("hood_state", {"k": "rug", "v": self.rug}, upsert=True, on_conflict="k")
        except Exception as e:
            log.warning("Robinhood: lista de rug pull não foi gravada: %s", str(e)[:160])

    async def rug_set(self, addr: str, on: bool, motivo: str = "") -> dict:
        a = (addr or "").strip().lower()
        if not (a.startswith("0x") and len(a) == 42 and all(ch in "0123456789abcdef" for ch in a[2:])):
            raise ValueError("endereço inválido")
        if on:
            self.rug[a] = {"t": round(time.time()), "token": None, "simbolo": "", "papel": motivo or "bloqueado por você", "manual": True}
        else:
            self.rug.pop(a, None)
        await self.rug_save()
        return self.rug

    async def token_symbol(self, token: str) -> str | None:
        m = self.meta.get(token) or {}
        if m.get("simbolo"):
            return m["simbolo"]
        try:
            h = (await self._call(token, SEL_SYMBOL))[2:]
            if len(h) >= 192:
                n = int(h[64:128], 16)
                s = bytes.fromhex(h[128:128 + 2 * min(n, 32)]).decode("utf-8", "ignore").strip("\x00").strip()
            else:                                    # alguns tokens devolvem bytes32
                s = bytes.fromhex(h[:64]).decode("utf-8", "ignore").strip("\x00").strip()
        except Exception:
            return None
        if s:
            self.meta[token] = {"nome": m.get("nome") or "", "simbolo": s[:20]}
        return s[:20] or None

    # ------------------------------------------------------------------ 0.32.306: REAL espelha a FICTÍCIA
    def mirrors(self, uid: str, wallet: str, auto: bool) -> bool:
        """Pedido do dono (11/11): "a carteira real tem que seguir 100% a fictícia nas entradas". Com real_espelho, a REAL compra
        quando (e só quando) a FICTÍCIA da conta abre posição de um trader copiado nas duas, e fecha quando ela fecha."""
        rc, b = self.real_cfg.get(uid) or {}, self.books.get(uid)
        return bool(rc.get("real_on") and rc.get("real_espelho") and b and b.cfg.get("on")
                    and b.follows(wallet, auto) and b.real_follows(wallet, auto))

    def mirrored(self, uid: str, rp: dict) -> bool:
        """0.32.308: posição REAL presa a uma da FICTÍCIA (sim_id) com o espelho ligado: só a FICTÍCIA decide a saída (as regras de
        saída da REAL — trader vendeu, stop, stop móvel, dev, tempo máximo — não agem nela; a REAL repete o que a fictícia fizer)."""
        return bool(rp.get("sim_id") and (self.real_cfg.get(uid) or {}).get("real_espelho"))

    def _sim_closed(self, uid: str, p: dict, motivo: str, frac: float = 1.0) -> None:
        rb = self.real.get(uid)
        pares = [x for x in (rb.pos.values() if rb else []) if x.get("sim_id") == p["id"]]
        if not pares:
            return
        if not (self.real_cfg.get(uid) or {}).get("real_espelho") or str(motivo).startswith("vendido por você"):
            for rp in pares:                         # venda à mão só na fictícia: a REAL se solta e volta às regras próprias
                rp.pop("sim_id", None)
                rp["solta"] = "fictícia vendida à mão"
                rb.dirty_pos.add(rp["id"])
            return
        for rp in pares:
            rp.pop("espera", None)
            if rp.get("selling"):                    # já está vendendo: a parte que faltar sai na nova tentativa
                rp["retry_frac"] = 1.0 if frac >= 0.95 else max(rp.get("retry_frac") or 0, frac)
                continue
            rp["retry_frac"] = frac
            self._spawn(self._real_sell(uid, rp, frac, ("fictícia fechou: " if frac >= 0.95 else "fictícia vendeu parte: ") + str(motivo)[:80]))

    def rbook(self, uid: str) -> hoodreal.RealBook:
        rb = self.real.get(uid)
        if rb is None:
            rb = self.real[uid] = hoodreal.RealBook(uid)
        return rb

    def rcfg(self, uid: str) -> dict:
        if uid not in self.real_cfg:
            self.real_cfg[uid] = hoodreal.clean(None)
        return self.real_cfg[uid]

    def held(self) -> set:
        return {p["token"] for b in self.books.values() for p in b.pos.values()} | \
            {p["token"] for rb in self.real.values() for p in rb.pos.values()}

    # ------------------------------------------------------------------ chave do pool
    def note_init(self, logs: list[dict]) -> None:
        """Eventos Initialize do PoolManager lidos junto com as trocas: guarda a chave dos pools novos (só os pagos em ETH)."""
        for lg in logs:
            k = v4_key_from_log(lg)
            if k and k[0] == ZERO:
                self.keys[v4_pool_id(k)] = k
        if len(self.keys) > 20000:
            for pid in list(self.keys)[:5000]:
                self.keys.pop(pid, None)

    # ------------------------------------------------------------------ 0.32.327: o dono tirando liquidez de um pool aberto
    def note_liq(self, logs: list[dict]) -> None:
        """Pedido do dono (12/11, depois dos casos TEXEL e mihao): ModifyLiquidity lidos junto com as trocas. Retirada num pool com posição
        aberta → confere quanto saiu e sai da posição (sair_liquidez / real_sair_liquidez). Retirada feita por um contrato que não é o
        PositionManager oficial fica anotada: lançadora que tira liquidez deixa de contar como "liquidez presa" (hoodsafe.lp_control)."""
        held: dict[str, tuple] = {}
        for _, p, _ in [(u, p, r) for tk in self.held() for (u, p, r) in self._positions(tk)]:
            k = p.get("key")
            if k:
                held.setdefault(v4_pool_id(k), (p["token"], k))
        for lg in logs:
            tp = lg.get("topics") or []
            if len(tp) < 3:
                continue
            d = hoodsafe._delta(lg)
            if d >= 0:
                continue
            snd = "0x" + tp[2][-40:].lower()
            if snd != hoodsafe.POSM:
                self.lp_pullers[snd] = self.lp_pullers.get(snd, 0) + 1
            pid = (tp[1] or "").lower()
            if pid in held and time.time() - self._liq_seen.get(pid, 0) > 60:
                self._liq_seen[pid] = time.time()
                tk, key = held[pid]
                self._spawn(self._liq_exit(tk, key, -d))
        if len(self.lp_pullers) > 5000:
            for k in list(self.lp_pullers)[:1000]:
                self.lp_pullers.pop(k, None)

    async def _liq_exit(self, tk: str, key: list, removed: int) -> None:
        try:
            after = await self.chain.liquidity(key)
        except Exception:
            after = None
        if after == 0:
            self.mark_no_liq(tk, (self.meta.get(tk) or {}).get("simbolo"))
            return
        frac = removed / (after + removed) if after is not None else 1.0
        if frac < LIQ_EXIT:
            return
        now = time.time()
        motivo = f"o dono tirou {frac * 100:.0f}% da liquidez do pool: saiu antes de tirar o resto"
        self.risky[tk] = "o dono está tirando a liquidez do pool"
        for uid, rb in list(self.real.items()):       # 0.32.507: REAL antes da fictícia
            if not self.rcfg(uid).get("real_sair_liquidez", True):
                continue
            for p in [x for x in list(rb.pos.values()) if x["token"] == tk and not self.mirrored(uid, x)]:
                p["retry_frac"] = 1.0
                self._spawn(self._real_sell(uid, p, 1.0, motivo))
        await asyncio.sleep(0)
        for uid, b in list(self.books.items()):
            if not b.cfg.get("sair_liquidez", True):
                continue
            for p in [x for x in list(b.pos.values()) if x["token"] == tk]:
                b.sell(p, 1.0, None, now, motivo)
        log.warning("Robinhood: retirada de %.0f%% da liquidez de %s… — saindo das posições", frac * 100, tk[:10])

    async def pool_key(self, pid: str, token: str) -> list | None:
        """Chave do pool pelo id: a que a leitura já viu nascer, senão o Initialize procurado perto da data em que o pool
        nasceu (GeckoTerminal só dá a data; a chave vem da rede e só vale se o keccak dela for o id)."""
        pid = (pid or "").lower()
        # 0.32.321 (pedido do dono: "por que esse problema?"): o motivo de não ter chave fica em key_why; pool não achado tenta de
        # novo em 2 min (antes 30 min: uma falha passageira da rede barrava o token meia hora)
        espera = 1800 if self.key_why.get(pid, "").startswith("pago em") else 120
        if pid in self.keys and (self.keys[pid] or time.time() - self._key_at.get(pid, 0) < espera):
            return self.keys[pid]
        self.stat["pool_procurado"] += 1
        self._key_at[pid] = time.time()
        key = None
        try:
            r = await self.http.get(GT + pid, headers={"accept": "application/json"}, timeout=10)
            created = (((r.json() or {}).get("data") or {}).get("attributes") or {}).get("pool_created_at")
            ts = datetime.fromisoformat(str(created).replace("Z", "+00:00")).timestamp() if created else None
        except Exception:
            ts = None
        head, head_t, bs = self.w.head, self.w.head_t, self.w.block_s or 0.1
        if head and head_t:
            spans = []
            if ts:
                est = int(head - max(0.0, head_t - ts) / bs)
                spans.append((max(0, est - 1_000_000), min(head, est + 1_000_000)))
            b = head                                          # sem a data (ou fora da estimativa): volta em trechos de 9 milhões
            for _ in range(3):
                spans.append((max(0, b - 9_000_000), b))
                b -= 9_000_000
            for a, z in spans:
                try:
                    logs = await self.w.rpc("eth_getLogs", [{"address": hoodreal.PM, "topics": [T_V4_INIT, pid],
                                                              "fromBlock": hex(a), "toBlock": hex(z)}]) or []
                except Exception:
                    continue
                for lg in logs:
                    k = v4_key_from_log(lg)
                    if k and v4_pool_id(k) == pid:
                        key = k
                        break
                if key:
                    break
                await asyncio.sleep(1.0)
        self.keys[pid] = key if key and key[0] == ZERO and key[1] == token else None
        if key and not self.keys[pid]:
            outro = key[0] if key[1] == token else key[1] if key[0] == token else ""
            nome = {WETH: "WETH (ETH embrulhado, não o ETH puro)", "0x5fc5360d0400a0fd4f2af552add042d716f1d168": "USDG (dólar)"}.get(outro, outro[:10] + "…")
            self.key_why[pid] = f"pago em {nome}: a cópia só compra em pool pago em ETH puro"
        elif not key:
            self.key_why[pid] = "não achei este pool na rede (o servidor da rede não respondeu ou o pool é muito antigo); tento de novo em 2 min"
        else:
            self.key_why.pop(pid, None)
        return self.keys[pid]

    # ------------------------------------------------------------------ cópia
    def on_trade(self, tr: dict, before: float, copiaria: list) -> None:
        """Trade novo lido: atualiza o preço das posições; quem tem posição copiada vendeu → vende a mesma parte; o trader do
        ranking comprou → confere o token e compra na fictícia (e na REAL ligada)."""
        px = tr["eth"] / tr["amount"] if tr.get("amount") else None
        now = time.time()
        # 0.32.287 (pedido do dono): com REAL e FICTÍCIA ligadas a prioridade é da REAL: a venda REAL sai primeiro
        n0 = self._spawned
        for uid, rb in self.real.items():
            if px:
                self._real_price(uid, rb, tr["token"], px, tr["t"])
            if tr["side"] == "sell":
                frac = min(1.0, tr["amount"] / before) if before > 0 else 1.0
                for p in [p for p in rb.pos.values() if p["wallet"] == tr["wallet"] and p["token"] == tr["token"] and not self.mirrored(uid, p) and not p.get("hold")]:
                    self._real_trader_exit(uid, p, frac, f"trader vendeu {frac * 100:.0f}%", tr["t"])
        def sim() -> None:
            for b in self.books.values():
                if px:
                    b.on_price(tr["token"], px, tr["t"])
                if tr["side"] == "sell":
                    frac = min(1.0, tr["amount"] / before) if before > 0 else 1.0
                    for p in [p for p in b.pos.values() if p["wallet"] == tr["wallet"] and p["token"] == tr["token"] and not p.get("hold")]:
                        b.trader_exit(p, frac, px, now, f"trader vendeu {frac * 100:.0f}%")
        self._sim_after(n0, sim)
        if self.sombra.abertas and px:                    # 0.32.332: o "e se" sem o stop de ganho segue a mesma troca
            self.sombra.preco(tr["token"], px, tr["t"])
            if tr["side"] == "sell":
                self.sombra.trader(tr["wallet"], tr["token"], min(1.0, tr["amount"] / before) if before > 0 else 1.0, px, tr["t"])
        auto = tr["wallet"] in copiaria
        if tr["side"] == "buy" and hasattr(self.w, "danger_reason") and self.w.danger_reason(tr["wallet"]):
            self.stat["perigo_ignorados"] = self.stat.get("perigo_ignorados", 0) + 1     # 0.32.302: PERIGO não é copiado nem na FICTÍCIA
            return
        if tr["side"] == "buy" and now - tr["t"] <= FRESH_S and any(b.mode_of(tr["wallet"], auto) for b in self.books.values()):
            tr["_auto"] = auto
            self.stat["compras_vistas"] += 1
            self._spawn(self._prepare(tr, px))

    async def _prepare(self, tr: dict, px: float | None) -> None:
        tk = tr["token"]
        why = self.no_sell_why(tk, await self.token_symbol(tk))
        if not why and self.rug:                         # 0.32.504: criador ou dono da liquidez que já fez rug pull
            why = await self.rug_check(tk)
        if not why and self.no_sell_dev:                 # 0.32.312: criador de token que travou a venda
            try:
                dev = await asyncio.wait_for(self._dev_of(tk, time.time()), 4)
            except Exception:
                dev = ""
            if dev and time.time() - self.no_sell_dev.get(dev, 0) < NO_SELL_S:
                why = "quem criou este token criou outro que travou a venda: barrado por 24 h"
        if why:
            self._buy_all(tr, {"ok": False, "why": why}, None, px)
            return
        try:
            key = await self.pool_key(tr.get("pool") or "", tk)
            if not key:
                self.stat["sem_pool"] += 1
                v = {"ok": False, "why": "pool não serve para a cópia: " + self.key_why.get((tr.get("pool") or "").lower(),
                                                                                         "não é um pool da Uniswap V4 pago em ETH")}
            else:
                v = self.safe.cached(tk)
                if v is None:
                    v = await self.safe.check(tk, key, tr["wallet"], int(tr["amount"] * 1e18), pool_fee(key, tr.get("fee")))
        except Exception as e:                                   # nunca compra sem conferir
            key, v = None, self.safe.mark(tk, False, "falha na conferência (" + type(e).__name__ + ")", erro=True)
        px_now, acima = None, None
        if key and v.get("ok") and px:
            px_now, acima = await self.entry_price(tr, key, px)
        self._buy_all(tr, v, key, px, px_now, acima)

    # ------------------------------------------------------------------ 0.32.489: compras FICTÍCIAS pelo Caçador
    def cz_entry(self, hp: dict, kind: str) -> None:
        """Entrada nova do Caçador (A, B ou C): compra na FICTÍCIA de cada conta que ligou "Comprar pelo Caçador" com essa entrada.
        Nunca compra na REAL."""
        if any((b.cfg.get("cz_on") and b.cfg.get("on") and kind in (b.cfg.get("cz_ents") or "")) or kind in (b.cfg.get("cz_real_ents") or "")
               for b in self.books.values()):
            e = hp.get(kind) or {}
            self._spawn(self._cz_buy({"id": hp["id"], "token": hp["token"], "nome": hp.get("nome"), "simbolo": hp.get("simbolo"),
                                      "px": e.get("px"), "t": e.get("t"), "x_ini": e.get("x_ini"),
                                      "lp_dono": (hp.get("checks") or {}).get("lp_dono")}, kind))

    async def _cz_buy(self, hp: dict, kind: str) -> None:
        now, tk = time.time(), hp["token"]
        try:
            key = await self.pool_key(hp["id"], tk)
        except Exception:
            key = None
        tr = {"wallet": "cacador-" + kind, "token": tk, "t": hp.get("t") or now, "tx": None, "eth": None, "amount": 0, "_auto": False,
              "pool": hp["id"]}
        nome = {"a": "A", "b": "B", "c": "C"}[kind]
        reais = [uid for uid, b in self.books.items() if kind in (b.cfg.get("cz_real_ents") or "") and self.rcfg(uid).get("real_on")]
        # 0.32.503 (caso "pp", 28/11: a FICTÍCIA da entrada A comprou um honeypot e ficou presa): a COMPRA de verdade (FICTÍCIA ou
        # REAL) só sai com a conferência de golpe aprovada (compra e venda simuladas no pool). A sombra A continua cega (é a régua).
        v = None
        if key:                               # 0.32.504: usa a chave do pool novo (a busca pelo token ainda não acha pool recém-criado)
            try:
                v = self.safe.cached(tk)
                if v is None:
                    v = await asyncio.wait_for(self.safe.check(tk, key, None, 0, pool_fee(key)), 20)
            except Exception:
                v = None
        barra = None if (v and v.get("ok")) else ("honeypot: a venda trava no pool" if v and v.get("venda_travada") else
                                                   "conferência de golpe barrou: " + str((v or {}).get("why") or "sem resposta a tempo")[:120])
        if not barra and key:
            barra = await self.rug_check(tk, hp.get("lp_dono"))
        sims, foi_real = [], False          # 0.32.506 (pedido do dono: "a REAL tem prioridade"): todas as REAL saem antes das FICTÍCIAS
        for uid, b in list(self.books.items()):
            c = b.cfg
            if barra and key:
                if uid in reais:
                    self.rbook(uid).ev(now, "cacador-" + kind, tk, "REAL não copiou", f"Caçador {nome}: {barra}")
                if c.get("cz_on") and c.get("on") and kind in (c.get("cz_ents") or ""):
                    b.ev(now, "cacador-" + kind, tk, "não copiou", f"Caçador {nome}: {barra}")
                continue
            if uid in reais and key:
                mx, xi = c.get("cz_entrada_max_pct") or 0, hp.get("x_ini")
                rb = self.rbook(uid)
                if mx and xi is not None and (xi - 1) * 100 > mx:
                    rb.ev(now, "cacador-" + kind, tk, "REAL não copiou", f"Caçador {nome}: já subiu {(xi - 1) * 100:.0f}% desde o início do pool (máx. {mx:g}%)")
                else:
                    self._spawn(self._real_buy(uid, {**tr, "_cz": {"entrada": nome, "alvo": c["cz_alvo_pct"], "stop": c["cz_stop_pct"],
                                                                 "max_h": c["cz_max_h"], "x_ini": xi}}, hp.get("px"), key))
                    foi_real = True
            elif kind in (c.get("cz_real_ents") or "") and not self.rcfg(uid).get("real_on"):
                self.rbook(uid).ev(now, "cacador-" + kind, tk, "REAL não copiou", f"Caçador {nome}: a carteira REAL está desligada (ligue em Carteira)")
            if not (c.get("cz_on") and c.get("on") and kind in (c.get("cz_ents") or "")):
                continue
            if not key:
                b.ev(now, "cacador-" + kind, tk, "não copiou", f"Caçador {nome}: não achei a chave do pool V4 pago em ETH")
                continue
            mx, xi = c.get("cz_entrada_max_pct") or 0, hp.get("x_ini")
            if mx and xi is not None and (xi - 1) * 100 > mx:
                b.ev(now, "cacador-" + kind, tk, "não copiou", f"Caçador {nome}: já subiu {(xi - 1) * 100:.0f}% desde o início do pool (máx. {mx:g}%)")
                continue
            sims.append((b, c, xi))
        if foi_real:
            await asyncio.sleep(0)            # deixa as compras REAL começarem (montar e enviar) antes de registrar a FICTÍCIA
        late = [x for x in sims if float(x[1].get("cz_sim_atraso_s") or 0) > 0]
        for b, c, xi in sims:
            if (b, c, xi) not in late:        # cz_sim_atraso_s = 0: o jeito antigo, no preço do sinal
                self._cz_sim_open(b, c, xi, tr, hp, key, nome, hp.get("px"), now)
        if late:
            self._spawn(self._cz_sim_late(late, tr, hp, key, nome))
        self.stat["cacador_entradas"] = self.stat.get("cacador_entradas", 0) + 1
        await self.flush()

    def _cz_sim_open(self, b, c: dict, xi, tr: dict, hp: dict, key: list, nome: str, px: float | None, t: float) -> dict | None:
        p = b.buy(tr, px, t, key, "cacador")
        if p:
            p["cz"] = {"entrada": nome, "alvo": c["cz_alvo_pct"], "stop": c["cz_stop_pct"], "max_h": c["cz_max_h"], "x_ini": xi}
            if hp.get("simbolo") or hp.get("nome"):
                p["nome"], p["simbolo"] = hp.get("nome"), hp.get("simbolo")
            b.dirty_pos.add(p["id"])
        return p

    async def _cz_sim_late(self, sims: list, tr: dict, hp: dict, key: list, nome: str) -> None:
        """0.32.523: a FICTÍCIA do Caçador entra depois de cz_sim_atraso_s, como a REAL, no preço do pool nesse momento. Se a REAL desta
        conta já comprou o mesmo token pela mesma entrada, usa o preço que ela pagou. Sem cotação (pool sem liquidez, rug) não entra:
        a REAL também não conseguiria."""
        t0 = time.time()
        for b, c, xi in sorted(sims, key=lambda x: float(x[1].get("cz_sim_atraso_s") or 0)):
            d = float(c.get("cz_sim_atraso_s") or 0)
            if t0 + d - time.time() > 0:
                await asyncio.sleep(t0 + d - time.time())
            rb = self.real.get(b.user_id)
            rp = next((x for x in rb.pos.values() if x.get("wallet") == tr["wallet"] and x.get("token") == tr["token"] and x.get("px_in")),
                      None) if rb is not None else None
            try:
                px, _ = await self.entry_price(tr, key, hp.get("px") or 1.0, float(c.get("cz_eth") or 0))
            except Exception:
                px = None
            if not px and rp:
                px = rp["px_in"] / (1 + float(c.get("slip_pct") or 0) / 100)
            if not px:
                b.ev(time.time(), tr["wallet"], tr["token"], "não copiou", f"Caçador {nome}: sem cotação do pool {d:g} s depois do sinal (a REAL também não compraria)")
                continue
            p = self._cz_sim_open(b, c, xi, tr, hp, key, nome, px, time.time())
            if p:
                p["px_sinal"], p["atraso_sim_s"] = hp.get("px"), d
                if hp.get("px"):
                    p["subiu_no_atraso_pct"] = round(100 * (px / hp["px"] - 1), 1)
                if rp:
                    self._align(b.user_id, rp)
        await self.flush()

    async def entry_price(self, tr: dict, key: list, px: float, eth: float | None = None) -> tuple[float | None, float | None]:
        """0.32.322: o preço que a cópia paga de verdade. O trader já comprou e empurrou o preço do pool; a fictícia entrava no preço
        médio DELE, que não existe mais. Cota no Quoter a compra do menor valor entre as contas que seguem o trader e devolve
        (preço de agora sem a taxa do pool, % acima do que o trader pagou). Sem cotação: (None, None) e vale o preço do trader."""
        auto = tr.get("_auto", True)
        amts = [eth] if eth else [b.cfg["eth_por_compra"] for b in self.books.values() if b.mode_of(tr["wallet"], auto)]
        wei = max(10 ** 13, int(min(amts or [0.01]) * 1e18))
        try:
            w = evm.words(await asyncio.wait_for(self._call(hoodsafe.QUOTER, v4_quote_data(key, wei, True)), 6))
        except Exception:
            return None, None
        if not w or not w[0]:
            return None, None
        now_px = wei * (1 - pool_fee(key, tr.get("fee"))) / w[0]
        return now_px, 100 * (now_px / px - 1)

    def _buy_all(self, tr: dict, v: dict, key: list | None, px: float | None, px_now: float | None = None,
                 acima: float | None = None) -> None:
        now = time.time()
        if not v["ok"] or not key:
            self.stat["barradas"] += 1
            why = "token barrado: " + (v.get("why") or "sem conferência")
            for b in self.books.values():
                if b.cfg.get("on") and b.follows(tr["wallet"], tr.get("_auto", True)):
                    b.ev(now, tr["wallet"], tr["token"], "não copiou", why)
            for uid, rc in list(self.real_cfg.items()):
                if rc.get("real_on") and self.book(uid).real_follows(tr["wallet"], tr.get("_auto", True)):
                    self.rbook(uid).ev(now, tr["wallet"], tr["token"], "REAL não copiou", why)
            return
        self.stat["copiadas"] += 1
        # 0.32.287: a REAL sai primeiro; a FICTÍCIA da mesma conta depois passa a usar o preço que a REAL pagou (_align)
        reais = 0
        perigo = self.w.danger_reason(tr["wallet"]) if hasattr(self.w, "danger_reason") else None
        auto = tr.get("_auto", True)
        espelho = {uid for uid in list(self.real_cfg) if self.mirrors(uid, tr["wallet"], auto)}
        for uid, rc in list(self.real_cfg.items()):
            if uid in espelho or (rc.get("real_espelho") and (self.books.get(uid) and self.books[uid].cfg.get("on"))):
                continue                            # 0.32.306/307: com o espelho a REAL só entra depois da FICTÍCIA, nunca sozinha
            if rc.get("real_on") and self.book(uid).real_follows(tr["wallet"], tr.get("_auto", True)):
                if tr["token"] in (self.book(uid).cfg.get("tokens_bloqueados") or []):
                    self.rbook(uid).ev(now, tr["wallet"], tr["token"], "REAL não copiou", "moeda bloqueada por você")
                    continue
                if perigo:                          # 0.32.295: trader PERIGO nunca compra na REAL, mesmo se já estava sendo copiado
                    self.rbook(uid).ev(now, tr["wallet"], tr["token"], "REAL não copiou", "trader marcado PERIGO: " + perigo)
                    continue
                bk = self.book(uid)                 # 0.32.322: atraso, preço já esticado e trader em pausa valem para a REAL também
                tarde = entry_block(bk.cfg, tr, now, acima, "manual" if tr["wallet"] in (bk.cfg.get("manual") or []) else "top",
                                    self.rbook(uid).trades)
                if tarde:
                    self.rbook(uid).ev(now, tr["wallet"], tr["token"], "REAL não copiou", tarde)
                    continue
                self._spawn(self._real_buy(uid, tr, px, key))
                reais += 1

        def sim() -> None:
            for uid, b in list(self.books.items()):
                why = b.follows(tr["wallet"], tr.get("_auto", True))
                if why and b.cfg.get("so_lp_presa", True) and v.get("lp_livre"):
                    b.ev(now, tr["wallet"], tr["token"], "não copiou", "liquidez solta: " + v["lp_livre"])
                    continue
                if why and b.cfg.get("so_verificado") and v.get("verificado") is not True:
                    b.ev(now, tr["wallet"], tr["token"], "não copiou", "contrato do token não verificado no explorador (opção \"Só token com contrato verificado\")")
                    continue
                if why:
                    p = b.buy(tr, px_now or px, now, key, why, trader_px=px, acima=acima)
                    if p and uid in espelho:
                        if perigo:
                            self.rbook(uid).ev(now, tr["wallet"], tr["token"], "REAL não copiou", "trader marcado PERIGO: " + perigo)
                            continue
                        self._spawn(self._real_buy(uid, {**tr, "_sim_id": p["id"]}, px, key))
        if reais:                                  # a FICTÍCIA entra na fila depois das compras REAL (elas começam primeiro)
            asyncio.get_running_loop().call_soon(sim)
        else:
            sim()

    # ------------------------------------------------------------------ carteira REAL
    async def get_key(self, uid: str):
        """(chave, endereço) da carteira da Robinhood da conta, ou (None, None). A chave nunca sai da memória do servidor."""
        k = self._keys.get(uid)
        if k and time.time() - k[2] < 300:
            return k[0], k[1]
        if self.vault is None:
            return None, None
        try:
            v = (await self.vault.load(uid)).get(HOOD_KEY_NAME)
            key = evm.parse_key(v) if v else None
        except Exception:
            key = None
        addr = evm.address_of(key) if key else None
        self._keys[uid] = (key, addr, time.time())
        if addr:
            self.rbook(uid).address = addr
        return key, addr

    def real_status(self, uid: str) -> dict:
        rc, rb = self.real_cfg.get(uid) or hoodreal.clean(None), self.real.get(uid)
        k = self._keys.get(uid)
        return {"permitido": self.real_allowed, "chave": bool(k and k[0]),
                "endereco": (k[1] if k else None) or (rb.address if rb else None),
                "ligada": bool(rc.get("real_on")), "desde": rc.get("on_since"), "saldo": rb.balance if rb else None}

    def _real_price(self, uid: str, rb, token: str, px: float, t: float) -> None:
        rc = self.rcfg(uid)
        for p in list(rb.pos.values()):
            if p["token"] != token or px <= 0:
                continue
            p["px_now"], p["px_t"] = px, t
            _, pct = rb.pnl_now(p, rc["real_slip_pct"])
            p["best_pct"], p["worst_pct"] = max(p.get("best_pct", 0), pct), min(p.get("worst_pct", 0), pct)
            rb.dirty_pos.add(p["id"])
            if self.mirrored(uid, p):
                continue
            if p.get("hold"):                      # 0.32.503: o hold só sai quando você vende
                continue
            cz = p.get("cz")
            if cz:                                 # 0.32.495: REAL do Caçador sai só pelo alvo, pelo stop e pelo tempo dele
                why = (f"Caçador: alvo +{cz['alvo']:g}%" if pct >= cz["alvo"] else
                       f"Caçador: stop −{cz['stop']:g}%" if cz["stop"] and pct <= -cz["stop"] else None)
                bk = self.books.get(uid)
                h = float(bk.cfg.get("cz_hold_pct") or 0) if bk is not None and bk.cfg.get("cz_hold_on") else 0.0
                bcfg = bk.cfg if bk is not None else {}
                why = why or cz_empate(p, bcfg, pct)
                if not why and not p.get("selling") and (p.get("sell_retry_at") or 0) <= time.time() and (pp := cz_parcial(p, bcfg, pct)):
                    rb.dirty_pos.add(p["id"])           # 0.32.511: saída em partes na REAL do Caçador
                    p["retry_frac"] = pp[0]            # se falhar, a nova tentativa do laço vende a mesma parte
                    self._spawn(self._real_sell(uid, p, pp[0], pp[1]))
                    continue
                if why and not p.get("selling") and (p.get("sell_retry_at") or 0) <= time.time():
                    if h and pct >= cz["alvo"]:    # 0.32.503: vende (100 − h)% e a sobra fica como hold
                        p["hold"], p["hold_de"] = h, {"entrada": cz.get("entrada"), "open_t": p["open_t"], "vendeu_t": time.time()}
                        p.pop("cz", None)
                        p["retry_frac"] = 1 - h / 100
                        self._spawn(self._real_sell(uid, p, 1 - h / 100, f"{why} · vendeu {100 - h:g}% e guardou {h:g}% (hold)"))
                    else:
                        p["retry_frac"] = 1.0
                        self._spawn(self._real_sell(uid, p, 1.0, why))
                continue
            why = f"stop de {rc['real_stop_pct']:g}%" if rc["real_stop_pct"] and pct <= -rc["real_stop_pct"] else \
                trail_hit(rc, p["best_pct"], pct, "real_")
            if not why and rc.get("real_sg_on") and p.get("aba") != "botao":
                # 0.32.332: REAL sem par da fictícia com stop de ganho próprio (começa desligado); o nível é o do cérebro
                bk = self.books.get(uid)
                sgn, _f = stopganho.nivel_de(self.sg_brain().get("cópia"), (bk.cfg.get("sg_fixo_pct") if bk else 0) or 0)
                if sgn is not None and pct >= sgn:
                    why = f"{stopganho.MOTIVO}: +{sgn:g}% ({pct:+.1f}% líquido)"
            if not why and pct > 0 and rc.get("real_sair_travado") and p["token"] in self.risky:
                why = "token com trava do criador (" + str(self.risky[p["token"]])[:60] + "): saiu no lucro"
            frac = 1.0
            if not why and p.get("espera") and (pct > 0 or not rc.get("real_trader_so_lucro")):
                why, frac = f"{p['espera']['motivo']} · vendeu ao ficar positivo ({pct:+.1f}%)", p["espera"]["frac"]
            if why and not p.get("selling") and (p.get("sell_retry_at") or 0) <= time.time():
                p.pop("espera", None)
                p["retry_frac"] = frac
                self._spawn(self._real_sell(uid, p, frac, why))

    def real_why_not(self, uid: str, tr: dict, rb, rc: dict) -> str | None:
        if not self.real_allowed:
            return "trava geral do servidor fechada (PUMP_REAL_ALLOWED)"
        if any(p["wallet"] == tr["wallet"] and p["token"] == tr["token"] for p in rb.pos.values()) or (tr["wallet"], tr["token"]) in rb.busy:
            return "já tem a posição REAL deste trader neste token"
        cz = str(tr.get("wallet") or "").startswith("cacador")
        if rc.get("real_um_por_token") and not cz and (any(p["token"] == tr["token"] and not p.get("cz") for p in rb.pos.values())
                                                       or any(t == tr["token"] and not str(w).startswith("cacador") for w, t in rb.busy)):
            return "já tem posição REAL neste token (de outro trader): uma entrada por token"
        # 0.32.505: o hold guardado não ocupa vaga (igual à FICTÍCIA): ele não tem saída automática e ficaria preso nas vagas
        if len([p for p in rb.pos.values() if not p.get("hold")]) + len(rb.busy) >= rc["real_max_abertas"]:
            return f"limite de {rc['real_max_abertas']} posições REAL abertas"
        lost = rb.lost_today(time.time())
        if lost >= rc["real_perda_dia"]:
            return f"perda do dia ({lost:.5f} ETH) chegou ao limite de {rc['real_perda_dia']:g} ETH: volta amanhã (00:00 UTC)"
        if rb.balance is not None and rb.balance < rc["real_eth_por_compra"] + hoodreal.GAS_RESERVE:
            return f"saldo da carteira ({rb.balance:.5f} ETH) menor que a compra + {hoodreal.GAS_RESERVE} ETH de gás"
        return None

    async def _real_buy(self, uid: str, tr: dict, px: float | None, pkey: list) -> None:
        rb, rc = self.rbook(uid), self.rcfg(uid)
        now = time.time()
        key, addr = await self.get_key(uid)
        why = "sem a chave da carteira da Robinhood" if not key else self.real_why_not(uid, tr, rb, rc)
        sv = self.safe.cached(tr["token"])
        if not why and not (sv and sv["ok"]):                    # a REAL nunca compra token sem conferência boa
            why = "token sem conferência de segurança aprovada"
        if not why and rc.get("real_so_lp_presa", True) and sv.get("lp_livre"):
            why = "liquidez solta: " + sv["lp_livre"]
        if why:
            rb.ev(now, tr["wallet"], tr["token"], "REAL não copiou", why)
            return
        k = (tr["wallet"], tr["token"])
        rb.busy.add(k)
        bk = self.books.get(uid)

        def sim_gone() -> bool:
            # 0.32.315 (caso TEXEL, 11/11: a fictícia fechou às 13:00:01 e a REAL comprou às 13:00:25, 5 s antes do criador tirar a
            # liquidez): com o espelho, a REAL só compra se o par da fictícia ainda estiver aberto
            return bool(tr.get("_sim_id") and bk is not None and tr["_sim_id"] not in bk.pos)
        try:
            async with rb.lock:
                if sim_gone() or tr["token"] in self.no_liq:
                    rb.ev(time.time(), tr["wallet"], tr["token"], "REAL não copiou",
                          "a fictícia já fechou esta posição antes da compra REAL sair" if sim_gone() else "o pool está sem liquidez")
                    return
                if rb.balance is None or time.time() - rb.balance_t > 30:
                    rb.balance, rb.balance_t = await self.chain.balance(addr) / 1e18, time.time()
                if rb.balance < rc["real_eth_por_compra"] + hoodreal.GAS_RESERVE:
                    rb.ev(now, tr["wallet"], tr["token"], "REAL não copiou", f"saldo da carteira ({rb.balance:.5f} ETH) menor que a compra + gás")
                    return
                until = time.time() + rc["real_max_hold_h"] * 3600 + 86400
                res = await self.chain.buy(key, addr, tr["token"], pkey, rc["real_eth_por_compra"], rc["real_slip_pct"], until)
            t = time.time()
            p = hoodreal.new_position(tr, res, t, px, pkey)
            if tr.get("_sim_id"):
                p["sim_id"] = tr["_sim_id"]
            if tr.get("_cz"):                      # 0.32.495: REAL do Caçador sai pelo alvo, stop e tempo do Caçador
                p["cz"], p["aba"] = tr["_cz"], "cacador"
            rb.pos[p["id"]] = p
            sp = bk.pos.get(p["sim_id"]) if p.get("sim_id") and bk is not None else None
            if sp and sp.get("tokens") and sp["tokens_left"] < sp["tokens"] * 0.999:
                fr = 1 - sp["tokens_left"] / sp["tokens"]     # a fictícia vendeu parte enquanto a REAL comprava: repete
                p["retry_frac"] = fr
                self._spawn(self._real_sell(uid, p, fr, f"fictícia já tinha vendido {fr * 100:.0f}%"))
            rb.dirty_pos.add(p["id"])
            rb.balance_t = 0
            rb.ev(t, tr["wallet"], tr["token"], "REAL comprou", f"{rc['real_eth_por_compra']:g} ETH, {t - tr['t']:.0f} s depois do trader", res["tx"])
            self._align(uid, p)
            log.info("Robinhood REAL: comprou %s… %.5f ETH (conta %s…)", tr["token"][:10], res["eth"], uid[:8])
        except Exception as e:
            rb.ev(time.time(), tr["wallet"], tr["token"], "REAL falhou", str(e)[:200])
            log.warning("Robinhood REAL: compra falhou (%s…): %s", tr["token"][:10], str(e)[:160])
        finally:
            rb.busy.discard(k)
            await self.flush()

    def _align(self, uid: str, rp: dict) -> None:
        """0.32.287 (pedido do dono: prioridade da REAL): a posição FICTÍCIA do mesmo trader e token passa a usar o preço de entrada que a
        REAL pagou de verdade (mesma quantidade em ETH; muda só quantos tokens isso compra), para as duas mostrarem o mesmo resultado."""
        b = self.books.get(uid)
        if not b or not rp.get("px_in"):
            return
        for p in b.pos.values():
            if p["wallet"] == rp["wallet"] and p["token"] == rp["token"] and not p.get("vendas") and abs(p["open_t"] - rp["open_t"]) < 600 and p.get("px_in"):
                k = p["px_in"] / rp["px_in"]
                p.update(tokens=p["tokens"] * k, tokens_left=p["tokens_left"] * k, px_in_ficticio=p["px_in"], px_in=rp["px_in"], alinhado_real=True)
                b.dirty_pos.add(p["id"])

    async def _real_sell(self, uid: str, p: dict, frac: float, motivo: str, manual: bool = False) -> dict | None:
        rb, rc = self.rbook(uid), self.rcfg(uid)
        if p.get("selling") or p["id"] not in rb.pos:
            return None
        if not manual and (p.get("sell_retry_at") or 0) > time.time():
            return None
        if manual and p["token"] in self.no_liq and time.time() - self.no_liq[p["token"]] < 120:
            return self._write_off(uid, p)
        p["selling"] = True
        frac = 1.0 if frac >= 0.95 else max(0.0, frac)
        try:
            key, addr = await self.get_key(uid)
            if not key:
                raise hoodreal.ChainError("sem a chave da carteira: cole a chave em Carteira para vender")
            left = int(p["raw_left"])
            raw = left if frac >= 1 else int(left * frac)
            async with rb.lock:
                try:
                    res = await self.chain.sell(key, addr, p["token"], p["key"], raw, rc["real_slip_pct"])
                except hoodreal.NoLiquidity:
                    self.mark_no_liq(p["token"], p.get("simbolo"))
                    if manual:
                        return self._write_off(uid, p)
                    raise
                except hoodreal.SellBlocked:
                    self.flag_no_sell(p["token"], p.get("simbolo"))
                    raise
                except hoodreal.ChainError as e:
                    # 0.32.307 (caso 4Robinhood, 11/11 11:55 UTC: comprou e 24 s depois fechou em -100% por uma leitura de saldo
                    # zero): só fecha com saldo zero lido 3 vezes, com 1 min entre elas e a posição aberta há 5 min ou mais
                    if "não tem mais" in str(e) and (int(p.get("zero_reads") or 0) < ZERO_READS - 1 or time.time() - p["open_t"] < ZERO_MIN_AGE_S):
                        p["zero_reads"] = int(p.get("zero_reads") or 0) + 1
                        raise hoodreal.ChainError(f"a carteira aparece sem o token (leitura {p['zero_reads']} de {ZERO_READS}); confere de novo em 1 min")
                    if "não tem mais" in str(e):
                        p["tokens_left"], p["raw_left"] = 0.0, "0"
                        tr = rb.close(p, time.time(), "a carteira não tem mais o token (vendido fora do sistema?)", p.get("px_now"))
                        rb.ev(time.time(), p["wallet"], p["token"], "REAL fechou", tr["motivo"])
                        return tr
                    raise
            t = time.time()
            p["raw_left"] = str(max(0, left - res["raw"]))
            p["tokens_left"] = max(0.0, p["tokens_left"] - res["raw"] / 1e18)
            p["proceeds"] += res["eth"]
            p["fees"] = p.get("fees", 0) + res.get("gas", 0)
            p["tx_last"] = res["tx"]
            for k in ("sell_error", "sell_retry_at", "retry_frac", "zero_reads"):
                p.pop(k, None)
            rb.balance_t = 0
            if int(p["raw_left"]) > 0 and frac >= 1 and res["raw"] < raw:
                # 0.32.314: o pool só aceitou uma parte (venda fracionada): registra a parte e tenta o resto em 20 s
                p.setdefault("vendas", []).append({"t": t, "frac": round(res["raw"] / left, 4) if left else 0, "eth": round(res["eth"], 6),
                                                   "motivo": motivo + " (parte que o pool aceitou)", "tx": res["tx"]})
                p["retry_frac"], p["sell_retry_at"] = 1.0, t + 20
                p["sell_error"] = "o pool aceitou só parte da venda; vendendo o resto em partes"
                rb.dirty_pos.add(p["id"])
                rb.ev(t, p["wallet"], p["token"], "REAL vendeu parte", f"{res['raw'] / left * 100:.0f}% · o pool não aceitou tudo de uma vez", res["tx"])
                return None
            if int(p["raw_left"]) > 0 and frac < 1 and p.get("hold"):
                # 0.32.505 (pedido do dono: "toda venda de hold fica no Histórico"): a parte vendida (inclusive os 80% do alvo do Caçador)
                # vira um trade fechado com o custo proporcional; o resto segue como hold
                fr = res["raw"] / left if left else frac
                cost = p["eth_in"] * fr
                p["proceeds"] -= res["eth"]
                p["fees"] = p.get("fees", 0) - res.get("gas", 0)
                p["eth_in"] = round(p["eth_in"] - cost, 9)
                tr = hold_part(p, fr, cost, res["eth"], res.get("gas", 0) + res["eth"] * float(p.get("fee") or 0), t, motivo,
                               p.get("px_now"), real=True)
                if "guardou" in motivo:
                    tr["hold_pct"] = p.get("hold")
                rb.trades.insert(0, tr)
                del rb.trades[3000:]
                rb.new_trades.append(tr)
                rb.dirty_pos.add(p["id"])
                rb.ev(t, p["wallet"], p["token"], "REAL vendeu parte", f"{fr * 100:.0f}% · {motivo}", res["tx"])
                return tr
            if int(p["raw_left"]) > 0 and frac < 1:
                p.setdefault("vendas", []).append({"t": t, "frac": round(frac, 4), "eth": round(res["eth"], 6), "motivo": motivo, "tx": res["tx"]})
                rb.dirty_pos.add(p["id"])
                rb.ev(t, p["wallet"], p["token"], "REAL vendeu parte", f"{frac * 100:.0f}% · {motivo}", res["tx"])
                return None
            tr = rb.close(p, t, motivo, p.get("px_now"))
            rb.ev(t, p["wallet"], p["token"], "REAL fechou", f"{motivo} · {tr['pnl_eth']:+.5f} ETH", res["tx"])
            return tr
        except Exception as e:
            p["sell_error"] = str(e)[:200]
            p["sell_retry_at"] = time.time() + (hoodreal.NO_LIQ_RETRY_S if isinstance(e, hoodreal.NoLiquidity) else
                                                60 if p.get("zero_reads") else hoodreal.RETRY_S)
            p.setdefault("retry_frac", frac)
            rb.dirty_pos.add(p["id"])
            rb.ev(time.time(), p["wallet"], p["token"], "REAL falhou ao vender", str(e)[:200])
            log.warning("Robinhood REAL: venda falhou (%s…): %s", p["token"][:10], str(e)[:160])
            if manual:
                raise
            return None
        finally:
            p["selling"] = False
            await self.flush()

    def _write_off(self, uid: str, p: dict) -> dict:
        """Vender à mão com o pool sem liquidez: dá baixa da posição REAL em 0 (fecha no histórico com a perda total e libera a vaga).
        Nada é enviado; os tokens continuam na carteira."""
        rb = self.rbook(uid)
        t = time.time()
        p["px_now"], p["px_src"] = 0.0, "sem_liquidez"
        tr = rb.close(p, t, "baixa: o criador tirou toda a liquidez do pool (os tokens ficam na carteira e valem 0)", 0.0)
        rb.ev(t, p["wallet"], p["token"], "REAL fechou", tr["motivo"])
        return tr

    # ------------------------------------------------------------------ laço (chamado pela leitura a cada volta)
    async def tick(self) -> None:
        now = time.time()
        if self.sombra.abertas:
            self.sombra.tempo(now, lambda tk: (self.w.px.get(tk) or (None,))[0])
        bal = now - self._rbal_at > 30
        if bal:
            self._rbal_at = now
        for uid, rb in list(self.real.items()):
            cf = self.rcfg(uid)
            bk = self.books.get(uid)
            for p in list(rb.pos.values()):
                if self.mirrored(uid, p):
                    if bk is not None and p["sim_id"] not in bk.pos and not p.get("selling") and now - p["open_t"] > 20 \
                            and (p.get("sell_retry_at") or 0) <= now:
                        p["retry_frac"] = 1.0                  # a fictícia já fechou (ex.: fechou enquanto a REAL comprava)
                        self._spawn(self._real_sell(uid, p, 1.0, "fictícia já fechou esta posição"))
                    elif p.get("sell_error") and (p.get("sell_retry_at") or 0) <= now and p.get("retry_frac"):
                        self._spawn(self._real_sell(uid, p, p["retry_frac"], "nova tentativa de venda"))
                    continue
                lim_h = float((p.get("cz") or {}).get("max_h") or cf["real_max_hold_h"])     # 0.32.495: Caçador tem o tempo dele
                if not p.get("hold") and now - p["open_t"] >= lim_h * 3600 and not p.get("selling"):
                    p["retry_frac"] = 1.0
                    self._spawn(self._real_sell(uid, p, 1.0, f"tempo máximo de {lim_h:g} h"))
                elif p.get("sell_error") and (p.get("sell_retry_at") or 0) <= now and p.get("retry_frac"):
                    self._spawn(self._real_sell(uid, p, p["retry_frac"], "nova tentativa de venda"))
            if bal and (rb.address or self.rcfg(uid).get("real_on")):
                _, addr = await self.get_key(uid)
                if addr:
                    try:
                        rb.balance, rb.balance_t = await self.chain.balance(addr) / 1e18, now
                    except Exception:
                        pass
        await asyncio.sleep(0)                     # 0.32.507: as vendas REAL disparadas acima começam antes do tempo da fictícia
        for b in self.books.values():
            b.timeouts(now)
        await self.price_tick(now)
        try:
            await self.rug_tick(now)
        except Exception as e:
            log.info("Robinhood: rug pull não conferido: %s", str(e)[:100])
        if now - self._dex_at >= DEX_S:
            self._dex_at = now
            await self.dex_tick(now)
        if now - self._follow_at >= FOLLOW_S:
            self._follow_at = now
            dev = now - getattr(self, "_devf_at", 0.0) >= DEV_S
            if dev:
                self._devf_at = now
            await self.follow_tick(now, dev)
            if dev:
                await self.risk_tick()
        await self.flush()

    async def price_tick(self, now: float) -> None:
        """Token aberto sem troca lida há PRICE_S: preço pela cotação de venda do Quoter (o que a posição receberia)."""
        n = 0
        for tk in self.held():
            last = max(self.w.px.get(tk, (0, 0))[1], self._px_at.get(tk, 0))
            if tk in self.no_liq:                             # pool sem liquidez: confere de novo a cada 10 min
                last = max(last, self.no_liq[tk] + hoodreal.NO_LIQ_RETRY_S - PRICE_S)
            if now - last < PRICE_S or n >= PRICE_MAX:
                continue
            pos = [p for b in self.books.values() for p in b.pos.values() if p["token"] == tk] + \
                  [p for rb in self.real.values() for p in rb.pos.values() if p["token"] == tk]
            key = next((p.get("key") for p in pos if p.get("key")), None)
            if not key:
                continue
            n += 1
            self._px_at[tk] = now
            try:                                              # 10% da menor posição: pouco impacto no preço do pool
                amt = max(10 ** 12, int(min(p["tokens_left"] for p in pos) * 1e17))
                w = evm.words(await self._call(hoodsafe.QUOTER, v4_quote_data(key, amt, False)))
            except Exception as e:
                # 0.32.309 (caso HOLD): o pool recusando até 10% da menor posição 3 vezes seguidas = venda travada
                if "revert" in str(e).lower():
                    try:                                       # 0.32.315: liquidez zero = o criador tirou o pool (rug pull)
                        liq = await self.chain.liquidity(key)
                    except Exception:
                        liq = None
                    if liq == 0:
                        self.mark_no_liq(tk, next((p.get("simbolo") for p in pos if p.get("simbolo")), None))
                        continue
                    self._q_fail[tk] = self._q_fail.get(tk, 0) + 1
                    if self._q_fail[tk] >= 3 and tk not in self.no_sell:
                        self.flag_no_sell(tk, next((p.get("simbolo") for p in pos if p.get("simbolo")), None))
                        log.warning("Robinhood: venda travada no pool de %s… (Quoter recusa)", tk[:10])
                continue
            self._q_fail.pop(tk, None)
            if self.no_liq.pop(tk, None) is not None:          # a liquidez voltou
                self.risky.pop(tk, None)
                self.no_sell.pop(tk, None)
                log.info("Robinhood: a liquidez do pool de %s… voltou", tk[:10])
            if not w or not w[0]:
                continue
            fee = next((p["fee"] for p in pos if isinstance(p.get("fee"), (int, float)) and 0 <= p["fee"] <= FEE_MAX), pool_fee(key))
            px = w[0] / amt / (1 - fee)                       # o Quoter já tira a taxa do pool: volta ao preço sem ela
            self.w.px[tk] = (px, now)
            self._px_ok[tk] = now
            self._set_src(tk, "rede")
            for uid, rb in list(self.real.items()):       # 0.32.507: REAL antes da fictícia
                self._real_price(uid, rb, tk, px, now)
            await asyncio.sleep(0)
            for b in self.books.values():
                b.on_price(tk, px, now)

    # ------------------------------------------------------------------ preço reserva, nome e saída do trader / dev (0.32.290)
    def _positions(self, tk: str) -> list[tuple]:
        """(uid, posição, é_real) de todas as contas abertas no token."""
        # 0.32.507: as REAL vêm primeiro (saída do trader e do dev começa pela REAL)
        return [(uid, p, True) for uid, rb in self.real.items() for p in rb.pos.values() if p["token"] == tk] + \
               [(uid, p, False) for uid, b in self.books.items() for p in b.pos.values() if p["token"] == tk]

    def _set_src(self, tk: str, src: str) -> None:
        for _, p, _ in self._positions(tk):
            p["px_src"] = src

    async def dex_tick(self, now: float) -> None:
        """Nome e símbolo dos tokens abertos e, para o token sem preço novo há DEX_STALE (Quoter falhou, pool sem liquidez),
        o preço do par em ETH da DexScreener (o mesmo do gráfico). Uma consulta para até DEX_BATCH tokens."""
        tks = sorted(self.held())
        stale = [tk for tk in tks if tk not in self.no_liq and now - max(self.w.px.get(tk, (0, 0))[1], self._px_ok.get(tk, 0)) >= DEX_STALE]
        need = list(dict.fromkeys(stale + [tk for tk in tks if tk not in self.meta]))[:DEX_BATCH]
        if not need:
            return
        try:
            js = (await self.http.get(DEX_URL + ",".join(need), timeout=10)).json()
        except Exception as e:
            log.info("Robinhood: DexScreener não respondeu: %s", str(e)[:120])
            return
        best: dict[str, tuple] = {}
        for pr in js if isinstance(js, list) else []:
            base = pr.get("baseToken") or {}
            tk = (base.get("address") or "").lower()
            if tk not in need:
                continue
            if base.get("symbol") or base.get("name"):
                if len(self.meta) > 5000:
                    for k in list(self.meta)[:1000]:
                        self.meta.pop(k, None)
                self.meta[tk] = {"nome": str(base.get("name") or "")[:40], "simbolo": str(base.get("symbol") or "")[:20]}
            try:                                   # 0.32.501: total de tokens (valor de mercado ÷ preço) para o market cap da Sala
                fdv, pu = float(pr.get("fdv") or pr.get("marketCap") or 0), float(pr.get("priceUsd") or 0)
                if fdv > 0 and pu > 0 and tk in self.meta:
                    self.meta[tk]["supply"] = fdv / pu
            except (TypeError, ValueError):
                pass
            q = ((pr.get("quoteToken") or {}).get("address") or "").lower()
            try:
                px, liq = float(pr.get("priceNative") or 0), float((pr.get("liquidity") or {}).get("usd") or 0)
            except (TypeError, ValueError):
                continue
            if q in (WETH, ZERO) and px > 0 and (tk not in best or liq > best[tk][1]):
                best[tk] = (px, liq)
        for tk in tks:
            m = self.meta.get(tk)
            if m:
                for _, p, _ in self._positions(tk):
                    if p.get("nome") != m["nome"] or p.get("simbolo") != m["simbolo"]:
                        p.update(m)
        for tk in stale:
            if tk not in best:
                continue
            px = best[tk][0]
            self.w.px[tk] = (px, now)
            for uid, rb in list(self.real.items()):       # 0.32.507: REAL antes da fictícia
                self._real_price(uid, rb, tk, px, now)
            await asyncio.sleep(0)
            for b in self.books.values():
                b.on_price(tk, px, now)
            self._set_src(tk, "dexscreener")

    async def _balance(self, tk: str, who: str) -> int | None:
        try:
            w = evm.words(await self._call(tk, SEL_BAL + "0" * 24 + who.lower()[2:]))
            return int(w[0]) if w else None
        except Exception:
            return None

    async def _dev_of(self, tk: str, now: float) -> str:
        """Quem criou o token: remetente da transação que criou o contrato (Blockscout). Guarda; tenta de novo em 30 min."""
        if tk in self.dev and (self.dev[tk] or now - self._dev_at.get(tk, 0) < 1800):
            return self.dev[tk]
        self._dev_at[tk] = now
        dev = ""
        try:
            a = (await self.http.get(f"{EXPLORER}/api/v2/addresses/{tk}", timeout=10)).json() or {}
            h = a.get("creation_transaction_hash") or a.get("creation_tx_hash")
            if h:
                tx = (await self.http.get(f"{EXPLORER}/api/v2/transactions/{h}", timeout=10)).json() or {}
                dev = ((tx.get("from") or {}).get("hash") or "").lower()
            if not dev:
                dev = (a.get("creator_address_hash") or "").lower()
        except Exception as e:
            log.info("Robinhood: criador do token %s não veio: %s", tk[:10], str(e)[:100])
        self.dev[tk] = dev if len(dev) == 42 else ""
        if len(self.dev) > 5000:
            for k in list(self.dev)[:1000]:
                self.dev.pop(k, None)
        return self.dev[tk]

    def _real_trader_exit(self, uid: str, p: dict, frac: float, motivo: str, now: float) -> None:
        """Venda da REAL puxada pelo trader: igual à da fictícia (trader_exit), com real_trader_so_lucro."""
        rc, rb = self.rcfg(uid), self.rbook(uid)
        if rc.get("real_trader_so_lucro") and rb.pnl_now(p, rc["real_slip_pct"])[1] <= 0:
            ant = (p.get("espera") or {}).get("frac") or 0.0
            p["espera"] = {"frac": round(1.0 if frac >= 0.95 else 1 - (1 - ant) * (1 - frac), 4), "motivo": motivo, "t": now}
            rb.dirty_pos.add(p["id"])
            if not ant:
                rb.ev(now, p["wallet"], p["token"], "segurando", f"{motivo} · no prejuízo, espera ficar positivo")
            return
        if p.get("espera"):
            ant = p.pop("espera")["frac"]
            frac = 1.0 if frac >= 0.95 else 1 - (1 - ant) * (1 - frac)
        if p.get("selling") or (p.get("sell_retry_at") or 0) > now:
            return
        p["retry_frac"] = frac
        self._spawn(self._real_sell(uid, p, frac, motivo))

    def _exit(self, uid: str, p: dict, real: bool, regra: str, motivo: str, now: float) -> None:
        if p.get("hold"):
            return                                   # 0.32.503: o hold só sai quando você vende
        if p.get("cz") and regra in ("sair_trader", "sair_dev"):
            return                                   # 0.32.489: posição do Caçador sai só pelo alvo, pelo stop e pelo tempo dela
        so_trader = regra == "sair_trader"
        if real:
            if self.mirrored(uid, p):
                return
            if self.rcfg(uid).get("real_" + regra):
                if so_trader:
                    self._real_trader_exit(uid, p, 1.0, motivo, now)
                elif not p.get("selling") and (p.get("sell_retry_at") or 0) <= now:
                    p["retry_frac"] = 1.0
                    self._spawn(self._real_sell(uid, p, 1.0, motivo))
        else:
            b = self.books.get(uid)
            if b and b.cfg.get(regra) and p["id"] in b.pos:
                (b.trader_exit if so_trader else b.sell)(p, 1.0, None, now, motivo)

    async def risk_tick(self) -> None:
        """0.32.314 (pedido do dono: "se o criador bloqueia o token, nome em amarelo e sair se estiver positivo"): lê o contrato de cada
        token aberto (cache de 24 h no Safety.scan). Função de travar/taxar a venda → o token entra em `risky`."""
        for tk in sorted(self.held()):
            if tk in self.risky:
                continue
            try:
                sc = await self.safe.scan(tk)
            except Exception:
                continue
            if sc.get("perigo"):
                self.risky[tk] = "contrato pode: " + ", ".join(sc["perigo"][:3])
        held = self.held()
        for tk in [t for t in self.risky if t not in held and t not in self.no_sell]:
            self.risky.pop(tk, None)

    async def follow_tick(self, now: float, dev_too: bool = True) -> None:
        """Acompanha o trader copiado e o dev de cada token aberto pelo saldo na rede (pega também a venda que a leitura das
        trocas não viu, como a feita por outra rota). Trader com ≤5% do maior saldo visto saiu; dev com metade ou menos saiu."""
        tks = sorted(self.held())
        if not tks:
            return
        i = self._follow_i % len(tks)
        tks = (tks[i:] + tks[:i])[:FOLLOW_MAX]
        self._follow_i = i + len(tks)
        for tk in tks:
            pos = self._positions(tk)
            for who in sorted({p["wallet"] for _, p, _ in pos if str(p["wallet"]).startswith("0x")}):   # botão e Caçador: sem trader
                bal = await self._balance(tk, who)
                if bal is None:
                    continue
                for uid, p, real in [x for x in pos if x[1]["wallet"] == who]:
                    first = "trader_max" not in p
                    top = max(int(p.get("trader_max") or 0), bal)
                    p["trader_max"], p["trader_bal"] = str(top), str(bal)
                    (self.rbook(uid) if real else self.book(uid)).dirty_pos.add(p["id"])
                    if top > 0 and bal <= top * TRADER_OUT:
                        self._exit(uid, p, real, "sair_trader", "trader saiu da moeda", now)
                    elif first and bal == 0 and now - p["open_t"] >= OLD_POS_S:
                        self._exit(uid, p, real, "sair_trader", "trader saiu da moeda (saldo zero)", now)
            if not dev_too:
                continue
            dev = await self._dev_of(tk, now)
            if not dev:
                continue
            bal = await self._balance(tk, dev)
            if bal is None:
                continue
            for uid, p, real in self._positions(tk):
                top = max(int(p.get("dev_max") or 0), bal)
                p["dev"], p["dev_max"], p["dev_bal"] = dev, str(top), str(bal)
                if top > 0 and bal <= top * DEV_OUT:
                    caiu = 100 * (1 - bal / top)
                    self._exit(uid, p, real, "sair_dev", f"dev vendeu {caiu:.0f}% da moeda" if bal else "dev saiu da moeda", now)

    # ------------------------------------------------------------------ chave, liga/desliga, valores
    async def set_key(self, uid: str, value: str) -> str:
        key = evm.parse_key(value)
        await self.vault.save(uid, HOOD_KEY_NAME, value.strip())
        self._keys.pop(uid, None)
        _, addr = await self.get_key(uid)
        return addr or evm.address_of(key)

    async def remove_key(self, uid: str) -> None:
        self.rcfg(uid)["real_on"] = False
        await self.vault.delete(uid, HOOD_KEY_NAME)
        self._keys.pop(uid, None)
        rb = self.real.get(uid)
        if rb:
            rb.address, rb.balance = None, None
        self.book(uid).dirty_book = True
        await self.flush()

    async def set_real(self, uid: str, on: bool) -> dict:
        rc = self.rcfg(uid)
        if on:
            if not self.real_allowed:
                raise ValueError("a trava geral do servidor está fechada (PUMP_REAL_ALLOWED=false): nada é enviado")
            key, _ = await self.get_key(uid)
            if not key:
                raise ValueError("cole antes a chave privada da carteira da Robinhood em Carteira")
            rc["real_on"], rc["on_since"] = True, time.time()
        else:
            rc["real_on"] = False
        self.book(uid).dirty_book = True
        await self.flush()
        return self.real_status(uid)

    async def save_real_cfg(self, uid: str, raw: dict, nota: str | None = TELA) -> dict:
        antes = self.cfg_snap(uid)
        rc = self.rcfg(uid)
        keep = {k: rc[k] for k in ("real_on", "on_since", "hist_desde", "hist_desde_sim") if k in rc}
        self.real_cfg[uid] = {**hoodreal.clean(raw, rc), **keep}
        self.book(uid).dirty_book = True
        await self.flush()
        if nota:
            await self.cfg_note(uid, antes, nota)
        return self.real_cfg[uid]

    async def save_book_cfg(self, uid: str, raw: dict, nota: str | None = TELA) -> dict:
        antes = self.cfg_snap(uid)
        b = self.book(uid)
        old = b.cfg["saldo_inicial"]
        b.cfg = clean_cfg(raw, b.cfg)
        b.cash += b.cfg["saldo_inicial"] - old             # mudar o saldo inicial soma/tira a diferença do saldo
        b.dirty_book = True
        await self.flush()
        if nota:
            await self.cfg_note(uid, antes, nota)
        return b.cfg

    # ------------------------------------------------------------------ 0.32.319: histórico da configuração e voltar
    # Pedido do dono (11/11): "as configurações ficam salvas e eu posso voltar para o que era antes", como no PUMP FUN Solana (0.32.199).
    def cfg_snap(self, uid: str) -> dict:
        b, rc = self.book(uid), self.rcfg(uid)
        out = {k: v for k, v in b.cfg.items() if k not in HIST_SKIP}
        out.update({k: v for k, v in rc.items() if k not in HIST_SKIP})
        return json.loads(json.dumps(out))              # cópia: as listas não mudam junto com a configuração

    async def _hist(self, uid: str) -> list[dict]:
        h = self.hist.get(uid)
        if h is None:
            h = []
            if self.db is not None:
                try:
                    h = await self.db.select("hood_config_versions", {"user_id": uid}, order="n.desc", limit=HIST_MAX) or []
                except Exception as e:
                    log.warning("Robinhood: histórico de configuração não leu: %s", str(e)[:120])
            self.hist[uid] = h
        return h

    async def _hist_put(self, uid: str, v: dict) -> None:
        if self.db is None:
            return
        try:
            await self.db.insert("hood_config_versions", {"user_id": uid, **v}, upsert=True, on_conflict="user_id,n")
        except Exception as e:
            log.warning("Robinhood: versão da configuração não gravou: %s", str(e)[:120])

    async def cfg_note(self, uid: str, antes: dict, origem: str) -> None:
        """Guarda uma versão quando a configuração mudou. Na primeira, guarda antes como estava. Mudanças na tela em até HIST_JUNTA_S
        viram uma versão só."""
        agora = self.cfg_snap(uid)
        if agora == antes:
            return
        h = await self._hist(uid)
        now = time.time()
        if not h:
            v0 = {"n": 1, "em": _iso(now - 1), "origem": "como estava antes do histórico", "cfg": antes}
            h.insert(0, v0)
            await self._hist_put(uid, v0)
        last = h[0]
        if origem == TELA and last.get("origem") == TELA and last["n"] > 1 and now - _ts(last.get("em")) < HIST_JUNTA_S:
            last.update(cfg=agora, em=_iso(now))
            await self._hist_put(uid, last)
            return
        v = {"n": int(last["n"]) + 1, "em": _iso(now), "origem": str(origem)[:120], "cfg": agora}
        h.insert(0, v)
        del h[HIST_MAX:]
        await self._hist_put(uid, v)

    async def cfg_history(self, uid: str) -> dict:
        h = await self._hist(uid)
        out = []
        for i, v in enumerate(h):
            prev = h[i + 1]["cfg"] if i + 1 < len(h) else None
            out.append({"n": v["n"], "em": v.get("em"), "origem": v.get("origem"),
                        "mudou": [] if prev is None else _cfg_diff(prev, v["cfg"])})
        atual = self.cfg_snap(uid)
        return {"versoes": out, "atual_n": h[0]["n"] if h and h[0]["cfg"] == atual else None}

    async def cfg_back(self, uid: str, n: int, keys: list | None = None) -> dict:
        """Volta as opções (todas ou só keys) para como estavam na versão n. Nunca liga a REAL nem a fictícia, nem mexe no saldo."""
        h = await self._hist(uid)
        v = next((x for x in h if x["n"] == n), None)
        if v is None:
            raise ValueError("versão não encontrada")
        atual = self.cfg_snap(uid)
        mud = {k: val for k, val in v["cfg"].items() if k not in HIST_SKIP and atual.get(k) != val and (keys is None or k in keys)}
        if not mud:
            return {"mudou": 0}
        sim = {k: val for k, val in mud.items() if not k.startswith("real_")}
        real = {k: val for k, val in mud.items() if k.startswith("real_")}
        antes = atual
        if sim:
            await self.save_book_cfg(uid, sim, nota=None)
        if real:
            await self.save_real_cfg(uid, real, nota=None)
        await self.cfg_note(uid, antes, f"voltou para a versão {n}" + ("" if keys is None else f" ({len(mud)} opções)"))
        return {"mudou": len(mud)}

    # 0.32.313 (pedido do dono: "copiar config de um outro usuário e na carteira mostrar se tá igual ou diferente", como na Solana)
    COPY_SKIP = ("on", "saldo_inicial", "manual", "modo", "bloqueados", "tokens_bloqueados")

    def share_cfg(self, uid: str) -> dict | None:
        """Configuração de uma conta para comparar e copiar. Fica de fora o que é pessoal: fictícia ligada, saldo inicial e REAL ligada
        (essa nunca é copiada). Traders seguidos e bloqueios vêm à parte. None = a conta nunca abriu o /hood."""
        b, rc = self.books.get(uid), self.real_cfg.get(uid)
        if b is None and rc is None:
            return None
        cfg = b.cfg if b is not None else CFG_DEFAULT
        sim = {k: cfg.get(k, v) for k, v in CFG_DEFAULT.items() if k not in self.COPY_SKIP}
        real = {k: v for k, v in hoodreal.clean(rc or {}, rc or {}).items() if k != "real_on"}
        return {"sim": sim, "real": real, "manual": list(cfg.get("manual") or []), "modo": dict(cfg.get("modo") or {}),
                "bloqueados": list(cfg.get("bloqueados") or []), "tokens_bloqueados": list(cfg.get("tokens_bloqueados") or [])}

    async def copy_cfg(self, uid: str, peer: str, keys: list | None, traders: bool = False, bloqueios: bool = False) -> dict:
        """Copia da outra conta as opções pedidas (keys; None = todas). traders soma os traders que ela copia (com o modo dela, menos os
        que esta conta bloqueou); bloqueios soma as listas de bloqueados. Nunca liga a REAL nem mexe no saldo."""
        if peer == uid:
            raise ValueError("escolha outra conta")
        src = self.share_cfg(peer)
        if src is None:
            raise ValueError("essa conta ainda não abriu a Robinhood")
        want = set(keys) if keys is not None else set(src["sim"]) | set(src["real"])
        sim = {k: v for k, v in src["sim"].items() if k in want}
        real = {k: v for k, v in src["real"].items() if k in want}
        b = self.book(uid)
        cfg = b.cfg
        if bloqueios:
            sim["bloqueados"] = list(dict.fromkeys(list(cfg.get("bloqueados") or []) + src["bloqueados"]))
            sim["tokens_bloqueados"] = list(dict.fromkeys(list(cfg.get("tokens_bloqueados") or []) + src["tokens_bloqueados"]))
        if traders:
            bl = set(sim.get("bloqueados") or cfg.get("bloqueados") or [])
            add = [w for w in src["manual"] if w not in bl]
            sim["manual"] = list(dict.fromkeys(list(cfg.get("manual") or []) + add))[:MANUAL_MAX]
            sim["modo"] = {**{w: src["modo"][w] for w in add if w in src["modo"]}, **dict(cfg.get("modo") or {})}
        n_sim = sum(1 for k, v in sim.items() if cfg.get(k) != v)
        rc0 = self.rcfg(uid)
        n_real = sum(1 for k, v in real.items() if rc0.get(k) != v)
        antes = self.cfg_snap(uid)
        if sim:
            await self.save_book_cfg(uid, sim, nota=None)
        if real:
            await self.save_real_cfg(uid, real, nota=None)
        await self.cfg_note(uid, antes, "copiou de outro usuário")
        return {"ficticia": n_sim, "real": n_real, "cfg": self.book(uid).cfg, "real_cfg": self.rcfg(uid)}

    async def block_token(self, uid: str, token: str, on: bool) -> list:
        """0.32.303 (pedido do dono): moeda bloqueada nunca é comprada nesta conta (cópia nem botão Comprar)."""
        b = self.book(uid)
        antes = self.cfg_snap(uid)
        tk = (token or "").strip().lower()
        bl = [x for x in (b.cfg.get("tokens_bloqueados") or []) if x != tk]
        if on:
            if len(bl) >= BLOCK_MAX:
                raise ValueError(f"no máximo {BLOCK_MAX} moedas bloqueadas")
            bl.append(tk)
        b.cfg = clean_cfg({"tokens_bloqueados": bl}, b.cfg)
        if on and tk not in b.cfg["tokens_bloqueados"]:
            raise ValueError("moeda inválida")
        b.dirty_book = True
        await self.flush()
        await self.cfg_note(uid, antes, ("bloqueou" if on else "desbloqueou") + " uma moeda")
        return b.cfg["tokens_bloqueados"]

    async def token_key(self, token: str) -> list | None:
        """Chave do pool V4 pago em ETH de um token, a partir das trocas vistas (a mais recente primeiro)."""
        tk = token.lower()
        tried = set()
        for t in reversed(self.w.trades):
            if t["token"] != tk or t.get("quote") != "ETH" or t.get("pool") in tried:
                continue
            tried.add(t.get("pool"))
            k = await self.pool_key(t.get("pool") or "", tk)
            if k:
                return k
            if len(tried) >= 3:
                break
        return None

    async def check_token(self, token: str) -> dict:
        """Conferência de golpe de uma moeda, sem esperar a cópia (Dinheiro entrando e botão Comprar)."""
        tk = token.lower()
        v = self.safe.cached(tk)
        if v is not None:
            return v
        key = await self.token_key(tk)
        if not key:
            return self.safe.mark(tk, False, "sem pool da Uniswap V4 pago em ETH: a cópia não consegue comprar esta moeda", sem_pool=True)
        trader = next((t["wallet"] for t in reversed(self.w.trades) if t["token"] == tk and t["side"] == "buy"), None)
        amt = next((t["amount"] for t in reversed(self.w.trades) if t["token"] == tk and t["side"] == "buy"), 0)
        return await self.safe.check(tk, key, trader, int(amt * 1e18), pool_fee(key))

    async def buy_token(self, uid: str, token: str, modo: str) -> dict:
        """0.32.303 (pedido do dono: "um botão de começar a copiar a moeda e já entramos no trade"): compra a moeda agora, na FICTÍCIA,
        na REAL ou nas 2, com o valor por compra de cada carteira. Só com a conferência de golpe aprovada; sai pelas regras da carteira
        (stop, stop móvel, tempo máximo), porque não há trader para seguir a venda."""
        tk = (token or "").strip().lower()
        if modo not in MODOS:
            raise ValueError("modo inválido")
        b = self.book(uid)
        if tk in (b.cfg.get("tokens_bloqueados") or []):
            raise ValueError("moeda bloqueada por você: desbloqueie em Honeypot e bloqueadas")
        v = await self.check_token(tk)
        if not v.get("ok"):
            raise ValueError("a conferência de golpe barrou esta moeda: " + (v.get("why") or "sem conferência"))
        rug = await self.rug_check(tk)
        if rug:
            raise ValueError(rug)
        key = await self.token_key(tk)
        if not key:
            raise ValueError("não achei o pool desta moeda em ETH")
        now = time.time()
        px = (self.w.px.get(tk) or (None, 0))[0]
        if not px:
            w = evm.words(await self._call(hoodsafe.QUOTER, v4_quote_data(key, 10 ** 15, True)))
            px = 1e15 / w[0] if w and w[0] else None
        if not px:
            raise ValueError("sem preço desta moeda agora")
        tr = {"wallet": "botao", "token": tk, "t": now, "tx": None, "eth": None, "amount": 0, "_auto": False}
        out = {"ficticia": None, "real": None}
        sp = None
        if modo in ("sim", "ambas") and b.cfg.get("so_lp_presa", True) and v.get("lp_livre"):
            out["ficticia"] = "liquidez solta: " + v["lp_livre"]
        elif modo in ("sim", "ambas"):               # 0.32.308: a FICTÍCIA primeiro; a REAL fica presa a ela (espelho)
            sp = b.buy(tr, px, now, key, "botao")
            out["ficticia"] = "comprou" if sp else (b.events[0]["motivo"] if b.events else "não comprou")
        if modo in ("real", "ambas"):
            rc = self.rcfg(uid)
            if not rc.get("real_on"):
                out["real"] = "a carteira REAL está desligada (ligue em Carteira)"
            else:
                self._spawn(self._real_buy(uid, {**tr, "_sim_id": sp["id"]} if sp and rc.get("real_espelho") else tr, px, key))
                out["real"] = "enviando a compra REAL"
        await self.flush()
        return out

    async def block(self, uid: str, wallet: str, on: bool) -> list:
        """Bloqueia (para de copiar e nunca mais copia nesta conta) ou desbloqueia um trader. 0.32.302, pedido do dono."""
        b = self.book(uid)
        antes = self.cfg_snap(uid)
        w = (wallet or "").strip().lower()
        bl = [x for x in (b.cfg.get("bloqueados") or []) if x != w]
        if on:
            if len(bl) >= BLOCK_MAX:
                raise ValueError(f"no máximo {BLOCK_MAX} traders bloqueados")
            bl.append(w)
            b.cfg = clean_cfg({"manual": [x for x in (b.cfg.get("manual") or []) if x != w]}, b.cfg)
        b.cfg = clean_cfg({"bloqueados": bl}, b.cfg)
        if on and w not in b.cfg["bloqueados"]:
            raise ValueError("carteira inválida")
        b.dirty_book = True
        await self.flush()
        await self.cfg_note(uid, antes, ("bloqueou" if on else "desbloqueou") + " um trader")
        return b.cfg["bloqueados"]

    async def follow(self, uid: str, wallet: str, on: bool, modo: str = "ambas") -> list:
        """Liga (no modo sim, real ou ambas) ou desliga a cópia de um trader nesta conta (botões do ranking)."""
        b = self.book(uid)
        antes = self.cfg_snap(uid)
        cur = list(b.cfg.get("manual") or [])
        modos = dict(b.cfg.get("modo") or {})
        w = (wallet or "").strip().lower()
        if on and modo not in MODOS:
            raise ValueError("modo inválido")
        if on and w in (b.cfg.get("bloqueados") or []):
            raise ValueError("este trader está bloqueado: desbloqueie em Top traders → Bloqueados para copiar")
        perigo = self.w.danger_reason(w) if on and hasattr(self.w, "danger_reason") else None
        if perigo:                                  # 0.32.295 (pedido do dono): botão travado também no servidor
            raise ValueError("trader marcado PERIGO, não dá para copiar: " + perigo)
        if on and w not in cur:
            if len(cur) >= MANUAL_MAX:
                raise ValueError(f"no máximo {MANUAL_MAX} traders copiados à mão")
            cur.append(w)
        elif not on:
            cur = [x for x in cur if x != w]
        if on:
            modos[w] = modo
        b.cfg = clean_cfg({"manual": cur}, b.cfg)
        b.cfg = clean_cfg({"modo": modos}, b.cfg)
        if on and w not in b.cfg["manual"]:
            raise ValueError("carteira inválida")
        b.dirty_book = True
        await self.flush()
        await self.cfg_note(uid, antes, ("passou a copiar" if on else "parou de copiar") + " um trader")
        return b.cfg["manual"]

    def user_summary(self, uid: str, now: float | None = None) -> dict:
        """0.32.294 (pedido do dono): uma linha por conta em Administração. Não cria carteira para quem nunca abriu o /hood."""
        now = now or time.time()
        b, rb, rc = self.books.get(uid), self.real.get(uid), self.real_cfg.get(uid) or {}
        f = None
        if b is not None:
            w = b.wallet(now)
            f = {"ligada": bool(b.cfg.get("on")), "resultado": w["resultado"], "abertas": w["abertas"], "fechadas": w["fechadas"],
                 "acerto": w["acerto"], "taxas": w["taxas"], "traders": len(b.cfg.get("manual") or [])}
        k = self._keys.get(uid)
        r = {"ligada": bool(rc.get("real_on")), "chave": bool(k and k[0]) or bool(rb and rb.address),
             "endereco": (k[1] if k else None) or (rb.address if rb else None), "abertas": len(rb.pos) if rb else 0,
             "fechadas": len(rb.trades) if rb else 0, "resultado": round(sum(x["pnl_eth"] for x in rb.trades), 6) if rb else 0.0,
             "saldo": rb.balance if rb else None}
        return {"ficticia": f, "real": r}

    async def reset_sim(self, uid: str) -> dict:
        """0.32.298 (pedido do dono: "botão na carteira fictícia para zerar e começar do zero, limpando o histórico"): apaga as
        posições abertas, os trades fechados e os eventos SÓ da FICTÍCIA desta conta e volta o saldo para o saldo inicial.
        Valores da cópia, traders seguidos e tudo da REAL ficam como estão."""
        b = self.book(uid)
        n_pos, n_tr = len(b.pos), len(b.trades)
        rb = self.real.get(uid)
        for rp in (rb.pos.values() if rb else []):  # a REAL não é vendida: as posições presas à fictícia se soltam
            if rp.pop("sim_id", None):
                rp["solta"] = "fictícia zerada"
                rb.dirty_pos.add(rp["id"])
        b.closed_pos |= set(b.pos)
        b.pos.clear()
        b.trades.clear()
        b.new_trades.clear()
        b.dirty_pos.clear()
        b.events.clear()
        b.cash = b.cfg["saldo_inicial"]
        b.dirty_book = True
        b.ev(time.time(), "", "", "zerou", f"carteira fictícia zerada: {n_pos} abertas e {n_tr} fechadas apagadas")
        if self.db is not None and hasattr(self.db, "_req"):
            try:                                   # trade da fictícia não tem "real" no data; o da REAL tem real=true
                await self.db._req("DELETE", "hood_trades", {"user_id": f"eq.{uid}", "data->>real": "is.null"}, None, "return=minimal")
            except Exception as e:
                log.warning("Robinhood: histórico fictício não foi apagado no banco: %s", str(e)[:160])
        await self.flush()
        return {"abertas": n_pos, "fechadas": n_tr, "saldo": b.cash}

    async def hide_real_hist(self, uid: str, on: bool) -> dict:
        """0.32.505 (pedido do dono, 28/11: "zerar o histórico REAL antigo"): esconde da tela os trades REAL fechados até agora, sem
        apagar (é registro de dinheiro de verdade). A perda do dia continua contando tudo. on=False mostra de novo."""
        rc = self.rcfg(uid)
        n = len(self.rbook(uid).trades)
        if on:
            rc["hist_desde"] = time.time()
        else:
            rc.pop("hist_desde", None)
        self.book(uid).dirty_book = True
        await self.flush()
        return {"escondidas": n if on else 0, "desde": rc.get("hist_desde")}

    async def hide_hist_before(self, uid: str, real: bool, ate: float | None) -> dict:
        """0.32.512 (pedido do dono, 28/11: "remove os trades antigos, deixa só os novos"): esconde do Histórico, dos resultados e dos
        períodos os trades fechados ANTES de `ate` (FICTÍCIA ou REAL). Não apaga nada do banco; ate=None mostra tudo de novo.
        O saldo da carteira não muda (o dinheiro desses trades já entrou ou saiu)."""
        rc = self.rcfg(uid)
        k = "hist_desde" if real else "hist_desde_sim"
        if ate:
            rc[k] = float(ate)
        else:
            rc.pop(k, None)
        L = self.rbook(uid).trades if real else self.book(uid).trades
        self.book(uid).dirty_book = True
        await self.flush()
        return {"escondidas": sum(1 for x in L if (x.get("close_t") or 0) < float(ate)) if ate else 0, "desde": rc.get(k)}

    def hist_trades(self, uid: str, real: bool) -> list[dict]:
        """Trades fechados que a tela mostra (sem os escondidos por hist_desde / hist_desde_sim)."""
        rc = self.rcfg(uid)
        desde = float(rc.get("hist_desde" if real else "hist_desde_sim") or 0)
        L = self.rbook(uid).trades if real else self.book(uid).trades
        return [x for x in L if (x.get("close_t") or 0) >= desde] if desde else list(L)

    def real_txs(self, uid: str, n: int = 15) -> list[dict]:
        """0.32.512 (pedido do dono: "na Carteira, as últimas transações"): compras e vendas da carteira REAL com o hash, a partir das
        posições abertas e dos trades fechados guardados (vale depois de reiniciar). Abastecimentos de outra rede não entram."""
        rb = self.real.get(uid)
        if rb is None:
            return []
        out = []
        def nome(x):
            return x.get("simbolo") or x.get("nome") or (x.get("token") or "")[:10]
        for x in list(rb.pos.values()) + list(rb.trades[:200]):
            if x.get("tx_in"):
                out.append({"t": x.get("open_t"), "tipo": "compra", "token": x.get("token"), "nome": nome(x), "eth": -float(x.get("eth_in") or 0), "tx": x["tx_in"]})
            for v in x.get("vendas") or []:
                if v.get("tx"):
                    out.append({"t": v.get("t"), "tipo": "venda", "token": x.get("token"), "nome": nome(x), "eth": float(v.get("eth") or 0), "tx": v["tx"],
                                "parte": v.get("frac")})
            if x.get("tx_out"):
                parc = sum(float(v.get("eth") or 0) for v in x.get("vendas") or [])
                out.append({"t": x.get("close_t"), "tipo": "venda", "token": x.get("token"), "nome": nome(x),
                            "eth": round(float(x.get("eth_out") or 0) - parc, 9), "tx": x["tx_out"]})
        seen, res = set(), []
        for e in sorted(out, key=lambda e: e.get("t") or 0, reverse=True):
            if e["tx"] in seen:
                continue
            seen.add(e["tx"])
            res.append(e)
            if len(res) >= n:
                break
        return res

    def periodos(self, uid: str, real: bool) -> dict:
        """0.32.512 (pedido do dono: "o histórico de períodos igual ao do pump"): períodos diários (01, 02…) dos trades fechados da
        carteira, fechando à meia-noite de Berlim. Usa a mesma conta do BOOST (boostperiodos.build); os campos *_sol são ETH aqui."""
        from datetime import datetime, timezone
        from . import boostperiodos
        iso = lambda t: datetime.fromtimestamp(float(t), timezone.utc).isoformat() if t else None
        L = [{"pnl_sol": float(x.get("pnl_eth") or 0), "sol_in": float(x.get("eth_in") or 0), "pnl_pct": float(x.get("pnl_pct") or 0),
              "symbol": x.get("simbolo") or x.get("nome") or (x.get("token") or "")[:10], "mint": x.get("token"),
              "closed_at": iso(x.get("close_t")), "opened_at": iso(x.get("open_t")), "reason": x.get("motivo")}
             for x in self.hist_trades(uid, real) if x.get("close_t")]
        r = boostperiodos.build(L, lambda _t: boostperiodos.ABA)
        r["moeda"] = "ETH"
        return r

    def close_manual(self, uid: str, pid: str, frac: float = 1.0) -> dict | None:
        b = self.book(uid)
        p = b.pos.get(pid)
        if not p:
            return None
        if p.get("hold"):                          # 0.32.505: hold vende a parte escolhida e a venda fica no Histórico
            return b.sell_hold(p, frac, None, time.time(), f"hold vendido por você ({min(100, frac * 100):.0f}%)")
        return b.sell(p, 1.0, None, time.time(), "vendido por você")

    async def close_real(self, uid: str, pid: str, frac: float = 1.0) -> dict | None:
        p = self.rbook(uid).pos.get(pid)
        if not p:
            return None
        if p.get("hold") and frac < 0.95:
            return await self._real_sell(uid, p, frac, f"hold vendido por você ({frac * 100:.0f}%)", manual=True)
        return await self._real_sell(uid, p, 1.0, "hold vendido por você (100%)" if p.get("hold") else "vendido por você", manual=True)

    async def close_all(self, uid: str, real: bool) -> dict:
        if not real:
            b = self.book(uid)
            out = [b.sell(p, 1.0, None, time.time(), "vendido por você (vender todas)") for p in list(b.pos.values())]
            await self.flush()
            return {"vendidas": len([x for x in out if x]), "falhas": 0}
        ok = bad = 0
        for p in list(self.rbook(uid).pos.values()):
            try:
                if await self._real_sell(uid, p, 1.0, "vendido por você (vender todas)", manual=True):
                    ok += 1
            except Exception:
                bad += 1
        return {"vendidas": ok, "falhas": bad}

    # ------------------------------------------------------------------ telas
    def mirror_report(self, uid: str, now: float) -> dict:
        """0.32.308 (pedido do dono: "verificação completa: a REAL tem que seguir 100% a fictícia"): cada posição aberta da FICTÍCIA
        com o par na REAL (ou o motivo de não ter), e as posições REAL que não estão presas a nenhuma da fictícia."""
        b, rb, rc = self.book(uid), self.rbook(uid), self.rcfg(uid)
        par = {p.get("sim_id"): p for p in rb.pos.values() if p.get("sim_id")}
        linhas = []
        for p in sorted(b.pos.values(), key=lambda x: x["open_t"], reverse=True):
            rp = par.get(p["id"])
            why = None
            if not rp:
                ev = next((e for e in rb.events if e.get("token") == p["token"] and e["t"] >= p["open_t"] - 5
                           and e.get("acao") in ("REAL não copiou", "REAL falhou")), None)
                why = (ev["acao"] + ": " + (ev.get("motivo") or "")) if ev else (
                    "a REAL estava desligada" if not rc.get("real_on") else "o espelho estava desligado" if not rc.get("real_espelho")
                    else "compra REAL ainda saindo" if any(t == p["token"] for _, t in rb.busy)
                    else "posição de antes do espelho (0.32.306) ou de trader copiado só na FICTÍCIA")
            linhas.append({"token": p["token"], "nome": p.get("nome"), "simbolo": p.get("simbolo"), "wallet": p["wallet"], "open_t": p["open_t"],
                           "real": bool(rp), "real_open_t": rp["open_t"] if rp else None, "motivo": why})
        soltas = [{"token": p["token"], "nome": p.get("nome"), "simbolo": p.get("simbolo"), "wallet": p["wallet"], "open_t": p["open_t"],
                   "motivo": p.get("solta") or "comprada antes do espelho ou fora da fictícia: segue as regras da REAL"}
                  for p in rb.pos.values() if not p.get("sim_id")]
        n = len(linhas)
        return {"ligado": bool(rc.get("real_espelho")), "ficticia": n, "com_real": sum(1 for x in linhas if x["real"]),
                "linhas": linhas, "soltas": soltas}

    def _names(self, evs: list[dict]) -> dict:
        """Nome e símbolo dos tokens citados nos eventos (as posições e os trades já levam o seu)."""
        return {e["token"]: self.meta[e["token"]] for e in evs if e.get("token") in self.meta}

    def _supply(self, items: list[dict]) -> list[dict]:
        """0.32.501 (pedido do dono: market cap da entrada e de agora na Sala da Robinhood): põe o total de tokens (da DexScreener) em
        cada posição ou trade da resposta, sem guardar."""
        for x in items:
            s = (self.meta.get(x.get("token")) or {}).get("supply")
            if s:
                x["supply"] = s
        return items

    def _fill_names(self, book) -> None:
        """0.32.496 (caso MoonBoy, 28/11: a compra do Caçador saiu antes de o nome do token chegar e ficou "0xcbbb23"): posição e trade
        sem nome ganham o nome e o símbolo da DexScreener assim que eles chegam (a posição aberta fica guardada com o nome)."""
        if book is None:
            return
        for p in list(book.pos.values()):
            m = self.meta.get(p.get("token"))
            if m and not p.get("simbolo") and (m.get("simbolo") or m.get("nome")):
                p["nome"], p["simbolo"] = m.get("nome"), m.get("simbolo")
                book.dirty_pos.add(p["id"])
        for t in book.trades[:500]:
            m = self.meta.get(t.get("token"))
            if m and not t.get("simbolo") and (m.get("simbolo") or m.get("nome")):
                t["nome"], t["simbolo"] = m.get("nome"), m.get("simbolo")

    def painel(self, uid: str, now: float | None = None, real: bool = False) -> dict:
        now = now or time.time()
        b = self.book(uid)
        rc = self.rcfg(uid)
        self._fill_names(b)
        self._fill_names(self.real.get(uid))
        base = {"rug": self.rug, "cfg_sim": b.cfg, "padrao": CFG_DEFAULT, "real_cfg": rc, "real_padrao": hoodreal.REAL_DEFAULT,
                "stop_ganho": self.sg_view(uid),
                "real_status": self.real_status(uid), "seguranca": {**self.safe.summary(now), "copia": self.stat},
                "copiaria": self.w.ranking(now)["copiaria"], "explorer": EXPLORER,
                "eth_usd": getattr(self.w, "eth_usd", None), "riscos": dict(list(self.risky.items())[-300:])}
        rb = self.rbook(uid)
        desde = float(rc.get("hist_desde") or 0)
        rtr = [x for x in rb.trades if (x.get("close_t") or 0) >= desde] if desde else rb.trades
        sdesde = float(rc.get("hist_desde_sim") or 0)            # 0.32.512: trades antigos escondidos também na FICTÍCIA
        str_ = [x for x in b.trades if (x.get("close_t") or 0) >= sdesde] if sdesde else b.trades
        base["porque"] = why_lost(rtr if real else str_, now)
        # 0.32.505 (caso BITGOIN: o hold aparecia e sumia): a Carteira mostra os holds das DUAS carteiras, não só a do topo
        holds = []
        for bk, rl in ((b, False), (rb, True)):
            for p in bk.pos.values():
                if not p.get("hold"):
                    continue
                v, pc = (rb.pnl_now(p, rc["real_slip_pct"]) if rl else b.pnl_now(p))
                holds.append({**{k: p.get(k) for k in ("id", "token", "open_t", "eth_in", "tokens_left", "hold", "hold_de", "nome", "simbolo",
                                                       "px_now", "sell_error", "selling")},
                              "real": rl, "pnl_eth": round(v, 6), "pnl_pct": round(pc, 2), "sem_liquidez": p["token"] in self.no_liq})
        base["holds"] = sorted(holds, key=lambda x: x["open_t"], reverse=True)
        base["hist_desde"] = desde or None
        base["hist_escondidas"] = len(rb.trades) - len(rtr)
        base["hist_desde_sim"] = sdesde or None
        base["hist_escondidas_sim"] = len(b.trades) - len(str_)
        base["real_txs"] = self.real_txs(uid)                    # 0.32.512: últimas transações da carteira REAL (Carteira)
        if real:
            base["espelho"] = self.mirror_report(uid, now)
            pos = []
            for p in sorted(rb.pos.values(), key=lambda x: x["open_t"], reverse=True):
                v, pct = rb.pnl_now(p, rc["real_slip_pct"])
                pos.append({**{k: p.get(k) for k in ("id", "wallet", "token", "open_t", "px_in", "px_now", "px_t", "eth_in", "proceeds",
                                                      "best_pct", "worst_pct", "lag_s", "tx_in", "vendas", "sell_error", "selling",
                                                      "nome", "simbolo", "px_src", "dev", "espera", "sim_id", "solta", "aba", "cz", "hold", "hold_de", "tokens_left")}, "venda_travada": p["token"] in self.no_sell, "sem_liquidez": p["token"] in self.no_liq,
                            "pnl_eth": round(v, 6), "pnl_pct": round(pct, 2), "real": True,
                            "fecha_em": p["open_t"] + float((p.get("cz") or {}).get("max_h") or rc["real_max_hold_h"]) * 3600})
            w = rb.wallet(now, rc["real_slip_pct"], periods, rtr)
            return {**base, "real": True, "carteira": w, "posicoes": self._supply(pos),
                    "trades": self._supply([dict(t) for t in rtr[:500]]), "eventos": rb.events[:100], "nomes": self._names(rb.events[:100])}
        pos = []
        for p in sorted(b.pos.values(), key=lambda x: x["open_t"], reverse=True):
            v, pct = b.pnl_now(p)
            pos.append({**{k: p.get(k) for k in ("id", "wallet", "token", "open_t", "px_in", "px_now", "px_t", "eth_in", "proceeds",
                                                  "best_pct", "worst_pct", "lag_s", "tx_in", "vendas", "nome", "simbolo",
                                                  "px_src", "dev", "espera", "aba", "cz", "hold", "hold_de", "tokens_left")}, "venda_travada": p["token"] in self.no_sell, "sem_liquidez": p["token"] in self.no_liq,
                        "pnl_eth": round(v, 6), "pnl_pct": round(pct, 2),
                        "fecha_em": p["open_t"] + float((p.get("cz") or {}).get("max_h") or b.cfg["max_hold_h"]) * 3600})
        return {**base, "real": False, "carteira": b.wallet(now, str_), "posicoes": self._supply(pos), "trades": self._supply([dict(t) for t in str_[:500]]), "eventos": b.events[:100],
                "nomes": self._names(b.events[:100])}

    # ------------------------------------------------------------------ banco (hood_books, hood_positions, hood_trades)
    async def flush(self) -> None:
        if self.db is None:
            for b in list(self.books.values()) + list(self.real.values()):
                b.dirty_pos.clear()
                b.closed_pos.clear()
                b.new_trades.clear()
                if hasattr(b, "dirty_book"):
                    b.dirty_book = False
            return
        for b in list(self.books.values()):
            try:
                if b.dirty_book:
                    await self.db.insert("hood_books", {"user_id": b.user_id, "cfg": {**b.cfg, "real": self.rcfg(b.user_id)}, "cash": b.cash},
                                         upsert=True, on_conflict="user_id")
                    b.dirty_book = False
                if b.new_trades:
                    rows = [{"id": x["id"], "user_id": b.user_id, "t": x["close_t"], "data": x} for x in b.new_trades]
                    await self.db.insert("hood_trades", rows, upsert=True, on_conflict="id")
                    b.new_trades.clear()
                for pid in list(b.closed_pos):
                    await self.db.delete("hood_positions", {"id": pid, "user_id": b.user_id})
                    b.closed_pos.discard(pid)
                ids = set(b.dirty_pos)
                rows = [{"id": pid, "user_id": b.user_id, "data": b.pos[pid]} for pid in ids if pid in b.pos]
                if rows:
                    await self.db.insert("hood_positions", rows, upsert=True, on_conflict="id")
                b.dirty_pos -= ids
            except Exception as e:
                log.warning("Robinhood: carteira fictícia não gravou: %s", str(e)[:160])
        for rb in list(self.real.values()):
            try:
                if rb.new_trades:
                    rows = [{"id": x["id"], "user_id": rb.user_id, "t": x["close_t"], "data": x} for x in rb.new_trades]
                    await self.db.insert("hood_trades", rows, upsert=True, on_conflict="id")
                    rb.new_trades.clear()
                for pid in list(rb.closed_pos):
                    await self.db.delete("hood_positions", {"id": pid, "user_id": rb.user_id})
                    rb.closed_pos.discard(pid)
                ids = set(rb.dirty_pos)
                rows = [{"id": pid, "user_id": rb.user_id, "data": {k: v for k, v in rb.pos[pid].items() if k != "selling"}}
                        for pid in ids if pid in rb.pos]
                if rows:
                    await self.db.insert("hood_positions", rows, upsert=True, on_conflict="id")
                rb.dirty_pos -= ids
            except Exception as e:
                log.warning("Robinhood: carteira REAL não gravou: %s", str(e)[:160])

    async def load(self) -> None:
        if self.db is None:
            return
        try:
            rr = await self.db.select("hood_state", {"k": "rug"}) or []
            if rr and isinstance(rr[0].get("v"), dict):
                self.rug = rr[0]["v"]
        except Exception as e:
            log.warning("Robinhood: lista de rug pull não carregou: %s", str(e)[:160])
        ajustar = []
        for r in await self.db.select("hood_books", None) or []:
            velho = r.get("cfg") or {}
            novo, rc, mudou = upgrade_cfg(velho)
            b = self.books[r["user_id"]] = Book(r["user_id"], novo, r.get("cash"))
            b.close_hook = self._sim_closed
            b.risky = self.risky
            self._sg_wire(b)
            b.dirty_book = novo.get("cfg_v") != velho.get("cfg_v")
            if isinstance(rc, dict):
                self.real_cfg[r["user_id"]] = {**hoodreal.clean(rc, rc), **{k: rc[k] for k in ("real_on", "on_since", "hist_desde", "hist_desde_sim") if k in rc}}
            if mudou:                                # guarda no Histórico da configuração como estava antes (dá para voltar)
                vr = velho.get("real") if isinstance(velho.get("real"), dict) else {}
                antes = {k: v for k, v in {**clean_cfg({**velho, "cfg_v": CFG_V}), **hoodreal.clean(vr, vr)}.items() if k not in HIST_SKIP}
                ajustar.append((r["user_id"], json.loads(json.dumps(antes))))
        for uid, antes in ajustar:
            try:
                await self.cfg_note(uid, antes, AJUSTE)
                log.info("Robinhood: configuração da conta %s… ajustada (0.32.322); a anterior está no Histórico da configuração", uid[:8])
            except Exception as e:
                log.warning("Robinhood: ajuste da configuração não entrou no histórico: %s", str(e)[:120])
        for r in await self.db.select("hood_positions", None) or []:
            d = r.get("data")
            if not isinstance(d, dict) or not r.get("user_id"):
                continue
            if repair(d):
                log.warning("Robinhood: posição %s com a taxa do pool errada, refeita", r["id"])
            if d.get("nome") or d.get("simbolo"):
                self.meta[d["token"]] = {"nome": d.get("nome") or "", "simbolo": d.get("simbolo") or ""}
            if d.get("real"):
                self.rbook(r["user_id"]).pos[r["id"]] = d
                if d.get("corrigido"):
                    self.real[r["user_id"]].dirty_pos.add(r["id"])
            elif r["user_id"] in self.books:
                self.books[r["user_id"]].pos[r["id"]] = d
                if d.get("corrigido"):
                    self.books[r["user_id"]].dirty_pos.add(r["id"])
        for r in await self.db.select("hood_trades", None, order="t.desc", limit=20000) or []:
            d = r.get("data")
            if not isinstance(d, dict):
                continue
            b = self.rbook(r["user_id"]) if d.get("real") and r.get("user_id") else self.books.get(r.get("user_id"))
            if b is not None and len(b.trades) < KEEP_TRADES:
                b.trades.append(d)
        n = self.rug_scan_old()
        if n:
            log.info("Robinhood: %d token(s) com rug pull antigo entram na lista de bloqueados", n)
        # 0.32.332: volta a seguir as sombras do stop de ganho que estavam abertas antes de reiniciar
        self.sombra.restaurar([x for b in self.books.values() for x in b.trades], time.time())
