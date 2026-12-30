# Loops over the edges of a graph that changes on the way, and the positions of subgraph(inplace=True).

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


# sorted iteration keeps its order and contents once it has begun

def case():
    G=Graph([(0,1),(1,2)])
    I=iter(G.edges(sort=True))
    n=next(I)
    G.delete_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2)]);I=iter(G.edges(sort=True));n=next(I);G.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2)])
    I=iter(G.edges(sort=True))
    G.delete_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2)]);I=iter(G.edges(sort=True));G.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2)])
    I=iter(G.edges(sort=True))
    G.add_edge(0,2)
    return list(I)
T('G=Graph([(0,1),(1,2)]);I=iter(G.edges(sort=True));G.add_edge(0,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2)])
    I=iter(G.edges(sort=True))
    n=next(I)
    G.add_edge(0,2)
    return list(I)
T('G=Graph([(0,1),(1,2)]);I=iter(G.edges(sort=True));n=next(I);G.add_edge(0,2) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(1,2,2)])
    I=iter(G.edges(sort=True))
    n=next(I)
    G.set_edge_label(1,2,3)
    return list(I)
T('G=Graph([(0,1,1),(1,2,2)]);I=iter(G.edges(sort=True));n=next(I);G.set_edge_label(1,2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2),(1,2)],multiedges=True)
    I=iter(G.edges(sort=True))
    n=next(I)
    G.delete_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2),(1,2)],multiedges=True);I=iter(G.edges(sort=True));n=next(I);G.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1,3),(1,2,1),(2,3,2)])
    I=iter(G.edges(sort=True,key=lambda e:e[2]))
    n=next(I)
    G.delete_edge(0,1)
    return n, list(I)
T('G=Graph([(0,1,3),(1,2,1),(2,3,2)]);I=iter(G.edges(sort=True,key=lambda e:e[2]));n=next(I);G.delete_edge(0,1) ;; n, list(I)', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    I=iter(G.edges(sort=True))
    n=next(I)
    G.delete_vertex(2)
    return list(I)
T('G=Graph([(0,1),(1,2),(2,3)]);I=iter(G.edges(sort=True));n=next(I);G.delete_vertex(2) ;; list(I)', case)

def case():
    D=DiGraph([(0,1),(1,0)])
    I=iter(D.edges(sort=True))
    n=next(I)
    D.delete_edge(1,0)
    return list(I)
T('D=DiGraph([(0,1),(1,0)]);I=iter(D.edges(sort=True));n=next(I);D.delete_edge(1,0) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    X=[G.delete_edge(e) for e in G.edges(sort=True)]
    return G.size()
T('G=Graph([(0,1),(1,2),(2,3)]);X=[G.delete_edge(e) for e in G.edges(sort=True)] ;; G.size()', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    I=iter(G.edges(sort=True,labels=False))
    n=next(I)
    G.delete_edge(1,2)
    G.delete_edge(2,3)
    return list(I), G.size()
T('G=Graph([(0,1),(1,2),(2,3)]);I=iter(G.edges(sort=True,labels=False));n=next(I);G.delete_edge(1,2);G.delete_edge(2,3) ;; list(I), G.size()', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    I=iter(G.edges(sort=True))
    n=next(I)
    G.relabel({0:7})
    return list(I)
T('G=Graph([(0,1),(1,2),(2,3)]);I=iter(G.edges(sort=True));n=next(I);G.relabel({0:7}) ;; list(I)', case)

# a changed label is shown as it is

def case():
    G=Graph([(0,1,1),(1,2,2)])
    I=G.edge_iterator()
    n=next(I)
    G.set_edge_label(1,2,3)
    return list(I)
T('G=Graph([(0,1,1),(1,2,2)]);I=G.edge_iterator();n=next(I);G.set_edge_label(1,2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(1,2,2)])
    I=iter(G.edges())
    n=next(I)
    G.set_edge_label(1,2,3)
    return list(I)
T('G=Graph([(0,1,1),(1,2,2)]);I=iter(G.edges());n=next(I);G.set_edge_label(1,2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(1,2,2)])
    I=iter(G.edges())
    n=next(I)
    G.set_edge_label(0,1,3)
    return list(I)
T('G=Graph([(0,1,1),(1,2,2)]);I=iter(G.edges());n=next(I);G.set_edge_label(0,1,3) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(1,2,2)])
    I=iter(G.edges(labels=False))
    n=next(I)
    G.set_edge_label(1,2,3)
    return list(I)
T('G=Graph([(0,1,1),(1,2,2)]);I=iter(G.edges(labels=False));n=next(I);G.set_edge_label(1,2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(1,2,2),(2,3,3)])
    I=iter(G.edges())
    n=next(I)
    G.set_edge_label(2,3,'a')
    G.set_edge_label(1,2,'b')
    return list(I)
T("G=Graph([(0,1,1),(1,2,2),(2,3,3)]);I=iter(G.edges());n=next(I);G.set_edge_label(2,3,'a');G.set_edge_label(1,2,'b') ;; list(I)", case)

def case():
    D=DiGraph([(0,1,1),(1,2,2),(2,1,5)])
    I=D.edge_iterator()
    n=next(I)
    D.set_edge_label(1,2,3)
    return list(I)
T('D=DiGraph([(0,1,1),(1,2,2),(2,1,5)]);I=D.edge_iterator();n=next(I);D.set_edge_label(1,2,3) ;; list(I)', case)

def case():
    D=DiGraph([(0,1,1),(1,2,2),(2,1,5)])
    I=D.edge_iterator()
    n=next(I)
    D.set_edge_label(2,1,3)
    return list(I)
T('D=DiGraph([(0,1,1),(1,2,2),(2,1,5)]);I=D.edge_iterator();n=next(I);D.set_edge_label(2,1,3) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(1,2,2)])
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(1,2)
    G.add_edge(1,2,9)
    return list(I)
T('G=Graph([(0,1,1),(1,2,2)]);I=G.edge_iterator();n=next(I);G.delete_edge(1,2);G.add_edge(1,2,9) ;; list(I)', case)

def case():
    G=Graph([(u,u+1,u) for u in range(4)])
    L=[(e,G.set_edge_label(e[0],e[1],10+e[2]))[0] for e in G.edges()]
    return L, G.edges(sort=True)
T('G=Graph([(u,u+1,u) for u in range(4)]);L=[(e,G.set_edge_label(e[0],e[1],10+e[2]))[0] for e in G.edges()] ;; L, G.edges(sort=True)', case)

# an arc deleted while its reverse is there

def case():
    D=DiGraph([(0,1),(1,0)])
    I=D.edge_iterator()
    n=next(I)
    D.delete_edge(1,0)
    return list(I)
T('D=DiGraph([(0,1),(1,0)]);I=D.edge_iterator();n=next(I);D.delete_edge(1,0) ;; list(I)', case)

def case():
    D=DiGraph([(0,1),(1,0)])
    X=[D.delete_edge(v,u) for u,v in D.edges(labels=False)]
    return D.edges(sort=True,labels=False)
T('D=DiGraph([(0,1),(1,0)]);X=[D.delete_edge(v,u) for u,v in D.edges(labels=False)] ;; D.edges(sort=True,labels=False)', case)

def case():
    D=DiGraph([(0,1),(1,0)])
    I=D.edge_iterator()
    n=next(I)
    D.delete_edge(0,1)
    return list(I)
T('D=DiGraph([(0,1),(1,0)]);I=D.edge_iterator();n=next(I);D.delete_edge(0,1) ;; list(I)', case)

def case():
    D=DiGraph([(0,1),(1,0),(1,2),(2,1)])
    X=[D.delete_edge(v,u) for u,v in D.edges(labels=False)]
    return D.edges(sort=True,labels=False)
T('D=DiGraph([(0,1),(1,0),(1,2),(2,1)]);X=[D.delete_edge(v,u) for u,v in D.edges(labels=False)] ;; D.edges(sort=True,labels=False)', case)

# of parallel edges those that are left

def case():
    G=Graph([(0,1),(1,2),(1,2)],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2),(1,2)],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2,'a'),(1,2,'b'),(1,2,'c')],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(1,2,'b')
    return sorted(I)
T("G=Graph([(0,1),(1,2,'a'),(1,2,'b'),(1,2,'c')],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(1,2,'b') ;; sorted(I)", case)

def case():
    G=Graph([(0,1),(1,2,'a'),(1,2,'b')],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(1,2,'a')
    G.delete_edge(1,2,'b')
    return list(I)
T("G=Graph([(0,1),(1,2,'a'),(1,2,'b')],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(1,2,'a');G.delete_edge(1,2,'b') ;; list(I)", case)

def case():
    G=Graph([(0,1),(1,2),(1,2),(1,2)],multiedges=True)
    I=iter(G.edges(labels=False))
    n=next(I)
    G.delete_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2),(1,2),(1,2)],multiedges=True);I=iter(G.edges(labels=False));n=next(I);G.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(0,1)],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(0,1)
    return list(I)
T('G=Graph([(0,1),(0,1)],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(0,1) ;; list(I)', case)

def case():
    G=Graph([(0,1),(0,1),(0,1)],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(0,1)
    return list(I)
T('G=Graph([(0,1),(0,1),(0,1)],multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(0,1) ;; list(I)', case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True)
    X=[G.delete_edge(e) for e in G.edges()]
    return G.size()
T("G=Graph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True);X=[G.delete_edge(e) for e in G.edges()] ;; G.size()", case)

def case():
    D=DiGraph([(0,1),(1,2),(1,2),(2,1)],multiedges=True)
    I=D.edge_iterator()
    n=next(I)
    D.delete_edge(1,2)
    return list(I)
T('D=DiGraph([(0,1),(1,2),(1,2),(2,1)],multiedges=True);I=D.edge_iterator();n=next(I);D.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2)],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.add_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2)],multiedges=True);I=G.edge_iterator();n=next(I);G.add_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1,'a'),(1,2,'b')],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.add_edge(1,2,'c')
    return sorted(I)
T("G=Graph([(0,1,'a'),(1,2,'b')],multiedges=True);I=G.edge_iterator();n=next(I);G.add_edge(1,2,'c') ;; sorted(I)", case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.add_edge(0,1,'c')
    return n, list(I)
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True);I=G.edge_iterator();n=next(I);G.add_edge(0,1,'c') ;; n, list(I)", case)

# loops

def case():
    G=Graph([(0,0),(0,1),(1,1)],loops=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(1,1)
    return n, list(I)
T('G=Graph([(0,0),(0,1),(1,1)],loops=True);I=G.edge_iterator();n=next(I);G.delete_edge(1,1) ;; n, list(I)', case)

def case():
    G=Graph([(0,0,'a'),(0,1,'b'),(1,1,'c')],loops=True)
    I=G.edge_iterator()
    n=next(I)
    G.set_edge_label(1,1,'d')
    return n, list(I)
T("G=Graph([(0,0,'a'),(0,1,'b'),(1,1,'c')],loops=True);I=G.edge_iterator();n=next(I);G.set_edge_label(1,1,'d') ;; n, list(I)", case)

def case():
    G=Graph([(0,0),(0,1),(1,1),(1,1)],loops=True,multiedges=True)
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(1,1)
    return n, list(I)
T('G=Graph([(0,0),(0,1),(1,1),(1,1)],loops=True,multiedges=True);I=G.edge_iterator();n=next(I);G.delete_edge(1,1) ;; n, list(I)', case)

def case():
    D=DiGraph([(0,0),(0,1),(1,0),(1,1)],loops=True)
    X=[D.delete_edge(v,u) for u,v in D.edges(labels=False)]
    return D.edges(sort=True,labels=False)
T('D=DiGraph([(0,0),(0,1),(1,0),(1,1)],loops=True);X=[D.delete_edge(v,u) for u,v in D.edges(labels=False)] ;; D.edges(sort=True,labels=False)', case)

def case():
    G=Graph([(0,0),(0,1),(1,1)],loops=True)
    X=[G.delete_edge(e) for e in G.edges()]
    return G.size()
T('G=Graph([(0,0),(0,1),(1,1)],loops=True);X=[G.delete_edge(e) for e in G.edges()] ;; G.size()', case)

# the present edge, vertices, several at a time

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    X=[G.delete_edge(e) for e in G.edges()]
    return G.size()
T('G=Graph([(0,1),(1,2),(2,3)]);X=[G.delete_edge(e) for e in G.edges()] ;; G.size()', case)

def case():
    D=DiGraph([(0,1),(1,2),(2,3)])
    X=[D.delete_edge(e) for e in D.edges()]
    return D.size()
T('D=DiGraph([(0,1),(1,2),(2,3)]);X=[D.delete_edge(e) for e in D.edges()] ;; D.size()', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    I=G.edge_iterator()
    n=next(I)
    G.delete_vertex(3)
    return list(I)
T('G=Graph([(0,1),(1,2),(2,3)]);I=G.edge_iterator();n=next(I);G.delete_vertex(3) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    I=G.edge_iterator()
    n=next(I)
    G.delete_vertex(2)
    return list(I)
T('G=Graph([(0,1),(1,2),(2,3)]);I=G.edge_iterator();n=next(I);G.delete_vertex(2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2),(2,3)])
    I=iter(G.edges())
    G.delete_edge(1,2)
    return list(I)
T('G=Graph([(0,1),(1,2),(2,3)]);I=iter(G.edges());G.delete_edge(1,2) ;; list(I)', case)

def case():
    G=Graph([(0,1),(1,2)])
    I=iter(G.edges())
    G.add_edge(2,3)
    return list(I)
T('G=Graph([(0,1),(1,2)]);I=iter(G.edges());G.add_edge(2,3) ;; list(I)', case)

def case():
    G=Graph([(2,1),(1,0)])
    I=G.edge_iterator(sort_vertices=False)
    n=next(I)
    G.set_edge_label(0,1,'a')
    G.set_edge_label(1,2,'b')
    return sorted(I)
T("G=Graph([(2,1),(1,0)]);I=G.edge_iterator(sort_vertices=False);n=next(I);G.set_edge_label(0,1,'a');G.set_edge_label(1,2,'b') ;; sorted(I)", case)

def case():
    D=DiGraph([(0,1),(1,0)])
    I=D.edge_iterator(ignore_direction=True)
    n=next(I)
    D.delete_edge(1,0)
    return n, sorted(I)
T('D=DiGraph([(0,1),(1,0)]);I=D.edge_iterator(ignore_direction=True);n=next(I);D.delete_edge(1,0) ;; n, sorted(I)', case)

def case():
    D=DiGraph([(0,1,'a'),(1,2,'b')])
    I=D.edge_iterator([1],ignore_direction=True)
    n=next(I)
    D.set_edge_label(0,1,'c')
    return n, sorted(I)
T("D=DiGraph([(0,1,'a'),(1,2,'b')]);I=D.edge_iterator([1],ignore_direction=True);n=next(I);D.set_edge_label(0,1,'c') ;; n, sorted(I)", case)

def case():
    G=Graph([(0,1),(2,3),(4,5)])
    I=G.edge_iterator()
    n=next(I)
    G.add_vertex(9)
    return list(I)
T('G=Graph([(0,1),(2,3),(4,5)]);I=G.edge_iterator();n=next(I);G.add_vertex(9) ;; list(I)', case)

# in place: the positions of the vertices that stay

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    G.subgraph([0,1],inplace=True)
    return G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);G.subgraph([0,1],inplace=True) ;; G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0,0),1:(1,1,1)},dim=3)
    G.add_vertex(2)
    G.subgraph([0,1],inplace=True)
    return G.get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(0,0,0),1:(1,1,1)},dim=3);G.add_vertex(2);G.subgraph([0,1],inplace=True) ;; G.get_pos(dim=3)', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    H=G.subgraph([0,1])
    return H.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);H=G.subgraph([0,1]) ;; H.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    H=G.subgraph([0])
    return H.get_pos(), G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);H=G.subgraph([0]) ;; H.get_pos(), G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0,0),1:(1,1,1)},dim=3)
    G.add_vertex(2)
    H=G.subgraph([0,1])
    return H.get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(0,0,0),1:(1,1,1)},dim=3);G.add_vertex(2);H=G.subgraph([0,1]) ;; H.get_pos(dim=3)', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    G.subgraph([0,2],inplace=True)
    return G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);G.subgraph([0,2],inplace=True) ;; G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    G.subgraph([1],inplace=True)
    return G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);G.subgraph([1],inplace=True) ;; G.get_pos()', case)

def case():
    G=graphs.CycleGraph(4)
    G.subgraph([0,1],inplace=True)
    return sorted(G.get_pos())
T('G=graphs.CycleGraph(4);G.subgraph([0,1],inplace=True) ;; sorted(G.get_pos())', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1,1)})
    G.subgraph([0],inplace=True)
    return G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1,1)});G.subgraph([0],inplace=True) ;; G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    x=G.get_pos()
    G.subgraph([0,1],inplace=True)
    return x, G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);x=G.get_pos();G.subgraph([0,1],inplace=True) ;; x, G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.set_pos({0:(0,0,0),1:(1,1,1)},dim=3)
    G.add_vertex(2)
    G.subgraph([0,1],inplace=True)
    return G.get_pos(), G.get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.set_pos({0:(0,0,0),1:(1,1,1)},dim=3);G.add_vertex(2);G.subgraph([0,1],inplace=True) ;; G.get_pos(), G.get_pos(dim=3)', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    G.delete_vertex(2)
    return G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);G.delete_vertex(2) ;; G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(0,0),1:(1,1)})
    G.add_vertex(2)
    G.subgraph([0,1],edges=[],inplace=True)
    return G.get_pos()
T('G=Graph(2);G.set_pos({0:(0,0),1:(1,1)});G.add_vertex(2);G.subgraph([0,1],edges=[],inplace=True) ;; G.get_pos()', case)

# more of parallel edges

def case():
    D=DiGraph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True)
    I=D.edge_iterator(ignore_direction=True)
    n=next(I)
    D.delete_edge(1,2,'c')
    return n, sorted(I)
T("D=DiGraph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True);I=D.edge_iterator(ignore_direction=True);n=next(I);D.delete_edge(1,2,'c') ;; n, sorted(I)", case)

def case():
    D=DiGraph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True)
    I=D.edge_iterator([1],ignore_direction=True)
    n=next(I)
    D.delete_edge(0,1,'b')
    return n, sorted(I)
T("D=DiGraph([(0,1,'a'),(0,1,'b'),(1,2,'c')],multiedges=True);I=D.edge_iterator([1],ignore_direction=True);n=next(I);D.delete_edge(0,1,'b') ;; n, sorted(I)", case)

def case():
    D=DiGraph([(0,1,'a'),(0,1,'b')],multiedges=True)
    I=D.edge_iterator([0,1],ignore_direction=True)
    n=next(I)
    D.add_edge(5,6)
    return n, sorted(I)
T("D=DiGraph([(0,1,'a'),(0,1,'b')],multiedges=True);I=D.edge_iterator([0,1],ignore_direction=True);n=next(I);D.add_edge(5,6) ;; n, sorted(I)", case)
