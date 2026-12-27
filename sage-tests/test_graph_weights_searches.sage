# Distances and spanning trees with weights, searches and plots of graphs, as Sage 10.10 answers (second audit).

def T(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, '->', r)


# Distances

def case():
    D=Graph([(0,1,-1),(2,3,1)])
    return D.shortest_path_lengths(2,by_weight=True)
T('D=Graph([(0,1,-1),(2,3,1)]) ;; D.shortest_path_lengths(2,by_weight=True)', case)

def case():
    D=Graph([(0,1,-1),(2,3,1)])
    return D.shortest_path_lengths(0,by_weight=True)
T('D=Graph([(0,1,-1),(2,3,1)]) ;; D.shortest_path_lengths(0,by_weight=True)', case)

def case():
    return Graph([(0,1,-1)]).shortest_path_lengths(0,by_weight=True)
T('Graph([(0,1,-1)]).shortest_path_lengths(0,by_weight=True)', case)

def case():
    D=Graph([(0,1,-1),(2,3,1)])
    return D.wiener_index(by_weight=True)
T('D=Graph([(0,1,-1),(2,3,1)]) ;; D.wiener_index(by_weight=True)', case)

def case():
    P=graphs.PathGraph(3)
    return P.diameter(algorithm='Floyd-Warshall-Cython'), P.radius(algorithm='Floyd-Warshall-Cython'), P.eccentricity(algorithm='Floyd-Warshall-Cython')
T("P=graphs.PathGraph(3) ;; P.diameter(algorithm='Floyd-Warshall-Cython'), P.radius(algorithm='Floyd-Warshall-Cython'), P.eccentricity(algorithm='Floyd-Warshall-Cython')", case)

def case():
    P=graphs.PathGraph(3)
    return P.shortest_path_lengths((0,1),by_weight=True)
T('P=graphs.PathGraph(3) ;; P.shortest_path_lengths((0,1),by_weight=True)', case)

def case():
    P=graphs.PathGraph(3)
    return P.shortest_path_lengths(3,algorithm='Dijkstra_Boost')
T("P=graphs.PathGraph(3) ;; P.shortest_path_lengths(3,algorithm='Dijkstra_Boost')", case)

def case():
    return Graph().center(by_weight=True,algorithm='BFS')
T("Graph().center(by_weight=True,algorithm='BFS')", case)

def case():
    return Graph([(0,1,1),(0,1,float('nan'))],multiedges=True).wiener_index(by_weight=True)
T("Graph([(0,1,1),(0,1,float('nan'))],multiedges=True).wiener_index(by_weight=True)", case)

def case():
    return Graph([(0,1,1),(0,1,float('nan'))],multiedges=True).shortest_path_lengths(0,by_weight=True)
T("Graph([(0,1,1),(0,1,float('nan'))],multiedges=True).shortest_path_lengths(0,by_weight=True)", case)

def case():
    return Graph([(0,1,1),(2,2,-1)],weighted=True,loops=True).shortest_path_lengths(0,by_weight=True)
T('Graph([(0,1,1),(2,2,-1)],weighted=True,loops=True).shortest_path_lengths(0,by_weight=True)', case)

def case():
    return Graph([(0,1,1),(1,1,-1)],weighted=True,loops=True).shortest_path_lengths(0,by_weight=True)
T('Graph([(0,1,1),(1,1,-1)],weighted=True,loops=True).shortest_path_lengths(0,by_weight=True)', case)

def case():
    return Graph([(0,1,1),(2,3,-1)]).shortest_path_lengths(0,by_weight=True,algorithm='Dijkstra_Boost')
T("Graph([(0,1,1),(2,3,-1)]).shortest_path_lengths(0,by_weight=True,algorithm='Dijkstra_Boost')", case)

def case():
    return graphs.PathGraph(3).eccentricity([0],algorithm='Floyd-Warshall-Cython')
T("graphs.PathGraph(3).eccentricity([0],algorithm='Floyd-Warshall-Cython')", case)

def case():
    return graphs.PathGraph(3).eccentricity([0,1,2],algorithm='Floyd-Warshall-Cython',with_labels=True)
T("graphs.PathGraph(3).eccentricity([0,1,2],algorithm='Floyd-Warshall-Cython',with_labels=True)", case)

def case():
    return Graph([(0,1,2)]).eccentricity(algorithm='Floyd-Warshall-Cython',by_weight=True)
T("Graph([(0,1,2)]).eccentricity(algorithm='Floyd-Warshall-Cython',by_weight=True)", case)

def case():
    return Graph([(0,1,2)]).diameter(algorithm='Floyd-Warshall-Cython',by_weight=True)
T("Graph([(0,1,2)]).diameter(algorithm='Floyd-Warshall-Cython',by_weight=True)", case)

def case():
    return Graph([(0,1,2)]).shortest_path_lengths(0,algorithm='Floyd-Warshall-Cython')
T("Graph([(0,1,2)]).shortest_path_lengths(0,algorithm='Floyd-Warshall-Cython')", case)

def case():
    return Graph(1).diameter(algorithm='Floyd-Warshall-Cython')
T("Graph(1).diameter(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return Graph(1).radius(algorithm='Floyd-Warshall-Cython')
T("Graph(1).radius(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return Graph(1).eccentricity(algorithm='Floyd-Warshall-Cython')
T("Graph(1).eccentricity(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return Graph(2).eccentricity(algorithm='Floyd-Warshall-Cython')
T("Graph(2).eccentricity(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return Graph(2).diameter(algorithm='Floyd-Warshall-Cython'), Graph(2).radius(algorithm='Floyd-Warshall-Cython')
T("Graph(2).diameter(algorithm='Floyd-Warshall-Cython'), Graph(2).radius(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return graphs.PathGraph(3).center(algorithm='Floyd-Warshall-Cython'), graphs.PathGraph(3).periphery(algorithm='Floyd-Warshall-Cython')
T("graphs.PathGraph(3).center(algorithm='Floyd-Warshall-Cython'), graphs.PathGraph(3).periphery(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return graphs.PathGraph(3).wiener_index(algorithm='Floyd-Warshall-Cython'), graphs.PathGraph(3).average_distance(algorithm='Floyd-Warshall-Cython')
T("graphs.PathGraph(3).wiener_index(algorithm='Floyd-Warshall-Cython'), graphs.PathGraph(3).average_distance(algorithm='Floyd-Warshall-Cython')", case)

def case():
    return Graph([(0,1,2),(1,2,3)]).wiener_index(algorithm='Floyd-Warshall-Cython',by_weight=True)
T("Graph([(0,1,2),(1,2,3)]).wiener_index(algorithm='Floyd-Warshall-Cython',by_weight=True)", case)

def case():
    return Graph().periphery(by_weight=True,algorithm='BFS')
T("Graph().periphery(by_weight=True,algorithm='BFS')", case)

def case():
    return Graph([(0,1,-1),(2,3,1)]).shortest_path_lengths(9,by_weight=True)
T('Graph([(0,1,-1),(2,3,1)]).shortest_path_lengths(9,by_weight=True)', case)

def case():
    return Graph([(0,1,-1),(2,3,1/2)]).shortest_path_lengths(2,by_weight=True)
T('Graph([(0,1,-1),(2,3,1/2)]).shortest_path_lengths(2,by_weight=True)', case)

def case():
    return Graph([(0,1,-1),(2,3,1)]).shortest_path_lengths(2,weight_function=lambda e:e[2])
T('Graph([(0,1,-1),(2,3,1)]).shortest_path_lengths(2,weight_function=lambda e:e[2])', case)

def case():
    return Graph([(0,1,-1),(2,3,1)]).average_distance(by_weight=True)
T('Graph([(0,1,-1),(2,3,1)]).average_distance(by_weight=True)', case)

def case():
    return Graph([(0,0,-1),(2,3,1)],loops=True).wiener_index(by_weight=True)
T('Graph([(0,0,-1),(2,3,1)],loops=True).wiener_index(by_weight=True)', case)

# Spanning trees

def case():
    return Graph([(0,1,float('nan')),(0,2,1),(1,2,2)],weighted=True).min_spanning_tree()
T("Graph([(0,1,float('nan')),(0,2,1),(1,2,2)],weighted=True).min_spanning_tree()", case)

def case():
    return Graph([(0,1,float('nan')),(0,2,1),(1,2,2)],weighted=True).min_spanning_tree(algorithm='Prim_Boost')
T("Graph([(0,1,float('nan')),(0,2,1),(1,2,2)],weighted=True).min_spanning_tree(algorithm='Prim_Boost')", case)

def case():
    return Graph([(0,1,oo)],weighted=True).min_spanning_tree()
T('Graph([(0,1,oo)],weighted=True).min_spanning_tree()', case)

def case():
    return Graph([(0,1,float('nan'))],weighted=True).min_spanning_tree()
T("Graph([(0,1,float('nan'))],weighted=True).min_spanning_tree()", case)

def case():
    return Graph([(0,1,1),(1,2,oo)],weighted=True).min_spanning_tree()
T('Graph([(0,1,1),(1,2,oo)],weighted=True).min_spanning_tree()', case)

def case():
    return Graph([[0,1,2],[(1,2,-1)]],weighted=True).min_spanning_tree()
T('Graph([[0,1,2],[(1,2,-1)]],weighted=True).min_spanning_tree()', case)

def case():
    return Graph([(0,1,1),(2,3,-1)],weighted=True).min_spanning_tree()
T('Graph([(0,1,1),(2,3,-1)],weighted=True).min_spanning_tree()', case)

def case():
    return Graph([(0,0,-1),(0,1,2)],weighted=True,loops=True).min_spanning_tree()
T('Graph([(0,0,-1),(0,1,2)],weighted=True,loops=True).min_spanning_tree()', case)

def case():
    return Graph([(0,1,1),(1,2,1),(3,4,-1)],weighted=True).min_spanning_tree()
T('Graph([(0,1,1),(1,2,1),(3,4,-1)],weighted=True).min_spanning_tree()', case)

def case():
    return Graph([(0,1,2),(1,2,3)],weighted=True).min_spanning_tree(weight_function=lambda e:oo)
T('Graph([(0,1,2),(1,2,3)],weighted=True).min_spanning_tree(weight_function=lambda e:oo)', case)

# Order and searches

def case():
    return Graph([(QQ(1),'x')]).subgraph(edge_property=lambda e:e[0]=='x').size()
T("Graph([(QQ(1),'x')]).subgraph(edge_property=lambda e:e[0]=='x').size()", case)

def case():
    return list(Graph(1).depth_first_search(1,neighbors=lambda v:[0]))
T('list(Graph(1).depth_first_search(1,neighbors=lambda v:[0]))', case)

def case():
    return list(Graph(1).breadth_first_search(1,neighbors=lambda v:[0]))
T('list(Graph(1).breadth_first_search(1,neighbors=lambda v:[0]))', case)

def case():
    return list(Graph(2).depth_first_search(5,neighbors=lambda v:[]))
T('list(Graph(2).depth_first_search(5,neighbors=lambda v:[]))', case)

def case():
    return list(Graph(2).depth_first_search([5,0],neighbors=lambda v:[1]))
T('list(Graph(2).depth_first_search([5,0],neighbors=lambda v:[1]))', case)

def case():
    return list(Graph(1).breadth_first_search(1,neighbors=lambda v:[]))
T('list(Graph(1).breadth_first_search(1,neighbors=lambda v:[]))', case)

def case():
    G=Graph([(QQ(1),QQ(2)),(QQ(0),QQ(1))])
    return list(G), list(G.edges())
T('G=Graph([(QQ(1),QQ(2)),(QQ(0),QQ(1))]) ;; list(G), list(G.edges())', case)

def case():
    G=Graph([(0,QQ(1)),(1,2)])
    return list(G), G.order()
T('G=Graph([(0,QQ(1)),(1,2)]) ;; list(G), G.order()', case)

def case():
    G=Graph([(QQ(5),'x')])
    return list(G), list(G.edges())
T("G=Graph([(QQ(5),'x')]) ;; list(G), list(G.edges())", case)

def case():
    return list(Graph(1).depth_first_search([1],neighbors=lambda v:[0]))
T('list(Graph(1).depth_first_search([1],neighbors=lambda v:[0]))', case)

def case():
    return list(Graph(1).depth_first_search('a',neighbors=lambda v:[0]))
T("list(Graph(1).depth_first_search('a',neighbors=lambda v:[0]))", case)

def case():
    return list(Graph(3).depth_first_search(7,neighbors=lambda v:[8,9] if v==7 else []))
T('list(Graph(3).depth_first_search(7,neighbors=lambda v:[8,9] if v==7 else []))', case)

def case():
    return list(Graph(3).depth_first_search(7,neighbors=lambda v:[8] if v==7 else [],edges=True))
T('list(Graph(3).depth_first_search(7,neighbors=lambda v:[8] if v==7 else [],edges=True))', case)

def case():
    G=Graph()
    G.add_vertex(QQ(3))
    G.add_vertex(QQ(1))
    G.add_vertex('a')
    G.add_vertex(QQ(20))
    G.add_vertex(QQ(-1))
    return list(G)
T("G=Graph(); G.add_vertex(QQ(3)); G.add_vertex(QQ(1)); G.add_vertex('a'); G.add_vertex(QQ(20)); G.add_vertex(QQ(-1)) ;; list(G)", case)

def case():
    G=DiGraph([(QQ(2),QQ(1)),(QQ(0),QQ(2))])
    return list(G), list(G.edges())
T('G=DiGraph([(QQ(2),QQ(1)),(QQ(0),QQ(2))]) ;; list(G), list(G.edges())', case)

def case():
    G=Graph({QQ(2):[QQ(0)], QQ(1):[QQ(2)]})
    return list(G), list(G.edges())
T('G=Graph({QQ(2):[QQ(0)], QQ(1):[QQ(2)]}) ;; list(G), list(G.edges())', case)

def case():
    G=Graph([[QQ(2),QQ(0),QQ(1)],[(QQ(2),QQ(0))]])
    return list(G), list(G.edges()), G.relabel(inplace=False).edges()
T('G=Graph([[QQ(2),QQ(0),QQ(1)],[(QQ(2),QQ(0))]]) ;; list(G), list(G.edges()), G.relabel(inplace=False).edges()', case)

# Plots

def case():
    g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True)
    return [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True) ;; [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')]).plot(color_by_label=True)
    return [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')]).plot(color_by_label=True) ;; [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')]).plot(color_by_label={'a':'red','b':'blue'})
    return [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')]).plot(color_by_label={'a':'red','b':'blue'}) ;; [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_color='green')
    return [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_color='green') ;; [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_colors={'green':[(0,1)]})
    return [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a')]).plot(color_by_label=True,edge_colors={'green':[(0,1)]}) ;; [t.options()['rgbcolor'] for t in g if type(t).__name__=='Line']", case)

def case():
    return len(Graph(1,pos={0:(0,0)}).plot(vertex_labels=lambda v:None)), len(Graph(1,pos={0:(0,0)}).plot(vertex_labels=lambda v:'')), len(Graph(1,pos={0:(0,0)}).plot(vertex_labels=False)), len(Graph(1,pos={0:(0,0)}).plot())
T("len(Graph(1,pos={0:(0,0)}).plot(vertex_labels=lambda v:None)), len(Graph(1,pos={0:(0,0)}).plot(vertex_labels=lambda v:'')), len(Graph(1,pos={0:(0,0)}).plot(vertex_labels=False)), len(Graph(1,pos={0:(0,0)}).plot())", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'c')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label={'a':'red','b':'blue'})
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label={'a':'red','b':'blue'}) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label={'a':'red'})
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label={'a':'red'}) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(2,3,'z'),(1,2,'a'),(0,1,'m')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(2,3,'z'),(1,2,'a'),(0,1,'m')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,3),(1,2,1),(2,3,2)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,3),(1,2,1),(2,3,2)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1),(1,2,1),(2,3)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True)
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1),(1,2,1),(2,3)],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=lambda l:'red' if l=='a' else 'green')
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=lambda l:'red' if l=='a' else 'green') ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(edge_colors={'green':[(0,1)],'red':[(2,3)]})
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(edge_colors={'green':[(0,1)],'red':[(2,3)]}) ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(edge_colors={'red':[(2,3)],'green':[(0,1)]},edge_color='blue')
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(edge_colors={'red':[(2,3)],'green':[(0,1)]},edge_color='blue') ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True,edge_colors={'red':[(2,3)],'green':[(0,1)]},edge_color='blue')
    return [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']
T("g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}).plot(color_by_label=True,edge_colors={'red':[(2,3)],'green':[(0,1)]},edge_color='blue') ;; [(t.xdata,t.options()['rgbcolor']) for t in g if type(t).__name__=='Line']", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(edge_labels=True,color_by_label=True)
    return [str(t.string or '') for t in g if hasattr(t,'string')]
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(edge_labels=True,color_by_label=True) ;; [str(t.string or '') for t in g if hasattr(t,'string')]", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(edge_labels=True,edge_colors={'red':[(2,3)]})
    return [str(t.string or '') for t in g if hasattr(t,'string')]
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(edge_labels=True,edge_colors={'red':[(2,3)]}) ;; [str(t.string or '') for t in g if hasattr(t,'string')]", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels={0:'q',1:None})
    return [str(t.string or '') for t in g if hasattr(t,'string')]
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels={0:'q',1:None}) ;; [str(t.string or '') for t in g if hasattr(t,'string')]", case)

def case():
    P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}
    g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels=lambda v:None)
    return [str(t.string or '') for t in g if hasattr(t,'string')], len(g)
T("P={0:(0,0),1:(1,0),2:(2,0),3:(3,0)}; g=Graph([(0,1,'b'),(1,2,'a'),(2,3,'b')],pos=P).plot(vertex_labels=lambda v:None) ;; [str(t.string or '') for t in g if hasattr(t,'string')], len(g)", case)

# Parameters

def case():
    P=graphs.PathGraph(3)
    return P.vertex_connectivity(solver='GLPK')
T("P=graphs.PathGraph(3) ;; P.vertex_connectivity(solver='GLPK')", case)

def case():
    P=graphs.PathGraph(3)
    return P.edge_connectivity(solver='GLPK')
T("P=graphs.PathGraph(3) ;; P.edge_connectivity(solver='GLPK')", case)

def case():
    P=graphs.PathGraph(3)
    return P.vertex_connectivity(k=1/2)
T('P=graphs.PathGraph(3) ;; P.vertex_connectivity(k=1/2)', case)

def case():
    return Graph([(0,1)],loops=True).is_triangle_free(algorithm='bitset')
T("Graph([(0,1)],loops=True).is_triangle_free(algorithm='bitset')", case)

def case():
    return Graph([(0,1),(1,2),(0,2)],loops=True).is_triangle_free(algorithm='bitset')
T("Graph([(0,1),(1,2),(0,2)],loops=True).is_triangle_free(algorithm='bitset')", case)

def case():
    return Graph([(0,1)]).vertex_connectivity(k=1/2), Graph([(0,1)]).vertex_connectivity(k=1.0)
T('Graph([(0,1)]).vertex_connectivity(k=1/2), Graph([(0,1)]).vertex_connectivity(k=1.0)', case)

def case():
    return Graph([(0,1)]).vertex_connectivity(solver='GLPK',k=1), Graph([(0,1)]).edge_connectivity(solver='GLPK')
T("Graph([(0,1)]).vertex_connectivity(solver='GLPK',k=1), Graph([(0,1)]).edge_connectivity(solver='GLPK')", case)

def case():
    return Graph([(0,1)]).edge_connectivity(solver='GLPK',vertices=True)
T("Graph([(0,1)]).edge_connectivity(solver='GLPK',vertices=True)", case)

def case():
    return Graph([(0,1)]).has_perfect_matching(algorithm='LP',solver='GLPK'), Graph([(0,1)]).has_perfect_matching(solver='GLPK'), Graph([(0,1)]).matching(solver='GLPK'), Graph([(0,1)]).matching(algorithm='LP',solver='GLPK')
T("Graph([(0,1)]).has_perfect_matching(algorithm='LP',solver='GLPK'), Graph([(0,1)]).has_perfect_matching(solver='GLPK'), Graph([(0,1)]).matching(solver='GLPK'), Graph([(0,1)]).matching(algorithm='LP',solver='GLPK')", case)

def case():
    return Graph([(0,1),(1,1)],loops=True).is_triangle_free(algorithm='bitset')
T("Graph([(0,1),(1,1)],loops=True).is_triangle_free(algorithm='bitset')", case)

def case():
    return Graph([(0,1),(1,1)],loops=True).is_triangle_free(algorithm='matrix')
T("Graph([(0,1),(1,1)],loops=True).is_triangle_free(algorithm='matrix')", case)

def case():
    return Graph([(0,1),(0,1)],multiedges=True).is_triangle_free(algorithm='bitset')
T("Graph([(0,1),(0,1)],multiedges=True).is_triangle_free(algorithm='bitset')", case)

def case():
    return Graph([(0,1),(0,1)],multiedges=True).is_triangle_free(algorithm='matrix')
T("Graph([(0,1),(0,1)],multiedges=True).is_triangle_free(algorithm='matrix')", case)

def case():
    return Graph([(0,1)],multiedges=True).is_triangle_free(algorithm='bitset')
T("Graph([(0,1)],multiedges=True).is_triangle_free(algorithm='bitset')", case)

def case():
    return Graph([(0,1),(1,2),(0,2),(0,0)],loops=True).is_triangle_free(algorithm='bitset',certificate=True)[0]
T("Graph([(0,1),(1,2),(0,2),(0,0)],loops=True).is_triangle_free(algorithm='bitset',certificate=True)[0]", case)

def case():
    return Graph([(0,0)],loops=True).is_triangle_free(algorithm='matrix'), Graph([(0,0)],loops=True).is_triangle_free(algorithm='bitset',certificate=True)
T("Graph([(0,0)],loops=True).is_triangle_free(algorithm='matrix'), Graph([(0,0)],loops=True).is_triangle_free(algorithm='bitset',certificate=True)", case)

def case():
    return Graph([(0,1)]).clique_number(solver='GLPK'), Graph([(0,1)]).clique_number(algorithm='MILP',solver='GLPK')
T("Graph([(0,1)]).clique_number(solver='GLPK'), Graph([(0,1)]).clique_number(algorithm='MILP',solver='GLPK')", case)

def case():
    return Graph([(0,1)]).vertex_connectivity(k=0.5)
T('Graph([(0,1)]).vertex_connectivity(k=0.5)', case)

def case():
    return Graph([(0,1)]).vertex_connectivity(k=1/2)
T('Graph([(0,1)]).vertex_connectivity(k=1/2)', case)

def case():
    return graphs.PathGraph(3).minor(DiGraph([(0,1),(1,0)])).keys()
T('graphs.PathGraph(3).minor(DiGraph([(0,1),(1,0)])).keys()', case)
