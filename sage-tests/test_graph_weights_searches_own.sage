# Where the answers about weights, loops and plots are not Sage 10.10's: see the .deviations.md beside it.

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

def case():
    D=Graph([(0,1,-1),(2,3,1)])
    return D.wiener_index(by_weight=True)
T('D=Graph([(0,1,-1),(2,3,1)]) ;; D.wiener_index(by_weight=True)', case)

def case():
    return Graph([(0,1,-1),(2,3,1)]).average_distance(by_weight=True)
T('Graph([(0,1,-1),(2,3,1)]).average_distance(by_weight=True)', case)

def case():
    return Graph([(0,0,-1),(2,3,1)],loops=True).wiener_index(by_weight=True)
T('Graph([(0,0,-1),(2,3,1)],loops=True).wiener_index(by_weight=True)', case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True)
    return sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True) ;; sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')]).plot(color_by_label=True)
    return sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')]).plot(color_by_label=True) ;; sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_color='green')
    return sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_color='green') ;; sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_colors={'green':[(0,1)]})
    return sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_colors={'green':[(0,1)]}) ;; sorted(t.options()['rgbcolor'] for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(2,3,'z'),(1,2,'a'),(0,1,'m')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')
T("g=Graph([(2,3,'z'),(1,2,'a'),(0,1,'m')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1,3),(1,2,1),(2,3,2)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,3),(1,2,1),(2,3,2)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1),(1,2,1),(2,3)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1),(1,2,1),(2,3)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True,edge_colors={'red':[(2,3)],'green':[(0,1)]},edge_color='blue')
    return sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True,edge_colors={'red':[(2,3)],'green':[(0,1)]},edge_color='blue') ;; sorted((t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line')", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(edge_labels=True,color_by_label=True)
    return sorted(t.string for t in g if hasattr(t,'string'))
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(edge_labels=True,color_by_label=True) ;; sorted(t.string for t in g if hasattr(t,'string'))", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels={0:'q',1:None})
    return [t.string for t in g if hasattr(t,'string')]
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels={0:'q',1:None}) ;; [t.string for t in g if hasattr(t,'string')]", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels=lambda v:None)
    return [t.string for t in g if hasattr(t,'string')], len(g)
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels=lambda v:None) ;; [t.string for t in g if hasattr(t,'string')], len(g)", case)

def case():
    return Graph([(0,1,1/10),(1,2,1/5),(2,3,3/10),(0,3,1),(1,3,float('nan'))]).periphery(by_weight=True,algorithm='DHV')
T("Graph([(0,1,1/10),(1,2,1/5),(2,3,3/10),(0,3,1),(1,3,float('nan'))]).periphery(by_weight=True,algorithm='DHV')", case)

def case():
    G=Graph([(0,1,1),(1,2,1),(0,2,float('nan'))])
    return G.eccentricity(by_weight=True,algorithm='Floyd-Warshall-Python'), G.wiener_index(by_weight=True,algorithm='Floyd-Warshall-Python')
T("G=Graph([(0,1,1),(1,2,1),(0,2,float('nan'))]) ;; G.eccentricity(by_weight=True,algorithm='Floyd-Warshall-Python'), G.wiener_index(by_weight=True,algorithm='Floyd-Warshall-Python')", case)

def case():
    g=Graph([(0,1)],pos={0:(0,0),1:(1,0)}).plot(vertex_labels=lambda v:v+5)
    return [t.string for t in g if hasattr(t,'string')]
T("g=Graph([(0,1)],pos={0:(0,0),1:(1,0)}).plot(vertex_labels=lambda v:v+5) ;; [t.string for t in g if hasattr(t,'string')]", case)

def case():
    g=Graph([(0,1,'a'),(1,2,'b'),(2,3,'c')]).plot(vertex_labels=False,edge_labels=True,color_by_label={'a':'red','b':'blue','c':'red'})
    return [t.string for t in g if hasattr(t,'string')]
T("g=Graph([(0,1,'a'),(1,2,'b'),(2,3,'c')]).plot(vertex_labels=False,edge_labels=True,color_by_label={'a':'red','b':'blue','c':'red'}) ;; [t.string for t in g if hasattr(t,'string')]", case)
