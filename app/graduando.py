"""0.32.583 (pedido do dono, 01/12/2026): GRADUANDO — tokens da pump.fun perto de completar a curva, ANTES de graduar.

Totalmente à parte do BOOST (app/boostmig.py e app/pumpfun.py não são usados nem alterados): opções próprias `pump_gr_*`,
laço próprio (Configurações → Consultas → "Graduando") e carteira fictícia própria.

A ideia
- Milhares de tokens nascem por dia e quase nenhum completa a curva. Quem chega a 80–95% da curva costuma atrair compra
  (todo mundo vê "quase graduando"), e a graduação em si às vezes dá um salto, às vezes um despejo logo depois.
- O GRADUANDO entra na reta final da curva, com a curva SUBINDO RÁPIDO, e sai em uma de duas formas (escolha do usuário):
  "antes" = vende quando a curva chega a X% (não corre o risco do despejo da migração) ou
  "depois" = segura a graduação e vende N segundos depois (pega o salto, corre o risco do despejo).
  Em qualquer modo: stop de perda, stop móvel, "curva parou" (ninguém comprando há N s) e "curva caiu N pontos".
- Começa SÓ NA FICTÍCIA, numa CARTEIRA PRÓPRIA (classe Carteira, tabela graduando_carteira): não usa a carteira fictícia
  comum nem o motor de cópia, então nunca ocupa token, vaga ou saldo do BOOST. Não existe REAL nesta aba.

De onde vêm os dados (grátis)
- Token novo: o `create` da PumpPortal que o monitor já recebe (não abre conexão nova).
- Curva: a conta on-chain da curva da pump.fun (getMultipleAccounts, até 100 por consulta, mesma leitura do preço da curva):
  reservas reais de token → % da curva, reservas virtuais → preço, byte 48 → completou (graduou).
  Os tokens que morrem saem da lista cedo (poucas consultas). Os quase graduando são lidos a cada ~3 s.
- Também entram os "graduating" da lista do Explorar (só leitura: a lógica do Explorar não muda).
- Depois de graduar: preço pela consulta de pools já existente (DexScreener) por 15 min, para o estudo saber se deu salto ou
  despejo.

Estudo (para decidir com número, não com achismo): para cada faixa da curva (50…95%), quantos tokens que chegaram lá
graduaram, quanto renderia comprar naquela faixa e sair ao graduar, 2 min depois, no topo, e quanto perdeu quem não graduou.
Cada token que passou de 50% da curva e terminou o acompanhamento vira uma linha em graduando_historico (gravada pelo laço,
lida de volta ao subir o servidor): o estudo não zera no reinício nem no deploy.
"""
from __future__ import annotations

import base64
import time
from collections import deque

INIT_RT = 793_100_000 * 10 ** 6          # reservas reais de token no começo da curva (6 casas); 0 = curva completa
WATCH_S = 3600                           # acompanha token criado há até 60 min (depois só se já passou de 50%)
COLD_S = 20.0                            # leitura da curva dos tokens "frios"
HOT_S = 3.0                              # leitura dos que estão perto da faixa de entrada de alguém
HOT_PROG = 50.0
STUCK_S = 30 * 60                        # curva sem subir por 30 min = fim do acompanhamento (não graduou)
POST_S = 15 * 60                         # acompanha o preço depois de graduar
POST_EVERY_S = 15.0
MAX_TRACK = 3000
SAMPLES_MAX = 240
BANDS = (50, 60, 70, 80, 90, 95)
FEES_RT_PCT = 2.5                        # custo estimado de ida e volta (taxa da pump.fun/PumpSwap + prioridade), para o estudo
DONE_MAX = 20000                         # linhas do estudo em memória (~14 dias); o banco guarda tudo
HIST_DIAS = 14                           # janela do estudo carregada ao subir (graduando_historico; depois disso vai para o arquivo)

REGRAS_PADRAO = {"mode": "antes", "exit_prog": 97.0, "post_s": 60.0, "stall_s": 90.0, "drop_pts": 8.0}


def parse_curve(raw: bytes, quote_of=None) -> dict | None:
    """Conta da curva → {prog, px, real_sol, complete, creator} (None = não é curva da pump.fun em SOL)."""
    if len(raw) < 49:
        return None
    vt = int.from_bytes(raw[8:16], "little")
    vs = int.from_bytes(raw[16:24], "little")
    rt = int.from_bytes(raw[24:32], "little")
    rs = int.from_bytes(raw[32:40], "little")
    complete = raw[48] == 1
    if quote_of is not None and quote_of(raw) is not None:
        return {"outra_moeda": True}
    if not complete and vs < 29_000_000_000:          # mesma conferência do preço da curva: cotada em outra moeda
        return {"outra_moeda": True}
    prog = 100.0 if complete else max(0.0, min(100.0, (1 - rt / INIT_RT) * 100))
    out = {"prog": round(prog, 2), "real_sol": round(rs / 1e9, 3), "complete": complete,
           "px": (vs / 1e9) / (vt / 1e6) if vt and not complete else None}
    return out


def _pct(a, b):
    try:
        return (float(b) / float(a) - 1) * 100 if a and b else None
    except (TypeError, ValueError, ZeroDivisionError):
        return None


def _med(xs: list):
    xs = sorted(x for x in xs if x is not None)
    if not xs:
        return None
    n = len(xs)
    return round(xs[n // 2] if n % 2 else (xs[n // 2 - 1] + xs[n // 2]) / 2, 2)


def speed(b: dict, now: float, win: float) -> float | None:
    """Pontos da curva ganhos nos últimos `win` segundos (None sem leitura antiga o bastante)."""
    s = b.get("s") or []
    if len(s) < 2:
        return None
    old = None
    for t, p, *_ in s:
        if t <= now - win:
            old = p
        else:
            break
    if old is None:
        t0, p0 = s[0][0], s[0][1]
        if now - t0 < win * 0.5:
            return None
        old = p0
    return round(s[-1][1] - old, 2)


class Graduando:
    def __init__(self, clock=time.time):
        self.clock = clock
        self.items: dict[str, dict] = {}
        self.done: deque = deque(maxlen=DONE_MAX)
        self.pending: list[dict] = []            # linhas do estudo ainda não gravadas no banco
        self.svc = None
        self.rpc = None                       # async (keys) → lista de contas (getMultipleAccounts base64)
        self.seed = None                      # () → [{"mint", "symbol", "name", "creator"}] (lista "graduating" do Explorar)
        self.hot_from = HOT_PROG              # menor "entrar a partir de X%" − 15 entre os admins (o hub ajusta)
        self.on = False
        # 0.32.585 (dono, 01/12: "uma hora e nada aparecendo"): diagnóstico na tela — tokens novos recebidos e quando, voltas do
        # laço, último erro e quantos saíram sem leitura da curva (antes sumiam sem contar)
        self.st = {"criados": 0, "acompanhando": 0, "graduaram": 0, "morreram": 0, "consultas": 0, "erros": 0,
                   "outra_moeda": 0, "ultima_t": None, "novo_t": None, "ignorados_off": 0, "voltas": 0, "sem_leitura": 0,
                   "erro": None, "erro_t": None}

    # ------------------------------------------------------------------ entrada de tokens
    def on_create(self, ev: dict, t: float | None = None) -> None:
        if not self.on:
            self.st["ignorados_off"] += 1
            return
        self.st["novo_t"] = self.clock()
        m = str(ev.get("mint") or "")
        if not m or m in self.items:
            return
        self.st["criados"] += 1
        self.add(m, t or self.clock(), ev.get("symbol"), ev.get("name"), ev.get("traderPublicKey"), "novo")

    def add(self, m: str, t0: float, symbol=None, name=None, creator=None, src: str = "novo") -> dict | None:
        if m in self.items:
            return self.items[m]
        if len(self.items) >= MAX_TRACK:
            low = min(self.items.values(), key=lambda x: (x.get("peak") or 0, x["t0"]))
            self.items.pop(low["mint"], None)
        now = self.clock()
        b = {"mint": m, "t0": t0, "seen_t": now, "symbol": str(symbol or "")[:20], "name": str(name or "")[:40],
             "creator": creator, "src": src, "s": [], "peak": 0.0, "last_up": now, "q": 0.0, "prog_t": {}, "px_at": {},
             "grad_t": None, "grad_px": None, "post": [], "pq": 0.0, "users": {}}
        self.items[m] = b
        return b

    # ------------------------------------------------------------------ laço
    def _due(self, b: dict, now: float) -> bool:
        p = b["s"][-1][1] if b["s"] else 0.0
        return now - b["q"] >= (HOT_S if p >= self.hot_from else COLD_S)

    def _dead(self, b: dict, now: float) -> str | None:
        if b.get("hold"):
            return None                                 # alguém tem posição do Graduando: segue lendo o preço
        if b.get("grad_t"):
            return "acompanhado" if now - b["grad_t"] > POST_S else None
        if not b.get("s"):                              # ainda sem leitura: não decide pela idade (o "pico" seria 0)
            return "sem leitura" if now - b["seen_t"] > 120 else None
        age, pk = now - b["t0"], b.get("peak") or 0
        if b.get("outra_moeda"):
            return "outra moeda"
        if (age > 180 and pk < 3) or (age > 600 and pk < 10) or (age > 1200 and pk < 25) or (age > WATCH_S and pk < 50):
            return "não andou"
        if now - b["last_up"] > STUCK_S:
            return "parou"
        return None

    async def tick(self, now: float | None = None) -> None:
        now = self.clock() if now is None else now
        if not self.on or self.rpc is None:
            return
        if self.seed is not None:
            try:
                for x in self.seed() or []:
                    if x.get("mint") and x["mint"] not in self.items:
                        self.add(x["mint"], float(x.get("created") or now), x.get("symbol"), x.get("name"), x.get("creator"), "explorar")
            except Exception:
                pass
        for m, why in [(m, self._dead(b, now)) for m, b in list(self.items.items())]:
            if why:
                self._finish(self.items.pop(m), now, why)
        due = [b for b in self.items.values() if not b.get("grad_t") and self._due(b, now)]
        due.sort(key=lambda b: -(b["s"][-1][1] if b["s"] else 0))
        for i in range(0, min(len(due), 600), 100):
            chunk = due[i:i + 100]
            await self._read(chunk, now)
        grads = [b for b in self.items.values() if b.get("grad_t") and now - b["pq"] >= (5.0 if b.get("hold") else POST_EVERY_S)]
        if grads and self.svc is not None:
            for b in grads:
                b["pq"] = now
            try:
                # set_price=False: não troca um preço recente que o monitor já tem (só preenche se não houver)
                await self.svc._fetch_prices([b["mint"] for b in grads][:90], set_price=False)
            except Exception:
                self.st["erros"] += 1
            for b in grads:
                px = (self.svc.tokens.get(b["mint"]) or {}).get("price")
                if px:
                    b["post"].append((round(now, 1), float(px)))
                    del b["post"][:-80]
        self.st["acompanhando"] = len(self.items)
        self.st["ultima_t"] = now
        self.st["voltas"] += 1

    async def _read(self, chunk: list, now: float) -> None:
        pda = getattr(self.svc, "curve_pda", None)
        keys, by = [], {}
        for b in chunk:
            b["q"] = now
            k = pda(b["mint"]) if pda else None
            if k:
                keys.append(k)
                by[k] = b
        if not keys:
            return
        self.st["consultas"] += 1
        try:
            vals = await self.rpc(keys)
        except Exception:
            vals = None
        if vals is None:
            self.st["erros"] += 1
            return
        quote_of = getattr(self.svc, "curve_quote", None)
        for k, acc in zip(keys, vals):
            b = by[k]
            try:
                raw = base64.b64decode(acc["data"][0]) if acc else b""
            except Exception:
                raw = b""
            cur = parse_curve(raw, quote_of)
            if cur is None:
                continue
            if cur.get("outra_moeda"):
                b["outra_moeda"] = True
                self.st["outra_moeda"] += 1
                continue
            self.apply(b, cur, now)

    def apply(self, b: dict, cur: dict, now: float) -> None:
        p = float(cur["prog"])
        b.setdefault("prog0", p)                         # % da curva na 1ª leitura (o estudo só conta faixas vistas de baixo)
        if p > (b.get("peak") or 0) + 0.05:
            b["last_up"] = now
        b["peak"] = max(b.get("peak") or 0.0, p)
        b["real_sol"] = cur.get("real_sol")
        if cur.get("complete"):
            if not b.get("grad_t"):
                b["grad_t"] = now
                last_px = next((x[2] for x in reversed(b["s"]) if x[2]), None)
                b["grad_px"] = last_px
                self.st["graduaram"] += 1
            b["s"].append((round(now, 1), 100.0, None))
        else:
            px = cur.get("px")
            b["s"].append((round(now, 1), p, px))
            for band in BANDS:
                if p >= band and band not in b["prog_t"]:
                    b["prog_t"][band] = round(now, 1)
                    b["px_at"][band] = px
        del b["s"][:-SAMPLES_MAX]

    def _finish(self, b: dict, now: float, why: str | None) -> None:
        if why == "sem leitura":
            self.st["sem_leitura"] += 1
        if not b.get("s"):
            return
        if not b.get("grad_t") and why in ("não andou", "parou"):
            self.st["morreram"] += 1
        if (b.get("peak") or 0) < BANDS[0]:
            return                                      # só entra no estudo quem chegou a 50%
        r = self.row(b, now)
        self.done.append(r)
        self.pending.append(r)

    @staticmethod
    def row(b: dict, now: float) -> dict:
        last_px = next((x[2] for x in reversed(b["s"]) if x[2]), None)
        g = b.get("grad_t")
        post = b.get("post") or []
        px2 = next((px for t, px in post if g and t >= g + 120), None)
        top = max((px for t, px in post if g and t <= g + 600), default=None)
        low = min((px for t, px in post if g and t <= g + 600), default=None)
        prog0 = b.get("prog0") or 0
        return {"mint": b["mint"], "symbol": b.get("symbol"), "t0": b["t0"], "peak": b.get("peak"), "prog0": prog0,
                "graduou": bool(g), "grad_s": round(g - b["t0"], 1) if g else None, "px_at": dict(b.get("px_at") or {}),
                "prog_t": dict(b.get("prog_t") or {}), "grad_px": b.get("grad_px"), "px_2min": px2, "top10": top, "low10": low,
                "last_px": last_px, "fim": round(now, 1)}

    # ------------------------------------------------------------------ estudo
    def load(self, rows: list[dict]) -> int:
        """Linhas de graduando_historico (coluna dados) de volta para o estudo, da mais antiga para a mais nova."""
        have = {(r.get("mint"), r.get("fim")) for r in self.done}
        rs = sorted((r for r in rows if isinstance(r, dict) and r.get("mint")), key=lambda r: float(r.get("fim") or 0))
        n = 0
        for r in rs:
            for k in ("px_at", "prog_t"):                  # o JSON do banco devolve as faixas como texto ("80")
                r[k] = {int(float(x)): v for x, v in (r.get(k) or {}).items()}
            if (r["mint"], r.get("fim")) not in have:
                self.done.append(r)
                n += 1
        return n

    def study(self, now: float | None = None, dias: float | None = None) -> dict:
        now = self.clock() if now is None else now
        rows = [r for r in self.done if not dias or float(r.get("fim") or 0) >= now - float(dias) * 86400]
        faixas = []
        for band in BANDS:
            # justo: só quem foi visto ANTES de chegar à faixa (sem o "já estava em 90% quando começamos")
            rs = [r for r in rows if band in r["px_at"] and (r.get("prog0") or 0) < band]
            gr = [r for r in rs if r["graduou"]]
            ng = [r for r in rs if not r["graduou"]]
            ate = [_pct(r["px_at"][band], r["grad_px"]) for r in gr]
            dois = [_pct(r["px_at"][band], r["px_2min"]) for r in gr]
            topo = [_pct(r["px_at"][band], r["top10"]) for r in gr]
            perda = [_pct(r["px_at"][band], r["last_px"]) for r in ng]
            taxa = len(gr) / len(rs) * 100 if rs else None
            ma, md, mp = _med(ate), _med(dois), _med(perda)
            esp = None
            if taxa is not None and ma is not None and mp is not None:
                esp = round(taxa / 100 * ma + (1 - taxa / 100) * mp - FEES_RT_PCT, 2)
            faixas.append({"faixa": band, "chegaram": len(rs), "graduaram": len(gr),
                           "taxa": round(taxa, 1) if taxa is not None else None,
                           "ganho_ate_graduar": ma, "ganho_2min": md, "topo_10min": _med(topo), "perda_nao_graduou": mp,
                           "esperado_antes": esp,
                           "tempo_ate_graduar_s": _med([r["grad_s"] - (r["prog_t"][band] - r["t0"]) for r in gr
                                                         if r.get("grad_s") and band in r["prog_t"]])})
        return {"tokens": len(rows), "faixas": faixas, "custo_pct": FEES_RT_PCT, "dias": dias,
                "desde": min((r.get("fim") or 0 for r in rows), default=None)}

    # ------------------------------------------------------------------ tela
    def view(self, now: float | None = None, limit: int = 40) -> list[dict]:
        now = self.clock() if now is None else now
        out = []
        for b in self.items.values():
            if not b["s"]:
                continue
            p = b["s"][-1][1]
            if p < 30 and not b.get("grad_t"):
                continue
            out.append({"mint": b["mint"], "symbol": b.get("symbol"), "name": b.get("name"), "prog": p, "peak": b.get("peak"),
                        "vel60": speed(b, now, 60), "vel180": speed(b, now, 180), "idade_s": round(now - b["t0"]),
                        "parado_s": round(now - b["last_up"]), "real_sol": b.get("real_sol"),
                        "graduou_s": round(now - b["grad_t"]) if b.get("grad_t") else None,
                        "px": next((x[2] for x in reversed(b["s"]) if x[2]), None), "src": b.get("src")})
        out.sort(key=lambda x: (x["graduou_s"] is None, -(x["prog"] or 0)))
        return out[:limit]


# ---------------------------------------------------------------------- parte de cada usuário
def _g(c, k, d):
    v = getattr(c, k, d)
    return d if v is None else v


def decide(c, b: dict, now: float) -> tuple[bool, str]:
    """(entra?, motivo). Só tokens ainda na curva, em SOL, na faixa da curva e subindo rápido."""
    if b.get("grad_t"):
        return False, "já graduou"
    if b.get("outra_moeda"):
        return False, "curva em outra moeda"
    if not b["s"]:
        return False, "sem leitura da curva"
    t_last, p, px = b["s"][-1]
    if now - t_last > 10:
        return False, "leitura da curva velha"
    if not px:
        return False, "sem preço da curva"
    lo, hi = float(_g(c, "pump_gr_enter_min", 80)), float(_g(c, "pump_gr_enter_max", 93))
    if p < lo:
        return False, f"curva em {p:.1f}% (entra a partir de {lo:g}%)"
    if p > hi:
        return False, f"curva em {p:.1f}% (passou de {hi:g}%)"
    age_max = float(_g(c, "pump_gr_age_max_min", 120)) * 60
    if age_max and now - b["t0"] > age_max:
        return False, f"token com {(now - b['t0']) / 60:.0f} min (máx. {age_max / 60:g})"
    win, vmin = float(_g(c, "pump_gr_speed_s", 60)), float(_g(c, "pump_gr_speed_min", 4))
    v = speed(b, now, win)
    if v is None:
        return False, "ainda medindo a velocidade da curva"
    if v < vmin:
        return False, f"curva subiu {v:+.1f} pts em {win:g} s (precisa {vmin:g})"
    if now - b["last_up"] > float(_g(c, "pump_gr_stall_s", 90)):
        return False, "curva parada"
    return True, f"curva em {p:.1f}% e subiu {v:+.1f} pts em {win:g} s"




def rules(c) -> dict:
    """Regras de saída gravadas na posição na hora da compra (mudar a opção depois não mexe na posição aberta)."""
    return {"mode": "depois" if bool(_g(c, "pump_gr_hold_grad", False)) else "antes",
            "exit_prog": float(_g(c, "pump_gr_exit_prog", 97)), "post_s": float(_g(c, "pump_gr_post_s", 60)),
            "stall_s": float(_g(c, "pump_gr_stall_s", 90)), "drop_pts": float(_g(c, "pump_gr_drop_pts", 8)),
            "stop_pct": float(_g(c, "pump_gr_stop_pct", 25)), "tp_pct": float(_g(c, "pump_gr_tp_pct", 0) or 0),
            "trail_on": bool(_g(c, "pump_gr_trail_on", True)), "trail_start": float(_g(c, "pump_gr_trail_start", 15)),
            "trail_dist": float(_g(c, "pump_gr_trail_dist", 10)), "max_s": float(_g(c, "pump_gr_max_min", 20)) * 60}


def exit_check(p: dict, b: dict | None, now: float) -> str | None:
    """Saída pela curva (None = segue). Os stops de preço ficam em Carteira.price_exit."""
    r = dict(REGRAS_PADRAO)
    r.update(p.get("gr") or {})
    if b is None or not b.get("s"):
        return None
    if b.get("grad_t"):
        if r["mode"] == "antes":
            return "graduou antes de dar para sair (vende na PumpSwap)"
        if now - b["grad_t"] >= float(r["post_s"]):
            return f"{float(r['post_s']):g} s depois de graduar"
        return None
    t_last, prog, _ = b["s"][-1]
    if now - t_last > 30:
        return None                                     # sem leitura nova não decide pela curva
    if r["mode"] == "antes" and prog >= float(r["exit_prog"]):
        return f"curva chegou a {prog:.1f}% (sai antes de graduar, alvo {float(r['exit_prog']):g}%)"
    open_t = float(p.get("open_t") or 0)
    pk = max((x[1] for x in b["s"] if x[0] >= open_t), default=prog)
    if float(r["drop_pts"]) and pk - prog >= float(r["drop_pts"]):
        return f"curva caiu {pk - prog:.1f} pts (de {pk:.1f}% para {prog:.1f}%)"
    if float(r["stall_s"]) and now - max(b["last_up"], open_t) >= float(r["stall_s"]):
        return f"curva parada há {now - max(b['last_up'], open_t):.0f} s em {prog:.1f}%"
    return None


# ---------------------------------------------------------------------- carteira FICTÍCIA própria do Graduando
# 0.32.583 (pedido do dono, 01/12/2026: "o BOOST continua funcionando sem nenhum impedimento"): o Graduando NÃO usa a carteira
# fictícia comum (pump_positions/pump_trades). Com ela, uma posição do Graduando num token barrava a fictícia do BOOST no mesmo
# token (uma posição por token) e as compras dele gastavam o mesmo saldo. Aqui ele tem saldo, posições e histórico próprios,
# gravados em graduando_carteira (uma linha por usuário). Nunca compra de verdade.
FEE_PCT = 1.25                 # taxa da pump.fun/PumpSwap por lado (estimada)
SLIP_PCT = 2.0                 # escorregão simulado por lado
PRIO_SOL = 0.0005              # taxa de prioridade por transação
TRADES_MAX = 500


class Carteira:
    def __init__(self, inicial: float = 10.0, dados: dict | None = None):
        d = dados or {}
        self.inicial = float(d.get("inicial") or inicial)
        self.cash = float(d.get("cash", self.inicial))
        self.pos: list[dict] = list(d.get("pos") or [])
        self.trades: list[dict] = list(d.get("trades") or [])
        self.seq = int(d.get("seq") or 0)
        self.desde = d.get("desde") or time.time()
        # 0.32.587: REAL do Graduando (carteira Solana só dele). O saldo de verdade é o da blockchain; aqui ficam as compras e vendas.
        self.real_pos: list[dict] = list(d.get("real_pos") or [])
        self.real_trades: list[dict] = list(d.get("real_trades") or [])
        self.real_busy: set = set()                      # tokens com compra/venda REAL saindo agora (só na memória)
        self.real_err: dict = {}                         # token -> último erro da REAL (para a tela)
        self.dirty = False

    def dump(self) -> dict:
        return {"inicial": self.inicial, "cash": round(self.cash, 9), "pos": self.pos, "trades": self.trades[:TRADES_MAX],
                "seq": self.seq, "desde": self.desde, "real_pos": self.real_pos, "real_trades": self.real_trades[:TRADES_MAX]}

    def zerar(self, inicial: float, now: float) -> None:
        """Zera só a FICTÍCIA. A REAL (dinheiro de verdade) nunca é apagada por aqui."""
        self.inicial, self.cash, self.pos, self.trades, self.desde, self.dirty = float(inicial), float(inicial), [], [], now, True

    # ------------------------------------------------------------------ REAL (0.32.587)
    def real_day_loss(self, now: float) -> float:
        """Perda do dia (UTC) na REAL do Graduando, em SOL (positivo = perdeu)."""
        day = time.strftime("%Y-%m-%d", time.gmtime(now))
        return -sum(float(t.get("pnl_sol") or 0) for t in self.real_trades if time.strftime("%Y-%m-%d", time.gmtime(float(t.get("close_t") or 0))) == day)

    def real_open(self, mint: str, symbol: str, r: dict, px: float | None, regras: dict, why: str, now: float) -> dict:
        self.seq += 1
        spent = float(r.get("sol_spent") or 0)
        tokens = float(r.get("tokens") or 0)
        p = {"id": self.seq, "mint": mint, "symbol": symbol or mint[:6], "open_t": now, "sol_in": round(spent, 9), "tokens": tokens,
             "px_pago": spent / tokens if tokens else None, "px_curva": px, "price_now": px, "gr": regras, "entrou_porque": why,
             "sig_in": r.get("signature")}
        self.real_pos.append(p)
        self.dirty = True
        return p

    def real_close(self, p: dict, r: dict, why: str, now: float) -> dict:
        got = float(r.get("sol_received") or 0)
        if p in self.real_pos:
            self.real_pos.remove(p)
        pnl = got - float(p["sol_in"] or 0)
        t = {"id": p["id"], "mint": p["mint"], "symbol": p["symbol"], "open_t": p["open_t"], "close_t": now, "sol_in": p["sol_in"],
             "sol_out": round(got, 9), "pnl_sol": round(pnl, 9), "pnl_pct": round(pnl / float(p["sol_in"]) * 100, 2) if p["sol_in"] else None,
             "entrou_porque": p.get("entrou_porque"), "reason": why, "sig_in": p.get("sig_in"), "sig_out": r.get("signature"),
             "px_entrada": p.get("px_pago") or p.get("px_curva"), "real": True}
        self.real_trades.insert(0, t)
        del self.real_trades[TRADES_MAX:]
        self.dirty = True
        return t

    def real_resumo(self, now: float) -> dict:
        pnl = sum(float(t.get("pnl_sol") or 0) for t in self.real_trades)
        win = sum(1 for t in self.real_trades if (t.get("pnl_sol") or 0) > 0)
        return {"abertas": len(self.real_pos), "trades": len(self.real_trades), "ganhos": win, "perdas": len(self.real_trades) - win,
                "realizado": round(pnl, 6), "perda_hoje": round(self.real_day_loss(now), 6),
                "investido_aberto": round(sum(float(p.get("sol_in") or 0) for p in self.real_pos), 6)}

    def resumo(self) -> dict:
        aberto = sum(float(p["tokens"]) * float(p.get("price_now") or p["price_in"]) * (1 - FEE_PCT / 100) for p in self.pos)
        pnl = sum(float(t.get("pnl_sol") or 0) for t in self.trades)
        win = sum(1 for t in self.trades if (t.get("pnl_sol") or 0) > 0)
        return {"inicial": self.inicial, "saldo": round(self.cash, 6), "em_posicoes": round(aberto, 6),
                "total": round(self.cash + aberto, 6), "resultado": round(self.cash + aberto - self.inicial, 6),
                "realizado": round(pnl, 6), "trades": len(self.trades), "ganhos": win, "perdas": len(self.trades) - win,
                "abertas": len(self.pos), "desde": self.desde}

    def buy(self, mint: str, symbol: str, px: float, amt: float, regras: dict, why: str, now: float, max_open: int) -> str:
        if any(p["mint"] == mint for p in self.pos):
            return "já tem posição neste token"
        if len(self.pos) >= int(max_open):
            return f"limite de {int(max_open)} posições abertas do Graduando"
        if not px or px <= 0:
            return "sem preço da curva"
        if self.cash < amt + PRIO_SOL:
            return "saldo fictício do Graduando insuficiente"
        price_in = px * (1 + SLIP_PCT / 100)
        tokens = amt * (1 - FEE_PCT / 100) / price_in
        self.seq += 1
        self.cash -= amt + PRIO_SOL
        self.pos.append({"id": self.seq, "mint": mint, "symbol": symbol or mint[:6], "open_t": now, "sol_in": round(amt + PRIO_SOL, 9),
                         "tokens": tokens, "price_in": price_in, "px_curva": px, "price_now": px, "best_pct": 0.0, "trail_peak": None,
                         "gr": regras, "entrou_porque": why})
        self.dirty = True
        return f"comprou {amt:g} SOL na carteira do Graduando"

    @staticmethod
    def chg(p: dict, px: float | None = None) -> float:
        """% pelo preço (sem taxas), como no BOOST: preço agora ÷ preço da curva na entrada."""
        px = px or p.get("price_now") or p["px_curva"]
        return (float(px) / float(p["px_curva"]) - 1) * 100

    def price_exit(self, p: dict, now: float) -> str | None:
        r = dict(REGRAS_PADRAO)
        r.update(p.get("gr") or {})
        chg = self.chg(p)
        p["best_pct"] = round(max(float(p.get("best_pct") or 0), chg), 2)
        if r.get("max_s") and now - float(p["open_t"]) >= float(r["max_s"]):
            return f"tempo máximo no token ({float(r['max_s']) / 60:g} min)"
        if r.get("trail_on") and (p.get("trail_peak") is not None or chg >= float(r.get("trail_start") or 15)):
            p["trail_peak"] = round(max(chg, p.get("trail_peak") or chg), 2)
            if chg <= p["trail_peak"] - float(r.get("trail_dist") or 10):
                return f"stop móvel (pico {p['trail_peak']:+.1f}% → {chg:+.1f}%)"
        if float(r.get("tp_pct") or 0) and chg >= float(r["tp_pct"]):
            return f"alvo (+{float(r['tp_pct']):g}%)"
        if float(r.get("stop_pct") or 0) and chg <= -float(r["stop_pct"]):
            return f"stop de perda (−{float(r['stop_pct']):g}%, {chg:+.1f}%)"
        return None

    def sell(self, p: dict, px: float | None, why: str, now: float) -> dict | None:
        px = px or p.get("price_now")
        if not px or p not in self.pos:
            return None
        out = float(p["tokens"]) * float(px) * (1 - SLIP_PCT / 100) * (1 - FEE_PCT / 100) - PRIO_SOL
        out = max(0.0, out)
        self.pos.remove(p)
        self.cash += out
        pnl = out - float(p["sol_in"])
        t = {"id": p["id"], "mint": p["mint"], "symbol": p["symbol"], "open_t": p["open_t"], "close_t": now,
             "sol_in": p["sol_in"], "sol_out": round(out, 9), "pnl_sol": round(pnl, 9),
             "pnl_pct": round(pnl / float(p["sol_in"]) * 100, 2) if p["sol_in"] else None,
             "pct_preco": round(self.chg(p, px), 2), "entrou_porque": p.get("entrou_porque"), "reason": why,
             "px_entrada": p.get("px_curva"), "px_saida": float(px), "best_pct": p.get("best_pct"),
             "modo": (p.get("gr") or {}).get("mode")}
        self.trades.insert(0, t)
        del self.trades[TRADES_MAX:]
        self.dirty = True
        return t
