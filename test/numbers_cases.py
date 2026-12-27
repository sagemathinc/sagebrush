# math.fma, rounded once (the exact ends of its range too), and int.conjugate (test/numbers.test.ts); the .out is
# CPython 3.14.10's.
import math
from math import inf, nan
def P(f):
    try:
        v = f()
    except Exception as e:
        print(type(e).__name__ + ":", e)
    else:
        print(type(v).__name__, v)
T = 5e-324
M = 1.7976931348623157e308
S = 2.2250738585072014e-308
for x, y, z in ((2, 3, 1), (0.1, 10, -1), (1 + 2**-52, 1 + 2**-52, -1), (1 + 2**-52, 1 - 2**-53, -1.0), (T, 0.5, 0), (T, 0.5, T), (T, -0.5, 0), (T, 0.75, 0),
                (S, 0.5, T), (S, 1 - 2**-53, 0), (M, 1, M), (M, 2, -M), (M, 1, 2.0**970), (M, 1, 2.0**969), (M, -1, -(2.0**970)), (1e200, 1e200, -inf), (1e200, 1e200, inf),
                (1e-200, 1e-200, 1), (1e-200, 1e-200, 0), (-1e-200, 1e-200, 0), (1e-200, 1e-200, -T), (3, 5, -15), (-3, 5, 15), (0, 5, -0.0), (-0.0, 5, -0.0), (-0.0, 5, 0.0),
                (inf, 0, 1), (inf, 1, -inf), (inf, 1, nan), (0, inf, nan), (nan, 1, 2), (1, 2, inf), (inf, 2, 3), (2**53 + 1, 1, 1), (True, 2, 3), (10**400, 1, 1), ("1", 2, 3), (1, None, 3), (1, 2, 3j)):
    P(lambda: math.fma(x, y, z))
P(lambda: math.fma(1, 2)); P(lambda: math.fma(1, 2, z=3))
class I(int):
    pass
for n in (0, 5, -7, 2**53, 2**53 + 1, -(2**63), 10**30, True, I(3), I(2**70)):
    P(lambda: n.conjugate())
# rounding: x*y + z against the exact fraction
from fractions import Fraction
import random
random.seed(5)
bad = 0
for i in range(300):
    x = random.getrandbits(53) * 2.0 ** random.randint(-80, 20); y = random.getrandbits(53) * 2.0 ** random.randint(-80, 20)
    z = random.choice([-1, 1]) * x * y * random.choice([1, 0.5, 2**-53, 1 + 2**-52])
    bad += math.fma(x, y, z) != float(Fraction(x) * Fraction(y) + Fraction(z))
print("bad", bad)
# NaNs by their bits: y's first, then x's, then z's, each quiet
import struct
bits = ["7ff8000000000000", "fff8000000000000", "7ff0000000000001", "fff0000000000002", "7ff8000000000abc", "7ff0000000000000", "fff0000000000000", "0000000000000000", "3ff0000000000000", "c000000000000000"]
vals = [struct.unpack(">d", bytes.fromhex(b))[0] for b in bits]
for i, x in enumerate(vals):
    for y in vals:
        row = []
        for z in vals:
            try: row.append(struct.pack(">d", math.fma(x, y, z)).hex())
            except ValueError as e: row.append(str(e))
        print(i, *row)
print(math.copysign(1.0, math.fma(math.nan, 1.0, -math.nan)), math.copysign(1.0, math.fma(-math.nan, 1.0, math.nan)))
