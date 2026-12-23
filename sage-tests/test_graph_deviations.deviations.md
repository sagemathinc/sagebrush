# test_graph_deviations: recorded deviations from Sage 10.10
Each row of test_graph_deviations.sage differs from Sage 10.10 on purpose (Sage's output first, probed on Dec 22 with the conda-forge build).
- `distance(..., by_weight=True)` of weights 1/3, 1/3: Sage gives the float 0.6666666666666666, ours 2/3. The length is a sum of rationals, so 2/3 is exact. With 2^60 and 1/3 a float loses the 1/3.
- `DiGraph([(0,1,1),(1,0,-3)]).distance(0,1,by_weight=True)`: Sage gives 1. Going round the cycle of weight -2 makes walks as short as one likes, so there is no least length: ours raises ValueError.
- A NaN weight: Sage gives nan. NaN has no order, so there is no least total: ours raises ValueError. A weight in GF(5): Sage reads it as an integer; a finite field has no order: ours raises TypeError.
- `Graph([(int(1),'a'),(float(1),'a')]).order()`: Sage gives 3, while its vertices() has 2 elements. 1 == 1.0 with equal hashes, so they are one vertex: ours gives 2.
- Weighted graphs with labels None and 2: Sage gives [True, False], so its == is not symmetric. Ours gives [False, False].
- `Graph(matrix([[0,1],[0,0]]), format='adjacency_matrix')`: Sage reads half of the matrix. No undirected graph has this matrix: ours raises ValueError.
- `graphs.CubeGraph(0)`: Sage raises ZeroDivisionError. The 0-cube has one vertex.
- `DiGraph('A_')`: Sage raises ValueError for the loop that the dig6 string encodes. Ours reads it.
- Input with parallel edges: Sage makes a multigraph. Ours raises NotImplementedError, since one edge per pair is stored (a coverage limit, not a better answer; it used to merge them silently).
- A digraph with a vertex None (from `relabel({1:None})`), reversed: Sage gives the edges (2,4) and (3,0) and 5 vertices, and `DiGraph(G)` of such a graph has 7 vertices, since each None becomes a new vertex. Reversing or orienting edges keeps the vertices: ours has 3.
- `shortest_path(2,0,weight_function=f)` where f depends on the direction of the edge (cost 9 for 2 to 0, 1 for 2 to 1 and for 1 to 0): Sage gives [2,1,0] by its default algorithm and [2,0] by 'Dijkstra_NetworkX' and 'Bellman-Ford_Boost', which use f at (0,2,label). Its distance() is 2. Ours gives [2,1,0], of total 2, by every algorithm.
- `shortest_path(0,1,by_weight=True,algorithm='Dijkstra_NetworkX')` with weights 2, and 1 and -3 by way of vertex 2: Sage gives [0,2,1] here, but Dijkstra's algorithm is not correct with a negative weight: ours raises ValueError and names 'Bellman-Ford_Boost'.
- `DiGraph(...).to_undirected()` of 20 vertices with two opposite edges of different labels: Sage keeps the label of the edge from the later vertex up to 10 vertices, and beyond that the choice depends on the order in which the vertices were added. Ours keeps the later vertex's label always.
- `Graph(DiGraph({0:{1:[3]},1:{0:[4]}}))`: Sage makes two parallel edges; ours raises NotImplementedError, as above.
