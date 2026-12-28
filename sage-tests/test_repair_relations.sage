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
    # A floating-point number stays one.
    for r in ((x<3)*2.5, (x<3)*2.1, (x<3)+0.1, (x<3)-0.1, (x<3)/2.5, (x<3)*RDF(2.5), (x<3)+RDF(0.1),
              (x<3)*RealField(100)(2.1), (x<3)+RealField(100)(0.1), (x<3)*RDF(float(2.5)), (2.5*x<3)*2,
              (x==3)*2.5, (x!=3)*2.5, (x!=2.5)^3, (x<0.1)+1, ((2*x+1<4.2)-1)/2, (x<1)+pi.n(),
              (x<3)+(x<0.1), (x>=3)*(2.5*pi)):
        print(r)
    # Adding needs no sign.
    y = var('y')
    for a in (exp(x), exp(y), exp(-x^2), exp(sin(y)), 2^y, sqrt(x), log(x), 1/x, tan(x), sqrt(y), log(y), 1/y,
              gamma(1/3), e^1000, zeta(3)):
        show(lambda: (x<3)+a)
        show(lambda: (x<=2)-a)
        show(lambda: (x!=3)+a)
except Exception as err:
    print(type(err).__name__)
# (e^u, 2^u and pi^u are never 0, so both sides of != may be multiplied by them)
y = var('y')
for c in [exp(y), exp(-y), exp(y^2 + 1), 2^y, (1/3)^y, pi^y, -exp(y), 2*exp(y), exp(I*y)]:
    print((x != 3)*c, '|', c*(x != 3))
for c in [exp(y), exp(-y), -exp(y), 2*exp(y), exp(I*y)]:
    print((x != 3)/c)
