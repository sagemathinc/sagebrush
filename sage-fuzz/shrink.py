"""Delta debugging. Yield candidates and receive a same-class verdict from the runner."""
import re
from dataclasses import replace

from registry import Value

VARIABLE = re.compile(r"\bv\d+\b")


def simple(a):
    p, x = a.parent, a.text
    if p in ("bool", "ring", "tuple", "str"):
        return
    if "['x'" in p:
        yield Value(p, p + "([0])")
        yield Value(p, p + "([0, 1])")
    elif p == "ZZ":
        yield Value(p, "0")
        yield Value(p, "1")
    else:
        yield Value(p, p + "(0)")
        yield Value(p, p + "(1)")
    # Keep constructor parameters (moduli, degrees and precisions) separate.
    for m in re.finditer(r"(?<![\w.])\d+(?![\w.])", x):
        if m.start() < len(p) and x.startswith(p):
            continue
        n = int(m[0])
        for small in (1 if n % 2 else 2, (n // 2) // 2 * 2 + n % 2):
            if 0 < small < n:
                yield Value(p, x[:m.start()] + str(small) + x[m.end():])
    q = re.sub(r"Field\((80|200)\)", "Field(53)", p)
    if p.startswith("QuadraticField"):
        q = "QQ"
    extension = re.fullmatch(r"GF\((4|9|25),'a'\)", p)
    if extension:
        q = {"4": "GF(2)", "9": "GF(3)", "25": "GF(5)"}[extension[1]]
    if p != q and not VARIABLE.fullmatch(x):
        yield Value(q, x.replace(p, q) if "Field(53)" in q else q + "(1)")


def reductions(program, target):
    # Try the backward slice first, then complements of progressively smaller chunks.
    need = {target}
    for k in reversed(program):
        if k in need:
            need.update(VARIABLE.findall(program[k].expr))
    yield {k: s for k, s in program.items() if k in need}
    keys = [k for k in program if k != target]
    size = len(keys)
    while size:
        for i in range(0, len(keys), size):
            drop = set(keys[i:i + size])
            p = {k: s for k, s in program.items() if k not in drop}
            if not any(drop.intersection(VARIABLE.findall(s.expr)) for s in p.values()):
                yield p
        size //= 2
    for k, s in program.items():
        for i, a in enumerate(s.args):
            for b in simple(a):
                # A total order keeps reductions monotone, including 0 versus 1.
                if (len(b.text), b.text) < (len(a.text), a.text) or VARIABLE.fullmatch(a.text):
                    yield {**program, k: replace(s, args=s.args[:i] + (b,) + s.args[i+1:])}
        if "digits=" in s.template:
            yield {**program, k: replace(s, template="n({})", args=s.args[:1])}
        if "multiplicities=" in s.template:
            yield {**program, k: replace(s, template="({}).roots(ring={})", args=s.args[:2])}
        if "ring=" in s.template:
            yield {**program, k: replace(s, template="({}).roots()", args=s.args[:1])}


def shrink(program, target):
    seen = {tuple(program.items())}
    while True:
        for p in reductions(program, target):
            key = tuple(p.items())
            if key in seen:
                continue
            if len(seen) > 200:
                return
            seen.add(key)
            if (yield p):
                program = p
                break
        else:
            return
