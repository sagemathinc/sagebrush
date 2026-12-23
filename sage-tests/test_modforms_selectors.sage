# Sage 10.10: indices of coefficients that are not numbers, default precisions of spaces with large pivots, equality of a
# newform with forms of other levels, coordinates over finite fields, and p-new dimensions at large weight.
def show(label, f):
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "->", type(e).__name__)

g, f, h = ModularForms(11).gen(1), CuspForms(11).gen(0), Newforms(11)[0]
for name, F in [("g", g), ("f", f), ("h", h)]:
    show(name, lambda: F[None]); show(name, lambda: F['2']); show(name, lambda: F.coefficients([None, 2]))
    show(name, lambda: (F[2], F[2.0], F[QQ(2)], F[True], F[-1], F[0]))
for F in (g, f):
    show("strings", lambda: F.coefficients(['2', 2])); show("string", lambda: F.coefficients('2'))
    show("coefficient", lambda: F.coefficient('2'))
show("newform strings", lambda: h.coefficients(['2', 2]))
for F in (g, f, h):
    for n in (b'2', bytearray(b'2'), [2], (2,)):
        show(type(n).__name__, lambda: F[n])

for S in [EisensteinForms(N, 2) for N in (11, 26, 42, 44, 48, 60, 72, 76)] + [EisensteinForms(14, 4), EisensteinForms(20, 6)]:
    show((S.level(), S.weight(), S.dimension()), lambda: S.q_expansion_basis()[0].prec())
for N in (66, 68, 96):
    show((N, "all"), lambda: ModularForms(N, 2).q_expansion_basis()[0].prec())

u = CuspForms(22)(f)
show("levels", lambda: (h == f, h == u, u == h, f == u, h != u))

M = ModularForms(11, base_ring=GF(5))
for v in ([5, 0], [0, 0], [QQ(5)/3, 10]):
    show(v, lambda: (lambda y: (y == M(0), bool(y), y))(M.linear_combination_of_basis(v)))
show("1/5", lambda: M.linear_combination_of_basis([QQ(1)/5, 0]))

for N, k, p in [(11, 2^31, 11), (11, 2^31 + 1, 11), (11, 2^40, 11), (11, 2^31 - 2, 11), (11, 0, 11)]:
    show((N, k, p), lambda: Gamma0(N).dimension_new_cusp_forms(k, p))
