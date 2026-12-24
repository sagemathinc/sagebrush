"""Sparse arrays and matrices, with graph algorithms in csgraph and linear algebra in linalg."""
from ._arrays import (SparseWarning, SparseEfficiencyWarning, sparray, spmatrix, coo_array, csr_array, csc_array, dia_array,
                      lil_array, dok_array, coo_matrix, csr_matrix, csc_matrix,
                      dia_matrix, lil_matrix, dok_matrix, issparse, isspmatrix,
                      isspmatrix_csr, isspmatrix_csc, isspmatrix_coo, isspmatrix_dia,
                      isspmatrix_lil, isspmatrix_dok, isspmatrix_bsr)
from ._construct import (eye, eye_array, identity, diags, diags_array, random, random_array,
                         kron, hstack, vstack, block_array, find, tril, triu, load_npz, save_npz)
from . import linalg

try:
    from _not_yet import missing as _missing
except ImportError:
    def _missing(msg, name, mod):
        return AttributeError(msg)

# (csgraph loads at its first use: most programs with sparse arrays have no graphs)
__all__ = [_n for _n in globals() if not _n.startswith("_")] + ["csgraph"]


def __getattr__(name):
    if name == "csgraph":
        __import__("scipy.sparse.csgraph")
        return globals()[name]
    raise _missing("Module 'scipy.sparse' has no attribute %r" % name, name, __name__)


def __dir__():
    return sorted(set(globals()) | {"csgraph"})


try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
