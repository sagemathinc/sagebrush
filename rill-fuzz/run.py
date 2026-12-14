"""Run generated programs in isolated working directories and compare results."""
import argparse
import hashlib
import json
import os
import re
import shlex
import signal
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from gen import dataflow, operations, render, units
from triage import compare, normalize

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "rill-tests"))
from oracle import ENV, PRELUDE

TIMEOUT = 20
CELLS = Path(__file__).with_name("cells.py").read_text()
READY = r'cat(sprintf("#rf-ready %.6f\n", as.numeric(Sys.time())), file=stderr())' + "\n"
MAPS = "cat(readLines('/proc/self/maps'), sep='\\n')\n"


def execute(cmd, source, reference=False, pinned=None):
    with tempfile.TemporaryDirectory() as tmp:
        cwd = Path(tmp) / "work"
        cwd.mkdir()
        side = Path(tmp) / "provenance.json"
        env = dict(os.environ, **ENV, OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
        if reference:
            env["RILL_PROV"] = str(side)
            if pinned:
                maps = Path(tmp) / "maps"
                env["RILL_MAPS"] = str(maps)
                source = 'writeLines(readLines("/proc/self/maps"), Sys.getenv("RILL_MAPS"))\n' + source
            source = PRELUDE + READY + source
        wall = time.time()
        start = time.monotonic()
        p = subprocess.Popen(cmd, cwd=cwd, env=env, start_new_session=True,
                             stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
        timeout = False
        try:
            stdout, stderr = p.communicate(source.encode(), timeout=TIMEOUT)
        except subprocess.TimeoutExpired:
            timeout = True
            os.killpg(p.pid, signal.SIGKILL)
            stdout, stderr = p.communicate()
        seconds = time.monotonic() - start
        # Snapshot both engines only after exit, including buffered writes.
        files = {}
        for path in sorted(cwd.rglob("*"), key=str):
            if path.is_file() and not path.is_symlink():
                with path.open("rb") as data:
                    files[str(path.relative_to(cwd))] = {
                        "size": path.stat().st_size, "sha256": hashlib.file_digest(data, "sha256").hexdigest()}
        stdout = stdout.decode(errors="backslashreplace")
        stderr = stderr.decode(errors="backslashreplace")
        ready = re.match(r"#rf-ready ([0-9.]+)\n", stderr)
        startup = None
        if ready:
            startup = float(ready[1]) - wall
            stderr = stderr[ready.end():]
        result = dict(stdout=stdout, stderr=stderr, normalized=normalize(stderr), files=files,
                      status=p.returncode, timeout=timeout, seconds=seconds,
                      startup=startup, execution=seconds-startup if startup is not None else None)
        if reference:
            prov = json.loads(side.read_text()) if side.exists() else None
            if not timeout and (not prov or not re.match(r"R version 4\.5\.3\b", prov["R.version.string"])):
                raise ValueError("missing oracle provenance or R version other than 4.5.3")
            if pinned and not timeout:
                check_maps(maps.read_text(), pinned)
            result["provenance"] = prov
        return result


def check_maps(text, prefix):
    required = {"libc.so.6", "libm.so.6", "LC_CTYPE"}
    found = set()
    for line in text.splitlines():
        fields = line.split(maxsplit=5)
        if len(fields) < 6:
            continue
        path = Path(fields[5].removesuffix(" (deleted)"))
        if path.name in required:
            if not path.is_absolute() or not path.resolve().is_relative_to(prefix.resolve()):
                raise ValueError(f"unpinned {path.name}")
            found.add(path.name)
    if required - found:
        raise ValueError(f"missing mappings: {sorted(required - found)}")


def pairs(items, parser):
    result = {}
    for item in items:
        name, sep, value = item.partition("=")
        if not sep or not name or not value or name in result:
            parser.error("expected distinct NAME=VALUE arguments")
        result[name] = value
    return result


def arguments(shrinking=False):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--out", type=Path, required=True)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--rscript", type=Path)
    if not shrinking:
        mode.add_argument("--rill-only", action="store_true")
    else:
        parser.add_argument("--until", type=int, help="stop starting shrink attempts at this Unix time")
    parser.add_argument("--rill", action="append", required=True, metavar="NAME=CMD")
    parser.add_argument("--rill-commit", action="append", default=[], metavar="NAME=SHA")
    parser.add_argument("--provenance-check", action="store_true")
    parser.add_argument("--pinned-prefix", type=Path)
    parser.add_argument("-j", type=int, default=1)
    args = parser.parse_args()
    args.commits = pairs(args.rill_commit, parser)
    args.engines = {k: shlex.split(v) for k, v in pairs(args.rill, parser).items()}
    if set(args.commits) - set(args.engines) or args.j < 1:
        parser.error("check engine names and worker count")
    args.oracle = [str(args.rscript.resolve()), "--vanilla", "-"] if args.rscript else None
    args.out.mkdir(parents=True, exist_ok=True)
    if args.provenance_check:
        if not args.oracle or not args.pinned_prefix or args.commits.keys() != args.engines.keys():
            parser.error("pinned runs need --rscript, --pinned-prefix and a commit per engine")
        probe = execute(args.oracle, MAPS, True)
        if probe["status"] or probe["timeout"]:
            parser.error("oracle maps probe failed")
        check_maps(probe["stdout"], args.pinned_prefix)
        args.provenance = probe["provenance"]
    return args


def evaluate(args, body, seed, engines=None):
    source = render(body)
    prefix = args.pinned_prefix if args.provenance_check else None
    ref = execute(args.oracle, source, True, prefix) if args.oracle else None
    steps = list(units(body))
    ops = [op for op, _ in steps]
    script = "statements = " + json.dumps([line for _, line in steps], ensure_ascii=False) + "\n" + CELLS
    outputs, diffs, first, views = {}, {}, {}, {}
    for name in engines or args.engines:
        # Use the same CLI in Python mode to drive Rill's prompt API.
        cmd = [arg for arg in args.engines[name] if arg not in ("--rill", "--r")]
        outputs[name] = execute(cmd, script)
        diffs[name], first[name], views[name] = compare(ref, outputs[name], ops, dataflow(body))
    return dict(seed=seed, source=source, body=body, ops=operations(body), reference=ref,
                engines=outputs, diff=diffs, first_difference=first, statements=views,
                commits=args.commits, maps_checked=args.provenance_check)


def batch(args, tasks, worker, filename):
    # Publish only a complete run, never a partial set after a failed pin.
    path = args.out / filename
    pending = path.with_suffix(".partial")
    with pending.open("w") as stream, ThreadPoolExecutor(args.j) as pool:
        for row in pool.map(worker, tasks):
            print(json.dumps(row), file=stream)
    pending.replace(path)


def main():
    args = arguments()
    paths = sorted(args.input.glob("*.R"))
    if not paths:
        raise SystemExit("no programs")
    seeds = [json.loads(p.with_suffix(".ast.json").read_text())["seed"] for p in paths]

    def worker(path):
        ast = json.loads(path.with_suffix(".ast.json").read_text())
        if render(ast["body"]) != path.read_text(encoding="utf-8"):
            raise ValueError(f"stale AST for {path.name}")
        return evaluate(args, ast["body"], ast["seed"])

    batch(args, paths, worker, "results.jsonl")
    (args.out / "provenance.json").write_text(json.dumps(dict(
        commits=args.commits, seed_range=[min(seeds), max(seeds)], count=len(seeds),
        reference=getattr(args, "provenance", None), maps_checked=args.provenance_check), indent=2) + "\n")


if __name__ == "__main__":
    main()
