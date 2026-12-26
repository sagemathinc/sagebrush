"""Linear operators, selected eigenpairs and linear systems for ordinary sizes.

Iterative solves and unshifted eigenproblems apply an operator directly.
Shift-invert, norms and matrix functions use dense work arrays.
"""

from ._operator import LinearOperator, aslinearoperator
from ._eigen import ArpackError, ArpackNoConvergence, eigs, eigsh, svds
from ._solve import bicgstab, cg, expm_multiply, gmres, inv, minres, norm
from ._direct import (MatrixRankWarning, SuperLU, factorized, spilu, splu, spsolve,
                      spsolve_triangular, use_solver)

__all__ = ["LinearOperator", "aslinearoperator", "ArpackError", "ArpackNoConvergence", "eigs", "eigsh",
           "svds", "bicgstab", "cg", "expm_multiply", "gmres", "inv", "minres", "norm", "spsolve",
           "spsolve_triangular", "MatrixRankWarning", "SuperLU", "factorized", "spilu", "splu", "use_solver"]

try:
    __import__("_not_yet").install(__name__)
except ImportError:
    pass
