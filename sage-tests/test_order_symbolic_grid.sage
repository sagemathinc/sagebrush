# Algebraic numbers beside symbolic expressions, on both sides of each operation.
import operator
import sys
sys.tracebacklimit = 0

def s(f):
    try: return str(f())
    except Exception as e: return type(e).__name__

x = SR.var('x')
ev = matrix(QQ, 2, [0,1,-1,0]).eigenvalues()
numbers = [('AA(1)',AA(1)),('AA(sqrt2)',AA(2).sqrt()),('QQbar(I)',QQbar(I)),('QQbar(1+I)',QQbar(1+I)),('ev0',ev[0]),('ev1',ev[1])]
expressions = [('I',SR(I)),('I*pi',I*pi),('I*x',I*x),('pi',SR(pi)),('x',x),('pi+1',pi+1),('sqrt(2)*I',sqrt(2)*I),('exp(I)',exp(SR(I))),('exp(x)',exp(x)),('x^2',x^2),('pi^I',pi^I)]
operations = [('+',operator.add),('-',operator.sub),('*',operator.mul),('/',operator.truediv),('^',operator.pow)]
for a, v in numbers:
    for b, e in expressions:
        for o, f in operations:
            for side, g in ((a+' '+o+' '+b, lambda: f(v,e)), (b+' '+o+' '+a, lambda: f(e,v))):
                n = lambda: SR(g()).subs(x=2).n(digits=10)
                print(side, '|', s(g), '|', s(lambda: exp(g())), '|', s(n), '|', s(lambda: SR(g()).subs(x=2).real()), '|', s(lambda: SR(g()).subs(x=2).imag()))
