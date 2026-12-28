"""What the rest of Rill asks of dates and time differences.  The functions themselves are the part dates (parts/dates/,
written from public documentation; rill-tests/basis/dates/ has the basis of each step), which a call of the evaluator reaches
by the class of its argument.  Rill's own modules reach it here, by name.

Also here: the attributes of a Date or a time difference around its bare numbers, for rep(), unique(), `[` and others,
and Sys.Date() and Sys.time(), which are refused.
"""

from . import fmt
from .eval import NotSupported, RError
from .parts import METHODS
from .values import Lang, RList, RVector, has_class, sym


def bare(x):
    if not (has_class(x, "Date") or has_class(x, "difftime")):
        return x
    return _without_attrs(x)


def _without_attrs(x):
    names = one_extent_names(x)
    return RVector(x.type, x.data, {"names": names} if names is not None else None)


def one_extent_names(x):
    """x's names, or for an array of one extent without them its dimnames, as R's names() reads them (R 4.5.3:
    names(as.Date(0) + table(c("a", "b"))) is "a" "b")."""
    from .access import names_or_1d
    return names_or_1d(x)


def one_extent_kept(out, x):
    """out, taken from x by `[` or rev(), as an array of one extent again when x was one and out has two elements or
    more, its names as its dimnames (R 4.5.3: d[2:1] of a Date made from a table has dim 2, d[2] is named)."""
    if not (x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 1) or len(out.data) < 2:
        return out
    attrs = {k: v for k, v in (out.attrs or {}).items() if k != "names"}
    attrs["dim"] = RVector("integer", [len(out.data)])
    names = fmt.names_of(out)
    if names is not None:
        # (the dimnames keep the names of x's, such as a table's: d2[2:1] prints under g)
        dimnames = x.attrs.get("dimnames")
        keep = dimnames.attrs if isinstance(dimnames, RList) and dimnames.attrs and "names" in dimnames.attrs else None
        attrs["dimnames"] = RList([names], {"names": keep["names"]} if keep else None)
    return RVector(out.type, out.data, attrs)


def restore(out, x):
    attrs = dict(out.attrs or {})
    attrs.update((k, v) for k, v in x.attrs.items() if k in ("class", "units"))
    return RVector(out.type, out.data, attrs)


def _method(call, name, message, *frames):
    err = RError(message, Lang(sym(name), call.args))
    err.frames = list(frames) or [name]
    return err


def _part(generic, value):
    """The part's method of a generic for a Date or a time difference."""
    return METHODS[generic + (".Date" if has_class(value, "Date") else ".difftime")]


def _by_operator(sess, call, args):
    value = next((v for _, v in args if has_class(v, "Date")), None) or next(v for _, v in args if has_class(v, "difftime"))
    return _part(call.fn.name, value)(sess, call, args)


arithmetic = comparison = with_time_difference = _by_operator


def _by_first(generic, own, sess, call, args, controls):
    """A generic that goes by its first value's class: dates and time differences behind another kind of value are bare numbers (R 4.5.3:
    c(3, as.Date(0)) is 3 0, range(2, as.Date(0)) is 0 2)."""
    if first_is_date(args, controls):
        return METHODS[generic + ".Date"](sess, call, args)
    return own(sess, call, [(name, bare(v)) for name, v in args])


def combine_dates(sess, call, args):
    """c() of values with a Date among them."""
    from .base import combine
    return _by_first("c", combine, sess, call, args, ())


def range_(sess, call, args):
    from . import vecops
    return _by_first("range", vecops.range_, sess, call, args, ("na.rm", "finite"))


def extreme(sess, call, args, which):
    return METHODS[which + ".Date"](sess, call, args)


def first_is_date(args, controls=("na.rm",)):
    """Whether the first value is a Date."""
    return has_class(next((v for name, v in args if name not in controls), None), "Date")


def diff(sess, call, args):
    return _part("diff", next((v for name, v in args if name == "x"), args[0][1]))(sess, call, args)


def format_date(sess, call, args):
    return METHODS["format.Date"](sess, call, args)


def date_texts(x):
    """The texts of format() of a Date, None where it is missing or too large for a calendar."""
    from .parts.dates.rdates import ISO, format_days
    return format_days(x.data, [ISO])


def as_date(sess, call, args):
    from .parts import FUNCTIONS
    return FUNCTIONS["as.Date"](sess, call, args)


def text_of(v):
    """as.character() of a Date, a list of texts."""
    from .base import coerce
    from .parts.dates.rdates import numbers, plain_texts
    return plain_texts(numbers(v), lambda number: coerce(number, "character"))


def as_character(x):
    return RVector("character", text_of(x))


def print_with_origin(sess, v, digits, width, max_print, gap, quote):
    """What julian() gives: its numbers, then the attribute "origin"."""
    from .base import print_value
    kept = {k: a for k, a in v.attrs.items() if k != "origin"}
    print_value(sess, RVector(v.type, v.data, kept or None), digits, width, max_print, gap, quote)
    sess.write_out('attr(,"origin")\n')
    print_value(sess, v.attrs["origin"], digits, width)


def print_listed(sess, v, opts):
    """print() of a date or a time difference in a list."""
    _part("print", v)(sess, Lang(sym("print"), [(None, v)]), [("x", v), ("digits", RVector("double", [float(opts.digits)]))])


def clock(sess, call, args):
    # gate: current date and time refused
    raise NotSupported(call.fn.name + "() (the current clock is nondeterministic)")


ENTRIES = {"Sys.Date": clock, "Sys.time": clock}
