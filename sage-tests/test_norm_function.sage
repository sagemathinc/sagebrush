# norm(x) is x.norm(), and an error for what has none; the norm of a matrix is its operator 2-norm.
def t(f):
    try: return repr(f())
    except Exception as e: return type(e).__name__
K=QuadraticField(2,'a'); R=QQ['x']; X=R.gen()
for x in [matrix([[1,2],[3,4]]), matrix(QQ,[[1/2,2]]), matrix(GF(7),[[1,2],[3,4]]), matrix(RDF,[[1,2],[3,4]]), matrix(SR,[[1,2],[3,4]]), matrix(K,[[K.gen(),1]]), matrix(ZZ,0,0), X, X^2+1, X/(X+1), 3, -3, 3/4, -3/4, float(-2.5), complex(1,2), -2.5, RDF(-2), RIF(-2), CC(1,2), CDF(1,2), I, SR(I), sqrt(2), sqrt(2)+1, GF(7)(3), GF(9,'z').gen(), Zmod(6)(5), K.gen(), QQbar(-2).sqrt(), Qp(5)(10), True, "abc", None, [3,4], (1,2), vector([3,4]), vector([1,I]), vector(GF(7),[3,4]), QQ[['s']].gen(), QQ['u,v'].gen(0), pi, {1}]:
    print(repr(x).replace('\n',';'),'|',t(lambda:norm(x)))
for M in [matrix([[1,2],[3,4]]), matrix(RDF,[[1,2],[3,4]]), matrix(QQ,[[1/2,-2]]), matrix(SR,[[SR.var('y'),1]]), matrix(GF(7),[[1,2],[3,4]]), matrix([[0,0],[0,0]]), matrix(RR,[[1.5,2],[3,4]])]:
    for p in (1,2,Infinity,'frob'): print(repr(M).replace('\n',';'),p,'|',t(lambda:M.norm(p)),'|',t(lambda: M.norm(p).parent()))
# complex entries, embedded fields, wide and tall shapes, the condition number's two norms
for M in [matrix(QQbar,[[1,QQbar(-1).sqrt()],[2,3]]), matrix(AA,[[AA(2).sqrt(),1]]), matrix(SR,[[I,1],[sqrt(3),pi]]), matrix(CC,[[CC(3,4),0]]), matrix(ZZ,1,3,[2,3,6]), matrix(ZZ,3,1,[2,3,6]), matrix(QQ,0,3), identity_matrix(4), matrix(ZZ,[[10^20,1]]), matrix(Zmod(6),[[5,2]])]:
    print(repr(M).replace('\n',';'), [t(lambda: round(M.norm(p), 9)) for p in (1,2,Infinity,'frob')], t(lambda: round(norm(M), 9)))
A = matrix([[2,1],[1,3]])
print(abs(norm(A) - max(A.change_ring(RDF).eigenvalues())) < 1e-12, norm(A) == A.norm(2), type(norm(A)) is type(RDF(1)))
