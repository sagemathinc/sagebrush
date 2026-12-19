"""Linear operators, selected eigenpairs and linear systems for ordinary sizes.

The iterative linear solvers apply an operator directly. Eigenproblems,
direct solves, norms and matrix functions use dense NumPy work arrays.
"""

from ._operator import LinearOperator, aslinearoperator
from ._eigen import ArpackError, ArpackNoConvergence, eigs, eigsh, svds
from ._solve import bicgstab, cg, expm_multiply, gmres, inv, minres, norm, spsolve

__all__ = ["LinearOperator", "aslinearoperator", "ArpackError", "ArpackNoConvergence", "eigs", "eigsh",
           "svds", "bicgstab", "cg", "expm_multiply", "gmres", "inv", "minres", "norm", "spsolve"]
