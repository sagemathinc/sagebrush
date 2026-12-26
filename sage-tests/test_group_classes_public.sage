# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0
try:
    P = PermutationGroup([])
    c = P.conjugacy_classes()[0]
    print(P.conjugacy_classes_representatives(), c.cardinality(), c.list())
    S = SymmetricGroup(4)
    U = SymmetricGroup(5)
    x = S('(1,2)')
    print(S.conjugacy_classes_representatives())
    print(S.conjugacy_class([2,2]), S.conjugacy_class([2,2]).representative())
    print(sorted(str(g) for g in S.conjugacy_class(x)))
    print([len(c) for c in S.conjugacy_classes()])
    D = DihedralGroup(4)
    r = D('(1,2,3,4)')
    c = D.conjugacy_class(r)
    print(c, c.representative(), c.cardinality())
    print(sorted(str(g) for g in c.list()), r**3 in c, c == D.conjugacy_class(r**3))
    print(D.conjugacy_class(x).cardinality(), sorted(str(g) for g in D.conjugacy_class(x)))
    print(D.centralizer(x).order(), D.normalizer(U('(4,5)')).order())
    print(D.centralizer(D).order(), D.normalizer(D).order())
    H = D.subgroup([r])
    print(D.centralizer(H).order(), D.normalizer(H).order(), D.normalizer(r).order())
    for operation in [lambda:S.conjugacy_class(U('(1,2)')), lambda:x in D.conjugacy_class(D.one())]:
        try:
            print(operation())
        except Exception as e:
            print(type(e).__name__, str(e))
    G = PermutationGroup([('a','b','c'),('a','b')])
    a = G(('a','b'))
    print(G.centralizer(a).order(), sorted(str(g) for g in G.conjugacy_class(a)))
    A = AlternatingGroup(8)
    p = A('(1,2,3,4,5)(6,7,8)')
    q = A('(1,2,3,4,5)(6,8,7)')
    print(p in A.conjugacy_class(p), q in A.conjugacy_class(p), A.conjugacy_class(q).cardinality())
    print(sum(c.cardinality() for c in A.conjugacy_classes()), A.order())
    M = MatrixGroup([matrix(GF(2),2,[1,1,0,1]),matrix(GF(2),2,[0,1,1,0])])
    print(sorted(g.order() for g in M.conjugacy_classes_representatives()))
    N = MatrixGroup([matrix(GF(3),2,[1,1,0,1]),matrix(GF(3),2,[0,1,-1,0])])
    print(sorted(g.order() for g in N.conjugacy_classes_representatives()))
    B = SymmetricGroup(5)
    F = B.subgroup([B('(3,4)'),B('(2,3,4)')])
    print(B.centralizer(F).order(), B.normalizer(F).order())
    L = MathieuGroup(24)
    print(sorted(c.cardinality() for c in L.conjugacy_classes()))
    print(L.centralizer(L.gen(0)).order(), L.normalizer(L.subgroup([L.gen(0)])).order())
except Exception as e:
    print(type(e).__name__, str(e))
