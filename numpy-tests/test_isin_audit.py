# isin as NumPy 2.5's _isin: the table, loop (an object's own ==/!=) and sort paths, kind=, assume_unique's truth, empty masks
import numpy as np
class I(int):
    def __ne__(self, other):
        return True
def s(f):
    try:
        r = f()
        print(r.tolist(), r.dtype, r.shape)
    except Exception as e:
        print(type(e).__name__, e)
s(lambda: np.isin(np.array([1], "u1"), np.array([I(1)], object), invert=True))
s(lambda: np.isin(np.array([1], "i1"), {1}, invert=True))
s(lambda: np.isin(np.array([1], "i1"), np.array([1,2,3,4,5,6,7,8,9,255], "u2"), assume_unique=np.array([True, False]), invert=True))
s(lambda: np.isin(np.empty((0, 1), "i1"), np.uint8(0), invert=True))
print(np.isin(np.empty((0, 1), "i1"), np.uint8(0), invert=True).strides)
s(lambda: np.isin([1, 2, 3, 300], [2, 300], kind='table'))
s(lambda: np.isin([1.5, np.nan, 2.0], [np.nan, 2.0]))
s(lambda: np.isin([1.5, 2.0, 3.0] * 20, [2.0, 9.0, 1.5] * 3, invert=True))
s(lambda: np.isin([[1, 2], [3, 4]], [4, 1]))
s(lambda: np.isin([1, 2], [1.0], kind='table'))
s(lambda: np.isin([1, 2], [1], kind='bogus'))
s(lambda: np.isin([True, False], [True]))
s(lambda: np.isin(np.array([0, 2**62], 'i8'), np.array([-2**62, 2**62], 'i8')))
s(lambda: np.isin(np.array([0, 2**62], 'i8'), np.array([-2**63, 2**62], 'i8'), kind='table'))
s(lambda: np.isin(['a', 'b'], ['b', 'c']))
s(lambda: np.isin(np.arange(50) % 7, [3, 5, 100] * 30, assume_unique=True))
# the loop path compares the original Python objects: a NumPy scalar operand is the Python value its cast to object
# gives (np.int64(1) an int), whichever side holds the objects, an __eq__ returning NotImplemented or an array
class IntOne:
    def __hash__(self):
        return hash(1)
    def __eq__(self, other):
        return type(other) is int and other == 1
class FloatHalf:
    __hash__ = object.__hash__
    def __eq__(self, other):
        return type(other) is float and other == 0.5
class StrA:
    __hash__ = object.__hash__
    def __eq__(self, other):
        return type(other) is str and other == 'a'
class BoolT:
    __hash__ = object.__hash__
    def __eq__(self, other):
        return type(other) is bool
    def __ne__(self, other):
        return type(other) is not bool
class NI:
    __hash__ = object.__hash__
    def __eq__(self, other):
        return NotImplemented
    def __ne__(self, other):
        return NotImplemented
class ArrEq:
    __hash__ = object.__hash__
    def __eq__(self, other):
        return np.array([True, False])
    def __ne__(self, other):
        return np.array([True])
o = lambda *v: np.array(list(v), dtype=object)
for inv in (False, True):
    s(lambda: np.isin(o(IntOne()), [1], invert=inv))
    s(lambda: np.isin(o(IntOne()), np.array([1], 'u1'), invert=inv))
    s(lambda: np.isin(o(IntOne()), [1.0], invert=inv))
    s(lambda: np.isin(o(IntOne(), 1), [1, 2], invert=inv))
    s(lambda: np.isin(np.array([1, 2], 'i4'), o(IntOne()), invert=inv))
    s(lambda: np.isin(o(FloatHalf()), np.array([0.5], 'f4'), invert=inv))
    s(lambda: np.isin(o(FloatHalf()), [0.5] * 30, invert=inv))
    s(lambda: np.isin(o(StrA()), np.array(['a', 'b']), invert=inv))
    s(lambda: np.isin(o(BoolT()), np.array([False]), invert=inv))
    s(lambda: np.isin(o(NI()), o(NI()), invert=inv))
    s(lambda: np.isin(o(ArrEq()), [1], invert=inv))
    s(lambda: np.isin(o(1, 'a', None), [None, 'a'], invert=inv))
    s(lambda: np.isin(['1', '2.0', 'x'], [1, 2.0] * 20, invert=inv))
    s(lambda: np.isin([1, 2, 3], ['1', 'x'] * 20, invert=inv))
print(np.array([IntOne()], object) == np.int64(1), np.str_('a') == o(StrA()))
# invert by its truth only: in the table and loop paths `if invert`, in the sort path the flag concatenated (an object
# or string flag making an object or string array, cast back to bool)
for inv in (None, 0, 1, np.False_, np.True_, 2.5, float('nan'), 1j, '', 'x', 'False', np.array(0), np.array([True]),
            np.array([1, 0]), [], [0], np.int8(3), object()):
    print(type(inv).__name__)
    s(lambda: np.isin([20.0], list(range(10)), invert=inv))
    s(lambda: np.isin([3.0, 20.0, 5.0, 5.0], list(range(40)), invert=inv))
    s(lambda: np.isin([3.0, 20.0, 5.0, 5.0], list(range(40)), invert=inv, assume_unique=True))
    s(lambda: np.isin(['a'], ['b'] * 12, invert=inv))
    s(lambda: np.isin([20, 3], list(range(10)), invert=inv))
    s(lambda: np.isin([20, 3], [], invert=inv))
    s(lambda: np.isin(o(20, 3), [3], invert=inv))
s(lambda: np.concatenate((np.array([True]), [None])))
s(lambda: np.concatenate((np.array([1.5]), [None, 1])))
def put(v):
    r = np.zeros(3, bool)
    r[[2, 0, 1]] = v
    return r
s(lambda: put(o(None, 1, 'a')))
s(lambda: put(np.array(['', 'a', 'False'])))
# concatenate converts each operand once: a sequence's __array__ is called once, as NumPy's
batches = iter([1, 2])
class Batch(list):
    def __array__(self, dtype=None, copy=None):
        return np.array([next(batches)], dtype=dtype)
s(lambda: np.concatenate((Batch(), [3])))
calls = []
class Counted(list):
    def __array__(self, dtype=None, copy=None):
        calls.append(1)
        return np.array([5.5], dtype=dtype)
for args in (lambda: ((Counted(), [3]),), lambda: (([Counted()], [[3]]),), lambda: ((Counted(), np.array([1, 2])),),
             lambda: ((Counted(), Counted()), None)):
    calls.clear()
    s(lambda: np.concatenate(*args()))
    print(len(calls))
s(lambda: np.concatenate(([1, 2], [3.5])))
s(lambda: np.concatenate(([True], [2])))
s(lambda: np.concatenate(([[1, 2]], [[3, 4]]), axis=1))

# The sort path assigns object and string flags through an index array. Shape and
# bounds errors precede conversion, and empty selections never cast the value.
def put_int(key, values):
    r = np.zeros(2, dtype=int)
    r[key] = values
    return r
for values in (o(None), np.array(['bad'])):
    s(lambda: put_int(slice(None), np.repeat(values, 3)))
    s(lambda: put_int([8], np.repeat(values, 3)))
    s(lambda: put_int([8], values))
    s(lambda: put_int([False, False], values))
    s(lambda: put_int(slice(0, 0), values))
s(lambda: put_int([1, 0], np.array(['4', '7'])))
s(lambda: put_int(slice(None), o(4, 7)))
