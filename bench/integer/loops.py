# M1b phase 2's loop budget (design/integer.md section 6, gate (a)): the loops of
# design/integer-rows/bench_loops.py, written as a Sage user writes them, run in
# Sage mode.  Under a build with the native Integer every literal here is an
# Integer, and Z(i) is one: the column "Integer".  Under a build without it (or
# with Z = int, the column "int") they are Python's ints, today's speed.
#
#   sagebrush --sage bench/integer/loops.py Integer|int
#
# One line per loop: loops <TAB> column <TAB> name <TAB> seconds (the median of
# five runs) <TAB> the result's last digits and type.
import sys, time

col = sys.argv[1] if len(sys.argv) > 1 else "Integer"
Z = int if col == "int" else type(1)


def t(f, reps=5):
    ds = []
    for _ in range(reps):
        s = time.perf_counter()
        f()
        ds.append(time.perf_counter() - s)
    ds.sort()
    return ds[reps // 2]


def sq():  # sum of squares
    s = Z(0)
    for i in range(10**5):
        s += Z(i) ** 2
    return s


def fib():  # big Fibonacci
    a, b = Z(0), Z(1)
    for _ in range(20000):
        a, b = b, a + b
    return a


ONE = int(1)


def collatz():  # small-int branching loop (the counter a Python int, as bench_loops.py)
    n, c = Z(27), int(0)
    for _ in range(2000):
        n = Z(27)
        while n != 1:
            n = n // 2 if n % 2 == 0 else 3 * n + 1
            c += ONE
    return c


def collatz_all():  # the same, the counter too as Sage mode writes it (c = 0, c += 1)
    n, c = Z(27), Z(0)
    for _ in range(2000):
        n = Z(27)
        while n != 1:
            n = n // 2 if n % 2 == 0 else 3 * n + 1
            c += 1
    return c


def fact():
    p = Z(1)
    for i in range(1, 3000):
        p *= Z(i)
    return p


def sq_range():  # sum of squares of range()'s Python ints, the literals Integers: int ** Integer, Integer += int
    s = Z(0)
    for i in range(10**5):
        s += i ** 2
    return s


def poly_eval():  # Horner's rule on small values, all Integers
    s = Z(0)
    for x in range(-500, 500):
        x = Z(x)
        s += ((3 * x + 2) * x - 7) * x + 1
    return s


def gcd_loop():  # Euclid on small values, a comparison and a modulus per step
    g = Z(0)
    for i in range(1, 20000):
        a, b = Z(i), Z(7919)
        while b:
            a, b = b, a % b
        g += a
    return g


for name, f in [("sum of squares, 10^5", sq), ("Fibonacci to F(20000)", fib), ("Collatz 27, 2000 runs", collatz),
                ("Collatz, counter too", collatz_all), ("3000! by a loop", fact), ("gcd by Euclid, 2*10^4", gcd_loop),
                ("sum of squares of range()", sq_range), ("Horner, 1000 points", poly_eval)]:
    r = f()
    print("loops\t%s\t%s\t%.6f\t%s %s" % (col, name, t(f), str(r)[-12:], type(r).__name__))
