"""Run from this directory with the native build's venv active."""
import argparse
import datetime
import json
import math
import os
import statistics
import subprocess
import sys
from pathlib import Path

CLI = ["node", "--require", "./probe.cjs", "../../build/cli/pyjs.cjs"]


def matlab():
    # Use exactly the statements emitted by the CLI, outside of program
    # startup and error reporting. Global name lookups require global inputs.
    source = subprocess.check_output(CLI + ["--matlab", "--emit", "matlab.m"], text=True)
    prefix, body = source.split("try:\n", 1)
    code = prefix + """
def prepare(op, a, other, rhs):
    global A, B, b
    A, B, b = a, other, rhs
"""
    for i, (op, result) in enumerate(zip(["A*B", "chol", "lu", "solve"], ["C", "R", "L,U,P", "X"]), 1):
        end = f"    _L = {i+1}\n" if i < 4 else "    _m.end_program()"
        statement = body.split(f"    _L = {i}\n")[1].split(end)[0]
        code += f'    if op == "{op}":\n        def invoke():\n'
        code += "".join("        " + line + "\n" for line in statement.splitlines())
        code += f"            return {result}\n        return invoke\n"
    Path("w0_matlab.py").write_text(code)


def jobs(mode):
    if mode == "sage":
        yield "pyjs", CLI + ["--sage", "-c", "import run; run.main()"]
    else:
        yield "pyjs", CLI + ["run.py"]
    if mode != "matlab":
        yield "cpython", [sys.executable, "run.py"]


def metadata(base):
    import numpy
    import scipy
    from threadpoolctl import threadpool_info
    cpu = {}
    for line in Path("/proc/cpuinfo").read_text().split("\n\n")[0].splitlines():
        key, _, val = line.partition(":")
        if key.strip() in ("model name", "model", "cpu family"):
            cpu[key.strip()] = val.strip()
    return dict(base=base, cpu=cpu, node=subprocess.check_output(["node", "-v"], text=True).strip(),
                cpython=sys.version.split()[0], numpy=numpy.__version__, scipy=scipy.__version__,
                openblas=sorted({p["architecture"] for p in threadpool_info() if p["internal_api"] == "openblas"}),
                wasm_source=json.loads(Path("../../wasm/pins.json").read_text())["source"],
                unit="us", warmups=1, runs=5, sample_columns=["a", "b", "c", "bridge"],
                statistic=["median", "min", "max"])


def summarize(values):
    return [round(f(values), 3) for f in (statistics.median, min, max)]


def parse(log, expected):
    """The log's samples. expected maps each (operation, size) to the exact
    engine dispatches of one call, {} where it runs in Python alone."""
    samples = {}
    for line in log.read_text().splitlines():
        if line.startswith("FAIL"):
            raise ValueError(line)
        if line.startswith("W0 "):
            _, op, n, text = line.split(" ", 3)
            key = op, int(n)
            runs = json.loads(text)
            if key in samples or len(runs) != 5:
                raise ValueError(key)
            for a, b, c, calls, raw in runs:
                if calls != expected[key]:
                    raise ValueError((key, "dispatches", calls, "expected", expected[key]))
                if (bool(calls) != (a > 0) or c <= a or a+b > c+0.01 or
                        not all(math.isfinite(t) and t >= 0 for t in (a, b, c, raw))):
                    raise ValueError((key, "invalid sample"))
            samples[key] = runs
    if set(samples) != set(expected):
        raise ValueError((log.name, set(samples) ^ set(expected)))
    return samples


def records(mode, group, runtime, log):
    # An unlisted input must fail here: a lost dispatch would otherwise read
    # as an operation that never had one. The upstream packages have none.
    external = runtime == "cpython" and mode == "numeric"
    table = {} if external else json.loads(Path("dispatches.json").read_text())[runtime][mode]
    samples = parse(log, {(op, n): {} if external else table[op][str(n)]
                          for op, sizes, _, _ in group for n in sizes})
    for op, sizes, site, cause in group:
        for n in sizes:
            runs = samples[op, n]
            calls = runs[0][3]
            if "nd_gemm_part" in calls:
                site, cause = "numpy.ts:6605", "matmul layout and nd copies"
            a, b, c, _, raw = zip(*runs)
            kernel, public = map(statistics.median, (a, c))
            gap = public-kernel
            ratio = public/kernel if calls else None
            if n == sizes[0]:
                fixed = round(gap, 3)
            if external:
                route = "upstream"
            elif not calls:
                route = "Python"
            elif sum(calls.values()) > 1:
                route = "composite"
            else:
                route = "direct"
            yield dict(runtime=runtime, mode=mode, row=op, n=n, route=route, calls=calls,
                       a=summarize(a) if calls else None, b=summarize(b) if calls else None,
                       c=summarize(c), bridge=summarize(raw) if calls else None,
                       ratio=round(ratio, 5) if calls else None,
                       ceiling=round(1.5*ratio, 5) if calls else None,
                       transport_share=round(statistics.median(y/(z-x) for x, y, z in zip(a, b, c)), 5) if calls else None,
                       kernel_share=round(kernel/public, 5) if calls else None,
                       fixed_proxy=fixed, site=None if external else site,
                       cause="upstream package" if external else cause,
                       samples=[[round(t, 3) for t in (x, y, z, w)] for x, y, z, _, w in runs])


def table(rows):
    yield "# Public calls and engine dispatch"
    yield ""
    yield "Times in µs, shown as median [min, max] after one warm-up. N/A indicates no matching engine call."
    yield "T is paired median b/(c−a), K is a/c and F is c−a at the smallest size (c alone with no dispatch)."
    yield "Composite ratios use the sum of dispatched subcalls. See the benchmark README for boundaries."
    yield ""
    yield "| Runtime | Row | n | a | b | c | c/a | T | K | F | Route and attribution |"
    yield "|---|---|---:|---:|---:|---:|---:|---:|---:|---:|---|"

    def interval(s):
        return "N/A" if s is None else f"{s[0]:.4g} [{s[1]:.4g}, {s[2]:.4g}]"

    for r in rows:
        row = [r["runtime"], r["row"], str(r["n"])] + [interval(r[k]) for k in "abc"]
        if r["ratio"]:
            row += [f"{r['ratio']:.2f}", f"{r['transport_share']:.1%}", f"{r['kernel_share']:.1%}"]
        else:
            row += ["N/A"]*3
        site = " `" + r["site"] + "`" if r["site"] else ""
        row += [f"{r['fixed_proxy']:.4g}", r["route"] + " · " + r["cause"] + site]
        yield "| " + " | ".join(row) + " |"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base", help="source SHA for an archive without Git metadata")
    ap.add_argument("--logs", type=Path, default=Path("logs"))
    ap.add_argument("--summarize", action="store_true", help="reuse logs from this same machine and build")
    ap.add_argument("--date", default=str(datetime.date.today()))
    args = ap.parse_args()
    if not args.summarize and len(os.sched_getaffinity(0)) != 1:
        ap.error("pin to one CPU so nd_gemm_part performs the full product")
    base = args.base or subprocess.check_output(["git", "rev-parse", "HEAD"], text=True).strip()
    args.logs.mkdir(parents=True, exist_ok=True)
    env = dict(os.environ, PYTHONPATH="../../engine/target/w0", SAGEBRUSH_ENGINE="wasm",
               OPENBLAS_NUM_THREADS="1", RAYON_NUM_THREADS="1")
    rows = []
    for mode, group in json.loads(Path("rows.json").read_text()).items():
        for runtime, cmd in jobs(mode):
            log = args.logs / f"{runtime}-{mode}.log"
            if not args.summarize:
                print(log.name, flush=True)
                if mode == "matlab":
                    matlab()
                with log.open("w") as f:
                    subprocess.run(cmd + [mode, "5"], stdout=f, env=env, check=True)
            rows.extend(records(mode, group, runtime, log))
    dest = Path("results") / args.date
    dest.mkdir(parents=True, exist_ok=True)
    header = json.dumps(metadata(base), indent=2)
    lines = ",\n".join("    " + json.dumps(row) for row in rows)
    (dest / "results.json").write_text(header[:-2] + ',\n  "rows": [\n' + lines + "\n  ]\n}\n")
    (dest / "table.md").write_text("\n".join(table(rows)) + "\n")
    print(len(rows), "validated rows")


if __name__ == "__main__":
    main()
