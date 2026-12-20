# Elliptic curves over Q: rank, rank(proof=True), rank_bounds(), analytic_rank()
# and the root number, on curves of rank 0 to 4 (rows from Sage 10.10)
curves = [('11a1', None), ('37a1', None), ('389a1', None), ('571a1', None), ('960d1', None),
          ('5077a1', [0, 0, 1, -7, 6]), ('234446a1', [1, -1, 0, -79, 289])]
for lab, a in curves:
    E = EllipticCurve(a if a else lab)
    print(lab, E.rank(), E.rank(proof=True), E.rank_bounds(), E.analytic_rank(), E.root_number())
# a rational point of order 2 (descent via 2-isogeny), and a rank decided by parity (n = 313)
for n in [33, 209, 273, 79, 101]:
    E = EllipticCurve([-n*n, 0])
    print(n, E.rank_bounds(), E.rank())
print(313, EllipticCurve([-313*313, 0]).rank(proof=True))
