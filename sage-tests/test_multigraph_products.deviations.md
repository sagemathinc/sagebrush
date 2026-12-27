# test_multigraph_products: recorded deviation from Sage 10.10
- The last line, `Graph([(0,1)]).cartesian_product(M)` where `M` has two parallel edges, and the same for digraphs: Sage raises ValueError only when the first graph allows multiple edges. For the second one it drops the parallel edge and gives 4 vertices and 4 edges, where the product has 6. Ours raises ValueError for both.
