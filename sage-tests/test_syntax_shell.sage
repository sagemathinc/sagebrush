# Sage 10.10. Exercise syntax as well as the objects it acts on.
import sys
sys.tracebacklimit = int(0)

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

R.<t> = QQ[]
J = (t^2-4, t^2+t-2)*R
print(J)
print(R*[2*t+4], (t+1)*R)
D = (2*t-1)*J*R.ideal(t^2+1)
print(D.gen(), D.reduce(t^6))
B = R.quo(D)
print(B(t^6), B(t^6).lift())
print((J*0).reduce(t+3))

K.<u> = GF(7)[]
show(lambda: K^(-2))
print((K^2).rank(), (K^2)([u, 1]))
print(((u^2-1,u-1)*K).gen())

A.<a,b,c> = QQ[]
p = 9 + 4*a*b + 6*a*b*c
print(p[a*b], p[1,1,0], p[(1,1,1)], p[2*a*b], p[A(1)], p[b])
for key in [A(0), (1,0), (-1,0,0), (2^31,0,0), QQ['j,k'].gen()]:
    show(lambda: p[key])
H = A.ideal(a+b, (a-b)*(a+2*b))
print(H.1(b=3))
print(QQ['a'](H.1(b=3)).roots())

v = SR.var('v', 12)
print(len(v), v[0]+v[11], SR.var('r', 1), SR.var('s', n=3))
print(var('zz', n=2), zz1)
print(SR.var('abc', 'alpha'), var('xv','yv'))
for count in [0, -1]:
    show(lambda: SR.var('w', count))
show(lambda: SR.var('w q', 2))
show(lambda: var('w', 2))

for text in ['', '\n', '# comment\n', 'pass\n']:
    show(lambda: compile(text, '<test>', 'single') is not None)
print(compile('', '<test>', 'exec') is not None)

S = Subsets(5, 3)
print(S[5], S[-2], Subsets(5)[6])
show(lambda: S[10])
show(lambda: S[-11])
print(S[2:6:2])
print(EllipticCurve([1,-1,0,4,3]).gens())
print(EllipticCurve([1,-1,0,3,3]).gens())
