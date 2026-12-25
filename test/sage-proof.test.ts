import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// unconditional=True for class groups (lib/_sage_nf.py _proven_bnf): which
// independent check runs, that a cached GRH result is never used for it,
// that a disagreement is a RuntimeError, and that refusals and failures of
// the certificate are NotImplementedError.
const sage = (src: string, ...options: string[]) => execFileSync(process.execPath, [__dirname + "/../src/cli.js", ...options, "--sage", "-c", "x = polygen(QQ, 'x')\n" + src], { encoding: "utf8" });
const err = (src: string) => sage("try:\n    " + src + "\nexcept Exception as e:\n    print(type(e).__name__ + ': ' + str(e))\n").trim();

test("unconditional=True: the independent check for each kind of quadratic field", () => {
  const out = sage(
    "for f in [x^2 - 10, x^2 - 1066, x^2 + 23, x^2 + 1067, x^3 - 11]:\n" +
    "    K = NumberField(f, 'a'); print(K.class_number(proof=True, unconditional=True), K._bnf_proof_check)\n");
  assert.equal(out, "2 ('real forms',)\n4 ('quadratic',)\n3 ('reduced forms',)\n12 ('quadratic', 'reduced forms')\n2 ()\n");
});

test("unconditional=True: a cached GRH result is not the cross-check", () => {
  assert.equal(sage("K = NumberField(x^2 - 1066, 'a'); K._bnf = {'h': 8, 'cyc': [8], 'assumes': ['GRH']}\nprint(K.class_number(proof=True, unconditional=True), K._bnf_proof_check)\n"),
    "4 ('quadratic',)\n");
});

test("unconditional=True: a disagreeing cross-check is a RuntimeError", () => {
  assert.equal(err("K = NumberField(x^2 - 1066, 'a'); K._quadratic_bnfdata = lambda: {'h': 4, 'cyc': [4]}; K.class_group(proof=True, unconditional=True)"),
    "RuntimeError: the proven class group [2, 2] disagrees with the quadratic algorithms' [4]");
  assert.equal(err("import _sage_nf; _sage_nf._count_real_classes = lambda D: 5; NumberField(x^2 - 10, 'a').class_number(proof=True, unconditional=True)"),
    "RuntimeError: the proven class number 2 is not the number of classes of reduced forms");
  assert.equal(err("import _sage_nf; _sage_nf._count_reduced_forms = lambda D: 5; NumberField(x^2 + 23, 'a').class_number(proof=True, unconditional=True)"),
    "RuntimeError: the proven class number 3 is not the number of reduced forms");
});

test("unconditional=True: refusals and failures of the certificate are NotImplementedError", () => {
  // (C0's follow-up: the certificate's limits are opt-in, so the refusal
  // needs an explicit norm_max; the default attempts the certificate)
  assert.equal(err("import sagebrush.nf; sagebrush.nf.bnf_certify([3*10^12 + 1, 0, 1], norm_max=10^6)"),
    "ValueError: beyond the limits of the unconditional certificate: the Minkowski bound for the norms of ideal class representatives is 2205315, above the limit 1000000 (2.205 times it)");
  assert.equal(err("K = NumberField(x^2 + 3*10^12 + 1, 'a'); K._bnf_proof = 'beyond the limits of the unconditional certificate: for this test'; K.class_number(proof=True, unconditional=True)"),
    "NotImplementedError: class_number with proof=True: beyond the limits of the unconditional certificate: for this test");
  assert.equal(err("K = NumberField(x^2 - 7, 'a'); K._bnf_proof = 'the certificate failed at l = 2: for this test'; K.regulator(proof=True, unconditional=True)"),
    "NotImplementedError: regulator with proof=True: the certificate failed at l = 2: for this test");
  // the GRH answers stay available
  assert.equal(sage("K = NumberField(x^2 - 7, 'a'); K._bnf_proof = 'the certificate failed'\nprint(K.class_number(), K.class_number(proof=False))\n"), "1 1\n");
});

test("the quadratic algorithms failing: the general algorithm, and forms for unconditional=True", () => {
  // (realq.rs used to fail for many D, e.g. "no convergence" at 1004 and a
  // panic at 2077; any failure must fall back, not surface)
  const fail = "import _sage_nf; _sage_nf.NumberField_absolute._quadratic_bnfdata = lambda self: (_ for _ in ()).throw(ValueError('no convergence'))\n";
  assert.equal(sage(fail + "K = NumberField(x^2 - 1066, 'a'); print(K.class_number(), K.class_group().invariants())\n"), "4 (2, 2)\n");
  assert.equal(sage(fail + "K = NumberField(x^2 - 1066, 'a'); print(K.class_number(proof=True, unconditional=True), K._bnf_proof_check)\n"), "4 ('real forms',)\n");
  assert.equal(sage(fail + "K = NumberField(x^2 + 1067, 'a'); print(K.class_number(proof=True, unconditional=True), K._bnf_proof_check)\n"), "12 ('reduced forms',)\n");
});

test("real quadratic fields that used to fail (no convergence; a panic at 2077)", () => {
  // (class groups from Sage)
  assert.equal(sage("for D in [1004, 1013, 1021, 2077, 5945]:\n    K = QuadraticField(D); print(D, K.class_number(), K.class_group().invariants(), K.class_number(proof=True, unconditional=True))\n"),
    "1004 1 () 1\n1013 1 () 1\n1021 1 () 1\n2077 1 () 1\n5945 4 (2, 2) 4\n");
});

test("proof=False: quadratic fields skip the analytic certificate, cached apart from the default data", () => {
  // proof=False first: uncertified and labelled; a default call after it still certifies, and proof=False then reuses that
  assert.equal(sage("K = NumberField(x^2 + 67128026883063, 'a')\nprint(K.class_group(proof=False).invariants(), K._bnf, K._bnf_uncertified['certified'], any('estimate' in a for a in K._bnf_uncertified['assumes']))\n" +
    "print(K.class_group().invariants(), K._bnf['certified'], K._bnf_checked(False) is K._bnf)\n"),
    "(327924, 2, 2, 2, 2) None False True\n(327924, 2, 2, 2, 2) True True\n");
  // certified first: proof=False reuses it and computes nothing uncertified
  assert.equal(sage("K = NumberField(x^2 + 67128026883063, 'a')\nprint(K.class_number(), K.class_number(proof=False), K._bnf_checked(False) is K._bnf, K._bnf_uncertified)\n"),
    "5246784 5246784 True None\n");
  // |d| < 1000: the default path
  assert.equal(sage("K = NumberField(x^2 + 23, 'a')\nprint(K.class_number(proof=False), K._bnf_uncertified, K._bnf is not None)\n"), "3 None True\n");
});

test("ERH covers exactly GRH and requires a successful certificate", () => {
  assert.equal(sage(`
from _erh import unproven
print(unproven(["GRH", "unknown", "estimate"]))
K = NumberField(x**3 - 11, 'a')
K._bnf_proof = "must not run"
print(K.class_number(proof=True), K.class_group(proof=True).invariants(), K.unit_group(proof=True).rank(), K.regulator(proof=True))
for certified, assumes in [(False, ["GRH"]), (True, ["GRH", "unknown"]), (True, ["GRH", "stopping estimate"])]:
    K._bnf = dict(K._bnf, certified=certified, assumes=assumes)
    for call in [K.class_group, K.class_number, K.unit_group, K.regulator, K.maximal_order().class_number]:
        try:
            call(proof=True)
            print("accepted")
        except Exception as e:
            print(type(e).__name__)
    print(K.class_number(proof=False))
`), "['unknown', 'estimate']\n2 (2,) 1 5.58720662606091\n" + ("NotImplementedError\n".repeat(5) + "2\n").repeat(3));
});

const indexedField = "K = NumberField(x**2 - 2*(2**89 - 1)**2, 'a')";

test("unlimited work proves the index prime and the field invariants", () => {
  // Sage 10.10 for the same field as the finite-work refusal below.
  assert.equal(sage(`${indexedField}
print(K.class_number(proof=True), K.regulator(), K.unit_group().rank(), len(K.units()), K.maximal_order().class_number())
print(K._nfdata()["assumes"], K._bnf["certified"], K._bnf["assumes"])
`), "1 0.881373587019543 1 1 1\n[] True ['GRH']\n");
});

test("proof.number_field controls defaults, explicit choices win, and the order must be proven", () => {
  assert.equal(sage(`${indexedField}
with proof.WithProof('number_field', False):
    print(K.class_number())
    try:
        K.class_number(proof=True)
    except Exception as e:
        print(type(e).__name__, 'Baillie-PSW' in str(e))
for call in [K.class_number, K.regulator, K.unit_group, K.units, K.maximal_order().class_number]:
    try:
        call()
    except Exception as e:
        print(type(e).__name__)
`, "--limits", __dirname + "/../../magma-tests/test_stdin_erh_error.limits.json"),
    "1\nNotImplementedError True\n" + "NotImplementedError\n".repeat(5));
});

test("principal ideals and maximal orders respect the certificate and unconditional proof", () => {
  assert.equal(sage(`
L = QuadraticField(-1)
P = L.prime_above(5)
print(P.is_principal(), L.units(), L.units(proof=True, unconditional=True))
L._bnf['certified'] = False
try:
    P.is_principal()
except Exception as e:
    print(type(e).__name__)
print(P.is_principal(proof=True, unconditional=True), L.maximal_order().class_number(proof=True, unconditional=True))
`), "True () ()\nNotImplementedError\nTrue 1\n");
});

test("Magma Regulator, ClassNumber, ClassGroup and UnitGroup all check the same data", () => {
  assert.equal(sage(`
import _magma as M
K = NumberField(x**3 - 11, 'a')
K._bnf_proof = "must not run"
print(M.Regulator(K) > 5, M.ClassNumber(K))
K._bnf["certified"] = False
for call in [M.Regulator, M.ClassNumber, M.UnitGroup, lambda k: M.ClassGroup(k, Proof="Full")]:
    try:
        call(K)
    except Exception as e:
        print(type(e).__name__)
`), "True 2\n" + "NotImplementedError\n".repeat(4));
});

test("units: real quadratic generators up to sign and inversion (Sage 10.10)", () => {
  assert.equal(sage(`
for f in [x**2-2, x**2-3, x**2-5, x**2-10, x**2-13, x**2-17, x**2-61,
          x**2-1066, x**2-20, x**2+6*x+4, 3*x**2-2, x**2-x-1]:
    K = NumberField(f, 'a')
    u, = K.units()
    print(u.norm(), abs(u.trace()))
K = QuadraticField(2)
print(K.units(proof=True, unconditional=True), K.units(proof=False))
`), "-1 2\n1 4\n-1 1\n-1 6\n-1 3\n-1 8\n-1 39\n-1 6869814\n-1 1\n-1 1\n1 10\n-1 1\n(a + 1,) (a + 1,)\n");
});

test("explicit units respect the heap allowance, rank and torsion checks", () => {
  assert.equal(sage(`
import _capacity
K = QuadraticField(2)
K.unit_group()
saved = _capacity.heap_figure
_capacity.heap_figure = lambda: 1
try:
    K.units()
except Exception as e:
    print(type(e).__name__)
_capacity.heap_figure = saved
K._data["w_proven"] = False
try:
    K.unit_group()
except Exception as e:
    print(type(e).__name__)
print(K.unit_group(proof=False).rank())
print(len(NumberField(x**3 - 3*x + 1, 'a').units()))  # rank two
`), "SagebrushMemoryError\nNotImplementedError\n1\n2\n");
});

// Class group generators and ideal classes from relations (lib/_sage_nf_classgroup.py) rest on a factor base that
// generates the class group: Minkowski's bound always, Bach's (smaller for large |d|) only under ERH. A group
// proven with unconditional=True computes its classes over Minkowski's bound, cached apart from the default ones.
test("class logs with unconditional=True use Minkowski's bound, never Bach's", () => {
  assert.equal(sage(`
import _sage_nf_classgroup as G
x = polygen(QQ)
K = NumberField(x**2 + 10**12 + 11, "a")
print(G._class_bound(K), G._class_bound(K, True)[1])
L = NumberField(x**2 + 14, "b")
C = L.class_group(proof=True, unconditional=True)
P = L.primes_above(3)[0]
print(C._unconditional, C(P).order(), P.is_principal(unconditional=True), P.is_principal(), sorted(L._class_log))
`), "(9161, 'Bach') Minkowski\nTrue 4 False False [((4,), True)]\n");
});
