# Axes.step as Matplotlib 3.11 reads its arguments: an empty format string is the format (one group stays one line,
# two groups two), and the values read back exactly as given (2**53 + 1, Decimals, Fractions, ints).
# test/mpl-step-given.test.ts compares the output with Matplotlib 3.11.1's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from decimal import Decimal
from fractions import Fraction


def case(label, f):
    plt.close("all")
    try:
        out = f()
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))


def ys(*args, **kw):
    return lambda: [[str(v) for v in l.get_ydata()] for l in plt.subplots()[1].step(*args, **kw)]


case("empty format", ys([0], [1], ''))
case("empty format, two groups", ys([0, 1], [1, 2], '', [0, 1], [3, 4]))
case("2**53 + 1", ys([0], [2**53 + 1]))
case("Decimals", ys([0, 1], [Decimal("0.1"), Decimal("0.2")]))
case("Fractions", ys([0, 1], [Fraction(1, 3), Fraction(2, 3)]))
case("x read back", lambda: [str(v) for v in plt.subplots()[1].step([2**53 + 1, 2**53 + 3], [0, 1])[0].get_xdata()])
