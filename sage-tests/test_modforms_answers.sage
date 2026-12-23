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
