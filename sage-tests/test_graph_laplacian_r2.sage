# A weighted graph's Laplacian with unlabelled edges (round two of #2428's review): default_weight supplies their
# weight, and without it Sage refuses; a rational weight that cancels keeps QQ.  Sage 10.10's answers.
def show(label, f):
    try:
        v = f()
        print(label, "|", v.rows() if hasattr(v, "rows") else v, "|", v.base_ring() if hasattr(v, "base_ring") else v.parent())
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", e)
G = Graph([(0, 1)], weighted=True)
show("wadj", lambda: G.weighted_adjacency_matrix())
show("wadj dw3", lambda: G.weighted_adjacency_matrix(default_weight=3))
show("lap", lambda: G.laplacian_matrix())
show("lap dw3", lambda: G.laplacian_matrix(default_weight=3))
show("lap unweighted", lambda: G.laplacian_matrix(weighted=False))
H = Graph([(0, 1, 2), (1, 2)], weighted=True)
show("mixed lap", lambda: H.laplacian_matrix())
show("mixed lap dw5", lambda: H.laplacian_matrix(default_weight=5))
L = Graph([(0, 0, QQ(1)/2)], weighted=True, loops=True)
show("loop lap", lambda: L.laplacian_matrix())
show("loop stc", lambda: L.spanning_trees_count())
L2 = Graph([(0, 0, QQ(1)/2), (0, 1, 2)], weighted=True, loops=True)
show("loop2 lap", lambda: L2.laplacian_matrix())
show("stc none", lambda: G.spanning_trees_count())
