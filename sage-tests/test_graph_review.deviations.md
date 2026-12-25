# Where the graph rows differ from Sage 10.10 on purpose

- **NaN as a weight.** `distance`, `shortest_path` and `shortest_paths` by weight raise ValueError when an edge's
  weight is NaN, as when it is no number. Sage gives `nan`, or a number that depends on which of the parallel edges
  was added first. NaN is neither less nor greater than another weight, so there is no least total.
- **A square matrix that isn't symmetric** is a ValueError for `Graph`, in the formats `adjacency_matrix` and
  `weighted_adjacency_matrix`. Sage reads the upper triangle, so `[[0, 0], [1, 0]]` is a graph without edges. No
  undirected graph has such a matrix. (Without `format`, Sage raises ValueError too.)
