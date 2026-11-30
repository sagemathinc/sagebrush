# Seeded graph generator streams

An explicit seed makes `graphs.RandomGNP` and `digraphs.RandomDirectedGNC`
repeatable in Sagebrush, independently of the session seed. Sagebrush uses
Python's random stream, so the edges for a given seed can differ from
Sage 10.10.
