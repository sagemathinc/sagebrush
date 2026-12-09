# numpy.random.mtrand: the legacy module; its _rand is the global RandomState behind np.random's legacy functions
import importlib
import numpy as np
import numpy.random.mtrand as mt
from numpy.random import mtrand

print(mt is np.random.mtrand, mtrand is mt)
print(mt.RandomState is np.random.RandomState, isinstance(mt._rand, np.random.RandomState))
np.random.seed(12345)
a = np.random.rand(3)
mt._rand.seed(12345)
print(np.array_equal(a, mt._rand.rand(3)))
# one stream: drawing through _rand advances the global functions' state, and back
np.random.seed(7)
x = [np.random.randint(100), mt._rand.randint(100), np.random.random(), mt._rand.random_sample()]
np.random.seed(7)
y = [mt._rand.randint(100), np.random.randint(100), mt._rand.random_sample(), np.random.random()]
print(x == y, x)
mt.seed(3)
print(mt.randint(0, 10, 5), mt.choice(5, 3), mt.normal(size=2))
print(mt._rand.get_state()[0], np.random.get_state()[1][:3])
import numpy.random.mtrand as mt
print(mt.__package__, importlib.import_module(".mtrand", mt.__package__) is mt)
print(list(np.random.RandomState(0).bytes(10)), list(np.random.RandomState(0).bytes(0)), list(np.random.RandomState(1).bytes(4)))
print(list(np.random.default_rng(0).bytes(8)), list(np.random.default_rng(3).bytes(5)))
mt.seed(0); print(list(mt.bytes(8)))
np.random.seed(0); print(list(np.random.bytes(3)), np.random.randint(100))
