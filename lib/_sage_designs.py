"""Steiner triple systems from the Bose and Skolem constructions."""


class EmptySetError(ValueError):
    """The requested combinatorial object does not exist."""


class _SteinerTripleSystem:
    def __init__(self, n, blocks):
        self._n = n
        self._blocks = sorted(tuple(sorted(block)) for block in blocks)

    def num_points(self):
        return self._n

    def num_blocks(self):
        return len(self._blocks)

    def points(self):
        return list(range(self._n))

    def blocks(self):
        return [list(block) for block in self._blocks]

    def __iter__(self):
        return (list(block) for block in self._blocks)

    def __repr__(self):
        return "(%d,%d,1)-Balanced Incomplete Block Design" % (self._n, 3 if self._blocks else 0)


def steiner_triple_system(n):
    """A Steiner triple system on n points, for n = 1 or 3 modulo 6."""
    from _sage_ffmat import _admit_size
    from sage_all import ZZ

    n = int(ZZ(n))
    if n < 1 or n % 6 not in (1, 3):
        raise EmptySetError("Steiner triple systems only exist for n = 1 mod 6 or n = 3 mod 6")
    _admit_size(ZZ, n * (n - 1) // 6, 3, factor=3)
    q, extra = divmod(n, 3)
    half = q // 2
    diagonals = half if extra else q
    blocks = [(x, q + x, 2 * q + x) for x in range(diagonals)]
    for x in range(q):
        for y in range(x + 1, q):
            s = (x + y) % q
            if s % 2:
                s += q - extra
            z = s // 2
            for i in range(3):
                blocks.append((i * q + x, i * q + y, ((i + 1) % 3) * q + z))
    if extra:
        for x in range(half):
            for i in range(3):
                blocks.append((n - 1, i * q + x + half, ((i + 1) % 3) * q + x))
    return _SteinerTripleSystem(n, blocks)


class _Designs:
    steiner_triple_system = staticmethod(steiner_triple_system)


designs = _Designs()
