"""Monitor COMPARTILHADO: uma conexão com a rede para todos os usuários (etapa 6).

- WebSocket da Solana com a UNIÃO das carteiras seguidas por todos (mais o top dos leaderboards, só para o status
  online). Cada transação é lida UMA vez (getTransaction) e entregue ao motor de cada usuário que segue aquela
  carteira.
- Preço ao vivo (curva on-chain da pump.fun, Jupiter para graduados, DexScreener), concentração dos 10 maiores,
  saldo dos traders, detecção de robô e preço do SOL: tudo uma vez só, para todos.
- Leaderboard da Solana Tracker: cache por (período, trades mínimos, acerto mínimo) — usuários com os mesmos
  filtros dividem a mesma consulta; a chave usada é a do usuário (ou a emprestada pelo admin).
- Cada usuário tem a SUA fila de execução real (uma tarefa por motor).

A lógica é a do original (PumpFun.rpc_run / tx_worker / price_loop / trail_fast_loop / lb_loop); aqui ela só
olha para todos os motores em vez de um.
"""
from __future__ import annotations

import asyncio
import json
import logging
import time
from collections import deque

from . import consultas, stkeys
from .pumpfun import PumpFun, now_iso
from .settings import PumpSettings
from .solana_wallet import UserWallet

log = logging.getLogger("monitor")



def _gm(e) -> set:
    """Tokens das estratégias fantasma de um motor (0.18.0); motores de teste sem fantasmas devolvem vazio."""
    out = set()
    # 0.31.21: fantasmas das automáticas do Explorar também; 0.32.332: sombras do stop de ganho (o "e se" depois da venda)
    for name in ("ghosts", "ghosts_auto", "sg_sombra"):
        g = getattr(e, name, None)
        if g is not None:
            out |= g.mints()
    return out

class SharedMonitor:
    LOW_PER_MIN = 6                                 # 0.32.8: leituras/min por carteira não copiada
    def __init__(self, hub):
        self.hub = hub
        self.market = hub.market
        self._pp_5xx, self._pp_nokey_t = 0, 0.0       # 0.32.481: PumpPortal fora do ar (5xx) → tenta sem a chave
        # "motor de serviço": mesma classe do usuário, sem dados de usuário — usado só para as funções públicas
        # (preços, curva, transações, robôs, saldo de trader, leaderboard)
        cfg = PumpSettings(None, hub.cfg.defaults)
        self.svc = PumpFun(cfg, None, hub.http, UserWallet("", "", hub.cfg.solana_rpc_public), market=self.market)
        self.svc.on_event = None
        self._tx_q: asyncio.Queue | None = None
        # 0.32.4: fila só das carteiras COPIADAS. Em 28/10 o status mostrou 139.115 lidas e 133.834 "atrasadas" (+2 min
        # na fila): as cópias esperavam atrás das carteiras de estudo/Maiores traders e quase tudo chegava velho demais.
        self._tx_hi: asyncio.Queue | None = None
        # 0.32.7 (pedido do dono): amostra das últimas leituras de cada tipo, para abrir e analisar no status do sistema
        self.rpc_log: dict[str, deque] = {k: deque(maxlen=300) for k in ("falha", "atrasado", "nao_trade", "trade")}
        self.rpc_why: dict[str, int] = {}
        self._low_lim: dict[str, deque] = {}            # 0.32.8: leituras por minuto de quem não é copiado
        self._pp_subs: set[str] = set()                 # 0.32.18: carteiras assinadas na PumpPortal (subscribeAccountTrade)
        self._done_sigs: deque = deque(maxlen=20000)    # 0.32.18: assinatura já entregue (PumpPortal e RPC não repetem)
        self._done_set: set = set()
        self._seen: deque = deque(maxlen=5000)
        self._subs: dict = {}
        self.lb_cache: dict = {}            # (dias, trades, acerto, plataforma) -> {"at", "rows", "status"}
        self._sol_at = 0.0
        self._tasks: list[asyncio.Task] = []

    # ------------------------------------------------------------------ quem segue quem
    def engines(self) -> list[PumpFun]:
        return list(self.hub.engines.values())

    def followers(self, w: str) -> list[PumpFun]:
        return [e for e in self.engines() if w in e.followed]

    def union_followed(self) -> set:
        out = set()
        for e in self.engines():
            out |= set(e.followed)
        return out


    # ------------------------------------------------------------------ entrega de um evento a todos
    PP_FRESH_S = 120



    def dispatch(self, ev: dict, t: float | None = None, only: list | None = None) -> None:
        """Parte pública do evento UMA vez; depois cada motor reage (cópia de quem segue + stops de quem tem
        posição no token)."""
        t = t or time.time()
        if ev.get("txType") == "create" and hasattr(self.hub, "bm_on_create"):
            try:
                self.hub.bm_on_create(ev, t)                      # 0.32.432: token novo vira candidato do BOOST
            except Exception as e_:
                log.warning("boost: token novo não registrado: %s", str(e_)[:120])
        info = self.svc.ingest(ev, t)
        if not info:
            return
        for e in (only if only is not None else self.engines()):
            try:
                for m in e.react(ev, t, info):
                    e._emit(m)
            except Exception as ex:
                log.warning("cópia (%s…): %s", getattr(e, "user_id", "?")[:8], str(ex)[:160])


    def _use(self, api: str, tipo: str) -> None:
        us = getattr(self.hub, "usage", None)
        if us is not None:
            us.ws(api, tipo)



    def rpc_report(self, kind: str) -> dict:
        """0.32.7: o que abrir ao clicar numa linha do funil do status (últimas 300 de cada tipo, só memória)."""
        rows = list(self.rpc_log.get(kind) or [])[::-1]
        def key(r):
            if kind == "falha":
                return r["motivo"]
            if kind == "trade":
                return r["motivo"].split(" ")[0]
            return "carteira copiada" if r["copiada"] else "estudo / maiores traders"
        mot: dict[str, int] = {}
        for r in rows:
            mot[key(r)] = mot.get(key(r), 0) + 1
        por: dict[str, dict] = {}
        for r in rows:
            p = por.setdefault(r["wallet"], {"wallet": r["wallet"], "n": 0, "copiada": r["copiada"]})
            p["n"] += 1
        return {"tipo": kind, "linhas": rows[:300], "motivos": sorted(({"motivo": k, "n": n} for k, n in mot.items()),
                                                                     key=lambda x: -x["n"]),
                "por_carteira": sorted(por.values(), key=lambda x: -x["n"])[:30],
                "motivos_falha_total": sorted(({"motivo": k, "n": n} for k, n in self.rpc_why.items()), key=lambda x: -x["n"]),
                "fila": {"copiadas": self._tx_hi.qsize() if self._tx_hi else 0, "outras": self._tx_q.qsize() if self._tx_q else 0}}





    # ------------------------------------------------------------------ PumpPortal (tokens novos, grátis)
    # ------------------------------------------------------------------ 0.32.389: migrações direto da blockchain
    MIGRATION_ACCOUNT = "39azUYFWPz3VHgKCf3VChUwbpURdCHRxjWVowf5jUJjg"     # conta da pump.fun que faz toda migração
    WSOL = "So11111111111111111111111111111111111111112"

    @staticmethod
    def mint_of_migration(tx: dict | None) -> str | None:
        """O token que migrou: o mint (fora o SOL embrulhado) nos saldos de token da transação; prefere o que termina em "pump"."""
        meta = (tx or {}).get("meta") or {}
        mints = [b.get("mint") for b in (meta.get("postTokenBalances") or []) + (meta.get("preTokenBalances") or []) if b.get("mint")]
        mints = [m for m in mints if m != SharedMonitor.WSOL]
        if not mints:
            return None
        pump = [m for m in mints if m.endswith("pump")]
        return max(set(pump or mints), key=(pump or mints).count)

    def _mig_urls(self) -> list[tuple[str, str]]:
        """RPC do sistema (Helius) e, se houver chave, a Alchemy como reserva."""
        out = []
        sys_rpc = self.hub.system_keys.get("rpc_url") or ""
        url = sys_rpc.replace("https://", "wss://").replace("http://", "ws://") if sys_rpc else str(self.hub.cfg.defaults.get("pump_rpc_ws") or "")
        if url and "api.mainnet-beta.solana.com" not in url:
            out.append(("RPC do sistema", url))
        ak = self.hub.system_keys.get("alchemy_api_key")
        if ak:
            from .sybil import alchemy_url
            out.append(("Alchemy", alchemy_url(ak).replace("https://", "wss://")))
        if not out:
            out.append(("RPC público", "wss://api.mainnet-beta.solana.com"))
        return out

    PP_DOWN_RETRY_S = 600.0             # 0.32.390: com a PumpPortal fora, tenta ela de novo a cada 10 min (a reserva cobre o BOOST)

    def pp_down(self, now: float | None = None) -> bool:
        """0.32.390: a PumpPortal está fora quando não manda token novo nem migração há mais de PP_SILENT_S (3 min). Em dia normal
        chegam dezenas de tokens novos por minuto."""
        now = time.time() if now is None else now
        st = self.market.status
        # 0.32.483: conexão recusada (ex.: HTTP 502) = fora na hora, sem esperar os 3 min de silêncio: as migrações do BOOST passam
        # a vir da blockchain logo (as que caíssem nesses 3 min chegavam tarde ou se perdiam)
        if st.get("ws") is False and st.get("error") and st.get("error") != "desligado":
            return True
        last = st.get("pp_new_t") or getattr(self, "_mig_t0", now)
        return now - last > self.PP_SILENT_S

    async def migration_ws_run(self) -> None:
        """0.32.389 (dono, 20/11: "às 9:49 foi o último e ainda não voltou"): a PumpPortal parou de mandar migrações; o BOOST
        ouve as migrações direto da blockchain (logsSubscribe da conta de migração da pump.fun), pelo RPC do sistema ou pela
        Alchemy. A mesma migração vinda das duas fontes conta uma vez só.
        0.32.390 (dono: "economizar tokens"): é só RESERVA. Liga quando a PumpPortal fica 3 min sem mandar nada e desliga
        sozinha quando ela volta; enquanto isso a PumpPortal é tentada de novo a cada 10 min."""
        import websockets
        st = self.market.status
        i, backoff = 0, 2.0
        self._mig_t0 = time.time()
        await asyncio.sleep(5)
        while True:
            if not consultas.on("pump_q_boost") or not self.pp_down():
                if st.get("mig_reserva"):
                    log.info("BOOST: PumpPortal voltou — reserva pela blockchain desligada")
                st.update(mig_reserva=False, mig_ws_on=False)
                await asyncio.sleep(5)
                continue
            if not st.get("mig_reserva"):
                log.warning("BOOST: PumpPortal sem tokens há %d min — migrações pela blockchain (reserva) ligadas", self.PP_SILENT_S // 60)
                st.update(mig_reserva=True, mig_reserva_t=time.time(), mig_reserva_n=int(st.get("mig_reserva_n") or 0) + 1)
            urls = self._mig_urls()
            nome, url = urls[i % len(urls)]
            try:
                async with websockets.connect(url, open_timeout=15, ping_interval=20, max_size=2 ** 22) as ws:
                    await ws.send(json.dumps({"jsonrpc": "2.0", "id": 1, "method": "logsSubscribe",
                                              "params": [{"mentions": [self.MIGRATION_ACCOUNT]}, {"commitment": "confirmed"}]}))
                    st.update(mig_ws=nome, mig_ws_on=True, mig_ws_err=None)
                    backoff = 2.0
                    while True:
                        if not self.pp_down():                 # 0.32.390: PumpPortal voltou → fecha a reserva
                            break
                        try:
                            raw = await asyncio.wait_for(ws.recv(), timeout=5)
                        except asyncio.TimeoutError:
                            continue
                        try:
                            msg = json.loads(raw)
                        except ValueError:
                            continue
                        val = (((msg.get("params") or {}).get("result") or {}).get("value")) or {}
                        if not val or val.get("err"):
                            continue
                        logs = val.get("logs") or []
                        if not any("Migrate" in str(x) for x in logs):
                            continue
                        st["mig_ws_n"] = int(st.get("mig_ws_n") or 0) + 1
                        st["mig_ws_t"] = time.time()
                        asyncio.create_task(self._mig_from_sig(val.get("signature")))
            except asyncio.CancelledError:
                raise
            except Exception as e:
                from .logsafe import redact
                st.update(mig_ws_on=False, mig_ws_err=redact(f"{nome}: {type(e).__name__}: {str(e)[:100]}"))
                i += 1                                     # tenta a outra fonte
                await asyncio.sleep(backoff)
                backoff = min(60.0, backoff * 2)

    def _flow_url(self) -> tuple[str, str]:
        """0.32.458: WebSocket das compras × vendas do BOOST — RPC do sistema (Helius), senão o do servidor, senão o público."""
        sys_rpc = self.hub.system_keys.get("rpc_url") or ""
        url = sys_rpc.replace("https://", "wss://").replace("http://", "ws://") if sys_rpc else str(self.hub.cfg.defaults.get("pump_rpc_ws") or "")
        url = url or "wss://api.mainnet-beta.solana.com"
        from .apiusage import classify as _cls
        return _cls(url.split("//")[-1].split("/")[0].split("?")[0].split(":")[0]) or "RPC da Solana", url

    async def boost_flow_run(self) -> None:
        """0.32.458 (pedido do dono: "está demorando muito para mostrar os comprados; quando a análise começa já deve buscar os
        compradores"): assim que o token entra no BOOST, assina os logs da blockchain que citam o token e conta cada compra e
        venda na hora (boostflow). Sai quando o token deixa de estar em análise. A DexScreener continua como reserva."""
        import websockets
        bm = self.hub.bm
        fl = bm.flow
        backoff = 2.0
        await asyncio.sleep(3)
        while True:
            if not (consultas.on("pump_q_boost") and consultas.on("pump_q_boost_fluxo")):
                bm.flow_subs = set()
                fl.st.update(on=False, assinados=0)
                await asyncio.sleep(5)
                continue
            prov, url = self._flow_url()
            subs: dict = {}            # id da assinatura → mint
            pending: dict = {}         # id do pedido → mint
            nid, wake_t = 0, 0.0
            try:
                async with websockets.connect(url, open_timeout=15, ping_interval=20, max_size=2 ** 22) as ws:
                    fl.st.update(on=True, fonte=prov, erro=None)
                    backoff = 2.0
                    while True:
                        if self._flow_url()[1] != url or not (consultas.on("pump_q_boost") and consultas.on("pump_q_boost_fluxo")):
                            break
                        now = time.time()
                        want = set(bm.flow_want(now))
                        have = set(subs.values()) | set(pending.values())
                        for m in sorted(want - have):
                            nid += 1
                            pending[nid] = m
                            fl.start(m, now)
                            await ws.send(json.dumps({"jsonrpc": "2.0", "id": nid, "method": "logsSubscribe",
                                                      "params": [{"mentions": [m]}, {"commitment": "confirmed"}]}))
                            self._use(prov, "WebSocket: pedidos enviados")
                        for sid, m in list(subs.items()):
                            if m not in want:
                                nid += 1
                                del subs[sid]
                                await ws.send(json.dumps({"jsonrpc": "2.0", "id": nid, "method": "logsUnsubscribe", "params": [sid]}))
                        bm.flow_subs = set(subs.values())
                        fl.st["assinados"] = len(subs)
                        fl.prune(now)
                        try:
                            raw = await asyncio.wait_for(ws.recv(), timeout=1.0)
                        except asyncio.TimeoutError:
                            continue
                        self._use(prov, "WebSocket: mensagens recebidas")
                        try:
                            msg = json.loads(raw)
                        except ValueError:
                            continue
                        if "id" in msg and msg.get("id") in pending:
                            m = pending.pop(msg["id"])
                            if "result" in msg:
                                subs[msg["result"]] = m
                            else:
                                fl.st["erro"] = str(msg.get("error"))[:120]
                            continue
                        if msg.get("method") != "logsNotification":
                            continue
                        prm = msg.get("params") or {}
                        m = subs.get(prm.get("subscription"))
                        val = ((prm.get("result") or {}).get("value")) or {}
                        if not m:
                            continue
                        fl.st["msgs"] += 1
                        b_, s_ = fl.note(m, val.get("signature"), val.get("logs"), val.get("err"))
                        if (b_ or s_) and time.time() - wake_t > 2:    # alguém esperando a contagem: decide já
                            wake_t = time.time()
                            self.hub.bm_wake()
            except asyncio.CancelledError:
                raise
            except Exception as e:
                from .logsafe import redact
                bm.flow_subs = set()
                fl.st.update(on=False, assinados=0, erro=redact(f"{prov}: {type(e).__name__}: {str(e)[:100]}"))
                await asyncio.sleep(backoff)
                backoff = min(60.0, backoff * 2)

    async def _mig_from_sig(self, sig: str | None) -> None:
        if not sig:
            return
        tx = None
        for _ in range(3):
            try:
                tx = await self.svc._get_tx(sig, low=False)
            except Exception:
                tx = None
            if tx is None and self.hub.system_keys.get("alchemy_api_key"):
                try:
                    tx = await self.hub.alchemy_rpc().call("getTransaction", [sig, {"encoding": "json", "maxSupportedTransactionVersion": 1,
                                                                                  "commitment": "confirmed"}])
                except Exception:
                    tx = None
            if tx:
                break
            await asyncio.sleep(2)
        mint = self.mint_of_migration(tx)
        if not mint:
            self.market.status["mig_ws_sem_mint"] = int(self.market.status.get("mig_ws_sem_mint") or 0) + 1
            return
        try:
            self.hub.bm_on_migration({"mint": mint, "txType": "migrate", "pool": "pump-amm", "signature": sig, "fonte": "blockchain"})
        except Exception as e:
            log.warning("boost: migração da blockchain não registrada: %s", str(e)[:120])

    PP_SILENT_S = 180.0                 # 0.32.388: sem token novo da PumpPortal por 3 min = conexão travada → reconecta

    async def pumpportal_run(self) -> None:
        import websockets
        backoff = 2.0
        st = self.market.status
        while True:
            if not self.hub.cfg.defaults.get("pump_enabled", True):
                st.update(ws=False, error="desligado")
                await asyncio.sleep(5)
                continue
            try:
                url = str(self.hub.cfg.defaults.get("pump_ws_url") or "wss://pumpportal.fun/api/data")
                pk = self.hub.system_keys.get("pumpportal_api_key")
                # 0.32.481 (dono, 27/11: "HTTP 502, troquei a chave e nada"): 502/503/504 é o servidor da PumpPortal, não a chave.
                # Depois de 2 recusas assim com a chave, tenta sem ela (tokens novos e migrações são grátis); a cada 10 min volta a
                # tentar com a chave.
                sem_chave = bool(pk) and self._pp_5xx >= 2 and time.time() - self._pp_nokey_t < 600
                if pk and self._pp_5xx >= 2 and not sem_chave:
                    self._pp_nokey_t = time.time()
                    sem_chave = True
                st["pp_sem_chave"] = sem_chave
                if pk and not sem_chave:
                    url += ("&" if "?" in url else "?") + "api-key=" + pk
                async with websockets.connect(url, open_timeout=15, ping_interval=20, max_size=2 ** 22) as ws:
                    st.update(ws=True, connected_at=now_iso(), error=None, pp_falha=None)
                    backoff = 2.0
                    if not st.get("pp_sem_chave"):
                        self._pp_5xx = 0
                    await ws.send(json.dumps({"method": "subscribeNewToken"}))
                    await ws.send(json.dumps({"method": "subscribeMigration"}))    # 0.32.373: BOOST da migração (grátis)
                    self._pp_subs = set()                     # conexão nova: assina de novo
                    sync_at = 0.0
                    last_new = time.time()                    # 0.32.388: último token novo/migração recebido
                    while True:
                        # 0.32.390: com a reserva da blockchain ligada, a PumpPortal é tentada de novo só a cada 10 min
                        if time.time() - last_new > (self.PP_DOWN_RETRY_S if st.get("mig_reserva") else self.PP_SILENT_S):
                            # 0.32.388: em 20/11 a conexão ficou aberta (respondendo ao ping) mas parou de mandar tokens novos e
                            # migrações por horas; o BOOST e a Base pararam juntos. Sem token novo por 3 min = reconecta.
                            st["pp_silencios"] = int(st.get("pp_silencios") or 0) + 1
                            st["pp_silencio_t"] = time.time()
                            raise RuntimeError("PumpPortal sem tokens novos — reconectando")
                        try:
                            raw = await asyncio.wait_for(ws.recv(), timeout=5)
                        except asyncio.TimeoutError:
                            continue
                        try:
                            ev = json.loads(raw)
                        except ValueError:
                            continue
                        # 0.32.185: mensagens da PumpPortal por tipo (as das copiadas são pagas: 0,01 SOL a cada 10 mil)
                        paid = isinstance(ev, dict) and ev.get("txType") in ("buy", "sell") and ev.get("traderPublicKey") in self._pp_subs
                        self._use("PumpPortal", "trades das copiadas" if paid else "WebSocket: tokens novos e outros")
                        if isinstance(ev, dict) and not ev.get("txType") and (ev.get("errors") or ev.get("error") or ev.get("message")):
                            # 0.32.106: sem isto, um aviso de saldo ou de chave da PumpPortal sumia sem ninguém ver
                            txt = str(ev.get("errors") or ev.get("error") or ev.get("message"))[:200]
                            st["pp_msg"], st["pp_msg_t"] = txt.replace(pk, "***") if pk else txt, time.time()
                        if isinstance(ev, dict) and (ev.get("txType") in ("create", "migrate", "migration") or ev.get("pool") == "pump-amm"):
                            last_new = time.time()
                            st["pp_new_t"] = last_new
                        if isinstance(ev, dict) and (ev.get("txType") in ("migrate", "migration")
                                                     or (not ev.get("txType") and ev.get("mint") and ev.get("pool") == "pump-amm")):
                            try:
                                self.hub.bm_on_migration(ev)          # 0.32.373: token graduou → começa o BOOST
                            except Exception as e_:
                                log.warning("boost: migração não registrada: %s", str(e_)[:120])
                            continue
                        if not isinstance(ev, dict) or not ev.get("txType"):
                            continue
                        self.dispatch(ev)
            except asyncio.CancelledError:
                raise
            except Exception as e:
                from .logsafe import redact
                st.update(ws=False, error=redact(f"{type(e).__name__}: {str(e)[:120]}"))
                code = getattr(getattr(e, "response", None), "status_code", None) or getattr(e, "status_code", None)
                if code is None:
                    import re as _re
                    m_ = _re.search(r"HTTP (\d{3})", str(e))
                    code = int(m_.group(1)) if m_ else None
                if code and 500 <= int(code) < 600:
                    self._pp_5xx += 1
                    st["pp_falha"] = "servidor"          # fora do ar do lado da PumpPortal: trocar a chave não resolve
                elif code in (401, 403):
                    st["pp_falha"] = "chave"
                else:
                    st["pp_falha"] = None
                self._pp_subs = set()                  # 0.32.107: conexão caiu: as copiadas voltam ao RPC na hora, sem esperar os 2 min
                await asyncio.sleep(backoff)
                backoff = min(60.0, backoff * 2)



    # ------------------------------------------------------------------ preços
    def ghost_mints(self) -> set:
        return {m for e in self.engines() for m in _gm(e)}

    def held(self) -> dict:
        """Tokens em posição (de todos) → quantidade somada; e tokens segurados pelos traders copiados."""
        qty, trader = {}, []
        for e in self.engines():
            for p in e.positions():
                qty[p["mint"]] = qty.get(p["mint"], 0.0) + float(p.get("tokens_left") or 0)
            trader += [p["mint"] for p in e.trader_positions()]
            trader += list(_gm(e))                        # estratégias fantasma (0.18.0) seguem o preço também
            from .auto_trades import follow_mints
            trader += list(follow_mints(getattr(e, "auto_rows", {}), time.time()))
        for e in self.engines():                          # 0.32.592: tokens em Observação seguem com preço ao vivo
            trader += [x["mint"] for x in (getattr(e, "obs", None) or [])]
        for e in self.engines():                          # 0.32.33: tokens das posições que acabaram de fechar (depois da saída)
            trader += e.post_watch_mints()
        for e in self.engines():                          # 0.32.22: barrados do Explorar (entrar cedo) com preço ao vivo
            if getattr(e, "role", None) == "admin" and getattr(e.cfg, "pump_ex_auto_on", False):
                trader += e.barred_watch()
        return {"qty": qty, "trader": trader}

    def auto_after_once(self, now: float | None = None) -> int:
        from .auto_trades import observe_after
        now = time.time() if now is None else now
        changed = 0
        for engine in self.engines():
            dirty = observe_after(getattr(engine, "auto_rows", {}), self.market.tokens, now)
            engine._auto_dirty.update(dirty)
            changed += len(dirty)
        return changed

    async def price_once(self, do_ds: bool) -> None:
        svc, h = self.svc, self.held()
        held = list(dict.fromkeys(list(h["qty"]) + h["trader"]))[:100]
        if not held:
            self.auto_after_once()
            return
        pump = [m for m in held if svc.is_pump(m)]
        rest = [m for m in held if m not in pump]
        rest += await svc._curve_prices(pump) if pump else []
        if do_ds:
            if rest:
                await svc._fetch_prices(list(dict.fromkeys(rest)))
            mine = [m for m in h["qty"] if m not in rest]
            if mine:
                await svc._fetch_prices(mine, set_price=False)
        self.check_stops(set(h["qty"]) | self.ghost_mints())
        self.auto_after_once()
        self.market.rpc_status["price_at"] = now_iso()
        self._px_hist(held)                               # 0.32.33: antes da entrada (aprendizado das posições)

    def _px_hist(self, mints: list) -> None:
        now = time.time()
        H = self.market.px_hist
        for m in mints:
            px = (self.market.tokens.get(m) or {}).get("price")
            if not px:
                continue
            L = H.setdefault(m, [])
            if not L or now - L[-1][0] >= 20:
                L.append((now, px))
                del L[:-120]
        if len(H) > 600:
            for m in sorted(H, key=lambda k: H[k][-1][0] if H[k] else 0)[:200]:
                H.pop(m, None)

    def check_stops(self, mints) -> None:
        for e in self.engines():
            mine = ({p["mint"] for p in e.positions()} | _gm(e)) & set(mints)
            for m in mine:
                for msg in e._check_stops(m, time.time()):
                    e._emit(msg)


    async def boost_once(self) -> int:
        """Boost pago na DexScreener (0.24.0): tokens de "Subindo agora" e os que alguém segura, no máx. 20 por minuto
        (limite público da DexScreener: 60/min) e cada um no máx. a cada 2 min."""
        lab = getattr(self.hub, "lab", None)
        want = [x["mint"] for x in (lab.rising(time.time()) if lab is not None else [])]
        want += list(self.held()["qty"])
        now, n = time.time(), 0
        for m in dict.fromkeys(want):
            if n >= 20:
                break
            if now - float((self.market.boosts.get(m) or {}).get("t") or 0) < 120:
                continue
            await self.svc.fetch_boost(m)
            n += 1
        return n






    async def elite_info_once(self, limit: int = 3) -> int:
        """Saldo (SOL + USDC/USDT) e idade das carteiras dos maiores traders (0.31.3), poucas por volta (RPC grátis)."""
        el = getattr(self.hub, "elite", None)
        if el is None:
            return 0
        now, n = time.time(), 0
        for w in list(el.names):
            if n >= limit:
                break
            bal = self.market.wallet_usd.get(w)
            if (not bal or now - float(bal.get("t") or 0) > 1800) and self.market.sol_usd:
                v = await self.svc.wallet_value(w)
                if v:
                    self.market.wallet_usd[w] = v
                n += 1
            age = el.ages.get(w)
            if not age or now - float(age.get("t") or 0) > 12 * 3600:
                v = await self.svc.wallet_age(w)
                if v:
                    el.ages[w] = v
                n += 1
        return n

    async def boost_loop(self) -> None:
        while True:
            try:
                await self.boost_once()
            except Exception as e:
                log.warning("boost DexScreener: %s", str(e)[:160])
            try:
                if consultas.on("pump_q_elite"):
                    await self.elite_info_once()
            except Exception as e:
                log.warning("saldo/idade dos maiores traders: %s", str(e)[:160])
            try:
                if consultas.on("pump_q_estudo"):
                    await self.wallet_facts_once()
            except Exception as e:
                log.warning("idade/saldo das carteiras em estudo: %s", str(e)[:160])
            await asyncio.sleep(60)

    async def wallet_facts_once(self, limit: int = 2) -> int:
        """0.32.9 (pedido do dono): idade, transações e saldo das carteiras em estudo e das que aparecem nas Decisões da IA.
        Poucas por volta (RPC grátis); idade/transações valem 12 h e o saldo 30 min."""
        now, n = time.time(), 0
        want = {w for e in self.engines() for w in (getattr(e, "study", None) or [])}
        want |= {w for w, t in (getattr(self.hub, "_facts_want", None) or {}).items() if now - t < 86400}
        for w in sorted(want, key=lambda x: (self.market.wallet_facts.get(x) or {}).get("t", 0)):
            if n >= limit:
                break
            fa = self.market.wallet_facts.get(w)
            if not fa or now - float(fa.get("t") or 0) > 12 * 3600:
                v = await self.svc.wallet_age(w)
                if v:
                    self.market.wallet_facts[w] = v
                n += 1
            bal = self.market.wallet_usd.get(w)
            if (not bal or now - float(bal.get("t") or 0) > 1800) and self.market.sol_usd:
                v = await self.svc.wallet_value(w)
                if v:
                    self.market.wallet_usd[w] = v
        return n


    ELITE = {"min_wallets": 2, "window_min": 10, "big_sol": 5.0, "top": 15}





    async def price_loop(self) -> None:
        last_ds = 0.0
        while True:
            try:
                ds = time.time() - last_ds >= float(self.hub.cfg.defaults.get("pump_ds_every_s", 10))
                if ds:
                    last_ds = time.time()
                await self.price_once(ds)
            except Exception as e:
                self.market.rpc_status["price_error"] = str(e)[:100]
            await asyncio.sleep(float(self.hub.cfg.defaults.get("pump_price_every_s", 3)))

    async def trail_once(self) -> float:
        """Posições com stop móvel ligado (de qualquer usuário): preço a cada ~1 s e stop na hora."""
        svc = self.svc
        ms, qty, dts = [], {}, []
        for e in self.engines():
            for p in e.positions():
                fast = p.get("trail_peak") is not None or (getattr(e.cfg, "pump_stop_fast_on", True) and p.get("origem") != "explorar")
                fast = fast or (p.get("origem") == "boostmig" and getattr(e.cfg, "pump_bm_fast", True))   # 0.32.375: BOOST a cada ~1 s
                if fast and not p.get("selling"):
                    ms.append(p["mint"])
                    qty[p["mint"]] = qty.get(p["mint"], 0.0) + float(p.get("tokens_left") or 0)
                    dts.append(float(getattr(e.cfg, "pump_trail_fast_s", 1.0) or 0))
        ms = list(dict.fromkeys(ms))
        dt = min([d for d in dts if d > 0], default=0)
        if ms and dt > 0:
            pump = [m for m in ms if svc.is_pump(m)]
            rest = await svc._curve_prices(pump, public_first=True) if pump else []
            rest += [m for m in ms if m not in pump]
            due = [m for m in rest if time.time() - (self.market.tokens.get(m) or {}).get("jq_t", 0) >= 3]
            for m in due:
                self.market.tokens.setdefault(m, {})["jq_t"] = time.time()
            if due:
                await svc._pumpswap_prices(due, public_first=True, qty=qty)
            self.check_stops(ms)
            self.market.rpc_status["trail_fast_at"] = now_iso()
        return dt

    async def trail_loop(self) -> None:
        while True:
            dt = 0.0
            try:
                dt = await self.trail_once()
            except Exception as e:
                self.market.rpc_status["trail_fast_error"] = str(e)[:100]
            await asyncio.sleep(max(0.3, dt) if dt > 0 else 2)

    # ------------------------------------------------------------------ por usuário a cada 2 s
    async def tick_once(self) -> None:
        if time.time() - self._sol_at > 30:
            self._sol_at = time.time()
            try:
                px = await self.market.jup.sol_price_usd() if self.market.jup else None
                if px:
                    self.market.sol_usd = px
            except Exception:
                pass
        for e in self.engines():
            try:
                await e._process_pending()
                e._purge_quote_positions()
                e.refresh_followed()
                for msg in e.check_timeouts():
                    e._emit(msg)
                e.pos_snapshots()                       # 0.32.33: foto de 15 em 15 min
                e.post_tick()                           # 0.32.33: preço depois da saída
            except Exception as ex:
                log.warning("tick (%s…): %s", getattr(e, "user_id", "?")[:8], str(ex)[:160])
        if int(time.time()) % 60 < 2:
            self.prune()

    def prune(self, t: float | None = None) -> None:
        """Libera memória: carteiras sem atividade (que ninguém copia) e tokens velhos (que ninguém segura)."""
        t = t or time.time()
        win = float(self.hub.cfg.defaults.get("pump_rank_hours", 24)) * 3600
        fol = self.union_followed()
        m = self.market
        for w in [w for w, st in m.wallets.items() if t - st.get("last_t", 0) > win and w not in fol]:
            del m.wallets[w]
        for w in [w for w, x in m.creators.items() if t - x > win]:
            del m.creators[w]
        held = set(self.held()["qty"]) | set(self.held()["trader"]) | self.ghost_mints()
        for k in [k for k, tk in m.tokens.items() if t - tk.get("last_t", 0) > 6 * 3600 and k not in held]:
            del m.tokens[k]

    async def tick_loop(self) -> None:
        while True:
            try:
                await self.tick_once()
            except Exception as e:
                log.warning("tick: %s", str(e)[:160])
            await asyncio.sleep(2)


    # ------------------------------------------------------------------ leaderboard e saldo dos traders
    @staticmethod
    def lb_group(e: PumpFun) -> tuple:
        c = e.cfg
        return (int(c.pump_lb_days), int(c.pump_lb_min_trades), float(c.pump_min_winrate), str(c.pump_lb_platform))

    async def lb_once(self, force: bool = False) -> None:
        every = float(self.hub.cfg.defaults.get("pump_lb_every_s", 1800))
        groups: dict = {}
        for e in self.engines():
            groups.setdefault(self.lb_group(e), []).append(e)
        for key, es in groups.items():
            hit = self.lb_cache.get(key)
            fresh = hit and time.time() - hit["at"] < every and not force
            if not fresh:
                # 0.32.71: tenta as chaves do grupo em ordem (pessoais, depois a do sistema) pulando as sem créditos; se a
                # consulta responde "Insufficient credits", a próxima chave tenta na mesma volta
                cands = [e for e in es if e.lb_key_own()] + [e for e in es if e.lb_key() and not e.lb_key_own()]
                if not cands:
                    for e in es:
                        e.lb_status.update(error="sem chave da Solana Tracker")
                    continue
                src, tried = cands[0], set()
                for e in cands:
                    k = e.lb_key()
                    if k in tried or (stkeys.is_dead(k) and len(cands) > 1):
                        continue
                    tried.add(k)
                    src = e
                    await e.refresh_leaderboard(force=True)
                    if not stkeys.is_dead(k):
                        break
                if not tried:                          # todas sem créditos: tenta a primeira para o erro aparecer
                    await src.refresh_leaderboard(force=True)
                hit = {"at": time.time(), "rows": [dict(r) for r in src.leaderboard], "status": dict(src.lb_status)}
                if src.lb_status.get("error") and not src.leaderboard:
                    hit["rows"] = (self.lb_cache.get(key) or {}).get("rows", [])
                self.lb_cache[key] = hit
            for e in es:
                if not e.lb_key():
                    e.lb_status.update(error="sem chave da Solana Tracker")
                    continue
                if e.leaderboard and fresh and e.lb_status.get("at") == hit["status"].get("at"):
                    continue
                e.leaderboard = [e._lb_judge(dict(r)) for r in hit["rows"]]
                e.lb_status.update(hit["status"])
                e.refresh_followed(force=True)

    async def wallet_values_once(self) -> None:
        es = [e for e in self.engines() if float(e.cfg.pump_min_wallet_usd or 0) > 0]
        if not es or not self.market.sol_usd:
            return
        cand = []
        for e in es:
            cand += [r["wallet"] for r in e.leaderboard] + list(e.manual)
        every = float(self.hub.cfg.defaults.get("pump_wallet_check_s", 1800))
        changed = False
        for w in dict.fromkeys(cand):
            old = self.market.wallet_usd.get(w)
            if old and time.time() - old["t"] < every:
                continue
            v = await self.svc.wallet_value(w)
            if v:
                self.market.wallet_usd[w] = v
                changed = True
            await asyncio.sleep(0.2)
        if changed:
            for e in es:
                e.refresh_followed(force=True)

    async def lb_loop(self) -> None:
        while True:
            try:
                if consultas.on("pump_q_top"):                  # 0.32.379: ranking da Solana Tracker parado
                    await self.lb_once()
                    await self.wallet_values_once()
            except Exception as e:
                log.warning("leaderboard: %s", str(e)[:160])
            await asyncio.sleep(30)

    # ------------------------------------------------------------------ início
    def start(self) -> None:
        loop = asyncio.get_running_loop()
        from .apiusage import run_as
        # 0.32.188 (pedido do dono): cada laço nasce marcado com a aba que serve, para o Status mostrar o gasto de cada uma
        # 0.32.591 (pedido do dono, 06/12): sem Cópia de traders, Top traders, Base da pump.fun e Explorar — só PumpPortal (tokens
        # novos e migrações do BOOST), preços e stops das posições e os laços do BOOST
        self._tasks = [run_as(nome, c) for nome, c in (
            ("PumpPortal ao vivo", self.pumpportal_run()),
            ("Preços e stops das posições", self.price_loop()), ("Preços e stops das posições", self.trail_loop()),
            ("Preços e stops das posições", self.tick_loop()), ("Boost e dados das carteiras", self.boost_loop()),
            ("BOOST da migração", self.migration_ws_run()), ("BOOST da migração", self.boost_flow_run()))]

    def stop(self) -> None:
        for t in self._tasks:
            t.cancel()
