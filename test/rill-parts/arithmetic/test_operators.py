"""The direct entries of base.py: they are the operators and nothing else, and each of them, called with ordinary
operands, is computed by a part (test/rill-part-arithmetic.test.ts).  Everything by which the parts compute an operator
is wrapped first, so that a call notes itself."""
import _rill
from _rill import base, lex, parts
from _rill.parts.arithmetic import vector_ops
from _rill.parts.rounding import edges

IN_ARITHMETIC = ["+", "-", "*", "/", "^", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!", "&&", "||"]
IN_ROUNDING = ["%%", "%/%"]
DIRECT = [op for op in IN_ARITHMETIC + IN_ROUNDING if op not in ("&&", "||")]         # (those two are the evaluator's)
reached = set()


def noting(part, f):
    def run(*args, **named):
        reached.add(part)
        return f(*args, **named)
    return run


for module, part, makers, functions in ((vector_ops, "arithmetic", ("arithmetic", "comparison", "elementwise_logic", "one_pair"), ("negate", "both_sides")),
                                        (edges, "rounding", ("_operator", "one_pair"), ("_plain_pair",))):
    for name in makers:
        setattr(module, name, lambda *args, make=getattr(module, name), part=part: noting(part, make(*args)))
    for name in functions:
        setattr(module, name, noting(part, getattr(module, name)))
for op, f in vector_ops.COMPARISON.items():
    vector_ops.COMPARISON[op] = noting("arithmetic", f)
for op, loops in vector_ops.BY_ELEMENTS.items():
    vector_ops.BY_ELEMENTS[op] = tuple(noting("arithmetic", f) for f in loops)

assert "_rill.operators" not in __import__("sys").modules, "base.py's start doesn't load the operators"
assert sorted(name for name, f in base.BUILTINS.items() if f is base.operator_) == sorted(DIRECT), "the direct entries"
assert all(op in lex.OPERATORS or op[0] == op[-1] == "%" for op in DIRECT), "each is an operator of the language"
from _rill.operators import OPERATORS
assert sorted(OPERATORS) == sorted(DIRECT), "operators.py has the same"

OPERANDS = {"one number": ("7", "2"), "vectors": ("c(7, 8, 9)", "2"), "names": ("c(a = 7, b = 8)", "2"), "a matrix": ("matrix(c(1, 0, 3, 5), 2)", "2"),
            "whole numbers": ("5:7", "2L"), "logical": ("c(TRUE, FALSE)", "TRUE"), "no elements": ("numeric(0)", "1")}
count = 0
for op in IN_ARITHMETIC + IN_ROUNDING:
    for kind, (x, y) in OPERANDS.items():
        if op in ("&&", "||"):
            x, y = ("TRUE" if op == "&&" else "FALSE"), "TRUE"                         # (so that both sides are looked at)
        plain = f"{op}({x})" if op == "!" else f"{x} {op} {y}"
        operands = x if op == "!" else f"{x}, {y}"
        programs = [plain, f"`{op}`({operands})"]
        if op in DIRECT:
            programs += [f"f <- `{op}`; f({operands})", f"do.call(`{op}`, list({operands}))"]
        for src in programs:
            reached.clear()
            r = _rill.run_cases([("k", f"invisible({src})" if "<-" not in src else src)])[0]
            assert r["status"] == 0 and not r["stderr"], (src, r["stderr"])
            assert reached == {"rounding" if op in IN_ROUNDING else "arithmetic"}, (kind, src, reached)
            count += 1
print("%d calls of %d operators reach their part" % (count, len(IN_ARITHMETIC + IN_ROUNDING)))
