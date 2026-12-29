"""library(units), for packages.py: its functions and the S3 methods it adds to R's own (joined.py has their
signatures, runits.py the code).  Imported at library(units), never at a start."""
from ...values import ALIKE, KEPT
from .. import PARTS, Joined
from . import joined

PARTS["units"] = lambda: joined


def _column(sess, v, digits):
    from .runits import column
    return column(sess, v, digits)


# (a data frame keeps a column of units)
KEPT["units"] = _column


def _alike(sess, v, first):
    from .runits import alike
    return alike(sess, v, first)


# (dplyr's groups: the pieces of a column, each in units of its own)
ALIKE["units"] = _alike

ENTRIES = {name: Joined(name, "units", False) for name in joined.FUNCTIONS}
METHODS = {name: Joined(name, "units", True) for name in joined.METHODS}


def _objects():
    from .runits import symbolic
    return {"unitless": symbolic(((), ()))}


OBJECTS = _objects()


def HELP(name):
    from .help import topic
    return topic(name)
