# Single operations on whole arrays

Made by `node dist/src/cli.js bench/njit/array_ops.py` on the same machine. Each cell: how many times faster a marked function is than an unmarked one that does the operation once, or 20 times in a loop, on rows of 3, 100 and 10,000 elements. Below 1 for a single operation on a few elements is the cost of the call itself, a fraction of a microsecond.

| operation | once, 3 | once, 100 | once, 10000 | loop, 3 | loop, 100 | loop, 10000 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `c = a + b` | 0.9 | 0.9 | 1.0 | 5.5 | 2.2 | 1.0 |
| `c = (a * 2.0 + b) / 3.0` | 3.7 | 2.6 | 1.6 | 16.0 | 5.8 | 1.7 |
| `c = a ** 2` | 0.8 | 0.8 | 1.0 | 4.8 | 2.4 | 1.0 |
| `s += (a > b).sum()` | 4.4 | 2.5 | 1.1 | 15.3 | 5.5 | 1.0 |
| `c = np.maximum(a, b)` | 1.0 | 1.0 | 1.0 | 15.0 | 4.6 | 1.0 |
| `c = np.where(m, a, b)` | 0.9 | 0.9 | 2.6 | 11.4 | 5.9 | 3.4 |
| `c = np.exp(a)` | 0.9 | 0.9 | 1.0 | 1.0 | 1.0 | 1.0 |
| `s += a.sum()` | 2.2 | 1.9 | 1.1 | 19.7 | 9.3 | 1.1 |
| `s += a.std()` | 0.9 | 0.9 | 0.9 | 0.9 | 0.9 | 1.0 |
| `s += np.linalg.norm(a)` | 0.9 | 0.9 | 1.0 | 1.0 | 1.0 | 1.0 |
| `s += a @ b` | 0.7 | 0.7 | 1.0 | 1.0 | 1.0 | 1.0 |
| `c = A.sum(axis=0)` | 0.9 | 1.0 | 1.0 | 0.9 | 1.0 | 1.0 |
| `c = a[m]` | 0.7 | 0.8 | 1.0 | 1.2 | 1.0 | 1.0 |
| `a += b` | 0.8 | 0.8 | 1.0 | 2.9 | 1.7 | 1.0 |
| `a *= 1.0` | 0.9 | 0.9 | 1.0 | 6.4 | 3.3 | 1.0 |
| `a[1:] = 0.5` | 0.8 | 0.9 | 2.8 | 1.7 | 1.7 | 4.0 |
| `a[:] = b` | 0.8 | 0.9 | 0.9 | 4.1 | 2.4 | 1.0 |
| `a[1:] = a[:-1]` | 0.9 | 0.9 | 1.0 | 0.9 | 1.3 | 1.0 |
| `a[m] = 0.5` | 0.9 | 0.9 | 4.9 | 15.0 | 10.7 | 4.3 |
| `A[i] = b` | 0.8 | 0.8 | 0.9 | 0.8 | 0.7 | 1.0 |
| `A[i, :] /= 1.5` | 0.9 | 0.9 | 1.0 | 1.8 | 1.7 | 1.0 |
| `s += A[i, :].sum()` | 1.3 | 1.1 | 1.0 | 1.9 | 1.8 | 1.1 |
| `A[:, 0] = 1.0` | 0.8 | 0.8 | 0.9 | 1.5 | 1.0 | 1.0 |
| `s += ((a - b) ** 2).sum()` | 3.9 | 2.8 | 1.7 | 15.9 | 5.7 | 1.7 |
