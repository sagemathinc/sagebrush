# M1b phase 2's gate (b): loops on Python's ints, for the same program run in
# Python mode and in Sage mode, before and after the native Integer.  Every
# constant inside a loop is bound outside it with int(), so in Sage mode too
# the loops compute only with Python ints (and range()'s), through Sage mode's
# operator functions: they must stay as fast as before.
#
#   sagebrush bench/integer/plain_int.py python
#   sagebrush --sage bench/integer/plain_int.py sage
#
# One line per loop: plain <TAB> mode <TAB> name <TAB> seconds (median of 5) <TAB> result.
import sys, time

MODE = sys.argv[1] if len(sys.argv) > 1 else "?"
I0, I1, I2, I3, I5, I7, I9 = int(0), int(1), int(2), int(3), int(5), int(7), int(9)
N6, N5, H, P, M3 = int(10**6), int(10**5), int(500000), int(1000003), int(1000)
F0, F1, F2 = float(0.0), float(0.999), float(1.5)


def t(f, reps=5):
    ds = []
    for _ in range(reps):
        s = time.perf_counter()
        f()
        ds.append(time.perf_counter() - s)
    ds.sort()
    return ds[reps // 2]


def mul_add_int():  # William's: n = int(5); m = int(7); s = s + n*m, 10^5 times
    n, m, s = I5, I7, I0
    for i in range(N5):
        s = s + n * m
    return s


def int_add():
    s = I0
    for i in range(N6):
        s = s + i
    return s


def int_mul():
    s = I1
    for i in range(N6):
        s = (s * I3 + i) % P
    return s


def int_cmp():
    c = I0
    for i in range(N6):
        if i < H:
            c += I1
        if i == I7:
            c += I1
        if i != I9:
            c += I1
    return c


def int_floordiv_mod():
    c = I0
    for i in range(I1, N6):
        c += i // I7 + i % I7
    return c


def int_pow():
    c = I0
    for i in range(N6):
        c += i ** I2
    return c


M16 = int(0xffff)


def int_bits():  # (no ^: Sage mode's is a power)
    c = I0
    for i in range(N6):
        c += (i << I3) >> I1 & M16 | I1
    return c


def sum_range():
    return sum(range(N6 * int(10)))


def dict_int_keys():
    d = {}
    for i in range(N5 * I2):
        d[i] = i
    s = I0
    for i in range(N5 * I2):
        s += d[i]
    return s


def list_index():
    l = list(range(M3))
    s = I0
    for k in range(M3):
        for i in range(M3):
            s += l[i]
    return s


def bigint_mul():
    p = I1
    for i in range(I1, int(3000)):
        p *= i
    return p % M3


def float_ops():
    x = F0
    for i in range(N6):
        x = x * F1 + F2
    return x > F0


for f in [mul_add_int, int_add, int_mul, int_cmp, int_floordiv_mod, int_pow, int_bits, sum_range, dict_int_keys, list_index, bigint_mul, float_ops]:
    r = f()
    print("plain\t%s\t%s\t%.6f\t%s" % (MODE, f.__name__, t(f), r))
