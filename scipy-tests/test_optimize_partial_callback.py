"""minimize's callback given as a functools.partial, against SciPy (scipy-tests/run.py): called by keyword with the
OptimizeResult when intermediate_result is the only parameter left, and with x otherwise."""
import functools
import inspect
import numpy as np
from scipy.optimize import minimize

P = functools.partial


def said(name):
    def f(*args, **kw):
        print(name, [type(a).__name__ for a in args], {k: type(v).__name__ for k, v in sorted(kw.items())}, end="; ")
    return f


def keyword_only(tag, *, intermediate_result): said("keyword_only")(tag, intermediate_result=intermediate_result)
def keyword_only_two(tag, *, intermediate_result, z=1): said("keyword_only_two")(tag, z)
def last(tag, intermediate_result): said("last")(tag, intermediate_result)
def first(intermediate_result, tag=3): said("first")(intermediate_result, tag)
def plain(tag, x): said("plain")(tag, x)
def anything(*args, **kw): said("anything")(*args, **kw)
def three(a, b, *, intermediate_result): said("three")(a, b, intermediate_result)
def positional(intermediate_result, /): said("positional")(intermediate_result)


class C:
    def method(self, tag, *, intermediate_result): said("method")(tag, intermediate_result)
    def __call__(self, tag, intermediate_result): said("call")(tag, intermediate_result)

    @classmethod
    def of_class(cls, tag, intermediate_result): said("of_class")(tag, intermediate_result)

    @staticmethod
    def static(tag, intermediate_result): said("static")(tag, intermediate_result)


class Q(functools.partial):
    pass


def logged(f):
    def g(*args, **kwargs): return f(*args, **kwargs)
    return g


def wrapped(f):
    @functools.wraps(f)
    def g(*args, **kwargs): return f(*args, **kwargs)
    return g


class D:
    @logged
    def hidden(self, tag, x): said("hidden")(tag, x)

    @wrapped
    def shown(self, tag, intermediate_result): said("shown")(tag, intermediate_result)
    def __call__(*args, **kw): said("D")(*args[1:], **kw)


class Static:
    @staticmethod
    def __call__(tag, intermediate_result): said("Static")(tag, intermediate_result)


class Class:
    @classmethod
    def __call__(cls, tag, intermediate_result): said("Class")(tag, intermediate_result)


class Meta(type):
    def __call__(cls, x): said("Meta")(x)


class Made(metaclass=Meta):
    def __init__(self, intermediate_result): pass


class Own:
    def __call__(self, x): said("Own")(x)


own, own_other = Own(), Own()
own.__call__ = own
own_other.__call__ = lambda intermediate_result: None


def rest(intermediate_result, *args): said("rest")(intermediate_result, *args)


class Unprintable:
    def __repr__(self): return self.label


@functools.wraps(lambda intermediate_result: None)
def declared(x): said("declared")(x)


declared.__signature__ = inspect.signature(lambda x: None)


class Record:
    def __init__(self, tag, intermediate_result): said("Record")(tag, intermediate_result)


class RecordKeyword:
    def __init__(self, tag, *, intermediate_result): said("RecordKeyword")(tag, intermediate_result)


class StaticPartial:
    __call__ = staticmethod(P(lambda tag, intermediate_result: said("StaticPartial")(tag, intermediate_result), 1))


class PartialMethod:
    __call__ = functools.partialmethod(lambda self, tag, intermediate_result: said("PartialMethod")(tag, intermediate_result), 1)


class Log:
    def f(self, *, intermediate_result): said("Log")(intermediate_result)


class WrapsBound:
    @functools.wraps(Log().f)
    def __call__(self, *args, **kwargs): Log().f(*args, **kwargs)


CASES = {
    "keyword-only": P(keyword_only, 1), "last": P(last, 1), "plain": P(plain, 1), "tag by keyword": P(first, tag=2),
    "tag of a keyword-only one by keyword": P(keyword_only, tag=1), "bound itself": P(last, intermediate_result=5),
    "nested, a keyword left": P(P(keyword_only_two, 1), z=2), "nested": P(P(three, 1), 2), "nothing bound": P(positional),
    "method": P(C().method, 1), "unbound method": P(C.method, C(), 1), "object": P(C(), 1), "class method": P(C.of_class, 1),
    "static method": P(C.static, 1), "variadic": P(anything, 1), "subclass": Q(keyword_only, 1), "too many": P(keyword_only, 1, 2),
    "no such keyword": P(keyword_only, 1, nope=2), "all bound": P(plain, 1, 2), "not a partial": first, "variadic function": anything,
    "decorated method": P(D().hidden, 1), "method with functools.wraps": P(D().shown, 1), "wraps": wrapped(first), "wraps itself": wrapped(P(last, 1)),
    "placeholder": P(lambda x, tag, intermediate_result=None: said("placeholder")(x, tag), functools.Placeholder, 1),
    "unprintable": P(lambda state, x: said("unprintable")(x), Unprintable()), "its own signature": declared, "class": P(Record, 1),
    "class, keyword-only": P(RecordKeyword, 1), "static partial": StaticPartial(), "partial method": PartialMethod(), "no parameters": P(lambda: None, 1),
    "wraps a bound method": WrapsBound(), "variadic object": P(D(), 1), "static call": P(Static(), 1), "class call": P(Class(), 1), "metaclass": Made, "in a partial": P(Made), "its own __call__": own,
    "another __call__": own_other, "static method object": staticmethod(first),
    "bound before *args": P(rest, intermediate_result=5), "built in": [].append, "list": list, "tuple": tuple, "len": len, "built in, in a partial": P([].append),
    "positional-only and ** of one name": P(lambda a, /, intermediate_result, **k: said("both")(a, intermediate_result, **k), 1, a=2),
}
for name, callback in CASES.items():
    for method in ("BFGS", "L-BFGS-B", "Nelder-Mead"):
        print(name, method, end=": ")
        try:
            r = minimize(lambda x: float(((np.asarray(x) - 2) ** 2).sum()), [0.0, 1.0], method=method, callback=callback, options={"maxiter": 2})
            print(r.nit)
        except (TypeError, ValueError) as e:
            print(type(e).__name__)
