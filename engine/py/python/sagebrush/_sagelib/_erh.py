"""Project policy for the extended Riemann hypothesis.

Lean verification report: https://math.mit.edu/~drew/erh/
Whether the formal statements say what the papers claim is
"a separate question, not settled by these checks".
"""

ERH_THEOREM = "ExtendedRiemannHypothesis"
PROVEN_HYPOTHESES = frozenset({"GRH"})


def unproven(assumes):
    """Return the outstanding assumptions in their original order."""
    return [a for a in assumes if a not in PROVEN_HYPOTHESES]
