# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as err:
        print(type(err).__name__)

try:
    from sage.misc.html import MathJaxExpr
    for s in ['q','x','', ' ','y^2','(a+b)','1/3','π','2*x','t<u','x & y','<b>x</b>']:
        show(lambda: MathJaxExpr(y=s))
        show(lambda: 'before'+MathJaxExpr(y=s)+'after')
except Exception as err:
    print(type(err).__name__)
