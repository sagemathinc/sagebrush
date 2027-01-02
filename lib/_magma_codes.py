"""Linear codes in Magma mode. The code and its words belong to Sagebrush's shared coding library."""

import _magma as _m


class _Code:
    _lazy_magma_type = _lazy_ext_type = "Code"

    def __init__(self, F, code, *, order=None, dual_of=None):
        self.F, self.code = F, code
        self.r, self.dual_of = order, dual_of

    def _magma_dimension(self):
        return int(self.code.dimension())

    def __repr__(self):
        kind = "Hamming" if self.r is not None else "Linear"
        return "%s code of length %d and dimension %d over GF(%d)" % (
            kind, self.code.length(), self._magma_dimension(), self.F.q)

    def _hamming_family(self):
        return self.r is not None or self.dual_of is not None and self.dual_of.r is not None

    def __eq__(self, other):
        if not isinstance(other, _Code) or self.F != other.F or self.code.length() != other.code.length():
            return False
        if self._magma_dimension() != other._magma_dimension():
            return False
        if self._hamming_family() != other._hamming_family():
            # The Hamming construction's coordinate order is unspecified.
            raise _m._Refusal("Comparison of Hamming and explicit codes is not supported yet", "'eq'")
        if self.r is not None and other.r is not None:
            return self.r == other.r
        return self.code == other.code

    def __hash__(self):
        return hash((self.F, self.code.length(), self._magma_dimension()))


def hamming_code(F, r):
    if r < 1:
        raise _m._Refusal("HammingCode(F, r) is not supported yet for r below 1", "'HammingCode'")
    _m._poly_admit((r * F.q.bit_length() + 7) // 8, "Hamming code length")
    from _sage_coding import HammingCode
    return _Code(F, HammingCode(F.K, r), order=r)


def weight_distribution(C):
    n = int(C.code.length())
    _m._poly_admit((n + 1) * _m._COLLECT_COST, "Hamming weight pairs")
    counts = C.code.weight_distribution()
    return _m.MSeq(_m.MTuple((w, int(count))) for w, count in enumerate(counts) if count)
