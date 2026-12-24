# vector(R, n, entries), vector(R, n) and vector(R, {i: x}) keep the ring R; a number 0 among generators is the zero vector.
def t(f):
    try: return repr(f()).replace('\n',';')
    except Exception as e: return type(e).__name__
x=QQ['x'].gen(); y=GF(5)['x'].gen()
for R in [GF(2)['x,y'], QQ['x,y'], Frac(QQ['x,y']), LaurentSeriesRing(QQ,'q'), QQ['x'].quotient(x^2+1), GF(5)['x'].quotient(y^2+2), RIF, RDF, CC, GF(4,'b'), Zmod(6), QQ['x'], GF(3)['x'], QQ[['s']], ZZ, SR]:
    for a in [(R,2,[1,0]), (R,2), (R,{1:1}), (R,3,{1:1}), (R,[1,0])]:
        print(R, len(a), t(lambda: vector(*a).base_ring() is R), t(lambda: vector(*a)[0].parent() == R), t(lambda: vector(*a)), t(lambda: vector(*a)+vector(*a)), t(lambda: 5*vector(*a)))
    print(t(lambda: vector(R,3,[1,2])), t(lambda: vector(R,['a',1])))
for V in [QQ^3, QQ^1, GF(5)^3, VectorSpace(GF(4,'b'),2), VectorSpace(RDF,2), (QQ^3).subspace([[1,2,3]]), (GF(5)^3).subspace([[1,2,3]])]:
    n=V.degree()
    for g in [[0], [0,0], (0,), [], [QQ(0)], [0.0], [1], [0,[0]*n], [0,V.basis()[0]], 0]:
        print(n, g, t(lambda: V.subspace(g).dimension()), t(lambda: V.span(g).dimension()), t(lambda: V.subspace(g).base_ring() is V.base_ring()))
    print(t(lambda: V.subspace(z for z in [0,0]).dimension()), t(lambda: V.span(z for z in [0,0]).dimension()))
