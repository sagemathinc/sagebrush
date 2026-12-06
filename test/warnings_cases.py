import sys

# This branch also runs with PYTHONWARNINGS set at interpreter startup.
if len(sys.argv) > 1:
    print("startup", "warnings" in sys.modules)
    import warnings as w

    print("main filter", next(item for item in w.filters if item[3] == "__main__"))
    for args in [("old", DeprecationWarning), ("x.y suffix", UserWarning), ("xzy suffix", UserWarning)]:
        try:
            w.warn(*args)
        except Warning as exc:
            print("raised", type(exc).__name__, str(exc))
    try:
        exec(compile("w.warn('outside main', DeprecationWarning)", "imported.py", "exec"),
             {"__name__": "imported", "w": w})
    except Warning as exc:
        print("imported raised", type(exc).__name__, str(exc))
    for module in ["pkg.mod", "pkg.mod.extra"]:
        for lineno in [7, 8]:
            try:
                w.warn_explicit("X.Y suffix", UserWarning, "policy.py", lineno, module)
            except Warning as exc:
                print("policy", module, lineno, type(exc).__name__)
    sys.exit()

import warnings as w


def failure(call):
    try:
        call()
    except Exception as exc:
        return type(exc).__name__
    return "ok"


# B110 #8: location keys, module keys, interpreter fallback and generations.
for action in ("default", "module", "once", "all", "ignore"):
    with w.catch_warnings(record=True, action=action) as log:
        registry = {"stale": True}
        for line in (1, 1, 2):
            w.warn_explicit("shared", UserWarning, "a.py", line, registry=registry)
        print("shared", action, [item.lineno for item in log],
              ("shared", UserWarning, 1) in registry,
              ("shared", UserWarning) in registry, "stale" in registry)

for action in ("default", "module", "once"):
    with w.catch_warnings(record=True, action=action) as log:
        for line in (1, 1, 2):
            w.warn_explicit("fresh", UserWarning, "a.py", line, registry={})
            w.warn_explicit("absent", UserWarning, "a.py", line)
        print("independent", action, [(str(item.message), item.lineno) for item in log])

with w.catch_warnings(record=True, action="default") as log:
    def warn_here():
        w.warn("location")
    warn_here()
    warn_here()
    with w.catch_warnings(action="ignore"):
        warn_here()
    warn_here()
    print("invalidated", len(log), ("location", UserWarning, log[0].lineno) in __warningregistry__)
with w.catch_warnings(record=True, action="once") as log:
    w.warn_explicit("global", UserWarning, "a.py", 1)
    w.warn_explicit("global", UserWarning, "b.py", 2)
    w._filters_mutated()
    w.warn_explicit("global", UserWarning, "b.py", 2)
    print("once version", [item.filename for item in log])


# B110 #9: real caller and filter selection, including an exec filename and namespace.
def inner(**kwargs):
    w.warn("where", **kwargs)

with w.catch_warnings(record=True, action="always") as log:
    w.warn("direct")
    getframe = sys._getframe
    sys._getframe = None
    try:
        w.warn("runtime hook")
    finally:
        sys._getframe = getframe
    inner(stacklevel=2)
    inner(stacklevel=0)
    inner(stacklevel=sys.maxsize)
    ns = {"w": w, "__name__": "pkg.inside", "__file__": "not-the-code.py"}
    exec(compile("w.warn('exec')", "actual.py", "exec"), ns)
    helper = "def call(): w.warn('skip', skip_file_prefixes=('inner.py', 'outer.py'))"
    exec(compile(helper + "\n", "inner.py", "exec"), ns)
    exec(compile("def invoke(): call()", "outer.py", "exec"), ns)
    ns["invoke"]()
    print("frames", [(item.filename, item.lineno) for item in log])

with w.catch_warnings(record=True, action="always") as log:
    w.simplefilter("ignore", UserWarning, lineno=2)
    w.filterwarnings("ignore", module=r"^pkg\.inside$")
    for line in (1, 2):
        w.warn_explicit("line", UserWarning, "a.py", line)
    w.filterwarnings("ignore", module=r"^a$")
    w.warn_explicit("inferred", UserWarning, "a.py", 1)
    w.warn_explicit("empty", UserWarning, "a.py", 1, module="")
    w.warn_explicit("none", UserWarning, "a.py", 1, module=None)
    exec(compile("w.warn('namespace')", "different.py", "exec"), ns)
    print("filters", [str(item.message) for item in log])
    print("frame errors", failure(lambda: w.warn("bad", stacklevel=1.0)),
          failure(lambda: w.warn("bad", skip_file_prefixes=["a"])),
          failure(lambda: w.warn("bad", skip_file_prefixes=(0,))),
          failure(lambda: w.warn_explicit("bad", UserWarning, 123, 1)),
          failure(lambda: w.warn_explicit("bad", UserWarning, "a", 2**31)))


# A builtin's deprecation belongs to its Python caller; a tuple subclass's own items are the prefixes.
class IntSub(int):
    pass

class ToInt:
    def __int__(self):
        return IntSub(3)

for action in (None, "always"):
    with w.catch_warnings(record=True, action=action) as log:
        int(ToInt())
        print("builtin caller", action, [(item.category.__name__, item.filename, item.lineno) for item in log])

import operator

class ToIndex:
    def __index__(self):
        return IntSub(3)

for action in (None, "always", "main error"):
    with w.catch_warnings(record=True, action=None if action is None else "always") as log:
        if action == "main error":
            w.filterwarnings("error", category=DeprecationWarning, module=r"^__main__$")
        try:
            outcome = operator.index(ToIndex())
        except DeprecationWarning:
            outcome = "DeprecationWarning"
        print("operator.index caller", action, outcome, [(item.category.__name__, item.filename, item.lineno) for item in log])

# Functions standing for C ones (warnings', operator's, functools.partial's call) have no frames: stacklevel
# counts Python frames, and a stacklevel 1 warning skips no bootstrap-named frame.
import functools

def lower_level():
    w.warn("lower", stacklevel=2)

bootstrap = {"__name__": "bootstrap_like", "operator": operator, "ToIndex": ToIndex}
exec(compile("def convert():\n    return operator.index(ToIndex())\n", "<importlib _bootstrap probe>", "exec"), bootstrap)
outer = {"__name__": "probe_outer", "convert": bootstrap["convert"]}
exec(compile("def call_convert():\n    return convert()\n", "outer.py", "exec"), outer)
c_calls = []
c_calls.append(("warn_explicit lineno", "warnings", lambda: w.warn_explicit("explicit", UserWarning, "a.py", ToIndex())))
c_calls.append(("warn stacklevel", "warnings", lambda: w.warn("level", UserWarning, ToIndex())))
c_calls.append(("operator.call", "operator", lambda: operator.call(operator.index, ToIndex())))
c_calls.append(("partial", "functools", lambda: functools.partial(operator.index, ToIndex())()))
c_calls.append(("bootstrap name", "probe_outer", outer["call_convert"]))
c_calls.append(("operator.call stacklevel 2", "operator", lambda: operator.call(lower_level)))
c_calls.append(("partial stacklevel 2", "functools", lambda: functools.partial(lower_level)()))
for label, module, call in c_calls:
    with w.catch_warnings(record=True, action="always") as log:
        w.filterwarnings("error", category=DeprecationWarning, module="^%s$" % module)
        try:
            outcome = call()
        except DeprecationWarning:
            outcome = "DeprecationWarning"
        print("c frames", label, outcome, [(item.category.__name__, item.filename, item.lineno) for item in log])

# Those functions are themselves: rebinding functools.partial changes nothing, and other code with a stand-in's
# filename and def line (compiled in __main__, or exec'd in the warnings namespace) keeps its frame.
class PartialProbe:
    def __getattribute__(self, name):
        if name == "__call__":
            raise ValueError("unexpected partial introspection")
        return object.__getattribute__(self, name)

def identity_case(label, module, category, call):
    with w.catch_warnings(record=True, action="always") as log:
        w.filterwarnings("error", category=category, module="^%s$" % module)
        try:
            outcome = call()
        except Exception as exc:
            outcome = type(exc).__name__
        print("identity", label, outcome, [(item.category.__name__, str(item.message), item.filename, item.lineno) for item in log])

original_partial = functools.partial
made_partial = functools.partial(operator.index, ToIndex())
functools.partial = PartialProbe()
try:
    identity_case("rebound partial", "__main__", DeprecationWarning, lambda: w.warn("direct"))
    identity_case("original partial", "functools", DeprecationWarning, made_partial)
finally:
    functools.partial = original_partial
# (functools imported again, a new module and class: its partial's call has no frame either)
del sys.modules["functools"]
import functools as functools_again
sys.modules["functools"] = functools
reimported = functools_again.partial(operator.index, ToIndex())
identity_case("reimported partial", "functools", DeprecationWarning, reimported)
warn_line = getattr(getattr(w.warn, "__code__", None), "co_firstlineno", 1)
collision = "\n" * (warn_line - 1) + "def collide():\n    w.warn('collision')\n"
exec(compile(collision, w.__file__, "exec"), globals())
other = {"__name__": "other_module", "collide": collide}
exec(compile("def call_collide():\n    return collide()\n", "other.py", "exec"), other)
identity_case("collision in __main__", "__main__", UserWarning, other["call_collide"])
warnings_globals = getattr(w.warn, "__globals__", vars(w))
exec(compile(collision.replace("w.warn", "warn"), w.__file__, "exec"), warnings_globals)
other["collide"] = warnings_globals.pop("collide")
identity_case("collision in warnings", "warnings", UserWarning, other["call_collide"])

class LyingPrefixes(tuple):
    def __len__(self):
        return 1

    def __iter__(self):
        return iter(["<"])

def lying_prefixes():
    w.warn("prefixes", skip_file_prefixes=LyingPrefixes())

with w.catch_warnings(record=True, action="always") as log:
    lying_prefixes()
    print("tuple subclass prefixes", [item.lineno for item in log])

# An unhashable message: a stale registry is cleared, not searched.
for action in ("always", "ignore", "error"):
    with w.catch_warnings(record=True, action=action) as log:
        outcomes = []
        for _ in range(2):
            try:
                w.warn(["probe"])
                outcomes.append("ok")
            except Exception as exc:
                outcomes.append((type(exc).__name__, exc.args if isinstance(exc, Warning) else None))
        print("unhashable", action, outcomes, len(log))


# B110 #10: the original filter input, constructed objects and their sources.
class Custom(UserWarning):
    def __init__(self, value):
        print("constructed", value)

    def __str__(self):
        return "formatted"

source = object()
instance = UserWarning("instance")
with w.catch_warnings(record=True, action="always") as log:
    w.filterwarnings("ignore", "^original$")
    w.warn("original", Custom)
    w.warn(Custom("instance"))
    w.warn_explicit("plain", UserWarning, "a.py", 1, source=source)
    w.warn_explicit(instance, RuntimeWarning, "a.py", 1)
    print("raw regex", failure(lambda: w.warn(ValueError("value"))))
    w.simplefilter("always")
    w.warn(ValueError("value"), source=source)
    print("normalized", [(type(item.message).__name__, item.category.__name__,
                          str(item.message), item.source is source, item.message is instance)
                         for item in log])

with w.catch_warnings(record=True, action="error"):
    def same_error():
        try:
            w.warn(instance, RuntimeWarning)
        except Exception as exc:
            return exc is instance
    print("error identity", same_error())


# B110 #12: filter identity, nested capture, showwarning and PEP 702.
outside = w.filters
old_hook = w.showwarning
def hook(*args):
    print("hook", str(args[0]), args[2:])

w.showwarning = hook
with w.catch_warnings(record=True, action="always") as log:
    inner_filters = w.filters
    print("context enter", inner_filters is outside, w.showwarning is old_hook)
    with w.catch_warnings(action="default"):
        print("nested filters", w.filters is inner_filters)
        w.warn("nested")
    print("context nested exit", w.filters is inner_filters, len(log))
    w.showwarning = hook
    w.warn_explicit("override", UserWarning, "hook.py", 3)
print("context exit", w.filters is outside, w.showwarning is hook)
w.showwarning = old_hook

def original(a, *, b):
    return a + b

wrapped = w.deprecated("use new", category=FutureWarning)(original)

@w.deprecated("metadata only", category=None)
def quiet():
    return 17

@w.deprecated("old class")
class Old:
    def __init__(self, value):
        self.value = value

with w.catch_warnings(record=True, action="always") as log:
    print("deprecated callable", wrapped(1, b=2), wrapped.__name__, wrapped.__wrapped__ is original,
          wrapped.__deprecated__, original.__deprecated__, quiet(), quiet.__deprecated__)
    class Child(Old):
        pass
    print("deprecated class", Old.__deprecated__, Old(4).value, Child(5).value)
    print("deprecated warnings", [(item.category.__name__, str(item.message), item.lineno) for item in log])

print("deprecated bad inputs", failure(lambda: w.deprecated(123)), failure(lambda: w.deprecated("bad")(42)))


# B110 #27: rejected filter inputs and context entry/exit order.
for action, lineno in [("", 0), ("bogus", 0), ([], 0), ("all", 0), ("always", -1), ("always", 1.5)]:
    with w.catch_warnings():
        print("simplefilter", repr(action), lineno, failure(lambda: w.simplefilter(action, lineno=lineno)))
context = w.catch_warnings()
print("unentered", failure(lambda: context.__exit__(None, None, None)))
context.__enter__()
print("reentry", failure(context.__enter__))
context.__exit__(None, None, None)
print("after exit", failure(context.__enter__), w.filters is outside)
