# Sage 10.10, weight two. The order of the involutions matters at 169.
# Request the reference basis only in Sagebrush.
options = {"sagemath_basis": True} if hasattr(ModularSymbols, "_key") else {}
import sys
sys.tracebacklimit = 0
for n, s, p in [(11, 0, 11), (25, -1, 5), (37, 1, 37), (49, 1, 7), (65, -1, 5), (91, 1, 7), (169, 1, 13)]:
    try:
        M = ModularSymbols(n, 2, s, **options)
        print(n, s, M.basis())
        print(M.hecke_matrix(p).charpoly())
        if n < 70:
            print(M.hecke_matrix(2).list())
            print(M.hecke_matrix(6).list())
    except Exception as e:
        print(type(e).__name__, str(e))
# Dimension zero: a composite n still gives the empty matrix.
for N, s in [(1, 0), (2, -1), (10, -1)]:
    for M in [ModularSymbols(N, 2, s, **options), ModularSymbols(N, 2, s)]:
        print(N, s, M.hecke_matrix(4).dimensions(), M.hecke_matrix(6).dimensions())
