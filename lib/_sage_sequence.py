"""Sage sequences are lists with a common parent and optional immutability."""


class _Objects:
    def __repr__(self):
        return "Category of objects"

    def __call__(self, x):
        return x


_objects = _Objects()


def _common_parent(u, v, symbolic):
    from sage_all import ZZ, QQ, SR
    from _sage_ffmat import _num_kind, _num_pushout, _complexified, _mod_ring, _mod_pushout
    from _sage_poly import PolynomialRing_

    if _mod_ring(u) and _mod_ring(v):
        return _mod_pushout(u, v)
    if _num_kind(u) and _num_kind(v):
        return _num_pushout(u, v)
    if u is SR or v is SR:
        scalar = v if u is SR else u
        if _num_kind(scalar):
            # I lives in SR here, but meets a numerical field in its
            # complex field. A free variable keeps the result symbolic.
            return SR if symbolic else _complexified(scalar)
        return SR if scalar in (ZZ, QQ, int, bool, float, complex) else None
    if type(u) is type(v) and u == v:
        # Matrix and vector parents need not be interned.
        return u
    for ring, scalar in ((v, u), (u, v)):
        if isinstance(ring, PolynomialRing_) and ring.base_ring() is ZZ and scalar is QQ:
            return ring.change_ring(QQ)
        # A Python class can itself be the parent, for example for QQ.
        # Its unbound has_coerce_map_from is not a parent method.
        if not isinstance(ring, type) and hasattr(ring, "has_coerce_map_from") and ring.has_coerce_map_from(scalar):
            return ring
    if u in (ZZ, QQ, bool, int, float, complex) and v in (ZZ, QQ, bool, int, float, complex):
        return complex if complex in (u, v) else float
    return None


def _universe(items):
    from sage_all import parent, SR
    if not items:
        return _objects
    u = parent(items[0])
    # Exact Gaussian numbers (including I) are encoded as z in SR here.
    # Once a different symbolic element occurs the universe stays symbolic.
    symbolic = u is SR and not getattr(items[0], "_s", "").startswith("z")
    # Infer by coercing adjacent pairs even with check=False. Work on
    # a copy so a later failed pair restores every original element.
    pairs = items
    for i in range(1, len(items)):
        v = parent(items[i])
        if v is SR and not getattr(items[i], "_s", "").startswith("z"):
            symbolic = True
        if u is v:
            continue
        common = _common_parent(u, v, symbolic)
        if common is None:
            return _objects
        if pairs is items:
            pairs = items.copy()
        if common is not u:
            pairs[i - 1] = common(pairs[i - 1])
        if common is not v:
            pairs[i] = common(pairs[i])
        u = common
    if pairs is not items:
        items[:] = pairs
    return u


def Sequence(x, universe=None, check=True, immutable=False, cr=False, cr_str=None, use_sage_types=False):
    """Make a list over a specified universe, or infer one by coercion."""
    if universe is None and isinstance(x, Sequence_generic):
        universe = x.universe()
    # Sage mode uses int for both ZZ and native integers. A range
    # unambiguously supplies Python ints.
    if universe is None and isinstance(x, range) and x and not use_sage_types:
        universe = int
    items = list(x)
    if universe is None:
        if use_sage_types:
            from sage_all import ZZ, RDF, CDF
            types = {bool: ZZ, int: ZZ, float: RDF, complex: CDF}
            items = [types[type(t)](t) if type(t) in types else t for t in items]
        universe = _universe(items)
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
        list.__init__(self, [x if type(x) is universe else universe(x) for x in items] if check else items)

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
        import copy
        result = Sequence([], self._universe, False, self._immutable, self._cr, self._cr_str)
        memo[id(self)] = result
        memo[id(self._universe)] = self._universe
        list.extend(result, (copy.deepcopy(x, memo) for x in self))
        return result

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
