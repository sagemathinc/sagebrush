"""A packed GF(p) matrix under threads (CPython only; pyjs has one thread):

- an entry set while another thread makes the rows from the words is kept,
  whichever thread makes them (they are made once, under a lock, and the
  words are never written);
- two threads reading the rows at once get the same rows object;
- a matrix built from ints over a huge composite modulus is made without
  testing the modulus for primality (well under a second).

    python engine/py/test_ffmat_packed_threads.py
"""
import sys
import time

# (pyjs runs one thread: its threading module can't start one)
if sys.implementation.name == "pyjs":
    print("test_ffmat_packed_threads: skipped (no threads in this runtime)")
    sys.exit(0)
import threading

try:
    import sagebrush.sage  # noqa: F401  (the native wheel: the Sage layer's names)
except ImportError:
    pass
import sage_all as S

F = S.GF(7)
for trial in range(5):
    A = S.matrix(F, 500, 500, [0] * 250000)
    t = threading.Thread(target=A.list)
    t.start()
    time.sleep(0.005 * trial)
    A[0, 0] = 5
    t.join()
    assert int(A[0, 0]) == 5, (trial, A[0, 0])
    assert A.list()[0] == 5

B = S.matrix(F, 300, 300, [1] * 90000)
seen = []
ts = [threading.Thread(target=lambda: seen.append(B._rows)) for _ in range(4)]
for t in ts:
    t.start()
for t in ts:
    t.join()
assert all(r is seen[0] for r in seen), "the rows were made more than once"

R = S.Zmod(2 ** 16384 + 1)
t0 = time.perf_counter()
M = S.matrix(R, 1, 1, [1])
assert int(M[0, 0]) == 1 and M.nrows() == 1
assert time.perf_counter() - t0 < 1.0, "a huge modulus was tested for primality"

print("test_ffmat_packed_threads: ok")
