import numpy as np

# Small and large fills of the legacy generator draw the same stream: randint, random_sample, standard_normal and
# standard_exponential at sizes on both sides of the fill size where the JavaScript and WebAssembly kernels meet,
# interleaved, each followed by a scalar draw that shows the state carried on; and RandomState objects as well


def h(a):
    return [round(float(x), 12) for x in np.asarray(a).ravel()[:3]] + [round(float(np.asarray(a).sum()), 6)]


np.random.seed(7)
for n in (1, 2, 40, 255, 256, 257, 300, 1000):
    print(n, h(np.random.randint(0, 80, n)), np.random.randint(0, 10**6))
    print(n, h(np.random.randint(-5, 2**40, n)), h(np.random.random_sample(n)), round(np.random.random_sample(), 12))
    print(n, h(np.random.standard_normal(n)), h(np.random.standard_exponential(n)), round(np.random.standard_normal(), 12))
rs = np.random.RandomState(11)
print(h(rs.randint(0, 3, 10)), h(rs.randint(0, 3, 500)), h(rs.randint(0, 3, (4, 5))), rs.randint(100))
print(h(rs.random_sample((3, 100))), h(rs.normal(2.0, 3.0, 17)))
