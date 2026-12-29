"""everyday: comparing whole values, sets, groups, and going on after an error."""
from .. import add


def load():
    from ..everyday import joined
    return joined


add("everyday", load, functions="identical union intersect setdiff setequal is.element as.factor split unsplit try",
    looks=False)
