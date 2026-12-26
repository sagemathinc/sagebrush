"""one-index: how `[` is called.  It isn't one of the part's names: access.index() keeps `[` and calls the part for what
it doesn't read itself (access._by_part)."""
from ...adapt import Function

# (no signature: the names of subscripts stay as they are written; an empty subscript comes as MISSING and keeps its
# place, m[1, ])
JOINED = {"[": Function(None, empty=True)}


def load(name):
    from . import one_index
    return {"[": one_index.subset}[name]
