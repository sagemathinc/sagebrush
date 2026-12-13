"""Shared proof policy for the engine's GRH assumptions."""

ERH_THEOREM = """
Andrew Sutherland reports Lean verification of the solutions to OpenAI's
formal statements (https://math.mit.edu/~drew/erh/, 2026-12-12, openai/math
0a7d702ba75d, Lean v4.34.1, Mathlib d13f23b7). The axioms were propext,
Classical.choice and Quot.sound. In the open strip 0 < Re(s) < 1, every
zero of the Riemann zeta function, the L-function of any primitive
Dirichlet character or the Dedekind zeta function of any number field
lies on the line Re(s) = 1/2 (RH, GRH, ERH). After omitting any finite
set of Euler factors, finite-order Hecke L-functions are holomorphic in
the open critical strip with all zeros there on the critical line, and
all zeros and poles of Artin L-functions there lie on that line.
Whether the formal statements say what the papers claim
"is a separate question, not settled by these checks".

Sagebrush treats these hypotheses as proven. The explicit bounds come
from the following separate results (natural logarithms).

* Bach, Math. Comp. 55 (1990), gives class group generators of norm at
  most 12 log^2 |d_K| and the Miller witness bound 2 log^2 n.
* Belabas, Diaz y Diaz and Friedman, Math. Comp. 77 (2008), give the
  field-specific generator criterion used in nf/grh.rs.
* Grenié and Molteni, arXiv:2212.09461, Theorem 2, give the uniform
  bound 4 log^2 |d_K|, with c = 31/8 in place of 4 for imaginary quadratics.
* Belabas and Friedman, Math. Comp. 84 (2015), Theorem 1, bound
  |log kappa_K - f_K(X)| by E(X) for X >= 69. The resulting lower
  bound on hR in nf/certify.rs proves equality when the candidate
  multiple h*R* is strictly below twice that lower bound.
"""

PROVEN_HYPOTHESES = frozenset({"GRH"})


def unproven(assumes):
    """Return the outstanding assumptions in engine order."""
    return [a for a in assumes if a not in PROVEN_HYPOTHESES]


def miller_bound(n):
    """Return the inclusive last base for Miller's test on positive n.

    Under GRH (see ERH_THEOREM), every composite n has a Miller-Rabin
    witness at most 2 ln(n)^2. Testing every base from 2 through the exact
    floor of 2 ln(n)^2, capped at n - 1, therefore suffices to prove primality.
    E. Bach, Explicit bounds for primality testing and related problems,
    Math. Comp. 55 (1990). The one implementation is the engine's
    (engine/classgroup/src/nf/miller.rs), which the primality proofs share.
    """
    from _sagebrush_lib._engine import call
    n = int(n)
    if n < 1:
        raise ValueError("miller_bound requires a positive integer")
    return int(call("miller_bound", n=hex(n)[2:]))
