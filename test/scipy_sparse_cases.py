"""Regenerate scipy_sparse_cases.out with CPython 3.14.10, SciPy 1.18.1 and NumPy 2.5.1."""
import sys
sys.tracebacklimit = 0

scope = {}


def row(label, code, statement=False):
    print(label, end=" ")
    try:
        if statement:
            exec(code, scope)
            value = None
        else:
            value = eval(code, scope)
        print(repr(value) if value is not None else "-")
    except Exception as exc:
        print(type(exc).__name__ + ": " + str(exc))


# sparse tutorial, in prompt order. Each line keeps its own output including
# the exception, so a failure cannot skip the rest of the page.
for line, code in [
    (20, "import scipy as sp"),
    (21, "import numpy as np"),
    (22, "dense = np.array([[1, 0, 0, 2], [0, 4, 1, 0], [0, 0, 5, 0]])"),
    (23, "sparse = sp.sparse.coo_array(dense)"),
    (24, "dense"), (28, "sparse"), (36, "sparse.max()"), (38, "dense.max()"),
    (40, "sparse.argmax()"), (42, "dense.argmax()"), (44, "sparse.mean()"),
    (46, "dense.mean()"), (51, "sparse.nnz"), (56, "sparse.mean(axis=1)"),
    (66, "dense[2, 2]"), (68, "sparse.todia()[2, 2]"), (75, "sparse.tocsr()[2, 2]"),
    (80, "sparse @ sparse.T"), (100, "dense"),
    (107, "row = [0,0,1,1,2]"), (108, "col = [0,3,1,2,2]"), (109, "data = [1,2,4,1,5]"),
    (113, "csr = sp.sparse.csr_array((data, (row, col)))"), (114, "csr"),
    (127, "row = [0,0,1,1,2,2]"), (128, "col = [0,3,1,2,2,3]"), (129, "data = [1,2,4,1,5,0]"),
    (133, "csr = sp.sparse.csr_array((data, (row, col)))"), (134, "csr"),
    (140, "csr.todense()"), (144, "dense"), (151, "csr"), (154, "csr.eliminate_zeros()"),
    (155, "csr"), (163, "row = [0,0,1,1,1,2]"), (164, "col = [0,3,1,1,2,2]"),
    (165, "data = [1,2,1,3,1,5]"), (169, "dupes = sp.sparse.coo_array((data, (row, col)))"),
    (170, "dupes"), (176, "dupes.todense()"), (183, "dupes.sum_duplicates()"),
    (184, "dupes"), (190, "dupes.todense()"),
    (209, "coo = sp.sparse.coo_array(([1, 1, 1], ([0, 2, 1], [0, 1, 2])))"),
    (210, "coo.has_canonical_format"), (215, "coo.sum_duplicates()"), (216, "coo.has_canonical_format"),
]:
    row(line, code, " = " in code or code.startswith("import "))


def cases(lines):
    for code in lines.strip().splitlines():
        row(code, code, " = " in code or code.startswith(("from ", "import ")))


cases("""
import scipy.sparse as s
from scipy.sparse import csr_array
from scipy.sparse.csgraph import dijkstra
from scipy.sparse.csgraph import connected_components
import scipy.sparse.csgraph as g
a = csr_array([[0, 2, 1], [3, 0, 0]])
""")
for fmt in ("coo", "csr", "csc", "dia", "lil", "dok"):
    for kind in ("array", "matrix"):
        cases("b = s." + fmt + "_" + kind + "(a.toarray())")
        cases("""
str(b)
(b.shape, b.ndim, b.nnz, b.dtype, b.format)
b.todense()
b.T.toarray()
b.tocsr().data
(s.issparse(b), s.isspmatrix(b))
""")
        cases("s.isspmatrix_" + fmt + "(b)")
    cases("a.to" + fmt + "().toarray()")
cases("""
a.indices, a.indptr, a.tocoo().row, a.tocoo().col
a.tolil().rows, a.tolil().data
a.todia().offsets, a.todia().data
s.csc_matrix(([1,2,3],[0,1,0],[0,2,3]),shape=(2,2)).toarray()
u = csr_array(([1, 3, 2, -3], [2, 0, 1, 0], [0, 4, 4]), shape=(2, 3))
u.has_sorted_indices, u.has_canonical_format
u.sort_indices()
u.indices, u.data, u.has_canonical_format
u.sum_duplicates()
u.data, u.indices, u.indptr, u.has_sorted_indices, u.has_canonical_format
u.count_nonzero(), u.nnz
u.eliminate_zeros()
u.nnz, u.toarray()
b = s.lil_array((3, 4), dtype=int)
b[0, 1] = 7
b[1, 3] = -2
b[1:, 1:].toarray(), b[0].toarray()
b = b.todok()
b[0, 1] = 0
b[2, 1] = 8
b.nnz, b.toarray()
b = a.copy()
b.data[0] = -1
a.data, b.data
b.setdiag([4,5])
b.diagonal(), b.diagonal(1)
b.resize((3, 2))
b.toarray()
b.reshape(2, -1).toarray()
b.reshape((2, 3), order='F').toarray()
a.astype(np.float32).toarray()
a[0], a[0].toarray(), a[-1,0]
a[:,1].toarray(), a[::-1,1:].toarray()
a.tocsc()[1:,::-1].toarray()
s.csr_matrix(a)[0]
a.tocoo()[1,0]
a.tocsc().T
a.sum(), a.mean(), a.max(), a.min(), a.argmax(), a.argmin()
a.mean(axis=0), a.sum(axis=-1), a.count_nonzero(axis=0)
a.argmax(axis=0), a.argmin(axis=1)
a.max(axis=1), a.min(axis=0).toarray(), a.min(axis=1, explicit=True).toarray()
s.csr_matrix(a).mean(axis=1), s.csr_matrix(a).argmax(axis=0)
(a + a).toarray(), (a - a).nnz, (3 * a).toarray()
(a * a).toarray(), a.multiply(a).toarray(), a.multiply(np.ones(a.shape)).toarray()
a.dot(np.arange(3)), a @ np.arange(6).reshape(3,2)
(a @ a.T).toarray(), (a @ a.T).indices
(s.csr_matrix(a) * s.csr_matrix(a.T)).toarray()
(a > 1).toarray(), (a != 0).toarray(), (a == 0).toarray()
(a < a*2).toarray(), (a <= a).toarray(), (a >= 2).toarray()
s.eye(3), s.eye(3,4,1,format='csr').toarray()
s.eye_array(3,k=-1).toarray(), s.identity(2,dtype=int).toarray()
s.diags([1,2,3]).toarray()
s.diags_array([[1,2],[3,4,5],[6,7]],offsets=[-1,0,1],dtype=None).toarray()
s.diags([1,-2,1],[-1,0,1],shape=(4,4),format='csc').toarray()
r = s.random_array((2,3),density=.5,rng=123)
r.row, r.col, r.data.tolist(), r.toarray()
s.random(2,3,density=.5,random_state=42).toarray()
s.random_array((2,2),density=.5,rng=42,format='csr',data_sampler=lambda size: np.ones(size)).toarray()
s.kron(a,s.eye(2)), s.kron(a,s.eye(2)).toarray()
s.isspmatrix_bsr(s.kron(s.eye(2),s.eye(2)))
s.kron(a,a,format='csr').toarray()
s.hstack([a,a]), s.vstack([a,a]).toarray()
s.block_array([[a,None],[None,a]],format='csr',dtype=float).toarray()
s.find(a.tocsc())
s.tril(a,-1).toarray(), s.triu(a,format='csr').toarray()
s.coo_array(([],([],[])))
s.coo_array(([1],([0,1],[0])))
s.csr_array(([1],([2],[0])),shape=(2,2))
s.csr_array(([1],([-1],[0])),shape=(2,2))
s.csr_array(([1],[1],[0,1]),shape=(3,2))
s.csr_array((2,-1))
s.diags([[1,2],[1,2]],[0,0])
s.diags([1,2],shape=(3,3))
s.random_array((2,3),density=-1,rng=1)
a[2,0]
a + 1
a - 1
a @ a
a.reshape(4,2)
a.max(axis=2)
a.setdiag([1],k=3)
s.coo_matrix(a)[0,0]
""")
# A small word graph built directly, independent of a system dictionary or spatial.
cases("""
word_list = np.asarray(['ape','apt','man','map','mat','oat','opt','pat','sat','xyz'])
graph = csr_array([[0 < sum(x != y for x,y in zip(u,v)) <= 1 for v in word_list] for u in word_list])
i1 = word_list.searchsorted('ape')
i2 = word_list.searchsorted('man')
distances, predecessors = dijkstra(graph, indices=i1, return_predecessors=True)
distances[i2], predecessors
path = []
i = i2
""")
row("word path", "while i != i1:\n    path.append(word_list[i])\n    i = predecessors[i]", True)
cases("""
path.append(word_list[i1])
path[::-1]
N_components, component_list = connected_components(graph)
N_components, component_list
[np.sum(component_list == i) for i in range(N_components)]
[list(word_list[np.nonzero(component_list == i)]) for i in range(1, N_components)]
distances, predecessors = dijkstra(graph, return_predecessors=True)
max_distance = np.max(distances[~np.isinf(distances)])
max_distance
i1, i2 = np.nonzero(distances == max_distance)
list(zip(word_list[i1], word_list[i2]))
path = []
i = i2[0]
""")
row("longest path", "while i != i1[0]:\n    path.append(word_list[i])\n    i = predecessors[i1[0], i]", True)
cases("""
path.append(word_list[i1[0]])
path[::-1]
graph = csr_array([[0,1,1,0,0],[0,0,0,2,0],[0,0,0,2,0],[3,0,0,0,0],[0,0,0,0,0]])
dijkstra(graph,indices=0,return_predecessors=True)
dijkstra(graph,indices=[0,2],directed=False,limit=2,return_predecessors=True)
dijkstra(graph,indices=[0,1],min_only=True,return_predecessors=True)
dijkstra(graph,indices=-1,unweighted=True)
g.bellman_ford(graph,indices=[0,3],unweighted=True,return_predecessors=True)
g.johnson(graph,indices=1,directed=False,return_predecessors=True)
g.floyd_warshall(graph,directed=False,return_predecessors=True)
g.connected_components(graph,connection='strong')
g.connected_components(graph,directed=False,return_labels=False)
g.breadth_first_order(graph,0)
g.depth_first_order(graph,0)
g.depth_first_order(graph,1,directed=False,return_predecessors=False)
g.breadth_first_tree(graph,0).toarray()
g.depth_first_tree(graph,0).toarray()
g.reconstruct_path(graph,dijkstra(graph,indices=0,return_predecessors=True)[1]).toarray()
g.minimum_spanning_tree(graph).toarray()
g.laplacian(graph,return_diag=True)
g.laplacian(graph,normed=True,return_diag=True)[0].toarray()
g.laplacian(graph.toarray(),use_out_degree=True,return_diag=True)
g.laplacian(graph.toarray(),normed=True,symmetrized=True)
g.csgraph_to_dense(graph,null_value=np.inf)
z = g.csgraph_from_dense(np.array([[np.inf,0.,1.],[np.nan,np.inf,2.],[0.,1.,np.inf]]),null_value=np.inf)
z.nnz, z.data, g.csgraph_to_dense(z,null_value=np.inf)
dijkstra(z,indices=0,return_predecessors=True)
neg = csr_array([[0,2,4],[0,0,-3],[0,0,0]])
g.johnson(neg,return_predecessors=True)
g.bellman_ford(neg,indices=0,return_predecessors=True)
g.shortest_path(neg,indices=0,return_predecessors=True)
""")
for method in ("auto", "D", "FW", "BF", "J"):
    cases("g.shortest_path(graph,method='" + method + "',return_predecessors=True)")
cases("""
g.shortest_path(graph,method='FW',indices=0)
g.shortest_path(graph,method='bad')
g.connected_components(graph,connection='bad')
g.dijkstra(graph,indices=5)
g.dijkstra(graph,limit=-1)
g.dijkstra(a)
g.csgraph_to_dense(a.toarray())
g.csgraph_from_dense(a.toarray())
cycle = np.array([[0,-1],[-1,0]])
g.floyd_warshall(cycle)
g.bellman_ford(cycle)
g.johnson(cycle)
""")
# Ties in an undirected relaxation, implicit zeros, format-specific
# cancellation and reflected products all have observable consequences.
cases("""
v = csr_array([0,1,2])
v[1:], v @ v, a @ v, v @ a.T
np.ones(2) @ a, np.ones((2,2)) @ a
s.csr_matrix(a).getnnz(axis=1)
a.sum(axis=(0,1)), a.sum(axis=(0,))
a.sum(axis=(1,1))
a.sum(axis=())
a.sum(axis=1.5)
a.count_nonzero(axis=1)
a.todia().count_nonzero(axis=0)
v.tocsc()
v.todia()
a + a.T
s.csr_array(1)
s.eye(2,format='xyz')
s.random_array((2,3),rng=1,random_state=42)
str(s.csr_array(np.eye(4),maxprint=3))
w = s.coo_array(([2,0,-1,1],([1,0,1,0],[1,1,1,0])))
w.todia().offsets, w.data, w.row, w.col
x = s.dia_array([[2,0,0],[3,0,-2]])
y = s.dia_array([[0,1,0],[1,0,2]])
x.mean(), x.T.data
(x+y).nnz, (x+y).data, x.multiply(y).data
(x@y.T).offsets, (x@y.T).data, (x@y.T).toarray()
(x.todok()+y.todok()).nnz
a.todok().items()
s.random_array((3,3),density=.5,rng=1,dtype=np.int32).data
s.random_array((2,3),density=.5,rng=1,dtype=complex).data
t = csr_array([[0 if i == j or (i+1)*(j+2)%4 < 2 else i*j%4+1 for j in range(6)] for i in range(6)])
g.bellman_ford(t,indices=1,directed=False,return_predecessors=True)
g.laplacian(t,normed=True).data.tolist()
g.laplacian(t.astype(bool))
d = np.array([[0,1,0,5],[0,0,-2,0],[0,0,0,3],[0,0,0,0]],dtype=float)
g.johnson(d,directed=False)
g.floyd_warshall(d,directed=False)
g.connected_components(csr_array(d),connection='strong')
g.dijkstra(np.eye(0),return_predecessors=True)
g.shortest_path(np.array([[0,1,1,0],[0,0,0,1],[0,0,0,1],[0,0,0,0]]),return_predecessors=True)
""")
