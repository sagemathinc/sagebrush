import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    for s,n in [('x',3),('x_0',3),('abc',3),('ab',3),('aa',2),('x1',2),('x',0),(' a , b ',2),([' a ',' b '],2),(['x'],2),('a,a',2),('a,,b',3),('a b',1),('_a',1),('2x',2),('x!',1)]:
        show(lambda:PolynomialRing(QQ,n,s).variable_names())
    print(PolynomialRing(QQ,names=[]).variable_names())
except Exception as e:
    print(type(e).__name__, str(e))
