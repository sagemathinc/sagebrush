"""Modular form adapters over Sagebrush's modular forms library."""

import _magma as _m


def basis(S):
    # An orbit space from Newforms is not determined just by (N,k).
    if S.cusp and S.dim is None and S.N > 0 and S.k >= 2:
        d = S._magma_dimension()
        if d == 0:
            return _m.MSeq([], S)
        if d == 1 and _m.DimensionNewCuspFormsGamma0(S.N, S.k) == 1:
            # The sole normalized newform has integral coefficients.
            # Its first coefficient 1 proves saturation of this Z-basis.
            form = _m.Newforms(S)[0][0]
            form._parent = S
            return _m.MSeq([form], S)
    raise _m._Refusal("Basis of this space is not supported yet, only of new cusp spaces of dimension 0 or 1. "
                        "For a rational q-expansion basis use the space's "
                        "q_expansion_basis in Sage mode.", "'Basis'")


def expansion(f, prec):
    import _magma_series
    if not _m._int(prec) or prec < 2:
        raise _m._Refusal("qExpansion(f, n) is not supported yet unless n is an integer, at least 2", "'qExpansion'")
    _magma_series._admit(prec)
    S = f._magma_parent()
    if not hasattr(S, "_q_ring"):
        S._q_ring = _m.PowerSeriesRing(_m._ZZ if S.base == "Integer Ring" else _m._QQ)
        S._q_ring._magma_names(["q"])
    R = S._q_ring
    coefficients = f._known(prec - 1)
    if len(coefficients) < prec - 1:
        raise _m._Refusal("qExpansion is not supported yet to this precision for this form. Request a smaller precision.", "'qExpansion'")
    return _magma_series.Series(R, R.ring([0] + [int(x) for x in coefficients[:prec - 1]], prec))
