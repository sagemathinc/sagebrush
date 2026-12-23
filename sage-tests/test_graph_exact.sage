# Rows whose answer differs from Sage 10.9 on purpose, or that Sage does not finish or cannot show, each with its reason. The
# expected output is this file's own; the values follow from the argument given.
import sys, itertools, random
sys.tracebacklimit = int(0)

def T(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__)

# The largest load of a weighted orientation against every orientation of the graph, by brute force: signed, zero, rational,
# float, huge, -Infinity, and labels that are no numbers (weight 1, as in Sage).
def loads(E, tails, value):
    l = {v: 0 for e in E for v in e}
    for t, w in zip(tails, value): l[t] += w
    return max(l.values())

def optimal(f, value=lambda w: w, close=0, seeds=20):
    for seed in range(seeds):
        r = random.Random(int(seed)); n = r.choice([2, 3, 4, 5])
        E = [e for e in itertools.combinations(range(n), 2) if r.random() < .8]
        if not E: continue
        W = [f(r) for _ in E]
        D = Graph([(u, v, w) for (u, v), w in zip(E, W)]).minimum_outdegree_orientation(use_edge_labels=True)
        got = set(D.edges(labels=False, sort=False))
        if len(got) != len(E): return seed
        V = [value(w) for w in W]
        if loads(E, [u if (u, v) in got else v for u, v in E], V) - min(loads(E, t, V) for t in itertools.product(*E)) > close:
            return seed
    return True
T(1, lambda: optimal(lambda r: r.randrange(1, 10)))
T(2, lambda: optimal(lambda r: r.randrange(-9, 10)))
T(3, lambda: optimal(lambda r: r.randrange(-9, 0)))
T(4, lambda: optimal(lambda r: r.choice([0, 0, 1, -1])))
T(5, lambda: optimal(lambda r: QQ(r.randrange(-9, 10)) / r.randrange(1, 7)))
T(6, lambda: optimal(lambda r: r.choice([0.25, 0.5, -0.75, 1.5])))
T(7, lambda: optimal(lambda r: r.randrange(-10^30, 10^30)))
# (Infinity counts as more than all the others together; 10^6 is that here)
T(8, lambda: optimal(lambda r: r.choice([-oo, 1, 2, -3]), lambda w: -10^6 if w == -oo else w))
x = SR.var('x')
T(9, lambda: optimal(lambda r: r.choice(['a', None, 2, -1]), lambda w: 1 if w is None or w == 'a' else w))
T(10, lambda: optimal(lambda r: r.choice([sqrt(2), -sqrt(3), SR(1), sqrt(5) - 2]), lambda w: RealField(300)(w), 2^-150, 8))
T(11, lambda: optimal(lambda r: r.choice([AA(2).sqrt(), -AA(3).sqrt()]), lambda w: RealField(300)(w), 2^-150, 8))
# Three loads that add up to -3: the largest is at least -1, and is with one edge each.
T(12, lambda: Graph([(0,1,-1),(1,2,-1),(0,2,-1)]).minimum_outdegree_orientation(use_edge_labels=True).out_degree())
# With +Infinity every orientation has the same, infinite load (Sage's solver fails); +Infinity - Infinity is no weight.
T(13, lambda: Graph([(0,1,oo),(1,2,1),(0,2,1)]).minimum_outdegree_orientation(use_edge_labels=True).size())
T(14, lambda: Graph([(0,1,oo),(1,2,-oo),(0,2,1)]).minimum_outdegree_orientation(use_edge_labels=True).size())
T(15, lambda: Graph([(0,1,10^400),(1,2,10^400),(0,2,1)]).minimum_outdegree_orientation(use_edge_labels=True).out_degree())
# by_weight=True refuses a label that is no number (Sage 10.10; use_edge_labels=True weighs it 1).
T(30, lambda: Graph([(0,1,'red')]).minimum_outdegree_orientation(by_weight=True).size())
T(31, lambda: Graph([(0,1,x)]).minimum_outdegree_orientation(by_weight=True).size())
T(32, lambda: Graph([(0,1,I)]).minimum_outdegree_orientation(by_weight=True).size())
# Exact weights have exact sums (Sage adds floats); a residue is its lift, in 0..n-1 (Sage: TypeError).
T(16, lambda: [Graph([(0,1,a),(1,2,b)]).distance(0,2,by_weight=True) for a, b in ((1/2,1/3), (sqrt(2),1), (GF(7)(3),GF(7)(5)), (Mod(3,8),Mod(7,8)))])
T(17, lambda: Graph([(0,1,Mod(3,8)),(1,2,Mod(7,8)),(0,2,9)]).shortest_path(0,2,by_weight=True))
# 2 comes from no edge that can be reached from 0, so its weights cannot matter.
T(18, lambda: DiGraph([(0,1,1),(2,1,-5)]).distance(0,1,by_weight=True))
# The two arrows are two edges once their directions are forgotten; Sage keeps the last one only.
T(19, lambda: Graph(DiGraph([(0,1,'a'),(1,0,'b')]),multiedges=True).edges())
# The dig6 string has a loop at 0 (Sage needs loops=True to read it).
T(20, lambda: [DiGraph(s).edges(labels=False) for s in ('A_', '>>dig6<<A_')])
# Pictures: parallel edges apart (bend, the middle's distance from the straight edge), each with its own colour; one edge, or
# one each way, is straight.
def bends(G, **o):
    return [(e["s"], e["t"], round(e.get("bend", 0), 4)) for e in G.plot(layout='circular', **o)._graph["edges"]]
def colours(G, c):
    return [(e["label"], e["color"]) for e in G.plot(layout='circular', edge_labels=True, edge_colors=c)._graph["edges"]]
M = Graph([(0,1,'a'),(0,1,'b'),(1,2,'c'),(0,0,'d'),(0,0,'e')], multiedges=True, loops=True)
D = DiGraph([(0,1,'a'),(0,1,'b'),(1,0,'c'),(1,2,'d'),(2,1,'e')], multiedges=True)
T(21, lambda: bends(M))
T(22, lambda: bends(D))
T(23, lambda: bends(graphs.CycleGraph(3)))
T(24, lambda: colours(M, {'red': [(0,1,'b')], 'blue': [(1,2)]}))
T(25, lambda: colours(M, {'red': [(1,0)]}))
T(26, lambda: colours(D, {'red': [(0,1)], 'blue': [(1,0)]}))
T(27, lambda: colours(Graph([(0,1,'a')]), {'red': [(0,1,'other')]}))
T(28, lambda: len({b for _, _, b in bends(Graph([(0,1)]*50, multiedges=True))}))
T(29, lambda: max(abs(b) for _, _, b in bends(Graph([(0,1)]*500, multiedges=True))) <= 1/2)
# A copy lists and deletes parallel edges in the order of the graph it is a copy of (Sage reverses them in every copy).
def f(G):
    H=G.copy(); H.delete_edge(0,1); G.delete_edge(0,1)
    return (G.edges(sort=False), H.edges(sort=False))
T(33, lambda: [f(K([(0,1,'a'),(0,1,'b')],multiedges=True)) for K in (Graph,DiGraph)])
# The default root is the least of the vertices 0, 1, 2, ... (Sage takes 15 here: its order depends on the room it has reserved).
T(34, lambda: DiGraph([(15,0),(0,1)]+[(0,k) for k in range(2,15)]).spanning_trees_count())
# A sandpile's grains are whole: a weight 1/2 is refused (Sage: a group of order 1/2).
T(35, lambda: Sandpile(Graph([(0,1,1/2)],weighted=True),0).group_order())
# Every graph has the same storage, so a dense one can have multiple edges (Sage: RuntimeError).
T(36, lambda: Graph([(0,1),(0,1)],multiedges=True,data_structure='dense').size())
# get_pos gives a copy: changing it does not move a vertex (it does in Sage).
def f():
    G=Graph([(0,1)],pos={0:(0,0),1:(1,1)}); G.get_pos()[0]=(9,9)
    return G.get_pos()
T(37, f)
