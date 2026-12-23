# Generated from ../test_integer_symbolic.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_9 = Integer(9); _sage_const_10 = Integer(10); _sage_const_11 = Integer(11); _sage_const_12 = Integer(12); _sage_const_243 = Integer(243); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_40 = Integer(40); _sage_const_1000 = Integer(1000); _sage_const_20 = Integer(20); _sage_const_8p0 = RealNumber('8.0'); _sage_const_163 = Integer(163); _sage_const_300 = Integer(300); _sage_const_100 = Integer(100); _sage_const_7p0 = RealNumber('7.0'); _sage_const_5p0 = RealNumber('5.0'); _sage_const_125 = Integer(125); _sage_const_16 = Integer(16); _sage_const_25 = Integer(25); _sage_const_256 = Integer(256); _sage_const_36 = Integer(36); _sage_const_216 = Integer(216); _sage_const_1001 = Integer(1001); _sage_const_999 = Integer(999); _sage_const_0 = Integer(0); _sage_const_1024 = Integer(1024); _sage_const_30 = Integer(30); _sage_const_60 = Integer(60); _sage_const_50 = Integer(50); _sage_const_90 = Integer(90); _sage_const_91 = Integer(91); _sage_const_64 = Integer(64); _sage_const_80 = Integer(80); _sage_const_98 = Integer(98); _sage_const_97 = Integer(97); _sage_const_70 = Integer(70); _sage_const_200 = Integer(200)# Integers from exact symbolic constants (Sage 10.10).  The inputs Sage refuses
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

# Nested forms: each decided part is replaced by its value, and values that
# are only close to an integer are refused.
def integers(rows):
    for label, f in rows:
        try:
            print(label, "->", Integer(f()))
        except Exception as e:
            print(label, "!!", type(e).__name__)

integers([
    ("(log(8)/log(2))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))),
    ("sqrt((log(8)/log(2))^2)", lambda: sqrt((log(_sage_const_8 )/log(_sage_const_2 ))**_sage_const_2 )),
    ("1/(log(8)/log(2))", lambda: _sage_const_1 /(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("ceil((log(8)/log(2))/2)", lambda: ceil((log(_sage_const_8 )/log(_sage_const_2 ))/_sage_const_2 )),
    ("sgn((log(8)/log(2))-7)", lambda: sgn((log(_sage_const_8 )/log(_sage_const_2 ))-_sage_const_7 )),
    ("factorial(log(8)/log(2))", lambda: factorial(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("sin(pi*(log(8)/log(2)))", lambda: sin(pi*(log(_sage_const_8 )/log(_sage_const_2 )))),
    ("sinh(arcsinh(log(8)/log(2)))", lambda: sinh(arcsinh(log(_sage_const_8 )/log(_sage_const_2 )))),
    ("(log(8)/log(2))+floor(e)", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))+floor(e)),
    ("(log(9)/log(3))^2", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))**_sage_const_2 ),
    ("(log(9)/log(3))^3-1", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))**_sage_const_3 -_sage_const_1 ),
    ("ceil(log(9)/log(3))", lambda: ceil(log(_sage_const_9 )/log(_sage_const_3 ))),
    ("ceil((log(9)/log(3))-1/3)", lambda: ceil((log(_sage_const_9 )/log(_sage_const_3 ))-_sage_const_1 /_sage_const_3 )),
    ("exp(log(log(9)/log(3)))", lambda: exp(log(log(_sage_const_9 )/log(_sage_const_3 )))),
    ("2^(log(9)/log(3))", lambda: _sage_const_2 **(log(_sage_const_9 )/log(_sage_const_3 ))),
    ("cos(pi*(log(9)/log(3))/2)", lambda: cos(pi*(log(_sage_const_9 )/log(_sage_const_3 ))/_sage_const_2 )),
    ("binomial(log(9)/log(3),2)", lambda: binomial(log(_sage_const_9 )/log(_sage_const_3 ),_sage_const_2 )),
    ("floor(pi*(log(9)/log(3)))", lambda: floor(pi*(log(_sage_const_9 )/log(_sage_const_3 )))),
    ("(log(243)/log(3))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))),
    ("sqrt((log(243)/log(3))^2)", lambda: sqrt((log(_sage_const_243 )/log(_sage_const_3 ))**_sage_const_2 )),
    ("1/(log(243)/log(3))", lambda: _sage_const_1 /(log(_sage_const_243 )/log(_sage_const_3 ))),
    ("ceil((log(243)/log(3))/2)", lambda: ceil((log(_sage_const_243 )/log(_sage_const_3 ))/_sage_const_2 )),
    ("sgn((log(243)/log(3))-7)", lambda: sgn((log(_sage_const_243 )/log(_sage_const_3 ))-_sage_const_7 )),
    ("factorial(log(243)/log(3))", lambda: factorial(log(_sage_const_243 )/log(_sage_const_3 ))),
    ("sin(pi*(log(243)/log(3)))", lambda: sin(pi*(log(_sage_const_243 )/log(_sage_const_3 )))),
    ("sinh(arcsinh(log(243)/log(3)))", lambda: sinh(arcsinh(log(_sage_const_243 )/log(_sage_const_3 )))),
    ("(log(243)/log(3))+floor(e)", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))+floor(e)),
    ("(log(125)/log(5))^2", lambda: (log(_sage_const_125 )/log(_sage_const_5 ))**_sage_const_2 ),
    ("(log(125)/log(5))^3-1", lambda: (log(_sage_const_125 )/log(_sage_const_5 ))**_sage_const_3 -_sage_const_1 ),
    ("ceil(log(125)/log(5))", lambda: ceil(log(_sage_const_125 )/log(_sage_const_5 ))),
    ("ceil((log(125)/log(5))-1/3)", lambda: ceil((log(_sage_const_125 )/log(_sage_const_5 ))-_sage_const_1 /_sage_const_3 )),
    ("exp(log(log(125)/log(5)))", lambda: exp(log(log(_sage_const_125 )/log(_sage_const_5 )))),
    ("2^(log(125)/log(5))", lambda: _sage_const_2 **(log(_sage_const_125 )/log(_sage_const_5 ))),
    ("cos(pi*(log(125)/log(5))/2)", lambda: cos(pi*(log(_sage_const_125 )/log(_sage_const_5 ))/_sage_const_2 )),
    ("binomial(log(125)/log(5),2)", lambda: binomial(log(_sage_const_125 )/log(_sage_const_5 ),_sage_const_2 )),
    ("floor(pi*(log(125)/log(5)))", lambda: floor(pi*(log(_sage_const_125 )/log(_sage_const_5 )))),
    ("(log(4)/log(8))", lambda: (log(_sage_const_4 )/log(_sage_const_8 ))),
    ("sqrt((log(4)/log(8))^2)", lambda: sqrt((log(_sage_const_4 )/log(_sage_const_8 ))**_sage_const_2 )),
    ("1/(log(4)/log(8))", lambda: _sage_const_1 /(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("ceil((log(4)/log(8))/2)", lambda: ceil((log(_sage_const_4 )/log(_sage_const_8 ))/_sage_const_2 )),
    ("sgn((log(4)/log(8))-7)", lambda: sgn((log(_sage_const_4 )/log(_sage_const_8 ))-_sage_const_7 )),
    ("factorial(log(4)/log(8))", lambda: factorial(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("sin(pi*(log(4)/log(8)))", lambda: sin(pi*(log(_sage_const_4 )/log(_sage_const_8 )))),
    ("sinh(arcsinh(log(4)/log(8)))", lambda: sinh(arcsinh(log(_sage_const_4 )/log(_sage_const_8 )))),
    ("(log(4)/log(8))*(sqrt(2)+1)*(sqrt(2)-1)", lambda: (log(_sage_const_4 )/log(_sage_const_8 ))*(sqrt(_sage_const_2 )+_sage_const_1 )*(sqrt(_sage_const_2 )-_sage_const_1 )),
    ("(log(4)/log(8))+floor(e)", lambda: (log(_sage_const_4 )/log(_sage_const_8 ))+floor(e)),
    ("(log(8)/log(4))^2", lambda: (log(_sage_const_8 )/log(_sage_const_4 ))**_sage_const_2 ),
    ("(log(8)/log(4))^3-1", lambda: (log(_sage_const_8 )/log(_sage_const_4 ))**_sage_const_3 -_sage_const_1 ),
    ("ceil(log(8)/log(4))", lambda: ceil(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("ceil((log(8)/log(4))-1/3)", lambda: ceil((log(_sage_const_8 )/log(_sage_const_4 ))-_sage_const_1 /_sage_const_3 )),
    ("exp(log(log(8)/log(4)))", lambda: exp(log(log(_sage_const_8 )/log(_sage_const_4 )))),
    ("2^(log(8)/log(4))", lambda: _sage_const_2 **(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("cos(pi*(log(8)/log(4))/2)", lambda: cos(pi*(log(_sage_const_8 )/log(_sage_const_4 ))/_sage_const_2 )),
    ("floor(pi*(log(8)/log(4)))", lambda: floor(pi*(log(_sage_const_8 )/log(_sage_const_4 )))),
    ("1/(log(1/8)/log(2))", lambda: _sage_const_1 /(log(_sage_const_1 /_sage_const_8 )/log(_sage_const_2 ))),
    ("ceil((log(1/8)/log(2))/2)", lambda: ceil((log(_sage_const_1 /_sage_const_8 )/log(_sage_const_2 ))/_sage_const_2 )),
    ("sgn((log(1/8)/log(2))-7)", lambda: sgn((log(_sage_const_1 /_sage_const_8 )/log(_sage_const_2 ))-_sage_const_7 )),
    ("factorial(log(1/8)/log(2))", lambda: factorial(log(_sage_const_1 /_sage_const_8 )/log(_sage_const_2 ))),
    ("(4*sinh(log(2)))^2", lambda: (_sage_const_4 *sinh(log(_sage_const_2 )))**_sage_const_2 ),
    ("(4*sinh(log(2)))^3-1", lambda: (_sage_const_4 *sinh(log(_sage_const_2 )))**_sage_const_3 -_sage_const_1 ),
    ("ceil(4*sinh(log(2)))", lambda: ceil(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("ceil((4*sinh(log(2)))-1/3)", lambda: ceil((_sage_const_4 *sinh(log(_sage_const_2 )))-_sage_const_1 /_sage_const_3 )),
    ("exp(log(4*sinh(log(2))))", lambda: exp(log(_sage_const_4 *sinh(log(_sage_const_2 ))))),
    ("2^(4*sinh(log(2)))", lambda: _sage_const_2 **(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("cos(pi*(4*sinh(log(2)))/2)", lambda: cos(pi*(_sage_const_4 *sinh(log(_sage_const_2 )))/_sage_const_2 )),
    ("binomial(4*sinh(log(2)),2)", lambda: binomial(_sage_const_4 *sinh(log(_sage_const_2 )),_sage_const_2 )),
    ("floor(pi*(4*sinh(log(2))))", lambda: floor(pi*(_sage_const_4 *sinh(log(_sage_const_2 ))))),
    ("(exp(log(7)/log(2)*log(2)))", lambda: (exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))),
    ("sqrt((exp(log(7)/log(2)*log(2)))^2)", lambda: sqrt((exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))**_sage_const_2 )),
    ("1/(exp(log(7)/log(2)*log(2)))", lambda: _sage_const_1 /(exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))),
    ("ceil((exp(log(7)/log(2)*log(2)))/2)", lambda: ceil((exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))/_sage_const_2 )),
    ("sgn((exp(log(7)/log(2)*log(2)))-7)", lambda: sgn((exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))-_sage_const_7 )),
    ("factorial(exp(log(7)/log(2)*log(2)))", lambda: factorial(exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))),
    ("sin(pi*(exp(log(7)/log(2)*log(2))))", lambda: sin(pi*(exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 ))))),
    ("sinh(arcsinh(exp(log(7)/log(2)*log(2))))", lambda: sinh(arcsinh(exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 ))))),
    ("(exp(log(7)/log(2)*log(2)))+floor(e)", lambda: (exp(log(_sage_const_7 )/log(_sage_const_2 )*log(_sage_const_2 )))+floor(e)),
    ("(sqrt(log(16)/log(2)))^2", lambda: (sqrt(log(_sage_const_16 )/log(_sage_const_2 )))**_sage_const_2 ),
    ("(sqrt(log(16)/log(2)))^3-1", lambda: (sqrt(log(_sage_const_16 )/log(_sage_const_2 )))**_sage_const_3 -_sage_const_1 ),
    ("ceil(sqrt(log(16)/log(2)))", lambda: ceil(sqrt(log(_sage_const_16 )/log(_sage_const_2 )))),
    ("ceil((sqrt(log(16)/log(2)))-1/3)", lambda: ceil((sqrt(log(_sage_const_16 )/log(_sage_const_2 )))-_sage_const_1 /_sage_const_3 )),
    ("exp(log(sqrt(log(16)/log(2))))", lambda: exp(log(sqrt(log(_sage_const_16 )/log(_sage_const_2 ))))),
    ("2^(sqrt(log(16)/log(2)))", lambda: _sage_const_2 **(sqrt(log(_sage_const_16 )/log(_sage_const_2 )))),
    ("cos(pi*(sqrt(log(16)/log(2)))/2)", lambda: cos(pi*(sqrt(log(_sage_const_16 )/log(_sage_const_2 )))/_sage_const_2 )),
    ("binomial(sqrt(log(16)/log(2)),2)", lambda: binomial(sqrt(log(_sage_const_16 )/log(_sage_const_2 )),_sage_const_2 )),
    ("floor(pi*(sqrt(log(16)/log(2))))", lambda: floor(pi*(sqrt(log(_sage_const_16 )/log(_sage_const_2 ))))),
    ("(floor(log(1000)/log(10)))", lambda: (floor(log(_sage_const_1000 )/log(_sage_const_10 )))),
    ("sqrt((floor(log(1000)/log(10)))^2)", lambda: sqrt((floor(log(_sage_const_1000 )/log(_sage_const_10 )))**_sage_const_2 )),
    ("1/(floor(log(1000)/log(10)))", lambda: _sage_const_1 /(floor(log(_sage_const_1000 )/log(_sage_const_10 )))),
    ("ceil((floor(log(1000)/log(10)))/2)", lambda: ceil((floor(log(_sage_const_1000 )/log(_sage_const_10 )))/_sage_const_2 )),
    ("sgn((floor(log(1000)/log(10)))-7)", lambda: sgn((floor(log(_sage_const_1000 )/log(_sage_const_10 )))-_sage_const_7 )),
    ("factorial(floor(log(1000)/log(10)))", lambda: factorial(floor(log(_sage_const_1000 )/log(_sage_const_10 )))),
    ("sin(pi*(floor(log(1000)/log(10))))", lambda: sin(pi*(floor(log(_sage_const_1000 )/log(_sage_const_10 ))))),
    ("sinh(arcsinh(floor(log(1000)/log(10))))", lambda: sinh(arcsinh(floor(log(_sage_const_1000 )/log(_sage_const_10 ))))),
    ("(floor(log(1000)/log(10)))+floor(e)", lambda: (floor(log(_sage_const_1000 )/log(_sage_const_10 )))+floor(e)),
    ("(log(8)/log(2))*(log(8)/log(2))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("(log(8)/log(2))*(log(9)/log(3))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_9 )/log(_sage_const_3 ))),
    ("(log(8)/log(2))*(log(243)/log(3))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_243 )/log(_sage_const_3 ))),
    ("(log(8)/log(2))*(log(125)/log(5))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_125 )/log(_sage_const_5 ))),
    ("(log(8)/log(2))*(log(4)/log(8))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("(log(8)/log(2))*(log(8)/log(4))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("(log(8)/log(2))*(4*sinh(log(2)))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(log(9)/log(3))*(log(9)/log(3))", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))*(log(_sage_const_9 )/log(_sage_const_3 ))),
    ("(log(9)/log(3))*(log(243)/log(3))", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))*(log(_sage_const_243 )/log(_sage_const_3 ))),
    ("(log(9)/log(3))*(log(125)/log(5))", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))*(log(_sage_const_125 )/log(_sage_const_5 ))),
    ("(log(9)/log(3))*(log(4)/log(8))", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))*(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("(log(9)/log(3))*(log(8)/log(4))", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))*(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("(log(9)/log(3))*(4*sinh(log(2)))", lambda: (log(_sage_const_9 )/log(_sage_const_3 ))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(log(243)/log(3))*(log(243)/log(3))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))*(log(_sage_const_243 )/log(_sage_const_3 ))),
    ("(log(243)/log(3))*(log(125)/log(5))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))*(log(_sage_const_125 )/log(_sage_const_5 ))),
    ("(log(243)/log(3))*(log(4)/log(8))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))*(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("(log(243)/log(3))*(log(8)/log(4))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))*(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("(log(243)/log(3))*(4*sinh(log(2)))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(log(125)/log(5))*(log(125)/log(5))", lambda: (log(_sage_const_125 )/log(_sage_const_5 ))*(log(_sage_const_125 )/log(_sage_const_5 ))),
    ("(log(125)/log(5))*(log(4)/log(8))", lambda: (log(_sage_const_125 )/log(_sage_const_5 ))*(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("(log(125)/log(5))*(log(8)/log(4))", lambda: (log(_sage_const_125 )/log(_sage_const_5 ))*(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("(log(125)/log(5))*(4*sinh(log(2)))", lambda: (log(_sage_const_125 )/log(_sage_const_5 ))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(log(4)/log(8))*(log(4)/log(8))", lambda: (log(_sage_const_4 )/log(_sage_const_8 ))*(log(_sage_const_4 )/log(_sage_const_8 ))),
    ("(log(4)/log(8))*(log(8)/log(4))", lambda: (log(_sage_const_4 )/log(_sage_const_8 ))*(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("(log(4)/log(8))*(4*sinh(log(2)))", lambda: (log(_sage_const_4 )/log(_sage_const_8 ))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(log(8)/log(4))*(log(8)/log(4))", lambda: (log(_sage_const_8 )/log(_sage_const_4 ))*(log(_sage_const_8 )/log(_sage_const_4 ))),
    ("(log(8)/log(4))*(log(1/8)/log(2))", lambda: (log(_sage_const_8 )/log(_sage_const_4 ))*(log(_sage_const_1 /_sage_const_8 )/log(_sage_const_2 ))),
    ("(log(8)/log(4))*(4*sinh(log(2)))", lambda: (log(_sage_const_8 )/log(_sage_const_4 ))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(4*sinh(log(2)))*(4*sinh(log(2)))", lambda: (_sage_const_4 *sinh(log(_sage_const_2 )))*(_sage_const_4 *sinh(log(_sage_const_2 )))),
    ("(log(8)/log(2))*(log(8)/log(2))-floor(log(8)/log(2))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_8 )/log(_sage_const_2 ))-floor(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("sqrt((log(8)/log(2))^2*(log(9)/log(3))^2)", lambda: sqrt((log(_sage_const_8 )/log(_sage_const_2 ))**_sage_const_2 *(log(_sage_const_9 )/log(_sage_const_3 ))**_sage_const_2 )),
    ("factorial(log(8)/log(2))/(log(9)/log(3))", lambda: factorial(log(_sage_const_8 )/log(_sage_const_2 ))/(log(_sage_const_9 )/log(_sage_const_3 ))),
    ("(log(8)/log(2))*(log(243)/log(3))-floor(log(8)/log(2))", lambda: (log(_sage_const_8 )/log(_sage_const_2 ))*(log(_sage_const_243 )/log(_sage_const_3 ))-floor(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("sqrt((log(9)/log(3))^2*(log(8)/log(2))^2)", lambda: sqrt((log(_sage_const_9 )/log(_sage_const_3 ))**_sage_const_2 *(log(_sage_const_8 )/log(_sage_const_2 ))**_sage_const_2 )),
    ("factorial(log(9)/log(3))/(log(8)/log(2))", lambda: factorial(log(_sage_const_9 )/log(_sage_const_3 ))/(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("log((2^(log(9)/log(3)))^(log(9)/log(3)))/log(2)", lambda: log((_sage_const_2 **(log(_sage_const_9 )/log(_sage_const_3 )))**(log(_sage_const_9 )/log(_sage_const_3 )))/log(_sage_const_2 )),
    ("floor((log(9)/log(3))*(log(243)/log(3))/4)", lambda: floor((log(_sage_const_9 )/log(_sage_const_3 ))*(log(_sage_const_243 )/log(_sage_const_3 ))/_sage_const_4 )),
    ("(log(243)/log(3))^(log(8)/log(2))", lambda: (log(_sage_const_243 )/log(_sage_const_3 ))**(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("log((2^(log(243)/log(3)))^(log(8)/log(2)))/log(2)", lambda: log((_sage_const_2 **(log(_sage_const_243 )/log(_sage_const_3 )))**(log(_sage_const_8 )/log(_sage_const_2 )))/log(_sage_const_2 )),
    ("floor((log(243)/log(3))*(log(9)/log(3))/4)", lambda: floor((log(_sage_const_243 )/log(_sage_const_3 ))*(log(_sage_const_9 )/log(_sage_const_3 ))/_sage_const_4 )),
    ("sqrt((log(243)/log(3))^2*(log(243)/log(3))^2)", lambda: sqrt((log(_sage_const_243 )/log(_sage_const_3 ))**_sage_const_2 *(log(_sage_const_243 )/log(_sage_const_3 ))**_sage_const_2 )),
    ("factorial(log(243)/log(3))/(log(243)/log(3))", lambda: factorial(log(_sage_const_243 )/log(_sage_const_3 ))/(log(_sage_const_243 )/log(_sage_const_3 ))),
    ("log(log(e^e))", lambda: log(log(e**e))),
    ("log(log(exp(exp(SR(1)))))", lambda: log(log(exp(exp(SR(_sage_const_1 )))))),
    ("sin(arcsin(SR(1)/3))*3", lambda: sin(arcsin(SR(_sage_const_1 )/_sage_const_3 ))*_sage_const_3 ),
    ("cos(arccos(SR(1)/3))*3", lambda: cos(arccos(SR(_sage_const_1 )/_sage_const_3 ))*_sage_const_3 ),
    ("tan(arctan(SR(1)/3))*3", lambda: tan(arctan(SR(_sage_const_1 )/_sage_const_3 ))*_sage_const_3 ),
    ("cos(arcsin(SR(3)/5))*5", lambda: cos(arcsin(SR(_sage_const_3 )/_sage_const_5 ))*_sage_const_5 ),
    ("sin(arccos(SR(3)/5))*5", lambda: sin(arccos(SR(_sage_const_3 )/_sage_const_5 ))*_sage_const_5 ),
    ("tan(arcsin(SR(3)/5))*4", lambda: tan(arcsin(SR(_sage_const_3 )/_sage_const_5 ))*_sage_const_4 ),
    ("sin(arctan(SR(3)/4))*5", lambda: sin(arctan(SR(_sage_const_3 )/_sage_const_4 ))*_sage_const_5 ),
    ("cos(arctan(SR(3)/4))*5", lambda: cos(arctan(SR(_sage_const_3 )/_sage_const_4 ))*_sage_const_5 ),
    ("cosh(arccosh(SR(3)))", lambda: cosh(arccosh(SR(_sage_const_3 )))),
    ("cosh(arcsinh(SR(3)/4))*4", lambda: cosh(arcsinh(SR(_sage_const_3 )/_sage_const_4 ))*_sage_const_4 ),
    ("sinh(arccosh(SR(5)/3))*3", lambda: sinh(arccosh(SR(_sage_const_5 )/_sage_const_3 ))*_sage_const_3 ),
    ("1/cos(arccos(SR(1)/3))", lambda: _sage_const_1 /cos(arccos(SR(_sage_const_1 )/_sage_const_3 ))),
    ("cot(arctan(SR(1)/3))", lambda: cot(arctan(SR(_sage_const_1 )/_sage_const_3 ))),
    ("exp(arcsinh(SR(3)/4))", lambda: exp(arcsinh(SR(_sage_const_3 )/_sage_const_4 ))),
    ("exp(arccosh(SR(5)/4))", lambda: exp(arccosh(SR(_sage_const_5 )/_sage_const_4 ))),
    ("exp(arctanh(SR(3)/5))", lambda: exp(arctanh(SR(_sage_const_3 )/_sage_const_5 ))),
    ("exp(2*arctanh(SR(1)/3))", lambda: exp(_sage_const_2 *arctanh(SR(_sage_const_1 )/_sage_const_3 ))),
    ("arcsin(sin(SR(1)))", lambda: arcsin(sin(SR(_sage_const_1 )))),
    ("arctan(tan(SR(1)))", lambda: arctan(tan(SR(_sage_const_1 )))),
    ("arccos(cos(SR(1)))", lambda: arccos(cos(SR(_sage_const_1 )))),
    ("arccos(cos(SR(5)))", lambda: arccos(cos(SR(_sage_const_5 )))),
    ("arcsinh(sinh(SR(2)))", lambda: arcsinh(sinh(SR(_sage_const_2 )))),
    ("arctanh(tanh(SR(2)))", lambda: arctanh(tanh(SR(_sage_const_2 )))),
    ("arccosh(cosh(SR(2)))", lambda: arccosh(cosh(SR(_sage_const_2 )))),
    ("arccosh(cosh(SR(-2)))", lambda: arccosh(cosh(SR(-_sage_const_2 )))),
    ("log(e^(I*pi))/(I*pi)", lambda: log(e**(I*pi))/(I*pi)),
    ("log(exp(7*I))/I", lambda: log(exp(_sage_const_7 *I))/I),
    ("exp(I*pi*log(8)/log(2))", lambda: exp(I*pi*log(_sage_const_8 )/log(_sage_const_2 ))),
    ("exp(SR(3))*exp(SR(-3))", lambda: exp(SR(_sage_const_3 ))*exp(SR(-_sage_const_3 ))),
    ("exp(SR(1)/2)^2/e", lambda: exp(SR(_sage_const_1 )/_sage_const_2 )**_sage_const_2 /e),
    ("cosh(log(2))+sinh(log(2))", lambda: cosh(log(_sage_const_2 ))+sinh(log(_sage_const_2 ))),
    ("cosh(log(3))*3", lambda: cosh(log(_sage_const_3 ))*_sage_const_3 ),
    ("tanh(log(2))*5", lambda: tanh(log(_sage_const_2 ))*_sage_const_5 ),
    ("coth(log(2))*3", lambda: coth(log(_sage_const_2 ))*_sage_const_3 ),
    ("coth(log(3))*4", lambda: coth(log(_sage_const_3 ))*_sage_const_4 ),
    ("sech(log(2))*5", lambda: sech(log(_sage_const_2 ))*_sage_const_5 ),
    ("csch(log(2))*3", lambda: csch(log(_sage_const_2 ))*_sage_const_3 ),
    ("exp(log(2)-log(4))*2", lambda: exp(log(_sage_const_2 )-log(_sage_const_4 ))*_sage_const_2 ),
    ("exp(log(6)/2)^2", lambda: exp(log(_sage_const_6 )/_sage_const_2 )**_sage_const_2 ),
    ("exp(3*log(2)/3)", lambda: exp(_sage_const_3 *log(_sage_const_2 )/_sage_const_3 )),
    ("2^(log(9)/log(4))", lambda: _sage_const_2 **(log(_sage_const_9 )/log(_sage_const_4 ))),
    ("10^(log(7)/log(10))", lambda: _sage_const_10 **(log(_sage_const_7 )/log(_sage_const_10 ))),
    ("5^(log(4)/log(25))", lambda: _sage_const_5 **(log(_sage_const_4 )/log(_sage_const_25 ))),
    ("sqrt(5)^(log(9)/log(5))", lambda: sqrt(_sage_const_5 )**(log(_sage_const_9 )/log(_sage_const_5 ))),
    ("log(log(9)/log(3))/log(2)", lambda: log(log(_sage_const_9 )/log(_sage_const_3 ))/log(_sage_const_2 )),
    ("log(log(256)/log(2))/log(2)", lambda: log(log(_sage_const_256 )/log(_sage_const_2 ))/log(_sage_const_2 )),
    ("log(log(log(2^16)/log(2))/log(2))/log(2)", lambda: log(log(log(_sage_const_2 **_sage_const_16 )/log(_sage_const_2 ))/log(_sage_const_2 ))/log(_sage_const_2 )),
    ("log(e^5)", lambda: log(e**_sage_const_5 )),
    ("log(e^2)*log(e^3)", lambda: log(e**_sage_const_2 )*log(e**_sage_const_3 )),
    ("log(10)/log(100)*4", lambda: log(_sage_const_10 )/log(_sage_const_100 )*_sage_const_4 ),
    ("log(36)/log(6)", lambda: log(_sage_const_36 )/log(_sage_const_6 )),
    ("log(216)/log(6)*log(100)/log(10)", lambda: log(_sage_const_216 )/log(_sage_const_6 )*log(_sage_const_100 )/log(_sage_const_10 )),
    ("floor(log(2^100)/log(2))", lambda: floor(log(_sage_const_2 **_sage_const_100 )/log(_sage_const_2 ))),
    ("ceil(log(2^100)/log(2))", lambda: ceil(log(_sage_const_2 **_sage_const_100 )/log(_sage_const_2 ))),
    ("floor(log(2^100-1)/log(2))", lambda: floor(log(_sage_const_2 **_sage_const_100 -_sage_const_1 )/log(_sage_const_2 ))),
    ("ceil(log(2^100+1)/log(2))", lambda: ceil(log(_sage_const_2 **_sage_const_100 +_sage_const_1 )/log(_sage_const_2 ))),
    ("floor(log(1001)/log(10))", lambda: floor(log(_sage_const_1001 )/log(_sage_const_10 ))),
    ("ceil(log(999)/log(10))", lambda: ceil(log(_sage_const_999 )/log(_sage_const_10 ))),
    ("floor(sqrt(SR(2))*10^20)", lambda: floor(sqrt(SR(_sage_const_2 ))*_sage_const_10 **_sage_const_20 )),
    ("floor(pi*10^20)+ceil(e)", lambda: floor(pi*_sage_const_10 **_sage_const_20 )+ceil(e)),
    ("floor(exp(pi*sqrt(163)))", lambda: floor(exp(pi*sqrt(_sage_const_163 )))),
    ("floor(-pi)", lambda: floor(-pi)),
    ("ceil(-pi)", lambda: ceil(-pi)),
    ("floor(e^pi)-floor(pi^e)", lambda: floor(e**pi)-floor(pi**e)),
    ("sgn(pi-3)", lambda: sgn(pi-_sage_const_3 )),
    ("sgn(3-pi)", lambda: sgn(_sage_const_3 -pi)),
    ("abs(3+4*I)", lambda: abs(_sage_const_3 +_sage_const_4 *I)),
    ("abs(exp(I))", lambda: abs(exp(I))),
    ("abs(e^(2*I))*3", lambda: abs(e**(_sage_const_2 *I))*_sage_const_3 ),
    ("conjugate(1+I)*(1+I)", lambda: conjugate(_sage_const_1 +I)*(_sage_const_1 +I)),
    ("(1+I)*(1-I)", lambda: (_sage_const_1 +I)*(_sage_const_1 -I)),
    ("(1+I)^4", lambda: (_sage_const_1 +I)**_sage_const_4 ),
    ("exp(I*pi/7)^7", lambda: exp(I*pi/_sage_const_7 )**_sage_const_7 ),
    ("cos(pi/7)*0+4", lambda: cos(pi/_sage_const_7 )*_sage_const_0 +_sage_const_4 ),
    ("cos(pi/3)*8", lambda: cos(pi/_sage_const_3 )*_sage_const_8 ),
    ("sqrt(8)/sqrt(2)", lambda: sqrt(_sage_const_8 )/sqrt(_sage_const_2 )),
    ("sqrt(2)*sqrt(2+0*pi)", lambda: sqrt(_sage_const_2 )*sqrt(_sage_const_2 +_sage_const_0 *pi)),
    ("SR(8)^(1/3)", lambda: SR(_sage_const_8 )**(_sage_const_1 /_sage_const_3 )),
    ("SR(2)^(1/2)*SR(2)^(1/2)", lambda: SR(_sage_const_2 )**(_sage_const_1 /_sage_const_2 )*SR(_sage_const_2 )**(_sage_const_1 /_sage_const_2 )),
    ("sqrt(pi^2)/pi", lambda: sqrt(pi**_sage_const_2 )/pi),
    ("sqrt(pi)^2/pi", lambda: sqrt(pi)**_sage_const_2 /pi),
    ("sqrt(4*pi)/sqrt(pi)", lambda: sqrt(_sage_const_4 *pi)/sqrt(pi)),
    ("sqrt(e^2)/e", lambda: sqrt(e**_sage_const_2 )/e),
    ("sqrt(e)^2/e", lambda: sqrt(e)**_sage_const_2 /e),
    ("gamma(SR(1)/2)^2/pi", lambda: gamma(SR(_sage_const_1 )/_sage_const_2 )**_sage_const_2 /pi),
    ("gamma(SR(7))", lambda: gamma(SR(_sage_const_7 ))),
    ("factorial(SR(6))/factorial(SR(5))", lambda: factorial(SR(_sage_const_6 ))/factorial(SR(_sage_const_5 ))),
    ("zeta(SR(2))/pi^2*6", lambda: zeta(SR(_sage_const_2 ))/pi**_sage_const_2 *_sage_const_6 ),
    ("binomial(SR(10),3)", lambda: binomial(SR(_sage_const_10 ),_sage_const_3 )),
    ("erf(SR(0))", lambda: erf(SR(_sage_const_0 ))),
    ("arcsin(SR(1))/pi*2", lambda: arcsin(SR(_sage_const_1 ))/pi*_sage_const_2 ),
    ("arctan(SR(1))*4/pi", lambda: arctan(SR(_sage_const_1 ))*_sage_const_4 /pi),
    ("arctan2(SR(1),SR(1))*4/pi", lambda: arctan2(SR(_sage_const_1 ),SR(_sage_const_1 ))*_sage_const_4 /pi),
    ("arccos(SR(-1))/pi", lambda: arccos(SR(-_sage_const_1 ))/pi),
    ("arctan(SR(2))+arctan(SR(1)/2)-pi/2", lambda: arctan(SR(_sage_const_2 ))+arctan(SR(_sage_const_1 )/_sage_const_2 )-pi/_sage_const_2 ),
    ("(arctan(SR(1)/2)+arctan(SR(1)/3))*4/pi", lambda: (arctan(SR(_sage_const_1 )/_sage_const_2 )+arctan(SR(_sage_const_1 )/_sage_const_3 ))*_sage_const_4 /pi),
    ("sin(pi/6)*2", lambda: sin(pi/_sage_const_6 )*_sage_const_2 ),
    ("cos(pi/5)-cos(2*pi/5)+1/2", lambda: cos(pi/_sage_const_5 )-cos(_sage_const_2 *pi/_sage_const_5 )+_sage_const_1 /_sage_const_2 ),
    ("tan(pi/8)+1-sqrt(2)", lambda: tan(pi/_sage_const_8 )+_sage_const_1 -sqrt(_sage_const_2 )),
    ("pi/pi", lambda: pi/pi),
    ("floor(floor(pi)+log(8)/log(2))", lambda: floor(floor(pi)+log(_sage_const_8 )/log(_sage_const_2 ))),
    ("sqrt(floor(log(1000)/log(10))+log(8)/log(4)*4)", lambda: sqrt(floor(log(_sage_const_1000 )/log(_sage_const_10 ))+log(_sage_const_8 )/log(_sage_const_4 )*_sage_const_4 )),
    ("floor(sqrt(log(1024)/log(2)))", lambda: floor(sqrt(log(_sage_const_1024 )/log(_sage_const_2 )))),
    ("ceil(sqrt(log(1024)/log(2)))", lambda: ceil(sqrt(log(_sage_const_1024 )/log(_sage_const_2 )))),
    ("floor(log(factorial(10))/log(10))", lambda: floor(log(factorial(_sage_const_10 ))/log(_sage_const_10 ))),
    ("factorial(floor(pi))", lambda: factorial(floor(pi))),
    ("factorial(log(8)/log(2))+log(9)/log(3)", lambda: factorial(log(_sage_const_8 )/log(_sage_const_2 ))+log(_sage_const_9 )/log(_sage_const_3 )),
    ("2^floor(pi)", lambda: _sage_const_2 **floor(pi)),
    ("(-1)^(log(8)/log(2))", lambda: (-_sage_const_1 )**(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("(-2)^(log(8)/log(2))", lambda: (-_sage_const_2 )**(log(_sage_const_8 )/log(_sage_const_2 ))),
    ("real_part(3+I*pi)", lambda: real_part(_sage_const_3 +I*pi)),
    ("imag_part(3*I+pi)", lambda: imag_part(_sage_const_3 *I+pi)),
    ("coth(SR(30))", lambda: coth(SR(_sage_const_30 ))),
    ("coth(SR(100))", lambda: coth(SR(_sage_const_100 ))),
    ("coth(SR(300))", lambda: coth(SR(_sage_const_300 ))),
    ("cosh(SR(30))/sinh(SR(30))", lambda: cosh(SR(_sage_const_30 ))/sinh(SR(_sage_const_30 ))),
    ("1+csch(SR(30))", lambda: _sage_const_1 +csch(SR(_sage_const_30 ))),
    ("1/(1-exp(SR(-60)))", lambda: _sage_const_1 /(_sage_const_1 -exp(SR(-_sage_const_60 )))),
    ("tanh(SR(30))", lambda: tanh(SR(_sage_const_30 ))),
    ("tanh(SR(300))", lambda: tanh(SR(_sage_const_300 ))),
    ("sech(SR(100))+2", lambda: sech(SR(_sage_const_100 ))+_sage_const_2 ),
    ("exp(SR(-1000))+3", lambda: exp(SR(-_sage_const_1000 ))+_sage_const_3 ),
    ("exp(SR(100))/(exp(SR(100))+1)", lambda: exp(SR(_sage_const_100 ))/(exp(SR(_sage_const_100 ))+_sage_const_1 )),
    ("(1+exp(SR(-50)))^3", lambda: (_sage_const_1 +exp(SR(-_sage_const_50 )))**_sage_const_3 ),
    ("(1+exp(SR(-90))+exp(SR(-91)))^20", lambda: (_sage_const_1 +exp(SR(-_sage_const_90 ))+exp(SR(-_sage_const_91 )))**_sage_const_20 ),
    ("log(8)/log(2)+exp(SR(-60))", lambda: log(_sage_const_8 )/log(_sage_const_2 )+exp(SR(-_sage_const_60 ))),
    ("log(8)/log(2)*log(3^40+1)/log(3)", lambda: log(_sage_const_8 )/log(_sage_const_2 )*log(_sage_const_3 **_sage_const_40 +_sage_const_1 )/log(_sage_const_3 )),
    ("log(3^40+1)/log(3)+log(9)/log(3)", lambda: log(_sage_const_3 **_sage_const_40 +_sage_const_1 )/log(_sage_const_3 )+log(_sage_const_9 )/log(_sage_const_3 )),
    ("sqrt(log(2^64+1)/log(2))", lambda: sqrt(log(_sage_const_2 **_sage_const_64 +_sage_const_1 )/log(_sage_const_2 ))),
    ("sqrt(log(16)/log(2)+exp(SR(-80)))", lambda: sqrt(log(_sage_const_16 )/log(_sage_const_2 )+exp(SR(-_sage_const_80 )))),
    ("floor(log(8)/log(2))+exp(SR(-80))", lambda: floor(log(_sage_const_8 )/log(_sage_const_2 ))+exp(SR(-_sage_const_80 ))),
    ("sin(arcsin(SR(1)/3))*3+1/10^30", lambda: sin(arcsin(SR(_sage_const_1 )/_sage_const_3 ))*_sage_const_3 +_sage_const_1 /_sage_const_10 **_sage_const_30 ),
    ("sin(arcsin(SR(1)/3))*3+pi/10^30", lambda: sin(arcsin(SR(_sage_const_1 )/_sage_const_3 ))*_sage_const_3 +pi/_sage_const_10 **_sage_const_30 ),
    ("log(log(e^e))+exp(SR(-90))", lambda: log(log(e**e))+exp(SR(-_sage_const_90 ))),
    ("log(log(e^e+exp(SR(-90))))", lambda: log(log(e**e+exp(SR(-_sage_const_90 ))))),
    ("log(exp(SR(3))+exp(SR(-90)))", lambda: log(exp(SR(_sage_const_3 ))+exp(SR(-_sage_const_90 )))),
    ("pi*10^20", lambda: pi*_sage_const_10 **_sage_const_20 ),
    ("pi*10^30+log(8)/log(2)", lambda: pi*_sage_const_10 **_sage_const_30 +log(_sage_const_8 )/log(_sage_const_2 )),
    ("exp(pi*sqrt(163))", lambda: exp(pi*sqrt(_sage_const_163 ))),
    ("exp(pi*sqrt(163))-floor(exp(pi*sqrt(163)))+1", lambda: exp(pi*sqrt(_sage_const_163 ))-floor(exp(pi*sqrt(_sage_const_163 )))+_sage_const_1 ),
    ("cos(SR(10)^-30)", lambda: cos(SR(_sage_const_10 )**-_sage_const_30 )),
    ("cos(SR(10)^-30)*log(8)/log(2)", lambda: cos(SR(_sage_const_10 )**-_sage_const_30 )*log(_sage_const_8 )/log(_sage_const_2 )),
    ("sum(cos(SR(i)) for i in range(1,98))", lambda: sum(cos(SR(i)) for i in range(_sage_const_1 ,_sage_const_98 ))),
    ("sum(cos(SR(i)) for i in range(1,98))-sum(cos(SR(i)) for i in range(1,97))-cos(SR(97))+1", lambda: sum(cos(SR(i)) for i in range(_sage_const_1 ,_sage_const_98 ))-sum(cos(SR(i)) for i in range(_sage_const_1 ,_sage_const_97 ))-cos(SR(_sage_const_97 ))+_sage_const_1 ),
    ("sum(sin(SR(i)) for i in range(1,98))", lambda: sum(sin(SR(i)) for i in range(_sage_const_1 ,_sage_const_98 ))),
    ("1/tanh(SR(60))", lambda: _sage_const_1 /tanh(SR(_sage_const_60 ))),
    ("cosh(SR(1)/10^20)", lambda: cosh(SR(_sage_const_1 )/_sage_const_10 **_sage_const_20 )),
    ("(cosh(SR(60))/sinh(SR(60)))^5", lambda: (cosh(SR(_sage_const_60 ))/sinh(SR(_sage_const_60 )))**_sage_const_5 ),
    ("erf(SR(10))", lambda: erf(SR(_sage_const_10 ))),
    ("sqrt(1+exp(SR(-100)))", lambda: sqrt(_sage_const_1 +exp(SR(-_sage_const_100 )))),
    ("(sqrt(2)+1)*(sqrt(2)-1)+exp(SR(-70))", lambda: (sqrt(_sage_const_2 )+_sage_const_1 )*(sqrt(_sage_const_2 )-_sage_const_1 )+exp(SR(-_sage_const_70 ))),
    ("log(2^200+1)/log(2)", lambda: log(_sage_const_2 **_sage_const_200 +_sage_const_1 )/log(_sage_const_2 )),
    ("log(2^200+1)/log(2)*log(8)/log(2)", lambda: log(_sage_const_2 **_sage_const_200 +_sage_const_1 )/log(_sage_const_2 )*log(_sage_const_8 )/log(_sage_const_2 )),
    ("floor(log(2^200+1)/log(2))+tanh(SR(90))", lambda: floor(log(_sage_const_2 **_sage_const_200 +_sage_const_1 )/log(_sage_const_2 ))+tanh(SR(_sage_const_90 ))),
    ("abs(tanh(SR(90)))", lambda: abs(tanh(SR(_sage_const_90 )))),
    ("max_symbolic(tanh(SR(90)),tanh(SR(91)))", lambda: max_symbolic(tanh(SR(_sage_const_90 )),tanh(SR(_sage_const_91 )))),
    ("exp(log(5)+exp(SR(-90)))", lambda: exp(log(_sage_const_5 )+exp(SR(-_sage_const_90 )))),
    ("gamma(3+exp(SR(-90)))", lambda: gamma(_sage_const_3 +exp(SR(-_sage_const_90 )))),
    ("arctan(tan(SR(1)))+exp(SR(-80))", lambda: arctan(tan(SR(_sage_const_1 )))+exp(SR(-_sage_const_80 ))),
])

class OnlyInt:
    def __int__(self):
        return _sage_const_7 

class OnlyIndex:
    def __index__(self):
        return _sage_const_7 

for order in (OnlyInt(), OnlyIndex()):
    show("GF of an object", lambda: GF(order))
    show("Zmod of an object", lambda: Zmod(order))