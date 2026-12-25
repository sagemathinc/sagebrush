# Fractions of polynomials over exact rings with real numbers, polynomials and fractions over real fields: in the
# fraction field over the real field, never with the real number read as an exact one.
def show(s, f):
    try: r = f(); print(s, '|', r, '|', parent(r))
    except Exception as e: print(s, '|', type(e).__name__)
ops = [('+', lambda a, b: a + b), ('-', lambda a, b: a - b), ('*', lambda a, b: a*b), ('/', lambda a, b: a/b), ('==', lambda a, b: a == b)]
for B in [ZZ, QQ, AA, GF(5)]:
    x = B['x'].gen(); f = (x + 1)/(x + 2)
    for E in [RR, RealField(20), RealField(100)]:
        X = E['x'].gen(); y = E['y'].gen()
        for n, h in [('g', lambda: X/(X + E(3))), ('1/X', lambda: 1/X), ('c', lambda: E(3/2)), ('X', lambda: X), ('1', lambda: E(1)), ('1/y', lambda: 1/y)]:
            for op, k in ops:
                show('%s %s f %s %s' % (B, E, op, n), lambda: k(f, h())); show('%s %s %s %s f' % (B, E, n, op), lambda: k(h(), f))
