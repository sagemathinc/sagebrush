# The points of the review of #25746: live edges, subgraphs and positions, as in Sage 10.10.

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


def case():
    G=Graph(2)
    E=G.edges()
    F=G.edges()
    G.add_edge(0,1)
    return (E==F,F==E)
T('G=Graph(2);E=G.edges();F=G.edges();G.add_edge(0,1) ;; (E==F,F==E)', case)

def case():
    G=Graph(2)
    E=G.edges()
    F=G.edges()
    G.add_edge(0,1)
    return len(E+F), len(F+E)
T('G=Graph(2);E=G.edges();F=G.edges();G.add_edge(0,1) ;; len(E+F), len(F+E)', case)

def case():
    G=Graph(2)
    E=G.edges()
    G.add_edge(0,1)
    return list(E+[(5,6,None)]), list(E)+[(5,6,None)]
T('G=Graph(2);E=G.edges();G.add_edge(0,1) ;; list(E+[(5,6,None)]), list(E)+[(5,6,None)]', case)

def case():
    G=DiGraph(2)
    E=G.edges()
    F=G.edges()
    G.add_edge(1,0)
    return (E==F,F==E,len(E+F))
T('G=DiGraph(2);E=G.edges();F=G.edges();G.add_edge(1,0) ;; (E==F,F==E,len(E+F))', case)

def case():
    G=Graph(2)
    H=Graph(2)
    E=G.edges()
    F=H.edges()
    G.add_edge(0,1)
    H.add_edge(0,1)
    return (E==F,F==E)
T('G=Graph(2);H=Graph(2);E=G.edges();F=H.edges();G.add_edge(0,1);H.add_edge(0,1) ;; (E==F,F==E)', case)

def case():
    G=Graph(2,immutable=True)
    return G.subgraph([0,2],vertex_property=lambda v:v==0).order()
T('G=Graph(2,immutable=True) ;; G.subgraph([0,2],vertex_property=lambda v:v==0).order()', case)

def case():
    G=Graph(2,immutable=True)
    return G.subgraph([0,2],vertex_property=lambda v:v==2).order()
T('G=Graph(2,immutable=True) ;; G.subgraph([0,2],vertex_property=lambda v:v==2).order()', case)

def case():
    G=Graph(2,immutable=True)
    return G.subgraph([0,2]).order()
T('G=Graph(2,immutable=True) ;; G.subgraph([0,2]).order()', case)

def case():
    G=Graph(2,immutable=True)
    return G.subgraph([0,2],vertex_property=lambda v:True).order()
T('G=Graph(2,immutable=True) ;; G.subgraph([0,2],vertex_property=lambda v:True).order()', case)

def case():
    G=Graph(2)
    return G.subgraph([0,2],vertex_property=lambda v:True).order()
T('G=Graph(2) ;; G.subgraph([0,2],vertex_property=lambda v:True).order()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(1,2,3)},dim=3)
    return G.subgraph([0]).get_pos(dim=3), G.get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(1,2,3)},dim=3) ;; G.subgraph([0]).get_pos(dim=3), G.get_pos(dim=3)', case)

def case():
    G=Graph(2)
    G.set_pos({0:(1,2)})
    return G.subgraph([0]).get_pos(), G.get_pos()
T('G=Graph(2);G.set_pos({0:(1,2)}) ;; G.subgraph([0]).get_pos(), G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(1,2,3),1:(1,1,1)},dim=3)
    G.add_vertex(2)
    return G.subgraph([0]).get_pos(dim=3), G.get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(1,2,3),1:(1,1,1)},dim=3);G.add_vertex(2) ;; G.subgraph([0]).get_pos(dim=3), G.get_pos(dim=3)', case)

def case():
    G=Graph(2)
    G.set_pos({0:(1,2),1:(1,1)})
    G.add_vertex(2)
    return G.subgraph([0]).get_pos(), G.get_pos()
T('G=Graph(2);G.set_pos({0:(1,2),1:(1,1)});G.add_vertex(2) ;; G.subgraph([0]).get_pos(), G.get_pos()', case)

def case():
    G=Graph(2)
    G.set_pos({0:(1,2,3),1:(1,1,1)},dim=3)
    return G.subgraph([0]).get_pos(dim=3), G.copy().get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(1,2,3),1:(1,1,1)},dim=3) ;; G.subgraph([0]).get_pos(dim=3), G.copy().get_pos(dim=3)', case)

def case():
    G=Graph(2)
    G.set_pos({0:(1,2,3)},dim=3)
    return G.copy().get_pos(dim=3), G.copy(immutable=True).get_pos(dim=3)
T('G=Graph(2);G.set_pos({0:(1,2,3)},dim=3) ;; G.copy().get_pos(dim=3), G.copy(immutable=True).get_pos(dim=3)', case)

def case():
    G=Graph(3)
    G.set_pos({0:(1,2,3),1:(1,1,1),2:(0,0,0)},dim=3)
    G.delete_vertex(1)
    return G.get_pos(dim=3), G.subgraph([0]).get_pos(dim=3)
T('G=Graph(3);G.set_pos({0:(1,2,3),1:(1,1,1),2:(0,0,0)},dim=3);G.delete_vertex(1) ;; G.get_pos(dim=3), G.subgraph([0]).get_pos(dim=3)', case)

def case():
    E=Graph([(0,1),(2,3)]).edges(labels=False)
    return {'x':0,'y':1} in E, iter((0,1)) in E, {0,1} in E, [0,1] in E, {0:'a',1:'b'} in E, (0,1,None) in E, 5 in E, '01' in E, (0,) in E, None in E
T("E=Graph([(0,1),(2,3)]).edges(labels=False) ;; {'x':0,'y':1} in E, iter((0,1)) in E, {0,1} in E, [0,1] in E, {0:'a',1:'b'} in E, (0,1,None) in E, 5 in E, '01' in E, (0,) in E, None in E", case)

def case():
    E=DiGraph([(0,1),(2,3)]).edges(labels=False)
    return iter((0,1)) in E, iter((1,0)) in E, {0,1} in E, [1,0] in E
T('E=DiGraph([(0,1),(2,3)]).edges(labels=False) ;; iter((0,1)) in E, iter((1,0)) in E, {0,1} in E, [1,0] in E', case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    E=G.edges()
    G.delete_edges(e for e in E if len(E)>1)
    return (G.size(),list(E))
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True);E=G.edges();G.delete_edges(e for e in E if len(E)>1) ;; (G.size(),list(E))", case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    E=G.edges()
    n=len(E)
    G.delete_edge(0,1,'a')
    return n, len(E), list(E)
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True);E=G.edges();n=len(E);G.delete_edge(0,1,'a') ;; n, len(E), list(E)", case)

def case():
    G=DiGraph([(0,1,'a'),(0,1,'b')],multiedges=True)
    E=G.edges()
    G.delete_edges(e for e in E if len(E)>1)
    return (G.size(),list(E))
T("G=DiGraph([(0,1,'a'),(0,1,'b')],multiedges=True);E=G.edges();G.delete_edges(e for e in E if len(E)>1) ;; (G.size(),list(E))", case)

def case():
    G=Graph([(0,0,'a'),(0,0,'b')],multiedges=True,loops=True)
    E=G.edges()
    G.delete_edges(e for e in E if len(E)>1)
    return (G.size(),list(E))
T("G=Graph([(0,0,'a'),(0,0,'b')],multiedges=True,loops=True);E=G.edges();G.delete_edges(e for e in E if len(E)>1) ;; (G.size(),list(E))", case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    E=G.edges()
    n=len(E)
    G.add_edge(0,1,'c')
    return n, len(E), sorted(E)
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True);E=G.edges();n=len(E);G.add_edge(0,1,'c') ;; n, len(E), sorted(E)", case)

def case():
    G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True)
    E=G.edges()
    n=len(E)
    G.add_edges((0,1,str(len(E))) for _ in range(3))
    return n, sorted(E)
T("G=Graph([(0,1,'a'),(0,1,'b')],multiedges=True);E=G.edges();n=len(E);G.add_edges((0,1,str(len(E))) for _ in range(3)) ;; n, sorted(E)", case)

def case():
    G=Graph([(0,1,'a')])
    E=G.edges()
    n=len(E)
    G.set_edge_label(0,1,'z')
    return n, list(E)
T("G=Graph([(0,1,'a')]);E=G.edges();n=len(E);G.set_edge_label(0,1,'z') ;; n, list(E)", case)

def case():
    G=Graph(2)
    E=G.edges()
    I=iter(E)
    G.add_edge(0,1)
    return list(I)
T('G=Graph(2);E=G.edges();I=iter(E);G.add_edge(0,1) ;; list(I)', case)

def case():
    G=Graph([(0,1),(2,3)])
    I=G.edge_iterator()
    n=next(I)
    G.delete_edge(2,3)
    return list(I)
T('G=Graph([(0,1),(2,3)]);I=G.edge_iterator();n=next(I);G.delete_edge(2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1),(2,3)])
    I=iter(G.edges())
    n=next(I)
    G.delete_edge(2,3)
    return list(I)
T('G=Graph([(0,1),(2,3)]);I=iter(G.edges());n=next(I);G.delete_edge(2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1),(2,3)])
    I=G.edge_iterator()
    G.delete_edge(2,3)
    return list(I)
T('G=Graph([(0,1),(2,3)]);I=G.edge_iterator();G.delete_edge(2,3) ;; list(I)', case)

def case():
    G=Graph([(0,1,1),(0,1,2)],multiedges=True)
    E=G.edges(sort=True)
    G.add_edge(0,1,'c')
    return len(E)
T("G=Graph([(0,1,1),(0,1,2)],multiedges=True);E=G.edges(sort=True);G.add_edge(0,1,'c') ;; len(E)", case)

def case():
    G=Graph([(0,1,1),(0,1,2)],multiedges=True)
    E=G.edges(sort=True)
    G.add_edge(0,1,'c')
    return list(E)
T("G=Graph([(0,1,1),(0,1,2)],multiedges=True);E=G.edges(sort=True);G.add_edge(0,1,'c') ;; list(E)", case)

def case():
    G=Graph([(0,1,1),(0,1,2)],multiedges=True)
    E=G.edges(sort=True)
    G.add_edge(0,1,'c')
    return bool(E), (0,1,'c') in E
T("G=Graph([(0,1,1),(0,1,2)],multiedges=True);E=G.edges(sort=True);G.add_edge(0,1,'c') ;; bool(E), (0,1,'c') in E", case)

def case():
    G=Graph([(0,1,1),(0,1,'c')],multiedges=True)
    return len(G.edges(sort=True))
T("G=Graph([(0,1,1),(0,1,'c')],multiedges=True) ;; len(G.edges(sort=True))", case)

def case():
    G=Graph([(0,1,1),(0,1,'c')],multiedges=True)
    return list(G.edges(sort=True))
T("G=Graph([(0,1,1),(0,1,'c')],multiedges=True) ;; list(G.edges(sort=True))", case)

def case():
    return Graph([(0,1),(2,3)]).connected_components(sort=True,key=lambda x:-x)
T('Graph([(0,1),(2,3)]).connected_components(sort=True,key=lambda x:-x)', case)

def case():
    return Graph([(0,1),(2,3)]).connected_components(key=lambda x:-x)
T('Graph([(0,1),(2,3)]).connected_components(key=lambda x:-x)', case)

def case():
    return Graph(1,immutable=True).subgraph([1],edges=[]).order()
T('Graph(1,immutable=True).subgraph([1],edges=[]).order()', case)

def case():
    G=Graph(1)
    G.relabel({0:None})
    return list(G.subgraph()), list(G.subgraph([None]))
T('G=Graph(1);G.relabel({0:None}) ;; list(G.subgraph()), list(G.subgraph([None]))', case)

def case():
    G=Graph([(0,1)])
    G.relabel({0:None})
    return list(G.subgraph()), list(G.subgraph(None)), G.subgraph(None).size()
T('G=Graph([(0,1)]);G.relabel({0:None}) ;; list(G.subgraph()), list(G.subgraph(None)), G.subgraph(None).size()', case)

def case():
    G=graphs.PathGraph(5)
    out=[]
    return [(out.append(e),G.delete_edge(e))[0] for e in G.edges()], out, G.size()
T('G=graphs.PathGraph(5);out=[] ;; [(out.append(e),G.delete_edge(e))[0] for e in G.edges()], out, G.size()', case)

def case():
    G=graphs.PathGraph(5)
    E=G.edges()
    return [(e,G.delete_edge(3,4))[0] for e in E]
T('G=graphs.PathGraph(5);E=G.edges() ;; [(e,G.delete_edge(3,4))[0] for e in E]', case)

def case():
    G=graphs.PathGraph(5)
    E=G.edges()
    return [(e,G.delete_edge(0,1))[0] for e in E]
T('G=graphs.PathGraph(5);E=G.edges() ;; [(e,G.delete_edge(0,1))[0] for e in E]', case)

def case():
    G=graphs.PathGraph(6)
    E=G.edges()
    return [(e,G.delete_vertex(3) if 3 in G else None)[0] for e in E]
T('G=graphs.PathGraph(6);E=G.edges() ;; [(e,G.delete_vertex(3) if 3 in G else None)[0] for e in E]', case)

def case():
    G=graphs.PathGraph(4)
    H=[]
    return [H.append(len(G.edges())) for e in G.edges()], H, len(G.edges()), bool(G.edges()), bool(Graph(3).edges())
T('G=graphs.PathGraph(4);H=[] ;; [H.append(len(G.edges())) for e in G.edges()], H, len(G.edges()), bool(G.edges()), bool(Graph(3).edges())', case)

def case():
    G=Graph([(0,1),(1,2)])
    E=G.edges()
    G.delete_vertex(0)
    return len(E), len(G.edges(sort=True)), E[0], E[-1], E[:1]
T('G=Graph([(0,1),(1,2)]);E=G.edges();G.delete_vertex(0) ;; len(E), len(G.edges(sort=True)), E[0], E[-1], E[:1]', case)

def case():
    G=Graph([(3,4),(0,1),(1,2)])
    return sorted(G.edges()), min(G.edges()), max(G.edges()), set(G.edges(labels=False))
T('G=Graph([(3,4),(0,1),(1,2)]) ;; sorted(G.edges()), min(G.edges()), max(G.edges()), set(G.edges(labels=False))', case)

def case():
    G=graphs.CycleGraph(4)
    return G.subgraph(0).order(), G.subgraph([]).order(), G.subgraph([]).get_pos(), G.subgraph(vertex_property=lambda v:v%2==0).order()
T('G=graphs.CycleGraph(4) ;; G.subgraph(0).order(), G.subgraph([]).order(), G.subgraph([]).get_pos(), G.subgraph(vertex_property=lambda v:v%2==0).order()', case)

def case():
    G=Graph([(0,1),(1,2)])
    G.relabel({0:None})
    return G.subgraph([None,1]).edges(labels=False), G.subgraph([1,2]).order(), G.subgraph([None,1]).add_vertex()
T('G=Graph([(0,1),(1,2)]);G.relabel({0:None}) ;; G.subgraph([None,1]).edges(labels=False), G.subgraph([1,2]).order(), G.subgraph([None,1]).add_vertex()', case)

def case():
    G=Graph([(0,1),(1,2)])
    H=G.subgraph([0,1])
    return H.add_vertex(), H.order(), G.subgraph([0,1],inplace=True), G.add_vertex(), G.order()
T('G=Graph([(0,1),(1,2)]);H=G.subgraph([0,1]) ;; H.add_vertex(), H.order(), G.subgraph([0,1],inplace=True), G.add_vertex(), G.order()', case)
