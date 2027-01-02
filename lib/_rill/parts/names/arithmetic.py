"""arithmetic: its names (parts/arithmetic/joined.py has their signatures).  The operators are base.py's operator_."""
from .. import add


def load():
    from ..arithmetic import joined
    return joined


add("arithmetic", load, "abs all any isFALSE isTRUE sign xor")
