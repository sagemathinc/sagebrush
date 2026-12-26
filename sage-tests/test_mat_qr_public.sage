# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for F in [RDF,CDF]:
    for m,n,L in [(2,3,[1,2,3,4,5,6]),(3,2,[1,2,3,4,5,6]),(2,2,[1,2,2,4]),(2,2,[0]*4),(0,3,[]),(3,0,[]),(2,1,[0,1]),(2,1,[1.e-300,1.e-300]),(2,1,[1.e300,1.e300]),(1,1,[-3]),(1,1,[float('nan')]),(1,1,[float('inf')])]:
        try:
            A=matrix(F,m,n,L)
            Q,R=A.QR()
            print(Q.dimensions(),R.dimensions(),Q.is_immutable(),R.is_immutable())
            if m*n:
                s=max([abs(x) for x in A.list()]+[1.e-310])
                print(max(abs(x) for x in (Q*R-A).list())/s < 1.e-12,max(abs(x) for x in (Q.T*Q-identity_matrix(F,m)).list())<1.e-12,R[0,0].real()<=0)
        except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(CDF,[[CDF(0,1),2],[3,4]])
    Q,R=A.QR()
    H=matrix(CDF,[[Q[j,i].conjugate() for j in range(2)] for i in range(2)])
    print(max(abs(x) for x in (Q*R-A).list())<1.e-12,max(abs(x) for x in (H*Q-identity_matrix(CDF,2)).list())<1.e-12,R[0,0].real()<0,R[1,1].real()>0)
except Exception as e: print(type(e).__name__,str(e))
