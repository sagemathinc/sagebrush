# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def result(f):
    try:
        return str(f())
    except Exception as err:
        return type(err).__name__

try:
    x = polygen(QQ, 'x')
    K = QuadraticField(5,'s')
    D = NumberField(x^3-2,'u')
    L = D.extension(x^2-3,'l')
    M = L.extension(x^2-5,'m')
    for F in (K, QuadraticField(-1,'i'), CyclotomicField(3), D, L, M, K.maximal_order()):
        print(result(lambda: F(None)))
        for v in (None,'0','1',[0,0],(0,0),[1,0],(1,0)):
            for u in (F(0),F(1)):
                print([result(f) for f in (lambda:u==v,lambda:v==u,lambda:u!=v,lambda:v!=u,
                    lambda:u<v,lambda:v<u,lambda:u+v,lambda:v+u,lambda:v in F)])
    for u in (0*I, I, 1+2*I):
        for v in (None,'0',[0,0],(0,0)):
            print([result(f) for f in (lambda:u==v,lambda:v==u,lambda:u!=v,lambda:v!=u,
                lambda:u<v,lambda:v<u,lambda:u+v,lambda:v+u)])
except Exception as err:
    print(type(err).__name__, str(err))
