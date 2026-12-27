# Where graphs differ from Sage 10.10 on purpose; see test_graph_live_edges_more_own.deviations.md.

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


def case():
    G=Graph(2)
    E=G.edges()
    G.add_edge(0,1)
    return E==[(0,1,None)], [(0,1,None)]==E, E!=G.edges(), E==G.edges(labels=False)
T('G=Graph(2);E=G.edges();G.add_edge(0,1) ;; E==[(0,1,None)], [(0,1,None)]==E, E!=G.edges(), E==G.edges(labels=False)', case)

def case():
    E=Graph([(0,1),(2,3)]).edges()
    return {'x':0,'y':1,'z':2} in E, iter((0,1,None)) in E, [0,1,None] in E, (0,1) in E, 5 in E, ([0],1,None) in E, (0,1,[2]) in E
T("E=Graph([(0,1),(2,3)]).edges() ;; {'x':0,'y':1,'z':2} in E, iter((0,1,None)) in E, [0,1,None] in E, (0,1) in E, 5 in E, ([0],1,None) in E, (0,1,[2]) in E", case)

def case():
    G=Graph([(0,1),(2,3),(4,5)])
    I=iter(G.edges())
    n=next(I)
    G.add_edge(6,7)
    return list(I)
T('G=Graph([(0,1),(2,3),(4,5)]);I=iter(G.edges());n=next(I);G.add_edge(6,7) ;; list(I)', case)

def case():
    G=Graph([(0,1,[2]),(2,3,[1])])
    E=G.edges(sort=True,key=lambda e:e[2])
    G.edge_label(0,1)[0]=0
    return list(E), E[0], len(E)
T('G=Graph([(0,1,[2]),(2,3,[1])]);E=G.edges(sort=True,key=lambda e:e[2]);G.edge_label(0,1)[0]=0 ;; list(E), E[0], len(E)', case)

def case():
    return Graph(1).subgraph([1],edges=[]).order(), Graph(1).subgraph([1]).order(), Graph(3).subgraph([0,1,7],edges=[]).order(), Graph(3).subgraph([0,1],edges=[(0,1)]).size()
T('Graph(1).subgraph([1],edges=[]).order(), Graph(1).subgraph([1]).order(), Graph(3).subgraph([0,1,7],edges=[]).order(), Graph(3).subgraph([0,1],edges=[(0,1)]).size()', case)

def case():
    return Graph([(0,1)]).subgraph([5],edges=[(0,1)]).order()
T('Graph([(0,1)]).subgraph([5],edges=[(0,1)]).order()', case)
