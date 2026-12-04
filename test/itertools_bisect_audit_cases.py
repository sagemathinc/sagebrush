# B1030's reproductions, plus controls for sharing, recovery and callback order.
import bisect
import copy
import heapq
import itertools
import math
import pickle
import sys

sys.tracebacklimit = 0


def raises(f):
    try:
        f()
    except Exception as e:
        return type(e).__name__, str(e)
    return 'no exception'


class Source:
    def __init__(self, values):
        self.values = iter(values)
        self.iterations = 0

    def __iter__(self):
        self.iterations += 1
        return self

    def __next__(self):
        value = next(self.values)
        if isinstance(value, Exception):
            raise value
        return value


class Counted(Source):
    def __next__(self):
        super().__next__()
        return self.iterations


def bisect_sentinel():
    rows = []
    for f in (bisect.insort_left, bisect.insort_right, bisect.insort):
        values = [1]
        f(values, 2, hi=-1, key=int)
        f(values, 3, hi=-2, key=int)
        rows.append(values)
    return rows


def nan_identity():
    a = float('nan')
    b = float('nan')
    separate = [len(list(g)) for _, g in itertools.groupby([a, b])]
    shared = [len(list(g)) for _, g in itertools.groupby([a, a])]
    heap = heapq.nsmallest(2, iter('ab'), key=lambda _: float('nan'))
    c = math.inf - math.inf
    d = math.inf - math.inf
    return separate, shared, heap, a is float(a), a == a, len({a, b}), math.nan in [math.nan], [c] == [d]


def group_recovery():
    g = itertools.groupby([0, 1], key=lambda x: 1 / x)
    first = raises(lambda: next(g))
    second = next(g)[0]

    def key(x):
        if not x:
            raise StopIteration('k')
        return x

    g = itertools.groupby([0, 1], key)
    stop = raises(lambda: next(g))
    recovered = next(g)[0]

    g = itertools.groupby(Source([0, ValueError('source'), 0, 1]))
    _, part = next(g)
    group_first = next(part)
    failure = raises(lambda: next(part))
    return first, second, stop, recovered, group_first, failure, next(part), next(g)[0]


def boundary_retry():
    comparisons = iter([False, True])

    class Key:
        def __eq__(self, other):
            return next(comparisons)

    groups = itertools.groupby([0, 1], lambda _: Key())
    _, part = next(groups)
    return next(part), next(part, None), next(part, None)


def group_acquisition():
    source = Counted([0, 0])
    return [(k, list(g)) for k, g in itertools.groupby(source)], source.iterations


def iterator_reentry():
    def key(x):
        if x == 0:
            try:
                return next(groups)[0]
            except ValueError:
                return -1
        return x

    groups = itertools.groupby([0, 1, 2], key)

    class Reentrant(Source):
        def __next__(self):
            if super().__next__() == 0:
                try:
                    return next(rows)[0]
                except ValueError:
                    return -1
            return 7

    rows = itertools.zip_longest(Reentrant([0, 1, 1]))
    return next(groups)[0], next(rows), next(rows), next(rows, None)


def heap_order():
    seen = []

    class K:
        def __init__(self, x):
            self.x = x

        def __lt__(self, other):
            if not seen:
                seen.append(self.x)
            return self.x < other.x if seen[0] < 2100 else self.x > other.x

    result = heapq.nsmallest(2501, iter(range(2501)), key=K)
    return seen[0], result[0], result[-1]


def tee_nested():
    a, = itertools.tee('ab', 1)
    b, c = itertools.tee(a)
    return a is b, next(b), next(a, None), list(c), list(a), list(b)


def tee_acquisition():
    source = Counted([0, 0])
    empty = itertools.tee(source, 0)
    before = source.iterations
    fork, = itertools.tee(source, 1)
    return empty, before, next(fork), source.iterations


def tee_index():
    class Index:
        def __index__(self):
            return 2

        def __getattribute__(self, name):
            if name == '__index__':
                return lambda: 1
            return super().__getattribute__(name)

    class BadIndex:
        def __index__(self):
            return 0.0

    return len(itertools.tee([], Index())), raises(lambda: itertools.tee([], BadIndex())), raises(lambda: itertools.tee([], -2**63-1))


def product_lazy():
    first = next(itertools.product('ab', repeat=21))
    empty = next(itertools.product(*(['ab'] * 21), []), None)
    return len(first), ''.join(first), empty, list(itertools.product('ab', [1, 2]))


def product_overflow():
    return raises(lambda: itertools.product([], repeat=2**60)), list(itertools.product(repeat=2**62))


def tee_size():
    return len(itertools.tee([7, 8], 1228801))


def bisect_bounds():
    class Index:
        def __index__(self):
            return 1

    values = []
    bad_hi = raises(lambda: bisect.insort_left(values, 42, hi=0.0, key=int))
    return bisect.bisect_left([], 0, lo=Index(), key=int), raises(lambda: bisect.bisect([], 0, lo=2**63)), bad_hi, values


def bisect_sequence():
    class Sequence:
        def __getitem__(self, index):
            return (1, 3, 5)[index]

    return raises(lambda: bisect.bisect_left({}, 0, key=int)), bisect.bisect_right(Sequence(), 3, hi=3)


def bisect_retry():
    calls = []

    class Key:
        def __lt__(self, other):
            calls.append('lt')
            return NotImplemented if len(calls) == 1 else True

    return bisect.bisect_left([Key()], Key(), key=lambda x: x), calls


def tee_reentry():
    class Reentrant(Source):
        def __next__(self):
            if super().__next__() == 0:
                return next(peer)
            return 7

    first, peer = itertools.tee(Reentrant([0, 1]))
    return raises(lambda: next(first)), next(peer), next(first)


def tee_stop():
    first, peer = itertools.tee(Source([StopIteration('x'), 3]))
    try:
        next(first)
    except StopIteration as e:
        stop = (type(e).__name__, str(e), e.value)
    return stop, next(peer), next(first)


def tee_serialization():
    fork, = itertools.tee(Source([1, 2]), 1)
    clone = copy.copy(fork)
    return raises(lambda: next(copy.deepcopy(fork))), raises(lambda: next(pickle.loads(pickle.dumps(fork)))), next(clone), next(fork)


def tee_keyword():
    return raises(lambda: itertools.tee([], n=0))[0]


def iterator_types():
    g = itertools.groupby('a')
    part = next(g)[1]
    names = [type(x).__name__ for x in (g, part, itertools.product(), itertools.zip_longest())]
    classes = (itertools.groupby, itertools.product, itertools.zip_longest)
    children = [type('Child', (cls,), {'__init__': lambda self, *args: None}) for cls in classes]
    return names, [issubclass(child, cls) for child, cls in zip(children, classes)], next(children[1]('ab'))


# (the review's fix round: CPython 3.14.10's rows)
def readonly_subclasses():
    rows = []
    for base in (itertools.product, itertools.zip_longest, itertools.groupby):
        class Child(base):
            def __setattr__(self, name, value):
                raise AttributeError("instances are read-only")
        first = next(Child("ab"))
        rows.append((first[0], list(first[1])) if base is itertools.groupby else first)
    return rows


def exhaustion_context():
    def gen():
        yield 7
        return "done"
    rows = []
    for make in (lambda: itertools.groupby(gen()), lambda: itertools.zip_longest(gen()),
                 lambda: itertools.tee(gen(), 1)[0], lambda: itertools.batched(gen(), 1)):
        x = make()
        next(x)
        try:
            next(x)
        except StopIteration as e:
            rows.append((e.value, e.__context__))
    return rows


def product_pickle():
    import types
    return (raises(lambda: pickle.dumps(itertools.product("ab"), protocol=4)),
            raises(lambda: copy.copy(itertools.zip_longest("ab"))),
            raises(lambda: copy.deepcopy(itertools.groupby("ab"))),
            raises(lambda: bisect.bisect_left(types.MappingProxyType({0: 10, 1: 20}), 15)))


CASES = (
    bisect_sentinel, nan_identity, group_recovery, boundary_retry, group_acquisition,
    iterator_reentry, heap_order, tee_nested, tee_acquisition, tee_index, product_lazy,
    product_overflow, tee_size, bisect_bounds, bisect_sequence, bisect_retry, tee_reentry, tee_stop,
    tee_serialization, tee_keyword, iterator_types, readonly_subclasses, exhaustion_context,
    product_pickle,
)

for i, case in enumerate(CASES, 1):
    if len(sys.argv) == 1 or str(i) in sys.argv[1:]:
        try:
            print('%02d %s' % (i, case.__name__), case())
        except Exception as e:
            print('%02d %s' % (i, case.__name__), type(e).__name__, str(e))
