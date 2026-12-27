# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    F = GF(4)
    K = GF(16)
    M = matrix(F,[[1,F.gen()],[0,1]])
    print(GL(2,F)(M) in GL(2,K), MatrixGroup(M,identity_matrix(K,2)).order(),
          identity_matrix(GF(3),2) in GL(2,Integers(3)))
except Exception as e:
    print(type(e).__name__)

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)

def check(F, K):
    G,H = GL(2,F),GL(2,K)
    M = matrix(F,[[1,F.gen()],[0,1]])
    x = G(M)
    y = matrix(K,[[1,K.gen()],[0,1]])
    I2 = identity_matrix(K,2)
    print(F,K)
    show(lambda: (M in H, x in H, I2 in G, H.one() in G, y in G, H(y) in G))
    show(lambda: (x in SL(2,K), x in MatrixGroup([y])))
    show(lambda: (MatrixGroup(M,I2).order(),MatrixGroup(I2,M).order(),MatrixGroup(M,I2).base_ring().order()))
    def roundtrip():
        z = H(x)
        r = G(z)
        return (z.matrix().list(), z in G, z.matrix() in G, r == x, z == 0,
                z == None, r == 0, r == None, z in H.subgroup([z]))
    show(roundtrip)

for F,K in ((GF(4),GF(16)),(GF(4),GF(64)),(GF(8),GF(64)),(GF(9),GF(81)),
            (GF(25),GF(625)),(GF(4,prefix='b'),GF(16)),(GF(4),GF(8)),
            (GF(4,'a'),GF(16)),(GF(4),GF(16,'b')),(GF(4,'a'),GF(16,'b')),
            (GF(4,'a'),GF(4,'b')),(GF(2),GF(4)),(GF(3),GF(9)),
            (GF(3),Integers(3)),(GF(5),Integers(5)),(Integers(3),GF(3)),
            (Integers(3),GF(9)),(GF(4),GF(9))):
    try:
        check(F,K)
    except Exception as e:
        print(type(e).__name__)
