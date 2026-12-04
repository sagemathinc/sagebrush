# Each row is pinned from CPython. Pass row numbers to run a subset.
import sys
sys.tracebacklimit = 0

from functools import lru_cache, reduce
import itertools as it
import math
from operator import add
import warnings

cases = {}


def case(n):
    def register(f):
        cases[n] = f
        return f
    return register


def result(f):
    try:
        return f()
    except BaseException as e:
        return (type(e).__name__, str(e))


def error_type(f):
    value = result(f)
    return value[0] if type(value) is tuple else value


@case(1)
def complex_hash():
    z = 1.5 + 0j
    return hash(z), hash(z) == hash(1.5), {z: 9}[1.5]


@case(2)
def nan_identity():
    x, y = float('nan'), float('nan')
    a = [x]
    z = complex(x, 0)
    return (x is y, len({x, y}), a == [x], a == [y], x == x,
            hash(x) != 0, hash(x) == hash(x), {x: 1, y: 2}[x],
            float(x) is x, math.nan is math.nan, (math.inf - math.inf) is x,
            hash(z) == hash(z), {z: 3}[z])


@case(3)
def groupby_recovers():
    def key(x):
        if x == 0:
            raise ValueError('key')
        return x

    g = it.groupby([0, 1, 1, 0, 2], key)
    first = result(lambda: next(g))
    k, group = next(g)
    items = [next(group), next(group), result(lambda: next(group))]
    last, rest = next(g)
    return first, k, items, list(group), last, list(rest)


@case(4)
def tee_clone():
    a, = it.tee(range(4), 1)
    first = next(a)
    b, = it.tee(a, 1)
    c, d = it.tee(b)
    return (first, a is b, b is c, next(a), next(b), next(c), list(d),
            list(a), list(b), list(c))


class ChangesIterator:
    def __init__(self):
        self.values = iter([2, 3])
        self.calls = 0

    def __iter__(self):
        self.calls += 1
        return self if self.calls == 1 else iter([99])

    def __next__(self):
        return next(self.values)


@case(5)
def iterator_reuse():
    sources = [ChangesIterator() for _ in range(4)]
    values = (reduce(add, sources[0], 0), list(it.pairwise(sources[1])),
              list(it.batched(sources[2], 1)),
              [(k, list(g)) for k, g in it.groupby(sources[3])])
    return values, [s.calls for s in sources]


@case(6)
def count_add():
    class Number:
        def __int__(self):
            return 0

        def __add__(self, other):
            return 7

        def __iadd__(self, other):
            return 8

    start = Number()
    c = it.count(start)
    class Int(int):
        def __add__(self, other):
            return 42

    fast = it.count(Int(7), Int(1))
    slow = it.count(Int(2**63), Int(1))
    return (next(c) is start, next(c), next(c),
            type(next(fast)).__name__, next(fast),
            type(next(slow)).__name__, next(slow))


@case(7)
def tee_index():
    class Index:
        def __index__(self):
            return 1

    n = Index()
    n.__index__ = lambda: 2
    return len(it.tee([], n)), error_type(lambda: it.tee([], -(2**63) - 1))


@case(8)
def inherited_comparison():
    class A:
        def __eq__(self, other):
            return type(self).__name__

    class B(A):
        pass

    return A() == B()


class EqualBytes(bytes):
    def __eq__(self, other):
        return True


@case(9)
def bytes_equality():
    return b'a' == EqualBytes(b'b')


@case(10)
def bytes_inequality():
    return 0 != EqualBytes()


@case(11)
def partial_sort():
    keyed = [{0}, {1}, {1, 2}, {0, 1, 2}]
    return (sorted([1, 0, float('nan')]),
            sorted(range(len(keyed)), key=lambda i: keyed[i], reverse=True))


@case(12)
def list_sort_detaches():
    a = [2, 1]
    a.sort(key=lambda x: -x if a else x)
    b = [2, 1]
    err = result(lambda: b.sort(key=lambda x: (b.append(0), x)[1]))
    return a, err, b


@case(13)
def reverse_once():
    class Flag:
        calls = 0

        def __bool__(self):
            self.calls += 1
            return self.calls == 1

    flag = Flag()
    return sorted([1, 2], reverse=flag), flag.calls


@case(14)
def freeze_typed():
    class Flag:
        calls = 0
        enabled = True

        def __bool__(self):
            self.calls += 1
            return self.enabled

    flag = Flag()
    decorate = lru_cache(typed=flag)
    before = flag.calls
    f = decorate(lambda x: type(x).__name__)
    flag.enabled = False
    return f(1.0), f(True), before, flag.calls, f.cache_parameters()['typed'] is flag


@case(15)
def lazy_product():
    first = next(it.product(range(2), repeat=20))
    return (len(first), sum(first), list(it.product('ab', range(2))),
            list(it.product([], repeat=2)), list(it.product(repeat=0)))


@case(16)
def tee_fanout():
    tees = it.tee(range(6), 300000)
    return len(tees), next(tees[-1]), next(tees[0]), next(tees[-1])


@case(17)
def count_retries():
    class Number:
        attempts = 0

        def __int__(self):
            return 0

        def __add__(self, other):
            self.attempts += 1
            if self.attempts < 3:
                raise ValueError('add')
            return 7

    start = Number()
    c = it.count(start)
    return (result(lambda: next(c)), result(lambda: next(c)),
            next(c) is start, next(c), start.attempts)


@case(18)
def tee_reentrant():
    class Source:
        attempts = 0

        def __iter__(self):
            return self

        def __next__(self):
            self.attempts += 1
            if self.attempts == 1:
                return next(b)
            return 1

    a, b = it.tee(Source())
    return result(lambda: next(a)), next(a), next(b)


@case(19)
def tee_checks_iterator():
    class Source(ChangesIterator):
        def __iter__(self):
            self.calls += 1
            if self.calls == 2:
                raise ValueError('second iter')
            return self

    return result(lambda: len(it.tee(Source()))), next(it.tee(ChangesIterator())[0])


@case(20)
def islice_index_failure():
    class Index:
        def __index__(self):
            raise KeyboardInterrupt('index')

    return (error_type(lambda: it.islice([], Index())),
            error_type(lambda: it.islice([], Index(), 1)),
            error_type(lambda: it.islice([], 0, 1, Index())))


@case(21)
def batched_strict_at_construction():
    class Flag:
        def __bool__(self):
            raise ValueError('strict')

    return result(lambda: bool(it.batched([], 1, strict=Flag())))


@case(22)
def chain_allocates_subtype():
    class C(it.chain):
        def __new__(cls, *args):
            raise ValueError('new')

        def __init__(self, *args):
            raise ValueError('init')

    c = C.from_iterable([[1], [], [2]])
    return type(c) is C, list(c)


@case(23)
def iterator_keywords():
    return (result(lambda: list(it.cycle(iterable=[]))),
            error_type(lambda: it.pairwise(iterable=[])),
            error_type(lambda: it.tee([], n=1)),
            error_type(lambda: it.islice(iterable=[])),
            list(it.combinations(iterable=[1], r=1)))


@case(24)
def iterator_types():
    names = [(it.product, ()), (it.count, ()), (it.groupby, ([],)),
             (it.islice, ([], 0)), (it.pairwise, ([],)),
             (it.permutations, ([],)), (it.combinations, ([], 0)),
             (it.combinations_with_replacement, ([], 0)),
             (it.zip_longest, ()), (it.batched, ([], 1))]
    def instantiate(cls, args):
        class Sub(cls):
            def __init__(self, *args):
                pass

        return isinstance(cls(*args), cls), isinstance(Sub(*args), cls)

    class Product(it.product):
        def __init__(self, *args):
            pass

    return [instantiate(cls, args) for cls, args in names], list(Product([1, 2]))


@case(25)
def reduce_keywords():
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        errors = (result(lambda: reduce(int, sequence=[3])),
                  result(lambda: reduce(int, [1], sequence=[3])))
        return errors, len(caught), reduce(add, [3], initial=2)


@case(26)
def sort_comparison_direction():
    class Key:
        def __init__(self, x):
            self.x = x

        def __lt__(self, other):
            if self.x < other.x:
                raise ValueError('extra comparison')
            return False

    return sorted([0, 1], key=Key)


@case(27)
def sorted_length_hint():
    class Source:
        def __iter__(self):
            return iter([0])

        def __len__(self):
            raise ValueError('length hint')

    return result(lambda: sorted(Source()))


@case(28)
def mixed_buffer_ordering():
    return bytearray(b'a') < memoryview(b'b')


@case(29)
def cache_hash_once():
    class Key:
        calls = 0

        def __hash__(self):
            self.calls += 1
            if self.calls > 1:
                raise ValueError('second hash')
            return 17

    def verify(size):
        old, new = Key(), Key()
        f = lru_cache(size)(lambda x: 7)
        return f(old), f(new), old.calls, new.calls, f.cache_info().currsize

    return [verify(size) for size in (1, 2, None)]


@case(30)
def cache_size_range():
    def size(n):
        return lru_cache(n)(int).cache_info().maxsize

    return (error_type(lambda: size(2**63)), size(2**63 - 1),
            size(-(2**100)), type(size(True)).__name__)


@case(31)
def cache_requires_callable():
    return result(lambda: tuple(lru_cache()(0).cache_info()))


@case(32)
def int_subclass_hash():
    class N(int):
        pass

    class Key:
        def __hash__(self):
            return N(7)

    k = Key()
    return hash(k), {k: 1}[k]


@case(33)
def decimal_hash():
    from decimal import Decimal, getcontext, localcontext
    from fractions import Fraction

    half = Decimal('0.5')
    hashes = [hash(Decimal(v)) for v in
              ('0.5', '0.1', '-0', '-1', '1e1000', '-1e-1000', 'Infinity', '-Infinity')]
    d = {half: 'half', Decimal('0.1'): 'tenth'}
    nan = Decimal('NaN')
    prec = getcontext().prec
    with localcontext(prec=5):
        rounded = str(Decimal(1) / Decimal(3))
    return (hashes, d[0.5], d[Fraction(1, 10)], hash(nan) != 0,
            result(lambda: hash(Decimal('sNaN'))), rounded, getcontext().prec == prec)


# (the review's fix round: CPython 3.14.10's rows)
@case(34)
def count_step_at_maxsize():
    class Step(int):
        def __radd__(self, other):
            return 41
    c = it.count(sys.maxsize, Step(1))
    plain = it.count(sys.maxsize - 1)
    return [next(c) for _ in range(3)], [next(plain) for _ in range(3)]


@case(35)
def batched_resumes():
    class Source:
        def __init__(self):
            self.items = iter([1, StopIteration, 2, 3, 4])
        def __iter__(self):
            return self
        def __next__(self):
            v = next(self.items)
            if v is StopIteration:
                raise StopIteration
            return v
    b = it.batched(Source(), 2)
    strict = it.batched(Source(), 2, strict=True)
    return [next(b, 'end') for _ in range(4)], result(lambda: next(strict)), next(strict, 'end')


@case(36)
def islice_argument_errors():
    class Bad:
        def __index__(self):
            raise KeyError('k')
    rows = []
    for args in ((-1,), (-2,), (2**63,), (Bad(),), (-1, -1), (-2, -1), (-1, 0), (0, -2), (2**70, 1),
                 (Bad(), -1), (-1, Bad()), (0, -2, Bad()), (0, None, 2**63), (0, None, Bad()), (0, 2**63 - 1, 1)):
        try:
            rows.append(list(it.islice(range(3), *args)))
        except ValueError as e:
            rows.append(str(e).split(' ')[0])
    return rows


@case(37)
def iterators_refuse_copy_and_pickle():
    import copy
    import pickle
    class Child(it.product):
        pass
    made = [it.product('ab', 'cd'), it.count(), it.batched('ab', 1), it.groupby('ab'), it.islice('ab', 1),
            it.pairwise('ab'), it.permutations('ab'), it.combinations('ab', 1),
            it.combinations_with_replacement('ab', 1), it.zip_longest('ab'), Child('ab')]
    return ([result(lambda: copy.copy(x)) for x in made], [error_type(lambda: copy.deepcopy(x)) for x in made],
            [error_type(lambda: pickle.dumps(x, 4)) for x in made], next(made[0]))


for n in map(int, sys.argv[1:]) if len(sys.argv) > 1 else sorted(cases):
    print(n, repr(result(cases[n])))
