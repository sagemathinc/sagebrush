"""rounding: its names (parts/rounding/joined.py has their signatures).  %% and %/% are base.py's operator_."""
from .. import add


def load():
    from ..rounding import joined
    return joined


add("rounding", load, "round signif")
