# The order of a vertex's neighbours in graphs with many vertices whose places agree modulo 16: as they were added and
# deleted, and in copies, relabeled graphs, conversions and graphs built from another one's data.
import copy, random; random.seed(int(6))
def L(g):
    W=[v for v in g if g.degree(v)>1][-3:]
    return [(v,g.neighbors(v)) for v in W] if not g.is_directed() else [(v,g.neighbors_in(v),g.neighbors_out(v)) for v in W]
def mk(F,n):
    g=F(int(n),multiedges=MU,loops=MU)
    for i,(u,v) in enumerate(PQ):
        if u!=v or MU: g.add_edge(u,v,i if LB else None)
    return g
def T(s,f):
    try: r=f()
    except Exception as e: print(s,'|',type(e).__name__); return
    print(s,'|',r)
def E(g): return list(g.edges(labels=False,sort=False))
def do(h):
    def f(g): h(g); return g
    return f
def e0(g,i=0): e=E(g); return e[i%len(e)]
ops={'plain':lambda g:g,'copy':lambda g:g.copy(),'relabel':lambda g:g.relabel(inplace=False),'relabelp':lambda g:g.relabel({v:(v*7)%g.order() for v in g},inplace=False),
 'relabels':lambda g:g.relabel({v:str(v) for v in g},inplace=False),'rin':do(lambda g:g.relabel()),'rinp':do(lambda g:g.relabel({v:(v*7)%g.order() for v in g})),'dir':lambda g:g.to_directed() if not g.is_directed() else g.to_undirected(),'dirdir':lambda g:g.to_directed().to_undirected(),
 'ctor':lambda g:type(g)(g),'other':lambda g:(Graph if g.is_directed() else DiGraph)(g),'ctore':lambda g:type(g)(E(g)),'dict':lambda g:type(g)(g.to_dictionary()),
 'rule':lambda g:type(g)([list(g),lambda a,b:g.has_edge(a,b)]),
 'imm':lambda g:g.copy(immutable=True),'immback':lambda g:g.copy(immutable=True).copy(immutable=False),'immdir':lambda g:(g.copy(immutable=True).to_directed() if not g.is_directed() else g.copy(immutable=True).to_undirected()),
 'immother':lambda g:(Graph if g.is_directed() else DiGraph)(g.copy(immutable=True)),'immctor':lambda g:type(g)(g.copy(immutable=True)),'otherimm':lambda g:(Graph if g.is_directed() else DiGraph)(g,immutable=True),
 'dense':lambda g:g.copy(sparse=False),'denseback':lambda g:g.copy(sparse=False).copy(sparse=True),'densecopy':lambda g:g.copy(sparse=False).copy(),'densedir':lambda g:g.copy(sparse=False).to_directed() if not g.is_directed() else g.copy(sparse=False).to_undirected(),
 'delv':do(lambda g:g.delete_vertex(16)),'delv0':do(lambda g:g.delete_vertex(0)),'delvs':do(lambda g:g.delete_vertices([0,17])),
 'dela':do(lambda g:(g.delete_vertex(16),g.add_vertex(16),g.add_edges([(16,0),(1,16),(16,32)]))),'deep':lambda g:copy.deepcopy(g),'ccopy':lambda g:copy.copy(g),
 'rev':lambda g:g.reverse() if g.is_directed() else g,
 'addes':do(lambda g:g.add_edges([(1,17),(1,0),(0,16),(0,1),(0,48),(0,32)]))}
for i in range(2):
    ops['dele%d'%i]=do(lambda g,i=i:g.delete_edge(e0(g,i*3)))
    ops['deladd%d'%i]=do(lambda g,i=i:[(g.delete_edge(e),g.add_edge(e)) for e in [e0(g,i*3)]])
    ops['readd%d'%i]=do(lambda g,i=i:g.add_edge(e0(g,i*3)))
    ops['lab%d'%i]=do(lambda g,i=i:g.add_edge(*e0(g,i*3),'x'))
    ops['labr%d'%i]=do(lambda g,i=i:g.add_edge(*e0(g,i*3)[::-1],'x'))
    ops['sete%d'%i]=do(lambda g,i=i:g.set_edge_label(*e0(g,i*3),'q'))
    ops['many%d'%i]=do(lambda g,i=i:[g.delete_edge(e0(g,i*3+k)) for k in range(4)])
P=[0,16,32,48,1,17,33,49]
for it in range(6):
    F=Graph if it%2 else DiGraph; MU=it>3; LB=it>1; n=64; PQ=[(P[random.randrange(int(8))],P[random.randrange(int(8))]) for k in range(int(26))]
    for o,f in ops.items():
        if 'dense' in o and MU: continue
        T('%s %s %d'%(o,F.__name__,it),lambda:L(f(mk(F,n))))
        if it>3 and 'dense' not in o: T('E',lambda:list(f(mk(F,n)).edges(labels=False,sort=False))[:12])
print('deletions')
for k in range(40):
    p=[3+16*k for k in random.sample(range(15),int(random.randrange(4,14)))]; g=Graph(256); R=[]
    for v in p: g.add_edge(0,v)
    for v in random.sample(p,int(len(p)-3)): g.delete_edge(0,v); R.append([w//16 for w in g.neighbors(0)])
    print([w//16 for w in p],R)
print('review')
def T(f):
    try: print(f())
    except Exception as e: print(type(e).__name__,e)
g=Graph(20); g.add_edges([(3,16),(3,0)]); T(lambda:g.copy().neighbors(3)); T(lambda:g.relabel(inplace=False).neighbors(3))
g.add_edge(3,16,'x'); T(lambda:g.neighbors(3))
g=Graph(17); g.add_edges([(0,16),(0,1)]); g.delete_vertex(2); T(lambda:g.edges(labels=False,sort=False))
T(lambda:graphs.WheelGraph(20).neighbors(15)); T(lambda:graphs.CompleteGraph(20).to_directed().neighbors_out(3)[:2])
g=Graph(20,sparse=False); g.add_edges([(3,16),(3,1)]); T(lambda:g.neighbors(3)); T(lambda:Graph(g).neighbors(3)); T(lambda:DiGraph(g).neighbors(3)); T(lambda:g.copy(sparse=True).neighbors(3)); T(lambda:g.reverse())
T(lambda:Graph([(0,1),(1,1)],loops=True).neighbors(1,closed=True)); T(lambda:Graph([(0,1),(1,2),(1,1)],loops=True).neighbors(1,closed=True)); T(lambda:Graph([(0,1),(1,2)]).neighbors(1,closed=True)); T(lambda:DiGraph([(0,1),(1,2),(1,1)],loops=True).neighbors(1,closed=True))
G=Graph([(0,1)],immutable=True); T(lambda:G.edges(vertices=[0,0],labels=False)); T(lambda:G.edges(vertices=[0,2],labels=False)); T(lambda:G.edges(vertices=[1,0],labels=False)); T(lambda:DiGraph([(0,1)],immutable=True).edges(vertices=[0,2],labels=False)); T(lambda:DiGraph([(0,1)],immutable=True).edges(vertices=[0,0],labels=False)); T(lambda:Graph([(0,1)]).edges(vertices=[0,0],labels=False)); T(lambda:Graph([(0,1)]).edges(vertices=[0,2],labels=False)); T(lambda:DiGraph([(0,1)]).edges(vertices=[0,0],labels=False))
T(lambda:DiGraph([(0,1)]).edges(vertices=[0,2],labels=False)); T(lambda:list(G.edge_iterator(vertices=[0,2]))); T(lambda:G.edges_incident([0,2])); T(lambda:G.edges_incident([0,0])); T(lambda:G.edges(vertices=['a'],labels=False)); T(lambda:Graph([(0,1)]).edges_incident([0,2]))
g=Graph(40); g.add_edges([(0,3+(7*i)%36) for i in range(36)]); T(lambda:g.neighbors(0))
D=DiGraph(40); D.add_edges([(5,(7*i)%40) for i in range(40) if (7*i)%40!=5]); T(lambda:D.reverse().neighbors_in(5)); T(lambda:D.reverse().neighbors_out(6)); T(lambda:D.copy().reverse().neighbors_in(5))
for v in (3,7,11,35,16,0): D.delete_vertex(v)
T(lambda:D.neighbors_out(5)); D.relabel(); T(lambda:list(D)); T(lambda:[D.neighbors_out(v) for v in D]); D.add_vertex('a'); D.add_edges([(4,'a'),('a',3)]); T(lambda:D.neighbors_out(4)); T(lambda:[D.neighbors_in(v) for v in D])
