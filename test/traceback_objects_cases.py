# Traceback objects: __traceback__, sys.exc_info()[2] and __exit__'s third argument, with tb_next, tb_lineno and tb_frame,
# and traceback's extract_tb, format_tb, print_tb, walk_tb, extract_stack and their classes, as CPython 3.14's.
# Run by test/traceback-objects.test.ts, compared with python3 (no caret lines here).
import io
import sys
import traceback
import types


def show(label, tb, **kw):
    print(label, [(x.name, x.lineno, x.line) for x in traceback.extract_tb(tb, **kw)])


def f():
    return 1 / 0


def g():
    return f()


def h():
    return g()


# --- in the handler
try:
    g()
except ZeroDivisionError as e:
    show("handler", e.__traceback__)
    show("exc_info", sys.exc_info()[2])
    print(e.__traceback__ is e.__traceback__, sys.exc_info()[2] is e.__traceback__, type(e.__traceback__).__name__)
    print(isinstance(e.__traceback__, types.TracebackType), e.__traceback__ is None, bool(e.__traceback__))
    saved = e
show("after", saved.__traceback__)

# --- the object
tb = saved.__traceback__
while tb is not None:
    print(tb.tb_lineno, tb.tb_frame.f_code.co_name, tb.tb_frame.f_code.co_filename == __file__, tb.tb_frame.f_globals is globals())
    tb = tb.tb_next
print(saved.__traceback__.tb_next is saved.__traceback__.tb_next, saved.__traceback__.tb_next.tb_frame.f_back is saved.__traceback__.tb_frame)
print([(fr.f_code.co_name, n) for fr, n in traceback.walk_tb(saved.__traceback__)])
print([x for x in dir(saved.__traceback__) if x.startswith("tb_")])
show("from tb_next", saved.__traceback__.tb_next)

# --- limit
for n in (None, 0, 1, 2, 10, -1, -2, -10):
    show(f"limit {n}", saved.__traceback__, limit=n)
print("".join(traceback.format_tb(saved.__traceback__)), end="")
print(traceback.format_tb(saved.__traceback__, 1) == traceback.format_tb(saved.__traceback__)[:1])
out = io.StringIO()
traceback.print_tb(saved.__traceback__, file=out)
traceback.print_tb(saved.__traceback__, -1, out)
print(out.getvalue(), end="")
sys.tracebacklimit = 1
show("tracebacklimit", saved.__traceback__)
del sys.tracebacklimit
print(traceback.extract_tb(None), traceback.format_tb(None))
for bad in (lambda: traceback.extract_tb(), lambda: traceback.format_tb(saved.__traceback__, 1, 2), lambda: traceback.extract_tb(5)):
    try:
        bad()
    except Exception as e:
        print(type(e).__name__)

# --- never raised
print(ValueError(1).__traceback__, traceback.extract_tb(ValueError(1).__traceback__))


# --- caught inside a function, deeper than its caller
def catcher():
    try:
        h()
    except ZeroDivisionError as e:
        show("catcher", e.__traceback__)
        return e


kept = catcher()
show("returned", kept.__traceback__)

# --- raised again: bare, by name, in another function, through a finally
def bare():
    try:
        g()
    except ZeroDivisionError:
        raise


def named():
    try:
        g()
    except ZeroDivisionError as e:
        raise e


def fin():
    try:
        g()
    finally:
        len("x")


for how in (bare, named, fin):
    try:
        how()
    except ZeroDivisionError as e:
        show(how.__name__, e.__traceback__)
        print("".join(x for x in traceback.format_exception(e)[1:-1]).count("File "))

try:
    raise kept
except ZeroDivisionError as e:
    show("raised once more", e.__traceback__)
    first = e.__traceback__
    try:
        raise e
    except ZeroDivisionError as again:
        show("same frame", again.__traceback__)
        show("the one before", first)
try:
    raise saved.with_traceback(None)
except ZeroDivisionError as e:
    show("with_traceback(None)", e.__traceback__)
try:
    raise ValueError("other").with_traceback(kept.__traceback__.tb_next)
except ValueError as e:
    show("with_traceback(tb_next)", e.__traceback__)

# --- from
try:
    try:
        g()
    except ZeroDivisionError as e:
        raise KeyError("k") from e
except KeyError as e:
    show("raise from", e.__traceback__)
    show("its cause", e.__cause__.__traceback__)
    show("its context", e.__context__.__traceback__)

# --- assigned
x = ValueError("x")
x.__traceback__ = kept.__traceback__
show("assigned", x.__traceback__)
print(x.__traceback__ is kept.__traceback__)
x.__traceback__ = None
print(x.__traceback__)
print("".join(traceback.format_exception(ValueError("y"), ValueError("y"), kept.__traceback__.tb_next)), end="")
for v in (5, "tb"):
    try:
        x.__traceback__ = v
    except TypeError as e:
        print(e)


# --- with
class CM:
    def __exit__(self, t, v, tb):
        show("__exit__", tb)
        print(tb is v.__traceback__)
        return self.swallow

    def __enter__(self):
        return self

    def __init__(self, swallow):
        self.swallow = swallow


with CM(True):
    g()


def through():
    with CM(False):
        g()


try:
    through()
except ZeroDivisionError as e:
    show("through with", e.__traceback__)

import contextlib


@contextlib.contextmanager
def cm():
    yield


try:
    with cm():
        g()
except ZeroDivisionError as e:
    show("contextmanager", e.__traceback__)


# --- assigned, and the exception goes on without another raise of it: the frames it goes through since are added
def assign(v):
    try:
        g()
    except ZeroDivisionError as e:
        e.__traceback__ = v
        raise


def assign_twice(v):
    try:
        try:
            g()
        except ZeroDivisionError as e:
            e.with_traceback(None)
            e.__traceback__ = v
            raise
    except ZeroDivisionError as e:
        show("in the same frame", e.__traceback__)
        print(e.__traceback__ is None)
        raise


class Assign:
    def __init__(self, v):
        self.v = v

    def __enter__(self):
        return self

    def __exit__(self, t, v, tb):
        v.__traceback__ = self.v


def assign_exit(v):
    with Assign(v):
        g()


def assign_generator(v):
    def paused():
        try:
            g()
        except ZeroDivisionError as e:
            e.__traceback__ = v
            yield 1
            raise

    list(paused())


def assign_deeper(v):
    try:
        assign(v)
    finally:
        len("x")


for how in (assign, assign_twice, assign_exit, assign_generator, assign_deeper):
    for v in (None, kept.__traceback__, kept.__traceback__.tb_next):
        try:
            how(v)
        except ZeroDivisionError as e:
            show(how.__name__, e.__traceback__)
            print("".join(traceback.format_exception(e)).count("File "))
print(isinstance(kept.__traceback__.tb_frame, types.FrameType))


# --- a generator, comprehensions, a lambda and an async function
def gen():
    yield 1
    g()


it = gen()
next(it)
try:
    next(it)
except ZeroDivisionError as e:
    show("generator", e.__traceback__)
try:
    [g() for i in range(2)]
except ZeroDivisionError as e:
    show("comprehension", e.__traceback__)
try:
    list(g() for i in range(2))
except ZeroDivisionError as e:
    show("generator expression", e.__traceback__)
try:
    (lambda: g())()
except ZeroDivisionError as e:
    show("lambda", e.__traceback__)

class Pause:
    def __await__(self):
        yield 1


async def inner():
    await Pause()
    g()


async def outer():
    try:
        await inner()
    except ZeroDivisionError as e:
        show("async", e.__traceback__)


c = outer()
c.send(None)
try:
    c.send(None)
except StopIteration:
    pass
try:
    {n: [g() for i in range(2)] for n in range(3)}
except ZeroDivisionError as e:
    print("".join(x for x in traceback.format_exc().splitlines(True) if "File" in x), end="")
    show("nested comprehensions", e.__traceback__)

# --- a group, and what split() makes of it
try:
    try:
        g()
    except ZeroDivisionError as e:
        raise ExceptionGroup("eg", [e, ValueError(1)])
except ExceptionGroup as eg:
    show("group", eg.__traceback__)
    match, rest = eg.split(ZeroDivisionError)
    show("group match", match.__traceback__)
    show("in the match", match.exceptions[0].__traceback__)
    print(rest.exceptions[0].__traceback__)


# --- the classes
s = traceback.extract_tb(kept.__traceback__)
print(type(s).__name__, isinstance(s, list), len(s), s[0], s[0].filename == __file__, tuple(s[1])[1:], len(s[0]), s[0][1])
print(s.format() == traceback.format_list(s), s == traceback.StackSummary.from_list(s), s[0].locals)
print(traceback.format_list([("a.py", 3, "f", "x = 1"), ("a.py", 4, "g", None), ("a.py", 5, "h", "")]))
print(traceback.FrameSummary("a.py", 3, "f", line="  x = 1 ") == ("a.py", 3, "f", "x = 1"), traceback.FrameSummary("a.py", 3, "f", locals={"n": 1}).locals)
print(traceback.format_list([("a.py", 3, "f", "x")] * 5 + [("a.py", 4, "f", "y")]))
e = traceback.StackSummary.extract(traceback.walk_tb(kept.__traceback__), limit=2)
print([(x.name, x.lineno, x.line) for x in e])


def stack():
    return traceback.extract_stack()


print([(x.name, x.lineno, x.line) for x in stack()], [x.name for x in traceback.extract_stack(limit=1)])
