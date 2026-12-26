"""wide: the signatures of a second part's functions, of every kind the form has."""
from ...adapt import DOTS, NULL, Closure, Function, Primitive, RError, in_order, to_strings


def _by(order, name, value, i):
    """pick(): what `by` says of the arguments after it."""
    if name == "by":
        if value is NULL:
            order.then(i, "... x")
        elif value.type == "character":
            raise RError("'by' is " + to_strings(value)[0], order.call)
        elif value.data[0]:
            order.then(i, "to x by")
    elif name == "to" and order.values["by"].data[0] and value.data[0] == 0:
        del order[i:]


def _named(call, plan):
    """checked(): n has to be given by its name."""
    if any(formal == "n" and tag is None for formal, (tag, _) in zip(plan, call.args)):
        raise RError("'n' without its name", call)


def _given(call, plan):
    """given(): with k the call's own order, else n before x, as a plain list."""
    return None if "k" in plan else [j for formal in ("n", "x") for j, f in enumerate(plan) if f == formal]


def _note(call, plan):
    """opens.note(): with a the call's own order, else x alone; n by its name."""
    _named(call, plan)
    return None if "a" in plan else [plan.index("x")]


def _last(order, name, value, i):
    """opens.cash(): without a if b is TRUE."""
    if name == "b" and value.data[0] and order.where("a") in order:
        order.remove(order.where("a"))


JOINED = {
    # (functions that call the program's own, as methods, replacement functions and directly)
    "gen": Function(Closure("x", "g", required=("x",))),
    "gen.money": Function(Closure("x", "g", required=("x", "g"))),
    "gen<-": Function(Closure("x", "g", "value", required=("x", "value"))),
    "gen<-.money": Function(Closure("x", "g", "value")),
    # (methods for Rill's own functions, those R dispatches inside among them)
    "$.money": Function(Closure("x", "name", required=("x", "name"))),
    "[.money": Function(Closure("x", "i")),
    "[[.money": Function(Closure("x", "i", required=("i",))),
    "[<-.money": Function(Closure("x", "i", "value")),
    "@.money": Function(Closure("object", "name", required=("name",))),
    "mean.money": Function(Closure("x", "trim", required=("x",))),
    "Ops.money": Function(Closure("e1", "e2", required=("e1",))),
    "+.coin": Function(Closure("e1", "e2")),
    "length.money": Function(Closure("x")),
    "abs.money": Function(Closure("x")),
    "summary.coin": Function(Closure("object", DOTS), evaluated=False),
    "needs.money": Function(Closure("x", "a", required=("a",))),
    "$<-.money": Function(Closure("x", "name", "value")),
    "max.money": Function(Closure("x", DOTS)),
    "is.na.money": Function(Closure("x")),
    "+.both": Function(Closure("e1", "e2")),
    "Ops.both": Function(Closure("e1", "e2")),
    # (a generic that takes its arguments unevaluated and hands them on, to a method that does and to one that doesn't)
    "opens": Function(Closure("x", DOTS), evaluated=False),
    "opens.coin": Function(Closure("x", DOTS), evaluated=False),
    "opens.money": Function(Closure("x", DOTS)),
    "opens.both": Function(Closure("x", DOTS), evaluated=False),
    "hands": Function(Closure("x", DOTS), evaluated=False),
    "gen.both": Function(Closure("x", "g"), evaluated=False),
    "mean.both": Function(Closure("x", DOTS), evaluated=False),
    "gen<-.coin": Function(Closure("x", "g", "value"), evaluated=False),
    # (generics whose methods have the same formals in another order: trio() and sends() ask for the method themselves,
    # pair() is dispatched by the evaluator; trio.both hands on to the next method)
    "trio": Function(Closure("x", "alpha", "beta", DOTS), evaluated=False),
    "sends": Function(Closure("x", "alpha", "beta", DOTS), evaluated=False),
    "pair": Function(Closure("x", "alpha", "beta", DOTS)),
    "trio<-": Function(Closure("x", "alpha", "beta", "value")),
    **{name + ".money": Function(Closure("beta", "x", "alpha", DOTS)) for name in ("trio", "pair")},
    **{name + ".coin": Function(Closure("beta", "x", "alpha", DOTS), evaluated=False) for name in ("trio", "pair")},
    "trio.both": Function(Closure("x", "beta", "alpha", DOTS), evaluated=False),
    "trio.rest": Function(Closure(DOTS)),
    "trio<-.money": Function(Closure("x", "beta", "alpha", "value")),
    "trio<-.coin": Function(Closure("x", "beta", "alpha", "value"), evaluated=False),
    # (hands on what it changed: the arguments from the last to the first, another value for one, and one more)
    "trio.moved": Function(Closure("x", "beta", "alpha", DOTS), evaluated=False),
    # (the usual generic, (x, ...), whose methods have formals of their own: lets() asks for the method itself, gives() is
    # dispatched by the evaluator)
    "lets": Function(Closure("x", DOTS), evaluated=False),
    "gives": Function(Closure("x", DOTS)),
    **{name + ".money": Function(Closure("x")) for name in ("lets", "gives")},
    **{name + ".coin": Function(Closure("x", "beta", "alpha", DOTS)) for name in ("lets", "gives")},
    **{name + ".both": Function(Closure("x", "i", "j"), evaluated=False) for name in ("lets", "gives")},
    **{name + ".rest": Function(Closure("x", "need", DOTS, required=("need",))) for name in ("lets", "gives")},
    # (gives() with an order of its own: its formals', and `...` before x)
    "gives1": Function(Closure("x", DOTS), order=True),
    "gives2": Function(Closure("x", DOTS), order=in_order("... x")),
    **{name + ".coin": Function(Closure("x", "beta", "alpha", DOTS)) for name in ("gives1", "gives2")},
    # (what each kind of signature and of argument gives)
    "needs": Function(Closure("x", "a", required=("x",))),
    "@": Function(Closure("object", "name", required=("object", "name"))),
    "total": Function(Primitive("x", dots=True, least=1)),
    "total<-": Function(Primitive("x", "value")),
    "loose": Function(None),
    "order3": Function(Closure("a", DOTS, "b", required=("a",))),
    "exprs": Function(Closure("x", DOTS), expressions=True),
    "where": Function(Closure("x"), env=True),
    "finds": Function(Closure("x"), env=True),
    "asked": Function(Closure("x"), evaluated=False),
    "lazily": Function(Closure("x", "env"), evaluated=False),
    "applied": Function(Closure("f", "x", required=("f",))),
    "returns": Function(Closure("expr", "env"), evaluated=False),
    "runs": Function(Closure("f", "how", DOTS, required=("f",)), evaluated=False),
    "kept": Function(Closure("x")),
    "breaks": Function(Closure("x")),
    "tells": Function(Closure("x", DOTS), evaluated=False),
    "quiet": Function(Closure("x")),
    "loud": Function(Closure("x"), evaluated=False),
    "asks": Function(Closure("x", "g"), evaluated=False),
    # (a primitive, which R doesn't list on the line "Calls:")
    "prim": Function(Primitive("x", dots=True), evaluated=False),
    "callers": Function(Closure()),
    "closes": Function(Closure("x"), evaluated=False),
    "holes": Function(Closure("x", DOTS), evaluated=False, empty=True),
    # (the order of evaluation: that of the formals, another, not all, one a value changes, one that hangs on what is given)
    "formal": Function(Closure("x", "n", DOTS, "k", required=("x",)), order=True),
    "turned": Function(Closure("x", "n", DOTS, "k", required=("x",)), order=in_order("n x ... k")),
    "partly": Function(Closure("x", "n", "k", DOTS), order=in_order("k x")),
    "later": Function(Closure("x", "n", "k"), order=in_order("x")),
    "pick": Function(Closure("x", "by", "to", DOTS), order=in_order("by x to", _by)),
    "given": Function(Closure("x", "n", "k"), order=_given),
    "checked": Function(Closure("x", "n", required=("x",)), order=in_order("n x", check=_named)),
    "early": Function(Closure("x", "n"), evaluated=False, order=in_order("", check=_named)),
    "turn<-": Function(Closure("x", "i", "j", "value"), order=in_order("value j x")),
    "gen.cash": Function(Closure("x", "g"), order=in_order("g x")),
    "opens.cash": Function(Closure("x", "a", "b", DOTS), order=in_order("b x a", _last)),
    "opens.note": Function(Closure("x", "n", "a"), order=_note),
    "mean.cash": Function(Closure("x", "trim", "left"), order=in_order("trim x")),
    "gen<-.cash": Function(Closure("x", "g", "value"), order=in_order("value x")),
    # (with an order: a method whose formals stand otherwise than its generic's, an operator, a generator)
    **{name + ".cash": Function(Closure("beta", "x", "alpha", DOTS), order=in_order("alpha x beta ...")) for name in ("trio", "pair")},
    "trio<-.cash": Function(Closure("x", "beta", "alpha", "value"), order=in_order("value alpha beta x")),
    "marks": Function(Closure("x", "n", DOTS), empty=True, order=in_order("n ... x")),
    "[.cash": Function(Closure("x", "i", "j"), order=in_order("j x")),
    "Ops.cash": Function(Closure("e1", "e2"), order=in_order("e2 e1")),
    "%by%": Function(Closure("a", "b", required=("a", "b")), order=in_order("b a")),
    "steps": Function(Closure("x", "n", DOTS, "k", required=("x",)), order=in_order("n x ...")),
    "cash": Function(Closure("x")),
    "note": Function(Closure("x")),
    "money": Function(Closure("x")),
    "coin": Function(Closure("x")),
    "both": Function(Closure("x")),
    "rest": Function(Closure("x")),
    "moved": Function(Closure("x")),
    "plain": Function(Closure("x")),
}


def load(name):
    from . import wide
    return wide.OBJECTS[name] if name in wide.OBJECTS else wide.FUNCTIONS[name]
