"""Minimize each reportable engine difference on the saved generator tree."""
import json
import re
import time
from copy import deepcopy

from gen import literal, render, walk
from run import arguments, batch, evaluate
from triage import decision

LIMIT = 300
SIMPLE = {
    "integer": ["0L", "NA_integer_"], "double": ["0", "NA_real_"],
    "logical": ["TRUE", "NA"], "character": ['""', "NA_character_"],
    "complex": ["0i", "NA_complex_"], "list": ["list()"], "date": ['as.Date("1970-01-01")'],
    "matrix": ["matrix(0)"], "factor": ["factor(0)"], "frame": ['data.frame(x=0,g="")'],
}


def valid(body):
    bound = set()
    for stmt in body:
        if any(n["var"] not in bound for n in walk(stmt["expr"]) if "var" in n):
            return False
        if "bind" in stmt:
            bound.add(stmt["bind"])
    return True


def deletions(items):
    # ddmin partitions, including the whole sequence and each singleton.
    width = len(items)
    while width:
        for i in range(0, len(items), width):
            yield items[:i] + items[i + width:]
        width = (width + 1) // 2 if width > 1 else 0


def bindings(body):
    for i, stmt in enumerate(body):
        if "bind" not in stmt:
            continue
        other = deepcopy(body[:i] + body[i+1:])
        uses = [n for s in other for n in walk(s["expr"]) if n.get("var") == stmt["bind"]]
        if len(uses) <= 1:
            for node in uses:
                node.clear()
                node.update(stmt["expr"])
            yield other
        if not uses:
            yield body[:i] + [{"expr": stmt["expr"]}] + body[i+1:]


def alternatives(node, step):
    kind = node["type"]
    if step == 3 and ("op" in node or "var" in node):
        for value in SIMPLE.get(kind, []):
            yield literal(value, kind)
    if step == 4:
        if "vector" in node:
            for shorter in deletions(node["vector"]):
                yield dict(node, vector=shorter)
        if "value" in node:
            value = node["value"]
            for smaller in SIMPLE.get(kind, []):
                if value == smaller:
                    break
                yield literal(smaller, kind)
            if re.fullmatch(r"-?\d+L?", value):
                number = int(value.rstrip("L"))
                if abs(number) > 1:
                    yield literal(str(int(number / 2)) + ("L" if value.endswith("L") else ""), kind)
    if step == 5:
        for key in node.get("options", {}):
            yield dict(node, options={k: v for k, v in node["options"].items() if k != key})


def edits(body, step):
    # Path copying leaves rejected candidates and the incumbent independent.
    def change(node):
        yield from alternatives(node, step)
        for key in ("args", "vector", "options"):
            if key not in node:
                continue
            children = node[key]
            pairs = children.items() if key == "options" else enumerate(children)
            for i, child in pairs:
                for replacement in change(child):
                    updated = children.copy()
                    updated[i] = replacement
                    yield {**node, key: updated}

    for i, stmt in enumerate(body):
        for expr in change(stmt["expr"]):
            yield body[:i] + [dict(stmt, expr=expr)] + body[i+1:]
        if step == 4 and stmt.get("seed"):
            yield body[:i] + [dict(stmt, seed=0)] + body[i+1:]


def minimize(body, predicate, limit=LIMIT, until=None):
    """Input already reproduces. Each new candidate spends one predicate call."""
    seen = {render(body)}
    attempts = 0
    while attempts < limit:
        for candidates in (deletions(body), bindings(body), edits(body, 3), edits(body, 4), edits(body, 5)):
            for candidate in candidates:
                if not valid(candidate):
                    continue
                code = render(candidate)
                if code in seen:
                    continue
                if until is not None and time.time() >= until:
                    return body, attempts
                seen.add(code)
                attempts += 1
                if predicate(candidate):
                    body = candidate
                    break
                if attempts == limit:
                    return body, attempts
            else:
                continue
            break  # restart with statement deletion on every improvement
        else:
            break
    return body, attempts


def shrink(args, original):
    if original["commits"] != args.commits or original["maps_checked"] != args.provenance_check:
        raise ValueError("use the same commits and pin checks for replay")
    shrunk = {}
    for engine, cls in original["diff"].items():
        target = decision(original, engine)
        if target == "count":
            continue
        best = original

        def reproduces(body):
            nonlocal best
            row = evaluate(args, body, original["seed"], [engine])
            if row["diff"][engine] == cls and decision(row, engine) == target:
                best = row
                return True
            return False

        _, attempts = minimize(original["body"], reproduces, until=args.until)
        if attempts:
            shrunk[engine] = dict(best, attempts=attempts)
    return dict(original, shrunk=shrunk)


if __name__ == "__main__":
    args = arguments(shrinking=True)
    with args.input.open() as records:
        batch(args, records, lambda line: shrink(args, json.loads(line)), "shrunk.jsonl")
