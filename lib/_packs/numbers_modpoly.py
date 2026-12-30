"""The classical modular polynomial Phi_l(X, Y) of a prime level l, exactly (engine/algo-numbers-modpoly): the relation between the
j-invariants of two elliptic curves joined by a cyclic isogeny of degree l."""

from operator import index

import _algos
import numpy  # noqa: F401 (a kernel's results are its arrays)


def coefficients(l):
    """Phi_l as {(a, b): the coefficient of X^a Y^b, not 0} with a >= b; that of X^b Y^a is the same"""
    l = index(l)
    # (Fermat's test only ever proves that l is not a prime; the kernel decides, but asks for its memory first)
    if l < 2 or l > 2 and l.bit_length() <= 4096 and pow(2, l - 1, l) != 1:
        raise ValueError("the level must be a prime number")
    got = _algos.call("numbers", "modpoly", (), (min(l, 1 << 64),))
    if type(got) is int:
        if got == -11:
            raise ValueError("the level must be a prime number")
        raise RuntimeError("the modular polynomial failed its own check")
    limbs, sizes = got[0].tobytes(), got[1].tolist()
    out, at, i = {}, 0, 0
    for a in range(l + 2):
        for b in range(a + 1):
            n = sizes[i]
            i += 1
            if n:
                end = at + 4 * (n >> 1)
                x = int.from_bytes(limbs[at:end], "little")
                out[a, b] = -x if n & 1 else x
                at = end
    return out
