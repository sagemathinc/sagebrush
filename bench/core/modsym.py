"""First calls on modular symbols, in milliseconds, with Sage as reference.

Run in fresh processes from the repository root:
    node dist/src/cli.js --sage -c "$(cat bench/core/modsym.py)"
    sage -python bench/core/modsym.py
    python3 bench/core/modsym.py    # with the Sagebrush wheel installed
"""
import sys
import time

sys.tracebacklimit = 0
try:
    reference = False
    if sys.implementation.name != "pyjs":
        try:
            from sage.all import ModularSymbols
            reference = True
        except ImportError:
            from sagebrush.sage import ModularSymbols

    def fresh(n, k):
        if reference:
            return ModularSymbols(n, k, use_cache=False)
        return ModularSymbols(n, k)

    # Load lazy modules on an unrelated input. Each measured space is new.
    warm = fresh(11, 2)
    warm.basis()
    warm.hecke_matrix(2)
    warm.hecke_operator(2).charpoly()
    print("level weight dim construct basis matrix charpoly")
    for n, k in [(389, 2), (997, 2), (210, 4)]:
        try:
            t = time.time
            a = t()
            m = fresh(n, k)
            b = t()
            basis = m.basis()
            c = t()
            matrix2 = m.hecke_matrix(2)
            d = t()
            # Measure the polynomial without a cached matrix.
            other = fresh(n, k)
            e = t()
            f = other.hecke_operator(2).charpoly()
            g = t()
            assert len(basis) == matrix2.nrows() == f.degree()
            print(n, k, len(basis), *[round(1000 * x, 3) for x in (b-a, c-b, d-c, g-e)], flush=True)
        except Exception as exc:
            print(type(exc).__name__, str(exc))
            sys.exit(1)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    sys.exit(1)
