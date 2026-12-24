"""coef(), fitted(), residuals() and deviance() of a fitted model, with their other names coefficients(),
fitted.values() and resid() (R's help pages of the four, of lm.summaries and of naresid; the cases mp-* of rill-tests):
imported at the first call.

Each reads a component of the fit, whatever the object: a list, an environment or a model.  What they add to that:
coef's complete = FALSE leaves the NA coefficients out; a fit by na.exclude shows NA for the rows it dropped
(help(naresid)); an lm's residuals have a type, and its deviance is their sum of squares.  A method of the user's own is
called first, for a class R gives a value itself too (coef.list, residuals.lm).
"""

from .args import Closure, match
from .eval import Callback, LazyArg, NotSupported, RError, _condition, _DefaultCall, _Promise, force_arg
from .values import MISSING, NULL, RBuiltin, RClosure, REnv, RList, RVector, SpecialFrame

# the classes R 4.5.3 has a method of its own for, by generic (their names as .S3methods() lists them); Rill has lm's
# alone, and an lm's coefficients and fitted values are any object's (help(coef): "for the default (used for lm, etc)")
_METHODS = {
    "coef": frozenset(("aov", "Arima", "listof", "maov", "nls")),
    "fitted": frozenset(("isoreg", "kmeans", "nls", "smooth.spline")),
    "residuals": frozenset(("glm", "HoltWinters", "isoreg", "lm", "nls", "smooth.spline", "tukeyline")),
    "deviance": frozenset(("glm", "lm", "mlm", "nls"))}
# (help(lm.summaries), Usage)
TYPES = ("working", "response", "deviance", "pearson", "partial")
_EXTRA = {"coef": "complete", "residuals": "type"}


def has_own(generic, cls):
    """Whether R has a method of its own of generic for class cls."""
    return cls in _METHODS.get(generic, ())


# ---------------------------------------------------------------- a component

def _component(sess, obj, name, call):
    """obj$name: by its exact name, else by the one name it begins ("mp-short-name", "mp-longer-name",
    "mp-two-longer")."""
    from .access import dollar
    from .lists import _match_name, names_of
    from .values import Lang, sym
    if getattr(obj, "attrs", None) and "class" in obj.attrs:
        # (`$` looks only at a class that was given, and then at $.default: "mp3-dollar-list", "mp3-dollar-default-refused")
        _no_method(sess, "$", obj, default=True)
    if isinstance(obj, RList) and "row.names" not in (obj.attrs or {}):
        names = names_of(obj)
        at = None if names is None else _match_name(names.data, name, False)
        return NULL if at is None else obj.data[at]
    try:
        return dollar(sess, Lang(sym("$"), [(None, obj), (None, sym(name))]), [(None, obj)])
    except RError as err:
        # (the error is the function's own: which call inside R's code fails isn't looked at)
        raise RError(err.message, call)


def _has(sess, obj, name):
    if isinstance(obj, REnv):
        # (a variable that is NULL is there, "mp5-environment-null")
        if isinstance(obj.frame, SpecialFrame):
            return _component(sess, obj, name, None) is not NULL
        return sess._bindings(obj.frame).get(name) is not None
    names = obj.attrs.get("names") if isinstance(obj, RList) and obj.attrs else None
    return names is not None and name in names.data


def _plain(v, what):
    """Refuse what isn't a vector with names, or a matrix."""
    if not isinstance(v, RVector) or v.attrs and set(v.attrs) - {"names", "dim", "dimnames"}:
        raise NotSupported("%s of this kind of value" % what)


# ---------------------------------------------------------------- the rows na.exclude dropped

def _no_method(sess, generic, v, last=None, default=False):
    """Refuse a method of the user's for one of v's classes before the class last, whose method is R's own.  R's own
    functions find it only where it is bound in the global environment: not in the function that called coef() or around
    it, nor in what is attached ("mp3-naresid-local", "mp3-naresid-global-refused", "mp3-naresid-attached")."""
    from .s3 import dispatch_class
    for c in dispatch_class(v) + ["default"] * default:
        if c == last:
            return
        f = sess._binding("%s.%s" % (generic, c), None)[0]
        if isinstance(f, _Promise):
            f = sess.evaluate(f)
        if isinstance(f, (RClosure, RBuiltin)):
            raise NotSupported("the method %s.%s() of the user's own" % (generic, c))


_DROPPED = "rows dropped by na.exclude"


def _dropped(sess, obj, x, call, generic="naresid"):
    """The rows na.exclude dropped from the fit x is a part of, a vector of their numbers, or None: for any other action
    ("mp-omit-kept"), and where there is no x.  An action that holds no numbers is an error, x or not
    ("mp2-exclude-odd-refused").  generic: what help(naresid) has for the part, naresid or napredict; a method of it the
    user wrote for another action, or for none, would be called ("mp-users-naresid-refused") and is refused."""
    action = _component(sess, obj, "na.action", call)
    _no_method(sess, generic, action, "exclude")
    cls = action.attrs.get("class") if action is not NULL and getattr(action, "attrs", None) else None
    if cls is None or "exclude" not in cls.data:
        return None
    if not isinstance(action, RVector) or action.type not in ("integer", "double") or not action.data:
        raise RError("invalid argument 'omit'", call)
    if x is NULL:
        return None
    _plain(x, _DROPPED)
    n = len(x.data) + len(action.data)
    at = action.data
    # (each row once, inside the data: what R makes of others is no padding, "mp-pad-beyond-refused")
    if x.attrs and "dim" in x.attrs or len(set(at)) != len(at) or \
            any(i is None or i != i or i != int(i) or not 1 <= i <= n for i in at):
        raise NotSupported("%s out of place, or from a matrix" % _DROPPED)
    if x.attrs and "names" in x.attrs and "names" not in action.attrs:
        raise NotSupported("%s without names" % _DROPPED)
    return action


def _padded(sess, obj, x, call, generic="naresid"):
    """x with NA in the places of the rows na.exclude dropped (help(naresid): "pad the object with NAs in the correct
    positions"), named as the na.action component names them."""
    action = _dropped(sess, obj, x, call, generic)
    if action is None:
        return x
    at, n = action.data, len(x.data) + len(action.data)
    names = x.attrs.get("names") if x.attrs else None
    gone = action.attrs.get("names")
    from . import mem
    with mem.reserve(n, x.type, (n, "character"), (n, "integer")):
        where = {int(i) - 1: k for k, i in enumerate(at)}
        kept = iter(range(len(x.data)))
        source = [(True, where[i]) if i in where else (False, next(kept)) for i in range(n)]
        # (names only from both: "mp-pad-unnamed")
        attrs = None if names is None else {
            "names": RVector("character", [(gone if out else names).data[k] for out, k in source])}
        return RVector(x.type, [None if out else x.data[k] for out, k in source], attrs)


# ---------------------------------------------------------------- the four

def _coef(sess, call, obj, extra):
    b = _component(sess, obj, "coefficients", call)
    # (complete is read after the component, even where no coefficient is NA or there is none, as an if's condition is:
    # "mp2-complete-order", "mp2-complete-null", "mp-complete-read", "mp-complete-na")
    if extra is MISSING or _condition(force_arg(sess, extra), call):
        return b
    if b is NULL:
        return b
    _plain(b, "coef(complete = FALSE)")
    attrs = b.attrs or {}
    if "dim" in attrs and (len(attrs["dim"].data) != 2 or "names" in attrs):
        raise NotSupported("coef(complete = FALSE) of an array")
    keep = [i for i, e in enumerate(b.data) if e is not None and e == e]
    # (a matrix, summary(lm())'s, becomes a vector without names: "mp-summary-incomplete")
    names = attrs.get("names")
    return RVector(b.type, [b.data[i] for i in keep],
                   None if names is None else {"names": RVector("character", [names.data[i] for i in keep])})


def _fitted(sess, call, obj, extra):
    # (a component fitted.values comes first, NULL too, then the one `fitted` finds: "mp-fitted-both",
    # "mp-fitted-short")
    name = "fitted.values" if _has(sess, obj, "fitted.values") else "fitted"
    return _padded(sess, obj, _component(sess, obj, name, call), call, "napredict")


def _type(sess, v, call):
    """The residuals' type, one of TYPES or its beginning (help(lm.summaries): "Can be abbreviated"); NULL and all of
    them are the first ("mp-type-null", "mp-type-all")."""
    if v is NULL:
        return TYPES[0]
    if not isinstance(v, RVector) or v.type != "character":
        raise RError("'arg' must be NULL or a character vector", call)
    # (with names they aren't all of them: "mp2-type-order")
    if list(v.data) == list(TYPES) and not v.attrs:
        return TYPES[0]
    if len(v.data) != 1:
        raise RError("'arg' must be of length 1", call)
    s = v.data[0]
    # (no exact name begins another, and "p" begins two: "mp-type-two")
    hits = [t for t in TYPES if s and t.startswith(s)]
    if len(hits) != 1:
        left, right = ("\u201c", "\u201d") if sess.options["useFancyQuotes"] else ('"', '"')
        raise RError("'arg' should be one of " + ", ".join(left + t + right for t in TYPES), call)
    return hits[0]


def _unweighted(sess, obj, call, what):
    if _component(sess, obj, "weights", call) is not NULL:
        raise NotSupported("%s of an lm() with weights" % what)


def _residuals(sess, call, obj, extra, lm=False):
    if lm:
        kind = TYPES[0] if extra is MISSING else _type(sess, force_arg(sess, extra), call)
        if kind == "partial":
            raise NotSupported('residuals(type = "partial")')
        if kind in ("deviance", "pearson"):
            # (help(lm.summaries): these two are scaled by the root of the weights; without weights all four are one)
            _unweighted(sess, obj, call, "residuals(type = \"%s\")" % kind)
    return _padded(sess, obj, _component(sess, obj, "residuals", call), call)


def _deviance(sess, call, obj, extra, lm=False):
    if not lm:
        return _component(sess, obj, "deviance", call)
    # (what help(lm) says is minimised, sum(w*e^2) with every w 1, over the residuals there are: missing ones count for
    # nothing, "mp-deviance-na-refused", so the rows na.exclude dropped add nothing and aren't put in; but an action
    # that holds no rows is an error here too, "mp2-deviance-na-action-refused".  A component deviance of an lm isn't
    # read, "mp-deviance-own-refused"; residuals of other kinds: "mp2-deviance-odd-refused")
    # (the residuals are those a method of the user's gives, for a class before lm: "mp-inherits-refused")
    _no_method(sess, "residuals", obj, "lm")
    _unweighted(sess, obj, call, "deviance()")
    r = _component(sess, obj, "residuals", call)
    _dropped(sess, obj, r, call)
    if r is NULL:
        return RVector("double", [0.0])
    if isinstance(r, RList) and not r.attrs or isinstance(r, RVector) and r.type == "character" and not r.attrs:
        raise RError("non-numeric argument to binary operator", call)
    _plain(r, "deviance() with residuals")
    if r.type not in ("double", "integer", "logical"):
        raise NotSupported("deviance() with residuals of this kind of value")
    from .lm import _ld_sum
    return RVector("double", [_ld_sum(float(e) * float(e) for e in r.data if e is not None and e == e)])


_DEFAULTS = {"coef": _coef, "fitted": _fitted, "residuals": _residuals, "deviance": _deviance}


# ---------------------------------------------------------------- the generics

def _own_or_users(sess, generic, call, args, obj):
    """The user's method for obj, to enter; or the class R's own method is for, None for the default."""
    from . import s3
    if type(call) is _DefaultCall:
        # (NextMethod() has been through the user's methods, s3._target; which of R's own comes next goes by the class the
        # object had when the first method was called, wherever "lm" is in it, and not by what a method has made of the
        # object since: "mp3-next-after-lm-refused", "mp3-next-changed", "mp-users-lm-next")
        c = call.classes[0] if call.classes else None
        return c if c is not None and has_own(generic, c) else None
    classes = s3.dispatch_class(obj)
    # (a function of R's calls it, as sapply() its FUN: R's own methods come before the user's of the same class, the
    # default too, and one bound inside the user's function isn't seen: "mp4-inside-*")
    at = next((i for i, (name, _) in enumerate(call.args) if name == "object"), 0)
    inside = s3._from_inside(call, at)
    for i, c in enumerate(classes):
        f = None if inside and has_own(generic, c) else _users(sess, "%s.%s" % (generic, c), inside)
        if f is not None:
            return _enter(sess, generic, c, f, classes[i:], call, args, inside)
        if has_own(generic, c):
            return c
    f = None if inside else _users(sess, generic + ".default")
    return None if f is None else _enter(sess, generic, "default", f, [], call, args)


def _users(sess, name, inside=False):
    """The user's method of that name where the generic was called, or around it; R doesn't find one that is only
    attached ("mp3-attached-method").  inside: called by a function of R's."""
    from . import s3
    frame = None if inside else sess.frame
    f = s3.find_method(sess, name, frame, not inside)
    if f is None or sess._binding(name, frame)[0] is None:
        return None
    return f


def _enter(sess, generic, cls, f, classes, call, args, inside=False):
    from . import s3
    name = "%s.%s" % (generic, cls)
    via = (getattr(call, "alias", None) or call.fn.name,)
    method = s3._Method(f, s3._call(generic, call, name), s3._actuals(sess, call, args), generic, classes,
                        None if inside else sess.frame, via)
    method.inside = inside
    return Callback(s3.once(method), preserve_visibility=True)


def _function(generic):
    def run(sess, call, args):
        given = next((v for name, v in args if name == "object"), None)
        # (without an object the class is that of the first argument there is, whose method may have other names for its
        # own: "mp5-no-object"; R's own methods need the object)
        obj = force_arg(sess, args[0][1] if given is None and args else given) if args else NULL
        own = _own_or_users(sess, generic, call, args, obj) if args else None
        if isinstance(own, Callback):
            return own
        if given is None:
            raise RError('argument "object" is missing, with no default', call)
        if own is not None and own != "lm":
            raise NotSupported("%s() of an object of class \"%s\"" % (generic, own))
        extra = MISSING
        # (the default residuals have no type, whatever is given as one: "mp5-default-no-type")
        if generic == "coef" or generic == "residuals" and own == "lm":
            # (the argument the method for R's own objects has after object, by its name, its beginning or its place)
            plan = match(call, Closure("object", _EXTRA[generic], "..."), call.fn.name)
            extra = next((v for formal, (_, v) in zip(plan, args) if formal == _EXTRA[generic]), MISSING)
        kind = {"lm": True} if own == "lm" else {}
        return _DEFAULTS[generic](sess, call, obj, extra, **kind)
    return run


ENTRIES = {g: _function(g) for g in _DEFAULTS}
ENTRIES.update({"coefficients": ENTRIES["coef"], "fitted.values": ENTRIES["fitted"], "resid": ENTRIES["residuals"]})
