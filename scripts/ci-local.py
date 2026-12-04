#!/usr/bin/env python3
"""Run .github/workflows/ci.yml's jobs on this machine, from the workflow
itself, so the local suite follows CI's (DEVELOPMENT.md).

For each job it runs, in order, every step that has a `run:` and whose `if:`
holds here:
  - with the workflow's, the job's and the step's `env` (the step's last), its
    `working-directory`, and $GITHUB_ENV / $GITHUB_OUTPUT emulated
    (scripts/ci-cpus.sh sets SAGEBRUSH_CPUS through the first);
  - with `${{ matrix.* }}`, `${{ runner.temp }}` and `${{ github.sha }}`
    substituted; in an env value, GitHub-only contexts (vars.*, github.event.*,
    github.token, needs.*) are empty, as on a run with no such event; in a
    script any of them is an error, so a step that needs CI is never run wrongly;
  - under CI's time limits: the job's `timeout-minutes` (default 360) is one
    budget for all its steps, and a step's own `timeout-minutes` caps it within
    what's left.
Each job starts from a fresh checkout's generated state, as on CI: build/cli,
web/dist and engine/py/dist are removed before it, and it runs its own build
lines. A matrix is expanded, and its combinations run one after another
(`--only job#i` runs only its i-th, from 0, so a scheduler can spread one job's
combinations over parallel runs). A
`uses:` step (checkout, setup-node, caches, artifacts) is skipped: the toolchains
it would install are DEVELOPMENT.md's prerequisites.

The site's build (a step that is exactly one of BUILD_ONCE's lines) is done once
per commit, not once per job: the first job to reach it runs it and keeps what it
made (every new untracked file but node_modules) in the build cache, and every
later one runs only its `pnpm install` and copies that in. The cache is
$CI_LOCAL_BUILD_CACHE when set, shared by parallel runs of one commit (the first
builds, the others wait for it), else this run's own. It's kept only for a clean
checkout, keyed by the commit's tree and the line.

Every step runs in its own session, with this process as the subreaper of
anything it leaves (Linux). What a step leaves runs on into the job's later
steps, as on CI, and is ended at the job's end; on a step's timeout, or when this
run is interrupted, it is ended at once. Ending: found by ancestry (never by
name), sent TERM, then KILL, and checked gone before the next job or the engine
restore.

What it doesn't do, and refuses rather than guesses at: a matrix's
include/exclude, and an `if:` beyond always(), matrix.X ==/!= 'v', `&&`, and the
conditions on CI's own context (github.*, vars.*, steps.*, needs.*,
cancelled()), whose steps are skipped and named in the report. A job's own
`if:` (path selection) is ignored: every job runs.

Jobs only CI can run are skipped, and named in the report:
  - size-base, size-gate and ci: they need GitHub's API, its artifacts or
    other jobs' results;
  - wasm-modules and wasm-publish: the modules as a run's artifact, and the
    release bucket's credentials (every job here reads wasm/ as it is);
  - webkit: it installs Playwright's WebKit with `sudo apt`. Run it with
    --webkit on a machine where that's fine.
The long tier's own jobs (export-controls, lookalike-controls) run only with
--long, which also gives the matrices their long-tier values (mpmath's Python
backend, the share dialog's part 2). The long tier's steps inside other jobs
are conditions on needs.*, so they are skipped here, as any such step is.

The engine jobs come last: engine-wasm rebuilds wasm/sagebrush-engine.wasm, and
the jobs that follow (node-tests, language-node and the engine-* jobs) test that
fresh engine, as CI's do (with --only node-tests and no engine-wasm, they test
the engine already there). The
pinned engine is restored at the end (node scripts/wasm-fetch.mjs --force), if
it was the pinned one at the start; a run that would rebuild over an engine that
isn't its pin (a local build) refuses to start.

    python3 scripts/ci-local.py                 # every job CI runs on a full (master) run
    python3 scripts/ci-local.py --list          # the jobs, their matrices and what's skipped
    python3 scripts/ci-local.py --only checks,engine-rust
    python3 scripts/ci-local.py --only web-sync#2   # web-sync's third matrix combination only
    python3 scripts/ci-local.py --dry-run       # print the commands, run nothing
    python3 scripts/ci-local.py --keep-going    # don't stop at the first failing job
    python3 scripts/ci-local.py --long          # with the long tier's jobs and matrix values

It needs PyYAML (scripts/test-all.sh makes a venv with it).
"""

import argparse
import ctypes
import hashlib
import itertools
import json
import os
import re
import shutil
import signal
import subprocess
import sys
import tempfile
import time

import yaml

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
# (CI_LOCAL_WORKFLOW: another workflow file, for checking this script with fixtures; never set for a real run)
WORKFLOW = os.environ.get("CI_LOCAL_WORKFLOW") or os.path.join(ROOT, ".github", "workflows", "ci.yml")
CI_ONLY = {
    "size-base": "the base's size record: GitHub's API and artifacts",
    "size-gate": "the growth gate: other jobs' artifacts",
    "ci": "the aggregate of the other jobs' results",
    # (here every job reads wasm/ as it is, and engine-wasm builds the modules, as before)
    "wasm-modules": "the modules for the other jobs, as this run's artifact",
    "wasm-publish": "publishing to the release bucket: its environment's credentials",
    "wasm-pins": "writing the new pins: master's own push, with the pins App's token",
    "examples-census": "the census of the examples jobs' runs: their artifacts, which only CI passes between jobs",
}
NEEDS_SUDO = {"webkit": "installs Playwright's WebKit with sudo apt (run with --webkit)"}
LONG_ONLY = {
    "export-controls": "the long tier's: the export's controls, scale test and campaign check (run with --long)",
    "lookalike-controls": "the long tier's: the lookalike report's controls (run with --long)",
}
# (--long: the matrices' long-tier values, scripts/ci-paths.mjs as a dispatch asking for the long tier)
LONG = False
# (what a fresh checkout doesn't have and the jobs build: removed before each job, as on CI)
GENERATED = ["build/cli", "web/dist", "engine/py/dist"]
# (the site's build lines, done once per commit (build_once): each starts with the install, which still runs per job)
INSTALL = "pnpm install --frozen-lockfile"
BUILD_ONCE = {f"{INSTALL} && pnpm run build && node scripts/build-cli.mjs && bun web/build.ts",
              f"{INSTALL} && pnpm run build && node scripts/build-cli.mjs", f"{INSTALL} && pnpm run build"}
# (GitHub-only contexts: empty in an env value here, as on a run with no such event)
CI_CONTEXT = re.compile(r"^(vars\.|github\.event\.|github\.token$|needs\.)")
# (engine jobs last: engine-wasm rebuilds the engine, and the jobs after it test that fresh engine)
ENGINE_ORDER = ["engine-rust", "engine-unsafe-sweep", "engine-wasm", "node-tests", "language-node", "engine-modes", "engine-cpython"]


def load():
    with open(WORKFLOW) as f:
        return yaml.safe_load(f)


class Unsupported(Exception):
    pass


def matrix_of(job):
    m = (job.get("strategy") or {}).get("matrix") or {}
    # (an include-only matrix that is the changes job's output, as web-browser's: GitHub's rule is that its entries ARE
    #  the combinations, so the full tier's list is the matrix. Any other include, or an exclude, isn't modelled)
    if set(m) == {"include"} and isinstance(m["include"], str):
        combos = values_of(m["include"])
        if not isinstance(combos, list) or not combos or not all(isinstance(c, dict) for c in combos):
            raise Unsupported("a matrix include that isn't a non-empty list of objects")
        return combos
    if "include" in m or "exclude" in m:
        raise Unsupported("a matrix include/exclude")
    keys = list(m)
    if not keys:
        return [{}]
    return [dict(zip(keys, combo)) for combo in itertools.product(*(values_of(m[k]) for k in keys))]


def job_timeout(job):
    """A job's timeout-minutes (GitHub's default 360): a positive number, or an expression that evaluates to one with
    the long tier's choice known (needs.changes.outputs.long is 'true' with --long, else 'false'), as
    `${{ needs.changes.outputs.long == 'true' && A || B }}`, with GitHub's own && / || (a falsy A falls to B). Any
    other context, or a result that isn't a positive number, isn't modelled, so it's refused before anything runs."""
    v = job.get("timeout-minutes", 360)
    if isinstance(v, bool):
        raise Unsupported(f"a timeout-minutes that isn't a number: {v}")
    if not isinstance(v, (int, float)):
        t = re.fullmatch(r"\$\{\{\s*(.*?)\s*\}\}", str(v).strip())
        try:
            val, touched = evaluate(t.group(1), context_lookup({}, {"needs.changes.outputs.long": "true" if LONG else "false"})) if t else (None, ["?"])
        except ExprError:
            val, touched = None, ["?"]
        if touched or isinstance(val, bool):
            raise Unsupported(f"a timeout-minutes that isn't a number or the long tier's choice: {v}")
        try:
            v = float(val)
        except (TypeError, ValueError):
            raise Unsupported(f"a timeout-minutes that isn't a number or the long tier's choice: {v}")
    if not (v == v and 0 < float(v) < float("inf")):
        raise Unsupported(f"a timeout-minutes that isn't a positive number: {v}")
    return float(v)


def values_of(v):
    """A matrix key's values: a list, or `${{ fromJSON(needs.changes.outputs.NAME) }}`, the changes job's selection,
    which here is the full tier's (scripts/ci-paths.mjs as a dispatch: every value)."""
    if isinstance(v, list):
        return v
    t = re.fullmatch(r"\$\{\{\s*fromJSON\(needs\.changes\.outputs\.([A-Za-z0-9_]+)\)\s*\}\}", str(v).strip())
    if not t:
        raise Unsupported(f"a matrix value that isn't a list or the changes job's output: {v}")
    env = {**os.environ, "GITHUB_EVENT_NAME": "workflow_dispatch", "CI_LONG": "true" if LONG else ""}
    out = subprocess.run(["node", os.path.join(ROOT, "scripts", "ci-paths.mjs")], env=env, cwd=ROOT,
                         capture_output=True, text=True, check=True).stdout
    for line in out.splitlines():
        if line.startswith(t.group(1) + "="):
            return json.loads(line.split("=", 1)[1])
    raise Unsupported(f"scripts/ci-paths.mjs has no output {t.group(1)}")


# ---- GitHub's expression language, as far as ci.yml uses it: literals ('s', numbers, true, false, null), contexts,
# == != (strings compared ignoring case), ! && || (which return an operand, as GitHub's do) and parentheses. A context
# only CI has (CI_CONTEXT, steps.* without an emulated output) is null here and is NAMED in `touched`, so a script that
# would really read one is refused rather than run wrongly; one a short-circuit never reaches doesn't count.
EXPR_TOKEN = re.compile(r"\s*(?:(?P<str>'(?:[^']|'')*')|(?P<num>-?\d+(?:\.\d+)?)|(?P<op>==|!=|&&|\|\||!|\(|\))"
                        r"|(?P<op2>,)|(?P<id>[A-Za-z_][A-Za-z0-9_.*-]*))")


class ExprError(Exception):
    pass


def evaluate(expr, lookup):
    """(value, touched): the expression's value (str, float, bool or None) and the CI-only contexts it read."""
    toks, i = [], 0
    while i < len(expr):
        m = EXPR_TOKEN.match(expr, i)
        if not m or m.end() == i:
            if expr[i:].strip() == "":
                break
            raise ExprError(f"can't read the expression: {expr}")
        i = m.end()
        kind = m.lastgroup
        toks.append(("op", ",") if kind == "op2" else (kind, m.group(kind)))
    touched = []
    pos = [0]
    skipping = [0]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else (None, None)

    def take():
        t = peek()
        pos[0] += 1
        return t

    def truthy(v):
        return not (v is None or v is False or v == "" or v == 0)

    def primary():
        kind, text = take()
        if kind == "str":
            return text[1:-1].replace("''", "'")
        if kind == "num":
            return float(text)
        if kind == "op" and text == "(":
            v = disj()
            if take() != ("op", ")"):
                raise ExprError(f"a ( without its ): {expr}")
            return v
        if kind == "op" and text == "!":
            return not truthy(primary())
        if kind == "id":
            if text in ("true", "false"):
                return text == "true"
            if text == "null":
                return None
            if peek() == ("op", "("):
                take()
                args = []
                if peek() != ("op", ")"):
                    args.append(disj())
                    while peek() == ("op", ","):
                        take()
                        args.append(disj())
                if take() != ("op", ")"):
                    raise ExprError(f"a call without its ): {expr}")
                return call(text, args, skipping[0] > 0)
            if skipping[0] > 0:
                # (a short-circuited side reads nothing: no lookup, no helper run)
                return None
            found, v = lookup(text)
            if not found:
                touched.append(text)
                return None
            return v
        raise ExprError(f"can't read the expression: {expr}")

    def call(fn, args, skipped=False):
        f = fn.lower()
        if f not in ("join", "contains", "startswith", "endswith", "format", "fromjson", "tojson"):
            raise ExprError(f"a function this doesn't model: {fn}()")
        if skipped:
            # (a short-circuited call is read, never run: fromJSON of anything is fine there, as on GitHub)
            return None
        s = lambda v: as_text(v)
        if f == "join" and len(args) in (1, 2):
            sep = s(args[1]) if len(args) == 2 else ","
            return sep.join(s(x) for x in args[0]) if isinstance(args[0], list) else s(args[0])
        if f == "contains" and len(args) == 2:
            if isinstance(args[0], list):
                return any(eq(x, args[1]) for x in args[0])
            return s(args[1]).lower() in s(args[0]).lower()
        if f in ("startswith", "endswith") and len(args) == 2:
            a, b = s(args[0]).lower(), s(args[1]).lower()
            return a.startswith(b) if f == "startswith" else a.endswith(b)
        if f == "format" and args:
            # (one pass over the pattern: {{ and }} are literal braces, {N} the Nth argument, never re-read)
            pat, vals, out, i = s(args[0]), [s(v) for v in args[1:]], [], 0
            while i < len(pat):
                if pat.startswith("{{", i) or pat.startswith("}}", i):
                    out.append(pat[i]); i += 2; continue
                m = re.match(r"\{(\d+)\}", pat[i:])
                if m:
                    k = int(m.group(1))
                    if k >= len(vals):
                        raise ExprError(f"format() has no argument {k}: {expr}")
                    out.append(vals[k]); i += m.end(); continue
                if pat[i] in "{}":
                    raise ExprError(f"format() with a lone brace: {expr}")
                out.append(pat[i]); i += 1
            return "".join(out)
        if f == "fromjson" and len(args) == 1:
            try:
                return json.loads(s(args[0])) if s(args[0]) else None
            except ValueError:
                raise ExprError(f"fromJSON of what isn't JSON: {expr}")
        if f == "tojson" and len(args) == 1:
            return json.dumps(args[0])
        raise ExprError(f"a function this doesn't model: {fn}()")

    def num(v):
        # (GitHub's coercion for == between different types: null 0, booleans 1 and 0, a string its number or NaN)
        if v is None:
            return 0.0
        if isinstance(v, bool):
            return 1.0 if v else 0.0
        if isinstance(v, (int, float)):
            return float(v)
        if isinstance(v, str):
            t = v.strip()
            if t == "":
                return 0.0
            # (GitHub's number syntax: decimal with an optional exponent, or 0x hex; no underscores, no inf or nan words)
            if re.fullmatch(r"0[xX][0-9a-fA-F]+", t):
                return float(int(t, 16))
            if re.fullmatch(r"[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?", t):
                return float(t)
            return float("nan")
        return float("nan")

    def eq(a, b):
        if isinstance(a, str) and isinstance(b, str):
            return a.lower() == b.lower()
        if type(a) is type(b) and not isinstance(a, (list, dict)):
            return a == b
        if isinstance(a, (int, float)) and isinstance(b, (int, float)) and not isinstance(a, bool) and not isinstance(b, bool):
            return float(a) == float(b)
        if isinstance(a, (list, dict)) or isinstance(b, (list, dict)):
            return a is b
        return num(a) == num(b)

    def comparison():
        v = primary()
        while peek() in (("op", "=="), ("op", "!=")):
            op = take()[1]
            w = primary()
            v = eq(v, w) if op == "==" else not eq(v, w)
        return v

    def conj():
        v = comparison()
        while peek() == ("op", "&&"):
            take()
            if truthy(v):
                v = comparison()
            else:
                # (the right side isn't evaluated: what it would read doesn't count, and no call of it runs)
                saved = list(touched)
                skipping[0] += 1
                comparison()
                skipping[0] -= 1
                touched[:] = saved
        return v

    def disj():
        v = conj()
        while peek() == ("op", "||"):
            take()
            if truthy(v):
                saved = list(touched)
                skipping[0] += 1
                conj()
                skipping[0] -= 1
                touched[:] = saved
            else:
                v = conj()
        return v

    v = disj()
    if pos[0] != len(toks):
        raise ExprError(f"can't read the expression: {expr}")
    return v, touched


def as_text(v):
    if v is None:
        return ""
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, float):
        return str(int(v)) if v.is_integer() else str(v)
    return str(v)


_CHANGES = {}


def changes_outputs():
    """The changes job's outputs as a full-tier run's (scripts/ci-paths.mjs as a dispatch, as values_of reads it),
    once per run and tier."""
    if LONG not in _CHANGES:
        env = {**os.environ, "GITHUB_EVENT_NAME": "workflow_dispatch", "CI_LONG": "true" if LONG else ""}
        out = subprocess.run(["node", os.path.join(ROOT, "scripts", "ci-paths.mjs")], env=env, cwd=ROOT,
                             capture_output=True, text=True, check=True).stdout
        _CHANGES[LONG] = dict(line.split("=", 1) for line in out.splitlines() if "=" in line and not line.startswith(" "))
    return _CHANGES[LONG]


def context_lookup(ctx, extra=None):
    """The contexts this run has: (found, value); not found is CI's own (null here)."""
    def lookup(name):
        if extra and name in extra:
            return True, extra[name]
        if name.startswith("matrix."):
            k = name[len("matrix."):]
            return (True, ctx["matrix"][k]) if k in ctx.get("matrix", {}) else (False, None)
        if name == "runner.temp":
            return True, ctx["temp"]
        if name == "github.sha":
            return True, ctx["sha"]
        if name == "github.event_name":
            return True, "local"
        if name == "strategy.job-total":
            return True, float(ctx.get("job_total", 1))
        if name == "strategy.job-index":
            return True, float(ctx.get("job_index", 0))
        t = re.fullmatch(r"needs\.changes\.outputs\.([A-Za-z0-9_-]+)", name)
        if t:
            o = changes_outputs()
            return (True, o[t.group(1)]) if t.group(1) in o else (False, None)
        t = re.fullmatch(r"steps\.([A-Za-z0-9_-]+)\.outputs\.([A-Za-z0-9_-]+)", name)
        if t and t.group(1) in ctx.get("steps", {}) and t.group(2) in ctx["steps"][t.group(1)]:
            return True, ctx["steps"][t.group(1)][t.group(2)]
        return False, None
    return lookup


def substitute(text, ctx, lenient=False):
    """${{ ... }}, by evaluate(): matrix.*, runner.temp, github.sha, github.event_name (local), strategy.job-total
    and job-index, and earlier steps' outputs (steps.ID.outputs.K, from the emulated $GITHUB_OUTPUT). A context only
    CI has is empty in an env value (lenient), as on a run with no such event; in a script it's an error, so a step
    that needs CI's context is never run wrongly. A short-circuit that never reads one doesn't count."""
    def one(m):
        expr = m.group(1).strip()
        try:
            v, touched = evaluate(expr, context_lookup(ctx))
        except ExprError:
            raise KeyError(expr)
        # (a context only CI has: empty in an env value, as on a run with no such event; in a script, an error)
        if touched and not lenient:
            raise KeyError(touched[0])
        return as_text(v)
    # (an expression may hold braces inside its quoted strings, as format('{0}', x) does)
    return re.sub(r"\$\{\{((?:'(?:[^']|'')*'|[^'}]|\}(?!\}))*)\}\}", one, text)


def step_runnable(step, combo):
    """Whether a run: step runs here: (True, "") or (False, why). Its `if:` may be always(), matrix.X == / != 'v',
    or a && of those; a condition on CI's own context (github.*, vars.*, steps.*, needs.*, cancelled()) skips the
    step, named in the report; anything else is refused (Unsupported), not guessed at."""
    if "run" not in step:
        return False, "uses"
    cond = str(step.get("if", "")).strip()
    m = re.fullmatch(r"\$\{\{\s*(.*?)\s*\}\}", cond)
    if m:
        cond = m.group(1)
    if not cond:
        return True, ""
    if re.search(r"\b(github|vars|steps|needs)\.|cancelled\(\)", cond):
        return False, "a CI-only condition: " + cond
    for term in (x.strip() for x in cond.split("&&")):
        if term == "always()":
            continue
        t = re.fullmatch(r"matrix\.([A-Za-z0-9_-]+)\s*(==|!=)\s*'([^']*)'", term)
        if not t:
            raise Unsupported("an if: this can't evaluate: " + cond)
        k, op, v = t.groups()
        if k not in combo:
            raise Unsupported(f"an if: on matrix.{k}, which this job's matrix doesn't have: {cond}")
        if (str(combo[k]) == v) != (op == "=="):
            return False, f"its if: is false here ({cond})"
    return True, ""


def order(jobs):
    names = [n for n in jobs if n not in ENGINE_ORDER]
    return names + [n for n in ENGINE_ORDER if n in jobs]


# ---- owned processes: found by ancestry from this process (the subreaper of what steps leave), never by name

def descendants():
    """Every live process under this one, by ppid ancestry (orphans re-parent here: set_subreaper)."""
    kids = {}
    for p in os.listdir("/proc"):
        if not p.isdigit():
            continue
        try:
            with open(f"/proc/{p}/stat") as f:
                s = f.read()
            ppid, state = int(s[s.rindex(")") + 2:].split()[1]), s[s.rindex(")") + 2:].split()[0]
        except (OSError, ValueError, IndexError):
            continue
        if state != "Z":
            kids.setdefault(ppid, []).append(int(p))
    out, todo = [], [os.getpid()]
    while todo:
        for c in kids.get(todo.pop(), []):
            out.append(c)
            todo.append(c)
    return out


def reap():
    while True:
        try:
            pid, _ = os.waitpid(-1, os.WNOHANG)
        except ChildProcessError:
            return
        if pid == 0:
            return


def reap_orphans(keep):
    """Reap every exited child of this process except keep (the running step's own bash, which Popen waits for)."""
    while True:
        try:
            info = os.waitid(os.P_ALL, 0, os.WEXITED | os.WNOHANG | os.WNOWAIT)
        except ChildProcessError:
            return
        if info is None or info.si_pid == keep:
            return
        try:
            os.waitpid(info.si_pid, os.WNOHANG)
        except ChildProcessError:
            return


class Unresolved(Exception):
    """Processes this run started that couldn't be ended: the whole run stops at once (even with --keep-going), its
    state is left as it is for inspection, and the engine isn't restored while anything may still write."""
    def __init__(self, pids, where):
        super().__init__(f"{len(pids)} process(es) could not be ended {where}: {pids}")
        self.pids = pids


def bounded_wait(p, seconds=10.0):
    """Wait for a Popen at most this long; whether it ended."""
    try:
        p.wait(timeout=seconds)
        return True
    except subprocess.TimeoutExpired:
        return False


def end_descendants(grace=10.0):
    """TERM, then (after grace) KILL, everything under this process; reaped and checked gone. Returns (found, the
    pids left: empty when all are gone)."""
    found = descendants()
    for sig, wait in ((signal.SIGTERM, grace), (signal.SIGKILL, 5.0)):
        for p in descendants():
            try:
                os.kill(p, sig)
            except ProcessLookupError:
                pass
        t = time.monotonic() + wait
        while descendants() and time.monotonic() < t:
            reap()
            time.sleep(0.1)
        reap()
        if not descendants():
            break
    return len(found), descendants()


def set_subreaper():
    try:
        PR_SET_CHILD_SUBREAPER = 36
        return ctypes.CDLL(None, use_errno=True).prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) == 0
    except (OSError, AttributeError):
        return False


# (the five modules engine-wasm's build-engine.mjs writes; wasm/pins.json pins each)
MODULES = ["sagebrush-engine.wasm", "sagebrush-raster.wasm", "sagebrush-mp.wasm", "sagebrush-nd.wasm", "sagebrush-skltree.wasm"]


def module_shas():
    """Each module's sha256 in wasm/ now (None: missing)."""
    out = {}
    for m in MODULES:
        try:
            with open(os.path.join(ROOT, "wasm", m), "rb") as f:
                out[m] = hashlib.sha256(f.read()).hexdigest()
        except OSError:
            out[m] = None
    return out


def pin_shas():
    """Each module's pin (wasm/pins.json); None for every one when the pins can't be read."""
    try:
        with open(os.path.join(ROOT, "wasm", "pins.json")) as f:
            mods = json.load(f)["modules"]
        return {m: mods[m]["sha256"] for m in MODULES}
    except (OSError, KeyError, ValueError, TypeError):
        return dict.fromkeys(MODULES)


def fetch_pinned(names, seen):
    """The pinned bytes of `names` back into wasm/, and nothing else: fetched into a scratch root (through the usual
    cache) and checked against the pins, then staged beside their destinations (`<module>.ci-local.part`).  Only then,
    immediately before the first rename, the five modules are read again: if any differs from `seen` (the five as the
    ownership check found them), or a pin changed, every staged file is removed and nothing is replaced.  Returns
    ("ok", []), ("changed", what differs), ("failed", names: nothing replaced) or ("partial", the modules replaced
    before a rename failed)."""
    pins = pin_shas()
    tmp = tempfile.mkdtemp(prefix="ci-local-wasm-")
    try:
        os.makedirs(os.path.join(tmp, "wasm"))
        shutil.copy(os.path.join(ROOT, "wasm", "pins.json"), os.path.join(tmp, "wasm", "pins.json"))
        r = subprocess.run(["node", "--input-type=module", "-e",
                            "import { fetchModules } from './scripts/wasm-fetch.mjs'; await fetchModules({ root: process.env.CI_LOCAL_WASM_ROOT })"],
                           cwd=ROOT, env={**os.environ, "CI_LOCAL_WASM_ROOT": tmp})
        if r.returncode != 0:
            return "failed", list(names)
        for m in names:
            with open(os.path.join(tmp, "wasm", m), "rb") as f:
                if hashlib.sha256(f.read()).hexdigest() != pins[m]:
                    return "failed", list(names)
        parts = {m: os.path.join(ROOT, "wasm", m) + ".ci-local.part" for m in names}

        def drop(keep=()):
            for m, part in parts.items():
                if m not in keep and os.path.exists(part):
                    os.unlink(part)

        try:
            for m in names:
                shutil.copyfile(os.path.join(tmp, "wasm", m), parts[m])
                os.chmod(parts[m], 0o644)
        except OSError:
            drop()
            return "failed", list(names)
        # (the fetch and the staging took time: anything that changed meanwhile, a module or a pin, stops the restore
        # before its first rename)
        now = module_shas()
        changed = [m for m in MODULES if now[m] != seen[m]]
        if changed or pin_shas() != pins:
            drop()
            return "changed", changed or ["wasm/pins.json"]
        done = []
        for m in names:
            try:
                os.replace(parts[m], os.path.join(ROOT, "wasm", m))
            except OSError:
                drop(keep=done)
                return "partial", done
            done.append(m)
        return "ok", []
    finally:
        shutil.rmtree(tmp, ignore_errors=True)


class Interrupted(Exception):
    pass


def run_step(script, cwd, env, limit, inject=False):
    """One step's script in its own session, bounded by limit seconds. On a timeout or an interruption everything
    under this process is ended (and checked gone) at once; otherwise what the step leaves runs on into the job's
    later steps, as on CI, and is ended at the job's end. Every wait after an ending is bounded; anything that won't
    end raises Unresolved (inject: the fixtures' CI_LOCAL_FAULT_UNRESOLVED=<job>:step, an injected leftover at the
    timeout, no real process). Returns (code, cleanup note or "")."""
    p = subprocess.Popen(["bash", "-eo", "pipefail", "-c", script], cwd=cwd, env=env, start_new_session=True)
    end = time.monotonic() + max(limit, 0.001)
    try:
        while True:
            # (orphans re-parented here are reaped as they exit, as init would: a test that kills a process and
            # waits for it to leave /proc must see it go; the step's own bash is left to Popen)
            reap_orphans(p.pid)
            code = p.poll()
            if code is not None:
                return code, ""
            if time.monotonic() >= end:
                found, left = end_descendants()
                if not bounded_wait(p) and p.pid not in left:
                    left = left + [p.pid]
                if inject:
                    left = left + ["(injected)"]
                if left:
                    raise Unresolved(left, "after a step's timeout")
                return "timeout", f"timed out: ended {found} process(es)"
            time.sleep(0.05)
    except Unresolved:
        raise
    except BaseException:
        found, left = end_descendants()
        if not bounded_wait(p) and p.pid not in left:
            left = left + [p.pid]
        if left:
            raise Unresolved(left, "after an interruption")
        raise


def read_outputs(path, start):
    """What a step appended to $GITHUB_OUTPUT from byte `start`: key=value lines and GitHub's key<<DELIMITER blocks."""
    with open(path, "rb") as f:
        f.seek(start)
        lines = f.read().decode("utf-8", "replace").split("\n")
    out, i = {}, 0
    while i < len(lines):
        line = lines[i]
        t = re.fullmatch(r"([A-Za-z0-9_-]+)<<(.+)", line)
        if t:
            end = next((j for j in range(i + 1, len(lines)) if lines[j] == t.group(2)), len(lines))
            out[t.group(1)] = "\n".join(lines[i + 1:end])
            i = end + 1
            continue
        if "=" in line:
            k, v = line.split("=", 1)
            out[k] = v
        i += 1
    return out


def untracked():
    """The untracked and ignored paths (a wholly untracked directory as one), none inside a node_modules."""
    r = subprocess.run(["git", "ls-files", "-z", "-o", "--directory"], cwd=ROOT, capture_output=True)
    if r.returncode != 0:
        return None
    return {p.rstrip("/") for p in r.stdout.decode().split("\0") if p and "node_modules" not in p.rstrip("/").split("/")}


def build_key(script):
    """The build cache's key for this line at this checkout: its tree and the line; None for a checkout with tracked
    changes (a build of those isn't a commit's)."""
    tree = subprocess.run(["git", "rev-parse", "HEAD^{tree}"], cwd=ROOT, capture_output=True, text=True)
    dirty = subprocess.run(["git", "status", "--porcelain", "--untracked-files=no"], cwd=ROOT, capture_output=True, text=True)
    if tree.returncode != 0 or dirty.returncode != 0 or dirty.stdout.strip():
        return None
    return f"{tree.stdout.strip()}-{hashlib.sha256(script.encode()).hexdigest()[:16]}"


def copy_paths(paths, src, dst):
    os.makedirs(dst, exist_ok=True)
    top = os.path.realpath(dst)
    for rel in paths:
        a, b = os.path.join(src, rel), os.path.join(dst, rel)
        # (never through a link out of dst, such as one an earlier path of the list made: checked at the nearest
        #  directory there is, before any is made, then again once they are)
        near = os.path.dirname(b)
        while not os.path.lexists(near):
            near = os.path.dirname(near)
        for d in (near, None):
            if d is None:
                os.makedirs(os.path.dirname(b), exist_ok=True)
                d = os.path.dirname(b)
            if os.path.commonpath([top, os.path.realpath(d)]) != top:
                raise OSError(f"{rel} leads out of {dst}")
        if os.path.lexists(b):
            shutil.rmtree(b) if os.path.isdir(b) and not os.path.islink(b) else os.remove(b)
        if os.path.isdir(a) and not os.path.islink(a):
            shutil.copytree(a, b, symlinks=True)
        else:
            shutil.copy2(a, b, follow_symlinks=False)


def cache_entry(cache, key):
    """The kept build's paths, or None."""
    try:
        with open(os.path.join(cache, key, "manifest.json")) as f:
            paths = json.load(f)["paths"]
    except (OSError, ValueError, KeyError):
        return None
    ok = isinstance(paths, list) and all(isinstance(p, str) and p and not os.path.isabs(p) and ".." not in p.split("/") for p in paths)
    return paths if ok else None


def signature(rel):
    """What an untracked path is now, cheaply: a file's mtime and size, a directory's entry count and newest mtime
    (node_modules left out), so a build that rewrites a directory that was already there shows as a change."""
    p = os.path.join(ROOT, rel)
    try:
        st = os.lstat(p)
    except OSError:
        return None
    if os.path.islink(p) or not os.path.isdir(p):
        return (st.st_mtime_ns, st.st_size)
    n, newest = 0, st.st_mtime_ns
    for d, dirs, files in os.walk(p):
        dirs[:] = [x for x in dirs if x != "node_modules"]
        for f in dirs + files:
            try:
                newest = max(newest, os.lstat(os.path.join(d, f)).st_mtime_ns)
                n += 1
            except OSError:
                pass
    return (n, newest)


def snapshot():
    paths = untracked()
    return None if paths is None else {rel: signature(rel) for rel in paths}


LOCK_GRACE = 10.0


def holder_alive(lock):
    try:
        with open(os.path.join(lock, "pid")) as f:
            os.kill(int(f.read().strip()), 0)
        return True
    except ProcessLookupError:
        return False
    except (OSError, ValueError):
        # (a lock just made, its pid not written yet: alive for LOCK_GRACE seconds, then its holder is taken as gone)
        try:
            return time.time() - os.lstat(lock).st_mtime < LOCK_GRACE
        except OSError:
            return False


def build_once(script, state, run, wait=1800.0):
    """Run a BUILD_ONCE line through the build cache. run(script) runs a line as a step and returns (code, cleanup).
    Returns (code, cleanup, how): how is "built", "restored" or "uncached". Another run's build is waited for at most
    `wait` seconds; then this job builds its own, uncached."""
    key = build_key(script)
    cache = os.environ.get("CI_LOCAL_BUILD_CACHE") or state["build_cache"]
    if key is None or not cache:
        return (*run(script), "uncached")
    os.makedirs(cache, exist_ok=True)
    lock = os.path.join(cache, key + ".lock")
    until = time.monotonic() + wait
    while True:
        paths = cache_entry(cache, key)
        if paths is not None:
            code, cleanup = run(INSTALL)
            if code != 0:
                return code, cleanup, "restored"
            try:
                copy_paths(paths, os.path.join(cache, key, "files"), ROOT)
                return code, cleanup, "restored"
            except OSError as e:
                # (a kept build that can't be copied in: this job builds its own, as if there were none)
                print(f"(ci-local: the kept build can't be used ({e}); building)", flush=True)
                return (*run(script), "uncached")
        try:
            os.mkdir(lock)
            break
        except FileExistsError:
            # (another run of this commit is building it: wait for its result, or for it to be gone)
            if not holder_alive(lock):
                shutil.rmtree(lock, ignore_errors=True)
                continue
            if time.monotonic() > until:
                print("(ci-local: another run's build of this commit took too long; building this job's own)", flush=True)
                return (*run(script), "uncached")
            time.sleep(2)
    try:
        with open(os.path.join(lock, "pid"), "w") as f:
            f.write(str(os.getpid()))
        before = snapshot()
        code, cleanup = run(script)
        after = snapshot()
        # (what the build made: every untracked path that is new or changed, a directory that was already there and
        #  that it wrote into included; a build that made nothing is never kept, as a restore of it would restore nothing)
        made = sorted(rel for rel, sig in (after or {}).items() if (before or {}).get(rel) != sig)
        if code == 0 and before is not None and after is not None and made:
            tmp = tempfile.mkdtemp(prefix=f".{key}-", dir=cache)
            try:
                copy_paths(made, ROOT, os.path.join(tmp, "files"))
                with open(os.path.join(tmp, "manifest.json"), "w") as f:
                    json.dump({"paths": made}, f)
                os.rename(tmp, os.path.join(cache, key))
            except OSError:
                shutil.rmtree(tmp, ignore_errors=True)
        return code, cleanup, "built"
    finally:
        shutil.rmtree(lock, ignore_errors=True)


def run_job(name, job, combo, args, state, index=0, total=1):
    """Run one job (one matrix combination) from a fresh checkout's generated state. Returns (ok, seconds, notes)."""
    if not args.dry_run:
        for d in GENERATED:
            shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
    temp = tempfile.mkdtemp(prefix=f"ci-local-{name}-")
    if name == "engine-wasm":
        state["engine_ran"] = True
    files = tempfile.mkdtemp(prefix=f"ci-local-files-{name}-")
    genv, gout = os.path.join(files, "github_env"), os.path.join(files, "github_output")
    gsum = os.path.join(files, "github_step_summary")
    for p in (genv, gout, gsum):
        open(p, "w").close()
    ctx = {"matrix": combo, "temp": temp, "sha": state["sha"], "steps": {}, "job_index": index, "job_total": total}
    env = dict(os.environ)
    # (as a runner gives every job: its env and output files, a step summary file, the workspace, and the event)
    env.update({"RUNNER_TEMP": temp, "GITHUB_ENV": genv, "GITHUB_OUTPUT": gout, "GITHUB_STEP_SUMMARY": gsum, "GITHUB_WORKSPACE": ROOT, "GITHUB_REPOSITORY": "sagemathinc/sagebrush",
                "GITHUB_SHA": state["sha"], "GITHUB_EVENT_NAME": "local", "CI": "true"})
    for scope in (state["workflow_env"], job.get("env") or {}):
        for k, v in scope.items():
            env[k] = substitute(str(v), ctx, lenient=True)
    t0 = time.time()
    # (the job's timeout-minutes is one budget for all its steps, as on CI; GitHub's default is 360)
    deadline = time.monotonic() + 60 * job_timeout(job)
    notes, failed = [], None
    for step in job.get("steps", []):
        ok, why = step_runnable(step, combo)
        label = step.get("name") or (step.get("run", "").strip().splitlines() or [""])[0][:70]
        try:
            label = substitute(str(label), ctx, lenient=True)
        except KeyError:
            pass
        if not ok:
            if why != "uses":
                notes.append(f"skipped ({why}): {label}")
            continue
        # (after a failure only always() steps run, as on CI)
        if failed and "always()" not in str(step.get("if", "")):
            continue
        try:
            script = substitute(step["run"], ctx)
        except KeyError as e:
            failed = failed or f"FAILED (needs CI's context: {e.args[0]}): {label}"
            continue
        senv = dict(env)
        # (each step its own, empty $GITHUB_OUTPUT and $GITHUB_STEP_SUMMARY, as a runner gives it)
        # (in a directory of ci-local's own, never RUNNER_TEMP, whose names belong to the job's steps)
        step_no = sum(1 for _ in os.scandir(files) if _.name.startswith("output-"))
        gout = os.path.join(files, f"output-{step_no}")
        gsum = os.path.join(files, f"summary-{step_no}")
        for p in (gout, gsum):
            open(p, "w").close()
        senv.update({"GITHUB_OUTPUT": gout, "GITHUB_STEP_SUMMARY": gsum})
        # (what earlier steps put in $GITHUB_ENV, then the step's own env over it)
        with open(genv) as f:
            for line in f:
                if "=" in line:
                    k, v = line.rstrip("\n").split("=", 1)
                    senv[k] = v
                    env[k] = v
        for k, v in (step.get("env") or {}).items():
            senv[k] = substitute(str(v), ctx, lenient=True)
        # (ENGINE_FULL is CI's engine-pass flag, needs.changes.outputs.engine_full, which is the full tier's "false" here: once this
        # run has run engine-wasm, the jobs after it are that pass, as engine-node and engine-language were, so they
        # get its time scale; with --keep-going after a failed smoke they still test the engine it built, at 3)
        if "ENGINE_FULL" in (step.get("env") or {}) and state.get("engine_ran"):
            senv["ENGINE_FULL"] = "true"
        cwd = os.path.join(ROOT, substitute(step["working-directory"], ctx)) if "working-directory" in step else ROOT
        left = deadline - time.monotonic()
        limit = min(left, 60 * float(step["timeout-minutes"])) if "timeout-minutes" in step else left
        print(f"\n--- {name}{(' ' + str(combo)) if combo else ''}: {label}", flush=True)
        if args.dry_run:
            print(script)
            continue
        if limit <= 0:
            failed = failed or f"FAILED (the job's time is up): {label}"
            continue
        try:
            before = 0
            inject = os.environ.get("CI_LOCAL_FAULT_UNRESOLVED") == f"{name}:step"
            if script.strip() in BUILD_ONCE and cwd == ROOT:
                started = time.monotonic()
                code, cleanup, how = build_once(script.strip(), state, lambda s: run_step(s, cwd, senv, max(1, limit - (time.monotonic() - started)), inject=inject), wait=max(1, limit / 2))
                if how == "restored":
                    print("(ci-local: the site's build, as this commit's first build of it made it; only the install ran)", flush=True)
            else:
                code, cleanup = run_step(script, cwd, senv, limit, inject=inject)
            # (a step with an id: what it wrote to $GITHUB_OUTPUT is steps.ID.outputs.* for the later ones)
            if step.get("id"):
                ctx["steps"][str(step["id"])] = read_outputs(gout, before)
        except Unresolved:
            # (the run stops here: this job's temp dir is kept, and said, as at a job's end)
            print(f"ci-local: the job's temp dir is kept: {temp}", flush=True)
            raise
        if cleanup:
            notes.append(f"{cleanup}: {label}")
            print(f"(ci-local: {cleanup})", flush=True)
        if code != 0:
            # (the job's own budget running out always fails the job, continue-on-error or not; a step's own failure
            # or its own timeout, with job time left, is what continue-on-error lets through)
            job_out = code == "timeout" and limit < 60 * float(step.get("timeout-minutes", 1e9))
            if job_out:
                code = "timeout: the job's time ran out"
            if step.get("continue-on-error") and not job_out:
                notes.append(f"failed, continue-on-error ({code}): {label}")
                continue
            failed = failed or f"FAILED ({code}): {label}"
        elif name == "engine-wasm" and "build-engine.mjs" in script:
            # (this run's own engine build: the bytes it may restore from at the end, and only these)
            state["built"] = module_shas()
    # (the job's end: whatever its steps left running is ended and checked gone, as CI's runner does; if anything
    # won't end, the whole run stops here, its temp dir kept: CI_LOCAL_FAULT_UNRESOLVED=<job> injects that, for the
    # fixtures, without any real process)
    if not args.dry_run:
        found, left = end_descendants()
        if os.environ.get("CI_LOCAL_FAULT_UNRESOLVED") == name:
            left = left + ["(injected)"]
        if found:
            notes.append(f"ended {found} process(es) left at the job's end")
        if left:
            print(f"ci-local: the job's temp dir is kept: {temp}", flush=True)
            raise Unresolved(left, f"at the end of job {name}")
    shutil.rmtree(temp, ignore_errors=True)
    shutil.rmtree(files, ignore_errors=True)
    return failed is None, time.time() - t0, notes + ([failed] if failed else [])


def unpinned(start, pins):
    """The modules that aren't their pin (a local build, or missing): engine-wasm's build would write over them."""
    return [m for m in MODULES if start[m] is None or start[m] != pins[m]]


def restore_modules(state, start):
    """At the end: the pinned bytes back, but only when every module that changed is still exactly this run's
    engine-wasm build, written over its pin.  If any changed to anything else (an edit while the run went on, or with
    no build of this run's), nothing is restored: all of them are left as they are and reported.  Returns whether
    that is a failure."""
    now, pins, built = module_shas(), pin_shas(), state["built"]
    owned, unexpected = [], []
    for m in MODULES:
        if now[m] == start[m]:
            continue  # (unchanged by this run)
        if built is not None and now[m] == built[m] and start[m] is not None and start[m] == pins[m]:
            owned.append(m)
        else:
            unexpected.append(m)
    if unexpected:
        for m in unexpected:
            print(f"ci-local: UNEXPECTED: wasm/{m} changed, and not to this run's own engine-wasm build"
                  f"{'' if built else ' (this run built none)'}", flush=True)
        if owned:
            print(f"ci-local: so nothing is restored: {', '.join('wasm/' + m for m in owned)} (this run's build) and the "
                  "above are left as they are for inspection; `node scripts/wasm-fetch.mjs --force` restores the pins",
                  flush=True)
        return True
    if not owned:
        return False
    status, which = fetch_pinned(owned, now)
    if status == "changed":
        print(f"ci-local: UNEXPECTED: {', '.join(w if w.startswith('wasm/') else 'wasm/' + w for w in which)} changed while "
              "the pinned modules were being fetched and staged: nothing is restored, and what's there is left for inspection; "
              "run `node scripts/wasm-fetch.mjs --force` to restore the pins", flush=True)
        return True
    if status == "failed":
        for m in which:
            print(f"ci-local: RESTORING wasm/{m} FAILED: run `node scripts/wasm-fetch.mjs --force` by hand", flush=True)
        return True
    if status == "partial":
        rest = [m for m in owned if m not in which]
        print(f"ci-local: RESTORING FAILED partway: {', '.join('wasm/' + m for m in which) or 'none'} restored, "
              f"{', '.join('wasm/' + m for m in rest)} still this run's build: run `node scripts/wasm-fetch.mjs --force` by hand",
              flush=True)
        return True
    for m in owned:
        print(f"ci-local: wasm/{m} restored (this run's engine-wasm build replaced by the pinned one)", flush=True)
    return False


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", help="comma-separated job names")
    ap.add_argument("--skip", help="comma-separated job names")
    ap.add_argument("--webkit", action="store_true", help="also run the webkit job (sudo apt)")
    ap.add_argument("--long", action="store_true", help="also the long tier's jobs, and its matrix values")
    ap.add_argument("--list", action="store_true")
    ap.add_argument("--dry-run", action="store_true")
    ap.add_argument("--keep-going", action="store_true")
    ap.add_argument("--list-json", action="store_true", help="the plan as JSON on stdout: {jobs: [{name, runs, timeout_minutes}], skipped: [{name, why}], units: true}")
    ap.add_argument("--report-json", metavar="PATH", help="also write the report as JSON to PATH (ci/pretest reads it)")
    args = ap.parse_args()
    global LONG
    LONG = args.long
    wf = load()
    jobs = wf["jobs"]
    # (an --only item is a job, job#i: only its i-th matrix combination, from 0, or job#i+: the i-th and every one after.
    #  A scheduler plans from master's workflow, and a PR may change a job's matrix: a combination this workflow
    #  doesn't have is skipped and said, never fatal, and the last unit is #i+ so a combination the PR added still runs)
    picks = {}
    for item in (args.only.split(",") if args.only else []):
        n, _, i = item.partition("#")
        if i and not re.fullmatch(r"[0-9]{1,4}\+?", i):
            sys.exit(f"ci-local: --only {item}: the combination is a number from 0, or one with + for it and the rest")
        if not i:
            picks[n] = None
        elif n not in picks or picks[n] is not None:
            picks.setdefault(n, set()).add((int(i.rstrip("+")), i.endswith("+")))
    only = set(picks) if args.only else None
    skip = set(args.skip.split(",")) if args.skip else set()
    unknown = (only or set()) | skip
    unknown -= set(jobs)
    if unknown:
        sys.exit(f"no such job: {', '.join(sorted(unknown))}")
    plan, skipped = [], []
    for n in order(jobs):
        if n in CI_ONLY:
            skipped.append((n, CI_ONLY[n]))
        elif n in NEEDS_SUDO and not args.webkit:
            skipped.append((n, NEEDS_SUDO[n]))
        elif n in LONG_ONLY and not args.long:
            skipped.append((n, LONG_ONLY[n]))
        elif (only and n not in only) or n in skip:
            continue
        else:
            plan.append(n)
    for n, sel in picks.items():
        k = len(matrix_of(jobs[n])) if sel and n in plan else 0
        for i, tail in sorted(sel or ()):
            if i >= k and not tail:
                skipped.append((f"{n}#{i}", f"{n} has {k} matrix combination(s) in this workflow"))
    if args.list_json:
        # (units: this ci-local takes --only job#i and job#i+, so a scheduler may split a job's combinations)
        print(json.dumps({"jobs": [{"name": n, "runs": len(matrix_of(jobs[n])), "timeout_minutes": job_timeout(jobs[n])} for n in plan],
                          "skipped": [{"name": n, "why": why} for n, why in skipped], "units": True}))
        return
    if args.list:
        for n in plan:
            ms = matrix_of(jobs[n])
            print(f"{n}: {len(ms)} run(s){'  ' + str([list(m.values())[0] for m in ms]) if ms != [{}] else ''}")
        for n, why in skipped:
            print(f"(skipped) {n}: {why}")
        return
    # (refused before anything runs: a construct this doesn't model, in any planned job)
    try:
        for n in plan:
            job_timeout(jobs[n])
            for combo in matrix_of(jobs[n]):
                for s in jobs[n].get("steps", []):
                    step_runnable(s, combo)
    except Unsupported as e:
        sys.exit(f"ci-local: {n} has {e}; it isn't modelled here, so it isn't run (DEVELOPMENT.md)")
    sha = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip() or "0" * 40
    start_modules, pins = module_shas(), pin_shas()
    local = unpinned(start_modules, pins)
    if local and "engine-wasm" in plan and not args.dry_run:
        sys.exit(f"ci-local: {', '.join('wasm/' + m for m in local)} isn't its pin (a local build, or missing), and "
                 "engine-wasm would write over it: run `node scripts/wasm-fetch.mjs --force` first (or set the pins: "
                 "node scripts/wasm-pins.mjs --from-local)")
    if not args.dry_run and not set_subreaper():
        sys.exit("ci-local: can't become the subreaper of the steps' processes (prctl PR_SET_CHILD_SUBREAPER, Linux): "
                 "what they leave couldn't be found by ancestry, so nothing is run")
    # (a TERM or HUP to this run ends the running step and its processes, then reports, like Ctrl-C)
    def stop(sig, _frame):
        raise Interrupted(signal.Signals(sig).name)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGHUP, stop)
    # (this run's own build cache, when no shared one is given: gone at its end)
    state = {"sha": sha, "workflow_env": wf.get("env") or {}, "built": None, "engine_ran": False,
             "build_cache": None if os.environ.get("CI_LOCAL_BUILD_CACHE") or args.dry_run else tempfile.mkdtemp(prefix="ci-local-build-")}
    report = []
    # (each report row's matrix combination by its number, as --only job#i names it)
    indices = []
    failed = False
    interrupted = None
    unresolved = None
    try:
        for n in plan:
            combos = matrix_of(jobs[n])
            for index, combo in enumerate(combos):
                if picks.get(n) and not any(index == i or (tail and index > i) for i, tail in picks[n]):
                    continue
                ok, secs, notes = run_job(n, jobs[n], combo, args, state, index, len(combos))
                report.append((n, combo, ok, secs, notes))
                indices.append(index)
                if not ok:
                    failed = True
                    if not args.keep_going:
                        raise StopIteration
    except StopIteration:
        pass
    except (KeyboardInterrupt, Interrupted) as e:
        interrupted, failed = (e.args[0] if e.args else "SIGINT"), True
    except Unresolved as e:
        unresolved, failed = e, True
    finally:
        # (the cleanup and the report aren't cut short by another signal: a second Ctrl-C or TERM is ignored from here)
        for s in (signal.SIGINT, signal.SIGTERM, signal.SIGHUP):
            signal.signal(s, signal.SIG_IGN)
        if not args.dry_run:
            found, left = end_descendants()
            if found:
                print(f"ci-local: ended {found} leftover process(es)", flush=True)
            if left and not unresolved:
                unresolved, failed = Unresolved(left, "at the run's end"), True
        if unresolved:
            print(f"\nci-local: ABORTED: {unresolved}. The engine isn't restored, and everything is left as it is for "
                  f"inspection (end those processes by number, then `git status`)", flush=True)
        elif not args.dry_run:
            failed = restore_modules(state, start_modules) or failed
    if interrupted:
        print(f"\nci-local: interrupted ({interrupted})", flush=True)
    print("\n==== ci-local report")
    total = 0.0
    for n, combo, ok, secs, notes in report:
        total += secs
        print(f"{'ok  ' if ok else 'FAIL'} {secs / 60:6.1f} min  {n}{(' ' + str(combo)) if combo else ''}")
        for x in notes:
            if x.startswith(("FAILED", "failed", "ended")):
                print(f"            {x}")
    for n, why in skipped:
        print(f"skip            {n}: {why}")
    print(f"total {total / 60:.1f} min")
    if args.report_json:
        # (the same report, structured: each job run with its matrix combination, result and seconds; written whole, then
        #  renamed, so a reader never sees half of it)
        doc = {"v": 1, "sha": state["sha"], "failed": failed, "interrupted": interrupted, "unresolved": str(unresolved) if unresolved else None,
               "jobs": [{"name": n, "combo": combo or None, "index": i, "ok": ok, "seconds": round(secs, 3)} for (n, combo, ok, secs, _), i in zip(report, indices)],
               "skipped": [{"name": n, "why": why} for n, why in skipped]}
        # (a temporary name of its own beside the report: never another file's, such as another report's)
        fd, tmp = tempfile.mkstemp(prefix=".ci-local-report-", dir=os.path.dirname(os.path.abspath(args.report_json)))
        with os.fdopen(fd, "w") as f:
            json.dump(doc, f, allow_nan=False)
        os.chmod(tmp, 0o644)
        os.replace(tmp, args.report_json)
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
