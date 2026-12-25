import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// The deviations "The last digit" of sage-tests/test_nf_order_abs.deviations.md: the absolute value is rounded once.
const sage = (src: string) => execFileSync(process.execPath,
  [__dirname + "/../src/cli.js", "--sage", "-c", src], { encoding: "utf8" });

test("number fields: abs(prec) is the exact absolute value rounded to nearest", () => {
  // |v|^2 is rational here: v = m 2^e is nearest when (m - 1/2)^2 4^e <= |v|^2 <= (m + 1/2)^2 4^e
  assert.equal(sage(`
def nearest(v, s):
    _, m, e = v.sign_mantissa_exponent(); u = QQ(2)^e
    # (below a power of 2 the numbers are twice as dense)
    low = 1/4 if m == 2^(v.prec() - 1) else 1/2
    return ((m - low)*u)^2 <= s <= ((m + 1/2)*u)^2
bad = n = 0
for d in (2, 7, 10007, -5, -7, -1):
    K = QuadraticField(d); r = K.gen()
    for c in (1, -3, 1/3, 5/107, 12345678901234567/3):
        for p in (1, 2, 5, 20, 53, 64, 100, 200):
            for i in (None, 0, 1):
                n += 1; bad += not nearest((c*r).abs(prec=p, i=i), c^2*abs(d))
                if d < 0: bad += not nearest((c*r + 3).abs(prec=p, i=i), c^2*abs(d) + 9)
print(n, bad)
K = CyclotomicField(4); print(((1 + K.gen())^-5).abs(), (3*K.gen() + 4).abs(prec=1), K(2^53 + 1).abs())
`), "720 0\n0.176776695296637 4.0 9.00719925474099e15\n");
});

test("number fields: abs of numbers with a rational norm that Python holds as an int; precisions that are no numbers", () => {
  assert.equal(sage(`
x = polygen(QQ, 'x'); K.<j> = NumberField(x^2 + 7); print(abs(j), abs(2*j), abs(K(3)))
r = QuadraticField(2).gen()
for p in (bytearray(b'53'), b'53', '53'):
    try: print(r.abs(prec=p))
    except TypeError: print('TypeError')
`), "sqrt7 2*sqrt7 3\nTypeError\n1.41421356237310\n1.41421356237310\n");
});

test("number fields: abs(prec, i) where the terms at the embedding cancel", () => {
  // in degree 4 the product of the four absolute values is the norm; ((1+z)^-90).abs(i=0) is 1.5527887556...e-19
  assert.equal(sage(`
R = RealField(300)
for n, b, k in ((12, 1, 90), (12, 1, 60), (8, 1, 100), (5, 1, 200), (12, 1, 400)):
    K = CyclotomicField(n); a = (b + K.gen())^k
    vs = [a.abs(prec=300, i=i) for i in range(4)]
    print(all(v > 0 for v in vs), abs(vs[0]*vs[1]*vs[2]*vs[3]/R(a.norm()) - 1) < R(2)^-290, all(a.abs(prec=p, i=i) == RealField(p)(vs[i]) for i in range(4) for p in (1, 5, 53, 100)))
print(CyclotomicField(12)(0).abs(i=1), CyclotomicField(12)(0).abs(prec=20))
z = CyclotomicField(5).gen(); w = CyclotomicField(12).gen()
print(((1+z)^-90).abs(prec=1, i=0), ((1+z)^-90).abs(i=0), ((1+z)^90).abs(i=1), RealField(20)(((1+w)^90).abs(i=1)))
y = CyclotomicField(17).gen(); print(((2/(1+y))^35).abs(i=0), ((2/(1+y))^35).abs())  # cos(pi/17)^-35
print((7*z).abs(2), (7*z).abs(2, 0), (7*z^3).abs(2, 1), (5*z).abs(3))  # 7 is halfway between 6 and 8
`), "True True True\n".repeat(5) + "0.000000000000000 0.00000\n1.1e-19 1.55278875567227e-19 1.55278875567227e-19 1.8296e-26\n1.82407565056644 1.82407565056644\n8.0 8.0 8.0 5.0\n");
});
