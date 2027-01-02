"""matrices: its names (parts/matrices/joined.py has their signatures)."""
from .. import add

def load():
    from ..matrices import joined
    return joined

add("matrices", load, "matrix t is.matrix %*% crossprod tcrossprod kronecker %x% rowSums colSums rowMeans colMeans "
                      "lower.tri upper.tri row col slice.index")
