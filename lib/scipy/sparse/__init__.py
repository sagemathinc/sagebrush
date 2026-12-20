"""Sparse arrays and matrices, with graph algorithms in csgraph and linear algebra in linalg."""
from ._arrays import (SparseWarning, SparseEfficiencyWarning, sparray, spmatrix, coo_array, csr_array, csc_array, dia_array,
                      lil_array, dok_array, coo_matrix, csr_matrix, csc_matrix,
                      dia_matrix, lil_matrix, dok_matrix, issparse, isspmatrix,
                      isspmatrix_csr, isspmatrix_csc, isspmatrix_coo, isspmatrix_dia,
                      isspmatrix_lil, isspmatrix_dok, isspmatrix_bsr)
from ._construct import (eye, eye_array, identity, diags, diags_array, random, random_array,
                         kron, hstack, vstack, block_array, find, tril, triu, load_npz, save_npz)
from . import csgraph
from . import linalg

try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
