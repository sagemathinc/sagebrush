#!/usr/bin/env python3
"""Tests of check.py's exact checks, with no system's results and no sympy.

    python3 bench/competition/test_check.py
"""
import os
import random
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


P = 2147483629


def strs(xs):
    return [str(v) for v in xs]


def vanishing(xs, p):
    """The monic polynomial (ascending coefficients) with roots xs modulo p."""
    e = [1]
    for x in xs:
        e = check.pmul(e, [-x % p, 1], p)
    return e


def add(c, e, p):
    out = list(c) + [0] * max(0, len(e) - len(c))
    for i, v in enumerate(e):
        out[i] = (out[i] + v) % p
    return out


class FpMul(unittest.TestCase):
    a, b = [3, 1, 4, 1, 5, 9], [2, 7, 1, 8, 2, 8]
    inp = {"p": str(P), "a": strs(a), "b": strs(b)}

    def setUp(self):
        self.c = check.pmul(self.a, self.b, P)

    def test_right_product_passes(self):
        self.assertIsNone(check.check_fpmul(self.inp, strs(self.c), None))
        self.assertIsNone(check.check_fpmul(self.inp, strs(self.c), strs(self.c)))
        # other representatives modulo p are the same answer
        self.assertIsNone(check.check_fpmul(self.inp, strs([v + P for v in self.c]), None))
        self.assertIsNone(check.check_fpmul(self.inp, strs([v - P for v in self.c]), None))

    def test_issue_4555_error_at_the_old_fixed_points(self):
        # e vanishes at the four points random.Random(1) gave: the old check accepted c + e
        e = [450838193, 189091265, 80779465, 1388848673, 1]
        r = random.Random(1)
        self.assertEqual([check.peval(e, r.randrange(P), P) for _ in range(4)], [0, 0, 0, 0])
        bad = add(self.c, e, P)
        self.assertEqual(check.check_fpmul(self.inp, strs(bad), None), "differs from a*b at a random point")
        self.assertEqual(check.check_fpmul(self.inp, strs(bad), strs(self.c)), "differs from a*b at a random point")

    def test_error_at_the_points_drawn_for_the_right_answer(self):
        # the points depend on the answer, so an error built for the right answer's points moves them
        r = check.answer_rng("fpmul", P, self.a, self.b, self.c)
        e = vanishing([r.randrange(P) for _ in range(4)], P)
        bad = add(self.c, e, P)
        self.assertEqual(len(check.strip(bad)), len(self.c))
        self.assertEqual(check.check_fpmul(self.inp, strs(bad), None), "differs from a*b at a random point")

    def test_every_single_coefficient_error(self):
        for i in range(len(self.c)):
            for d in (1, P - 1, 12345):
                bad = list(self.c)
                bad[i] = (bad[i] + d) % P
                if i == len(bad) - 1 and bad[i] == 0:
                    continue
                self.assertIsNotNone(check.check_fpmul(self.inp, strs(bad), None), (i, d))

    def test_reproducible(self):
        bad = add(self.c, [1, 2, 3], P)
        self.assertEqual(check.check_fpmul(self.inp, strs(bad), None), check.check_fpmul(self.inp, strs(bad), None))
        self.assertEqual(check.answer_rng("x", [1, 2]).random(), check.answer_rng("x", [1, 2]).random())
        self.assertNotEqual(check.answer_rng("x", [1, 2]).random(), check.answer_rng("x", [1, 3]).random())


def mterms(p):
    return [[list(e), str(c)] for e, c in sorted(p.items(), reverse=True)]


class MGcd(unittest.TestCase):
    names = ["x", "y", "z", "w"]
    G = {(1, 0, 0, 0): 1, (0, 1, 1, 0): 3, (0, 0, 0, 1): -2, (0, 0, 0, 0): 5}
    A = {(2, 0, 0, 0): 1, (0, 0, 1, 1): 1, (0, 0, 0, 0): -7}
    B = {(0, 2, 0, 0): 1, (1, 0, 0, 1): -4, (0, 0, 0, 0): 3}
    inp = {"f": {"vars": names, "terms": mterms(check.mmul(A, G))},
           "g": {"vars": names, "terms": mterms(check.mmul(B, G))}}

    def test_right_gcd_passes(self):
        self.assertIsNone(check.check_mgcd(self.inp, mterms(self.G), None))
        self.assertIsNone(check.check_mgcd(self.inp, mterms({e: -c for e, c in self.G.items()}), mterms(self.G)))

    def test_non_divisor_equal_to_g_at_the_old_fixed_points(self):
        # g + prod (x - x_i) over the x coordinates of the five points random.Random(2) gave equals g there,
        # so the old check accepted it; it divides neither input
        r = random.Random(2)
        pts = [[r.randint(-50, 50) for _ in self.names] for _ in range(5)]
        h = {(0, 0, 0, 0): 1}
        for pt in pts:
            h = check.mmul(h, {(1, 0, 0, 0): 1, (0, 0, 0, 0): -pt[0]})
        bad = dict(self.G)
        for e, c in h.items():
            bad[e] = bad.get(e, 0) + c
        bad = {e: c for e, c in bad.items() if c}
        ev = lambda p, pt: sum(c * check.prodpow(pt, e) for e, c in p.items())
        self.assertEqual([ev(bad, pt) for pt in pts], [ev(self.G, pt) for pt in pts])
        self.assertEqual(check.check_mgcd(self.inp, mterms(bad), None), "does not divide the inputs at a random point")


if __name__ == "__main__":
    unittest.main()
