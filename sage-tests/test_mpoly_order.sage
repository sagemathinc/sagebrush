# The order of polynomials in several variables (<, sorted) and of their fractions: the first term that differs
# decides, by the sign of its coefficient if one side only has it.
for B in (ZZ, QQ, GF(2), GF(7), GF(101), GF(2^31 - 1), Zmod(4), Zmod(6), Zmod(7)):
    for o in ('degrevlex', 'lex', 'neglex'):
        R = PolynomialRing(B, 'x,y', order=o)
        x, y = R.gens()
        L = [R(0), R(1), R(3), R(-1), x, -x, y, -y, x + y, x - y, -x + y, -x - y, x^2 - 1, x^2 + 1, -x^2 + y, x*y,
             3*x + 5, -4*x + 5, x + 2*y + 3, x + 2*y - 3, -3*x, 2*x, 5*x]
        print(B, o, "".join("<" if a < b else "=" if a == b else ">" for a in L for b in L))
        if B in (ZZ, QQ):  # (over a residue ring the order is cyclic, 0 < -x < x < 0: no sorted list)
            print(sorted(L))
for B in (GF(9, 'a'), QuadraticField(2, 'a')):
    R = PolynomialRing(B, 'x,y')
    x, y = R.gens()
    a = B.gen()
    L = [R(0), x, -x, a*x, x + y, a*x - y]
    print(B, "".join("<" if p < q else "=" if p == q else ">" for p in L for q in L))


def compare(p, q):
    out = []
    for f in (lambda: p < q, lambda: p <= q, lambda: p > q, lambda: p >= q):
        try:
            out.append(str(f()))
        except TypeError:
            out.append("TypeError")
    return " ".join(out)


R = QQ['x,y']
x, y = R.gens()
zx, zy = ZZ['x,y'].gens()
fx, fy = GF(7)['x,y'].gens()
L = [x, x/y, y/x, -x/y, zx/zy, fx/fy, (fx + 3)/(2*fy + 1), 1/2, 3, zx, fx, 1/(y + 1)]
for p in L:
    for q in L:
        print(p, "|", q, "|", compare(p, q))
