# Generated from ../test_syntax_review.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_10 = Integer(10); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_36 = Integer(36); _sage_const_87 = Integer(87); _sage_const_261 = Integer(261); _sage_const_12 = Integer(12); _sage_const_11 = Integer(11); _sage_const_9 = Integer(9); _sage_const_7 = Integer(7); _sage_const_2p0 = RealNumber('2.0'); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6)# Sage 10.10. Check parents and operations as well as printed values.
import sys
sys.tracebacklimit = int(_sage_const_0 )

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# Rank one, with both orientations inside and outside the small table.
for coeffs in [[_sage_const_1 ,_sage_const_1 ,_sage_const_1 ,_sage_const_10 ,_sage_const_3 ], [_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ,_sage_const_4 ,_sage_const_3 ], [_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ,_sage_const_3 ,_sage_const_3 ], [_sage_const_1 ,_sage_const_0 ,_sage_const_1 ,-_sage_const_4 ,_sage_const_3 ],
               [_sage_const_0 ,_sage_const_0 ,_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ], [_sage_const_0 ,_sage_const_0 ,_sage_const_0 ,_sage_const_2 ,_sage_const_1 ], [_sage_const_0 ,_sage_const_0 ,_sage_const_0 ,-_sage_const_36 ,_sage_const_0 ], [_sage_const_0 ,_sage_const_1 ,_sage_const_0 ,-_sage_const_1 ,_sage_const_3 ],
               [_sage_const_1 ,_sage_const_1 ,_sage_const_0 ,-_sage_const_87 ,_sage_const_261 ]]:
    show(lambda: EllipticCurve(coeffs).gens())

# Positional display name, count and domain. Only global var injects names.
show(lambda: SR.var(['zz'],_sage_const_2 ))
show(lambda: SR.var('ab,cd','ef'))
show(lambda: SR.var('w',None,_sage_const_2 ))
show(lambda: SR.var('fg','G',_sage_const_2 ))
show(lambda: SR.var('sx',None,_sage_const_2 ,'positive')[_sage_const_1 ].is_positive())
show(lambda: SR.var('wx','W',_sage_const_2 ,n=_sage_const_1 ))
show(lambda: SR.var('ry',QQ(_sage_const_3 )/_sage_const_2 ))
show(lambda: latex(SR.var('ry')))
show(lambda: SR.var('rq',QQ(_sage_const_2 )))
show(lambda: SR.var('rs',n=QQ(_sage_const_3 )/_sage_const_2 ))
show(lambda: var('xy',_sage_const_2 ))
show(lambda: latex(var('hz',n=_sage_const_2 ,latex_name='Q')))
show(lambda: latex(SR.var('h',_sage_const_2 )[_sage_const_1 ]))
show(lambda: latex(SR.var('alpha',_sage_const_2 )))
show(lambda: latex(SR.var('seq',_sage_const_12 )[_sage_const_11 ]**_sage_const_2 ))
show(lambda: latex(SR.var('fg','G',_sage_const_2 )))
show(lambda: SR.var('za',domain='abc'))
show(lambda: SR.var('zd',domain='positive').is_positive())
forget()

A = QQ['a, b']; (a, b,) = A._first_ngens(2)
p = (_sage_const_4 *a*b + _sage_const_9 )
show(lambda: (p[a*b].parent(),p[_sage_const_1 ,_sage_const_1 ].parent(),p[a].parent()))
show(lambda: p[a*b].parent()(_sage_const_1 /_sage_const_2 ))
show(lambda: (p[bytes([_sage_const_1 ,_sage_const_1 ])],p[range(_sage_const_2 )],p[iter([_sage_const_0 ,_sage_const_0 ])]))
show(lambda: p[iter([_sage_const_1 ,_sage_const_1 ,_sage_const_1 ])])
for K in [ZZ,QQ,GF(_sage_const_7 )]:
    S = K['i','j']
    i,j = S.gens()
    show(lambda: (i[i].parent() == K, i[j].parent() == K, i[_sage_const_1 ,_sage_const_0 ].parent() == K))

R = QQ['t']; (t,) = R._first_ngens(1)
J = R.ideal(t+_sage_const_1 )
show(lambda: R.quo(J*_sage_const_0 )(t+_sage_const_3 ))
show(lambda: R.quo((_sage_const_0 ,_sage_const_0 )*R)(t+_sage_const_3 ))
show(lambda: R.quo(_sage_const_0 ,'s') is R)
show(lambda: R.quo(J)(t+_sage_const_3 ))
show(lambda: (J*ZZ.ideal(_sage_const_2 )).gen())
show(lambda: (J*ZZ.ideal(_sage_const_0 )).gen())
show(lambda: (J*(t,t**_sage_const_2 )).gen())
show(lambda: ([t,t**_sage_const_2 ]*J).gen())
show(lambda: (J*ZZ['t'].ideal(ZZ['t'].gen())).gen())
show(lambda: ZZ.ideal(_sage_const_2 )*J)
show(lambda: J.gen(_sage_const_1 ))
show(lambda: J.gen(1)(t=_sage_const_2 ))
show(lambda: (ZZ['t'].gen()*R).gen())
show(lambda: (_sage_const_2 ,_sage_const_4 )*ZZ)
Z = ZZ['v']; (v,) = Z._first_ngens(1)
show(lambda: (_sage_const_2 ,v)*Z)
show(lambda: (Z.ideal(_sage_const_2 ,v).gens(),Z.ideal(_sage_const_2 ,v).gen(_sage_const_1 )))
show(lambda: v in Z.ideal(_sage_const_2 ,v))
show(lambda: QQ.ideal(_sage_const_1 ))
show(lambda: (QQ.ideal(_sage_const_0 ).is_maximal(), QQ.ideal(_sage_const_1 ) == _sage_const_2 , _sage_const_1 /_sage_const_2  in QQ.ideal(_sage_const_1 )))
show(lambda: (QQ.ideal(_sage_const_0 ), QQ.ideal(_sage_const_1 /_sage_const_2 ).gen().parent()))
show(lambda: (QQ.ideal(_sage_const_0 ).reduce(_sage_const_3 /_sage_const_2 ), QQ.ideal(_sage_const_1 ).reduce(_sage_const_3 /_sage_const_2 )))
show(lambda: (J*QQ.ideal(_sage_const_1 /_sage_const_2 )).gen())

show(lambda: A**(-_sage_const_2 ))
show(lambda: R**(-_sage_const_2p0 ))
show(lambda: R**(-_sage_const_3 /_sage_const_2 ))
show(lambda: A**_sage_const_2 )
M = (R**_sage_const_2 )
show(lambda: M(_sage_const_0 ))
show(lambda: (M([_sage_const_1 ,t]) in M, M([_sage_const_1 ,t]) in R**_sage_const_3 , [_sage_const_1 ,t] in M, _sage_const_0  in M))
show(lambda: M.basis())
show(lambda: M.basis()[_sage_const_0 ].parent() == M)

for text in ['\f', '#abc\n\f', ' \f', '\f ', '\t\f\t']:
    show(lambda: compile(text,'ab','single'))

# Equality uses the ideal, including redundant generators and proper inclusions.
show(lambda: (_sage_const_2 ,v)*Z == Z.ideal(_sage_const_2 ,v))
H = Z.ideal(_sage_const_2 ,v)
show(lambda: (H == Z.ideal(v+_sage_const_2 ,-_sage_const_2 ,v), H == Z.ideal(_sage_const_2 ,_sage_const_3 *v), H != Z.ideal(_sage_const_2 ,v+_sage_const_1 )))
show(lambda: (H == Z.ideal(_sage_const_2 ,v**_sage_const_2 ), Z.ideal(_sage_const_2 ,v**_sage_const_2 ) == H, H == _sage_const_1 ))
show(lambda: (Z.ideal(_sage_const_2 ,_sage_const_2 *v) == _sage_const_2 , Z.ideal(_sage_const_2 ) == Z.ideal(_sage_const_2 ,_sage_const_2 *v)))
show(lambda: (H == QQ['v'].ideal(_sage_const_1 ), H == GF(_sage_const_2 )['v'].ideal(GF(_sage_const_2 )['v'].gen()), H == QQ['w'].ideal(_sage_const_1 )))

# Vector membership checks dimension, conversion and coefficient parents.
M = (Z**_sage_const_2 )
show(lambda: (vector([_sage_const_1 /_sage_const_2 ,_sage_const_2 ]) in M, vector(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_2 ]) in M, vector(GF(_sage_const_5 ),[_sage_const_0 ,_sage_const_0 ,_sage_const_0 ]) in M))
show(lambda: (vector(QQ,[_sage_const_1 ,_sage_const_2 ]) in M, M(vector(GF(_sage_const_5 ),[_sage_const_4 ,_sage_const_0 ])), vector(GF(_sage_const_5 ),[_sage_const_0 ,_sage_const_0 ]) in M))
show(lambda: M(vector([_sage_const_1 /_sage_const_2 ,_sage_const_2 ])))
show(lambda: M(vector(GF(_sage_const_5 ),[_sage_const_0 ,_sage_const_0 ,_sage_const_0 ])))
show(lambda: (vector(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_2 ]) in QQ['v']**_sage_const_2 , vector(QQ,[_sage_const_1 ,_sage_const_2 ]) in GF(_sage_const_5 )['v']**_sage_const_2 ))
F = GF(_sage_const_9 , names=('b',)); (b,) = F._first_ngens(1)
show(lambda: (vector(F,[_sage_const_1 ,_sage_const_2 ]) in M, vector(F,[b,_sage_const_2 ]) in M))
show(lambda: M(vector(F,[_sage_const_2 *b+_sage_const_1 ,_sage_const_1 ])))

# A linear relation may reduce the term before centering its coefficient.
R = ZZ['x, y']; (x, y,) = R._first_ngens(2)
I = R.ideal(_sage_const_2 ,x-y)
Q = R.quotient(I)
show(lambda: (I.reduce(_sage_const_3 *x), Q(_sage_const_3 *x) == Q(_sage_const_3 *y), Q(_sage_const_3 *x)-Q(_sage_const_3 *y)))
show(lambda: [I.reduce(h) for h in [x,-x,-_sage_const_3 *x,_sage_const_3 *x+_sage_const_2 *y,_sage_const_3 *x*y]])
show(lambda: R.ideal(_sage_const_4 ,x+y).reduce(_sage_const_3 *x+y))
show(lambda: [R.ideal(_sage_const_4 ,_sage_const_2 *x+_sage_const_2 *y).reduce(h) for h in [_sage_const_3 *x,_sage_const_6 *x]])
show(lambda: (vector(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_2 ]) in R**_sage_const_2 , vector([_sage_const_1 /_sage_const_2 ,_sage_const_2 ]) in R**_sage_const_2 ))

# A closing parenthesis admits products a level earlier than a name.
implicit_multiplication(_sage_const_2 )
show(lambda: sage_eval('x 2',locals={'x':_sage_const_3 }))
show(lambda: sage_eval('(x+1)2',locals={'x':_sage_const_3 }))
implicit_multiplication(True)
show(lambda: sage_eval('x 2',locals={'x':_sage_const_3 }))
show(lambda: sage_eval('(x+1)2',locals={'x':_sage_const_3 }))
show(lambda: sage_eval('x 2x + 2 3',locals={'x':_sage_const_3 }))
show(lambda: sage_eval("('x 2', x2, x 1e2)",locals={'x':_sage_const_3 ,'x2':_sage_const_7 }))
implicit_multiplication(False)
show(lambda: sage_eval('x 2',locals={'x':_sage_const_3 }))

# Apply symbol labels once, preserving commands and unrelated names.
k = SR.var('k',latex_name='G')
show(lambda: latex(k**_sage_const_2 ))
show(lambda: latex(SR.var('a_b',_sage_const_2 )[_sage_const_1 ]**_sage_const_2 ))
u = SR.var('u',latex_name='s')
s = SR.var('s',latex_name='J')
show(lambda: latex(sin(s)+u**_sage_const_2 ))
show(lambda: latex(s+SR.var('a_s')+SR.var('ss')))