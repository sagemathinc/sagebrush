"""Shared generator, oracle and C4 transport for the runner and shrinker."""
import hashlib
import importlib
import json
import os
from pathlib import Path
import re
import shlex
import subprocess
import sys
import tempfile
import time
from collections import Counter

from compare import ROOT

COMMON = {"LC_ALL": "C.UTF-8", "TZ": "UTC", "PYTHONHASHSEED": "0"}
ORACLE = dict(COMMON, NPY_DISABLE_CPU_FEATURES="X86_V4 AVX512_ICL AVX512_SPR",
              OPENBLAS_CORETYPE="Haswell", OPENBLAS_NUM_THREADS="1", OMP_NUM_THREADS="1")
BASELINE = dict(ORACLE, NPY_DISABLE_CPU_FEATURES=ORACLE["NPY_DISABLE_CPU_FEATURES"] + " X86_V3")
TRAP = re.compile(r"WebAssembly\.RuntimeError|wasm trap|RuntimeError: (?:unreachable|memory access out of bounds)|"
                  r"(?:^|\n)(?:Uncaught )?(?:Type|Reference|Range|Syntax|Internal|Eval|URI)?Error:|"
                  r"(?:JS|JavaScript) (?:exception|error)|UnhandledPromiseRejection", re.I)


def read(path):
    return json.loads(path.read_text())


def write(path, data):
    path.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n")


def lines(path):
    with path.open() as f:
        for line in f:
            yield json.loads(line)


def generator(parser):
    parser.add_argument("--gen-module", type=Path, default=ROOT / "gen.py")


def load_gen(path):
    sys.path.insert(0, str(path.resolve().parent))
    return importlib.import_module(path.stem)


def generator_args(parser):
    generator(parser)
    parser.add_argument("--seed", type=int, required=True)
    parser.add_argument("--count", type=int, required=True)


def engine_args(parser):
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--numpy-python", required=True)
    parser.add_argument("--observer", type=Path, default=ROOT / "observe.py")
    parser.add_argument("-j", type=int, default=1)
    parser.add_argument("--timeout", type=float, default=20)
    parser.add_argument("--deadline", type=float)


def engines(values):
    result = {}
    for item in values:
        name, sep, cmd = item.partition("=")
        if not sep or not name or not cmd or name == "numpy" or name in result:
            raise ValueError("expected unique NAME=CMD, excluding numpy")
        result[name] = cmd
    return result


def generate(args):
    directory = args.out / "programs"
    directory.mkdir(parents=True, exist_ok=True)
    paths = [directory / f"{args.seed}-{i}.py" for i in range(args.count)]
    cmd = [sys.executable, str(args.gen_module)]
    if not all(p.with_suffix(ext).is_file() for p in paths for ext in (".py", ".ast.json", ".ops.json")):
        subprocess.run(cmd + ["--seed", str(args.seed), "--count", str(args.count),
                              "--out", str(directory)], check=True)
    registry = json.loads(subprocess.check_output(cmd + ["--registry"]))
    if isinstance(registry, list):
        registry = {x["name"]: x for x in registry}
    return paths, registry


def expired(args):
    return args.deadline is not None and time.time() >= args.deadline


def oracle(args, payload, env=ORACLE):
    proc = subprocess.run([args.numpy_python, str(ROOT / "fz_oracle.py")],
                          input=json.dumps(payload), text=True, capture_output=True,
                          env={**os.environ, **env}, timeout=args.timeout + 30)
    if proc.returncode:
        raise ValueError(proc.stderr.strip() or f"oracle exited {proc.returncode}")
    return json.loads(proc.stdout)


def provenance(args, env=ORACLE):
    rules = read(ROOT / "noise.json")
    request = {"keys": list(env), "unchecked": getattr(args, "no_provenance_check", False),
               "expected": [] if env == BASELINE else ["X86_V3"],
               "branches": rules["sagebrush-more-accurate"]["branches"]["power"]}
    try:
        result = oracle(args, request, env)
    except (ValueError, OSError, subprocess.TimeoutExpired) as exc:
        print(f"provenance failure: {exc}", file=sys.stderr)
        raise SystemExit(2)
    result.update(noise_rules=rules, case_count=args.count, seed_range={"seed": args.seed, "start": 0, "stop": args.count},
                  sagebrush_commits=engines(getattr(args, "sagebrush_commit", [])),
                  sha256={p.name: hashlib.sha256(p.read_bytes()).hexdigest()
                          for p in (args.gen_module, args.observer, ROOT / "tolerance.json",
                                    ROOT / "noise.json", ROOT / "fz_oracle.py") if p.exists()})
    return result


def parse(stdout, stderr, code, timeout, paths):
    begun, obs, ended, bad, seconds = set(), {}, set(), set(), {}
    current = None
    for line in stdout.splitlines():
        if line.startswith("NPFUZZ-BEGIN "):
            current = line[13:]
            begun.add(current)
        elif line.startswith("NPFUZZ-OBS "):
            key, _, payload = line[11:].partition(" ")
            try:
                value = json.loads(payload)
                if current == key and isinstance(value, dict) and value.get("id") == key:
                    obs[key] = value
            except ValueError:
                pass
        elif line.startswith("NPFUZZ-TIME "):
            key, _, value = line[12:].partition(" ")
            try:
                if key == current:
                    seconds[key] = float(value)
            except ValueError:
                pass
        elif line.startswith("NPFUZZ-END "):
            key = line[11:]
            if key == current and key in begun and key in obs:
                ended.add(key)
            current = None
        elif TRAP.search(line):
            bad.add(current)
    incomplete = {p.stem for p in paths} - ended
    if TRAP.search(stderr) or None in bad or (code and not incomplete):
        bad.update(p.stem for p in paths)
    states = {}
    for p in paths:
        key = p.stem
        status = "ok"
        if key in incomplete or key in bad:
            status = "timeout" if timeout else "crash"
        states[key] = {"status": status, "observation": obs.get(key, {})}
        if key in seconds:
            states[key]["seconds"] = seconds[key]
    canaries = []
    for key in ("canary-start", "canary-end"):
        canaries.append({k: v for k, v in obs[key].items() if k != "id"} if key in ended else None)
    return states, canaries


class Batch:
    """One worker launches engines sequentially, so -j bounds live child processes."""
    def __init__(self, args, commands, budget=None):
        self.remaining = budget
        self.args = args
        self.commands = commands
        self.seconds = Counter()
        self.isolated = 0
        self.confirmations = 0
        self.seconds_of = {}  # (engine, program) -> seconds from the batch protocol
        self.leaks = []
        self.canary_mismatch = set()
        self.truncated = False

    def reserve(self, count):
        if self.remaining is None:
            return True
        if self.remaining < count:
            return False
        self.remaining -= count
        return True

    def execute(self, engine, paths, env=None, alone=False):
        if expired(self.args):
            self.truncated = True
            return None
        if engine == "numpy" and not self.reserve(len(paths)):
            return None
        env = env or (ORACLE if engine == "numpy" else COMMON)
        observer = self.args.observer.resolve()
        timeout = self.args.timeout * len(paths) + (0 if alone else 30)
        with tempfile.NamedTemporaryFile(mode="w", dir=self.args.out) as f:
            f.writelines(str(p.resolve()) + "\n" for p in paths)
            f.flush()
            cmd = self.commands[engine] + [str(observer), "--batch", f.name]
            start = time.monotonic()
            try:
                proc = subprocess.run(cmd, env={**os.environ, **env}, capture_output=True,
                                      timeout=timeout)
                stdout, stderr, code = proc.stdout, proc.stderr, proc.returncode
                timed_out = False
            except subprocess.TimeoutExpired as exc:
                stdout, stderr, code = exc.stdout or b"", exc.stderr or b"", -1
                timed_out = True
            self.seconds[engine] += time.monotonic() - start
        states, canaries = parse(stdout.decode(errors="replace"), stderr.decode(errors="replace"),
                                 code, timed_out, paths)
        # Timings stay out of the states: those are compared across runs.
        for key, state in states.items():
            if "seconds" in state:
                self.seconds_of[(engine, key)] = state.pop("seconds")
        return states, canaries

    def single(self, engine, path, env=None):
        result = self.execute(engine, [path], env, alone=True)
        if result:
            self.isolated += 1
            return result[0][path.stem]

    def collect(self, paths):
        states, checks = {}, {}
        for name in self.commands:
            result = self.execute(name, paths)
            if result is None:
                return None
            states[name], checks[name] = result
        # A leak is an engine whose own canary changed between start and end (or went missing
        # in a batch that otherwise completed). A canary that differs from NumPy's is a fixed
        # engine difference, not state leaking between programs: it is recorded, not re-run.
        leaks = [name for name, (first, last) in checks.items()
                 if (first is not None and last is not None and first != last) or
                 ((first is None or last is None) and
                  all(x["status"] == "ok" for x in states[name].values()))]
        reference = checks["numpy"][0]
        mismatch = [name for name, pair in checks.items()
                    if name != "numpy" and pair[0] is not None and pair[0] != reference]
        if mismatch:
            self.canary_mismatch.update(mismatch)
        if leaks:
            self.leaks.append({"batch": paths[0].stem, "engines": leaks})
        for name in states:
            pending, alone = [], {}
            for p in paths:
                state = states[name][p.stem]
                # The per-program limit holds inside a batch that finished in time, too.
                slow = self.seconds_of.get((name, p.stem), 0) > self.args.timeout
                if not (leaks or slow or state["status"] != "ok"):
                    continue
                retry = self.single(name, p)
                if retry is None:
                    return None
                if state["status"] != "ok" and retry["status"] == "ok" and not leaks:
                    pending.append(p.stem)
                    alone[p.stem] = retry
                else:
                    states[name][p.stem] = retry
            if pending:
                confirmed = self.confirm(name, paths, states[name], pending)
                if confirmed is None:
                    return None
                for key in pending:
                    if key in confirmed:
                        states[name][key]["batch_only"] = {"context": confirmed[key]}
                    else:
                        states[name][key] = alone[key]
        return states

    def confirm(self, name, paths, states, pending, rounds=4):
        """Failures that went away in isolation: re-run the batch without the programs that
        fail alone. A program that fails again keeps its batch state, with that context."""
        pending = list(pending)
        failing = {p.stem for p in paths if states[p.stem]["status"] != "ok" and p.stem not in pending}
        confirmed = {}
        for _ in range(rounds):
            if not pending:
                break
            context = [p for p in paths if p.stem not in failing]
            again = self.execute(name, context)
            if again is None:
                return None
            self.confirmations += 1
            bad = [p.stem for p in context if again[0][p.stem]["status"] != "ok"]
            if not bad or bad[0] not in pending:
                break
            stems = [p.stem for p in context]
            confirmed[bad[0]] = stems[:stems.index(bad[0]) + 1]
            failing.add(bad[0])
            pending.remove(bad[0])
        return confirmed


def commands(args):
    return {"numpy": [args.numpy_python],
            **{k: shlex.split(v) for k, v in engines(args.sagebrush).items()}}
