# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    q = var('q',domain='real')
    for r in (x<3,x<=3,x==3,x!=3,x>3):
        for a in (exp(q),log(q^2+1),1/(q^2+1),exp(2*q),log(q^4+2),1/(q^4+3)):
            show(lambda: r+a)
            show(lambda: r-a)
    for a in (exp(I),exp(2*I),exp(3*I),exp(-I),exp(-2*I),I):
        show(lambda: (x!=3)*a)
        show(lambda: (x!=3)/a)
    for k in (3,5,7,9):
        show(lambda: (x!=3)^AA(k))
except Exception as err:
    print(type(err).__name__)
