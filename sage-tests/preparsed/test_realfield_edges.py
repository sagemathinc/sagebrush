# Generated from ../test_realfield_edges.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1000 = Integer(1000); _sage_const_80 = Integer(80); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_53 = Integer(53); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5)# RealField edges as Sage's (MPFR's): nextabove/nextbelow/ulp at powers of two, 0, infinities and NaN, at 2, 3, 10 and
# 53 bits; sqrt of negatives under every rounding mode (nearest in the complex field); sqrt and log of -infinity and negatives.
def ex(y):
    if y.is_infinity() or y.is_NaN():
        return y
    s, m, e = y.sign_mantissa_exponent()
    return (s, m, e) if abs(e) > _sage_const_1000  else y.exact_rational()
def show(label, fn):
    try:
        r = fn(); print(label, '|', r, *(['| real'] if hasattr(r, 'prec') else []))
    except Exception as e:
        print(label, '| ERR', type(e).__name__, str(e)[:_sage_const_80 ])
for p in [_sage_const_2 , _sage_const_3 , _sage_const_10 , _sage_const_53 ]:
    R = RealField(p)
    for v in [-_sage_const_1 , _sage_const_1 , -_sage_const_2 , _sage_const_2 , QQ(-_sage_const_1 )/_sage_const_2 , QQ(_sage_const_1 )/_sage_const_4 , -_sage_const_3 , _sage_const_0 , '+infinity', '-infinity', 'NaN', QQ(-_sage_const_3 )/_sage_const_4 ]:
        x = R(v)
        show(f"{p} {v} nextabove", lambda: ex(x.nextabove()))
        show(f"{p} {v} nextbelow", lambda: ex(x.nextbelow()))
        show(f"{p} {v} ulp", lambda: ex(x.ulp()))
show("ulp zero sme", lambda: RealField(_sage_const_3 )(_sage_const_0 ).ulp().sign_mantissa_exponent())
show("nextabove zero sme", lambda: RealField(_sage_const_3 )(_sage_const_0 ).nextabove().sign_mantissa_exponent())
for rnd in ['RNDN', 'RNDU', 'RNDD', 'RNDZ']:
    for p in [_sage_const_2 , _sage_const_3 , _sage_const_53 ]:
        for v in [-_sage_const_3 , -_sage_const_2 , -_sage_const_5 , QQ(-_sage_const_1 )/_sage_const_3 ]:
            show(f"{rnd} {p} {v} sqrt", lambda: (lambda z: (z.real().exact_rational(), z.imag().exact_rational(), z.parent()))(RealField(p, rnd=rnd)(v).sqrt()))
for p in [_sage_const_3 , _sage_const_53 ]:
    for v in ['-infinity', '+infinity', -_sage_const_1 , -_sage_const_2 , QQ(-_sage_const_1 )/_sage_const_2 , _sage_const_0 ]:
        show(f"{p} {v} sqrt", lambda: RealField(p)(v).sqrt())
        show(f"{p} {v} log", lambda: RealField(p)(v).log())