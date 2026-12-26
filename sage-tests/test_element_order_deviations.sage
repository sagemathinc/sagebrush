# rewritten from public sources: Sage 10.10 printed answers and IEEE 754 §5.11
import sys, operator
sys.tracebacklimit=0
def probe(a,b):
    for left,right in [(a,b),(b,a)]:
        try:
            bits=[int(f(left,right)) for f in (operator.eq,operator.ne,operator.lt,operator.le,operator.gt,operator.ge)]
            print(bits, sorted([left,right])[0] is left, min(left,right) is left, max(left,right) is left)
        except Exception as e:
            print(type(e).__name__,str(e))
def exercise():
    # IEEE unordered comparisons replace contradictory strict orders and ties.
    for C in [CC,CDF,ComplexField(100)]:
        n = RR("NaN")
        probe(C(n), C(0))
        probe(C(0,n), C(1))
        probe(C(0,n), C(0,n))
        probe(C['x']([C(n),1]), C['x']([0,1]))
    # Rational algebraic values keep their exact order at a rounding tie.
    probe(AA(1/3),RR(1/3))
    probe(QQbar(1/3),CC(1/3))
    probe(AA(1)+2^-80,RR(1))
    probe(QQbar(1)+2^-80,CC(1))
    probe(AA(2/7),RR(2/7))
    probe(AA(2^-2000),RDF(0))
    # Distinct real parts take precedence at arbitrarily small separation.
    r=AA(2).sqrt()
    i=QQbar(-1).sqrt()
    for n in [200,1000]:
        probe(r,r+2^-n)
        probe(QQbar(1)+i,QQbar(1+2^-n)-i)
    # A single exact order even when both greater comparisons were true.
    x=QQ['x'].gen()
    for K in (NumberField(x^3-5,'g'), NumberField(x^4+x+3,'h'), CyclotomicField(5)):
        a=K.gen()
        probe(a, K(1))
        probe(a, a+1)
    # Algebraic roots are rounded once.
    for P in [RDF['x'],CDF['x']]:
        try: print(factor(P.gen()^2-7))
        except Exception as e:print(type(e).__name__,str(e))
    # Comparison leaves a foreign Python type the reflected operation.
    class Other:
        def __gt__(self,other):
            return 'reflected'
    for value in [CC(1),CDF(1),ComplexField(24)(1),AA(1),GF(9,'g').gen(),x,factor(2)]:
        try: print(value < Other())
        except Exception as e:print(type(e).__name__,str(e))
try:exercise()
except Exception as e:print('FATAL',type(e).__name__,str(e))
try:
    for A in (GF(3),GF(7),GF(25,'a')):
        u,v=PolynomialRing(A,'u,v').gens()
        a,b,c=u,-u+v,v-1
        print((a<b,b<c,c<a),sorted([a,b,c]),sorted([b,c,a]),sorted([c,a,b]),(a*b*c).factor())
except Exception as e:print('FATAL',type(e).__name__,str(e))

try:
    q=QQ['x'].gen()
    c=NumberField(q^2-2,'c',embedding=RR(2).sqrt()).gen()
    d=NumberField(q^3-2,'d',embedding=RR(2)^(1/3)).gen()
    probe(c,d)
    probe(c^0,d^0)
    probe(c,NumberField(q^2-3,'e',embedding=RR(3).sqrt()).gen())
    a=QuadraticField(3,'a').gen()
    b=QuadraticField(5,'b').gen()
    z=CyclotomicField(8).gen()
    r=z+z^-1
    probe(a,b)
    probe(r,d)
    probe(r,AA(2).sqrt())
    probe(r,RR(1))
    print(sorted([b,a,d,r]),min(a,b),max(a,b))
    print(SR(I)==I, SR(2)==I, I==SR(I), I!=SR(2))
    print(len({I,QuadraticField(-1,'j').gen()}))
    print(-I<z^2,I<z)
    for F in [AA,QQbar]:
        probe(F['t'](2/7),RR['t'](2/7))
        probe(F['t'](2/7),RR(2/7))
    K=NumberField(q^3-5,'v')
    print(sorted([K(3),K(1),K(2)]),K(1)<K(3),K(3)>K(1))
except Exception as err:print('FATAL',type(err).__name__,str(err))

try:
    c=DirichletGroup(5).gen()
    for v in [1.0*I,I*RDF(1),I*RealField(100)(1)]:
        print(c(2)==v,v==c(2),c(2)!=v,c(2)<v,c(2)>v)
    C=CyclotomicField(17)
    u=C.gen()+2
    v=CyclotomicField(34)(u)
    print(len({u,v}),{v:1}[u])
    f=factor(RDF['t'].gen()^2-3)
    print(f==factor(RR['t'].gen()^2-3),f==factor(CC['t'].gen()^2-3))
    for K in [AA,QQbar]:
        try: print(sin(pi^2) in K)
        except NotImplementedError as err: print(type(err).__name__,str(err))
except Exception as err: print('FATAL',type(err).__name__,str(err))
