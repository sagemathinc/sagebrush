# test_graph_weights_searches: recorded deviation from Sage 10.10
- `Graph([(0,1,-1),(2,3,1/2)]).shortest_path_lengths(2,by_weight=True)`: Sage raises a TypeError, because the first weight is a whole number and the length 1/2 isn't. Vertex 3 is at distance 1/2 from 2: ours gives {2: 0, 3: 1/2}.
