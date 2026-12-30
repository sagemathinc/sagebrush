# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for R in [ZZ,QQ,GF(2),GF(5),GF(4,'a'),GF(9,'b'),QuadraticField(2,'u')]:
    try:
        A=matrix(R,[[0,1,0],[0,0,2],[1,0,0]])
        for row in [[0,0,0],[2,0,0],[1,1,1]]:
            print(A.maxspin(vector(R,row)))
        print(identity_matrix(R,3).maxspin(vector(R,[1,2,3])))
    except Exception as e: print(type(e).__name__,str(e))
try: print(matrix(QQ,[[1/2,1],[0,1/3]]).maxspin(vector(QQ,[1/3,2])))
except Exception as e: print(type(e).__name__,str(e))
try: print(matrix(ZZ,2).maxspin([1,2]))
except Exception as e: print(type(e).__name__,str(e))
for R in [QQ['t'],GF(5)['t']]:
    try:
        t=R.gen()
        A=matrix([[t,1],[0,t]])
        print(A.maxspin(vector(R,[1,0])))
    except Exception as e: print(type(e).__name__,str(e))
