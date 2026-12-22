# networkx 3.6.1 (packages/pypi-networkx) on Sagebrush: graph classes, attributes, views, traversal, shortest paths,
# DAGs, components, flows, trees, matching, centrality, generators, I/O and the package's metadata. Generic graphs;
# the .out is CPython 3.14.10's with networkx 3.6.1 (python3 -I), and Sagebrush prints the same lines.
import networkx as nx
from importlib.metadata import entry_points, version

print(nx.__version__, version("networkx"), sorted(entry_points(group="networkx.backends").names))
G = nx.Graph()
G.add_weighted_edges_from([("a", "b", 2.0), ("b", "c", 1.5), ("a", "c", 4.0), ("c", "d", 1), ("d", "e", 3)])
G.add_node("z", color="red")
print(sorted(G.nodes()), G.number_of_edges(), G.has_edge("a", "c"), sorted(G.neighbors("c")), G.degree("c"))
print(nx.get_edge_attributes(G, "weight"), nx.get_node_attributes(G, "color"))
H = G.copy()
H.remove_edge("a", "c")
H.add_edge("x", "y", weight=7)
print(H.number_of_edges(), G.number_of_edges(), G["a"]["b"], dict(G.adj["c"]))
S = G.subgraph(["a", "b", "c"])
print(sorted(S.edges(data="weight")), S.number_of_nodes(), nx.is_frozen(S))
print(nx.shortest_path(G, "a", "e", weight="weight"), nx.shortest_path_length(G, "a", "e", weight="weight"))
print(nx.dijkstra_path(G, "a", "d"), nx.bellman_ford_path_length(G, "a", "d"), nx.astar_path(G, "a", "e"))
print(dict(nx.single_source_shortest_path_length(G, "a")), nx.has_path(G, "a", "z"))
print(sorted(map(sorted, nx.connected_components(G))), nx.number_connected_components(G), nx.is_connected(G))
print(list(nx.bfs_edges(G, "a")), list(nx.dfs_preorder_nodes(G, "a")), dict(nx.bfs_successors(G, "a")))
D = nx.DiGraph([(1, 2), (1, 3), (2, 4), (3, 4), (4, 5)])
print([sorted(g) for g in nx.topological_generations(D)], list(nx.topological_sort(D)), nx.is_directed_acyclic_graph(D))
print(sorted(nx.ancestors(D, 4)), sorted(nx.descendants(D, 1)), nx.dag_longest_path(D), list(D.predecessors(4)))
C = nx.DiGraph([(1, 2), (2, 3), (3, 1), (3, 4), (4, 5), (5, 4)])
print(sorted(map(sorted, nx.strongly_connected_components(C))), sorted(sorted(c) for c in nx.simple_cycles(C)))
F = nx.DiGraph()
F.add_edges_from([("s", "a", {"capacity": 3}), ("s", "b", {"capacity": 2}), ("a", "t", {"capacity": 2}), ("b", "t", {"capacity": 3}), ("a", "b", {"capacity": 1})])
fv, fd = nx.maximum_flow(F, "s", "t")
print(fv, nx.minimum_cut_value(F, "s", "t"), sorted(fd["s"].items()))
T = nx.minimum_spanning_tree(G)
print(sorted(T.edges(data="weight")), nx.is_tree(T.subgraph(nx.node_connected_component(T, "a"))))
B = nx.complete_bipartite_graph(2, 3)
print(sorted(nx.max_weight_matching(nx.path_graph(5))), nx.is_bipartite(B), len(nx.bipartite.maximum_matching(B, top_nodes=[0, 1])))
K = nx.karate_club_graph()
dc = nx.degree_centrality(K)
bc = nx.betweenness_centrality(K)
print(K.number_of_nodes(), K.number_of_edges(), round(dc[0], 6), round(bc[33], 6), max(bc, key=bc.get))
print(round(nx.average_clustering(K), 6), nx.diameter(K), round(nx.density(K), 6), nx.triangles(K, 0))
print(sorted(nx.cycle_graph(4).edges()), nx.complete_graph(4).number_of_edges(), sorted(nx.star_graph(3).edges()))
R = nx.gnp_random_graph(30, 0.2, seed=42)
print(R.number_of_edges(), sorted(d for _, d in R.degree())[:5], nx.is_connected(R))
print(nx.to_dict_of_lists(nx.path_graph(3)), sorted(nx.generate_edgelist(nx.path_graph(3), data=False)))
print({k: [round(float(x), 6) for x in v] for k, v in nx.circular_layout(nx.path_graph(4)).items()})
print(nx.relabel_nodes(nx.path_graph(3), {0: "x"}).nodes(), list(nx.line_graph(nx.path_graph(3)).nodes()))
print(nx.is_isomorphic(nx.cycle_graph(5), nx.cycle_graph(5)), nx.is_isomorphic(nx.cycle_graph(5), nx.path_graph(5)))
try:
    nx.shortest_path(G, "a", "z")
except nx.NetworkXNoPath as e:
    print("NetworkXNoPath", e)
try:
    list(nx.topological_sort(C))
except nx.NetworkXUnfeasible as e:
    print("NetworkXUnfeasible", e)
# (argmap, overlay.patch: a decorator added after the first call, defaults changed after it; copyfunc's signature)
from networkx.utils.decorators import argmap
import functools, inspect

f = argmap(lambda x: x + 1, 0)(lambda x: x)
print(f(2), argmap(lambda x: x * 10, 0)(f)(2), argmap(lambda x: x * 10, 0)(functools.wraps(f)(lambda *a: f(*a)))(2), f(2))


@argmap(lambda x: x * 2, 0)
def g(x=2, *, y=3):
    return (x, y)


print(g(), g(4))
g.__defaults__ = (5,)
g.__kwdefaults__["y"] = 7
print(g(), g(1, y=0))
from networkx.algorithms import isomorphism as iso
for fn in (iso.numerical_edge_match, iso.categorical_edge_match, iso.generic_edge_match, iso.numerical_multiedge_match):
    print(fn.__name__, inspect.signature(fn))
from networkx.algorithms.isomorphism.matchhelpers import copyfunc


def target(value, increment=1):
    return value + increment


@functools.wraps(target)
def forwarding(*args, **kwargs):
    return target(*args, **kwargs)


cf = copyfunc(forwarding, "c")
print(inspect.signature(cf), cf.__name__, cf(1), cf(1, 2))
em = iso.numerical_edge_match("weight", 1)
print(em({"weight": 1.0}, {"weight": 1.0}), nx.is_isomorphic(nx.Graph([(0, 1, {"weight": 2})]), nx.Graph([(0, 1, {"weight": 2})]), edge_match=em))
# (entry points: nx_loopback, which networkx's own backend discovery drops, loads)
ep = entry_points(group="networkx.backends")["nx_loopback"]
print(ep.value, type(ep.load()).__name__, sorted(nx.utils.backends.backends))
