# Loops over integers as a Sage user writes them, unmarked and marked with @njit: the same answers, and the two times.
# node dist/src/cli.js --sage bench/njit/sage_integers.py [--check]     (the table is in README.md)
import sys, time
import _njit


def sum_of_gcds(n):
    s = 0
    for i in [1..n]:
        s += gcd(i, n)
    return s


def collatz(m):  # the longest path of 1, ..., m, with Sage's exact /
    best = 0
    for k in [1..m]:
        n = k
        c = 0
        while n != 1:
            n = n/2 if n % 2 == 0 else 3*n + 1
            c += 1
        best = max(best, c)
    return best


def collatz_floor(m):  # the same with //
    best = 0
    for k in [1..m]:
        n = k
        c = 0
        while n != 1:
            n = n//2 if n % 2 == 0 else 3*n + 1
            c += 1
        best = max(best, c)
    return best


def euclid(n):  # a gcd written out
    t = 0
    for a in [1..n]:
        x = 1000003
        y = a
        while y:
            x, y = y, x % y
        t += x
    return t


def triples(n):  # primitive Pythagorean triples
    r = 0
    for a in [1..n]:
        for b in [a..n]:
            c = isqrt(a^2 + b^2)
            if c^2 == a^2 + b^2 and gcd(a, b) == 1:
                r += 1
    return r


def twin_primes(n):
    r = 0
    for p in [3, 5..n]:
        if is_prime(p) and is_prime(p + 2):
            r += 1
    return r


def binomial_row(n):  # one row of Pascal's triangle, each quotient whole
    s = 0
    b = 1
    for k in [1..n]:
        b = b*(n - k + 1)/k
        s += b % 1000
    return s


def collatz_wide(n):  # from an integer past 2^53 on
    c = 0
    while n != 1:
        n = n//2 if n % 2 == 0 else 3*n + 1
        c += 1
    return c


def power_sum(n):  # past 2^53 after 33 rounds
    a = 1
    for k in [1..n]:
        a = a*3 + k
    return a % 10^9


CASES = [(sum_of_gcds, 20000), (collatz, 300), (collatz_floor, 3000), (euclid, 20000), (triples, 200), (twin_primes, 10000), (binomial_row, 50),
         (collatz_wide, 2^400 - 1), (power_sum, 2000)]


def best(f, x):
    n = 1
    while True:  # calls enough for 5 ms, the best of 5 rounds
        t = time.perf_counter()
        for _ in range(n):
            r = f(x)
        t = time.perf_counter() - t
        if t > float(0.005):
            break
        n *= 2
    for _ in range(4):
        u = time.perf_counter()
        for _ in range(n):
            f(x)
        t = min(t, time.perf_counter() - u)
    return r, t / n * float(1000)


check = "--check" in sys.argv
if not check:
    print("| function | argument | unmarked, ms | marked, ms | times faster |\n| --- | --- | ---: | ---: | ---: |")
for f, x in CASES:
    g = _njit.dispatcher(f)
    a, plain = best(f, x)
    b, marked = best(g, x)
    compiled, _, undone = _njit.stats(g)  # (past 2^53 most calls are left to the interpreter)
    same = a == b and type(a) is type(b) and compiled > 0 and undone == 0
    if check:
        for _ in range(4):  # (a busy machine can slow one of the two: again)
            if marked < plain * float(1.25):
                break
            plain, marked = best(f, x)[1], best(g, x)[1]
        print(f.__name__, "same" if same else "different", "fine" if marked < plain * float(1.25) else "slower")
    else:
        print("| `%s` | %s | %.3f | %.3f | %.1f |%s" % (f.__name__, x if x < 10^9 else "$2^{400}-1$", plain, marked, plain / marked, "" if same else " DIFFERENT"))
