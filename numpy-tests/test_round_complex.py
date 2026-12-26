# np.round and np.around of complex values: each part is rounded, as NumPy 2.5.1.
import numpy as np

z = np.array([1.2345 + 2.3456j, -3.14159 - 9.99999j, complex(np.nan, 2.5), complex(-0.4, np.inf)])
for d in (0, 1, 2, 3, -1):
    print(d, np.round(z, d), np.around(z, d), z.round(d))
print(np.round(z.astype(np.complex64), 2), np.round(z.astype(np.complex64), 2).dtype)
print(np.round(z.reshape(2, 2).T, 1), np.round(z[::-2], 1))
print(np.round(np.array(1.25 - 0.75j), 1), np.round(np.array([], complex), 1), np.round(np.complex128(2.5 + 3.5j)))
