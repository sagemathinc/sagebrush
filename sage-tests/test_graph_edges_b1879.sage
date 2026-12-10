# Graph edge labels, loops, degrees, Laplacians and spanning-tree counts against Sage (audit B1879 P1 items 1-9)
def show(label, f):
    try:
        r = f()
        print(label, "|", r)
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
def del_labeled():
    g = Graph([(0, 1, 'old')]); g.delete_edge((0, 1), label='new'); return list(g.edges(sort=True))
show("1 delete_edge tuple with other label", del_labeled)
def del_labeled2():
    g = Graph([(0, 1, 'old')]); g.delete_edge((0, 1, 'old')); return list(g.edges(sort=True))
show("1b delete_edge with its label", del_labeled2)
def del_labeled3():
    g = Graph([(0, 1, 'old')]); g.delete_edge(0, 1, 'new'); return list(g.edges(sort=True))
show("1c delete_edge u v other label", del_labeled3)
show("2 DiGraph default root", lambda: DiGraph([(1, 0)]).spanning_trees_count())
show("2b DiGraph default root other", lambda: DiGraph([(0, 1)]).spanning_trees_count())
show("2c DiGraph explicit root", lambda: DiGraph([(1, 0)]).spanning_trees_count(1))
show("2d DiGraph 3 vertices", lambda: DiGraph([(2, 0), (2, 1), (0, 1)]).spanning_trees_count())
show("3 weighted copy", lambda: Graph([(0, 1, 2)], weighted=True).copy().spanning_trees_count())
show("3b weighted", lambda: Graph([(0, 1, 2)], weighted=True).spanning_trees_count())
def stale_view():
    g = Graph([(0, 1, 'a')]); e = g.edges(sort=False); g.set_edge_label(0, 1, 'b'); return list(e)
show("4 edge view after relabel", stale_view)
f = frozenset({1})
show("5 loop incident frozenset", lambda: Graph([(f, f, 7)], loops=True).edges_incident(f))
show("5b loop incident int", lambda: Graph([(1, 1, 7)], loops=True).edges_incident(1))
show("6 degree labels", lambda: Graph(1).degree(0, labels=True))
show("6b degree labels list", lambda: Graph(2).degree([0, 1], labels=True))
show("7 rational loop weight laplacian ring", lambda: Graph([(0, 0, QQ(2))], loops=True, weighted=True).laplacian_matrix().base_ring())
show("8 inf weight normalized", lambda: Graph([(0, 1, RDF(float('inf')))], weighted=True).laplacian_matrix(normalized=True).list())
def cdf_count():
    x = DiGraph([(0, 1, CDF(1, 1))], weighted=True).spanning_trees_count(0); return (x, x.parent(), x > 0)
show("9 CDF weight count", cdf_count)
