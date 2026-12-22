# Generated from ../test_syntax_audit.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_0p0 = RealNumber('0.0'); _sage_const_6 = Integer(6); _sage_const_9 = Integer(9); _sage_const_2p0 = RealNumber('2.0'); _sage_const_2p5 = RealNumber('2.5'); _sage_const_01 = Integer(1); _sage_const_008 = Integer(8); _sage_const_010 = Integer(10); _sage_const_7 = Integer(7); _sage_const_120 = Integer(120); _sage_const_3000 = Integer(3000); _sage_const_100 = Integer(100)# Sage 10.10. Numbered groups follow the syntax audit.
import sys
sys.tracebacklimit = int(_sage_const_0 )

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

# 1-4. A singleton sequence stays a tuple.
print(var("q", n=_sage_const_3 ), q2)
print(var("qr", domain=RR).is_real())
print(var("qi", domain=ZZ).is_integer())
print(var(["a"]), var("a,"), SR.var(("a",)))
print(var("b, c,"), var("d e"), var("f", n=_sage_const_1 ))
forget()

# 5. Preserve content and form gcds at common monomials.
R = ZZ['x, y']; (x, y,) = R._first_ngens(2)
print(((_sage_const_2 ,x)*R).groebner_basis())
print(R.ideal(_sage_const_2 *x, _sage_const_3 *y).groebner_basis())
print(R.ideal(-_sage_const_2 *x, _sage_const_4 *x).groebner_basis())
print(R.ideal(x-_sage_const_1 , _sage_const_2 ).groebner_basis())
print(R.ideal(_sage_const_2 *x+_sage_const_1 , _sage_const_3 *y+_sage_const_1 ).groebner_basis())
print(R.ideal(_sage_const_2 *x**_sage_const_2 -y, x*y-_sage_const_1 ).groebner_basis())

# 6-10. Converting coordinates and testing membership are separate operations.
E = EllipticCurve([_sage_const_1 ,_sage_const_1 ])
P = E(_sage_const_0 ,_sage_const_1 )
F = EllipticCurve(GF(_sage_const_5 ), [_sage_const_1 ,_sage_const_1 ])
Q = F(_sage_const_0 ,_sage_const_1 )
print(E.point(_sage_const_0 ,_sage_const_1 ), E.point([_sage_const_0 ,_sage_const_1 ]))
print(Q == tuple(Q), Q == list(Q), P == tuple(P))
print(E(_sage_const_0 ) == float(_sage_const_0 ), F(_sage_const_0 ) == float(_sage_const_0 ), E(_sage_const_0 ) == _sage_const_0p0 )
D = EllipticCurve([-_sage_const_1 ,_sage_const_0 ])
print(D(vector([_sage_const_0 ,_sage_const_0 ])), D([_sage_const_0 ,_sage_const_0 ]))
show(lambda: E(vector([_sage_const_0 ,_sage_const_1 ])))
print(E(_sage_const_0 ) in F, P in F, Q in E, F(_sage_const_0 ) in E)

# 11-16. Ring conversion, coefficient lookup and ideal shorthand.
R = QQ['x, y']; (x, y,) = R._first_ngens(2)
g = ((x,y)*R).gen(_sage_const_0 )
h = GF(_sage_const_5 )['x','y'].gen(_sage_const_0 )
print(g == h, h == g, g == ZZ['x','y'].gen(_sage_const_0 ))
print(R.ideal(_sage_const_4 *h).gen(_sage_const_0 ), R.ideal(h).gen(_sage_const_0 ).parent() == R)
A = RR['u, v']; (u, v,) = A._first_ngens(2)
print(((u,ZZ['v','u'].gen(_sage_const_0 ))*A).gens())
print(R.ideal(ZZ['y','x'].gen(_sage_const_0 )).gens())
print((_sage_const_2 *x*y+_sage_const_1 )[x*y], x[_sage_const_1 ,_sage_const_0 ])
print((_sage_const_6 ,_sage_const_9 )*ZZ)
print((ZZ*[-_sage_const_6 ,_sage_const_9 ]).gens(), (ZZ*_sage_const_0 ).gens())
T = QQ['t']; (t,) = T._first_ngens(1)
print(((t,t**_sage_const_2 )*T).gens())
print((x*R).gens(), (R*x).gens())

# 17. Coefficients matter for membership.
R = ZZ['x, y']; (x, y,) = R._first_ngens(2)
print(x in ((x,y)*R))
I = R.ideal(_sage_const_2 *x, _sage_const_3 *y)
print(x in I, x*y in I, _sage_const_2 *x + _sage_const_3 *y in I, _sage_const_1  in I)

# 18-24. Coordinates, comparison and base change.
print(P in E, Q in F, [_sage_const_0 ,_sage_const_1 ] in E, [_sage_const_0 ,_sage_const_0 ] in E)
print(P.x(), Q.y(), P.y(), Q.x())
show(lambda: E(_sage_const_0 ).x())
show(lambda: F(_sage_const_0 ).y())
print(Q <= Q, P > _sage_const_0 , Q >= _sage_const_0 , F(_sage_const_0 ) < Q, P > float(_sage_const_0 ))
show(lambda: P > _sage_const_1 )
print(F(P), F(_sage_const_2 *P), F(E(_sage_const_0 )), P.change_ring(GF(_sage_const_5 )))
show(lambda: _sage_const_2p0 *P)
print(_sage_const_2p0 *Q, Q*_sage_const_2p0 )
show(lambda: _sage_const_2p5 *Q)
show(lambda: E([_sage_const_0 ,_sage_const_0 ,_sage_const_0 ]))
show(lambda: F([_sage_const_0 ,_sage_const_0 ,_sage_const_0 ]))

# 25-29. Validate before injecting names.
show(lambda: var("a,b c"))
show(lambda: var("q", domain="negative"))
show(lambda: var("q", positive=True))
show(lambda: var("p q", latex_name="W"))
show(lambda: var("u", _sage_const_3 ))
show(lambda: var(["a"], n=_sage_const_2 ))
show(lambda: SR.var("a,", latex_name="W"))

# 30-35. Compile invalid forms separately.
show(lambda: sage_eval("1", cmds="R.<x,> = QQ[]"))
show(lambda: sage_eval("[1..3)"))
show(lambda: sage_eval("[1..3; 2]"))
R = QQ['x']; (x,) = R._first_ngens(1)
print(x)
print([R.gen(0) for R in [QQ["x"]]])
print(_sage_const_01 , _sage_const_008 , _sage_const_010 )
print((ellipsis_range(_sage_const_1 ,Ellipsis,_sage_const_5 , step=_sage_const_2 )))

# 36. Signs of real coefficients.
R = RR['x, y']; (x, y,) = R._first_ngens(2)
print(((x-y,x)*R).gens())

# Follow-up 1. Equal arity keeps the unsigned lift, dropping z uses a signed lift.
for K in [QQ, ZZ, GF(_sage_const_7 )]:
    R = K['x','y']
    x,y = R.gens()
    for S in [GF(_sage_const_5 )['x','y'], GF(_sage_const_5 )['x','y','z']]:
        h = S.gen(_sage_const_0 )
        I = R.ideal(_sage_const_4 *h+_sage_const_1 )
        print(I.gens(), I.groebner_basis(), x-_sage_const_1  in I, _sage_const_4 *x+_sage_const_1  in I)

# 2-3. Avoid expanding powers before the simpler relations.
R = ZZ['x, y, z, w']; (x, y, z, w,) = R._first_ngens(4)
print(R.ideal(x-y-z-w-_sage_const_1 ,x**_sage_const_120 ,_sage_const_1 ).groebner_basis())
R = ZZ['x, y']; (x, y,) = R._first_ngens(2)
print(R.ideal(x-y-_sage_const_1 ,x**_sage_const_3000 ,y+_sage_const_1 ).groebner_basis())

# 4-5. Reduction of points and quotient rings.
print(E.change_ring(GF(_sage_const_3 ))(_sage_const_4 *P), F(_sage_const_9 *P))
show(lambda: (_sage_const_4 *P).change_ring(GF(_sage_const_3 )))
A = R.quotient(R.ideal(x,y))
print(A.ngens(), A.gens())
print(R.quotient(R.ideal(_sage_const_2 ,x)).gens())

# 6-7. An index is raw syntax, a method argument is preparsed.
for source in ['R.01', '[R.01 for R in [R]]', 'R.gen(01)', 'Bé.0', 'Bé.01', '0x10r']:
    show(lambda: sage_eval(source, locals={'R': R, 'Bé': R}))

# 8-9. Complex domains and integer ideal operands.
print(var("freshq", domain=ComplexField(_sage_const_100 )), SR.var("freshr", domain=ComplexField(_sage_const_100 )))
show(lambda: var("fresht", domain=RealField(_sage_const_100 )))
show(lambda: ZZ*vector([_sage_const_2 ,_sage_const_4 ]))
show(lambda: vector([_sage_const_2 ,_sage_const_4 ])*ZZ)
print(ZZ*QQ(_sage_const_3 ), QQ(_sage_const_3 )*ZZ)
show(lambda: ZZ*QQ(_sage_const_3 /_sage_const_2 ))

# 10-11. Invalid projective coordinates, identities, integer tails.
show(lambda: [_sage_const_0 ,_sage_const_0 ,_sage_const_0 ] in E)
show(lambda: [_sage_const_0 ,_sage_const_0 ,_sage_const_0 ] in F)
print(len({_sage_const_0 ,E(_sage_const_0 ),F(_sage_const_0 )}))
print(R.ideal(x+_sage_const_3 *y,_sage_const_2 *y).groebner_basis())
print(R.ideal(x+_sage_const_3 *y,_sage_const_4 *y+_sage_const_1 ).groebner_basis())
print(R.ideal(x+_sage_const_3 *y,_sage_const_2 *y,_sage_const_4 ).groebner_basis(), R.ideal(_sage_const_2 *y,_sage_const_4 ).reduce(_sage_const_3 *y))

# 12. Modular scalars, positive symbols and optional implicit products.
print(P*GF(_sage_const_5 )(_sage_const_2 ), GF(_sage_const_5 )(_sage_const_2 )*P)
print(var("v",domain="positive").is_positive(), var("vu").is_positive())
forget()
x = ZZ(_sage_const_3 )
implicit_multiplication(True)
print(sage_eval('2x',locals={'x':x}))
print(sage_eval('2x + 3e2',locals={'x':x}), sage_eval("'2x'"))
implicit_multiplication(False)
show(lambda: sage_eval('2x',locals={'x':x}))
show(lambda: sage_eval('0_1'))