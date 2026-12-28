# ~n is 1/n for Sage's Integer, and Python's -1 - n for an int, as range, len and enumerate give
def show(f):
    try: print(f())
    except Exception as e: print(type(e).__name__)
L = [10, 20, 30, 40]
print([L[~i] for i in range(3)], ~len(L), L[~len([])])
for i in range(2): print(L[i], L[~i], ~i)
for i, x in enumerate(L): print(~i, end=' ')
print()
n = len(L)
bits = int(13)
mask = int(3)
print(~n, bits & ~mask, bits & ~(mask << 1), [~k for k in range(1, 4)])
def last(v, i): return v[~i]
print(last(L, int(0)), last(L, int(1)))
def clear(x, m): return x & ~m
print(clear(int(13), int(4)))
print(~int(7), ~hash(3), ~ord('a'), ~L.index(20), ~~n, ~-n, ~(n^2), ~(n >> 1))
i = int(0)
while i < 3:
    print(L[~i], end=' ')
    i += 1 if False else int(1)
print()
# Integers
print(~2, ~-3, ~(1+1), 2*~2, ~2^2, ~~5, ~(n + 1), ~(1 + len(L)), ~(2*n), ~(2^n), ~(1 << n))
k = 5
print(~k, [~k for k in [1..3]], [~k for k in (1..3)], [~k for k in (1, 2, 4)], [~d for d in divisors(6)], [~p for p in primes(6)])
k += 1
print(~k, ~(k//2))
a, b = 2, 3
print(~a, ~b, ~a + ~b, ~gcd(4, 6), ~factorial(5), ~ZZ(7), ~Integer(8), ~euler_phi(9), ~abs(-4))
for p in prime_range(6): print(~p, end=' ')
print()
def f():
    m = 1
    for j in [1..4]: m = m*j
    return ~m
print(f(), sum(~j for j in [1..4]), ~(1 if a else 2), ~(y := 3), ~y)
show(lambda: ~0)
show(lambda: 13 & ~3)
# a name with values of both kinds, and one that hides a function of Sage
def g(t):
    r = t
    if t > 5: r = len(L)
    return ~r
print(g(int(2)), g(int(7)))
def h():
    gcd = lambda x, y: int(x)
    return ~gcd(2, 3)
print(h())
print(~Mod(2, 7), ~GF(5)(3), ~(1/3), ~matrix([[1, 2], [3, 4]]))
# counting from the end, and arrays
s = 'level'
print(all(s[i] == s[~i] for i in range(len(s)//2)))
l = [1, 2, 3, 4, 5]
for i in range(len(l)//2): l[i], l[~i] = l[~i], l[i]
print(l)
import numpy
print(numpy.arange(5)[~len([1])], int(12) & ~int(4), sum(~i for i in range(1000)))
print(~4, ~ZZ(6), [~i for i in srange(1, 4)])
