"""means: its names (parts/means/joined.py has their signatures)."""
from .. import add

def load():
    from ..means import joined
    return joined

add("means", load, "mean weighted.mean fivenum")
