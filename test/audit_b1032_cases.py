"""Inputs for the CPython output pinned in audit_b1032_cases.out."""
import copy
import functools
import inspect
import math
import os.path
import sys
import weakref
from collections import OrderedDict, defaultdict
from types import CodeType, MappingProxyType as M, SimpleNamespace as N

sys.tracebacklimit = 0


def show(call):
    try:
        print(call())
    except Exception as exc:
        print(type(exc).__name__ + ':', str(exc))


def error_type(call):
    try:
        call()
    except Exception as exc:
        return type(exc).__name__
    return 'no exception'


def case_01():
    class C:
        x = 0
        y = 2
    p = C.__dict__
    items = p.items()
    C.x = 1
    print(p['x'], ('x', 1) in items)
    it = iter(p)
    C.z = 3
    print(error_type(lambda: next(it)), p['z'])
    del C.y
    print('y' in p, 'z' in C.__dict__)


def case_02():
    class D(dict):
        def __getitem__(self, key):
            return 2
    class WithIter(D):
        def __iter__(self):
            return dict.__iter__(self)
    print(N(D(x=1), y=3), N([('x', 1)], y=2))
    print(N(WithIter(x=1), y=3))


def case_03():
    n = N(old=0)
    show(lambda: n.__init__({'x': 1, 2: 3}, y=4))
    print(vars(n))


def case_04():
    n = N(**{'x': 0, '1': 1, '0': 2})
    n.z = 3
    del n.x
    n.x = 4
    print(list(vars(n)), repr(n))


def case_05():
    n = N(x=1)
    d = vars(n)
    show(lambda: setattr(n, '__dict__', {}))
    show(lambda: delattr(n, '__dict__'))
    print(d is vars(n), n.x)


def case_07():
    calls = []
    def annotation_factory():
        calls.append('called')
        return int
    def f(x: annotation_factory()) -> list[int]:
        pass
    s = inspect.signature(f, annotation_format=4)
    print(s.parameters['x'].annotation, s.return_annotation, calls)
    print(inspect.signature(f), calls)
    def literal(x: 1 + 2, y: 'a' + 'b'):
        pass
    print(inspect.get_annotations(literal, format=4))


def case_08():
    def f(a, /, b=2):
        pass
    class F:
        __code__ = f.__code__
        __name__ = 'f'
        __defaults__ = f.__defaults__
        __kwdefaults__ = None
        def __call__(self, *a):
            pass
    print(type(f.__code__) is CodeType, type(compile('0', '', 'eval')) is CodeType)
    print(inspect.signature(F()))


def case_09():
    print(inspect.signature(int.from_bytes))
    print(inspect.signature(object.__init__))
    print(inspect.signature(object().__init__))


def case_10():
    d = defaultdict(int, {'a': 2, 'b': 3})
    for obj in (d, M(d)):
        result = {'a': 1, 'x': 4} | obj
        print(type(result).__name__, result.default_factory is int, list(result.items()))


def case_11():
    class Q:
        def __ne__(self, other):
            return False
    d = OrderedDict()
    print(d != Q(), M(d) != Q(), d.__ne__(Q()) is NotImplemented)


def case_12():
    def f(x, /, *args, b=0, **kw):
        y = 1
        return list(locals())
    print(f(1, 2, b=3, c=4), f(1))


# Comment on the source fixture.
def source_fixture(): return 1


def case_13():
    print(repr(inspect.getsource(source_fixture)))
    print(inspect.getsourcelines(source_fixture)[1] == source_fixture.__code__.co_firstlineno)
    print(inspect.findsource(source_fixture)[1] + 1 == source_fixture.__code__.co_firstlineno)
    print(os.path.basename(inspect.getfile(source_fixture)))
    print(inspect.getsourcefile(source_fixture) == inspect.getfile(source_fixture))
    print(repr(inspect.getcomments(source_fixture)))
    print(error_type(lambda: inspect.getsource(len)))


def case_14():
    print(inspect.signature(len), error_type(lambda: inspect.signature(functools.reduce)))


def case_15():
    def f(*args):
        pass
    for text in ('(x, /)', '(x, /, y=(1, 2), *, z=False)', '(x: int)', '(x=side_effect())'):
        f.__text_signature__ = text
        try:
            print(inspect.signature(f))
        except ValueError:
            print('ValueError')


def case_16():
    import annotationlib
    def f(x: Missing, y: list[Missing]):
        pass
    p = inspect.signature(f, annotation_format=annotationlib.Format.FORWARDREF).parameters
    print(isinstance(p['x'].annotation, annotationlib.ForwardRef), p['x'].annotation.__forward_arg__)
    print(p['y'].annotation.__args__[0].__forward_arg__)
    print(error_type(lambda: inspect.signature(f)))


def case_17():
    show(lambda: inspect.signature(lambda a: 0, annotation_format=5))
    show(lambda: inspect.signature(lambda a: 0, annotation_format=2))


def case_18():
    def f():
        pass
    f.__wrapped__ = 42
    print(error_type(lambda: inspect.signature(f)), inspect.signature(f, follow_wrapped=False))


def case_19():
    print(inspect.Parameter('℘', 0).name)
    print(error_type(lambda: inspect.Parameter('ͺ', 0)))


def case_20():
    print(N({'x': 1}), N([('x', 1)]))
    print(error_type(lambda: N({}, {})))


def case_21():
    class Key(str):
        pass
    key = Key('x')
    n = N({key: 1}, y=2)
    print(n, next(iter(vars(n))) is key, n.x)


def case_22():
    class C(N):
        def __setattr__(self, name, value):
            raise RuntimeError('setter ran')
    print(vars(N(__dict__=1)), vars(C(x=1)))
    c = C()
    c.__init__(x=2)
    print(c.x, error_type(lambda: setattr(c, 'x', 3)))


def case_23():
    class C(N):
        __slots__ = ('slot',)
    c = C(x=1)
    c.slot = 2
    c.after = 3
    print(c, c.x, c.slot, vars(c))


def case_24():
    n = N()
    vars(n)[1] = 2
    n.x = 3
    print(vars(n), repr(n))


def case_25():
    class C(N):
        pass
    class Plain:
        pass
    class Other(N):
        pass
    n = N()
    print(error_type(lambda: setattr(n, '__class__', C)), type(n) is N)
    c = C(x=1)
    print(error_type(lambda: setattr(c, '__class__', Plain)), c.x)
    c.__class__ = Other
    print(type(c) is Other, c.x)


def case_26():
    n = N()
    n.x = n
    print(repr(n))


def case_27():
    class C(N):
        pass
    class NoRef(N):
        __slots__ = ()
    class Ref(N):
        __slots__ = ('__weakref__',)
    print(error_type(lambda: weakref.ref(N())), error_type(lambda: weakref.ref(NoRef())))
    c, r = C(), Ref()
    print(weakref.ref(c)() is c, weakref.ref(r)() is r)


def case_28():
    n = N(x=1, keep=7)
    r = copy.replace(n, x=2, y=3)
    print(n, r, r is n)


def case_29():
    n = N(x=1)
    fn, args, state = n.__reduce__()
    print(fn is N, args, state is vars(n))


def case_30():
    print(N.__new__(N, x=1))


def case_31():
    class HasItem:
        def __getitem__(self, index):
            return index + 1
    print(M(range(1))[0], M(HasItem())[2])
    print(error_type(lambda: M([])), error_type(lambda: M(())))


def case_32():
    print(repr(M(mapping={})), repr(M.__new__(M, {})))
    print(repr(M.__new__(M, mapping={'x': 1})))


def case_33():
    alias = M[str, int]
    print(alias, alias.__origin__ is M, alias.__args__ == (str, int))


def case_34():
    class C:
        @staticmethod
        def __init__():
            pass
    class D:
        @classmethod
        def __init__(cls, *, x):
            cls.x = x
    print(inspect.signature(C().__init__), D(x=2).x)


def case_35():
    g = (i for i in [1])
    def f(x):
        yield x
    print(type(g.gi_code) is CodeType, g.gi_code.co_varnames, f(1).gi_code is f.__code__)


def case_36():
    class Rev:
        def keys(self):
            return ('x',)
        def __getitem__(self, key):
            return 1
        def __reversed__(self):
            return iter(('x',))
    it = reversed(M(Rev()))
    print(type(it).__name__, next(it), type(iter([])).__name__)


# Review round: the rows each fix of the first review pins (CPython 3.14.10).
@functools.wraps(functools.reduce)
def reduce_wrapper(*args, **kwargs):
    return functools.reduce(*args, **kwargs)


class HasReduce:
    r = functools.reduce


def case_r01():
    print(inspect.signature(reduce_wrapper, follow_wrapped=False))
    show(lambda: inspect.signature(functools.reduce))
    show(lambda: inspect.signature(reduce_wrapper))
    print(type(functools.reduce).__name__, functools.reduce.__module__, repr(functools.reduce))
    print(HasReduce().r(lambda a, b: a + b, [1, 2]), functools.reduce(lambda a, b: a + b, [1, 2], initial=10))


lambda_fixture = lambda x: x + 1


def decorate(f):
    return f


@decorate
def decorated_fixture(x):
    return x
    # a comment indented as the body


def nested_fixture():
    def inner(a,
              b):
        return a + b
    return inner


class ClassFixture:
    """doc"""
    def method(self):
        pass


def case_r02():
    print(repr(inspect.getsource(lambda_fixture)))
    print(inspect.getsourcelines(lambda_fixture)[1] == lambda_fixture.__code__.co_firstlineno)
    print(repr(inspect.getsource(decorated_fixture)))
    print(repr(inspect.getsource(nested_fixture())))
    print(repr(inspect.getsource(ClassFixture)))
    print(repr(inspect.getsource(ClassFixture.method)))
    print(os.path.basename(inspect.getfile(sys._getframe())), inspect.isframe(sys._getframe()))


def qualified_fixture(x: Missing.member, z: list[Missing.attr]):
    pass


def case_r03():
    import annotationlib
    a = annotationlib.get_annotations(qualified_fixture, format=annotationlib.Format.FORWARDREF)
    print(type(a['x']).__name__, a['x'].__forward_arg__, a['x'].__owner__ is qualified_fixture)
    print(a['z'].__origin__ is list, type(a['z'].__args__[0]).__name__, a['z'].__args__[0].__forward_arg__)
    print(annotationlib.get_annotations(qualified_fixture, format=annotationlib.Format.STRING))


class ListAnnotations:
    __annotations__ = [('x', int)]

    def __call__(self):
        pass


def case_r04():
    import annotationlib
    show(lambda: annotationlib.get_annotations(123))
    for fmt in (annotationlib.Format.VALUE, annotationlib.Format.FORWARDREF):
        try:
            annotationlib.get_annotations(ListAnnotations(), format=fmt)
        except ValueError as e:
            print(str(e).endswith('.__annotations__ is neither a dict nor None'))


def case_r05():
    from annotationlib import ForwardRef, Format
    print(ForwardRef('int').evaluate(globals=globals()), ForwardRef('list[int]').evaluate())
    show(lambda: ForwardRef('Nope').evaluate(globals=globals()))
    print(ForwardRef('Nope').evaluate(format=Format.FORWARDREF), ForwardRef('Nope').evaluate(format=Format.STRING))
    print(ForwardRef('x').evaluate(locals={'x': 3}), ForwardRef('int') == ForwardRef('int'))
    print(hash(ForwardRef('int')) == hash(ForwardRef('int')))


class SlotA(N):
    __slots__ = ('s',)


class SlotB(N):
    __slots__ = ('s',)


class SlotC(N):
    __slots__ = ('t',)


def case_r06():
    o = SlotA(x=1)
    o.s = 5
    o.__class__ = SlotB
    print(type(o).__name__, o.s, o.x, vars(o))
    show(lambda: setattr(SlotA(), '__class__', SlotC))


class WeakNS(N):
    pass


class NoWeakNS(N):
    __slots__ = ()


class AddWeakNS(NoWeakNS):
    __slots__ = ('__weakref__',)


def case_r07():
    def redeclare():
        class Again(WeakNS):
            __slots__ = ('__weakref__',)
    show(redeclare)
    o = AddWeakNS()
    print(hasattr(o, '__weakref__'), o.__weakref__, hasattr(WeakNS(), '__weakref__'), hasattr(NoWeakNS(), '__weakref__'))
    r = weakref.ref(o)
    print(o.__weakref__ is r)


def case_r08():
    print((lambda: x for x in [1]).gi_code.co_varnames)
    print((x for x in [1]).gi_code.co_varnames, ((x, y) for x in [1] for y in [2]).gi_code.co_varnames)


def case_r09():
    print(len.__text_signature__, inspect.signature(len))


class OwnGetitemDeque(__import__('collections').deque):
    def __getitem__(self, i):
        return 'own'


def case_t01():
    import array
    import collections
    show(lambda: M(collections.deque([7, 8])))
    show(lambda: M(type('D', (collections.deque,), {})()))
    print(M(OwnGetitemDeque())[0], M(range(3))[1], M('abc')[1], M(b'abc')[1], M(array.array('b', [1]))[0], M(memoryview(b'a'))[0])
    print(M(collections.UserList([1]))[0])


def text_signature(text):
    def f(*a):
        pass
    f.__text_signature__ = text
    return inspect.signature(f)


def case_t02():
    for text in ('(a)->int', '(a, a)', '(x: int)', '($module, x, /)', '($self, x)'):
        show(lambda: text_signature(text))


def case_t03():
    import collections
    show(lambda: M())
    show(lambda: M({}, {}))
    show(lambda: N(x=1).__replace__(1))
    show(lambda: [] | collections.defaultdict())
    show(lambda: collections.defaultdict() | [])


# Review round 2 (CPython 3.14.10).
def case_s01():
    import pickle
    print(pickle.loads(pickle.dumps(functools.reduce)) is functools.reduce)
    print(pickle.loads(pickle.dumps(functools.reduce, protocol=2)) is functools.reduce)


tuple_fixture = (
    lambda: 1,
    2,
)


backslash_fixture = lambda: 1  # a comment ending in a backslash \
sentinel_after = 2


def case_s03():
    print(repr(inspect.getsource(tuple_fixture[0])))
    print(repr(inspect.getsource(backslash_fixture)))


def case_s05():
    print(([x for _ in [0]] for x in [1]).gi_code.co_varnames)
    print(({y: z for z in [0]} for y in [1]).gi_code.co_varnames)


if len(sys.argv) == 2:
    globals()['case_' + sys.argv[1]]()
else:
    # (06, distinct NaN identities, is a documented deviation: design/python-deviations.md)
    cases = [str(i).zfill(2) for i in range(1, 37)]
    cases += sorted(n[5:] for n in list(globals()) if n.startswith(('case_r', 'case_s', 'case_t')))
    for case in cases:
        if 'case_' + case not in globals():
            continue
        print('[' + case + ']')
        globals()['case_' + case]()
