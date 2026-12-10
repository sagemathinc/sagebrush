#!/usr/bin/env python3
"""Tests of check.py's exact checks: python3 bench/competition/test_check.py

check.py draws its primes from sympy.prevprime. Without sympy, a deterministic
Miller-Rabin stand-in (exact below 3.3e24 with the first 13 primes as bases)
yields the same primes below 2^61.
"""
import os
import random
import sys
import unittest
from fractions import Fraction

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check  # noqa: E402

try:
    import sympy  # noqa: F401
except ImportError:
    BASES = (2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41)

    def is_prime(n):
        if n < 2:
            return False
        for q in BASES:
            if n % q == 0:
                return n == q
        d, s = n - 1, 0
        while d % 2 == 0:
            d, s = d // 2, s + 1
        for a in BASES:
            x = pow(a, d, n)
            if x in (1, n - 1):
                continue
            for _ in range(s - 1):
                x = x * x % n
                if x == n - 1:
                    break
            else:
                return False
        return True

    def primes_below(start):
        p = start
        while True:
            p -= 1
            while not is_prime(p):
                p -= 1
            yield p

    check.primes_below = primes_below


def s(c):
    return [str(v) for v in c]


def zgcd(f, g, out, ref=None):
    return check.check_zgcd({"f": s(f), "g": s(g)}, s(out), ref)


LEFT = "a common divisor is left in the cofactors"


def coprime_by_euclid(a, b):
    """Whether a and b are coprime over Q, by Euclid's algorithm with fractions."""
    a, b = check.strip([Fraction(v) for v in a]), check.strip([Fraction(v) for v in b])
    while b:
        while len(a) >= len(b):
            k, q = len(a) - len(b), a[-1] / b[-1]
            for i, c in enumerate(b):
                a[k + i] -= q * c
            a = check.strip(a)
        a, b = b, a
    return len(a) == 1


class ZgcdTest(unittest.TestCase):
    def test_first_primes(self):
        gen = check.primes_below(2 ** 61)
        self.assertEqual([next(gen) for _ in range(3)],
                         [2305843009213693951, 2305843009213693921, 2305843009213693907])

    def test_resultant_divisible_by_the_first_primes(self):
        # (#4642: Res(x, x + P) = P is divisible by the first three primes below
        # 2^61, so x and x + P share a root modulo each of them, but they are
        # coprime over Q)
        P = 2305843009213693951 * 2305843009213693921 * 2305843009213693907
        self.assertIsNone(zgcd([0, 1], [P, 1], [1]))
        # with a common factor x - 1 multiplied in
        self.assertIsNone(zgcd([0, -1, 1], check.pmul([P, 1], [-1, 1]), [-1, 1]))
        # and with more than three primes dividing the resultant
        Q = P * 2305843009213693883 * 2305843009213693787
        self.assertIsNone(zgcd([0, 1], [Q, 1], [1]))
        self.assertIsNone(zgcd([Q, 1], [0, 1], [1]))

    def test_coprime(self):
        self.assertIsNone(zgcd([0, 1], [7, 1], [1]))
        self.assertIsNone(zgcd([2, 3, 1], [3, 4, 1], [1, 1]))

    def test_common_factor_left(self):
        # (x+1)(x+2) and (x+1)(x+3): 1 is not their gcd, x + 1 is
        self.assertEqual(zgcd([2, 3, 1], [3, 4, 1], [1]), LEFT)
        # a common factor of degree 2, and a cofactor's leading coefficient
        # divisible by the first prime
        p1 = 2305843009213693951
        h = [1, 0, 1]
        self.assertEqual(zgcd(check.pmul(h, [1, p1]), check.pmul(h, [5, 3, 7]), [1]), LEFT)
        self.assertIsNone(zgcd(check.pmul(h, [1, p1]), check.pmul(h, [5, 3, 7]), h))

    def test_unlucky_prime(self):
        # x(x - 1) and (x - 1)(x + p1) have gcd x - 1, but x(x - 1) modulo the
        # first prime p1
        p1 = 2305843009213693951
        f, g = [0, -1, 1], check.pmul([-1, 1], [p1, 1])
        self.assertEqual(zgcd(f, g, [1]), LEFT)
        self.assertIsNone(zgcd(f, g, [-1, 1]))
        self.assertFalse(check.coprime_over_q(f, g))

    def test_against_euclid(self):
        r = random.Random(4642)
        P = 2305843009213693951 * 2305843009213693921
        for _ in range(400):
            def poly(deg):
                return [r.choice([r.randint(-3, 3), r.randint(-P, P)]) for _ in range(deg + 1)]
            h = poly(r.randint(0, 2))
            a, b = check.pmul(poly(r.randint(0, 3)), h), check.pmul(poly(r.randint(0, 3)), h)
            if r.random() < 0.3:
                b = [r.randint(-3, 3)] + b[1:]
            a, b = check.strip(a), check.strip(b)
            if not a and not b:
                continue
            self.assertEqual(check.coprime_over_q(a, b), coprime_by_euclid(a, b), (a, b))

    def test_leading_coefficients_divisible_by_the_first_primes(self):
        P = 2305843009213693951 * 2305843009213693921 * 2305843009213693907
        self.assertIsNone(zgcd([1, P], [0, 1], [1]))
        self.assertIsNone(zgcd([1, P], [0, P], [1]))
        self.assertEqual(zgcd([1, P], [1, P, 0, P, P * P], [1]), LEFT)

    def test_constant_and_zero_cofactors(self):
        f = [2, 3, 1]
        self.assertIsNone(zgcd(f, f, f))
        self.assertIsNone(zgcd(f, [-v for v in f], f))
        # gcd(0, 2x + 4) = x + 2
        self.assertIsNone(zgcd([0], [4, 2], [2, 1]))
        self.assertIsNone(zgcd([4, 2], [0], [2, 1]))
        self.assertEqual(zgcd([0], [4, 2], [1]), LEFT)
        self.assertEqual(zgcd([0], f, [1]), LEFT)

    def test_not_a_divisor_or_not_primitive(self):
        self.assertEqual(zgcd([2, 3, 1], [3, 4, 1], [2, 1]), "does not divide both inputs")
        self.assertEqual(zgcd([2, 2], [4, 2], [2]), "not primitive")


if __name__ == "__main__":
    unittest.main()
