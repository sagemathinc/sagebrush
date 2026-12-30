# Loops over the edges of a graph that differ from Sage 10.10 on purpose; see test_graph_live_edges_loops_own.deviations.md.

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


def case():
    G=Graph([(0,1,'a'),(0,1,'b'),(0,1,'c')],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(0,1,'b')
    return n, list(I)
T("G=Graph([(0,1,'a'),(0,1,'b'),(0,1,'c')],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(0,1,'b') ;; n, list(I)", case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(0,1,'a')
    G.delete_edge(0,1,'b')
    return n, list(I)
T("G=Graph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(0,1,'a');G.delete_edge(0,1,'b') ;; n, list(I)", case)

def case():
    G=Graph([(0,1),(2,3),(4,5)])
    I=G.edge_iterator()
    n=next(I)
    G.relabel({4:6})
    return list(I)
T('G=Graph([(0,1),(2,3),(4,5)]);I=G.edge_iterator();n=next(I);G.relabel({4:6}) ;; list(I)', case)
