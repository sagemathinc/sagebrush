"""everyday: how its functions are called, as R's help pages identical, sets, factor, split and try give their arguments."""
from ...adapt import DOTS, Closure, Function


def _f(*formals, **more):
    return Function(Closure(*formals, required=formals[:2]), **more)


JOINED = {
    "identical": _f("x", "y", "num.eq", "single.NA", "attrib.as.set", "ignore.bytecode", "ignore.environment", "ignore.srcref",
                    "extptr.as.ref"),
    **dict.fromkeys(("union", "intersect", "setdiff", "setequal"), _f("x", "y")),
    "is.element": _f("el", "set"),
    "as.factor": _f("x"),
    "split": _f("x", "f", "drop", DOTS),
    "unsplit": _f("value", "f", "drop"),
    "try": Function(Closure("expr", "silent", "outFile", required=("expr",)), evaluated=False),
}


def load(name):
    from . import everyday
    return everyday.TABLE[name]
