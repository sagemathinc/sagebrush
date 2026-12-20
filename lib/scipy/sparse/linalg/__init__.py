"""Linear operators, selected eigenpairs and linear systems for ordinary sizes.

Iterative solves and unshifted eigenproblems apply an operator directly.
Shift-invert, direct solves, norms and matrix functions use dense work arrays.
"""

from ._operator import LinearOperator, aslinearoperator
from ._eigen import ArpackError, ArpackNoConvergence, eigs, eigsh, svds
from ._solve import bicgstab, cg, expm_multiply, gmres, inv, minres, norm, spsolve

__all__ = ["LinearOperator", "aslinearoperator", "ArpackError", "ArpackNoConvergence", "eigs", "eigsh",
           "svds", "bicgstab", "cg", "expm_multiply", "gmres", "inv", "minres", "norm", "spsolve"]
