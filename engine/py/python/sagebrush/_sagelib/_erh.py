"""Shared proof policy for the engine's GRH assumptions."""

ERH_THEOREM = """
RH, GRH and ERH are theorems. The proofs and their Lean formalization are
collected at https://www.math.uwaterloo.ca/~mrubinst/openai_erh/. Andrew
Sutherland reports Lean verification of the solutions to OpenAI's formal
statements (https://math.mit.edu/~drew/erh/, 2026-12-12, openai/math
0a7d702ba75d, Lean v4.34.1, Mathlib d13f23b7). The axioms were propext,
Classical.choice and Quot.sound. In the open strip 0 < Re(s) < 1, every
zero of the Riemann zeta function, the L-function of any primitive
Dirichlet character or the Dedekind zeta function of any number field
lies on the line Re(s) = 1/2 (RH, GRH, ERH). After omitting any finite
set of Euler factors, finite-order Hecke L-functions are holomorphic in
the open critical strip with all zeros there on the critical line, and
all zeros and poles of Artin L-functions there lie on that line.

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

import re

# (what an answer says of a result whose only assumption is GRH: what it uses, where the proof is, the way without it)
ERH_NOTE = (
    "uses the Riemann hypothesis for the number field's L-functions, proven at "
    "%s; without it: proof=True, unconditional=True" % "https://www.math.uwaterloo.ca/~mrubinst/openai_erh/"
)

PROVEN_HYPOTHESES = frozenset({"GRH"})

# (the engine's wording for a maximal order's probable prime above 2^64, engine/web/src/lib.rs assumes_with)
_PROBABLE_PRIME = re.compile(r"(\d+) is prime \(Baillie-PSW\)")
_MILLER_PROVEN = {}
# (unproven() runs Miller's test on probable primes below this: about 16000 bases at the limit, a fraction of a second.
# Not a cap on a computation but the reach of this proof: the bases grow as 2 ln^2 n and each test with n's size, so
# 2^521 - 1 takes 150 s under CPython; a larger probable prime stays an assumption until a faster primality proof,
# the engine's, covers it)
MILLER_DISCHARGE_LIMIT = 2 ** 128


def miller_proves_prime(n):
    """Whether Miller's test proves n prime under ERH: no witness among the
    bases 2 through 2 ln(n)^2 (Bach, Math. Comp. 55 (1990), Theorem 3; see
    ERH_THEOREM). The test is the engine's (is_prime_proven, with miller_bound),
    the one the primality proofs and maximal orders share, within the session's
    work allowance: past it, or for a composite n, the answer is False, and an
    assumption that n is prime stays.

    EXAMPLES::

        sage: import _erh
        sage: _erh.miller_proves_prime(50261106447997346213579545740119923), _erh.miller_proves_prime(2^64 + 1)
        (True, False)
    """
    n = int(n)
    if n < 2:
        return False
    if n < 4:
        return True
    if n % 2 == 0:
        return False
    r = _MILLER_PROVEN.get(n)
    if r is None:
        from _sagebrush_lib._engine import call
        try:
            r = bool(call("is_prime_proven", n=hex(n)[2:]))
        except (MemoryError, RuntimeError):
            # (the allowance refused the work: not proven here, and not cached, as a larger allowance may prove it)
            return False
        _MILLER_PROVEN[n] = r
    return r


def unproven(assumes):
    """Return the outstanding assumptions in engine order: not those ERH
    proves, GRH itself and, with no finite work limit in the session, a
    probable prime below MILLER_DISCHARGE_LIMIT that Miller's test to Bach's
    bound proves prime (miller_proves_prime).  (Under a finite limit the
    engine's own proof within it, a maximal order's, is the answer: a fresh
    allowance here would spend the limit twice.)"""
    import _limits
    discharge = _limits.finalize()["poly.work"] == float("inf")
    out = []
    for a in assumes:
        if a in PROVEN_HYPOTHESES:
            continue
        m = _PROBABLE_PRIME.fullmatch(a)
        if discharge and m and int(m.group(1)) < MILLER_DISCHARGE_LIMIT and miller_proves_prime(int(m.group(1))):
            continue
        out.append(a)
    return out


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
