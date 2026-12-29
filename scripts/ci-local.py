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
(`--only job#i` runs only its i-th, from 0, and `job#i+` the i-th and every one
after it, so a scheduler can spread one job's combinations over parallel runs). A
`uses:` step (checkout, setup-node, caches, artifacts) is skipped: the toolchains
it would install are DEVELOPMENT.md's prerequisites.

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
    "core-api-stamp": "stamping the Core API level: master's own commit and PR, with its App's token",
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
# (CI_LOCAL_CLEAN_IGNORED=1, set by a scheduler that reuses one checkout (ci/pretest's worker): before each job every
#  git-ignored path is removed as well, except what a runner's setup or the scheduler provides (KEEP_IGNORED: installed
#  packages, wasm/'s ignored contents (the engine modules the scheduler laid there and what goes with them, which
#  the engine restore at the end owns), cargo's target cache), so no job sees an earlier job's or the image bake's
#  build output, which a fresh runner never has (#7922: a census of callers in web/ counted copies in web/dist-cocalc/).
#  --list-clean prints what would be removed and removes nothing)
KEEP_IGNORED = re.compile(r"(?:^|/)node_modules(?:/|\Z)|^wasm/.|^engine/target(?:/|\Z)", re.S)
# (paths are git's own, never pathspecs: a directory named :cache or :(cache) is a name; and every path is matched whole
#  (\Z, re.S), so a name with a newline in it is judged as itself: Codex on #7931)


def _git(*args, data=None):
    r = subprocess.run(["git", "--literal-pathspecs", *args], cwd=ROOT, input=data, capture_output=True)
    return r


def _ignored(paths):
    """The subset of paths (relative, a directory with its trailing /) that git ignores. Raises if git can't say."""
    if not paths:
        return set()
    # (check-ignore takes no --literal-pathspecs: each path is asked as ./path, which git never reads as pathspec magic,
    #  and answered as asked)
    r = subprocess.run(["git", "check-ignore", "--stdin", "-z"], cwd=ROOT, capture_output=True,
                       input="\0".join("./" + p for p in paths).encode("utf-8", "surrogateescape") + b"\0")
    if r.returncode not in (0, 1):
        raise RuntimeError(f"git check-ignore exited {r.returncode}")
    return {x[2:] for x in r.stdout.decode("utf-8", "surrogateescape").split("\0") if x.startswith("./")}


def _nested_repo(full):
    """Whether the directory full is another git repository's work tree (its own .git, a directory or a file)."""
    return os.path.lexists(os.path.join(full, ".git"))


def _holds_kept(rel):
    """Whether anything under the directory rel (trailing /) is a kept path or another repository, which is never
    removed (git clean -X keeps it too: Codex's final round on #7931) (symlinks not followed)."""
    for dirpath, dirnames, filenames in os.walk(os.path.join(ROOT, rel.rstrip("/"))):
        base = os.path.relpath(dirpath, ROOT)
        if ".git" in dirnames or ".git" in filenames:
            return True
        for name in dirnames + filenames:
            if KEEP_IGNORED.search(name if base == "." else f"{base}/{name}"):
                return True
    return False


def ignored_to_clean():
    """The git-ignored paths under ROOT not kept (KEEP_IGNORED), a directory once with its trailing /. git lists an
    untracked directory whole even when only part of it is ignored, and an ignored directory may hold a kept path
    (a node_modules inside an ignored cache/): such a directory is walked instead, and only what is ignored and not kept
    is taken, so nothing that isn't ignored is removed and nothing kept is. Raises if git can't say."""
    r = _git("ls-files", "-z", "--others", "--ignored", "--exclude-standard", "--directory")
    if r.returncode != 0:
        raise RuntimeError(f"git ls-files exited {r.returncode}")
    # (each with whether git already said it's ignored: everything inside an ignored directory is)
    listed = [p for p in r.stdout.decode("utf-8", "surrogateescape").split("\0") if p]
    todo = [(p, None) for p in listed]
    out = []
    while todo:
        p, ign = todo.pop()
        if KEEP_IGNORED.search(p):
            continue
        full = os.path.join(ROOT, p.rstrip("/"))
        isdir = p.endswith("/") and os.path.isdir(full) and not os.path.islink(full)
        # (another repository inside this one, ignored or not: left whole, its own commits and all)
        if isdir and _nested_repo(full):
            continue
        if ign is None:
            ign = p in _ignored([p])
        if isdir and (not ign or _holds_kept(p)):
            kids = []
            for e in sorted(os.listdir(full)):
                q = os.path.join(full, e)
                kids.append(p + e + ("/" if os.path.isdir(q) and not os.path.islink(q) else ""))
            hits = set(kids) if ign else _ignored(kids)
            for q in kids:
                # (an ignored entry is taken or walked; a directory that isn't is walked for what in it is)
                if q in hits:
                    todo.append((q, True))
                elif q.endswith("/"):
                    todo.append((q, False))
        elif ign:
            out.append(p)
    # (once each, and nothing inside a directory that is itself removed)
    out = sorted(set(out))
    return [p for p in out if not any(d.endswith("/") and d != p and p.startswith(d) for d in out)]


def clean_ignored():
    """Removes ignored_to_clean()'s paths: a file or a symlink is unlinked (never followed), a directory removed whole.
    Each is checked gone afterwards; one that couldn't be removed raises, so no job runs beside stale output (Codex on
    #7931: a read-only directory)."""
    root = os.path.realpath(ROOT)
    for p in ignored_to_clean():
        full = os.path.join(root, p.rstrip("/"))
        if os.path.commonpath([root, os.path.realpath(os.path.dirname(full))]) != root:
            continue
        try:
            if os.path.islink(full) or not os.path.isdir(full):
                os.unlink(full)
            else:
                shutil.rmtree(full)
        except FileNotFoundError:
            pass
        except OSError as e:
            raise RuntimeError(f"ci-local: couldn't remove the ignored {p!r} before the job: {e.strerror}") from None
        if os.path.lexists(full):
            raise RuntimeError(f"ci-local: the ignored {p!r} is still there after its removal")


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


def long_choice(v):
    """The value of `${{ ... }}` with the long tier's choice known (needs.changes.outputs.long is 'true' with --long, else
    'false'), and whether that was enough to work it out. Only that context, fromJSON() and literals are read: a job's
    matrix and timeout are GitHub's to choose, so any other name (github.event_name, github.sha, format(), ...) is left
    unread wherever it stands, never answered with this run's own value."""
    t = re.fullmatch(r"\$\{\{\s*(.*?)\s*\}\}", str(v).strip())
    names = re.findall(r"[A-Za-z_][A-Za-z0-9_.*-]*", re.sub(r"'(?:[^']|'')*'", " ", t.group(1))) if t else []
    if not t or any(n not in ("needs.changes.outputs.long", "true", "false", "null") and n.lower() != "fromjson" for n in names):
        return None, False
    try:
        val, touched = evaluate(t.group(1), lambda n: (n == "needs.changes.outputs.long", "true" if LONG else "false"))
    except ExprError:
        return None, False
    return val, not touched


def job_timeout(job):
    """A job's timeout-minutes (GitHub's default 360): a positive number, or an expression that evaluates to one with
    the long tier's choice known (needs.changes.outputs.long is 'true' with --long, else 'false'), as
    `${{ needs.changes.outputs.long == 'true' && A || B }}`, with GitHub's own && / || (a falsy A falls to B). Any
    other context, or a result that isn't a positive number, isn't modelled, so it's refused before anything runs."""
    v = job.get("timeout-minutes", 360)
    if isinstance(v, bool):
        raise Unsupported(f"a timeout-minutes that isn't a number: {v}")
    if not isinstance(v, (int, float)):
        val, known = long_choice(v)
        if not known or isinstance(val, bool):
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
    which here is the full tier's (scripts/ci-paths.mjs as a dispatch: every value), or a list by the long tier's choice,
    `${{ fromJSON(needs.changes.outputs.long == 'true' && '[1, 2]' || '[1]') }}`."""
    if isinstance(v, list):
        return v
    t = re.fullmatch(r"\$\{\{\s*fromJSON\(needs\.changes\.outputs\.([A-Za-z0-9_]+)\)\s*\}\}", str(v).strip())
    if not t:
        val, known = long_choice(v)
        if known and isinstance(val, list) and val:
            return val
        raise Unsupported(f"a matrix value that isn't a list, the changes job's output or the long tier's choice: {v}")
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


STATUS_FNS = ("always", "success", "failure", "cancelled")


def truthy(v):
    return not (v is None or v is False or v == "" or v == 0)


def evaluate(expr, lookup, status=None):
    """(value, touched): the expression's value (str, float, bool or None) and the CI-only contexts it read. status
    ({"failed": bool}) is a step's if:, where GitHub's status functions mean: always() true, success() no earlier
    step failed, failure() one did, cancelled() false (a local run is never cancelled mid-job); elsewhere they're
    refused."""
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
        if f in STATUS_FNS:
            if status is None or args:
                raise ExprError(f"{fn}() outside a step's if:, or with arguments: {expr}")
            return {"always": True, "success": not status["failed"], "failure": status["failed"], "cancelled": False}[f]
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


def step_if(step):
    """A step's if:, without its ${{ }}."""
    cond = str(step.get("if", "")).strip()
    m = re.fullmatch(r"\$\{\{\s*(.*?)\s*\}\}", cond, re.S)
    return m.group(1) if m else cond


def step_runnable(step, combo):
    """Before anything runs: whether a step is a run: step ((True, "") or (False, "uses")), and its if: one this can
    read (else Unsupported, not guessed at). Whether it runs is step_condition's, at its turn."""
    if "run" not in step:
        return False, "uses"
    cond = step_if(step)
    if cond:
        try:
            evaluate(cond, lambda n: (True, combo[n[7:]]) if n.startswith("matrix.") and n[7:] in combo else (False, None), {"failed": False})
        except ExprError as e:
            raise Unsupported("an if: this can't evaluate: " + cond + f" ({e})")
    return True, ""


def step_condition(step, ctx, failed):
    """At a step's turn: (runs, why not), as GitHub decides. The if: is evaluated with what this run knows (the
    matrix, earlier steps' outputs, the changes job's outputs, github.event_name, the status functions); without a
    status function it's success() && it, as on GitHub. A condition that reads a context only CI has (vars.*, another
    job's result, github.ref) skips the step, named in the report."""
    cond = step_if(step)
    if not cond:
        return (not failed), ""
    if not re.search(r"\b(" + "|".join(STATUS_FNS) + r")\s*\(", cond) and failed:
        return False, ""
    v, touched = evaluate(cond, context_lookup(ctx), {"failed": failed})
    if touched:
        return False, "a CI-only condition: " + cond
    return (True, "") if truthy(v) else (False, f"its if: is false here ({cond})")


def order(jobs):
    names = [n for n in jobs if n not in ENGINE_ORDER]
    return names + [n for n in ENGINE_ORDER if n in jobs]


# ---- owned processes: found by ancestry from this process (the subreaper of what steps leave), never by name

# (macOS has no subreaper and no /proc: there, what a step leaves is found by ancestry from this process AND by the
#  process groups of the steps' own sessions (each step starts one), from ps, this user's processes only. A process
#  that starts a session of its own and outlives its parent escapes that; the report says the run used this mode.)
WEAK = False
STEP_GROUPS = set()


def ps_descendants():
    ps = subprocess.Popen(["ps", "-axo", "pid=,ppid=,pgid=,uid=,stat="], stdout=subprocess.PIPE, text=True)
    text, _ = ps.communicate()
    me, uid, kids, grouped = os.getpid(), os.getuid(), {}, []
    for line in text.splitlines():
        try:
            pid, ppid, pgid, puid, stat = line.split(None, 4)
            pid, ppid, pgid, puid = int(pid), int(ppid), int(pgid), int(puid)
        except ValueError:
            continue
        # (not ps itself, which is this process's child while it lists)
        if puid != uid or stat.startswith("Z") or pid in (me, ps.pid):
            continue
        kids.setdefault(ppid, []).append(pid)
        if pgid in STEP_GROUPS:
            grouped.append(pid)
    out, todo = [], [me]
    while todo:
        for c in kids.get(todo.pop(), []):
            out.append(c)
            todo.append(c)
    return out + [p for p in grouped if p not in out]


def descendants():
    """Every live process under this one, by ppid ancestry (orphans re-parent here: set_subreaper)."""
    if WEAK:
        return ps_descendants()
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
    global WEAK
    if sys.platform == "darwin":
        WEAK = True
        return True
    try:
        PR_SET_CHILD_SUBREAPER = 36
        return ctypes.CDLL(None, use_errno=True).prctl(PR_SET_CHILD_SUBREAPER, 1, 0, 0, 0) == 0
    except (OSError, AttributeError):
        return False


# (the six modules engine-wasm's build-engine.mjs writes; wasm/pins.json pins each, but pending pins may omit one just
# added to MODULES, design/wasm-artifacts.md section 13 "Adding a module": its pin reads None, and there is no pin to
# restore it to)
MODULES = ["sagebrush-engine.wasm", "sagebrush-raster.wasm", "sagebrush-mp.wasm", "sagebrush-nd.wasm", "sagebrush-skltree.wasm", "sagebrush-algos.wasm", "sagebrush-cloud-core.wasm"]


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


# (a pin that can't be read: no sha256 ever equals it, so every module counts as not its pin, as before)
UNREADABLE = "unreadable"


def _no_duplicate_keys(pairs):
    """json's object_pairs_hook: a key named twice in one object (after decoding, so an escaped spelling too) makes the
    pins unreadable, never the last one silently winning (the Codex review of #16719)."""
    keys = [k for k, _ in pairs]
    if len(set(keys)) != len(keys):
        raise ValueError("a key named twice")
    return dict(pairs)


def pin_shas():
    """Each module's pin (wasm/pins.json); None for one readable pins omit (a module just added, its pins pending), and
    UNREADABLE for every one when the pins can't be read (or name a key twice anywhere)."""
    try:
        with open(os.path.join(ROOT, "wasm", "pins.json")) as f:
            mods = json.load(f, object_pairs_hook=_no_duplicate_keys)["modules"]
        return {m: mods[m]["sha256"] if m in mods else None for m in MODULES}
    except (OSError, KeyError, ValueError, TypeError, AttributeError):
        return dict.fromkeys(MODULES, UNREADABLE)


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
        # (only `names`: pending pins may omit a module just added, which has no pin to fetch, #16210; unpinned() never
        # names one)
        r = subprocess.run(["node", "--input-type=module", "-e",
                            "import { fetchModules } from './scripts/wasm-fetch.mjs'; await fetchModules({ root: process.env.CI_LOCAL_WASM_ROOT, modules: JSON.parse(process.env.CI_LOCAL_WASM_NAMES) })"],
                           cwd=ROOT, env={**os.environ, "CI_LOCAL_WASM_ROOT": tmp, "CI_LOCAL_WASM_NAMES": json.dumps(list(names))})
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


def as_on_ci():
    """In each step's process, before bash: what a GitHub runner's step starts with, whatever this run inherited (a
    `make test &` or nohup ignores SIGINT, and a test that interrupts itself then hangs; a desktop's umask may be 002)."""
    for sig in (signal.SIGINT, signal.SIGQUIT):
        signal.signal(sig, signal.SIG_DFL)
    os.umask(0o022)


# (each make test lane's own port for CI's fixed one: ci.yml's web jobs serve and test on 127.0.0.1:8765, and two lanes
#  at once would otherwise share it, one testing the other's build. ci.yml's steps name it; the tests default to it
#  through SB_URL, which a lane's steps then get)
CI_PORT = "8765"


def lane_port(text):
    port = os.environ.get("CI_LOCAL_PORT", "")
    if not re.fullmatch(r"[1-9][0-9]{3,4}", port) or port == CI_PORT:
        return text
    return re.sub(r"(?<![0-9])" + CI_PORT + r"(?![0-9])", port, text)


def step_shell(step, job, wf):
    """GitHub's shell for a run: step on Linux: `shell: bash` (the step's, else the job's or the workflow's defaults)
    is bash --noprofile --norc -eo pipefail; none named is bash -e, without pipefail (GitHub's default)."""
    named = step.get("shell") or ((job.get("defaults") or {}).get("run") or {}).get("shell") \
        or ((wf.get("defaults") or {}).get("run") or {}).get("shell")
    if named == "bash":
        return ["bash", "--noprofile", "--norc", "-eo", "pipefail", "-c"]
    if named is None:
        return ["bash", "-e", "-c"]
    raise Unsupported(f"a step's shell this doesn't model: {named}")


def run_step(script, cwd, env, limit, inject=False, shell=("bash", "-eo", "pipefail", "-c")):
    """One step's script in its own session, bounded by limit seconds. On a timeout or an interruption everything
    under this process is ended (and checked gone) at once; otherwise what the step leaves runs on into the job's
    later steps, as on CI, and is ended at the job's end. Every wait after an ending is bounded; anything that won't
    end raises Unresolved (inject: the fixtures' CI_LOCAL_FAULT_UNRESOLVED=<job>:step, an injected leftover at the
    timeout, no real process). Returns (code, cleanup note or "")."""
    p = subprocess.Popen([*shell, script], cwd=cwd, env=env, start_new_session=True,
                         preexec_fn=as_on_ci)
    STEP_GROUPS.add(p.pid)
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


def run_job(name, job, combo, args, state, index=0, total=1):
    """Run one job (one matrix combination) from a fresh checkout's generated state. Returns (ok, seconds, notes)."""
    if not args.dry_run:
        for d in GENERATED:
            shutil.rmtree(os.path.join(ROOT, d), ignore_errors=True)
        if os.environ.get("CI_LOCAL_CLEAN_IGNORED") == "1":
            clean_ignored()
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
    # (the scheduler's request is for this run, not for a ci-local a step runs (checks runs test-ci-local-json.mjs:
    #  Codex on #7931))
    env.pop("CI_LOCAL_CLEAN_IGNORED", None)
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
            continue
        # (whether it runs, as GitHub decides at its turn: after a failure only a status function lets it)
        runs, why = step_condition(step, ctx, failed is not None)
        if not runs:
            if why:
                notes.append(f"skipped ({why}): {label}")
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
            # (the workflow's, the job's and the step's own env only: never an inherited value, such as a sha)
            ours = set(state["workflow_env"]) | set(job.get("env") or {}) | set(step.get("env") or {})
            script = lane_port(script)
            senv = {k: lane_port(v) if k in ours else v for k, v in senv.items()}
            # (and the tests' own default: ~100 web tests read SB_URL, else http://127.0.0.1:8765/, and CI's steps
            #  mostly leave it unset)
            if lane_port(CI_PORT) != CI_PORT and "SB_URL" not in ours:
                senv["SB_URL"] = f"http://127.0.0.1:{lane_port(CI_PORT)}/"
            code, cleanup = run_step(script, cwd, senv, limit, inject=os.environ.get("CI_LOCAL_FAULT_UNRESOLVED") == f"{name}:step",
                                     shell=step_shell(step, job, state["workflow"]))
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
        # (every group of this job's steps is gone: a later process can't be taken for one by a reused pid)
        STEP_GROUPS.clear()
    shutil.rmtree(temp, ignore_errors=True)
    shutil.rmtree(files, ignore_errors=True)
    return failed is None, time.time() - t0, notes + ([failed] if failed else [])


def unpinned(start, pins):
    """The modules that aren't their pin (a local build, or missing): engine-wasm's build would write over them.  A
    module without a pin yet (pending pins omit it) isn't one: there is no pin to restore it to, so its build is kept."""
    return [m for m in MODULES if pins[m] is not None and (start[m] is None or start[m] != pins[m])]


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
        if pins[m] is None:
            # (no pin yet: nothing to restore it to; this run's build stays, and is named)
            print(f"ci-local: wasm/{m} has no pin yet (pending pins omit it): this run's build of it is left in place", flush=True)
            continue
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
    ap.add_argument("--list-clean", action="store_true", help="print the git-ignored paths CI_LOCAL_CLEAN_IGNORED=1 would remove before each job, remove nothing")
    args = ap.parse_args()
    if args.list_clean:
        # (one JSON string a line: a name with a newline in it is still one line)
        for p in ignored_to_clean():
            print(json.dumps(p))
        return
    global LONG
    LONG = args.long
    wf = load()
    jobs = wf["jobs"]
    # (an --only item is a job, job#i: only its i-th matrix combination, from 0, or job#i+: the i-th and every one after.
    #  A scheduler plans from master's workflow, and a PR may change a job's matrix: a combination this workflow
    #  doesn't have is skipped and said, never fatal, and the last unit is #i+ so a combination the PR added still runs.
    #  A job named whole runs whole, whatever units of it are named too)
    picks = {}
    for item in (args.only.split(",") if args.only else []):
        n, hash_, i = item.partition("#")
        if hash_ and not re.fullmatch(r"[0-9]{1,4}\+?", i):
            sys.exit(f"ci-local: --only {item}: the combination is a number from 0, or one with + for it and the rest")
        if not hash_:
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
    # (each job's matrix resolved once: its values may come from a resolver, ci-paths.mjs, which is slow to run)
    resolved = {}
    def combos_of(n):
        if n not in resolved:
            resolved[n] = matrix_of(jobs[n])
        return resolved[n]
    def chosen(n):
        """The combinations of job n this run runs, by number."""
        k = len(combos_of(n))
        sel = picks.get(n)
        return [i for i in range(k) if not sel or any(i == j or (tail and i > j) for j, tail in sel)]
    for n, sel in picks.items():
        k = len(combos_of(n)) if sel and n in plan else 0
        for i, tail in sorted(sel or ()):
            if i >= k and not tail:
                skipped.append((f"{n}#{i}", f"{n} has {k} matrix combination(s) in this workflow"))
    if args.list_json:
        # (units: this ci-local takes --only job#i and job#i+, so a scheduler may split a job's combinations; runs:
        #  the combinations this run would run)
        print(json.dumps({"jobs": [{"name": n, "runs": len(chosen(n)), "timeout_minutes": job_timeout(jobs[n])} for n in plan],
                          "skipped": [{"name": n, "why": why} for n, why in skipped], "units": True}))
        return
    if args.list:
        for n in plan:
            ms = [combos_of(n)[i] for i in chosen(n)]
            print(f"{n}: {len(ms)} run(s){'  ' + str([list(m.values())[0] for m in ms if m]) if ms and ms != [{}] else ''}")
        for n, why in skipped:
            print(f"(skipped) {n}: {why}")
        return
    # (refused before anything runs: a construct this doesn't model, in any planned job)
    try:
        for n in plan:
            job_timeout(jobs[n])
            for combo in [combos_of(n)[i] for i in chosen(n)]:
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
    if WEAK and not args.dry_run:
        print("ci-local: macOS: no subreaper; what steps leave is found by ancestry and by their process groups "
              "(a process that starts its own session and outlives its parent isn't found)", flush=True)
    # (a TERM or HUP to this run ends the running step and its processes, then reports, like Ctrl-C)
    def stop(sig, _frame):
        raise Interrupted(signal.Signals(sig).name)
    signal.signal(signal.SIGTERM, stop)
    signal.signal(signal.SIGHUP, stop)
    # (engine_ran: this run's engine is fresh. CI_LOCAL_ENGINE_BUILT=1 says a scheduler built M's engine into wasm/ before
    #  this run (ci/pretest's worker-run --engine-build), so its engine jobs are the engine pass from the start)
    state = {"sha": sha, "workflow": wf, "workflow_env": wf.get("env") or {}, "built": None,
             "engine_ran": os.environ.get("CI_LOCAL_ENGINE_BUILT") == "1"}
    report = []
    failed = False
    interrupted = None
    unresolved = None
    # (CI_LOCAL_JOB_MARKERS=1: a line before and after each job run, so a scheduler reading the output (ci/pretest's
    #  worker-run) can tell which lines are whose without parsing step headers)
    markers = os.environ.get("CI_LOCAL_JOB_MARKERS") == "1"
    try:
        for n in plan:
            combos = combos_of(n)
            for index in chosen(n):
                combo = combos[index]
                if markers:
                    print(f"::ci-local-job:: start {n} {index}", flush=True)
                ok, secs, notes = run_job(n, jobs[n], combo, args, state, index, len(combos))
                if markers:
                    # (a failed run names its failing step inside its own markers, so a scheduler keeping the run's last
                    #  lines has it even when that step's output ended long before (ci/pretest's tails: web-runner on
                    #  run 2626-mxgnwlw9 showed only a passing step); the report after the last job is never kept)
                    # (on a line of its own, even after output with no newline; the label's first line only, so a block
                    #  label can't push it out of the tail; marker text in a label defused, so the tail's reader doesn't cut
                    #  the line there; and no "<job>:" before it, which a job named like a key (cache-key) would have
                    #  redacted: Codex on #7925)
                    step = next((x for x in reversed(notes) if str(x).startswith("FAILED")), None) if not ok else None
                    if step:
                        # (not cut: a cut label could end inside a URL's userinfo, which redaction then misses; the
                        #  tail's own bound applies to the whole line; a label whose first line is blank gives its first
                        #  line that isn't: Codex's final round on #7925)
                        ls = str(step).splitlines() or [""]
                        first = ls[0] if ls[0].rstrip()[-1:] != ":" else ls[0].rstrip() + " " + next((x.strip() for x in ls[1:] if x.strip()), "")
                        first = first.replace("::ci-local-job::", "ci-local-job")
                        print(f"\nci-local: job {n} {first}", flush=True)
                    print(f"::ci-local-job:: end {n} {index} {'ok' if ok else 'fail'}", flush=True)
                report.append((n, combo, ok, secs, notes, index))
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
    for n, combo, ok, secs, notes, _ in report:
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
               "processes": "process groups (macOS: no subreaper)" if WEAK else "subreaper",
               "jobs": [{"name": n, "combo": combo or None, "index": i, "ok": ok, "seconds": round(secs, 3)} for n, combo, ok, secs, _, i in report],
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
