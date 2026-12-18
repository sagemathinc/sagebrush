# PEP 479 for generator expressions that a consumer runs eagerly (tuple, list, set, frozenset, sum, any, all,
# sorted, min, max, str.join): a StopIteration from the element, a condition or an inner iterable leaves the
# expression as RuntimeError("generator raised StopIteration") with the StopIteration as __cause__, as CPython
# 3.14.10's generator does; one from the first iterable (evaluated outside) propagates as it is.
# test/genexp_pep479_cases.out is CPython 3.14.10's stdout.

def stop(*a):
    raise StopIteration("inner")

def run(label, f):
    try:
        r = f()
        print(label, "->", repr(r))
    except BaseException as e:
        c = e.__cause__
        print(label, "->", type(e).__name__, str(e), "| cause:", type(c).__name__ if c is not None else None, repr(str(c)) if c is not None else "")

cases = [
    ("tuple", lambda: tuple(stop() for _ in range(2))),
    ("list", lambda: list(stop() for _ in range(2))),
    ("set", lambda: set(stop() for _ in range(2))),
    ("frozenset", lambda: frozenset(stop() for _ in range(2))),
    ("sum", lambda: sum(stop() for _ in range(2))),
    ("any", lambda: any(stop() for _ in range(2))),
    ("all", lambda: all(stop() for _ in range(2))),
    ("sorted", lambda: sorted(stop() for _ in range(2))),
    ("min", lambda: min(stop() for _ in range(2))),
    ("max", lambda: max(stop() for _ in range(2))),
    ("join", lambda: ",".join(stop() for _ in range(2))),
    ("next on empty", lambda: tuple(next(iter([])) for _ in range(2))),
    ("in a condition", lambda: list(x for x in range(3) if stop())),
    ("inner iterable", lambda: list(y for x in range(2) for y in stop())),
    ("after some items", lambda: list(x if x < 2 else stop() for x in range(5))),
    # map would stop early on a StopIteration; the RuntimeError stops that
    ("under map", lambda: list(map(lambda v: tuple(stop() for _ in range(2)), [1, 2]))),
    # the first iterable is evaluated outside the generator expression: its StopIteration is not converted
    ("first iterable", lambda: tuple(x for x in stop())),
    # an iterator's own StopIteration only ends the loop
    ("normal end", lambda: tuple(x for x in iter([1, 2]))),
    ("join normal", lambda: "-".join(s for s in iter(["a", "b"]))),
]
for label, f in cases:
    run(label, f)

# a KeyError or other exception is unchanged
run("other exception", lambda: tuple({}[k] for k in [1]))

# the reviews' rows: next() with a default around a join, a filter, a StopIteration subclass, map driving it
it = iter("a")
class Row:
    def __next__(self):
        return ",".join(next(it) for _ in range(2))
run("next(Row(), default)", lambda: next(Row(), "EOF"))
it2 = iter([])
run("join filter", lambda: ",".join(s for s in "ab" if next(it2)))
class MyStop(StopIteration):
    pass
def mystop():
    raise MyStop("sub")
run("StopIteration subclass", lambda: ",".join(mystop() for _ in "a"))
it3 = iter(["a"])
run("join under map", lambda: list(map(lambda _: ",".join(next(it3) for _ in range(2)), range(3))))

# the consumer's own step runs outside the generator in CPython: a StopIteration from set's hash, any/all's truth or
# sum's add propagates as StopIteration, while one from the element (even after such steps) is still PEP 479's
class HashStop:
    def __hash__(self):
        raise StopIteration("hash")
class BoolStop:
    def __bool__(self):
        raise StopIteration("bool")
class AddStop:
    def __radd__(self, other):
        raise StopIteration("add")
run("set: the item's __hash__", lambda: set(HashStop() for _ in range(2)))
run("any: the item's __bool__", lambda: any(BoolStop() for _ in range(2)))
run("all: the item's __bool__", lambda: all(BoolStop() for _ in range(2)))
run("sum: the item's __radd__", lambda: sum(AddStop() for _ in range(2)))
run("any: element after falsy steps", lambda: any(0 if x < 2 else stop() for x in range(3)))
run("set: element after hashed steps", lambda: set(x if x < 2 else stop() for x in range(3)))

# an element that is an and/or keeps CPython's jumps: a short-circuited operand's __bool__ runs once (a __bool__
# with state shows the count), and a not element's truth test is the generator's
class Flag:
    def __init__(self, bits):
        self.bits = iter(bits)
    def __bool__(self):
        return next(self.bits)
run("any: x and 0 or 1", lambda: any(x and 0 or 1 for x in [Flag([False, True, False])]))
run("all: (x or 1) and 0", lambda: all((x or 1) and 0 for x in [Flag([True, False, True])]))
run("any: not x, exhausted", lambda: any(not x for x in [Flag([])]))
run("any: plain x, two items", lambda: any(x for x in [Flag([False]), Flag([True])]))
