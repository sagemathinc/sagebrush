# The cartesian product of two graphs when one of them allows multiple edges or loops.
def t(f):
    try: r = f(); return (r.order(), r.size(), r.is_directed(), r.allows_loops(), r.allows_multiple_edges(), len(r.edges(sort=False)))
    except Exception as e: return type(e).__name__
Gs = [Graph([(0, 1)]), DiGraph([(0, 1)]), Graph([(0, 0), (0, 1)], loops=True), Graph([(0, 1)], loops=True), DiGraph([(0, 0), (0, 1)], loops=True), Graph(), Graph([(0, 1)], multiedges=True)]
Ms = [Graph([(0, 1), (0, 1)], multiedges=True), Graph([(0, 1)], multiedges=True), DiGraph([(0, 1), (0, 1)], multiedges=True), Graph({0: [1, 1]})]
for A in Gs + Ms:
    print([t(lambda: A.cartesian_product(B)) for B in Gs])
for A in Ms:
    print([t(lambda: A.cartesian_product(B)) for B in Ms])
# (Sage drops the second edge of a pair here: 4 vertices and 4 edges)
print(t(lambda: Gs[0].cartesian_product(Ms[0])), t(lambda: Gs[1].cartesian_product(Ms[2])))
