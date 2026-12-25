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
    # The chosen rounding rule gives a tie even when the exact value is larger.
    probe(AA(1/3),RR(1/3))
    probe(QQbar(1/3),CC(1/3))
    probe(AA(1)+2^-80,RR(1))
    # Distinct real parts take precedence at arbitrarily small separation.
    r=AA(2).sqrt()
    i=QQbar(-1).sqrt()
    for n in [200,1000]:
        probe(r,r+2^-n)
        probe(QQbar(1)+i,QQbar(1+2^-n)-i)
    # A partial p-adic comparison and a nonreal or absent embedding are OPEN.
    t=Qp(3)['t'].gen()
    probe(t,t+1)
    x=QQ['x'].gen()
    u=NumberField(x^2-2,'u').gen()
    probe(u,u+1)
    # No convention for the order of genuinely multivariate factors.
    try:
        a,b=PolynomialRing(GF(7),'a,b').gens()
        print(factor(a*b))
    except Exception as e:print(type(e).__name__,str(e))
    # Mixed symbolic bases, uncertified splitting and unshared exponent ranges.
    probe(SR['t'].gen(),ZZ['t'].gen())
    probe(ComplexField(100)(2^1100),CDF(1))
    for P in [RR['x'],CC['x'],AA['x']]:
        try: print(factor(P.gen()^2+1))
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
