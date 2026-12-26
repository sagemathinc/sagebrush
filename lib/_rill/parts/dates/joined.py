"""dates: the signatures of its functions, and the order in which R evaluates their arguments (BASIS.md, J2)."""
from ...adapt import DOTS, Closure, Function, RVector, chr_, in_order

_X = Function(Closure("x", required=("x",)))
_X_MORE = Function(Closure("x", DOTS, required=("x",)))
_VALUES = Function(Closure(DOTS, "na.rm"))
_PAIR = Function(Closure("e1", "e2"))


def _by_kind(order, name, value, i):
    """as.difftime(): of a time difference nothing else is read, of numbers the units alone."""
    if name == "tim" and isinstance(value, RVector):
        if (value.attrs or {}).get("class") is not None and "difftime" in value.attrs["class"].data:
            order.then(i, "")
        elif value.type != "character":
            order.then(i, "units")


def _sequence(call, plan):
    """seq(): the date the generic asked for first, the length, the step, then the other end."""
    first, last = ("from", " to") if "from" in plan else ("to", "")
    return in_order(first + " length.out along.with by" + last + " ...")(call, plan)


JOINED = {
    # as.Date() reads of its further arguments what the kind of x asks for: they come unevaluated
    "as.Date": Function(Closure("x", DOTS, required=("x",)), order=in_order("x")),
    "strftime": Function(Closure("x", "format", "tz", "usetz", DOTS, required=("x",)), order=in_order("format x tz usetz")),
    "format.Date": Function(Closure("x", DOTS, required=("x",)), order=in_order("... x")),
    "weekdays": Function(Closure("x", "abbreviate", required=("x",)), order=True),
    "months": Function(Closure("x", "abbreviate", required=("x",)), order=True),
    "quarters": Function(Closure("x", DOTS, required=("x",)), order=in_order("x")),
    "julian": Function(Closure("x", "origin", DOTS, required=("x",)), order=in_order("x origin")),
    "difftime": Function(Closure("time1", "time2", "tz", "units", required=("time1", "time2")),
                         order=in_order("time1 tz time2 units")),
    "as.difftime": Function(Closure("tim", "format", "units", "tz", required=("tim",)),
                            order=in_order("tim format tz units", _by_kind)),
    "units": _X, "units<-": Function(Closure("x", "value", required=("x", "value")), order=True),
    "as.character.Date": _X_MORE, "print.Date": _X_MORE, "print.difftime": _X_MORE, "format.difftime": _X_MORE,
    "as.double.difftime": Function(Closure("x", "units", DOTS, required=("x",))),
    "as.numeric.difftime": Function(Closure("x", "units", DOTS, required=("x",))),
    "mean.Date": _X_MORE, "mean.difftime": _X_MORE, "c.Date": Function(Closure(DOTS)), "c.difftime": Function(Closure(DOTS)),
    "seq.Date": Function(Closure("from", "to", "by", "length.out", "along.with", DOTS), order=_sequence),
    "cut.Date": Function(Closure("x", "breaks", "labels", "start.on.monday", "right", DOTS, required=("x", "breaks")),
                         order=in_order("x breaks start.on.monday labels right ...")),
    "trunc.Date": Function(Closure("x", "units", DOTS, required=("x",))),
    "sum.Date": _VALUES, "sum.difftime": _VALUES, "prod.Date": _VALUES, "prod.difftime": _VALUES,
}
for _name in ("round", "signif", "floor", "ceiling", "trunc", "abs", "sign"):
    JOINED.setdefault(_name + ".Date", _X_MORE)
    JOINED[_name + ".difftime"] = _X_MORE
for _class in (".Date", ".difftime"):
    for _name in ("range", "max", "min", "any", "all"):
        JOINED[_name + _class] = _VALUES
    for _name in ("sqrt exp expm1 log log1p log2 log10 cos sin tan acos asin atan cosh sinh tanh gamma lgamma cumsum cumprod cummax "
                  "cummin as.list").split():
        JOINED[_name + _class] = _X_MORE
    for _name in "+ - * / ^ %% %/% & | ! == != < <= > >=".split():
        JOINED[_name + _class] = _PAIR
    JOINED["summary" + _class] = Function(Closure("object", DOTS, required=("object",)))
    JOINED["rev" + _class] = JOINED["is.numeric" + _class] = _X
    JOINED["sort" + _class] = Function(Closure("x", "decreasing", DOTS, required=("x",)), order=in_order("decreasing x ..."))
    JOINED["diff" + _class] = Function(Closure("x", "lag", "differences", DOTS, required=("x",)), order=True)
    for _name in ("[", "[["):
        JOINED[_name + _class] = Function(Closure("x", DOTS), empty=True)
        JOINED[_name + "<-" + _class] = Function(Closure("x", DOTS, "value"), empty=True)

# (`[<-`(d, 2, 5) of a date has no value, that of a time difference and `[[<-`(d, 2, 5) have one: BASIS.md, J3)
JOINED["[<-.Date"] = Function(Closure("x", DOTS, "value", required=("value",)), empty=True)


def load(name):
    from . import rdates
    return rdates.FUNCTIONS[name]


def _text_to_date(strings):
    from . import rdates
    return rdates.date_from_text(chr_(list(strings)), optional=lambda: True).data


def helper(name):
    """text_to_date(strings): their days since 1970-01-01, None where the text is no date; for part-assign."""
    return {"text_to_date": _text_to_date}[name]
