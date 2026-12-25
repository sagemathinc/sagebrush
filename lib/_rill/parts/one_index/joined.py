"""one-index: how `[` is called.  It isn't one of the part's names: access.index() keeps `[` and calls the part for what
it doesn't read itself (access._by_part)."""
from ...adapt import Function

# (no signature: the names of subscripts stay as they are written, and an empty one is EMPTY)
JOINED = {"[": Function(None, empty=True)}


def load(name):
    from . import one_index
    return {"[": one_index.subset}[name]
