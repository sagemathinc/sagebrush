# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for R in [GF(2),GF(3),GF(4,'a'),GF(9,'b'),Zmod(4)]:
    try:
        print([A.list() for A in MatrixSpace(R,1,2).list()])
        print([A.dimensions() for A in MatrixSpace(R,0,3).list()])
        A=matrix(R,[[1,0],[0,1]])
        A.subdivide([1],[1])
        print(A.str({0:'.',1:'hi'}))
        print(A.str(lambda x:'*'))
    except Exception as e: print(type(e).__name__,str(e))
for R,S in [(ZZ,QQ),(ZZ,GF(5)),(QQ,GF(3)),(GF(2),GF(4,'a')),(GF(5),QQ),(QQ,SR),(ZZ,RDF),(ZZ,CDF)]:
    try:
        A=matrix(R,[[1,2]])
        print(A.base_extend(S).list(),MatrixSpace(R,1,2).base_extend(S).base_ring()==S,A.base_extend(R) is A)
    except Exception as e: print(type(e).__name__,str(e))
for R in [ZZ,QQ,RDF]:
    try: print(MatrixSpace(R,0,2).list())
    except Exception as e: print(type(e).__name__,str(e))
try: print(matrix(QQ,[[1]]).base_extend(ZZ))
except Exception as e: print(type(e).__name__,str(e))
try: print(MatrixSpace(GF(5),2).base_extend(SR).base_ring()==SR,matrix(GF(5),2,0).base_extend(SR).dimensions())
except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(GF(5),[[2,4],[1,2]])
    E,T=A.echelon_form(transformation=True)
    print(E.list(),T*A==E)
except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(GF(5),2,3,range(6))
    for h,v in [([0,1,2],[0,1,2,3]),([1,1],[1,1])]:
        A.subdivide(h,v)
        print(A.str({0:'##',1:'!'}))
except Exception as e: print(type(e).__name__,str(e))
try:
    K=GF(4,'a')
    A=matrix(GF(2),[[0,1]])
    print(A.base_extend(K).base_ring()==K)
    print(A.base_extend(QQ))
except Exception as e: print(type(e).__name__,str(e))
