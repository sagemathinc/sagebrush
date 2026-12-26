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
    D = NumberField(x^3-2,'u')
    for K in (D,NumberField(x^4-3,'w'),NumberField(x^3-x-1,'r'),D.extension(x^2-5,'l')):
        for v in (K(3), K(0), K(-7), K(1/2), K.gen()):
            print([result(f) for f in (lambda:v+RIF(1),lambda:v*RIF(2),lambda:RIF(1)-v,
                lambda:v==RIF(3),lambda:RIF(3)==v,lambda:v!=RIF(3),lambda:RIF(2)+v,
                lambda:v-RIF(1),lambda:RIF(2)*v,lambda:v/RIF(1),lambda:v<RIF(5),
                lambda:RIF(1)<v,lambda:v in RIF)])
        for q in (3,0,-7,1/2,5/4):
            print(result(lambda: RIF(K(q))))
    for K in (QuadraticField(5,'s'), NumberField(x^2-3,'t'), NumberField(x^3-2,'a',embedding=1.26)):
        v = K(3)
        print([result(f) for f in (lambda:v+RIF(1),lambda:v*RIF(2),lambda:RIF(1)-v,
            lambda:v==RIF(3),lambda:RIF(4)>v,lambda:v in RIF)])
except Exception as err:
    print(type(err).__name__, str(err))
