"""VM timings, from the installed wheel. Run with the name of one
benchmark and optionally N and sign, e.g. 'new 3000 0'. Repeat in fresh
processes. 'old' uses the elimination switch and the original dimension
and split computations. 'lazy' measures the operator polynomial before
any request for a Manin basis. 'sage' and 'js' use the reference CLIs.
"""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

LEVELS = [(n, 1) for n in (389, 997, 3000, 3002, 4002, 5000, 8000, 2310, 4096, 20000)] + [(3000, 0)]

# Separate the potentially expensive operations so that a long polynomial
# does not hide the time to construct a matrix.
STEPS = {
    "old": ["m = ModularSymbols(n,2,s)", "m.basis()", "h = m.hecke_matrix(2)"],
    "new": ["m = ModularSymbols(n,2,s)", "m.basis()", "h = m.hecke_matrix(2)"],
    "old_dim": ["m = ModularSymbols(n,2,s)", "m.dimension()"],
    "new_dim": ["m = ModularSymbols(n,2,s)", "m.dimension()"],
    "old_cusp": ["m = ModularSymbols(n,2,s)", "len(m._split()[0])"],
    "new_cusp": ["m = ModularSymbols(n,2,s)", "m.cuspidal_submodule().dimension()"],
    "lazy": ["m = ModularSymbols(n,2,s)", "m.T(2).charpoly()", "m.basis()", "h = m.hecke_matrix(2)"],
    "js": ["m = ModularSymbols(n,2,s)", "h = m.hecke_matrix(2)"],
    "sage": ["m = ModularSymbols(n,2,s,use_cache=False)", "m.basis()", "h = m.hecke_matrix(2)"],
}
for route in ("old", "new"):
    STEPS[route+"_poly"] = STEPS[route] + ["h.charpoly()"]


def measure(name, levels):
    setup = "from sagebrush.sage import ModularSymbols"
    cmd = [sys.executable]
    if name.startswith("old"):
        setup += """
    import _sage_modsym as ms
    init = ms.Space.__init__
    def old(self, n, k, s):
        init(self, n, k, s, _eliminate=True)
    ms.Space.__init__ = old
    def dimension(self):
        if self._dim is None:
            self._dim = len(self._hecke(2)) - 1
        return self._dim
    ModularSymbols.dimension = dimension"""
    if name == "sage":
        setup = "from sage.all import ModularSymbols"
        cmd = [os.environ["SAGE_PYTHON"]] if "SAGE_PYTHON" in os.environ else ["sage", "-python"]
    if name == "js":
        setup = "pass"
        cmd = ["sagejs", "--sage"]
    env = os.environ.copy()
    if cmd[0] == env.get("SAGE_PYTHON"):
        env["PATH"] = str(Path(cmd[0]).parent) + os.pathsep + env["PATH"]
    lines = []
    for i, step in enumerate(STEPS[name]):
        lines.extend([step, f"t{i+1} = time.time()"])
    program = "\n            ".join(lines)
    values = ", ".join(f"(t{i+1}-t{i})*1000" for i in range(len(STEPS[name])))
    with tempfile.TemporaryDirectory() as tmp:
        path = Path(tmp) / "time_space.py"
        path.write_text(f"""import sys
sys.tracebacklimit = 0
try:
    import time
    {setup}
    for n,s in {[(11,1)]+levels}:
        try:
            t0 = time.time()
            {program}
            print("ROW", n, s, {values}, flush=True)
            m = None
            h = None
        except Exception as e:
            print(type(e).__name__, str(e))
except Exception as e:
    print(type(e).__name__, str(e))
""")
        samples = {k: [] for k in levels}
        for _ in range(3):
            with subprocess.Popen([*cmd, str(path)], stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=env) as proc:
                for line in proc.stdout:
                    print(name, line.rstrip(), file=sys.stderr, flush=True)
                    if line.startswith("ROW "):
                        _, n, s, *times = line.split()
                        if int(n) != 11:
                            samples[int(n), int(s)].append(list(map(float, times)))
            if proc.returncode:
                raise RuntimeError(proc.returncode)
        for k, rows in samples.items():
            if len(rows) != 3:
                raise RuntimeError((name, k, len(rows)))
            print(name, *k, *(f"{min(col):.3f}" for col in zip(*rows)), flush=True)


if __name__ == "__main__":
    measure(sys.argv[1], [tuple(map(int, sys.argv[2:]))] if len(sys.argv) > 2 else LEVELS)
