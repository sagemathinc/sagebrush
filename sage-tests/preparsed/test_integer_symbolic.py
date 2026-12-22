# Generated from ../test_integer_symbolic.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_10 = Integer(10); _sage_const_11 = Integer(11); _sage_const_12 = Integer(12); _sage_const_243 = Integer(243); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_40 = Integer(40); _sage_const_1000 = Integer(1000); _sage_const_20 = Integer(20); _sage_const_8p0 = RealNumber('8.0'); _sage_const_163 = Integer(163); _sage_const_300 = Integer(300); _sage_const_100 = Integer(100); _sage_const_7p0 = RealNumber('7.0'); _sage_const_5p0 = RealNumber('5.0')# Integers from exact symbolic constants (Sage 10.10).  The inputs Sage refuses
# and Sagebrush proves are in test_integer_symbolic.deviations.md.
def show(label, f):
    try:
        v = f()
        print(label, "->", v)
    except Exception as e:
        print(label, "!!", type(e).__name__)

# k from log(b^k)/log(b)
powers = {_sage_const_2 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 , _sage_const_11 , _sage_const_12 ],
          _sage_const_3 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 , _sage_const_11 , _sage_const_12 ],
          _sage_const_4 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 , _sage_const_11 , _sage_const_12 ],
          _sage_const_5 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 , _sage_const_11 , _sage_const_12 ],
          _sage_const_6 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 , _sage_const_11 ],
          _sage_const_7 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 ],
          _sage_const_8 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 , _sage_const_10 ],
          _sage_const_9 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 ],
          _sage_const_10 : [_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 , _sage_const_5 , _sage_const_6 , _sage_const_7 , _sage_const_8 , _sage_const_9 ],
          _sage_const_11 : [_sage_const_1 ],
          _sage_const_12 : [_sage_const_1 ]}
for b in sorted(powers):
    print(b, [Integer(log(b**k)/log(b)) == k for k in powers[b]])

show("Integer(4*sinh(log(2)))", lambda: Integer(_sage_const_4 *sinh(log(_sage_const_2 ))))
show("Integer(4*cosh(log(2)))", lambda: Integer(_sage_const_4 *cosh(log(_sage_const_2 ))))
show("Integer(5*tanh(log(2)))", lambda: Integer(_sage_const_5 *tanh(log(_sage_const_2 ))))
show("Integer(5*tanh(log(3)))", lambda: Integer(_sage_const_5 *tanh(log(_sage_const_3 ))))
show("DihedralGroup(log(243)/log(3)).order()", lambda: DihedralGroup(log(_sage_const_243 )/log(_sage_const_3 )).order())
show("ZZ(log(243)/log(3))", lambda: ZZ(log(_sage_const_243 )/log(_sage_const_3 )))
show("ZZ(SR(2.0))", lambda: ZZ(SR(_sage_const_2p0 )))
show("Integer(SR(2.5))", lambda: Integer(SR(_sage_const_2p5 )))
show("Integer(3*log(4)/log(8))", lambda: Integer(_sage_const_3 *log(_sage_const_4 )/log(_sage_const_8 )))
show("Integer(log(4)/log(8))", lambda: Integer(log(_sage_const_4 )/log(_sage_const_8 )))
show("Integer(log(10)/log(3))", lambda: Integer(log(_sage_const_10 )/log(_sage_const_3 )))
show("Integer(log(3^40+1)/log(3))", lambda: Integer(log(_sage_const_3 **_sage_const_40 +_sage_const_1 )/log(_sage_const_3 )))
show("Integer(log(2^1000+1)/log(2))", lambda: Integer(log(_sage_const_2 **_sage_const_1000 +_sage_const_1 )/log(_sage_const_2 )))
show("Integer(-log(243)/log(3))", lambda: Integer(-log(_sage_const_243 )/log(_sage_const_3 )))
show("Integer(log(243)/log(3)+1)", lambda: Integer(log(_sage_const_243 )/log(_sage_const_3 )+_sage_const_1 ))
show("Integer(10^20*log(243)/log(3))", lambda: Integer(_sage_const_10 **_sage_const_20 *log(_sage_const_243 )/log(_sage_const_3 )))
show("Integer(2^(log(5)/log(2)))", lambda: Integer(_sage_const_2 **(log(_sage_const_5 )/log(_sage_const_2 ))))
show("Integer(exp(2*log(5)))", lambda: Integer(exp(_sage_const_2 *log(_sage_const_5 ))))
show("Integer(log(8.0)/log(2))", lambda: Integer(log(_sage_const_8p0 )/log(_sage_const_2 )))
show("Integer(pi*10^20)", lambda: Integer(pi*_sage_const_10 **_sage_const_20 ))
show("Integer(exp(pi*sqrt(163)))", lambda: Integer(exp(pi*sqrt(_sage_const_163 ))))
show("Integer(3+exp(SR(-300)))", lambda: Integer(_sage_const_3 +exp(SR(-_sage_const_300 ))))
show("Integer(tanh(SR(100)))", lambda: Integer(tanh(SR(_sage_const_100 ))))
show("Integer(euler_gamma)", lambda: Integer(euler_gamma))
show("Integer(I)", lambda: Integer(I))
show("Integer(SR(oo))", lambda: Integer(SR(oo)))
show("Integer(SR(x))", lambda: Integer(SR(x)))
show("Integer(sqrt(2)*sqrt(8))", lambda: Integer(sqrt(_sage_const_2 )*sqrt(_sage_const_8 )))
show("GF(log(243)/log(3)).order()", lambda: GF(log(_sage_const_243 )/log(_sage_const_3 )).order())
show("Mod(2,6) % (log(243)/log(3)-2)", lambda: Mod(_sage_const_2 ,_sage_const_6 ) % (log(_sage_const_243 )/log(_sage_const_3 )-_sage_const_2 ))

# The order of a residue ring or finite field is decided, not truncated.
show("Zmod(log(1000)/log(10))", lambda: Zmod(log(_sage_const_1000 )/log(_sage_const_10 )))
show("Zmod(log(243)/log(3))", lambda: Zmod(log(_sage_const_243 )/log(_sage_const_3 )))
show("Zmod(pi)", lambda: Zmod(pi))
show("Zmod(sqrt(2))", lambda: Zmod(sqrt(_sage_const_2 )))
show("Zmod(SR(7)/2)", lambda: Zmod(SR(_sage_const_7 )/_sage_const_2 ))
show("Zmod(QQ(7)/2)", lambda: Zmod(QQ(_sage_const_7 )/_sage_const_2 ))
show("Zmod(2.5)", lambda: Zmod(_sage_const_2p5 ))
show("Zmod(7.0)", lambda: Zmod(_sage_const_7p0 ))
show("GF(pi)", lambda: GF(pi))
show("GF(2.5)", lambda: GF(_sage_const_2p5 ))
show("GF(5.0)", lambda: GF(_sage_const_5p0 ))
show("GF(SR(5.0))", lambda: GF(SR(_sage_const_5p0 )))