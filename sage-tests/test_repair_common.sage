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
    for a,b in ((pi,2),(sin(x),cos(x)),(2*sin(x),3*sin(x)),(pi*x,pi),(2*pi,3*pi),
                (sin(x)^2,sin(x)),(x,pi),(x+1,x),(cos(x),3),(x^2+1,cos(x)),(x^2,x),
                (2*x,3*x),(sin(x),x),(pi,cos(x)),(pi+x,x)):
        f = T/a + U/b
        show(lambda: f.denominator())
        show(lambda: f.numerator())
        show(lambda: f.numerator()/f.denominator() == f)
    for i in (1,2,3,4,5,6):
        f = T/(x+i)+U/x
        show(lambda: f.numerator()(1,1).subs(x=0))
        show(lambda: f.numerator()(1,1).subs(x=-i))
        show(lambda: f.numerator()/f.denominator() == f)
except Exception as err:
    print(type(err).__name__)
