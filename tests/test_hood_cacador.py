"""0.32.484: Caçador de explosões da Robinhood, só em sombra (caso Super Iguana, 27/11/2026)."""
import asyncio
import time

from app import hoodhunt as H
from app.hood import T_INIT, WETH, ZERO

POOL = "0x" + "ab" * 32
TOKEN = "0xba1a2d9783ebe2b76493c5c12eb9813a0e062843"
HOOK = "0x339138b2b4b217753d7453552778865343a82145"


def _w(n):
    return format(n, "064x")


def init_log(c0=ZERO, c1=TOKEN, fee=0, hook=HOOK, sqrt=2 ** 96, block=100):
    t = lambda a: "0x" + "0" * 24 + a[2:]
    return {"topics": [T_INIT, POOL, t(c0), t(c1)], "data": "0x" + _w(fee) + _w(60) + "0" * 24 + hook[2:] + _w(sqrt) + _w(0),
            "blockNumber": hex(block), "transactionHash": "0xcafe"}


class W:
    head, head_t, block_s, eth_usd, arquivo = 100, 1000.0, 0.1, 3000.0, None

    async def fill_names(self, tokens):
        return None

    class copier:
        meta = {}

        @staticmethod
        async def check_token(tk):
            return {"ok": True, "venda_travada": False}


def tr(t, side, eth, amount, wallet, pool=POOL):
    return {"t": t, "side": side, "eth": eth, "amount": amount, "wallet": wallet, "pool": pool, "quote": "ETH", "fee": None, "token": TOKEN}


def test_parse_init_eth_pool_and_hook_flags():
    p = H.parse_init(init_log(), 1000.0)
    assert p["token"] == TOKEN and p["fee"] == 0 and p["px_ini"] == 1.0
    # 0x…2145: afterSwapReturnDelta (bit 2) ligado, como o pool do SI
    assert "depois da troca muda o valor" in p["hook_flags"]
    assert H.parse_init(init_log(c0=WETH), 1.0)["token"] == TOKEN
    usdg = "0x5fc5360d0400a0fd4f2af552add042d716f1d168"
    assert H.parse_init(init_log(c0=TOKEN, c1=usdg), 1.0) is None       # par em dólar: fora


def test_entries_marks_and_results():
    p = H.parse_init(init_log(hook=ZERO), 1000.0)
    p["px_ini"] = 0.000001
    H.on_trade(p, tr(1010, "buy", 0.001, 1000, "0x1"))                  # 1ª compra: entrada A no preço 0,000001
    assert p["a"]["px"] == 0.000001 and p["b"] is None
    for i in range(2, 6):
        H.on_trade(p, tr(1010 + i, "buy", 0.02, 10000, "0x%d" % i))     # preço 0,000002, 5 compradores, 0,081 ETH
    assert p["c"] and p["b"] is None                                    # B espera a conferência das travas
    p["checks"] = {"lp": "contrato", "ruins": []}
    H.on_trade(p, tr(1020, "buy", 0.02, 10000, "0x6"))
    assert p["b"]["px"] == 0.000002
    H.on_trade(p, tr(1030, "buy", 0.1, 1000, "0x7"))                    # pico 0,0001 = 100× a entrada A
    H.on_trade(p, tr(2000, "sell", 0.02, 1000, "0x7"))                  # depois cai para 0,00002
    assert H.marks(p, 1010 + 3601)
    assert p["a"]["m"]["1"] == 0.00002
    r1 = H.result(p["a"], "1", 3000.0)
    assert abs(r1 - (0.10 * 20 - 0.10 - 2 * H.GAS_ETH * 3000)) < 1e-9   # 20× sem taxa de pool (hook zero, fee 0)
    assert H.result(p["a"], "x100", 3000.0) > 9.8                        # o pico passou de 100×: vendeu no alvo (menos o gás)
    assert H.result(p["a"], "x5", 3000.0) > 0.35
    assert H.result(p["b"], "24", 3000.0) is None                        # marca de 24 h ainda aberta


def test_rug_and_honeypot_value_zero():
    hu = H.Hunter(W())
    hu.note_init([init_log(hook=ZERO)])
    p = hu.pools[POOL]
    hu.on_trade(tr(1001, "buy", 0.001, 1000, "0x1"))
    ml = lambda d: {"topics": ["0x", POOL, "0x"], "data": "0x" + _w(0) + _w(0) + (_w(d) if d >= 0 else _w(2 ** 256 + d)) + _w(0), "blockNumber": hex(100)}
    hu.note_liq([ml(1000)])
    hu.note_liq([ml(-600)])
    assert p["rug_t"] and "liquidez tirada" in H.traps(p)
    H.marks(p, p["a"]["t"] + 3601)
    assert p["a"]["m"]["1"] == 0.0
    assert H.result({"px": 1.0, "m": {"1": 5.0}, "fee": 0.01}, "1", 3000.0, hp=True) < -0.099


def test_study_and_state_without_arquivo():
    hu = H.Hunter(W())
    hu.note_init([init_log(hook=ZERO)])
    hu.pools[POOL]["px_ini"] = 0.000001
    hu.on_trade(tr(1001, "buy", 0.001, 1000, "0x1"))
    hu.on_trade(tr(1002, "buy", 1.0, 1000, "0x2"))                      # 1000× do início
    st = hu.state(7, now=1100)
    assert st["sombra"] is True and st["status"]["com_troca"] == 1
    assert st["estudo"]["explosoes"][0]["x_pico"] >= 100
    assert st["agora"][0]["a"]["x_pico"] == 1000.0
    asyncio.run(hu.save())                                              # sem arquivo: não grava e não quebra


def test_pool_without_trade_leaves_and_closed_goes_to_done():
    hu = H.Hunter(W())
    hu.note_init([init_log(hook=ZERO)])
    hu.pools[POOL]["t"] = 0
    asyncio.run(hu.tick())
    assert POOL not in hu.pools
    hu.note_init([init_log(hook=ZERO)])
    hu.on_trade(tr(1001, "buy", 0.001, 1000, "0x1"))
    hu.pools[POOL]["t"] = time.time() - 26 * 3600                       # já passou da janela + 24 h
    asyncio.run(hu.tick())
    assert POOL not in hu.pools and hu.done and hu.done[0]["fechado"]


# ------------------------------------------------------------------ 0.32.489 (pedido do Bruxo, áudio de 27/11)
def test_grade_alvo_ou_stop_o_que_vier_primeiro():
    p = H.parse_init(init_log(hook=ZERO), 1000.0)
    p["px_ini"] = 0.000001
    H.on_trade(p, tr(1010, "buy", 0.001, 1000, "0x1"))                  # entrada A no preço 0,000001
    H.on_trade(p, tr(1020, "buy", 0.0016, 1000, "0x2"))                 # +60%: tocou o alvo de 50%
    H.on_trade(p, tr(1030, "sell", 0.0004, 1000, "0x2"))                # −60%: tocou os stops de 20, 30 e 50%
    h = p["a"]["h"]
    assert h["u50"] == 1020 and "u100" not in h and h["d30"] == 1030 and "d70" not in h
    gas = 2 * H.GAS_ETH * 3000
    assert abs(H.grid_result(p, p["a"], 50, 30, 3000.0) - (0.10 * 1.5 - 0.10 - gas)) < 1e-9     # alvo veio antes
    assert abs(H.grid_result(p, p["a"], 100, 30, 3000.0) - (0.10 * 0.7 - 0.10 - gas)) < 1e-9    # alvo nunca veio: stop
    assert H.grid_result(p, p["a"], 100, 70, 3000.0) is None            # nenhum dos dois e a marca de 24 h ainda aberta
    g = H.grid([p], 1100, 7, 3000.0, "a")
    assert g["entradas"] == 1 and g["melhores"][0]["alvo_pct"] == 50
    # 0.32.491: combinações com o mesmo resultado viram um grupo, com as entradas que contaram
    g0 = g["grupos"][0]
    assert g0["sugerida"][1] == 50 and len(g0["combos"]) >= 1 and g0["itens"][0]["saida"] == "alvo +50%"
    assert len({(x["resultado_usd"], x["n"], x["acerto"]) for x in g["grupos"]}) == len(g["grupos"])
    assert "_rows" not in g["melhores"][0]
    assert len(g["tabela"]["linhas"]) == len(H.GRID_UP)
    p["a"].pop("h")
    assert H.grid([p], 1100, 7, 3000.0, "a")["entradas"] == 0           # entrada antiga, sem as marcas: fora da grade


def test_entrada_nova_avisa_a_copia_para_comprar_na_ficticia():
    vistos = []

    class W2(W):
        class copier:
            meta = {}

            @staticmethod
            def cz_entry(p, k):
                vistos.append(k)

    hu = H.Hunter(W2())
    hu.note_init([init_log(hook=ZERO)])
    hu.on_trade(tr(1001, "buy", 0.001, 1000, "0x1"))
    hu.on_trade(tr(1002, "buy", 0.001, 1000, "0x1"))                    # a mesma entrada não avisa de novo
    assert vistos == ["a"]


def test_ficticia_do_cacador_sai_pelo_alvo_stop_e_tempo_dela():
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    b = hoodcopy.Book("u", {"slip_pct": 0, "gas_eth": 0, "cz_eth": 0.003, "eth_por_compra": 0.05, "stop_pct": 10})
    t = time.time()
    tr_ = {"wallet": "cacador", "token": TOKEN, "t": t, "tx": None, "eth": None, "amount": 0}
    p = b.buy(tr_, 0.000001, t, key, "cacador")
    assert p and p["eth_in"] == 0.003 and p["aba"] == "cacador"         # usa o valor do Caçador, não o da cópia
    p["cz"] = {"entrada": "B", "alvo": 100.0, "stop": 50.0, "max_h": 2.0}
    assert b.on_price(TOKEN, 0.00000085, t + 5) == []                   # −15%: o stop geral (10%) não vale para o Caçador
    r = b.on_price(TOKEN, 0.0000021, t + 10)
    assert r and r[0]["motivo"] == "Caçador: alvo +100%" and r[0]["cz"]["alvo"] == 100.0
    p2 = b.buy({**tr_, "token": "0x" + "cd" * 20}, 0.000001, t, key, "cacador")
    p2["cz"] = {"entrada": "B", "alvo": 100.0, "stop": 50.0, "max_h": 2.0}
    assert b.timeouts(t + 3600) == [] and b.timeouts(t + 7201)[0]["motivo"] == "tempo máximo de 2 h"


def test_desligar_a_copia_dos_top_traders_so_na_ficticia():
    from app import hoodcopy
    w = "0x" + "11" * 20
    b = hoodcopy.Book("u", {"copia_traders": False})
    assert b.follows(w, True) is None and b.real_follows(w, True)       # a REAL continua com as regras dela
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    assert b.buy({"wallet": w, "token": TOKEN, "t": time.time(), "eth": 0.1, "amount": 1}, 0.000001, time.time(), key, "top") is None
    assert "desligada" in b.events[0]["motivo"]
    assert hoodcopy.clean_cfg({"cz_entrada": "x"})["cz_entrada"] == "b" and hoodcopy.clean_cfg({"cz_entrada": "C"})["cz_entrada"] == "c"
    assert hoodcopy.CFG_DEFAULT["cz_on"] is False and hoodcopy.CFG_DEFAULT["copia_traders"] is True


def test_entradas_do_cacador_com_o_resultado_de_cada_saida():
    """0.32.492 (pedido do dono: clicar em "Fechadas" e ver; Histórico com o Caçador A, B e C)."""
    p = H.parse_init(init_log(hook=ZERO), 1000.0)
    p["px_ini"] = 0.000001
    H.on_trade(p, tr(1010, "buy", 0.001, 1000, "0x1"))
    H.on_trade(p, tr(1020, "buy", 0.003, 1000, "0x2"))                  # 3× a entrada A
    L = H.entries([p], 1100, 7, 3000.0, "a")
    assert len(L) == 1 and L[0]["x_pico"] == 3.0 and L[0]["r"]["x2"] > 0 and L[0]["r"]["24"] is None
    assert H.entries([p], 1100, 7, 3000.0, "b") == []


def test_a_b_e_c_ligam_separadas_e_cada_uma_compra_o_mesmo_token():
    """0.32.494 (pedido do dono: "poder desligar o A, B ou C"): cz_ents liga uma ou mais entradas; cada uma é uma posição à parte."""
    import asyncio as _a
    import types as _t
    from app import hoodcopy
    assert hoodcopy.clean_cfg({"cz_ents": "CxA"})["cz_ents"] == "ac"
    assert hoodcopy.clean_cfg({"cz_entrada": "c"})["cz_ents"] == "c"          # configuração antiga: a entrada escolhida continua ligada
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    b = hoodcopy.Book("u", {"cz_on": True, "cz_ents": "ac", "slip_pct": 0, "gas_eth": 0, "cz_sim_atraso_s": 0})   # 0 = preço do sinal (0.32.523)

    async def pk(pid, tk):
        return key

    async def fl():
        return None
    async def chk(tk):
        return {"ok": True}
    async def semrug(tk, lp=None):
        return None
    f = _t.SimpleNamespace(books={"u": b}, pool_key=pk, stat={}, flush=fl, check_token=chk, rcfg=lambda uid: {}, rug_check=semrug,
                           safe=_t.SimpleNamespace(cached=lambda tk: {"ok": True}))
    f._cz_sim_open = _t.MethodType(hoodcopy.Copier._cz_sim_open, f)
    hp = {"id": POOL, "token": TOKEN, "px": 0.000001, "t": time.time(), "x_ini": 1.0}
    for k in ("a", "b", "c"):
        _a.run(hoodcopy.Copier._cz_buy(f, hp, k))
    ws = sorted(p["wallet"] for p in b.pos.values())
    assert ws == ["cacador-a", "cacador-c"]                                  # B desligada: não comprou
    assert sorted(p["cz"]["entrada"] for p in b.pos.values()) == ["A", "C"]


def test_real_do_cacador_so_compra_com_a_chave_da_entrada_e_a_carteira_real_ligada():
    """0.32.495 (pedido do dono: "posso querer ligar somente a REAL"): cz_real_ents por entrada; a FICTÍCIA pode ficar desligada."""
    import asyncio as _a
    import types as _t
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    b = hoodcopy.Book("u", {"cz_on": False, "cz_ents": "", "cz_real_ents": "b", "slip_pct": 0, "gas_eth": 0})
    b2 = hoodcopy.Book("u2", {"cz_on": False, "cz_real_ents": "b"})
    pedidos, evs = [], []

    async def pk(pid, tk):
        return key

    async def fl():
        return None

    async def chk(tk):
        return {"ok": True}

    async def rbuy(uid, tr, px, k):
        pedidos.append((uid, tr["wallet"], tr["_cz"]["entrada"]))
    rcfgs = {"u": {"real_on": True}, "u2": {"real_on": False}}
    async def semrug(tk, lp=None):
        return None
    f = _t.SimpleNamespace(books={"u": b, "u2": b2}, pool_key=pk, stat={}, flush=fl, check_token=chk, _real_buy=rbuy, rug_check=semrug,
                           safe=_t.SimpleNamespace(cached=lambda tk: {"ok": True}),
                           rcfg=lambda uid: rcfgs[uid], rbook=lambda uid: _t.SimpleNamespace(ev=lambda *x: evs.append((uid, x[3], x[4]))),
                           _spawn=lambda c: _a.get_event_loop().run_until_complete(c) if False else _a.ensure_future(c))

    async def go():
        hp = {"id": POOL, "token": TOKEN, "px": 0.000001, "t": time.time(), "x_ini": 1.0}
        await hoodcopy.Copier._cz_buy(f, hp, "b")
        await hoodcopy.Copier._cz_buy(f, hp, "a")
        await _a.sleep(0)
    _a.run(go())
    assert pedidos == [("u", "cacador-b", "B")]                                 # só a B, só na REAL, só quem tem a REAL ligada
    assert not b.pos                                                           # a FICTÍCIA desligada não comprou
    assert any(uid == "u2" and "REAL está desligada" in m for uid, _, m in evs)
    assert hoodcopy.clean_cfg({"cz_real_ents": "zb"})["cz_real_ents"] == "b" and hoodcopy.CFG_DEFAULT["cz_real_ents"] == ""


def test_compra_sem_nome_ganha_o_nome_quando_ele_chega():
    """0.32.496 (caso MoonBoy, 28/11): a compra do Caçador saiu antes do nome do token e aparecia como "0xcbbb23"."""
    import types as _t
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    b = hoodcopy.Book("u", {"slip_pct": 0, "gas_eth": 0})
    p = b.buy({"wallet": "cacador-a", "token": TOKEN, "t": time.time(), "eth": None, "amount": 0}, 0.000001, time.time(), key, "cacador")
    b.trades.insert(0, {"token": TOKEN, "pnl_eth": 0.001})
    f = _t.SimpleNamespace(meta={TOKEN: {"nome": "MoonBoy", "simbolo": "MOONBOY"}})
    hoodcopy.Copier._fill_names(f, b)
    assert p["simbolo"] == "MOONBOY" and b.trades[0]["nome"] == "MoonBoy" and p["id"] in b.dirty_pos


def test_hold_no_alvo_vende_uma_parte_e_guarda_o_resto():
    """0.32.503 (pedido do dono: "nunca vender 100%, segurar 10% a 90% caso o token exploda")."""
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    b = hoodcopy.Book("u", {"slip_pct": 0, "gas_eth": 0, "cz_eth": 0.002, "cz_hold_on": True, "cz_hold_pct": 20})
    t = time.time()
    p = b.buy({"wallet": "cacador-a", "token": TOKEN, "t": t, "eth": None, "amount": 0}, 0.000001, t, key, "cacador")
    p["cz"] = {"entrada": "A", "alvo": 100.0, "stop": 50.0, "max_h": 1.0}
    r = b.on_price(TOKEN, 0.0000025, t + 10)                              # +150%: bateu o alvo
    assert r and r[0]["hold_pct"] == 20 and "guardou 20%" in r[0]["motivo"]
    assert abs(r[0]["eth_in"] - 0.0016) < 1e-9                              # o trade fechado é só dos 80% vendidos
    h = [x for x in b.pos.values() if x.get("hold")]
    assert len(h) == 1 and h[0]["aba"] == "hold" and abs(h[0]["eth_in"] - 0.0004) < 1e-9 and h[0]["hold_de"]["entrada"] == "A"
    assert b.on_price(TOKEN, 0.0000001, t + 20) == [] and b.timeouts(t + 999999) == []   # hold não tem stop nem tempo
    tr = b.sell(h[0], 1.0, 0.00001, t + 30, "vendido por você")
    assert tr and tr["hold"] == 20 and tr["pnl_eth"] > 0
    assert hoodcopy.clean_cfg({"cz_hold_pct": 95})["cz_hold_pct"] == 90 and hoodcopy.CFG_DEFAULT["cz_hold_on"] is False


def test_compra_do_cacador_nao_sai_em_honeypot():
    """0.32.503 (caso "pp", 28/11): a FICTÍCIA da entrada A comprou um honeypot. Agora a compra (FICTÍCIA e REAL) espera a conferência."""
    import asyncio as _a
    import types as _t
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    b = hoodcopy.Book("u", {"cz_on": True, "cz_ents": "a", "slip_pct": 0, "gas_eth": 0})

    async def pk(pid, tk):
        return key

    async def fl():
        return None

    async def chk(tk):
        return {"ok": False, "venda_travada": True, "why": "venda simulada reverteu"}
    f = _t.SimpleNamespace(books={"u": b}, pool_key=pk, stat={}, flush=fl, check_token=chk, rcfg=lambda uid: {},
                           safe=_t.SimpleNamespace(cached=lambda tk: {"ok": False, "venda_travada": True, "why": "venda simulada reverteu"}))
    _a.run(hoodcopy.Copier._cz_buy(f, {"id": POOL, "token": TOKEN, "px": 0.000001, "t": time.time(), "x_ini": 1.0}, "a"))
    assert not b.pos and "honeypot" in b.events[0]["motivo"]


def test_rug_pull_guarda_o_criador_e_nunca_mais_compra_dele():
    """0.32.504 (pedido do dono): quem criou o token e quem tinha a liquidez ficam bloqueados para sempre."""
    import asyncio as _a
    import types as _t
    from app import hoodcopy
    dev, lp = "0x" + "aa" * 20, "0x" + "bb" * 20

    async def devof(tk, now):
        return dev

    async def salva():
        return None
    f = _t.SimpleNamespace(rug={}, meta={TOKEN: {"simbolo": "PP"}}, _dev_of=devof, rug_save=salva, _lp_owner=lambda tk: lp, _rug_todo={})
    _a.run(hoodcopy.Copier._rug_mark(f, TOKEN, None))
    assert set(f.rug) == {dev, lp, TOKEN.lower()} and f.rug[dev]["papel"] == "criou o token" and f.rug[lp]["simbolo"] == "PP"
    assert "rug pull" in hoodcopy.Copier.rug_why(f, dev, None) and hoodcopy.Copier.rug_why(f, "0x" + "cc" * 20, None) is None



def test_saida_em_partes_do_cacador():
    """0.32.511 (pedido do dono, 28/11: "o pico chegou a +86% e só sai no alvo de 100%; quero sair 25%, 50%...")."""
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    cfg = {"slip_pct": 0, "gas_eth": 0, "cz_eth": 0.002, "cz_parc_on": True, "cz_parc_be": True,
           "cz_p1_pct": 50, "cz_p1_venda": 25, "cz_p2_pct": 25, "cz_p2_venda": 25, "cz_p3_pct": 200, "cz_p3_venda": 10}
    b = hoodcopy.Book("u", cfg)
    t = time.time()
    p = b.buy({"wallet": "cacador-a", "token": TOKEN, "t": t, "eth": None, "amount": 0}, 0.000001, t, key, "cacador")
    p["cz"] = {"entrada": "A", "alvo": 100.0, "stop": 50.0, "max_h": 1.0}
    tot = p["tokens"]
    assert hoodcopy.cz_steps(b.cfg) == [(25.0, 25.0), (50.0, 25.0), (200.0, 10.0)]
    assert b.on_price(TOKEN, 0.0000012, t + 1) == [] and p["tokens_left"] == tot   # +20%: nenhum degrau
    b.on_price(TOKEN, 0.0000013, t + 2)                                        # +30%: vende 25% da posição
    assert abs(p["tokens_left"] - tot * 0.75) < tot * 1e-6 and p["cz"]["parc_feito"] == [25.0]
    b.on_price(TOKEN, 0.0000013, t + 3)
    assert abs(p["tokens_left"] - tot * 0.75) < tot * 1e-6                     # o mesmo degrau não vende de novo
    b.on_price(TOKEN, 0.0000016, t + 4)                                        # +60%: mais 25% da posição
    assert abs(p["tokens_left"] - tot * 0.5) < tot * 1e-6 and p["id"] in b.pos
    r = b.on_price(TOKEN, 0.0000005, t + 5)                                    # voltou abaixo do empate: o resto sai
    assert r and "empate" in r[0]["motivo"] and p["id"] not in b.pos
    # desligado (padrão): nada muda
    assert hoodcopy.CFG_DEFAULT["cz_parc_on"] is False and hoodcopy.cz_steps(hoodcopy.clean_cfg({})) == []
    b2 = hoodcopy.Book("u", {"slip_pct": 0, "gas_eth": 0})
    q = b2.buy({"wallet": "cacador-a", "token": TOKEN, "t": t, "eth": None, "amount": 0}, 0.000001, t, key, "cacador")
    q["cz"] = {"entrada": "A", "alvo": 100.0, "stop": 50.0, "max_h": 1.0}
    assert b2.on_price(TOKEN, 0.0000016, t + 1) == [] and q["tokens_left"] == q["tokens"]
    assert hoodcopy.clean_cfg({"cz_p1_venda": 150})["cz_p1_venda"] == 100


def test_ficticia_do_cacador_entra_depois_do_atraso_no_preco_real():
    """0.32.523 (dono, 28/11: "por que a fictícia ganhou tanto?"): a FICTÍCIA entrava no preço do sinal; a REAL pagou até 38× mais."""
    import types as _t
    from app import hoodcopy
    key = [hoodcopy.ZERO, TOKEN, 0, 60, hoodcopy.ZERO]
    assert hoodcopy.CFG_DEFAULT["cz_sim_atraso_s"] == 45.0 and hoodcopy.clean_cfg({"cz_sim_atraso_s": 999})["cz_sim_atraso_s"] == 300
    hp = {"token": TOKEN, "px": 0.000001, "t": time.time()}
    tr = {"wallet": "cacador-a", "token": TOKEN, "t": time.time(), "tx": None, "eth": None, "amount": 0, "_auto": False}

    def run(quote, real_px=None):
        b = hoodcopy.Book("u", {"slip_pct": 0, "gas_eth": 0, "cz_eth": 0.0001, "cz_sim_atraso_s": 0.01})
        rb = _t.SimpleNamespace(pos={"r1": {"wallet": "cacador-a", "token": TOKEN, "px_in": real_px, "open_t": time.time()}} if real_px else {})
        f = _t.SimpleNamespace(books={"u": b}, real={"u": rb})

        async def entry_price(tr_, key_, px, eth=None):
            return quote, None

        async def flush():
            return None
        f.entry_price, f.flush = entry_price, flush
        for n in ("_cz_sim_open", "_cz_sim_late", "_align"):
            setattr(f, n, _t.MethodType(getattr(hoodcopy.Copier, n), f))
        asyncio.run(f._cz_sim_late([(b, b.cfg, 1.0)], dict(tr), hp, key, "A"))
        return b

    b = run(0.000003)                                              # o preço subiu 3× no atraso
    p = next(iter(b.pos.values()))
    assert abs(p["px_in"] - 0.000003) < 1e-12 and p["px_sinal"] == 0.000001 and p["subiu_no_atraso_pct"] == 200.0 and p["cz"]["entrada"] == "A"
    b = run(0.000003, real_px=0.00004)                             # a REAL já comprou: a FICTÍCIA fica no preço dela
    p = next(iter(b.pos.values()))
    assert abs(p["px_in"] - 0.00004) < 1e-12 and p.get("alinhado_real")
    b = run(None)                                                  # sem cotação (rug): não entra
    assert not b.pos and any("sem cotação" in e["motivo"] for e in b.events)
