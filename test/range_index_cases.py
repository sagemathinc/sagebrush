# range.index, count and `in` for values that aren't ints: the first item
# equal to the value (CPython's sequence search), never arithmetic on it.
from fractions import Fraction
from decimal import Decimal


class Eq3:
    def __eq__(self, other):
        return other == 3

    __hash__ = None


for r in [range(1, 1001), range(10, 0, -2), range(0), range(-5, 5, 3)]:
    for x in [1.0, complex(1), complex(4), 4.0, 6.0, -2.0, 1.5, Fraction(4), Decimal(4), True, False, Eq3(), "1", None]:
        try:
            i = r.index(x)
        except ValueError as e:
            i = "ValueError: %s" % e
        print(r, type(x).__name__, x in r, r.count(x), i)


# an int, a bool or an int subclass that isn't in the range: CPython's two
# messages; an int range past 2^53
class I(int):
    pass


for r in [range(3), range(2**70, 2**70 + 3)]:
    for x in [5, 1, True, False, I(1), I(7), 2**80, 2**70 + 1, 1.0, 7.5]:
        try:
            print(r.index(x))
        except ValueError as e:
            print(type(x).__name__, e)


# a range whose items are 2^52 and more apart: the items the iterator gives,
# never past the stop (its len() is #4788's backlog, not printed here)
k = 2**52 + 2
for r in [range(-k, k, k), range(k, -k, -k)]:
    for x in [float(k), float(-k), 0.0]:
        try:
            i = r.index(x)
        except ValueError as e:
            i = "ValueError: %s" % e
        print(r, x, x in r, r.count(x), i)
