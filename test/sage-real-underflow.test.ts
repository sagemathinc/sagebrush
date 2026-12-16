import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

// Underflow below RealField's smallest positive number u = 2^(-2^62) (as
// bench/mpfloat/corpus.py's near-emin cases): a result between 0 and u
// rounds to 0 or +-u by the field's mode. To nearest it is 0 up to and at
// the tie u/2 (signed as the exact result), and u above it: u * 3/4 and
// u / (3/2) give u, so returning zero on every underflow fails here, as
// does rounding a product to the precision before deciding the underflow.

const CLI = __dirname + "/../src/cli.js";
const run = (src: string) =>
  spawnSync(process.execPath, [CLI, "--sage", "-c", src], { encoding: "utf8", timeout: 120000 });

test("results below the smallest positive number round by the mode, to nearest past the tie up to it", () => {
  const r = run([
    "def name(v, u):",
    "    if v == 0:",
    "        return '-0' if str(v).startswith('-') else '+0'",
    "    return {u: 'u', -u: '-u'}.get(v, repr(v))",
    "for m in ['RNDN', 'RNDZ', 'RNDU', 'RNDD', 'RNDA']:",
    "    for p in [53, 64, 256]:",
    "        R = RealField(p, rnd=m)",
    "        u = R(2) ** Integer(-2 ** 62)",
    "        assert u > 0 and u.nextbelow() == 0",
    "        q = lambda s: R(QQ(s))",
    "        h = q('1/2').nextbelow()",
    "        vs = [u * q('1/4'), u * q('1/2'), u / R(2), u * q('3/4'), u / q('3/2'), u * q('-1/2'), u * q('-3/4'), u / q('-3/2'),",
    "              u.nextabove() * h, u.nextabove() * -h, u.nextabove() - u, (2 * u).nextbelow() - u, u - (2 * u).nextbelow()]",
    "        print(m, p, ' '.join(name(v, u) for v in vs))",
  ].join("\n"));
  assert.equal(r.status, 0, r.stderr.slice(-400));
  const want: Record<string, string> = {
    // u/4, u/2 (twice: the tie), 3u/4, 2u/3, then -u/2 (the negative tie), -3u/4, -2u/3;
    // u+ * h and u+ * -h (u+ = u.nextabove(), h = (1/2).nextbelow()): +-u/2 (1 + 2^-p - 2^(1-2p)),
    // past the tie by less than half an ulp, which rounding to p bits first would make the tie;
    // then exact differences under u: u+ - u = 2^(1-p) u (below the tie), (2u)- - u = u (1 - 2^-p)
    // (above it) and its negative
    RNDN: "+0 +0 +0 u u -0 -u -u u -u +0 u -u",
    RNDZ: "+0 +0 +0 +0 +0 -0 -0 -0 +0 -0 +0 +0 -0",
    RNDU: "u u u u u -0 -0 -0 u -0 u u -0",
    RNDD: "+0 +0 +0 +0 +0 -u -u -u +0 -u +0 +0 -u",
    RNDA: "u u u u u -u -u -u u -u u u -u",
  };
  const lines = Object.entries(want).flatMap(([m, s]) => [53, 64, 256].map((p) => `${m} ${p} ${s}`));
  assert.equal(r.stdout, lines.join("\n") + "\n");
});
