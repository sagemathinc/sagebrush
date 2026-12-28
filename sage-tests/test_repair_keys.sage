# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    T,U = SR['t,u'].gens()
    show(lambda: {T/U:5}[T/U])
    for n in (T,U,T+U,T^2+U,T*U,2*T+U):
        for d in (T,U,T+U):
            show(lambda: {n/d:7}[n/d])
except Exception as err:
    print(type(err).__name__)
