"""0.32.538 (pedido do dono, 29/11: "mostrar quanto de memória usou, se foi para o pico, se aumentar memória ou processamento
ajudaria"): foto rápida do servidor na hora da compra REAL. Só lê arquivos do Linux (/proc), sem pacote novo e sem rede;
em outro sistema devolve só o que der (os testes rodam no Windows)."""
from __future__ import annotations

import os


def _kb(path: str, key: str) -> float | None:
    try:
        with open(path, encoding="ascii", errors="ignore") as f:
            for line in f:
                if line.startswith(key + ":"):
                    return float(line.split()[1])
    except OSError:
        return None
    return None


def snapshot() -> dict:
    out: dict = {"cpus": os.cpu_count() or 1}
    rss, hwm = _kb("/proc/self/status", "VmRSS"), _kb("/proc/self/status", "VmHWM")
    if rss is not None:
        out["mem_proc_mb"] = round(rss / 1024, 1)                 # memória do programa agora
    if hwm is not None:
        out["mem_pico_mb"] = round(hwm / 1024, 1)                 # o máximo que o programa já usou desde que subiu
    tot, disp = _kb("/proc/meminfo", "MemTotal"), _kb("/proc/meminfo", "MemAvailable")
    if tot:
        out["mem_total_mb"] = round(tot / 1024)
        if disp is not None:
            out["mem_usada_pct"] = round((tot - disp) / tot * 100, 1)   # memória da máquina em uso
    try:
        out["carga_1m"] = round(os.getloadavg()[0], 2)            # processos esperando CPU (média de 1 min)
    except (OSError, AttributeError):
        pass
    return out
