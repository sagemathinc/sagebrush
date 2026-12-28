# rewritten from public sources: printed answers of Sage 10.10.
import sys
sys.tracebacklimit = 0

def t(f):
    try: return f()
    except Exception as e: return type(e).__name__

# A negative power of a Newton polygon is its reflection in the origin.
x = Qp(3)['t'].gen()
P = (1+3*x+27*x^2).newton_polygon()
N = P.parent()
A = P^(-1)
print(A+A==A, A*A==A^2, (A*A).vertices(), A.slopes(), A.last_slope())
L = [('P',P), ('T',N([1,2],last_slope=4)), ('U',N([(0,0),(3,1)])), ('W',N([(-1,2),(0,0),(4,1),(5,5)])), ('ray',N([(1,1)],last_slope=2)), ('zero',N.zero())]
xs = [-10,-6,-4,-3,-5/2,-2,-3/2,-1,-1/2,0,1/2,1,2,3,4,10,oo,-oo]
for name,p in L:
    print(name, p, p.vertices(), p.slopes(), p.last_slope())
    for e in [2,1,1/2,0,-1/2,-1,-2]:
        A = p^e
        print(e, A, A.vertices(), A.slopes(repetition=False), A.last_slope(), bool(A))
        print([A(a) for a in xs])
        print([(A^(-1))(a) for a in xs])
        print((A^(-1))^(-1)==A, A+A==A, A*A==A^2, A+N.zero()==A, A*N.zero()==N.zero(), 0*A, A+0==A, A*A)
# Sums, products and powers of reflected polygons.
for a,p in L:
    for b,q in L:
        A = p^(-1); B = q^(-1)
        print(a, b, A+B, A*B, A==B, A!=B, (A+B)^(-1)==p+q, (A*B)^(-1)==p*q, [(A+B)(c) for c in [-3..0]], [(A*B)(c) for c in [-3..0]])
for name,p in L:
    print(name, [(p^(-a))*(p^(-b))==p^(-a-b) and (p^(-a))^b==p^(-a*b) and (p^(-a))^(-b)==p^(a*b) for a in [1,2,1/2,3] for b in [1,2,1/2,3]])
# The last slope comes back with the next negative power.
T = N([1,2], last_slope=4)
print(((T^(-1))^(-1))(3), (T^(-1))^(-1), (T^(-1)*T^(-2))^(-1), T^(-1)==P^(-1), T^(-1)==T)
Z = N([(0,1)], last_slope=0)
print([t(lambda: N([(0,1)],last_slope=s)(oo)) for s in [-1,0,1,oo]], Z(5), Z(-oo), (Z^(-1))(oo))
