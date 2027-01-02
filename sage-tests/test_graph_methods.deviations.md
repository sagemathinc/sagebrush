# test_graph_methods: recorded deviations from Sage 10.10
Rows of test_graph_methods.sage whose answer differs from Sage 10.10 on purpose (Sage's output first).
- `loop-trail`, `Graph([(0,0),(1,2)], loops=True).is_eulerian(path=True)`: Sage gives (1, 2). No trail has both the loop at 0 and the edge from 1 to 2: ours gives False.
- `loop-components`, `Graph([(0,0),(1,1)], loops=True).is_eulerian()`: Sage gives True. No closed trail has both loops: ours gives False.
- `fractional-ecc`, `Graph([(0,1,1/2),(1,2,1/3)]).eccentricity(by_weight=True)`: Sage gives [1072285625564404/1286742750677285, 1/2, 1072285625564404/1286742750677285], a double turned into a fraction. 1/2 + 1/3 is 5/6: ours gives [5/6, 1/2, 5/6].
- Weights that are 1 because the edge has no label (or Python's int), beside fractions: Sage cuts every distance to a whole number if such an edge comes first. The length of a path with the weights 1 and 1/2 is 3/2:
  - `unit-first`: Sage gives [1, 1, 1], ours [3/2, 1, 3/2].
  - `first-edge`: Sage gives (['z', 'y', 'a'], [1, 1, 1]), so every vertex is a centre; ours (['y'], [3/2, 1, 3/2]).
  - `mapped-edges`, the last of the three graphs: Sage gives ([0, 1, 9], 1, [1, 1, 1]), ours ([9], 3/2, [3/2, 3/2, 1]).
  - `int-conversion` asks whether the answer is Sage's, [1, 1, 1] or a TypeError: Sage says True, ours False, as it gives [3/2, 1, 3/2].
