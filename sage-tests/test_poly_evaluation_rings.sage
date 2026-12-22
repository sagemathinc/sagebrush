# The value of a polynomial lies in the common parent of its coefficients and
# the point; without one Sage raises TypeError ((x/2 + 1)(GF(7)(3)) was 6).
def show(f):
    try:
        v = f()
        return "%s | %s" % (v, v.parent())
    except Exception as e:
        return type(e).__name__
def message(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)
K.<s> = QuadraticField(2)
F49.<a> = GF(49)
bases = [ZZ, QQ, GF(7), F49, GF(5), Zmod(6), K]
values = [3, 0, 1/2, QQ(3), GF(7)(3), F49(3), a, GF(5)(3), Zmod(6)(5), Zmod(14)(3), s, QuadraticField(3, 't').gen(),
          QQ['x'].gen() + 1/2, ZZ['x'].gen() + 3, GF(7)['x'].gen() + 3, GF(7)['t'].gen() + 3, Zmod(6)['x'].gen() + 3, K['x'].gen() + s,
          matrix(GF(7), 2, 2, [1, 2, 3, 4])]
for B in bases:
    R = B['x']; x = R.gen()
    fs = [x^2 + 3*x + 5, x, R(3), R(0)] + ([x/2 + 1/3] if B in (QQ, K) else [])
    for v in values:
        print(B, "at", " ".join(str(v).split()), "in", v.parent())
        for f in fs:
            if hasattr(v, 'nrows') and (f == 0 or B is F49):
                # (a zero matrix in Sage; GF(49)[x] at a matrix over GF(7) fails there)
                continue
            print("   ", show(lambda: f(v)).replace("\n", " "), ";", show(lambda: f(x=v) if f == 3 else f.subs(x=v)).replace("\n", " "))
for B in bases:
    R = B['x', 'y']; x, y = R.gens()
    fs = [x^2 + 3*y + 5, x, R(3), R(0)] + ([x/2 + y/3] if B in (QQ, K) else [])
    for v in values[:17]:
        print(B, "at", v, "in", v.parent())
        for f in fs:
            print("   ", show(lambda: f(v, v)), ";", show(lambda: f(v, 1)), ";", show(lambda: f.subs(y=1)), ";", show(lambda: f(1, 1)))
        if 'Polynomial' not in str(v.parent()):
            print("    subs", show(lambda: fs[0].subs(x=v)), ";", show(lambda: fs[2].subs(x=v)), ";", show(lambda: fs[3].subs(x=v)))
message(lambda: QQ['x']([1, 1/2])(GF(7)(3)))
message(lambda: QQ['x', 'y'].gen()(GF(7)(3), 1))
message(lambda: QQ['x', 'y'].gen().subs(x=GF(7)(3)))
message(lambda: ZZ['x', 'y'].gen()(GF(7)(3), 1/2))
message(lambda: ZZ['x', 'y'].gen()(GF(7)(3), GF(49, 'a').gen()).parent())
message(lambda: (QQ['x'].gen()^2 + 1/2)(ZZ['x'].quotient(ZZ['x'].gen()^3 + 2, 'w').gen()))
