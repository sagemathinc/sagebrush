# Seeded graph generator streams

An explicit seed makes `graphs.RandomGNP` and `digraphs.RandomDirectedGNC`
repeatable in Sagebrush, independently of the session seed. Sagebrush uses
Python's random stream, so the edges for a given seed can differ from
Sage 10.10.

# De Bruijn digraphs with a Python int k (row dropped)

Sage 10.10 numbers a string alphabet from 1 when k is a Python `int`
(`digraphs.DeBruijn(int(1), 1).vertices(sort=True)` is `['1']`) and from 0
when k is a Sage `Integer`. In Sagebrush's runtime a Sage `Integer` is a
plain Python `int` (until the coercion model's distinct Integer type), so the
two can't be told apart and both number from 0 (`['0']`). The code follows
Sage where the types differ (the CPython package); the row is left out of
test_graph_b103.sage until they differ in every runtime.
