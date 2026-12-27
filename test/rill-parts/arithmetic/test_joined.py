"""The arithmetic part as Rill calls it: one pair of numbers by the shorter way and by the general one, the operators'
loops beside the element-wise definition, packed operands, and what isn't a vector (test/rill-part-arithmetic.test.ts)."""
import itertools
import math
import random

from _rill import packed
from _rill.operators import OPERATORS
from _rill.parts.arithmetic import vector_ops as V
from _rill.values import Lang, PartNA, cplx_of, sym
from rill_stub import NULL, BUILTINS, NotSupported, RError, RFunction, RList, RVector, REnvironment, Session, chr_, dbl, int_, lgl

count, failed = 0, []
rnd = random.Random(20261225)


def ok(good, what):
    global count
    count += 1
    if not good:
        failed.append(what)


def shown(v):
    return v.type, [(type(x).__name__, repr(x)) for x in v.data], sorted(v.attrs or {})


def outcome(f, *args):
    sess = Session()
    try:
        return shown(f(sess, None, [(None, a) for a in args])), sess.warnings
    except (RError, NotSupported) as e:
        return type(e).__name__, str(e)


numbers = [0.0, -0.0, 1.0, -1.0, 2.0, 0.5, -2.5, 3.0, 1e308, -1e308, 5e-324, math.inf, -math.inf, math.nan, None, 1 / 3, 2.0 ** 70]
wholes = [0, 1, -1, 2, 7, -7, 2147483647, -2147483647, None]
ones = [dbl([x]) for x in numbers] + [int_([x]) for x in wholes] + [lgl([x]) for x in (True, False, None)]
general = {op: V.arithmetic(op) for op in "+-*/^"}
general.update((op, V.comparison(op)) for op in V.COMPARISON)
for op, f in general.items():
    for a, b in itertools.product(ones, ones):
        ok(outcome(BUILTINS[op], a, b) == outcome(lambda s, c, args: f(s, c, args), a, b), ("one pair", op, a, b))

# the loops of a vector beside a vector, one number, half a vector, with and without a gap
many = [rnd.choice(numbers[:13]) if rnd.random() < .3 else rnd.gauss(0, 3) for _ in range(120)]
whole = [rnd.choice((0, 1, 2, 3, -4, 50000)) for _ in range(120)]
truth = [rnd.random() < .5 for _ in range(120)]
hole = [None if rnd.random() < .2 else x for x in many]
for op, f in general.items():
    for a, b in itertools.product((dbl(many), dbl(hole), int_(whole), lgl(truth), dbl([2.0]), dbl([1.5]), dbl([0.0]), dbl([-math.inf]), dbl([math.nan]), dbl([None]), int_([3]), int_([None]), dbl(many[:60])), repeat=2):
        n = max(len(a.data), len(b.data))
        if n == 1:
            continue
        got = BUILTINS[op](Session(), None, [(None, a), (None, b)])
        # (beside NA, NaN's place isn't one element's own: row 13; the two are told apart in test_vector_ops.py)
        want = [f(Session(), None, [(None, RVector(a.type, [a.data[i % len(a.data)]])), (None, RVector(b.type, [b.data[i % len(b.data)]]))]).data[0] for i in range(n)]
        both = [(x is None or x != x) and (y is None or y != y) for x, y in ((a.data[i % len(a.data)], b.data[i % len(b.data)]) for i in range(n))]
        ok(all(z or repr(x) == repr(y) and type(x) is type(y) for x, y, z in zip(got.data, want, both)), ("loop", op, a.type, len(a.data), b.type, len(b.data)))

# short vectors by the shorter way and by the general one, warnings included (row 77)
general.update((op, V.elementwise_logic(op)) for op in "&|")
short = [dbl([1.0, -2.5]), dbl([2.0, math.nan]), dbl([None, 1.0]), dbl([math.inf, -math.inf]), dbl([0.0, -0.0]), dbl([1, 2.5]), dbl([1.5, 2.5, 3.0, 4.0]), dbl([]),
         int_([2147483647, 2147483647]), int_([0, 1]), int_([3, None]), int_([-2147483647, 5]), int_([]), int_([1, 2, 3]), int_([True, 2]),
         lgl([True, False]), lgl([None, True]), lgl([]), lgl([False, True, True]), dbl(many[:6] * 43), int_(whole), dbl(hole), lgl(truth * 2), lgl(truth * 3),
         dbl([2.0]), dbl([math.nan]), dbl([None]), dbl([1e30]), int_([2]), int_([None]), lgl([True]), dbl([2.0], {"names": chr_(["a"])})]
for op, f in general.items():
    for a, b in itertools.product(short, repeat=2):
        ok(outcome(BUILTINS[op], a, b) == outcome(f, a, b), ("short", op, a, b))
from _rill.operators import SHORT, short_pair
for n in (SHORT, SHORT + 1):                                 # (longer ones also reserve what stands beside the result, on the general way)
    ok((short_pair("+")(dbl([1.5] * n), dbl([2.0])) is None) == (n > SHORT), ("short", n))
for a, b in itertools.product((chr_(["a", "b"]), chr_(["b"]), chr_(["a", None]), chr_([]), chr_(["b", "a", "c"])), repeat=2):
    for op in V.COMPARISON:
        ok(outcome(BUILTINS[op], a, b) == outcome(general[op], a, b), ("short texts", op, a, b))

# a factor beside NULL, a data frame, a time difference (rows M79, M36, M106 of rounding); xor() of a two-way table
labels = {"levels": chr_(["a", "b"])}
plain, ordered = (int_([1, 2], {**labels, "class": chr_(kinds)}) for kinds in (["factor"], ["ordered", "factor"]))
frame = RList([dbl([1.0, 2.0])], {"names": chr_(["n"]), "row.names": int_([1, 2]), "class": chr_(["data.frame"])})
days = dbl([29.0], {"class": chr_(["difftime"]), "units": chr_(["days"])})
for op in ("+", "-", "*", "/", "^", "%%", "%/%"):
    for f, words in ((plain, "\u2018%s\u2019 not meaningful for factors"), (ordered, "'%s' is not meaningful for ordered factors")):
        for turned in (False, True):
            def beside(v):
                args = [(None, v), (None, f)] if turned else [(None, f), (None, v)]
                sess = Session()
                try:
                    return shown(OPERATORS[op](sess, Lang(sym(op), args), args)), sess.warnings
                except (RError, NotSupported) as e:
                    return type(e).__name__, str(e)
            ok(beside(NULL) == (("logical", [("NoneType", "None")] * 2, []), [words % op]), ("factor and NULL", op))
            ok(beside(frame) == ("RError", "non-numeric argument to binary operator"), ("factor and data frame", op))
            ok(beside(days)[0] == "NotSupported", ("factor and time difference", op))
            call = Lang(sym(op), [(None, sym("f")), (None, sym("d"))])
            try:
                ok(not OPERATORS[op](Session(), call, [(None, frame), (None, f)] if turned else [(None, f), (None, frame)]), "no error")
            except RError as e:
                ok(e.call is call, ("factor and data frame, the error's call", op))
cells = int_([1, 0, 1, 1], {"dim": int_([2, 2]), "dimnames": RList([chr_(["1", "2"]), chr_(["1", "2"])], {"names": chr_(["a", "b"])}), "class": chr_(["table"])})
for args in ((cells, lgl([True])), (lgl([True]), cells)):
    ok(outcome(BUILTINS["xor"], *args) == ("NotSupported", "xor() of a table"), "xor of a table")

# packed operands: the values of lists, and a packed result
for op in (op for op in general if op not in "&|"):
    for a, b in ((dbl(many), dbl(hole)), (int_(whole), dbl([2.0])), (dbl(hole), int_(whole))):
        got = OPERATORS[op](Session(), None, [(None, packed.pack(a)), (None, b)])
        ok(shown(RVector(got.type, list(got.data), got.attrs)) == shown(BUILTINS[op](Session(), None, [(None, a), (None, b)])), ("packed", op))
        ok(hasattr(got.data, "take"), ("packed result", op))

# abs() in one pass beside its definition, and what sends it the general way: an element of another Python type (row 75)
for kind, data in (("double", many), ("double", hole), ("double", [-0.0, math.nan, -math.inf, None]), ("integer", whole), ("integer", [None, -3, 0]),
                   ("double", [1, -2.5]), ("double", [True, None]), ("integer", [True, -2.0]), ("double", []), ("integer", [])):
    v = BUILTINS["abs"](Session(), None, [(None, RVector(kind, data))])
    want = [None if x is None else (float if kind == "double" else int)(abs(x)) for x in data]
    ok(v.type == kind and [(type(x), repr(x)) for x in v.data] == [(type(x), repr(x)) for x in want], ("abs", kind, data[:4]))
for data in ([2 ** 31, 1], [None, -2 ** 31]):
    try:
        ok(False, ("abs", BUILTINS["abs"](Session(), None, [(None, int_(data))]).data))
    except NotSupported:
        ok(True, None)

# names of a longer vector beside an array of one element, "K" kept, "." dropped, as R 4.5.3 printed them for each type of
# the vector and, within it, of the array: logical, integer, double, complex (row 58)
IN_PLACE = {op: "..KK KK.K KKKK KKKK" for op in ("+", "-", "*", "%%", "%/%")} | {op: "..KK ...K KKKK KKKK" for op in "/^"}
VARIABLE = "..KK ...K ...K ...."
kinds = ("logical", True), ("integer", 2), ("double", 2.5), ("complex", 1j)
x, m, bracket = sym("x"), sym("m"), lambda e: Lang(sym("("), [(None, e)])
written = {"variable": x, "brackets": bracket(bracket(x)), "call": Lang(sym("c"), [(None, x)]), "expression": bracket(Lang(sym("-"), [(None, x)])), "dots": sym("...")}
for op in IN_PLACE:
    for (i, (kind, value)), (j, (other, single)) in itertools.product(enumerate(kinds), repeat=2):
        if op[0] == "%" and "complex" in (kind, other):
            continue
        for dim in ([1, 1], [1], [1, 1, 1]):
            names = RVector("character", ["a", "b", "c"])
            v, one = RVector(kind, [value] * 3, {"names": names}), RVector(other, [single], {"dim": int_(dim)})
            for how, e in [*written.items(), ("value", v)]:
                row = VARIABLE if how in ("variable", "brackets") else IN_PLACE[op]
                sess = Session()
                got = OPERATORS[op](sess, Lang(sym(op), [(None, e), (None, m)]), [(None, v), (None, one)])
                ok(got.attrs == ({"names": names} if row.split()[i][j] == "K" else None) and len(sess.warnings) == 1, ("names", op, kind, other, how))
            got = OPERATORS[op](sess, Lang(sym(op), [(None, m), (None, x)]), [(None, one), (None, v)])
            ok(got.attrs is None and len(got.data) == 3 and len(sess.warnings) == 2, ("names, array first", op, kind, other))

# a complex number with one missing part (row 71)
z, missing = cplx_of(None, 2.0), lambda v: (type(v) is PartNA, repr(v))
ok(missing(BUILTINS["+"](Session(), None, [(None, RVector("complex", [z])), (None, dbl([1.0]))]).data[0]) == (True, repr(z)), "part + 1")
ok(BUILTINS["=="](Session(), None, [(None, RVector("complex", [z])), (None, dbl([1.0]))]).data == [None], "part == 1")

# what is no vector, beside a factor too: an error or a refusal
factor = RVector("integer", [1, 2], {"levels": RVector("character", ["a", "b"]), "class": RVector("character", ["factor"])})
day = RVector("double", [19783.0], {"class": RVector("character", ["Date"])})
frame = RList([dbl([1.0])], {"names": RVector("character", ["a"]), "class": RVector("character", ["data.frame"]), "row.names": int_([1])})
values = [NULL, RFunction(), REnvironment(), RList([]), RList([dbl([1.0]), NULL]), factor, day, frame, RVector("character", ["a"]), dbl([]), dbl([1.0]), dbl([1.0, 2.0, 3.0])]
for op in OPERATORS:
    run = OPERATORS[op]
    for a, b in itertools.product(values, repeat=2):
        args = [(None, a), (None, b)]
        try:
            run(Session(), Lang(sym(op), args), args)
            ok(True, None)
        except (RError, NotSupported):
            ok(True, None)
        except Exception as e:
            ok(False, (op, a, b, repr(e)))


class Watched(list):
    """a vector's elements that may be read up to the first of these kinds only (row 81)"""
    def __iter__(self):
        for x in list.__iter__(self):
            if x == "end":
                raise AssertionError("read behind the value that decides")
            yield x

    def __contains__(self, value):
        return any(x is value or x == value for x in self)


for kind, decides, data in (("logical", True, [None, False, True, "end"]), ("logical", False, [None, True, False, "end"]), ("integer", True, [0, None, 7, "end"]),
                            ("integer", False, [7, None, 0, "end"]), ("double", True, [0.0, math.nan, None, -2.5, "end"]), ("double", False, [2.5, math.nan, None, -0.0, "end"])):
    ok(V.deciding(Watched(data), decides, kind) is True, ("any and all stop", kind, decides))
    ok(V.deciding(data[:-2], decides, kind) is False, ("any and all go on", kind, decides))
for what in failed[:12]:
    print("FAILED", str(what)[:300])
print("the join: %d of %d pass" % (count - len(failed), count))
