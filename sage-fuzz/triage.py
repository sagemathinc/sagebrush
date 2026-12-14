"""Classify each differing label, reduce it, and draft local issues by signature."""
import hashlib
import json
import math
import re
import threading
import time
from collections import Counter, defaultdict, deque
from concurrent.futures import FIRST_COMPLETED, ThreadPoolExecutor, wait
from contextlib import ExitStack
from decimal import Decimal, localcontext
from pathlib import Path

from gen import generate, render
from registry import OPS
from run import ROOT, brush, checkpoint, oracle, parts, regression
from shrink import shrink

KNOWN = json.loads(Path(__file__).with_name("known.json").read_text())
INTERNAL = {"ERR " + x for x in ("AttributeError", "KeyError", "IndexError", "RecursionError",
                                  "EnginePanic", "Timeout")}
EXCLUDED = ["RNG streams", "GAP-backed operations", "plots beyond existence", "interactive features"]
NUMBER = re.compile(r"[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?")


def one_ulp(u, v):
    return u != v and math.isfinite(u) and math.isfinite(v) and math.nextafter(u, v) == v


def adjacent(a, b, parent, exact_a="", exact_b=""):
    if parent == "Complex Double Field" and exact_a and exact_b:
        # Compare components even when the display omits a zero component.
        pairs = zip(exact_a.split(","), exact_b.split(","), strict=True)
        changed = [(float.fromhex(x), float.fromhex(y)) for x, y in pairs if x != y]
        return len(changed) == 1 and one_ulp(*changed[0])
    if not all(NUMBER.fullmatch(v) and re.search("[.eE]", v) for v in (a, b)):
        return False
    if parent in ("Real Double Field", "Complex Double Field"):
        # Shortest round-tripping decimals give no decimal precision.
        return one_ulp(float(a), float(b))
    mp = re.fullmatch(r"(?:Real|Complex) Field with (\d+) bits of precision", parent)
    if not mp:
        return False
    digits = max(2, math.floor((int(mp[1]) - 1) * math.log10(2)))
    x, y = Decimal(a), Decimal(b)
    if any(len(v.as_tuple().digits) != digits for v in (x, y)):
        return False
    with localcontext() as ctx:
        ctx.prec = digits
        return min(x, y).next_plus() == max(x, y)


LABEL = re.compile(r"v\d+")
PYCLASS = re.compile(r"<class '([\w.]+)'>")


def cascade(s, refs, gots):
    """True when an operand is an earlier label that failed on Sagebrush but not in Sage: the
    difference follows from that failure, which has its own case."""
    for a in s.args:
        for j in LABEL.findall(a.text):
            g, r = gots.get(j, ""), refs.get(j, "")
            if g.startswith("ERR ") and not r.startswith("ERR "):
                return True
    return False


# Library classes that behave alike for an operation (same methods and values), checked
# against Sage 10.10; any other class difference is a parent difference (Codex review of #15489:
# a general rule hid a factorization whose .unit() failed).
EQUIVALENT_CLASSES = {
    "exact.factor": {frozenset({"sage.structure.factorization_integer.IntegerFactorization",
                                "sage_all.Factorization"})},
    "poly.factor": {frozenset({"sage.structure.factorization.Factorization",
                               "_sage_poly.PolyFactorization"})},
}


def same_but_class_name(op, a, b):
    """Both parents are Python classes that this operation's allowlist pairs as equivalent."""
    x, y = PYCLASS.fullmatch(a), PYCLASS.fullmatch(b)
    return bool(x and y) and frozenset({x.group(1), y.group(1)}) in EQUIVALENT_CLASSES.get(op, ())


def classify(s, ref, got, refused=False, refs=None, gots=None):
    if ref == got:
        return None
    if got in ("ERR EnginePanic", "ERR Timeout"):
        # (a process fault is never a cascade or a refusal: it keeps its own identity)
        return "Crash/hang"
    if refused:
        return "Refusal"
    if "SKIP" in (ref, got) or (refs is not None and cascade(s, refs, gots)):
        return "Cascade"
    for rule in KNOWN:
        if "expr" in rule and all(re.fullmatch(rule[k], v) for k, v in
                                  [("expr", s.expr), ("sage", ref), ("brush", got)]):
            return "Known difference"
    if got in ("ERR EnginePanic", "ERR Timeout"):
        return "Crash/hang"
    if s.op in ("files.save", "files.load", "files.plot"):
        return "Data loss"
    if ref.startswith("ERR "):
        return "Exception type" if got.startswith("ERR ") else "Error vs value"
    if got in INTERNAL:
        return "Crash/hang"
    if got.startswith("ERR "):
        return "Error vs value"
    (a, x, p), (b, y, q) = parts(ref), parts(got)
    if (a, x) == (b, y):
        if same_but_class_name(s.op, p, q):
            return "Class name"
        return "Silent wrong (parent)"
    if p == q and adjacent(a, b, p, x, y):
        return "Silent wrong (last digit)"
    return "Silent wrong (value)"


def signature(group, program, ref, got):
    ops = sorted({s.op for s in program.values()})
    parents = sorted({a.parent for s in program.values() for a in s.args})
    line = [NUMBER.sub("#", v) for v in (ref, got)]
    return hashlib.sha1(json.dumps([group, ops, parents, line]).encode()).hexdigest()


def actionable(group, ref):
    return group not in ("Refusal", "Known difference", "Exception type", "Cascade", "Class name") and not (
        group == "Error vs value" and ref.startswith("ERR "))


def route(op, group):
    if group == "Crash/hang":
        return "Python runtime"
    if op == "poly.factor":
        return "Polynomial factorization"
    if op.startswith(("fields.", "coercion.")):
        return "Real, complex and NumPy numerics"
    return "Sage layer"


def reduce_case(row, program, k):
    ref, got = row["sage"], row["brush"]
    group = classify(program[k], ref[k], got[k], k in row["refused"], ref, got)
    steps = shrink(program, k)
    best = program
    accept = None
    while (p := next_candidate(steps, accept)):
        r, b, flags = yield p
        accept = (k in b and classify(p[k], r[k], b[k], k in flags, r, b) == group
                  and r[k].startswith("ERR ") == ref[k].startswith("ERR ")
                  and (group != "Crash/hang" or b[k] == got[k])
                  and all(b.get(j) == r[j] or (b.get(j), r[j]) == (got.get(j), ref.get(j))
                          for j in p if j != k))
        if accept:
            best, ref, got = p, r, b
    sig = signature(group, best, ref[k], got[k])
    return dict(seed=row["seed"], label=k, op=program[k].op, group=group, signature=sig,
                program=render(best), sage=ref, brush=got, bug=actionable(group, ref[k]))


def next_candidate(steps, accept):
    try:
        return steps.send(accept)
    except StopIteration:
        return None


def evaluate(jobs, run, head):
    # Independent, single-expression trials can share a generated program. There
    # is still one CLI invocation per file. Never combine programs with bindings.
    refs = [run(q) for _, q in jobs]

    def separately():
        answers = []
        for (_, q), ref in zip(jobs, refs):
            got, flags = brush(q, head or ROOT)
            if head:
                base = brush(q)[0]
                got = {k: v for k, v in got.items() if v == ref[k] or regression(ref[k], v, base.get(k))}
            answers.append((ref, got, flags))
        return answers

    if len(jobs) == 1:
        return separately()
    p = {f"v{i}": next(iter(q.values())) for i, (_, q) in enumerate(jobs)}
    got, flags = brush(p, head or ROOT)
    base = brush(p)[0] if head else None
    answers = []
    if len(got) != len(p) or any(v in ("ERR EnginePanic", "ERR Timeout") for v in got.values()):
        # Do not attribute the cost of other expressions to a single trial.
        return separately()
    for name, ref in zip(p, refs):
        k, = ref
        ok = name in got and (base is None or regression(ref[k], got[name], base.get(name)))
        answers.append((ref, {k: got[name]} if ok else {}, [k] if name in flags else []))
    return answers


def reduce_all(rows, args, pin):
    local = threading.local()
    servers = ExitStack()

    def test(jobs):
        if not hasattr(local, "run"):
            _, local.run = servers.enter_context(oracle(pin))
        return evaluate(jobs, local.run, args.head)

    # Advance each reducer as soon as its trial completes. A single timeout
    # must not stall all the other workers at every step of delta debugging.
    separate, plain, numpy = deque(), deque(), deque()
    faults = set()

    def enqueue(task, p):
        queue = separate
        if len(p) == 1 and task not in faults:
            queue = numpy if "np." in next(iter(p.values())).expr else plain
        queue.append((task, p))

    for row in rows:
        if not row["cases"]:
            continue
        p = generate(row["seed"], args.area)[1]
        for k in row["cases"]:
            task = reduce_case(row, p, k)
            if row["brush"][k] in ("ERR Timeout", "ERR EnginePanic"):
                faults.add(task)
            enqueue(task, next(task))
    active = {}
    with servers, ThreadPoolExecutor(args.workers) as pool:
        while active or separate or plain or numpy:
            while len(active) < args.workers and (separate or plain or numpy):
                queue = separate or max((plain, numpy), key=len)
                size = 1 if queue is separate else min(20, len(queue))
                jobs = [queue.popleft() for _ in range(size)]
                active[pool.submit(test, jobs)] = jobs
            done, _ = wait(active, return_when=FIRST_COMPLETED)
            for future in done:
                for (task, _), answer in zip(active.pop(future), future.result(), strict=True):
                    try:
                        enqueue(task, task.send(answer))
                    except StopIteration as stop:
                        yield stop.value


def draft(c, info, seeds):
    def lines(rows):
        return "\n".join(f"{k} | {v}" for k, v in rows.items())

    return f"""# {c['group']} in `{c['op']}`

Labels `fuzz-sage`, `{c['group']}`
Route to {route(c['op'], c['group'])}
Seed {c['seed']}, signature `{c['signature']}`
Seen again {len(seeds)-1} times, seeds {seeds[1:]}

```python
{c['program'].rstrip()}
```

Sage 10.10

```
{lines(c['sage'])}
```

Sagebrush

```
{lines(c['brush'])}
```

Provenance

```json
{json.dumps(info, indent=2)}
```
"""


def reductions(rows, args, pin):
    # run.py verifies provenance before allowing a resume.
    path = args.out / "cases.jsonl"
    pending = {(r["seed"], k) for r in rows for k in r["cases"]}
    if args.resume:
        for case in checkpoint(path):
            pending.remove((case["seed"], case["label"]))
            yield case
    remaining = [dict(r, cases=[k for k in r["cases"] if (r["seed"], k) in pending]) for r in rows]
    with path.open("a" if args.resume else "x", buffering=1) as f:
        for case in reduce_all(remaining, args, pin):
            f.write(json.dumps(case) + "\n")
            yield case


def report(args, info, start):
    out = args.out
    rows = sorted(map(json.loads, (out / "results.jsonl").read_text().splitlines()), key=lambda r: r["seed"])
    if [r["seed"] for r in rows] != list(range(args.seed, args.seed + args.count)):
        raise ValueError("Incomplete run")
    draws = Counter({f"{a}.{o}": 0 for a in OPS for o in OPS[a]})
    shapes = defaultdict(set)
    for row in rows:
        for s in generate(row["seed"], args.area)[1].values():
            draws[s.op] += 1
            shapes[s.op].add(s.expr)

    classes, bugs, gaps = Counter(), Counter(), Counter()
    grouped = defaultdict(list)
    issues = out / "issues"
    issues.mkdir(exist_ok=True)
    for c in reductions(rows, args, info["pin"]):
        grouped[c["signature"]].append(c)
        classes[c["group"]] += 1
        if c["group"] == "Refusal":
            gaps[c["op"]] += 1
    previous = getattr(args, "seen", None)
    seen = Counter(json.loads(previous.read_text()) if previous else {})
    for sig, cases in grouped.items():
        cases.sort(key=lambda c: (len(c["program"]), c["seed"], c["label"]))
        first = cases[0]
        if first["bug"]:
            path = issues / f"{sig}.md"
            if not seen[sig]:
                bugs[first["group"]] += 1
                path.write_text(draft(first, info, [c["seed"] for c in cases]))
            else:
                path.write_text(f"Seen again {len(cases)} times, seeds {[c['seed'] for c in cases]}\n")
            seen[sig] += len(cases)
    (out / "seen.json").write_text(json.dumps(seen, sort_keys=True))
    elapsed = time.time() - start
    counts = dict(programs=len(rows), areas=Counter(r["area"] for r in rows), classes=classes,
                  operations=draws, never=sorted(k for k in draws if not draws[k]), excluded=EXCLUDED,
                  variations={k: len(v) for k, v in shapes.items()},
                  bugs=bugs, refusals=gaps, leaks=sum(len(r["leaks"]) for r in rows),
                  seconds=elapsed, cost=elapsed * args.rate / 3600)
    (out / "summary.json").write_text(json.dumps(counts, indent=2))
    print(f"Sage | {len(rows)} programs | new bugs {dict(bugs)} | never {counts['never']} | "
          f"leaks {counts['leaks']} | ${counts['cost']:.3f}")
    if args.head and grouped:
        raise SystemExit(1)
