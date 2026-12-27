"""The names the tests of parts/linear import, from Rill itself: its values, its errors, and the part's functions as
joined.py hands them out.  The author wrote the tests against a stand-in with these names; here they run on Rill."""
from _rill import adapt, eval, values
from _rill.adapt import NULL, NotSupported, RError, force, has_class, is_df, is_factor
from _rill.parts.linear import joined


class _Shape(type):
    """isinstance() holds for Rill's own values too."""
    def __instancecheck__(cls, value):
        return isinstance(value, cls.__bases__[0])


class RVector(adapt.RVector, metaclass=_Shape):
    """Rill's vector, its data a list whatever it is given."""
    __slots__ = ()

    def __init__(self, type, data, attrs=None):
        adapt.RVector.__init__(self, type, list(data), attrs)


class RList(adapt.RList, metaclass=_Shape):
    __slots__ = ()

    def __init__(self, data, attrs=None):
        adapt.RList.__init__(self, list(data), attrs)


def lgl(data): return RVector("logical", data)
def int_(data): return RVector("integer", data)
def dbl(data): return RVector("double", data)
def chr_(data): return RVector("character", data)


class RFunction:
    attrs = None


class REnvironment:
    attrs = None


class Promise(adapt.Promise):
    """An argument that hasn't been evaluated; force() evaluates it once."""
    __slots__ = ("thunk", "kept")

    def __init__(self, thunk):
        self.thunk, self.kept = thunk, []

    def value(self):
        if not self.kept:
            self.kept.append(self.thunk())
        return self.kept[0]


class Session:
    def __init__(self):
        self.warnings = []

    def warn(self, message, call=None):
        self.warnings.append(message)


NotSupported.message = property(str)
# (the helpers of adapt.py that take the running call's session)
adapt._RUNNING.append((adapt.view(eval.Session(lambda text: None, lambda text: None)), values.Lang(values.sym("f"), [])))


class Closure:
    """Matching as in the R Language Definition: exact, partial, by place."""
    def __init__(self, *formals, required=()):
        self.formals, self.required = formals, required

    def match(self, given, call=None):
        dots = self.formals.index("...") if "..." in self.formals else len(self.formals)
        slot, rest = {}, []
        for name, value in given:
            if name in self.formals and name != "...":
                if name in slot:
                    raise RError("argument given twice", call)
                slot[name] = value
            else:
                rest.append((name, value))
        left = []
        for name, value in rest:
            hits = [f for f in self.formals[:dots] if name and f not in slot and f.startswith(name)]
            if len(hits) == 1:
                slot[hits[0]] = value
            else:
                left.append((name, value))
        extra = []
        free = [f for f in self.formals[:dots] if f not in slot]
        for name, value in left:
            if name is None and free:
                slot[free.pop(0)] = value
            else:
                extra.append((name, value))
        if extra and dots == len(self.formals):
            raise RError("unused argument", call)
        for f in self.required:
            if f not in slot:
                raise RError('argument "%s" is missing, with no default' % f, call)
        out = []
        for f in self.formals:
            if f == "...":
                out += extra
            elif f in slot:
                out.append((f, slot[f]))
        return out


FORMALS = {name: Closure(*f.signature.formals, required=f.signature.required) for name, f in joined.JOINED.items()}
BUILTINS = {name: joined.load(name) for name in joined.JOINED}


def call(_fn, *args, sess=None, _call=None, **named):
    """What Rill's evaluator does with a call; dots in names are written as __."""
    given = [a if isinstance(a, tuple) else (None, a) for a in args]
    given += [(k.replace("__", "."), v) for k, v in named.items()]
    return BUILTINS[_fn](sess or Session(), _call, FORMALS[_fn].match(given, _call))
