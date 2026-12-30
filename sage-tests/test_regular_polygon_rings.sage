# rewritten from public sources: printed answers of Sage 10.10.
import sys
sys.tracebacklimit = 0

def t(f):
    try: return f()
    except Exception as e: return type(e).__name__

# The square is exact.
for kw in [{}, dict(exact=True), dict(base_ring=AA)]:
    P = polytopes.regular_polygon(4, **kw)
    print(P.vertices(), P.is_lattice_polytope(), P.bounding_box(), P.volume(), P.n_inequalities(), P.dim())
    print(all(a^2+b^2 == 1 for a,b in P.vertices_list()), P.center(), P.f_vector(), P.integral_points(), P.contains([1/2,1/2]), P.contains([1/2,1/2+10^-30]))
    print(sorted(P.dilation(1/2).vertices_list()), P.polar().volume(), P == polytopes.regular_polygon(4, base_ring=QQ))
for K in [ZZ,QQ,RDF]:
    P = polytopes.regular_polygon(4, base_ring=K)
    print(P, P.vertices(), P.is_lattice_polytope())
for n in [3..9]:
    P = polytopes.regular_polygon(n, exact=False)
    print(P, P.base_ring(), polytopes.regular_polygon(n, base_ring=RDF), polytopes.regular_polygon(n, exact=True, base_ring=RDF).base_ring())
for n in [3,5,8]:
    print(t(lambda: polytopes.regular_polygon(n, base_ring=QQ)), t(lambda: polytopes.regular_polygon(n, exact=False, backend='ppl')))
print(polytopes.regular_polygon(4, exact=False).base_ring(), polytopes.regular_polygon(4, exact=False).is_lattice_polytope())
print(t(lambda: polytopes.regular_polygon(2)))
