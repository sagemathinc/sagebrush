"""Sage sequences are lists with a common parent and optional immutability."""


class _Objects:
    def __repr__(self):
        return "Category of objects"

    def __call__(self, x):
        return x


_objects = _Objects()


def _universe(items, check):
    from sage_all import parent, ZZ, QQ, RR, SR
    if not items:
        return _objects
    u = parent(items[0])
    for i in range(1, len(items)):
        v = parent(items[i])
        if u is v:
            continue
        # SR accepts scalars but does not participate in the parent model.
        if u is SR or v is SR:
            scalar = v if u is SR else u
            if scalar not in (ZZ, QQ, RR, int, bool, float, complex):
                return _objects
            u = SR
        elif hasattr(v, "has_coerce_map_from") and v.has_coerce_map_from(u):
            u = v
        elif not (hasattr(u, "has_coerce_map_from") and u.has_coerce_map_from(v)):
            if u in (ZZ, QQ, bool, int, float, complex) and v in (ZZ, QQ, bool, int, float, complex):
                u = complex if complex in (u, v) else float
            else:
                return _objects
        # Even when the final check is disabled, adjacent elements are
        # coerced in pairs while finding their common parent.
        if not check:
            items[i-1], items[i] = u(items[i-1]), u(items[i])
    return u


def Sequence(x, universe=None, check=True, immutable=False, cr=False, cr_str=None, use_sage_types=False):
    """Make a list over a specified universe, or infer one by coercion."""
    if universe is None and isinstance(x, Sequence_generic):
        universe = x.universe()
    items = list(x)
    if universe is None:
        if use_sage_types:
            from sage_all import ZZ, RDF, CDF
            types = {int: ZZ, float: RDF, complex: CDF}
            items = [types[type(t)](t) if type(t) in types else t for t in items]
        universe = _universe(items, check)
    return Sequence_generic(items, universe, check, immutable, cr, cr_str)


class Sequence_generic(list):
    __module__ = "sage.structure.sequence"
    # (latex() reads this from the type: it writes the sequence as Sage's plain list)
    _latex_container = True

    def __init__(self, items, universe, check, immutable, cr, cr_str):
        self._universe = universe
        self._immutable = immutable
        self._cr = cr
        # The class itself is also a displayable value, never a list.
        self._display_as_list = True
        self._cr_str = cr if cr_str is None else cr_str
        list.__init__(self, [universe(x) for x in items] if check else items)

    def universe(self):
        return self._universe

    def is_immutable(self):
        return self._immutable

    def is_mutable(self):
        return not self._immutable

    def set_immutable(self):
        self._immutable = True

    def __reduce__(self):
        # Reconstruct via the importable factory, without appending to an
        # already immutable sequence or resolving the Sage display module.
        return Sequence, (list(self), self._universe, False, self._immutable, self._cr, self._cr_str)

    def __copy__(self):
        return Sequence(self, self._universe, False, self._immutable, self._cr, self._cr_str)

    def __deepcopy__(self, memo):
        # Copy basis vectors without rebuilding their coefficient fields.
        import copy
        return Sequence([copy.copy(x) for x in self], self._universe, False,
                        self._immutable, self._cr, self._cr_str)

    def __hash__(self):
        if not self._immutable:
            raise ValueError("mutable sequences are unhashable")
        return hash(tuple(self))

    def _format(self, cr):
        if cr:
            return "[\n" + ",\n".join(repr(x) for x in self) + "\n]"
        return list.__repr__(self)

    def __repr__(self):
        return self._format(self._cr)

    def __str__(self):
        return self._format(self._cr_str)

    def __getitem__(self, key):
        result = list.__getitem__(self, key)
        if isinstance(key, slice):
            return Sequence(result, self._universe, check=False, cr=self._cr, cr_str=self._cr_str)
        return result

    def _check(self):
        if self._immutable:
            raise ValueError("object is immutable; please change a copy instead.")

    def __imul__(self, count):
        if self._immutable:
            raise TypeError("category() needs an argument")
        return list.__imul__(self, count)

    def __setitem__(self, key, value):
        self._check()
        if isinstance(key, slice):
            value = [self._universe(x) for x in value]
        else:
            value = self._universe(value)
        list.__setitem__(self, key, value)

    def append(self, value):
        self._check()
        list.append(self, self._universe(value))

    def extend(self, values):
        self._check()
        list.extend(self, [self._universe(x) for x in values])

    def insert(self, i, value):
        self._check()
        list.insert(self, i, self._universe(value))

    def pop(self, i=-1):
        self._check()
        return list.pop(self, i)

    def remove(self, value):
        self._check()
        list.remove(self, value)

    def reverse(self):
        self._check()
        list.reverse(self)

    def sort(self, **kwds):
        self._check()
        list.sort(self, **kwds)
