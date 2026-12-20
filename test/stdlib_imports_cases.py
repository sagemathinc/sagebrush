# ast.literal_eval, queue, hashlib.blake2b/blake2s, bz2 and importlib.util/resources: what networkx imports.
# The .out is CPython 3.14.10's (python3 -I); Sagebrush prints the same lines.
import sys
print("== ast.literal_eval")
import ast
cases = ['1', '-1', '+1.5', '--1', '1+2j', '-1-2j', '1+2', '2j+1', '"a" "b"', "b'x'", 'u"s"', '(1, [2, {3: 4}], {5})',
         'set()', 'set([1])', '{}', '{**a}', 'None', 'True', '...', '  \t 7', '\n7', '1_000', '0x1F', '1e400', '-0.0',
         'x', 'f(1)', 'a.b', 'f([1,2,3,4,5])', 'f(g(h(i(j(1)))))', 'lambda x, *y, z=1, **k: x', '[x for x in y if x]',
         'f"a{b!r:>{w}}"', 'a[1:2]', 'not x', 'a < b < c', '"abc" * 3', '(yield)', 'await x', 'a and b', '(x := 1)',
         't"x{y}"', '1 +', '(', ' 1\n 2', '{[1]: 2}', '[1,\n x]', "'''a\nb''' + x", '-"a"', '1 if 2 else 3', '*a',
         '{1, 2, 1}', '((1))', '()', '[]', '-(1)', '0o17', '1.5e-3j']
for s in cases:
    try:
        r = ast.literal_eval(s)
        print(repr(s), "->", type(r).__name__, repr(r))
    except Exception as e:
        print(repr(s), "!", type(e).__name__, e)
for v in (5, None, [1]):
    try: ast.literal_eval(v)
    except Exception as e: print(type(e).__name__, e)
print(ast.Constant.__mro__[1:], ast.Load(), ast.Name._fields, ast.Name._attributes, ast.expr.__module__)
print("== queue")
import queue, threading
q = queue.PriorityQueue()
for x in (5, 1, 4, (2, 'b'), ) if False else (5, 1, 4, 2):
    q.put(x)
print([q.get() for _ in range(4)], q.empty(), q.qsize())
try: q.get_nowait()
except queue.Empty as e: print("Empty", type(e).__module__)
f = queue.Queue(maxsize=1); f.put(1)
try: f.put_nowait(2)
except queue.Full: print("Full")
l = queue.LifoQueue(); [l.put(i) for i in range(3)]; print([l.get() for _ in range(3)])
s = queue.SimpleQueue(); s.put(1); s.put(2); print(s.get(), s.qsize(), type(s).__name__)
qq = queue.Queue(); qq.put(1); qq.task_done(); qq.join(); print('joined')
qq.shutdown()
try: qq.put(1)
except queue.ShutDown: print("ShutDown")
try: queue.Queue().get(timeout=0.01)
except queue.Empty: print("timeout Empty")
print(queue.SimpleQueue[int], queue.Empty.__mro__)
s = queue.SimpleQueue()
try: s.get(timeout=0.01)
except queue.Empty: print('simple timeout')
try: s.get(timeout=-1)
except ValueError as e: print(e)
print("== blake2")
import hashlib
b = hashlib.blake2b
print(b, b.__module__, b.SALT_SIZE, b.PERSON_SIZE, b.MAX_KEY_SIZE, b.MAX_DIGEST_SIZE, hashlib.blake2s.SALT_SIZE, hashlib.blake2s.MAX_DIGEST_SIZE)
h = b(b'abc', digest_size=16); print(h.name, h.digest_size, h.block_size, repr(h)[:24], h.hexdigest())
for alg in (hashlib.blake2b, hashlib.blake2s):
    for n in (0, 1, 63, 64, 65, 127, 128, 129, 200, 256, 300):
        data = bytes(range(256)) * 2
        print(alg.__name__, n, alg(data[:n]).hexdigest()[:32], alg(data[:n], digest_size=20, key=b'k' * 7, salt=b's', person=b'p', fanout=2, depth=3, leaf_size=9, node_offset=5, node_depth=1, inner_size=11, last_node=True).hexdigest())
    x = alg(); x.update(b'a' * 100); y = x.copy(); y.update(b'b' * 100); x.update(b'c'); print(x.hexdigest()[:16], y.hexdigest()[:16])
    print(alg(key=b'z' * alg.MAX_KEY_SIZE).hexdigest()[:16], alg(b'', key=b'x').hexdigest()[:16])
for kw in [dict(digest_size=0), dict(digest_size=65), dict(key=b'x'*65), dict(salt=b'x'*17), dict(person=b'x'*17), dict(fanout=-1), dict(fanout=256), dict(depth=0), dict(depth=256), dict(leaf_size=-1), dict(leaf_size=2**32), dict(node_offset=-1), dict(node_offset=2**64), dict(node_depth=256), dict(inner_size=65), dict(inner_size=-1), dict(node_depth=-1)]:
    try: b(**kw); print('ok', kw)
    except Exception as e: print(type(e).__name__, e)
for kw in [dict(digest_size=33), dict(key=b'x'*33), dict(salt=b'x'*9), dict(node_offset=2**48), dict(node_offset=2**48 - 1)]:
    try: hashlib.blake2s(**kw); print('ok', kw)
    except Exception as e: print(type(e).__name__, e)
for f in (lambda: b('s'), lambda: b(b'', string=b''), lambda: setattr(h, 'name', 'x'), lambda: hashlib.new('BLAKE2S'), lambda: b(key='k')):
    try: f(); print('ok')
    except Exception as e: print(type(e).__name__, e)
print(hashlib.new('blake2b', b'x', digest_size=8).hexdigest(), hashlib.new('blake2s', b'x').name, b(string=b'q').hexdigest()[:8])
print('blake2b' in hashlib.algorithms_guaranteed, 'blake2s' in hashlib.algorithms_available)
# (RFC 7693 Appendix A's test vectors: BLAKE2b-512 and BLAKE2s-256 of b"abc")
print(hashlib.blake2b(b"abc").hexdigest()[:32], hashlib.blake2s(b"abc").hexdigest())
print("== bz2")
import bz2
print(bz2.BZ2File.__name__, callable(bz2.open), callable(bz2.compress), callable(bz2.decompress))
print("== importlib.util and importlib.resources")
import importlib.util, importlib.resources, json, json.decoder, pathlib
print(importlib.util.resolve_name("..b", "a.c.d"), importlib.util.resolve_name("x.y", None))
for args in ((".b", None), ("...b", "a")):
    try: importlib.util.resolve_name(*args)
    except ImportError as e: print("ImportError", e)
p = importlib.resources.files("json")
print(type(p) is type(pathlib.Path()), p.name, (p / "decoder.py").is_file(), importlib.resources.files(json.decoder) == p, importlib.resources.files(json) == p)
with importlib.resources.as_file(p / "x.py") as q:
    print(q == p / "x.py")
print("== review round 1")
import copy, time, warnings


def show(label, f):
    try:
        print(label, "->", repr(f()))
    except BaseException as e:
        print(label, "!", type(e).__name__, e)


class Three:
    def __index__(self):
        return 3


class IndexThree(int):
    def __index__(self):
        return 3


class Overriding(float):
    def __float__(self):
        return 1.0

    def __ne__(self, other):
        return False

    def __lt__(self, other):
        return False

    def __abs__(self):
        return 0.0


class IntProxy:
    @property
    def __class__(self):
        return int

    def __index__(self):
        return 1


class IntAsFloat(int):
    @property
    def __class__(self):
        return float


class BelowNanosecond(float):
    def __lt__(self, other):
        return float(self) < other - 1e-9


class NoAbs(float):
    def __abs__(self):
        return 0.0


class MulZero(int):
    def __mul__(self, other):
        return 0


class MulRefused(int):
    def __mul__(self, other):
        raise TypeError("mul!")


class IndexReturns:
    def __init__(self, value):
        self.value = value

    def __index__(self):
        return self.value


class BadBool:
    def __bool__(self):
        raise RuntimeError("bool!")


# (a timeout's checks: a wait no other thread can end is slept out, or refused before it starts)
show("Queue inf", lambda: queue.Queue().get(timeout=float("inf")))
show("Queue 1e10", lambda: queue.Queue().get(timeout=1e10))
show("Queue nan", lambda: queue.Queue().get(timeout=float("nan")))
# (each wait ends in Empty, nothing being put; how long it slept is not checked here: a test never depends on timing)
show("Queue 0.05", lambda: queue.Queue().get(timeout=0.05))
sq = queue.SimpleQueue()
show("SimpleQueue 0.075", lambda: sq.get(timeout=0.075))
for label, timeout in (("nan", float("nan")), ("inf", float("inf")), ("str", "1"), ("neg", -1), ("index", Three()),
                       ("int subclass", IndexThree(-1)), ("bool", True), ("float subclass", Overriding(-1.0)),
                       ("float subclass nan", Overriding("nan")), ("float subclass 1e300", Overriding(1e300)),
                       ("int proxy", IntProxy()), ("int as float", IntAsFloat(1)),
                       ("below a nanosecond", BelowNanosecond(-1e-12)), ("-1e-10", -1e-10), ("-1e-9", -1e-9),
                       ("-2**63 ns", NoAbs(-9223372036.854776)), ("-9223372036.854776", -9223372036.854776),
                       ("9223372036.854776", 9223372036.854776), ("9223372036.854775", 9223372036.854775),
                       ("9223372036", 9223372036), ("9223372037", 9223372037), ("-9223372037", -9223372037),
                       ("10**400", 10 ** 400)):
    sq.put(1)
    show("SimpleQueue item " + label, lambda: sq.get(timeout=timeout))
    while not sq.empty():
        sq.get_nowait()
# (the timeout's conversion takes a subclass's value, not its overrides, and refuses an __index__ that isn't an int's
# before the item is taken)
class IndexReturns:
    def __init__(self, v):
        self.v = v

    def __index__(self):
        return self.v


class IndexRaises:
    def __init__(self, e):
        self.e = e

    def __index__(self):
        raise self.e


class IntIndex(int):
    def __index__(self):
        return -5


class FloatOverrides(float):
    def __abs__(self):
        raise RuntimeError("abs!")

    def __ne__(self, other):
        return False

    def __lt__(self, other):
        raise RuntimeError("lt!")

    def __float__(self):
        raise RuntimeError("float!")


import warnings
for label, timeout in (("index float", IndexReturns(3.0)), ("index str", IndexReturns("1")),
                       ("index None", IndexReturns(None)), ("index bool", IndexReturns(True)),
                       ("index neg", IndexReturns(-1)), ("index 2**70", IndexReturns(2 ** 70)),
                       ("index TypeError", IndexRaises(TypeError("own"))),
                       ("index AttributeError", IndexRaises(AttributeError("attr"))),
                       ("index ValueError", IndexRaises(ValueError("val"))), ("int subclass", IntIndex(0)),
                       ("int subclass neg", IntIndex(-1)), ("float subclass", FloatOverrides(0.0)),
                       ("float subclass neg", FloatOverrides(-1.0)), ("float subclass nan", FloatOverrides("nan")),
                       ("float subclass big", FloatOverrides(1e300)), ("complex", 1j)):
    sq.put(1)
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        show("SimpleQueue timeout " + label, lambda: sq.get(timeout=timeout))
    print("  kept", sq.qsize(), [type(w.message).__name__ for w in caught])
    while not sq.empty():
        sq.get_nowait()
# (the timeout's own type decides, not the __class__ it reports; the TypeError names the type by its own __module__
# and __qualname__, not a metaclass's, and has no context; a strict int subclass from __index__ is the
# DeprecationWarning at get's caller, shown under the default filters)
class PretendsFloat(int):
    @property
    def __class__(self):
        return float


class PretendsInt:
    @property
    def __class__(self):
        return int

    def __index__(self):
        return 0


class NoModule:
    __module__ = None


class AdvertisingMeta(type):
    def __getattribute__(cls, name):
        if name == "__module__":
            return "advertised"
        if name == "__qualname__":
            return "Advertised"
        return type.__getattribute__(cls, name)


class MetaNamed(metaclass=AdvertisingMeta):
    pass


type.__setattr__(MetaNamed, "__module__", "actual")


class IndexNone:
    __index__ = None


instance_index = IndexNone()
instance_index.__dict__["__index__"] = lambda: 0
for label, timeout in (("pretends float", PretendsFloat(0)), ("pretends int", PretendsInt()),
                       ("module None", NoModule()), ("metaclass names", MetaNamed()),
                       ("index None", IndexNone()), ("instance index", instance_index),
                       ("index returns float", IndexReturns(3.0)), ("index raises TypeError", IndexRaises(TypeError("own")))):
    sq.put(1)
    try:
        print("SimpleQueue type " + label, "->", repr(sq.get(timeout=timeout)))
    except TypeError as e:
        print("SimpleQueue type " + label, "!", e, "| context", repr(e.__context__), e.__suppress_context__)
    print("  kept", sq.qsize())
    while not sq.empty():
        sq.get_nowait()
with warnings.catch_warnings(record=True) as caught:
    sq.put(1)
    sq.get(timeout=IndexReturns(True))
print("SimpleQueue default filters", [(type(w.message).__name__, w.filename == __file__, w.lineno) for w in caught])
with warnings.catch_warnings():
    warnings.simplefilter("error")
    sq.put(1)
    show("SimpleQueue warning as error", lambda: sq.get(timeout=IndexReturns(True)))
    print("  kept", sq.qsize())
    sq.get_nowait()
# (the warning names the int subclass by type's own __name__, not a metaclass's that fails)
class NamelessMeta(type):
    @property
    def __name__(cls):
        raise AttributeError("name unavailable")


class NamelessInt(int, metaclass=NamelessMeta):
    pass


sq.put(1)
sq.put(2)
with warnings.catch_warnings(record=True) as caught:
    warnings.simplefilter("always")
    show("SimpleQueue nameless int subclass", lambda: sq.get(timeout=IndexReturns(NamelessInt(0))))
print("  kept", sq.qsize(), [str(w.message)[:45] for w in caught])
while not sq.empty():
    sq.get_nowait()
# (an int subclass returned by __index__ is its own value, whatever it overrides; CPython also warns of it)
with warnings.catch_warnings():
    warnings.simplefilter("ignore", DeprecationWarning)
    for label, timeout in (("-1", IndexReturns(MulZero(-1))), ("9223372037", IndexReturns(MulZero(9223372037))),
                           ("1", IndexReturns(MulRefused(1)))):
        sq.put(1)
        show("SimpleQueue item index int subclass " + label, lambda: sq.get(timeout=timeout))
        while not sq.empty():
            sq.get_nowait()
show("SimpleQueue empty below a nanosecond", lambda: sq.get(timeout=-1e-12))
sq.put(1)
show("SimpleQueue copy", lambda: copy.copy(sq))
print("SimpleQueue kept", sq.qsize())
show("SimpleQueue nonblocking nan", lambda: sq.get(False, float("nan")))
# (the C type's: no arguments unless a subclass's own __init__ takes them, and no __dict__ for new attributes)
show("SimpleQueue(3)", lambda: queue.SimpleQueue(3))
show("SimpleQueue(a=1)", lambda: queue.SimpleQueue(a=1))
show("SimpleQueue(3, a=1)", lambda: queue.SimpleQueue(3, a=1))
show("SimpleQueue.__new__ 3", lambda: queue.SimpleQueue.__new__(queue.SimpleQueue, 3))
show("SimpleQueue(**{})", lambda: queue.SimpleQueue(**{}).qsize())
show("SimpleQueue setattr", lambda: setattr(sq, "foo", 2))
show("SimpleQueue delattr", lambda: delattr(sq, "foo"))
show("SimpleQueue set _queue", lambda: setattr(sq, "_queue", []))
show("SimpleQueue set __slots__", lambda: setattr(sq, "__slots__", ()))
show("SimpleQueue set put", lambda: setattr(sq, "put", None))
show("SimpleQueue del get", lambda: delattr(sq, "get"))
show("SimpleQueue set __doc__", lambda: setattr(sq, "__doc__", ""))
show("SimpleQueue set 1", lambda: sq.__setattr__(1, 2))
show("SimpleQueue set __class__", lambda: setattr(sq, "__class__", int))
sq.put(5)
print("SimpleQueue still", sq.qsize(), sq.get_nowait(), type(sq).__name__)


class SubQueue(queue.SimpleQueue):
    pass


class SubQueueInit(queue.SimpleQueue):
    def __init__(self, n):
        self.n = n


show("SubQueue(3)", lambda: SubQueue(3))
sub = SubQueue()
sub.foo = 2
sub.put(7)
print("SubQueue", sub.foo, sub.__dict__, sub.get())
print("SubQueueInit", SubQueueInit(3).n, SubQueueInit(n=4).qsize())
# (review: the storage is not a subclass's _queue; cls is an argument; __new__'s type checks; the wrappers' argument
# errors; names only the metatype has are missing; the error's name and obj; __slots__ not on the class)


class SubQueueField(queue.SimpleQueue):
    __slots__ = ()
    _queue = None


class SubQueueProperty(queue.SimpleQueue):
    @property
    def _queue(self):
        return "mine"


class SubQueueCls(queue.SimpleQueue):
    def __init__(self, *, cls):
        super().__init__()
        self.c = cls


class InitDescriptor:
    def __get__(self, obj, typ=None):
        return object.__init__ if obj is None else (lambda n: None)


class SubQueueInitDescriptor(queue.SimpleQueue):
    __init__ = InitDescriptor()


class InitMixin:
    def __init__(self, n):
        self.n = n


class SubQueueMixin(queue.SimpleQueue, InitMixin):
    pass


class OtherQueue:
    log = []
    _queue = property(lambda self: None, lambda self, v: OtherQueue.log.append(v))


class InvalidName:
    def __eq__(self, other):
        raise RuntimeError("compared")
    __hash__ = None


sf = SubQueueField()
sf.put(7)
print("SubQueueField", sf.get(), sf._queue)
sp = SubQueueProperty()
sp.put(7)
print("SubQueueProperty", sp.get(), sp._queue)
sc = SubQueueCls(cls=4)
sc.put(1)
sc.put(2)
print("SubQueueCls", sc.c, sc.get(), sc.get())
show("SimpleQueue(cls=4)", lambda: queue.SimpleQueue(cls=4))
show("SimpleQueue(3, cls=4)", lambda: queue.SimpleQueue(3, cls=4))
show("SimpleQueue.__new__()", lambda: queue.SimpleQueue.__new__())
show("SimpleQueue.__new__(3)", lambda: queue.SimpleQueue.__new__(3))
show("SimpleQueue.__new__(OtherQueue)", lambda: queue.SimpleQueue.__new__(OtherQueue))
print("OtherQueue setter calls", OtherQueue.log)
show("SimpleQueue.__new__ init descriptor", lambda: type(queue.SimpleQueue.__new__(SubQueueInitDescriptor, 4)).__name__)
show("SubQueueMixin(5)", lambda: SubQueueMixin(5).n)
sq = queue.SimpleQueue()
show("SimpleQueue __setattr__ keywords", lambda: sq.__setattr__(name="foo", value=2))
show("SimpleQueue __setattr__ ()", lambda: sq.__setattr__())
show("SimpleQueue __setattr__ 3", lambda: sq.__setattr__("foo", 1, 2))
show("SimpleQueue __delattr__ keywords", lambda: sq.__delattr__(name="foo"))
show("SimpleQueue __delattr__ 2", lambda: sq.__delattr__("foo", 1))
show("SimpleQueue __delattr__ invalid name", lambda: sq.__delattr__(InvalidName()))
for name in ("__dict__", "__name__", "__mro__", "__qualname__", "__weakref__", "__module__", "__init__"):
    show("SimpleQueue set " + name, lambda: setattr(sq, name, 1))
    show("SimpleQueue del " + name, lambda: delattr(sq, name))
for f in (lambda: setattr(sq, "x", 1), lambda: delattr(sq, "x")):
    try:
        f()
    except AttributeError as e:
        print("SimpleQueue error fields", e.name, e.obj is sq)
print("SimpleQueue __slots__", hasattr(queue.SimpleQueue, "__slots__"))
# (review 2: a metaclass hiding the class's __dict__ and __mro__ doesn't stop construction or the argument check)


class PrivateNamespace(type):
    @property
    def __dict__(cls):
        raise AttributeError("private class namespace")

    @property
    def __mro__(cls):
        raise AttributeError("private mro")


class PrivateQueue(queue.SimpleQueue, metaclass=PrivateNamespace):
    pass


class PrivateQueueInit(queue.SimpleQueue, metaclass=PrivateNamespace):
    def __init__(self, n):
        self.n = n


pq = PrivateQueue()
pq.put(7)
print("PrivateQueue", pq.get())
show("PrivateQueue(3)", lambda: PrivateQueue(3))
show("PrivateQueueInit(4)", lambda: PrivateQueueInit(4).n)
# (blake2's argument conversion: ints by __index__ within C's types, flags by their truth, contiguous buffers)
show("blake2b index", lambda: hashlib.blake2b(digest_size=Three()).hexdigest())
show("blake2s fanout index", lambda: hashlib.blake2s(fanout=Three(), depth=Three(), node_depth=Three(), inner_size=Three(), leaf_size=Three(), node_offset=Three()).hexdigest()[:16])
show("blake2b 2**40", lambda: hashlib.blake2b(digest_size=2 ** 40))
show("blake2b -2**40", lambda: hashlib.blake2b(fanout=-2 ** 40))
show("blake2b float", lambda: hashlib.blake2b(digest_size=3.0))
show("blake2b leaf 2**64", lambda: hashlib.blake2b(leaf_size=2 ** 64))
show("blake2b offset 2**64", lambda: hashlib.blake2b(node_offset=2 ** 64))
show("blake2b usedforsecurity", lambda: hashlib.blake2b(usedforsecurity=BadBool()))
show("blake2s last_node", lambda: hashlib.blake2s(last_node=BadBool()))
show("blake2b key view", lambda: hashlib.blake2b(key=memoryview(b"abcdef")[::2]))
show("blake2s person view", lambda: hashlib.blake2s(person=memoryview(b"abcdef")[::2]))
show("blake2b conversion first", lambda: hashlib.blake2b(digest_size=0, depth=2.0))
# (blake2's types are final, and their constructors' argument errors name blake2b() or blake2s(), as the C module's)
_blake2_kw = {name: 0 for name in ("digest_size", "key", "salt", "person", "fanout", "depth", "leaf_size", "node_offset",
                                   "node_depth", "inner_size", "last_node", "usedforsecurity", "string")}
for alg in (hashlib.blake2b, hashlib.blake2s):
    n = alg.__name__
    show(n + " subclass", lambda: type("B", (alg,), {}))
    show(n + " subclass kw", lambda: type("B", (alg,), {}, x=1))
    show(n + " unknown", lambda: alg(unknown=4))
    show(n + " unknown first", lambda: alg(digest_sise=2, zz=1))
    show(n + " unknown first 2", lambda: alg(zz=1, digest_sise=2))
    for name in ("dat", "strin", "DATA", "Digest_Size", "lastnode", "ke", "a", "usedforsecurityy", "x" * 41):
        show(n + " suggest " + name, lambda: alg(**{name: 1}))
    # (a change of case costs 1, not 2: Daa and KEy; of two equally close names the first wins: dpath is data, not
    # depth; derta is data)
    for name in ("Daa", "KEy", "dpath", "derta"):
        show(n + " suggest " + name, lambda: alg(**{name: 1}))
    show(n + " positional", lambda: alg(b"", b"x"))
    show(n + " positional unknown", lambda: alg(b"", b"x", zz=1))
    show(n + " name and position", lambda: alg(b"", data=b"", zz=1))
    show(n + " too many", lambda: alg(b"", **_blake2_kw, zz=1))
    show(n + " too many keyword", lambda: alg(data=b"", **_blake2_kw, zz=1))
    show(n + " new unknown", lambda: hashlib.new(n, unknown=1))
    show(n + " __new__()", lambda: alg.__new__())
    show(n + " __new__(5)", lambda: alg.__new__(5))
    show(n + " __new__(object)", lambda: alg.__new__(object))
    show(n + " __new__(alg)", lambda: alg.__new__(alg, b"abc", digest_size=8).hexdigest())
    show(n + " data keyword", lambda: alg(data=b"abc", digest_size=8).hexdigest())
    # (review round 1: final however it is a base, its hook untouched, its signature, UTF-8 suggestions, tp_names)
    _Mixin = type("M", (), {"__init_subclass__": classmethod(lambda cls: None)})
    show(n + " mixin subclass", lambda: type("C", (_Mixin, alg), {}))
    show(n + " both bases", lambda: type("C", (alg, hashlib.blake2b if alg is hashlib.blake2s else hashlib.blake2s), {}))
    show(n + " __init_subclass__()", lambda: alg.__init_subclass__())
    show(n + " own __init_subclass__", lambda: "__init_subclass__" in alg.__dict__)
    import inspect, types
    show(n + " signature", lambda: str(inspect.signature(alg)))
    show(n + " signature bind", lambda: list(inspect.signature(alg).bind(b"abc", digest_size=8).arguments))
    show(n + " signature bind unknown", lambda: inspect.signature(alg).bind(unknown=1))
    for name in ("kéy", "dÄta", "datä", "keé", "\ud800", "dat\ud800", "é" * 20, "x" * 20 + "é" * 11):
        try:
            alg(**{name: 1})
        except TypeError as e:
            print(n, "suggest", ascii(str(e)))
    show(n + " __new__(other)", lambda: alg.__new__(hashlib.blake2b if alg is hashlib.blake2s else hashlib.blake2s))
    show(n + " __new__(namespace)", lambda: alg.__new__(types.SimpleNamespace()))
    show(n + " __new__(SimpleNamespace)", lambda: alg.__new__(types.SimpleNamespace))
    _proxy = type("Proxy", (), {"__class__": property(lambda self: type)})()
    show(n + " __new__(proxy)", lambda: alg.__new__(_proxy))
    show(n + " instance attribute", lambda: alg().nope)
    # (review round 2: the signature without following __wrapped__, getfullargspec, __new__ unwrapped and its own)
    show(n + " signature nofollow", lambda: str(inspect.signature(alg, follow_wrapped=False)))
    show(n + " signature nofollow bind", lambda: list(inspect.signature(alg, follow_wrapped=False).bind(b"abc", digest_size=8).arguments))
    show(n + " signature nofollow bind unknown", lambda: inspect.signature(alg, follow_wrapped=False).bind(unknown=1))
    show(n + " getfullargspec", lambda: inspect.getfullargspec(alg))
    show(n + " unwrap __new__", lambda: inspect.unwrap(alg.__new__)(alg, b"abc", digest_size=8).hexdigest())
    show(n + " __new__ signature", lambda: str(inspect.signature(alg.__new__)))
    show(n + " __new__ type", lambda: type(alg.__new__).__name__)
# (review round 2: each base in turn, a layout conflict before a later base that is no base type)
for _bases in ((list, dict, types.UnionType), (list, tuple, types.UnionType), (list, types.UnionType, dict),
               (list, dict, hashlib.blake2b), (list, hashlib.blake2b, dict), (dict, set, hashlib.blake2s)):
    show("bases " + ", ".join(b.__name__ for b in _bases), lambda: type("C", _bases, {}))
print(hashlib.blake2b(b"abc").hexdigest())
# (ast's constructors: defaults, a field given twice, too many)
show("List", lambda: ast.literal_eval(ast.List()))
show("Tuple", lambda: ast.literal_eval(ast.Tuple()))
show("Dict", lambda: ast.literal_eval(ast.Dict()))
show("Constant", lambda: repr(ast.Constant(3)))
show("Expression", lambda: ast.literal_eval(ast.Expression(ast.Constant(5))))
show("twice", lambda: ast.Constant(3, value=4))
show("too many", lambda: ast.Constant(1, 2, 3))
show("Load", lambda: ast.Load(1))
show("arguments", lambda: repr(ast.arguments()))
show("Name", lambda: repr(ast.Name("x")))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    node = ast.Constant()
    print("missing", [(x.category.__name__, str(x.message)) for x in w], hasattr(node, "value"), node.kind, node.end_lineno)
    w.clear()
    node = ast.Constant(1, foo=2)
    print("unknown", [(x.category.__name__, str(x.message)) for x in w], node.foo)
    w.clear()
    node = ast.Constant(1, lineno=3)
    print("attribute", [str(x.message) for x in w], node.lineno)
    show("missing repr", lambda: repr(ast.Constant()))
# (literal_eval's source: CPython's compile of a str)
show("bom", lambda: ast.literal_eval("﻿7"))
show("surrogate", lambda: ast.literal_eval("'" + chr(0xD800) + "'"))
show("nul", lambda: ast.literal_eval("\0"))
show("a b", lambda: ast.literal_eval("a\nb"))
show("deep", lambda: ast.literal_eval("+".join(["1"] * 4000)))
for e in [None]:
    try:
        ast.literal_eval("﻿7")
    except SyntaxError as e:
        print("bom fields", e.lineno, e.offset, repr(e.text), e.end_lineno, e.end_offset)
    try:
        ast.literal_eval("a\nb")
    except SyntaxError as e:
        print("a b fields", e.lineno, e.offset, repr(e.text))
sys.set_int_max_str_digits(640)
show("digits", lambda: ast.literal_eval("1" * 641))
show("digits hex", lambda: ast.literal_eval("0x" + "1" * 641) > 0)
show("digits ok", lambda: ast.literal_eval("1" * 640) > 0)
try:
    ast.literal_eval("[1,\n  -" + "2" * 641 + "]")
except SyntaxError as e:
    print("digits fields", e.lineno, e.offset, repr(e.text[:6]), e.end_lineno, e.end_offset)
sys.set_int_max_str_digits(4300)
# (importlib.resources: a package's files read through files(), as_file a real path, the old keyword)
import json.decoder as jd
p = importlib.resources.files("json") / "decoder.py"
print(p.is_file(), p.name, (importlib.resources.files("json") / "nope").is_file())
with open(jd.__file__, "rb") as f:
    print(p.read_bytes() == f.read())
with importlib.resources.as_file(p) as q:
    print(q.read_bytes() == p.read_bytes())
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    print(importlib.resources.files(package="json").name, [(x.category.__name__, str(x.message)) for x in w])
show("files both", lambda: importlib.resources.files("json", package="json"))
show("files int", lambda: importlib.resources.files(5))
show("files main", lambda: importlib.resources.files())
show("files both None", lambda: importlib.resources.files("json", None))
show("files package None", lambda: importlib.resources.files("json", package=None))
show("files keywords None", lambda: importlib.resources.files(anchor=None, package=None))
show("files anchor json package None", lambda: importlib.resources.files(anchor="json", package=None))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    show("files only package None", lambda: importlib.resources.files(package=None))
    print([(x.category.__name__, str(x.message)) for x in w])
show("files anchor None", lambda: importlib.resources.files(None))
show("files signature", lambda: [(n, p.default) for n, p in __import__("inspect").signature(importlib.resources.files).parameters.items()])
print("== review round 2")
sys.set_int_max_str_digits(640)
show("digits cr", lambda: ast.literal_eval("[0,\r" + "1" * 641 + ",\n0]"))
show("hex cr", lambda: ast.literal_eval("[0,\r0x" + "f" * 500 + "]")[1].bit_length())
show("digits crlf", lambda: ast.literal_eval("[0,\r\n" + "1" * 641 + "]"))
sys.set_int_max_str_digits(4300)
q = importlib.resources.files("json").joinpath(".", "decoder.py")
print(q.is_file(), q.name)
for mode in ("rb", "r"):
    f = (importlib.resources.files("json") / "decoder.py").open(mode)
    print(mode, f.readable(), f.writable())
    show("write " + mode, lambda: f.write(b"x" if mode == "rb" else "x"))
    f.close()
print("== importlib.resources of a namespace package (#6554)")
# (two directories of one namespace package: files() merges them, CPython's MultiplexedPath)
import os, tempfile
with tempfile.TemporaryDirectory() as a0, tempfile.TemporaryDirectory() as b0:
    # (their canonical paths, which __path__ has whatever TMPDIR is: Sagebrush's portions are normalized)
    a, b = os.path.realpath(a0), os.path.realpath(b0)
    for root, rel, text in ((a, "marker.txt", "a"), (a, "sub/s.txt", "as"), (b, "marker.txt", "b"), (b, "b.txt", "bb"),
                            (b, "sub/t.txt", "bt"), (b, "only_b/x.txt", "x")):
        os.makedirs(os.path.dirname(os.path.join(root, "probe_ns", rel)), exist_ok=True)
        with open(os.path.join(root, "probe_ns", rel), "w") as f:
            f.write(text)
    os.mkdir(os.path.join(a, "gone_ns"))
    sys.path[:0] = [a, b, a]
    clean = lambda s: str(s).replace(a, "A").replace(b, "B")
    import probe_ns, gone_ns
    p = importlib.resources.files("probe_ns")
    print(type(p).__name__, p.name, p.is_dir(), p.is_file(), clean(repr(p)), type(importlib.resources.files(probe_ns)).__name__)
    print([(c.name, type(c).__name__) for c in p.iterdir()])
    print((p / "marker.txt").is_file(), (p / "marker.txt").read_text(), (p / "b.txt").read_text(), clean(p / "only_b"))
    print(type(p / "sub").__name__, [c.name for c in (p / "sub").iterdir()], p.joinpath("sub/t.txt").read_text(),
          p.joinpath("sub", "s.txt").read_text(), (p / "sub" / "t.txt").read_text())
    print(clean(p / "nope"), (p / "nope").is_file(), clean(p.joinpath("nope", "x")), clean(p.joinpath("./marker.txt")),
          clean(p.joinpath("../probe_ns/marker.txt")), p.joinpath() is p, p == importlib.resources.files("probe_ns"))
    for name in ("read_bytes", "read_text", "open"):
        try:
            getattr(p, name)()
        except FileNotFoundError as e:
            print(name, "FileNotFoundError", clean(e))
    try:
        p.joinpath("")
    except StopIteration as e:
        print("joinpath ''", type(e).__name__, e.args)
    with importlib.resources.as_file(p) as d:
        print(type(d).__name__, d.name, [x.name for x in sorted(d.iterdir())], (d / "marker.txt").read_text(),
              [x.name for x in sorted((d / "sub").iterdir())], (d / "only_b" / "x.txt").read_text())
    print(os.path.exists(d))
    with importlib.resources.as_file(p / "b.txt") as f:
        print(f == p / "b.txt")
    os.rmdir(os.path.join(a, "gone_ns"))
    show("no directory", lambda: importlib.resources.files("gone_ns"))
    del sys.path[:3]
    # (files() again gives the portions as they are now: CPython's _NamespacePath, recomputed when sys.path has
    # changed or importlib.invalidate_caches() has been called since)
    os.makedirs(os.path.join(a, "live_ns"))
    os.makedirs(os.path.join(b, "live_ns"))
    for root, name in ((a, "one.txt"), (b, "two.txt")):
        with open(os.path.join(root, "live_ns", name), "w") as f:
            f.write(name[:3])
    sys.path.insert(0, a)
    import live_ns
    print("live", [c.name for c in importlib.resources.files("live_ns").iterdir()])
    sys.path.insert(0, b)
    p = importlib.resources.files("live_ns")
    print("live b, a", [c.name for c in p.iterdir()], (p / "two.txt").read_text())
    sys.path.remove(a)
    print("live b", [c.name for c in importlib.resources.files("live_ns").iterdir()])
    sys.path.insert(1, a)
    os.mkdir(os.path.join(b, "late_ns"))
    import late_ns
    os.mkdir(os.path.join(a, "late_ns"))
    with open(os.path.join(a, "late_ns", "late.txt"), "w") as f:
        f.write("late")
    print("late", [c.name for c in importlib.resources.files("late_ns").iterdir()])
    importlib.invalidate_caches()
    print("late invalidated", [c.name for c in importlib.resources.files("late_ns").iterdir()])
    # (iterdir() reads the directories at the call: a file made after it isn't listed, a directory gone raises there)
    p = importlib.resources.files("live_ns")
    it = p.iterdir()
    with open(os.path.join(b, "live_ns", "after.txt"), "w") as f:
        f.write("")
    print("iterdir", [c.name for c in it])
    import shutil
    shutil.rmtree(os.path.join(a, "live_ns"))
    shutil.rmtree(os.path.join(b, "live_ns"))
    try:
        p.iterdir()
        print("iterdir gone: no error")
    except FileNotFoundError as e:
        print("iterdir gone: FileNotFoundError", e.errno)
    del sys.path[:2]
    # (a portion added later is taken whatever else is beside it: a directory named ns.py or ns/__init__.py is no
    # module, as CPython's finder takes only a file; and an entry of a str subclass is a directory as its str is)
    class PathStr(str):
        pass
    for blocker in ("shadow_ns.py", os.path.join("shadow_ns", "__init__.py"), None):
        with tempfile.TemporaryDirectory() as c0, tempfile.TemporaryDirectory() as d0:
            c, d = os.path.realpath(c0), os.path.realpath(d0)
            for root, name, text in ((c, "shared.txt", "old"), (d, "shared.txt", "new"), (d, "added.txt", "")):
                os.makedirs(os.path.join(root, "shadow_ns"), exist_ok=True)
                with open(os.path.join(root, "shadow_ns", name), "w") as f:
                    f.write(text)
            sys.path.insert(0, c)
            sys.modules.pop("shadow_ns", None)
            import shadow_ns
            if blocker is not None:
                os.makedirs(os.path.join(d, blocker))
            sys.path.insert(0, PathStr(d) if blocker is None else d)
            for _ in range(2):
                try:
                    p = importlib.resources.files(shadow_ns)
                    print("shadow", blocker is not None and blocker.replace(os.sep, "/"), [c.name for c in p.iterdir()],
                          (p / "shared.txt").read_text())
                except Exception as e:
                    print("shadow", type(e).__name__)
            if blocker is None:
                with open(os.path.join(d, "shadow_ns", "sub.py"), "w") as f:
                    f.write("v = 1")
                import shadow_ns.sub
                print("shadow sub", shadow_ns.sub.v)
            del sys.path[:2]
            sys.modules.pop("shadow_ns", None)
            sys.modules.pop("shadow_ns.sub", None)
    # (nor is a directory named mod.py or pkg/__init__.py a module to import: the namespace package, or the package)
    with tempfile.TemporaryDirectory() as c0:
        c = os.path.realpath(c0)
        for rel in ("dir_mod.py", "dir_mod/f.txt", "dir_pkg/__init__.py/x", "dir_pkg/f.txt"):
            os.makedirs(os.path.join(c, rel) if not rel.endswith(".txt") else os.path.join(c, os.path.dirname(rel)), exist_ok=True)
            if rel.endswith(".txt"):
                with open(os.path.join(c, rel), "w") as f:
                    f.write(rel[:3])
        sys.path.insert(0, PathStr(c))
        sys.path.insert(0, b"/nonexistent")
        sys.path.insert(0, 5)
        for name in ("dir_mod", "dir_pkg"):
            try:
                m = importlib.import_module(name)
                print(name, getattr(m, "__file__", None), (importlib.resources.files(m) / "f.txt").read_text())
            except Exception as e:
                print(name, type(e).__name__)
        del sys.path[:3]
print("== _blake2 (#6532)")
import _blake2
print(_blake2.blake2b is hashlib.blake2b, _blake2.blake2s is hashlib.blake2s, _blake2.blake2b.__module__, _blake2.blake2s.__name__)
print(sorted(n for n in vars(_blake2) if not n.startswith("__")))
print([(n, getattr(_blake2, n)) for n in sorted(vars(_blake2)) if n.isupper()])
from _blake2 import blake2s as s2, BLAKE2S_MAX_DIGEST_SIZE
print(s2(b"abc", digest_size=BLAKE2S_MAX_DIGEST_SIZE).hexdigest() == hashlib.blake2s(b"abc").hexdigest())
print("== _blake2 review round 1")
# (__file__ and __builtins__ depend on how CPython builds _blake2: a shared extension, as actions/python-versions builds it,
# has __file__ and no __builtins__; a built-in one the reverse. Both are left out)
print(sorted(n for n in dir(_blake2) if n not in ("__file__", "__builtins__")))
import pickle, copy
for alg in (hashlib.blake2b, hashlib.blake2s):
    h = alg(key=bytes(range(1, 17)))
    for p in range(pickle.HIGHEST_PROTOCOL + 1):
        show(f"pickle {alg.__name__} {p}", lambda: pickle.dumps(h, protocol=p))
    show(f"reduce {alg.__name__}", lambda: h.__reduce__())
    show(f"copy {alg.__name__}", lambda: copy.copy(h))
    show(f"deepcopy {alg.__name__}", lambda: copy.deepcopy(alg(b"abc")))
    print(h.copy().hexdigest() == h.hexdigest())
print("== _blake2 review round 2")
# (a subclass's own __reduce__ is used at every protocol, by pickle and copy; CPython's types refuse subclassing, so
# the subclass is made only where that succeeds)
try:
    class _Digest(hashlib.blake2b):
        def __reduce__(self):
            return hashlib.blake2b, (b"abc",)
except TypeError:
    _Digest = None
if _Digest is None:
    print(True, True, True)
else:
    d = _Digest(b"abc")
    print(all(pickle.loads(pickle.dumps(d, protocol=p)).digest() == d.digest() for p in range(pickle.HIGHEST_PROTOCOL + 1)),
          copy.copy(d).digest() == d.digest(), copy.deepcopy(d).digest() == d.digest())
print("== digit limit before a later syntax error (#6549)")
# (CPython's parser converts a decimal literal as it reads it: one past the limit is the error, ahead of a syntax error
# after it, unless the parser never reaches it or a tokenizer error later in the source takes priority)
sys.set_int_max_str_digits(640)
N = "1" * 641
for label, src, where in [("plus space", N + " + ", 1), ("plus", N + " +", 1), ("plus next line", N + "\n+", 1),
                          ("name", "x " + N, 1), ("open paren", "(" + N, 1), ("call", "f(" + N + ",", 1),
                          ("list", "[1, " + N + ", ", 1), ("dict", "{" + N + ": 1", 1), ("dollar", N + " $", 1),
                          ("after str", "'a' " + N, 1), ("fstring", "f'{" + N + "}' +", 1), ("neg", "-" + N + " +", 1),
                          ("underscores", "1_" + N + " +", 1), ("two", N + " " + N, 1), ("not", "not " + N + " +", 1),
                          ("closed paren", "(1,\n" + N + " +\n)", 1), ("paren line", "(" + N + ",\n2\n", 1),
                          ("assign", "x = " + N, 1), ("second line", "1\n" + N, 1), ("unmatched", N + " ]", 1),
                          ("unterminated", N + " 'a", 1), ("never closed", "(1,\n" + N + "\n", 1),
                          ("zeros", "0" * 641 + " +", 0), ("hex", "0x" + N + " +", 0), ("float", N + ".5 +", 0),
                          ("imaginary", N + "j +", 0)]:
    try:
        print(label, "->", repr(ast.literal_eval(src)))
    except SyntaxError as e:
        print(label, "!", e.msg[:60], *((e.lineno, e.offset, repr(e.text[:3]), e.end_lineno, e.end_offset) if where else ()))
show("zeros ok", lambda: ast.literal_eval("0" * 641))
sys.set_int_max_str_digits(0)
show("no limit", lambda: ast.literal_eval("1" * 5000) > 0)
try:
    ast.literal_eval("1" * 5000 + " +")
except SyntaxError as e:
    print("no limit plus !", e.msg)
sys.set_int_max_str_digits(4300)
print("== review round 1 (#6549): an error's line text after a lone \\r, \\r\\n or \\n, the last line's without a newline")
sys.set_int_max_str_digits(640)
for label, src in [("cr", "\r" + N), ("cr plus", "\r" + N + " +"), ("crlf", "\r\n" + N), ("crlf plus", "\r\n" + N + " +"),
                   ("cr cr", "1\r\r" + N), ("cr name", "1\r" + N), ("cr paren", "\r\r("), ("cr plus line", "x\r+"),
                   ("cr list", "[0,\r" + N + ",\n0]")]:
    try:
        print(label, "->", repr(ast.literal_eval(src)))
    except SyntaxError as e:
        print(label, "!", e.msg[:40], e.lineno, len(e.text), repr(e.text[-4:]), e.end_lineno)
sys.set_int_max_str_digits(4300)
print("== _ast")
# (CPython's C module: the node classes are ast's own; the classes Lib/ast.py adds for old code are not _ast's)
import _ast
from _ast import AST, Name, expr
print(_ast.AST is ast.AST, Name is ast.Name, expr is ast.expr, _ast.Constant.__module__, _ast.Load.__mro__)
names = sorted(n for n in dir(_ast) if not n.startswith("_") and isinstance(getattr(_ast, n), type))
print(len(names), all(getattr(_ast, n) is getattr(ast, n) for n in names), names[:4], names[-4:])
print([n for n in ("slice", "Index", "ExtSlice", "Suite", "AugLoad", "AugStore", "Param") if hasattr(_ast, n)],
      ast.Index.__module__, hasattr(ast, "Param"))
print(isinstance(ast.Constant(1), _ast.expr), _ast.Name("x").ctx, _ast.__name__)
show("_ast nothing", lambda: _ast.nothing)
# (a missing name: CPython's message, quoted as is, with the error's name and obj; ast's the same)
for m, n in ((_ast, "can't"), (_ast, "not_a_node"), (ast, "can't"), (ast, "nothing")):
    try:
        getattr(m, n)
    except AttributeError as e:
        print(type(e).__name__, e, e.name, e.obj is m)
print(hasattr(_ast, "not_a_node"), getattr(_ast, "not_a_node", "default"))
