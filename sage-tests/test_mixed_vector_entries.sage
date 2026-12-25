# Vectors whose entries are in two rings, one of them a quotient ring, polynomials over a finite field or AA, and their
# arithmetic beside vectors and scalars of each ring: value and base ring, or the kind of error.
def show(name, f):
    try:
        r = f()
    except (TypeError, ZeroDivisionError) as e:
        print(name, "::", type(e).__name__)
        return
    print(name, "::", r, "|", r.base_ring() if hasattr(r, "cross_product") else parent(r))

x = QQ['x'].gen(); t = QQ['x'].quotient(x^2 + 1, 't').gen()
F = GF(5)['x'].gen(); c = GF(25, 'c').gen(); e = GF(5)['x'].quotient(F^2 + 2, 'e').gen()
A = AA['x'].gen(); s = AA(2).sqrt()
kinds = [("quotient ring", x, t, QQ), ("quotient over GF(5)", F, e, GF(5)), ("finite field", F, c, ZZ), ("integers mod 5", ZZ['x'].gen(), GF(5)(2), ZZ), ("AA", x, s, QQ), ("AA[x]", A, AA(3), AA)]
for name, a, b, R in kinds:
    print("#", name)
    v, w = vector([a, b]), vector([b, a])
    show("v", lambda: v)
    show("w", lambda: w)
    show("v + w", lambda: v + w)
    show("v - w", lambda: v - w)
    show("v*w", lambda: v*w)
    show("v.w", lambda: v.dot_product(w))
    show("a*v", lambda: a*v)
    show("v*b", lambda: v*b)
    show("b*v", lambda: b*v)
    show("2*v", lambda: 2*v)
    show("v + r", lambda: v + vector(R, [1, 2]))
    show("r*v", lambda: vector(R, [1, 2])*v)
    show("p + q", lambda: a*vector(ZZ, [1, 2]) + vector([b, b]))
    show("q*p", lambda: vector([b, b])*(a*vector(ZZ, [1, 2])))
    print(v == w, v == vector([a, b]), v + w == w + v, (v + w) - w == v, v != w)
