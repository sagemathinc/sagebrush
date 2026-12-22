# Input that does not describe a polyhedron: part of it was dropped without a word.
def show(label, f):
    try:
        v = f()
        print(label, '|', v, '|', v.base_ring())
    except Exception as e:
        print(label, '|', type(e).__name__, ' '.join(str(e).split())[:100])
H = [('both V and H', dict(vertices=[[0]], ieqs=[[0, -1]])), ('both, eqns=[]', dict(vertices=[[0]], eqns=[])), ('both, vertices=[]', dict(vertices=[], ieqs=[[0, 1]])),
     ('ragged rays', dict(rays=[[1, 0], [1]])), ('ragged vertices', dict(vertices=[[1, 0], [1]])), ('ragged V', dict(vertices=[[1, 0]], rays=[[1]])),
     ('ragged ieqs', dict(ieqs=[[0, 1], [0, 1, 1]])), ('zero ray', dict(rays=[[0]])), ('zero ray', dict(vertices=[[1, 1]], rays=[[0, 0]])), ('zero line', dict(lines=[[0, 0]])),
     ('1/2 over ZZ', dict(rays=[[1/2]], base_ring=ZZ)), ('1/2 over ZZ', dict(vertices=[[1/2]], base_ring=ZZ)), ('3 over ZZ', dict(vertices=[[3]], base_ring=ZZ)),
     ('1/2 in an ieq over ZZ', dict(ieqs=[[1/2, 1]], base_ring=ZZ)), ('ieqs over ZZ with vertex -1/2', dict(ieqs=[[1, 2], [3, -5]], base_ring=ZZ)),
     ('ieqs over ZZ', dict(ieqs=[[0, 1, 0], [0, 0, 1], [3, -1, -1]], base_ring=ZZ)), ('no ieqs', dict(ieqs=[], ambient_dim=1)),
     ('ambient_dim', dict(vertices=[[1, 2]], ambient_dim=3)), ('ambient_dim', dict(vertices=[[1, 2], [3, 4]], ambient_dim=2)), ('empty', dict(ambient_dim=2))]
for label, kwds in H:
    show(label, lambda: Polyhedron(**kwds))
P, Q = Polyhedron(vertices=[[0, 0]]), Polyhedron(vertices=[[0, 0, 0]])
show('intersection', lambda: P.intersection(Q))
show('intersection', lambda: Polyhedron(rays=[[1]]).intersection(Polyhedron(rays=[[1, 0]])))
show('convex_hull', lambda: P.convex_hull(Q))
show('P + Q', lambda: P + Q)
print(P == Q)
