# A call's arguments in the order written, as CPython 3.14 evaluates them: the callee, the positional ones (a *
# iterable unpacked where it stands), then each keyword in order, a ** mapping merged as soon as it is evaluated, so a
# later keyword's expression runs after an earlier mapping's merge and its errors. The .out is CPython 3.14.10's.
order = []


def note(tag, value):
    order.append(tag)
    return value


def show(label, f):
    order.clear()
    try:
        r = f()
        print(label, repr(r), order)
    except Exception as e:
        print(label, "!", type(e).__name__, e, order)


def f(*a, **k):
    return a, sorted(k.items())


class O:
    def m(self, *a, **k):
        return a, list(k)


show("map then kw", lambda: f(**note("m", {"p": 1}), q=note("q", 2)))
show("kw then map", lambda: f(q=note("q", 2), **note("m", {"p": 1})))
show("kw map kw map", lambda: f(a=note("a", 1), **note("m1", {"b": 2}), c=note("c", 3), **note("m2", {"d": 4})))
show("pos star kw map", lambda: f(note("x", 0), *note("s", [1, 2]), k=note("k", 3), **note("m", {"j": 4})))
show("callee first", lambda: note("callee", f)(**note("m", {}), z=note("z", 1)))
show("method", lambda: O().m(**note("m", {"p": 1}), q=note("q", 2)))
show("dict key order", lambda: list(dict(**note("m", {"p": 1}), q=note("q", 2))))
show("dict key order 2", lambda: list(dict(q=note("q", 2), **note("m", {"p": 1}), r=note("r", 3))))
show("not a mapping", lambda: f(**note("m", 5), q=note("q", 2)))
show("duplicate after map", lambda: f(**note("m", {"q": 1}), q=note("q", 2)))
show("duplicate map after kw", lambda: f(q=note("q", 2), **note("m", {"q": 1})))
show("duplicate two maps", lambda: f(**note("m1", {"q": 1}), **note("m2", {"q": 2}), r=note("r", 3)))
show("non-str key", lambda: f(**note("m", {1: 1}), q=note("q", 2)))
seen = []


def g():
    seen.append(1)
    return {"globals": {}}


def l():
    return {"x": len(seen)}


print("eval", eval("x", **g(), locals=l()))
seen.clear()
exec("print('exec', x)", **g(), locals=l())
seen.clear()
show("eval dup", lambda: eval("x", **note("m", {"locals": {"x": 1}}), locals=note("l", {"x": 2})))
show("eval order", lambda: eval(note("src", "x"), **note("m", {"globals": {"x": 5}})))
show("exec closure", lambda: exec("pass", **note("m", {"globals": {}}), closure=note("c", None)))


def inner():
    y = 9
    return eval("y", **note("m", {}), globals=note("g", {}))


show("eval in function", inner)


class Meta(type):
    def __new__(mcls, name, bases, ns, **kw):
        order.append(("meta", sorted(kw)))
        return super().__new__(mcls, name, bases, ns)


def make_class():
    class C(metaclass=note("meta", Meta), **note("m", {"p": 1}), q=note("q", 2)):
        pass
    return C.__name__


show("class keywords", make_class)


def class_from_map():
    class D(**note("m", {"metaclass": Meta, "r": 1})):
        pass
    return type(D).__name__


show("class metaclass from map", class_from_map)


def class_dup():
    class E(q=note("q", 1), **note("m", {"q": 2})):
        pass


show("class duplicate", class_dup)


def class_nonstr():
    class F(**note("m", {1: 2})):
        pass


show("class non-str", class_nonstr)


# (round 2: nested ** calls compile to code linear in the depth)
def kw(**k):
    return k


show("nested **", lambda: eval("kw(**" * 16 + "{}" + ")" * 16))


# (keywords written together are all evaluated, then added: a duplicate found once the group is complete)
show("eval group", lambda: eval("x", **{"globals": {}}, globals=note("g", {}), locals=note("l", {})))
show("exec group", lambda: exec("x", **{"globals": {}}, globals=note("g", {}), locals=note("l", {})))
show("call group", lambda: f(**note("m", {"a": 1}), b=note("b", 2), a=note("a", 3), c=note("c", 4)))


def class_group():
    class G(**note("m", {"q": 1}), p=note("p", 2), q=note("q", 3)):
        pass


show("class group", class_group)


# (a str subclass's key is a keyword)
class Key(str):
    pass


show("str subclass key", lambda: f(**{Key("x"): 1}, y=2))


def class_key():
    class H(**{Key("metaclass"): Meta}):
        pass
    return type(H).__name__


show("class str subclass key", class_key)


# (a lone *iterable is unpacked when the call is made, after the keywords)
class Iter:
    def __iter__(self):
        order.append("iter")
        return iter([1])


show("lone star", lambda: f(*note("star", Iter()), **note("map", {"k": 2}), x=note("x", 3)))
show("lone star, keywords", lambda: f(*note("star", Iter()), x=note("x", 3)))
show("lone star, not iterable", lambda: f(*1, **2))
show("lone star, not iterable 2", lambda: f(*1, x=note("x", 2)))


# (a mapping by its keys attribute, an instance's own too; a dict subclass with its own __iter__ by keys() and [])
class Base:
    def __init_subclass__(cls, **kw):
        order.append(sorted(kw.items()))


class M:
    def __init__(self):
        self.keys = lambda: ["k"]

    def __getitem__(self, k):
        return 4


class D(dict):
    def __iter__(self):
        return iter(["b"])

    def keys(self):
        return ["b"]

    def __getitem__(self, k):
        return 42


def class_instance_keys():
    class C(Base, **M()):
        pass


def class_dict_subclass():
    class C(Base, **D(a=1)):
        pass


show("class instance keys", class_instance_keys)
show("class dict subclass", class_dict_subclass)
show("call dict subclass", lambda: f(**D(a=1)))


# (every key taken before any is looked at)
class BadKeys:
    def keys(self):
        yield "a"
        raise ValueError("bad keys")

    def __getitem__(self, k):
        order.append(("get", k))
        return 0


def class_bad_keys():
    class C(a=0, **BadKeys()):
        pass


show("class keys raising", class_bad_keys)
show("call keys raising", lambda: f(a=0, **BadKeys()))


# (keys by equality as a dict's: 1 and 1.0 the same key, refused when merged; an unhashable key before its value)
class ListKeys:
    def keys(self):
        return [[]]

    def __getitem__(self, k):
        order.append(("get", k))
        return 0


show("equal non-str keys", lambda: f(**{1: 2}, **{1.0: 3}, x=note("x", 4)))
show("unhashable key", lambda: f(**ListKeys(), x=note("x", 4)))


# (a KeyError of one argument in a merge reads as a name given twice; keys() not iterable; a callee not callable;
# a callable named by its str())
class KeyErr:
    def keys(self):
        return ["k"]

    def __getitem__(self, k):
        raise KeyError(5)


class NotIter:
    def keys(self):
        return 3

    def __getitem__(self, k):
        return 0


class Callable:
    def __call__(self, **k):
        return k

    def __repr__(self):
        return "<custom callable>"


three = 3
show("KeyError from []", lambda: kw(**KeyErr()))
show("keys() not iterable", lambda: dict(**NotIter()))
show("not callable", lambda: three(**{1: 0}))
show("callable's str", lambda: Callable()(**{"x": 1}, x=2))
show("class repeated keyword", lambda: compile("class C(x=1, x=2): pass", "<input>", "exec"))


# (Codex final round: keys() returning a list subclass with its own __iter__ is iterated, in a class header and a call)
class Keys(list):
    def __iter__(self):
        return iter(["actual"])


class KM:
    def __init__(self):
        self.keys = lambda: Keys(["stored"])

    def __getitem__(self, key):
        return key.upper()


def class_list_keys():
    class C(Base, **KM()):
        pass


show("class list-subclass keys", class_list_keys)
show("call list-subclass keys", lambda: f(**KM()))


# (issue #3663: a str subclass key with its own __hash__ is a keyword, its value passed by name as that str; a dict
# keeping dict's __iter__ is merged by its stored entries, so no key is hashed again; pickle's NEWOBJ_EX passes its
# keywords dict by its stored entries even when the dict's type has its own __iter__, as CPython's _pickle)
import pickle


class HashKey(str):
    calls = 0

    def __hash__(self):
        HashKey.calls += 1
        return str.__hash__(self)


class ZeroKey(str):
    def __hash__(self):
        return 0


class OwnIter(dict):
    def __iter__(self):
        return iter(list(dict.keys(self)))


def named(flag, other=None):
    return flag, other, HashKey.calls


def hashed_call(mapping):
    HashKey.calls = 0
    return named(**mapping)


class Made:
    def __new__(cls, *, flag=None):
        obj = object.__new__(cls)
        obj.got = flag, HashKey.calls
        return obj

    def __getnewargs_ex__(self):
        return (), OwnIter({HashKey("flag"): 7})

    def __getstate__(self):
        return None


def made_from(data):
    HashKey.calls = 0
    return pickle.loads(data).got


def made_roundtrip(protocol):
    data = pickle.dumps(Made(), protocol)
    return made_from(data)


WIRE4 = "80049545000000000000008c085f5f6d61696e5f5f948c044d6164659493942968008c074f776e4974657294939429819468008c07486173684b65799493948c04666c616794859481944b077392942e"
WIRE5 = "80059545000000000000008c085f5f6d61696e5f5f948c044d6164659493942968008c074f776e4974657294939429819468008c07486173684b65799493948c04666c616794859481944b077392942e"
stored = {HashKey("flag"): 1, HashKey("other"): 2}
own_iter = OwnIter(stored)
show("own-hash key, named", lambda: hashed_call(stored))
show("own-hash key, own __iter__", lambda: hashed_call(own_iter))
show("own-hash key, collected", lambda: f(**{ZeroKey("a"): 1}, b=2))
show("own-hash key, unknown", lambda: named(**{ZeroKey("nope"): 1}))
show("own-hash key and its str", lambda: f(**{HashKey("a"): 1}, a=2))
show("own-hash key and its str 2", lambda: f(a=2, **{HashKey("a"): 1}))
show("zero-hash keys twice", lambda: f(**{ZeroKey("a"): 1}, **{ZeroKey("a"): 2}))
show("NEWOBJ_EX own __iter__, CPython protocol 4", lambda: made_from(bytes.fromhex(WIRE4)))
show("NEWOBJ_EX own __iter__, CPython protocol 5", lambda: made_from(bytes.fromhex(WIRE5)))
show("NEWOBJ_EX own __iter__, protocol 4", lambda: made_roundtrip(4))
show("NEWOBJ_EX own __iter__, protocol 5", lambda: made_roundtrip(5))


# (PR #8915 review: a str key equal to a str subclass's key with its own __hash__ is refused as given twice before a
# later argument is evaluated; many str subclass keys in one call)
class OneKey(str):
    def __hash__(self):
        return 1


def tail():
    order.append("tail")
    return {}


show("own-hash key then its str, before a later map", lambda: f(**{HashKey("a"): 7}, a=9, **tail()))
show("own-hash key then its str in a map, before a later map", lambda: f(**{HashKey("a"): 7}, **{"a": 9}, **tail()))
show("zero-hash keys twice, before a later map", lambda: f(**{ZeroKey("a"): 7}, **{ZeroKey("a"): 9}, **tail()))
show("own-hash keys, different hashes, bound by name", lambda: named(**{ZeroKey("flag"): 1, OneKey("other"): 2}))
many = {ZeroKey("key%d" % i): i for i in range(300)}
show("many own-hash keys", lambda: len(f(**many, **{"z": 1})[1]))


# (NEWOBJ_EX: pickle.Unpickler, load and loads, as CPython's _pickle, pass the keywords dict by its stored entries;
# pickle._Unpickler, _load and _loads, CPython's pure-Python ones, through the subclass's own keys and __getitem__)
class Plus(dict):
    def __iter__(self):
        return iter(list(dict.keys(self)))

    def __getitem__(self, key):
        return dict.__getitem__(self, key) + 10


class PlusMade:
    def __new__(cls, *, a=None):
        obj = object.__new__(cls)
        obj.a = a
        return obj

    def __getnewargs_ex__(self):
        return (), Plus(a=7)

    def __getstate__(self):
        return None


class SubUnpickler(pickle.Unpickler):
    pass


def plus_loads(protocol):
    import io
    data = pickle.dumps(PlusMade(), protocol)
    return (pickle.loads(data).a, pickle.load(io.BytesIO(data)).a, pickle.Unpickler(io.BytesIO(data)).load().a,
            SubUnpickler(io.BytesIO(data)).load().a, pickle._loads(data).a, pickle._load(io.BytesIO(data)).a,
            pickle._Unpickler(io.BytesIO(data)).load().a, pickle.Unpickler is pickle._Unpickler)


show("NEWOBJ_EX own __getitem__, protocol 4", lambda: plus_loads(4))
show("NEWOBJ_EX own __getitem__, protocol 5", lambda: plus_loads(5))
