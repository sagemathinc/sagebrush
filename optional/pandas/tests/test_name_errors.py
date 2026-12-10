# A pandas name outside the subset on an object raises an error that is both a NotImplementedError (the subset's
# refusal) and an AttributeError, so that hasattr() gives False and getattr() with a default gives the default, as
# for a name that pandas lacks; the message is the refusal's. A name of the pandas module itself raises the builtin
# NotImplementedError only, so that `from pandas import name` keeps the message (from-import turns an
# AttributeError into a bare ImportError). pandas has these names, so this test's .out is Sagebrush's
# (sagebrush-only.txt).
import builtins
import pandas as pd
from _cases import case

s = pd.Series([1, 2])
df = pd.DataFrame({"k": [1, 1], "a": [1.0, 2.0]})
d = pd.to_datetime(pd.Series(["2020-01-01"]))
objects = [
    ("Series", s, "divmod", "sum"),
    ("DataFrame", df, "pivot_table", "sum"),
    ("Index", df.columns, "map", "tolist"),
    ("SeriesGroupBy", s.groupby([1, 1]), "prod", "sum"),
    ("DataFrameGroupBy", df.groupby("k"), "prod", "sum"),
    ("dt", d.dt, "dayofweek", None),
]


def raised(obj, name):
    try:
        getattr(obj, name)
    except Exception as e:
        return e
    return None


for what, obj, name, have in objects:
    case(what + ".hasattr", lambda: hasattr(obj, name))
    case(what + ".getattr-default", lambda: getattr(obj, name, "default"))
    case(what + ".error", lambda: (type(raised(obj, name)).__name__, str(raised(obj, name))))
    case(what + ".both-bases", lambda: (isinstance(raised(obj, name), builtins.NotImplementedError),
                                        isinstance(raised(obj, name), AttributeError)))
    case(what + ".missing-name", lambda: (hasattr(obj, "no_such_name"), type(raised(obj, "no_such_name")).__name__))
    if have is not None:
        case(what + ".present-name", lambda: hasattr(obj, have))

# (the module: the builtin NotImplementedError alone, from attribute access and from a from-import, with the message;
# a name pandas lacks too is an AttributeError, a present name found)
def from_import():
    try:
        from pandas import pivot_table  # noqa: F401
    except Exception as e:
        return e
    return None


case("module.error", lambda: (type(raised(pd, "pivot_table")).__name__, str(raised(pd, "pivot_table"))))
case("module.bases", lambda: (type(raised(pd, "pivot_table")) is builtins.NotImplementedError,
                              isinstance(raised(pd, "pivot_table"), AttributeError)))
case("module.from-import", lambda: (type(from_import()) is builtins.NotImplementedError, str(from_import())))
case("module.missing-name", lambda: (hasattr(pd, "no_such_name"), type(raised(pd, "no_such_name")).__name__))
case("module.present-name", lambda: hasattr(pd, "concat"))

# (an argument outside the subset still raises the builtin NotImplementedError alone)
case("argument-refusal", lambda: (lambda e: (type(e) is builtins.NotImplementedError, isinstance(e, AttributeError)))(
    raised(type("Probe", (), {"__getattr__": lambda self, n: s.groupby([1, 1]).std(engine="numba")})(), "x")))

# (any other public name, of the module, pandas.errors or an object: an AttributeError subclass that says it is not in
# Sagebrush yet and where to search, from a from-import too; a private name: CPython's plain message)
def from_import_missing():
    try:
        from pandas import no_such_name  # noqa: F401
    except Exception as e:
        return e
    return None


for what, obj in (("Series", s), ("DataFrame", df), ("Index", df.columns), ("module", pd), ("errors", pd.errors)):
    case(what + ".not-yet", lambda: (isinstance(raised(obj, "no_such_name"), AttributeError), str(raised(obj, "no_such_name"))))
    case(what + ".private", lambda: (type(raised(obj, "_no_such_name")).__name__, str(raised(obj, "_no_such_name"))))
case("module.from-import-not-yet", lambda: (type(from_import_missing()).__name__, str(from_import_missing())))

# (a user's subclass: the builtin AttributeError, no hint, as pandas'; a hinted error pickles as the builtin with its
# message, as pandas')
class MyFrame(pd.DataFrame):
    pass


case("subclass.missing", lambda: (type(raised(MyFrame({"a": [1]}), "no_such_name")) is builtins.AttributeError,
                                  "not in Sagebrush" in str(raised(MyFrame({"a": [1]}), "no_such_name"))))
case("pickle", lambda: [(lambda e, r: (type(r) is builtins.AttributeError, str(r) == str(e), r.name))(
    raised(obj, "no_such_name"), __import__("pickle").loads(__import__("pickle").dumps(raised(obj, "no_such_name"))))
    for obj in (s, df, df.columns, pd)])

# (a user's subclass whose metaclass has a __module__ that raises: hasattr() and getattr()'s default as pandas', the
# subclass told by identity, nothing of the user's read)
class _RaisingModule(type):
    @property
    def __module__(cls):
        raise RuntimeError("the metaclass's __module__ was read")


class MetaFrame(pd.DataFrame, metaclass=_RaisingModule):
    pass


class MetaSeries(pd.Series, metaclass=_RaisingModule):
    pass


case("subclass.metaclass-module", lambda: [(hasattr(o, "no_such_name"), getattr(o, "no_such_name", 42),
                                            type(raised(o, "no_such_name")).__name__)
                                           for o in (MetaFrame({"a": [1]}), MetaSeries([1]))])
# (each miss's name and obj, as CPython's: public and private, of the module, pandas.errors, an object and a subclass)
case("name-obj", lambda: [(raised(o, n).name, raised(o, n).obj is o)
                          for o in (s, df, df.columns, pd, pd.errors, MyFrame({"a": [1]}))
                          for n in ("no_such_name", "_no_such_name")])

# (a user's RangeIndex subclass with a metaclass of its own: the plain message names the subclass, as pandas')
class _ReviewMeta(type):
    pass


class ReviewRange(pd.RangeIndex, metaclass=_ReviewMeta):
    pass


case("subclass.metaclass-name", lambda: (lambda e: (type(e).__name__, str(e), e.name))(raised(ReviewRange(0, 3), "no_such_name")))


# (#4559: a user's DataFrame or Series subclass, and a subclass of one, public, private and dunder misses: the plain
# message names the subclass, not the pandas base, as pandas')
class MySeries(pd.Series):
    pass


class MyFrame2(MyFrame):
    pass


case("subclass.message", lambda: [(type(e) is builtins.AttributeError, str(e), e.name)
                                  for o in (MyFrame({"a": [1]}), MyFrame(), MySeries([1]), MySeries([]), MyFrame2())
                                  for e in (raised(o, n) for n in ("no_such_name", "_no_such_name", "__no_such_name__"))])


# (a metaclass's __name__, one that raises (from the start, or only after construction) and an alias: never read, the
# message names the class's own name (CPython's tp_name), hasattr() and getattr()'s default as pandas')
class _NameState:
    raising = True


class _RaisingName(type):
    @property
    def __name__(cls):
        if _NameState.raising:
            raise RuntimeError("name unavailable")
        return "Late"


class _AliasName(type):
    @property
    def __name__(cls):
        return "DisplayName"


class NameFrame(pd.DataFrame, metaclass=_RaisingName):
    pass


class NameRange(pd.RangeIndex, metaclass=_RaisingName):
    pass


class LateSeries(pd.Series, metaclass=_RaisingName):
    pass


class AliasFrame(pd.DataFrame, metaclass=_AliasName):
    pass


class AliasSeries(pd.Series, metaclass=_AliasName):
    pass


class AliasRange(pd.RangeIndex, metaclass=_AliasName):
    pass


_NameState.raising = False
_late = LateSeries([1])
_NameState.raising = True
case("subclass.metaclass-dunder-name", lambda: [(str(raised(o, n)), raised(o, n).name, hasattr(o, n), getattr(o, n, 42))
                                                for o in (NameFrame({"a": [1]}), NameRange(0, 3), _late, AliasFrame(),
                                                          AliasSeries([1]), AliasRange(0, 3))
                                                for n in ("no_such_name", "_no_such_name", "__no_such_name__")])
# (a long class name: at most 100 bytes of its UTF-8 in the message, a character cut there dropped, as CPython's %.100s)
case("subclass.long-name", lambda: [len(str(raised(c(), "no_such_name"))) for nm in ("X" * 140, "é" * 140, "a" + "é" * 60,
                                                                                      "€" * 40, "X" * 100, "é" * 50)
                                    for c in (lambda: type(nm, (pd.DataFrame,), {})(), lambda: type(nm, (pd.Series,), {})([1]),
                                              lambda: type(nm, (pd.RangeIndex,), {})(3))])


# (a private name of the module or an object: exactly the builtin AttributeError, name and obj out of the instance
# dict, pickled as pandas' with name kept and obj not (a Series or ndarray obj would not unpickle), as pandas 3.1.1's)
def private_row(o):
    e = raised(o, "_x")
    r = __import__("pickle").loads(__import__("pickle").dumps(e))
    return (type(e) is builtins.AttributeError, e.name, e.obj is o, "name" in e.__dict__, "obj" in e.__dict__,
            e.__dict__.pop("obj", None), type(r) is builtins.AttributeError, r.args == e.args, r.name, r.obj)


case("private-builtin", lambda: [private_row(o) for o in (pd, pd.errors, s, df, df.columns)])
# (a public name's hinted error: name and obj out of the instance dict too, pickled without obj)
case("public-slots", lambda: [(lambda e, r: ("name" in e.__dict__, "obj" in e.__dict__, e.obj is o, r.name, r.obj))(
    raised(o, "no_such_name"), __import__("pickle").loads(__import__("pickle").dumps(raised(o, "no_such_name"))))
    for o in (pd, s, df, df.columns)])

# (a hinted error with attributes set (a caller's own under the hooks' names, old and new, among them) and a note
# added: all kept through pickle, copy.copy and copy.deepcopy, as pandas'; of pandas.errors, the module and an object.
# A caller's value under a hook's name replaces the hook, so the hint goes: the error is as pandas' then)
def tagged(o, hooks_too=True):
    e = raised(o, "review_no_such_name")
    e.review_tag = {"record": 42}
    e._hint = "retry with column x"
    e._pd_hint = "a caller's own"
    if hooks_too:
        e._sagebrush_hint = "a caller's third"
        e._pd_missing_hint = ["a caller's fourth"]
    e.add_note("load step failed")
    return e


def kept_row(o, f, hooks_too=True):
    r = f(tagged(o, hooks_too))
    return (type(r) is builtins.AttributeError, getattr(r, "review_tag", None), r.__dict__.get("_hint"),
            r.__dict__.get("_pd_hint"), r.__dict__.get("_sagebrush_hint"), r.__dict__.get("_pd_missing_hint"),
            getattr(r, "__notes__", None), r.name, "not in Sagebrush" in str(r))


for how, f in (("pickle", lambda e: __import__("pickle").loads(__import__("pickle").dumps(e))),
               ("copy", lambda e: __import__("copy").copy(e)),
               ("deepcopy", lambda e: __import__("copy").deepcopy(e))):
    case("kept." + how, lambda: [kept_row(o, f) for o in (pd.errors, pd, s, df, df.columns)])
    case("kept-hint." + how, lambda: [kept_row(o, f, False) for o in (pd.errors, pd, s, df, df.columns)])
