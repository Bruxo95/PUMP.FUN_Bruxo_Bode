"""Roda a suíte inteira no PC, do mesmo jeito que o job "testes" do GitHub Actions, ANTES do push.

Pedido do dono em 2026-11-28: o push das 0.32.512–0.32.523 quebrou no Actions por 1 teste que não rodou no PC
(não havia pytest aqui). Passando aqui, o job "testes" do Actions passa também (mesmos testes, sem internet).

Uso:  py scripts/testar_antes_do_push.py            (todos os testes + todas as telas no PC e no celular, ~9 min)
      py scripts/testar_antes_do_push.py tests/test_boostmig.py   (só alguns)

Ambiente: C:\\Users\\doug\\.venvs\\pump-fun-testes (fora do htdocs), com as versões exatas triadas de constraints.txt
(publicadas há 14 dias ou mais; só arquivos prontos). Se a pasta não existir, o script mostra como recriar e para:
instalar pacote continua exigindo o OK do dono.
"""
from __future__ import annotations

import os
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
VENV = Path.home() / ".venvs" / "pump-fun-testes"
PY = VENV / ("Scripts/python.exe" if os.name == "nt" else "bin/python")
PACOTES = "fastapi httpx websockets solders cryptography PyJWT tzdata pytest"


def main() -> int:
    if not PY.exists():
        print(f"Ambiente de testes não encontrado em {VENV}.")
        print("Para recriar (com o OK do dono): py -m venv " + str(VENV))
        print(f"  {PY} -m pip install --only-binary :all: --no-cache-dir -c constraints.txt {PACOTES}")
        return 2
    env = dict(os.environ, PYTHONUTF8="1")            # o Windows lê arquivo em cp1252; o Linux do Actions usa UTF-8
    args = sys.argv[1:] or []
    r = subprocess.run([str(PY), "-m", "pytest", "-q", "-p", "no:cacheprovider", *args], cwd=RAIZ, env=env)
    # 2026-11-29 (pedido do dono): toda tela no PC (1440 px) e no celular (390 px), sempre antes de enviar. Na 0.32.534 um
    # </div> a mais desmontou a tela do BOOST e só o pedaço novo tinha sido olhado.
    t = 0
    if not args:
        print("\nConferindo todas as telas no PC e no celular…")
        t = subprocess.run(["node", str(RAIZ / "scripts" / "conferir_telas.mjs")], cwd=RAIZ).returncode
    ok = r.returncode == 0 and t == 0
    print("\nOK: pode enviar." if ok else "\nFALHOU: corrija antes do push." + (" (telas)" if t else ""))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
