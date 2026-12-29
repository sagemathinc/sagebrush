# rewritten from public sources: Sage 10.10 printed answers
import sys
sys.tracebacklimit = 0

for n in range(9,27):
    try:
        P = polytopes.regular_polygon(n,exact=False)
        print(n,all(P.contains(v) for v in P.vertices()),all(P.contains(v) for v in P.vertices_list()))
    except Exception as err:
        print(type(err).__name__)
