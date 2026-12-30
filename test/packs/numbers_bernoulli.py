# One Bernoulli number (engine/algo-numbers-bernoulli).  The checks: the recurrence sum of binomial(m + 1, j) B_j = 0, von Staudt and
# Clausen's denominators, and Kummer's congruence (DLMF 24.5.3, 24.10.1, 24.10.3).
from fractions import Fraction as F
from math import comb
from _packs.numbers_bernoulli import bernoulli

B = [F(1)]
for m in range(1, 121):
    B.append(-sum(comb(m + 1, j) * B[j] for j in range(m)) / (m + 1))
print("0 to 120:", all(bernoulli(n) == (B[n].numerator, B[n].denominator) for n in range(121)))
print([bernoulli(n) for n in (0, 1, 2, 3, 12, 30)])


def prime(p):
    return p > 1 and all(p % d for d in range(2, int(p**0.5) + 1))


def product(v):
    r = 1
    for x in v:
        r *= x
    return r


for n in (1000, 5040, 10000):
    a, d = bernoulli(n)
    kummer = [p for p in range(5, 122) if prime(p) and n % (p - 1) and n % p]
    ok = all((a * pow(d * n, -1, p) - B[n % (p - 1)].numerator * pow(B[n % (p - 1)].denominator * (n % (p - 1)), -1, p)) % p == 0 for p in kummer)
    print(n, a.bit_length(), d == product(p for p in range(2, n + 2) if n % (p - 1) == 0 and prime(p)), len(kummer), ok)
print(bernoulli(10**15 + 1))
for n in (-2, 2.0, 10**15, 10**30, 10**400):
    try:
        print(bernoulli(n))
    except Exception as e:
        print(type(e).__name__) if isinstance(e, MemoryError) else print(type(e).__name__, e)
