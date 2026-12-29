# divmod of polynomials over polynomials; strings and lists are no operands, but // converts a string into the ring of coefficients
def show(name, g):
    try:
        print(name, *[' '.join(str(v).split()) for v in g()])
    except Exception as e:
        print(name, type(e).__name__)
F = Frac(QQ['s']); s = F.gen(); x = F['x'].gen(); t = QQ['s']['x'].gen(); u = QQ['s'].gen(); y = QQ['s,t']['x'].gen()
show(1, lambda: divmod(x/s, s*x + 1)); show(2, lambda: divmod(x^2 + 1, s*x + 1)); show(3, lambda: divmod(x, 2)); show(4, lambda: divmod(3, x))
show(5, lambda: divmod(t^2 + u, t + 1)); show(6, lambda: divmod(t, 2*t)); show(7, lambda: divmod(t, 0*t)); show(8, lambda: divmod(t, u))
show(9, lambda: divmod(y^2, y + 1)); show(10, lambda: divmod(x^2, t + 1)); show(11, lambda: divmod(QQ['x'].gen(), t + 1)); show(12, lambda: divmod(t^3 - u^3, t - u))
for name, g in (('+', lambda v: t + v), ('r+', lambda v: v + t), ('-', lambda v: t - v), ('*', lambda v: t*v), ('/', lambda v: t/v), ('//', lambda v: t//v),
                ('%', lambda v: t % v), ('divmod', lambda v: divmod(t, v))):
    for v in ('x', '1', [1, 2]):
        if name != '//' or type(v) is str:
            show('%s %r' % (name, v), lambda: [g(v)])
print(t == 'x', t != 'x', t == [0, 1], t == None, t in ['x', None, t])
