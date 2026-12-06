"""Consultas do servidor (0.32.379, pedido do dono: "focar a API no BOOST e desativar as consultas dos outros").

Uma chave liga/desliga para cada laço de consulta de fundo. Vale para o SERVIDOR TODO (os laços são compartilhados por
todos os usuários): o valor é o do admin que mudou por último na tela (`_ov_user`), igual aos filtros do Jev Trade e às
regras do BOOST. Ninguém mudou = ligada (comportamento de antes).

Desligar um laço para as CONSULTAS dele (APIs de fora). Não mexe em posições abertas: o preço e os stops delas seguem
no laço de preços, que não tem chave aqui.
"""
from __future__ import annotations

import time

# (opção, nome na tela, o que para quando desliga)
LOOPS = [
    ("pump_q_boost", "BOOST da migração", "migrações, leitura do DEV e da trava de venda e cotação de cada token que migrou (PumpPortal, Helius, Jupiter)"),
    ("pump_q_boost_novos", "BOOST · tokens novos (curva)", "busca dos tokens recém-criados com volume (DexScreener a cada 8 s) e as leituras deles (DEV, trava, cotação Jupiter, topo/dump): o BOOST não entra em token novo"),
    ("pump_q_boost_ativo", "BOOST · BOOST ativo (migrou, janela aberta)", "leituras dos tokens nos ~5 min depois da migração (DEV, trava de venda, cotação Jupiter, compras × vendas): o BOOST não entra nas migrações"),
    ("pump_q_boost_migrou", "BOOST · depois do BOOST (migraram)", "acompanhamento de topo e dump dos tokens que migraram, do fim do BOOST até 30 min (DexScreener a cada 15 s): o histórico desses tokens fica com menos pontos"),
    ("pump_q_boost_fluxo", "BOOST · compras × vendas ao vivo (blockchain)", "contagem das compras e vendas pela blockchain (WebSocket do RPC do sistema) desde que o token entra no BOOST: volta a valer só a DexScreener, que demora para mostrar as compras"),
]
KEYS = [k for k, _, _ in LOOPS]
NOMES = {k: n for k, n, _ in LOOPS}

_src = None                 # função do hub que devolve {opção: (ligada, quem, quando)}
_cache: tuple[float, frozenset] = (0.0, frozenset())


def bind(fn) -> None:
    """O hub liga aqui a função que lê as chaves dos admins."""
    global _src, _cache
    _src, _cache = fn, (0.0, frozenset())


def off() -> frozenset:
    """Opções desligadas agora (lidas no máximo a cada 3 s)."""
    global _cache
    now = time.monotonic()
    if _src is not None and now - _cache[0] > 3:
        try:
            _cache = (now, frozenset(k for k, v in _src().items() if not v[0]))
        except Exception:
            _cache = (now, _cache[1])
    return _cache[1]


# 0.32.591 (pedido do dono, 06/12: "remova a limpeza e tudo o que está nela"): telas retiradas — as consultas delas ficam
# sempre DESLIGADAS, mesmo que uma conta antiga ainda tenha a chave ligada no banco
REMOVIDAS = frozenset({"pump_q_top", "pump_q_explorar", "pump_q_base", "pump_q_estudo", "pump_q_bruxo", "pump_q_jt", "pump_q_jev",
                       "pump_q_calls", "pump_q_raiox", "pump_q_elite", "pump_q_graduando"})


def on(key: str) -> bool:
    return key not in REMOVIDAS and key not in off()


def refresh() -> None:
    """Relê na próxima consulta (depois que alguém muda uma chave)."""
    global _cache
    _cache = (0.0, _cache[1])


def reset() -> None:
    """Testes: volta tudo ligado e esquece o hub."""
    bind(None)
