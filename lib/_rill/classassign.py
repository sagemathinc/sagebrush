"""x[i] <- value for a classed x (assign.py's subassign): the value as a Date's, a factor's or a time difference's own
`[<-` method takes it (R 4.5.3), and the call R's factor method warns under.  A first-use module: loaded the first
time a classed vector is replaced in, not at Rill's start."""

from .assign import _names
from .eval import NotSupported, RError
from .values import Lang, RVector, Sym, has_class


def _method_call(call, value, double):
    """The call R 4.5.3's `[<-.factor` (`[[<-.factor`) warns under for `x[i] <- value`: `[<-.factor`(`*tmp*`, i,
    value = <value>), i as written and the value as R deparses it; None where that isn't fitted (a target inside
    another, a value deparsed otherwise).  The warning shows its first line, however long (fmt.deparse_call_line):
    the arguments as written break as a call's, a value of several elements as a vector's (fmt.VectorCall)."""
    from .values import Lang, Sym, sym
    name = "[[<-.factor" if double else "[<-.factor"
    if isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name in ("[<-", "[[<-"):
        # (called by name: R's warning shows that call's own arguments, `[<-.factor`(f, 2, value = "z"))
        return Lang(sym(name), list(call.args))
    target = call.args[0][1] if isinstance(call, Lang) and call.args else None
    if not (isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name in ("<-", "=", "<<-")
            and isinstance(target, Lang) and isinstance(target.fn, Sym) and target.fn.name in ("[", "[[")
            and target.args and isinstance(target.args[0][1], Sym)):
        return None
    nm = _names(value)
    vals = value.data
    if value.type == "integer" and len(vals) > 1 and nm is None and None not in vals and \
            (all(b == a + 1 for a, b in zip(vals, vals[1:])) or all(b == a - 1 for a, b in zip(vals, vals[1:]))):
        # (consecutive integers, up or down: R deparses 7:8 and 2:1)
        shown = Lang(sym(":"), [(None, RVector("double", [float(vals[0])])), (None, RVector("double", [float(vals[-1])]))])
    elif len(vals) == 1 and nm is None:
        shown = RVector(value.type, vals)
    elif value.type in ("character", "logical", "integer", "double", "complex"):
        # (several elements break as a vector's, also after the last one; a named one, c(y = "z"), as a call's; integers
        # not consecutive as c(1L, 3L), R 4.5.3)
        from .fmt import VectorCall
        # (an NA among other values is plain NA, its type theirs: c("z", NA), c(5L, NA); all NA keep theirs,
        # c(NA_integer_, NA_integer_), R 4.5.3)
        some = any(e is not None for e in vals)
        shown = (VectorCall if len(vals) > 1 else Lang)(
            sym("c"), [(None if nm is None else nm.data[k], RVector("logical" if some and e is None else value.type, [e]))
                       for k, e in enumerate(vals)])
    else:
        return None
    # (f[] <- v: an empty subscript, `[<-.factor`(`*tmp*`, , value = v), R 4.5.3)
    from .values import MISSING
    return Lang(sym(name), [(None, sym("*tmp*")), *(target.args[1:] or [(None, MISSING)]), ("value", shown)])


def class_value(sess, x, value, call, double=False):
    """value as x's class's `[<-` method takes it (R 4.5.3), a plain vector: a factor's level codes, a Date's days, a
    time difference's number in x's units; any other value as it is.  What a method would convert in a way not
    fitted here is refused."""
    if isinstance(call, Lang) and isinstance(call.fn, Sym) and call.fn.name in ("[<-", "[[<-") and \
            (not call.args or call.args[-1][0] != "value") and \
            any(has_class(x, c) for c in (("factor",) if call.fn.name == "[[<-" else ("factor", "Date", "difftime"))):
        # (called by name with the value unnamed, where R has a method, `[<-` of a factor, Date or difftime and `[[<-`
        # of a factor: its value is missing, "argument "value" is missing, with no default", under the method's
        # call, not fitted; `[[<-` of a Date or difftime is R's default, which takes the value by position)
        raise NotSupported("[<- of a classed value called by name without value =")
    if double and (has_class(x, "Date") or has_class(x, "difftime")):
        # ([[<- has no Date or difftime method: the value is taken as its numbers, unconverted, as R 4.5.3's default
        # does: d[[1]] <- factor("1970-01-04") stores its code, a difftime in hours its number of hours)
        if value.type in ("logical", "integer", "double"):
            return RVector(value.type, value.data)
        raise NotSupported("[[<- of a Date or time difference with this kind of value")
    if has_class(x, "factor"):
        levels = x.attrs["levels"].data if "levels" in x.attrs else []
        quiet = ()
        if has_class(value, "factor"):
            from .factors import labels_of
            labels = labels_of(value)
        elif has_class(value, "Date"):
            # (matched by its text; R's warning shows its days: f[1] <- as.Date(2), "value = 2")
            from .dates import as_character
            labels = as_character(value).data
            value = RVector(value.type, value.data)
        elif has_class(value, "difftime"):
            # (matched by its number, as R's warning shows it: value = 4)
            from .base import coerce
            value = RVector(value.type, value.data)
            labels = coerce(value, "character")
        elif value.attrs and "class" in value.attrs:
            raise NotSupported("[<- of a factor with this kind of value")
        elif value.type in ("character", "logical", "integer", "double", "complex"):
            # (matched as text, as R's match() does: f[2] <- 1 is level "1")
            from .base import coerce
            labels = value.data if value.type == "character" else coerce(RVector(value.type, value.data), "character")
            if value.type == "double":
                # (a NaN matches a level "NaN" by its text, and is NA, with no warning, where there is none: R 4.5.3,
                # f <- factor(c("NaN", "a")); f[2] <- NaN is level "NaN")
                quiet = {k for k, e in enumerate(value.data) if e is not None and e != e}
            if value.type == "complex":
                # (a complex NaN likewise by its text, "NaN+0i" or "1+NaNi", with no warning where no level is it,
                # R 4.5.3: never the level "NaN")
                from .values import cplx_parts
                quiet = {k for k, e in enumerate(value.data) if any(p is not None and p != p for p in cplx_parts(e))}
        else:
            raise NotSupported("[<- of a factor with this kind of value")
        where = {s: k + 1 for k, s in reversed(list(enumerate(levels)))}
        if any(s is not None and s not in where and k not in quiet for k, s in enumerate(labels)):
            # (a value not among the levels: NA, with R's warning under its method's call)
            mcall = _method_call(call, value, double)
            if mcall is None:
                raise NotSupported("[<- of a factor with a value not among its levels, in this form")
            sess.warn("invalid factor level, NA generated", mcall)
        return RVector("integer", [where.get(s) if s is not None else None for s in labels])
    if has_class(x, "Date"):
        if has_class(value, "Date"):
            return RVector(value.type, value.data)
        if has_class(value, "factor"):
            # (as.Date() of a factor reads its labels)
            from .factors import labels_of
            value = RVector("character", labels_of(value))
        # (R's errors here are raised in its method's own code: their message alone)
        from .dates import _bare
        wrong = "do not know how to convert 'value' to class \u201cDate\u201d"
        if value.attrs and "class" in value.attrs:
            raise _bare(wrong) if has_class(value, "difftime") else NotSupported("[<- of a Date with this kind of value")
        if value.type == "character":
            from .dates import as_date
            try:
                d = as_date(sess, call, [("x", RVector("character", value.data))])
            except RError as err:
                raise _bare(err.message) from None
            return RVector(d.type, d.data)
        if value.type in ("integer", "double"):
            return RVector(value.type, value.data)
        if value.type == "logical" and all(e is None for e in value.data):
            return RVector("double", value.data)
        raise _bare(wrong)
    if has_class(x, "difftime"):
        if has_class(value, "difftime"):
            # (one in other units is converted to x's: 2 weeks into days is 14)
            to, frm = x.attrs.get("units"), value.attrs.get("units")
            secs = {"secs": 1, "mins": 60, "hours": 3600, "days": 86400, "weeks": 604800}
            if to is None or frm is None or len(to.data) != 1 or len(frm.data) != 1 or \
                    to.data[0] not in secs or frm.data[0] not in secs:
                raise NotSupported("[<- of a time difference with one in these units")
            if to.data[0] == frm.data[0]:
                return RVector(value.type, value.data)
            # (R 4.5.3's order, bit for bit: the number times the ratio of the units' seconds, so 1e308 hours is
            # 4.166667e+306 days, not an overflow of 1e308 * 3600)
            ratio = secs[frm.data[0]] / secs[to.data[0]]
            return RVector("double", [None if e is None else e * ratio for e in value.data])
        # (any other value is taken as its numbers: a Date's days, a factor's codes, as R 4.5.3 does)
        if value.type in ("logical", "integer", "double"):
            return RVector(value.type, value.data)
        raise NotSupported("[<- of a time difference with this kind of value")
    if x.attrs and "class" in x.attrs and set(x.attrs["class"].data) & {"POSIXct", "POSIXlt", "data.frame",
                                                                        "numeric_version"}:
        raise NotSupported("[<- of this class")
    return value
