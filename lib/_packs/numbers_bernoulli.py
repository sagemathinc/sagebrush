"""One Bernoulli number exactly, without those before it (engine/algo-numbers-bernoulli)."""

from operator import index

import _algos
import numpy  # noqa: F401 (a kernel's results are its arrays)


def bernoulli(n):
    """(numerator, denominator) of B_n, in lowest terms, the denominator positive; B_1 = -1/2"""
    n = index(n)
    if n < 0:
        raise ValueError("n must be nonnegative")
    if n < 2:
        return (-1, 2) if n else (1, 1)
    if n % 2:
        return 0, 1
    got = _algos.call("numbers", "bernoulli", (), (min(n, 1 << 64),))  # (from there on there is no memory for it, and a number must fit a float)
    if type(got) is int:
        raise RuntimeError("the Bernoulli number failed its own check")
    a, d = (int.from_bytes(v.tobytes(), "little") for v in got)
    return (a if n % 4 else -a), d
