# Generators, coroutines and exception dispatch as CPython 3.14's (an audit's findings): next() resumes a yield with
# None; throw()'s arguments go to a delegate as they are, normalized only where no delegate takes them (an invalid
# one raised to the caller, the generator untouched; a class not instantiated before a delegate's throw() sees it);
# `yield from` a list has no send() or throw(); a GeneratorExit thrown in at a `yield from` closes the delegate (its
# RuntimeError if it ignores it) and is raised in the delegating generator; closing one generator never raises in
# another; an except clause's tuple is checked whole; a cause is an exception class, an instance or None;
# cr_running and gi_suspended; a coroutine awaited twice at once; aiter's result checked; anext's default;
# traceback.format_stack.  Values and exception types compared with CPython line for line by
# generators-dispatch.test.ts
import sys
import traceback
import types
import warnings

warnings.simplefilter("ignore")
# (every generator made here kept to the end: none is finalized while the cases run, which CPython's reference
# counting would do at once and Sagebrush's collector at no set time)
keep = []


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = f"!! {type(e).__name__} {e}"
    print(f"{label} | {r}")


def steps(g, ops):
    keep.append(g)
    out = []
    for op in ops:
        try:
            if op == "next":
                out.append(repr(next(g)))
            elif op == "close":
                out.append(repr(g.close()))
            elif isinstance(op, tuple) and op[0] == "send":
                out.append(repr(g.send(op[1])))
            elif isinstance(op, tuple) and op[0] == "throw":
                out.append(repr(g.throw(*op[1:])))
        except StopIteration as e:
            out.append(f"Stop({e.value!r})")
        except BaseException as e:
            out.append(f"{type(e).__name__}({e})")
    return out


# next() resumes `v = yield` with None
def resume():
    while True:
        v = yield
        print("got", repr(v), v is None)


g = resume()
show("resume values", lambda: steps(g, ["next", "next", ("send", 3), ("send", None), "next"]))


def resume2():
    v = yield 1
    w = yield (v, v is None)
    return (v, w)


show("resume2", lambda: steps(resume2(), ["next", "next", "next"]))


# an invalid throw: raised to the caller, the generator untouched
def catches():
    try:
        yield 1
    except BaseException as e:
        print("generator caught", type(e).__name__)
        yield "caught"
    yield 2


for args in ((0,), ("x",), (ValueError, ValueError(), 5), (ValueError(), "v"), (ValueError, 1, 2), (None,), (int,)):
    g = catches()
    next(g)
    show(f"invalid throw{args!r}", lambda: steps(g, [("throw",) + args, "next", "next"]))
g = catches()
show("throw into a new generator", lambda: steps(g, [("throw", ValueError), "next"]))
g = catches()
next(g)
show("valid throw", lambda: steps(g, [("throw", KeyError, "k"), "next", "next"]))


# yield from a list: no send(), no throw()
def from_list():
    try:
        r = yield from [1, 2]
        print("from_list result", r)
    except BaseException as e:
        print("from_list caught", type(e).__name__, e)
        yield "caught"
    yield "end"


g = from_list()
show("list delegation send", lambda: steps(g, ["next", ("send", 5), "next", "next"]))
g = from_list()
show("list delegation throw", lambda: steps(g, ["next", ("throw", ValueError("x")), "next", "next"]))
g = from_list()
show("list delegation next", lambda: steps(g, ["next", "next", "next", "next"]))
g = from_list()
show("list delegation send None", lambda: steps(g, ["next", ("send", None), "next"]))
g = from_list()
show("list delegation close", lambda: steps(g, ["next", "close", "next"]))


def from_range():
    r = yield from range(3)
    return r


show("range delegation", lambda: steps(from_range(), ["next", ("send", None), "next", "next"]))
show("range delegation send", lambda: steps(from_range(), ["next", ("send", 1)]))
show("tuple delegation", lambda: steps((lambda: (yield from (1, 2)))(), ["next", "next", "next"]))
show("str delegation throw", lambda: steps((lambda: (yield from "ab"))(), ["next", ("throw", KeyError)]))


# a GeneratorExit thrown in at a `yield from`
def stubborn():
    try:
        yield 1
    except GeneratorExit:
        yield 2


def delegating():
    try:
        r = yield from stubborn()
        print("delegating result", r)
    except BaseException as e:
        print("delegating caught", type(e).__name__, e)
        yield "after"
    return 7


g = delegating()
show("throw GeneratorExit into a stubborn delegate", lambda: steps(g, ["next", ("throw", GeneratorExit), "next", "next"]))
g = delegating()
show("close a stubborn delegate", lambda: steps(g, ["next", "close", "next", "next"]))


def polite():
    try:
        yield 1
    finally:
        print("polite closed")
    return "polite returns"


def delegating2():
    try:
        r = yield from polite()
        print("delegating2 result", r)
    except GeneratorExit:
        print("delegating2 GeneratorExit")
        raise
    yield "never"


g = delegating2()
show("close through a polite delegate", lambda: steps(g, ["next", "close", "next"]))
g = delegating2()
show("throw GeneratorExit() through a polite delegate", lambda: steps(g, ["next", ("throw", GeneratorExit()), "next"]))


def swallow():
    try:
        yield 1
    except GeneratorExit:
        return "swallowed"


def outer_swallow():
    r = yield from swallow()
    print("outer_swallow got", r)
    yield "after"


g = outer_swallow()
show("close where the delegate returns on GeneratorExit", lambda: steps(g, ["next", "close", "next"]))


# closing one generator never raises in another
def inner_empty():
    yield from []
    print("done")
    return "inner"


def closer():
    try:
        yield 1
    finally:
        print("finally consumed", list(inner_empty()))
        r = yield from inner_empty()
        print("finally delegated", r)


g = closer()
show("close running an unrelated delegation in finally", lambda: steps(g, ["next", "close"]))


# a class thrown through a custom delegate is not instantiated first
class E(Exception):
    def __init__(self, *a):
        print("constructor", a)
        super().__init__(*a)


class Custom:
    def __iter__(self):
        return self

    def __next__(self):
        return 1

    def throw(self, *args):
        print("delegate", [a.__name__ if isinstance(a, type) else repr(a) for a in args])
        return 2

    def close(self):
        print("custom closed")


def through_custom():
    yield from Custom()


g = through_custom()
show("throw a class through a custom delegate", lambda: steps(g, ["next", ("throw", E), ("throw", E, "v"), ("throw", 0), ("throw", E, None, None), "close"]))


class NoThrow:
    def __iter__(self):
        return self

    def __next__(self):
        return 1


def through_nothrow():
    try:
        yield from NoThrow()
    except BaseException as e:
        print("through_nothrow caught", type(e).__name__)
        yield "caught"


g = through_nothrow()
show("throw a class through a delegate with no throw()", lambda: steps(g, ["next", ("throw", E, "w"), "next"]))
g = through_nothrow()
show("throw 0 through a delegate with no throw()", lambda: steps(g, ["next", ("throw", 0), "next"]))


def nested_inner():
    try:
        yield "inner"
    except BaseException as e:
        print("nested_inner caught", type(e).__name__)
        yield "inner caught"


def nested_outer():
    inner = nested_inner()
    keep.append(inner)
    try:
        yield from inner
    except BaseException as e:
        print("nested_outer caught", type(e).__name__)
        yield "outer caught"


g = nested_outer()
show("throw a class through a generator delegate", lambda: steps(g, ["next", ("throw", E, "z"), "next"]))
g = nested_outer()
show("throw 0 through a generator delegate", lambda: steps(g, ["next", ("throw", 0), "next"]))


# an except clause's tuple is checked whole; a cause is an exception class, an instance or None
def handler(spec):
    try:
        raise ValueError("v")
    except spec:
        return "handled"


for spec in ((ValueError, 0), (0, ValueError), (ValueError, (KeyError,)), (ValueError, KeyError), [ValueError], ValueError, (), (KeyError,)):
    show(f"except {spec!r}", lambda: handler(spec))


class C:
    def __new__(cls):
        return ValueError("made")


class D(Exception):
    def __new__(cls, *a):
        return 0


class F(Exception):
    def __new__(cls, *a):
        return ValueError("from F")


def raiser(exc, cause):
    raise exc from cause


for exc, cause in ((KeyError(), C), (KeyError(), ValueError), (KeyError(), ValueError("c")), (KeyError(), None), (KeyError(), 5),
                   (KeyError(), D), (KeyError(), F), (D, None), (F, None), (KeyError, ValueError)):
    def go():
        try:
            raiser(exc, cause)
        except BaseException as e:
            return (type(e).__name__, str(e), type(e.__cause__).__name__, e.__suppress_context__)
    show(f"raise {exc!r} from {cause!r}", go)


# generator and coroutine state
def stateful():
    print("inside", g_state.gi_running)
    yield 1


g_state = stateful()
show("gi_running before", lambda: g_state.gi_running)
next(g_state)
show("gi_running paused", lambda: g_state.gi_running)


async def running():
    return c_state.cr_running


c_state = running()
show("cr_running inside", lambda: steps(c_state, [("send", None)]))


class Suspend:
    def __await__(self):
        v = yield "suspended"
        return v


async def inner_coro():
    return await Suspend()


async def awaiter(c):
    return await c


ic = inner_coro()
a1 = awaiter(ic)
show("first awaiter", lambda: a1.send(None))
a2 = awaiter(ic)
show("second awaiter", lambda: a2.send(None))
show("first awaiter resumes", lambda: steps(a1, [("send", 2)]))
a2.close()


# aiter and anext
class A:
    def __aiter__(self):
        return []


class AI:
    def __aiter__(self):
        return self

    async def __anext__(self):
        raise StopAsyncIteration


show("aiter(A())", lambda: aiter(A()))
show("aiter(AI())", lambda: type(aiter(AI())).__name__)
show("aiter(1)", lambda: aiter(1))
show("anext(1)", lambda: anext(1))


async def use_anext():
    a = await anext(AI(), 42)
    try:
        await anext(AI())
    except StopAsyncIteration:
        b = "stop"
    return a, b


show("anext default", lambda: steps(use_anext(), [("send", None)]))


async def agen_like():
    return await anext(AI(), None)


show("anext default None", lambda: steps(agen_like(), [("send", None)]))

# traceback.format_stack
show("format_stack at top level", lambda: [l.replace(__file__, "FILE") for l in traceback.format_stack()])


def f1():
    return f2()


def f2():
    return [l.replace(__file__, "FILE") for l in traceback.format_stack()]


show("format_stack in calls", f1)
show("format_stack limit 1", lambda: len(traceback.format_stack(limit=1)))
show("format_stack limit -1", lambda: [l.replace(__file__, "FILE") for l in traceback.format_stack(limit=-1)])
show("format_stack of a frame", lambda: len(traceback.format_stack(sys._getframe())))

# a class whose construction raises: that exception is thrown in
class BadConstructor(Exception):
    def __new__(cls, *a):
        raise LookupError("construction failed")


def catches_all():
    try:
        yield 1
    except BaseException as e:
        yield type(e).__name__


show("throw a class whose construction raises", lambda: steps(catches_all(), ["next", ("throw", BadConstructor), "next"]))


# a GeneratorExit with an invalid traceback while delegating: the child closed, the TypeError to the caller
def child_ge():
    try:
        yield "child"
    finally:
        print("child closed")


def parent_ge():
    try:
        yield from child_ge()
    except TypeError as e:
        yield ("caught", "TypeError", str(e))
    return "outer done"


show("throw GeneratorExit with a bad traceback while delegating", lambda: steps(parent_ge(), ["next", ("throw", GeneratorExit, None, 42), "next"]))


# a custom delegate's throw looked up once; a throw of None called
class LoggedDelegate:
    log = []

    def __iter__(self):
        return self

    def __next__(self):
        return 1

    def __getattr__(self, name):
        LoggedDelegate.log.append(name)
        raise AttributeError(name)


class NoneThrow:
    throw = None

    def __iter__(self):
        return self

    def __next__(self):
        return 1


def through(d):
    try:
        yield from d
    except BaseException as e:
        yield (type(e).__name__, str(e))


LoggedDelegate.log = []
show("a missing throw looked up once", lambda: (steps(through(LoggedDelegate()), ["next", ("throw", ValueError("original"))]), [n for n in LoggedDelegate.log if n == "throw"]))
show("a throw of None", lambda: steps(through(NoneThrow()), ["next", ("throw", ValueError("original"))]))


# a delegate's StopIteration value, not its args
class StopValue:
    def __iter__(self):
        return self

    def __next__(self):
        e = StopIteration("args")
        e.value = "value"
        raise e


def take_value():
    r = yield from StopValue()
    return r


show("yield from a StopIteration with its own value", lambda: steps(take_value(), ["next"]))


# anext(it, default): an anext_awaitable, its own __await__; an error from the wrapped __await__ goes on
class Exhausted:
    def __aiter__(self):
        return self

    async def __anext__(self):
        raise StopAsyncIteration


a = anext(Exhausted(), 42)
show("anext default type", lambda: (type(a).__name__, a.__await__() is a))
show("anext default stepped", lambda: steps(a, [("send", None)]))


class BadAwait:
    def __await__(self):
        raise StopAsyncIteration("iter creation failed")


class GivesBadAwait:
    def __anext__(self):
        return BadAwait()


async def await_bad():
    return await anext(GivesBadAwait(), 42)


show("anext default, the wrapped __await__ raising", lambda: steps(await_bad(), [("send", None)]))


# async for keeps its own messages
async def af(x):
    async for _ in x:
        pass


class ListAiter:
    def __aiter__(self):
        return []


show("async for over 17", lambda: steps(af(17), [("send", None)]))
show("async for whose __aiter__ returns a list", lambda: steps(af(ListAiter()), [("send", None)]))


# a coroutine ignoring GeneratorExit
class Pause:
    def __await__(self):
        yield "paused"


async def stubborn_coro():
    try:
        await Pause()
    except GeneratorExit:
        await Pause()


c = stubborn_coro()
c.send(None)
show("close a coroutine that ignores GeneratorExit", lambda: c.close())


# raise from: the metaclass's __subclasscheck__ accepting the result: constructed once, the cause kept
class AcceptMeta(type):
    def __subclasscheck__(cls, sub):
        return True


class EAccept(Exception, metaclass=AcceptMeta):
    made = 0

    def __new__(cls, *a):
        EAccept.made += 1
        return ValueError("result")


def raise_accept():
    try:
        raise EAccept from KeyError("cause")
    except BaseException as e:
        return (type(e).__name__, str(e), repr(e.__cause__), EAccept.made)


show("raise from with a metaclass accepting the result", raise_accept)


# format_stack compresses a recursion's repeated frames
def rec(n):
    if n == 0:
        return [l.replace(__file__, "FILE") for l in traceback.format_stack()]
    return rec(n - 1)


show("format_stack in a recursion", lambda: rec(8))


# throw(GeneratorExit) at a `yield from`: the delegate's close() runs with its owner executing, as CPython's
# gen_close_iter under FRAME_EXECUTING (gi_running True, a next() of it refused)
class PeekClose:
    def __init__(self):
        self.owner = None
        self.seen = []

    def __iter__(self):
        return self

    def __next__(self):
        return "item"

    def close(self):
        self.seen.append(self.owner.gi_running)
        try:
            self.seen.append(next(self.owner))
        except BaseException as e:
            self.seen.append(f"{type(e).__name__}({e})")


def peek_outer(d):
    yield from d


for how in (("throw", GeneratorExit), "close"):
    d = PeekClose()
    g = peek_outer(d)
    d.owner = g
    show(f"{'throw GeneratorExit' if how != 'close' else how}: the delegate's close() resuming its owner", lambda: (steps(g, ["next", how]), d.seen))


# an invalid throw of GeneratorExit: the delegate closed, the TypeError raised to the caller, the delegate still the
# generator's (closed again by the next one, a later throw() given to it)
class StaysIterable:
    def __init__(self):
        self.closes = 0

    def __iter__(self):
        return self

    def __next__(self):
        return "item"

    def close(self):
        self.closes += 1

    def throw(self, *a):
        return "delegate handled throw"


d = StaysIterable()
bad = ("throw", GeneratorExit, None, 42)
show("invalid GeneratorExit throws keep the delegate", lambda: (steps(peek_outer(d), ["next", bad, bad, ("throw", ValueError)]), d.closes))


# a StopIteration's stored value ends a `yield from`, never its class's value property (CPython's
# _PyGen_FetchStopIterationValue and CLEANUP_THROW read the slot)
class OverriddenStop(StopIteration):
    @property
    def value(self):
        raise LookupError("value descriptor")


class RaisesOverridden:
    def __iter__(self):
        return self

    def __next__(self):
        raise OverriddenStop("stored")


def yf_value(it):
    return (yield from it)


show("yield from ended by a StopIteration whose value is a property", lambda: steps(yf_value(RaisesOverridden()), ["next"]))
show("that StopIteration thrown in at a yield from a list", lambda: steps(yf_value([1, 2]), ["next", ("throw", OverriddenStop("stored"))]))


# anext(it, default): the wrapped __await__()'s result must be an iterator, and not a coroutine (CPython's
# _PyCoro_GetAwaitableIter), for each of its methods
class ListAwait:
    def __await__(self):
        return []


async def nothing():
    pass


class CoroAwait:
    def __await__(self):
        return nothing()


class GivesAwait:
    def __init__(self, a):
        self.a = a

    def __anext__(self):
        return self.a


def anext_methods(a):
    out = []
    for name, args in (("__next__", ()), ("send", (None,)), ("throw", (ValueError,)), ("close", ())):
        aw = anext(GivesAwait(a), 42)
        try:
            out.append(repr(getattr(aw, name)(*args)))
        except BaseException as e:
            out.append(f"{name}: {type(e).__name__}({e})")
    return out


show("anext default, __await__ returning a list", lambda: anext_methods(ListAwait()))
show("anext default, __await__ returning a coroutine", lambda: anext_methods(CoroAwait()))


# an iterable coroutine (types.coroutine's) from __await__ is refused too; an __await__ of None is its TypeError
@types.coroutine
def iter_coro():
    yield "first"


class IterCoroAwait:
    def __await__(self):
        return iter_coro()


class NoneAwait:
    __await__ = None


show("anext default, __await__ returning an iterable coroutine", lambda: anext_methods(IterCoroAwait()))
show("anext default, __await__ None", lambda: anext_methods(NoneAwait()))


# an AttributeError (a subclass too) from binding __await__, a property's getter, is a plain AttributeError; any
# other error from binding, and any error from the bound callable, goes on as it is (CPython's slot_am_await)
class AwaitLookupError(AttributeError):
    pass


class GetterFails:
    @property
    def __await__(self):
        raise AwaitLookupError("failed during binding")


class GetterLookupError:
    @property
    def __await__(self):
        raise LookupError("failed during binding")


def raises_subclass():
    raise AwaitLookupError("failed in the call")


class BoundFails:
    @property
    def __await__(self):
        return raises_subclass


def anext_errors(a):
    out = []
    for name, args in (("__next__", ()), ("send", (None,)), ("throw", (ValueError,)), ("close", ())):
        aw = anext(GivesAwait(a), 42)
        try:
            out.append(repr(getattr(aw, name)(*args)))
        except BaseException as e:
            out.append(f"{name}: {type(e).__name__}({e}) context {e.__context__!r}")
    return out


show("anext default, __await__'s getter raising an AttributeError subclass", lambda: anext_errors(GetterFails()))
show("anext default, __await__'s getter raising LookupError", lambda: anext_errors(GetterLookupError()))
show("anext default, the bound __await__ raising an AttributeError subclass", lambda: anext_errors(BoundFails()))


# anext(it, default) exhausted: StopIteration(default), its args (default,) for None and a tuple too
def anext_stop_args(d):
    try:
        next(anext(Exhausted(), d))
    except StopIteration as e:
        return e.args, e.value


show("anext default None exhausted, StopIteration args", lambda: anext_stop_args(None))
show("anext default () exhausted, StopIteration args", lambda: anext_stop_args(()))
show("anext default (1, 2) exhausted, StopIteration args", lambda: anext_stop_args((1, 2)))


# ... and inside a handler: the StopIteration has no __context__ (the handled exception is not chained)
def anext_stop_in_handler(d):
    try:
        raise RuntimeError("active")
    except RuntimeError:
        try:
            next(anext(Exhausted(), d))
        except StopIteration as e:
            return e.args, e.value, repr(e.__context__), repr(e.__cause__), e.__suppress_context__


show("anext default (1, 2) exhausted in a handler, StopIteration context", lambda: anext_stop_in_handler((1, 2)))
show("anext default None exhausted in a handler, StopIteration context", lambda: anext_stop_in_handler(None))


# throw() of a class whose construction gives no exception: that TypeError is what the generator gets (CPython's
# PyErr_NormalizeException)
class BadResult(Exception):
    def __new__(cls, *a):
        return 42


show("throw a class constructed as 42", lambda: steps(catches(), ["next", ("throw", BadResult), "next"]))
show("throw a class constructed as 42, with a value", lambda: steps(catches(), ["next", ("throw", BadResult, "v"), "next"]))


# a delegate's close, as CPython's gen_close_iter: None is called (its TypeError the owner's), a failing lookup is
# reported as unraisable (on stderr) and the owner gets GeneratorExit
class CloseNone:
    close = None

    def __iter__(self):
        return self

    def __next__(self):
        return "item"


class CloseLookupFails:
    def __iter__(self):
        return self

    def __next__(self):
        return "item"

    @property
    def close(self):
        raise LookupError("close lookup")


def reports(d, log):
    try:
        yield from d
    except BaseException as e:
        log.append(type(e).__name__)
        raise


def close_types(cls, how):
    log = []
    g = reports(cls(), log)
    keep.append(g)
    next(g)
    try:
        r = g.close() if how == "close" else g.throw(GeneratorExit)
    except BaseException as e:
        r = type(e).__name__
    return (log, r)


for cls in (CloseNone, CloseLookupFails):
    for how in ("close", "throw"):
        show(f"{how} at a yield from {cls.__name__}", lambda: close_types(cls, how))


# raise of a class giving another class's instance, then no exception: the TypeError (or the second call's own
# error) gets CPython's note, as _PyErr_SetObject's
class D(Exception):
    second = 0

    def __new__(cls, *a):
        if not a:
            return ValueError("first")
        if D.second:
            raise KeyError("second call")
        return 0


def raise_d():
    try:
        raise D
    except BaseException as e:
        return (type(e).__name__, str(e).replace(__name__ + ".", ""), getattr(e, "__notes__", None))


show("raise D, normalized as 0", raise_d)
D.second = 1
show("raise D, the second call raising", raise_d)


# throw(GeneratorExit) into a generator paused in an except block, at a yield from whose close() raises: that error
# has the generator's handled exception as its context (CPython's _PyErr_ChainStackItem)
class CloseRaisesLookup:
    def __iter__(self):
        return self

    def __next__(self):
        return 1

    def close(self):
        raise LookupError("close")


def close_in_handler():
    try:
        raise KeyError("paused handler")
    except KeyError:
        try:
            yield from CloseRaisesLookup()
        except LookupError as e:
            yield ("context", repr(e.__context__))


def close_context():
    g = close_in_handler()
    keep.append(g)
    next(g)
    return g.throw(GeneratorExit)


show("throw(GeneratorExit) at a yield from in a handler, close raising", close_context)


# every generator closed at the end, in order (CPython's finalizer would close the suspended ones at exit)
for g in keep:
    show(f"close {getattr(g, '__qualname__', type(g).__name__)} at the end", g.close)
