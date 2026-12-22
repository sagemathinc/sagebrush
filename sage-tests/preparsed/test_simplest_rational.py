# Generated from ../test_simplest_rational.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_1en20 = RealNumber('1e-20'); _sage_const_1e23 = RealNumber('1e23'); _sage_const_1e25 = RealNumber('1e25'); _sage_const_1e29 = RealNumber('1e29'); _sage_const_24 = Integer(24); _sage_const_53 = Integer(53); _sage_const_80 = Integer(80); _sage_const_200 = Integer(200); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_0p1 = RealNumber('0.1'); _sage_const_210 = Integer(210); _sage_const_8 = Integer(8); _sage_const_12 = Integer(12); _sage_const_5 = Integer(5); _sage_const_31 = Integer(31); _sage_const_32 = Integer(32); _sage_const_17 = Integer(17); _sage_const_16 = Integer(16); _sage_const_16385 = Integer(16385); _sage_const_1200 = Integer(1200); _sage_const_54 = Integer(54); _sage_const_1253 = Integer(1253); _sage_const_3p32306998946229e35 = RealNumber('3.32306998946229e35'); _sage_const_118 = Integer(118); _sage_const_3p602879701896397e16 = RealNumber('3.602879701896397e16'); _sage_const_7p450580596923828en9 = RealNumber('7.450580596923828e-9'); _sage_const_7p73712524553362671811953e25 = RealNumber('7.73712524553362671811953e25'); _sage_const_86 = Integer(86); _sage_const_9p90352031428304219919299e27 = RealNumber('9.90352031428304219919299e27'); _sage_const_93 = Integer(93); _sage_const_10 = Integer(10); _sage_const_62 = Integer(62)# Sage 10.10: least denominator, then least absolute numerator.
q = RR(_sage_const_0 ).simplest_rational()
print(q, q.parent(), hasattr(RDF(_sage_const_0 ), 'simplest_rational'), hasattr(CDF(_sage_const_0 ), 'simplest_rational'))
print(RR(_sage_const_2 ).sqrt().simplest_rational(), RR(_sage_const_1en20 ).simplest_rational(), RR('1e-20').simplest_rational())
# A decimal literal can move the interval centre by half a step at p + 1 bits.
print([RR(x).simplest_rational() for x in (_sage_const_1e23 , -_sage_const_1e23 , _sage_const_1e25 , -_sage_const_1e25 , _sage_const_1e29 , -_sage_const_1e29 )])
for p in (_sage_const_24 , _sage_const_53 , _sage_const_80 , _sage_const_200 ):
    R = RealField(p)
    qs = [R(x).simplest_rational() for x in (_sage_const_0 , '-0', _sage_const_1 , -_sage_const_1 , _sage_const_1 /_sage_const_3 , -_sage_const_1 /_sage_const_3 , _sage_const_0p1 , -_sage_const_0p1 , _sage_const_2 **_sage_const_210 , -_sage_const_2 **-_sage_const_210 )]
    print(p, qs, all(q.parent() is QQ for q in qs))
    # One step either side of 1, with different spacings.
    print([R(x).simplest_rational() for x in (_sage_const_1  - _sage_const_2 **-p, _sage_const_1  + _sage_const_2 **(_sage_const_1 -p))])
    for s in ('nan', 'inf', '-inf'):
        try:
            print(R(s).simplest_rational())
        except Exception as e:
            print(s, type(e).__name__, str(e))

# Even and odd significands admit and exclude the halfway integer.
# QQ(x) keeps integral x, while simplest_rational searches the whole interval.
for rnd in ('RNDN', 'RNDD', 'RNDU', 'RNDZ', 'RNDA'):
    R = RealField(_sage_const_2 , rnd=rnd)
    print(rnd, [R(x).simplest_rational() for x in (_sage_const_8 , _sage_const_12 , _sage_const_24 , -_sage_const_8 , -_sage_const_12 , -_sage_const_24 )], QQ(R(_sage_const_8 )))
    R = RealField(_sage_const_5 , rnd=rnd)
    print([R(x).simplest_rational() for x in (_sage_const_31 /_sage_const_32 , -_sage_const_31 /_sage_const_32 , _sage_const_17 /_sage_const_16 , -_sage_const_17 /_sage_const_16 )])
print([RealField(_sage_const_1 )(x).simplest_rational() for x in (_sage_const_8 , -_sage_const_8 )])
print(RealField(_sage_const_16385 )(_sage_const_1 /_sage_const_3 ).simplest_rational())

# RR beyond the double range, compared exactly without printing huge integers.
print(RR(_sage_const_2 **_sage_const_1200 ).simplest_rational() == _sage_const_2 **_sage_const_1200  - _sage_const_2 **(_sage_const_1200 -_sage_const_54 ))
print(RR(_sage_const_2 **-_sage_const_1200 ).simplest_rational() == _sage_const_1  / (_sage_const_2 **_sage_const_1253  // (_sage_const_2 **_sage_const_53  + _sage_const_1 ) + _sage_const_1 ))

# At a power of two, the p+1 bit centre can shift into either spacing.
print(RR(_sage_const_3p32306998946229e35 ).simplest_rational() - _sage_const_2 **_sage_const_118 , RR(-_sage_const_3p32306998946229e35 ).simplest_rational() + _sage_const_2 **_sage_const_118 )
print([x.simplest_rational() for x in (_sage_const_3p602879701896397e16 , -_sage_const_3p602879701896397e16 , _sage_const_7p450580596923828en9 , -_sage_const_7p450580596923828en9 )])
for rnd in ('RNDN', 'RNDD', 'RNDU', 'RNDZ', 'RNDA'):
    R = RealField(_sage_const_80 , rnd=rnd)
    print(rnd, [R(x).simplest_rational() - _sage_const_2 **k for x, k in ((_sage_const_7p73712524553362671811953e25 , _sage_const_86 ), (_sage_const_9p90352031428304219919299e27 , _sage_const_93 ))])

# Directed underflow followed by a shift back into the normal range.
R = RealField(_sage_const_10 , rnd='RNDU')
k = (_sage_const_2 **_sage_const_62 )
x = (R(_sage_const_1 ) >> (k+_sage_const_1 )) << (k+_sage_const_5 )
print(x == R(_sage_const_32 ), x.simplest_rational(), R(_sage_const_32 ).simplest_rational())