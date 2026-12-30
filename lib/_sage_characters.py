"""Class functions of finite permutation groups, with exact cyclotomic values."""

from fractions import Fraction as _Fraction
from functools import lru_cache
from math import gcd, lcm

from _sage_nf import _cyclotomic_coordinates, _prime_divisors
from sage_permgroup import _admit_partitions, _partitions


def admit(what, size):
    from _capacity import heap_figure
    from _memguard import memory_guard
    budget = heap_figure() // 4
    if size > budget:
        raise memory_guard(what, size, budget, "one character calculation")


# rewritten from public sources: Macdonald, Symmetric Functions and Hall
# Polynomials, I.2 and I.7; Dixon, Numer. Math. 10 (1967), 446–450;
# Serre, Linear Representations of Finite Groups, chapter 2; Sage 10.10.
def _symmetric_rows(n, types):
    """Murnaghan–Nakayama on beta numbers, with n beads throughout."""
    _admit_partitions(n, True)
    empty = (1 << n) - 1

    @lru_cache(None)
    def evaluate(mask, parts):
        if not parts:
            return int(mask == empty)
        r = parts[0]
        tail = parts[1:]
        # Each set bit is an empty destination with a bead r places above.
        choices = (mask >> r) & ~mask
        value = 0
        while choices:
            low = choices & -choices
            choices -= low
            high = low << r
            term = evaluate(mask ^ low ^ high, tail)
            if (mask & (high - low)).bit_count() % 2:
                value -= term
            else:
                value += term
        return value

    rows = []
    try:
        for shape in _partitions(n):
            mask = (1 << (n - len(shape))) - 1
            for i, width in enumerate(shape):
                mask |= 1 << (n - i - 1 + width)
            rows.append([evaluate(mask, parts) for parts in types])
    finally:
        evaluate.cache_clear()
    rows.reverse()
    return rows


def _check_integer_table(rows, sizes, order):
    if sum(row[0]**2 for row in rows) != order or any(row[0] <= 0 for row in rows):
        raise ArithmeticError("irreducible degrees fail the group order check")
    for i, row in enumerate(rows):
        weighted = [(j, x * sizes[j]) for j, x in enumerate(row) if x]
        for k in range(i + 1):
            other = rows[k]
            if sum(a * other[j] for j, a in weighted) != (order if i == k else 0):
                raise ArithmeticError("character rows fail orthogonality")


def _trace(m, spectrum):
    """Sum of the indicated m-th roots, in minimal conductor coordinates."""
    if m != len(spectrum):
        raise ArithmeticError("wrong length of character spectrum")
    if m == 1:
        return (spectrum[0],)
    if m == 2:
        return (spectrum[0] - spectrum[1],)
    from _sage_nf import CyclotomicField
    return _cyclotomic_coordinates(CyclotomicField(m)._from_model(spectrum))


def _embed(c, n):
    """Coordinates at zeta_n, using zeta_m = zeta_n^(n/m)."""
    if n % len(c):
        raise ArithmeticError("incompatible cyclotomic conductor")
    if len(c) == 1 or len(c) == n:
        return c
    stride = n // len(c)
    out = [0] * n
    out[::stride] = c
    return out


class _Table:
    """Irreducible characters by their restrictions to cyclic subgroups.

    The engine gives the eigenvalues' multiplicities for a few elements g whose powers meet every class. If g has the
    eigenvalue z^a, then g^t has z^(a*t).
    """

    def __init__(self, orders, reply):
        self.size = len(orders)
        self._orders = orders
        self._place = [None]*len(orders)
        for c, (_, classes) in enumerate(reply["cyclic"]):
            for t, j in enumerate(classes):
                if self._place[j] is None:
                    if len(classes) // gcd(t, len(classes)) != orders[j]:
                        raise ArithmeticError("character columns do not match the classes")
                    self._place[j] = c, t, len(classes)
        self._rows = [[tuple((a, x) for a, x in enumerate(map(int, s)) if x) for s in row] for row in reply["rows"]]
        if None in self._place or len(self._rows) != self.size:
            raise ArithmeticError("incomplete character table")
        self._coords = {}

    def degree(self, i):
        return sum(x for _, x in self._rows[i][0])

    def spectrum(self, i, j):
        """The pairs (a, multiplicity of z^a), a increasing, for z of the order of class j."""
        c, t, m = self._place[j]
        s = self._rows[i][c]
        if t == 1:
            return s
        d = m // self._orders[j]
        if len(s) == 1:
            return ((s[0][0]*t % m // d, s[0][1]),)
        out = {}
        for a, x in s:
            a = a*t % m // d
            out[a] = out.get(a, 0) + x
        return tuple(sorted(out.items()))

    def value(self, i, j):
        """A name for the value at class j: equal names, equal values."""
        return self._orders[j], self.spectrum(i, j)

    def coords(self, i, j):
        name = self.value(i, j)
        if name not in self._coords:
            m, s = name
            spectrum = [0]*m
            for a, x in s:
                spectrum[a] = x
            self._coords[name] = _trace(m, spectrum)
        return self._coords[name]


class _AbelianTable(_Table):
    """The characters of an abelian group, as homomorphisms into the e-th roots of unity, for the exponent e.

    Adjoin the generators g one after another. If s > 0 is least with g^s in the group H so far, then a homomorphism z^f
    on H extends in exactly s ways, by the solutions u of s*u = f(g^s) modulo e: s divides e, and some extension exists,
    so s divides f(g^s). At the end these are |G| different characters, hence all.
    """

    def __init__(self, group, orders):
        classes = [g._im for g, _ in group._classes()]
        e = lcm(*orders)
        ring = list(range(e))  # (one object for each exponent)
        members, rows = [tuple(range(group._n))], [[0]]
        for g in group._gens:
            where = {h: i for i, h in enumerate(members)}
            powers, x = [members[0]], tuple(g)
            while x not in where:
                powers.append(x)
                x = tuple([g[i] for i in x])
            s, at = len(powers), where[x]
            if s == 1:
                continue
            if e % s or any(f[at] % s for f in rows):
                raise ArithmeticError("a character does not extend")
            members = [tuple([p[i] for i in h]) for p in powers for h in members]
            rows = [[ring[(a + t*u) % e] for t in range(s) for a in f]
                    for f in rows for u in range(f[at]//s, e, e//s)]
        where = {h: i for i, h in enumerate(members)}
        if len(where) != len(classes) or len(members) != len(classes) or any(h not in where for h in classes):
            raise ArithmeticError("incomplete character table")
        columns = [where[h] for h in classes]
        self.size = len(orders)
        self._orders, self._exponent, self._coords = orders, e, {}
        self._rows = [[f[c] for c in columns] for f in rows]

    def degree(self, i):
        return 1

    def spectrum(self, i, j):
        return ((self._rows[i][j] * self._orders[j] // self._exponent, 1),)

    def value(self, i, j):
        return self._rows[i][j]

    def coords(self, i, j):
        a = self._rows[i][j]
        if a not in self._coords:
            d = gcd(a, self._exponent)
            m = self._exponent // d
            spectrum = [0]*m
            spectrum[a//d % m] = 1
            self._coords[a] = _trace(m, spectrum)
        return self._coords[a]


def _values(rows, n):
    field, convert = _converter(n)
    return field, [tuple(convert(c) for c in row) for row in rows]


def _converter(n):
    from _sage_nf import CyclotomicField
    admit("Cyclotomic character values", n * 256)
    field = CyclotomicField(n)
    seen = {}

    def convert(c):
        if c not in seen:
            admit("Cyclotomic character values", (len(seen)+1) * (128 + n*64))
            seen[c] = field._from_model(_embed(c, n))
        return seen[c]

    return field, convert


# rewritten from public sources: Sage 10.10 printed answers
def _linear_order(m, rotation=None):
    """Counter digits, one for each prime power dividing m."""
    digits = []
    a = 1
    primes = _prime_divisors(m)
    mixed = rotation and len(primes) == 2 and primes[0] == 2
    for p in primes:
        q = p
        j = 1
        while m % q == 0:
            unit = pow(a, -1, q)
            if mixed and rotation == "polygon":
                unit = (2*q+1)//3 if p == 2 else pow(2*a, -1, q)
            digits.append((0 if mixed and p == 2 else j, p, q, m // q * unit))
            q *= p
            j += 1
        a *= q // p
    order = [0]
    for _, p, _, step in sorted(digits):
        order = [(i + j*step) % m for j in range(p) for i in order]
    return order


def _product_order(group, orders, table):
    """Independent cyclic factors with prime-power orders."""
    columns = {g._im: i for i, (g, _) in enumerate(group._classes())}
    digits = []
    size = 1
    for position, g in enumerate(group._gens):
        j = columns[g]
        m = orders[j]
        if m == 1:
            continue
        primes = _prime_divisors(m)
        if len(primes) != 1:
            return None
        p = primes[0]
        size *= m
        if size > table.size:
            return None
        place = m
        depth = 0
        while place > 1:
            place //= p
            digits.append((depth, p, -position, j, place))
            depth += 1
    if size != table.size:
        return None
    digits.sort(reverse=True)
    return sorted(range(size), key=lambda i: tuple(
        (table.spectrum(i, j)[0][0]//place) % p for _, p, _, j, place in digits))


def _spectral_ranks(table):
    """The place of each row by degree, then by its spectra, class after class, a larger multiplicity first."""
    parts = {}
    for i in range(table.size):
        parts.setdefault(table.degree(i), []).append(i)
    parts = [parts[d] for d in sorted(parts)]
    # Spectra of one degree have equal sums: none begins another, and the first difference of the pairs (a, -x)
    # decides as that of the full lists of multiplicities does.
    for j in range(table.size):
        if len(parts) == table.size:
            break
        finer = []
        for part in parts:
            if len(part) == 1:
                finer.append(part)
                continue
            split = {}
            for i in part:
                split.setdefault(tuple([(a, -x) for a, x in table.spectrum(i, j)]), []).append(i)
            finer.extend(split[key] for key in sorted(split))
        parts = finer
    ranks = [0]*table.size
    for place, i in enumerate(i for part in parts for i in part):
        ranks[i] = place
    return ranks


def _row_order(group, orders, table, rows):
    from sage_permgroup import _Generated
    n = group._n
    size = int(group.order())
    generator = 1
    if isinstance(group, _Generated) and len(rows) == size:
        if len(group._gens) == 1:
            generator = group._class_index(group.gen(0))
        else:
            product = _product_order(group, orders, table)
            if product is not None:
                return product

    def exponent(i, j):
        # (of a linear character)
        return table.spectrum(i, j)[0][0]

    if len(orders) > 1 and orders[generator] == size:
        ranks = {e: i for i, e in enumerate(_linear_order(size))}
        return sorted(range(len(rows)), key=lambda i: ranks[exponent(i, generator)])

    degrees = [table.degree(i) for i in range(len(rows))]
    linear = [i for i, d in enumerate(degrees) if d == 1]
    m = len(linear)
    index_two = m == 2 and 2 not in degrees
    spectral = []

    def coords(i):
        return [table.coords(i, j) for j in range(len(orders))]

    def fallback(i):
        if index_two:
            return tuple((len(c), c) for c in coords(i))
        if m == 1:
            return degrees[i], tuple((len(c), c if len(c) > 1 else (-c[0],)) for c in coords(i))
        if not spectral:
            spectral.extend(_spectral_ranks(table))
        return spectral[i]

    if group._natural_action() == "alternating":
        # Restrict symmetric characters to even classes. The inner product
        # is integral, so just its constant coordinate detects occurrence.
        classes = group._classes()
        types = [tuple(map(int, g.cycle_type())) for g, _ in classes]
        restricted = _symmetric_rows(n, types)

        def split_value(c):
            if len(c) == 1:
                return c[0]
            return -c[1] if len(c) % 4 == 3 else c[1]

        def occurrence(i):
            coeffs = [x._c[0] * int(s) for x, (_, s) in zip(rows[i], classes)]
            for k, r in enumerate(restricted):
                if sum(a*b for a, b in zip(coeffs, r)):
                    return k, tuple(map(split_value, coords(i))), coords(i)
            raise ArithmeticError("missing constituent of symmetric restrictions")

        return sorted(range(len(rows)), key=occurrence)

    # Polygon classes have one or two reflections before the rotation.
    rotation = 2 + int(n % 2 == 0)
    if (size == 2*n and n >= 4 and len(rows) == rotation + n//2
            and orders[1:rotation] == [2]*(rotation-1) and orders[rotation] == n):
        ranks = {e: i for i, e in enumerate(_linear_order(n, "polygon"))}

        def signs(i):
            if degrees[i] == 1:
                return 1, exponent(i, rotation), exponent(i, 1), fallback(i)
            return 2, min(ranks[a] for a, _ in table.spectrum(i, rotation)), fallback(i)

        return sorted(range(len(rows)), key=signs)

    result = sorted(range(len(rows)), key=fallback)
    # In odd affine groups with two nonlinear characters the generator
    # order distinguishes otherwise identical column and degree lists.
    candidates = range(len(orders))
    if (isinstance(group, _Generated) and len(group._gens) == 2 and m > 1 and m % 2
            and len(rows) == m+2 and size == m*(2*m+1)):
        a, b = (group._class_index(g) for g in group.gens())
        if {orders[a], orders[b]} == {m, 2*m+1}:
            kernel, complement, sign = (a, b, 1) if orders[b] == m else (b, a, -1)
            candidates = (complement,)
            result[m:] = sorted(result[m:], key=lambda i: -dict(table.spectrum(i, kernel)).get(sign % orders[kernel], 0))
    # Linear characters separate points of the abelianization. Distinct
    # values on a single class certify a cyclic quotient and a generator.
    if m > 1:
        for j in candidates:
            order = orders[j]
            if order % m:
                continue
            exponents = [exponent(i, j) for i in linear]
            if len(set(exponents)) == m:
                ranks = {e*(order//m): k for k, e in enumerate(_linear_order(m))}
                result[:m] = sorted(linear, key=lambda i: ranks[exponent(i, j)])
                break
    r = max(orders)
    if 2*r == size and m == 4 and orders.count(2) == 1 and r >= 4:
        j = orders.index(r)
        ranks = {e: i for i, e in enumerate(_linear_order(r, "dicyclic"))}
        result[m:] = sorted(result[m:], key=lambda i: min(
            ranks[a] for a, _ in table.spectrum(i, j)))
    return result


def character_data(group):
    classes = group._classes()
    k = len(classes)
    sizes = [int(s) for _, s in classes]
    order = int(group.order())
    if not classes or sum(sizes) != order or not classes[0][0].is_one():
        raise ArithmeticError("inconsistent class equation")
    admit("Character table", 256*k*k)
    if group._natural_action() == "symmetric":
        types = group._cache.get("class_types")
        types = list(types) if types else [tuple(map(int, g.cycle_type())) for g, _ in classes]
        rows = _symmetric_rows(group._n, types)
        _check_integer_table(rows, sizes, order)
        return _values([[(x,) for x in row] for row in rows], 1)

    orders = [int(g.order()) for g, _ in classes]
    if k == order:
        table = _AbelianTable(group, orders)
    else:
        # The engine checks degree squares and the exact Gram matrix on spectra.
        table = _Table(orders, group._q("characters", natural="class_types" in group._cache))
    # Equal values become one number, made once.
    names = {}
    named = [[names.setdefault(table.value(i, j), (i, j)) for j in range(k)] for i in range(k)]
    coords = {at: table.coords(*at) for at in names.values()}
    n = lcm(*map(len, coords.values()))
    field, convert = _converter(n)
    numbers = {at: convert(c) for at, c in coords.items()}
    rows = [tuple([numbers[at] for at in row]) for row in named]
    return field, [rows[i] for i in _row_order(group, orders, table, rows)]


def _need_group(G):
    # The kinds of error Sage raises for other arguments.
    from sage_permgroup import PermutationGroup
    if G is None:
        raise AttributeError("expected a permutation group, not None")
    if not isinstance(G, PermutationGroup):
        from sage_all import GAPError
        raise GAPError("expected a permutation group")


def _within(H, G):
    # By points, not by places in the domains. (is_subgroup would also record a membership test on a projective group.)
    return bool(H._subgroup_query(G, "is_subgroup"))


def _placed(g, G):
    """The permutation g, known to lie in G, as an element of G. (G(g) would build the stabilizer chain of g's parent.)"""
    return g if g._parent is G else G._elt(G._images(g))


def _same_places(g, G):
    """The element of G that moves the same places of the domain as g. Equal groups can have different points."""
    im = list(g._im[:G._n])
    return G._elt(im + list(range(len(im), G._n)))


def _foreign(x):
    """Whether x is one of Python's or NumPy's objects that Sage doesn't pass on to GAP: an AttributeError there."""
    module = type(x).__module__.split(".")[0]
    return (type(x) is _Fraction or module == "numpy"
            or module == "builtins" and not isinstance(x, (int, str, list, tuple, dict)))


def _class_values(values, n):
    """The first n of a sequence of values, as exact numbers."""
    from _sage_poly import Polynomial, QQ
    from _sage_qqbar import AlgebraicNumber
    from sage_all import GAPError
    for x in values:
        if _foreign(x):
            raise AttributeError("%r is not a character value" % (x,))
    if len(values) < n:
        raise GAPError("one value per conjugacy class is required")
    result = []
    for x in values[:n]:
        if isinstance(x, (AlgebraicNumber, Polynomial)):
            try:
                x = QQ(x)
            except (TypeError, ValueError):
                raise GAPError("%s is not a character value" % (x,)) from None
        elif isinstance(x, (bool, ClassFunction)) or not (isinstance(x, (int, _Fraction))
                                         or hasattr(getattr(x, "_K", None), "_cyclotomic_order")):
            raise GAPError("%s is not a character value" % (x,))
        result.append(x)
    return result


class ClassFunction:
    _known_irreducible = False

    def __init__(self, group, values):
        self._group = group
        count = len(group._classes())
        admit("Class function", count * 256)
        entries = []
        for x in values:
            if len(entries) == count:
                break
            entries.append(x)
        else:
            if len(entries) == count:
                self._field, self._entries = self._convert(entries)
                return
        from sage_all import GAPError
        raise GAPError("Error, no. of classes in <tbl> and <values> must be equal")

    @staticmethod
    def _convert(entries):
        from _sage_nf import NumberFieldElement
        from sage_all import QQ, _inexact_number
        coords, n = [], 1
        for x in entries:
            if isinstance(x, NumberFieldElement) and hasattr(x._K, "_cyclotomic_order"):
                c = _cyclotomic_coordinates(x)
            elif _inexact_number(x):
                raise TypeError("class functions require exact cyclotomic values")
            else:
                c = (QQ(x),)
            coords.append(c)
            n = lcm(n, len(c))
        field, rows = _values([coords], n)
        return field, rows[0]

    def __repr__(self):
        return "Character of %s" % self._group

    def domain(self):
        return self._group

    def __iter__(self):
        return iter(self._entries)

    def values(self):
        return list(self._entries)

    def __call__(self, g):
        from sage_permgroup import PermutationGroupElement
        if not isinstance(g, PermutationGroupElement):
            raise AttributeError("'%s' object has no attribute 'gap'" % type(g).__name__)
        try:
            i = self._group._class_index(g)
        except (ValueError, KeyError):
            from sage_all import GAPError
            raise GAPError("Error, <g> must lie in the underlying group of <chi>") from None
        return self._entries[i]

    @staticmethod
    def _scalar(x):
        if not x._is_rational():
            return x
        from sage_all import Integer, QQ
        q = x._rational_()
        return Integer(q.numerator) if q.denominator == 1 else QQ(q)

    def degree(self):
        return self._scalar(self._entries[0])

    def __eq__(self, other):
        if not isinstance(other, ClassFunction) or self._group != other._group:
            return False
        if self._group is other._group:
            return self._entries == other._entries
        return all(x == y for x, y in self._pairs(other, places=True))

    def __hash__(self):
        # Different presentations of the same group may reorder the classes.
        return hash((self._group, tuple(sorted(hash(x) for x in self))))

    def _pairs(self, other, places=False):
        """The values of both on self's classes. places: groups that are == are matched by the places of their points."""
        if not isinstance(other, ClassFunction):
            raise NotImplementedError
        values = other._entries
        G, H = self._group, other._group
        if G is not H:
            # The same permutations, whatever ambient groups the domains record:
            # == distinguishes those, and only on its left side.
            if G.order() == H.order() and _within(H, G):
                values = tuple(other(_placed(g, H)) for g, _ in G._classes())
            elif places and (G == H or H == G):
                values = tuple(other(_same_places(g, H)) for g, _ in G._classes())
            else:
                from sage_all import GAPError
                raise GAPError("different character domains")
        if self._field is other._field:
            return zip(self, values)
        _, combined = self._convert(self._entries + values)
        return zip(combined[:len(values)], combined[len(values):])

    def __add__(self, other):
        return ClassFunction(self._group, (a+b for a, b in self._pairs(other, places=True)))

    def __neg__(self):
        return ClassFunction(self._group, (-a for a in self))

    def __sub__(self, other):
        return ClassFunction(self._group, (a-b for a, b in self._pairs(other, places=True)))

    def __mul__(self, other):
        if isinstance(other, ClassFunction):
            values = (a*b for a, b in self._pairs(other))
        else:
            if other is None or isinstance(other, (str, list, tuple)):
                self._class_function(other)
            _, v = self._convert((other,) + self._entries)
            values = (v[0]*a for a in v[1:])
        return ClassFunction(self._group, values)

    __rmul__ = __mul__

    def __pow__(self, exponent):
        from operator import index
        k = index(exponent)
        if k < 0 and not all(self):
            raise TypeError("cannot invert a class function with a zero value")
        # Coprime rational numerators and denominators remain coprime.
        # Their bit lengths give a lower bound on the size of the result.
        bits = 0
        for value in self:
            if value._is_rational() and value:
                q = value._rational_()
                bits += q.numerator.bit_length() + q.denominator.bit_length() - 2
        admit("Power of a character", bits * abs(k) // 8)
        return ClassFunction(self._group, (x**k for x in self))

    @staticmethod
    def _class_function(other):
        # The kinds of error Sage raises for other arguments.
        if _foreign(other):
            raise AttributeError("expected a class function, not %r" % (other,))
        if not isinstance(other, ClassFunction):
            from sage_all import GAPError
            raise GAPError("expected a class function on the same group")
        return other

    @staticmethod
    def _fusion(H, G):
        """The class of G that contains each class of its subgroup H, by position."""
        if not _within(H, G):
            from sage_all import GAPError
            raise GAPError("%s is not a subgroup of %s" % (H, G))
        return [G._class_index(_placed(h, G)) for h, _ in H._classes()]

    def restrict(self, H):
        """The restriction to a subgroup H of the domain.

        EXAMPLES::

            sage: chi = SymmetricGroup(4).character([3, 1, -1, 0, -1])
            sage: chi.restrict(AlternatingGroup(4)).values()
            [3, -1, 0, 0]
        """
        _need_group(H)
        return ClassFunction(H, [self._entries[i] for i in self._fusion(H, self._group)])

    def induct(self, G):
        """The class function induced to a group G that contains the domain.

        EXAMPLES::

            sage: AlternatingGroup(4).trivial_character().induct(SymmetricGroup(4)).values()
            [2, 0, 2, 2, 0]
        """
        # I. M. Isaacs, Character Theory of Finite Groups, chapter 5: at g the value is
        # |C_G(g)| * sum f(h)/|C_H(h)|, over representatives h of the classes of H inside the class of g.
        _need_group(G)
        H = self._group
        from sage_permgroup import AlternatingGroup
        if isinstance(G, AlternatingGroup):
            # (at least half as many classes as the symmetric group has: refused before a stabilizer chain is built)
            _admit_partitions(G._n, False)
        sums = {}
        for i, x, (_, size) in zip(self._fusion(H, G), self._entries, H._classes()):
            sums[i] = sums.get(i, 0) + x*size
        classes, index = G._classes(), G.order()//H.order()
        # (most classes of a large G can miss H)
        values = [self._field(0)]*len(classes)
        for i, x in sums.items():
            values[i] = x*index/classes[i][1]
        return ClassFunction(G, values)

    def tensor_product(self, other):
        """The product of two class functions on the same group.

        other can also be a sequence of values in the order of the classes; as in Sage, more values than classes are
        passed over.

        EXAMPLES::

            sage: chi = SymmetricGroup(3).character([2, 0, -1])
            sage: chi.tensor_product(chi).values(), chi.tensor_product([1, 2, 3]).values()
            ([4, 0, 1], [2, 0, -3])
        """
        from _sage_combinat import Composition, Partition, Permutation
        if isinstance(other, (list, tuple, Partition, Composition, Permutation)):
            other = ClassFunction(self._group, _class_values(list(other), len(self._entries)))
        return self * self._class_function(other)

    def adams_operation(self, k):
        """The class function g -> self(g^k), for any integer k.

        EXAMPLES::

            sage: SymmetricGroup(4).character([3, 1, -1, 0, -1]).adams_operation(2).values()
            [3, 3, 3, 0, -1]
        """
        from operator import index
        if type(k) is _Fraction and k.denominator == 1:
            k = k.numerator
        elif isinstance(k, _Fraction):
            raise TypeError("an Adams operation needs an integer, not the rational number %s" % k)  # (2/1 too, as in Sage)
        elif type(k).__name__ == "Expression":
            raise TypeError("an Adams operation needs an integer, not the symbolic number %s" % k)  # (SR(2) too, as in Sage)
        k = int(k) if isinstance(k, int) else index(k)
        # (k can be far larger than the order of g)
        return ClassFunction(self._group, [self(g**(k % int(g.order()))) for g, _ in self._group._classes()])

    def scalar_product(self, other):
        self._class_function(other)
        pairs = self._pairs(other)
        weighted = ((a*b.conjugate())*int(s)
                    for (a, b), (_, s) in zip(pairs, self._group._classes()))
        return self._scalar(sum(weighted) / int(self._group.order()))

    def norm(self):
        return self.scalar_product(self)

    def is_irreducible(self):
        return any(self._entries == row for row in self._group._character_data()[1])

    def decompose(self):
        # rewritten from public sources: Sage 10.10 printed answers
        def value_order(part):
            # Lexicographic by values, each by conductor then root coefficients.
            return tuple((len(c), c) for c in map(_cyclotomic_coordinates, part[1]))

        parts = []
        for f in self._group.irreducible_characters():
            coefficient = self.scalar_product(f)
            if coefficient:
                parts.append((coefficient, f))
        parts.sort(key=value_order)
        return tuple(parts)

    def irreducible_constituents(self):
        return tuple(f for _, f in self.decompose())

    def central_character(self):
        d = self._entries[0]
        if not d:
            from sage_all import GAPError
            raise GAPError("Error, Rational operations: <divisor> must not be zero")
        return ClassFunction(self._group, (x*int(s)/d for x, (_, s) in zip(self, self._group._classes())))

    def _power(self, n, exterior):
        from sage_all import GAPError, _index_value
        if (isinstance(n, (list, tuple)) or type(n) is _Fraction
                or type(n).__module__.split(".")[0] == "numpy" and not isinstance(n, int) and type(n).__name__ != "float64"):
            # (ZZ would read a list as digits; Sage reads 2/1 but not Python's Fraction(2) or a NumPy array of one number)
            raise TypeError("unable to convert %r to an integer" % (n,))
        # (2.0 and '2' are read as 2, as in Sage; None is 0)
        n = _index_value(n)
        if n <= 0:
            raise GAPError("Error, MaximumList: <list> must contain at least one element")
        admit("Powers of a character", (n+1) * (512+128*int(self._field.degree())))

        def coefficient(g):
            m = int(g.order())
            power_sums = [self(g**j) for j in range(1, min(n, m)+1)]
            terms = [self._field(1)]
            for i in range(1, n+1):
                total = self._field(0)
                for j in range(1, i+1):
                    addend = power_sums[(j-1) % m] * terms[i-j]
                    total = total - addend if exterior and j % 2 == 0 else total + addend
                terms.append(total / i)
            return terms[n]

        return ClassFunction(self._group, (coefficient(g) for g, _ in self._group._classes()))

    def symmetric_power(self, n):
        return self._power(n, False)

    def exterior_power(self, n):
        return self._power(n, True)

    def determinant_character(self):
        from sage_all import GAPError
        result = ClassFunction(self._group, (self._cyclic_determinant(g)
                                              for g, _ in self._group._classes()))
        # Integral restrictions to cyclic subgroups alone do not certify
        # a virtual character. Check the coefficients in the full basis.
        if not self._known_irreducible and any(
                not isinstance(self.scalar_product(f), int) for f in self._group.irreducible_characters()):
            raise GAPError("determinant requires integral irreducible multiplicities")
        return result

    def _cyclic_determinant(self, g):
        """Fourier inversion on <g> also works for virtual characters."""
        from sage_all import GAPError
        d = int(g.order())
        admit("Determinant of a character", d * (512+64*d))
        powers = []
        for j in range(d):
            c = _cyclotomic_coordinates(self(g**j))
            if d % len(c):
                raise GAPError("character value outside the cyclic splitting field")
            powers.append([(i*(d//len(c)), a) for i, a in enumerate(c) if a])
        exponent = 0
        for i in range(d):
            total = [0]*d
            for j, terms in enumerate(powers):
                for k, a in terms:
                    total[(k-i*j) % d] += a
            c = _trace(d, total)
            if len(c) != 1 or c[0] % d:
                raise GAPError("nonintegral cyclic character multiplicity")
            exponent += i * (int(c[0])//d)
        from _sage_nf import CyclotomicField
        return CyclotomicField(d).gen() ** (exponent % d)
