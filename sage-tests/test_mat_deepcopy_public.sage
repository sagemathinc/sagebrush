from copy import copy, deepcopy
for R in (GF(5), GF(2), GF(4,'a'), GF(9,'b'), Zmod(6), RDF, CDF, ZZ, QQ):
    A = matrix(R, [[1, 0], [1, 1]]); B = deepcopy(A); A.set_immutable()
    print(R, B.is_immutable(), copy(A).is_immutable(), deepcopy(A).is_immutable(), deepcopy(A) == A)
    try: hash(deepcopy(A)); print('hash ok')
    except Exception as e: print(type(e).__name__)
A = matrix(GF(5), [[1, 2], [0, 3]])
for name in ('eigenvectors_right', 'eigenvectors_left'):
    for args, kwds in (((2*A,), {}), ((), {'other': 2*A})):
        try: print(name, getattr(A, name)(*args, **kwds))
        except NotImplementedError: print(name, 'NotImplementedError')
