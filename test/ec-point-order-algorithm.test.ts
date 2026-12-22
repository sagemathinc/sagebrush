import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A point's order(algorithm=...) (and additive_order), as Sage 10.10 answers
// (issue #5344; black-box runs in the review of PR #9908): None and 'pari'
// count the curve, 'generic_small' and 'hybrid' find the order from the point
// alone (so a small order on a curve too large to count is fast).  The
// identity's order, and an order already computed for the point, come back
// whatever the name; otherwise 'generic' and an unknown name raise
// NotImplementedError.  A torsion subgroup's element takes no algorithm.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

const PRELUDE =
  "def t(f):\n" +
  "    try:\n" +
  "        return f()\n" +
  "    except Exception as e:\n" +
  "        return type(e).__name__\n" +
  "E = EllipticCurve(GF(101), [2, 3])\n";

test("a fresh point's order() for each algorithm name", () => {
  const r = run(PRELUDE +
    "Z = EllipticCurve(Zmod(7), [1, 1])\n" +
    "A = EllipticCurve('11a1'); B = EllipticCurve('37a1')\n" +
    "for a in [None, 'pari', 'generic_small', 'hybrid']:\n" +
    "    print(E(1, 39).order(algorithm=a), E(1, 39).additive_order(algorithm=a), E(0).order(algorithm=a),\n" +
    "          [Z(Q).order(algorithm=a) for Q in Z.points()],\n" +
    "          A(5, 5).order(algorithm=a), B(0, 0).additive_order(algorithm=a))\n" +
    "print(E(1, 39).order('hybrid'))\n" +
    "for a in ['generic', 'bsgs', 'PARI', '', 5]:\n" +
    "    print(t(lambda: E(1, 39).order(algorithm=a)), t(lambda: E(1, 39).additive_order(algorithm=a)),\n" +
    "          t(lambda: A(5, 5).order(algorithm=a)))\n");
  assert.equal(r.status, 0, r.stderr);
  const row = "96 96 1 [1, 5, 5, 5, 5] 5 +Infinity";
  const nie = "NotImplementedError NotImplementedError NotImplementedError";
  assert.equal(r.stdout.trim(), [row, row, row, row, "96", "NotImplementedError NotImplementedError 5", nie, nie, nie, nie].join("\n"));
});

test("the identity's order and a computed order answer any algorithm name", () => {
  const r = run(PRELUDE +
    "print(E(0).order(algorithm='bsgs'), E(0).additive_order(algorithm='generic'))\n" +
    "P = E(1, 39); P.order()\n" +
    "print(P.additive_order(algorithm='bsgs'), P.order(algorithm='generic'))\n" +
    "Q = E(1, 39); Q.order(algorithm='generic_small')\n" +
    "print(Q.order(algorithm='generic'), t(lambda: E(1, 39).order(algorithm='generic')))\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "1 1\n96 96\n96 NotImplementedError");
});

test("a torsion subgroup's element takes no algorithm", () => {
  const r = run(PRELUDE +
    "T = EllipticCurve('11a1').torsion_subgroup().gens()[0]\n" +
    "print(T.order(), T.additive_order(), t(lambda: T.order(algorithm='pari')), t(lambda: T.additive_order(algorithm='pari')))\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "5 5 TypeError TypeError");
});

test("hybrid answers a large order fast: a smooth one, or from the curve's count", () => {
  // (Sage 10.10: 288230376151711744 = 2^58 in 0.11 s; a sqrt(order) search
  // alone needs a table of 2^29 points.  42994062 isn't smooth: the count.)
  const r = run(PRELUDE +
    "F = EllipticCurve(GF(2**61 - 1), [1, 0])\n" +
    "print(F(2, 156831321985921556).order(algorithm='hybrid'), F(2, 156831321985921556).order(algorithm='generic_small'))\n" +
    "G = EllipticCurve(GF(42997061), [32122457, 12623843])\n" +
    "print(G(22035006, 41971927).order(algorithm='hybrid'))\n");
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), "288230376151711744 288230376151711744\n42994062");
});

test("generic_small and hybrid don't count the curve, and agree with its count", () => {
  const r = run(PRELUDE +
    "F = EllipticCurve(GF(2**127 - 1), [1, -2])\n" +
    "print(F(1, 0).order(algorithm='generic_small'), F(1, 0).order(algorithm='hybrid'), t(lambda: F(1, 0).order()))\n" +
    "p = next_prime(2^256); q = next_prime(p)\n" +
    "G = EllipticCurve(GF(660*p*q - 1), [1, 0]); P = G.lift_x(11) * p * q\n" +
    "print(P.order(algorithm='generic_small'), P.order())\n" +
    "bad = []\n" +
    "for p in [5, 7, 11, 101, 1009]:\n" +
    "    for c in [[1, 1], [2, 3], [0, 7], [3, 0]]:\n" +
    "        try:\n" +
    "            C = EllipticCurve(GF(p), c)\n" +
    "        except ArithmeticError:\n" +
    "            continue\n" +
    "        for Q in C.points()[:40]:\n" +
    "            if Q == 0:\n" +
    "                continue\n" +
    "            f = lambda a: C(*Q.xy()).order(algorithm=a)  # (a fresh point each time: no cached order)\n" +
    "            o = f(None)\n" +
    "            if not (f('generic_small') == f('hybrid') == o and o * Q == 0):\n" +
    "                bad.append((p, c, Q))\n" +
    "print(bad)\n");
  assert.equal(r.status, 0, r.stderr);
  // (order() over GF(2^127 - 1) counts the curve: its baby-step table, about 2^32.5 points, is refused against
  // the memory figure on any host, #5441)
  assert.equal(r.stdout.trim(), "2 2 SagebrushMemoryError\n330 330\n[]");
});
