# Generated from ../test_number_fields_and_residues.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_5 = Integer(5); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0); _sage_const_25 = Integer(25); _sage_const_6 = Integer(6)# A number field's elements and polynomials with vectors, and with polynomials, series, fractions and quotients over
# finite fields and Z/n: K(v) and K(f) may convert, but nothing coerces (K(1)*q was q over GF(5)).  Sage 10.10's answers.
R = QQ['x']; (x,) = R._first_ngens(1); Z = ZZ['z']; (z,) = Z._first_ngens(1); K = NumberField(x**_sage_const_2 +_sage_const_1 , names=('j',)); (j,) = K._first_ngens(1); y=polygen(K,'y')
F = GF(_sage_const_5 )['q']; (q,) = F._first_ngens(1)
def show(l,f):
    try: v=f(); print(l,'|',v, '|', '-' if isinstance(v,bool) or not hasattr(v,'parent') else v.parent())
    except Exception as e: print(l,'|',type(e).__name__)
for nm,V in [('Q2',vector(QQ,[_sage_const_1 ,_sage_const_2 ])),('Z2',vector([_sage_const_3 ,_sage_const_4 ])),('F2',vector(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_2 ])),('Q3',vector(QQ,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ]))]:
    show('Z3 '+nm,lambda:Z(_sage_const_3 )(V)); show('x+1 '+nm,lambda:(x+_sage_const_1 )(V))
    show('K[y](0) '+nm,lambda:K['y'](_sage_const_0 )(V)); show('y '+nm,lambda:y(V)); show('K '+nm,lambda:K(V)); show('in K '+nm,lambda:V in K); show('in Ky '+nm,lambda:V in K['y'])
    show('j* '+nm,lambda:j*V); show('*j '+nm,lambda:V*j); show('j+ '+nm,lambda:j+V); show('== '+nm,lambda:j==V); show('j/ '+nm,lambda:j/V); show('Ky() '+nm,lambda:K['y'](V))
    show('y* '+nm,lambda:list(y*V)); show('y+ '+nm,lambda:y+V)
t=RR['t'].gen()
for nm,f in [('t',t),('RR1',RR['t'](_sage_const_1 )),('q',q),('F1',F(_sage_const_1 ))]:
    show('j*'+nm,lambda:j*f); show(nm+'*j',lambda:f*j); show('j+'+nm,lambda:j+f); show('j=='+nm,lambda:j==f); show('K(1)=='+nm,lambda:K(_sage_const_1 )==f); show('in '+nm,lambda:f in K); show('j/'+nm,lambda:j/f); show('y('+nm,lambda:y(f)); show('y*'+nm,lambda:y*f); show('y+'+nm,lambda:y+f)
print('---')
K = NumberField(polygen(QQ)**_sage_const_2 +_sage_const_1 , names=('j',)); (j,) = K._first_ngens(1); y=polygen(K,'y'); F = GF(_sage_const_5 )['q']; (q,) = F._first_ngens(1); G=GF(_sage_const_25 ,'g')['q']; g=G.gen()
L=GF(_sage_const_5 )
for f in [lambda:K(_sage_const_1 )*q,lambda:q*K(_sage_const_1 ),lambda:q+K(_sage_const_1 ),lambda:K(_sage_const_1 )+q,lambda:q-K(_sage_const_2 ),lambda:K(_sage_const_2 )-q,lambda:q/K(_sage_const_2 ),lambda:K(_sage_const_1 )/q,lambda:q==K(_sage_const_1 ),lambda:F(_sage_const_1 )==K(_sage_const_1 ),lambda:K(_sage_const_1 )==F(_sage_const_1 ),lambda:K(_sage_const_1 )*g,lambda:g+K(_sage_const_1 ),lambda:q(K(_sage_const_1 )),lambda:L(_sage_const_2 )*K(_sage_const_1 ),lambda:L(_sage_const_2 )==K(_sage_const_2 ),lambda:q*QQ(_sage_const_1 ),lambda:QQ(_sage_const_1 /_sage_const_2 )*q,lambda:K(_sage_const_1 )*GF(_sage_const_5 )['a,b'].gen(),lambda:K(_sage_const_1 )*GF(_sage_const_5 )[['t']].gen(),lambda:y(L(_sage_const_2 )),lambda:K['y'](_sage_const_1 )==G(_sage_const_1 ),lambda:QQ['x'](_sage_const_1 )==F(_sage_const_1 ),lambda:K['y'](_sage_const_1 )==L(_sage_const_1 ),lambda:K(_sage_const_1 )*matrix(GF(_sage_const_5 ),[[_sage_const_1 ]]),lambda:K(_sage_const_1 )*vector(GF(_sage_const_5 ),[_sage_const_1 ,_sage_const_2 ]), lambda:GF(_sage_const_25 ,'g').gen()*K(_sage_const_1 ), lambda:q%K(_sage_const_2 ), lambda:Zmod(_sage_const_6 )(_sage_const_2 )*K(_sage_const_1 ), lambda:Zmod(_sage_const_6 )["x"].gen()*K(_sage_const_1 )]:
    try: print(f())
    except Exception as e: print(type(e).__name__)
print('---')
K = NumberField(polygen(QQ)**_sage_const_2 +_sage_const_1 , names=('j',)); (j,) = K._first_ngens(1); y=polygen(K,'y'); F = GF(_sage_const_5 )['q']; (q,) = F._first_ngens(1); M = GF(_sage_const_5 )['a, b']; (a, b,) = M._first_ngens(2); S = GF(_sage_const_5 )[['t']]; (t,) = S._first_ngens(1); T = PolynomialRing(GF(_sage_const_5 ), names=('s',)); (s,) = T._first_ngens(1); H=GF(_sage_const_25 ,'g'); W = H['c, d']; (c, d,) = W._first_ngens(2); Z6=Zmod(_sage_const_6 )
import operator as op
xs={'K1':K(_sage_const_1 ),'K0':K(_sage_const_0 ),'j':j,'y':y,'Ky1':K['y'](_sage_const_1 ),'Kz1':K['q'](_sage_const_1 ),'Kq':K['q'].gen()}
rs={'q':q,'a':a,'a/b':a/b,'t':t,'1/q':_sage_const_1 /q,'c':c,'g':H['g1'].gen(),'x6':Z6['x'].gen(),'Lt':_sage_const_1 /t,'E.x':F.quotient(q**_sage_const_2 +_sage_const_2 ).gen()}
for n,r in rs.items():
    for m,k in xs.items():
        o=[]
        for f in (op.add,op.sub,op.mul,op.truediv,op.eq):
            for u,v in ((k,r),(r,k)):
                try: o.append(str(f(u,v)))
                except Exception as e: o.append(type(e).__name__[:_sage_const_4 ])
        print(n,m,' '.join('['+z+']' for z in o))