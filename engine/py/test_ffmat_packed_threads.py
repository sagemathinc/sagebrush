"""A packed GF(p) matrix under threads (CPython only; pyjs has one thread):

- an entry set while another thread makes the rows from the words is kept,
  whichever thread makes them (they are made once, under a lock, and the
  words are never written);
- two threads reading the rows at once get the same rows object;
- a GF(2) product running during a write doesn't leave the old entries
  packed for later products;
- a matrix built from ints over a huge composite modulus is made without
  testing the modulus for primality (well under a second);
- the rows made from the words are refused past the one-matrix budget,
  the matrix left packed.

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

# products in one thread while another writes a column: afterwards the
# products use the final entries, not a copy packed halfway
G = S.GF(2)
one = S.identity_matrix(G, 16)
for trial in range(5):
    M = S.matrix(G, 20000, 16, [(i * i // 3 + trial) % 3 % 2 for i in range(320000)])
    done = []

    def multiply():
        while not done:
            M * one
    t = threading.Thread(target=multiply)
    t.start()
    time.sleep(0.02)
    M.add_multiple_of_column(0, 8, 1)
    done.append(1)
    t.join()
    assert (M * one).list() == M.list(), "a product used entries from before a write"

R = S.Zmod(2 ** 16384 + 1)
t0 = time.perf_counter()
M = S.matrix(R, 1, 1, [1])
assert int(M[0, 0]) == 1 and M.nrows() == 1
assert time.perf_counter() - t0 < 1.0, "a huge modulus was tested for primality"

# the rows made from the words are checked against the one-matrix budget
# first (the words were admitted at 8 bytes an entry): a refusal leaves the
# matrix packed and whole
import _sage_ffmat as FM
W = S.matrix(F, 200, 200, [3] * 40000)
saved = FM._heap_limit
FM._heap_limit = lambda: FM._HEAP_SHARE * 40000 * FM._entry_cost(F) - 1
try:
    W.list()
    raise AssertionError("the rows were made past the budget")
except MemoryError:
    pass
finally:
    FM._heap_limit = saved
assert W._rows_ is None and W._w is not None
assert W.list()[:2] == [3, 3] and W._w is None

print("test_ffmat_packed_threads: ok")
