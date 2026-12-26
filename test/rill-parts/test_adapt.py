"""The helpers lib/_rill/adapt.py gives Rill's parts, each on small values: python3 or the engine, from any folder."""
import json
import sys

if not any(p.endswith("lib") for p in sys.path):
    sys.path.insert(0, __file__.rsplit("/test/", 1)[0] + "/lib")

import _rill
from _rill import adapt as A
from _rill.eval import Session
from _rill.values import MISSING, NULL, RBuiltin, RList, RVector

heard = []
sess = Session(heard.append, heard.append)
view = A.view(sess)
call = A.parse("f(1)")[0]
A._RUNNING.append((view, call))
passed, failed = 0, []


def shown(v):
    """A value for comparison: a vector as (type, data, attributes)."""
    if isinstance(v, (RVector, RList)):
        kind = "list" if isinstance(v, RList) else v.type
        attrs = {k: shown(a) for k, a in (v.attrs or {}).items()}
        return (kind, [shown(e) for e in v.data], attrs) if attrs else (kind, [shown(e) for e in v.data])
    if isinstance(v, (list, tuple)):
        return type(v)(shown(e) for e in v)
    return None if v is NULL else v


def check(what, give, want):
    global passed
    try:
        got = shown(give())
    except (A.RError, A.NotSupported, A.ParseError, AttributeError) as e:
        got = "%s: %s" % (type(e).__name__, e)
    if got == want:
        passed += 1
    else:
        failed.append(what)
        print("FAIL %s: %r, want %r" % (what, got, want))


d, i, c, b = A.dbl, A.int_, A.chr_, A.lgl
named = d([1.0, 2.0, 3.0], {"names": c(["a", "b", "c"])})
fac = A.make_factor([1, 2, None, 1], ["u", "v"])
df = A.make_df([i([1, 2, 3]), c(["x", "y", "z"])], ["n", "s"])
m = RVector("integer", [1, 2, 3, 4, 5, 6], {"dim": i([2, 3]), "dimnames": RList([c(["a", "b"]), NULL])})

# values and classes
check("classes", lambda: (A.is_factor(fac), A.is_ordered(fac), A.is_df(df), A.is_df(m), A.has_class(df, "data.frame")),
      (True, False, True, False, True))
check("a tuple's data", lambda: type(d((1.0, 2.0)).data), list)
check("a tuple a function returns", lambda: type(A._given(sess, RVector("double", (1.0, 2.0))).data), list)
check("levels", lambda: A.levels_of(fac), ["u", "v"])
check("row names", lambda: A.make_df([i([1])], ["n"], ["r"]).attrs["row.names"], ("character", ["r"]))
check("convert", lambda: A.convert(c(["1", None]), "double"), ("double", [1.0, None]))
check("convert drops names", lambda: A.convert(named, "integer"), ("integer", [1, 2, 3]))
check("to_strings", lambda: A.to_strings(d([1.5, None, 1e10])), ["1.5", None, "1e+10"])
check("to_strings of a factor", lambda: A.to_strings(fac), ["u", "v", None, "u"])
check("common_type", lambda: A.common_type([i([1]), d([2.5]), NULL]), ("double", [("double", [1.0]), ("double", [2.5])]))
check("common_type of a factor", lambda: A.common_type([fac, i([1])]), "NotSupported: a common type with this kind of value")
check("combine", lambda: A.combine([i([1]), d([2.5])]), ("double", [1.0, 2.5]))
check("value_key", lambda: A.value_key(d([0.0, -0.0]), 0) == A.value_key(d([0.0, -0.0]), 1), True)

# parts of values
check("array_part: one row", lambda: A.array_part(m, [i([1]), MISSING]), ("integer", [1, 3, 5]))
check("array_part: one column", lambda: A.array_part(m, [MISSING, i([2])]),
      ("integer", [3, 4], {"names": ("character", ["a", "b"])}))
check("array_part: kept", lambda: A.array_part(m, [c(["b"]), b([True, False])], False),
      ("integer", [2, 6], {"dim": ("integer", [1, 2]), "dimnames": ("list", [("character", ["b"]), None])}))
check("array_part: one cell takes the one name", lambda: A.array_part(m, [i([2]), i([1])]),
      ("integer", [2], {"names": ("character", ["b"])}))
check("array_part: outside", lambda: A.array_part(m, [i([3]), i([1])]), "RError: subscript out of bounds")
check("array_part: a wrong name", lambda: A.array_part(m, [c(["q"]), i([1])]), "RError: subscript out of bounds")
check("array_part: too few", lambda: A.array_part(m, [i([1])]), "RError: incorrect number of dimensions")
check("array_part: a logical subscript as long as the dimension, and one longer",
      lambda: A.array_part(m, [b([True, False]), i([2])]), ("integer", [3], {"names": ("character", ["a"])}))
check("array_part: too long", lambda: A.array_part(m, [b([True, False, True]), i([2])]), "RError: (subscript) logical subscript too long")
check("places", lambda: (A.places(i([-1]), 3), A.places(c(["b", "q"]), 3, ["a", "b", "c"])), ([2, 3], [2, None]))
check("take", lambda: A.take(named, [3, None]), ("double", [3.0, None], {"names": ("character", ["c", "<NA>"])}))
check("take_rows", lambda: A.take_rows(df, [3]).attrs["row.names"], ("integer", [3]))
check("take_rows of one column", lambda: A.is_df(A.take_rows(A.make_df([i([1, 2])], ["n"]), [2])), True)
check("take_rows, put: a missing place", lambda: A.take_rows(df, [1, None]), "NotSupported: rows of a data frame at a missing place")
check("put: a missing place", lambda: A.put(d([1.0]), [None], i([9])), "NotSupported: putting values at a missing place")
check("put", lambda: A.put(d([1.0, 2.0]), [2], i([9])), ("double", [1.0, 9.0]))
check("factor_codes", lambda: A.factor_codes(sess, c(["b", "a", None])), ([2, 1, None], ["a", "b"]))

# what they reserve before they build: the elements of the result, and what else is held beside it
def reserved(use):
    """The most bytes `use` reserves at once."""
    from _rill import mem
    most, enter = [0], mem.Reservation.__enter__

    def counting(self):
        out = enter(self)
        most[0] = max(most[0], mem.open_bytes())
        return out
    mem.Reservation.__enter__ = counting
    try:
        use()
    finally:
        mem.Reservation.__enter__ = enter
    return most[0]


wide = RVector("double", [0.5] * 1000, {"dim": i([10, 100])})
check("array_part reserves its result and its places", lambda: reserved(lambda: A.array_part(wide, [MISSING, MISSING])), 1000 * (64 + 32))
check("array_part of a list", lambda: reserved(lambda: A.array_part(RList(list(wide.data), wide.attrs), [MISSING, i([1, 2])])), 20 * (8 + 32))
check("take reserves its result", lambda: (reserved(lambda: A.take(named, [1] * 1000)), reserved(lambda: A.take(c(["a"]), [1] * 10))), (64000, 1360))

# with little memory free every helper that builds something as long as what it is given refuses before it does (as_double
# leaves that to its caller, and says so).  (A small operation isn't checked: here one of more than 1000 bytes is)
def refused(use):
    """Whether `use` is refused with 1000 bytes free, leaves nothing reserved, and works with enough."""
    import _memguard
    from _rill import mem
    small, allowance = mem.SMALL_BYTES, mem._allowance
    mem.SMALL_BYTES, mem._allowance = 1000, lambda: (1000, None)
    try:
        use()
        return "goes ahead"
    except _memguard.SagebrushMemoryError:
        left = mem.open_bytes()
    finally:
        mem.SMALL_BYTES, mem._allowance = small, allowance
    use()
    return "refused" if left == mem.open_bytes() == 0 else "keeps %d" % left


def too_long(use, n):
    """Whether use(n) is Rill's own memory error with the memory there is, and leaves nothing reserved."""
    import _memguard
    from _rill import mem
    try:
        use(n)
        return "goes ahead"
    except _memguard.SagebrushMemoryError:
        return "refused" if mem.open_bytes() == 0 else "keeps %d" % mem.open_bytes()


N = 300
doubles, places, texts = [float(k % 7) for k in range(N)], list(range(1, N + 1)), ["s%d" % k for k in range(N)]
D, I, T = d(doubles), i(places), c(texts)
F, L = A.make_factor([1 + k % 3 for k in range(N)], ["a", "b", "c"]), A.make_factor([1], texts)
Wide, Rows = RVector("double", list(doubles), {"dim": i([N, 1])}), A.make_df([I, T], ["n", "s"])
for name, use in {
        "dbl": lambda: d(tuple(doubles)), "int_": lambda: i(range(N)), "chr_": lambda: c(tuple(texts)), "lgl": lambda: b((True,) * N),
        "levels_of": lambda: A.levels_of(L), "make_factor": lambda: A.make_factor(F.data, ["a", "b", "c"]),
        "make_df, automatic row names": lambda: A.make_df([D], ["n"]), "make_df, given row names": lambda: A.make_df([D], ["n"], texts),
        "make_df, names": lambda: A.make_df([i([1])] * N, texts),
        "convert": lambda: A.convert(I, "double"), "to_strings": lambda: A.to_strings(D), "to_strings of a factor": lambda: A.to_strings(F),
        "common_type": lambda: A.common_type([I, d([0.5])]), "combine": lambda: A.combine([I, D]),
        "array_part": lambda: A.array_part(Wide, [MISSING, i([1])]), "arith": lambda: A.arith("+", I, D), "compare": lambda: A.compare("<", I, D),
        "places": lambda: A.places(i([-1]), N), "take": lambda: A.take(D, places), "take_rows": lambda: A.take_rows(Rows, places),
        "put": lambda: A.put(D, places, D), "factor_codes": lambda: A.factor_codes(sess, T),
        "sorted_unique": lambda: A.sorted_unique(T), "sorted_unique of a factor": lambda: A.sorted_unique(F),
        "sorted_unique of numbers": lambda: A.sorted_unique(doubles), "sorted_unique of strings": lambda: A.sorted_unique(texts),
        "sort_strings": lambda: A.sort_strings(texts), "sort_order": lambda: A.sort_order(sess, [D, I]),
        "order_values": lambda: A.order_values(sess, D), "sorted_places": lambda: A.sorted_places([1.0], doubles), "ranks": lambda: A.ranks(doubles),
        "exact_sum": lambda: A.exact_sum(doubles), "mean_and_var": lambda: A.mean_and_var(doubles),
        "median_values": lambda: A.median_values(doubles), "quantile_values": lambda: A.quantile_values(doubles, [0.5]),
        "quantile_value": lambda: A.quantile_value(doubles, 0.5), "fivenum_values": lambda: A.fivenum_values(doubles),
        "pretty_values": lambda: A.pretty_values(0.0, 1.0, N), "qr_solve": lambda: A.qr_solve([[1.0] * N], doubles),
        "rng.uniforms": lambda: A.rng.uniforms(N), "uniforms": lambda: A.uniforms(sess, N),
        "format_numbers": lambda: A.format_numbers(doubles), "format_common": lambda: A.format_common(doubles),
        "numbers_as_text": lambda: A.numbers_as_text(doubles, 7), "format_pval": lambda: A.format_pval(doubles),
        "column_widths": lambda: A.column_widths(texts), "make_names": lambda: A.make_names(texts),
        "make_names, unique": lambda: A.make_names(texts, True), "unique_names": lambda: A.unique_names(texts),
        **({} if sys.implementation.name == "cpython" else {"matmul": lambda: A.matmul([[1.0]] * N, [[1.0] * N])})}.items():
    check("little memory: " + name, lambda: refused(use), "refused")
# (the same for a generator and a map, which don't say how many values they have: what is taken from them is counted first)
def drawn(values):
    """A generator of these values, and how many were taken from it."""
    taken = [0]

    def each():
        for v in values:
            taken[0] += 1
            yield v
    return each(), taken


def stopped(use, values):
    """Whether use(a generator of values) and use(a map) are refused with 1000 bytes free, before 200 values are taken."""
    out = []

    def first():
        gen, taken = drawn(values)
        try:
            return use(gen)
        finally:
            out.append(taken[0])
    said = refused(first), refused(lambda: use(map(lambda v: v, values)))
    return said if out[0] < 200 else out[0]


for name, (use, values) in {
        "dbl": (d, doubles), "int_": (i, places), "chr_": (c, texts), "lgl": (b, [True] * N),
        "make_factor, codes": (lambda v: A.make_factor(v, ["a"]), [1] * N), "make_factor, levels": (lambda v: A.make_factor([1], v), texts),
        "make_df, columns": (lambda v: A.make_df(v, texts), [i([1])] * N), "make_df, names": (lambda v: A.make_df([i([1])] * N, v), texts),
        "make_df, row names": (lambda v: A.make_df([D], ["n"], v), texts), "combine": (A.combine, [i([1])] * N),
        "places, names": (lambda v: A.places(c(["s1"]), N, v), texts),
        "take": (lambda v: A.take(D, v), places), "take_rows": (lambda v: A.take_rows(Rows, v), places), "put": (lambda v: A.put(D, v, D), places),
        "sorted_unique": (A.sorted_unique, doubles), "sort_strings": (A.sort_strings, texts), "ranks": (A.ranks, doubles),
        "exact_sum": (A.exact_sum, doubles), "mean_and_var": (A.mean_and_var, doubles), "median_values": (A.median_values, doubles),
        "quantile_values": (lambda v: A.quantile_values(v, [0.5]), doubles), "quantile_values, probs": (lambda v: A.quantile_values(doubles[:9], v), [0.5] * N),
        "fivenum_values": (A.fivenum_values, doubles), "format_numbers": (A.format_numbers, doubles), "format_common": (A.format_common, doubles),
        "numbers_as_text": (lambda v: A.numbers_as_text(v, 7), doubles), "format_pval": (A.format_pval, doubles),
        "column_widths": (A.column_widths, texts), "make_names": (A.make_names, texts), "unique_names": (A.unique_names, texts),
        "common_type": (A.common_type, [i([1])] * N), "common_type, nothing in them": (A.common_type, [i([])] * N),
        "sort_order": (lambda v: A.sort_order(sess, v), [i([1])] * N)}.items():
    check("little memory, values that don't say how many: " + name, lambda: stopped(use, values), ("refused", "refused"))
check("common_type of a generator", lambda: (A.common_type(v for v in [i([1]), NULL, d([2.5])]), A.common_type(iter([]))),
      (("double", [("double", [1.0]), ("double", [2.5])]), ("logical", [])))
check("sort_order of a generator", lambda: A.sort_order(sess, (v for v in [i([2, 1, 2]), i([3, 9, 1])])), [2, 3, 1])
check("places of a long extent", lambda: refused(lambda: A.places(i([1]), 100000, map(str, range(100000)))), "refused")
# (many rows and no column: the places are counted, though nothing comes out)
Tall = RVector("integer", [1] * 2000000, {"dim": i([2000000, 1])})
check("array_part of many rows and no column", lambda: (refused(lambda: A.array_part(Tall, [MISSING, i([])])),
      A.array_part(Tall, [MISSING, i([])])), ("refused", ("integer", [], {"dim": ("integer", [2000000, 0])})))
check("places: none of many", lambda: (refused(lambda: A.places(i([]), 2000000)), A.places(i([]), 2000000)), ("refused", []))
# (a text as long as a number asks for; past the engine's longest string it is refused whatever memory there is)
for name, use in {"exact_decimal": lambda n: A.exact_decimal(1.1, n), "significant_digits": lambda n: A.significant_digits(1.1, n),
                  "fixed_digits": lambda n: A.fixed_digits(1.1, n), "format_numbers": lambda n: A.format_numbers([1.1], n),
                  "numbers_as_text": lambda n: A.numbers_as_text([1.1], n)}.items():
    check("little memory, many digits: " + name, lambda: refused(lambda: use(100000)), "refused")
    check("more digits than a text can have: " + name, lambda: [too_long(use, n) for n in (2 ** 29, 2 ** 31, 10 ** 20)], ["refused"] * 3)
    check("what many digits reserve: " + name, lambda: reserved(lambda: use(100000)) >= 400000, True)
check("few digits reserve nothing", lambda: reserved(lambda: (A.exact_decimal(1.1, 1000), A.fixed_digits(1.1, 1000))), 0)
# (each part of what they reserve, exactly: the places a subscript takes from all; the text and what is kept of each of
# many; the 309 digits a number can have before the point)
check("what the places of a subscript reserve", lambda: reserved(lambda: A.array_part(Tall, [b([False]), i([])])), 32 * 2000001)
# (32 bytes a place, beside the 64 of `[` itself)
check("what places() reserves", lambda: [reserved(lambda: A.places(i([]), n)) for n in (1000, 2000000)], [96 * 1000, 96 * 2000000])
check("what texts of 23, 300 and 5000 digits reserve", lambda: [reserved(lambda: use([1.1] * k, n)) - reserved(lambda: use([1.1] * k, 22))
      for use in (A.numbers_as_text, A.format_numbers) for k, n in ((1, 23), (1, 300), (1000, 300), (1000, 5000))],
      [4 * n + k * min(n, 800) for k, n in ((1, 23), (1, 300), (1000, 300), (1000, 5000))] * 2)
check("what fixed_digits() reserves", lambda: reserved(lambda: A.fixed_digits(1.1, 1001)), 4 * (1001 + 309))
none = RVector("integer", [], {"dim": i([100000, 0])})
check("array_part of a matrix with an extent of 0", lambda: (refused(lambda: A.array_part(none, [MISSING, MISSING])), refused(lambda: A.array_part(none, [i([-1]), MISSING])),
      A.array_part(none, [MISSING, MISSING]).attrs["dim"], reserved(lambda: A.array_part(none, [MISSING, MISSING])) >= 100000 * 32),
      ("refused", "refused", ("integer", [100000, 0]), True))
check("what they reserve", lambda: [reserved(use) for use in (lambda: A.common_type([I, D]), lambda: A.rng.uniforms(N),
      lambda: A.to_strings(F), lambda: A.levels_of(L), lambda: A.make_names(texts), lambda: A.format_common(doubles))],
      [N * 64, N * 64, N * 136 + 3 * 8, N * 8, N * 136, 2 * N * 136])

# order
check("sorted_unique", lambda: (A.sorted_unique(c(["b", "a", "B", "b", None])), A.sorted_unique([3.0, 1.0, None])),
      (["a", "b", "B"], [1.0, 3.0]))
check("sort_order", lambda: A.sort_order(sess, [c(["b", "a", None, "a"]), i([1, 2, 3, 1])]), [4, 2, 1, 3])
check("order_values", lambda: (A.order_values(sess, d([3.0, None, 1.0])), A.order_values(sess, d([3.0, None, 1.0]), True)),
      ([3, 1], [1, 3]))
check("ranks", lambda: A.ranks([3.0, 1.0, 3.0]), [2.5, 1.0, 2.5])
check("sorted_places", lambda: A.sorted_places([1.0, 2.0], [0.0, 1.0, 5.0, None]), [0, 1, 2, None])
check("collate.key", lambda: sorted(["b", "A", "a"], key=A.collate.key), ["a", "A", "b"])

# numbers
check("arith, compare", lambda: (A.arith("+", i([1, 2]), d([0.5])), A.compare("<", i([1, None]), d([2.0]))),
      (("double", [1.5, 2.5]), ("logical", [True, None])))
check("exact_sum", lambda: (A.exact_sum([1e308, 1e308, -1e308]), A.exact_sum([1e308, 1e308]), A.exact_sum([0.1] * 10)),
      (1e308, A.INF, 1.0))
check("exact_sum: infinite", lambda: (A.exact_sum([A.INF, 1.0]), A.exact_sum([-A.INF, 1e308]), str(A.exact_sum([A.INF, -A.INF])),
      str(A.exact_sum([1.0, float("nan")]))), (A.INF, -A.INF, "nan", "nan"))
check("round_fraction", lambda: (A.round_fraction(1, 3), A.round_fraction(-10 ** 400, 1)), (1 / 3, -A.INF))
check("mean_and_var", lambda: A.mean_and_var([1.0, 2.0, 6.0]), (3.0, 7.0))
INF, NAN = float("inf"), float("nan")
check("mean_and_var of infinite and missing values", lambda: [str(A.mean_and_var(v)) for v in (
      [1.0, INF], [INF, -INF], [1.0, NAN], [1.0, None], [None, INF], [-INF, -INF], (v for v in (1.0, INF)))],
      ["(inf, nan)", "(nan, nan)", "(nan, None)", "(None, None)", "(None, None)", "(-inf, nan)", "(inf, nan)"])
check("mean_and_var of one infinite or missing value", lambda: [str(A.mean_and_var([v])) for v in (INF, -INF, NAN, None)],
      ["(inf, None)", "(-inf, None)", "(nan, None)", "(None, None)"])
for values in ([1.0], [], (v for v in [2.5])):
    check("mean_and_var of one number, and of none", lambda: A.mean_and_var(values), "NotSupported: the variance of fewer than two numbers here")
check("median, quantiles, five numbers", lambda: (A.median_values([4.0, 1.0, 2.0, 9.0]),
      A.quantile_values([1.0, 2.0, 5.0], [0.25, 0.5]), A.fivenum_values([1.0, 2.0, 5.0, 9.0])),
      (3.0, [1.5, 2.0], [1.0, 1.5, 3.5, 7.0, 9.0]))
check("pretty_values", lambda: A.pretty_values(0.0, 9.7), [0.0, 2.0, 4.0, 6.0, 8.0, 10.0])
check("tails", lambda: ["%.10g" % v for v in (A.tail_t(2.0, 5), A.tail_f(2.0, 3, 10), A.quantile_t(0.975, 10))],
      ["0.05096973941", "0.1780074074", "2.228138852"])
check("qr_solve", lambda: [None if v is None else round(v, 10) for v in
                           A.qr_solve([[1.0] * 4, [2.0] * 4, [1.0, 2.0, 3.0, 4.0]], [2.0, 4.1, 6.0, 8.2])[0]], [-0.05, None, 2.05])
if sys.implementation.name != "cpython":
    check("matmul", lambda: A.matmul([[1.0, 2.0], [3.0, 4.0]], [[1.0, 0.0], [0.0, 2.0]]), [[1.0, 2.0], [6.0, 8.0]])
sess.evaluate(A.parse("set.seed(1)")[0])
check("random numbers", lambda: (round(A.rng.uniform(), 7), [round(v, 7) for v in A.rng.uniforms(2)], len(A.rng.state())),
      (0.2655087, [0.3721239, 0.5728534], 626))

# text and expressions
check("numbers as text", lambda: (A.format_numbers([1.0, 2.25, None]), A.format_common([1.0, 2.25]),
      A.numbers_as_text([1.0, 1e10, None], 7)), (["1.00", "2.25", "  NA"], ["1.00", "2.25"], ["1", "1e+10", "NA"]))
check("p values", lambda: A.format_pval([0.05, 1e-20], 3), ["0.05", "<2e-16"])
check("digits", lambda: (A.exact_decimal(1234.5, 3), A.fixed_digits(2.5, 0), A.formatted(3.14159, 3)), (("123", 3), "2", "3.14"))
def by_hand(x, n):
    """(exact_decimal(x, n), fixed_digits(x, n)) in whole numbers."""
    import fractions
    import math
    exact, sign = fractions.Fraction(abs(x)), "-" if math.copysign(1.0, x) < 0 else ""
    whole = str(round(exact * 10 ** n)).rjust(n + 1, "0")
    fixed = sign + whole[:-n] + "." + whole[-n:]
    if x == 0:
        return ("0" * n, 0), fixed
    e = 400
    while fractions.Fraction(10) ** e > exact:
        e -= 1
    digits = str(round(exact * fractions.Fraction(10) ** (n - 1 - e)))
    return ((digits, e) if len(digits) == n else (digits[:-1], e + 1)), fixed


for x in (0.0, -0.0, 5e-324, 1.7976931348623157e308, 0.1, -2.5, 9.995, 1234.5):
    for n in (1, 15, 22, 400):
        check("%d digits of %r" % (n, x), lambda: ((A.exact_decimal(x, n), A.fixed_digits(x, n)), A.significant_digits(x, n)),
              (by_hand(x, n), by_hand(x, n)[0]))
check("1500 digits", lambda: (A.exact_decimal(0.1, 1500), A.fixed_digits(0.1, 1500)), by_hand(0.1, 1500))
check("many digits as text", lambda: [A.numbers_as_text([0.5, 0.1], n) for n in (22, 400)],
      [["0.5", "0.1000000000000000055511"], ["0.5", "0.1000000000000000055511151231257827021181583404541015625"]])
check("widths", lambda: A.column_widths(["ab", "\u00e9", "\u65e5"]), [2, 1, 2])
check("names", lambda: (A.make_names(["a b", "1x", "a b"], True), A.unique_names(["a", "a"])), (["a.b", "X1x", "a.b.1"], ["a", "a.1"]))
check("deparse", lambda: A.deparse(A.make_call("+", A.Name("x"), d([1.0]))), "x + 1")
check("shapes", lambda: [isinstance(A.parse(t)[0], k) for t, k in
      (("x", A.Name), ("f(1)", A.Call), ("function(x) 1", A.Call), ("function(x) 1", A.FunctionExpr), ("1", A.Const))],
      [True, True, False, True, True])
check("a function's expression", lambda: A.deparse(A.FunctionExpr([("x", A.EMPTY), ("y", d([2.0]))], A.Name("x"))), "function(x, y = 2) x")
check("a formula", lambda: A.is_formula(A.tilde(A.parse("y ~ x")[0])), True)
check("a formula's variables", lambda: A.names_of(A.formula_frame(sess, A.tilde(A.parse("n ~ s")[0]), df)), ["n", "s"])
check("variable_value", lambda: A.variable_value(sess, A.parse("n + 1")[0], df), ("double", [2.0, 3.0, 4.0]))
check("make_htest", lambda: A.names_of(A.make_htest(statistic=d([1.0]), method="M")), ["statistic", "method"])

# what no other check calls
check("same: identical() isn't in Rill", lambda: A.same(d([1.0]), d([1.0])), "NotSupported: this call, which needs same")
check("read_double", lambda: (A.read_double("1.5e3"), A.read_double("0x1p-1"), A.read_double("a")), (1500.0, 0.5, None))
check("rounded", lambda: (A.rounded(2.345, 2), A.rounded(-1.5), A.rounded(1234.0, -2)), (2.35, -2.0, 1200.0))
check("quantile_value, tail_norm", lambda: (A.quantile_value([1.0, 2.0, 5.0], 0.25), "%.7f" % A.tail_norm(1.96)), (1.5, "0.0249979"))
check("text_key", lambda: sorted(["b", "A", "a", "B"], key=A.text_key(sess)), ["a", "A", "b", "B"])
sess.evaluate(A.parse("set.seed(1)")[0])
with A.drawing(sess):
    drawn = [A.rng.normal(), A.normal(sess), A.uniform(sess)]
check("rng.normal, drawing: rnorm(2) and runif(1) after set.seed(1)", lambda: [round(v, 6) for v in drawn], [-0.626454, 0.183643, 0.201682])
long = A.parse("aaaaaaaaaaaaaaaaaaaa + bbbbbbbbbbbbbbbbbbbbbbbb + cccccccccccccccccccc + dddddddddd")[0]
check("deparse_lines, deparse_name, show_call", lambda: (A.deparse_lines(long), A.deparse_name(long), A.show_call(long), A.deparse_name(A.Name("a b"))),
      (["aaaaaaaaaaaaaaaaaaaa + bbbbbbbbbbbbbbbbbbbbbbbb + cccccccccccccccccccc + ", "    dddddddddd"],) +
      ("aaaaaaaaaaaaaaaaaaaa + bbbbbbbbbbbbbbbbbbbbbbbb + cccccccccccccccccccc + ",) * 2 + ("a b",))
check("terms_formula", lambda: shown(A.terms_formula(A.tilde(A.parse("y ~ a * b")[0])).attrs["term.labels"]), ("character", ["a", "b", "a:b"]))
del heard[:]
A.print_value(sess, i([1, 2]))
check("print_value", lambda: "".join(heard), "[1] 1 2\n")
check("packages", lambda: (A.packages.known("dplyr"), A.packages.known("stats"), A.packages.known("no.such"), A.packages.attached()[0], A.packages.attached()[-1]),
      (True, True, False, ".GlobalEnv", "package:base"))
check("packages.attach", lambda: (type(A.packages.attach("dplyr")), "package:dplyr" in A.packages.attached()), (str, True))
check("datasets", lambda: (A.datasets.names() == sorted(A.datasets.names()), [n in A.datasets.names() for n in ("iris", "mtcars", "women", "no.such")],
      A.names_of(A.datasets.load("women")), A.datasets.load("no.such")), (True, [True, True, True, False], ["height", "weight"], None))
check("is_shared", lambda: A.is_shared(D), True)
check("force", lambda: [A.force(v) for v in (d([1.0]), A._promised(sess, A.LazyArg(A.parse("1 + 1")[0])))], [("double", [1.0]), ("double", [2.0])])
check("frame, outside a function", lambda: A.frame(sess), None)
check("show_svg: nothing where the host shows no figures", lambda: view.show_svg("<svg/>"), None)
import _graphics  # noqa: E402
figures, _graphics.host_display, sess.shows_figures = [], lambda drawing: figures.append(drawing), True
view.show_svg("<svg/>", "a plot")
sess.shows_figures = False
check("show_svg", lambda: [(f._repr_mimebundle_(), repr(f)) for f in figures], [({"image/svg+xml": "<svg/>", "text/plain": "a plot"}, "a plot")])

# environments, functions, the session
env = A.new_env(A.GLOBAL_ENV)
A.assign(env, "q", d([1.0]))
check("an environment", lambda: (A.names_in(env), A.lookup(env, "q"), A.lookup(env, "z"), A.parent_of(env) is A.GLOBAL_ENV),
      (["q"], ("double", [1.0]), None, True))
check("locked", lambda: A.locked(env, "q"), False)
A.unbind(env, "q")
check("unbind", lambda: A.names_in(env), [])
check("unbind leaves its mark, for the order of the names", lambda: env.frame.removed, True)
A.assign(env, "p", A._promised(sess, A.LazyArg(A.parse("1 + 1")[0])))
held = A.lookup(env, "p")
check("a promise", lambda: (A.deparse(held.expr), held.done, held.value(), held.done, A.lookup(env, "p").done),
      ("1 + 1", False, ("double", [2.0]), True, True))
check("a constant's promise", lambda: [(p.done, shown(p.expr)) for p in (A._promised(sess, d([4.0])),
      A._promised(sess, A.LazyArg(A._Literal(d([4.0])))))], [(True, ("double", [4.0]))] * 2)
dotted = A.new_env(A.GLOBAL_ENV)
check("lookup: `...` where there is none", lambda: A.lookup(dotted, "..."), None)
dotted.frame.dots = [("k", A._promised(sess, A.LazyArg(A.Name("u"))).inner), (None, d([2.0]))]
check("lookup: `...`", lambda: [(n, A.deparse(v.expr) if isinstance(v, A.Promise) else shown(v)) for n, v in A.lookup(dotted, "...")],
      [("k", "u"), (None, ("double", [2.0]))])
A.assign(env, "later", A._promised(sess, A.LazyArg(A.parse("2 + 3")[0])))
check("assign: a promise stays one, which Rill's own evaluator takes", lambda: (isinstance(env.frame.bindings["later"], A._Promise),
      sess.evaluate(A._asked(A.Eval(A.parse("later * 2")[0], env)))), (True, ("double", [10.0])))
sess.globals["fun"] = A._promised(sess, A.LazyArg(A.Name("sum"))).inner
check("find_function: a promise of one", lambda: A.find_function(sess, "fun").name, "sum")
check("find_function: one R has and Rill doesn't", lambda: A.find_function(sess, "nlminb"), "NotSupported: nlminb()")
check("the names in base's environment", lambda: A.names_in(A.BASE_ENV), "NotSupported: the names of this environment")
check("the names in the empty one", lambda: A.names_in(A.EMPTY_ENV), [])
check("functions", lambda: (A.is_function(A.find_function(sess, "sum")), A.find_function(sess, "no.such")), (True, None))
sess.globals["v"] = d([1.0])
check("find_function: a variable of that name", lambda: A.find_function(sess, "v"), "NotSupported: a function behind a variable of its name")
check("find_function, match_function: another environment", lambda: A.find_function(sess, "v", env), "NotSupported: a function looked for from another environment")
check("match_function: another environment", lambda: A.match_function(sess, c(["sum"]), env), "NotSupported: a function looked for from another environment")
check("match_function: a name, and the call's environment", lambda: (A.match_function(sess, A.Name("sum")).name,
      A.match_function(sess, c(["sum"]), A.GLOBAL_ENV).name), ("sum", "sum"))
check("match_function", lambda: A.match_function(sess, c(["no.such"])), 'RError: could not find function "no.such"')
check("apply", lambda: view.apply(A.find_function(sess, "sum"), [d([1.0, None]), ("na.rm", b([True]))]), ("double", [1.0]))
del heard[:]
mark = view.divert(lambda text: None)
view.out("lost")
view.restore(mark)
view.out("kept")
check("divert", lambda: heard, ["kept"])
del heard[:]
mark = view.divert(lambda text: None)
view.divert(lambda text: heard.append("inner " + text))
view.out("a")
view.restore(mark)
view.out("b")
check("divert twice, restored at once", lambda: (heard, len(view.marks)), (["inner a", "b"], 0))
plain, view.write_out = sess.write_out, lambda text: heard.append("set " + text)
view.out("c")
view.write_out = plain
view.out("d")
check("write_out can be set", lambda: heard[2:], ["set c", "d"])
plain, view.write_err = sess.write_err, lambda text: heard.append("err " + text)
view.err("e")
view.out("f")
view.write_err = plain
check("write_err can be set", lambda: heard[4:], ["err e", "f"])
del heard[:]
mark = view.divert(lambda text: None)
view.restore(mark)
view.restore(mark)
view.out("g")
check("restored twice", lambda: heard, ["g"])
view.mine = 5
check("a session has one view, which keeps a part's own names", lambda: (A.view(sess) is view, A.view(sess).mine, hasattr(sess, "mine")), (True, 5, False))
check("options", lambda: (view.option("digits"), view.width, view.option("no.such")), (7, 80, None))
check("the session's own names", lambda: setattr(view, "globals", {}), "NotSupported: setting the session's globals")

# the kind and the length of any value: what R 4.5.3 printed for typeof(x) and length(x)
for src, kind, length in (
        ("TRUE", "logical", 1), ("1:3", "integer", 3), ("c(1.5, 2)", "double", 2), ("1i", "complex", 1),
        ("c('a', 'b')", "character", 2), ("NULL", "NULL", 0), ("list()", "list", 0), ("list(1, 'a', NULL)", "list", 3),
        ("data.frame(a = 1:3, b = 4:6)", "list", 2), ("factor(c('a', 'b', 'a'))", "integer", 3),
        ("matrix(1:6, 2)", "integer", 6), ("as.Date('2024-01-01')", "double", 1),
        ("as.Date('2024-01-03') - as.Date('2024-01-01')", "double", 1), ("table(c(1, 1, 2))", "integer", 2),
        ("quote(x)", "symbol", 1), ("quote(f(x, y))", "language", 3), ("quote(f())", "language", 1),
        ("quote((x))", "language", 2), ("quote({a; b})", "language", 3), ("quote(x[1, ])", "language", 4),
        ("y ~ x + z", "language", 3), ("~x", "language", 2), ("quote(function(x) x)", "language", 4),
        ("function(x, y) x", "closure", 1), ("sum", "builtin", 1), ("`[`", "special", 1), ("mean", "closure", 1),
        ("local({a <- 1; .b <- 2; environment()})", "environment", 2), ("new.env()", "environment", 0),
        ("seq(0, 1, 0.25)", "double", 5)):
    value = sess.evaluate(A.parse(src)[0])
    check("type_of, length_of: " + src, lambda: (A.type_of(value), A.length_of(value)), (kind, length))
# (every function of Rill's and the parts' R was asked about, by name; `if` is no value in Rill, its name is known)
with open(__file__.rsplit("/", 1)[0] + "/typeof.json") as f:
    for kind, names in json.load(f).items():
        check("type_of: each " + kind, lambda: [n for n in names.split() if A.type_of(RBuiltin(n)) != kind], [])
check("type_of: a function R wasn't asked about", lambda: A.type_of(RBuiltin("help")), "NotSupported: the type of help()")
# (and every other a session has is refused, a package's among them; those the test's own parts bring aren't R's)
other = Session(heard.append, heard.append)
other.evaluate(A.parse("library(dplyr)")[0])
with open(__file__.rsplit("/", 1)[0] + "/typeof.json") as f:
    asked = set(" ".join(json.load(f).values()).split())


def guessed(name):
    try:
        return bool(A.type_of(RBuiltin(name)))
    except A.NotSupported:
        return False


ours = {n for n, f in A.FUNCTIONS.items() if f.part in ("form", "wide")}
check("type_of: no other function has one", lambda: [n for n in other.builtins if n not in asked and n not in ours and guessed(n)], [])
check("type_of: a package's function", lambda: A.type_of(other.evaluate(A.parse("mutate")[0])), "NotSupported: the type of dplyr::mutate()")
check("the empty argument", lambda: (A.type_of(MISSING), A.length_of(MISSING)), ("symbol", 1))
formals = [A.parse(src)[0].args[0][1] for src in ("function(x, y = 2) x", "function() 1")]
check("formal arguments", lambda: [(A.type_of(v), A.length_of(v)) for v in formals], [("pairlist", 2), ("NULL", 0)])
caught = sess.evaluate(A.parse("tryCatch(stop('x'), error = function(e) e)")[0])
check("a condition's type", lambda: A.type_of(caught), "list")
check("a condition's length", lambda: A.length_of(caught), "NotSupported: length() of this kind of value")
from _rill.values import EMPTY_ENV
own = RVector("double", [1.0])
for what, use, want in (
        ("assign", lambda e: A.assign(e, "x", own), "RError: cannot assign values in the empty environment"),
        ("parent_of", A.parent_of, "RError: the empty environment has no parent"), ("names_in", A.names_in, []),
        ("lookup", lambda e: A.lookup(e, "x"), None), ("length_of", A.length_of, 0), ("type_of", A.type_of, "environment")):
    check("the empty environment: " + what, lambda: use(EMPTY_ENV), want)
for what, use in (("assign", lambda e: A.assign(e, "x", own)), ("names_in", A.names_in), ("lookup", lambda e: A.lookup(e, "x"))):
    check("base's environment: " + what, lambda: str(shown(use(A.BASE_ENV))), "NotSupported: " + {
        "assign": "a variable", "lookup": "a variable", "names_in": "the names"}[what] + " of this environment")
check("base's environment: parent_of", lambda: A.parent_of(A.BASE_ENV) is EMPTY_ENV, True)
check("base's environment", lambda: A.type_of(A.BASE_ENV), "environment")
check("the length of base's environment", lambda: A.length_of(A.BASE_ENV), "NotSupported: length() of base's environment")
check("an argument not evaluated", lambda: A.type_of(A._promised(sess, A.LazyArg(A.Name("q")))),
      "NotSupported: typeof() of this kind of value")

# the order of evaluation
plan = ["x", None, "n", None, "k"]
order = A.in_order("n ... x")(call, plan)
check("in_order: places by formal name, those of ... as they stand", lambda: list(order), [2, 1, 3, 0])
check("in_order: the names, the call, no value yet", lambda: (order.names, order.call is call, order.values), (["x", "...", "n", "...", "k"], True, {}))
check("in_order: only `...` given, and not named", lambda: list(A.in_order("x")(call, [None, None])), [])
check("in_order: nothing given", lambda: list(A.in_order("x n")(call, [])), [])
check("Order.where", lambda: (order.where("k"), order.where("..."), order.where("nn")), (4, 1, -1))
check("Order.seen without after keeps nothing", lambda: (order.seen(1, "v"), order.values), (None, {}))


def then(names, i):
    out = A.in_order("n ... x")(call, plan)
    out.then(i, names)
    return list(out)


check("Order.then: the rest anew, without what was evaluated", lambda: (then("k n x", 1), then("", 2), then("... k", 0)), ([2, 4, 0], [2, 1], [1, 3, 4]))
told = []
order = A.in_order("n x", lambda *a: told.append(a[1:]))(call, plan)
order.asked = lambda function, *a: function(*a)
check("Order.seen tells the name, the value and what follows", lambda: (order.seen(1, "v"), order.seen(2, "w"), told, order.values),
      (None, None, [("n", "v", 1), ("x", "w", 2)], {"n": "v", "x": "w"}))
check("Function: no order, the formals', one of its own", lambda: (
    A.Function(A.Closure("x", "n")).order, list(A.Function(A.Closure("x", "...", "n"), order=True).order(call, ["n", None, "x"])),
    A.Function(A.Closure("x"), order=then).order is then), (None, [2, 1, 0], True))

turn = A._Turn(A.in_order("n ... x")(call, ["x", None, "n"]), [0, 2, 3], 5)
check("the evaluator's order: places among all arguments, the empty ones last", lambda: list(turn), [3, 2, 0, 1, 4])
heard_of = []
order = A.in_order("n x", lambda order, name, value, i: (heard_of.append((name, i)), name == "n" and order.then(i, "k")))(call, ["x", "n", "k"])
order.asked = lambda function, *a: function(*a)
turn = A._Turn(order, [1, 2, 4], 5)
check("a value changes what follows, the empty ones stay last", lambda: (list(turn), turn.seen(1, "v"), list(turn), turn.seen(2, "w"), turn.seen(3, None), heard_of),
      ([2, 1, 0, 3], None, [2, 4, 0, 3], None, None, [("n", 1), ("k", 2)]))
check("a plain list of places, and none left out", lambda: (list(A._Turn([1, 0], None, 2)), list(A._Turn([1], [0, 2], 3))), ([1, 0], [2, 1]))
check("as_called outside a part's function leaves the arguments", lambda: A.as_called(call, [("x", 1), ("n", 2)]), [("x", 1), ("n", 2)])

# what refuses
check("a helper of a part not joined", lambda: A._Later("minimize", "no-such-part")(1), "NotSupported: this call, which needs minimize of the part no-such-part")
check("one nobody writes", lambda: A.compile_pattern(1), "NotSupported: this call, which needs compile_pattern")
check("no helper at all", lambda: A.no_such_helper, "AttributeError: no_such_helper")
check("a file", lambda: A.files.open(sess, "a", "r"), "NotSupported: reading and writing files isn't available in R yet")

print("%d of %d pass, %d fail" % (passed, passed + len(failed), len(failed)))
sys.exit(1 if failed else 0)
