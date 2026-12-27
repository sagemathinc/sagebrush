"""What rill_means.py gets from the rest of Rill: signif() and the results of summary()."""

import itertools
import math

from ...adapt import NotSupported, RVector, chr_, dbl
from ...values import Lang, sym


def signif(sess, values, digits, call):
    """signif(values, digits), by Rill's one function of that name; where it refuses (many digits, very large and very
    small numbers), number for number by the rule of its help page."""
    try:
        return sess.builtins["signif"](sess, Lang(sym("signif"), call.args), [("x", dbl(values)), ("digits", digits)]).data
    except NotSupported:
        from ...stats import signif_digits
        return [None if v is None or d is None else math.nan if v != v or d != d
                else signif_digits(v, math.floor(min(max(d, 1), 22) + 0.5))
                for v, d in zip(values, itertools.cycle(digits.data))]


def _of_summary(type_, data, names):
    return RVector(type_, data, {"names": chr_(names), "class": chr_(["summaryDefault", "table"])})


def summary_value(names, values, missing):
    """summary() of numbers: the six, and the number of missing values if there are any."""
    if missing:
        names, values = names + ["NA's"], values + [float(missing)]
    return _of_summary("double", values, names)


def summary_counts(names, counts):
    """summary() of logical values."""
    return _of_summary("character", ["logical"] + [str(n) for n in counts], ["Mode"] + names)
