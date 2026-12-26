# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for R in [ZZ,QQ,GF(5),GF(4,'a'),GF(9,'b'),Zmod(8),RDF,CDF,SR,QuadraticField(2,'u')]:
    try:
        A=matrix(R,2,3,range(6))
        A[-1,-2]=7
        A[0]=[3,4,5]
        A[:,2]=vector(R,[8,9])
        A[:,0:2]=matrix(R,[[1,2],[3,4]])
        print(A.list(), A.matrix_from_rows_and_columns([1,0,1],[2,0]).list())
        A[[1,0],[0,-1]]=[[6,7],[8,9]]
        A[:1,:2]=3
        print(A.list(),A.matrix_from_rows_and_columns([], [0,0]).dimensions())
    except Exception as e: print(type(e).__name__,str(e))
for R in [QQ['t'],GF(5)['t']]:
    try:
        t=R.gen()
        A=matrix([[t,1],[0,t]])
        A[0,1]=t+1
        A[1]=[2,3]
        print(A.list(),A.base_ring()==R)
    except Exception as e: print(type(e).__name__,str(e))
for k,x in [((2,0),1),((1,-4),1),(0,[2]),((0,0),1/2),((slice(None),0),vector([1]))]:
    try:
        A=matrix(ZZ,2,3,range(6))
        A[k]=x
    except Exception as e: print(type(e).__name__,str(e),A.list())
try:
    A.set_immutable()
    A[0,0]=2
except Exception as e: print(type(e).__name__,str(e))
try: print(A.matrix_from_rows_and_columns([-1],[0]))
except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(ZZ,2,3,range(6))
    A[0,:0]=1/2
    A[[0,0],[0,0]]=[[1,2],[3,4]]
    A[::-1,::-1]=A
    print(A.list())
except Exception as e: print(type(e).__name__,str(e))
