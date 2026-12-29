"""units: how the functions of library(units), and its methods for R's generics, are called: their arguments' names are
those of the package's reference manual, a method's its generic's."""
from ...adapt import DOTS, Closure, Function


def _f(*formals, required=(), **more):
    return Function(Closure(*formals, required=required), **more)


FUNCTIONS = {
    "set_units": _f("x", "value", DOTS, "mode", required=("x",), evaluated=False),
    "as_units": _f("x", DOTS, required=("x",)),
    "make_units": _f("bare_expression", "check_is_valid", required=("bare_expression",), evaluated=False),
    "units": _f("x", required=("x",)),
    "units<-": _f("x", "value", required=("x", "value")),
    "drop_units": _f("x", required=("x",)),
    "deparse_unit": _f("x", required=("x",)),
    "as_difftime": _f("x", required=("x",)),
    "convert_to_base": _f("x", "simplify", "keep_fraction", required=("x",)),
    "install_unit": _f("symbol", "def", "name", "override"),
    "remove_unit": _f("symbol", "name"),
    "keep_units": _f("FUN", "x", DOTS, "unit", required=("FUN", "x")),
    "make_unit_label": _f("lab", "u", "sep", "group", "parse", required=("lab", "u")),
    "mixed_units": _f("x", "values", DOTS, required=("x",)),
    "load_units_xml": _f("path"),
    "ud_are_convertible": _f("from", "to", DOTS, required=("from", "to")),
    "ud_convert": _f("x", "from", "to", required=("x", "from", "to")),
    "units_options": _f(DOTS, "sep", "group", "negative_power", "parse", "set_units_mode", "strict_tokenizer",
                        "auto_convert_names_to_symbols", "simplify", "allow_mixed", "unitless_symbol", "define_bel"),
    "valid_udunits": _f("quiet"),
    "valid_udunits_prefixes": _f("quiet"),
}

_X = _f("x", DOTS)
_DOTS = _f(DOTS)

# each kind of method, the generics it is for (runits.py has a function of the same name)
KINDS = {
    "ops": (_f("e1", "e2"), "+ - * / ^ %% %/% == != < <= > >= & | !"),
    # (a value of the same units: the numbers' own function, and the units put back)
    "same": (_X, "abs floor ceiling trunc round signif cumsum cummax cummin mean median quantile diff rev rep rep_len sort unique "
                 "head tail t"),
    # (several values, in the units of the first)
    "together": (_DOTS, "sum max min range c"),
    "bound": (_DOTS, "cbind rbind"),
    # (values looked for among others, in the units of the first)
    "among": (_f("x", "table", DOTS), "match %in%"),
    "angles": (_X, "sin cos tan"),
    "ratios": (_X, "asin acos atan sinh cosh tanh asinh acosh atanh exp expm1"),
    "logarithm": (_X, "log log2 log10 log1p"),
    "undefined": (_X, "prod cumprod any all gamma lgamma digamma trigamma cospi sinpi tanpi"),
    # (R's own functions that take the numbers alone)
    "numbers": (_X, "as.numeric as.double as.integer as.character as.vector as.logical is.na is.nan is.finite is.infinite "
                    "duplicated which.max which.min order rank var sd is.numeric"),
}
METHODS = {generic + ".units": how for how, generics in KINDS.values() for generic in generics.split()}
KIND = {generic + ".units": kind for kind, (_, generics) in KINDS.items() for generic in generics.split()}
METHODS.update({
    "sqrt.units": _X, "sign.units": _X, "%*%.units": _f("x", "y"),
    "weighted.mean.units": _f("x", "w", DOTS, "na.rm"),
    "seq.units": _f("from", "to", "by", "length.out", "along.with", DOTS),
    "format.units": _X, "print.units": _X, "str.units": _f("object", DOTS), "summary.units": _f("object", DOTS),
    "print.symbolic_units": _X, "format.symbolic_units": _X, "as.character.symbolic_units": _X,
    "==.symbolic_units": _f("e1", "e2"), "!=.symbolic_units": _f("e1", "e2"),
    "as.list.units": _X, "as.Date.units": _X, "all.equal.units": _f("target", "current", DOTS),
    "plot.units": _f("x", "y", "xlab", "ylab", DOTS),
    "[.units": Function(None, empty=True), "[[.units": Function(None),
    "[<-.units": _f("x", DOTS, "value", required=("x", "value"), empty=True),
    "[[<-.units": _f("x", DOTS, "value", required=("x", "value")),
})

JOINED = dict(FUNCTIONS, **METHODS)


def load(name):
    from . import runits
    return runits.of_kind(KIND[name], name[:-len(".units")]) if name in KIND else runits.TABLE[name]
