# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    x = polygen(QQ)
    K = NumberField(x^3-2, 'a')
    a = K.gen()
    C = CyclotomicField(5)
    for v in (0.5+0, 0.1+0, 0.5*1, sum([0.5]), -0.75+0, 0.375*1, 1*0.125, 0+0.04,
              0.2+0, 0.1+0.2, sum([0.25,0.5]), 0.125-0, 1.2/2, -0.0075*1,
              0.1234567890123456+0, 0.123456789012345678901+0, RR(1/7), RealField(100)(1/11)):
        show(lambda: (K(v), C(v)))
    for v in ([0.5+0,1,0], [0.1+0,1,0], [1,1*0.25,0], [0,0,sum([0.9])], (0.125+0,1,-0.75*1)):
        show(lambda: K(v))
except Exception as err:
    print(type(err).__name__, str(err))
