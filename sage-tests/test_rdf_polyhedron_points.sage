# rewritten from public sources: printed answers of Sage 10.10.
import sys
sys.tracebacklimit = 0

def t(f):
    try: return f()
    except Exception as e: return type(e).__name__

# A polyhedron over RDF has its own vertices, whatever it was made by.
def own(Q):
    return Q.n_vertices(), Q.n_inequalities(), all(Q.contains(v) for v in Q.vertices())
for n in [3..10]:
    P = polytopes.regular_polygon(n, exact=False)
    print(n, own(P), own(P.polar()), own(P.polar().polar()), own(P.translation([1,1])), own(P.translation([1/3,1000])))
    print(own(P.dilation(1/3)), own(-P), own(P+P.translation([1,0])), own(P&P.translation([1/2,1/3])))
P = polytopes.regular_polygon(5, exact=False)
print(own(P.product(P)), own(P.prism()), own(P.pyramid()), own(P.bipyramid()))
# Points clearly outside and clearly inside, near an edge.
for s in [10.0^-3, 1, 10^3, 10^6]:
    Q = Polyhedron(vertices=[[0,0],[s,0],[0,s],[s,s]], base_ring=RDF)
    print([Q.contains([s*(1+10.0^-k),s/2]) for k in [1,2]], [Q.contains([s*(1-10.0^-k),s/2]) for k in [1..12]])
    print([Q.contains([-s*10.0^-k,s/2]) for k in [1,2]], [Q.interior_contains([s*10.0^-k,s/2]) for k in [1..12]])
    print([Q.contains([s*(1+10.0^-k),s/2]) for k in [15,16]], [Q.interior_contains([s*(1+10.0^-k),s/2]) for k in [1,2]])
# Below the full dimension: no interior.
S = Polyhedron(vertices=[[0.0,0],[1,1]], base_ring=RDF)
print([S.contains([0.5,0.5+10.0^-k]) for k in [1,2,3,4,5,12,13,14,15,16]], S.interior_contains([.5,.5]), S.relative_interior_contains([.5,.5]))
S = Polyhedron(vertices=[[0.0,0],[1,0]], base_ring=RDF)
print(S.contains([0.5,6e-17]), S.contains([0.5,0.01]))
R = Polyhedron(vertices=[[0.1,0]], rays=[[1,3]], base_ring=RDF)
print(R.contains([1.1,3]), R.contains([1.1,3.01]), R.contains([-1,0]))
# Equality, lattice polytopes and lattice points.
print([P == P.translation([10.0^-k,0]) for k in [1,2,3,4,5,10,11,12,13,14]])
print([Polyhedron(vertices=[[0.0,0],[1+10.0^-k,0],[0,1]], base_ring=RDF).is_lattice_polytope() for k in [1,2,3,4,13,14,15]])
print(Polyhedron(vertices=[[0.5,0],[1,0],[0,1]], base_ring=RDF).is_lattice_polytope(), Polyhedron(vertices=[[0.0,0]], rays=[[1,0]], base_ring=RDF).is_lattice_polytope())
print([len(Polyhedron(vertices=[[0.0,0],[1-10.0^-k,0],[0,1]], base_ring=RDF).integral_points()) for k in [1,2,3,4,13,14,15]])
print((3*P).integral_points())
# Exact rings stay exact.
for K in [ZZ,QQ]:
    Q = Polyhedron(vertices=[[0,0],[1,0],[0,1]], base_ring=K)
    e = 10^-30
    print(Q.contains([1/2,1/2]), Q.contains([1/2,1/2+e]), Q.interior_contains([1/2,1/2]), Q.interior_contains([1/2,1/2-e]), Q.contains([-e,0]))
# A flat body far from the origin, and one that ends just below whole numbers.
S = Polyhedron(vertices=[[10^9,0],[10^9+1,0]], base_ring=RDF)
print([S.contains([10^9+1/2,10.0^-k]) for k in [1,2,3,4,5]], S.contains([10^9+1/2,0]))
S = Polyhedron(vertices=[[10^9,10^9,0],[10^9+1,10^9,0],[10^9,10^9+1,0]], base_ring=RDF)
print([S.contains([10^9+1/4,10^9+1/4,10.0^-k]) for k in [1,2,3,4,5]], S.contains([10^9+1/4,10^9+1/4,0]))
print([Polyhedron(vertices=[[0,0],[2-10.0^-k,0],[0,2-10.0^-k]], base_ring=RDF).integral_points() for k in [3,4,10,13]])
print([Polyhedron(vertices=[[10^9,0]], base_ring=RDF).contains([10^9,10.0^-k]) for k in [1,2,3,4,5]])
