"""The LU factors of the engine, for linear.py."""
import array


def factor_lu(a):
    """PA = LU of a square matrix, a list of columns: (columns that hold U and, below the diagonal, L; perm), where row
    perm[i] of a is row i of PA."""
    import _nplinalg
    import _numpy
    n = len(a)
    flat = array.array("d", [e for row in zip(*a) for e in row])
    lu, perm, *_ = _nplinalg.lu_factors(_numpy.frombuffer(flat.tobytes(), "float64").reshape(n, n))
    return [list(c) for c in zip(*lu.tolist())], [int(p) for p in perm.tolist()]
