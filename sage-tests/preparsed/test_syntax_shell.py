# Generated from ../test_syntax_shell.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_6 = Integer(6); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_9 = Integer(9); _sage_const_31 = Integer(31); _sage_const_12 = Integer(12); _sage_const_11 = Integer(11); _sage_const_5 = Integer(5); _sage_const_10 = Integer(10)# Sage 10.10. Exercise syntax as well as the objects it acts on.
import sys
sys.tracebacklimit = int(_sage_const_0 )

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

R = QQ['t']; (t,) = R._first_ngens(1)
J = (t**_sage_const_2 -_sage_const_4 , t**_sage_const_2 +t-_sage_const_2 )*R
print(J)
print(R*[_sage_const_2 *t+_sage_const_4 ], (t+_sage_const_1 )*R)
D = (_sage_const_2 *t-_sage_const_1 )*J*R.ideal(t**_sage_const_2 +_sage_const_1 )
print(D.gen(), D.reduce(t**_sage_const_6 ))
B = R.quo(D)
print(B(t**_sage_const_6 ), B(t**_sage_const_6 ).lift())
print((J*_sage_const_0 ).reduce(t+_sage_const_3 ))

K = GF(_sage_const_7 )['u']; (u,) = K._first_ngens(1)
show(lambda: K**(-_sage_const_2 ))
print((K**_sage_const_2 ).rank(), (K**_sage_const_2 )([u, _sage_const_1 ]))
print(((u**_sage_const_2 -_sage_const_1 ,u-_sage_const_1 )*K).gen())

A = QQ['a, b, c']; (a, b, c,) = A._first_ngens(3)
p = _sage_const_9  + _sage_const_4 *a*b + _sage_const_6 *a*b*c
print(p[a*b], p[_sage_const_1 ,_sage_const_1 ,_sage_const_0 ], p[(_sage_const_1 ,_sage_const_1 ,_sage_const_1 )], p[_sage_const_2 *a*b], p[A(_sage_const_1 )], p[b])
for key in [A(_sage_const_0 ), (_sage_const_1 ,_sage_const_0 ), (-_sage_const_1 ,_sage_const_0 ,_sage_const_0 ), (_sage_const_2 **_sage_const_31 ,_sage_const_0 ,_sage_const_0 ), QQ['j,k'].gen()]:
    show(lambda: p[key])
H = A.ideal(a+b, (a-b)*(a+_sage_const_2 *b))
print(H.gen(1)(b=_sage_const_3 ))
print(QQ['a'](H.gen(1)(b=_sage_const_3 )).roots())

v = SR.var('v', _sage_const_12 )
print(len(v), v[_sage_const_0 ]+v[_sage_const_11 ], SR.var('r', _sage_const_1 ), SR.var('s', n=_sage_const_3 ))
print(var('zz', n=_sage_const_2 ), zz1)
print(SR.var('abc', 'alpha'), var('xv','yv'))
for count in [_sage_const_0 , -_sage_const_1 ]:
    show(lambda: SR.var('w', count))
show(lambda: SR.var('w q', _sage_const_2 ))
show(lambda: var('w', _sage_const_2 ))

for text in ['', '\n', '# comment\n', 'pass\n']:
    show(lambda: compile(text, '<test>', 'single') is not None)
print(compile('', '<test>', 'exec') is not None)

S = Subsets(_sage_const_5 , _sage_const_3 )
print(S[_sage_const_5 ], S[-_sage_const_2 ], Subsets(_sage_const_5 )[_sage_const_6 ])
show(lambda: S[_sage_const_10 ])
show(lambda: S[-_sage_const_11 ])
print(S[_sage_const_2 :_sage_const_6 :_sage_const_2 ])
print(EllipticCurve([_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ,_sage_const_4 ,_sage_const_3 ]).gens())
print(EllipticCurve([_sage_const_1 ,-_sage_const_1 ,_sage_const_0 ,_sage_const_3 ,_sage_const_3 ]).gens())