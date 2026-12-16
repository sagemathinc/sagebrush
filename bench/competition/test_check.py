#!/usr/bin/env python3
"""Tests of check.py's exact checks, with no system's results and no sympy.

    python3 bench/competition/test_check.py
"""
import os
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import check  # noqa: E402


def primes_below(start):
    # A few fixed primes in place of sympy.prevprime, which isn't always installed.
    yield from (1000003, 999983, 999979, 999961)


def zgcd(f, g, out, ref=None):
    s = lambda cs: [str(c) for c in cs]
    return check.check_zgcd({"f": s(f), "g": s(g)}, s(out), None if ref is None else s(ref))


class ZGcd(unittest.TestCase):
    def setUp(self):
        self.saved = check.primes_below
        check.primes_below = primes_below

    def tearDown(self):
        check.primes_below = self.saved

    def test_shared_content(self):
        # gcd(2x+2, 4x+2) = 2 (#4653): the 1 that leaves out the content is wrong,
        # and the right answer is not refused for not being primitive.
        f, g = [2, 2], [2, 4]
        self.assertIsNotNone(zgcd(f, g, [1]))
        self.assertIsNotNone(zgcd(f, g, [1], [2]))
        self.assertIsNone(zgcd(f, g, [2]))
        self.assertIsNone(zgcd(f, g, [-2]))
        self.assertIsNone(zgcd(f, g, [2], [2]))
        self.assertIsNotNone(zgcd(f, g, [4]))

    def test_shared_content_and_factor(self):
        # 6(x+1)(x+2) and 4(x+1)(x-3): the gcd is 2(x+1).
        f = check.pmul([6], check.pmul([1, 1], [2, 1]))
        g = check.pmul([4], check.pmul([1, 1], [-3, 1]))
        self.assertIsNone(zgcd(f, g, [2, 2]))
        self.assertIsNone(zgcd(f, g, [-2, -2], [2, 2]))
        self.assertIsNotNone(zgcd(f, g, [1, 1]))
        self.assertIsNotNone(zgcd(f, g, [2]))
        self.assertIsNotNone(zgcd(f, g, [4, 4]))

    def test_coprime_contents(self):
        # 2(x+1) and 3(x+1): the contents are coprime, so the gcd is x+1.
        f, g = [2, 2], [3, 3]
        self.assertIsNone(zgcd(f, g, [1, 1]))
        self.assertIsNone(zgcd(f, g, [1, 1], [1, 1]))
        self.assertIsNotNone(zgcd(f, g, [1]))
        self.assertIsNotNone(zgcd(f, g, [2, 2]))

    def test_primitive_inputs(self):
        f = check.pmul([1, 1], [5, 0, 3])
        g = check.pmul([1, 1], [-7, 2])
        self.assertIsNone(zgcd(f, g, [1, 1]))
        self.assertIsNotNone(zgcd(f, g, [1]))
        self.assertIsNotNone(zgcd(f, g, [2, 2]))
        self.assertIsNotNone(zgcd(f, g, [3, 4]))

    def test_zero_inputs(self):
        # gcd(0, g) = g up to sign, content included; gcd(0, 0) = 0.
        self.assertIsNone(zgcd([0], [2, 4], [2, 4]))
        self.assertIsNone(zgcd([2, 4], [0], [-2, -4]))
        self.assertIsNotNone(zgcd([0], [2, 4], [1, 2]))
        self.assertIsNotNone(zgcd([0], [2, 4], [2]))
        self.assertIsNone(zgcd([0], [0], [0]))
        self.assertIsNone(zgcd([0], [0], []))
        self.assertIsNotNone(zgcd([0], [0], [1]))
        self.assertIsNotNone(zgcd([0], [6], [3]))
        self.assertIsNone(zgcd([0], [-6], [6]))


if __name__ == "__main__":
    unittest.main()
