class Meta(type):
    @classmethod
    def __getitem__(cls, item):
        return cls.__name__, item


class C(metaclass=Meta):
    pass


print(C[3], Meta[4] if hasattr(type, '__getitem__') else 'plain type has no hook')

class A:
    __init_subclass__ = print


class B(A, end='!'):
    pass


print('builtin hook')

class Generic:
    __class_getitem__ = len


print(Generic[[]], Generic[[1, 2]])

class Normal:
    def __class_getitem__(cls, item):
        return cls.__name__, item

    def __init_subclass__(cls, **kw):
        print('normal hook', cls.__name__, sorted(kw.items()))


class Child(Normal, flag=3):
    pass


print(Child[8])

class S(str):
    pass


C = type('C', (), {S('__slots__'): ('x',), S('__qualname__'): 'Outer.C'})
x = C()
x.x = 9
print('x' in vars(C), hasattr(x, '__dict__'), C.__qualname__, x.x)

class PlainDict(dict):
    def __getitem__(self, key):
        return ('unused',)


C = type('Plain', (), PlainDict(__slots__=('x',)))
print('x' in vars(C), 'unused' in vars(C))

class MappingDict(dict):
    def __iter__(self):
        return super().__iter__()

    def __getitem__(self, key):
        print('read', key)
        return ('other',)


C = type('Mapped', (), MappingDict(__slots__=('x',)))
print('x' in vars(C), 'other' in vars(C))

bases = (object,)
C = type('C', bases, {'__slots__': ()})
print(C.__bases__ is bases)

class Bases(tuple):
    pass


bases = Bases((object,))
C = type('C', bases, {})
print(C.__bases__ is bases, type(C.__bases__) is Bases)

class Observe:
    def __init_subclass__(cls):
        print('hook sees original bases', cls.__bases__ is observed_bases)


observed_bases = (Observe,)
type('Observed', observed_bases, {})

class SnapshotDict(dict):
    def __iter__(self):
        return super().__iter__()

    def keys(self):
        print('snapshot keys')
        return ['__slots__']

    def __getitem__(self, key):
        self['extra'] = 1
        return ('z',)


C = type('Snapshot', (), SnapshotDict(__slots__=('x',)))
print('z' in vars(C), 'extra' in vars(C))

class AliasedIterDict(dict):
    __iter__ = dict.__iter__

    def __getitem__(self, key):
        return ('unused',)


C = type('Aliased', (), AliasedIterDict(__slots__=('x',)))
print('x' in vars(C), 'unused' in vars(C))

class UncomparedKey(str):
    __hash__ = str.__hash__

    def __eq__(self, other):
        raise RuntimeError('not compared during construction')


C = type('Uncompared', (), {UncomparedKey('ordinary'): 1})
print(C.__name__)

key = S('kept_name')
C = type('KeptName', (), {key: 1})
print(next(k for k in vars(C) if k == 'kept_name') is key)
C.kept_name = 2
print(next(k for k in vars(C) if k == 'kept_name') is key, C.kept_name)
del C.kept_name
C.kept_name = 3
print(type(next(k for k in vars(C) if k == 'kept_name')) is str)
