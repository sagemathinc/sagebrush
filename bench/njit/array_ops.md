# Single operations on whole arrays

Made by `node dist/src/cli.js bench/njit/array_ops.py` on the same machine. Each cell: how many times faster a marked function is than an unmarked one that does the operation once, or 20 times in a loop, on rows of 3, 100 and 10,000 elements. Below 1 for a single operation on a few elements is the cost of the call itself, a fraction of a microsecond.

| operation | once, 3 | once, 100 | once, 10000 | loop, 3 | loop, 100 | loop, 10000 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| `c = a + b` | 0.9 | 0.9 | 1.0 | 5.4 | 2.4 | 1.0 |
| `c = (a * 2.0 + b) / 3.0` | 3.4 | 2.5 | 1.6 | 16.5 | 5.7 | 1.7 |
| `c = a ** 2` | 0.7 | 0.8 | 1.0 | 4.8 | 2.5 | 1.0 |
| `s += (a > b).sum()` | 4.5 | 2.6 | 1.1 | 16.2 | 5.6 | 1.0 |
| `c = np.maximum(a, b)` | 0.9 | 0.9 | 1.0 | 16.3 | 4.7 | 1.0 |
| `c = np.where(m, a, b)` | 0.9 | 0.9 | 3.1 | 12.0 | 5.6 | 3.4 |
| `c = np.exp(a)` | 0.9 | 0.9 | 1.0 | 1.1 | 1.1 | 1.0 |
| `s += a.sum()` | 2.0 | 1.9 | 1.0 | 19.0 | 8.7 | 1.1 |
| `s += np.linalg.norm(a)` | 0.9 | 0.9 | 1.0 | 1.0 | 1.0 | 1.0 |
| `s += a @ b` | 0.8 | 0.8 | 1.0 | 1.1 | 1.0 | 1.0 |
| `c = A.sum(axis=0)` | 0.9 | 1.0 | 1.0 | 1.0 | 1.0 | 1.0 |
| `c = a[m]` | 0.7 | 0.9 | 1.0 | 1.1 | 1.0 | 1.0 |
| `a += b` | 0.8 | 0.8 | 1.0 | 2.9 | 1.7 | 1.0 |
| `a *= 1.0` | 0.8 | 0.9 | 1.0 | 6.4 | 3.2 | 1.0 |
| `a[1:] = 0.5` | 0.9 | 0.9 | 2.8 | 1.7 | 1.7 | 4.1 |
| `a[:] = b` | 0.8 | 0.8 | 1.0 | 4.1 | 2.8 | 1.0 |
| `a[1:] = a[:-1]` | 0.9 | 0.9 | 1.0 | 1.0 | 1.3 | 1.0 |
| `a[m] = 0.5` | 1.0 | 1.0 | 4.7 | 15.1 | 10.0 | 4.0 |
| `A[i] = b` | 0.9 | 0.9 | 0.9 | 0.9 | 0.8 | 1.0 |
| `A[i, :] /= 1.5` | 1.0 | 0.9 | 1.0 | 1.8 | 1.7 | 1.0 |
| `s += A[i, :].sum()` | 1.2 | 1.1 | 1.0 | 1.9 | 1.8 | 1.1 |
| `A[:, 0] = 1.0` | 0.9 | 0.9 | 0.9 | 1.5 | 1.0 | 1.1 |
| `s += ((a - b) ** 2).sum()` | 3.9 | 2.9 | 1.7 | 15.1 | 5.7 | 1.7 |
