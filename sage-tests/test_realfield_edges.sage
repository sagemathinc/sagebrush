# RealField edges as Sage's (MPFR's): nextabove/nextbelow/ulp at powers of two, 0, infinities and NaN, at 2, 3, 10 and
# 53 bits; sqrt of negatives under every rounding mode (nearest in the complex field); sqrt and log of -infinity and negatives.
def ex(y):
    if y.is_infinity() or y.is_NaN():
        return y
    s, m, e = y.sign_mantissa_exponent()
    return (s, m, e) if abs(e) > 1000 else y.exact_rational()
def show(label, fn):
    try:
        r = fn(); print(label, '|', r, *(['| real'] if hasattr(r, 'prec') else []))
    except Exception as e:
        print(label, '| ERR', type(e).__name__, str(e)[:80])
for p in [2, 3, 10, 53]:
    R = RealField(p)
    for v in [-1, 1, -2, 2, QQ(-1)/2, QQ(1)/4, -3, 0, '+infinity', '-infinity', 'NaN', QQ(-3)/4]:
        x = R(v)
        show(f"{p} {v} nextabove", lambda: ex(x.nextabove()))
        show(f"{p} {v} nextbelow", lambda: ex(x.nextbelow()))
        show(f"{p} {v} ulp", lambda: ex(x.ulp()))
show("ulp zero sme", lambda: RealField(3)(0).ulp().sign_mantissa_exponent())
show("nextabove zero sme", lambda: RealField(3)(0).nextabove().sign_mantissa_exponent())
for rnd in ['RNDN', 'RNDU', 'RNDD', 'RNDZ']:
    for p in [2, 3, 53]:
        for v in [-3, -2, -5, QQ(-1)/3]:
            show(f"{rnd} {p} {v} sqrt", lambda: (lambda z: (z.real().exact_rational(), z.imag().exact_rational(), z.parent()))(RealField(p, rnd=rnd)(v).sqrt()))
for p in [3, 53]:
    for v in ['-infinity', '+infinity', -1, -2, QQ(-1)/2, 0]:
        show(f"{p} {v} sqrt", lambda: RealField(p)(v).sqrt())
        show(f"{p} {v} log", lambda: RealField(p)(v).log())
