# A number field's elements and polynomials with vectors, and with polynomials, series, fractions and quotients over
# finite fields and Z/n: K(v) and K(f) may convert, but nothing coerces (K(1)*q was q over GF(5)).  Sage 10.10's answers.
R.<x>=QQ[]; Z.<z>=ZZ[]; K.<j>=NumberField(x^2+1); y=polygen(K,'y')
F.<q>=GF(5)[]
def show(l,f):
    try: v=f(); print(l,'|',v, '|', '-' if isinstance(v,bool) or not hasattr(v,'parent') else v.parent())
    except Exception as e: print(l,'|',type(e).__name__)
for nm,V in [('Q2',vector(QQ,[1,2])),('Z2',vector([3,4])),('F2',vector(GF(5),[1,2])),('Q3',vector(QQ,[1,2,3]))]:
    show('Z3 '+nm,lambda:Z(3)(V)); show('x+1 '+nm,lambda:(x+1)(V))
    show('K[y](0) '+nm,lambda:K['y'](0)(V)); show('y '+nm,lambda:y(V)); show('K '+nm,lambda:K(V)); show('in K '+nm,lambda:V in K); show('in Ky '+nm,lambda:V in K['y'])
    show('j* '+nm,lambda:j*V); show('*j '+nm,lambda:V*j); show('j+ '+nm,lambda:j+V); show('== '+nm,lambda:j==V); show('j/ '+nm,lambda:j/V); show('Ky() '+nm,lambda:K['y'](V))
    show('y* '+nm,lambda:list(y*V)); show('y+ '+nm,lambda:y+V)
t=RR['t'].gen()
for nm,f in [('t',t),('RR1',RR['t'](1)),('q',q),('F1',F(1))]:
    show('j*'+nm,lambda:j*f); show(nm+'*j',lambda:f*j); show('j+'+nm,lambda:j+f); show('j=='+nm,lambda:j==f); show('K(1)=='+nm,lambda:K(1)==f); show('in '+nm,lambda:f in K); show('j/'+nm,lambda:j/f); show('y('+nm,lambda:y(f)); show('y*'+nm,lambda:y*f); show('y+'+nm,lambda:y+f)
print('---')
K.<j>=NumberField(polygen(QQ)^2+1); y=polygen(K,'y'); F.<q>=GF(5)[]; G=GF(25,'g')['q']; g=G.gen()
L=GF(5)
for f in [lambda:K(1)*q,lambda:q*K(1),lambda:q+K(1),lambda:K(1)+q,lambda:q-K(2),lambda:K(2)-q,lambda:q/K(2),lambda:K(1)/q,lambda:q==K(1),lambda:F(1)==K(1),lambda:K(1)==F(1),lambda:K(1)*g,lambda:g+K(1),lambda:q(K(1)),lambda:L(2)*K(1),lambda:L(2)==K(2),lambda:q*QQ(1),lambda:QQ(1/2)*q,lambda:K(1)*GF(5)['a,b'].gen(),lambda:K(1)*GF(5)[['t']].gen(),lambda:y(L(2)),lambda:K['y'](1)==G(1),lambda:QQ['x'](1)==F(1),lambda:K['y'](1)==L(1),lambda:K(1)*matrix(GF(5),[[1]]),lambda:K(1)*vector(GF(5),[1,2]), lambda:GF(25,'g').gen()*K(1), lambda:q%K(2), lambda:Zmod(6)(2)*K(1), lambda:Zmod(6)["x"].gen()*K(1)]:
    try: print(f())
    except Exception as e: print(type(e).__name__)
print('---')
K.<j>=NumberField(polygen(QQ)^2+1); y=polygen(K,'y'); F.<q>=GF(5)[]; M.<a,b>=GF(5)[]; S.<t>=GF(5)[[]]; T.<s>=PolynomialRing(GF(5)); H=GF(25,'g'); W.<c,d>=H[]; Z6=Zmod(6)
import operator as op
xs={'K1':K(1),'K0':K(0),'j':j,'y':y,'Ky1':K['y'](1),'Kz1':K['q'](1),'Kq':K['q'].gen()}
rs={'q':q,'a':a,'a/b':a/b,'t':t,'1/q':1/q,'c':c,'g':H['g1'].gen(),'x6':Z6['x'].gen(),'Lt':1/t,'E.x':F.quotient(q^2+2).gen()}
for n,r in rs.items():
    for m,k in xs.items():
        o=[]
        for f in (op.add,op.sub,op.mul,op.truediv,op.eq):
            for u,v in ((k,r),(r,k)):
                try: o.append(str(f(u,v)))
                except Exception as e: o.append(type(e).__name__[:4])
        print(n,m,' '.join('['+z+']' for z in o))
