import sys
sys.tracebacklimit = 0

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, str(e))

try:
    for B in [ZZ,QQ]:
        p=Polyhedron(vertices=[[-1],[2]],base_ring=B)
        print(p.polar().base_ring(),sorted(p.polar().vertices_list()))
    print(Polyhedron(vertices=[[-1],[1]]).polar().base_ring())
    p=Polyhedron(vertices=[[1,2],[3,4]],base_ring=QQ)
    show(lambda: p.polar())
    print(sorted(p.polar(in_affine_span=True).vertices_list()))
    show(lambda: Polyhedron(vertices=[[0],[2]]).polar())
    show(lambda: Polyhedron(rays=[[1]],base_ring=QQ).polar())
    for n in [3,4,5]:
        p=polytopes.regular_polygon(n)
        print(p.base_ring(),p.n_vertices(),p.n_inequalities(),p.f_vector())
        print(all(a*a+b*b==1 for a,b in p.vertices_list()))
        print(sum(a for a,b in p.vertices_list())==0,sum(b for a,b in p.vertices_list())==0)
        q=polytopes.regular_polygon(n,exact=False)
        print(q.base_ring(), q.n_vertices(), all(abs(a*a+b*b-1)<1/10**8 for a,b in q.vertices_list()))
    show(lambda:polytopes.regular_polygon(2))
except Exception as e:
    print(type(e).__name__, str(e))
