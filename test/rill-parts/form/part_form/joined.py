"""form: the signatures of a small part, and how its arguments come."""
from ...adapt import DOTS, Closure, Function

JOINED = {
    "clamp": Function(Closure("x", "lo", "hi", required=("x",))),
    "written": Function(Closure("expr", "times", required=("expr",)), evaluated=False),
    "twice": Function(Closure("f", "x", DOTS, required=("f", "x"))),
    "mark": Function(Closure("x", required=("x",))),
    "mark<-": Function(Closure("x", "value", required=("x", "value"))),
    "settings": Function(Closure(DOTS)),
    "hidden": Function(Closure("x", required=("x",))),
    "cell": Function(Closure("x", DOTS, required=("x",)), empty=True),
    "forces": Function(Closure("x", DOTS), evaluated=False),
    "shows": Function(Closure("x", DOTS), evaluated=False),
    "idle": Function(Closure("x"), evaluated=False),
    "print.marked": Function(Closure("x", DOTS)),
    "mark<-.marked": Function(Closure("x", "value")),
    "summary.marked": Function(Closure("object", DOTS)),
}


def load(name):
    """The function, or the value, that an R name stands for."""
    from . import form
    return form.OBJECTS[name] if name in form.OBJECTS else form.FUNCTIONS[name]


def helper(name):
    """What this part's modules give to other parts' (adapt.LATER)."""
    from . import form
    return getattr(form, name)
