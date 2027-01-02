"""Exact characteristic roots, eigenspaces and scalar Jordan forms."""

from _magma import (CharacteristicPolynomial, Kernel, MSet, Roots, _MFFVecSpace,
                    _MSubspace, _ValueNotModelled, _factorization, _ffm_elim,
                    _ffm_scalar, _multi, _sa)
from _magma_mat_query import _gap, _scalar, _square
from _magma_matrix import made


def Eigenvalues(A):
    base, _ = _square("Eigenvalues", A)
    if base is _sa.QQ:
        _gap("Eigenvalues", "over the rationals")
    # Roots factors the whole polynomial in the given field. In
    # particular, multiplicity here is not the eigenspace dimension.
    roots = Roots(CharacteristicPolynomial(A))
    if len(roots) != 1:
        _gap("Eigenvalues", "without exactly one distinct root in the field")
    return MSet(roots, universe=roots.universe)


def FactoredCharacteristicPolynomial(A):
    base, _ = _square("FactoredCharacteristicPolynomial", A)
    if base is _sa.QQ:
        _gap("FactoredCharacteristicPolynomial", "over the rationals")
    return _factorization(CharacteristicPolynomial(A))[0]


def Eigenspace(A, c):
    base, M = _square("Eigenspace", A)
    if base is _sa.QQ:
        _gap("Eigenspace", "over the rationals")
    value = _ffm_scalar(base, c)
    if value is None:
        _gap("Eigenspace", "for this scalar")
    n = M.nrows()
    rows = [row[:] for row in M._rows]
    for i in range(n):
        rows[i][i] = rows[i][i] - value
    B = made(base, rows, n)
    # Where left and right kernels might differ, do not choose a side.
    if not M.is_symmetric():
        _ffm_elim(B, "Eigenspace")
        if not B.M.det():
            _gap("Eigenspace", "for nonsymmetric matrices at an eigenvalue")
    if base.n == 1:
        return Kernel(B)
    _ffm_elim(B, "Eigenspace")
    K = _MSubspace(_MFFVecSpace(base, n), B.M.left_kernel().basis_matrix()._rows)
    return K.A if K._full() else K


def JordanForm(A):
    base, M = _square("JordanForm", A)
    if not _scalar(M._rows):
        _gap("JordanForm", "for nonscalar matrices")
    J = made(base, [row[:] for row in M._rows], M.ncols())
    transformation = _ValueNotModelled("JordanForm's transformation is not supported yet", "'JordanForm'")
    transformation.at_assign = True
    return _multi([J, transformation], show=1)


HELP = {
    "Eigenvalues": (
        "The set of eigenvalues in the field with their algebraic multiplicities.",
        "> #Eigenvalues(Matrix(GF(9),2,2,[1,2,0,1]));\n1",
        "Both diagonal entries of this triangular matrix equal one."),
    "FactoredCharacteristicPolynomial": (
        "The monic irreducible factors of the characteristic polynomial with multiplicities.",
        "> #FactoredCharacteristicPolynomial(ScalarMatrix(GF(9),3,2));\n1",
        "The polynomial is the cube of one linear factor."),
    "Eigenspace": (
        "The space of eigenvectors for c, including the zero vector.",
        "> Dimension(Eigenspace(ScalarMatrix(GF(7),2,4),3));\n0",
        "Subtracting three times the identity leaves the identity."),
    "JordanForm": (
        "The Jordan matrix of a scalar matrix.",
        "> JordanForm(ScalarMatrix(GF(5),2,3));\n[3 0]\n[0 3]",
        "The matrix consists of two equal one-dimensional blocks."),
}

AREAS = ["matrices"]
PARAMS = {}
TAKES = {}
