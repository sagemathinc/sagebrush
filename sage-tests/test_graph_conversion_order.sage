# Graphs made from other graphs, one, two or three conversions after another: vertices, neighbours and edges in Sage 10.10's order.
import random; random.seed(int(36))
def L(g): return [(v,list(g.neighbors(v)))+((list(g.neighbors_in(v)),list(g.neighbors_out(v))) if g.is_directed() else ()) for v in g if g.degree(v)>2]
def E(g): return list(g.edges(sort=False))
def do(h):
    def f(g): h(g); return g
    return f
def dv(g,k):
    for v in list(g)[k:k+3*k+1:3]: g.delete_vertex(v)
def de(g):
    e=E(g)
    for x in e[1::4]: g.delete_edge(x)
def sh(g):
    v=list(g); w=[(7*i+3)%len(v) if len(v)%7 else i for i in range(len(v))]; g.relabel({v[i]:v[w[i]] for i in range(len(v))})
pre={'plain':lambda g:g,'dv1':do(lambda g:dv(g,1)),'dv0':do(lambda g:g.delete_vertex(list(g)[0])),'dv2':do(lambda g:dv(g,2)),'str':do(lambda g:g.relabel(str)),'perm':do(sh),'de':do(de),'big':do(lambda g:g.relabel({v:3*v+5 for v in g})),'tup':do(lambda g:g.relabel({v:(-v%5,v) for v in g})),
 'estr':lambda g:type(g)([(str(u),str(v),l) for u,v,l in E(g)],multiedges=g.allows_multiple_edges(),loops=True),'ebig':lambda g:type(g)([(40-u,40-v,l) for u,v,l in E(g)],multiedges=g.allows_multiple_edges(),loops=True),'mix':do(lambda g:g.relabel({v:(v if v%3 else str(v)) for v in g})),'mixe':lambda g:type(g)([((u if u%3 else str(u)),(v if v%3 else str(v)),l) for u,v,l in E(g)],multiedges=g.allows_multiple_edges(),loops=True)}
oth=lambda g:(Graph if g.is_directed() else DiGraph)
ops={'id':lambda g:g,'copy':lambda g:g.copy(),'dir':lambda g:g.to_undirected() if g.is_directed() else g.to_directed(),'other':lambda g:oth(g)(g),'ctor':lambda g:type(g)(g),'dirdir':lambda g:g.to_directed().to_undirected(),'oo':lambda g:type(g)(oth(g)(g)),
 'otherm':lambda g:oth(g)(g,multiedges=True),'otherl':lambda g:oth(g)(g,loops=True),'ctorm':lambda g:type(g)(g,multiedges=True),'otherimm':lambda g:oth(g)(g,immutable=True),'immother':lambda g:oth(g)(g.copy(immutable=True)),'immdir':lambda g:(lambda h:h.to_undirected() if g.is_directed() else h.to_directed())(g.copy(immutable=True)),'dirimm':lambda g:g.to_undirected(immutable=True) if g.is_directed() else g.to_directed(immutable=True),
 'dense':lambda g:g.copy(sparse=False),'denseoth':lambda g:oth(g)(g.copy(sparse=False)),'densedir':lambda g:(lambda h:h.to_undirected() if g.is_directed() else h.to_directed())(g.copy(sparse=False)),'dirdel':lambda g:do(lambda h:dv(h,1))(oth(g)(g)),'rev':lambda g:g.reverse() if g.is_directed() else g.to_directed().reverse()}

adv=do(lambda g:(g.add_vertex('new'),g.add_edges([('new',list(g)[0]),(list(g)[1],'new')])))
allops=dict(ops); allops.update({'p'+a:f for a,f in pre.items()}); allops['adv']=adv
allops['immcopy']=lambda g:g.copy(immutable=True); allops['mutcopy']=lambda g:g.copy(immutable=False); allops['relinv']=lambda g:g.relabel({v:w for v,w in zip(list(g),reversed(list(g)))},inplace=False)
names=[a for a in sorted(allops) if not a.startswith('dense') and a!='otherm']
for t in range(150):
    F=random.choice([Graph,DiGraph]); MU=random.random()<0.4; LAB=t%2
    n=random.choice([12,18,20,33]); PQ=[]
    for _ in range(random.choice([12,24])):
        u=random.randrange(n); v=random.randrange(n) if random.random()<0.4 else (u+16*random.randrange(4))%n if random.random()<0.5 else random.choice([0,16,32,48,1,17])%n
        if u!=v or MU: PQ.append((u,v))
    seq=[random.choice(names) for _ in range(3)]
    k='%s %s %s%s%s'%(seq[2],t,'D' if F is DiGraph else 'G','M' if MU else '',':'.join(seq))
    g=F(int(n),multiedges=MU,loops=MU)
    for i,(u,v) in enumerate(PQ): g.add_edge(int(u),int(v),int(i) if LAB else None)
    try:
        for o in seq: g=allops[o](g)
        print(k,'|',list(g)[:8],L(g),E(g)[:16])
    except Exception as e: print(k,'|',type(e).__name__)
print('review')
g=graphs.CompleteGraph(20); g.delete_vertex(0); print(DiGraph(g).neighbors_out(1)[:2])
g=graphs.CompleteGraph(20); g.relabel(str); print(g.to_directed().neighbors_out('2')[:2])
d=DiGraph(31,sparse=False); d.add_edges([(0,14),(0,30)]); print(Graph(d).neighbors(0))
g=Graph(41); g.add_edges([(40,16),(34,16)]); g.delete_vertex(0); print(g.to_directed().reverse().neighbors_out(16))
