"""Run from a built tree. SAGE points to the installed Sage 10.10 launcher."""
import argparse
import json
import os
import re
import select
import shutil
import subprocess as sp
import tempfile
import threading
import time
from concurrent.futures import ThreadPoolExecutor
from contextlib import contextmanager
from pathlib import Path

from gen import ROOT, generate, render
from registry import OPS

PINS = dict(LC_ALL="C.UTF-8", TZ="UTC", OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1", SAGE_NUM_THREADS="1")
END = b"end | None | None\n"
SERVER = Path(__file__).with_name("oracle_server.sage")
TIMEOUT = 20


def receive(pipe, suffix, timeout):
    until = time.monotonic() + timeout
    data = bytearray()
    while not data.endswith(suffix):
        if not select.select([pipe], [], [], max(0, until - time.monotonic()))[0]:
            raise TimeoutError("Oracle did not respond")
        chunk = os.read(pipe.fileno(), 65536)
        if not chunk:
            raise RuntimeError("Oracle exited before completing a response")
        data.extend(chunk)
    return data.decode().splitlines()


def parse(lines, program):
    rows = {}
    for row in lines:
        label, sep, value = row.partition(" | ")
        if sep and label in program and re.fullmatch(r"SKIP|ERR \w+|.* \| .+", value):
            if label in rows:
                raise ValueError("Duplicate label")
            rows[label] = value
    if rows.keys() != program.keys():
        raise ValueError("Missing result labels")
    return rows


@contextmanager
def oracle(pin=None):
    with tempfile.TemporaryDirectory() as home:
        path = shutil.copy(SERVER, home)
        proc = sp.Popen([os.environ["SAGE"], path], cwd=home, env=dict(os.environ, HOME=home),
                        stdin=sp.PIPE, stdout=sp.PIPE, stderr=sp.DEVNULL)
        try:
            banner, = receive(proc.stdout, b"\n", 90)
            valid = re.fullmatch(r"pin \| SageMath version 10\.10, .* \| 3\.12\.\d+ .*", banner)
            if not valid or (pin and banner != pin):
                raise RuntimeError("Unexpected oracle version")

            def run(program):
                proc.stdin.write((json.dumps(render(program)) + "\n").encode())
                proc.stdin.flush()
                lines = receive(proc.stdout, END, TIMEOUT + 5)
                if any(x.startswith("server | ERR ") for x in lines):
                    raise RuntimeError("Oracle program failed or timed out")
                return parse(lines, program)

            yield banner, run
        finally:
            proc.kill()
            proc.wait()
            proc.stdin.close()
            proc.stdout.close()


def brush(program, tree=ROOT):
    with tempfile.TemporaryDirectory() as home:
        path = Path(home, "case.sage")
        path.write_text(render(program, cli=True))
        try:
            p = sp.run(["node", "dist/src/cli.js", "--sage", path], cwd=tree,
                       env=dict(os.environ, HOME=home), stdout=sp.PIPE, stderr=sp.DEVNULL,
                       timeout=TIMEOUT, text=True)
            lines = p.stdout.splitlines()
            fault = "EnginePanic" if p.returncode else None
        except sp.TimeoutExpired as e:
            lines = (e.stdout or b"").decode(errors="ignore").splitlines()
            fault = "Timeout"
        if fault:
            # A terminated program has one fault, not a case per unexecuted line.
            done = {line.partition(" | ")[0] for line in lines}
            missing = [k for k in program if k not in done]
            if not missing:
                raise RuntimeError("CLI failed after completing the program")
            lines.append(f"{missing[0]} | ERR {fault}")
            program = {k: s for k, s in program.items() if k not in missing[1:]}
        rows = parse(lines, program)
        return rows, [x.split()[1] for x in lines if x.startswith("refused ")]


PYCLASS = re.compile(r"<class '([\w.]+)'>")
# Library classes that behave alike for an operation (same methods and values), checked
# against Sage 10.10; any other class difference is a parent difference.  (Integer factor's
# IntegerFactorization is not listed: Sagebrush's Factorization lacks .unit(), #15489 review.)
EQUIVALENT_CLASSES = {
    "poly.factor": {frozenset({"sage.structure.factorization.Factorization",
                               "_sage_poly.PolyFactorization"})},
}


def same_but_class_name(op, a, b):
    """Both parents are Python classes that this operation's allowlist pairs as equivalent."""
    x, y = PYCLASS.fullmatch(a), PYCLASS.fullmatch(b)
    return bool(x and y) and frozenset({x.group(1), y.group(1)}) in EQUIVALENT_CLASSES.get(op, ())


def parts(row):
    """(display, exact components, equality marker, parent) of a value row."""
    value, parent = row.rsplit(" | ", 1)
    eq = ""
    if value.endswith(" | equal"):
        value, eq = value[:-len(" | equal")], "equal"
    display, _, exact = value.partition(" | exact=")
    return display, exact, eq, parent


def regression(ref, got, base, op=None):
    """Each component that matched the reference at the base (the parent also when the base's
    parent was an allowlisted equivalent) is an independent gate; a process fault always is."""
    if base is None or got in (ref, base):
        return False
    if got in ("ERR EnginePanic", "ERR Timeout"):
        return True
    if "SKIP" in (ref, got, base):
        return False
    if got.startswith("ERR "):
        return True
    if ref.startswith("ERR ") or base.startswith("ERR "):
        return ref == base
    r, h, b = parts(ref), parts(got), parts(base)
    if any(hc != rc == bc for rc, hc, bc in zip(r[:3], h[:3], b[:3])):
        return True
    same = r[3] == b[3] or same_but_class_name(op, r[3], b[3])
    return same and h[3] != b[3]


def compare(seed, run, pin, head=None, area=None):
    group, program, fixture = generate(seed, area)
    ref = run(program)
    actual, refused = brush(program, head or ROOT)
    master = brush(program)[0] if head else ref
    diff = [k for k in actual if actual[k] != ref[k] and (not head or regression(ref[k], actual[k], master.get(k), program[k].op))]
    leaks = []
    if diff:
        with oracle(pin) as (_, fresh):
            one = fresh(program)
        two, flags = brush(program, head or ROOT)
        base = brush(program)[0] if head else one
        leaks = [k for k in diff if (one[k], two.get(k), k in flags, base.get(k)) !=
                 (ref[k], actual[k], k in refused, master[k])]
    return dict(seed=seed, area=group, fixture=fixture, sage=ref, brush=actual, refused=refused,
                cases=[k for k in diff if k not in leaks], leaks=leaks)


def commit(tree):
    return sp.check_output(["git", "rev-parse", "HEAD"], cwd=tree, text=True).strip()


def checkpoint(path):
    """Read complete JSON records, discarding a partially transferred final line."""
    if path.exists():
        with path.open("rb+") as f:
            while line := f.readline():
                if not line.endswith(b"\n"):
                    f.truncate(f.tell() - len(line))
                    break
                yield json.loads(line)


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("out", type=Path)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--count", type=int, default=1000)
    ap.add_argument("--workers", type=int, default=1)
    ap.add_argument("--area", choices=OPS)
    ap.add_argument("--head", type=Path, help="second built checkout for a regression gate")
    ap.add_argument("--commit", help="revision of a staged git archive")
    ap.add_argument("--rate", type=float, default=0, help="spot price in dollars/hour")
    ap.add_argument("--seen", type=Path, help="previous signature counts (JSON)")
    ap.add_argument("--resume", action="store_true")
    args = ap.parse_args()
    os.environ.update(PINS)
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    start = time.time()
    if args.workers < 1 or args.count < 1:
        ap.error("workers and count must be positive")
    with oracle() as (pin, _):
        info = dict(pin=pin, env=PINS, seed=args.seed, count=args.count, area=args.area,
                    master=args.commit or commit(ROOT), head=commit(args.head) if args.head else None)
    provenance = out / "provenance.json"
    if args.resume:
        saved = json.loads(provenance.read_text())
        start = saved.pop("start")
        if info != saved:
            raise RuntimeError("Provenance changed")
    else:
        with provenance.open("x") as f:
            json.dump(dict(info, start=start), f, indent=2)
    seeds = range(args.seed, args.seed + args.count)
    results = out / "results.jsonl"
    done = {row["seed"] for row in checkpoint(results)} if args.resume else set()
    todo = iter([i for i in seeds if i not in done])

    lock = threading.Lock()

    def worker(_):
        with oracle(pin) as (_, run):
            for seed in todo:
                row = compare(seed, run, pin, args.head, args.area)
                with lock:
                    stream.write(json.dumps(row) + "\n")

    if len(done) < len(seeds):
        with results.open("a", buffering=1) as stream, ThreadPoolExecutor(args.workers) as pool:
            list(pool.map(worker, range(min(args.workers, len(seeds) - len(done)))))
    from triage import report
    report(args, info, start)


if __name__ == "__main__":
    main()
