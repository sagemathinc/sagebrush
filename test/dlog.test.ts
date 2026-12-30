import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Discrete logarithms of integers modulo n (Mod(a, n).log(b) and discrete_log): which part of
// prime order q goes to the engine (sagebrush.nf.dlog: index calculus or Pollard's rho) and which
// to a baby-step giant-step table, and that the logarithm is the same either way.  The script
// records every engine call's q and every table's order, and prints them after each case as
// (engine calls, tables).
//   - the engine from q = 268435459, the first prime above 2^28, and a table at 268435399, the
//     last below;
//   - a prime power q^2 in the order (two digits, each the engine's) and two large primes
//     beside small ones;
//   - no logarithm: the same errors, with no search; the base 0 and the target 0, which are not
//     units, refused as in Sage; the target 0 in discrete_log, by the table, which raises for its
//     inverse;
//   - a 100-bit logarithm at q = 2^100 + 955 (p = 2 q + 1 of 102 bits), solved by the engine's
//     index calculus, and a logarithm of 2, 3 or 1000 at q = 2^220 + 11347 (past 208 bits and
//     rho's reach), found among the first powers of the base tried before rho;
//   - a composite modulus and a prime modulus of 1026 bits keep the table; 1024 bits is the
//     engine's;
//   - discrete_log whatever algorithm is named, with bounds that narrow the digit (a table) and
//     that do not, with ord a multiple of the order and with an ord that is another prime (the
//     element searched from does not have that order: a table), in an additive group and in
//     GF(3^4).
// The moduli: 10 q + 1 and 18 q + 1 for the two q above; 46 q^2 + 1; 18 q1 q2 + 1 for the first
// primes above 2^30 and 2^32; 3 (2 q + 1) for the safe prime 2 q + 1 = 536871263; and c q + 1
// for c = 2^995 + 4107391708715742382 (1024 bits) and c = 2^997 + 27358384730145700022 (1026).
const CLI = __dirname + "/../src/cli.js";
const SCRIPT = String.raw`import _sage_ff, sage_all
import _sagebrush_lib.nf as _nf
engine, table = [], []
_real, _bsgs, _gbsgs = _nf.dlog, _sage_ff._bsgs, sage_all.bsgs
def _spy(h, g, p, q):
    engine.append(int(q))
    return _real(h, g, p, q)
def _spy_bsgs(g, h, n, mul, one, power):
    table.append(int(n))
    return _bsgs(g, h, n, mul, one, power)
def _spy_gbsgs(a, b, bounds, **kw):
    table.append(int(bounds[1]) + 1)
    return _gbsgs(a, b, bounds, **kw)
_nf.dlog, _sage_ff._bsgs, sage_all.bsgs = _spy, _spy_bsgs, _spy_gbsgs
def routes():
    r = (sorted(engine), sorted(table))
    engine.clear()
    table.clear()
    return r
def tried(f):
    try:
        return f()
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)

qa, qb = 268435459, 268435399
pa, pb = 10 * qa + 1, 18 * qb + 1
ga, gb = Mod(2, pa)^10, Mod(2, pb)^18
print("threshold:", (ga^123456789).log(ga), routes(), (gb^123456789).log(gb), routes())

p = 46 * qa^2 + 1
g = GF(p).multiplicative_generator(); x = 2718281828459045235 % (p - 1)
print("q^2:", (g^x).log() == x, (g^x).log(g) == x, routes())

q1, q2 = 1073741827, 4294967311
p = 18 * q1 * q2 + 1
g = GF(p).multiplicative_generator(); x = 31415926535897932384 % (p - 1)
print("mixed:", (g^x).log(g) == x, routes())
print("x = 0, 1, order - 1:", [(g^k).log(g) == k for k in (0, 1, p - 2)], len(routes()[0]))

print("no log:", tried(lambda: Mod(-1, pa).log(ga)), routes())
print("no log:", tried(lambda: Mod(3, pa).log(ga)), routes())
zero = Mod(0, pa)
print("base 0:", tried(lambda: Mod(1, pa).log(zero)), tried(lambda: Mod(5, pa).log(zero)), routes())

n = 3 * 536871263
g = Mod(4, n)
print("composite modulus:", g.multiplicative_order(), (g^1234567).log(g), routes())

for bits, c in ((1024, 2^995 + 4107391708715742382), (1026, 2^997 + 27358384730145700022)):
    p = c * qa + 1
    g = Mod(2, p)^c
    print(bits, "bits:", p.nbits(), discrete_log(g^7654321, g, qa), routes())

print("discrete_log:", [discrete_log(ga^31337, ga, algorithm=a) for a in ("bsgs", "rho", "lambda")], routes())
print("bounds that narrow:", discrete_log(ga^777, ga, bounds=(0, 1000)), routes())
print("bounds that do not:", discrete_log(ga^31337, ga, bounds=(0, qa - 1)), routes())
print("ord a multiple:", discrete_log(ga^31337, ga, 7 * qa), routes())
print("ord wrong:", discrete_log(ga^31337, ga, 268435631), routes())
print("no log:", tried(lambda: discrete_log(Mod(-1, pa), ga)), routes())
print("additive:", discrete_log(Mod(31337 * 5, pa), Mod(5, pa), operation="+"), routes())
F.<z> = GF(3^4)
print("another group:", discrete_log(z^7, z), routes()[0])
print("nf.dlog:", _real(9, 2, 23, 11), tried(lambda: _real(5, 2, 23, 11)), tried(lambda: _real(9, 2, 25, 11)))
print("nf.dlog, h and g modulo p:", _real(-14, 2, 23, 11), _real(32, 25, 23, 11), tried(lambda: _real(9, 2, -23, 11)), tried(lambda: _real(9, 2, 23, -11)))

q = 2^100 + 955; p = 2 * q + 1
g = Mod(4, p)
x = 987654321098765432109876543210
print("index calculus:", (g^x).log(g) == x, discrete_log(g^x, g, q) == x, routes())
q2 = 2^220 + 11347; p2 = 2 * q2 + 1
g2 = Mod(4, p2)
print("small logarithms:", [discrete_log(g2^k, g2, q2) for k in (2, 3, 1000)], (g2^2).log(g2), discrete_log(g2^2, g2, q2, bounds=(0, 3)), routes())
print("zero target:", tried(lambda: discrete_log(zero, ga, qa)), tried(lambda: discrete_log(zero, ga)), tried(lambda: zero.log(ga)), routes())
`;
const EXPECTED = `threshold: 123456789 ([268435459], []) 123456789 ([], [268435399])
q^2: True True ([268435459, 268435459, 268435459, 268435459], [2, 2, 23, 23])
mixed: True ([1073741827, 4294967311], [2, 3, 3])
x = 0, 1, order - 1: [True, True, True] 6
no log: ValueError: no logarithm of 2684354590 found to base 1024 modulo 2684354591 ([], [])
no log: ValueError: no logarithm of 3 found to base 1024 modulo 2684354591 ([], [])
base 0: ValueError: logarithm with base 0 is not defined since it is not a unit modulo 2684354591 ValueError: logarithm with base 0 is not defined since it is not a unit modulo 2684354591 ([], [])
composite modulus: 268435631 1234567 ([], [268435631])
1024 bits: 1024 7654321 ([268435459], [])
1026 bits: 1026 7654321 ([], [268435459])
discrete_log: [31337, 31337, 31337] ([268435459, 268435459, 268435459], [])
bounds that narrow: 777 ([], [1001])
bounds that do not: 31337 ([268435459], [])
ord a multiple: 31337 ([268435459], [])
ord wrong: 31337 ([], [268435631])
no log: ValueError: no discrete log of 2684354590 found to base 1024 ([], [])
additive: 31337 ([], [2684354591])
another group: 7 []
nf.dlog: 5 ValueError: dlog: h is not a power of g modulo p ValueError: dlog: p must be an odd prime of at most 1024 bits
nf.dlog, h and g modulo p: 5 5 ValueError: dlog: p must be an odd prime of at most 1024 bits ValueError: dlog: q must be a prime below p
index calculus: True True ([1267650600228229401496703206331, 1267650600228229401496703206331], [])
small logarithms: [2, 3, 1000] 2 2 ([1684996666696914987166688442938726917102321526408785780068975651923, 1684996666696914987166688442938726917102321526408785780068975651923, 1684996666696914987166688442938726917102321526408785780068975651923, 1684996666696914987166688442938726917102321526408785780068975651923], [4])
zero target: ZeroDivisionError: inverse of Mod(0, 2684354591) does not exist ZeroDivisionError: inverse of Mod(0, 2684354591) does not exist ValueError: logarithm of 0 is not defined since it is not a unit modulo 2684354591 ([], [268435459, 268435459])
`;

test("discrete logarithms modulo n: the engine's index calculus and rho from q = 2^28 for a prime modulus of at most 1024 bits, a table otherwise", () => {
  const script = join(mkdtempSync(join(tmpdir(), "sb-dlog-")), "routes.sage");
  writeFileSync(script, SCRIPT);
  const r = spawnSync(process.execPath, [CLI, script], { encoding: "utf8", maxBuffer: 16 << 20 });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout, EXPECTED);
});
