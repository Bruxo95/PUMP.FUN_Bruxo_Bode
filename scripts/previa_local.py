"""Painel rodando no PC com dados INVENTADOS, para ver as telas sem publicar nada (pedido do dono em 2026-11-29).

Usa o servidor de verdade com o banco falso dos testes: sem Supabase, sem internet, sem monitor e sem execução real.
Entra sozinho como um admin de mentira. Escuta só em 127.0.0.1.

Uso:  ~/.venvs/pump-fun-testes/Scripts/python scripts/previa_local.py   →  http://127.0.0.1:8765/app
"""
from __future__ import annotations

import base64
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import httpx  # noqa: E402
import jwt  # noqa: E402
from anyio.from_thread import start_blocking_portal  # noqa: E402
from fastapi.responses import HTMLResponse, Response  # noqa: E402

SB = "https://previa.supabase.co"
SECRET = "segredo-so-da-previa-local-" + "x" * 20
UID = "11111111-1111-1111-1111-111111111111"
PORT = 8765

os.environ.update({"SUPABASE_URL": SB, "SUPABASE_ANON_KEY": "anon-da-previa", "SUPABASE_SERVICE_ROLE_KEY": "previa-sem-banco",
                   "APP_ENCRYPTION_KEY": base64.b64encode(os.urandom(32)).decode(), "PUMP_REAL_ALLOWED": "false"})

from app.api import create_app  # noqa: E402
from app.auth import Auth  # noqa: E402
from app.crypto import SecretBox  # noqa: E402
from app.hub import PumpHub  # noqa: E402
from app.settings import ServerConfig  # noqa: E402
from tests.fakes import FakeREST  # noqa: E402


def dados(db: FakeREST) -> None:
    agora = datetime.now(timezone.utc)
    iso = lambda m: (agora - timedelta(minutes=m)).isoformat()          # noqa: E731
    moedas = [("SAPO", 12.4, "alvo: BOOST chegou a 80%"), ("ONDA", -6.1, "stop de perda"), ("CAFE", 41.0, "stop móvel: caiu do pico"),
              ("LUA", 4.2, "tempo máximo no token"), ("MILHO", -8.3, "stop de perda"), ("PIPOCA", 27.5, "alvo: BOOST chegou a 80%")]
    for i, (s, pct, why) in enumerate(moedas):
        mint = (s + "Mint").ljust(44, "1")
        db.tables["pump_trades"].append({"id": f"t{i}", "user_id": UID, "real": False, "fechada_em": iso(20 + i * 47), "data": {
            "symbol": s, "mint": mint, "wallet": "manual", "origem": "boostmig", "auto": "BOOST da migração", "sol_in": 0.1,
            "sol_out": round(0.1 * (1 + pct / 100), 6), "pnl_sol": round(0.001 * pct, 6), "pnl_pct": pct, "fees_sol": 0.0018,
            "gross_sol": round(0.001 * pct + 0.0018, 6), "price_in": 1e-7, "price_out": 1e-7 * (1 + pct / 100), "reason": why,
            "hold_s": 60 + i * 35, "opened_at": iso(23 + i * 47), "closed_at": iso(20 + i * 47)}})
    if not os.environ.get("PREVIA_SEMPOS"):    # 0.32.596: PREVIA_SEMPOS=1 = sem posição aberta (Sala mostra os tokens em análise)
      db.tables["pump_positions"].append({"id": "p1", "user_id": UID, "real": False, "data": {
        "symbol": "BISCOITO", "mint": "BiscoitoMint".ljust(44, "1"), "wallet": "manual", "origem": "boostmig", "auto": "BOOST da migração",
        "sol_in": 0.1, "tokens": 1000000, "tokens_left": 1000000, "price_in": 1e-7, "price_now": 1.238e-7, "proceeds": 0.0,
        "fees_sol": 0.001, "opened_at": iso(2), "open_t": time.time() - 100, "best_pct": 31.0, "worst_pct": -2.0, "bm_tipo": "curva"}})
    if os.environ.get("PREVIA_REAL"):          # uma compra "REAL" de mentira, só para ver o aviso do layout A
        db.tables["pump_positions"].append({"id": "r1", "user_id": UID, "real": True, "data": {
            "symbol": "PUDIM", "mint": "PudimMint".ljust(44, "1"), "wallet": "manual", "origem": "boostmig", "auto": "BOOST da migração",
            "sol_in": 0.1, "tokens": 1000000, "tokens_left": 1000000, "price_in": 1e-7, "price_now": 1.12e-7, "proceeds": 0.0,
            "fees_sol": 0.001, "opened_at": iso(1), "open_t": time.time() - 60, "bm_tipo": "ativo", "bm_prog": 12}})
        db.tables["pump_feed"].append({"id": 1, "user_id": UID, "at": iso(5), "data": {"at": iso(5), "action": "REAL falhou", "real": True,
            "symbol": "PUDIM", "mint": "PudimMint".ljust(44, "1"), "reason": "exemplo da prévia: saldo insuficiente"}})


def montar():
    db = FakeREST()
    db.add_user(UID, "voce@exemplo.com", "Previa")
    dados(db)
    cfg = ServerConfig()
    http = httpx.AsyncClient(transport=httpx.MockTransport(lambda req: httpx.Response(404)))
    hub = PumpHub(cfg, http, db, SecretBox(cfg.encryption_key))
    app = create_app(hub, Auth(SB, cfg.supabase_anon_key, http, SECRET), cfg)
    if os.environ.get("PREVIA_BOOST"):        # um token em análise no BOOST, só para ver o cartão (botão Comprar etc.)
        b0 = hub.bm.on_migration({"mint": "GeLatoMint".ljust(44, "1"), "pool": "pump-amm", "symbol": "GELATO"}, time.time() - 40)
        b0["symbol"] = "GELATO"
        _n = time.time()
        hub.market.rpc_status["rpc_ok_t"] = _n           # 0.32.595: prévia com o RPC lendo
        b0.update({"buys_m5": 84, "sells_m5": 51, "top10_pct": 28.4, "trend_pct": 6.2, "drawdown_pct": 3.1, "dev_n": 1, "creator": "DevGeLato".ljust(44, "1"),
                   "serie": [[i * 2, 2e-7 * (1 + 0.004 * i * (1 if i % 7 else -2))] for i in range(20)],
                   "buys_hist": [[_n - 40 + i * 2, 30 + i * 3, 20 + i * 2] for i in range(20)]})
        for k, (sy, extra) in enumerate([("MOCHI", {"buys_m5": 12, "sells_m5": 30, "dev_scam": {"why": "exemplo da prévia"}}), ("TAPIOCA", {"buys_m5": 40, "sells_m5": 22, "safety_ok": True})]):
            bx = hub.bm.on_migration({"mint": (sy[:3] + "Mint").ljust(44, "1"), "pool": "pump-amm", "symbol": sy}, time.time() - 70 - k * 30)
            bx.update({"symbol": sy, "creator": ("Dev" + sy[:3]).ljust(44, "1"), "dev_n": 2 + k, **extra})
        hub.market.tokens["GeLatoMint".ljust(44, "1")] = {"price": 2e-7, "symbol": "GELATO", "mcap_sol": 200.0, "last_t": time.time() + 86400}

    token = jwt.encode({"sub": UID, "email": "voce@exemplo.com", "aud": "authenticated", "role": "authenticated",
                        "iss": SB + "/auth/v1", "exp": int(time.time()) + 7 * 86400, "user_metadata": {"full_name": "Previa"}},
                       SECRET, algorithm="HS256")
    stub = ("try{sessionStorage.setItem('pf_hub','x')}catch(e){};"          # admin: pula a escolha de rede
            "window.supabase={createClient:function(){return{auth:{getSession:async function(){return{data:{session:{access_token:'"
            + token + "'}}}},signOut:async function(){},signInWithOAuth:async function(){return{}}}}}};")

    @app.middleware("http")
    async def previa(request, call_next):
        if request.url.path == "/previa/login.js":
            return Response(stub, media_type="application/javascript")
        resp = await call_next(request)
        if request.url.path in ("/app", "/sala") and resp.status_code == 200:   # troca o login do Google pelo da prévia
            body = b"".join([c async for c in resp.body_iterator]).decode("utf-8")
            if '<script src="https://cdn.jsdelivr.net/npm/@supabase' not in body:
                return HTMLResponse(body, headers={k: v for k, v in resp.headers.items() if k.lower() not in ("content-length", "content-type")})
            a = body.index('<script src="https://cdn.jsdelivr.net/npm/@supabase')
            b = body.index("</script>", a) + len("</script>")
            body = body[:a] + '<script src="/previa/login.js"></script>' + body[b:]
            head = {k: v for k, v in resp.headers.items() if k.lower() not in ("content-length", "content-type")}
            return HTMLResponse(body, headers=head)
        return resp

    return app


def servir(app) -> None:
    """Servidor pequeno com a biblioteca padrão: o ambiente de testes não tem o uvicorn e nada é instalado para a prévia."""
    with start_blocking_portal() as portal:
        cli = httpx.AsyncClient(transport=httpx.ASGITransport(app=app, raise_app_exceptions=False), base_url=f"http://127.0.0.1:{PORT}")

        class Pedido(BaseHTTPRequestHandler):
            def _ir(self):
                body = self.rfile.read(int(self.headers.get("content-length") or 0))
                head = {k: v for k, v in self.headers.items() if k.lower() not in ("host", "connection", "accept-encoding")}

                async def go():
                    return await cli.request(self.command, self.path, headers=head, content=body)
                r = portal.call(go)
                self.send_response(r.status_code)
                for k, v in r.headers.items():
                    if k.lower() not in ("content-length", "transfer-encoding", "connection", "strict-transport-security"):
                        self.send_header(k, v)
                self.send_header("content-length", str(len(r.content)))
                self.end_headers()
                self.wfile.write(r.content)

            do_GET = do_POST = do_PUT = do_DELETE = _ir

            def log_message(self, *a):
                pass

        print(f"Prévia em http://127.0.0.1:{PORT}/app", flush=True)
        ThreadingHTTPServer(("127.0.0.1", PORT), Pedido).serve_forever()


if __name__ == "__main__":
    servir(montar())
