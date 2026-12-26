# Generated from ../test_complex_python_powers.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_20 = Integer(20); _sage_const_53 = Integer(53); _sage_const_64 = Integer(64); _sage_const_100 = Integer(100); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_p3 = RealNumber('.3'); _sage_const_0 = Integer(0); _sage_const_p1 = RealNumber('.1'); _sage_const_0p0 = RealNumber('0.0'); _sage_const_1p6 = RealNumber('1.6'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4); _sage_const_96 = Integer(96); _sage_const_10 = Integer(10); _sage_const_10p0 = RealNumber('10.0'); _sage_const_30 = Integer(30); _sage_const_9 = Integer(9); _sage_const_5 = Integer(5); _sage_const_33 = Integer(33); _sage_const_35p63526140508429 = RealNumber('35.63526140508429'); _sage_const_9753 = Integer(9753); _sage_const_6984 = Integer(6984); _sage_const_150 = Integer(150); _sage_const_52 = Integer(52)# Python numbers to complex powers, powers to I, the logarithm to base 10 in
# fields of 1 and 2 bits and to a negative base, floor and ceil on the real axis.
def show(label, f):
    try:
        v = f()
        print(label, "->", v, "|", v.parent() if hasattr(v, "parent") else type(v).__name__)
    except Exception as e:
        print(label, "!!", type(e).__name__)
class F(float):
    pass
for p in (_sage_const_2 , _sage_const_20 , _sage_const_53 , _sage_const_64 , _sage_const_100 ):
    C = ComplexField(p)
    z = C(_sage_const_1 /_sage_const_3 , _sage_const_2 /_sage_const_7 )
    for a in (float(_sage_const_p3 ), float(-_sage_const_p3 ), float(_sage_const_0 ), float('nan'), complex(_sage_const_p3 , _sage_const_p1 ), complex(-_sage_const_2 , _sage_const_0 ), complex(-_sage_const_1 , -_sage_const_0p0 ), F(_sage_const_p3 )):
        show("%s %s^z" % (p, a), lambda: a**z)
    show("%s z^complex" % p, lambda: z**complex(_sage_const_p3 , _sage_const_p1 ))
    for a in (_sage_const_1p6 , _sage_const_2p5 , -_sage_const_1p6 , _sage_const_7 , _sage_const_0 ):
        show("%s floor, ceil of %s" % (p, a), lambda: (floor(C(a)), ceil(C(a)), parent(floor(C(a))), parent(ceil(C(a)))))
for p in (_sage_const_1 , _sage_const_2 , _sage_const_3 ):
    for rnd in ("RNDN", "RNDU", "RNDD", "RNDZ"):
        R = RealField(p, rnd=rnd)
        for a in (_sage_const_1 /_sage_const_2 , _sage_const_3 /_sage_const_8 , _sage_const_4 , _sage_const_96 , _sage_const_0 ):
            show("%s %s log10 of %s" % (p, rnd, a), lambda: [R(a).log10()] + [R(a).log(b) for b in (_sage_const_10 , _sage_const_10p0 , _sage_const_10 /_sage_const_1 , RDF(_sage_const_10 ), RealField(_sage_const_100 )(_sage_const_10 ), SR(_sage_const_10 ), _sage_const_10  + _sage_const_10 **-_sage_const_30 , _sage_const_9 , _sage_const_7 /_sage_const_3 )])
    show("%s log10 of -1/2" % p, lambda: [RealField(p)(-_sage_const_1 /_sage_const_2 ).log10(), ComplexField(p)(_sage_const_1 /_sage_const_2 , _sage_const_1 ).log(_sage_const_10 )])
for z in (CC(-_sage_const_2 , _sage_const_5 ), ComplexField(_sage_const_100 )(-_sage_const_2 , _sage_const_5 ), ComplexField(_sage_const_30 )(_sage_const_1 /_sage_const_3 , _sage_const_2 /_sage_const_7 ), CC(-_sage_const_3 ), CC(_sage_const_0 )):
    show("%s^I" % z, lambda: [z**I, z**(_sage_const_2 *I + _sage_const_1 ), z**(_sage_const_1 /_sage_const_3  - I/_sage_const_7 )])
for z in (CC(-_sage_const_7 , -_sage_const_33 /_sage_const_10 ), ComplexField(_sage_const_3 )(_sage_const_35p63526140508429 , -_sage_const_9753 /_sage_const_6984 ), ComplexField(_sage_const_100 )(_sage_const_2 , _sage_const_1 ), CC(-_sage_const_5 ), ComplexField(_sage_const_100 )(-_sage_const_5 ), CC(_sage_const_5 )):
    for b in (RealField(_sage_const_150 )(-_sage_const_1  + _sage_const_2 **-_sage_const_52 ), RDF(-_sage_const_2 ), RR(-_sage_const_7 ), RealField(_sage_const_30 )(-_sage_const_3 ), RealField(_sage_const_100 )(-_sage_const_1 /_sage_const_3 ), RR(-_sage_const_1 )):
        show("log(%s, %s)" % (z, b), lambda: log(z, b))