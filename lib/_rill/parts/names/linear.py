"""linear: its names (parts/linear/joined.py has their signatures)."""
from .. import add

def load():
    from ..linear import joined
    return joined

add("linear", load, "solve chol2inv det determinant diag diag<- eigen")
