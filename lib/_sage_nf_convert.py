"""Tower conversions shared by absolute and relative number fields."""

# rewritten from public sources: Lang, Algebra V §1, Cohen, Advanced Topics ch. 2
from _sage_nf_relative import _RelativeElement, _TowerOverTower, _below


def _descend(x, F):
    """Recover the unique preimage under a sequence of constant inclusions."""
    while x.parent() is not F:
        if not isinstance(x, _RelativeElement) or x._p.degree() > 0:
            raise ValueError("the element is outside this base field")
        x = x._p[0]
    return x


def _restore_extension(base, coefficients, variable, name):
    return base.extension(base[variable](coefficients), name)


class _Extension(_TowerOverTower):
    """Keep coefficients in the immediate base, including on reconstruction."""

    def __call__(self, x=0):
        if isinstance(x, _RelativeElement) and _below(x.parent(), self):
            return _descend(x, self)
        return super().__call__(x)

    def __reduce__(self):
        return _restore_extension, (self.base_field(), self._f.list(), self._f.variable_name(), self._name)
