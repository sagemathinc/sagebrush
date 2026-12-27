# results of immutable and weighted graphs: immutable where every graph they are made of is; lex_BFS trees, minors, spanning trees
def t(n,f):
    try: print(n,f())
    except Exception as e: print(n,type(e).__name__)
G=Graph([(0,1,1),(1,2,2),(2,3,3),(3,0,4)],weighted=True,immutable=True); M=Graph([(0,1,1),(1,2,2),(2,3,3),(3,0,4)],weighted=True)
def f(H): return H.is_immutable(), H.weighted(), H.allows_loops(), H.allows_multiple_edges()
for n,g in (("I",G),("M",M)):
    for k,h in [("sub",lambda: g.subgraph([0,1])),("compl",lambda: g.complement()),("comp",lambda: g.connected_components_subgraphs()[0]),("search",lambda: g.subgraph_search(graphs.PathGraph(2))),("union",lambda: g.disjoint_union(g)),("add",lambda: g+g),("mul",lambda: 2*g),("mul1",lambda: 1*g),("addIM",lambda: G+M),("addMI",lambda: M+G),("unionIM",lambda: G.disjoint_union(M)),("unionMI",lambda: M.disjoint_union(G)),("ham",lambda: g.hamiltonian_cycle()),("lex",lambda: g.lex_BFS(tree=True)[1]),("searchI",lambda: g.subgraph_search(graphs.CycleGraph(4),induced=True)),("sub1",lambda: g.subgraph([0])),("subnone",lambda: g.subgraph([])),("copy",lambda: g.copy()),("search1", lambda: g.subgraph_search(graphs.PathGraph(1))),("search0", lambda: g.subgraph_search(Graph()))]:
        t(n+k, lambda: f(h()))
t("lap", lambda: (G.hamiltonian_cycle().laplacian_matrix()[0,0],G.hamiltonian_cycle().spanning_trees_count(),G.hamiltonian_cycle().edges(sort=True)))
K=graphs.CompleteGraph(5).copy(immutable=True); t("K5",lambda: f(K.hamiltonian_cycle()))
W=Graph([(i,j,i+j) for i in range(5) for j in range(i)],weighted=True,immutable=True); t("W5",lambda: (f(W.hamiltonian_cycle()),W.hamiltonian_cycle().size(),sorted(set(l for _,_,l in W.hamiltonian_cycle().edges()))==sorted(set(l for _,_,l in W.edges())) ))
W=Graph([(i,j,i+j) for i in range(5) for j in range(i)],weighted=True); t("W5m",lambda: (f(W.hamiltonian_cycle()),all(W.edge_label(u,v)==l for u,v,l in W.hamiltonian_cycle().edges())))
W=Graph([(0,1,7),(1,2,8),(0,2,9)],weighted=True,immutable=True); t("W3",lambda: (f(W.hamiltonian_cycle()),W.hamiltonian_cycle().edges(sort=True)))
for g in (Graph(3),Graph(1),Graph([('a','b'),('b','c'),('c','d')]),Graph([[0,1,2,3],[(1,2)]])): t("lex",lambda: (g.lex_BFS(tree=True)[0],g.lex_BFS(tree=True)[1].vertices(sort=False),g.lex_BFS(tree=True)[1].edges(labels=False)))
t("minor1",lambda: graphs.PathGraph(45).minor(graphs.CycleGraph(3))); t("minor2",lambda: graphs.PathGraph(4).minor(graphs.PathGraph(5))); t("minor3",lambda: len(graphs.CycleGraph(7).minor(graphs.CycleGraph(3))))
P=Graph([(0,1),(1,2),(2,3),(3,0),(0,2)])
for v in P: t("mst%s"%v,lambda: P.min_spanning_tree(starting_vertex=v))
