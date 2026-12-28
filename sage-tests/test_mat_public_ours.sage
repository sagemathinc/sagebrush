# rewritten from public sources: Sage 10.10 printed answers, Golub and Van Loan §§5.1–5.2, 7.7
import sys
sys.tracebacklimit=0
# The entries before the one that fails are assigned, as in Sage.
for R in [ZZ,Zmod(6)]:
    A=matrix(R,[[2,3],[4,5]])
    try: A[0]=[1,1/2]
    except Exception as e: print(type(e).__name__,A.list())
# Ordinary eigenvalues cannot stand in for a matrix pencil.
for R in [ZZ,QQ,GF(5),RDF,CDF]:
    A=matrix(R,[[1,2],[0,3]])
    try: print(A.eigenmatrix_right(2*A))
    except Exception as e: print(type(e).__name__,str(e))
    if R in [RDF,CDF]:
        try: print(A.eigenvalues(2*A))
        except Exception as e: print(type(e).__name__,str(e))
# Scaled reflectors keep finite columns finite.
for R in [RDF,CDF]:
    try:
        A=matrix(R,[[1.e308],[1.e308]])
        Q,T=A.QR()
        print(max(abs(x) for x in (Q.T*Q-identity_matrix(R,2)).list())<1.e-12,max(abs(x) for x in (Q*T-A).list())<1.e296)
    except Exception as e: print(type(e).__name__,str(e))
# Budget check before building the list.
try: print(len(MatrixSpace(GF(3),100,100).list()))
except Exception as e: print(isinstance(e,MemoryError))
