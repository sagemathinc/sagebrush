# Graph answers that differ from Sage 10.10 on purpose; see test_graph_live_edges_own.deviations.md.

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


# the lightest of parallel edges is in a lightest tree (Sage takes the one that was added first: 5 + 7, and 4 + 3)

def case():
    M=Graph([(0,1,5),(0,1,2),(1,2,7),(1,2,9)],multiedges=True,weighted=True)
    return M.min_spanning_tree()
T('M=Graph([(0,1,5),(0,1,2),(1,2,7),(1,2,9)],multiedges=True,weighted=True) ;; M.min_spanning_tree()', case)

def case():
    M=Graph([(0,1,5),(0,1,2),(1,2,7),(1,2,9)],multiedges=True)
    return M.min_spanning_tree(), M.min_spanning_tree(by_weight=True)
T('M=Graph([(0,1,5),(0,1,2),(1,2,7),(1,2,9)],multiedges=True) ;; M.min_spanning_tree(), M.min_spanning_tree(by_weight=True)', case)

def case():
    G=Graph([(3,1,4),(3,1,1),(3,1,9),(1,2,3),(1,2,2)],multiedges=True,weighted=True)
    return G.min_spanning_tree()
T('G=Graph([(3,1,4),(3,1,1),(3,1,9),(1,2,3),(1,2,2)],multiedges=True,weighted=True) ;; G.min_spanning_tree()', case)

# "in" goes by what the list has: the edge from 0 to 1 doesn't leave 1 (Sage: True, although list() has no such edge)

def case():
    D=DiGraph([(0,1),(1,2)])
    E=D.edges(vertices=[1],labels=False)
    return (0,1) in E, list(E), (1,2) in E
T('D=DiGraph([(0,1),(1,2)]); E=D.edges(vertices=[1],labels=False) ;; (0,1) in E, list(E), (1,2) in E', case)

# the edges are equal to the list of them, and have a list's methods (Sage: False, AttributeError, AttributeError)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return E==[(0,1,None),(1,2,None)], [(0,1,None),(1,2,None)]==E
T('G=graphs.PathGraph(3); E=G.edges() ;; E==[(0,1,None),(1,2,None)], [(0,1,None),(1,2,None)]==E', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    return E.index((1,2,None)), E.count((1,2,None))
T('G=graphs.PathGraph(3); E=G.edges() ;; E.index((1,2,None)), E.count((1,2,None))', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges()
    E.append(3)
    G.add_edge(0,2)
    return E, G.edges()
T('G=graphs.PathGraph(3); E=G.edges(); E.append(3); G.add_edge(0,2) ;; E, G.edges()', case)

def case():
    G=graphs.PathGraph(3)
    E=G.edges(labels=False)
    E.sort(reverse=True)
    G.add_edge(0,2)
    return E, list(E), len(E)
T('G=graphs.PathGraph(3); E=G.edges(labels=False); E.sort(reverse=True); G.add_edge(0,2) ;; E, list(E), len(E)', case)

# an unhashable vertex is in no edge (Sage: TypeError)

def case():
    G=Graph([(0,1)])
    return ([1],2) in G.edges(labels=False)
T('G=Graph([(0,1)]) ;; ([1],2) in G.edges(labels=False)', case)

# the path on 3 vertices has diameter 2, whatever they are called (Sage: +Infinity if one is None)

def case():
    G=graphs.PathGraph(3)
    G.relabel({1:None})
    return G.diameter()
T('G=graphs.PathGraph(3); G.relabel({1:None}) ;; G.diameter()', case)

def case():
    G=graphs.CycleGraph(5)
    G.relabel({1:None})
    return G.is_hamiltonian(), G.chromatic_number(), len(G.min_spanning_tree())
T('G=graphs.CycleGraph(5); G.relabel({1:None}) ;; G.is_hamiltonian(), G.chromatic_number(), len(G.min_spanning_tree())', case)

# a loop is in no cut: only the edges (0, 1) or (1, 2) are (Sage: 2)

def case():
    G=Graph([(0,1),(1,2),(0,0),(2,2)],loops=True)
    return G.edge_connectivity(), G.edge_connectivity(value_only=False)
T('G=Graph([(0,1),(1,2),(0,0),(2,2)],loops=True) ;; G.edge_connectivity(), G.edge_connectivity(value_only=False)', case)

# a multigraph without parallel edges has the chromatic number of the graph (Sage refuses it: ValueError)

def case():
    return Graph([(0,1),(1,2),(2,0)],multiedges=True).chromatic_number()
T('Graph([(0,1),(1,2),(2,0)],multiedges=True).chromatic_number()', case)
