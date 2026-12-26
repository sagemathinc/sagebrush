# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
for R in [ZZ,QQ,GF(5),GF(4,'a'),GF(9,'b')]:
    try:
        A=matrix(R,[[1,1,0],[0,1,0],[0,0,1]])
        lam,S,e=A.eigenspaces_right(algebraic_multiplicity=True)[0]
        print(lam,e,S.dimension(),S.degree(),S)
        w=S.gen(0)
        print(w.parent()==S,w.is_immutable(),S.basis_matrix().is_immutable(),S.gens())
        print(w in S,0 in S,[1,0,0] in S,vector(R,[0,1,0]) in S,S.coordinate_vector(w))
        T=S.ambient_vector_space().subspace(S.basis())
        print(T==S,hash(T)==hash(S),S.subspace([w]).dimension())
        print(all(A*v==lam*v for v in S.basis()))
        print(A.eigenspaces_left()[0][1].basis_matrix().list())
        D,P=A.eigenmatrix_right()
        print(D.list(),P.list(),A*P==P*D)
    except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(QQ,[[1,1],[0,2]])
    for a,S in A.eigenspaces_right():
        v=S.gen()
        print(a,v,(v+v).parent()==S,S.coordinate_vector(v+v))
except Exception as e: print(type(e).__name__,str(e))
for fmt in ['all','galois']:
    try:
        A=matrix(QQ,[[0,2],[1,0]])
        for lam,S in A.eigenspaces_right(format=fmt):
            w=S.gen()
            print(w in S,S.coordinate_vector(w),S.subspace([w])==S,hash(S)==hash(S))
    except Exception as e: print(type(e).__name__,str(e))
try:
    A=matrix(GF(5),[[0,1],[2,0]])
    lam,S=A.eigenspaces_right(format='galois')[0]
    print(lam^2==2,S.dimension(),S.gen()[1]==lam*S.gen()[0])
except Exception as e: print(type(e).__name__,str(e))
try:
    S=matrix(QQ,[[1,1],[0,2]]).eigenspaces_right()[0][1]
    print(S.subspace([[0,1]]))
except Exception as e: print(type(e).__name__,str(e))
