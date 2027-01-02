"""B150 observations shared by CPython and the Sagebrush CLI."""
import copy
import codecs
import io
import math
import pickle
import sys
from array import array
from collections import OrderedDict, deque


def roundtrip(obj, protocol):
    return pickle.loads(pickle.dumps(obj, protocol))


def row(name, fn):
    try:
        result = fn()
    except Exception as exc:
        result = ("error", type(exc).__name__)
        if isinstance(exc, NotImplementedError):
            result += (str(exc),)
    print(name, repr(result), sep="\t")


def row_message(name, fn):
    # (as row, with the exception's message: pickle.loads's input errors are CPython's text)
    try:
        result = fn()
    except Exception as exc:
        result = ("error", type(exc).__name__, str(exc))
    print(name, repr(result), sep="\t")


class SetSubclass(set):
    pass


class FrozenSubclass(frozenset):
    pass


class BytesSubclass(bytearray):
    pass


class HiddenNameMeta(type):
    @property
    def __name__(cls):
        raise AttributeError("display name is unavailable")


class HiddenName(metaclass=HiddenNameMeta):
    pass


def loads_context(data):
    # (the error's own context: a TypeError raised fresh, as CPython's, not over memoryview's)
    try:
        pickle.loads(data)
    except Exception as exc:
        return type(exc).__name__, repr(exc.__context__), exc.__suppress_context__


def container(cls, value, inspect, clone):
    obj = cls(value)
    obj.note = ["state"]
    new = clone(obj)
    return type(new) is cls, inspect(new), new.note, new.note is obj.note


class KeyList(list):
    def __new__(cls, *, marker="original"):
        obj = list.__new__(cls)
        obj.marker = marker
        return obj

    def __getnewargs_ex__(self):
        return (), {"marker": "yes"}

    def __getstate__(self):
        return None


class KeyDict(dict):
    def __new__(cls, *, marker="original"):
        obj = dict.__new__(cls)
        obj.marker = marker
        return obj

    def __getnewargs_ex__(self):
        return (), {"marker": "yes"}

    def __getstate__(self):
        return None


def keyword_list(clone):
    obj = KeyList()
    obj.extend([1, 2, obj])
    new = clone(obj)
    return new[:2], new.marker, new[2] is new


def keyword_dict(clone):
    obj = KeyDict()
    obj["k"] = 1
    new = clone(obj)
    return list(new.items()), new.marker


class Record:
    pass


def state_hook():
    return {"x": 2}


def instance_state(clone):
    obj = Record()
    obj.x = 1
    obj.__getstate__ = state_hook
    new = clone(obj)
    return new.x, "__getstate__" in vars(new)


def os_error(protocol, second):
    obj = OSError(2, "missing", "x", None, second)
    obj.note = "state"
    new = roundtrip(obj, protocol)
    return type(new).__name__, new.args, new.filename, new.filename2, new.note


class ArraySubclass(array):
    pass


def array_fixture():
    obj = ArraySubclass("h", [1, -2, 32767])
    obj.note = "state"
    return obj


def array_value(obj):
    return obj.typecode, obj.itemsize, obj.tolist(), getattr(obj, "note", None)


class DequeSubclass(deque):
    __slots__ = ("note",)


def deque_fixture():
    obj = DequeSubclass([0, 1], 3)
    obj.append(obj)
    obj.note = "state"
    return obj


def deque_value(obj):
    return obj.maxlen, obj[0], obj[1], obj[2] is obj, obj.note


def ordered_fixture():
    obj = OrderedDict([("z", 1), ("a", 2)])
    obj["self"] = obj
    obj.note = "state"
    return obj


def ordered_value(obj):
    return list(obj), obj["z"], obj["a"], obj["self"] is obj, obj.note


class Parent:
    def label(self):
        return "parent"


class Child(Parent):
    pass


def copy_super():
    obj = Child()
    s = super(Child, obj)
    new = copy.deepcopy(s)
    return type(new).__name__, new.label(), new.__thisclass__ is Child, new.__self__ is obj


def copy_unbound_super():
    new = copy.deepcopy(super(Child))
    return new.__thisclass__ is Child, new.__self__, new.__self_class__


class Index:
    def __index__(self):
        return 4


class BadIndex:
    def __index__(self):
        return 4.0


class BadReduce:
    def __init__(self, field):
        self.field = field

    def __reduce__(self):
        return (list, (), None) + self.field


class NextOnly:
    def __init__(self):
        self.remaining = 1

    def __next__(self):
        if not self.remaining:
            raise StopIteration
        self.remaining -= 1
        return 7


class BadArgs:
    def __getnewargs__(self):
        return []


class BadArgsEx:
    def __init__(self, args):
        self.args = args

    def __getnewargs_ex__(self):
        return self.args


class Logged:
    def __init__(self):
        self.items = []
        self.log = []

    def append(self, item):
        self.items.append(item)
        self.log.append("append")

    def extend(self, items):
        self.items.extend(items)
        self.log.append("extend")

    def __reduce__(self):
        return type(self), (), None, iter([1])


class OnlyAppend:
    def __init__(self):
        self.items = []

    def append(self, item):
        self.items.append(item)

    def __reduce__(self):
        return type(self), (), None, iter([1, 2])


def logged_value(obj):
    return obj.items, obj.log


def buffer_fixture():
    views = []
    data = pickle.dumps(pickle.PickleBuffer(b"q"), 5, buffer_callback=views.append)
    return data.hex(), bytes(memoryview(pickle.loads(data, buffers=views))), len(views)


def union_fixture():
    return roundtrip(int | str, 5) == (int | str)


class ForeignArray:
    def __reduce__(self):
        from array import _array_reconstructor
        # A big-endian 32-bit long and a little-endian 64-bit reader.
        return _array_reconstructor, (array, "l", 9, b"\xff\xff\xff\xfe")


def nan_array(typecode, data):
    obj = array(typecode)
    obj.frombytes(bytes.fromhex(data))
    return obj


def reset_filename(protocol):
    obj = OSError(2, "missing", "x", None, "y")
    obj.filename = None
    return roundtrip(obj, protocol).args


def none_filename2():
    obj = OSError(2, "missing", "x")
    obj.filename2 = None
    new = roundtrip(obj, 5)
    return obj.__reduce__()[1], new.args, new.filename, new.filename2


def float_value(obj):
    if math.isnan(obj):
        return "nan"
    return repr(obj)


def wires():
    return {
        "ordered.0": (ordered_fixture, 0, ordered_value),
        "ordered.1": (ordered_fixture, 1, ordered_value),
        "float": (lambda: -0.0, 0, float_value),
        "array": (array_fixture, 5, array_value),
        "array.foreign": (ForeignArray, 5, array_value),
        "deque": (deque_fixture, 5, deque_value),
        "append": (Logged, 5, logged_value),
        "typing.Union.load": (lambda: int | str, 5, lambda x: x == (int | str)),
        **{f"array.w.{p}": (lambda: array("w", "A"), p, array_value) for p in range(6)},
    }


def item(number):
    if number == "1":
        for cls, value, inspect in ((SetSubclass, [1], sorted),
                                    (FrozenSubclass, [1], sorted),
                                    (BytesSubclass, b"q", bytes)):
            for p in range(6):
                row(f"{cls.__name__}.pickle.{p}", lambda: container(
                    cls, value, inspect, lambda x: roundtrip(x, p)))
            for clone in (copy.copy, copy.deepcopy):
                row(f"{cls.__name__}.{clone.__name__}", lambda: container(cls, value, inspect, clone))
    elif number == "2":
        for name, inspect in (("list", keyword_list), ("dict", keyword_dict)):
            for p in range(2, 6):
                row(f"{name}.pickle.{p}", lambda: inspect(lambda x: roundtrip(x, p)))
            for clone in (copy.copy, copy.deepcopy):
                row(f"{name}.{clone.__name__}", lambda: inspect(clone))
    elif number == "3":
        for p in range(2):
            row(f"ordered.{p}", lambda: ordered_value(roundtrip(ordered_fixture(), p)))
    elif number == "4":
        for p in range(6):
            row(f"state.{p}", lambda: instance_state(lambda x: roundtrip(x, p)))
        row("state.copy", lambda: instance_state(copy.copy))
        row("state.deepcopy", lambda: instance_state(copy.deepcopy))
    elif number == "5":
        for p in (0, 5):
            for second in ("y", "", None):
                row(f"oserror.{p}.{second!r}", lambda: os_error(p, second))
        for p in (0, 2, 5):
            row(f"oserror.reset_filename.{p}", lambda: reset_filename(p))
        row("oserror.none_filename2", none_filename2)
    elif number == "6":
        for value in (0.0, -0.0, 1.234567, float("inf"), -float("inf"), float("nan")):
            row(f"float.{value}", lambda: float_value(roundtrip(value, 0)))
        for name, text in (("signed_inf", b"+INFinity"), ("nul", b"1\0rest"),
                           ("blank", b""), ("space", b" 1"), ("underscore", b"1_0"),
                           ("non_ascii", b"\xff"), ("overflow", b"1e309")):
            row("float." + name, lambda: float_value(pickle.loads(b"F" + text + b"\n.")))
        row("float.nan_sign", lambda: [math.copysign(1.0, pickle.loads(b"F" + text + b"\n."))
                                       for text in (b"-nan", b"nan", b"+nan", b"-NaN")])
    elif number == "8":
        for clone in (copy.copy, copy.deepcopy):
            data = bytearray(b"q")
            row(clone.__name__, lambda: (lambda new: (type(new) is bytearray, bytes(new), new is data))(clone(data)))
        for p in (2**31 - 1, 2**31, -2**31, -2**31 - 1, 2**48):
            row(f"reduce_ex.{p}", lambda: bytearray(b"q").__reduce_ex__(p))
    elif number == "9":
        for p in range(6):
            row(f"array.{p}", lambda: array_value(roundtrip(array_fixture(), p)))
        row("array.uint64", lambda: array_value(roundtrip(array("Q", [0, 2**64 - 1]), 5)))
        row("array.deepcopy", lambda: array_value(copy.deepcopy(array_fixture())))
        # (signaling NaNs: 'd' at protocols 1 and 2 goes through float objects)
        for tc, data, protocols in (("f", "0100807f", range(6)), ("d", "010000000000f07f", (0, 3, 4, 5))):
            for name, clone in (("copy", copy.copy), ("deepcopy", copy.deepcopy), ("slice", lambda x: x[:])):
                row(f"array.snan.{tc}.{name}", lambda: clone(nan_array(tc, data)).tobytes().hex())
            for p in protocols:
                row(f"array.snan.{tc}.{p}", lambda: roundtrip(nan_array(tc, data), p).tobytes().hex())
        row("array.w", lambda: array_value(array("w", "A")))
        for p in (2**48, 2**63 - 1, 2**63, -2**63, -2**63 - 1):
            row(f"array.reduce_ex.{p}", lambda: array("b", [1]).__reduce_ex__(p)[1][1:])
    elif number == "10":
        for p in range(6):
            row(f"deque.{p}", lambda: deque_value(roundtrip(deque_fixture(), p)))
        row("deque.empty", lambda: list(roundtrip(deque(), 5)))
        row("deque.zero", lambda: roundtrip(deque([1], 0), 5).maxlen)
    elif number == "11":
        row("PickleBuffer", buffer_fixture)
    elif number == "13":
        row("codecs.escape_decode", lambda: codecs.escape_decode(b"\\xff"))
        row("STRING.ascii", lambda: pickle.loads(b"S'abc'\n."))
        row("STRING.escape", lambda: pickle.loads(b"S'\\xff'\n.", encoding="bytes"))
        row("STRING.unquoted", lambda: pickle.loads(b"Sabc\n."))
    elif number == "15":
        row("typing.Union", union_fixture)
        row("super", copy_super)
        row("super.unbound", copy_unbound_super)
    elif number == "16":
        for name, p in (("float", 4.0), ("index", Index()), ("bad_index", BadIndex()),
                        ("huge", 2**40), ("overflows", 2**100), ("negative", -5),
                        ("bool", True), ("high", 6)):
            row(name, lambda: pickle.dumps(None, p).hex())
        row("pickler.index", lambda: pickle.Pickler(io.BytesIO(), Index()).dump(None))
    elif number == "17":
        for name, data in (("list", [78, 46]), ("str", "N."), ("int", 2),
                           ("bytes", b"N."), ("bytearray", bytearray(b"N.")),
                           ("memoryview", memoryview(b"N.")),
                           ("strided", memoryview(b"N?.?")[::2]),
                           ("array", array("B", [78, 46])),
                           ("none", None), ("object", object()),
                           ("strided.dict", memoryview(pickle.dumps({"data": b"payload"}, 4))[::2]),
                           ("strided.array", memoryview(array("B", [78, 0, 46, 0]))[::2]),
                           ("hidden_name", HiddenName()),
                           ("long_name", type("X" * 230, (), {})()),
                           ("wide_name", type("\u00e9" * 120, (), {})()),
                           ("split_name", type("a" + "\u00e9" * 60, (), {})())):
            row_message(name, lambda: pickle.loads(data))
        row("context.list", lambda: loads_context([]))
        row("context.strided", lambda: loads_context(memoryview(b"N?.?")[::2]))
    elif number == "18":
        for name, data in (("empty", b""), ("at_opcode", b"N"), ("proto", b"\x80"),
                           ("frame", pickle.dumps([1], 5)[:-1]), ("binbytes", b"C\x04ab"),
                           ("text_float", b"F1.2"), ("bytearray", b"\x96\x04\x00\x00\x00\x00\x00\x00\x00ab")):
            row(name, lambda: pickle.loads(data))
            row(name + ".file", lambda: pickle.load(io.BytesIO(data)))
    elif number == "19":
        for name, fields in (("fourth", ([],)), ("fifth", (None, [])),
                             ("sixth", (None, None, 0)),
                             ("iterator", (iter([1]),)), ("next_only", (NextOnly(),))):
            row(name, lambda: roundtrip(BadReduce(fields), 5))
    elif number == "20":
        row("newargs", lambda: pickle.dumps(BadArgs(), 5))
        for name, args in (("not_tuple", []), ("short", ((),)), ("long", ((), {}, 0)),
                           ("bad_args", ([], {})), ("bad_kwargs", ((), []))):
            row(name, lambda: pickle.dumps(BadArgsEx(args), 5))
    elif number == "21":
        for p in range(6):
            row(f"append.{p}", lambda: logged_value(roundtrip(Logged(), p)))
            row(f"append_fallback.{p}", lambda: roundtrip(OnlyAppend(), p).items)
        for name, data in (("empty_stack", b"(eN."), ("empty_mark", b"(N(eN."),
                           ("after_list", b"]N(e."), ("append_empty_stack", b"Na.")):
            row("appends." + name, lambda: pickle.loads(data))


if __name__ == "__main__":
    if sys.argv[1] == "write":
        for name in sys.argv[2:]:
            fixture, protocol, _ = wires()[name]
            print(pickle.dumps(fixture(), protocol).hex())
    elif sys.argv[1] == "read":
        for name, data in zip(sys.argv[2::2], sys.argv[3::2]):
            _, _, inspect = wires()[name]
            row(name, lambda: inspect(pickle.loads(bytes.fromhex(data))))
    else:
        for number in sys.argv[1:]:
            item(number)
