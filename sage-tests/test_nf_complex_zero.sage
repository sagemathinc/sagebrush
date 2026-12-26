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
    C = CyclotomicField(5)
    show(lambda: 2.0jr*C(-1))
    for z in (2.0jr, -2.0jr, complex(2,0), complex(-2,0), complex(0,-3)):
        for d in (-2,-1,0,1,2):
            show(lambda: (z*C(d), C(d)*z))
except Exception as err:
    print(type(err).__name__, str(err))
