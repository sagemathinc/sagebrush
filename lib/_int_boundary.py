"""Sage mode's int/Integer boundary at run time (design/integer.md section 3).

`install(namespace)`, at the end of each Sage-layer module, wraps the module's public functions and its classes'
public methods so that a plain int they return, or put in a returned list, tuple or dict, becomes an Integer, as
Sage gives it, except at the positions lib/_integer_boundary.py lists for the callable (where Sage gives a Python
int) or where its rule says so.  Library code sees the same values as before: an Integer is an int, and its
Sage-mode operators are only Sage mode's.  Nothing is wrapped while the native Integer is absent (CPython's
sagebrush.sage).
"""
try:
    from _sbinteger import Integer as _I
except ImportError:
    _I = None
from _integer_boundary import INT, RULES

_POS = ("result", "item", "key", "value")


def _one(v, pos, keep, leave):
    # one value at a position: an Integer where Sage gives one, a plain int at the positions Sage gives an int
    # (also when a method the library called gave an Integer), left as it is at an as_given position
    t = type(v)
    if t is int:
        return v if pos in keep or pos in leave else _I(v)
    if t is _I and pos in keep:
        return int.__int__(v)
    return v


# A converted copy is admitted before it is built (lib/_sage_matrix.py's allowance): each element a list slot
# and, for an int, the Integer boxing it.  Small results skip the check.
_SLOT_BYTES = 32
_BOX_BYTES = 32
_ADMIT_FROM = 4096


def _admit(n, what):
    if n >= _ADMIT_FROM:
        from _sage_matrix import _check_allocation, _allocation_allowance
        _check_allocation("The Integers of %s of %d entries" % (what, n), n * (_SLOT_BYTES + _BOX_BYTES),
                          _allocation_allowance(), "one converted result")


def _convert(r, keep, leave=()):
    # keep: the positions that are plain ints; leave: the positions left as they are
    t = type(r)
    if t is int or t is _I:
        return _one(r, "result", keep, leave)
    if t is list or t is tuple:
        # (a new list only when an element changes: most lists hold no ints)
        if "item" in leave:
            return r
        down = "item" in keep
        for v in r:
            tv = type(v)
            if tv is int and not down or tv is _I and down:
                break
        else:
            return r
        _admit(len(r), "a list" if t is list else "a tuple")
        if down:
            r2 = [int.__int__(v) if type(v) is _I else v for v in r]
        else:
            I = _I
            r2 = [I(v) if type(v) is int else v for v in r]
        return r2 if t is list else tuple(r2)
    if t is dict:
        for k, v in r.items():
            tk, tv = type(k), type(v)
            if (tk is int or tk is _I) and not ("key" in leave) or (tv is int or tv is _I) and not ("value" in leave):
                break
        else:
            return r
        _admit(len(r), "a dict")
        return {_one(k, "key", keep, leave): _one(v, "value", keep, leave) for k, v in r.items()}
    return r


# rule -> keep(self, args, attr): True when the mixed position stays int for this call (design/integer.md E2)
def _odd_prime_field(self):
    try:
        F = self.base_ring()
        q = F.order()
        return F.is_prime_field() and q != 2
    except Exception:
        return False


_RULE_KEEP = {
    "int": lambda self, a, attr: True,
    "int_unless_odd_prime_field": lambda self, a, attr: not _odd_prime_field(self),
    "int_if_whole_ambient": lambda self, a, attr: self.dimension.__wrapped__(self) == self.ambient().dimension(),
    "int_if_F_or_G": lambda self, a, attr: all(c.type() in ("F", "G") for c in (getattr(self, "_components", None) or (self,))),
    "int_if_empty_face": lambda self, a, attr: self.dim() == -1,
    "int_unless_over_itself": lambda self, a, attr: not (len(a) > 1 and a[1] is self),
    "int_if_quadratic": lambda self, a, attr: attr == "number_of_roots_of_unity" and self.degree() == 2,
    "int_if_laurent": lambda self, a, attr: bool(getattr(getattr(self, "parent", lambda: None)(), "_laurent", False)),
}


def _interval_by_form(self, a, r):
    # (0, w) for a number of errors w: the 0 an int, w as given
    lo, hi = r
    if getattr(self, "_one", False):
        return (int.__int__(lo), hi)
    # (an interval: each end as it was given, an int for a Python int and an Integer otherwise, as Sage gives them)
    given = getattr(self, "_given", (None, None))
    return tuple(int.__int__(v) if type(g) is int else _I(v) for v, g in zip((lo, hi), given))


def _path_ends_given(self, a, r):
    # the ends as the caller gave them (a[1], a[2]: u and v); the vertices between them as the graph has them
    if type(r) is not list or len(r) < 2 or len(a) < 3:
        return r
    return [a[1]] + [int.__int__(v) if type(v) is _I else v for v in r[1:-1]] + [a[2]]


# rule -> post(self, args, result): the whole result, where one rule decides every position of it
_RULE_POST = {
    "interval_by_form": _interval_by_form,
    "path_ends_given": _path_ends_given,
}


def _keep_for(key):
    return frozenset(INT.get(key, ()))


def _spec(key):
    # (positions always kept, ((position, rule), ...))
    return _keep_for(key), RULES.get(key, ())


def _named(w, f):
    # w as f to help(), repr() and pickle: f's names, help and attributes (a builtin method has fewer)
    for a in ("__name__", "__qualname__", "__doc__", "__module__"):
        v = getattr(f, a, None)
        if v is not None:
            setattr(w, a, v)
    w.__dict__.update(getattr(f, "__dict__", None) or {})
    # (to the innermost function: help() and the docs index show its signature)
    w.__wrapped__ = getattr(f, "__wrapped__", f)
    w._int_boundary = True
    return w


def _deep(v):
    # an element a container yields or indexes: an int is an Integer, and so is each int of a tuple (a
    # Factorization's (p, e)), as Sage's containers give them (design/integer.md E1)
    t = type(v)
    if t is int:
        return _I(v)
    if t is tuple:
        for x in v:
            if type(x) is int:
                return tuple([_I(x) if type(x) is int else x for x in v])
    return v


def _wrap_iter(f):
    def w(self):
        for v in f(self):
            yield _deep(v)
    return _named(w, f)


# methods never wrapped: their results are structures, never ints, and the library calls them in its hot paths
# (an element's parent() on every arithmetic operation); and is_* / has_*, whose results are bools
_NEVER_INT = frozenset(("parent", "base_ring", "base", "category"))


# Python's own classes a Sage-layer class may build on
_PY_BASES = frozenset(("builtins", "fractions", "numbers"))


# the special methods whose results are Sage's elements: an index or a slice, a rounding (round, math.floor, ...);
# never __len__, __index__, __int__ or __hash__, which Python requires to be ints
_DUNDERS = frozenset(("__getitem__", "__round__", "__floor__", "__ceil__", "__trunc__"))


def _wrap(f, attr, spec_of, deep=False):
    # spec_of(self_or_None) -> (keep, rules)
    def w(*a, **k):
        r = f(*a, **k)
        t = type(r)
        if deep and (t is int or t is tuple):
            keep, rules = spec_of(a[0] if a else None)
            if not keep and not rules:
                return _deep(r)
        if t is not int and t is not _I and t is not list and t is not tuple and t is not dict:
            return r
        keep, rules = spec_of(a[0] if a else None)
        if not keep and not rules and t is _I:
            return r
        leave = ()
        if rules:
            keep, leave = set(keep), set()
            for pos, rule in rules:
                if rule in _RULE_POST:
                    return _RULE_POST[rule](a[0] if a else None, a, r)
                if rule == "as_given":
                    leave.add(pos)
                elif _RULE_KEEP[rule](a[0] if a else None, a, attr):
                    keep.add(pos)
        return _convert(r, keep, leave)
    return _named(w, f)


def _method_spec(cls_name_attr, attr):
    cache = {}

    def spec_of(self):
        c = type(self)
        s = cache.get(c)
        if s is None:
            # (the nearest class in the MRO the table names for attr: a subclass the census didn't meet
            # answers as its base)
            s = _spec("%s:%s.%s" % (c.__module__, c.__name__, attr))
            for b in c.__mro__:
                key = "%s:%s.%s" % (b.__module__, b.__name__, attr)
                if key in INT or key in RULES:
                    s = _spec(key)
                    break
            cache[c] = s
        return s
    return spec_of


def _follow_elements(f, empty_int):
    # prod/sum: an int result stays int when every element was a plain int (Sage's own results follow the
    # elements); a generator is read into a list first, to see its elements.  Any other argument (a Factorization,
    # a symbolic sum's expression) is passed as it is, and an int result is an Integer.
    def w(x=None, *a, **k):
        seen = None
        if type(x) is _GEN:
            seen = [True, False]  # (every element a plain int, any element)
            x = _watch(x, seen)
        r = f(x, *a, **k) if x is not None or a or k else f()
        if type(r) is int:
            t = type(x)
            if seen is not None:
                if seen[0] and (seen[1] or empty_int):
                    return r
            elif t is range or ((t is list or t is tuple) and (x or empty_int) and all(type(v) is int for v in x)):
                return r
            return _I(r)
        return r
    return _named(w, f)


_GEN = type(x for x in ())


def _watch(g, seen):
    # g's elements, unchanged, noting whether each is a plain int
    for v in g:
        seen[1] = True
        if type(v) is not int:
            seen[0] = False
        yield v


def install(ns):
    """Wrap the public functions and class methods defined in the module whose globals are `ns`."""
    if _I is None:
        return
    mod = ns.get("__name__")
    _INSTALLED.add(mod)
    for name, v in list(ns.items()):
        if name.startswith("_"):
            continue
        m = getattr(v, "__module__", None)
        if isinstance(v, type):
            # (a class this module defines; some say Sage's module, as Graph's sage.graphs.graph)
            if m == mod or (isinstance(m, str) and m.startswith("sage.") and m != "sage.rings.integer"):
                _install_class(v)
            continue
        # (a domain's functions are wrapped where Sage mode gets them, export(); the library's own calls of them
        # stay unwrapped and fast.  sage_all's are Sage mode's namespace itself: wrapped here)
        if mod != "sage_all" or name in _UNWRAPPED:
            continue
        # (sage_all's own functions, and the Sage-layer modules' functions it imports: Sage mode's names)
        if m == mod or m in _INSTALLED:
            w = export(v, m, getattr(v, "__name__", name))
            if w is not v:
                ns[name] = w


def export(v, mod, name):
    """v, a function a Sage-layer module defines, as Sage mode sees it: wrapped (sage_all's __getattr__ calls
    this for each domain name it loads)."""
    if _I is None or not callable(v) or not hasattr(v, "__code__") or getattr(v, "_int_boundary", False):
        return v
    if getattr(v, "__module__", None) != mod:
        return v
    key = "%s:%s" % (mod, name)
    rules = RULES.get(key, ())
    if any(r.startswith("follow_elements") for _, r in rules):
        return _follow_elements(v, any(r == "follow_elements_empty_int" for _, r in rules))
    s = _spec(key)
    return _wrap(v, name, lambda self, s=s: s)


def method(cls, attr, f):
    """f, a method installed on cls as attr, wrapped as install() wraps a class's methods."""
    if _I is None or attr.startswith("_") or getattr(f, "_int_boundary", False) or not hasattr(f, "__code__"):
        return f
    return _wrap(f, attr, _method_spec(cls.__name__, attr))


_DONE = set()
# the Sage-layer modules install() has run for
_INSTALLED = set()
# (sage_all's functions that read their caller's frame, which a wrapper would hide)
_UNWRAPPED = frozenset(("load", "attach", "detach"))


def _install_class(cls):
    if cls in _DONE:
        return
    _DONE.add(cls)
    # (the same special methods inherited from a Python base: a list subclass's indexing and iteration, as
    # Factorization's, a Fraction subclass's rounding, as Rational's)
    for attr in _DUNDERS | {"__iter__"}:
        if attr in cls.__dict__:
            continue
        for b in cls.__mro__[1:]:
            if attr in b.__dict__:
                # (not a dict's: its keys are the ones it was given, a SandpileConfig's vertices)
                if b.__module__ in _PY_BASES and not issubclass(b, dict):
                    f = b.__dict__[attr]
                    setattr(cls, attr, _wrap_iter(f) if attr == "__iter__" else _wrap(f, attr, _method_spec(cls.__name__, attr), deep=True))
                break
    for attr, v in list(cls.__dict__.items()):
        if attr == "__iter__" and hasattr(v, "__code__") and not getattr(v, "_int_boundary", False):
            setattr(cls, attr, _wrap_iter(v))
            continue
        if attr in _DUNDERS and hasattr(v, "__code__") and not getattr(v, "_int_boundary", False):
            setattr(cls, attr, _wrap(v, attr, _method_spec(cls.__name__, attr), deep=True))
            continue
        if attr.startswith("_"):
            continue
        if isinstance(v, staticmethod):
            f = v.__func__
            if getattr(f, "_int_boundary", False):
                continue
            s = _spec("%s:%s.%s" % (cls.__module__, cls.__name__, attr))
            setattr(cls, attr, staticmethod(_wrap(f, attr, lambda self, s=s: s)))
        elif callable(v) and hasattr(v, "__code__") and not getattr(v, "_int_boundary", False):
            if attr in _NEVER_INT or attr.startswith(("is_", "has_")):
                continue
            setattr(cls, attr, _wrap(v, attr, _method_spec(cls.__name__, attr)))
