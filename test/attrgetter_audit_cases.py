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


class _NoHash(str):
    __hash__ = None


class _Hash0(str):
    def __hash__(self):
        return 0


class _HashK(str):
    def __hash__(self):
        return 12345


class _EqTrue(str):
    __hash__ = str.__hash__

    def __eq__(self, other):
        return True


class _EqFalse(str):
    __hash__ = str.__hash__

    def __eq__(self, other):
        return False


_NAME_KINDS = (_NoHash, _Hash0, _HashK, _EqTrue, _EqFalse)


def _found(f):
    try:
        v = f()
    except Exception as e:
        return type(e).__name__
    return 'found' if v is not None and not isinstance(v, str) else v


def generic_alias_attrs_by_custom_hash_name():
    # (an alias's own attribute by its value, then by the name's hash and equality: an unhashable name, or one
    # hashing or comparing otherwise than str, finds nothing; the origin's attribute likewise)
    GA = type(list[int])
    rows = [getattr(list[int], _NoHash('__args__'), 'default')]
    for k in _NAME_KINDS:
        for n in ('__origin__', '__args__', 'append'):
            rows.append((k.__name__[1:], n, _found(lambda: getattr(list[int], k(n))), _found(lambda: getattr(list[int], k(n), 'default')),
                         _found(lambda: operator.attrgetter(k(n))(list[int])), _found(lambda: GA.__getattribute__(list[int], k(n)))))
    rows.append(raises(lambda: getattr(list[int], _NoHash('__args__'))))
    rows.append(raises(lambda: getattr(list[int], _Hash0('append'))))
    return rows


def super_attrs_by_custom_hash_name():
    # (unbound: the super object's own attributes, nothing by an unhashable name; bound: the MRO walk's dict lookups
    # raise for an unhashable name, except __class__ and an empty walk)
    class C:
        pass
    class D(C):
        pass
    d = D()
    rows = [raises(lambda: super.__getattribute__(super(C), _NoHash('__thisclass__')))]
    for k in _NAME_KINDS:
        rows.append((k.__name__[1:],
                     _found(lambda: getattr(super(C), k('__thisclass__'))), _found(lambda: getattr(super(C), k('__thisclass__'), 'default')),
                     _found(lambda: operator.attrgetter(k('__self__'))(super(C, d))), _found(lambda: getattr(super(C, d), k('__self_class__'), 'default')),
                     _found(lambda: super.__getattribute__(super(D, d), k('__thisclass__'))),
                     _found(lambda: getattr(super(D, d), k('__init__'), 'default')),
                     _found(lambda: getattr(super(D, d), k('__class__'), 'default'))))
    rows.append(raises(lambda: getattr(super(C, d), _NoHash('__self__'), 'default')))
    rows.append(raises(lambda: getattr(super(object, object()), _NoHash('__self__'))))
    rows.append(raises(lambda: getattr(super(D, d), _Hash0('__self__'))))
    return rows


def generic_alias_lookup_by_non_str():
    return raises(lambda: type(list[int]).__getattribute__(list[int], 1))


class _Folded(str):
    # (hashes and compares as its lower-case spelling: finds a key spelled otherwise)
    def __hash__(self):
        return hash(self.lower())

    def __eq__(self, other):
        return self.lower() == other.lower()


class _Twin(str):
    # (payload '__args__', hashing and comparing as '__origin__')
    def __hash__(self):
        return hash('__origin__')

    def __eq__(self, other):
        return other == '__origin__'


class _EqRaises(str):
    __hash__ = str.__hash__

    def __eq__(self, other):
        raise ValueError('eq')


class _Counted(str):
    calls = 0

    def __hash__(self):
        _Counted.calls += 1
        return hash(self.lower())

    def __eq__(self, other):
        return self.lower() == other.lower()


class _Parent:
    answer = 42

    def meth(self):
        return 'meth'


class _Child(_Parent):
    pass


def _four(obj, n):
    # (getattr, getattr with a default, attrgetter, the type's __getattribute__)
    def one(f):
        try:
            v = f()
        except Exception as e:
            return '%s: %s' % (type(e).__name__, e)
        return v if isinstance(v, (int, str, type(None))) else getattr(v, '__qualname__', type(v).__name__)
    return (one(lambda: getattr(obj, n)), one(lambda: getattr(obj, n, 'default')),
            one(lambda: operator.attrgetter(n)(obj)), one(lambda: type(obj).__getattribute__(obj, n)))


def _counted(obj, n):
    _Counted.calls = 0
    v = getattr(obj, _Counted(n), 'default')
    return (n, v if isinstance(v, (int, str)) else getattr(v, '__qualname__', '?'), _Counted.calls)


def super_attrs_by_equal_name():
    # (the MRO walk and the super object's own attributes find a key spelled otherwise that the name's hash and
    # equality match; a failing comparison raises in the walk and finds nothing among its own)
    c = _Child()
    rows = [getattr(super(_Child, c), _Folded('ANSWER'), 'default')]
    for label, s in (('bound', super(_Child, c)), ('unbound', super(_Child)), ('type', super(_Child, _Child))):
        for n in (_Folded('ANSWER'), _Folded('METH'), _Folded('__THISCLASS__'), _Folded('__SELF__'),
                  _Folded('__SELF_CLASS__'), _Folded('__CLASS__'), _Folded('MISSING'), _EqRaises('answer'),
                  _EqRaises('__thisclass__')):
            rows.append((label, type(n).__name__[1:], str.__str__(n)) + _four(s, n))
    rows += [_counted(super(_Child, c), n) for n in ('answer', '__thisclass__', 'missing')]
    rows += [_counted(super(_Child), n) for n in ('answer', '__thisclass__')]
    return rows


def generic_alias_attrs_by_equal_name():
    # (the alias's own attributes by the type lookup, and the origin's by type_getattro's, find a key spelled
    # otherwise that the name's hash and equality match; a failing comparison finds nothing)
    from types import GenericAlias
    rows = [getattr(GenericAlias(_Parent, int), _Folded('ANSWER'), 'default'), getattr(list[int], _Twin('__args__'), 'default')]
    for label, a in (('Parent', GenericAlias(_Parent, int)), ('list', list[int])):
        for n in (_Folded('ANSWER'), _Folded('METH'), _Folded('__CLASS__'), _Folded('__ORIGIN__'), _Twin('__args__'),
                  _EqRaises('answer'), _EqRaises('__args__')):
            rows.append((label, type(n).__name__[1:], str.__str__(n)) + _four(a, n))
    rows += [_counted(GenericAlias(_Parent, int), n) for n in ('answer', 'missing', '__origin__')]
    return rows


class _TwinBases(str):
    # (payload '__bases__', one of the alias's own by its value, hashing and comparing as '__origin__')
    def __hash__(self):
        return hash('__origin__')

    def __eq__(self, other):
        return other == '__origin__'


def generic_alias_subclass_instance_attrs():
    # (an alias's own attribute name, by its value, is looked up as object's generic lookup does it: the type's
    # data descriptor, then the instance dict, then the type's other attribute; any other name is the origin's,
    # even with an instance attribute of that name)
    from types import GenericAlias
    class Alias(GenericAlias):
        pass
    class Described(GenericAlias):
        __bases__ = property(lambda self: 'property')
        __origin__ = property(lambda self: 'origin property')
        __mro_entries__ = 'class value'

        def __reduce__(self):
            return 'method'
    a = Alias(list, int)
    a.__bases__ = 'instance bases'
    a.__ORIGIN__ = 'instance ORIGIN'
    a.extra = 'instance extra'
    d = Described(list, int)
    inst = object.__getattribute__(d, '__dict__')
    inst.update(__bases__='instance bases', __origin__='instance origin', __mro_entries__='instance entries',
                __reduce__='instance reduce')
    rows = []
    for label, obj in (('Alias', a), ('Described', d), ('list', list[int])):
        for n in ('__bases__', _Folded('__bases__'), _TwinBases('__bases__'), _NoHash('__bases__'), '__origin__',
                  _Folded('__origin__'), '__mro_entries__', '__reduce__', 'extra', '__dict__'):
            # (a method by its name: a bound builtin method's qualified name is not this row's subject)
            rows.append((label, type(n).__name__.lstrip('_'), str.__str__(n))
                        + tuple(v.rsplit('.', 1)[-1] if isinstance(v, str) and v.endswith('__') else v for v in _four(obj, n)))
    # (how many times the name is hashed: once by the type lookup, and once more by the instance dict's lookup unless
    # the type lookup found a data descriptor)
    rows += [_counted(a, n) for n in ('__bases__', '__origin__')]
    rows += [_counted(d, n) for n in ('__bases__', '__origin__', '__mro_entries__', '__reduce__')]
    # (setting: the error's type only, its message is not this row's subject)
    rows.append(raises(lambda: setattr(a, '__origin__', 1))[0])
    rows.append(raises(lambda: setattr(list[int], '__bases__', 1))[0])
    return rows


def _as_field(field, payload='__bases__'):
    # (a name whose value is payload, hashing and comparing as field)
    class _Field(str):
        def __hash__(self):
            return hash(field)

        def __eq__(self, other):
            return other == field
    return _Field(payload)


def _inst_dict(a):
    # (the instance's own __dict__, by object's lookup: '__dict__' is not one of the alias's own names)
    try:
        return sorted(object.__getattribute__(a, '__dict__'))
    except AttributeError:
        return 'no __dict__'


def generic_alias_internal_fields_not_attrs():
    # (the instance dict the alias's own names look into is the instance's __dict__ alone: a name hashing and
    # comparing as one of the runtime's fields of the alias (its origin, args, starred flag, parameters) or of a super
    # object finds nothing, while a value the program set there is found; the alias still reads its own state)
    from types import GenericAlias
    class Alias(GenericAlias):
        pass
    fields = ('starred', 'origin', 'args', 'params', 'parameters', '$starred', '$params', '$cls', 'unpacked')
    rows = []
    for label, a in (('Alias', Alias(list, int)), ('unpacked', next(iter(Alias(list, int)))),
                     ('parametrized', Alias(list, int)), ('list', list[int])):
        if label == 'parametrized':
            a.__parameters__
        rows.append((label, _inst_dict(a)))
        for f in fields:
            rows.append((label, f) + _four(a, _as_field(f)))
    a = Alias(list, int)
    a.starred = 'user value'
    a.params = 'user params'
    rows.append(('set', _inst_dict(a), repr(a), a.__unpacked__, a.__parameters__, a == list[int]))
    for f in ('starred', 'params', 'origin'):
        rows.append(('set', f) + _four(a, _as_field(f)))
    rows.append(('set', 'starred as itself') + _four(a, 'starred'))
    c = _Child()
    for label, s in (('bound', super(_Child, c)), ('unbound', super(_Child)), ('type', super(_Child, _Child))):
        for f in ('cls', 'obj', 'starred'):
            rows.append((label, f) + _four(s, _as_field(f, '__thisclass__')))
    return rows


CASES = (attr_path, attr_weakref, attr_metadata, attr_subclass, weakref_native_bases, namespace_marker_kept,
         str_alias_names, weakref_native_descendants, hook_gets_the_name, attribute_error_keywords,
         basic_weakref_shared, no_weakref_on_varsize, failed_class_lookup_metadata,
         super_attrs_by_str_subclass_name, generic_alias_attrs_by_str_subclass_name,
         generic_alias_attrs_by_custom_hash_name, super_attrs_by_custom_hash_name, generic_alias_lookup_by_non_str,
         super_attrs_by_equal_name, generic_alias_attrs_by_equal_name, generic_alias_subclass_instance_attrs,
         generic_alias_internal_fields_not_attrs)

for i, case in enumerate(CASES, 1):
    if len(sys.argv) == 1 or str(i) in sys.argv[1:]:
        try:
            print('%02d %s' % (i, case.__name__), case())
        except Exception as e:
            print('%02d %s' % (i, case.__name__), type(e).__name__, str(e))
