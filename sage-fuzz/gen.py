"""Generate a reproducible program: python3 sage-fuzz/gen.py SEED."""
import ast
import json
import random
import re
import sys
import warnings
from collections import defaultdict
from functools import cache
from pathlib import Path

from registry import COMPLEX, OPS, REAL, Statement, Value, draw, literal
from shrink import VARIABLE

ROOT = Path(__file__).resolve().parents[1]
HEADER = '''failed = object()

def component(x, double):
    if double:
        return float(x).hex()
    if x == 0 and repr(x).startswith("-"):
        return "-0"
    return repr(x.exact_rational())

def detail(v, field):
    double = field in ("Real Double Field", "Complex Double Field")
    if not double and not field.startswith(("Real Field with ", "Complex Field with ")):
        return ""
    if v.is_NaN() or v.is_infinity():
        return ""
    if field.startswith("Complex"):
        return " | exact=" + component(v.real(), double) + "," + component(v.imag(), double)
    return " | exact=" + component(v, double)

def show(label, f, deps=(), equal=None):
    for operand in deps:
        if operand is failed:
            print(label + " | SKIP")
            return failed
    try:
        v = f()
        field = repr(parent(v))
        extra = " | equal" if equal is not None and equal() else detail(v, field)
        print(label + " | " + repr(v).replace("\\n", "\\\\n") + extra + " | " + field.replace("\\n", "\\\\n"))
        return v
    except Exception as e:
        print(label + " | ERR " + type(e).__name__)
'''


def render(program, cli=False):
    header = HEADER
    if cli:
        # Only the CLI needs to identify refusals. Never export exception messages.
        header += '''        msg = str(e).lower()
        limit = ("subfields are computed here only" in msg or "bits of precision is not implemented" in msg
                 or msg == "nth_root for large moduli" or "is not supported yet (work)" in msg)
        if (isinstance(e, NotImplementedError) and ("not available in sagebrush" in msg or limit)
                or msg.startswith(("limits: ", "sagebrush limit: "))):
            print("refused " + label)
'''
    header += "        return failed\n"
    if any("np." in s.expr for s in program.values()):
        header += "import numpy as np\n"
    for k, s in program.items():
        deps = sorted(set(VARIABLE.findall(s.expr)))
        args = ", deps=[" + ", ".join(deps) + "]" if deps else ""
        if s.op == "fields.hash":
            a, b = s.args
            if ((a.parent in REAL and b.parent in COMPLEX) or
                    (b.parent in REAL and a.parent in COMPLEX)):
                args += f", equal=lambda: ({a.text}) == ({b.text})"
        header += f"{k} = show('{k}', lambda: {s.expr}{args})\n"
    return header


# Take self-contained expressions from the fixture corpus. Never replay fixture
# setup, loops, I/O or arbitrary Python. Keep whole expressions and fixture order.
NAMES = set(OPS["exact"] + OPS["fields"]) | {"RR", "CC", "RDF", "CDF", "GF", "Zmod", "float", "int"}
ALLOWED = (ast.BinOp, ast.UnaryOp, ast.Call, ast.Name, ast.Load, ast.Constant, ast.Attribute, ast.Tuple, ast.List,
           ast.USub, ast.UAdd, ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Mod, ast.FloorDiv)


def expressions(line):
    # Parse one line at a time to skip Sage-only syntax elsewhere in the fixture.
    try:
        tree = ast.parse(line.strip())
    except SyntaxError:
        return
    for node in ast.walk(tree):
        if isinstance(node, ast.Assign):
            yield node.value
        elif isinstance(node, ast.Lambda):
            yield node.body
        elif isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == "print":
            yield from node.args


def eligible(expr):
    if not isinstance(expr, (ast.BinOp, ast.Call)):
        return False
    nodes = list(ast.walk(expr))
    if not all(isinstance(n, ALLOWED) for n in nodes):
        return False
    if any(n.id not in NAMES for n in nodes if isinstance(n, ast.Name)):
        return False
    if any(n.attr not in NAMES for n in nodes if isinstance(n, ast.Attribute)):
        return False
    nums = [n.value for n in nodes if isinstance(n, ast.Constant)]
    return bool(nums) and all(type(x) is int and x <= 100 for x in nums)


@cache
def corpus():
    groups = []
    for path in sorted((ROOT / "sage-tests").glob("*.sage")):
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", SyntaxWarning)
            rows = [ast.unparse(a) for line in path.read_text().splitlines()
                    if any(tag in line for tag in ("print(", "lambda", "="))
                    for a in expressions(line) if eligible(a)]
        if len(rows) >= 5:
            groups.append((path.name, rows))
    return groups


def mutate(r):
    name, rows = r.choice(corpus())
    length = r.randint(5, min(20, len(rows)))
    start = r.randrange(len(rows) - length + 1)
    program = {}
    changed = r.randrange(length)
    for i, expr in enumerate(rows[start:start + length]):
        # Each integer token is a ZZ operand in a .sage file.
        chunks = re.split(r"\b(\d+)\b", expr)
        args = [Value("ZZ", n) for n in chunks[1::2]]
        if i == changed:
            j = r.randrange(len(args))
            other = literal("ZZ", r)
            while other.text == f"ZZ({args[j].text})":
                other = literal("ZZ", r)
            args[j] = other
        op = re.match(r"\w+(?=\()", expr)
        program[f"v{i}"] = Statement("fixture." + (op[0] if op else "arithmetic"),
                                     "{}".join(chunks[::2]), tuple(args))
    return "fixture", program, name


def generate(seed, area=None):
    r = random.Random(seed)
    if area is None and r.randrange(10) == 0:
        return mutate(r)
    area = area or r.choice(tuple(OPS))
    live = defaultdict(list)
    program = {}
    for i in range(r.randint(5, 20)):
        s = draw(area, r.choice(OPS[area]), r, live)
        program[f"v{i}"] = s
        if s.result:
            live[s.result].append(f"v{i}")
    return area, program, None


if __name__ == "__main__":
    if sys.argv[1] == "--test":
        rows = [generate(i) for i in range(100, 150)]
        print(json.dumps({"programs": [render(p) for _, p, _ in rows],
                          "fixtures": [name for _, _, name in rows if name],
                          "drawn": sorted({s.op for _, p, _ in rows for s in p.values()}),
                          "ops": [f"{a}.{o}" for a in OPS for o in OPS[a]]}))
    else:
        print(render(generate(int(sys.argv[1]))[1]), end="")
