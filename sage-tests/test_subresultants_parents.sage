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
