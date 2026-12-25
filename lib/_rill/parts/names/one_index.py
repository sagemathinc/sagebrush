"""one-index: no name of its own; access.py calls it for `[` (parts/one_index/joined.py)."""
from .. import add


def load():
    from ..one_index import joined
    return joined


add("one-index", load)
