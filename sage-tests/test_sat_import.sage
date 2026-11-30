# Sage 10.10: the polynomial SAT entry point and the symbolic solver are distinct.
import sys
if 'sagebrush.sage' in sys.modules:
    import _sage_shim
    _sage_shim.install()

from sage.sat.boolean_polynomials import solve as sat_solve
from sage.all import solve as symbolic_solve
import sage.logic.propcalc as propcalc

print('entry points', callable(sat_solve), sat_solve is symbolic_solve,
      sat_solve.__name__, sat_solve.__module__)
for name, F in [('empty', []), ('scalar', [1]), ('finite field', [GF(2)(1)]),
                ('univariate', [GF(2)['t'].gen()]), ('symbolic', [SR.var('u')])]:
    try:
        print(name, sat_solve(F))
    except Exception as e:
        print(name, (type(e).__name__, str(e)))

for name, options in [('zero solutions', {'n': 0}), ('empty targets', {'target_variables': []})]:
    try:
        print(name, sat_solve([1], **options))
    except Exception as e:
        print(name, (type(e).__name__, str(e)))

print('propcalc lookup', hasattr(propcalc, 'no_such_function'), hasattr(propcalc, 'solve'))
try:
    from sage.logic.propcalc import no_such_function
except ImportError:
    print('propcalc from import', 'ImportError')
