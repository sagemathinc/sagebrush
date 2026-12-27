# MATLAB mode's object arrays grown (#2326): what resize_array admits before it makes anything, recorded through
# _admit_objects with a stand-in class, so nothing is refused or allocated.  Run by
# test/matlab-classdef-arrays.test.ts; each check prints one "ok ..." line.
import _matlab as M
import _matlab_classdef as C


class Cls:
    indexing = ()  # (no subsref or subsasgn of its own)
    name = "Stand"
    handle = False
    enums = ()


cls = Cls()
dflt = M.Obj(cls, {"a": 1.0, "b": M._empty_double()})
C.default_object = lambda c: M.cp(dflt)
seen = []
C._admit_objects = lambda need, n, c: seen.append((need, n))

# a 1-by-3 array grown to 1-by-5: the gap's 2 copies, and 24 bytes for each of the 5 slots
cur = M.ObjArr(cls, [M.cp(dflt) for _ in range(3)], (1, 3))
r = C.resize_array(cur, (1, 3), (1, 5), 5)
assert len(r.a) == 5 and seen == [(2 * C._object_bytes(dflt) + 24 * 5, 5)], seen
print("ok growth admits the gap's copies and the whole array's list and positions")

# no gap (nothing new to make): nothing admitted
seen.clear()
C.resize_array(M.ObjArr(cls, [M.cp(dflt) for _ in range(4)], (2, 2)), (2, 2), (2, 2), 4)
assert seen == [], seen
print("ok no gap, nothing admitted")

# an object inside a cell or a struct is copied whole, so it is charged whole: at least its own cost, at any depth
np = M.np
inner = M.Obj(cls, {"m": np.zeros((128, 128))})
direct = C._object_bytes(inner)
assert direct >= 128 * 128 * 8, direct
in_cell = C._object_bytes(M.Obj(cls, {"c": M.Cell([inner], (1, 1))}))
in_struct = C._object_bytes(M.Obj(cls, {"s": M.Struct([{"f": inner}], (1, 1), ["f"])}))
deep = C._object_bytes(M.Obj(cls, {"c": M.Cell([M.Struct([{"f": M.Cell([inner], (1, 1))}], (1, 1), ["f"])], (1, 1))}))
assert in_cell >= direct and in_struct >= direct and deep >= direct, (direct, in_cell, in_struct, deep)
print("ok an object in a cell, a struct, or both, is charged at least its own cost")

# a repeated index of an object holding one in a cell is refused under a small budget, as its copies' payload is
budget = 10000
def admit(need, n, c):
    if need > budget:
        raise MemoryError("refused %d" % need)
C._admit_objects = admit
outer = M.ObjArr(cls, [M.Obj(cls, {"c": M.Cell([inner], (1, 1))})], (1, 1))
try:
    C.admit_copies(outer, np.zeros(4, dtype=np.int64))
    raise AssertionError("admitted")
except MemoryError as e:
    assert int(str(e).split()[-1]) >= 4 * 128 * 128 * 8, e
print("ok a repeated index of objects holding objects in containers is refused under a small budget")

# a repeated index that makes no more elements than the array has: one large element selected twice of a 1-by-2
# array whose other element is small is still charged at its copies' cost, and refused under the small budget
small = M.Obj(cls, {"m": 1.0})
mixed = M.ObjArr(cls, [small, inner], (1, 2))
try:
    M.index(mixed, [np.array([[2.0, 2.0]])])
    raise AssertionError("admitted")
except MemoryError as e:
    assert int(str(e).split()[-1]) >= 2 * 128 * 128 * 8, e
assert type(M.index(mixed, [1.0])) is M.Obj
print("ok a repeated index is charged at the selected copies' cost, not by the element count")

# repmat of objects: each copy admitted at its cost before any is made
try:
    M.repmat_(M.ObjArr(cls, [inner], (1, 1)), 2.0, 2.0)
    raise AssertionError("admitted")
except MemoryError as e:
    assert int(str(e).split()[-1]) >= 4 * 128 * 128 * 8, e
assert len(M.repmat_(M.ObjArr(cls, [small, small], (1, 2)), 1.0, 2.0).a) == 4
print("ok repmat's copies are admitted at their cost")

# a broadcast assignment, arr(1:4) = obj: each target's copy admitted before any is made
target = M.ObjArr(cls, [M.cp(small) for _ in range(4)], (1, 4))
try:
    C.assign_array(target, np.arange(4, dtype=np.int64), inner, 1)
    raise AssertionError("admitted")
except MemoryError as e:
    assert int(str(e).split()[-1]) >= 4 * 128 * 128 * 8, e
assert all(o is not inner for o in target.a)
C.assign_array(target, np.arange(4, dtype=np.int64), small, 1)
print("ok a broadcast assignment's copies are admitted at their cost")
