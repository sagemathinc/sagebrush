"""Adjudicate individual fields before picking the shrink predicate."""
import math
import re
import struct
import subprocess
import time

import compare as cmp
from fz_common import ORACLE, expired, oracle, read


def valid(state):
    obs = state["observation"]
    return state["status"] == "ok" and not obs.get("fatal") and not obs.get("observer_errors")


def power_case(info, n, s, d, rule):
    p = d["path"]
    m = re.fullmatch(r"(?:s(\d+)\.result|final\.([^.]+))\.(?:bits\[(\d+)\]|v)\[[01]\]", p)
    sid = cmp.owner(info, p)
    if not m or cmp.tolerance_op(info, p) not in rule["ops"]:
        return None

    def encoded(obs):
        if m[1]:
            return cmp.stmt(obs, sid).get("result", {})
        return obs.get("final", {}).get("vars", {}).get(m[2], {})

    a, b = encoded(n), encoded(s)
    dtype = a.get("dtype", a.get("t", "").removeprefix("numpy."))
    if dtype not in rule["dtypes"] or any(a.get(k) != b.get(k) for k in ("t", "dtype", "shape")):
        return None
    i = int(m[3] or 0)
    try:
        parts = [e["bits"][i] if m[3] else e["v"] for e in (a, b)]
        values = [[cmp.decode(x, dtype, p) for x in pair] for pair in parts]
        if not all(x and math.isfinite(x) for pair in values for x in pair):
            return None
        bits = struct.pack("<2" + cmp.FORMATS[dtype], *values[0]).hex()
    except (KeyError, ValueError, IndexError, TypeError, struct.error):
        return None
    return dict(d, dtype=dtype, index=i, shape=a.get("shape", []), bits=bits)


def adjudicate(batch, path, info, n, s, diffs, rules, referee):
    noise = {}
    args = batch.args
    rule = rules.get("sagebrush-more-accurate")
    if rule and referee:
        cases = [case for d in diffs if (case := power_case(info, n, s, d, rule))]
        if cases:
            if expired(args) or not batch.reserve(1):
                return None
            start = time.monotonic()
            try:
                paths = oracle(args, {"cases": cases, "source": path.read_text(),
                                      "branches": rule["branches"]["power"],
                                      "module_dir": str(args.observer.resolve().parent)})
                noise.update(dict.fromkeys(paths, "sagebrush-more-accurate"))
            except (ValueError, OSError, subprocess.TimeoutExpired):
                pass  # Missing or ambiguous operands must never excuse a finding.
            batch.seconds["numpy"] += time.monotonic() - start
    blas_ops = rules.get("blas-order", {}).get("ops", [])
    paths = [d["path"] for d in diffs if cmp.operation(info, d["path"]) in blas_ops
             and re.search(r"\.(?:bits|v)(?:\[\d+\])*$", d["path"])]
    if paths:
        sandy = batch.single("numpy", path, dict(ORACLE, OPENBLAS_CORETYPE="Sandybridge"))
        if sandy is None:
            return None
        if valid(sandy):
            other, actual = cmp.flatten(sandy["observation"]), cmp.flatten(s)
            for p in paths:
                if p in actual[0] and cmp.equal(info, p, other, actual):
                    noise[p] = "blas-order"
    return noise


class Cases:
    def __init__(self, gen, registry, provenance):
        self.gen = gen
        self.absent = cmp.absent_names(registry)
        self.known = read(cmp.ROOT / "KNOWN.json")
        self.rules = provenance["noise_rules"]
        self.referee = provenance["referee"] != "unavailable"

    def evaluate(self, batch, path, ast, states, excluded=None):
        info = self.gen.stmt_info(ast)
        ops, tags = self.gen.ast_ops(ast), self.gen.ast_tags(ast)
        reference = states["numpy"]
        reference["class"] = "reference"
        if not valid(reference):
            excluded = excluded or "invalid oracle observation"
        record = {"id": ast["id"], "seed": ast["seed"], "ops": ops, "tags": tags,
                  "engines": states}
        if excluded:
            record["excluded"] = excluded
        n = reference["observation"]
        for name in batch.commands:
            if name == "numpy":
                continue
            state = states[name]
            if excluded:
                state["class"] = "excluded"
                continue
            for attempt in range(2):
                s = cmp.evidence(state["observation"], state)
                diffs, gaps = cmp.differences(info, n, s, self.absent)
                if attempt or state.get("order") or state.get("batch_only") or \
                        not any(d["class"] == "crash" for d in diffs):
                    break
                retry = batch.single(name, path)
                if retry is None:
                    return None
                states[name] = state = retry
            noise = adjudicate(batch, path, info, n, s, diffs, self.rules, self.referee)
            if noise is None:
                return None
            state["noise_fields"] = noise
            state.update(cmp.classify(info, ops, tags, diffs, gaps, self.known, noise, s))
        master = list(batch.commands)[1]
        record["master"] = master
        if not excluded and "head" in states and master != "head":
            def obs(name):
                return cmp.evidence(states[name]["observation"], states[name])
            record["gate"] = cmp.gate(info, n, obs(master), obs("head"))
        return record


def mark_order(a, b, original, shuffled):
    left = cmp.flatten(cmp.evidence(a["observation"], a))[0]
    right = cmp.flatten(cmp.evidence(b["observation"], b))[0]
    for field in sorted(left.keys() | right.keys(), key=cmp.order):
        x, y = left.get(field, cmp.ABSENT), right.get(field, cmp.ABSENT)
        if not cmp.exact(x, y):
            a["order"] = {"path": field, "before": x, "after": y,
                          "original": original, "shuffled": shuffled}
            break
