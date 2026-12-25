# Conversions between rings of polynomials and fractions over SR, and over Frac(SR[x]): which x and y are the
# variable, which are symbols (degree 0), and what has no value.  Expected output from Sage 10.10.
def row(name, f):
    try:
        r = f()
        d = tuple(g.degree() for g in (r.numerator(), r.denominator())) if r.parent().is_field() else r.degree()
        print(name, "->", r, d)
    except TypeError:
        print(name, "-> TypeError")

p = SR.var('p')
S = SR['x']; X = S.gen(); F = S.fraction_field(); T = F['y']; Y = T.gen(); K = T.fraction_field()
Sy = SR['y']; y = Sy.gen(); u, v = SR['x,y'].gens()
Q = QQ['x']; q = Q.gen(); w = Q.fraction_field()['y'].gen(); t = Q['y'].gen(); a, b = QQ['x,y'].gens()
values = [("Y", Y), ("Y + p", Y + p), ("Y/(Y + p)", Y/(Y + p)), ("1/Y", 1/Y), ("Y^2 + 1/X", Y^2 + 1/X), ("X/(Y + 1)", X/(Y + 1)),
          ("T(3)", T(3)), ("T(X)", T(X)), ("K(1/X)", K(1/X)), ("T(p)", T(p)), ("X", X), ("1/X", 1/X), ("y", y), ("1/y", 1/y),
          ("y/(y + p)", y/(y + p)), ("w", w), ("1/w", 1/w), ("w/(w + q)", w/(w + q)), ("t", t), ("1/t", 1/t), ("q", q), ("1/q", 1/q),
          ("u", u), ("v", v), ("u/v", u/v), ("a", a), ("b", b), ("a/b", a/b)]
rings = [("S", S), ("F", F), ("Sy", Sy), ("Frac(Sy)", Sy.fraction_field()), ("SR[z]", SR['z']), ("Frac(SR[z])", SR['z'].fraction_field()), ("K", K)]
for m, R in rings:
    for n, c in values:
        row("%s(%s)" % (m, n), lambda: R(c))

# into T: degrees only in y
for n, c in values:
    try:
        r = T(c); print("T(%s) ->" % n, r, sorted(r.dict()), r.parent() is T)
    except TypeError:
        print("T(%s) -> TypeError" % n)

# an element of SR[x] or its field beside y: as in the common field
for n, c in [("X", X), ("1/X", 1/X), ("X + p", X + p), ("X/(X + p)", X/(X + p)), ("S(3)", S(3))]:
    for m, d in [("Y", Y), ("Y + p", Y + p), ("1/Y", 1/Y), ("1/(Y + 1/X)", 1/(Y + 1/X)), ("T(X)", T(X))]:
        k, l = K(c), K(d)
        print(n, "|", m, "|", [bool(e) for e in (c + d == k + l, d + c == k + l, c - d == k - l, d - c == l - k, c*d == k*l, d*c == k*l, c/d == k/l, d/c == l/k)],
              (c + d).parent() == (d + c).parent(), (c + d).parent() == T, (c/d).parent() == K)

# fractions of that ring beside polynomials and fractions in several variables
G = 1/(Y + 1/X)
for m in ('QQ', 'ZZ', 'SR'):
    for names in ('x,y', 'y,x'):
        g, h = PolynomialRing(eval(m), names).gens()
        for n, c in [("g", g), ("h", h), ("g/h", g/h), ("g + h", g + h)]:
            for l, d in [("G", G), ("1/Y", 1/Y), ("Y", Y)][:3 if m != "SR" else 2]:
                try:
                    k = K(c)
                    print(m, names, n, l, [bool(e) for e in (c + d == k + d, d + c == k + d, c - d == k - d, d - c == d - k, c*d == k*d, d*c == k*d, c/d == k/d, d/c == d/k)], (c + d).parent())
                except TypeError:
                    print(m, names, n, l, "TypeError")
