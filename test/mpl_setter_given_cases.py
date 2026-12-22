# A line's set_xdata, set_ydata and set_data keep the values as given, as Matplotlib's getters read them back: Decimals
# (a NaN and an infinity too), Fractions, integers, booleans, None, a NumPy array's and a tuple's; drawn and processed as
# floats. test/mpl-setter-given.test.ts compares the output with Matplotlib's.
import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
from decimal import Decimal
from fractions import Fraction


def r(vs):
    # (a NumPy scalar as Python's: the getters return lists here)
    return [repr(v.item() if isinstance(v, np.generic) else v) for v in vs]


def lim(ax):
    return [tuple(round(float(v), 6) for v in ax.get_xlim()), tuple(round(float(v), 6) for v in ax.get_ylim())]


def case(label, f):
    fig, ax = plt.subplots()
    (l,) = ax.plot([0, 1], [0, 1])
    try:
        out = f(l, ax)
    except Exception as e:
        out = "%s: %s" % (type(e).__name__, e)
    print(label, repr(out))
    plt.close(fig)


def sety(values):
    return lambda l, ax: (l.set_ydata(values), r(l.get_ydata()))[1]


case("y Decimal NaN, -Infinity", sety([Decimal("NaN"), Decimal("-Infinity")]))
case("y Decimal precise", sety([Decimal("0.10000000000000000002"), Decimal(2)]))
case("x Fraction", lambda l, ax: (l.set_xdata([Fraction(1, 3), Fraction(2, 3)]), r(l.get_xdata()))[1])
case("y ints", sety([3, 4]))
case("y bools", sety([True, False]))
case("y NumPy ints", sety(np.array([3, 4])))
case("y tuple", sety((7, 8)))
case("y None", sety([None, 2.5]))
case("x None", lambda l, ax: (l.set_xdata([0, None]), r(l.get_xdata()))[1])
case("set_data Decimal", lambda l, ax: (l.set_data([Decimal(1), Decimal(2)], [Decimal(3), Decimal(4)]),
                                        (r(l.get_xdata()), r(l.get_ydata())))[1])
# processed (orig=False) as floats, the limits held, the drawing as floats
case("y Decimal processed", lambda l, ax: (l.set_ydata([Decimal("0.5"), Decimal("NaN")]),
                                           [repr(float(v)) for v in l.get_ydata(orig=False)])[1])
case("y Decimal limits", lambda l, ax: (l.set_ydata([Decimal("5"), Decimal("NaN")]), lim(ax))[1])
