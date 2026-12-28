# rewritten from public sources: printed answers of Sage 10.10.
import sys
sys.tracebacklimit = 0

def t(f):
    try: return f()
    except Exception as e: return type(e).__name__

# Answered on purpose otherwise than by Sage 10.10.
def s(f):
    try: return f()
    except Exception as e: return type(e).__name__+": "+str(e)
P = polytopes.regular_polygon(5, exact=False)
# With 24 vertices, a thousand away from the origin, all are in (Sage: one isn't).
Q = polytopes.regular_polygon(24, exact=False).translation([1/3,1000])
print(all(Q.contains(v) for v in Q.vertices()))
# A vertex isn't an interior point (Sage: True).
for Q in [P, P.polar(), P.translation([1,1])]:
    print([Q.interior_contains(v) for v in Q.vertices()], [Q.relative_interior_contains(v) for v in Q.vertices()])
# A point a little outside, some 10^-8 of the width, still counts as in; a point inside is interior up to the rounding,
# 2^-40 of the size, at every size (Sage: about 10^-6 at every size).
for z in [10.0^-12, 1, 10.0^12]:
    Q = Polyhedron(vertices=[[0,0],[z,0],[0,z],[z,z]], base_ring=RDF)
    print([Q.contains([z*(1+10.0^-k),z/2]) for k in [6,11,13]], [Q.interior_contains([z*(1-10.0^-k),z/2]) for k in [6,11,13]])
# Very small and very large polygons keep their shape.
for z in [10.0^-10, 10.0^-6, 10.0^6, 10.0^9, 10.0^12]:
    Q = P*z
    print(Q.n_vertices(), Q.n_inequalities(), Q.f_vector(), all(Q.contains(v) for v in Q.vertices()), abs(Q.volume()/z/z-P.volume()) < 1e-9, Q == Q, (Q&Q.translation([z/2,z/3])).n_vertices())
Q = P.translation([20000,-30000]); R = Q & Q.translation([1/2,1/3])
print(R.n_vertices(), R.n_inequalities(), (P & P.translation([1/2,1/3])).n_vertices())
# A thousand million away from the origin: the same polygon.
Q = P.translation([10^9,0]); print(Q, Q.n_inequalities(), abs(Q.volume()-P.volume()) < 1e-6, all(Q.contains(v) for v in Q.vertices()))
# Every point well inside is interior, near a facet of a thin or flat body too.
T = Polyhedron(vertices=[[0,0],[1,0],[0,1/1000]], base_ring=RDF)
print([T.interior_contains([0.5,h]) for h in [1e-7,1e-9,1e-10,0,-1e-9]], [T.contains([0.5,-h]) for h in [1e-17,1e-6]])
T = Polyhedron(vertices=[[0.0,0,1],[1,0,1],[0,1,1]], base_ring=RDF)
print(T.contains([.25,.25,1+2e-16]), T.contains([.25,.25,1+1e-7]), T.relative_interior_contains([1e-9,.25,1]), T.relative_interior_contains([0,.25,1]))
# Polygons without a ring: RDF, except the square, which is over QQ.
print(polytopes.regular_polygon(8), polytopes.regular_polygon(4))
# (its image has the order of a polygon over QQ; Sage: (0, -1/2) first)
print(polytopes.regular_polygon(4).dilation(1/2).vertices())
print(polytopes.regular_polygon(4).inequalities())
print(s(lambda: polytopes.regular_polygon(8, exact=True)))
print(s(lambda: polytopes.regular_polygon(5, base_ring=AA)))
# Newton polygons bounded from above and from below don't mix, except with a point.
x = Qp(3)['t'].gen(); p = (1+3*x+27*x^2).newton_polygon(); N = p.parent(); A = p^(-1); q = N([(2,5)])
print(s(lambda: A+p)); print(s(lambda: p*A))
print(A*N.one()==A, A*q, A+q, q^(-1)*p, q^(-1)+p, N.one()^(-1)==N.one(), q^(-1)==N([(-2,-5)]))
print(s(lambda: N([(0,1)], last_slope=0)(oo)))
