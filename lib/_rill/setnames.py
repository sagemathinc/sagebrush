"""setNames(object = nm, nm): object with the names nm (help page stats/setNames).

In every recorded case of R 4.5.3 the value is the one names<- gives, so assign.names_assign makes it; here are the
default of object, and the values that names<- finds without names.  The names in brackets are recorded cases.
"""
from .assign import names_assign
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RVector, Sym


def _as_names(nm):
    """nm as a value names_assign() takes: a list's elements as text [nm-types]."""
    if isinstance(nm, (RClosure, REnv)):
        # [nm-types-language]
        kind = "closure" if isinstance(nm, RClosure) else "environment"
        raise RError("cannot coerce type '%s' to vector of type 'character'" % kind)
    if isinstance(nm, RExpr) or isinstance(nm, Lang) and isinstance(nm.fn, Sym) and nm.fn.name == "~":
        # (the parts of a formula or an expression vector as text [nm-types-language, nm-types-19])
        from .language import as_character
        return RVector("character", as_character(nm))
    if isinstance(nm, RList):
        from .listops import text_of
        return text_of(nm)
    if nm is not NULL and not isinstance(nm, RVector):
        raise NotSupported("setNames(nm =) of this kind of value")
    return nm


def set_names(sess, call, args):
    given = dict(args)
    nm, x = given.get("nm", MISSING), given.get("object", MISSING)
    if nm is MISSING:
        raise RError('argument "nm" is missing, with no default', call)     # [nm-missing]
    if x is MISSING:
        x = nm      # [object-missing]
    if nm is NULL and (x is NULL or isinstance(x, (Sym, RClosure, RBuiltin, REnv))):
        return x    # [object-null, object-without-names]
    if x is NULL:
        raise RError("attempt to set an attribute on NULL")     # [object-null]
    if isinstance(x, (Sym, RClosure, RBuiltin, REnv)):
        if not isinstance(nm, (RVector, RList)):
            raise NotSupported("setNames() of this kind of value with these names")
        raise RError("names() applied to a non-vector")     # [object-without-names]
    if isinstance(x, Lang):
        raise NotSupported("setNames() of a call")
    # (names<-'s errors come without a call: rill-tests/vec/test_10.R setnames-4)
    return names_assign(sess, None, [("x", x), ("value", _as_names(nm))])


ENTRIES = {"setNames": set_names}
