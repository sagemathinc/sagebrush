# Sage 10.10: indices of coefficients that are not numbers, and new dimensions at large weight.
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
for N, k, p in [(11, 2^31, 11), (11, 2^31 + 1, 11), (11, 2^40, 11), (11, 2^31 - 2, 11), (11, 0, 11)]:
    show((N, k, p), lambda: Gamma0(N).dimension_new_cusp_forms(k, p))
for n in (b'2', b' 2 ', bytearray(b'2'), '2', b'x', b'', '2.5', b'0', b'-1', None, [2], (2,)):
    # (a newform's list takes numeric bytes, its [n] does not)
    show(("newform list", n), lambda: h.coefficients([1, n, 3])); show(("newform", n), lambda: h.coefficient(n))
    show(("form list", n), lambda: f.coefficients([1, n, 3])); show(("form", n), lambda: f.coefficient(n))
h23 = Newforms(23, names='a')[0]
show("quadratic", lambda: (h23.coefficients([b'2', 3]), h23.coefficient(b'2'), h23.coefficient(bytearray(b'2'))))
