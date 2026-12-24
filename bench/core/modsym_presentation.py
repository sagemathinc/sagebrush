"""First calls in ms, minimum of three fresh processes per column.

From the root with this checkout's wheel installed, after running in engine
cargo build --release -p sagebrush-modsym --example farey.
Sage mode runs under CPython, using the same Python presentation as the CLI.
SAGE_PYTHON can name the interpreter of a Sage 10.10 environment.
"""
import os
from pathlib import Path
import subprocess
import sys
import tempfile

LEVELS = [3000, 3002, 4002, 5000, 5077, 8000, 20000, 389, 997, 2310, 4096, 2187, 1728]
PRIMES = {389, 997, 5077}
NATIVE = "engine/target/release/examples/farey"

# Each black box times itself, with imports and an unrelated warmup excluded.
# Keep the measured region the same in the two Python dialects and Sage.
PROGRAM = """import sys
sys.tracebacklimit = 0
try:
    import time
    {setup}
    for n in {levels}:
        try:
            a = time.time()
            m = {init}
            {basis}
            b = time.time()
            h = {matrix}
            c = time.time()
            print("ROW", n, {dim}, (b-a)*1000, (c-b)*1000)
            m = None
            h = None
        except Exception as e:
            print(type(e).__name__, str(e))
except Exception as e:
    print(type(e).__name__, str(e))
"""


def run(cmd, native=False):
    env = os.environ.copy()
    if cmd[0] == env.get("SAGE_PYTHON"):
        env["PATH"] = str(Path(cmd[0]).parent) + os.pathsep + env["PATH"]
    r = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, text=True, env=env)
    rows = {}
    errors = []
    for line in r.stdout.splitlines():
        if not native and not line.startswith("ROW "):
            errors.append(line)
            continue
        n, dim, *ms = line.removeprefix("ROW ").split()
        if int(n) != 11:
            rows[int(n)] = (int(dim), *map(float, ms))
    if r.returncode or set(rows) != set(LEVELS):
        raise RuntimeError(f"{Path(cmd[0]).name} missing rows {set(LEVELS)-set(rows)} {errors}")
    return rows


def measure(name, cmd, **args):
    print("Timing", name, file=sys.stderr, flush=True)
    with tempfile.TemporaryDirectory() as tmp:
        if args:
            script = Path(tmp) / "measure.py"
            script.write_text(PROGRAM.format(levels=[11]+LEVELS, **args))
            cmd = [*cmd, str(script)]
        samples = []
        for _ in range(3):
            samples.append(run(cmd, not args))
            print(name, "sample", len(samples), samples[-1], file=sys.stderr, flush=True)
    result = {}
    for n in LEVELS:
        assert len({s[n][0] for s in samples}) == 1
        result[n] = [min(col) for col in zip(*(s[n] for s in samples))]
        print(name, n, *result[n], file=sys.stderr, flush=True)
    return result


def main():
    sage = [os.environ["SAGE_PYTHON"]] if "SAGE_PYTHON" in os.environ else ["sage", "-python"]
    common = dict(setup="pass", init="ModularSymbols(n,2,1)", basis="m.basis()",
                  matrix="m.hecke_matrix(2)", dim="m.dimension()")
    native = measure("Rust", [NATIVE, "11", *map(str, LEVELS)])
    mode = measure("mode", [sys.executable], **dict(common, setup="from sagebrush.sage import ModularSymbols", dim="h.nrows()"))
    js = measure("sagejs", ["sagejs", "--sage"], **dict(common, basis="pass"))
    pari = measure("PARI", sage, setup="from sage.all import pari\n    pari.allocatemem(256000000, 16000000000, silent=True)",
                   init="pari.msinit(n,2,1)", basis="pass", matrix="pari.mshecke(m,2)", dim="h.nrows()")
    ref = measure("Sage", sage, **dict(common, setup="from sage.all import ModularSymbols",
                                      init="ModularSymbols(n,2,1,use_cache=False)"))
    print("|N|dim|Farey space|Farey T2|Presentation|Mode basis|Mode T2|sagejs space|sagejs T2|PARI init|PARI T2|Sage 10.10 basis|Sage 10.10 T2|")
    print("|" + "---:|"*13)
    failed = []
    for n in LEVELS:
        dim, *values = native[n]
        for other in [mode, js, pari, ref]:
            assert other[n][0] == dim, (n, other[n][0], dim)
            values.extend(other[n][1:])
        print(f"|{n}|{dim}|" + "|".join(f"{x:.2f}" for x in values) + "|")
        if n not in PRIMES and (values[0] > 1.5*js[n][1] or values[1] > 2*js[n][2]):
            failed.append(n)
    if failed:
        sys.exit(f"Composite levels over the time gate: {failed}")


if __name__ == "__main__":
    main()
