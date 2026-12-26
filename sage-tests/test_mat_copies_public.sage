# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
from copy import copy,deepcopy
for R in [ZZ,QQ,GF(2),GF(5),GF(4,'a'),GF(9,'b'),Zmod(8),RDF,CDF,SR,QuadraticField(2,'u')]:
    try:
        A=matrix(R,2,2,[1,2,3,4])
        A.subdivide([1],[1])
        D=deepcopy(A)
        D[0,0]=0
        A.set_immutable()
        B=copy(A)
        B[1,1]=0
        print(B.is_mutable(),D.is_mutable(),B.subdivisions(),D.subdivisions(),A.list())
        if R in [ZZ,QQ,SR,GF(4,'a')]:
            print(deepcopy(A).is_immutable())
    except Exception as e: print(type(e).__name__,str(e))
for R in [QQ['t'],GF(5)['t']]:
    try:
        A=matrix([[R.gen(),1]])
        A.set_immutable()
        B=copy(A)
        B[0,0]=0
        print(B.base_ring()==R,A.list(),deepcopy(A).is_immutable())
    except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(SR,1)
    B=matrix([[2]])
    A[0,0]=B
    C=deepcopy(A)
    B[0,0]=5
    print(A.list(),C.list(),C[0,0].pyobject() is B)
except Exception as e: print(type(e).__name__,str(e))
