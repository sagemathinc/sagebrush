"""The names the tests of parts/decomp import, from Rill itself: its values, its errors, and the part's functions as
joined.py hands them out.  The author wrote the tests against a stand-in with these names; here they run on Rill."""
from _rill import adapt, eval, values
from _rill.adapt import NULL, Closure, NotSupported, RError, has_class, is_df, is_factor
from _rill.parts.decomp import joined
from _rill.parts.linear import joined as linear


class _Shape(type):
    """isinstance() holds for Rill's own values too."""
    def __instancecheck__(cls, value):
        return isinstance(value, cls.__bases__[0])


class RVector(adapt.RVector, metaclass=_Shape):
    """Rill's vector, its data a list whatever it is given."""
    __slots__ = ()

    def __init__(self, type, data, attrs=None):
        adapt.RVector.__init__(self, type, list(data), attrs or {})


class RList(adapt.RList, metaclass=_Shape):
    __slots__ = ()

    def __init__(self, data, attrs=None):
        adapt.RList.__init__(self, list(data), attrs or {})


def lgl(data): return RVector("logical", data)
def int_(data): return RVector("integer", data)
def dbl(data): return RVector("double", data)
def chr_(data): return RVector("character", data)


def opened(v):
    """v with a dict of attributes in every place, as the tests look at them."""
    if isinstance(v, (RVector, RList)):
        v.attrs = {k: opened(a) for k, a in (v.attrs or {}).items()}
        if isinstance(v, RList):
            for e in v.data:
                opened(e)
    return v


class RFunction:
    """Any function, as an odd argument."""
    attrs = None


class REnvironment:
    """Any environment, as an odd argument."""
    attrs = None


class Closure:
    def __init__(self, *formals, required=()):
        self.formals, self.required = formals, required

    def match(self, pos, named):
        """Exact, partial, then by place, as the Language Definition says."""
        dots = self.formals.index("...") if "..." in self.formals else None
        got, rest = {}, []
        named = list(named)
        for step in ("exact", "partial"):
            left = []
            for k, v in named:
                if step == "exact":
                    hit = [f for f in self.formals if f == k and f != "..."]
                else:
                    before = self.formals if dots is None else self.formals[:dots]
                    hit = [f for f in before if f.startswith(k) and f not in got]
                if len(hit) == 1 and hit[0] not in got:
                    got[hit[0]] = v
                elif step == "exact":
                    left.append((k, v))
                elif dots is not None:
                    rest.append((k, v))
                else:
                    raise RError("unused argument (%s)" % k)
            named = left
        free = [f for f in (self.formals if dots is None else self.formals[:dots])
                if f not in got]
        for v in pos:
            if free:
                got[free.pop(0)] = v
            elif dots is not None:
                rest.append((None, v))
            else:
                raise RError("unused argument")
        for f in self.required:
            if f not in got:
                raise RError('argument "%s" is missing, with no default' % f)
        return [(f, got[f]) for f in self.formals if f in got] + rest


def _open(function):
    """The part's function, its value opened; Rill's own words for too much memory as the error the tests look for."""
    def run(sess, call, args):
        adapt._RUNNING.append((adapt.view(sess), call))
        try:
            return opened(function(sess, call, args))
        except MemoryError:
            raise RError("cannot allocate", call)
        finally:
            adapt._RUNNING.pop()
    return run


# (eigen() is the part linear's; it asks this part for its numbers above size 2)
_FOUND = {**{name: (f, joined.load) for name, f in joined.JOINED.items()},
          **{name: (linear.JOINED[name], linear.load) for name in ("eigen",)}}
FORMALS = {name: Closure(*f.signature.formals, required=f.signature.required) for name, (f, _) in _FOUND.items()}
BUILTINS = {name: _open(load(name)) for name, (_, load) in _FOUND.items()}
CALL = values.Lang(values.sym("f"), [])


class Session(eval.Session):
    """Rill's session, its warnings kept, and a call by formal names."""

    def __init__(self):
        eval.Session.__init__(self, lambda text: None, lambda text: None)
        self.warnings = []

    def warn(self, message, call=None):
        self.warnings.append(message)

    def run(self, name, *pos, **named):
        """Calls a builtin; dots in names are written as two underscores."""
        named = [(k.replace("__", "."), v) for k, v in named.items()]
        return BUILTINS[name](self, CALL, FORMALS[name].match(pos, named))
