import warnings; warnings.formatwarning = lambda m, c, *a, **k: f"{c.__name__}: {m}\n"
def out(name, f):
    try: r = f(); print(name, "|", r, "|", [parent(v) for v in r] if isinstance(r, (tuple, list)) else parent(r))
    except Exception as e: print(name, "|", type(e).__name__)
# subresultants over fields without a degree, and over a relative field
for F in (AA, QQbar, QuadraticField(2, 'a').extension(QQ['t'].gen()^2 - 3, 'b'), GF(9, 'c')):
    x = F['x'].gen()
    for f, g in ((x^2 + 1, x), (x^3 + 2*x + 1, x^2 + 1), (x^4 + x + 1, x^2 + 3), (x^2 + 1, x^2 + 1)):
        out("%s: %s, %s" % (F, f, g), lambda: f.subresultants(g))
# a resultant stays in the receiver's extension field
for m in (4, 8, 16, 2, 9):
    for n in (4, 8, 16, 2, 9):
        a, b = GF(m, 'z%d' % m if m != 2 else 'x')['x'].gen(), GF(n, 'z%d' % n if n != 2 else 'x')['x'].gen()
        out("GF(%d), GF(%d) resultant" % (m, n), lambda: a.resultant(b + 1))
        a, b = GF(m)['x'].gen(), GF(n)['x'].gen()
        out("GF(%d), GF(%d) unnamed resultant" % (m, n), lambda: a.resultant(b + 1))
# xgcd with a scalar, on either side: a rational has parent QQ, integral or not
x = ZZ['x'].gen(); y = QQ['x'].gen()
for s in (QQ(3), QQ(0), QQ(1), 1/2, 3, 0, -2, QQ(-4)):
    for f in (x^2 + 1, 2*x, x, 4*x^2 + 2, x - x, x - x + 6, y^2 + 1, 2*y, y - y, y - y + 6):
        out("xgcd(%s in %s, %s in %s)" % (s, parent(s), f, parent(f)), lambda: xgcd(s, f))
        out("xgcd(%s in %s, %s in %s)" % (f, parent(f), s, parent(s)), lambda: xgcd(f, s))
        out("(%s in %s).xgcd(%s in %s)" % (f, parent(f), s, parent(s)), lambda: f.xgcd(s))
g = GF(7)['x'].gen()
for s in (QQ(3), 1/2, 3, 0, GF(7)(3)):
    out("xgcd(%s in %s, g^2 + 1)" % (s, parent(s)), lambda: xgcd(s, g^2 + 1)); out("xgcd(g^2 + 1, %s in %s)" % (s, parent(s)), lambda: xgcd(g^2 + 1, s))
# a common factor, up to the whole polynomial
for f, h in ((2*y + 1, 2*y + 1), (y^2 - 1, 3*y - 3), (y/3 + 1/5, (y/3 + 1/5)*(y - 1/7)), ((y + 1/2)^3, (y + 1/2)^2*(3*y - 1))):
    out("(%s).xgcd(%s)" % (f, h), lambda: f.xgcd(h))
