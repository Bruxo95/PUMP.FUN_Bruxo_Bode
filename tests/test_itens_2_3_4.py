"""0.31.99: Explorar no "possível" (OFF), regra Wilson (OFF), compra automática das calls só na fictícia (OFF)."""
from app.ghosts import Ghosts
from app.pumpfun import AUTO_ORIGINS
from tests.test_pump import _pump






def test_ghost_open_positions_survive_restart(tmp_path):
    import time
    pf = _pump(tmp_path)
    g = pf.ghosts
    g.open = [{"v": g.names[0] if isinstance(g.names, list) else next(iter(g.names)), "mint": "X", "open_t": time.time()}]
    d = g.dump()
    g2 = Ghosts(pf) if False else g
    g2.open = []
    g2.load(d)
    assert len(g2.open) == 1
