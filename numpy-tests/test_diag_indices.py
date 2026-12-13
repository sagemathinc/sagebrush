# diag_indices and diag_indices_from: index tuples, their use in reads and writes, and the errors
import numpy as np

print(np.diag_indices(4))
print(np.diag_indices(3, 3))
print(np.diag_indices(0))
print(np.diag_indices(2, 1))
a = np.arange(16.0).reshape(4, 4)
a[np.diag_indices(4)] = 0
print(a)
b = np.arange(27).reshape(3, 3, 3)
print(b[np.diag_indices_from(b)])
print(np.diag_indices_from(np.ones((2, 2))))
for bad in [np.zeros(3), np.zeros((2, 3)), np.zeros((2, 2, 3))]:
    try:
        np.diag_indices_from(bad)
    except ValueError as e:
        print("ValueError:", e)
