import sys
sys.tracebacklimit = 0

def row(label, fn):
    try:
        print(label, repr(fn()))
    except Exception as exc:
        print(label, type(exc).__name__)

F = GF(7)
C = codes.GeneralizedReedSolomonCode(F.list()[1:], 2)
D = C.decoder('GuruswamiSudan', tau=1)
row('1 radius', lambda: D.decoding_radius())
row('1 outside radius', lambda: D.decode_to_code(vector(F, [1, 1, 0, 0, 0, 0])))
row('1 no message', lambda: D.decode_to_message(vector(F, [1, 1, 0, 0, 0, 0])))
C = codes.GeneralizedReedSolomonCode(F.list()[1:6], 2)
D = C.decoder('GuruswamiSudan', tau=1)
row('2 zero codeword', lambda: D.decode_to_code(vector(F, [0]*5)))
row('2 one error', lambda: D.decode_to_code(vector(F, [2, 3, 0, 5, 6])))
row('2 one message', lambda: D.decode_to_message(vector(F, [2, 3, 0, 5, 6])))

E = EllipticCurve([0, 1])
for P in (E(-1,0), E(0,1), E(2,3), E(0)):
    row('3 order and height', lambda: (P.order(), P.height(), P.height().parent() is QQ))
P = EllipticCurve('37a1')(0,0)
row('3 nontorsion height', lambda: (P.order(), P.height() > 0, P.height().parent() is RR))

for K in (GF(4), GF(8), GF(9)):
    row('4 self modulus', lambda: K.over(K).modulus())
row('4 proper base', lambda: GF(4).over(GF(2)).modulus())

for edges in ([(1,0,1),(0,1,2)], [(0,1,2),(1,0,1)], [(0,1,2),(1,0,None)], [(0,1,2)]):
    row('5 label', lambda: DiGraph(edges).to_undirected().edge_label(0,1))

edges = [(10,0,'ten'),(0,10,'zero')]
row('5 sparse labels', lambda: DiGraph(edges).to_undirected().edge_label(0,10))
row('5 frozen labels', lambda: DiGraph(edges, immutable=True).to_undirected().edge_label(0,10))
row('5 nonnumeric labels', lambda: DiGraph([('b','a',1),('a','b',2)]).to_undirected().edge_label('a','b'))
edges = [(4,0,'four'),(0,4,'zero'),(4,3,None),(4,'z',None)]
row('5 mixed frozen labels', lambda: DiGraph(edges, immutable=True).to_undirected().edge_label(0,4))

H = Graph(1, immutable=True).to_directed()
row('6 add to immutable', lambda: H.add_vertex(1))
row('6 unchanged order', lambda: H.order())
row('6 mutable override', lambda: Graph(1, immutable=True).to_directed(immutable=False).add_vertex(1))
row('6 frozen directed copy', lambda: H.to_directed().is_immutable())
row('6 frozen relabel and reverse', lambda: (H.relabel(inplace=False).is_immutable(), H.reverse().is_immutable()))
