import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// The Weil and Tate pairings of points of an elliptic curve over GF(p)
// (#5342): Miller's algorithm (lib/_sage_ec_ff.py).  The issue's example is
// Sage 10.10's value; the rest are the pairings' defining properties, on
// curves whose whole n-torsion is rational (so the Weil pairing is onto the
// n-th roots of unity): bilinear, alternating, non-degenerate.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("weil_pairing and tate_pairing: the issue's example (#5342)", () => {
  const r = run(
    "E = EllipticCurve(GF(5), [-1, 0]); P = E(0, 0); Q = E(1, 0)\n" +
    "print((P.weil_pairing(Q, 2), P.tate_pairing(Q, 2, 1)))\n" +
    "w = P.weil_pairing(Q, Integer(2)); print(w.parent(), Q.weil_pairing(P, 2), P.weil_pairing(Q, 2, algorithm='pari'))\n" +
    "print(P.weil_pairing(P, 2), P.weil_pairing(E(0), 2), E(0).tate_pairing(Q, 2, 1), P.tate_pairing(E(0), 2, 1))\n" +
    "print(P.tate_pairing(E(2, 1), 2, 1), P.tate_pairing(P, 2, 1), P.tate_pairing(E(4, 0), 2, 1))\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "(4, 1)\nFinite Field of size 5 4 4\n1 1 1 1\n4 1 1");
});

test("weil_pairing: bilinear, alternating, onto the n-th roots of unity (#5342)", () => {
  const r = run(
    "def check(E, n):\n" +
    "    T = [P for P in E.points() if n * P == E(0)]\n" +
    "    assert len(T) == n * n, len(T)\n" +
    "    F = E.base_ring(); seen = set()\n" +
    "    for P in T:\n" +
    "        assert P.weil_pairing(P, n) == 1\n" +
    "        for Q in T:\n" +
    "            w = P.weil_pairing(Q, n)\n" +
    "            assert w.parent() == F and w ** n == 1 and w * Q.weil_pairing(P, n) == 1\n" +
    "            assert (2 * P).weil_pairing(Q, n) == w ** 2 and (-P).weil_pairing(Q, n) * w == 1\n" +
    "            for R in T[:4]:\n" +
    "                assert (P + R).weil_pairing(Q, n) == w * R.weil_pairing(Q, n)\n" +
    "            seen.add(w)\n" +
    "    return len(seen)\n" +
    "print(check(EllipticCurve(GF(7), [0, 2]), 3))\n" +
    "print(check(EllipticCurve(GF(13), [0, 5]), 4))\n" +
    "print(check(EllipticCurve(GF(13), [1, 0, 1, 3, 8]), 3))\n" +
    "print(check(EllipticCurve(Zmod(7), [0, 2]), 3))\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "3\n4\n3\n3");
});

test("tate_pairing: bilinear in each argument, the same through a multiple of P (#5342)", () => {
  const r = run(
    "E = EllipticCurve(GF(13), [1, 0, 1, 3, 8]); n = 3\n" +
    "T = [P for P in E.points() if n * P == E(0)]\n" +
    "for P in T:\n" +
    "    for Q in E.points():\n" +
    "        t = P.tate_pairing(Q, n, 1)\n" +
    "        assert t ** n == 1 and (2 * P).tate_pairing(Q, n, 1) == t ** 2\n" +
    "        assert P.tate_pairing(2 * Q, n, 1) == t ** 2 and P.tate_pairing(Q + n * E.random_point(), n, 1) == t\n" +
    "print(len({P.tate_pairing(Q, n, 1) for P in T for Q in E.points()}), P.tate_pairing(Q, n, 2) ** n, P.tate_pairing(Q, n, 1, q=13) == P.tate_pairing(Q, n, 1))\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "3 1 True");
});

test("tate_pairing: Sage's GF(103) example, and 1 when p - 1 divides (q^k - 1)/n (#5342)", () => {
  // (Sage's documentation: P = (33, 91) of order 19, embedding degree 6.  On
  // y^2 = x^3 + x + 1 over GF(3) the points are the multiples of (0, 1):
  // no shift point is needed when the exponent kills GF(3)^*.)
  const r = run(
    "E = EllipticCurve(GF(103), [1, 18]); P = E(33, 91); n = P.order(); k = GF(n)(103).multiplicative_order()\n" +
    "print(n, k, P.tate_pairing(P, n, k), E(87, 51).tate_pairing(P, n, k))\n" +
    "E = EllipticCurve(GF(3), [1, 1]); P = E(0, 1)\n" +
    "print(P.order(), {P.tate_pairing(Q, 4, 2) for Q in E.points()})\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "19 6 1 1\n4 {1}");
});

test("weil_pairing: a negative n pairs as -n, inverted with algorithm='sage', as in Sage 10.10 (#5342)", () => {
  // (Sage 10.10, per the PR's review: 4 by default and with 'pari', 2 with 'sage')
  const r = run(
    "E = EllipticCurve(GF(7), [0, 2]); P = E(0, 3); Q = E(3, 1)\n" +
    "print(P.weil_pairing(Q, Integer(-3)), P.weil_pairing(Q, -3, algorithm='pari'), P.weil_pairing(Q, -3, algorithm='sage'))\n" +
    "T = [X for X in E.points() if 3 * X == E(0)]\n" +
    "print(all(A.weil_pairing(B, -3) == A.weil_pairing(B, 3) == A.weil_pairing(B, -3, algorithm='sage') ** -1 for A in T for B in T))\n" +
    "try:\n" +
    "    P.weil_pairing(Q, -2)\n" +
    "except ValueError as e:\n" +
    "    print(e)\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "4 4 2\nTrue\npoints must both be n-torsion");
});

test("weil_pairing and tate_pairing: the errors (#5342)", () => {
  const r = run(
    "E = EllipticCurve(GF(5), [-1, 0]); P = E(0, 0); Q = E(1, 0); E2 = EllipticCurve(GF(5), [1, 0])\n" +
    "for f in [lambda: P.weil_pairing(E(2, 1), 2), lambda: E(2, 1).weil_pairing(P, 2), lambda: P.weil_pairing(E2(0, 0), 2),\n" +
    "          lambda: P.weil_pairing(Q, 0), lambda: P.weil_pairing(Q, 2, algorithm='_invalid_'), lambda: E(2, 1).tate_pairing(Q, 2, 1),\n" +
    "          lambda: P.tate_pairing(Q, 2, 0), lambda: P.tate_pairing(Q, 3, 1), lambda: P.weil_pairing(Q, 1/2)]:\n" +
    "    try:\n" +
    "        print(f())\n" +
    "    except ValueError as e:\n" +
    "        print(e)\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), [
    "points must both be n-torsion", "points must both be n-torsion", "points must both be on the same curve",
    "n must be a positive integer", "unknown algorithm", "The point P must be n-torsion",
    "k must be a positive integer", "The point P must be n-torsion", "n must be a positive integer",
  ].join("\n"));
});
