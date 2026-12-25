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
