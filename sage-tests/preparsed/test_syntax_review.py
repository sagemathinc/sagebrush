# Generated from ../test_syntax_review.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_10 = Integer(10); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_2 = Integer(2); _sage_const_36 = Integer(36); _sage_const_87 = Integer(87); _sage_const_261 = Integer(261); _sage_const_12 = Integer(12); _sage_const_11 = Integer(11); _sage_const_9 = Integer(9); _sage_const_7 = Integer(7); _sage_const_2p0 = RealNumber('2.0')# Sage 10.10. Check parents and operations as well as printed values.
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