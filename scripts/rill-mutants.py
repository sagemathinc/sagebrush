#!/usr/bin/env python3
"""Replay the scoped Rill corpus against a fixed sample of AST mutations.

Build with pnpm run build and fetch the pinned WASM before running this on a
spot VM. The harness uses the built Sagebrush CLI and a temporary library copy.
It chooses up to one site per mutation kind per module with seed 0x52494c4c.
--module accepts a file name or stem, and --max limits the selected mutants.
Survivors are reported as data. Replay errors make the command fail.
"""
import argparse
import ast
from collections import Counter
from dataclasses import dataclass
from hashlib import sha256
from itertools import groupby
import json
import math
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SEED = 0x52494C4C
PARTITIONS = 4
FLIP = {
    ast.Eq: ast.NotEq, ast.NotEq: ast.Eq,
    ast.Lt: ast.GtE, ast.LtE: ast.Gt,
    ast.Gt: ast.LtE, ast.GtE: ast.Lt,
    ast.Is: ast.IsNot, ast.IsNot: ast.Is,
    ast.In: ast.NotIn, ast.NotIn: ast.In,
}
KINDS = ("comparison", "index-offset", "swap-arms", "drop-refusal", "constant")

# The partition tests also check fresh CLI processes for a fixed sample of cases.
# Batch files in one CLI process, retaining run_cases' fresh session per case.
# The baseline records each partition's imports and checks the recorded corpus.
# A mutant can stop at its first changed file outcome.
DRIVER = """\
import json, sys
sys.tracebacklimit = 0
try:
    import _rill
    results = []
    for file, cases, expected in json.load(open("cases.json")):
        current = _rill.run_cases(cases)
        if expected is None:
            results.extend(current)
        elif json.dumps(current) != json.dumps(expected):
            print(json.dumps({"file": file, "results": current}))
            break
    else:
        print(json.dumps({"results": results, "modules": list(sys.modules)}))
except Exception as exc:
    print(json.dumps({"error": type(exc).__name__ + ": " + str(exc)}))
"""


@dataclass(frozen=True)
class Mutant:
    module: str
    kind: str
    node: ast.AST
    replacement: ast.AST
    variant: int = 0

    @property
    def label(self):
        n = self.node
        return f"{self.module}:{n.lineno}:{n.col_offset + 1}:{self.kind}:{self.variant}"

    def render(self, source):
        # AST columns count UTF-8 bytes. Preserve everything outside the site.
        n = self.node
        lines = source.splitlines(keepends=True)
        start, end = n.lineno - 1, n.end_lineno - 1
        replacement = ast.unparse(self.replacement)
        if isinstance(n, ast.expr):
            replacement = f"({replacement})"
        else:
            if isinstance(n, ast.If) and lines[start][n.col_offset:].startswith(b"elif "):
                replacement = "el" + replacement
            replacement = replacement.replace("\n", "\n" + " " * n.col_offset)
        return b"".join((
            *lines[:start], lines[start][:n.col_offset], replacement.encode("utf-8"),
            lines[end][n.end_col_offset:], *lines[end + 1:],
        ))


def integer(node):
    return isinstance(node, ast.Constant) and type(node.value) is int


def candidates(module, tree):
    for n in ast.walk(tree):
        if isinstance(n, ast.Compare):
            for i, op in enumerate(n.ops):
                ops = n.ops.copy()
                ops[i] = FLIP[type(op)]()
                yield Mutant(module, "comparison", n, ast.Compare(n.left, ops, n.comparators), i)
        elif isinstance(n, ast.Subscript):
            # Only index arithmetic, including the components of a slice.
            parts = n.slice.elts if isinstance(n.slice, ast.Tuple) else (n.slice,)
            for part in parts:
                bounds = (part.lower, part.upper, part.step) if isinstance(part, ast.Slice) else (part,)
                for index in bounds:
                    if (isinstance(index, ast.BinOp) and isinstance(index.op, (ast.Add, ast.Sub))
                            and integer(index.right) and index.right.value >= 0):
                        offset = ast.Constant(index.right.value + 1)
                        yield Mutant(module, "index-offset", index, ast.BinOp(index.left, index.op, offset))
        elif isinstance(n, ast.If) and n.orelse:
            yield Mutant(module, "swap-arms", n, ast.If(n.test, n.orelse, n.body))
        elif isinstance(n, ast.IfExp):
            yield Mutant(module, "swap-arms", n, ast.IfExp(n.test, n.orelse, n.body))
        elif isinstance(n, ast.Raise) and isinstance(n.exc, ast.Call):
            fn = n.exc.func
            if ((isinstance(fn, ast.Name) and fn.id == "NotSupported")
                    or (isinstance(fn, ast.Attribute) and fn.attr == "NotSupported")):
                yield Mutant(module, "drop-refusal", n, ast.Pass())
        elif isinstance(n, ast.Constant):
            v = n.value
            if type(v) is bool:
                yield Mutant(module, "constant", n, ast.Constant(not v))
            elif type(v) is int:
                yield Mutant(module, "constant", n, ast.Constant(v + 1))
            elif type(v) is float and math.isfinite(v):
                yield Mutant(module, "constant", n, ast.Constant(math.nextafter(v, math.inf)))


def rank(mutant):
    return sha256(f"{SEED}:{mutant.label}".encode()).digest()


def sample(module, source):
    picked = {}
    for mutant in candidates(module, ast.parse(source, filename=module)):
        previous = picked.get(mutant.kind)
        if previous is None or rank(mutant) < rank(previous):
            picked[mutant.kind] = mutant
    return [picked[kind] for kind in KINDS if kind in picked]


def read_json(path):
    return json.loads(path.read_text(encoding="utf-8"))


def corpus():
    tests = ROOT / "rill-tests"
    known = read_json(tests / "KNOWN.json")["cases"]
    partitions = [[] for _ in range(PARTITIONS)]
    for file in read_json(tests / "SCOPE.json")["files"]:
        # Match partitionOf and case splitting in test/rill-corpus-run.ts.
        part = int(sha256(file.encode()).hexdigest()[:8], 16) % PARTITIONS
        inputs = re.split(r"(?m)^#-- (\S+)[^\n]*\n", (ROOT / file).read_text(encoding="utf-8"))
        recorded = read_json((ROOT / file).with_suffix(".out.json"))["cases"]
        if inputs[1::2] != [row["id"] for row in recorded]:
            raise ValueError(f"{file}: case IDs differ from their recording")
        for (cid, src), row in zip(zip(inputs[1::2], inputs[2::2]), recorded):
            key = f"{file}#{cid}"
            want = {"stdout": row["stdout"], "stderr": row["stderr"].removesuffix("Execution halted\n"),
                    "status": row["status"]}
            partitions[part].append((key, src.rstrip("\n") + "\n", want, known.get(key)))
    return partitions


def overlay(directory):
    for name in ("dist", "wasm", "node_modules", "packages"):
        (directory / name).symlink_to(ROOT / name, target_is_directory=True)
    lib = directory / "lib"
    lib.mkdir()
    for path in (ROOT / "lib").iterdir():
        if path.name == "_rill":
            shutil.copytree(path, lib / path.name, ignore=shutil.ignore_patterns("__pycache__"))
        else:
            (lib / path.name).symlink_to(path, target_is_directory=path.is_dir())
    return lib / "_rill"


def replay(directory, rows, timeout, expected=None):
    files = []
    for file, group in groupby(rows, lambda row: row[0].split("#", 1)[0]):
        cases = [(key, src) for key, src, _, _ in group]
        want = None if expected is None else [expected[key] for key, _ in cases]
        files.append((file, cases, want))
    (directory / "cases.json").write_text(json.dumps(files), encoding="utf-8")
    env = os.environ.copy()
    env.pop("RILL_KNOWN_UPDATE", None)
    env["SAGEBRUSH_NO_COMPILE_CACHE"] = "1"
    proc = subprocess.run(
        ["node", "--preserve-symlinks", "--preserve-symlinks-main", "dist/src/cli.js", "-c", DRIVER],
        cwd=directory, env=env, capture_output=True, encoding="utf-8", timeout=timeout,
    )
    if proc.returncode:
        raise RuntimeError(f"CLI exit {proc.returncode}: {proc.stderr.strip()[:400]}")
    if proc.stderr:
        return {"error": f"unexpected CLI stderr: {proc.stderr[:400]}"}
    try:
        return json.loads(proc.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError("CLI did not return a JSON replay") from exc


def check(rows, result):
    if "error" in result:
        return result["error"]
    got = result["results"]
    keys = [key for key, _, _, _ in rows]
    if [row["id"] for row in got] != keys:
        return "run_cases returned missing, extra or reordered results"
    for (key, _, want, known), row in zip(rows, got):
        outcome = {field: row[field] for field in ("stdout", "stderr", "status")}
        if known is None:
            if outcome != want:
                return f"{key}: differs from R"
        else:
            if outcome == want:
                return f"{key}: now exact"
            data = json.dumps(outcome, ensure_ascii=False, separators=(",", ":"))
            if sha256(data.encode("utf-8", "backslashreplace")).hexdigest() != known["sha256"]:
                return f"{key}: KNOWN outcome changed"
    return None


def baseline(directory, partitions, timeout):
    touched, expected = {}, {}
    for i, rows in enumerate(partitions):
        replayed = replay(directory, rows, timeout)
        problem = check(rows, replayed)
        if problem:
            raise RuntimeError(f"baseline partition {i + 1}: {problem}")
        expected.update((row["id"], row) for row in replayed["results"])
        for name in replayed["modules"]:
            if name == "_rill":
                touched.setdefault("__init__.py", []).append(i)
            elif name.startswith("_rill."):
                touched.setdefault(name.removeprefix("_rill.") + ".py", []).append(i)
    exact = sum(known is None for rows in partitions for _, _, _, known in rows)
    known = sum(len(rows) for rows in partitions) - exact
    print(f"Baseline: {exact} exact, {known} KNOWN across {PARTITIONS} partitions", flush=True)
    return touched, expected


def run_mutant(mutant, original, file, directory, rows, timeout, expected):
    changed = mutant.render(original)
    try:
        compile(changed, mutant.module, "exec")
    except SyntaxError as exc:
        return "ERROR", f"invalid mutation: {exc.msg}"
    if not rows:
        return "SURVIVED", "no partition loaded this module"
    file.write_bytes(changed)
    try:
        result = replay(directory, rows, timeout, expected)
        if "error" in result:
            return "KILLED", result["error"]
        if "file" in result:
            file_rows = [row for row in rows if row[0].startswith(result["file"] + "#")]
            return "KILLED", check(file_rows, result) or f"{result['file']}: run_cases result changed"
        return "SURVIVED", ""
    except subprocess.TimeoutExpired:
        return "TIMEOUT", f"replay exceeded {timeout} seconds"
    except (RuntimeError, ValueError, KeyError, TypeError) as exc:
        return "ERROR", str(exc)
    finally:
        file.write_bytes(original)


def main():
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--module", help="only this _rill module (stem or .py file name)")
    parser.add_argument("--max", type=int, metavar="N", help="run at most N selected mutants")
    parser.add_argument("--timeout", type=int, default=180, help="seconds per replay (default 180)")
    args = parser.parse_args()
    if (args.max is not None and args.max < 1) or args.timeout < 1:
        parser.error("--max and --timeout must be positive")

    paths = sorted((ROOT / "lib" / "_rill").glob("*.py"))
    if args.module:
        paths = [p for p in paths if args.module in (p.stem, p.name)]
        if not paths:
            parser.error(f"unknown Rill module {args.module!r}")
    originals = {p.name: p.read_bytes() for p in paths}
    mutants = [mutant for name, source in originals.items() for mutant in sample(name, source)]
    mutants = mutants[:args.max]
    if not (ROOT / "dist" / "src" / "cli.js").is_file():
        parser.error("build the Sagebrush CLI with pnpm run build first")

    partitions = corpus()
    print(f"Seed {SEED:#x}, {len(mutants)} mutants", flush=True)
    counts = {p.name: Counter() for p in paths}
    survivors = []
    try:
        with tempfile.TemporaryDirectory(prefix="rill-mutants-") as tmp:
            directory = Path(tmp)
            lib = overlay(directory)
            touched, expected = baseline(directory, partitions, args.timeout)
            for mutant in mutants:
                parts = touched.get(mutant.module, [])
                rows = [row for part in parts for row in partitions[part]]
                status, detail = run_mutant(mutant, originals[mutant.module], lib / mutant.module,
                                            directory, rows, args.timeout, expected)
                counts[mutant.module][status] += 1
                if status == "SURVIVED":
                    survivors.append(mutant.label)
                routed = ",".join(str(p + 1) for p in parts) or "none"
                print(f"{status} {mutant.label} [partitions {routed}] {detail}".rstrip(), flush=True)
    except (RuntimeError, subprocess.TimeoutExpired) as exc:
        parser.exit(2, f"rill-mutants: {exc}\n")

    print("\nModule                 Killed Survived Error Timeout")
    for name, count in counts.items():
        print(f"{name:22} {count['KILLED']:6} {count['SURVIVED']:8} {count['ERROR']:5} {count['TIMEOUT']:7}")
    print("\nSurvivors:")
    print("\n".join(survivors) if survivors else "(none)")
    return 2 if any(c["ERROR"] or c["TIMEOUT"] for c in counts.values()) else 0


if __name__ == "__main__":
    raise SystemExit(main())
