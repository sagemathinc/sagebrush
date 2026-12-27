# Graphs whose loops are no longer allowed, and weighted_adjacency_matrix(base_ring=R). One line for each row;
# the titles in SKIP differ from Sage 10.10 on purpose or outside the graph files.
from copy import copy, deepcopy
import pickle
P = PolynomialRing(ZZ,'x'); x = SR.var('x')
SKIP = {
    'copies D1 2*H',
    'copies D1 H+H',
    'copies D1 complement()',
    'copies D1 deepcopy',
    'copies D1 disjoint_union',
    'copies D1 itself',
    'copies D1 loads',
    'copies D1 pickle',
    'copies D1 subgraph()',
    'copies D1 subgraph([0,1])',
    'copies D1 to_simple()',
    'copies D1 transitive_closure()',
    'copies D1 union',
    'copies D2 2*H',
    'copies D2 H+H',
    'copies D2 complement()',
    'copies D2 deepcopy',
    'copies D2 disjoint_union',
    'copies D2 itself',
    'copies D2 loads',
    'copies D2 pickle',
    'copies D2 subgraph()',
    'copies D2 subgraph([0,1])',
    'copies D2 to_simple()',
    'copies D2 transitive_closure()',
    'copies D2 union',
    'copies D3 2*H',
    'copies D3 H+H',
    'copies D3 complement()',
    'copies D3 deepcopy',
    'copies D3 disjoint_union',
    'copies D3 itself',
    'copies D3 loads',
    'copies D3 pickle',
    'copies D3 subgraph()',
    'copies D3 subgraph([0,1])',
    'copies D3 to_simple()',
    'copies D3 transitive_closure()',
    'copies D3 union',
    'copies G1 deepcopy',
    'copies G1 itself',
    'copies G1 loads',
    'copies G1 pickle',
    'copies G1 to_simple()',
    'copies G1 transitive_closure()',
    'copies G1 union',
    'copies G2 deepcopy',
    'copies G2 itself',
    'copies G2 loads',
    'copies G2 pickle',
    'copies G2 to_simple()',
    'copies G2 transitive_closure()',
    'copies G2 union',
    "entries CC 'inf'",
    "entries CC 'nan'",
    'entries CC (1,2)',
    'entries CC AA2',
    'entries CC Fraction',
    'entries CC P(2)',
    'entries CC [1,2]',
    'entries CC [1]',
    'entries CC []',
    'entries CC sqrt2',
    "entries CDF ''",
    "entries CDF '1/2'",
    "entries CDF 'inf'",
    "entries CDF 'nan'",
    "entries CDF 'pi'",
    "entries CDF 'x'",
    "entries CDF 'x+1'",
    'entries CDF (1,2)',
    'entries CDF AA2',
    'entries CDF Fraction',
    'entries CDF P(2)',
    'entries CDF RDFnan',
    'entries CDF sqrt2',
    "entries R100 '1/2'",
    'entries R100 Fraction',
    'entries R100 P(2)',
    "entries R100 b'3'",
    'entries R100 complex1',
    'entries RDF AA2',
    'entries RDF Fraction',
    'entries RDF P(2)',
    'entries RDF complex1',
    'entries RDF sqrt2',
    'entries RR AA2',
    'entries RR Fraction',
    'entries RR P(2)',
    "entries RR b'3'",
    'entries RR complex1',
    'entries Z6 Fraction',
    'entries Z6 floatinf',
    'more lap QQ str',
    'more ring Sym',
    'ring AA Fraction',
    'ring AA P(2)',
    'ring AA x',
    "ring CC 'inf'",
    "ring CC 'nan'",
    'ring CC (1,2)',
    'ring CC AA2',
    'ring CC Fraction',
    'ring CC P(2)',
    'ring CC [1,2]',
    'ring CC [1]',
    'ring CC []',
    'ring CC sqrt2',
    "ring CDF ''",
    "ring CDF '1/2'",
    "ring CDF 'inf'",
    "ring CDF 'nan'",
    "ring CDF 'pi'",
    "ring CDF 'x'",
    "ring CDF 'x+1'",
    'ring CDF (1,2)',
    'ring CDF AA2',
    'ring CDF Fraction',
    'ring CDF P(2)',
    'ring CDF RDFnan',
    'ring CDF floatinf',
    'ring CDF oo',
    'ring CDF sqrt2',
    "ring FF '1/2'",
    'ring FF AA2',
    'ring FF Fraction',
    'ring FF RDFnan',
    'ring GF2 Fraction',
    'ring GF2 floatinf',
    "ring GF4 '1/2'",
    "ring GF4 '2.5'",
    "ring GF4 'inf'",
    "ring GF4 'nan'",
    "ring GF4 'pi'",
    "ring GF4 'x'",
    "ring GF4 'x+1'",
    'ring GF4 (1,2)',
    'ring GF4 Fraction',
    'ring GF4 float.5',
    'ring GF4 float2',
    'ring GF4 floatinf',
    'ring GF5 Fraction',
    'ring GF5 floatinf',
    'ring GF5x Fraction',
    'ring GF5x floatinf',
    "ring K ''",
    "ring K 'inf'",
    "ring K 'nan'",
    "ring K 'x'",
    "ring K 'x+1'",
    'ring K Decimal',
    'ring K Fraction',
    'ring K I',
    'ring K RDFnan',
    "ring K b'3'",
    'ring K floatinf',
    'ring K x',
    'ring QQ Decimal',
    'ring QQ Fraction',
    'ring QQ [1]',
    'ring QQbar Fraction',
    'ring QQbar P(2)',
    'ring QQbar x',
    'ring QQx Decimal',
    'ring QQx Fraction',
    'ring Qp (1,2)',
    'ring Qp Decimal',
    'ring Qp Fraction',
    'ring Qp GF5(0)',
    'ring Qp P(2)',
    'ring Qp [1,2]',
    'ring Qp [1]',
    'ring Qp []',
    "ring Qp b'3'",
    "ring R100 '1/2'",
    'ring R100 Fraction',
    'ring R100 P(2)',
    "ring R100 b'3'",
    'ring R100 complex1',
    "ring RDF 'inf'",
    "ring RDF 'nan'",
    'ring RDF AA2',
    'ring RDF Fraction',
    'ring RDF P(2)',
    'ring RDF RDFnan',
    'ring RDF complex1',
    'ring RDF floatinf',
    'ring RDF oo',
    'ring RDF sqrt2',
    "ring RIF ' 3 '",
    "ring RIF '0'",
    "ring RIF '2.5'",
    "ring RIF '3'",
    "ring RIF 'inf'",
    "ring RIF 'nan'",
    'ring RIF (1,2)',
    'ring RIF 1/2',
    'ring RIF 2.0',
    'ring RIF 2.5',
    'ring RIF 2/1',
    'ring RIF 3',
    'ring RIF AA2',
    'ring RIF CC(2)',
    'ring RIF Decimal',
    'ring RIF GF5(0)',
    'ring RIF GF7(3)',
    'ring RIF I',
    'ring RIF P(2)',
    'ring RIF QQbar3',
    'ring RIF RDFnan',
    'ring RIF SR(2)',
    'ring RIF True',
    'ring RIF Z6(4)',
    'ring RIF [1,2]',
    "ring RIF b'3'",
    'ring RIF complex1',
    'ring RIF float.5',
    'ring RIF float2',
    'ring RIF floatinf',
    'ring RIF int5',
    'ring RIF oo',
    'ring RIF pi',
    'ring RIF sqrt2',
    'ring RIF x-x',
    'ring RR AA2',
    'ring RR Fraction',
    'ring RR P(2)',
    "ring RR b'3'",
    'ring RR complex1',
    'ring SR AA2',
    'ring SR Fraction',
    'ring SR complex1',
    'ring SR complexi',
    'ring SR float.5',
    'ring SR float2',
    'ring SR floatinf',
    'ring SR matrix1',
    'ring SR matrix2',
    'ring SR oo',
    "ring Z6 ' 3 '",
    "ring Z6 '0'",
    "ring Z6 '3'",
    'ring Z6 2.0',
    'ring Z6 2/1',
    'ring Z6 3',
    'ring Z6 Fraction',
    'ring Z6 GF5(0)',
    'ring Z6 GF7(3)',
    'ring Z6 P(2)',
    'ring Z6 QQbar3',
    'ring Z6 SR(2)',
    'ring Z6 True',
    'ring Z6 Z6(4)',
    "ring Z6 b'3'",
    'ring Z6 float2',
    'ring Z6 floatinf',
    'ring Z6 int5',
    'ring Z6 x-x',
    "ring ZZxy b'3'",
    'round RDF sqrt2',
    'round SR float2.0',
    'ways D deepcopy',
    'ways G deepcopy',
    'ways ID deepcopy',
    'ways IG deepcopy',
    'ways sub inplace',
    'ways sub inplace [0,1]',
    'ways sub inplace [1,2]',
    'ways sub inplace edges',
}
def say(title, f):
    title = 'copies ' + title
    if title in SKIP: return
    try:
        a = repr(f()).replace('\n', '/')
    except Exception as e:
        a = type(e).__name__
    print(title, '->', a)
def look(H):
    vs = H.vertices(sort=True)
    r = [H.size(), H.allows_loops(), H.has_loops(), H.is_directed(), H.degree(vs)]
    if H.is_directed():
        r += [H.in_degree(vs), H.out_degree(vs), [sorted(H.neighbors_in(v)) for v in vs], [sorted(H.neighbors_out(v)) for v in vs]]
    r += [[sorted(H.neighbors(v)) for v in vs], [sorted(H.edges_incident(v, sort=True), key=str) for v in vs], H.edges(sort=True), H.adjacency_matrix().list(), sorted(e for e in H.edges() if e[0] == e[1])]
    return r
def D1(): return DiGraph([(0,0),(0,1),(1,1)],loops=True)
def D2(): return DiGraph([(0,0,'a'),(0,0,'b'),(0,1,'c'),(1,0,'d'),(1,2,'e'),(1,2,'f'),(2,2,'g')],loops=True,multiedges=True)
def D3(): return DiGraph([(2,2),(2,0),(1,2),(0,0)],loops=True)
def G1(): return Graph([(0,0),(0,1),(1,1)],loops=True)
def G2(): return Graph([(0,0,'a'),(0,0,'b'),(0,1,'c'),(1,2,'e'),(1,2,'f'),(2,2,'g')],loops=True,multiedges=True)
def swap(H):
    return {v: 2 - v for v in H}
ways = [
 ('copy()', lambda H: H.copy()), ('copy(H)', copy), ('deepcopy', deepcopy),
 ('pickle', lambda H: pickle.loads(pickle.dumps(H))), ('loads', lambda H: loads(dumps(H))),
 ('copy(immutable=True)', lambda H: H.copy(immutable=True)),
 ('copy(immutable=True).copy(immutable=False)', lambda H: H.copy(immutable=True).copy(immutable=False)),
 ('copy(weighted=True)', lambda H: H.copy(weighted=True)),
 ('copy(static)', lambda H: H.copy(data_structure='static_sparse')),
 ('copy(dense)', lambda H: H.copy(data_structure='sparse')),
 ('Graph(H)', lambda H: Graph(H)), ('DiGraph(H)', lambda H: DiGraph(H)),
 ('Graph(H,immutable=True)', lambda H: Graph(H, immutable=True)), ('DiGraph(H,immutable=True)', lambda H: DiGraph(H, immutable=True)),
 ('Graph(H,loops=False)', lambda H: Graph(H, loops=False)), ('DiGraph(H,loops=False)', lambda H: DiGraph(H, loops=False)),
 ('Graph(H,loops=True)', lambda H: Graph(H, loops=True)), ('DiGraph(H,loops=True)', lambda H: DiGraph(H, loops=True)),
 ('Graph(H,multiedges=True)', lambda H: Graph(H, multiedges=True)), ('DiGraph(H,multiedges=True)', lambda H: DiGraph(H, multiedges=True)),
 ('to_directed()', lambda H: H.to_directed()), ('to_undirected()', lambda H: H.to_undirected()),
 ('to_directed(immutable=True)', lambda H: H.to_directed(immutable=True)), ('to_undirected(immutable=True)', lambda H: H.to_undirected(immutable=True)),
 ('subgraph()', lambda H: H.subgraph()), ('subgraph([0,1])', lambda H: H.subgraph([0,1])),
 ('relabel(inplace=False)', lambda H: H.relabel(swap(H), inplace=False)),
 ('relabel(inplace=False,immutable=True)', lambda H: H.relabel(swap(H), inplace=False, immutable=True)),
 ('reverse()', lambda H: H.reverse()), ('to_simple()', lambda H: H.to_simple()),
 ('complement()', lambda H: H.complement()),
 ('transitive_closure()', lambda H: H.transitive_closure()),
 ('union', lambda H: H.union(type(H)(1))), ('disjoint_union', lambda H: H.disjoint_union(type(H)(1), labels='integers')),
 ('H+H', lambda H: H + H), ('2*H', lambda H: 2 * H),
 ('type(H)(H.edges())', lambda H: type(H)(H.edges(sort=True))),
 ('Graph(format)', lambda H: type(H)(H, format=type(H).__name__)),
 ('copy, then add', lambda H: (lambda K: (K.allow_loops(True), K.add_edge(0,0), K)[-1])(H.copy())),
 ('copy, then delete vertex', lambda H: (lambda K: (K.delete_vertex(0), K)[-1])(H.copy())),
 ('copy, then relabel', lambda H: (lambda K: (K.relabel(swap(K)), K)[-1])(H.copy())),
 ('copy, then reverse', lambda H: (lambda K: K.reverse() if K.is_directed() else K)(H.copy())),
 ('itself', lambda H: H),
]
for name, make in [('D1',D1),('D2',D2),('D3',D3),('G1',G1),('G2',G2)]:
    for way, f in ways:
        def run():
            H = make(); H.allow_loops(False, check=False)
            return look(f(H))
        say(name + ' ' + way, run)

def say(title, f):
    title = 'ring ' + title
    if title in SKIP: return
    try:
        a = repr(f()).replace('\n', '/')
    except Exception as e:
        a = type(e).__name__
    print(title, '->', a)
P = PolynomialRing(ZZ,'x'); x = SR.var('x')
rings = [('ZZ',ZZ),('QQ',QQ),('RR',RR),('RDF',RDF),('GF5',GF(5)),('SR',SR),('ZZx',P),('CC',CC),('CDF',CDF),('Z6',Zmod(6)),('GF4',GF(4,'a')),('R100',RealField(100)),('QQbar',QQbar),('AA',AA),('QQx',PolynomialRing(QQ,'x')),('ZZxy',PolynomialRing(ZZ,'x,y')),('GF5x',PolynomialRing(GF(5),'x')),('RIF',RIF),('K',QuadraticField(2,'s')),('Qp',Qp(5,5)),('FF',FractionField(P)),('GF2',GF(2))]
labels = [('sqrt2',lambda:sqrt(2)),("'3'",lambda:'3'),("'x'",lambda:'x'),("'1/2'",lambda:'1/2'),("'2.5'",lambda:'2.5'),("''",lambda:''),("' 3 '",lambda:' 3 '),("'0'",lambda:'0'),("'x+1'",lambda:'x+1'),("'pi'",lambda:'pi'),("'nan'",lambda:'nan'),("'inf'",lambda:'inf'),("b'3'",lambda:b'3'),
 ('1/2',lambda:1/2),('2/1',lambda:QQ(2)),('2.0',lambda:2.0),('2.5',lambda:2.5),('3',lambda:3),('int5',lambda:int(5)),('GF7(3)',lambda:GF(7)(3)),('GF5(0)',lambda:GF(5)(0)),('Z6(4)',lambda:Zmod(6)(4)),('pi',lambda:pi),('float2',lambda:float(2)),('float.5',lambda:float(0.5)),('True',lambda:True),('complex1',lambda:complex(1,0)),('complexi',lambda:complex(1,2)),('I',lambda:I),('CC(2)',lambda:CC(2)),('RDFnan',lambda:RDF('nan')),('floatinf',lambda:float('inf')),('oo',lambda:oo),('P(x)',lambda:P.gen()),('P(2)',lambda:P(2)),('SR(2)',lambda:SR(2)),('x',lambda:x),('x-x',lambda:x-x),
 ('[]',lambda:[]),('[1]',lambda:[1]),('[1,2]',lambda:[1,2]),('(1,2)',lambda:(1,2)),('{}',lambda:{}),('{1:2}',lambda:{1:2}),('vector',lambda:vector([1,2])),('matrix1',lambda:matrix([[2]])),('matrix2',lambda:matrix([[1,2],[3,4]])),('set',lambda:{1}),('object',lambda:object()),('Graph',lambda:Graph(1)),('AA2',lambda:AA(2).sqrt()),('QQbar3',lambda:QQbar(3)),('Fraction',lambda:__import__('fractions').Fraction(1,2)),('Decimal',lambda:__import__('decimal').Decimal('2.5'))]
for rn, R in rings:
    for ln, w in labels:
        def run():
            M = Graph([(0,1,w())]).weighted_adjacency_matrix(base_ring=R)
            return (M.base_ring() is R, M.list(), [parent(e) is R for e in M.list()], (M*M).list(), M.det())
        say(rn + ' ' + ln, run)

def say(title, f):
    title = 'entries ' + title
    if title in SKIP: return
    try:
        a = repr(f()).replace('\n', '/')
    except Exception as e:
        a = type(e).__name__
    print(title, '->', a)
P = PolynomialRing(ZZ,'x'); x = SR.var('x')
rings = [('ZZ',ZZ),('QQ',QQ),('RR',RR),('RDF',RDF),('GF5',GF(5)),('SR',SR),('ZZx',P),('CC',CC),('CDF',CDF),('Z6',Zmod(6)),('GF4',GF(4,'a')),('R100',RealField(100)),('QQbar',QQbar),('AA',AA),('QQx',PolynomialRing(QQ,'x')),('ZZxy',PolynomialRing(ZZ,'x,y')),('GF5x',PolynomialRing(GF(5),'x')),('RIF',RIF),('K',QuadraticField(2,'s')),('Qp',Qp(5,5)),('FF',FractionField(P)),('GF2',GF(2))]
labels = [('sqrt2',lambda:sqrt(2)),("'3'",lambda:'3'),("'x'",lambda:'x'),("'1/2'",lambda:'1/2'),("'2.5'",lambda:'2.5'),("''",lambda:''),("' 3 '",lambda:' 3 '),("'0'",lambda:'0'),("'x+1'",lambda:'x+1'),("'pi'",lambda:'pi'),("'nan'",lambda:'nan'),("'inf'",lambda:'inf'),("b'3'",lambda:b'3'),
 ('1/2',lambda:1/2),('2/1',lambda:QQ(2)),('2.0',lambda:2.0),('2.5',lambda:2.5),('3',lambda:3),('int5',lambda:int(5)),('GF7(3)',lambda:GF(7)(3)),('GF5(0)',lambda:GF(5)(0)),('Z6(4)',lambda:Zmod(6)(4)),('pi',lambda:pi),('float2',lambda:float(2)),('float.5',lambda:float(0.5)),('True',lambda:True),('complex1',lambda:complex(1,0)),('complexi',lambda:complex(1,2)),('I',lambda:I),('CC(2)',lambda:CC(2)),('RDFnan',lambda:RDF('nan')),('floatinf',lambda:float('inf')),('oo',lambda:oo),('P(x)',lambda:P.gen()),('P(2)',lambda:P(2)),('SR(2)',lambda:SR(2)),('x',lambda:x),('x-x',lambda:x-x),
 ('[]',lambda:[]),('[1]',lambda:[1]),('[1,2]',lambda:[1,2]),('(1,2)',lambda:(1,2)),('{}',lambda:{}),('{1:2}',lambda:{1:2}),('vector',lambda:vector([1,2])),('matrix1',lambda:matrix([[2]])),('matrix2',lambda:matrix([[1,2],[3,4]])),('set',lambda:{1}),('object',lambda:object()),('Graph',lambda:Graph(1)),('AA2',lambda:AA(2).sqrt()),('QQbar3',lambda:QQbar(3)),('Fraction',lambda:__import__('fractions').Fraction(1,2)),('Decimal',lambda:__import__('decimal').Decimal('2.5'))]
for rn, R in [r for r in rings if r[0] in ('Z6','RDF','CC','CDF','R100','RR')]:
    for ln, w in labels:
        def run():
            M = Graph([(0,1,w())]).weighted_adjacency_matrix(base_ring=R)
            return (M.base_ring() is R, M.list(), [parent(e) is R for e in M.list()])
        say(rn + ' ' + ln, run)

def say(title, f):
    title = 'more ' + title
    if title in SKIP: return
    try:
        a = repr(f()).replace('\n', '/')
    except Exception as e:
        a = type(e).__name__
    print(title, '->', a)
def show(M): return (M.base_ring(), M.nrows(), M.list(), (M*M).list(), (M+M).list(), M.det(), M.is_immutable())
P = PolynomialRing(ZZ,'x')
W = lambda G, **k: show(G.weighted_adjacency_matrix(**k))
A = Graph([(0,1),(1,2,3)])
D = DiGraph([(0,1,'2'),(1,0,'3'),(1,2,1/2),(2,2,'5')],loops=True)
tests = [
 ('dw sqrt2 QQ', lambda: W(A, default_weight=sqrt(2), base_ring=QQ)),
 ('dw sqrt2 SR', lambda: W(A, default_weight=sqrt(2), base_ring=SR)),
 ('dw str QQ', lambda: W(A, default_weight='4', base_ring=QQ)),
 ('dw str None', lambda: W(A, default_weight='4')),
 ('dw str GF5', lambda: W(A, default_weight='4', base_ring=GF(5))),
 ('dw 0', lambda: W(A, default_weight=0, base_ring=QQ)),
 ('dw 1/2 ZZ', lambda: W(A, default_weight=1/2, base_ring=ZZ)),
 ('dw unused bad', lambda: W(Graph([(0,1,2)]), default_weight='zz', base_ring=ZZ)),
 ('dw unused bad None', lambda: W(Graph([(0,1,2)]), default_weight='zz')),
 ('dw 5 GF5', lambda: W(A, default_weight=5, base_ring=GF(5))),
 ('dw 1/5 GF5', lambda: W(A, default_weight=1/5, base_ring=GF(5))),
 ('no edges', lambda: W(Graph(2), base_ring=GF(5))),
 ('no edges RDF', lambda: W(Graph(2), base_ring=RDF)),
 ('empty', lambda: W(Graph(0), base_ring=RR)),
 ('empty dw', lambda: W(Graph(0), base_ring=SR, default_weight='q')),
 ('D GF5', lambda: W(D, base_ring=GF(5))),
 ('D QQ', lambda: W(D, base_ring=QQ)),
 ('D QQ vertices', lambda: W(D, base_ring=QQ, vertices=[2,0,1])),
 ('D ZZ', lambda: W(D, base_ring=ZZ)),
 ('D ZZx', lambda: W(D, base_ring=P)),
 ('D RDF', lambda: W(D, base_ring=RDF)),
 ('D SR', lambda: W(D, base_ring=SR)),
 ('loop graph', lambda: W(Graph([(0,0,'2'),(0,1,'3'),(1,1,'7')],loops=True), base_ring=GF(7))),
 ('immutable', lambda: W(Graph([(0,1,'2')]), base_ring=ZZ, immutable=True)),
 ('sparse False', lambda: W(Graph([(0,1,'2')]), base_ring=ZZ, sparse=False)),
 ('sparse False sqrt2', lambda: W(Graph([(0,1,sqrt(2))]), base_ring=QQ, sparse=False)),
 ('multi', lambda: W(Graph([(0,1,'2'),(0,1,'3')],multiedges=True), base_ring=ZZ)),
 ('multi one', lambda: W(Graph([(0,1,'2')],multiedges=True), base_ring=ZZ)),
 ('None and bad', lambda: W(Graph([(0,1,'zz'),(1,2)]), base_ring=ZZ)),
 ('None and bad 2', lambda: W(Graph([(0,1),(1,2,'zz')]), base_ring=ZZ)),
 ('ring 5', lambda: W(Graph([(0,1,2)]), base_ring=5)),
 ('ring int', lambda: W(Graph([(0,1,2)]), base_ring=int)),
 ('ring float', lambda: W(Graph([(0,1,2)]), base_ring=float)),
 ('ring str', lambda: W(Graph([(0,1,2)]), base_ring='ZZ')),
 ('ring RR^2', lambda: W(Graph([(0,1,2)]), base_ring=QQ^2)),
 ('ring Sym', lambda: W(Graph([(0,1,2)]), base_ring=MatrixSpace(ZZ,2))),
 ('adj GF2', lambda: show(Graph([(0,1),(0,1),(1,2)],multiedges=True).adjacency_matrix(base_ring=GF(2)))),
 ('adj ZZx', lambda: show(Graph([(0,1),(1,2)]).adjacency_matrix(base_ring=P))),
 ('adj SR', lambda: show(Graph([(0,1),(1,2)]).adjacency_matrix(base_ring=SR))),
 ('lap GF5', lambda: show(Graph([(0,1,2),(1,2,3)]).laplacian_matrix(weighted=True, base_ring=GF(5)))),
 ('lap QQ str', lambda: show(Graph([(0,1,'2'),(1,2,'3')]).laplacian_matrix(weighted=True, base_ring=QQ))),
 ('lap QQ sqrt2', lambda: show(Graph([(0,1,sqrt(2)),(1,2,3)]).laplacian_matrix(weighted=True, base_ring=QQ))),
 ('lap None', lambda: show(Graph([(0,1,2),(1,2,1/2)]).laplacian_matrix(weighted=True))),
]
for n, f in tests: say(n, f)

def say(title, f):
    title = 'ways ' + title
    if title in SKIP: return
    try:
        a = repr(f()).replace('\n', '/')
    except Exception as e:
        a = type(e).__name__
    print(title, '->', a)
def look(H):
    vs = H.vertices(sort=True)
    r = [H.size(), H.allows_loops(), H.is_immutable(), H.degree(vs), H.edges(sort=True), [sorted(H.neighbors(v)) for v in vs]]
    if H.is_directed(): r += [H.in_degree(vs), H.out_degree(vs), [sorted(H.neighbors_in(v)) for v in vs]]
    return r
E = [(0,0),(0,1),(1,1),(1,2)]
def G(): 
    H = Graph(E, loops=True); H.allow_loops(False, check=False); return H
def D(): 
    H = DiGraph(E, loops=True); H.allow_loops(False, check=False); return H
def IG():
    H = Graph(E, loops=True, immutable=True); H.allow_loops(False, check=False); return H
def ID():
    H = DiGraph(E, loops=True, immutable=True); H.allow_loops(False, check=False); return H
for n, m in [('G',G),('D',D),('IG',IG),('ID',ID)]:
    for w, f in [('allow', lambda H: H.allows_loops()), ('copy', lambda H: H.copy()), ('copy(H)', copy), ('copy False', lambda H: H.copy(immutable=False)), ('copy True', lambda H: H.copy(immutable=True)),
                 ('is', lambda H: H.copy() is H), ('type(H)', lambda H: type(H)(H)), ('deepcopy', deepcopy), ('relabel', lambda H: H.relabel(inplace=False)), ('to_directed', lambda H: H.to_directed()), ('to_undirected', lambda H: H.to_undirected()),
                 ('copy ==', lambda H: H == H.copy(immutable=False)),
                 ('copy.reverse', lambda H: H.copy(immutable=False).reverse())]:
        say(n + ' ' + w, lambda: (lambda r: r if isinstance(r, bool) else look(r))(f(m())))
def sub(**k): return lambda: look(G().subgraph(**k))
say('sub all', sub()); say('sub [0]', sub(vertices=[0])); say('sub 0', sub(vertices=0)); say('sub [0,1]', sub(vertices=[0,1]))
say('sub edges loop', sub(edges=[(0,0)])); say('sub edges loop3', sub(edges=[(0,0,None),(0,1)])); say('sub edges', sub(edges=[(0,1)]))
say('sub edges v', sub(vertices=[0,1],edges=[(0,0),(1,2),(0,1)]))
say('sub edge_property', sub(edge_property=lambda e: True)); say('sub edge_property 01', sub(edge_property=lambda e: e[0] == 0))
say('sub vertex_property', sub(vertex_property=lambda v: v < 2))
def inplace(**k):
    H = G(); H.subgraph(inplace=True, **k); return look(H)
say('sub inplace', lambda: inplace()); say('sub inplace [0,1]', lambda: inplace(vertices=[0,1])); say('sub inplace [1,2]', lambda: inplace(vertices=[1,2]))
say('sub inplace edges', lambda: inplace(edges=[(0,1),(0,0)])); say('sub inplace edges2', lambda: inplace(edges=[(0,1)]))
say('sub immutable', lambda: look(IG().subgraph([0,1])))
say('components', lambda: [look(H) for H in G().connected_components_subgraphs()])
say('subgraph allowed', lambda: look(Graph(E, loops=True).subgraph([0,1])))
say('ham', lambda: look(Graph([(0,1),(1,2),(2,0)]).hamiltonian_cycle()))
def H3():
    H = Graph([(0,0),(0,1),(1,2),(2,0),(2,2)], loops=True); H.allow_loops(False, check=False); return H
say('H3 ham', lambda: look(H3().hamiltonian_cycle()))
say('H3 search', lambda: sorted(H3().subgraph_search(graphs.PathGraph(2)).edges(labels=False))[0][0] != None)
say('+', lambda: look(G() + G())); say('complement', lambda: look(G().complement()))
say('loops restored', lambda: (lambda K: (K.allow_loops(True), look(K))[1])(D().copy()))
say('loop of the original', lambda: (lambda K: (K.copy(), K.allow_loops(True), look(K))[-1])(D()))
def m(H, loops=False):
    H.allow_multiple_edges(False, check=False); return H
M = lambda C: C([(0,0,1),(0,0,2),(0,1,3),(0,1,4)], loops=True, multiedges=True)
for C in (Graph, DiGraph):
    def both():
        H = M(C); H.allow_loops(False, check=False); return look(H.copy())
    say('multi loops ' + C.__name__, both)

def look(H):
    vs = H.vertices(sort=True)
    r = [H.size(), vs, H.degree(vs)]
    if H.is_directed(): r += [H.in_degree(vs), H.out_degree(vs), [sorted(H.neighbors_in(v)) for v in vs], [sorted(H.neighbors_out(v)) for v in vs]]
    else: r += [[sorted(H.neighbors(v)) for v in vs]]
    return r + [sorted(H.edges(), key=str), H.allows_loops(), H.has_edge(vs[0], vs[0]) if vs else None]
def row(title, f):
    title = 'after ' + title
    if title in SKIP: return
    try: a = repr(f())
    except Exception as e: a = type(e).__name__
    print(title, '->', a)
def D(): 
    H = DiGraph([(0,0),(0,1)],loops=True); H.allow_loops(False,check=False); return H
def M():
    H = DiGraph([(0,0,1),(1,0,None),(0,1,1),(0,1,1),(1,1,2)],loops=True,multiedges=True); H.allow_loops(False,check=False); return H
def G():
    H = Graph([(0,0),(0,1),(1,1),(1,2)],loops=True); H.allow_loops(False,check=False); return H
copies = [('copy()', lambda H: H.copy()), ('copy(H)', copy), ('type(H)(H)', lambda H: type(H)(H)), ('immutable', lambda H: H.copy(immutable=True)), ('immutable and back', lambda H: H.copy(immutable=True).copy(immutable=False)), ('relabel', lambda H: H.relabel({0:5,1:6},inplace=False)), ('to_directed', lambda H: H.to_directed()), ('loops=True', lambda H: type(H)(H, loops=True))]
def then(op):
    def f(H):
        r = op(H); return H if r is None else r
    return f
def both(*ops):
    def f(H):
        for op in ops: H = then(op)(H)
        return H
    return f
a, b = 0, 1
after = [('nothing', lambda H: H), ('delete_edge', lambda H: H.delete_edge(0,1)), ('delete the loop', lambda H: H.delete_edge(0,0)), ('delete_vertex 0', lambda H: H.delete_vertex(0)), ('delete_vertex 1', lambda H: H.delete_vertex(1)),
 ('add_edge', lambda H: H.add_edge(1,0)), ('add_edge new', lambda H: H.add_edge(1,7,'n')), ('add loop', lambda H: H.add_edge(0,0)), ('allow_loops(False)', lambda H: H.allow_loops(False)), ('allow_loops(True)', lambda H: H.allow_loops(True)),
 ('allow, add loop', both(lambda H: H.allow_loops(True), lambda H: H.add_edge(0,0,'q'))), ('allow, add, refuse', both(lambda H: H.allow_loops(True), lambda H: H.add_edge(0,0,'q'), lambda H: H.allow_loops(False))),
 ('allow, add, delete', both(lambda H: H.allow_loops(True), lambda H: H.add_edge(0,0,'q'), lambda H: H.delete_edge(0,0,'q'))),
 ('relabel', lambda H: H.relabel({0:1,1:0})), ('relabel new', lambda H: H.relabel({0:8}, inplace=False)), ('reverse', lambda H: H.reverse()), ('reverse twice', lambda H: H.reverse().reverse()), ('copy', lambda H: H.copy()), ('copy immutable', lambda H: H.copy(immutable=True)), ('to_undirected', lambda H: H.to_undirected()), ('to_directed', lambda H: H.to_directed()),
 ('hide again', both(lambda H: H.allow_loops(True), lambda H: H.add_edge(1,1), lambda H: H.allow_loops(False, check=False), lambda H: H.copy()))]
for n, m in [('D',D),('M',M),('G',G)]:
    for c, f in copies:
        for t, op in after:
            if n == 'G' and 'reverse' in t: continue
            row(n + ' ' + c + '; ' + t, lambda: look(then(op)(f(m()))))

P = PolynomialRing(ZZ,'x')
def say(title, f):
    title = '' + title
    if title in SKIP: return
    try:
        a = repr(f()).replace('\n', '/')
    except Exception as e:
        a = type(e).__name__
    print(title, '->', a)
for rn, R in [('ZZ',ZZ),('QQ',QQ),('RR',RR),('RDF',RDF),('GF5',GF(5)),('SR',SR),('ZZx',P),('None',None)]:
    for ln, w in [('sqrt2',sqrt(2)),("'3'",'3'),("'x'",'x'),('1/2',1/2),('2/1',QQ(2)),('2.0',2.0),('2.5',2.5),('None',None),('3',3),('int5',int(5)),('GF7(3)',GF(7)(3)),('pi',pi),('float2.0',float(2))]:
        def run():
            M = Graph([(0,1,w)]).weighted_adjacency_matrix(base_ring=R)
            return (M.base_ring(), M.list())
        say('round ' + rn + ' ' + ln, run)

state = [int(12345)]
def rnd(n):
    state[0] = (state[0] * int(1103515245) + int(12345)) % int(2147483648)
    return int((state[0] >> int(8)) % int(n))
def look(H):
    vs = H.vertices(sort=True)
    r = [H.size(), vs, H.degree(vs)]
    if H.is_directed(): r += [H.in_degree(vs), H.out_degree(vs), [sorted(H.neighbors_in(v)) for v in vs], [sorted(H.neighbors_out(v)) for v in vs]]
    else: r += [[sorted(H.neighbors(v)) for v in vs]]
    return r + [sorted(H.edges(), key=str), H.allows_loops()]
def hide(H):
    H.allow_loops(True); 
    for i in range(rnd(3)): H.add_edge(rnd(4), rnd(4), i)
    v = rnd(4); H.add_edge(v, v, 'h'); H.allow_loops(False, check=False)
    k = rnd(6)
    if k == 0: return H.copy()
    if k == 1: return copy(H)
    if k == 2: return type(H)(H)
    if k == 3: return H.copy(immutable=True).copy(immutable=False)
    if k == 4: return H.relabel({w: (3 - w if w < 4 else w) for w in H}, inplace=False)
    return H.to_directed() if H.is_directed() else H.to_undirected()
def step(H):
    k, u, v = rnd(12), rnd(4), rnd(4)
    if k == 0: H.delete_edge(u, v); return 'delete_edge', H
    if k == 1: H.delete_vertex(u); return 'delete_vertex', H
    if k == 2: H.add_edge(u, v, rnd(3)); return 'add_edge', H
    if k == 3: H.allow_loops(False); return 'refuse', H
    if k == 4: H.allow_loops(True); return 'allow', H
    if k == 5: H.relabel({w: ((w + 1) % 4 if w < 4 else w) for w in H}); return 'relabel', H
    if k == 6: return 'reverse', (H.reverse() if H.is_directed() else H)
    if k == 7: return 'copy', H.copy()
    if k == 8: return 'hide', hide(H)
    if k == 9: H.delete_vertices([w for w in (u, v) if w in H]); return 'delete_vertices', H
    if k == 10: H.add_vertex(u); return 'add_vertex', H
    H.delete_edges([(u, v)]); return 'delete_edges', H
for t in range(100):
    C = DiGraph if t % 3 else Graph
    H = C(4, loops=True, multiedges=bool(t % 2))
    for i in range(rnd(9)): H.add_edge(rnd(4), rnd(4), rnd(3))
    H = hide(H); out = [look(H)]
    for s in range(6):
        try:
            name, H = step(H); out.append((name, look(H)))
        except Exception as e: out.append((type(e).__name__, look(H)))
    print('random', t, '->', out)
