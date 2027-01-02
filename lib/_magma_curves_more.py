"""Rational curve invariants and integer partitions in Magma mode."""

import _magma as m


def _decline(name, form):
    raise m._Refusal("%s %s is not supported yet" % (name, form), "'%s'" % name)


def _curve(name, E):
    if not isinstance(E, m._ECurveQ):
        _decline(name, "outside elliptic curves over the rationals")


def _first(name, value):
    other = m._ValueNotModelled("The second value of %s is not supported yet" % name, "'%s'" % name)
    other.at_assign = True
    return m._multi([value, other], show=1)


def RootNumber(E):
    """Global sign from the two-point test of the functional equation."""
    import _sage_ec as ec
    _curve("RootNumber", E)
    try:
        result = ec.lseries_values(E, 1, check="always")
    except (ArithmeticError, NotImplementedError):
        _decline("RootNumber", "when the functional equation check fails")
    # The shared evaluator can fall back to a floating sign if both
    # enclosures overlap. Never report that sign as an exact answer.
    if E._ldata().N in ec._guessed_signs:
        _decline("RootNumber", "when the enclosures leave the sign undecided")
    return int(result["eps"])


def AnalyticRank(E):
    """Use the proof path only. Higher ranks rely on the BSD rank equality."""
    _curve("AnalyticRank", E)
    try:
        rank = E.analytic_rank(proof=True)
    except (ArithmeticError, NotImplementedError):
        _decline("AnalyticRank", "without a certificate for the rank")
    return _first("AnalyticRank", int(rank))


def HasComplexMultiplication(E):
    """Test the rational j-invariant against the thirteen rational CM values."""
    _curve("HasComplexMultiplication", E)
    return _first("HasComplexMultiplication", E.has_cm())


def _partition(name, parts):
    if isinstance(parts, m.MRange):
        if not parts.size() or min(parts.a, parts.b) <= 0:
            _decline(name, "for empty or nonpositive sequences")
        return parts.size() == 1 or parts.c < 0
    if not isinstance(parts, m.MSeq) or not parts or not all(m._int(x) and x > 0 for x in parts):
        _decline(name, "outside nonempty sequences of positive integers")
    return all(parts[i - 1] >= parts[i] for i in range(1, len(parts)))


def IsPartition(parts):
    """Check for weakly decreasing positive parts, as returned by Partitions."""
    return _partition("IsPartition", parts)


def NumberOfStandardTableaux(parts):
    """Standard Young tableaux of the given shape, by the hook-length formula."""
    if not _partition("NumberOfStandardTableaux", parts):
        _decline("NumberOfStandardTableaux", "for a sequence out of partition order")
    from _sage_families import StandardTableaux
    return int(StandardTableaux(m._collect(iter(parts))).cardinality())


AREAS = ["elliptic curves", "partitions"]
PARAMS = {}
TAKES = {}
HELP = {
    "RootNumber": (
        "Global sign of the functional equation over the rationals, checked with enclosures independently of the rank.",
        "> RootNumber(EllipticCurve([0,-1,1,-10,-20]));\n1",
        "The split node at 11 contributes -1 and the real place contributes -1."),
    "AnalyticRank": (
        "Order of vanishing at 1 over the rationals. Uses enclosures or certified algebraic rank and the BSD rank equality. Only the rank is available.",
        "> AnalyticRank(EllipticCurve([0,0,1,-1,0]));\n1",
        "The nonsplit node at 37 gives odd sign globally. The enclosed first derivative excludes zero."),
    "HasComplexMultiplication": (
        "Whether a rational elliptic curve has complex multiplication, by the classification of rational CM invariants. Boolean only.",
        "> HasComplexMultiplication(EllipticCurve([-3,0]));\ntrue",
        "The equation admits the order-four automorphism (x,y) to (-x,i*y)."),
    "IsPartition": (
        "Whether a nonempty sequence of positive integers is weakly decreasing.",
        "> IsPartition([4,4,2]);\ntrue",
        "The equal first two parts are followed by a smaller positive part."),
    "NumberOfStandardTableaux": (
        "Number of standard Young tableaux of the given partition shape.",
        "> NumberOfStandardTableaux([4,1]);\n4",
        "The lone lower cell can hold any of 2 through 5. The top row is then forced."),
}
