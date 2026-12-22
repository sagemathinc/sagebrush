# Sage 10.10. Unramified extensions of Qp and Zp: Qq, Zq and
# Qp(p).extension(f) for f irreducible modulo p; construction and printing
# in the main print modes, arithmetic, valuation, residues, Frobenius,
# trace, norm, Teichmuller lifts, coercion, equality and pickling.
def run(i, f):
    try:
        v = f()
    except Exception as e:
        v = type(e).__name__
    print(i, v)
K.<t> = Qq(25, 5)
run("K", lambda: K)
run("gen", lambda: (t, t^2, t^-1, 5*t, t + 1/5, K(3), K(1/5), K(0), K(0, 3)))
run("modulus", lambda: (K.modulus(), K.defining_polynomial()))
run("misc", lambda: (K.prime(), K.degree(), K.e(), K.f(), K.precision_cap(), K.residue_field(), K.is_field(), K.uniformizer()))
a = (1 + 2*t + 5*t^2) / (3 + 5*t)
run("a", lambda: (a, a.valuation(), a.unit_part(), a.precision_absolute(), a.precision_relative()))
run("res", lambda: (a.residue(), a.residue().parent(), t.residue(), (5*t).residue(1)))
run("residue", lambda: K(1/5).residue())
run("res2", lambda: (t + 5).residue(2))
run("polynomial", lambda: a.polynomial())
run("frob", lambda: (t.frobenius(), a.frobenius(), a.frobenius().frobenius() == a, t.frobenius(arithmetic=False)))
run("trace", lambda: (t.trace(), a.trace(), t.trace().parent()))
run("norm", lambda: (t.norm(), a.norm(), (5*t).norm()))
run("teich", lambda: (K.teichmuller(t), K.teichmuller(2), K.teichmuller(t + 5), K.teichmuller(t, 3)))
run("coerce", lambda: (K(Qp(5,3)(7)), K(Zp(5)(2)), 3 + t, t + 1/5, t * Qp(5,3)(5)))
Z.<s> = Zq(25, 4)
run("Z", lambda: (Z, s, s^-1, Z(5), Z.fraction_field(), K.integer_ring(), s + 5))
run("zinv", lambda: (5*s)^-1)
run("Zops", lambda: (s + 1, s*5, (s*5).valuation(), Z(1/2), s.frobenius(), s.norm(), s.trace()))
run("Zerr", lambda: Z(1/5))
run("Zq names", lambda: Zq(25, 4, names='s', print_mode='terse').gen() + 3)
run("modes", lambda: [Qq(9, 3, names='u', print_mode=m)(1 + 3*Qq(9, 3, names='u').gen()) for m in ("series", "val-unit", "terse")])
for m in ("terse", "val-unit", "series", "digits"):
    run(m, lambda: Qq(9, 3, names='u', print_mode=m))
    try:
        L = Qq(9, 3, names='u', print_mode=m); u = L.gen()
        run(m, lambda: (u, u + 3, u/3 + 1/9, (2*u + 1)/9, u/3, L(-1), 3*u + 1, 1/u, L(0, 2), L(0), 3*u, 9*u^2))
        run(m + " latex", lambda: latex((2*u + 1)/9))
    except Exception as e:
        print(m, type(e).__name__)
R.<x> = QQ[]
E.<w> = Qp(5, 4).extension(x^2 - 2)
run("ext", lambda: (E, w, w^2, w^-1, E.f(), E.e(), E.modulus()))
E2.<z> = Qp(3, 4).extension(x^2 + x + 2)
run("ext2", lambda: (E2, z, z^2, z.norm(), z.trace(), z.frobenius()))
run("eq", lambda: (t == t, t == t + 5^5, t + 5^4 == t, K(3) == 3, t != t + 1, K(0, 3) == 0, K == Qq(25, 5, names='t'), K is Qq(25, 5, names='t')))
run("hash", lambda: hash(K(3)))
import pickle
run("pickle", lambda: (pickle.loads(pickle.dumps(t)) == t, pickle.loads(pickle.dumps(K)) is K, pickle.loads(pickle.dumps(a)) == a, pickle.loads(pickle.dumps(Z(0, 2))), pickle.loads(pickle.dumps(K(0)))))
run("cmp", lambda: (t.is_unit(), (5*t).is_unit(), t.is_zero(), K(0, 3).is_zero()))
run("latex", lambda: latex(t + 5))
run("digits", lambda: (3*t*5 + 7, K(-1), -t, 2*t*5^3, t^2 * 5^-2))
run("val", lambda: (t.valuation(), (5*t).valuation(), K(0).valuation(), K(0,3).valuation(), (t/25).ordp()))
run("unitpart", lambda: ((25*t + 125).unit_part(), (t*5).precision_relative()))
run("powers", lambda: (t^25, t^24, (t + 1)^-2))
run("misc2", lambda: (K.residue_class_field(), K.ground_ring(), K.base_ring(), K.gen(), K.gens(), K.inertia_degree(), K.ramification_index(), K.absolute_degree()))
run("misc3", lambda: (K.is_exact(), K.characteristic(), K.zero(), K.one(), K.uniformizer_pow(2), K.random_element().parent() is K))
run("frob2", lambda: (K(3).frobenius(), (5*t).frobenius(), t.frobenius() == t^5))
L.<v> = Qq(5^3, 4)
run("L", lambda: (L, v, v^5, v.frobenius(), v.norm(), v.trace(), L.modulus()))
run("Qq9", lambda: (Qq(9, 4, names='a'), Qq(4, 6, names='b').gen()^3, Qq(49, 3, names='c').gen()^-1))
run("Qq unnamed", lambda: Qq(25, 3))
run("Qq prime", lambda: (Qq(5, 3), Qq(5, 3, names='a')))
run("frac", lambda: (t + 1/5) * 5)
run("cmp2", lambda: (t + 1 == 1 + t, K(1) == Qp(5,5)(1), K(1/5) * 5 == 1))
run("str", lambda: str(t))
