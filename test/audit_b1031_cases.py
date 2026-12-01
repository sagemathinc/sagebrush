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
