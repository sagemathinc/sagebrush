# Audit B1532 (slices) as CPython 3.14.10: slice hash and comparisons (3.12+), deletion converting the slice before
# reading the length, array deletion moving stored bits, memoryview deletion refused, and a call site that cached
# list's or tuple's method never taking it for a subclass's instance. test/slice-audit.test.ts; the .out is CPython's.
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
show("1 hash", lambda: (hash(slice(0, 0, 1)), hash(slice(1, 2)) == hash(slice(1, 2)), hash(slice(None)) == hash(slice(None, None, None))))
show("1 unhashable", lambda: hash(slice([])))
show("2 eq", lambda: (slice(1) == slice(1), {slice(1): 7}.get(slice(1)), slice(1, 2) < slice(1, 3), slice(1) != slice(2), slice(1, 2, 3) == slice(1, 2, 3)))
class St:
    def __init__(self, a): self.a = a
    def __index__(self): self.a.append(1); return -2
def t3():
    a = [0]; del a[::St(a)]; return a
show("3 list del", t3)
from array import array
class S4:
    def __init__(self, a): self.a = a
    def __index__(self): self.a[1] = 9; return 0
def t4():
    a = array('i', [0, 1]); del a[S4(a)::2]; return a.tolist()
show("4 array del", t4)
def t5():
    a = array('f'); a.frombytes(bytes.fromhex('000000000100807f')); del a[::2]
    b = array('d'); b.frombytes(bytes.fromhex('0000000000000000' + '0100000000000ff07f'[:16])); del b[::2]
    return a.tobytes().hex(), b.tobytes().hex()
show("5 nan bits", t5)
# (P1 #6, a live memoryview pinning the size: proposed as a deviation, not in this file)
class L(list):
    def __delitem__(self, k): return 'override'
def f7(a): return a.__delitem__(slice(None, None, 2))
def t7():
    b = [0]; r1 = f7(b); a = L([1]); r2 = f7(a); return r1, b, r2, list(a)
show("7 subclass", t7)
def t9():
    v = memoryview(b'x'); v.release(); del v[::2]
show("9 released", t9)
show("13 tuple del", lambda: exec("a = ()\ndel a[::2]"))
class LA(list):
    def append(self, x): return 'mine'
    def __len__(self): return 99
def fa(a): return a.append(1), len(a)
show("7 cached site", lambda: (fa([0]), fa(LA([0])), fa([0])))
class TC(tuple):
    def count(self, x): return 'tc'
def gc(t): return t.count(1)
show("7 cached tuple site", lambda: (gc((1,)), gc(TC((1,)))))
