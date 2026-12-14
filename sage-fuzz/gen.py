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

from registry import OPS, Statement, Value, draw, literal

ROOT = Path(__file__).resolve().parents[1]
HEADER = '''def show(label, f):
    try:
        v = f()
        print(label + " | " + repr(v).replace("\\n", "\\\\n") + " | " + repr(parent(v)).replace("\\n", "\\\\n"))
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
    if any("np." in s.expr for s in program.values()):
        header += "import numpy as np\n"
    return header + "".join(f"{k} = show('{k}', lambda: {s.expr})\n" for k, s in program.items())


# Take self-contained print arguments from the fixture corpus. Never replay fixture
# setup, loops, I/O or arbitrary Python. Keep whole expressions and fixture order.
NAMES = set(OPS["exact"] + OPS["fields"]) | {"RR", "CC", "RDF", "CDF", "GF", "Zmod", "float", "int"}
ALLOWED = (ast.Expression, ast.BinOp, ast.UnaryOp, ast.Call, ast.Name, ast.Load, ast.Constant,
           ast.USub, ast.UAdd, ast.Add, ast.Sub, ast.Mult, ast.Div, ast.Mod, ast.FloorDiv)


@cache
def corpus():
    groups = []
    for path in sorted((ROOT / "sage-tests").glob("*.sage")):
        rows = []
        for line in path.read_text().splitlines():
            if not line.strip().startswith("print("):
                continue
            try:
                with warnings.catch_warnings():
                    warnings.simplefilter("ignore", SyntaxWarning)
                    args = ast.parse(line.strip(), mode="eval").body.args
            except (AttributeError, SyntaxError):
                continue
            for a in args:
                nodes = list(ast.walk(a))
                if not isinstance(a, (ast.BinOp, ast.Call)) or not all(isinstance(n, ALLOWED) for n in nodes):
                    continue
                if any(n.id not in NAMES for n in nodes if isinstance(n, ast.Name)):
                    continue
                nums = [n.value for n in nodes if isinstance(n, ast.Constant)]
                if nums and all(type(x) is int and x <= 100 for x in nums):
                    rows.append(ast.unparse(a))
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
            args[j] = literal("ZZ", r)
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
                          "drawn": sorted({s.op for _, p, _ in rows for s in p.values()}),
                          "ops": [f"{a}.{o}" for a in OPS for o in OPS[a]]}))
    else:
        print(render(generate(int(sys.argv[1]))[1]), end="")
