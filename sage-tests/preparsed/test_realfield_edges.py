# Generated from ../test_realfield_edges.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1000 = Integer(1000); _sage_const_80 = Integer(80); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_10 = Integer(10); _sage_const_53 = Integer(53); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_100 = Integer(100); _sage_const_8 = Integer(8); _sage_const_1p5 = RealNumber('1.5'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_1p0 = RealNumber('1.0'); _sage_const_2p0 = RealNumber('2.0')# RealField edges as Sage's (MPFR's): nextabove/nextbelow/ulp at powers of two, 0, infinities and NaN, at 2, 3, 10 and
# 53 bits; sqrt of negatives under every rounding mode (nearest in the complex field); sqrt and log of -infinity and negatives.
def ex(y):
    if y.is_infinity() or y.is_NaN():
        return y
    s, m, e = y.sign_mantissa_exponent()
    return (s, m, e) if abs(e) > _sage_const_1000  else y.exact_rational()
def show(label, fn):
    try:
        r = fn(); print(label, '|', r)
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
for p in [_sage_const_3 , _sage_const_10 , _sage_const_53 , _sage_const_100 ]:
    mn = RealField(p)(_sage_const_0 ).nextabove()
    show(f"{p} mn.ulp == mn", lambda: mn.ulp() == mn)
    show(f"{p} (mn*2^5).ulp == mn", lambda: (mn*_sage_const_2 **_sage_const_5 ).ulp() == mn)
    show(f"{p} (mn*2^(p+3)).ulp", lambda: (mn*_sage_const_2 **(p+_sage_const_3 )).ulp() == mn*_sage_const_2 **_sage_const_4 )
    show(f"{p} (-mn).ulp == mn", lambda: (-mn).ulp() == mn)
    for rnd in ['RNDU', 'RNDD', 'RNDZ']:
        m2 = RealField(p, rnd=rnd)(_sage_const_0 ).nextabove()
        show(f"{p} {rnd} (m2*2^3).ulp sme", lambda: (m2*_sage_const_2 **_sage_const_3 ).ulp().sign_mantissa_exponent())
for v in ['+infinity', '-infinity', 'NaN']:
    for p in [_sage_const_3 , _sage_const_53 ]:
        show(f"{p} {v} sme", lambda: RealField(p)(v).sign_mantissa_exponent())
show("RR(-8).log(2)", lambda: RR(-_sage_const_8 ).log(_sage_const_2 ))
show("R100(-inf).log(2)", lambda: RealField(_sage_const_100 )('-infinity').log(_sage_const_2 ))
show("R3(-8).log(2)", lambda: RealField(_sage_const_3 )(-_sage_const_8 ).log(_sage_const_2 ))
show("RR inf ispos", lambda: (RR('+infinity').is_positive_infinity(), RR('-infinity').is_negative_infinity(), RR(_sage_const_1 ).is_positive_infinity()))
show("RR(-1).sqrt()==CC(0,1)", lambda: RR(-_sage_const_1 ).sqrt() == CC(_sage_const_0 , _sage_const_1 ))
show("RR(-1).sqrt()+CC(1,0)", lambda: RR(-_sage_const_1 ).sqrt() + CC(_sage_const_1 , _sage_const_0 ))
show("RR(-1).sqrt()==I", lambda: RR(-_sage_const_1 ).sqrt() == I)
show("abs(RR(-4).sqrt())", lambda: abs(RR(-_sage_const_4 ).sqrt()))
show("RR(-2).log()==CC(-2).log()", lambda: RR(-_sage_const_2 ).log() == CC(-_sage_const_2 ).log())
show("RR(-inf).sqrt()", lambda: RR('-infinity').sqrt())
show("RR(-inf).log()", lambda: RR('-infinity').log())
show("parent RR(-1).sqrt()", lambda: RR(-_sage_const_1 ).sqrt().parent())
show("parent R53U(-1).sqrt()", lambda: RealField(_sage_const_53 , rnd='RNDU')(-_sage_const_1 ).sqrt().parent())
show("R53U(-3).sqrt()==CC(0,3).sqrt()", lambda: RealField(_sage_const_53 , rnd='RNDU')(-_sage_const_3 ).sqrt())
for z in [CC(_sage_const_0 ), CC(-_sage_const_2 ), CC(_sage_const_1 ,_sage_const_1 ), CC(-_sage_const_1 ,_sage_const_0 ), CC(_sage_const_0 ,-_sage_const_1 )]:
    r = z.log(); print(z, '|', r, '|', r.parent())
print(CC(_sage_const_0 ,_sage_const_1 ) == I, CC(_sage_const_1 ,_sage_const_0 ) == _sage_const_1 , CC(_sage_const_2 ,_sage_const_0 ) == sqrt(_sage_const_4 ), CC(_sage_const_1p5 ) == x if False else '', abs(CC(_sage_const_3 ,_sage_const_4 )), abs(CC(_sage_const_3 ,_sage_const_4 )).parent())
for tag, f in [("CC(0,1)==I", lambda: CC(_sage_const_0 ,_sage_const_1 ) == I), ("CC(1,2)==1+2*I", lambda: CC(_sage_const_1 ,_sage_const_2 ) == _sage_const_1  + _sage_const_2 *I), ("CC(0,2)==2*I", lambda: CC(_sage_const_0 ,_sage_const_2 ) == _sage_const_2 *I), ("CC(0,1)==I/2", lambda: CC(_sage_const_0 ,_sage_const_1 ) == I/_sage_const_2 ),
               ("CC(2)==pi", lambda: CC(_sage_const_2 ) == pi), ("CC(1)==SR(1)", lambda: CC(_sage_const_1 ) == SR(_sage_const_1 )), ("bool(CC(pi)==pi)", lambda: bool(CC(pi) == pi)), ("CC(0,1)!=I", lambda: CC(_sage_const_0 ,_sage_const_1 ) != I),
               ("CC(1)==1", lambda: CC(_sage_const_1 ) == _sage_const_1 ), ("CC(0.5)==1/2", lambda: CC(_sage_const_0p5 ) == _sage_const_1 /_sage_const_2 ), ("CC(1)==sqrt(2)", lambda: CC(_sage_const_1 ) == sqrt(_sage_const_2 )),
               ("CC(2).log(2)", lambda: CC(_sage_const_2 ).log(_sage_const_2 )), ("CC(-8).log(2)", lambda: CC(-_sage_const_8 ).log(_sage_const_2 )), ("CC(-0.0).log()", lambda: CC(-_sage_const_0p0 ).log()), ("CC(0,-0.0).log()", lambda: CC(_sage_const_0 , -_sage_const_0p0 ).log()), ("CC(-0.0,-0.0).log()", lambda: CC(-_sage_const_0p0 ,-_sage_const_0p0 ).log()),
               ("RR(-1).log(e)", lambda: RR(-_sage_const_1 ).log(e)), ("RR(-1).log(2)", lambda: RR(-_sage_const_1 ).log(_sage_const_2 )), ("RR(-1).log(10)", lambda: RR(-_sage_const_1 ).log(_sage_const_10 )), ("RR(-1).log(RR(2))", lambda: RR(-_sage_const_1 ).log(RR(_sage_const_2 ))), ("RR(8).log(e)", lambda: RR(_sage_const_8 ).log(e))]:
    show(tag, f)
# CC == a symbolic number: True or False for the non-real numbers Sage keeps outside SR (1.0*I, either order), a relation
# for any other (its sides shown, which hold the CC value as it is)
t = SR.var('t')
def kind(r):
    return repr(r) if isinstance(r, bool) else 'relation %s, %s' % (r.lhs(), r.rhs())
for tag, f in [("I==CC(0,1)", lambda: I == CC(_sage_const_0 ,_sage_const_1 )), ("I!=CC(0,1)", lambda: I != CC(_sage_const_0 ,_sage_const_1 )), ("CC(0,1)==1.0*I", lambda: CC(_sage_const_0 ,_sage_const_1 ) == _sage_const_1p0 *I), ("CC(1,1)==I+1.0", lambda: CC(_sage_const_1 ,_sage_const_1 ) == I + _sage_const_1p0 ),
               ("CC(2)!=pi", lambda: CC(_sage_const_2 ) != pi), ("CC(0,1)==t", lambda: CC(_sage_const_0 ,_sage_const_1 ) == t), ("CC(0,1)!=t", lambda: CC(_sage_const_0 ,_sage_const_1 ) != t),
               ("C100(0,1)==I", lambda: ComplexField(_sage_const_100 )(_sage_const_0 ,_sage_const_1 ) == I)]:
    show(tag, lambda: kind(f()))
# a logarithm's base is a real number, a symbolic one converted by its printed form; the quotient is part by part
for tag, f in [("CC(2).log(-1)", lambda: CC(_sage_const_2 ).log(-_sage_const_1 )), ("CC(2).log(I)", lambda: CC(_sage_const_2 ).log(I)), ("CC(2).log(CC(1,1))", lambda: CC(_sage_const_2 ).log(CC(_sage_const_1 ,_sage_const_1 ))), ("CC(2).log(e)", lambda: CC(_sage_const_2 ).log(e)),
               ("CC(2).log(sqrt(2))", lambda: CC(_sage_const_2 ).log(sqrt(_sage_const_2 ))), ("CC(2).log(SR(2))", lambda: CC(_sage_const_2 ).log(SR(_sage_const_2 ))), ("CC(2).log(SR(2.0))", lambda: CC(_sage_const_2 ).log(SR(_sage_const_2p0 ))), ("CC(2).log(1/2)", lambda: CC(_sage_const_2 ).log(_sage_const_1 /_sage_const_2 )),
               ("CC(2).log(0)", lambda: CC(_sage_const_2 ).log(_sage_const_0 )), ("CC(2).log(1)", lambda: CC(_sage_const_2 ).log(_sage_const_1 )), ("CC(2).log(oo)", lambda: CC(_sage_const_2 ).log(oo)), ("CC(2).log(-0.0)", lambda: CC(_sage_const_2 ).log(-_sage_const_0p0 )), ("CC(2).log('2')", lambda: CC(_sage_const_2 ).log('2')),
               ("CC(0).log(2)", lambda: CC(_sage_const_0 ).log(_sage_const_2 )), ("CC(-0.0).log(2)", lambda: CC(-_sage_const_0p0 ).log(_sage_const_2 )), ("CC(0).log(1)", lambda: CC(_sage_const_0 ).log(_sage_const_1 )), ("CC(0).log(0)", lambda: CC(_sage_const_0 ).log(_sage_const_0 )), ("CC(-1).log(1)", lambda: CC(-_sage_const_1 ).log(_sage_const_1 )), ("CC(-1).log(0)", lambda: CC(-_sage_const_1 ).log(_sage_const_0 )),
               ("RR(-1).log(SR(2))", lambda: RR(-_sage_const_1 ).log(SR(_sage_const_2 ))), ("RR(-1).log(SR(2.0))", lambda: RR(-_sage_const_1 ).log(SR(_sage_const_2p0 ))), ("RR(-1).log(SR(1/2))", lambda: RR(-_sage_const_1 ).log(SR(_sage_const_1 /_sage_const_2 ))), ("RR(-1).log(sqrt(2))", lambda: RR(-_sage_const_1 ).log(sqrt(_sage_const_2 ))),
               ("RR(-1).log(pi)", lambda: RR(-_sage_const_1 ).log(pi)), ("RR(-1).log(t)", lambda: RR(-_sage_const_1 ).log(t)), ("RR(2).log(sqrt(2))", lambda: RR(_sage_const_2 ).log(sqrt(_sage_const_2 ))), ("RR(-inf).log(SR(2))", lambda: RR('-infinity').log(SR(_sage_const_2 )))]:
    show(tag, f)