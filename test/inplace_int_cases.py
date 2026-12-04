# The in-place operators on ints, bools and floats, small and past 2^53:
# the binary operator's result, an int subclass's own __imul__ or
# __rmul__ first, NotImplemented passed over (#3445). Compared with
# CPython 3.14.10 by inplace-int.test.ts (inplace_int_cases.expected)
import operator

big = 2**64 + 7
values = [0, 1, -3, 7, 2**53, -(2**53) - 5, big, -(10**30), True, False, 0.5, 3.0]
ops = [
    ("+=", operator.iadd), ("-=", operator.isub), ("*=", operator.imul), ("//=", operator.ifloordiv),
    ("%=", operator.imod), ("**=", operator.ipow), ("<<=", operator.ilshift), (">>=", operator.irshift),
    ("&=", operator.iand), ("|=", operator.ior), ("^=", operator.ixor), ("/=", operator.itruediv),
]

def show(sym, a, b):
    if sym == "**=" and (abs(b) > 70 or (isinstance(a, float) and abs(b) > 4)):
        return
    # (int 0 to a negative power: its ZeroDivisionError's words are not
    # pinned here, they are not this test's)
    if sym == "**=" and a == 0 and not isinstance(a, float) and b < 0:
        return
    if sym in ("<<=",) and (not isinstance(b, (int, float)) or isinstance(b, int) and b > 200):
        return
    try:
        r = dict(ops)[sym](a, b)
        print(sym, repr(a), repr(b), "->", type(r).__name__, repr(r))
    except (ZeroDivisionError, ValueError, OverflowError) as e:
        print(sym, repr(a), repr(b), "!", type(e).__name__, e)
    except TypeError as e:
        # (the in-place operators other than *= name the binary operator
        # in their TypeError here: only that one is raised)
        print(sym, repr(a), repr(b), "! TypeError")

for sym, _ in ops:
    for a in values:
        for b in values:
            show(sym, a, b)

# The statements themselves, as compiled (not through operator)
x = big
x *= 3; print("stmt *=", x)
x += 1; print("stmt +=", x)
x -= big; print("stmt -=", x)
x //= 2; print("stmt //=", x)
x %= 7; print("stmt %=", x)
x = big; x **= 3; print("stmt **=", x)
x <<= 3; print("stmt <<=", x)
x >>= 70; print("stmt >>=", x)
x &= big; print("stmt &=", x)
x |= 1; print("stmt |=", x)
x ^= big; print("stmt ^=", x)
x = big; x /= 2; print("stmt /=", x)
x = 3; x *= big; print("stmt small *= big", x, type(x).__name__)
x = 2**30; x *= 2**30; print("stmt overflow *=", x)
x = 2**52; x += 2**52; print("stmt overflow +=", x)
x = True; x *= big; print("stmt bool *= big", x)
x = big; x *= True; print("stmt big *= True", x, type(x).__name__)
x = big; x *= 0.5; print("stmt big *= float", x)
x = True; x &= False; print("stmt bool &= bool", x, type(x).__name__)
x = True; x += True; print("stmt bool += bool", x, type(x).__name__)
x = big; x *= -big; print("stmt big *= -big", x)
x = 10**400
try:
    x *= 1.0
except OverflowError as e:
    print("stmt huge *= float !", e)
for bad in [None, "a", 1j]:
    for a in [big, 3, True, 2.5]:
        x = a
        try:
            x *= bad
            print("*=", repr(a), repr(bad), "->", repr(x))
        except (TypeError, OverflowError) as e:
            print("*=", repr(a), repr(bad), "!", e)
try:
    x = big; x *= [1, 2]
except (MemoryError, OverflowError) as e:
    print("big *= list !", type(e).__name__, e)
x = 2; x *= [1, 2]; print("2 *= list", x)
x = 2; x *= "ab"; print("2 *= str", x)

# int subclasses: the left one's own __imul__ first, the right one's
# __rmul__ before int's __mul__, NotImplemented passed over
class I(int):
    def __imul__(self, o):
        print("  I.__imul__", type(o).__name__)
        return "I-imul"
class R(int):
    def __rmul__(self, o):
        print("  R.__rmul__", type(o).__name__)
        return "R-rmul"
    def __radd__(self, o):
        return "R-radd"
class N(int):
    def __imul__(self, o):
        print("  N.__imul__ declines")
        return NotImplemented
    def __mul__(self, o):
        return ("N-mul", int(self) * o)
class D(int):
    def __rmul__(self, o):
        return NotImplemented
class P(int):
    pass
for a in [big, 3, True, 2.5]:
    x = a; x *= R(5); print("*= R", repr(a), x)
    x = a; x += R(5); print("+= R", repr(a), x)
    x = a; x *= D(5); print("*= D", repr(a), x, type(x).__name__)
    x = a; x *= P(5); print("*= P", repr(a), x, type(x).__name__)
    x = I(4); x *= a; print("I *=", repr(a), x)
    x = N(4); x *= a; print("N *=", repr(a), x)
    x = P(4); x *= a; print("P *=", repr(a), x, type(x).__name__)

# 3000! by in-place multiply, as the issue's loop, and its sum by +=
p = 1
for i in range(1, 3001):
    p *= i
s = 0
for i in range(1, 3001):
    s += p // i
print("3000!", p.bit_length(), p % (10**9 + 7), p >> 30300, s % 1000003)
