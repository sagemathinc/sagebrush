# Ideals, normal forms and named variables of another ring: by coercion, or
# Sage's error.  A generator over GF(7) was lifted into an ideal over QQ and
# an f over QQ reduced modulo one over GF(7).
def show(f):
    try:
        return str(f())
    except NotImplementedError:
        raise
    except Exception as e:
        return type(e).__name__
def message(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
K.<s> = QuadraticField(2)
rings = [("QQ", QQ['x', 'y']), ("ZZ", ZZ['x', 'y']), ("GF7", GF(7)['x', 'y']), ("GF49", GF(49, 'a')['x', 'y']), ("GF5", GF(5)['x', 'y']), ("Z6", Zmod(6)['x', 'y']),
         ("K", K['x', 'y']), ("GF7yz", GF(7)['y', 'z']), ("QQuv", QQ['u', 'v']), ("QQ[x]", QQ['x']), ("ZZ[x]", ZZ['x']), ("GF7[x]", GF(7)['x']), ("Z6[x]", Zmod(6)['x'])]
# (right answers by name where Sage refuses: a ring that maps to a larger one of the same characteristic)
maps = {"QQ": ("ZZ", "ZZ[x]", "QQ[x]", "K"), "ZZ": ("QQ", "K", "QQ[x]", "ZZ[x]", "GF7", "GF49", "GF5", "Z6", "GF7[x]", "Z6[x]"), "GF7": ("ZZ", "GF49", "ZZ[x]", "GF7[x]", "GF7yz"), "GF49": ("ZZ", "GF7", "ZZ[x]", "GF7[x]", "GF7yz"),
        "GF5": ("ZZ", "ZZ[x]"), "Z6": ("ZZ", "ZZ[x]", "Z6[x]"), "K": ("ZZ", "QQ", "ZZ[x]", "QQ[x]"), "GF7yz": ("GF7", "GF49", "ZZ", "GF7[x]", "ZZ[x]"), "QQuv": ("QQ", "ZZ", "K", "QQ[x]", "ZZ[x]")}
for m, R in rings[:9]:
    x, y = R.gens(); f1, f2, f3 = x^2 + 3*y + 1, x*y + 2*x - 3, x*y^2 - y
    I = R.ideal([f1, f2])
    for n, S in rings:
        if m == n:
            continue
        g = S.gens(); u, v = g[0], g[-1]
        e1, e2, e3 = u^2 + 3*v + 1, u*v + 2*u - 3, 3*u*v^2 - 10*v + u
        print(m, "&", n)
        if m not in ("ZZ", "Z6") and not (m == "K" and n in maps["K"]):
            print("    reduce", show(lambda: (f3*x^2).reduce([e1, e2])), ";", show(lambda: (f3*x^2).reduce([f1, e2])))
        if m not in ("ZZ", "Z6"):
            print("    I.reduce", show(lambda: I.reduce(e3)))
        if n in maps[m] and not (m, n) in [("GF7", "GF7yz"), ("GF49", "GF7yz")]:
            continue
        print("    ideal", show(lambda: ideal([f1, e2]).gens()) if n not in maps.get(m, ()) else "-")
        if n in maps[m]:
            continue
        if S.ngens() == 2:
            J = S.ideal([e1, e2])
            print("    f.reduce(J)", show(lambda: f3.reduce(J)))
            print("    + * == !=", show(lambda: I + J), show(lambda: I*J), I == J, I != J)
            if m != "ZZ":
                print("    : cap", show(lambda: I.quotient(J)), show(lambda: I.intersection(J)), show(lambda: I.saturation(J)))
        print("    ==", R.ideal(f1) == e1)
        if m != "ZZ":
            print("    elimination", show(lambda: I.elimination_ideal([u])))
        if S.ngens() == 2:
            print("    subs coefficient degree derivative", show(lambda: f1.subs({u: 3})), show(lambda: f1.coefficient(u)), show(lambda: f1.coefficient({u: 2})), show(lambda: f1.degree(u)), show(lambda: f1.derivative(u)))

R.<x,y> = QQ[]; I = R.ideal(x^2 + y, x*y); u, v = GF(7)['x', 'y'].gens(); p, q = ZZ['x', 'y'].gens()
message(lambda: x.reduce([u]))
message(lambda: x.reduce(GF(7)['x', 'y'].ideal(u)))
message(lambda: I.reduce(u))
message(lambda: I + u.parent().ideal(u))
message(lambda: I * u.parent().ideal(u))
message(lambda: I.quotient(u.parent().ideal(u)))
message(lambda: I.intersection(u.parent().ideal(u)))
message(lambda: I.saturation(u.parent().ideal(u)))
message(lambda: ideal([x, u]))
message(lambda: x.subs({u: 1}))
message(lambda: x.degree(u))
message(lambda: x.coefficient(u))
message(lambda: I.elimination_ideal(u))
message(lambda: ideal(p + 10, u))
message(lambda: ideal(p + 10, u).ring())
message(lambda: ideal(p + 10, x/2))
message(lambda: ideal(x, 1/2).ring())
message(lambda: [I.reduce(p^3 + q), p^3 in I, u^3 in I, p^2*q in I])
message(lambda: (p.parent().ideal(p + 10)*u.parent().ideal(v)).gens())
message(lambda: [3 in ZZ['x', 'y'].ideal(p, q), p + 1 in ZZ['x', 'y'].ideal(p, q)])
