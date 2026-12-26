# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    B = QQ['w']['x,y']
    A = Frac(B)
    print(A(3) == CDF(3))
    for c in (0, 1, -1, 2, -2, 7/2, -5/4, 1/3, -1/5, 2^60+1, 1/2^40, -13):
        z = A(c)
        d = CDF(c)
        print(z == d, d == z, z != d, z == CDF(c,1), z == CDF(-c))
    t, u = B.gens()
    for z in (A(t), A(t/u), A(t+1), A(B.base_ring().gen())):
        print(z == CDF(0), z == CDF(1))
except Exception as err:
    print(type(err).__name__, str(err))
