# Rounding, writing and reading numbers for tables (engine/algo-numerals-number-format), and MATLAB's round(X, N) over it,
# against the definitions worked out with CPython 3.14.10's decimal, whose results are numerals_number_format.expected.
import hashlib, math, random
import numpy as np
import _packs.numerals_number_format as F
from _matlab import _round_digits  # (what round(X, N) and round(X, N, 'significant') of real doubles call)

r = random.Random(7)
MODES = ["half-even", "half-up", "down", "up", "floor", "ceiling"]
US, EU, INDIA = F.Style(".", ","), F.Style(",", "."), F.Style(".", ",", 3, 2)
SI = F.Style(".", " ", min_grouped_digits=5, fraction_separator=" ")


def show(tag, got):
    text = "\n".join(got) if isinstance(got, list) else str(got)
    print(tag, hashlib.sha256(text.encode()).hexdigest()[:16], got[:3] if isinstance(got, list) else got)


def number():
    k = r.randrange(6)
    if k == 0:
        return r.randrange(-4000, 4000) / 2 ** r.randrange(1, 9)  # exact ties
    if k == 1:
        return float("%s9.%s%de%d" % (r.choice(["", "-"]), "9" * r.randrange(16), r.randrange(10), r.randrange(-32, 36)))  # carries
    if k == 2:
        return float(r.randrange(-10 ** 9, 10 ** 9))
    if k == 3:
        return r.choice([0.0, -0.0, 5e-324, 1.7976931348623157e308, 1e22, 2.675, 0.15, 999999999999999.2, 1023.99])
    return r.randrange(-10 ** 9, 10 ** 9) / 10 ** r.randrange(1, 12)


# MATLAB's round: enough numbers for the kernel, and too few for it
for digits in (2, 6, -3, 12, 40):
    x = [r.choice([-1, 1]) * r.randrange(1, 10 ** 7) / 1000 * 10.0 ** r.choice([0, 0, 5]) for _ in range(500)]
    show(f"round {digits}", [v.hex() for v in _round_digits(np.array(x), digits, False).tolist()])
x = [number() for _ in range(300)]
for digits in (1, 3, 16, 20):
    show(f"round {digits} significant", [v.hex() for v in _round_digits(np.array(x), digits, True).tolist()])
print("few", _round_digits(np.array([2.675, -1.005, 0.0, math.nan, -math.inf]), 2, False).tolist())
# (a tie is one whose x*10^N, as a double, is at most a unit in the last place from a half: 0.285, 4.275 and 9.995 as written, 3.4449999999999994 and
# 5.554999999999999 as the doubles below 3.445 and 5.555; the double below 8.45 is two units away and none)
ties = np.array([0.285, 3.4449999999999994, 4.275, 5.554999999999999, 9.995] * 500)
print("roundoff", _round_digits(ties, 2, False)[-5:].tolist(), _round_digits(np.array([8.45, 8.449999999999998, -3.65] * 500), 1, False)[-3:].tolist())
print("to 3 digits", _round_digits(ties, 3, True)[-5:].tolist(), _round_digits(np.array([7.5e-30, -1.5e-30] * 200), 30, False)[-2:].tolist(),
      _round_digits(np.array([3000000000000.75, 3000000000001.25, 2.0 ** 52 + 1] * 200), 1, False)[-3:].tolist())

# each number by itself
for mode in MODES:
    for basis in ("exact", "printed"):
        o = dict(rounding=mode, basis=basis)
        x = [number() for _ in range(20)]
        show(f"{mode} {basis}", F.format_number(x, 2, **o) + F.format_number(x, -2, **o) + F.format_significant(x, 4, **o) + F.format_percent(x, 1, style=EU, **o)
             + [v.hex() for v in F.round_decimals(x, 3, mode=mode, basis=basis).tolist()] + [v.hex() for v in F.round_significant(x, 5, mode=mode, basis=basis).tolist()])
print(F.format_number(2.675, 2), F.format_number(2.675, 2, basis="printed"), F.format_significant(9.9996, 4), F.format_number(-0.001, 2), F.format_number(-0.001, 2, negative_zero=True))
print(F.format_number([1234567.891, 1234.5], 2, style=INDIA), F.format_number([43279.16829, 1234.5678], 5, style=SI))
print(F.engineering([4700, 999.96, 1e-7, 1e33], 4, unit="m"), F.binary_prefix([1536, 1023.99], 4, unit="B"), F.format_bytes([1023, 1048575, 2 ** 64 - 1], 4))
print(F.format_currency(-1234.505, "$", style=US), F.format_currency(-1234.505, "\u20ac", position="after", gap=" ", negative="parentheses", style=EU), F.format_currency_minor([5, -2 ** 63], "$"))
print(F.format_uncertainty(0.827, [0.119, 0.367]), F.format_uncertainty(0.827, 0.119, form="plus-minus"), F.format_uncertainty(1.5e6, 25000, exponent="auto"), F.format_uncertainty(1.0, 0.367, 0.119))
print(F.format_p_value([0.0321, 0.0004, 0.9999, 0.001, 1.0]), F.format_p_value(0.0321, leading_zero=False))
# (no limit but memory's: more digits than a double has)
print(F.format_significant(0.1, 55), len(F.format_number(1.5, 5000)), F.parse_number("0" * 5000 + "7").value)

# columns and matrices
for align in ("none", "right", "point"):
    for notation in ("fixed", "scientific", "narrower", ("narrower", 3)):
        for digits in (dict(significant=4), dict(places=3, trim=True)):
            cells = []
            for _ in range(4):
                x = [r.choice([number() if r.random() < .2 else round(r.gauss(0, 1), r.randrange(6)) * 100, None, math.nan, -math.inf]) if r.random() < .3 else r.gauss(0, 1) * 1000 for _ in range(6)]
                c = F.format_column(x, align=align, notation=notation, style=r.choice([F.PLAIN, US, SI]), **digits)
                cells += c.cells + [f"{c.width} {c.scientific} {c.decimals}"]
            show(f"column {align} {notation} {digits}", cells)
print(F.format_column([1.0, 2.5, None], "pandas").cells, F.format_column([1e6, 0.5, math.inf], "pandas").cells, F.format_column([1.5 + 2j, -10 - 0.25j]).cells)
m = F.format_matrix([[9999.99999, 1.0], [0.0, -2.5]])
print(m.cells, m.width, m.scale)

# reading: nothing is guessed
print(F.parse_number("(1,234.50)", US).value, F.parse_number("1 1/2").value, F.parse_number("Rs.500", currency_symbols=["Rs", "Rs."]).value)
for texts in (["1,234", "2,500"], ["1,234", "NA", "5.5"], ["1", "2"], ["1.5", "x", "1,5", "2.5"], ["NA"], []):
    c = F.parse_column(texts, [US, EU], missing=["NA"])
    print(c.verdict, c.counts, c.dominant, c.failures, None if c.values is None else c.values.tolist())


def raises(f):
    try:
        f()
    except (ValueError, TypeError) as e:
        return type(e).__name__
    return "nothing"


print([raises(f) for f in (lambda: F.format_number(math.nan, 2), lambda: F.format_number("1", 2), lambda: F.format_number(1.0, 1.5), lambda: F.parse_number("1,2345", US), lambda: F.format_p_value(1.5),
                           lambda: F.format_uncertainty(1.0, 0.0), lambda: F.format_number(1.0, 1, style=F.Style("a")), lambda: F.format_column([1.0], places=1, significant=1))])

# inputs of other kinds: read-only, every second one, single precision, whole numbers; none is changed
x = np.arange(8.0) + 0.5
x.flags.writeable = False
print(F.format_number(x[::2], 0), F.format_number(np.float32(0.1), 10), F.format_number(np.arange(3), 1), F.round_decimals(x[::-3], 0).tolist(), F.format_number([], 1), x.tolist()[:2])


# memory: a call that is let in is never refused halfway, however little more there is than it needs
def halfway():
    import _algos, _skltree
    bad = 0
    # (each needs more than the one before left, so that it has to grow)
    calls = [lambda: F.round_decimals(np.full(60000, 0.125), 2), lambda: F.format_number(np.full(40000, -9.75), 40, style=US),
             lambda: F.format_column(np.full(50000, -9.75), places=40, notation="fixed", align="point")]
    for call in calls:
        bound = 1.5e6
        while True:
            _skltree._test_bound(int(bound))
            before = _algos._state()[1]
            try:
                call()
                break
            except MemoryError:
                # (an instance is given up only in the middle of a call)
                if _algos._state()[1] != before:
                    bad += 1
                    break
                bound *= 1.06
            finally:
                _skltree._test_bound(None)
    return bad


print("refused halfway:", halfway())

# a whole number in a list with others that is no double isn't rounded
for x in ([1.0, 2**53 + 1], [2**63 + 1, 0], [None, 2**53 + 1], (0.5, -2**53 - 1)):
    for f in (lambda: F.format_number(x, 0), lambda: F.format_column(x, places=0)):
        try:
            print(f())
        except (TypeError, ValueError) as e:
            print(type(e).__name__, e)
print(F.format_number([1.0, 2**53 + 2], 0), F.format_number([0.5, 2.0**60], 0))
