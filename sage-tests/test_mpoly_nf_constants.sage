# a constant polynomial over a number field has no map into QQ[x, y] or ZZ[x, y] (it was read as a rational)
import operator
K = QuadraticField(2, 'a'); L = QuadraticField(3, 'b')
for A in (QQ['x,y'], ZZ['x,y']):
    x = A.gen(0)
    for B in (K['t'], L['t']):
        for p in (B(0), B(2), B.gen()):
            for f in (operator.add, operator.sub, operator.mul, operator.truediv):
                for u, v in ((x, p), (p, x)):
                    try:
                        print(A.base_ring(), p, f.__name__, f(u, v))
                    except Exception as e:
                        print(A.base_ring(), p, f.__name__, type(e).__name__)
    # (in a shared variable, dividing by zero is what is wrong)
    try:
        print(x/K['x'](0))
    except Exception as e:
        print(type(e).__name__)
x = K['x, y'].gen(0)
print(x + K['x'](2), x*K['x'](2), x/K['x'](2), K['x'](K.gen())*x)
