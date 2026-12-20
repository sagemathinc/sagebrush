"""Record with CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1.

python3 test/scipy_constants_cases.py > test/scipy_constants_cases.expected
"""
import sys
import warnings

sys.tracebacklimit = 0
import scipy

if sys.implementation.name == "cpython":
    import numpy as np
    if (sys.version_info[:3], np.__version__, scipy.__version__) != ((3, 14, 10), "2.5.1", "1.18.1"):
        raise RuntimeError("Expected CPython 3.14.10, NumPy 2.5.1 and SciPy 1.18.1")

print(scipy.constants.c)

# Every Examples prompt from the seven functions (the module has none).
from scipy import constants
print(repr(constants.value('elementary charge')))
from scipy import constants
print(repr(constants.unit('proton mass')))
from scipy import constants
print(repr(constants.precision('proton mass')))
from scipy.constants import find, physical_constants
print(repr(find('boltzmann')))
print(repr(physical_constants['Boltzmann constant in Hz/K']))
print(repr(find('radius')))
print(repr(physical_constants['classical electron radius']))
from scipy.constants import convert_temperature
import numpy as np
print(repr(convert_temperature(np.array([-40, 40]), 'Celsius', 'Kelvin')))
from scipy.constants import lambda2nu, speed_of_light
import numpy as np
print(repr(lambda2nu(np.array((1, speed_of_light)))))
from scipy.constants import nu2lambda, speed_of_light
import numpy as np
print(repr(nu2lambda(np.array((1, speed_of_light)))))

# Pin the namespace and the numeric types as well as every float's repr.
names = [name for name in dir(constants) if not name.startswith('_')]
print(names)
print(constants.__all__ == [name for name in names if name != 'test'], callable(constants.test))
for name in names:
    obj = getattr(constants, name)
    if isinstance(obj, (float, int)):
        print(name, type(obj).__name__, repr(obj))
for key, record in physical_constants.items():
    print(repr(key), repr(record))

print(constants.ConstantWarning, issubclass(constants.ConstantWarning, DeprecationWarning))
for key in ['electron mag. mom.', 'speed of light in vacuum', 'electric constant',
            'natural unit of momentum', 'Wien displacement law constant']:
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        print(key, constants.value(key=key), repr(constants.unit(key=key)), constants.precision(key=key))
        print([(w.category.__name__, str(w.message)) for w in caught])

print(find())
print(find('') == find(), find('Wien displacement'), find('zzzz'))
print(find(sub='BoLtZmAnN', disp=True))
print(find('zzzz', True))
for old in ['C', 'kelvin', 'FaHrEnHeIt', 'r']:
    for new in ['Celsius', 'K', 'f', 'RANKINE']:
        print(old, new, repr(convert_temperature(val=37, old_scale=old, new_scale=new)))
        print(repr(convert_temperature([[-40., 0.], [32., 212.]], old, new)))
print(repr(convert_temperature((32, 212), 'F', 'C')))
print(repr(convert_temperature(np.array([0, 20], dtype=np.float32), 'c', 'k')))
print(repr(lambda2nu(lambda_=550e-9)), repr(nu2lambda(nu=2.4e9)))
print(repr(lambda2nu([1., 2., -3.])), repr(nu2lambda([[1, 2], [3, 4]])))

with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter('always')
    print(repr(lambda2nu(0)), repr(nu2lambda([0., 1., 0.])))
    print([(w.category.__name__, str(w.message)) for w in caught])
with np.errstate(divide='raise'):
    try:
        print(repr(nu2lambda(0)))
    except Exception as exc:
        print(type(exc).__name__, str(exc))

import scipy.constants.codata as codata
import scipy.constants.constants as legacy
print(dir(codata), dir(legacy))
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter('always')
    print(codata.value('Planck constant'), codata.k, legacy.h)
    print([(w.category.__name__, str(w.message)) for w in caught])

for case in [
    lambda: constants.value('Planck'),
    lambda: constants.unit('proton Mass'),
    lambda: constants.precision('missing'),
    lambda: constants.value([]),
    lambda: find(1),
    lambda: convert_temperature(1, 'cold', 'C'),
    lambda: convert_temperature(1, 'k', 'degrees'),
    lambda: convert_temperature(1, None, 'C'),
    lambda: convert_temperature('12', 'C', 'F'),
    lambda: convert_temperature('cold', 'F', 'C'),
    lambda: convert_temperature('cold', 'K', 'R'),
    lambda: convert_temperature(None, 'C', 'K'),
    lambda: lambda2nu('12'),
    lambda: nu2lambda(None),
    lambda: constants.value(),
    lambda: constants.unit(name='proton mass'),
    lambda: find(key='speed'),
    lambda: convert_temperature(20, 'C'),
    lambda: lambda2nu(wavelength=1),
    lambda: nu2lambda(),
    lambda: legacy.quetta,
    lambda: codata.pi,
]:
    try:
        print(repr(case()))
    except Exception as exc:
        print(type(exc).__name__, str(exc))

# Intermediate Python scalars (object arrays, big ints).
print(repr(convert_temperature(np.array(0., dtype=object), 'C', 'F')))
print(repr(convert_temperature(10**40, 'C', 'F')))
print(repr(convert_temperature(np.array([0., 100.], dtype=object), 'C', 'K')))
print(repr(convert_temperature(10**40, 'K', 'R')))
