# Sage 10.10: answers that were wrong in Sagebrush, by operations that both have.
def show(label, f):
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "->", type(e).__name__)

for s in (1/2, 0.5, 1.5, 2, 3, -1.0, 1, 0):
    show(("sign", s), lambda: ModularSymbols(11, 2, s).dimension())
for N, k in [(11, 2), (22, 2), (33, 2), (4, 6), (1, 12), (5, 4), (25, 4), (10, 2)]:
    S, M = CuspForms(N, k), ModularForms(N, k); E = M.eisenstein_subspace()
    show("precision", lambda: [A.q_expansion_basis()[0].prec() for A in (S, M, E) if A.dimension()])
    T = [S, M.cuspidal_subspace(), E, M] + ([S.new_subspace()] if N > 1 else []) + ([M.new_subspace(), E.new_subspace()] if N in (11, 22, 33, 4, 10) else [])
    print(N, k, [[A == B for B in T] for A in T], [hash(A) == hash(B) for A in T for B in T if A == B].count(False))
S = CuspForms(23)
print(bool(S(0)), bool(S.0), bool(S.0 - S.0), [bool(f) for f in ModularForms(11).basis()])
f = CuspForms(11).0; h = Newforms(11)[0]
for c in (0.5, RR(2), float(2), 1/2, 3, 'a', None):
    show(("times", c), lambda: (c*f, f*c))
print(h == f, h != f, h == 2*f, h == CuspForms(22)(f), h == ModularForms(11)(f), h == CuspForms(37).0)
for n in (None, '2', b'2', [2], 5/2, 2.0, 2):
    show(("index", n), lambda: h[n])
R.<q> = QQ[[]]
for x in (O(q^0), O(q), O(q^2), 0*q):
    show(x, lambda: ModularForms(11)(x))
show("up", lambda: [CuspForms(N)(f) for N in (22, 33, 44)])
show("not in", lambda: CuspForms(11)(CuspForms(22).1))
# spaces with a character, zero forms, and other kinds of numbers
from decimal import Decimal
for N, e, k in [(26, 2, 2), (7, 3, 3), (7, 2, 4), (13, 2, 2), (13, 6, 4), (5, 2, 4), (25, 10, 4), (26, 6, 4)]:
    chi = DirichletGroup(N).gen()^e
    S = CuspForms(chi, k); T = S.new_subspace(); E = ModularForms(chi, k).eisenstein_subspace()
    show(("character", N, k), lambda: (S.dimension(), T.dimension(), S == T, T == S, len({S, T}), S == E, S == ModularForms(chi, k), S(0) == T(0)))
    if S.dimension():
        g = S.linear_combination_of_basis([1] + [0]*(S.dimension() - 1))
        show("nonzero", lambda: (g == S(0), T(0) == g, bool(g), bool(S(0)), g == h, h == S(0)))
z = CuspForms(Gamma1(11))(0); g = CuspForms(Gamma1(11)).linear_combination_of_basis([1])
show("Gamma1", lambda: (h == z, z == h, f == z, z == f, h == g, g == h, z == CuspForms(11)(0), g == z, z == CuspForms(Gamma1(11))(0)))
show("zeros", lambda: (h == CuspForms(11)(0), CuspForms(11)(0) == h, CuspForms(11)(0) == ModularForms(11)(0), CuspForms(11)(0) == CuspForms(22)(0)))
for x in ("1.5", "2.5", "2"):
    show(("Decimal", x), lambda: ModularSymbols(11, 2, Decimal(x)).sign()); show(("Decimal", x), lambda: h[Decimal(x)])
    show(("Decimal", x), lambda: ZZ(Decimal(x))); show(("Decimal", x), lambda: CuspForms(Decimal(x)))
E = EllipticCurve([0, -1, 1, -10, -20])
for n in (AA(2), QQbar(2), b'2', '2', 2):
    show("an", lambda: E.an(n))
for n in ('2.0', '2e0', 2.0, RR(2), sqrt(5), pi, AA(sqrt(2)), 5/2):
    try:
        E.an(n); print("an takes", n)
    except Exception:  # (PariError in Sage)
        print("an refuses", n)
