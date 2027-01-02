"""Linear codes over finite fields, using the shared coding library."""

import _magma as m
from _magma_codes import _Code


def _gap(name, case):
    raise m._Refusal("%s %s is not supported yet" % (name, case), "'%s'" % name)


def _check(name, C):
    if not isinstance(C, _Code):
        _gap(name, "for this argument")


def LinearCode(G):
    if not isinstance(G, m._MFFMat) or not G.ncols() or not G.nrows():
        _gap("LinearCode", "without a nonempty matrix over a finite field")
    from _sage_coding import LinearCode as make
    return _Code(G.F, make(G.M))


def Dual(C):
    _check("Dual", C)
    if C.dual_of is not None:
        return C.dual_of
    return _Code(C.F, C.code.dual_code(), dual_of=C)


def Length(C):
    _check("Length", C)
    return int(C.code.length())


def _distance(name, C):
    _check(name, C)
    k = C._magma_dimension()
    if not k:
        _gap(name, "for a zero code")
    if k == Length(C):
        return 1
    return int(C.code.minimum_distance())


def MinimumDistance(C):
    return _distance("MinimumDistance", C)


def MinimumWeight(C):
    # Differences of distinct words are precisely the nonzero words.
    return _distance("MinimumWeight", C)


def IsSelfDual(C):
    _check("IsSelfDual", C)
    return C.code.is_self_dual()


def IsSelfOrthogonal(C):
    _check("IsSelfOrthogonal", C)
    k = C._magma_dimension()
    if not k:
        return True
    if 2 * k > Length(C):
        return False
    if C._hamming_family() and C.F.q > 3:
        # Rescaling individual coordinates can change the dot product.
        _gap("IsSelfOrthogonal", "for Hamming codes and their duals over fields of size above three")
    G = C.code.generator_matrix()
    return (G * G.transpose()).is_zero()


def IsMDS(C):
    return _distance("IsMDS", C) == Length(C) - C._magma_dimension() + 1


AREAS = ["codes"]
PARAMS = {}
# Let Length refuse the unconfirmed string overload before a catch can take it for a type error.
TAKES = {"Length": {str: {0}}}
HELP = {
    "LinearCode": ("The code spanned by the rows of a finite field matrix. Sagebrush displays its own description.",
                   "> Dimension(LinearCode(Matrix(GF(5),2,3,[1,0,2,3,0,1])));\n1",
                   "The second row is three times the first modulo five."),
    "Dual": ("The orthogonal complement of a linear code. Sagebrush displays its own description.",
             "> Dimension(Dual(HammingCode(GF(2),3)));\n3",
             "The three independent parity checks span the dual."),
    "Length": ("The number of coordinates in each word of a linear code.",
               "> Length(HammingCode(GF(3),2));\n4", "The eight nonzero pairs form four lines."),
    "MinimumDistance": ("The least Hamming distance between distinct words of a nonzero linear code.",
                        "> MinimumDistance(HammingCode(GF(2),3));\n3",
                        "Any two distinct check columns are independent and some three sum to zero."),
    "MinimumWeight": ("The least weight of a nonzero word of a linear code.",
                      "> MinimumWeight(LinearCode(Matrix(GF(3),1,4,[1,2,0,1])));\n3",
                      "Every nonzero multiple has three nonzero entries."),
    "IsSelfDual": ("Whether the code equals its orthogonal complement.",
                   "> IsSelfDual(LinearCode(Matrix(GF(2),1,2,[1,1])));\ntrue",
                   "The vector is orthogonal to itself and spans half the ambient dimension."),
    "IsSelfOrthogonal": ("Whether every pair of codewords has zero dot product.",
                         "> IsSelfOrthogonal(LinearCode(Matrix(GF(3),1,4,[1,1,1,0])));\ntrue",
                         "The single row has dot product three with itself, zero in this field."),
    "IsMDS": ("Whether a nonzero linear code attains the Singleton bound.",
              "> IsMDS(HammingCode(GF(2),3));\nfalse",
              "The minimum distance is three and the bound is four."),
}
