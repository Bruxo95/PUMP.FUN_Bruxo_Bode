"""Central dos usuários: um motor de cópia (PumpFun) por usuário, todos ligados ao MESMO mercado público.

Cada motor tem: configuração própria, dados próprios (SupabaseStore), chaves próprias (KeyRing, já abertas só na
memória) e carteira/execução real próprias (desligada ao iniciar).
"""
from __future__ import annotations

import asyncio
import copy
import json
import logging
import html
import os
import re
import time
from datetime import datetime, timezone

from . import boostmig, consultas, stkeys
from . import cfghist
from .apiusage import ORIGIN, run_as
from .db import SupabaseStore, Vault, audit
from .jupiter import JupiterQuoter, JupiterWallet
from .keystore import KEY_LINKS, SYSTEM_NAMES, SYSTEM_OWNER, KeyRing
from .logsafe import add_secret
from .pumpfun import AUTO_ORIGINS, EQ_SEED, PumpFun, PumpMarket, PumpReal
from .settings import PumpSettings, SAIDAS_V, SAIDAS_WHY, saidas_upgrade
from .solana_wallet import UserWallet

B58_ADDR = __import__("re").compile(r"[1-9A-HJ-NP-Za-km-z]{32,44}")   # endereço Solana (0.32.4)
EQ_MAX = 100

log = logging.getLogger("hub")


class AccountBlocked(Exception):
    """Conta bloqueada pelo admin: nenhum motor é (re)carregado e nenhuma ação sensível segue."""


class PumpHub:
    def __init__(self, cfg, http, db, box):
        self.cfg, self.http, self.db = cfg, http, db
        self.vault = Vault(db, box)
        self.public_quoter = JupiterQuoter(http)       # sem chave: usado nas trocas de quem não tem chave própria
        self.market = PumpMarket(jup=self.public_quoter)
        self.system_keys: dict[str, str] = {}          # chaves do sistema (admin), já abertas, só na memória
        self.engines: dict[str, PumpFun] = {}
        self._locks: dict[str, asyncio.Lock] = {}
        self._blocked: set[str] = set()            # contas bloqueadas (vale também para cargas já em andamento)
        self._trade_q: list[dict] = []             # operações das carteiras em estudo a gravar (0.14.0)
        consultas.bind(self.q_cfg)                # 0.32.379: chaves das consultas do servidor (último admin que mudou)
        self.bm = boostmig.BoostMig()             # 0.32.373: BOOST da migração (parte compartilhada)
        self._ov_recent: dict[str, list] = {}       # 0.32.52: ajustes aplicados há pouco (reafirmados por 20 min)
        self._tasks: list[asyncio.Task] = []
        self.shared_st_key = ""                    # chave da Solana Tracker do sistema (visualização para todos)
        self.started_at = time.time()
        self.errors: list[dict] = []
        self._touched: dict[str, float] = {}
        # 0.32.229: perfil lido a cada pedido do painel era o 2º maior volume de leituras do Supabase (~2.500/h).
        # Guarda por PROFILE_TTL s; mudança de categoria/bloqueio pelo admin limpa na hora (admin_update_user).
        self._prof_cache: dict[str, tuple[float, dict]] = {}
        self._rlog_vazio: set[str] = set()                 # 0.32.229: dias fechados já vistos sem registro
        # trava geral da execução real (no .env): enquanto false, ninguém liga o real
        self.monitor = None                        # SharedMonitor (ligado em start)
        self.running = False
        self.real_allowed = os.environ.get("PUMP_REAL_ALLOWED", "false").strip().lower() in ("1", "true", "sim", "yes")

    # ------------------------------------------------------------------ perfis
    PROFILE_TTL = 30

    async def ensure_profile(self, claims: dict) -> dict:
        uid = claims["sub"]
        now = time.time()
        hit = self._prof_cache.get(uid)
        if hit and now - hit[0] < self.PROFILE_TTL:
            return hit[1]
        rows = await self.db.select("profiles", {"user_id": uid})
        if rows:
            self._prof_cache[uid] = (now, rows[0])
            if now - self._touched.get(uid, 0) > 300:          # último acesso (no máx. 1 gravação a cada 5 min)
                self._touched[uid] = now
                try:
                    await self.db.update("profiles", {"user_id": uid},
                                         {"ultimo_acesso": datetime.now(timezone.utc).isoformat()})
                except Exception:
                    pass
            return rows[0]
        # o gatilho do banco já cria o perfil; isto é só uma garantia (ex.: usuário criado antes da migração)
        meta = claims.get("user_metadata") or {}
        anyone = await self.db.select("profiles", None, limit=1, columns="user_id")
        prof = {"user_id": uid, "email": claims.get("email"), "nome": meta.get("full_name") or meta.get("name"),
                "avatar_url": meta.get("avatar_url"), "role": "user" if anyone else "admin"}
        await self.db.insert("profiles", prof, upsert=True, on_conflict="user_id")
        await self.db.insert("user_settings", {"user_id": uid}, upsert=True, on_conflict="user_id")
        return (await self.db.select("profiles", {"user_id": uid}) or [prof])[0]

    # ------------------------------------------------------------------ motores por usuário
    async def engine(self, uid: str) -> PumpFun:
        # SEC-02 (auditoria 2026-10-25): uma carga iniciada antes do bloqueio terminava depois e recolocava a conta
        # no monitor. Agora carga e bloqueio usam a mesma trava e a carga confere o bloqueio antes de publicar.
        if uid in self._blocked:
            raise AccountBlocked(uid)
        pf = self.engines.get(uid)
        if pf is not None:
            return pf
        lock = self._locks.setdefault(uid, asyncio.Lock())
        async with lock:
            pf = self.engines.get(uid)
            if pf is None:
                pf = await self._load(uid)
                if uid in self._blocked:                # bloqueada enquanto carregava: descarta
                    self._stop_engine(pf)
                    raise AccountBlocked(uid)
                self.engines[uid] = pf
        return pf

    def check_active(self, uid: str, pf: PumpFun | None = None) -> None:
        """Antes de ação sensível (real, troca, venda, chave): a conta segue liberada e o motor é o atual."""
        if uid in self._blocked or (pf is not None and self.engines.get(uid) is not pf):
            raise AccountBlocked(uid)

    @staticmethod
    def _stop_engine(pf: PumpFun) -> None:
        pf.cfg.pump_real_enabled = False
        t = getattr(pf, "_real_task", None)
        if t:
            t.cancel()

    async def _load(self, uid: str) -> PumpFun:
        rows = await self.db.select("user_settings", {"user_id": uid})
        saved = (rows[0].get("settings") if rows else None) or {}
        cfg = PumpSettings(saved, self.cfg.defaults)          # pump_real_enabled sempre False aqui
        store = SupabaseStore(self.db, uid)
        await store.load()
        pf = PumpFun(cfg, store, self.http, None, market=self.market)
        pf.user_id = uid
        profiles = await self.db.select("profiles", {"user_id": uid}, columns="role")
        pf.role = (profiles[0].get("role") if profiles else None) or "user"
        await self.load_auto(pf)
        pf.keys = KeyRing(await self.vault.load(uid))
        pf.lb_key_fallback = lambda: self.shared_st_key
        pf.study = []                              # 0.32.591: Carteiras em estudo e Estratégias fantasma saíram
        self._wire_wallet(pf)
        pf.tg = lambda msg, _pf=pf: self.tg_queue(_pf, msg)
        pf.tg_card = lambda kind, p, x, _pf=pf: self.tg_card_queue(_pf, kind, p, x)   # 0.32.599: compra/venda completas
        pf.follow_user = str(saved.get("_follow_user") or "")        # 0.31.61: copiar os trades de outro usuário
        if isinstance(saved.get("_study_copy"), list):                  # 0.32.11: aprovadas copiadas (só fictícia)
            pf.study_copy = [str(w) for w in saved["_study_copy"]][:50]
        for k, attr in (("_sim_only", "sim_only_list"), ("_ia_added", "ia_added"), ("_real_ok", "real_ok_list")):   # 0.32.17/0.32.38
            if isinstance(saved.get(k), list):
                setattr(pf, attr, [str(w) for w in saved[k]][:100])
        pf.obs = [dict(x) for x in (saved.get("_obs") or []) if isinstance(x, dict) and x.get("mint")][:self.OBS_MAX]   # 0.32.592
        if isinstance(saved.get("_ov_user"), dict):                     # 0.32.56: opções que a pessoa mudou na tela (quando)
            pf._ov_user = {str(k): str(v) for k, v in saved["_ov_user"].items()}
        if isinstance(saved.get("_copy_equal"), list):                  # 0.32.4: Copiar igual (lista colada pelo dono)
            pf.copy_equal = [str(w) for w in saved["_copy_equal"]][:EQ_MAX]
        if isinstance(saved.get("_eq_mode"), dict):                     # 0.32.65: botão Copiar de cada carteira
            pf.eq_mode = {str(k): str(v) for k, v in saved["_eq_mode"].items() if v in ("sim", "both", "off")}
        pf.brain_freeze = saved.get("_brain_freeze") if isinstance(saved.get("_brain_freeze"), dict) else None   # 0.31.85
        pf.leader_hook = lambda ev, p, why="", _pf=pf: self._on_leader(_pf, ev, p, why)
        pf.sg_pool = self.sg_brain                                            # 0.32.332: stop de ganho com todas as contas
        pf.bm_growth_hook = lambda m, t: boostmig.BoostMig.buy_growth(self.bm.items.get(m), t)   # 0.32.380
        pf.bm_view_hook = self.bm_pos_view                                                       # 0.32.427: card da posição
        # 0.31.28 (pedido do dono em 2026-10-27): o real ligado pelo usuário continua ligado depois de reiniciar o
        # servidor (cada versão nova reinicia). Antes desligava em todo deploy e parecia "desligar sozinho". Só volta
        # com a trava geral liberada, a carteira configurada e a conta liberada; desligar (usuário, admin, remover a
        # carteira) grava OFF.
        pf.real_on_at, pf.real_off_at = saved.get("_real_on_at"), saved.get("_real_off_at")
        pf.bm_step = {k: dict(v) for k, v in (saved.get("_bm_step") or {}).items() if isinstance(v, dict)}   # 0.32.471
        pf.cmp_seen = {str(k): dict(v) for k, v in (saved.get("_cmp_seen") or {}).items() if isinstance(v, dict)}   # 0.32.481
        pf.sim_since = saved.get("_sim_since")             # 0.32.465: carteira fictícia recomeçada (sem apagar o histórico)
        pf.sim_prev = saved.get("_sim_prev") if isinstance(saved.get("_sim_prev"), dict) else None
        if saved.get("_real_on") and self.real_allowed and pf.sol_wallet and pf.sol_wallet.keypair and uid not in self._blocked:
            pf.cfg.pump_real_enabled = True
            if not pf.real_on_at:                      # ligada antes da 0.32.103: a hora está no registro de atividades
                try:
                    rows = await self.db.select("audit_log", {"user_id": uid, "acao": "ligar execução real"}, order="at.desc", limit=1)
                    pf.real_on_at = datetime.fromisoformat(str(rows[0]["at"]).replace("Z", "+00:00")).timestamp() if rows else None
                except Exception:
                    pass
            pf._emit("[PUMP REAL] execução real continua LIGADA depois do reinício do servidor (ligada por você)")
            await audit(self.db, uid, "execução real religada após reinício", f"máx. {pf.cfg.pump_real_max_sol} SOL por compra")
        # 0.32.33: ajustes pendentes do dono (settings_overrides) — no fim, com tudo da conta já carregado, para o salvar não
        # perder nada (study_copy, copy_equal, _real_on…)
        await self.cfg_hist_load(pf)               # 0.32.199: antes dos ajustes, para eles entrarem como versão
        await self._ajuste_saidas(pf, saved)       # 0.32.323: padrões novos de saída, uma vez por conta
        await self._apply_overrides(pf)
        await self._reassert_overrides(pf)
        for p in pf.positions():                   # depois de reiniciar, nenhuma venda está "em andamento"
            if p.get("selling"):
                p["selling"] = False
                pf._save_pos(p)
        if self.running:
            self._start_engine(pf)
        return pf

    def _start_engine(self, pf: PumpFun) -> None:
        """Fila de execução REAL própria do usuário (uma de cada vez, espera a confirmação na blockchain)."""
        if getattr(pf, "_real_task", None) is None:
            pf._real_task = run_as("Execução real", pf.real_loop())         # 0.32.188: gasto por aba

    def _wire_wallet(self, pf: PumpFun) -> None:
        """(Re)monta carteira, Jupiter e execução real do usuário a partir das chaves dele."""
        k = pf.keys
        try:
            w = UserWallet(k.get("wallet_private_key"), k.get("rpc_url"), self.cfg.solana_rpc_public,
                           k.get("jupiter_api_key"))
        except ValueError:
            w = UserWallet("", k.get("rpc_url"), self.cfg.solana_rpc_public)
        pf.sol_wallet = w
        # trocas da carteira do usuário: chave Jupiter PRÓPRIA dele ou a API pública — nunca a chave do sistema
        jw = JupiterWallet(self.http, w, self.public_quoter, priority_sol=float(pf.cfg.pump_priority_sol))
        pf.jw = jw
        pf.real = PumpReal(pf.cfg, self.http, w, k, jup=jw)
        if not w.keypair:                            # sem carteira: real desliga
            pf.cfg.pump_real_enabled = False


    def api_usage_view(self) -> list:
        """0.31.76: uso das APIs com o nome da chave da Solana Tracker (do sistema ou de quem é a chave pessoal)."""
        from .apiusage import Usage, key_tag
        us = getattr(self, "usage", None) or Usage()
        labels = {}
        if self.system_keys.get("solanatracker_api_key"):
            labels[key_tag(self.system_keys["solanatracker_api_key"])] = "chave do sistema"
        for e in list(self.engines.values()):
            k = e.keys.get("solanatracker_api_key") if getattr(e, "keys", None) else None
            if k and key_tag(k) not in labels:
                labels[key_tag(k)] = "chave pessoal de " + (getattr(e, "_nome_cache", None) or e.user_id[:8])
        return us.view(labels)

    def health_alerts(self, now: float | None = None) -> dict:
        """0.32.235 (pedido do dono: "o RPC estourou e o status ficou ok"): o Status do sistema só dizia se a conexão estava de
        pé. Agora o Solana RPC e a Solana Tracker ficam "não ok" quando o serviço passou do limite grátis (mesma conta da
        tabela "Uso de cada serviço"), quando o RPC recusou leituras nos últimos 10 min ou quando nenhuma leitura vira trade."""
        now = time.time() if now is None else now
        mk, st = self.market, (getattr(self.market, "rpc_status", None) or {})
        us = self.__dict__.get("usage")
        try:
            cota = us.estourou(now) if us else {}
        except Exception:
            cota = {}
        rpc: list[str] = []
        prov = st.get("prov")
        c = cota.get(prov) if prov else None
        if c:
            rpc.append(f"{prov} passou do limite grátis ({c['pct']:.0f}% {'dos créditos do mês' if c['tipo'] == 'créditos' else 'das ' + c['tipo']}): "
                       "pode recusar leituras até virar o mês ou até trocar de plano/chave")
        t429, tok = getattr(mk, "rpc_429_at", 0.0) or 0.0, getattr(mk, "rpc_ok_at", 0.0) or 0.0
        if now - t429 < 600 and t429 > tok:
            rpc.append(f"o RPC está recusando as leituras (HTTP 429) — última recusa há {int(now - t429) // 60} min, "
                       + ("sem nenhuma leitura boa desde então" if tok else "nenhuma leitura boa desde o reinício"))
        tf = getattr(mk, "rpc_fail_at", 0.0) or 0.0
        if now - tf < 600 and tf > tok and now - t429 >= 600:
            rpc.append(f"o RPC respondeu erro nas leituras ({getattr(mk, 'rpc_fail_msg', '') or 'erro'}) há {int(now - tf) // 60} min")
        up = now - self.started_at
        if st.get("ws") and up > 1800 and (st.get("queued") or 0) >= 50 and not (st.get("parsed") or 0):
            rpc.append(f"{st.get('queued')} transações foram para leitura desde o reinício e nenhuma virou trade: as cópias não estão chegando")
        stc = cota.get("Solana Tracker")
        return {"rpc": {"ok": not rpc, "estourou": bool(c), "motivos": rpc},
                "solana_tracker": ({"estourou": True, "motivo": f"passou do limite grátis ({stc['pct']:.0f}% {'do mês' if stc.get('limite_mes') else 'por minuto'}"
                                    f"{', ' + format(stc['mes'] or 0, ',d').replace(',', '.') + ' de ' + format(stc['limite_mes'], ',d').replace(',', '.') + ' no mês' if stc.get('limite_mes') and stc.get('mes') else ''}"
                                    "): pode responder \"sem créditos\" até virar o mês"} if stc else {"estourou": False}),
                "cota": cota}

    async def arquivo_loop(self) -> None:
        """0.32.225: a cada 30 min passa para o Postgres da VPS o que já não precisa ficar no Supabase (app/arquivo.py).
        0.32.229: enquanto há fila, a cada 5 min."""
        await asyncio.sleep(120)                           # deixa a subida terminar antes
        while True:
            try:
                await self.arquivo.volta(self.db)
            except Exception as e:
                log.warning("arquivo: volta falhou: %s", str(e)[:120])
            await asyncio.sleep(self.arquivo.espera())

    async def usage_loop(self) -> None:
        from .apiusage import Usage
        us = self.__dict__.setdefault("usage", Usage())
        us.st_tags = self.st_tags
        us.rpc_tags = self.rpc_tags
        try:
            from datetime import datetime as _dt
            us.load(await self.db.select("api_usage", {"mes": _dt.now(timezone.utc).strftime("%Y-%m")}))
        except Exception as e:
            log.warning("uso das APIs não carregou: %s", str(e)[:120])
        try:                                            # 0.32.190: janelas de 24 h guardadas (não zeram na atualização)
            rows = await self.db.select("api_usage_janelas", {"k": "janelas"})
            if rows:
                us.load_win(rows[0].get("v"))
        except Exception as e:
            log.warning("janelas do uso não carregaram: %s", str(e)[:120])
        while True:
            await asyncio.sleep(300)
            try:
                await self.db.insert("api_usage_janelas", {"k": "janelas", "v": us.dump_win(), "atualizado_em": datetime.now(timezone.utc).isoformat()},
                                     upsert=True, on_conflict="k")
            except Exception as e:
                log.warning("janelas do uso não gravaram: %s", str(e)[:120])
            if not us.dirty:
                continue
            try:
                await self.db.insert("api_usage", [dict(r, atualizado_em=datetime.now(timezone.utc).isoformat()) for r in us.dump()],
                                     upsert=True, on_conflict="mes,api,chave")
                us.dirty = False
            except Exception as e:
                log.warning("uso das APIs não gravou: %s", str(e)[:120])









    def sg_brain(self) -> dict:
        """0.32.332: stop de ganho autônomo. {aba: decisão} com as operações FICTÍCIAS fechadas de TODAS as contas nos últimos 14
        dias (o mesmo token comprado por contas diferentes com até 10 min de diferença conta uma vez). Refeito a cada 10 min."""
        from . import stopganho
        now = time.time()
        hit = self.__dict__.get("_sg_brain")
        if hit and now - hit[0] < stopganho.CACHE_S:
            return hit[1]
        itens = []
        for e in list(self.engines.values()):
            itens += e.sg_itens(e.user_id, e.aba_of, e.trades(100000), now)
        rows = stopganho.dedup(itens)
        out = stopganho.decidir_grupos(rows, antes=hit[1] if hit else None)
        self.__dict__["_sg_brain"] = (now, out)
        self.__dict__["_sg_rows"] = rows                       # para a tela de detalhe (faixas da entrada)
        return out

    def sg_detail(self, pf: PumpFun) -> dict:
        """O que o stop de ganho decidiu (com a tabela por nível) e onde a entrada perde, por aba. Só mede e mostra."""
        from . import stopganho
        view = pf.sg_view(detalhe=True)
        rows = self.__dict__.get("_sg_rows") or []
        for a in view["abas"]:
            sel = [r for r in rows if r.get("grupo") == a["aba"]]
            a["faixas"] = stopganho.faixas(sel, a["nivel"])
        return view








    # ------------------------------------------------------------------ entradas sombra (0.31.72)
    SHADOW_S = 900                 # o resultado da sombra é o preço 15 min depois de o Explorar barrar o token
    SHADOW_COST_PCT = 4.0          # taxas + slippage de uma compra e uma venda, aproximado
    SHADOW_SOL = 0.05






    # ------------------------------------------------------------------ log de análise dos robôs (0.31.89)
    RLOG_NAMES = {"copia": "Cópia de traders", "base": "Base da pump.fun (compra automática)", "elite": "Maiores traders (compra automática)",
                  "calls": "Calls quentes"}















































    TOKEN_PROGRAMS = ("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb")


    # 0.32.106 (lote 8 de 31/10, conferido): getProgramAccountsV2 custa 1 crédito por página contra 10 do método atual. Roda AO LADO,
    # 1 em cada 5 contagens e no máximo 300 por dia, e só compara: a tela e as regras seguem usando a contagem atual.
    HV2_EVERY, HV2_DAY = 5, 300





    LANC_MAX_H = 12          # 0.32.59: no máximo 12 lançamentos estudados por hora (cada um lê o preço por 30 min)


    # ------------------------------------------------------------------ 0.32.373: BOOST da migração (app/boostmig.py)
    def bm_on_migration(self, ev: dict) -> None:
        if not consultas.on("pump_q_boost"):          # 0.32.379: BOOST desligado em Configurações → Consultas
            return
        b = self.bm.on_migration(ev)
        if b is not None:
            log.info("BOOST: migrou %s", b.get("symbol") or b["mint"][:8])

    def bm_on_create(self, ev: dict, t: float | None = None) -> None:
        """0.32.432: token novo da PumpPortal vira candidato do BOOST (só com algum admin com tokens novos ligados)."""
        if consultas.on("pump_q_boost"):
            self.bm.on_create(ev, t)

    def bm_enter_max(self) -> list:
        """0.32.447: o "entrar até X% do BOOST" de cada admin com o BOOST ligado (FICTÍCIA e, com regras próprias, REAL)."""
        out = set()
        for pf in self.engines.values():
            c = getattr(pf, "cfg", None)
            if getattr(pf, "role", "user") != "admin" or not getattr(c, "pump_bm_on", False):
                continue
            out.add(float(getattr(c, "pump_bm_enter_max_pct", 40)))
            if getattr(c, "pump_bm_real", False) and getattr(c, "pump_bmr_on", False):
                out.add(float(getattr(c, "pump_bmr_enter_max_pct", 40)))
        return sorted(out)

    def bm_novo_cfg(self) -> dict:
        """0.32.432: o que vale para o servidor achar tokens novos: o MENOR volume e a MAIOR idade entre os admins com o BOOST e os
        tokens novos ligados (cada um decide depois com os próprios números)."""
        vols, ages = [], []
        for pf in self.engines.values():
            c = getattr(pf, "cfg", None)
            if getattr(pf, "role", "user") != "admin" or not getattr(c, "pump_bm_on", False) or not getattr(c, "pump_bm_new_on", True):
                continue
            vols.append(float(getattr(c, "pump_bm_new_vol_usd", 2000)))
            ages.append(float(getattr(c, "pump_bm_new_age_max_min", 2)))
            if getattr(c, "pump_bm_real", False) and getattr(c, "pump_bmr_on", False):
                vols.append(float(getattr(c, "pump_bmr_new_vol_usd", 2000)))
                ages.append(float(getattr(c, "pump_bmr_new_age_max_min", 2)))
        if not vols:
            return {"on": False, "vol": 2000.0, "age_s": 120.0}
        return {"on": True, "vol": min(vols), "age_s": max(ages) * 60}

    async def bm_loop(self) -> None:
        await asyncio.sleep(20)
        saved = 0.0
        while True:
            try:
                if consultas.on("pump_q_boost"):
                    await self.bm_tick()
            except Exception as e:
                log.warning("boost da migração: %s", str(e)[:160])
            if time.time() - saved > 30:
                saved = time.time()
                try:
                    await self.bm_save()
                except Exception as e:
                    log.warning("boost da migração (banco): %s", str(e)[:160])
            ev = self.__dict__.setdefault("_bm_wake", asyncio.Event())
            try:
                hot = False
                try:
                    hot = self.bm.any_hot(time.time())
                except Exception:
                    pass
                # 0.32.447: com token em confirmação perto do limite a volta é de 1 s (só a decisão; a leitura de compras e
                # vendas segue no máx. a cada FAST_EVERY_S); senão 3 s
                await asyncio.wait_for(ev.wait(), 1 if hot else 3)
            except asyncio.TimeoutError:
                pass
            ev.clear()

    def bm_wake(self) -> None:
        ev = self.__dict__.get("_bm_wake")
        if ev is not None:
            ev.set()

    async def bm_tick(self) -> None:
        bm = self.bm
        svc = getattr(self.monitor, "svc", None) if self.monitor else None
        if svc is None:
            return
        bm.svc = svc
        bm.rpc_multi = self._bm_rpc_multi
        bm.rpc_backup = self._bm_rpc_alchemy if self.system_keys.get("alchemy_api_key") else None
        now = time.time()
        boostmig.apply_cfg(self.bm_cfg())                 # 0.32.375: regras do DEV scam/VIP (último admin que mudou)
        bm.lab = getattr(self, "lab", None)                # 0.32.446: nome do token pela Base da pump.fun
        bm.novo_cfg = self.bm_novo_cfg()
        bm.enter_max = self.bm_enter_max()                # 0.32.447: janela de 1 s antes do limite de entrada
        # 0.32.578: o preço do pool continua sendo lido enquanto alguém tiver posição do BOOST aberta no token (mesma régua da
        # entrada para os stops) — memória, sem banco
        bm.keep = ({p["mint"] for e in list(self.engines.values()) for p in e.positions() if p.get("origem") == "boostmig"}
                   | {x["mint"] for e in list(self.engines.values()) for x in (getattr(e, "obs", None) or [])})   # 0.32.592: Observação                  # 0.32.432: tokens novos (curva)
        bm.q = {"novos": consultas.on("pump_q_boost_novos"), "ativo": consultas.on("pump_q_boost_ativo"),
                "migrou": consultas.on("pump_q_boost_migrou"), "fluxo": consultas.on("pump_q_boost_fluxo")}   # 0.32.435 / 0.32.458
        await bm.tick(now)
        self._bm_results(now)
        self._sybil_early(now)                            # 0.32.486: começa a análise cedo (nome, DEV, N compras, X s)
        self.sybil_tick(now)                              # 0.32.382: carteiras ligadas ao DEV (Alchemy), em segundo plano
        try:
            await self._bm_hist(now)                      # 0.32.378: análise de cada token aos 20 min (entrando ou não)
        except Exception as e:
            log.warning("boost (histórico): %s", str(e)[:160])
        for uid, pf in list(self.engines.items()):
            if getattr(pf, "role", "user") != "admin" or not hasattr(pf, "manual_buy"):
                continue
            self._bm_curfew(uid, pf, now)                 # 0.32.518/519: REAL do BOOST desliga 20:55 e religa 08:00 (Berlim)
            if getattr(pf.cfg, "pump_bm_on", False):
                if hasattr(pf, "bm_step_sync"):
                    pf.bm_step_sync()
                # 0.32.527 (ALYA, 28/11 22:57: "fila" de 0,3 s): o `now` foi marcado antes de buscar os preços da volta (bm.tick, que
                # espera a rede); a decisão e a hora de entrada usam a hora de agora — a FICTÍCIA não fica 0,3 s "adiantada"
                await self._bm_user(uid, pf, max(now, time.time()))
            if getattr(pf, "bm_step_dirty", False) and not getattr(pf, "bm_step_saving", None):
                # 0.32.473: a contagem é gravada POR FORA — o BOOST nunca espera o banco para procurar, entrar ou conferir
                pf.bm_step_saving = asyncio.get_running_loop().create_task(self._bm_step_save(pf))

    def _bm_curfew(self, uid: str, pf: PumpFun, now: float) -> None:
        """0.32.518 (pedido do dono, 28/11): com "Desligar a REAL às 20:55" ligado, desliga o "Também na REAL" do BOOST uma vez
        por dia às 20:55 de Berlim; 0.32.519: com "Religar às 08:00" ligado, religa às 08:00 o que o horário desligou. Gravar e registrar vão POR FORA (o BOOST nunca espera o banco); erro aqui nunca para o BOOST."""
        try:
            from . import bmcurfew
            c, loop = pf.cfg, asyncio.get_running_loop()
            real = bool(getattr(c, "pump_bm_real", False))
            if real and getattr(c, "pump_bm_real_curfew_off", False):
                c.pump_bm_real_curfew_off = False          # a pessoa religou: um desligar à mão depois disso não é religado às 08:00
                loop.create_task(self.save_settings(pf))
            day = bmcurfew.due(now, bool(getattr(c, "pump_bm_real_curfew", False)), real, pf.__dict__.get("bm_curfew_day"))
            if day:
                pf.bm_curfew_day = day
                c.pump_bm_real, c.pump_bm_real_curfew_off = False, True
                pf._emit("[PUMP REAL] BOOST: REAL desligada às 20:55 (horário de Berlim), como programado. Posições abertas seguem "
                         "e saem pelas regras de saída." + (" Volta sozinha às 08:00." if getattr(c, "pump_bm_real_wake", False)
                                                            else " Para religar: BOOST → Também na REAL."))
                loop.create_task(self.save_settings(pf))
                loop.create_task(audit(self.db, uid, "desligar real", "BOOST: REAL desligada às 20:55 (horário de Berlim), automático"))
                return
            # 0.32.519 (pedido do dono, 28/11): religa às 08:00 só a REAL que o horário das 20:55 desligou
            day = bmcurfew.due(now, bool(getattr(c, "pump_bm_real_wake", False)), not real and bool(getattr(c, "pump_bm_real_curfew_off", False)),
                               pf.__dict__.get("bm_wake_day"), bmcurfew.RELIGA_HORA, bmcurfew.RELIGA_MINUTO)
            if day:
                pf.bm_wake_day = day
                c.pump_bm_real, c.pump_bm_real_curfew_off = True, False
                pf._emit("[PUMP REAL] BOOST: REAL religada às 08:00 (horário de Berlim), como programado"
                         + ("." if getattr(c, "pump_real_enabled", False) else ", mas a Execução real está desligada: nada compra na REAL até ligar."))
                loop.create_task(self.save_settings(pf))
                loop.create_task(audit(self.db, uid, "ligar real", "BOOST: REAL religada às 08:00 (horário de Berlim), automático"))
        except Exception as e:
            log.warning("boost (desligar a REAL às 20:55): %s", str(e)[:160])

    async def _bm_step_save(self, pf: PumpFun) -> None:
        """0.32.471: a contagem do rodízio do valor sobrevive ao reinício do servidor."""
        try:
            await self.save_settings(pf)
        except Exception as e:
            pf.bm_step_dirty = True
            log.warning("boost (contagem do valor): %s", str(e)[:160])
        finally:
            pf.bm_step_saving = None

    BM_ARM_NEAR = ("observando", "aguardando compras", "10 maiores com", "aguardando cotação", "volume no pool")

    def _bm_arm_check(self, pf: PumpFun, m: str, b: dict, uu: dict, legs: list, own: bool, now: float) -> None:
        """0.32.524 (pedido do dono, 28/11: "ir armando a compra"): com a REAL do BOOST ligada, o token que já passou no DEV, na
        trava de venda e no nome e só espera a observação, as compras, os 10 maiores, a cotação ou a análise das carteiras fica
        com a compra REAL montada e assinada (refeita a cada ~20 s). Quando o BOOST decide entrar, a REAL só envia. Token que
        saiu da lista ("fora") perde a compra armada. Usa o estado da volta anterior; nunca espera nem para o BOOST."""
        try:
            leg, c = next(x for x in legs if x[0] == "real") if own else next(x for x in legs if x[0] == "sim")
            u = uu.get("real", {}) if own else uu
            est, why = u.get("estado"), str(u.get("motivo") or "")
            if est == "fora":
                pf.bm_disarm(m)
                return
            if est != "esperar" or not getattr(pf.cfg, "pump_real_enabled", False) or not getattr(pf.cfg, "pump_bm_armada", True):
                return
            if not (why.startswith(PumpHub.BM_ARM_NEAR) or "conferindo as carteiras" in why):
                return
            novo = b.get("kind") == "novo"
            # 0.32.528 (monitor, 28/11 23:25: não armou): a análise das carteiras começa CEDO (sybil_early, quando já há nome, DEV e
            # compras), então o token quase nunca passa pelo "conferindo as carteiras" — ele entra direto. Arma também quando
            # a análise já começou (sybil_want), com o token nos passos finais.
            if not novo and not ("conferindo as carteiras" in why or why.startswith("aguardando cotação") or b.get("sybil_want")):
                # 0.32.527 (pedido do dono: "quando for consultar a Alchemy já deve armar a compra"): na PumpSwap a compra armada é
                # da Jupiter e só é montada no último passo (análise das carteiras, ~6 s, ou a cotação), para não gastar a fila
                # de consultas da Jupiter (50/min, a mesma das cotações do BOOST) com token que ainda está longe de entrar
                return
            amt = float(getattr(c, "pump_bm_sol", 0.05))
            if hasattr(pf, "bm_step_peek"):
                amt, _step = pf.bm_step_peek(leg if own else "sim")
            try:
                from . import bmcurfew
                if bmcurfew.panic_on(now, bool(getattr(c, "pump_bm_panic_on", False)), getattr(c, "pump_bm_panic_ini", 1075),
                                     getattr(c, "pump_bm_panic_fim", 480)):
                    amt = bmcurfew.panic_amount(amt, int(getattr(c, "pump_bm_panic_pct", 70) or 70))
            except Exception:
                pass
            sm = b.get("samples") or []
            pf.bm_arm(m, float(amt), "auto" if novo else "jupiter", px_now=(sm[-1][1] if sm else None))
        except Exception as e:                          # nunca para o BOOST
            log.warning("boost (compra armada): %s", str(e)[:160])

    BM_RETRY_MAX_PROG = 25.0          # 0.32.571: tenta de novo até 50% do BOOST; 0.32.573 (dono): até 25%
    BM_RETRY_RISE_S = 10.0            # compras do token comparadas com 10 s antes
    BM_RETRY_GAP_S = 2.0              # no mínimo 2 s entre duas tentativas

    def _bm_retry_tick(self, pf: PumpFun, now: float) -> None:
        """0.32.572 (pedido do dono, 30/11 12:23/12:24): a compra REAL recusada por preço tenta de novo quando o preço voltar até
        o limite da decisão, até 50% do BOOST e só enquanto as compras do token estiverem subindo (senão para). Sem rede."""
        bm = self.bm
        for m, rt in list((pf.bm_retry or {}).items()):
            b = bm.items.get(m)
            if not b:
                pf.bm_retry_stop(m, "o token saiu do BOOST")
                continue
            prog = bm.progress(b, now)
            if prog >= PumpHub.BM_RETRY_MAX_PROG:
                pf.bm_retry_stop(m, f"o BOOST passou de {PumpHub.BM_RETRY_MAX_PROG:.0f}%")
                continue
            buys = int(b.get("buys_m5") or 0)
            hist = rt.setdefault("hist", [])
            hist.append((now, buys))
            del hist[:-60]
            old = [x for x in hist if x[0] <= now - PumpHub.BM_RETRY_RISE_S]
            if old and buys <= old[-1][1]:
                pf.bm_retry_stop(m, f"as compras do token pararam de subir ({old[-1][1]} → {buys} em 5 min)")
                continue
            if m in pf._real_buying or now - float(rt.get("last_t") or 0) < PumpHub.BM_RETRY_GAP_S:
                continue
            sm = b.get("samples") or []
            pc = rt["it"].get("pos_cfg") or {}
            # 0.32.573 (pedido do dono, 30/11 12:56): só reenvia com o preço IGUAL ou ABAIXO do da 1ª tentativa (o preço da decisão)
            ref = float(pc.get("bm_dec_px") or 0) or float(pc.get("bm_max_px") or 0)
            px = float(sm[-1][1]) if sm else 0.0
            if not ref or not px:
                continue
            if px > ref:
                pf.bm_real_note[m] = {"estado": "esperar", "t": now, "motivo": (
                    f"esperando o preço voltar ao da 1ª tentativa (agora +{(px / ref - 1) * 100:.0f}% acima) · {rt['n_no']} tentativa(s): "
                    f"0 ok, {rt['n_no']} não ok · tenta até {PumpHub.BM_RETRY_MAX_PROG:.0f}% do BOOST, com as compras subindo")}
                continue
            pf.bm_retry_send(m)

    async def _bm_user(self, uid: str, pf: PumpFun, now: float) -> None:
        from .boostmig import RealCfg
        bm = self.bm
        pos = [p for p in pf.positions() if p.get("origem") == "boostmig"]
        real = bool(getattr(pf.cfg, "pump_bm_real", False))
        # 0.32.394 (pedido do dono): com "REAL usa regras próprias", a REAL decide a entrada e a saída com as regras da REAL
        # (pump_bmr_*), separada da fictícia; sem ela, a REAL vai junto com a fictícia como antes.
        own = real and bool(getattr(pf.cfg, "pump_bmr_on", False))
        # 0.32.526 (dono: "1 s no máximo"): com regras próprias a REAL é decidida primeiro (a compra dela sai antes da fictícia
        # registrar a dela; são milissegundos para a fictícia, que nunca espera a REAL)
        legs = ([("real", RealCfg(pf.cfg))] if own else []) + [("sim", pf.cfg)]
        if getattr(pf, "bm_real_note", None):
            pf.bm_real_note = {k: v for k, v in pf.bm_real_note.items() if now - float(v.get("t") or now) < 86400}
        if getattr(pf, "bm_retry", None):
            PumpHub._bm_retry_tick(self, pf, now)
        for m, b in list(bm.items.items()):
            uu = b.setdefault("users", {}).setdefault(uid, {})
            if real and hasattr(pf, "bm_arm"):
                PumpHub._bm_arm_check(self, pf, m, b, uu, legs, own, now)
            for leg, c in legs:
                u = uu if leg == "sim" else uu.setdefault("real", {})
                if u.get("estado") in ("entrou", "fora"):
                    continue
                if bm.progress(b, now) >= 100:
                    u.update(estado="fora", motivo=u.get("motivo") or "BOOST terminou", t=now)
                    bm.dirty.add(m)
                    continue
                mine = [p for p in pos if bool(p.get("real")) == (leg == "real")] if own else pos
                nomes = set()
                for p in mine:
                    if p["mint"] != m:
                        nomes |= bm.name_keys(p["mint"])
                abertas = len(mine) if own else len([p for p in pos if not p.get("real")]) + len(
                    [x for x in (getattr(pf, "bm_sim_after", None) or {}) if x != m])     # 0.32.400: fictícias que esperam a REAL
                est, why = bm.decide(c, b, now, nomes, abertas)
                if est == "fora" and why.startswith("passou de ") and "sem confirmar" in why:
                    # 0.32.483 (pedido do dono: "quando não confirma tem que dizer o motivo"): o que faltava na última volta
                    prev = u.get("motivo") if u.get("estado") == "esperar" else None
                    why += " — faltou: " + (prev or "nenhuma volta de análise antes do limite (o token chegou tarde)")
                u.update(estado=est, motivo=why, t=now)
                if est == "fora":
                    bm.dirty.add(m)                    # 0.32.403: a decisão final vai para o banco
                if est != "entrar":
                    continue
                # 0.32.434 (pedido do dono): a análise das carteiras (Alchemy) é a confirmação ANTES de entrar.
                # 0.32.486 (pedido do dono, caso PODIUM): ela começa cedo (sybil_early, no bm_tick, assim que há nome, DEV e as
                # compras) e tem prazo (sybil_dl). Alerta ALTO barra com a trava, mesmo parcial (a parte que falta só aumenta o
                # número); análise que não fechou ou não respondeu no prazo NÃO barra: entra com o que deu para ver.
                if (getattr(self, "system_keys", None) or {}).get("alchemy_api_key") and boostmig.SYBIL_ON:
                    block = bool(getattr(c, "pump_bm_sybil_block", False))
                    if not b.get("sybil_want"):
                        b["sybil_want"] = now
                        b["sybil_dl"] = boostmig.sybil_deadline(b, now)
                        kick = getattr(self, "sybil_tick", None)
                        if kick is not None:
                            kick(now)              # 0.32.445: começa NA HORA (antes esperava a próxima volta de 3 s)
                    bm.dirty.add(m)
                    dl = float(b.get("sybil_dl") or (float(b["sybil_want"]) + boostmig.SYBIL_WAIT_S))
                    sy = b.get("sybil")
                    if not sy:
                        if now < dl:
                            u.update(estado="esperar", motivo=why + f" · conferindo as carteiras (Alchemy) antes de entrar, faltam {dl - now:.0f} s", t=now)
                            continue
                        if getattr(c, "pump_bm_sybil_required", True):
                            # 0.32.564 (pedido do dono, caso inu 29/11 20:01: entrou "sem a análise das carteiras a tempo" e a análise,
                            # que chegou logo depois, mostrava bundle de 99,4%): o token passa por TODAS as etapas — sem a análise não
                            # entra; continua esperando e, se o BOOST passar do limite de entrada, fica fora ("faltou: ...")
                            u.update(estado="esperar", motivo=why + " · conferindo as carteiras (Alchemy) — passou do prazo; sem a análise não entra", t=now)
                            continue
                        why += " · sem a análise das carteiras a tempo"
                    elif sy.get("nivel") == "alto" and block:
                        u.update(estado="fora", motivo="carteiras: alerta ALTO — " + str(sy.get("motivo") or ""), t=now)
                        continue
                    else:
                        from .sybil import cuts as _cuts
                        corte = _cuts(sy, {
                            "bundle": getattr(c, "pump_bm_cut_bundle_pct", 15.0), "sniper": getattr(c, "pump_bm_cut_sniper_pct", 10.0),
                            "top10": getattr(c, "pump_bm_max_top10", 30.0), "funder": getattr(c, "pump_bm_cut_funder_pct", 20.0),
                            "micro": getattr(c, "pump_bm_cut_micro_pct", 50.0)}) if getattr(c, "pump_bm_cut_on", True) else []
                        if corte:                      # 0.32.466: checklist do dono — qualquer ponto estourado tira o token
                            u.update(estado="fora", motivo="corte das carteiras: " + "; ".join(corte), t=now)
                            bm.dirty.add(m)
                            continue
                        why += f" · carteiras: {sy.get('nivel')}" + ("" if boostmig.sybil_complete(sy) else (
                            f" (análise incompleta, faltaram {int(sy['parcial'])})" if sy.get("parcial") else " (análise incompleta)"))
                # 0.32.376: entra no preço da cotação da Jupiter da observação (até 10 s). O preço guardado do token pode ser o da
                # curva, congelado depois da migração, e daria um ganho falso.
                sm = b.get("samples") or []
                if not sm or now - sm[-1][0] > 10:
                    u.update(estado="esperar", motivo="aguardando cotação da Jupiter (preço de agora)")
                    continue
                novo = b.get("kind") == "novo"                   # 0.32.432: token novo ainda na curva (não é PumpSwap)
                tk = pf.tokens.setdefault(m, {"created_t": now})
                tk.update(price=sm[-1][1], last_t=sm[-1][0], price_src=str(b.get("px_src") or "BOOST"))   # 0.32.578: a fonte de verdade (pool na blockchain)
                if novo:
                    tk["bm_curva"] = True
                else:
                    tk["pool"] = "pumpswap"
                target = leg if own else ("real" if real else "sim")
                auto = ("BOOST · token novo (curva) · " if novo else "BOOST da migração · ") + why + (" · regras da REAL" if leg == "real" else "")
                rules = bm.rules(c, b, now)
                # 0.32.589 (pedido do dono, 01/12: "colocar se foi BOOST Curva, BOOST ativo, BOOST migrado"): de onde veio a entrada
                prog = bm.progress(b, now)
                rules = {**rules, "bm_tipo": "curva" if novo else ("ativo" if prog < 100 else "migrado"), "bm_prog": round(prog)}
                amt = float(getattr(c, "pump_bm_sol", 0.05))
                # 0.32.471: "mudar o valor depois de N compras". Com regras próprias cada carteira conta a sua; sem elas há uma
                # contagem só, que segue a REAL quando ela está operando (compra REAL que falha não conta).
                step = None
                if hasattr(pf, "bm_step_peek"):
                    amt, step = pf.bm_step_peek(leg if own else "sim")
                if step:
                    rules = {**rules, "bm_step": step}
                    auto += (f" · {step['pct']:+d}% (depois de {step['passo']}): {amt:g} SOL" if step["esp"] else
                             f" · valor normal {amt:g} SOL ({step['feitos'] + 1}ª de {step['passo']})")
                # 0.32.521 (pedido do dono, 28/11: "modo pânico"): no horário escolhido a entrada vai com X% a menos (FICTÍCIA e REAL)
                try:
                    from . import bmcurfew
                    if bmcurfew.panic_on(now, bool(getattr(c, "pump_bm_panic_on", False)), getattr(c, "pump_bm_panic_ini", 1075),
                                         getattr(c, "pump_bm_panic_fim", 480)):
                        pp = int(getattr(c, "pump_bm_panic_pct", 70) or 70)
                        amt0, amt = amt, bmcurfew.panic_amount(amt, pp)
                        rules = {**rules, "bm_panic": pp}
                        auto += f" · modo pânico −{pp}%: {amt:g} SOL (normal {amt0:g})"
                except Exception as e:                      # erro aqui nunca para o BOOST (compra com o valor de antes)
                    log.warning("boost (modo pânico): %s", str(e)[:160])
                r = pf.manual_buy(m, t=now, auto=auto, origem="boostmig", target=target, amt_sol=amt, pos_rules=rules)
                sim, rr = str(r.get("sim") or ""), str(r.get("real") or "")
                if rr.startswith("enviando"):
                    await asyncio.sleep(0)             # 0.32.526: deixa a compra REAL (tarefa já criada) começar agora, não no fim da volta
                later = False
                if real and (leg == "real" or not own) and not rr.startswith("enviando") and not r.get("error"):
                    # 0.32.442 (dono, BRUISER 24/11: "liguei a REAL e só comprou na fictícia"): a REAL não ser enviada era silencioso
                    # (ex.: Execução real desligada). Agora vai para o Feed e para o sino, com o motivo.
                    why_r = rr or "a REAL não foi pedida"
                    sym_r = ((getattr(pf, "tokens", None) or {}).get(m) or {}).get("symbol") or m[:6]
                    try:
                        pf._feed(wallet="manual", short="automático", mint=m, symbol=sym_r, kind="buy", action="REAL não copiou",
                                 reason="BOOST da migração: " + why_r)
                        pf._emit(f"[PUMP REAL] BOOST não comprou {sym_r} na REAL: {why_r}")
                    except Exception:
                        pass
                if real and not own:
                    # 0.32.571 (pedido do dono, 30/11 12:19: "volte para entrar só quando a REAL entrar"): a REAL compra primeiro e
                    # a fictícia só entra quando a REAL COMPRAR, com a mesma entrada dela; se a REAL não comprar (limite de preço,
                    # falha), a fictícia também não entra. Se a REAL nem foi enviada, a fictícia entra agora (como na 0.32.400).
                    if rr.startswith("enviando") and hasattr(pf, "bm_sim_after"):
                        pf.bm_sim_after[m] = {"auto": auto, "amt_sol": amt, "pos_rules": rules, "t": now}
                        sim = "entra quando a REAL comprar"
                        later = True
                    else:
                        r2 = pf.manual_buy(m, t=now, auto=auto, origem="boostmig", target="sim", amt_sol=amt, pos_rules=rules)
                        sim = str(r2.get("sim") or "")
                        r = {**r2, "real": rr}
                if real and leg == "sim" and not own and hasattr(pf, "bm_real_note"):
                    # 0.32.398: a coluna "Você" mostra também o que aconteceu com a REAL (enviada, recusada e por quê)
                    pf.bm_real_note[m] = ({"estado": "esperar", "motivo": "compra REAL enviada, aguardando confirmar", "t": now}
                                          if rr.startswith("enviando") else {"estado": "fora", "motivo": rr or "a REAL não foi pedida", "t": now})
                ok = rr.startswith("enviando") if leg == "real" else (sim.startswith("comprou") or (real and not own and rr.startswith("enviando")))
                if step and not r.get("error"):
                    segue_real = leg == "real" or (real and not own and bool(getattr(pf.cfg, "pump_real_enabled", False)))
                    if rr.startswith("enviando") if segue_real else sim.startswith("comprou"):
                        pf.bm_step_take(step)
                if r.get("error"):
                    u.update(estado="esperar", motivo="não comprou: " + str(r["error"]))
                elif ok:
                    u.update(estado="entrou", motivo=(f"entrou com {now - b['t0']:.0f} s de vida (token novo)" if novo
                                                      else f"entrou em {bm.progress(b, now):.0f}% do BOOST"), t=now)
                    b.setdefault("entry", {"prog": round(bm.progress(b, now), 1), "idade_s": round(now - b["t0"], 1), "vol_m5": b.get("vol_m5"),
                                           "vol_pool_usd": bm.pool_vol_usd(b, now), "buys_m5": b.get("buys_m5"), "sells_m5": b.get("sells_m5"),
                                           "trend_pct": b.get("trend_pct"), "drawdown_pct": b.get("drawdown_pct"), "mcap_sol": b.get("mcap_sol")})
                    pos.append({"mint": m, "real": leg == "real" or later, "origem": "boostmig"})   # "later": já contada em bm_sim_after
                    bm.dirty.add(m)
                elif leg == "real":
                    if rr.startswith("já tem") or not rr:
                        u.update(estado="fora", motivo=rr or "REAL não comprou (execução real desligada?)")
                    else:
                        u.update(estado="esperar", motivo=rr)
                elif sim in ("carteira FICTÍCIA desligada",) or sim.startswith("já tem"):
                    u.update(estado="fora", motivo=sim)
                else:
                    u.update(estado="esperar", motivo=sim or rr or "não comprou")

    def _bm_results(self, now: float) -> None:
        """Quando ninguém tem mais posição do BOOST num token, o resultado (da 1ª conta que entrou) vai para o livro do DEV."""
        for m, b in self.bm.items.items():
            if b.get("result"):
                continue
            quem = [uid for uid, u in (b.get("users") or {}).items() if u.get("estado") == "entrou"]
            for uid in quem:
                pf = self.engines.get(uid)
                if pf is None or any(p["mint"] == m and p.get("origem") == "boostmig" for p in pf.positions()):
                    continue
                ts = [t for t in pf.trades(400) if t.get("mint") == m and t.get("origem") == "boostmig"]
                if not ts:
                    continue
                sol_in = sum(float(t.get("sol_in") or 0) for t in ts)
                pnl = sum(float(t.get("pnl_sol") or 0) for t in ts)
                b["result"] = {"pnl_sol": round(pnl, 6), "pnl_pct": round(pnl / sol_in * 100, 2) if sol_in else None,
                               "real": any(t.get("real") for t in ts), "why": ts[0].get("reason"),
                               "hold_s": max(int(t.get("hold_s") or 0) for t in ts)}
                # 0.32.473 (pedido do dono: a lógica do BOOST não pode ser afetada): o saldo do DEV decide quem é VIP, e VIP muda
                # o filtro de nome repetido das duas contas. Ele recebe o resultado como se a compra fosse do valor normal.
                normal = sum(float(t.get("pnl_sol") or 0) / (1 + float(t.get("bm_pct") or 0) / 100) for t in ts)
                self.bm.vip_note(m, normal, b["result"]["pnl_pct"], b["result"]["real"], now)
                worst = min(ts, key=lambda t: float(t.get("pnl_pct") if t.get("pnl_pct") is not None else 0))
                try:                                              # 0.32.457: queda de uma vez na nossa posição = DEV scam
                    ct = datetime.fromisoformat(str(worst.get("closed_at")).replace("Z", "+00:00")).timestamp()
                except Exception:
                    ct = None
                self.bm.scam_from_loss(m, worst.get("pnl_pct"), ct, now)
                self.bm.dirty.add(m)
                break

    async def _bm_hist(self, now: float) -> None:
        """0.32.378 (pedido do dono): todo token que migrou ganha um registro PERMANENTE em boost_history HIST_MIN min depois da
        migração: série de preço, preço em cada minuto, topo e dump (quanto e quando), compras/vendas, DEV, trava, scam e o
        nosso resultado. É a base das métricas do submenu Histórico e análise."""
        bm = self.bm
        due = bm.due_history(now)
        if not due:
            return
        rows = []
        for m in due[:50]:
            b = bm.items[m]
            sc = ((bm.scam_devs.get(b.get("creator") or "") or {}).get("mints") or {}).get(m)
            r = boostmig.history_row(b, now, sc)
            rows.append({"mint": m, "creator": r["creator"], "symbol": (r["symbol"] or "")[:40] or None,
                         "t0": datetime.fromtimestamp(r["t0"], timezone.utc).isoformat(),
                         "analisado": datetime.fromtimestamp(now, timezone.utc).isoformat(), "classe": r["classe"],
                         "top_pct": r["top_pct"], "top_s": r["top_s"], "dump_pct": r["dump_pct"], "dump_s": r["dump_s"],
                         "fim_pct": r["fim_pct"], "scam": r["scam"], "trava": r["safety_ok"] is False, "entrou": r["entrou"],
                         "pnl_sol": r["pnl_sol"], "dados": boostmig.finite(r)})
        await self.db.insert("boost_history", rows, upsert=True, on_conflict="mint")
        for m in due[:50]:
            bm.items[m]["hist_t"] = now
            bm.dirty.add(m)
        self._bm_hist_cache = None

    async def bm_hist(self, dias: float = 7) -> dict:
        """Linhas do histórico do período + métricas (cache de 60 s)."""
        key = round(float(dias), 2)
        c = getattr(self, "_bm_hist_cache", None)
        if c and c[0] == key and time.time() - c[1] < 60:
            return c[2]
        since = datetime.fromtimestamp(time.time() - float(dias) * 86400, timezone.utc).isoformat()
        rows, off = [], 0
        while off < 20000:                               # o banco devolve no máximo 1.000 linhas por pedido
            part = await self.db.select("boost_history", None, order="t0.desc", limit=1000, gte={"t0": since}, columns="dados", offset=off)
            rows += part
            if len(part) < 1000:
                break
            off += 1000
        ds = [r.get("dados") or {} for r in rows]
        out = boostmig.hist_study(ds)
        out["dias"] = dias
        out["hist_min"] = boostmig.HIST_MIN
        out["lista"] = [{k: d.get(k) for k in ("mint", "creator", "symbol", "name", "t0", "classe", "top_pct", "top_s", "dump_pct", "dump_s",
                                                "dump_dur_s", "fim_pct", "fundo_pct", "buys_m5", "sells_m5", "mcap_sol", "safety_ok", "scam",
                                                "entrou", "pnl_sol", "pnl_pct", "dev_n", "pontos", "marks")} for d in ds[:500]]
        from .sybil import compact
        for d, x in zip(ds[:500], out["lista"]):
            x["sybil"] = compact(d.get("sybil"))
            # 0.32.423: tempo no positivo × negativo desde o início do BOOST (os antigos são calculados agora pela série salva)
            x["sinal"] = d.get("sinal") or boostmig.sign_time(d.get("serie") or [], d.get("p0"))
        self._bm_hist_cache = (key, time.time(), out)
        return out

    async def bm_hist_token(self, mint: str) -> dict | None:
        rows = await self.db.select("boost_history", {"mint": mint}, limit=1, columns="dados")
        return (rows[0].get("dados") if rows else None)

    async def bm_save(self) -> None:
        bm = self.bm
        ms = [m for m in list(bm.dirty) if m in bm.items]
        bm.dirty.clear()
        rows = [{"mint": m, "t0": datetime.fromtimestamp(bm.items[m]["t0"], timezone.utc).isoformat(), "dados": bm.dump(m),
                 "atualizado": datetime.now(timezone.utc).isoformat()} for m in ms]
        for i in range(0, len(rows), 200):
            await self.db.insert("boost_tokens", rows[i:i + 200], upsert=True, on_conflict="mint")
        cs = list(bm.dirty_devs)
        bm.dirty_devs.clear()
        drows = [{"creator": c, "dados": {"scam": bm.scam_devs.get(c), "book": bm.dev_book.get(c)},
                  "atualizado": datetime.now(timezone.utc).isoformat()} for c in cs]
        for i in range(0, len(drows), 200):
            await self.db.insert("boost_devs", drows[i:i + 200], upsert=True, on_conflict="creator")

    async def load_bm(self) -> None:
        try:
            since = datetime.fromtimestamp(time.time() - boostmig.KEEP_S, timezone.utc).isoformat()
            rows = await self.db.select("boost_tokens", None, order="t0.desc", limit=5000, gte={"t0": since})
            devs = await self.db.select("boost_devs", None, limit=20000)
            self.bm.load(rows, devs)
        except Exception as e:
            log.warning("boost da migração não carregou: %s", str(e)[:120])

    # ------------------------------------------------------------------ 0.32.382: carteiras ligadas ao DEV (Alchemy)
    def _sybil_early(self, now: float) -> None:
        """0.32.486 (pedido do dono): com nome, DEV, SYBIL_EARLY_BUYS compras e SYBIL_EARLY_S s de observação, a análise das
        carteiras já começa — assim, ao fim da observação, a decisão sai com tudo conferido. Só se algum admin usa o BOOST."""
        if not self.system_keys.get("alchemy_api_key") or not boostmig.SYBIL_ON:
            return
        if not any(getattr(pf, "role", "user") == "admin" and getattr(pf.cfg, "pump_bm_on", False) for pf in self.engines.values()):
            return
        bm = self.bm
        for b in list(bm.items.values()):
            try:
                if bm.progress(b, now) < 100 and bm.sybil_early(b, now):
                    b["sybil_want"], b["sybil_dl"], b["sybil_cedo"] = now, boostmig.sybil_deadline(b, now), True
                    bm.dirty.add(b["mint"])
            except Exception as e:
                log.warning("boost (carteiras cedo): %s", str(e)[:160])

    def sybil_state(self) -> dict:
        st = self.__dict__.setdefault("sybil_st", {"feitos": [], "chamadas": 0, "erros": 0, "ultimo_erro": None, "rodando": None,
                                                  "ultimo": None})
        return st

    def sybil_tick(self, now: float) -> None:
        """0.32.385 (pedido do dono): o token NOVO sempre primeiro. Cada token novo ganha a parte rápida (até 20 s: detentores, DEV,
        bundle e quem financiou o DEV e as maiores carteiras enquanto der tempo). O que ficou pendente só continua quando não há token
        novo esperando, e para assim que um novo aparece. Uma tarefa por vez. Só com a chave da Alchemy e a opção ligada."""
        from . import sybil
        st, bm = self.sybil_state(), self.bm
        key = self.system_keys.get("alchemy_api_key")
        if not key or not boostmig.SYBIL_ON:
            return
        # 0.32.551 (pedido do dono, 29/11: "se for descartado o token do BOOST, parar a consulta"): token que ficou fora para todo
        # mundo não gasta mais a Alchemy — a análise em andamento para na hora e o token sai da fila
        def descartado(x):
            us = x.get("users") or {}
            ests = [u.get("estado") for u in us.values()] + [u["real"].get("estado") for u in us.values() if isinstance(u.get("real"), dict)]
            ests = [e for e in ests if e]
            return bool(ests) and all(e == "fora" for e in ests)
        cur = bm.items.get(st["rodando"]) if st.get("rodando") else None
        if cur is not None and st.get("task") is not None and descartado(cur):
            st["task"].cancel()
            st["rodando"] = None
            self.__dict__.setdefault("_sy_states", {}).pop(cur["mint"], None)
            if not cur.get("sybil"):
                cur["sybil"] = {"t": round(time.time()), "nivel": "sem dados", "parado": True, "cedo": bool(cur.get("sybil_cedo")),
                                "motivo": "a análise parou: o token foi descartado do BOOST"}
            bm.dirty.add(cur["mint"])
        if st["rodando"] and st.get("fase") == "b" and st.get("task") is not None and any(
                x.get("sybil_want") and not x.get("sybil") for x in bm.items.values()):
            st["task"].cancel()                                # 0.32.445: token para comprar chegou → para a pendência na hora
            st["rodando"] = None                               # (a carteira que estava no meio continua na lista de pendentes)
        if st["rodando"]:
            return
        states = self.__dict__.setdefault("_sy_states", {})
        for m in [m for m in states if m not in bm.items or now - bm.items[m]["t0"] > boostmig.TRACK_S]:
            states.pop(m, None)                                # pendências de token com mais de 30 min ficam como estão
        st["feitos"] = [t for t in st["feitos"] if now - t < 3600]

        def novos(t):
            # 0.32.434 (pedido do dono, para economizar a Alchemy): só o token que passou em todos os filtros e está para ser
            # comprado (sybil_want, marcado em _bm_user) — DEV scam, descartado ou parado nos filtros não gasta nenhuma consulta
            return [x for x in bm.items.values() if x.get("sybil_want") and not x.get("sybil") and x.get("sybil_tries", 0) < 3 and not descartado(x)
                    and t - x["t0"] <= boostmig.JANELA_S and x.get("sybil_retry_t", 0) <= t
                    and t < float(x.get("sybil_dl") or float("inf"))]          # 0.32.486: passou do prazo, não consulta mais
        cand = novos(now) if len(st["feitos"]) < int(boostmig.SYBIL_MAX_H) else []
        if cand:
            b = max(cand, key=lambda x: x["t0"])               # o mais novo primeiro (é o que ainda dá para comprar)
            b["sybil_tries"] = b.get("sybil_tries", 0) + 1
            st["rodando"], st["inicio"], st["fase"] = b["mint"], now, "a"
            st["feitos"].append(now)

            async def run_a():
                ORIGIN.set("BOOST (carteiras, Alchemy)")
                rpc = self.alchemy_rpc()
                n0 = rpc.n
                try:
                    svc = bm.svc
                    pda = svc.curve_pda(b["mint"]) if (svc is not None and not b.get("creator")) else None
                    # 0.32.486: o prazo é o do token (sybil_dl); o que não fechou até lá fica de fora — a consulta termina ali
                    dl = float(b.get("sybil_dl") or 0)
                    mono = time.monotonic() + (dl - time.time()) if dl else None
                    job = sybil.stage_a(rpc, b["mint"], b.get("creator"), int(boostmig.SYBIL_TOP), curve_pda=pda, deadline=mono)
                    # os primeiros pedidos não têm prazo próprio: a análise inteira para no prazo do token (+1 s de folga)
                    stt = await (asyncio.wait_for(job, max(1.0, dl - time.time() + 1.0)) if dl else job)
                    res = sybil.result(stt, boostmig.SYBIL_ALERT_PCT, boostmig.SYBIL_BUNDLE_PCT, rpc.n)
                    res["primeiro_s"] = round(time.time() - b["t0"], 1)
                    if not stt["pend"]:
                        res["completo_s"] = res["primeiro_s"]
                    res["cedo"] = bool(b.get("sybil_cedo"))
                    b["sybil"] = boostmig.finite(res)
                    # 0.32.486 (pedido do dono): com prazo (todo token novo), passou dele a consulta termina — nada fica pendente
                    if stt["pend"] and not dl:
                        states[b["mint"]] = stt
                    st["ultimo"] = {"mint": b["mint"], "symbol": b.get("symbol"), "nivel": res["nivel"], "t": time.time(), "chamadas": res.get("chamadas")}
                    self._sybil_alert(b)
                except asyncio.TimeoutError:
                    b["sybil"] = {"t": round(time.time()), "nivel": "sem dados", "erro": True, "cedo": bool(b.get("sybil_cedo")),
                                  "motivo": "a análise não fechou no prazo (a Alchemy demorou nos primeiros pedidos)"}
                except Exception as e:
                    st["erros"] += 1
                    st["ultimo_erro"] = f"{type(e).__name__}: {str(e)[:160]}".replace(key, "***")
                    b["sybil_retry_t"] = time.time() + 5
                    if b.get("sybil_tries", 0) >= 3:
                        b["sybil"] = {"t": round(time.time()), "nivel": "sem dados", "motivo": ("falhou: " + str(e)[:120]).replace(key, "***"), "erro": True}
                finally:
                    st["chamadas"] += rpc.n - n0
                    if st.get("task") is asyncio.current_task():
                        st["rodando"] = None
                    bm.dirty.add(b["mint"])
                    self.bm_wake()                     # 0.32.445: decide a compra já, sem esperar a volta de 3 s
            st["task"] = asyncio.create_task(run_a())
            return
        pend = [m for m, x in states.items() if x["pend"] and m in bm.items and not descartado(bm.items[m])]
        if not pend:
            return
        m = max(pend, key=lambda k: bm.items[k]["t0"])         # entre as pendências, também a mais nova primeiro
        b, stt = bm.items[m], states[m]
        st["rodando"], st["fase"] = m, "b"

        async def run_b():
            ORIGIN.set("BOOST (carteiras, Alchemy)")
            rpc = self.alchemy_rpc()
            n0 = rpc.n
            try:
                antes = (b.get("sybil") or {}).get("nivel")
                await sybil.stage_b(rpc, stt, should_stop=lambda: bool(novos(time.time())))
                res = sybil.result(stt, boostmig.SYBIL_ALERT_PCT, boostmig.SYBIL_BUNDLE_PCT, rpc.n)
                res["primeiro_s"] = (b.get("sybil") or {}).get("primeiro_s")
                if not stt["pend"]:
                    res["completo_s"] = round(time.time() - b["t0"], 1)
                    states.pop(m, None)
                b["sybil"] = boostmig.finite(res)
                ordem = {"baixo": 0, "sem dados": 0, "médio": 1, "alto": 2}
                if ordem.get(res["nivel"], 0) > ordem.get(antes, 0):
                    self._sybil_alert(b)                       # piorou com as carteiras que faltavam: avisa de novo
            except Exception as e:
                st["ultimo_erro"] = f"{type(e).__name__}: {str(e)[:160]}".replace(key, "***")
            finally:
                st["chamadas"] += rpc.n - n0
                if st.get("task") is asyncio.current_task():
                    st["rodando"] = None
                bm.dirty.add(m)
        st["task"] = asyncio.create_task(run_b())

    def _sybil_alert(self, b: dict) -> None:
        """Avisa (sino, Feed e Telegram) cada admin com o BOOST ligado e o aviso ligado, quando o nível é alto ou médio."""
        s = b.get("sybil") or {}
        if s.get("nivel") not in ("alto", "médio"):
            return
        sym = b.get("symbol") or b["mint"][:6]
        msg = (f"BOOST alerta de carteiras ({s['nivel']}): {sym} — {s.get('motivo')} · bundle {str(round(s.get('bundle_pct') or 0, 1)).replace('.', ',')}% "
               f"em {s.get('bundle_n', 0)} carteiras · ligadas ao DEV {s.get('cluster_n', 0)}")
        for pf in list(self.engines.values()):
            if getattr(pf, "role", "user") == "admin" and getattr(pf.cfg, "pump_bm_on", False) and getattr(pf.cfg, "pump_bm_sybil_alert", True):
                try:
                    pf._emit(msg)
                except Exception:
                    pass

    def alchemy_rpc(self):
        """0.32.384: um cliente da Alchemy por chave, com ritmo e nova tentativa em 429 (a análise e a reserva dividem o limite)."""
        from . import sybil
        key = self.system_keys.get("alchemy_api_key") or ""
        cur = self.__dict__.get("_alch")
        if not cur or cur[0] != key:
            cur = (key, sybil.Rpc(self.http, sybil.alchemy_url(key)))
            self.__dict__["_alch"] = cur
        return cur[1]

    async def _bm_rpc_alchemy(self, keys: list, enc: str):
        """0.32.384: reserva da leitura do DEV e da trava do BOOST quando o RPC do sistema não responde."""
        if not keys or not self.system_keys.get("alchemy_api_key"):
            return None
        try:
            r = await self.alchemy_rpc().call("getMultipleAccounts", [keys[:100], {"encoding": enc, "commitment": "confirmed"}])
            return (r or {}).get("value")
        except Exception:
            return None

    def bm_sybil(self, mint: str) -> dict | None:
        b = self.bm.items.get(mint)
        if not b:
            return None
        return {"mint": mint, "symbol": b.get("symbol"), "creator": b.get("creator") or (b.get("sybil") or {}).get("creator"), "t0": b["t0"], "sybil": b.get("sybil")}

    async def _bm_rpc_multi(self, keys: list, enc: str):
        """0.32.376: getMultipleAccounts no RPC do sistema (Administração → Chaves do sistema), se houver."""
        u = self.system_keys.get("rpc_url") or getattr(self.cfg, "solana_rpc_public", "") or ""
        if not u or not keys:
            return None
        try:
            r = await self.http.post(u, timeout=8, json={"jsonrpc": "2.0", "id": "bm", "method": "getMultipleAccounts",
                                                       "params": [keys, {"encoding": enc, "commitment": "confirmed"}]})
            js = r.json() or {}
            v = (js.get("result") or {}).get("value")
            st = self.market.rpc_status                 # 0.32.595: o Status do sistema mostra se as leituras do RPC estão saindo
            if v is not None:
                st["rpc_ok_t"], st["rpc_err"] = time.time(), None
                self.market.rpc_ok_at = time.time()
            else:
                st["rpc_err"], st["rpc_err_t"] = (f"HTTP {r.status_code}" + (" (limite de pedidos)" if r.status_code == 429 else "")
                                                  + (" · " + str(js.get("error"))[:100] if js.get("error") else "")), time.time()
            return v
        except Exception as e:
            self.market.rpc_status.update(rpc_err=f"{type(e).__name__}: {str(e)[:100]}", rpc_err_t=time.time())
            return None

    def bm_dev(self, creator: str) -> dict:
        """0.32.377: página de detalhes de um DEV — situação (VIP/scam), resultado por token, motivo do scam e os tokens dele nas
        últimas 24 h (com topo, dump, trava e a sua decisão)."""
        bm, now = self.bm, time.time()
        st = bm.dev_stats(creator) or {}
        sc = bm.scam_devs.get(creator) or {}
        book = (bm.dev_book.get(creator) or {}).get("mints") or {}
        toks = []
        for m, b in sorted(bm.items.items(), key=lambda x: -x[1]["t0"]):
            if b.get("creator") != creator:
                continue
            k = b.get("track") or {}
            toks.append({"mint": m, "symbol": b.get("symbol"), "name": b.get("name"), "t0": b["t0"], "progress": round(bm.progress(b, now), 1),
                         "status": b.get("status"), "safety_ok": b.get("safety_ok"), "safety_why": b.get("safety_why"),
                         "top_pct": k.get("top_pct"), "top_s": k.get("top_s"), "dump_pct": k.get("dump_pct"), "dump_s": k.get("dump_s"),
                         "buys_m5": b.get("buys_m5"), "sells_m5": b.get("sells_m5"), "mcap_sol": b.get("mcap_sol"),
                         "scam_por": ((sc.get("mints") or {}).get(m) or {}).get("why"), "resultado": book.get(m) or b.get("result"),
                         "entraram": sum(1 for u in (b.get("users") or {}).values() if u.get("estado") == "entrou")})
        return {"creator": creator, "vip": bool(st.get("vip")), "scam": bool(sc), "stats": st or None,
                "scam_info": {"why": sc.get("why"), "t": sc.get("t"), "expira_t": (sc.get("t") or 0) + boostmig.SCAM_KEEP_S,
                              "tokens": [{"mint": m, **x} for m, x in (sc.get("mints") or {}).items()]} if sc else None,
                "resultados": sorted([{"mint": m, **x} for m, x in book.items()], key=lambda x: -float(x.get("t") or 0)),
                "tokens_24h": toks, "guarda_vip_dias": round(boostmig.VIP_KEEP_S / 86400), "guarda_scam_dias": round(boostmig.SCAM_KEEP_S / 86400)}

    def q_cfg(self) -> dict:
        """0.32.379: chaves das consultas do servidor. {opção: (ligada, user_id de quem mudou, quando)}; ninguém mudou = ligada."""
        out = {}
        for key in consultas.KEYS:
            best = None
            for e in list(getattr(self, "engines", {}).values()):
                if getattr(e, "role", "user") != "admin":
                    continue
                when = (getattr(e, "_ov_user", None) or {}).get(key)
                if when and (best is None or str(when) > best[0]):
                    best = (str(when), bool(getattr(e.cfg, key, True)), getattr(e, "user_id", "") or "")
            out[key] = (best[1], best[2], best[0]) if best else (True, "", "")
        return out

    async def q_state(self) -> list[dict]:
        """0.32.379: o que a tela mostra: cada laço, se está ligado, quem mudou por último e o que para."""
        cfg, nomes = self.q_cfg(), {}
        for uid in {v[1] for v in cfg.values() if v[1]}:
            try:
                nomes[uid] = await self._nome(uid)
            except Exception:
                nomes[uid] = ""
        return [{"key": k, "nome": n, "para": para, "on": cfg[k][0], "de": nomes.get(cfg[k][1], ""), "quando": cfg[k][2]}
                for k, n, para in consultas.LOOPS]

    def bm_cfg(self) -> dict:
        """0.32.375: regras compartilhadas do BOOST (DEV scam/VIP). Para cada opção, o valor do admin que a mudou por último na
        tela (`_ov_user`); se ninguém mudou, o padrão. Mesmo jeito dos filtros do Jev Trade."""
        out = {}
        for key in boostmig.CFG_KEYS:
            best = None
            for e in getattr(self, "engines", {}).values():
                if getattr(e, "role", "user") != "admin":
                    continue
                when = (getattr(e, "_ov_user", None) or {}).get(key)
                if when and (best is None or str(when) > best[0]):
                    best = (str(when), getattr(e.cfg, key, None))
            if best and best[1] is not None:
                out[key] = best[1]
        return out

    def bm_pos_view(self, m: str) -> dict | None:
        """0.32.427 (pedido do dono): o que o card da posição mostra de um token do BOOST — progresso, compras × vendas,
        compras crescendo, tendência e queda do topo."""
        b = self.bm.items.get(m)
        if not b:
            return None
        now = time.time()
        return {"progress": round(self.bm.progress(b, now), 1), "faltam_s": max(0, round(b["t0"] + boostmig.JANELA_S - now)),
                "buys_m5": b.get("buys_m5"), "sells_m5": b.get("sells_m5"), "growth_pct": boostmig.BoostMig.buy_growth(b, now),
                "vol_pool_usd": self.bm.pool_vol_usd(b, now),   # 0.32.551: US$ que passaram pelo pool nos últimos 5 min (blockchain)
                "trend_pct": b.get("trend_pct"), "drawdown_pct": b.get("drawdown_pct"), "mcap_sol": b.get("mcap_sol"),
                "top10_pct": b.get("top10_pct"), "track": b.get("track")}

    def bm_state(self, pf: PumpFun, uid: str) -> dict:
        bm, now = self.bm, time.time()
        itens = []
        mine_t = [t for t in pf.trades(3000) if t.get("origem") == "boostmig"]
        mine_p = [p for p in pf.positions() if p.get("origem") == "boostmig"]
        # 0.32.403 (dono, 21/11 06:31: o filtro "Você entrou" ficou vazio depois do reinício): quem entrou vem dos trades e das
        # posições salvos no banco, separado por carteira — não só da memória da decisão, que zera quando o servidor reinicia
        in_sim = {t.get("mint") for t in mine_t if not t.get("real")} | {p["mint"] for p in mine_p if not p.get("real")}
        in_real = {t.get("mint") for t in mine_t if t.get("real")} | {p["mint"] for p in mine_p if p.get("real")}
        c_ = pf.cfg
        usa_real = bool(getattr(c_, "pump_real_enabled", False) or getattr(c_, "pump_bm_real", False)
                        or getattr(c_, "pump_bm_real_curfew_off", False))       # quem não usa a REAL não vê o aviso
        real_off = ("" if not usa_real or (getattr(c_, "pump_bm_real", False) and getattr(c_, "pump_real_enabled", False)) else
                    "BOOST real desligado pelo horário das 20:55 — só a FICTÍCIA compra (religue em BOOST → Regras → Ligar)"
                    if getattr(c_, "pump_bm_real_curfew_off", False) and not getattr(c_, "pump_bm_real", False) else
                    "BOOST real desligado — só a FICTÍCIA compra (BOOST → Regras → Ligar)" if not getattr(c_, "pump_bm_real", False) else
                    "Execução real desligada — só a FICTÍCIA compra")
        for m, b in sorted(bm.items.items(), key=lambda x: -x[1]["t0"])[:400]:
            v = bm.view(b)
            v["entrou_sim"], v["entrou_real"] = m in in_sim, m in in_real
            for side, real_ in (("sim", False), ("real", True)):      # 0.32.423: tempo no positivo × negativo de quem entrou
                pp = next((p for p in mine_p if p["mint"] == m and bool(p.get("real")) == real_), None)
                tt = next((t for t in mine_t if t.get("mint") == m and bool(t.get("real")) == real_), None)
                # 0.32.424: só a conta de segundo em segundo (a série do BOOST, a cada ~20 s, errava: GORDITO +14% aparecia 0 s positivo)
                sg = (PumpFun.sign_out(pp) if pp else None) or ((tt or {}).get("sinal"))
                if sg:
                    v["sinal_" + side] = sg
            v["progress"] = round(bm.progress(b, now), 1)
            u = (b.get("users") or {}).get(uid) or {}
            v["sua"] = {"estado": u.get("estado"), "motivo": u.get("motivo")}
            if u.get("real"):                              # 0.32.394: REAL com regras próprias
                v["sua_real"] = {"estado": u["real"].get("estado"), "motivo": u["real"].get("motivo")}
            note = (getattr(pf, "bm_real_note", None) or {}).get(m)
            if note and (not v.get("sua_real") or v["sua_real"].get("estado") == "entrou"):
                v["sua_real"] = {"estado": note["estado"], "motivo": note["motivo"]}   # 0.32.398: o que a compra REAL fez de verdade
            if hasattr(pf, "bm_arm_status"):                # 0.32.527: coluna "Compra armada"
                try:
                    v["armada"] = pf.bm_arm_status(m)
                except Exception:
                    v["armada"] = None
            v["vip"] = bool((bm.dev_stats(b.get("creator")) or {}).get("vip"))
            v["scam"] = bool(b.get("creator") in bm.scam_devs)
            if v["sua"].get("estado") is None and m in in_sim:
                v["sua"] = {"estado": "entrou", "motivo": "entrou (do histórico salvo)"}
            if m in in_real and not (v.get("sua_real") or {}).get("estado"):
                v["sua_real"] = {"estado": "entrou", "motivo": "REAL entrou (do histórico salvo)"}
            sn = str((getattr(pf, "bm_sim_note", None) or {}).get(m) or "")
            if sn.startswith("não entrou") and (v.get("sua") or {}).get("estado") == "entrou" and m not in in_sim:
                v["sua"] = {**v["sua"], "estado": "fora", "motivo": sn}     # 0.32.571: a REAL não comprou → a fictícia também não
            if not (v.get("sua_real") or {}).get("estado") and v["sua"].get("estado") and real_off:
                # 0.32.566 (dono, 29/11 22:00: PINKJAK e DOUBT "ENTROU" no cartão, mas a REAL não comprou): o cartão dizia só o que a
                # FICTÍCIA fez; com o BOOST real desligado agora diz que a REAL ficou de fora e por quê
                v["sua_real"] = {"estado": "fora", "motivo": real_off}
            itens.append(v)
        fech = [t for t in mine_t if not t.get("real")]
        ganhos = [t for t in fech if (t.get("pnl_sol") or 0) > 0]
        fech_r = [t for t in mine_t if t.get("real")]
        # 0.32.377 (pedido do dono): colunas separadas e detalhes por DEV
        n24 = {}
        for b in bm.items.values():
            if b.get("creator"):
                n24[b["creator"]] = n24.get(b["creator"], 0) + 1
        scam = []
        for c, d in bm.scam_devs.items():
            ms = [{"mint": m, **x} for m, x in (d.get("mints") or {}).items()]
            ts = [float(x.get("t") or 0) for x in ms if x.get("t")]
            scam.append({"creator": c, "why": d.get("why"), "symbol": d.get("symbol"), "t": d.get("t"), "n": len(ms), "tokens": ms,
                         "first_t": min(ts) if ts else d.get("t"), "expira_t": (d.get("t") or 0) + boostmig.SCAM_KEEP_S,
                         "n24": n24.get(c, 0), "vip_antes": bool((bm.dev_book.get(c) or {}).get("mints"))})
        vip = []
        for c in bm.dev_book:
            st = bm.dev_stats(c) or {}
            ms = [{"mint": m, **x} for m, x in (bm.dev_book[c].get("mints") or {}).items()]
            pcts = [float(x["pnl_pct"]) for x in ms if x.get("pnl_pct") is not None]
            ult = max(ms, key=lambda x: float(x.get("t") or 0)) if ms else {}
            vip.append({"creator": c, **st, "tokens": ms, "best_pct": max(pcts) if pcts else None, "worst_pct": min(pcts) if pcts else None,
                        "acerto": round(st.get("wins", 0) / st["n"] * 100) if st.get("n") else None, "real_n": sum(1 for x in ms if x.get("real")),
                        "ultimo": {"symbol": ult.get("symbol"), "pnl_sol": ult.get("pnl_sol"), "pnl_pct": ult.get("pnl_pct"), "t": ult.get("t")},
                        "n24": n24.get(c, 0), "scam": c in bm.scam_devs})
        scam.sort(key=lambda x: -(x.get("t") or 0))
        vip.sort(key=lambda x: (not x.get("vip"), -(x.get("pnl_sol") or 0)))
        ult = bm.st.get("ultima")
        sy = self.sybil_state()
        sybil_st = {"chave": bool(self.system_keys.get("alchemy_api_key")), "ligado": bool(boostmig.SYBIL_ON), "hora": len([t for t in sy["feitos"] if now - t < 3600]),
                    "max_h": int(boostmig.SYBIL_MAX_H), "chamadas": sy["chamadas"], "erros": sy["erros"], "ultimo_erro": sy["ultimo_erro"],
                    "ultimo": sy["ultimo"], "rodando": sy["rodando"], "top": int(boostmig.SYBIL_TOP),
                    "pendentes": sum(len(x["pend"]) for x in (self.__dict__.get("_sy_states") or {}).values()),
                    "ritmo_s": round(self.alchemy_rpc().gap, 2) if self.system_keys.get("alchemy_api_key") else None}
        return {"itens": itens, "janela_s": boostmig.JANELA_S, "scam": scam, "vip": vip, "monitor": dict(bm.st), "sybil": sybil_st,
                "regras_dev": boostmig.apply_cfg({}),
                "rodizio": pf.bm_step_view() if hasattr(pf, "bm_step_view") else {},             # 0.32.471
                "ws": bool((self.market.status or {}).get("ws")), "ultima_migracao_s": round(now - ult) if ult else None,
                "pp_novo_s": round(now - (self.market.status or {}).get("pp_new_t")) if (self.market.status or {}).get("pp_new_t") else None,
                "pp_silencios": (self.market.status or {}).get("pp_silencios") or 0, "pp_erro": (self.market.status or {}).get("error"),
                "mig_ws": (self.market.status or {}).get("mig_ws") if (self.market.status or {}).get("mig_ws_on") else None, "mig_ws_n": (self.market.status or {}).get("mig_ws_n") or 0,
                "mig_ws_s": round(now - (self.market.status or {}).get("mig_ws_t")) if (self.market.status or {}).get("mig_ws_t") else None,
                "mig_ws_err": (self.market.status or {}).get("mig_ws_err"),
                "mig_reserva": bool((self.market.status or {}).get("mig_reserva")), "mig_reserva_n": (self.market.status or {}).get("mig_reserva_n") or 0,
                "novos": {**bm.novo_cfg, "candidatos": len(bm.cands)}, "consultas": dict(bm.q),                       # 0.32.432
                "fluxo": dict(bm.flow.st),                                                                             # 0.32.458
                "resumo": {"migracoes_24h": len([b for b in bm.items.values() if b.get("kind") != "novo"]),
                           "novos_24h": len([b for b in bm.items.values() if b.get("kind") == "novo"]), "entrou": len(in_sim & set(bm.items)),
                           "abertas": len([p for p in mine_p if not p.get("real")]), "abertas_real": len([p for p in mine_p if p.get("real")]),
                           "fechadas": len(fech), "ganhou": len(ganhos), "pnl_sol": round(sum(t.get("pnl_sol") or 0 for t in fech), 6),
                           # 0.32.396 (pedido do dono): a REAL com números próprios (entradas, fechadas, ganhos, resultado)
                           "entrou_real": len(({t.get("mint") for t in mine_t if t.get("real")} | {p["mint"] for p in mine_p if p.get("real")}) & set(bm.items)),
                           "fechadas_real": len(fech_r), "ganhou_real": len([t for t in fech_r if (t.get("pnl_sol") or 0) > 0]),
                           "pnl_sol_real": round(sum(t.get("pnl_sol") or 0 for t in fech_r), 6),
                           "scam_devs": len(bm.scam_devs), "vip_devs": sum(1 for x in vip if x.get("vip"))},
                "trades": [self._bm_twin_fill({**{k: t.get(k) for k in ("id", "mint", "symbol", "sol_in", "pnl_sol", "pnl_pct", "reason", "closed_at", "hold_s", "real",
                                                            # 0.32.460: o que a janela do trade (Histórico) precisa para abrir também no BOOST
                                                            "opened_at", "sol_out", "price_in", "price_out", "best_pct", "worst_pct", "gross_sol",
                                                            "fees_sol", "fee_parts", "entrou_porque", "lag_s", "sells", "venue", "wallet", "api", "origem", "auto", "bm_pct", "bm_passo",
                                                            "lat", "buy_tries")},   # 0.32.538: etapas e tempos da compra REAL (janela FICTÍCIA × REAL)
                            "sinal": t.get("sinal"), "aba": pf.aba_of(t)}, t, mine_t)
                           for t in ([x for x in mine_t if not x.get("real")][:150] + [x for x in mine_t if x.get("real")][:150])]}

    @staticmethod
    def _bm_twin_fill(row: dict, t: dict, trades: list) -> dict:
        """0.32.463 (dono, 25/11): até esta versão a REAL do BOOST não guardava o melhor/pior momento nem o tempo no positivo ×
        negativo (a posição seguia a fictícia e não era gravada a cada leitura). Para os trades antigos, usa a medição da
        FICTÍCIA par (sim_id, ou o mesmo token fechado até 2 min de diferença) e marca `medido_por` = "fictícia"."""
        if not t.get("real") or (row.get("best_pct") is not None and row.get("sinal")):
            return row
        sid, ct = t.get("sim_id"), str(t.get("closed_at") or "")
        def near(x):
            try:
                return abs(datetime.fromisoformat(str(x.get("closed_at")).replace("Z", "+00:00")).timestamp()
                           - datetime.fromisoformat(ct.replace("Z", "+00:00")).timestamp()) <= 120
            except Exception:
                return False
        tw = next((x for x in trades if not x.get("real") and sid and x.get("id") == sid), None) or \
            next((x for x in trades if not x.get("real") and x.get("mint") == t.get("mint") and ct and near(x)), None)
        if not tw:
            return row
        used = False
        if row.get("best_pct") is None and tw.get("best_pct") is not None:
            row["best_pct"], row["worst_pct"], used = tw.get("best_pct"), tw.get("worst_pct"), True
        if not row.get("sinal") and tw.get("sinal"):
            row["sinal"], used = tw.get("sinal"), True
        if used:
            row["medido_por"] = "fictícia"
        return row















    # ------------------------------------------------------------------ relatório dos traders de cada aba (0.32.140)
    def tr_names(self) -> dict:
        return self.market.__dict__.get("trader_names") or {}

    def tr_tabela(self, pf: PumpFun, aba: str, real: bool) -> dict:
        from . import traderreport
        return traderreport.tabela(pf.trades(100000), aba, pf.aba_of, real, self.tr_names())







    async def th_saved(self, pf: PumpFun, real: bool) -> list[dict]:
        try:
            rows = await self.db.select("trader_history", {"user_id": pf.user_id, "real": real}, limit=2000)
        except Exception:
            return []
        return [dict(r.get("data") or {}, wallet=r.get("wallet"), guardado_em=r.get("em")) for r in rows]




    async def week_saved(self, pf: PumpFun, real: bool, limit: int = 60) -> list[dict]:
        try:
            rows = await self.db.select("week_results", {"user_id": pf.user_id, "real": real}, order="inicio.desc", limit=limit)
        except Exception:
            return []
        return [r.get("data") or {} for r in rows]







    # 0.32.116 (caso Bloom, 26/10: 48 carteiras drenadas em 94 s): avisa se sair SOL ou token da carteira real numa transação que não é
    # swap. O robô só compra e vende por pump.fun, PumpSwap e Jupiter, então transferência simples nunca é dele. Não bloqueia nada.
    WG_MIN_SOL = 0.002

    @classmethod
    def wallet_leak(cls, tx: dict, addr: str) -> dict | None:
        from .pumpfun import PUMP_PROGRAMS
        from .txguard import JUPITER, PUMPPORTAL_ROUTER
        meta = (tx or {}).get("meta") or {}
        if meta.get("err"):
            return None
        logs = " ".join(meta.get("logMessages") or [])
        if any(p in logs for p in (*PUMP_PROGRAMS, JUPITER, PUMPPORTAL_ROUTER)):
            return None
        keys = [k.get("pubkey") if isinstance(k, dict) else k for k in ((tx.get("transaction") or {}).get("message") or {}).get("accountKeys") or []]
        out_sol = 0.0
        if addr in keys:
            i = keys.index(addr)
            out_sol = (meta["preBalances"][i] - meta["postBalances"][i]) / 1e9
        tk = lambda L: {b.get("mint"): float((b.get("uiTokenAmount") or {}).get("uiAmount") or 0) for b in L or [] if b.get("owner") == addr}
        pre, post = tk(meta.get("preTokenBalances")), tk(meta.get("postTokenBalances"))
        tokens = sum(1 for m, v in pre.items() if v > post.get(m, 0.0))
        return {"sol": round(out_sol, 6), "tokens": tokens} if out_sol >= cls.WG_MIN_SOL or tokens else None

    async def wallet_guard_once(self, e, now: float | None = None) -> int:
        w = getattr(e, "sol_wallet", None)
        if not (w and getattr(w, "keypair", None) and getattr(w, "address", None)):
            return 0
        url = await w.safe_rpc_url()
        pub = getattr(getattr(self, "cfg", None), "solana_rpc_public", "") or "https://api.mainnet-beta.solana.com"

        async def rpc(m, p):
            """0.32.389: o RPC da carteira passou a responder sem JSON (log de 20/11, a cada minuto). Agora explica o que veio
            (código HTTP e site, nunca a chave) e tenta uma vez no RPC público."""
            body = {"jsonrpc": "2.0", "id": 1, "method": m, "params": p}
            r = await self.http.post(url, timeout=10, json=body)
            try:
                return r.json()
            except ValueError:
                from urllib.parse import urlparse
                e._wg_err = f"RPC da carteira ({urlparse(url).hostname}) respondeu HTTP {r.status_code} sem JSON"
                if url == pub:
                    raise RuntimeError(e._wg_err)
            r = await self.http.post(pub, timeout=10, json=body)
            return r.json()
        j = await rpc("getSignaturesForAddress", [w.address, {"limit": 20}])
        sigs = [x["signature"] for x in (j.get("result") or []) if not x.get("err")]
        last, n = getattr(e, "_wg_last", None), 0
        e._wg_last = sigs[0] if sigs else last
        e._wg_at = time.time() if now is None else now
        if last is None:                               # 1ª volta só marca o ponto de partida: não alerta o passado
            return 0
        for sig in sigs:
            if sig == last:
                break
            j = await rpc("getTransaction", [sig, {"encoding": "jsonParsed", "maxSupportedTransactionVersion": 1}])
            leak = self.wallet_leak(j.get("result") or {}, w.address)
            if not leak:
                continue
            n += 1
            msg = (f"[PUMP REAL] ALERTA da carteira: saíram {leak['sol']:.4f} SOL" + (f" e {leak['tokens']} token(s)" if leak["tokens"] else "") +
                   f" numa transação que NÃO é do robô ({sig[:8]}…). Se não foi você, tire o saldo e troque de carteira agora.")
            e._emit(msg)
            e.wallet_alerts = ([{"sig": sig, "sol": leak["sol"], "tokens": leak["tokens"], "t": e._wg_at}] + list(getattr(e, "wallet_alerts", [])))[:5]
            await audit(self.db, e.user_id, "alerta da carteira real", f"{sig} · {leak['sol']} SOL · {leak['tokens']} tokens")
        return n

    async def wallet_guard_loop(self) -> None:
        await asyncio.sleep(90)
        while True:
            for e in list(self.engines.values()):
                try:
                    e._wg_err = None
                    await self.wallet_guard_once(e)
                    if e._wg_err and time.time() - getattr(e, "_wg_err_log", 0) > 1800:   # usou o público: avisa 1 vez a cada 30 min
                        e._wg_err_log = time.time()
                        log.warning("vigia da carteira: %s; usei o RPC público", e._wg_err)
                except Exception as ex:
                    txt = type(ex).__name__ + (f" ({e._wg_err})" if getattr(e, "_wg_err", None) else "")   # nunca o texto do erro (o endereço leva a chave)
                    if txt != getattr(e, "_wg_ex_txt", None) or time.time() - getattr(e, "_wg_ex_log", 0) > 1800:
                        e._wg_ex_txt, e._wg_ex_log = txt, time.time()     # 0.32.391: o mesmo erro no máximo 1x a cada 30 min
                        log.warning("vigia da carteira: %s (próximo aviso igual só daqui a 30 min)", txt)
            await asyncio.sleep(60)

















    TIPS = (("compra pequena", "pump_min_trader_sol", "Configurações → compra mínima do trader: hoje {v} SOL. Se estes traders compram pouco, baixar copia mais (e também mais compras de teste deles)."),
            ("market cap", "pump_max_mcap_sol", "Configurações → faixa de market cap (máximo hoje {v} SOL): o token estava fora da faixa."),
            ("limite de", "pump_max_open", "Configurações → posições abertas ao mesmo tempo: hoje {v}. Estava cheio quando o trader comprou."),
            ("pausado", None, "Traders pausados (por prejuízo ou pelo Ajuste automático): veja em Top traders → pausados."),
            ("aguardando", "pump_copy_delay_s", "Configurações → espera antes de copiar: hoje {v} s. A cópia só acontece se o trader continuar no token."),
            ("robô", None, "Carteira com cara de robô (muitas compras por minuto): fica fora da cópia por 1 h, de propósito."),
            ("risco", None, "Checagem de risco do token (Solana Tracker) barrou: é proteção."),
            ("subiu", "pump_chase_block", "Configurações → não copiar se o preço já subiu X% desde o trader: hoje {v}%."))





    # ------------------------------------------------------------------ Raio-X do token (0.31.86)
    XRAY_TTL = 6 * 3600            # refaz no máximo a cada 6 h por token
    XRAY_AUTO_DAY = 10             # automáticos por dia (1 crédito da Solana Tracker cada)

    def _xray_key(self, pf: PumpFun | None = None) -> str:
        if pf is not None and pf.lb_key_own():
            return pf.lb_key()
        return self.st_pick()

    async def xray(self, pf: PumpFun | None, mint: str, force: bool = False) -> dict:
        from .raiox import PAGE, TRADES_URL, analyze, parse
        cache = self.__dict__.setdefault("_xray", {})
        hit = cache.get(mint)
        if hit and not force and time.time() - (hit.get("feito") or 0) < self.XRAY_TTL:
            return hit
        key = self._xray_key(pf)
        if not key:
            return {"error": "precisa da chave da Solana Tracker (pessoal ou do sistema)"}
        try:
            r = await self.http.get(TRADES_URL + mint, params={"limit": PAGE, "sortDirection": "ASC"},
                                    headers={"x-api-key": key, "Accept": "application/json"}, timeout=20)
            if r.status_code != 200:
                return {"error": f"Solana Tracker respondeu HTTP {r.status_code}"}
            rep = analyze(parse(r.json()))
        except Exception as e:
            return {"error": "Raio-X falhou: " + str(e)[:120]}
        tk = self.market.tokens.get(mint) or {}
        rep.update(mint=mint, symbol=tk.get("symbol"), feito=time.time())
        cache[mint] = rep
        try:
            await self.db.insert("token_xray", {"mint": mint, "em": datetime.now(timezone.utc).isoformat(), "data": rep},
                                 upsert=True, on_conflict="mint")
        except Exception as e:
            log.warning("raio-x não gravou: %s", str(e)[:120])
        return rep



    # ------------------------------------------------------------------ revisão dos ganhos falsos (0.32.1)
    ST_PRICE_TS = "https://data.solanatracker.io/price/history/timestamp"
    FALSE_MAX_PRICED = 30            # tokens consultados na Solana Tracker por revisão (2 créditos cada)





    def _on_leader(self, leader: PumpFun, ev: str, p: dict, why: str = "") -> None:
        """0.31.61 (pedido do dono: "o que o Bruxo faz tem que acontecer no Pedro"): quando a conta seguida abre uma posição
        fictícia, cada conta que copia os trades dela abre a MESMA (mesmo token, mesmo valor, mesmas regras de saída); quando
        fecha, fecha junto. A real de quem copia segue o espelho dela (com o valor e os limites da carteira real dela)."""
        for pf2 in list(self.engines.values()):
            if pf2 is leader or getattr(pf2, "follow_user", "") != leader.user_id or pf2.user_id in self._blocked:
                continue
            nome = getattr(leader, "_nome_cache", None) or leader.user_id[:8]
            try:
                if ev == "open":
                    tk = pf2.tokens.setdefault(p["mint"], {})
                    if not tk.get("price") and p.get("price_now"):
                        tk.update(price=p["price_now"], last_t=time.time(), symbol=p.get("symbol"))
                    rules = {k: p[k] for k in PumpFun.FOLLOW_RULES if k in p}
                    r = pf2.manual_buy(p["mint"], auto=f"copiou a conta {nome}",
                                       follow={"sol": p.get("sol_in"), "rules": rules, "leader": leader.user_id, "pos": p["id"], "nome": nome})
                    if r.get("error") or (r.get("sim") and not str(r["sim"]).startswith("comprou")):
                        pf2._emit(f"[PUMP SIM] não copiou {p.get('symbol')} da conta {nome}: {r.get('error') or r.get('sim')}")
                elif ev == "close":
                    for q in pf2.positions():
                        if not q.get("real") and (q.get("follow_of") or {}).get("pos") == p["id"] and (q.get("follow_of") or {}).get("user") == leader.user_id:
                            px = (pf2.tokens.get(q["mint"]) or {}).get("price") or p.get("price_now")
                            msg = pf2._sell(q, 1.0, px, f"a conta {nome} fechou: {why}", time.time())
                            if msg:
                                pf2._emit(msg)
            except Exception as e:
                log.warning("copiar trades %s → %s: %s", leader.user_id[:8], pf2.user_id[:8], str(e)[:160])

    async def follow_set(self, pf: PumpFun, target: str) -> dict:
        target = (target or "").strip()
        if target:
            if target == pf.user_id:
                return {"error": "não dá para copiar a própria conta"}
            if target not in self.engines or target in self._blocked:
                return {"error": "usuário não encontrado ou bloqueado"}
            other = self.engines[target]
            if getattr(other, "follow_user", "") == pf.user_id:
                return {"error": "essa pessoa já copia os seus trades (cópia em círculo não é permitida)"}
            other._nome_cache = await self._nome(target)
        pf.follow_user = target
        await self.save_settings(pf)
        await audit(self.db, pf.user_id, "copiar trades de outro usuário", (await self._nome(target)) if target else "desligado")
        pf._emit(f"[PUMP SIM] copiar os trades de {(await self._nome(target)) if target else '—'}: {'LIGADO' if target else 'DESLIGADO'}")
        return {"ok": True, "follow_user": target, "nome": (await self._nome(target)) if target else ""}

    def wallet_facts(self, w: str, want: bool = True) -> dict:
        """0.32.9 (pedido do dono): idade, saldo em US$, transações e tokens criados de uma carteira (o que já foi lido).
        Tokens criados = os que a Base da pump.fun viu essa carteira criar (não é o total da vida dela)."""
        if want:
            self._facts_want = getattr(self, "_facts_want", {})
            self._facts_want[w] = time.time()
            if len(self._facts_want) > 300:
                for k in sorted(self._facts_want, key=self._facts_want.get)[:100]:
                    self._facts_want.pop(k, None)
        fa = self.market.wallet_facts.get(w) or (getattr(getattr(self, "elite", None), "ages", {}) or {}).get(w) or {}
        bal = self.market.wallet_usd.get(w) or {}
        lab = getattr(self, "lab", None)
        cs = (getattr(lab, "creators", None) or {}).get(w) or self.market.creator_stats.get(w) or {}
        return {"age_days": fa.get("age_days"), "age_more": bool(fa.get("more")), "txs": fa.get("txs"),
                "usd": bal.get("usd"), "sol": bal.get("sol"), "criados": cs.get("tokens"), "rugs": cs.get("rugs"),
                "lido": bool(fa or bal)}

    async def _reassert_overrides(self, pf: PumpFun) -> None:
        """0.32.52 (barrados do dono voltaram a entrar às 11:05 depois da 0.32.44): na troca de versão o servidor ANTIGO fica
        alguns instantes no ar e pode gravar a configuração da memória por cima do ajuste recém-aplicado. Por 20 min depois de
        aplicar, o ajuste é conferido de novo ao carregar a conta e a cada 5 min; só repõe o que estiver diferente."""
        # 0.32.56 (MAS comprado pelos barrados às 11:40 CET, depois de 20 min do ajuste): o ajuste vale até a PESSOA mudar
        # aquela opção na tela (`pump_settings` grava a chave em `_ov_user`); os mais novos ganham dos mais antigos (id).
        try:
            rows = await self.db.select("settings_overrides", {"user_id": pf.user_id}, order="id.asc")
        except Exception:
            rows = []
        mine = dict(getattr(pf, "_ov_user", None) or {})
        want: dict = {}
        for r in rows:
            if not r.get("aplicado_em"):
                continue
            at = r.get("aplicado_em")
            for k, v in dict(r.get("settings") or {}).items():
                if str(mine.get(k) or "") < str(at):              # a pessoa não mexeu nessa opção depois do ajuste
                    want[k] = v
        now = time.time()
        for t0, st in self._ov_recent.get(pf.user_id, []):
            if now - t0 < 1200:
                want.update(st)
        self._ov_recent[pf.user_id] = [x for x in self._ov_recent.get(pf.user_id, []) if now - x[0] < 1200]
        diff = {k: v for k, v in want.items() if getattr(pf.cfg, k, None) != v}
        if not diff:
            return
        applied, _err = pf.cfg.apply(diff)
        if applied:
            pf._cfg_why = "ajuste pedido no chat"
            await self.save_settings(pf)
            log.info("ajuste do dono reposto (o servidor antigo tinha gravado por cima): %s", ", ".join(applied))

    async def _ajuste_saidas(self, pf: PumpFun, saved: dict) -> None:
        """0.32.323 (pedido do dono, 11/11/2026: "se precisa alterar configuração também faz" → "Sim, aplica"): a conta que ainda
        está no padrão antigo das saídas recebe o novo, uma vez. Não mexe no que a pessoa mudou pela tela, não liga nem desliga
        carteira nenhuma, e a configuração de antes fica no Histórico de config (dá para voltar)."""
        try:
            ch = saidas_upgrade(saved, pf.cfg.user_dict(), set(getattr(pf, "_ov_user", None) or {}))
            pf._saidas_v = SAIDAS_V                # vai junto no próximo salvar da conta: o ajuste não roda de novo
            if ch:
                applied, _err = pf.cfg.apply(ch)
                pf._cfg_why = SAIDAS_WHY
                pf._emit("Configuração ajustada (padrões novos): " + ", ".join(f"{k} = {v}" for k, v in applied.items())
                         + ". A anterior está em Carteiras → Histórico de config.")
                await audit(self.db, pf.user_id, "ajuste de configuração aplicado", SAIDAS_WHY + ": " + ", ".join(applied))
                await self.save_settings(pf)
        except Exception as e:
            log.warning("ajuste das saídas não aplicou (%s…): %s", pf.user_id[:8], str(e)[:160])

    async def _apply_overrides(self, pf: PumpFun) -> None:
        """0.32.33: aplica os ajustes de `settings_overrides` ainda não aplicados (só o servidor novo lê essa tabela, então o
        servidor antigo não consegue sobrescrever como acontecia gravando direto em user_settings)."""
        try:
            rows = await self.db.select("settings_overrides", {"user_id": pf.user_id}, order="id.asc", is_null=("aplicado_em",))
        except Exception as e:
            log.warning("ajustes pendentes: não li settings_overrides: %s", str(e)[:160])
            return
        for r in rows:
            try:
                applied, _err = pf.cfg.apply(dict(r.get("settings") or {}))
                self._ov_recent.setdefault(pf.user_id, []).append((time.time(), dict(r.get("settings") or {})))
                pf._cfg_why = "ajuste pedido no chat"
                await self.save_settings(pf)
                await self.db.update("settings_overrides", {"id": r["id"]}, {"aplicado_em": datetime.now(timezone.utc).isoformat()})
                pf._emit(f"Configuração ajustada a pedido do dono: {', '.join(applied)}")
                await audit(self.db, pf.user_id, "ajuste de configuração aplicado", f"{r.get('motivo') or ''}: {', '.join(applied)}")
            except Exception as e:
                log.warning("ajustes pendentes: não apliquei %s: %s", r.get("id"), str(e)[:160])







    # 0.32.103 (pedido do dono): tudo que compra na REAL. A chave geral (pump_real_enabled) barra todos; a opção de cada aba não
    # muda, e ao religar cada aba volta como estava. (aba, opção, o que faz, só admin)
    REAL_PLACES = (("Top traders", None, "copia as compras dos traders", False),
                   ("Espelho da fictícia", "pump_real_mirror", "repete na REAL o que a fictícia comprou", False),
                   ("Botão Comprar", None, "pergunta FICTÍCIA ou REAL a cada compra", False),
                   ("Explorar", "pump_ex_real_on", "compra automática", True), ("Explorar: barrados", "pump_bar_real", "barrados que subiram", True),
                   ("Base da pump.fun", "pump_auto_real", "compra automática", True), ("Maiores traders", "pump_el_real", "compra automática", True),
                   ("Calls quentes", "pump_calls_real", "compra automática", True), ("Aba do Bruxo", "pump_bx_real", "compra automática", True),
                   ("Jev Trade", "pump_jt_real", "compra do Jev", True), ("BOOST da migração", "pump_bm_real", "compra no BOOST", True), ("Copiar igual", "pump_eq_real", "cópia das carteiras da lista", True),
                   ("Carteiras em estudo", "pump_st_real", "cópia das carteiras estudadas", True),
                   ("Estudo · deram lucro", "pump_st_lucro_real", "cópia das carteiras do estudo que deram lucro", True),
                   ("Tokens fora da pump.fun", "pump_copy_other_real", "cópia pela Jupiter", False))

    def real_places(self, pf: PumpFun) -> dict:
        adm = getattr(pf, "role", "user") == "admin"
        rows = [{"aba": a, "o_que": t, "opcao": None if k is None else bool(getattr(pf.cfg, k, False))} for a, k, t, so in self.REAL_PLACES if adm or not so]
        both = sum(1 for v in (getattr(pf, "eq_mode", None) or {}).values() if v == "both")
        for r in rows:
            if r["aba"] == "Copiar igual" and both:
                r.update(opcao=True, o_que=f"{both} carteiras copiadas na REAL")
        return {"enabled": bool(getattr(pf.cfg, "pump_real_enabled", False)), "on_at": getattr(pf, "real_on_at", None), "off_at": getattr(pf, "real_off_at", None),
                "abertas": sum(1 for p in pf.positions() if p.get("real")), "lugares": rows}

    # ------------------------------------------------------------------ 0.32.592: Observação (pedido do dono, 06/12)
    OBS_MAX = 30
    OBS_SAMPLE_S = 30            # 0.32.593: uma leitura da evolução a cada 30 s (só memória, sem consulta nova)
    OBS_HIST_MAX = 240           # ~2 h de evolução por token observado

    def obs_sample(self, pf: PumpFun, now: float | None = None) -> None:
        """0.32.593 (pedido do dono, 06/12): guarda a evolução de cada token em Observação — preço, market cap, compras × vendas,
        volume do pool, topo/dump e o DEV — com o que já está na memória (BOOST e preços). Nada de consulta nova nem banco."""
        now = now or time.time()
        H = pf.__dict__.setdefault("obs_hist", {})
        vivos = set()
        for x in list(getattr(pf, "obs", None) or []):
            m = x.get("mint")
            vivos.add(m)
            L = H.setdefault(m, [])
            if L and now - L[-1]["t"] < self.OBS_SAMPLE_S:
                continue
            tk, b = self.market.tokens.get(m) or {}, self.bm.items.get(m) or {}
            px = tk.get("bm_px") if tk.get("bm_px") and now - float(tk.get("bm_px_t") or 0) < 60 else tk.get("price")
            try:
                vol = self.bm.pool_vol_usd(b, now) if b else None
            except Exception:
                vol = None
            sy = b.get("sybil") or {}
            L.append({"t": round(now), "px": px, "mc": tk.get("mcap_sol") or b.get("mcap_sol"), "b": b.get("buys_m5"), "s": b.get("sells_m5"),
                      "v": vol, "dd": b.get("drawdown_pct"), "tr": b.get("trend_pct"), "top10": b.get("top10_pct"),
                      "dev": sy.get("real_dev_pct"), "dev_n": b.get("dev_n")})
            del L[:-self.OBS_HIST_MAX]
        for m in [m for m in H if m not in vivos]:
            H.pop(m, None)

    def obs_bm(self, pf: PumpFun, m: str, now: float) -> dict | None:
        """0.32.593: tudo o que o BOOST analisou do token (o mesmo do cartão do BOOST), para a Observação decidir entrar ou não."""
        b = self.bm.items.get(m)
        if not b:
            return None
        v = self.bm.view(b)
        v["progress"] = round(self.bm.progress(b, now), 1)
        v["faltam_s"] = max(0, round(b["t0"] + boostmig.JANELA_S - now))
        v["growth_pct"] = boostmig.BoostMig.buy_growth(b, now)
        u = (b.get("users") or {}).get(getattr(pf, "user_id", "")) or {}
        v["sua"] = {"estado": u.get("estado"), "motivo": u.get("motivo")}
        if isinstance(u.get("real"), dict):
            v["sua_real"] = {"estado": u["real"].get("estado"), "motivo": u["real"].get("motivo")}
        v["vip"] = bool((self.bm.dev_stats(b.get("creator")) or {}).get("vip"))
        v["scam"] = bool(b.get("creator") in self.bm.scam_devs)
        se = b.get("serie") or []
        step = max(1, len(se) // 60)
        v["serie"] = [[int(p[0]), p[1]] for p in se[::step]][-60:]          # preço desde a migração (s, preço)
        v["buys_hist"] = [[int(x[0]), x[1], x[2] if len(x) > 2 else None] for x in (b.get("buys_hist") or [])][-40:]
        return v

    async def obs_set(self, pf: PumpFun, mint: str, action: str, symbol: str = "") -> dict:
        """Põe ou tira um token da Observação da conta. Na lista só se compra e vende à mão (Comprar = saída automática OFF)."""
        mint = str(mint or "").strip()
        if not pf.valid_addr(mint):
            return {"error": "endereço de token inválido"}
        L = list(getattr(pf, "obs", None) or [])
        if action == "remove":
            L = [x for x in L if x.get("mint") != mint]
        elif action == "add":
            if not any(x.get("mint") == mint for x in L):
                if len(L) >= self.OBS_MAX:
                    return {"error": f"a Observação já tem {self.OBS_MAX} tokens; tire um antes"}
                tk = self.market.tokens.get(mint) or {}
                b = self.bm.items.get(mint) or {}
                L.insert(0, {"mint": mint, "symbol": str(symbol or tk.get("symbol") or b.get("symbol") or "")[:40],
                             "t": time.time(), "mc0": tk.get("mcap_sol"),
                             "px0": tk.get("bm_px") if tk.get("bm_px") and time.time() - float(tk.get("bm_px_t") or 0) < 30 else tk.get("price")})
        else:
            return {"error": "ação inválida"}
        pf.obs = L
        self.obs_sample(pf)                            # 0.32.593: 1ª leitura da evolução na hora
        await self.save_settings(pf)
        return {"ok": True, "n": len(L)}

    def obs_view(self, pf: PumpFun) -> dict:
        now, pos, itens = time.time(), pf.positions(), []
        for x in list(getattr(pf, "obs", None) or []):
            m = x["mint"]
            tk, b = self.market.tokens.get(m) or {}, self.bm.items.get(m) or {}
            px = tk.get("price")
            bpx = tk.get("bm_px") if tk.get("bm_px") and now - float(tk.get("bm_px_t") or 0) < 30 else None   # preço do pool (BOOST)
            px = bpx or px
            P = [p for p in pos if p["mint"] == m]
            pv = []
            for p in P:
                ppx = pf._bm_px(p, tk.get("price")) or px
                d = {"id": p["id"], "real": bool(p.get("real")), "manual_exit": bool(p.get("manual_exit")), "selling": bool(p.get("selling")),
                     "sol_in": p.get("sol_in"), "opened_at": p.get("opened_at")}
                if ppx:
                    d["chg_pct"] = round(pf._chg_pct(p, ppx), 2)
                pv.append(d)
            itens.append({**x, "symbol": x.get("symbol") or tk.get("symbol") or b.get("symbol") or "", "name": tk.get("name") or b.get("name"),
                          "price": px, "price_at": tk.get("last_t"), "mcap_sol": tk.get("mcap_sol") or b.get("mcap_sol"),
                          "chg_pct": round((px / x["px0"] - 1) * 100, 2) if px and x.get("px0") else None,
                          "boost": ({"progress": round(self.bm.progress(b, now), 1)} if b else None), "posicoes": pv,
                          "bm": self.obs_bm(pf, m, now), "hist": list((getattr(pf, "obs_hist", None) or {}).get(m) or [])[-120:]})
        return {"itens": itens, "janela_s": boostmig.JANELA_S, "max": self.OBS_MAX, "sol_manual": getattr(pf.cfg, "pump_manual_sol", None),
                "sol_real": getattr(pf.cfg, "pump_real_max_sol", None), "real_on": bool(getattr(pf.cfg, "pump_real_enabled", False))}

    async def save_settings(self, pf: PumpFun) -> None:
        s = pf.cfg.user_dict()
        if getattr(pf.cfg, "pump_real_enabled", False):
            s["_real_on"] = True                       # 0.31.28: o real ligado sobrevive ao reinício (ver _load)
        elif getattr(pf, "real_on_at", None) and float(getattr(pf, "real_off_at", 0) or 0) < pf.real_on_at:
            pf.real_off_at = time.time()               # 0.32.103: vale para todo jeito de desligar (você, admin, carteira removida)
        for k in ("real_on_at", "real_off_at"):
            if getattr(pf, k, None):
                s["_" + k] = getattr(pf, k)
        if getattr(pf, "follow_user", ""):
            s["_follow_user"] = pf.follow_user         # 0.31.61: de quem esta conta copia os trades
        if getattr(pf, "study_copy", None):
            s["_study_copy"] = list(pf.study_copy)     # 0.32.11: aprovadas pelo estudo automático
        for k, attr in (("_sim_only", "sim_only_list"), ("_ia_added", "ia_added"), ("_real_ok", "real_ok_list")):   # 0.32.17/0.32.38
            if getattr(pf, attr, None):
                s[k] = list(getattr(pf, attr))
        if getattr(pf, "_ov_user", None):
            s["_ov_user"] = dict(pf._ov_user)          # 0.32.56: a pessoa mudou estas opções (o ajuste do chat não volta)
        if getattr(pf, "obs", None):
            s["_obs"] = [dict(x) for x in pf.obs][:self.OBS_MAX]   # 0.32.592: tokens em Observação
        if getattr(pf, "_saidas_v", None):
            s["_saidas_v"] = pf._saidas_v              # 0.32.323: esta conta já recebeu o ajuste das saídas
        if list(getattr(pf, "copy_equal", None) or []) != list(EQ_SEED):
            s["_copy_equal"] = list(pf.copy_equal)     # 0.32.4: Copiar igual (só grava se mudou a lista de 28/10)
        if getattr(pf, "eq_mode", None):
            s["_eq_mode"] = dict(pf.eq_mode)           # 0.32.65: Copiar igual por carteira (fictícia / fictícia e REAL / parado)
        if getattr(pf, "brain_freeze", None):
            s["_brain_freeze"] = pf.brain_freeze       # 0.31.85: evolução para a qual o dono voltou
        if hasattr(pf, "bm_step_sync"):
            pf.bm_step_sync()                          # 0.32.471: qualquer mudança de opção acerta a contagem
            pf.bm_step_dirty = False
            if pf.bm_step:
                s["_bm_step"] = copy.deepcopy(pf.bm_step)
        if getattr(pf, "cmp_seen", None):
            s["_cmp_seen"] = copy.deepcopy(pf.cmp_seen)   # 0.32.481: como estava a config de cada pessoa comparada quando você olhou
        if getattr(pf, "sim_since", None):
            s["_sim_since"] = pf.sim_since             # 0.32.465
        if getattr(pf, "sim_prev", None):
            s["_sim_prev"] = dict(pf.sim_prev)
        await self.db.update("user_settings", {"user_id": pf.user_id},
                             {"settings": s, "atualizado_em": datetime.now(timezone.utc).isoformat()})
        await self.cfg_hist_note(pf)

    # ------------------------------------------------------------------ recomeçar a fictícia (0.32.465)
    async def sim_restart(self, pf: PumpFun, sol=None, undo: bool = False) -> dict:
        """0.32.465 (pedido do dono): a carteira FICTÍCIA passa a contar de agora, com o saldo escolhido, sem apagar trade nenhum.
        undo volta a contar como antes do último recomeço (saldo inicial e data). Não toca na REAL."""
        antes = float(pf.cfg.pump_sim_balance_sol)
        if undo:
            prev = getattr(pf, "sim_prev", None)
            if not prev:
                return {"error": "não há recomeço para desfazer"}
            sol, since, novo_prev = prev.get("sol"), prev.get("since"), None
        else:
            since, novo_prev = time.time(), {"sol": antes, "since": getattr(pf, "sim_since", None)}
        try:
            sol = float(sol)
        except (TypeError, ValueError):
            return {"error": "saldo inválido"}
        if not 0.01 <= sol <= 100000:
            return {"error": "o saldo precisa ficar entre 0,01 e 100000 SOL"}
        _applied, errors = pf.cfg.apply({"pump_sim_balance_sol": sol})
        if errors:
            return {"error": "saldo inválido"}
        pf.sim_since, pf.sim_prev = since, novo_prev
        pf.__dict__.setdefault("_ov_user", {})["pump_sim_balance_sol"] = datetime.now(timezone.utc).isoformat()
        pf._cfg_why = "você desfez o recomeço da fictícia" if undo else "você recomeçou a carteira fictícia"
        await self.save_settings(pf)
        await audit(self.db, pf.user_id, "carteira fictícia: desfez o recomeço" if undo else "carteira fictícia: recomeçou",
                    f"saldo inicial {antes:g} → {sol:g} SOL · histórico mantido")
        pf._emit(f"Pump.fun: carteira fictícia {'voltou a contar como antes' if undo else 'recomeçou'} com {sol:g} SOL (histórico mantido)")
        return {"ok": True, "sol": sol, "since": since}

    # ------------------------------------------------------------------ histórico de configuração (0.32.199)
    async def cfg_hist_load(self, pf: PumpFun) -> None:
        pf._cfg_last, pf._cfg_row = None, {"n": 0}
        try:
            rows = await self.db.select("config_versions", {"user_id": pf.user_id}, order="n.desc", limit=1)
            cur = cfghist.snap(pf.cfg.user_dict())
            if rows:
                pf._cfg_row = {"n": rows[0]["n"], "origem": rows[0].get("origem"), "t": 0, "base": None}
                pf._cfg_last = rows[0].get("settings") or {}
                if pf._cfg_last != cur:
                    pf._cfg_why = "mudou enquanto o histórico não estava olhando"
                    await self.cfg_hist_note(pf)
            else:
                pf._cfg_last = cur
                pf._cfg_row = {"n": 1, "origem": "início", "t": 0, "base": None}
                await self.db.insert("config_versions", {"user_id": pf.user_id, "n": 1, "origem": "início do histórico", "settings": cur, "mudou": []})
        except Exception as e:
            log.warning("histórico de configuração não carregou (%s…): %s", pf.user_id[:8], str(e)[:160])

    async def cfg_hist_note(self, pf: PumpFun) -> None:
        """Toda configuração salva passa aqui: se mudou alguma opção, guarda a versão nova. Falha não atrapalha quem salvou."""
        last = getattr(pf, "_cfg_last", None)
        if last is None:
            return
        cur = cfghist.snap(pf.cfg.user_dict())
        why = pf.__dict__.pop("_cfg_why", None) or "mudança do sistema"
        mud = cfghist.diff(last, cur)
        if not mud:
            return
        pf._cfg_last = cur
        row, now = pf._cfg_row, time.time()
        try:
            if why == cfghist.TELA and row.get("origem") == why and row.get("base") is not None and now - row.get("t", 0) < cfghist.JUNTA_S:
                row["t"] = now
                await self.db.update("config_versions", {"user_id": pf.user_id, "n": row["n"]}, {"settings": cur, "mudou": cfghist.diff(row["base"], cur)})
            else:
                n = row.get("n", 0) + 1
                pf._cfg_row = {"n": n, "origem": why, "t": now, "base": last}
                await self.db.insert("config_versions", {"user_id": pf.user_id, "n": n, "origem": why, "settings": cur, "mudou": mud})
        except Exception as e:
            log.warning("histórico de configuração não gravou (%s…): %s", pf.user_id[:8], str(e)[:160])

    async def cfg_hist_list(self, pf: PumpFun) -> dict:
        rows = await self.db.select("config_versions", {"user_id": pf.user_id}, order="n.desc", limit=200, columns="n,em,origem,mudou")
        aceitas = [{"id": o["id"], "de": o["de"], "parte": o["parte"], "em": o["em"], "keys": [k for k in (o.get("antes") or {}) if not k.startswith("_")]}
                   for o in await self.config_applied(pf.user_id)]
        for a in aceitas:
            a["n"] = len(a["keys"])
        # 0.32.200: a tela só oferece Voltar no quadro quando a opção pode voltar (REAL e Telegram nunca voltam)
        volta = set(self.share_filter(list({x.get("k") for r in rows for x in (r.get("mudou") or [])}), getattr(pf, "role", "user") == "admin"))
        rows = [{**r, "mudou": [{**x, "volta": x.get("k") in volta} for x in (r.get("mudou") or [])]} for r in rows]
        return {"versoes": rows, "atual": pf._cfg_row.get("n") if getattr(pf, "_cfg_row", None) else None, "aceitas": [a for a in aceitas if a["n"]]}

    async def _cfg_hist_target(self, pf: PumpFun, n=None, offer=None) -> tuple[dict | None, str]:
        if offer is not None:
            r = await self.db.select("config_offers", {"id": int(offer), "para_user": pf.user_id, "status": "aceita"})
            if not r:
                return None, ""
            return {k: v for k, v in (r[0].get("antes") or {}).items() if not k.startswith("_")}, f"antes de aceitar a configuração de {r[0].get('de_nome') or 'outra conta'}"
        r = await self.db.select("config_versions", {"user_id": pf.user_id, "n": int(n)})
        return (r[0].get("settings") or {}, f"versão {int(n)}") if r else (None, "")

    async def cfg_hist_diff(self, pf: PumpFun, n=None, offer=None) -> dict:
        vals, nome = await self._cfg_hist_target(pf, n, offer)
        if vals is None:
            return {"error": "versão não encontrada"}
        cur = pf.cfg.user_dict()
        ok = set(self.share_filter(list(vals), getattr(pf, "role", "user") == "admin"))
        d = [x for x in cfghist.diff({k: cur.get(k) for k in vals}, vals)]
        return {"nome": nome, "mudaria": [x for x in d if x["k"] in ok], "fora": [x for x in d if x["k"] not in ok]}

    async def real_from_sim(self, pf: PumpFun) -> dict:
        """0.32.206 (pedido do dono): copia para a REAL os valores da FICTÍCIA que existem nas duas carteiras. Fica salvo como
        versão no histórico de config (dá para voltar). Não liga nem desliga a carteira REAL."""
        c = pf.cfg.user_dict()
        vals = {r: c.get(s) for s, r in cfghist.SIM2REAL if c.get(s) is not None and c.get(s) != c.get(r)}
        if not vals:
            return {"ok": True, "mudou": 0}
        antes = {k: c.get(k) for k in vals}
        applied, errors = pf.cfg.apply(vals)
        if applied:
            ov = pf.__dict__.setdefault("_ov_user", {})
            for k in applied:
                ov[k] = datetime.now(timezone.utc).isoformat()
            pf._cfg_why = cfghist.REAL_DA_FICTICIA
            await self.save_settings(pf)
            await audit(self.db, pf.user_id, "configuração: REAL igual à FICTÍCIA",
                        " · ".join(f"{k}: {antes[k]} → {applied[k]}" for k in applied)[:500])
        row = getattr(pf, "_cfg_row", None) or {}
        return {"ok": not errors, "mudou": len(applied), "erros": errors, "versao": row.get("n")}

    async def real_from_sim_undo(self, pf: PumpFun, n: int) -> dict:
        """0.32.206: desfaz UMA aplicação da FICTÍCIA na REAL (versão n): volta os valores da REAL que ela trocou. Só as opções
        de cfghist.VOLTA_REAL e só se a versão for dessa origem. Não liga nem desliga a carteira REAL."""
        r = await self.db.select("config_versions", {"user_id": pf.user_id, "n": int(n)})
        if not r or r[0].get("origem") != cfghist.REAL_DA_FICTICIA:
            return {"error": "essa versão não é uma aplicação da FICTÍCIA na REAL"}
        vals = {x["k"]: x.get("de") for x in (r[0].get("mudou") or []) if x.get("k") in cfghist.VOLTA_REAL and x.get("de") is not None}
        cur = pf.cfg.user_dict()
        vals = {k: v for k, v in vals.items() if cur.get(k) != v}
        if not vals:
            return {"ok": True, "mudou": 0}
        applied, errors = pf.cfg.apply(vals)
        if applied:
            ov = pf.__dict__.setdefault("_ov_user", {})
            for k in applied:
                ov[k] = datetime.now(timezone.utc).isoformat()
            pf._cfg_why = f"desfez a aplicação da FICTÍCIA na REAL (versão {int(n)})"
            await self.save_settings(pf)
            await audit(self.db, pf.user_id, "configuração: desfez REAL igual à FICTÍCIA", f"versão {int(n)} · {len(applied)} opções")
        return {"ok": not errors, "mudou": len(applied), "erros": errors}

    async def cfg_hist_back(self, pf: PumpFun, n=None, offer=None, keys=None) -> dict:
        """Volta as opções para a versão escolhida. Nunca mexe na REAL (valores e chaves), no Telegram nem na chave da FICTÍCIA.
        Para desfazer um "aplicar a configuração da FICTÍCIA na REAL" existe real_from_sim_undo.
        keys (0.32.200, pedido do dono): volta só estas opções, as das abas que a pessoa marcou; sem keys, volta tudo."""
        d = await self.cfg_hist_diff(pf, n, offer)
        if d.get("error"):
            return d
        vals = {x["k"]: x["para"] for x in d["mudaria"] if keys is None or x["k"] in keys}
        if not vals:
            return {"ok": True, "nome": d["nome"], "mudou": 0}
        applied, errors = pf.cfg.apply(vals)
        ov = pf.__dict__.setdefault("_ov_user", {})      # um ajuste antigo pedido no chat não volta a mexer nestas opções
        for k in applied:
            ov[k] = datetime.now(timezone.utc).isoformat()
        pf._cfg_why = f"você voltou para: {d['nome']}" + ("" if keys is None else " · só as abas escolhidas")
        await self.save_settings(pf)
        pf.refresh_followed(force=True)
        await audit(self.db, pf.user_id, "configuração: voltou para outra versão", f"{d['nome']} · {len(applied)} opções")
        return {"ok": True, "nome": d["nome"], "mudou": len(applied), "erros": errors}

    async def set_secret(self, pf: PumpFun, name: str, value: str) -> None:
        antes = pf.keys.get(name) if hasattr(pf.keys, "get") else ""
        await self.vault.save(pf.user_id, name, value)
        if name in ("rpc_url", "solanatracker_api_key") and (antes or "") != value:
            self.key_changed(name, antes or "", value)      # 0.32.236: chave pessoal trocada também zera a contagem
        pf.keys.set(name, value)
        self._wire_wallet(pf)
        await audit(self.db, pf.user_id, "salvar chave", name)
        if name == "solanatracker_api_key" and (antes or "") != value:
            # 0.32.439 (dono, 24/11: trocou a chave e o Status seguia "créditos do mês acabaram"): o erro era da chave antiga e
            # só sumia na próxima volta do ranking. Agora a chave nova é testada na hora (uma consulta do ranking).
            pf.lb_status.update(error=None)
            pf._lb_at = 0.0
            if pf.http is not None:
                asyncio.ensure_future(pf.refresh_leaderboard(force=True))

    async def remove_secret(self, pf: PumpFun, name: str) -> None:
        await self.vault.delete(pf.user_id, name)
        pf.keys.set(name, "")
        if name == "wallet_private_key" and pf.cfg.pump_real_enabled:
            pf.cfg.pump_real_enabled = False
            await self.save_settings(pf)
        self._wire_wallet(pf)
        await audit(self.db, pf.user_id, "remover chave", name)

    async def refresh_shared_key(self) -> None:
        """Chaves do SISTEMA (configuradas pelo admin): servem para todo mundo VER a ferramenta funcionando —
        ranking de top traders (Solana Tracker), cotações (Jupiter) e a conexão com a PumpPortal. Nunca são
        usadas para executar nada em nome de ninguém."""
        try:
            keys = {}
            for r in await self.db.select("app_secrets", None):
                try:
                    keys[r["nome"]] = self.vault.box.decrypt(SYSTEM_OWNER, r["nome"], r["valor_criptografado"])
                    add_secret(keys[r["nome"]])
                except Exception:
                    log.warning("Chave do sistema %s não abriu (APP_ENCRYPTION_KEY trocada?)", r["nome"])
            old = dict(getattr(self, "system_keys", None) or {})
            self.system_keys = keys
            self.market.sys_rpc = keys.get("rpc_url") or ""      # 0.32.236: as leituras de transação usam esta chave
            if old != keys and getattr(self, "_keys_loaded", False):
                for nome in ("rpc_url", "solanatracker_api_key"):
                    if (old.get(nome) or "") != (keys.get(nome) or ""):
                        self.key_changed(nome, old.get(nome) or "", keys.get(nome) or "")
            self._keys_loaded = True
        except Exception as e:
            log.warning("Chaves do sistema: %s", str(e)[:120])
        self.shared_st_key = self.system_keys.get("solanatracker_api_key", "")
        jk = self.system_keys.get("jupiter_api_key", "")
        if jk != getattr(self, "_jup_key_in_use", ""):
            self.market.jup = JupiterQuoter(self.http, jk) if jk else self.public_quoter
            self._jup_key_in_use = jk

    def st_tags(self) -> set:
        """0.32.237: marcas (hash) das chaves da Solana Tracker em uso agora: a do sistema e as pessoais das contas carregadas."""
        from .apiusage import key_tag
        ks = {(self.system_keys or {}).get("solanatracker_api_key") or ""}
        for pf in list(self.engines.values()):
            try:
                ks.add(pf.keys.get("solanatracker_api_key") or "")
            except Exception:
                pass
        return {key_tag(k) for k in ks if k}

    def rpc_tags(self) -> set:
        """0.32.240: marcas das chaves do Helius em uso (chave do sistema, variável do Portainer e RPC pessoal das contas)."""
        from urllib.parse import parse_qs, urlparse
        from .apiusage import key_tag
        urls = {(self.system_keys or {}).get("rpc_url") or "", str(self.cfg.defaults.get("pump_rpc_http") or ""),
                str(self.cfg.defaults.get("pump_rpc_ws") or ""), getattr(self.cfg, "solana_rpc_public", "") or ""}
        for pf in list(self.engines.values()):
            try:
                urls.add(pf.keys.get("rpc_url") or "")
            except Exception:
                pass
        out = set()
        for u in urls:
            k = (parse_qs(urlparse(u).query).get("api-key") or [""])[0] if u else ""
            if k:
                out.add(key_tag(k))
        return out

    def key_changed(self, nome: str, antes: str, depois: str) -> None:
        """0.32.236 (pedido do dono: "o sistema tem que ver quando troco as chaves e zerar a contagem de uso"): chave de RPC
        ou da Solana Tracker trocada = zera a contagem daquela API e as marcas de recusa/falha do RPC (o Status recomeça)."""
        from urllib.parse import urlparse
        from .apiusage import classify
        us = self.__dict__.get("usage")
        if nome == "rpc_url":
            mk = self.market
            for a in ("rpc_429_at", "rpc_ok_at", "rpc_fail_at", "rpc_cool_until"):
                setattr(mk, a, 0.0)
            mk.rpc_429_streak, mk.rpc_fail_msg = 0, ""
            st = getattr(mk, "rpc_status", None)
            if isinstance(st, dict):
                for k in ("tx_errors", "stale", "stale_hi", "queued", "queued_hi", "parsed", "not_trade", "dropped"):
                    if k in st:
                        st[k] = 0
            if us is not None:
                for u in {antes, depois} - {""}:
                    api = classify(urlparse(u).hostname or "")
                    if api:
                        us.zerar(api)
        elif nome in ("solanatracker_api_key",) and us is not None:
            us.zerar("Solana Tracker", antes or None)
        log.info("Chave %s trocada: contagem de uso zerada", nome)
        self.__dict__.setdefault("key_resets", {})[nome] = time.time()

    async def system_keys_view(self) -> dict:
        rows = {r["nome"]: r for r in await self.db.select("app_secrets", None, columns="nome,atualizado_em")}
        return {k: {"label": v, "configured": k in rows, "updated_at": (rows.get(k) or {}).get("atualizado_em"),
                    "link": KEY_LINKS.get(k)} for k, v in SYSTEM_NAMES.items()}

    async def set_system_key(self, admin_id: str, name: str, value: str) -> None:
        await self.db.insert("app_secrets", {"nome": name, "valor_criptografado": self.vault.box.encrypt(SYSTEM_OWNER, name, value),
                                             "atualizado_por": admin_id,
                                             "atualizado_em": datetime.now(timezone.utc).isoformat()},
                             upsert=True, on_conflict="nome")
        await self.refresh_shared_key()
        await audit(self.db, admin_id, "admin: salvar chave do sistema", name)

    async def remove_system_key(self, admin_id: str, name: str) -> None:
        await self.db.delete("app_secrets", {"nome": name})
        await self.refresh_shared_key()
        if name == "solanatracker_api_key":           # quem dependia dela fica sem ranking até pôr a própria
            for pf in self.engines.values():
                if not pf.lb_key_own():
                    pf.leaderboard = []
                    pf.refresh_followed(force=True)
        await audit(self.db, admin_id, "admin: remover chave do sistema", name)

    # ------------------------------------------------------------------ segundo plano
    async def flush_loop(self) -> None:
        while True:
            await asyncio.sleep(1.0)
            for pf in list(self.engines.values()):
                try:
                    await pf.store.flush()
                    await self.save_auto(pf)
                    if getattr(pf, "obs", None):
                        self.obs_sample(pf)                 # 0.32.593: evolução dos tokens em Observação (só memória)
                except Exception as e:
                    log.warning("flush: %s", str(e)[:120])

    # ------------------------------------------------------------------ operações automáticas (0.30.0)
    async def _auto_select(self, pf, *, gte=None, is_null=(), limit=10000) -> list[dict]:
        """Paginação explícita, sempre na conta; não depende do limite padrão de 1.000 do PostgREST."""
        out = []
        for offset in range(0, limit, 500):
            batch = await self.db.select("auto_trades", {"user_id": pf.user_id}, order="entrada_em.desc",
                                         limit=min(500, limit - offset), offset=offset, gte=gte, is_null=is_null)
            out.extend(batch)
            if len(batch) < 500:
                return out
        raise RuntimeError("histórico automático excede o limite de leitura; entradas pausadas")

    async def load_auto(self, pf) -> bool:
        from .auto_trades import iso, operation_row, ts
        pf.auto_ready = False
        pf._auto_loaded = False
        pf._auto_load_retry_at = time.time()
        now = time.time()
        day = datetime.fromtimestamp(now, timezone.utc).replace(hour=0, minute=0, second=0, microsecond=0).timestamp()
        try:
            rows = await self._auto_select(pf, gte={"entrada_em": iso(now - 86400)})
            # Fechadas hoje / sequência de perdas: podem ter sido abertas antes das últimas 24 h.
            streak_since = now - max(86400, float(getattr(pf.cfg, "pump_ar_streak_h", 1)) * 3600)
            rows += await self._auto_select(pf, gte={"saida_em": iso(min(day, streak_since))})
            rows += await self._auto_select(pf, is_null=("saida_em",))
            restored = {str(row["id"]): {k: copy.deepcopy(v) for k, v in row.items() if k != "user_id"} for row in rows}
            # A recuperação pode coincidir com um fechamento; mudanças ainda não gravadas têm prioridade.
            for rid in getattr(pf, "_auto_dirty", set()):
                if rid in pf.auto_rows:
                    restored[rid] = copy.deepcopy(pf.auto_rows[rid])
            for trade in pf.trades(20000):
                if trade.get("auto") is True and trade.get("origem") in AUTO_ORIGINS:
                    rid = str(trade["id"])
                    if (rid not in restored and (ts(trade.get("opened_at")) or 0) < now - 86400
                            and (ts(trade.get("closed_at")) or 0) < min(day, streak_since)):
                        continue
                    # O histórico normal pode ter sido gravado antes de uma interrupção do flush automático.
                    row = operation_row(trade, previous=restored.get(rid), closed=True)
                    if row != restored.get(rid):
                        restored[rid] = row
                        pf._auto_dirty.add(rid)
            for pos in pf.positions():
                if pos.get("auto") is True and pos.get("origem") in AUTO_ORIGINS:
                    rid = str(pos["id"])
                    if (restored.get(rid) or {}).get("saida_em"):
                        raise RuntimeError("posição aberta diverge do registro automático fechado")
                    restored[rid] = operation_row(pos, previous=restored.get(rid))
                    pf._auto_dirty.add(rid)
            pf.auto_rows = restored
            pf._auto_loaded = True
            pf.auto_ready, pf.auto_error = True, None
            return True
        except Exception as exc:
            pf.auto_error = "histórico automático indisponível; novas entradas pausadas"
            log.warning("Operações automáticas não carregaram (%s…): %s", pf.user_id[:8], type(exc).__name__)
            return False

    async def save_auto(self, pf=None) -> int:
        total = 0
        for engine in ([pf] if pf is not None else list(self.engines.values())):
            if getattr(engine.store, "last_error", None):
                engine.auto_ready = False
                engine.auto_error = "gravação das posições indisponível; novas entradas pausadas"
                continue  # não confirmar um fechamento na tabela auxiliar antes de persistir posições/trades
            if not getattr(engine, "_auto_loaded", False):
                if time.time() - getattr(engine, "_auto_load_retry_at", 0) >= 30:
                    await self.load_auto(engine)
                if not getattr(engine, "_auto_loaded", False):
                    continue
            pending = {rid: copy.deepcopy(engine.auto_rows[rid]) for rid in list(engine._auto_dirty)
                       if rid in engine.auto_rows}
            if not pending:
                if not getattr(engine.store, "last_error", None):
                    engine.auto_ready, engine.auto_error = True, None
                continue
            try:
                await self.db.insert("auto_trades", [{**row, "user_id": engine.user_id} for row in pending.values()],
                                     upsert=True, on_conflict="id")
                for rid, row in pending.items():
                    if engine.auto_rows.get(rid) == row:
                        engine._auto_dirty.discard(rid)
                if not getattr(engine.store, "last_error", None):
                    engine.auto_ready, engine.auto_error = True, None
                total += len(pending)
            except Exception as exc:
                engine.auto_ready = False
                engine.auto_error = "gravação automática indisponível; novas entradas pausadas"
                log.warning("Operações automáticas não gravaram (%s…): %s", engine.user_id[:8], type(exc).__name__)
        return total











    # ------------------------------------------------------------------ lista negra compartilhada (0.20.0)
    async def load_blacklist(self) -> None:
        try:
            for r in await self.db.select("blacklist", None, limit=20000):
                self.market.blacklist[r["endereco"]] = {"tipo": r.get("tipo"), "motivo": r.get("motivo"),
                                                       "criado_em": r.get("criado_em")}
        except Exception as e:
            log.warning("Lista negra não carregou (tabela criada?): %s", str(e)[:120])



    # ------------------------------------------------------------------ avisos no Telegram (0.20.0)
    TG_KEYS = ("hot callout", "stop de perda", "dev vendeu", "pausado", "[pump real]", "graduou", "perdas seguidas",
               "compra automática", "boost on", "aprendi com os erros", "estudo automático", "ajuste automático",
               "seu convite de configuração", "alterou a configuração")

    def tg_wanted(self, pf, msg: str) -> bool:
        if not getattr(pf.cfg, "pump_tg_on", False):
            return False
        if getattr(pf.cfg, "pump_tg_all", False):
            return True
        low = msg.lower()
        return any(k in low for k in self.TG_KEYS)

    # 0.32.599: estas linhas viram o aviso completo (tg_card); a linha simples não vai junto para não repetir
    TG_CARD_RX = re.compile(r"^\[PUMP (SIM|REAL)\] (compra (automática|manual):|comprou |fechou |.+?: vendeu \d+% \()")

    def tg_queue(self, pf, msg: str) -> None:
        """Chamado por pf._emit: envia em segundo plano, sem travar o motor (fora de um loop, não faz nada)."""
        if self.TG_CARD_RX.match(msg or ""):
            return
        if not self.tg_wanted(pf, msg):
            return
        msg = "🚀 PUMP.FUN · Solana\n" + msg                 # 0.32.600: todo aviso diz de qual projeto vem
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        loop.create_task(self.tg_send_now(pf, msg))

    # 0.32.329 (pedido do dono, 12/11: "faz tudo"): alertas do Dormant no Telegram de cada admin que ligou (Dormant → Visão geral).
    # Usa o bot e o chat já salvos em Carteiras → Chaves (telegram_bot_token / telegram_chat_id); a opção fica no /dormant.
    async def dormant_tg_loop(self) -> None:
        last = None
        while True:
            await asyncio.sleep(30)
            try:
                last = await self.dormant_tg_tick(last)
            except Exception as e:
                log.warning("Dormant: aviso no Telegram falhou: %s", str(e)[:160])

    async def dormant_autosell_loop(self) -> None:
        """0.32.404: venda automática do Dormant. Só age para conta que ligou (a senha está na memória do servidor); depois de reiniciar, ninguém vende até ligar de novo."""
        while True:
            await asyncio.sleep(60)
            w = getattr(self, "dormant", None)
            if w is None:
                continue
            b = getattr(w, "buyer", None)
            if b is None:                                   # 0.32.409: com a senha desligada a venda automática vale sem ninguém abrir a página
                from .dormant_buy import Buyer
                b = w.buyer = Buyer(w.http, self.db, self.vault.box, w, allowed=lambda: self.real_allowed,
                                    sys_key=lambda n: (getattr(self, "system_keys", None) or {}).get(n, ""))
            try:
                rows = await self.db.select("dormant_buy_cfg", None, columns="user_id,cfg") or []
            except Exception as e:
                log.warning("Dormant: venda automática não leu a configuração (%s)", type(e).__name__)
                continue
            for r in rows:
                c, uid = r.get("cfg") or {}, r["user_id"]
                if not (c.get("as_on") or any((c.get("as_coins") or {}).values())):
                    continue
                if not (c.get("sem_senha") is True or uid in b._as_pw):
                    continue
                try:
                    prof = await self.db.select("profiles", {"user_id": uid}, columns="role,bloqueado")
                    if not prof or prof[0].get("role") != "admin" or prof[0].get("bloqueado"):
                        continue
                    await b.autosell_tick(uid)
                except Exception as e:
                    log.warning("Dormant: venda automática falhou (%s): %s", type(e).__name__, str(e)[:120])

    async def dormant_tg_tick(self, last: float | None) -> float | None:
        from .dormant import tg_card, tg_text
        from .dormant_buy import TG_TIPOS
        w = getattr(self, "dormant", None)
        if w is None:
            return last
        al = list(w.alertas)
        top = max((float(a.get("t") or 0) for a in al), default=0.0)
        if last is None:                       # na subida não manda os alertas antigos
            return top
        novos = sorted([a for a in al if float(a.get("t") or 0) > last], key=lambda a: a.get("t") or 0)
        if not novos:
            return last
        for r in await self.db.select("dormant_buy_cfg", None, columns="user_id,cfg") or []:
            c = r.get("cfg") or {}
            if not c.get("tg_on"):
                continue
            tipos = set(c.get("tg_tipos") or TG_TIPOS)
            xs = [a for a in novos if a.get("para") in tipos]
            if not xs:
                continue
            prof = await self.db.select("profiles", {"user_id": r["user_id"]}, columns="role,bloqueado")
            if not prof or prof[0].get("role") != "admin" or prof[0].get("bloqueado"):
                continue
            pf = await self.engine(r["user_id"])
            # 0.32.600 (dono, 13/12): um aviso por moeda, com o projeto e a rede; mais de 8 de uma vez = os 8 primeiros + um resumo
            cg = getattr(w, "cgnames", None) or {}
            for a in xs[:8]:
                redes = list((cg.get(a.get("id")) or ("", "", []))[2] or [])
                ok, why = await self.tg_send_now(pf, tg_card(a, redes), force=True, html_mode=True)
                if not ok:
                    log.info("Dormant: Telegram de %s… não foi: %s", str(r["user_id"])[:8], why)
                    break
            if len(xs) > 8:
                await self.tg_send_now(pf, "🌙 Dormant: " + tg_text(xs[8:]).split("\n", 1)[0].replace("Dormant: ", "mais ") + " — veja no painel (/dormant)", force=True)
        return top

    def tg_card_wanted(self, pf, kind: str, p: dict, x: dict) -> bool:
        """Mesmo filtro de antes: com "Mandar tudo" vai tudo; sem, vão REAL, compras automáticas e stop de perda."""
        if not getattr(pf.cfg, "pump_tg_on", False):
            return False
        if getattr(pf.cfg, "pump_tg_all", False) or p.get("real"):
            return True
        if kind == "buy":
            return bool(x.get("auto"))
        return "stop de perda" in str(x.get("why") or "").lower()

    def tg_card_text(self, pf, kind: str, p: dict, x: dict) -> str:
        """0.32.599 (dono, 13/12: "mensagens personalizadas… compra, venda, token, dev… para quem estiver vendo entrar e ver a
        transação"): o aviso em HTML do Telegram, com token, carteira, valores, DEV, BOOST e links. Nada de chave ou carteira."""
        e = lambda v: html.escape(str(v if v is not None else ""))     # noqa: E731
        m = p.get("mint") or ""
        tk, b = self.market.tokens.get(m) or {}, self.bm.items.get(m) or {}
        usd = float(getattr(pf, "sol_usd", 0) or 0)
        sol = lambda v, n=4: (f"{float(v):.{n}f} SOL" + (f" (US$ {float(v) * usd:,.2f})" if usd else "")) if v is not None else "–"   # noqa: E731
        mc = lambda v: (f"{float(v):,.0f} SOL" + (f" · US$ {float(v) * usd:,.0f}" if usd else "")) if v else "–"   # noqa: E731
        real = bool(p.get("real"))
        cart = "💰 REAL" if real else "🧪 FICTÍCIA"
        nome = tk.get("name") or b.get("name") or ""
        orig = {"boostmig": "BOOST da migração"}.get(p.get("origem") or "", "")
        if p.get("bm_tipo"):
            orig = (orig or "BOOST") + f" · {p['bm_tipo']}"
        if not orig:
            orig = "manual (você)" if p.get("manual") or p.get("wallet") == "manual" else f"cópia de {str(p.get('wallet') or '')[:4]}…"
        linhas = ["🚀 <b>PUMP.FUN · Solana</b>" + (" · BOOST" if p.get("origem") == "boostmig" else "")]   # 0.32.600: de onde vem
        if kind == "buy":
            linhas.append(f"🟢 <b>COMPRA</b> · {cart}")
            linhas.append(f"<b>{e(p.get('symbol'))}</b>" + (f" — {e(nome)}" if nome else ""))
            linhas.append(f"Valor: <b>{e(sol(x.get('spent') if x.get('spent') is not None else p.get('sol_in')))}</b>")
            px = p.get("px_pago") or p.get("price_in")
            linhas.append(f"Preço: {e(f'{float(px):.3e}' if px else '–')} · MC: {e(mc(p.get('mcap_in') or tk.get('mcap_sol')))}")
            linhas.append(f"Entrada: {e(orig)}" + (" · saída automática DESLIGADA (só vende à mão)" if p.get("manual_exit") else ""))
        else:
            tr = x.get("tr") or {}
            if kind == "close":
                pnl, pct = tr.get("pnl_sol"), tr.get("pnl_pct")
                ok = (pnl or 0) >= 0
                linhas.append(f"{'✅' if ok else '🔻'} <b>VENDA</b> · {cart}")
                linhas.append(f"<b>{e(p.get('symbol'))}</b>" + (f" — {e(nome)}" if nome else ""))
                linhas.append(f"Resultado: <b>{e(f'{float(pnl):+.4f} SOL' if pnl is not None else '–')}</b> ({e(f'{float(pct):+.1f}%' if pct is not None else '–')})"
                              + (f" · US$ {float(pnl) * usd:+,.2f}" if usd and pnl is not None else ""))
                linhas.append(f"Entrou: {e(sol(tr.get('sol_in')))} → saiu: {e(sol(tr.get('sol_out')))}")
                hs = int(tr.get("hold_s") or 0)
                linhas.append(f"Tempo no token: {hs // 60} min {hs % 60:02d} s · MC: {e(mc(tr.get('mcap_in')))} → {e(mc(tr.get('mcap_out')))}")
            else:
                linhas.append(f"🟡 <b>VENDA PARCIAL</b> · {cart}")
                linhas.append(f"<b>{e(p.get('symbol'))}</b> vendeu {float(x.get('frac') or 0) * 100:.0f}% → {e(sol(x.get('got')))}")
            linhas.append(f"Motivo: {e(x.get('why') or '–')}")
            linhas.append(f"Entrada: {e(orig)}")
        dev = b.get("creator") or tk.get("creator")
        if dev:
            st = self.bm.dev_stats(dev) or {}
            marca = " 💀 scam" if dev in self.bm.scam_devs else " 👑 VIP" if st.get("vip") else ""
            linhas.append(f'DEV: <a href="https://solscan.io/account/{e(dev)}">{e(dev[:4])}…{e(dev[-4:])}</a>'
                          + (f" · {int(b['dev_n'])} token(s) em 24 h" if b.get("dev_n") else "") + marca)
        if b and kind == "buy":
            extra = [f"BOOST {float(self.bm.progress(b, time.time())):.0f}%"]
            if b.get("buys_m5") is not None:
                extra.append(f"{b['buys_m5']} compras × {b.get('sells_m5') or 0} vendas em 5 min")
            if b.get("top10_pct") is not None:
                extra.append(f"10 maiores {float(b['top10_pct']):.0f}%")
            linhas.append(" · ".join(e(z) for z in extra))
        linhas.append(f"Token: <code>{e(m)}</code>")
        lk = [f'<a href="https://pump.fun/coin/{e(m)}">pump.fun</a>', f'<a href="https://dexscreener.com/solana/{e(m)}">DexScreener</a>',
              f'<a href="https://solscan.io/token/{e(m)}">Solscan</a>']
        if x.get("sig"):
            lk.append(f'<a href="https://solscan.io/tx/{e(x["sig"])}">transação</a>')
        linhas.append(" · ".join(lk))
        return "\n".join(linhas)

    def tg_card_queue(self, pf, kind: str, p: dict, x: dict) -> None:
        if not self.tg_card_wanted(pf, kind, p, x):
            return
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            return
        try:
            txt = self.tg_card_text(pf, kind, p, x)
        except Exception as ex:
            log.warning("aviso do Telegram (montar): %s", str(ex)[:160])
            return
        loop.create_task(self.tg_send_now(pf, txt, html_mode=True))

    @staticmethod
    def tg_why(r) -> str:
        """0.32.597 (dono, 13/12: "não está funcionando… tem canais"): o motivo que o Telegram deu, em português."""
        try:
            d = str((r.json() or {}).get("description") or "")
        except Exception:
            d = ""
        low = d.lower()
        if r.status_code in (401, 404) and ("unauthorized" in low or "not found" in low and "chat" not in low):
            why = "o token do bot está errado (copie de novo do @BotFather)"
        elif "chat not found" in low:
            why = ("o chat não foi encontrado: confira o ID (canal e grupo começam com -100) e, se for seu chat, mande /start para o bot; "
                   "se for canal, o bot precisa ser administrador dele")
        elif "not a member" in low or "not enough rights" in low or "need administrator" in low or "have no rights" in low:
            why = "o bot não pode publicar aí: adicione o bot como administrador do canal (com permissão de publicar) ou como membro do grupo"
        elif "bot was blocked" in low:
            why = "você bloqueou o bot no Telegram: desbloqueie e mande /start"
        elif "can't initiate conversation" in low or "bot can't initiate" in low:
            why = "mande /start para o bot no Telegram antes (o bot não pode puxar conversa)"
        elif "upgraded to a supergroup" in low:
            why = "o grupo virou supergrupo e ganhou um ID novo (começa com -100): pegue o ID de novo"
        elif r.status_code == 429:
            why = "o Telegram pediu para esperar (muitos avisos seguidos)"
        else:
            why = "confira o token e o ID do chat"
        return f"o Telegram recusou (HTTP {r.status_code}): {why}" + (f" · resposta: {d[:120]}" if d else "")

    async def tg_find_chat(self, pf) -> dict:
        """0.32.598 (dono, 13/12: "chat not found… como configuro correto"): acha o ID do chat sozinho. Lê as últimas mensagens
        que o SEU bot recebeu (getUpdates) — o /start no chat com o bot, uma mensagem no grupo ou um post no canal em que o bot é
        administrador — e grava o chat mais recente no lugar do ID. Só usa o token do próprio usuário; não manda nada."""
        tok = pf.keys.get("telegram_bot_token")
        if not tok:
            return {"error": "salve primeiro o token do bot (Carteiras → Valem para as duas → Chaves)"}
        try:
            r = await self.http.get(f"https://api.telegram.org/bot{tok}/getUpdates", params={"limit": 100, "timeout": 0}, timeout=10)
        except Exception as e:
            return {"error": "não consegui falar com o Telegram: " + type(e).__name__}
        if r.status_code != 200:
            if r.status_code == 409:
                return {"error": "este bot tem um webhook ligado (outro sistema usa o bot): use um bot só para avisos ou cole o ID à mão"}
            return {"error": self.tg_why(r)}
        achados: dict[str, dict] = {}
        for u in (r.json() or {}).get("result") or []:
            for k in ("message", "channel_post", "my_chat_member", "edited_message", "edited_channel_post"):
                ch = (u.get(k) or {}).get("chat")
                if ch and ch.get("id") is not None:
                    nome = ch.get("title") or ("@" + ch["username"] if ch.get("username") else "") or \
                        " ".join(x for x in (ch.get("first_name"), ch.get("last_name")) if x) or "chat"
                    achados[str(ch["id"])] = {"id": str(ch["id"]), "tipo": {"private": "seu chat", "group": "grupo", "supergroup": "grupo",
                                                                          "channel": "canal"}.get(ch.get("type"), ch.get("type") or ""), "nome": nome[:60]}
        if not achados:
            return {"error": "o bot ainda não recebeu nada: abra o seu bot no Telegram e mande /start (ou poste algo no canal em que ele é "
                             "administrador / escreva no grupo em que ele está) e aperte de novo"}
        lista = list(achados.values())
        escolhido = lista[-1]                                   # o mais recente
        await self.set_secret(pf, "telegram_chat_id", escolhido["id"])
        return {"ok": True, "chat": escolhido, "outros": lista[:-1][-4:]}

    async def tg_send_now(self, pf, msg: str, force: bool = False, html_mode: bool = False) -> tuple[bool, str]:
        tok, chat = pf.keys.get("telegram_bot_token"), pf.keys.get("telegram_chat_id")
        if not tok or not chat:
            return False, "configure o token do bot e o ID do chat em Carteiras → Valem para as duas → Chaves (Chaves pessoais)"
        now = time.time()
        sent = [x for x in getattr(pf, "_tg_sent", []) if now - x < 60]
        if len(sent) >= 20 and not force:                       # no máx. 20 avisos por minuto por pessoa
            return False, "limite de avisos por minuto"
        pf._tg_sent = sent + [now]
        try:
            body = {"chat_id": chat, "text": msg[:3500], "disable_web_page_preview": True}
            if html_mode:
                body["parse_mode"] = "HTML"                    # 0.32.599: aviso completo com negrito e links
            r = await self.http.post(f"https://api.telegram.org/bot{tok}/sendMessage", json=body, timeout=10)
            if r.status_code == 200:
                return True, ""
            return False, self.tg_why(r)
        except Exception as e:
            return False, "não consegui falar com o Telegram: " + type(e).__name__

    # ------------------------------------------------------------------ relatório do dia (0.31.5)
    async def save_daily(self, now: float | None = None) -> int:
        """Foto dos números da Visão geral + relatório do dia (tabela daily_report). Na virada do dia (UTC) fecha o dia
        anterior e, com o Telegram ligado, manda o resumo com as sugestões."""
        from .daily import build, day_of, kpis, telegram_text
        now = time.time() if now is None else now
        dia, prev, n = day_of(now), day_of(now - 86400), 0
        for uid, pf in list(self.engines.items()):
            try:
                rows = await self.db.select("daily_report", {"user_id": uid, "dia": dia})
                pts = list(((rows[0].get("data") or {}).get("points") or [])) if rows else []
                pts.append(kpis(pf))
                from .modules_report import build as menus
                rep_today = build(pf, dia, pts)
                rep_today["modules"] = menus(self, pf, dia, True)      # relatório de cada menu (0.31.9)
                rep_today["real_report"] = build(pf, dia, None, real=True)   # 0.31.49: a real também fica guardada
                await self.db.insert("daily_report", {"user_id": uid, "dia": dia, "data": rep_today,
                                                      "atualizado_em": datetime.now(timezone.utc).isoformat()},
                                     upsert=True, on_conflict="user_id,dia")
                if getattr(pf, "_daily_closed", None) != prev:
                    old = await self.db.select("daily_report", {"user_id": uid, "dia": prev})
                    if old and not (old[0].get("data") or {}).get("closed"):
                        rep = build(pf, prev, (old[0].get("data") or {}).get("points"))
                        rep["modules"] = (old[0].get("data") or {}).get("modules") or []   # a última foto ao vivo do dia
                        rr = build(pf, prev, None, real=True)
                        saved_rr = (old[0].get("data") or {}).get("real_report") or {}
                        if len(saved_rr.get("real_misses") or []) > len(rr.get("real_misses") or []):
                            rr["real_misses"] = saved_rr["real_misses"]        # o feed em memória pode já ter rodado
                        rr["closed"] = True
                        rep["real_report"] = rr
                        rep["closed"] = True
                        await self.db.insert("daily_report", {"user_id": uid, "dia": prev, "data": rep,
                                                              "atualizado_em": datetime.now(timezone.utc).isoformat()},
                                             upsert=True, on_conflict="user_id,dia")
                        if getattr(pf.cfg, "pump_tg_on", False):
                            await self.tg_send_now(pf, "🚀 PUMP.FUN · Solana\n" + telegram_text(rep), force=True)
                    pf._daily_closed = prev
                n += 1
            except Exception as e:
                log.warning("Relatório do dia não gravou (%s…): %s", uid[:8], str(e)[:160])
                break                                   # tabela ausente/banco fora: tenta na próxima rodada
        return n

    async def backfill_daily(self, now: float | None = None) -> int:
        """Relatórios dos dias que já passaram (0.31.6), refeitos a partir dos trades guardados: um por dia com trade,
        até 60 dias, só os que ainda não existem. Sem as fotos de 30 min (não existiam), com o saldo do fim do dia."""
        from .daily import build, day_of, days_with_trades
        now = time.time() if now is None else now
        n = 0
        for uid, pf in list(self.engines.items()):
            if getattr(pf, "_daily_backfilled", False):
                continue
            try:
                have = {str(r.get("dia")) for r in await self.db.select("daily_report", {"user_id": uid}, columns="dia", limit=400)}
                for d in days_with_trades(pf, day_of(now)):
                    if d in have:
                        continue
                    rep = build(pf, d, [])
                    from .modules_report import build as menus
                    rep.update(closed=True, backfilled=True, modules=menus(self, pf, d, False))
                    await self.db.insert("daily_report", {"user_id": uid, "dia": d, "data": rep,
                                                          "atualizado_em": datetime.now(timezone.utc).isoformat()},
                                         upsert=True, on_conflict="user_id,dia")
                    n += 1
                pf._daily_backfilled = True
            except Exception as e:
                log.warning("Relatórios dos dias passados não gravaram (%s…): %s", uid[:8], str(e)[:160])
                break
        return n

    async def daily_loop(self) -> None:
        await asyncio.sleep(60)
        try:
            await self.backfill_daily()
        except Exception as e:
            log.warning("relatórios passados: %s", str(e)[:160])
        while True:
            await self.save_daily()
            await asyncio.sleep(1800)














    LUCRO_MIN_TOKENS = 3









    def st_pick(self, prefer=()) -> str:
        """0.32.71: chave da Solana Tracker para consulta compartilhada: primeiro as de `prefer`, depois as pessoais de
        todos, por fim a do sistema — pulando a que respondeu "Insufficient credits" na última hora."""
        own = [e.keys.get("solanatracker_api_key") for e in self.engines.values() if e.lb_key_own()]
        return stkeys.pick(list(prefer) + own + [getattr(self, "shared_st_key", "")])

    STUDY_EVERY_S = 6 * 3600








    # ------------------------------------------------------------------ convites de configuração (0.31.17)
    SHARE_BLOCK = ("real", "pump_tg_", "pump_q_")             # nunca vai junto: nada da carteira real nem do Telegram pessoal
    # 0.32.533 (pedido do dono, 28/11: "o que eu mudo em Só na REAL não vai para quem copia nem avisa que o Bruxo mudou"): as REGRAS
    # da REAL do quadro "Só na REAL" entram no comparar, no copiar e no aviso de mudança. Continuam de cada um (fora daqui): ligar a
    # carteira REAL, o valor por compra, as chaves "também na REAL" de cada tela e o "Espelhar 100%" (que liga compras na REAL).
    REAL_SHARE = ("pump_real_exact", "pump_real_full_mirror", "pump_real_need_win", "pump_real_no_curve", "pump_real_min_age_min",
                  "pump_real_daily_loss_sol", "pump_real_slippage_pct", "pump_real_jito_tip_sol", "pump_sg_real")

    # 0.32.488 (pedido do dono, 27/11): valor por entrada do BOOST e o "mudar o valor depois de alguns trades" são de cada pessoa:
    # não entram na comparação nem no copiar configuração
    PERSONAL = ("pump_bm_sol", "pump_bmr_sol")
    PERSONAL_PREFIX = ("pump_bm_step_", "pump_bmr_step_", "pump_bm_panic_")   # 0.32.521: modo pânico é de cada um

    def share_filter(self, keys, admin: bool) -> list[str]:
        from .settings import USER_KEYS
        out = [k for k in keys if k in USER_KEYS and k != "pump_sim_on" and (k in self.REAL_SHARE or not any(b in k for b in self.SHARE_BLOCK))   # ligar a carteira é de cada um
               and k not in self.PERSONAL and not k.startswith(self.PERSONAL_PREFIX)]
        if not admin:                               # quem não é admin não usa as opções do "Usar ou descartar"
            out = [k for k in out if not k.startswith(("pump_ex_auto_", "pump_ar_"))]
        return out

    async def share_targets(self, uid: str) -> list[dict]:
        out = []
        for p in await self.db.select("profiles", None, order="criado_em.asc", columns="user_id,nome,email,bloqueado,role"):
            if p["user_id"] == uid or p.get("bloqueado"):
                continue
            em = str(p.get("email") or "")
            nm, _, dom = em.partition("@")
            out.append({"user_id": p["user_id"], "nome": p.get("nome") or "", "admin": p.get("role") == "admin",
                        "email": (nm[:2] + "***@" + dom) if dom else ""})
        return out

    @staticmethod
    def _no_traders(rows):
        return [r for r in rows or [] if r.get("tipo") != "traders"]


    async def config_offer(self, pf, sender: dict, to_uid: str, parte: str, keys) -> dict:
        """Convite: o usuário X quer compartilhar a configuração dele (pedido do dono em 2026-10-26). Nada muda na conta
        de quem recebe até ela clicar em Aceitar e aplicar. Os valores vão no convite (como estavam ao enviar)."""
        if to_uid == pf.user_id:
            return {"error": "escolha outro usuário"}
        rows = await self.db.select("profiles", {"user_id": to_uid}, columns="user_id,bloqueado,role")
        if not rows or rows[0].get("bloqueado"):
            return {"error": "usuário não encontrado"}
        keys = self.share_filter(keys, rows[0].get("role") == "admin")
        if not keys:
            return {"error": "nada para compartilhar nesta parte"}
        de = (sender.get("nome") or (sender.get("email") or "").split("@")[0] or "outro usuário")[:60]
        await self.db.insert("config_offers", {"de_user": pf.user_id, "para_user": to_uid, "de_nome": de, "parte": str(parte)[:200],
                                               "valores": {k: getattr(pf.cfg, k) for k in keys}, "status": "pendente"})
        other = self.engines.get(to_uid)
        if other is not None:
            other._emit(f"Configuração: {de} quer compartilhar com você — {parte} ({len(keys)} opções). Aceite ou recuse no topo do painel.")
        await audit(self.db, pf.user_id, "convite de configuração", f"{parte} para {to_uid}")
        return {"ok": True, "opcoes": len(keys)}

    @staticmethod
    def boost_keys() -> list[str]:
        """0.32.440 (pedido do dono): opções da tela BOOST que dá para copiar de outra conta. Fora as que valem para o servidor
        todo (boostmig.CFG_KEYS: o último admin que mudou manda) e, pelo share_filter, as da carteira REAL (ligar a REAL é de cada um)."""
        from .settings import USER_KEYS
        from .boostmig import CFG_KEYS
        return [k for k in USER_KEYS if (k.startswith("pump_bm_") or k.startswith("pump_bmr_")) and k not in CFG_KEYS]

    # 0.32.455 (pedido do dono): na comparação aparecem também as chaves REAL de cada tela, só ligada/desligada. Não entram no
    # compartilhar (share_filter); quem aplica é a própria pessoa, clicando na conta dela.
    REAL_VIEW = ("pump_real_enabled", "pump_real_mirror", "pump_ex_real_on", "pump_bar_real", "pump_auto_real", "pump_el_real",
                 "pump_calls_real", "pump_bx_real", "pump_jt_real", "pump_bm_real", "pump_eq_real", "pump_st_real", "pump_st_lucro_real")

    async def cmp_targets(self, uid: str) -> list[dict]:
        """0.32.565: com quem dá para comparar a configuração — só os admins (menos você)."""
        return [u for u in await self.share_targets(uid) if u.get("admin")]

    async def config_peer(self, uid: str, peer: str, keys, tela: str = "", reais: bool = False, escopo: str = "", mark: bool = False,
                          dif_ok: bool = False) -> dict:
        """0.32.151 (pedido do dono): Abas de trades → Ajustes compara as opções da aba com as de outro usuário (só admin,
        só leitura). Mesmas regras do compartilhar: nada da carteira real nem do Telegram.
        tela="boost" (0.32.440): as opções vêm do servidor (todas as do BOOST), não do navegador."""
        if tela == "boost":
            keys = self.boost_keys()
        if peer == uid:
            return {"error": "escolha outro usuário"}
        rows = await self.db.select("profiles", {"user_id": peer}, columns="user_id,bloqueado,role,nome,email")
        if not rows or rows[0].get("bloqueado"):
            return {"error": "usuário não encontrado"}
        # 0.32.565 (pedido do dono, 29/11): só se compara com a configuração de um ADMIN — o admin não recebe a de usuário comum
        # e o usuário comum recebe a dos admins
        if rows[0].get("role") != "admin":
            return {"error": "só dá para comparar com a configuração de um admin"}
        keys = self.share_filter(keys, True)
        other = self.engines.get(peer) or await self.engine(peer)
        nome = rows[0].get("nome") or (rows[0].get("email") or "").split("@")[0] or "outro usuário"
        out = {"user_id": peer, "nome": nome, "valores": {k: getattr(other.cfg, k) for k in keys}}
        if reais:
            out["reais"] = {k: bool(getattr(other.cfg, k, False)) for k in self.REAL_VIEW}
        if tela == "boost":
            # 0.32.512 (dono, 28/11: "troquei o valor da minha entrada e lá em cima não mostrou que está diferente"): o valor por
            # entrada continua pessoal (fora de `valores`: não copia e não acende o aviso), mas vai à parte só para MOSTRAR a diferença
            out["pessoais"] = {k: getattr(other.cfg, k, None) for k in self.PERSONAL}
        if escopo:
            await self._cmp_seen(uid, escopo, out, mark, dif_ok)
        return out

    CMP_ESCOPOS = ("geral", "boost", "chaves")
    CMP_SNAP_MAX = 400          # opções guardadas para dizer O QUE a outra pessoa mudou (acima disso, só a assinatura)

    @staticmethod
    def _cmp_sig(out: dict) -> str:
        import hashlib
        raw = json.dumps({"v": out.get("valores") or {}, "r": out.get("reais") or {}}, sort_keys=True, default=str)
        return hashlib.sha1(raw.encode()).hexdigest()[:16]

    async def _cmp_seen(self, uid: str, escopo: str, out: dict, mark: bool, dif_ok: bool = False) -> None:
        """0.32.481 (pedido do dono, 27/11: "não é para ficar mostrando diferenças toda vez que loga; uma vez descartado não
        mostra até uma nova alteração"): guarda, na conta (banco, não no navegador), como estava a configuração da outra pessoa
        quando você olhou/descartou. O aviso (`aviso`) só aparece quando a configuração DELA muda depois disso. Na primeira
        comparação guarda em silêncio (sem aviso). `mark` = você descartou ou copiou: passa a valer a de agora."""
        if escopo not in self.CMP_ESCOPOS:
            return
        pf = self.engines.get(uid) or await self.engine(uid)
        seen = pf.__dict__.setdefault("cmp_seen", {})
        key = escopo + ":" + str(out.get("user_id"))
        sig, rec = self._cmp_sig(out), seen.get(key)
        vals = dict(out.get("valores") or {}, **{"_real:" + k: v for k, v in (out.get("reais") or {}).items()})
        snap = vals if len(vals) <= self.CMP_SNAP_MAX else None
        if not rec or mark:
            seen[key] = {"sig": sig, "t": time.time(), "v": snap}
            if dif_ok:
                # 0.32.565 (pedido do dono, 29/11: "descartei e a faixa continua aparecendo"): "Descartar" a faixa "está diferente"
                # fica na conta; ela só volta quando a configuração da outra pessoa mudar
                seen[key]["dif_ok"] = True
            out["dif_ok"] = bool(dif_ok)
            if len(seen) > 60:                                     # só as comparações mais recentes
                for k in sorted(seen, key=lambda x: seen[x].get("t") or 0)[:len(seen) - 60]:
                    seen.pop(k, None)
            await self.save_settings(pf)
            out["aviso"], out["visto_t"] = False, seen[key]["t"]
            return
        out["visto_t"] = rec.get("t")
        out["aviso"] = rec.get("sig") != sig
        out["dif_ok"] = bool(rec.get("dif_ok")) and not out["aviso"]
        # 0.32.509 (caso do dono, 28/11: "está idêntica e o aviso fica aparecendo"): se a sua configuração já é igual à dela nas
        # opções comparadas, não há o que copiar: marca como vista em silêncio (a REAL dela ligar/desligar não acende o aviso)
        if out["aviso"]:
            vv = out.get("valores") or {}
            if vv and all(getattr(pf.cfg, k, None) == v for k, v in vv.items()):
                seen[key] = {"sig": sig, "t": time.time(), "v": snap}
                out["aviso"], out["visto_t"] = False, seen[key]["t"]
                await self.save_settings(pf)
                return
        if out["aviso"] and isinstance(rec.get("v"), dict):
            old = rec["v"]
            # 0.32.488: só as opções que ainda entram na comparação (tirar uma da lista não é "a outra pessoa mudou")
            # 0.32.543 (dono, 29/11: o aviso listou 44 opções "— → ON" que a outra pessoa não mudou): opção que não existia na foto
            # anterior entrou na comparação agora (opção nova ou liberada); não é mudança da outra pessoa
            out["mudou"] = [{"k": k, "de": old.get(k), "para": vals.get(k)} for k in sorted(set(vals))
                            if k in old and old.get(k) != vals.get(k)][:50]
            if not out["mudou"]:
                seen[key] = {**rec, "sig": sig, "v": snap}
                out["aviso"] = False
                out["dif_ok"] = bool(rec.get("dif_ok"))
                out.pop("mudou")
                await self.save_settings(pf)


    async def config_offers(self, uid: str) -> list[dict]:
        from .auto_trades import ts
        rows = await self.db.select("config_offers", {"para_user": uid, "status": "pendente"}, order="criado_em.desc", limit=20)
        now = time.time()
        out = []
        for r in rows:
            if now - (ts(r.get("criado_em")) or now) >= 7 * 86400:
                continue
            o = {"id": r["id"], "de": r.get("de_nome"), "parte": r.get("parte"), "opcoes": len(r.get("valores") or {}),
                 "nomes": sorted(r.get("valores") or {}), "valores": r.get("valores") or {}, "em": r.get("criado_em"),
                 "tipo": r.get("tipo") or "convite"}
            if o["tipo"] == "atualizacao":
                try:
                    o.update(await self._update_effect(r, uid))
                except Exception as e:
                    log.warning("efeito da atualização de configuração: %s", str(e)[:120])
            out.append(o)
        return out

    async def _update_effect(self, r: dict, uid: str) -> dict:
        """Atualização de configuração copiada (0.31.34): o que a origem mudou e quanto ela fez ANTES e DEPOIS da mudança,
        comparado com quem ficou com a configuração antiga no mesmo período."""
        from .compare import _ts, summary
        base = (await self.db.select("config_offers", {"id": r.get("base_id")}) or [{}])[0] if r.get("base_id") else {}
        old = base.get("valores") or {}
        mudou = [{"k": k, "antes": old.get(k), "agora": v} for k, v in (r.get("valores") or {}).items()
                 if k in old and str(old.get(k)) != str(v)]
        t0, t1 = _ts(base.get("respondido_em")) or 0, _ts(r.get("criado_em")) or time.time()
        x, y = self.engines.get(r["de_user"]), self.engines.get(uid)
        when = lambda t: _ts(t.get("closed_at")) or 0                                       # noqa: E731
        sel = lambda pf, a, b: [t for t in (pf.trades(3000) if pf else []) if not t.get("real") and a <= when(t) < b]   # noqa: E731
        res = lambda L: {k: summary(L)[k] for k in ("trades", "wins", "acerto", "pnl_sol")} | {   # noqa: E731
            "media_sol": round(summary(L)["pnl_sol"] / len(L), 6) if L else None}
        return {"mudou": mudou, "base_em": base.get("respondido_em"),
                "efeito": {"origem_antes": res(sel(x, t0, t1)), "origem_depois": res(sel(x, t1, 4e12)),
                           "voce_depois": res(sel(y, t1, 4e12))}}

    async def config_watch(self) -> int:
        """0.31.34 (pedido do dono em 2026-10-27): quem usa a configuração IDÊNTICA à de outra pessoa é avisado quando
        ela altera algo, e recebe um convite do tipo "atualizacao" para aplicar ou não. Só a cópia mais recente de cada
        par conta; quem já mudou a própria configuração não recebe (escolheu se afastar); a mesma alteração recusada não
        volta a ser oferecida."""
        from .compare import _eq
        rows = self._no_traders(await self.db.select("config_offers", {"status": "aceita"}, order="respondido_em.desc", limit=500))
        seen, n = set(), 0
        for o in rows:
            pair = (o.get("de_user"), o.get("para_user"))
            if pair in seen:
                continue
            seen.add(pair)
            x, y = self.engines.get(pair[0]), self.engines.get(pair[1])
            vals = o.get("valores") or {}
            if x is None or y is None or not vals or pair[0] == pair[1]:
                continue
            if any(not _eq(getattr(y.cfg, k, None), v) for k, v in vals.items()):
                continue                                   # não está mais idêntica: a pessoa mudou por conta própria
            ch = [k for k, v in vals.items() if not _eq(getattr(x.cfg, k, None), v)]
            if not ch:
                continue
            keys = self.share_filter(list(vals), getattr(y, "role", "user") == "admin")
            novo = {k: getattr(x.cfg, k) for k in keys}
            prev = await self.db.select("config_offers", {"de_user": pair[0], "para_user": pair[1], "tipo": "atualizacao", "base_id": o["id"]},
                                        order="criado_em.desc", limit=5)
            if any(p.get("status") in ("pendente", "recusada") and all(_eq((p.get("valores") or {}).get(k), v) for k, v in novo.items()) for p in prev):
                continue
            pend = [p for p in prev if p.get("status") == "pendente"]
            de = o.get("de_nome") or await self._nome(pair[0])
            parte = f"atualização da configuração de {de}: {len(ch)} opção(ões) mudaram"
            if pend:                                       # mudou de novo antes de a pessoa responder: atualiza o convite
                await self.db.update("config_offers", {"id": pend[0]["id"]}, {"valores": novo, "parte": parte})
            else:
                await self.db.insert("config_offers", {"de_user": pair[0], "para_user": pair[1], "de_nome": de, "parte": parte,
                                                       "valores": novo, "status": "pendente", "tipo": "atualizacao", "base_id": o["id"]})
            y._emit(f"Configuração: {de} alterou a configuração que você copiou ({len(ch)} opção(ões)). "
                    "No topo do painel aparece se ele ganhou ou perdeu mais depois da mudança; você escolhe aplicar ou não.")
            await audit(self.db, pair[1], "configuração copiada foi alterada pela origem", f"{de}: {len(ch)} opção(ões)")
            n += 1
        return n

    async def config_watch_loop(self) -> None:
        await asyncio.sleep(180)
        while True:
            try:
                await self.config_watch()
            except Exception as e:
                log.warning("vigiar configurações copiadas: %s", str(e)[:160])
            await asyncio.sleep(300)

    async def config_applied(self, uid: str) -> list[dict]:
        """Convites aceitos (60 dias): o painel compara com os valores de agora e diz se a configuração continua
        idêntica à de quem enviou (0.31.31, pedido do dono em 2026-10-27)."""
        from .auto_trades import ts
        rows = self._no_traders(await self.db.select("config_offers", {"para_user": uid, "status": "aceita"}, order="respondido_em.desc", limit=30))
        now = time.time()
        return [{"id": r["id"], "de": r.get("de_nome"), "de_user": r.get("de_user"), "parte": r.get("parte"), "em": r.get("respondido_em"),
                 "valores": r.get("valores") or {}, "antes": r.get("antes") or {}}
                for r in rows if now - (ts(r.get("respondido_em")) or now) < 60 * 86400]

    async def _nome(self, uid: str) -> str:
        try:
            r = await self.db.select("profiles", {"user_id": uid}, columns="nome,email")
            if r:
                return (r[0].get("nome") or (r[0].get("email") or "").split("@")[0] or "usuário")[:60]
        except Exception:
            pass
        return "usuário"

    async def config_users(self, uid: str) -> list[dict]:
        """0.31.37 (pedido do dono em 2026-10-27): quem está usando a SUA configuração — a cópia mais recente de cada
        pessoa, conferindo agora se ela continua idêntica (e quantas opções ela mudou depois)."""
        from .compare import _eq
        rows = self._no_traders(await self.db.select("config_offers", {"de_user": uid, "status": "aceita"}, order="respondido_em.desc", limit=200))
        seen, out = set(), []
        for r in rows:
            to = r.get("para_user")
            if to in seen or to == uid:
                continue
            seen.add(to)
            vals = r.get("valores") or {}
            other = self.engines.get(to)
            diff = None if other is None else sum(1 for k, v in vals.items() if not _eq(getattr(other.cfg, k, None), v))
            out.append({"nome": await self._nome(to), "parte": r.get("parte"), "em": r.get("respondido_em"), "opcoes": len(vals),
                        "mudou": diff, "identica": diff == 0, "offer_id": r["id"]})
        return out





    async def config_sync(self, pf, offer_id: int, extra=None) -> dict:
        """0.31.35 (pedido do dono em 2026-10-27): "sua configuração ainda está diferente, quer deixar idêntica?" —
        aplica os valores ATUAIS de quem enviou, só nas opções daquela cópia, como uma nova cópia aceita (guarda o antes,
        o selo volta a "idêntica"). Nunca leva real, chaves ou Telegram."""
        rows = self._no_traders(await self.db.select("config_offers", {"id": offer_id, "para_user": pf.user_id, "status": "aceita"}))
        if not rows:
            return {"error": "cópia não encontrada"}
        o = rows[0]
        if o["de_user"] == pf.user_id:
            return {"error": "essa já é a sua configuração"}
        x = await self.engine(o["de_user"])
        # 0.32.533: `extra` = opções do mesmo quadro que ainda não vieram na cópia (ex.: as regras da REAL liberadas agora)
        keys = self.share_filter(list(dict.fromkeys(list(o.get("valores") or {}) + [str(k) for k in (extra or [])][:200])),
                                 getattr(pf, "role", "user") == "admin")
        if not keys:
            return {"error": "nada para aplicar"}
        de = o.get("de_nome") or await self._nome(o["de_user"])
        parte = str(o.get("parte") or "configuração").split(" (deixada idêntica")[0][:150] + " (deixada idêntica)"
        await self.db.insert("config_offers", {"de_user": o["de_user"], "para_user": pf.user_id, "de_nome": de, "parte": parte,
                                               "valores": {k: getattr(x.cfg, k) for k in keys}, "status": "pendente"})
        got = await self.db.select("config_offers", {"de_user": o["de_user"], "para_user": pf.user_id, "status": "pendente", "parte": parte},
                                   order="criado_em.desc", limit=1)
        if not got:
            return {"error": "não consegui registrar"}
        r = await self.config_answer(pf, got[0]["id"], True, notify_sender=False)
        await audit(self.db, pf.user_id, "deixou a configuração idêntica", f"{parte} de {de}")
        return r

    async def admin_copy_config(self, pf, uid: str) -> dict:
        """0.31.33 (pedido do dono em 2026-10-27): o admin copia TODA a configuração de um usuário para a própria conta,
        pelo Admin → Usuários. Passa pelo mesmo caminho do convite aceito (guarda o antes, mostra o selo "idêntica à de
        X" e o "ver o que mudou"). Nunca leva real, chaves ou Telegram (`share_filter`). Quem foi copiado não é alterado."""
        from .settings import USER_KEYS
        if uid == pf.user_id:
            return {"error": "essa já é a sua configuração"}
        rows = await self.db.select("profiles", {"user_id": uid}, columns="user_id,nome,email")
        if not rows:
            return {"error": "usuário não encontrado"}
        src = await self.engine(uid)
        de = (rows[0].get("nome") or (rows[0].get("email") or "").split("@")[0] or "usuário")[:60]
        keys = self.share_filter(list(USER_KEYS), True)
        await self.db.insert("config_offers", {"de_user": uid, "para_user": pf.user_id, "de_nome": de, "parte": "toda a configuração (copiada no Admin)",
                                               "valores": {k: getattr(src.cfg, k) for k in keys}, "status": "pendente"})
        got = await self.db.select("config_offers", {"de_user": uid, "para_user": pf.user_id, "status": "pendente"}, order="criado_em.desc", limit=1)
        if not got:
            return {"error": "não consegui registrar a cópia"}
        r = await self.config_answer(pf, got[0]["id"], True, notify_sender=False)
        await audit(self.db, pf.user_id, "admin copiou configuração", f"toda a configuração de {de}")
        return r

    async def config_answer(self, pf, offer_id: int, accept: bool, notify_sender: bool = True) -> dict:
        rows = await self.db.select("config_offers", {"id": offer_id, "para_user": pf.user_id, "status": "pendente"})
        if not rows:
            return {"error": "convite não encontrado"}
        r = rows[0]
        applied = {}
        antes = {}
        if accept and r.get("tipo") == "traders":
            # 0.31.74: lista de traders — entra na lista "adicionados à mão" de quem aceitou (os que ela já tinha ficam)
            antes = {"_traders": list(pf.manual)}
            for w in (r.get("valores") or {}).get("_traders") or []:
                res = pf.add_manual(w)
                if not (res or {}).get("error"):
                    applied[w] = True
            await self.save_settings(pf)
            pf._emit(f"Traders de {r.get('de_nome')} adicionados: {len(applied)} carteira(s)")
        elif accept:
            vals = {k: v for k, v in (r.get("valores") or {}).items()
                    if k in self.share_filter([k], getattr(pf, "role", "user") == "admin")}
            antes = {k: getattr(pf.cfg, k, None) for k in vals}       # 0.31.31: para "ver o que mudou"
            applied, _ = pf.cfg.apply(vals)
            pf._cfg_why = f"aplicou a configuração de {r.get('de_nome') or 'outra conta'}"
            await self.save_settings(pf)
            pf._emit(f"Configuração de {r.get('de_nome')} aplicada: {r.get('parte')} ({len(applied)} opções)")
        upd = {"status": "aceita" if accept else "recusada", "respondido_em": datetime.now(timezone.utc).isoformat()}
        if accept:
            upd["antes"] = antes
        await self.db.update("config_offers", {"id": offer_id}, upd)
        # 0.31.23 (pedido do dono em 2026-10-27): quem compartilhou também é avisado (painel e Telegram, se ligado) e a
        # resposta fica no registro (audit_log) dos dois lados, com nomes; antes só avisava se o painel dele estivesse carregado.
        quem = "a pessoa"
        try:
            pr = await self.db.select("profiles", {"user_id": pf.user_id}, columns="nome,email")
            if pr:
                quem = (pr[0].get("nome") or (pr[0].get("email") or "").split("@")[0] or quem)[:60]
        except Exception:
            pass
        verbo = "aceitou e aplicou" if accept else "recusou"
        n = f" ({len(applied)} opções aplicadas)" if accept else ""
        await audit(self.db, pf.user_id, "aceitou configuração" if accept else "recusou configuração",
                    f"{r.get('parte')} de {r.get('de_nome') or r.get('de_user')}{n}")
        if not notify_sender:                          # cópia feita pelo admin: quem foi copiado não enviou convite
            return {"ok": True, "opcoes": len(applied)}
        await audit(self.db, r.get("de_user"), "convite de configuração aceito" if accept else "convite de configuração recusado",
                    f"{quem} {verbo}: {r.get('parte')}{n}")
        try:
            sender = await self.engine(r.get("de_user"))
            sender._emit(f"Configuração: {quem} {verbo} seu convite de configuração — {r.get('parte')}{n}.")
        except Exception as e:
            log.warning("aviso do convite não foi entregue: %s", str(e)[:120])
        return {"ok": True, "opcoes": len(applied)}


    def _step(self, etapa: str) -> None:
        self.__dict__.setdefault("boot_info", {})["etapa"] = etapa

    def boot_status(self) -> dict:
        """Para o /health, que é público: só o nome da etapa, o tempo e o tipo do erro, nunca a mensagem."""
        b = self.__dict__.get("boot_info") or {}
        if not b:
            return {}
        return {"etapa": b.get("etapa"), "carregando": bool(b.get("carregando")), "erro": b.get("erro"),
                "segundos": b.get("segundos") if b.get("segundos") is not None else round(time.time() - b.get("inicio", time.time()), 1)}

    async def boot(self) -> None:
        """Roda `start` em segundo plano. Se falhar, o servidor fica de pé dizendo onde parou, em vez de reiniciar sem parar."""
        t0 = time.time()
        self.boot_info = {"etapa": "começando", "inicio": t0, "carregando": True}
        try:
            await self.start()
            self.boot_info.update(etapa="pronto", segundos=round(time.time() - t0, 1), carregando=False)
        except Exception as e:
            self.boot_info.update(segundos=round(time.time() - t0, 1), erro=type(e).__name__, carregando=False, falhou=True)
            log.error("a subida parou em %s: %s", self.boot_info.get("etapa"), str(e)[:300])

    async def start(self) -> None:
        """Carrega todos os usuários (o bot copia mesmo com o painel fechado) e liga as tarefas."""
        self._step("contas")
        try:
            for r in await self.db.select("profiles", None, columns="user_id,bloqueado"):
                if r.get("bloqueado"):
                    self._blocked.add(r["user_id"])
                else:
                    await self.engine(r["user_id"])
        except Exception as e:
            log.warning("Não consegui carregar os usuários do Supabase: %s", str(e)[:160])
        # 0.32.591 (pedido do dono, 06/12: "retira o graduando… remova a limpeza e tudo o que está nela… boa performance"): só
        # carrega o que o BOOST, as Posições, o Histórico, as Carteiras e a Sala usam
        for nome, carga in (("chave compartilhada", self.refresh_shared_key), ("lista negra", self.load_blacklist),
                            ("boost da migração", self.load_bm)):
            self._step(nome)
            await carga()
        self._step("ligando o monitor")
        for pf in list(self.engines.values()):        # 0.31.62: nome de quem é copiado, para os avisos de quem copia
            lead = self.engines.get(getattr(pf, "follow_user", ""))
            if lead is not None:
                try:
                    lead._nome_cache = await self._nome(lead.user_id)
                except Exception:
                    pass
        self.running = True
        for pf in list(self.engines.values()):
            self._start_engine(pf)
        self._tasks.append(run_as("Gravação no banco", self.flush_loop()))
        self._tasks.append(run_as("Relatório do dia", self.daily_loop()))
        self._tasks.append(run_as("BOOST da migração", self.bm_loop()))      # 0.32.373: BOOST da migração
        self._tasks.append(run_as("Execução real", self.wallet_guard_loop()))   # 0.32.116: alerta de saída da carteira real
        self._tasks.append(run_as("Sistema", self.usage_loop()))          # 0.31.76: uso das APIs
        self._tasks.append(run_as("Dormant", self.dormant_autosell_loop()))   # 0.32.404: venda automática do Dormant
        self._tasks.append(run_as("Dormant", self.dormant_tg_loop()))     # 0.32.329: alertas do Dormant no Telegram
        if getattr(self, "arquivo", None) is not None:                     # 0.32.225: histórico no Postgres da VPS
            self._tasks.append(run_as("Sistema", self.arquivo_loop()))
        self._tasks.append(run_as("Sistema", self.config_watch_loop()))
        from .monitor import SharedMonitor
        self.monitor = SharedMonitor(self)
        self.monitor.start()

    async def stop(self) -> None:
        if self.monitor:
            self.monitor.stop()
        for t in self._tasks:
            t.cancel()
        for pf in self.engines.values():
            if getattr(pf, "_real_task", None):
                pf._real_task.cancel()
        for pf in list(self.engines.values()):
            try:
                await pf.store.flush()
                if not (self.__dict__.get("boot_info") or {}).get("carregando"):
                    await self.save_auto(pf)
            except Exception:
                pass

    # ------------------------------------------------------------------ gestão de usuários (admin)
    async def unload(self, uid: str) -> None:
        """Tira o motor do usuário da memória (conta bloqueada): para de copiar e a fila real é cancelada."""
        self._blocked.add(uid)                         # antes da trava: cargas em andamento já enxergam o bloqueio
        async with self._locks.setdefault(uid, asyncio.Lock()):
            pf = self.engines.pop(uid, None)
        if pf is None:
            return
        self._stop_engine(pf)
        try:
            await pf.store.flush()
            await self.save_auto(pf)
        except Exception:
            pass

    def user_stats(self, uid: str) -> dict | None:
        pf = self.engines.get(uid)
        if pf is None:
            return None
        w, rw = pf.wallet(), pf.wallet(real=True)
        return {"loaded": True, "copy_enabled": bool(pf.cfg.pump_copy_enabled), "real_enabled": bool(pf.cfg.pump_real_enabled),
                "followed": len(pf.followed), "open": w["open"], "trades": w["count"], "pnl_sol": w["pnl_sol"],
                "win_rate": w["win_rate"], "real_open": rw["open"], "real_trades": rw["count"], "real_pnl_sol": rw["pnl_sol"],
                "keys": pf.keys.configured(), "wallet": bool(pf.sol_wallet and pf.sol_wallet.keypair),
                "db_error": pf.store.last_error, "db_queue": len(pf.store._q)}

    async def admin_users(self) -> list[dict]:
        out = []
        for p in await self.db.select("profiles", None, order="criado_em.asc"):
            uid = p["user_id"]
            out.append({"user_id": uid, "email": p.get("email"), "nome": p.get("nome"), "avatar_url": p.get("avatar_url"),
                        "role": p.get("role") or "user", "bloqueado": bool(p.get("bloqueado")),
                        "criado_em": p.get("criado_em"), "ultimo_acesso": p.get("ultimo_acesso"),
                        "stats": self.user_stats(uid)})
        return out

    async def admin_update_user(self, admin_id: str, uid: str, body: dict) -> dict:
        rows = await self.db.select("profiles", {"user_id": uid})
        if not rows:
            return {"error": "usuário não encontrado"}
        prof, done = rows[0], []
        self._prof_cache.pop(uid, None)
        who = prof.get("email") or uid[:8]
        if "role" in body:
            role = body["role"]
            if role not in ("admin", "user"):
                return {"error": "categoria inválida"}
            if role != prof.get("role"):
                if role == "user":
                    admins = await self.db.select("profiles", {"role": "admin"}, columns="user_id")
                    if len(admins) <= 1:
                        return {"error": "precisa existir pelo menos um admin"}
                await self.db.update("profiles", {"user_id": uid}, {"role": role})
                loaded = self.engines.get(uid)
                if loaded is not None:
                    loaded.role = role
                    if role != "admin":
                        loaded.cfg.pump_ex_auto_on = False
                        await self.save_settings(loaded)
                done.append(f"categoria → {'admin' if role == 'admin' else 'usuário'}")
                if role == "user" and prof.get("role") == "admin":
                    await self.refresh_shared_key()
        if "bloqueado" in body:
            blk = bool(body["bloqueado"])
            if blk and uid == admin_id:
                return {"error": "você não pode bloquear a própria conta"}
            if blk and prof.get("role") == "admin" and "role" not in body:
                return {"error": "tire a categoria admin antes de bloquear"}
            if blk != bool(prof.get("bloqueado")):
                await self.db.update("profiles", {"user_id": uid}, {"bloqueado": blk})
                if blk:
                    await self.unload(uid)
                else:
                    self._blocked.discard(uid)
                    await self.engine(uid)
                done.append("conta BLOQUEADA (parou de copiar)" if blk else "conta desbloqueada")
        if body.get("real_off"):
            pf = self.engines.get(uid)
            if pf is not None and pf.cfg.pump_real_enabled:
                pf.cfg.pump_real_enabled = False
                pf._emit("[PUMP REAL] execução real DESLIGADA pelo administrador")
                await self.save_settings(pf)
            done.append("execução real desligada")
        if not done:
            return {"ok": True, "changed": []}
        txt = "; ".join(done)
        await audit(self.db, admin_id, "admin: alterou usuário", f"{who}: {txt}")
        if uid != admin_id:
            await audit(self.db, uid, "alterado pelo administrador", txt)
        log.info("Admin alterou usuário %s…: %s", uid[:8], txt)
        return {"ok": True, "changed": done}

    def admin_status(self) -> dict:
        m = self.market
        return {"users_loaded": len(self.engines), "uptime_s": round(time.time() - self.started_at),
                "real_allowed": self.real_allowed,
                "real_on": sum(1 for p in self.engines.values() if p.cfg.pump_real_enabled),
                "monitor": {"rpc": {k: m.rpc_status.get(k) for k in ("ws", "error", "subs", "parsed", "notifs",
                                                                       "tx_errors", "price_at", "price_error", "rpc_ok_t", "rpc_err", "rpc_err_t")},
                            "pumpportal": {k: m.status.get(k) for k in ("ws", "error", "new_tokens")},
                            "jupiter": m.jup.status if m.jup else None, "sol_usd": m.sol_usd,
                            "tokens": len(m.tokens), "wallets_seen": len(m.wallets)},
                "shared_st_key": bool(self.shared_st_key),
                "system_keys": {k: bool(self.system_keys.get(k)) for k in SYSTEM_NAMES},
                "arquivo": self.arquivo.status() if getattr(self, "arquivo", None) is not None else {"ligado": False},
                "db_errors": [{"user": uid[:8] + "…", "error": p.store.last_error, "queued": len(p.store._q)}
                              for uid, p in self.engines.items() if p.store.last_error or len(p.store._q) > 50]}
