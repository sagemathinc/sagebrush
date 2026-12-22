"""More of Sage's permutation groups (sage_permgroup): cosets, orbits and
stabilizers of tuples and sets, subgroups, intersections, and the memory
admission of a group's generators.

Permutations are tuples of 0-based images here, and x*y applies x first:
(x*y)[i] = y[x[i]].
"""


def admission(what):
    """admit(need) for one operation: it raises the memory guard's error when
    need (in bytes) is past what Sagebrush allows it here."""
    from _capacity import capacity, effective_guard_bytes
    from _memguard import memory_guard
    record = capacity()
    allowance = effective_guard_bytes(record)

    def admit(need):
        if allowance is None or need > allowance:
            raise memory_guard(what, need, allowance or 0, "this group operation", record=record,
                               unmeasured="no memory figure" if allowance is None else None)

    return admit


def _mul(x, y):
    return tuple([y[i] for i in x])


def _inv(x):
    out = [0] * len(x)
    for i, y in enumerate(x):
        out[y] = i
    return tuple(out)


def _pad(x, n):
    return tuple(x) + tuple(range(len(x), n))


def _gens(G, n=None):
    """The generators' images, in the order gens() lists them."""
    return [_pad(g._im, G._n if n is None else n) for g in G.gens()]


def _engine(n, gens, what, **args):
    from sage_permgroup import _call
    return _call("perm_group", n=n, gens=[list(g) for g in gens] or [list(range(n))], what=[what], **args)[what]


def _contains(n, big, small):
    """Is <small> a subgroup of <big>?"""
    return _engine(n, big, "is_subgroup", sub=[list(g) for g in small] or [list(range(n))])


def _elements(G, admit, each):
    """The elements' images, after admitting `each` bytes for every one."""
    order = int(G.order())
    admit(order * each)
    return [tuple(g) for g in G._q("elements", limit=order)]


def _need_group(H):
    from sage_permgroup import PermutationGroup
    if not isinstance(H, PermutationGroup):
        raise TypeError("expected a permutation group, not %r" % (H,))


# ------------------------------------------------------------------ cosets

def cosets(G, S, side):
    if side not in ("right", "left"):
        raise ValueError("side must be 'right' or 'left', not %r" % (side,))
    _need_group(S)
    n = max(G._n, S._n)
    if not _contains(n, _gens(G, n), _gens(S, n)):
        raise ValueError("%s is not a subgroup of %s" % (S, G))
    n = G._n
    elements = sorted(_elements(G, admission("The cosets of a permutation group"), 512 + 64 * n))
    members = sorted(_pad(h, n)[:n] for h in S._q("elements", limit=int(S.order())))
    seen, out = set(), []
    for g in elements:
        if g in seen:
            continue
        # g is the least element of its right coset; its inverse
        # represents the left coset of the inverses.
        coset = [_mul(h, g) for h in members]
        seen.update(coset)
        if side == "left":
            t = _inv(g)
            coset = [_mul(t, h) for h in members]
        out.append(coset)
    if side == "left":
        out.sort(key=lambda c: c[0])
    return [[G._elt(x) for x in c] for c in out]
