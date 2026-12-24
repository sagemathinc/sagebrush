"""First calls with the modules loaded, in milliseconds. Run from the root:
    node dist/src/cli.js --sage -c "$(cat bench/core/qexp.py)"
    sage -python bench/core/qexp.py
    python3 bench/core/qexp.py    # with the Sagebrush wheel installed
"""
import sys
import time

sys.tracebacklimit = 0
try:
    if sys.implementation.name != "pyjs":
        try:
            from sage.all import CuspForms, ModularForms, ModularSymbols, Gamma0
        except ImportError:
            from sagebrush.sage import CuspForms, ModularForms, ModularSymbols, Gamma0

    CuspForms(17).basis()
    CuspForms(17).q_expansion_basis(10)
    ModularSymbols(17, sign=1).cuspidal_submodule()
    CuspForms(17).hecke_polynomial(3)

    # Time the first actual expansions too. A basis of abstract elements
    # needs only their coordinates, not even the default six coefficients.
    for label, call in [
        ("S2(389) basis", lambda: CuspForms(389).basis()),
        ("S24(1) basis", lambda: CuspForms(1, 24).basis()),
        ("S2(11) prec 300", lambda: CuspForms(11).q_expansion_basis(300)),
        ("plus(389) cuspidal", lambda: ModularSymbols(389, sign=1).cuspidal_submodule().dimension()),
        ("S2(100) T3", lambda: CuspForms(Gamma0(100), 2).hecke_polynomial(3)),
        ("S2(389) prec 68", lambda: CuspForms(389).q_expansion_basis(68)),
        ("S24(1) prec 6", lambda: CuspForms(1, 24).q_expansion_basis(6)),
        ("M4(25) prec 13", lambda: ModularForms(25, 4).q_expansion_basis(13)),
    ]:
        try:
            start = time.time()
            result = call()
            print(label, round(1000 * (time.time() - start), 3), flush=True)
        except Exception as exc:
            print(type(exc).__name__, str(exc))
            sys.exit(1)
except Exception as exc:
    print(type(exc).__name__, str(exc))
    sys.exit(1)
