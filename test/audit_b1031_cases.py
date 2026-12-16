"""Regression cases for the published Python findings in audit B1031."""
import sys
import _operator
from array import array
from functools import reduce
import operator
import zlib

sys.tracebacklimit = 0
selected = sys.argv[1:]


def row(number, label, call):
    if selected and str(number) not in selected:
        return
    try:
        value = repr(call())
    except Exception as exc:
        value = type(exc).__name__ + ": " + str(exc)
    print(str(number) + " " + label + " " + value)


class Frozen(frozenset):
    __hash__ = None


class HashSet(set):
    def __hash__(self):
        return 2**63 - 1


class CustomBytes(bytes):
    def __add__(self, other):
        return 8


class ReflectedBytes(bytes):
    def __radd__(self, other):
        return 9


class IntSubclass(int):
    pass


class Index:
    def __index__(self):
        return 2


class IntSubclassWithNew(int):
    def __new__(cls, value):
        return int.__new__(cls, value)


class BadHint:
    def __iter__(self):
        return iter(())

    def __len__(self):
        raise ValueError("hint")


class DictSubclass(dict):
    def __iter__(self):
        return iter(())

    def keys(self):
        return ["x"]

    def __getitem__(self, key):
        return 2


class DictInheritedIter(dict):
    def keys(self):
        raise RuntimeError("unused")


class Key(str):
    pass


class KeysProperty:
    @property
    def keys(self):
        return lambda: ["x"]

    def __getitem__(self, key):
        return 2


class LookupErrorMapping:
    def keys(self):
        return ["x"]

    def __getitem__(self, key):
        raise ValueError("lookup")


def count(*args):
    return len(args)


def keyword(x):
    return x


def inplace_repeat(value, sequence):
    value *= sequence
    return value


def star_order(mixed=False):
    events = []

    class Star:
        def __iter__(self):
            events.append("iter")
            return iter(())

    def kwargs():
        events.append("kw")
        return {}

    def collect(*args, **kw):
        return events

    if mixed:
        return collect(0, *Star(), **kwargs())
    return collect(*Star(), **kwargs())


def discard_set_key():
    s = {frozenset({1})}
    s.discard({1})
    return len(s)


def intersect_update():
    s = {0}
    s.intersection_update([0, []])
    return s


def released_hash():
    view = memoryview(b"a")
    old = hash(view)
    view.release()
    return hash(view) == old


def released_without_hash():
    view = memoryview(b"a")
    view.release()
    return hash(view)


row(1, "unhashable-field", lambda: len({slice([])}))
row(1, "equal-fields", lambda: len({slice(1), slice(1)}))
row(1, "exact-hash", lambda: hash(slice(1, 2, 3)))
row(2, "nonbyte-format", lambda: len({memoryview(b"1234").cast("I")}))
row(2, "byte-format", lambda: hash(memoryview(b"a").cast("b")) == hash(b"a"))
row(2, "readonly-mutable-exporter", lambda: hash(memoryview(bytearray(b"a")).toreadonly()))
row(3, "disabled-hash", lambda: hash(Frozen()))
row(3, "disabled-key", lambda: len({Frozen()}))
row(4, "wide-hash", lambda: hash(HashSet()) == 2**63 - 1)
row(5, "excess-positional", lambda: dict.fromkeys((), 0, 1))
row(5, "missing-positional", lambda: dict.fromkeys())
row(5, "valid", lambda: dict.fromkeys(("x",), 2))
row(5, "subclass", lambda: type(DictSubclass.fromkeys("x")).__name__)
row(6, "signed-positional", lambda: int.from_bytes(b"x", "big", False))
row(6, "signed-keyword", lambda: int.from_bytes(b"\xff", "big", signed=True))
row(6, "missing-bytes", lambda: int.from_bytes())
row(7, "direct-object-init", lambda: object.__init__(object(), 1))
row(7, "keyword-object-init", lambda: object.__init__(object(), value=1))
row(7, "custom-new", lambda: object.__init__(IntSubclassWithNew(1), 1))
row(8, "none-base", lambda: int("10", None))
row(8, "index-base", lambda: int("10", Index()))
row(8, "huge-base", lambda: int("10", 2**80))
row(9, "invalid-spec", lambda: format(1, 0))
row(9, "str-subclass-spec", lambda: format(1, Key("03")))
row(10, "unused-bytes", lambda: b"x" % b"x")
row(10, "unused-tuple", lambda: b"x" % (1,))
row(10, "empty-tuple", lambda: b"x" % ())
row(10, "mapping", lambda: b"%(x)s" % {b"x": b"y"})
row(11, "left-override", lambda: CustomBytes() + b"")
row(11, "right-override", lambda: b"" + ReflectedBytes())
row(11, "native-concat", lambda: b"x" + bytearray(b"y"))
row(12, "bool", lambda: bool(NotImplemented))
row(12, "unary-not", lambda: not NotImplemented)
row(13, "inplace-subclass", lambda: inplace_repeat(IntSubclass(2), []))
row(13, "inplace-int", lambda: inplace_repeat(2, [1]))
row(13, "ordinary-repeat", lambda: IntSubclass(2) * [1])
row(14, "mixed-length-hint", lambda: count(0, *BadHint()))
row(14, "sole-no-hint", lambda: count(*BadHint()))
row(15, "deferred-iterator", star_order)
row(15, "mixed-iterator", lambda: star_order(True))
row(16, "dict-subclass-protocol", lambda: dict(**DictSubclass()))
row(16, "inherited-iterator", lambda: dict(**DictInheritedIter(x=2)))
row(17, "invalid-callable", lambda: type(iter([], None)).__name__)
row(17, "callable", lambda: list(iter(lambda: 1, 1)))
row(18, "plain-object", lambda: vars(object()))
row(18, "user-instance", lambda: vars(KeysProperty()))
row(19, "add-keywords", lambda: operator.add(a=1, b=2))
row(19, "shim-add-keywords", lambda: _operator.add(a=1, b=2))
row(19, "add-positional", lambda: operator.add(1, 2))
row(19, "call-forwards-keywords", lambda: operator.call(keyword, x=2))
row(20, "reduce-keywords", lambda: reduce(function=operator.add, sequence=[1]))
row(20, "initial-keyword", lambda: reduce(operator.add, [1, 2], initial=3))
row(21, "invalid-wbits", lambda: len(zlib.compress(b"x", 0, b"x")))
row(21, "invalid-level", lambda: zlib.compress(b"x", -2))
row(21, "index-arguments", lambda: zlib.decompress(zlib.compress(b"x", Index(), wbits=15)))
row(22, "ellipsis", lambda: len(memoryview(b"x")[...]))
row(22, "ordinary-slice", lambda: memoryview(b"abc")[1:].tobytes())
row(23, "set-lookup", lambda: {1} in {frozenset({1})})
row(23, "set-miss", lambda: {2} in {frozenset({1})})
row(23, "set-discard", discard_set_key)
row(24, "stops-after-match", lambda: {0}.intersection([0, []]))
row(24, "unhashable-before-match", lambda: {0}.intersection([[], 0]))
row(24, "update-stops-after-match", intersect_update)
row(25, "cached-after-release", released_hash)
row(25, "uncached-after-release", released_without_hash)
row(26, "str-subclass-key", lambda: keyword(**{Key("x"): 1}))
row(26, "invalid-key", lambda: keyword(**{0: 1}))
row(27, "keys-property", lambda: dict(**KeysProperty()))
row(28, "lookup-precedes-later-keyword", lambda: dict(**LookupErrorMapping(), x=1))
row(28, "earlier-keyword-precedes-lookup", lambda: dict(x=1, **LookupErrorMapping()))
row(29, "bytes", lambda: float(b"1"))
row(29, "bytearray", lambda: float(bytearray(b" 1.25 ")))
row(29, "buffer", lambda: float(memoryview(b"-0.5")))
row(29, "non-ascii-bytes", lambda: float(b"\xa01"))
row(30, "custom-index", lambda: array("b", [1]) * Index())
row(30, "reversed-index", lambda: Index() * array("b", [1]))
row(30, "inplace-index", lambda: inplace_repeat(array("b", [1]), Index()))
row(30, "no-index", lambda: array("b", [1]) * None)
row(31, "keyword-start", lambda: sum([], start=1))
row(31, "positional-only-iterable", lambda: sum(iterable=[]))
row(34, "keyword-shape", lambda: memoryview(b"x").cast("B", shape=[1]).shape)
row(34, "keyword-format", lambda: memoryview(b"x").cast(format="B", shape=(1,)).shape)
row(34, "mismatched-shape", lambda: memoryview(b"x").cast("B", shape=[2]).shape)
row(38, "missing-iterable", lambda: sorted(key=None))
row(38, "valid-keyword", lambda: sorted([1, 2], reverse=True))
row(40, "large-classmethod-call", lambda: dict.fromkeys(*(0,) * 262144))


# Review round: the rows each fix of the first review pins (CPython 3.14.10).
class NoHash(frozenset):
    __hash__ = None


class BadStar:
    def __iter__(self):
        raise ValueError("star iteration")


class NativeIterDict(dict):
    __iter__ = dict.__iter__

    def keys(self):
        return ["extra"]

    def __getitem__(self, key):
        return "override"


class ByteMap(dict):
    def __getitem__(self, key):
        return b"byte-key" if isinstance(key, bytes) else "str-key"


class Export:
    def __buffer__(self, flags):
        return memoryview(b"2.5")


class Export2:
    def __buffer__(self, flags):
        return memoryview(b"x2.5")


class OwnInit:
    def __init__(self, *args):
        super().__init__(*args)


class NoInit:
    pass


def anything(*args, **kwargs):
    return args, kwargs


def key_types(**kwargs):
    return [type(k).__name__ for k in kwargs]


def intersect_update_error():
    s = {1, 2}
    try:
        s.intersection_update([1], [None, []])
    except TypeError as e:
        return s, str(e)


zero_dim = memoryview(b"x").cast("B", shape=[])
row("r1", "frozenset-of-unhashable-subclass", lambda: (type(frozenset(NoHash([1]))).__name__, hash(frozenset(NoHash([1]))) == hash(frozenset([1]))))
row("r2", "star-iteration-before-key-check", lambda: anything(*BadStar(), **{1: 2}))
row("r2", "key-check-after-star", lambda: anything(*[1], **{1: 2}))
row("r2", "duplicate-before-star", lambda: anything(*BadStar(), **{"a": 1}, **{"a": 2}))
row("r3", "native-iter-dict-subclass", lambda: anything(**NativeIterDict(x=5))[1])
row("r3", "native-iter-dict-update", lambda: dict(NativeIterDict(x=5)))
row("r4", "str-subclass-key-kept", lambda: key_types(**{Key("x"): 1}))
row("r4", "mixed-keys", lambda: key_types(x=1, **{Key("y"): 1}))
row("r6", "two-non-byte-formats", lambda: memoryview(array("I", [1])).cast("f", shape=[1]))
row("r6", "two-non-byte-formats-no-shape", lambda: memoryview(array("I", [1])).cast("f"))
row("r6", "through-bytes", lambda: memoryview(array("I", [1])).cast("B").cast("f").tolist())
row("r7", "zero-in-shape", lambda: memoryview(b"").cast("B", shape=[0]))
row("r7", "zero-dim", lambda: (zero_dim.ndim, zero_dim.shape, zero_dim.strides, zero_dim.nbytes, zero_dim.tolist(), zero_dim[()], zero_dim.tobytes()))
row("r7", "zero-dim-len", lambda: len(zero_dim))
row("r7", "zero-dim-index", lambda: zero_dim[0])
row("r7", "zero-dim-iter", lambda: list(zero_dim))
row("r7", "zero-dim-ellipsis", lambda: zero_dim[...] is zero_dim)
row("r7", "zero-dim-equal", lambda: (zero_dim == memoryview(b"x").cast("B", shape=[]), zero_dim == memoryview(b"x")))
row("r7", "zero-dim-hash", lambda: hash(zero_dim) == hash(b"x"))
row("r7", "zero-dim-size", lambda: memoryview(b"xy").cast("B", shape=[]))
row("r7", "negative-dim", lambda: memoryview(b"xy").cast("B", shape=[-1]))
row("r7", "float-dim", lambda: memoryview(b"xy").cast("B", shape=[2.0]))
row("r7", "zero-dim-from-int", lambda: memoryview(array("i", [1])).cast("B", shape=[]))
row("r8", "strided-input", lambda: zlib.compress(memoryview(b"abc")[::2]))
row("r9", "bytes-format-dict-subclass", lambda: b"%(name)s" % ByteMap())
row("r9", "str-format-dict-subclass", lambda: "%(name)s" % ByteMap())
row("r10", "buffer-exporter", lambda: float(Export()))
def float_bad_buffer():
    try:
        float(Export2())
    except ValueError as e:
        return str(e).startswith("could not convert string to float: <__main__.Export2 object at ")


row("r10", "buffer-exporter-bad-text", float_bad_buffer)
row("r11", "four-arguments", lambda: int.from_bytes(b"x", "big", False, signed=True))
row("r11", "three-positional", lambda: int.from_bytes(b"x", "big", False))
row("r11", "four-with-keywords", lambda: int.from_bytes(b"x", "big", signed=True, byteorder="big"))
row("r12", "intersection-update-error", intersect_update_error)
row("t1", "object-init-overridden", lambda: OwnInit(1))
row("t1", "object-init-plain-class", lambda: object.__init__(NoInit(), 1))
row("t1", "object-new-plain-class", lambda: NoInit(1))
row("t2", "unhashable-array-exporter", lambda: hash(memoryview(array("B", [1])).toreadonly()))


# Review round 2 (CPython 3.14.10).
class IterOverride(frozenset):
    def __iter__(self):
        return iter([5, 6])


class BrokenExport:
    def __buffer__(self, flags):
        raise LookupError("no export")


row("s1", "frozenset-copies-items-not-iter", lambda: (lambda s: (1 in s, 5 in s))(frozenset(IterOverride([1, 2]))))
row("s1", "set-subclass-copy", lambda: sorted(frozenset({3, 4})))
row("s4", "failing-buffer-export", lambda: float(BrokenExport()))
# (object.__init__ with arguments on a type that can't be instantiated (its tp_new is NULL, not object_new): accepted)
row("i1", "init-args-list-iterator", lambda: iter([]).__init__(1))
row("i1", "init-args-tuple-iterator", lambda: iter(()).__init__(1))
row("i1", "init-args-template-iterator", lambda: iter(t"x").__init__(1))
row("i1", "init-args-generator", lambda: (x for x in ()).__init__(1))
row("i1", "init-args-code", lambda: (lambda: 0).__code__.__init__(1))
row("i1", "init-args-object", lambda: object().__init__(1))
