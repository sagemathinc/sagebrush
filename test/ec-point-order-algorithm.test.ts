import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// A point's order(algorithm=...) (and additive_order) takes Sage 10.10's
// documented names, 'pari', 'generic', 'generic_small' and 'hybrid', or None:
// each gives the same order.  Another name is a ValueError.  Over GF(p),
// Zmod(p) and QQ, torsion elements included (issue #5344).

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) => spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("a point's order() accepts Sage's algorithm names and refuses others", () => {
  const r = run(
    "E = EllipticCurve(GF(101), [2, 3]); P = E(1, 39)\n" +
    "Z = EllipticCurve(Zmod(7), [1, 1])\n" +
    "A = EllipticCurve('11a1'); B = EllipticCurve('37a1')\n" +
    "T = A.torsion_subgroup().gens()[0]\n" +
    "for a in [None, 'pari', 'generic', 'generic_small', 'hybrid']:\n" +
    "    print(P.order(algorithm=a), P.additive_order(algorithm=a), E(0).order(algorithm=a),\n" +
    "          [Q.order(algorithm=a) for Q in Z.points()],\n" +
    "          A(5, 5).order(algorithm=a), B(0, 0).additive_order(algorithm=a), A(0).order(algorithm=a),\n" +
    "          T.order(algorithm=a))\n" +
    "print(P.order('hybrid'))\n" +
    "for f in [lambda a: P.order(algorithm=a), lambda a: E(0).additive_order(algorithm=a),\n" +
    "          lambda a: A(5, 5).order(algorithm=a), lambda a: B(0, 0).additive_order(algorithm=a)]:\n" +
    "    for a in ['bsgs', 'PARI', '', 5]:\n" +
    "        try:\n" +
    "            f(a)\n" +
    "            print('accepted', a)\n" +
    "        except ValueError as e:\n" +
    "            print(e)\n");
  assert.equal(r.status, 0, r.stderr);
  const row = "96 96 1 [1, 5, 5, 5, 5] 5 +Infinity 1 5";
  const bad = "unknown algorithm 'bsgs'\nunknown algorithm 'PARI'\nunknown algorithm ''\nunknown algorithm 5";
  assert.equal(r.stdout.trim(), [row, row, row, row, row, "96", bad, bad, bad, bad].join("\n"));
});
