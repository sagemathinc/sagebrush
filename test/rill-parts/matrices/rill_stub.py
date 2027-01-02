"""The names the tests of parts/matrices import, from Rill itself: its values, its errors, and the part's functions as
joined.py hands them out.  The author wrote the tests against a stand-in with these names; here they run on Rill."""
from _rill import adapt, eval, values
from _rill.adapt import NULL, NotSupported, RError, has_class, is_df, is_factor
from _rill.parts.matrices import joined, matrices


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


def lgl(data, attrs=None): return RVector("logical", data, attrs)
def int_(data, attrs=None): return RVector("integer", data, attrs)
def dbl(data, attrs=None): return RVector("double", data, attrs)
def chr_(data, attrs=None): return RVector("character", data, attrs)


def levels_of(v): return v.attrs["levels"].data


def opened(v):
    """v with a dict of attributes in every place, as the tests look at them."""
    if isinstance(v, (RVector, RList)):
        v.attrs = {k: opened(a) for k, a in (v.attrs or {}).items()}
        if isinstance(v, RList):
            for e in v.data:
                opened(e)
    return v


class RFunction(values.RBuiltin):
    """A function of the tests: a Python callable over R values, named arguments by name."""
    __slots__ = ("f",)

    def __init__(self, f):
        values.RBuiltin.__init__(self, "f")
        self.f = f


class REnvironment:
    attrs = None


RSymbol = values.Sym


class Session(adapt.View):
    """Rill's session, with functions of the tests to find by name and to call."""
    __slots__ = ()

    def __init__(self):
        adapt.View.__init__(self, eval.Session(lambda text: None, lambda text: None))
        self.own.update(warnings=[], base={}, functions={})

    def warn(self, message, call=None):
        self.warnings.append(message)

    def apply(self, function, values):
        if not isinstance(function, RFunction):
            return adapt.View.apply(self, function, values)
        pairs = [v if type(v) is tuple else (None, v) for v in values]
        return function.f(*[opened(v) for k, v in pairs if not k], **{k: opened(v) for k, v in pairs if k})


# (Rill's own search by name is tried in test/rill-part-matrices.test.ts; as.matrix() of a data frame isn't in Rill yet)
def find_function(sess, name, call):
    """By name: base R's functions first, then those made at top level and attached ones; never a caller's local ones."""
    for table in (sess.base, sess.functions):
        if name in table: return table[name]
    raise RError("object '%s' of mode 'function' was not found" % name, call)


def as_matrix(sess, x):
    """as.matrix() of a data frame; belongs to another part. Row names that are whole numbers 1..n count as automatic."""
    rn = x.attrs["row.names"]; n = len(rn.data); cols = x.data
    auto = rn.type == "integer" and rn.data == list(range(1, n + 1))
    dn = RList([NULL if auto else chr_(to_strings(rn)), chr_(x.attrs["names"].data)])
    attrs = {"dim": int_([n, len(cols)]), "dimnames": dn}
    if not cols or not n: return RVector("logical", [], attrs)
    if any(not isinstance(c, RVector) or "dim" in c.attrs for c in cols):
        raise NotSupported("as.matrix() of a frame with lists or matrices (stand-in)")
    order = ["logical", "integer", "double", "complex"]
    if all(c.type in order and "class" not in c.attrs for c in cols):
        t = order[max(order.index(c.type) for c in cols)]
        cast = {"logical": bool, "integer": int, "double": float, "complex": complex}[t]
        return RVector(t, [None if v is None else cast(v) for c in cols for v in c.data], attrs)
    out = []
    for c in cols:
        s = to_strings(c)
        if c.type in ("double", "complex") and len({len(v.partition(".")[2]) for v in s if v is not None}) > 1:
            raise NotSupported("format() in as.matrix() (stand-in)")
        if c.type in ("integer", "double") and not is_factor(c):
            w = max([len(v) for v in s if v is not None] or [0]); s = [v and v.rjust(w) for v in s]
        out += s
    return RVector("character", out, attrs)


matrices.standing_function, matrices.as_matrix = find_function, as_matrix
to_strings = adapt.to_strings
CALL = values.Lang(values.sym("f"), [])
# (the helpers of adapt.py that take the running call's session)
adapt._RUNNING.append((adapt.view(eval.Session(lambda text: None, lambda text: None)), CALL))


class Closure:
    """Formals; matching as "Argument matching" of the R Language Definition: exact, partial, by place."""
    def __init__(self, *formals, required=()):
        self.formals, self.required = formals, required

    def match(self, given):
        fs, got, rest = self.formals, {}, []
        dots = fs.index("...") if "..." in fs else len(fs)
        for k, v in given:
            if k and k in fs and k != "...":
                if k in got: raise RError("formal argument \"%s\" matched by multiple actual arguments" % k)
                got[k] = v
            else: rest.append((k, v))
        left = []
        for k, v in rest:
            place = 1 + next(i for i, p in enumerate(given) if p[1] is v)
            c = [f for f in fs[:dots] if k and f not in got and f.startswith(k)]
            if len(c) > 1: raise RError("argument %d matches multiple formal arguments" % place)
            if c: got[c[0]] = v
            else: left.append((k, v))
        free = [f for f in fs[:dots] if f not in got]; extra = []
        for k, v in left:
            if not k and free: got[free.pop(0)] = v
            else: extra.append((k, v))
        if extra and "..." not in fs: raise RError("unused argument")
        return [(f, got[f]) for f in fs if f in got] + extra


def _open(function):
    """The part's function, its value opened; Rill's own words for too much memory as the error the tests look for."""
    def run(sess, call, args):
        try:
            return opened(function(sess, call, args))
        except MemoryError:
            raise RError("cannot allocate", call)
    return run


FORMALS = {name: Closure(*f.signature.formals, required=f.signature.required) for name, f in joined.JOINED.items()}
BUILTINS = {name: _open(joined.load(name)) for name in joined.JOINED}


def run(name, *given, sess=None, **named):
    """Calls a function of the part as Rill would. Returns (value, warnings)."""
    sess = sess or Session()
    g = [(None, v) for v in given] + [(k.rstrip("_").replace("__", "."), v) for k, v in named.items()]
    return BUILTINS[name](sess, None, FORMALS[name].match(g)), sess.warnings
