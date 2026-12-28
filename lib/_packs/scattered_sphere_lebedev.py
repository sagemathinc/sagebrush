"""scipy.integrate.lebedev_rule, over a kernel of engine/algo-scattered-sphere-lebedev."""

import _algos

# (the degrees of the kernel's table; a dictionary, as in SciPy, so that 5.0 is 5 and a list is a TypeError)
_DEGREES = dict.fromkeys([*range(3, 32, 2), *range(35, 132, 6)])


def lebedev_rule(n):
    """SciPy's lebedev_rule: its points in its order, each number the double nearest to the exact rule's."""
    if n not in _DEGREES:
        raise NotImplementedError(f"Order {n=} not available. Available orders are {[*_DEGREES]}.")
    # (complex(5) is a key too)
    return _algos.call("scattered", "sphere-lebedev", (), (int(n.real),))
