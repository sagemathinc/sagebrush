# The kernel's log (array paths: np.log's vector loop and the legacy
# exponential's -log(1 - u)) rounds as glibc's x86-64 FMA build near halfway
# cases, as the scalar path does.
import numpy as np

x = float.fromhex("0x1.56b3b63a0ef03p-1")
print(repr(np.log(x)))
print(repr(np.log(np.full(4096, x))[-1]))
print(repr(np.log(np.full(4097, x))[-1]))
r = np.random.RandomState(42)
print(repr(r.standard_exponential(568248)[-1]))
print(repr(r.random()))
