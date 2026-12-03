# B1030's attribute-lookup reproductions (operator.attrgetter, __weakref__, AttributeError's name and obj), with
# controls.  Recorded with CPython 3.14.6, replayed on CPython 3.14.10.
import operator
import sys
import weakref

sys.tracebacklimit = 0


def raises(f):
    try:
        f()
    except Exception as e:
        return type(e).__name__, str(e)
    return 'no exception'


def attr_path():
    class Path(str):
        def split(self, *args):
            return ['c']

        def __str__(self):
            return 'c'

    class Root:
        def __getattr__(self, name):
            return type(name).__name__

    obj = Root()
    obj.a = Root()
    obj.a.b = 1
    obj.c = 2
    dotted = operator.attrgetter(Path('a.b'))
    simple = operator.attrgetter(Path('missing'))
    mixed = operator.attrgetter(Path('a.b'), Path('missing'))
    names = tuple(type(name).__name__ for name in mixed.__reduce__()[1])
    return dotted(obj), simple(obj), mixed(obj), names


def attr_weakref():
    class Item:
        pass

    class NoWeakref:
        __slots__ = ()

    root = Item()
    root.a = Item()
    getter = operator.attrgetter('a.__weakref__')
    initial = getter(root)
    ref = weakref.ref(root.a)
    live = getter(root) is ref
    root.a = NoWeakref()
    return initial, live, raises(lambda: getter(root))[0]


def attr_metadata():
    class Item:
        def __getattr__(self, name):
            if name == 'custom':
                raise AttributeError('custom', name=None, obj=7)
            if name == 'x':
                raise AttributeError('missing')
            raise AttributeError(name)

    root = Item()
    root.a = Item()
    rows = []
    for name in ('x', 'custom'):
        try:
            operator.attrgetter('a.' + name)(root)
        except AttributeError as e:
            rows.append((e.args, e.name, e.obj is root.a, e.obj == 7))
    return rows


def attr_subclass():
    class Mixin:
        def __init_subclass__(cls):
            pass

    return tuple(raises(lambda: type('Derived', bases, {})) for bases in (
        (operator.attrgetter,), (Mixin, operator.attrgetter),
    ))


# (the review's fix round: CPython 3.14.10's rows)
def weakref_native_bases():
    rows = []
    for base in (set, frozenset, list, object):
        C = type('C', (base,), {})
        rows.append((base.__name__, raises(lambda: operator.attrgetter('__weakref__')(C())), '__weakref__' in C.__dict__,
                     raises(lambda: type('D', (base,), {'__slots__': ('__weakref__',)}).__name__)))
    class A:
        pass
    rows.append(raises(lambda: type('B', (A,), {'__slots__': ('__weakref__',)})))
    return rows


def namespace_marker_kept():
    class F:
        __sagebrush_final__ = True
    return F.__dict__.get('__sagebrush_final__'), type('G', (F,), {}).__name__


def str_alias_names():
    class Alias(str):
        __hash__ = str.__hash__
        __eq__ = str.__eq__
    class O:
        y = 10
    class OnlyEq(str):
        __eq__ = str.__eq__
    return (getattr(O(), Alias('y')), object.__getattribute__(O(), Alias('y')), type.__getattribute__(O, Alias('y')),
            operator.attrgetter(Alias('y'))(O()), raises(lambda: getattr(O(), OnlyEq('y'))))


# (the review's second round: CPython 3.14.10's rows)
def weakref_native_descendants():
    rows = []
    for base in (set, frozenset):
        Slotted = type('Slotted', (base,), {'__slots__': ('value',)})
        Child = type('Child', (Slotted,), {})
        rows.append((base.__name__, raises(lambda: operator.attrgetter('__weakref__')(Child())),
                     raises(lambda: type('Explicit', (Slotted,), {'__slots__': ('__weakref__',)})),
                     raises(lambda: type('Deeper', (Child,), {'__slots__': ('__weakref__',)}))))
    return rows


def hook_gets_the_name():
    class OnlyEq(str):
        __eq__ = str.__eq__
    class Custom(str):
        def __hash__(self):
            return 1
        def __eq__(self, other):
            return str.__eq__(self, other)
    class Hook:
        def __getattribute__(self, name):
            return 42
    class Meta(type):
        def __getattribute__(cls, name):
            return 43
    class WithMeta(metaclass=Meta):
        pass
    class Plain:
        x = 1
    return (operator.attrgetter(OnlyEq('x'))(Hook()), getattr(Hook(), OnlyEq('x')), getattr(Hook(), Custom('x')),
            getattr(WithMeta, OnlyEq('x')), raises(lambda: getattr(Plain(), OnlyEq('x'))),
            raises(lambda: getattr(Plain, OnlyEq('x'))), raises(lambda: type.__getattribute__(Plain, OnlyEq('x'))),
            getattr(Plain, OnlyEq('zz'), 5), raises(lambda: object.__getattribute__(Plain(), OnlyEq('x'))))


# (the tests review's rows, CPython 3.14.10's)
def attribute_error_keywords():
    e = AttributeError("m", name="x", obj=5)
    made = (e.args, e.name, e.obj)
    e.__init__("again")
    return made, (e.args, e.name, e.obj), raises(lambda: AttributeError("m", bogus=1))


def basic_weakref_shared():
    class O:
        pass
    o = O()
    r1 = weakref.ref(o)
    return weakref.ref(o) is r1, o.__weakref__ is r1, weakref.ref(o, lambda r: None) is not r1


def no_weakref_on_varsize():
    rows = []
    for b in (int, tuple, bytes):
        C = type("C", (b,), {})
        rows.append((b.__name__, hasattr(C(), "__weakref__"), "__weakref__" in dir(C), "__weakref__" in C.__dict__))
    return rows


def failed_class_lookup_metadata():
    class OnlyEq(str):
        __eq__ = str.__eq__
    class Plain:
        value = 1
    n = OnlyEq('value')
    rows = []
    for f in (lambda: getattr(Plain, n), lambda: operator.attrgetter(n)(Plain)):
        try:
            f()
        except AttributeError as e:
            rows.append((e.name is n, e.obj is Plain))
    return rows


def super_attrs_by_str_subclass_name():
    class Name(str):
        pass
    class C:
        pass
    class D(C):
        pass
    d = D()
    rows = []
    for k in (str, Name):
        rows.append((k.__name__,
                     operator.attrgetter(k('__thisclass__'))(super(C)) is C,
                     operator.attrgetter(k('__self__'), k('__self_class__'))(super(C, d)) == (d, D),
                     getattr(super(C, d), k('__self_class__')) is D))
    return rows


def generic_alias_attrs_by_str_subclass_name():
    class Name(str):
        pass
    a = list[int]
    return [(k.__name__, operator.attrgetter(k('__origin__'), k('__args__'))(a), getattr(a, k('__name__')))
            for k in (str, Name)]


CASES = (attr_path, attr_weakref, attr_metadata, attr_subclass, weakref_native_bases, namespace_marker_kept,
         str_alias_names, weakref_native_descendants, hook_gets_the_name, attribute_error_keywords,
         basic_weakref_shared, no_weakref_on_varsize, failed_class_lookup_metadata,
         super_attrs_by_str_subclass_name, generic_alias_attrs_by_str_subclass_name)

for i, case in enumerate(CASES, 1):
    if len(sys.argv) == 1 or str(i) in sys.argv[1:]:
        try:
            print('%02d %s' % (i, case.__name__), case())
        except Exception as e:
            print('%02d %s' % (i, case.__name__), type(e).__name__, str(e))
