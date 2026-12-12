"""Generator injection context and independent AttributeError slots/dict state."""
import json
import pickle
import sys


def emit(label, value):
    print(json.dumps([label, value], sort_keys=True))


def suspended(events):
    try:
        raise KeyError("generator")
    except KeyError:
        try:
            yield "ready"
        except GeneratorExit as exc:
            events.append(type(exc.__context__).__name__)
        except ValueError as exc:
            yield [type(exc.__context__).__name__, sys.exception() is exc]


for caller in [False, True]:
    for thrown in [ValueError, ValueError("injected")]:
        events = []
        g = suspended(events)
        next(g)
        if caller:
            try:
                raise OSError("caller")
            except OSError as active:
                emit("throw with caller", [g.throw(thrown), sys.exception() is active])
        else:
            emit("throw", g.throw(thrown))
        g.close()
events = []
g = suspended(events)
next(g)
g.close()
emit("close context", events)


def plain():
    try:
        yield 1
    except ValueError as exc:
        yield type(exc.__context__).__name__


g = plain()
next(g)
try:
    raise LookupError("caller only")
except LookupError as active:
    emit("caller-only context", [g.throw(ValueError("v")), sys.exception() is active])
g.close()
emit("caller restored", sys.exception() is None)


def snapshot(exc):
    # Compare user fields separately from args, whose existing runtime storage is outside these slot checks.
    user = {key: value for key, value in exc.__dict__.items() if key != "args"}
    return [exc.name, exc.obj, user, exc.args]


for field in ["name", "obj"]:
    e = AttributeError("message", name="slot", obj=7)
    e.__dict__[field] = "payload"
    emit(field + " before", snapshot(e))
    delattr(e, field)
    emit(field + " deleted", snapshot(e))
    delattr(e, field)
    emit(field + " deleted twice", snapshot(e))
    for protocol in range(2, 6):
        restored = pickle.loads(pickle.dumps(e, protocol=protocol))
        emit([field, "restored", protocol], snapshot(restored))
    setattr(e, field, "assigned")
    emit(field + " assigned", snapshot(e))
    e.__init__("reinitialized")
    emit(field + " reinitialized", snapshot(e))

class Slotted(AttributeError):
    __slots__ = ("extra",)

e = Slotted("message", name="slot", obj=7)
e.extra = 8
restored = pickle.loads(pickle.dumps(e))
emit("slotted state", [e.__getstate__(), restored.name, restored.obj,
                        getattr(restored, "extra", "missing")])

class State(dict):
    def __iter__(self):
        raise AssertionError("exception state must use the dictionary entries")

e = AttributeError("message")
e.__setstate__(State(name="restored", obj=4, extra=5))
emit("restored slots", snapshot(e))
for state in [None, {}, [], ({}, {}), 1, {1: "bad"}]:
    try:
        result = e.__setstate__(state)
        emit("setstate", result)
    except Exception as exc:
        emit("setstate error", [type(exc).__name__, str(exc)])

events = []
class Setter(AttributeError):
    def __setattr__(self, name, value):
        events.append(name)
        super().__setattr__(name, value)

e = Setter("message")
e.__setstate__({"name": "n", "obj": 3, "extra": 9})
emit("setattr dispatch", [events, snapshot(e)])
