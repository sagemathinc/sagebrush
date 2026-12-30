# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

try:
    for B in (ZZ,QQ):
        for exact in (True,False):
            P = polytopes.regular_polygon(4, base_ring=B, exact=exact)
            print(P.base_ring()==B,P.bounding_box(),P.is_lattice_polytope())
    for n in range(3,15):
        P = polytopes.regular_polygon(n,base_ring=RDF)
        print(P.base_ring()==RDF,P.is_lattice_polytope() if n!=4 else P.n_vertices())
except Exception as err:
    print(type(err).__name__)
