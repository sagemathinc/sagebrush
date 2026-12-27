# Where the answers about weights and loops are not Sage 10.10's: see the .deviations.md beside it.

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


def case():
    G=Graph([(0,1,1/100),(1,2,1/100),(2,3,1),(0,3,1/10)])
    return G.eccentricity(by_weight=True,algorithm='DHV')
T("G=Graph([(0,1,1/100),(1,2,1/100),(2,3,1),(0,3,1/10)]) ;; G.eccentricity(by_weight=True,algorithm='DHV')", case)

def case():
    G=Graph([(0,1,1/10),(1,2,1/5),(2,3,3/10),(0,3,1)])
    return G.periphery(by_weight=True,algorithm='DHV'), G.center(by_weight=True,algorithm='DHV')
T("G=Graph([(0,1,1/10),(1,2,1/5),(2,3,3/10),(0,3,1)]) ;; G.periphery(by_weight=True,algorithm='DHV'), G.center(by_weight=True,algorithm='DHV')", case)

def case():
    return Graph([(0,1,float('nan')),(0,1,3)],weighted=True,multiedges=True).min_spanning_tree()
T("Graph([(0,1,float('nan')),(0,1,3)],weighted=True,multiedges=True).min_spanning_tree()", case)

def case():
    return Graph([(0,1,1),(1,2,-1),(3,4,1)]).shortest_path_lengths(0,by_weight=True)
T('Graph([(0,1,1),(1,2,-1),(3,4,1)]).shortest_path_lengths(0,by_weight=True)', case)

def case():
    return Graph(2).eccentricity([0,0,1],with_labels=True)
T('Graph(2).eccentricity([0,0,1],with_labels=True)', case)

def case():
    return Graph([(0,1),(0,1)],multiedges=True).has_perfect_matching(algorithm='LP'), Graph([(0,0),(1,1)],loops=True).has_perfect_matching(algorithm='LP')
T("Graph([(0,1),(0,1)],multiedges=True).has_perfect_matching(algorithm='LP'), Graph([(0,0),(1,1)],loops=True).has_perfect_matching(algorithm='LP')", case)

def case():
    g=Graph(graphs.WheelGraph(5),loops=True)
    g.add_edge(0,0)
    return (g.vertex_connectivity(),g.vertex_connectivity(k=3))
T('g=Graph(graphs.WheelGraph(5),loops=True); g.add_edge(0,0) ;; (g.vertex_connectivity(),g.vertex_connectivity(k=3))', case)
