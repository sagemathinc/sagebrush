# ComplexField(p)'s arithmetic and functions: products, quotients, inverses,
# integer and rational powers, other precisions and reals, the trigonometric
# and hyperbolic functions, exp, log, sqrt, abs, norm, arg.  Each row is the
# values to p + 400 bits (products and powers with all their bits) rounded
# once to p bits, shown by a short digest per operation.  The last line counts
# the field's own values that differ from these.
import hashlib
import random
random.seed(int(77))
PRECS = [2, 10, 24, 54, 64, 100, 200, 1000]
off = [0, 0]
def part(R):
    v = R(random.randint(-2 ** 70, 2 ** 70)) / R(random.randint(1, 2 ** 70))
    return v * R(2) ** random.randint(-6, 3)
def k(v):
    return "%s %s" % (v.real().exact_rational(), v.imag().exact_rational())
for _ in range(300):
    p = random.choice(PRECS); C = ComplexField(p); R = RealField(p)
    a, b = C(part(R), part(R)), C(part(R), part(R))
    q = random.choice(PRECS); c = ComplexField(q)(part(RealField(q)), part(RealField(q)))
    r = part(RealField(random.choice(PRECS)))
    M = ComplexField(min(p, q)); N = ComplexField(min(p, r.prec()))
    H = ComplexField(p + 400); E = ComplexField(5*p + 400)
    A, B = H(a), H(b); x, y = A.real(), A.imag()
    cot2 = lambda x, y: H(x.sin(), -y.sinh()) / (y.cosh() - x.cos())  # cot((x + y I)/2)
    out = []
    for F, v, w in [(C, a*b, E(a)*E(b)), (C, a/b, A/B), (C, ~a, 1/A), (C, a^5, E(a)^5), (C, a^-3, 1/E(a)^3),
                    (M, a+c, E(M(a))+E(M(c))), (M, a*c, E(M(a))*E(M(c))), (M, a/c, H(M(a))/H(M(c))),
                    (N, a*r, E(N(a))*E(N(r))), (N, r/a, H(N(r))/H(N(a))), (C, a.sin(), A.sin()), (C, a.cos(), A.cos()),
                    (C, a.tan(), A.tan()), (C, a.sinh(), A.sinh()), (C, a.cosh(), A.cosh()), (C, a.tanh(), A.tanh()),
                    (C, a.exp(), A.exp()), (C, a.log(), A.log()), (C, a.sqrt(), A.sqrt()), (C, a^(QQ(1)/3), (A.log()/3).exp()),
                    (C, a^b, (A.log()*B).exp()), (C, C(a.abs()), H(A.abs())), (C, C(a.norm()), E(E(a).norm())),
                    (C, C(a.arg()), H(A.arg())), (C, a.cot(), cot2(2*x, 2*y)), (C, a.coth(), (cot2(2*y, 2*x)*H(0, 1)).conjugate())]:
        w = F(w.real(), w.imag())
        off[1] += 1
        off[0] += int(v.parent() is not F or v != w)
        out.append(hashlib.sha256(k(w).encode()).hexdigest()[:10])
    print(" ".join(out))
print("values that differ from the exact one rounded once: %s of %s" % tuple(off))
