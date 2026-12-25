"""The rounding part as Rill calls it: one number by the shorter way and by the general one, the shorter way of signif()
beside its definition, packed operands, options(ts.eps) (test/rill-part-rounding.test.ts)."""
import itertools
import math
import random
import struct

from _rill import packed
from _rill.operators import OPERATORS
from _rill.parts.rounding import edges, joined
from _rill.values import Lang, sym
from rill_stub import NotSupported, RError, RVector, Session, chr_, dbl, int_, lgl

count, failed = 0, []
rnd = random.Random(20261225)


def ok(good, what):
    global count
    count += 1
    if not good:
        failed.append(what)


def outcome(f, *args, eps=None):
    sess = Session()
    if eps is not None:
        sess.options["ts.eps"] = eps
    try:
        v = f(sess, Lang(sym("%%"), list(args)), list(args))
        return v.type, [(type(x).__name__, repr(x)) for x in v.data], sess.warnings
    except (RError, NotSupported) as e:
        return type(e).__name__, str(e)


def any_double():
    while True:
        x = struct.unpack("d", rnd.randbytes(8))[0]
        if x - x == 0:
            return x


numbers = [0.0, -0.0, 2.5, -2.5, 2.345, 1.005, 1e308, 5e-324, math.inf, -math.inf, math.nan, None, 123456.789, 2.0 ** 60]
for name, rule in (("round", edges.r_round), ("signif", edges.r_signif)):
    for x, d in itertools.product(numbers, (None, 0.0, 1.0, 2.0, 3.0, -2.0, 15.0, 22.0, 400.0, -400.0, 1.5, math.nan, math.inf)):
        args = [("x", dbl([x]))] + ([] if d is None else [("digits", dbl([d]))])
        ok(outcome(joined.FUNCTIONS[name], *args) == outcome(rule, *args), (name, x, d))
wholes = [0, 1, -1, 2, 7, -7, 2147483647, -2147483647, None]
ones = [dbl([x]) for x in numbers] + [int_([x]) for x in wholes] + [lgl([x]) for x in (True, False, None)]
for op in ("%%", "%/%"):
    for a, b in itertools.product(ones, repeat=2):
        ok(outcome(OPERATORS[op], (None, a), (None, b)) == outcome(edges._operator(op), (None, a), (None, b)), (op, a, b))
    for c in (3, -3, 1, 2147483647, 0, None):                # M115
        for x in (wholes, wholes[:-1]):
            got = OPERATORS[op](Session(), None, [(None, int_(x)), (None, int_([c]))])
            want = [None if e is None or not c else e % c if op == "%%" else e // c for e in x]
            ok(got.data == want and got.type == "integer", (op, x, c))
    v = OPERATORS[op](Session(), None, [(None, packed.pack(dbl([5.5, None, -3.0]))), (None, dbl([2.0]))])
    ok(hasattr(v.data, "take") and list(v.data) == ([1.5, None, 1.0] if op == "%%" else [2.0, None, -2.0]), (op, "packed"))

for i in range(20000):                                       # S27 beside S23
    c, m = rnd.choice((1, 2, 3, 4, 5, 6, 7, 10, 12)), i % 4
    x = (any_double() if m == 0 else rnd.gauss(0, 1) * 10.0 ** rnd.randint(-24, 24) if m == 1
         else rnd.randint(1, 10 ** rnd.randint(1, 14)) / 10 ** rnd.randint(0, 12) if m == 2
         else float("%d5e%d" % (rnd.randint(10 ** (c - 1), 10 ** c - 1), rnd.randint(-24, 20))))
    ok(x == 0 or edges._signifier(float(c))(x) == edges._keep_digits(x, c), ("signif", x, c))


def series(start):
    return RVector("double", [1.0, 2.0, 3.0, 4.0], {"tsp": dbl([start, start + 3.0, 1.0]), "class": chr_(["ts"])})


pair = (None, series(1.0)), (None, series(1.0 + 2e-5))       # M112: beyond 1e-5 an error, with a larger ts.eps in between
ok(outcome(OPERATORS["%%"], *pair)[0] == "RError" and outcome(OPERATORS["%%"], *pair, eps=1e-3)[0] == "NotSupported", "ts.eps")
for what in failed[:12]:
    print("FAILED", str(what)[:300])
print("the join: %d of %d pass" % (count - len(failed), count))
