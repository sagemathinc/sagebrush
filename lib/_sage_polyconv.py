"""Polyhedra: from generators to inequalities and back.

Rewritten from public sources: K. Fukuda, Lecture: Polyhedral Computation (2015),
sections 3.5, 3.6, 7.1 and 9.1 (double description method, Lemma 9.1, lexmin order);
R.-J. Jing, M. Moreno Maza, D. Talaashrafi, arXiv 1811.01510v2, section 2.2.1
(adjacent rays, Proposition 1, Lemma 12); H. Le Verge, INRIA report 1662 (1992),
sections 2-6; the prose of the Sage manual (Polyhedra)
and printed answers of Sage 10.10.

Rows are homogeneous with the extra entry last: a point v is (v, 1), a ray (r, 0),
an inequality a.x + b >= 0 is (a, b). Entries are ints and Fractions (exact), or
floats (with a tolerance).

v_to_h(points, rays, lines, dim) and h_to_v(ieqs, eqns, dim) return
(eqs, ieqs, lines, gens); h_to_v returns None for the empty polyhedron.
incidence(ieqs, gens, dim) tells which of these inequalities vanish on which generator.

Exact entries. Every row is made of integers without a common factor; a vertex v is
(w v, w) with the least w > 0. Lines, and likewise equations, are a reduced echelon
basis (the extra entry is never a pivot) with the first nonzero entry positive; all
other rows are 0 in its pivot columns.
Computed side: pivots are taken from the first coordinate on, and the basis is listed
from the last pivot to the first; the other rows are sorted as tuples, the extra entry
last, vertices and rays in one list. It depends only on the polyhedron, never on how it
was given.
Typed side: pivots are taken from the last coordinate backwards, and the basis is listed
in that order. The same rows for the same polyhedron, but their order also depends on the
redundant rows typed (not on the order or scaling in which rows are typed). All typed
rows, for inequalities 1 >= 0 too, are sorted before they are made 0 in the pivot
columns, and repetitions go. Then from the front: a redundant row is replaced by the
last row of the list, which gets one shorter, and the same place is looked at again;
1 >= 0 goes last, without moving the others.

Floats: the typed side keeps the user's numbers and order, only redundant rows go;
vertices have w = 1.0 and rays come before them. The computed side is sorted, by nine
digits first. Inequalities and rays computed have smallest nonzero entry 1.0, equations
and lines 1.0 at their pivot, listed from the lowest pivot up. The numbers of rows and
which vertex lies on which facet do not depend on the order typed, unless points miss a
common plane by about the tolerance below. Not promised: the same lists for the same
polyhedron typed in another way, last digits, and the order of computed rows that agree
in nine digits.

Floats: coordinates are taken from the centre of the box around the polyhedron, in
units of half of its largest width, one unit for all coordinates.  |a.y| <= EPS, for a
and y of largest absolute value 1, counts as 0: the point lies closer to the plane than
about 1e-8 of that unit.  So a body typed with 10 digits keeps its shape, its size does
not matter, and a gap of 1e-7 is still seen.  Between the two the rows are integers
(fixed point), so that only the rounding of the input plays a part.  A result is used
only when every given row holds on every ray up to 4 EPS; else a finer tolerance is
taken, and at last the doubles as exact numbers.
"""
from fractions import Fraction
from math import comb, fsum, gcd
from operator import mul

EPS = 1e-8        # tolerance, in units of the size of the polyhedron
FIRST = 1e-11     # tolerance of the first pass of h_to_v, which only finds the size
NOISE = 2.0 ** -50  # rounding of the typed coordinates, a few units in the last place

ROW = 1 << 64     # with a tolerance, rows and rays are integers of these sizes
RAY = 1 << 200

try:
    _count = int.bit_count
except AttributeError:
    def _count(z):
        return bin(z).count("1")


# ---------------------------------------------------------------- double description

def _primitive(row):
    """The primitive integer row on the same half-line."""
    row = list(row)
    m = 1
    for x in row:
        q = x.denominator
        if q != 1:
            m = m // gcd(m, q) * q
    row = [int(x * m) for x in row]
    g = gcd(*row)
    return tuple([x // g for x in row]) if g > 1 else tuple(row)


def _unit(row):
    """The float row scaled to largest absolute value 1."""
    m = max(map(abs, row))
    return tuple([x / m for x in row]) if m else tuple(row)


def _fixed(row):
    """The integer row scaled to largest absolute value RAY."""
    m = max(map(abs, row)) or 1
    return tuple([x * RAY // m for x in row])


def _most(g, d):
    """The largest number of vertices of a d-polytope with g facets (McMullen;
    Fukuda's lecture, Theorem 7.2)."""
    if g <= d:
        return g + 1
    return comb(g - (d + 1) // 2, d // 2) + comb(g - 1 - d // 2, (d - 1) // 2)


def convert(rows, eqs, n, tol=0):
    """Generators of the cone {y : a.y >= 0 for a in rows, a.y = 0 for a in eqs}.

    Returns (lines, rays, zero, sound). zero[i] is a bit set, one bit for each ray:
    the rays on which rows[i] vanishes. With tol = 0 rows are primitive integer
    tuples. With tol > 0 they are integer tuples of largest absolute value ROW, |a.y| <= tol
    (for a and y of largest absolute value 1) counts as 0, lines and rays have largest
    absolute value RAY, and sound tells whether every given row holds on every ray (up to 4 tol).
    """
    norm = _fixed if tol else _primitive
    one = RAY if tol else 1
    tol = int(tol * ROW) * RAY
    lines = [tuple([one if i == j else 0 for j in range(n)]) for i in range(n)]
    rays = []
    sets = []           # for each ray: the inserted rows vanishing on it
    bit_of = {}         # row number -> its bit in sets

    # Rows that do not vanish on the lines: each one uses up a line.
    for source, two_sided in ((eqs, True), (rows, False)):
        todo = list(range(len(source)))
        while lines and todo:
            best = 0
            if tol:
                for i in todo:
                    a = source[i]
                    for k, y in enumerate(lines):
                        v = abs(sum(map(mul, a, y)))
                        if v > best:
                            best, at, where = v, i, k
                if best <= tol:
                    break
                todo.remove(at)
            else:
                at = todo.pop(0)
                for k, y in enumerate(lines):
                    best = sum(map(mul, source[at], y))
                    if best:
                        where = k
                        break
                if not best:
                    continue
            a = source[at]
            pivot = lines.pop(where)
            p = sum(map(mul, a, pivot))
            if p < 0:
                p = -p
                pivot = tuple([-x for x in pivot])
            for group in (lines, rays):
                for k, y in enumerate(group):
                    v = sum(map(mul, a, y))
                    if v:
                        group[k] = norm([p * s - v * t for s, t in zip(y, pivot)])
            if not two_sided:
                bit = 1 << len(bit_of)
                bit_of[at] = len(bit_of)
                sets = [z | bit for z in sets]
                sets.append(bit - 1)
                rays.append(pivot)

    rank = len(rays)
    # In exact work every equation vanishes now, as it does up to tol otherwise.
    for i, a in enumerate(rows):
        if i in bit_of:
            continue
        values = [sum(map(mul, a, y)) for y in rays]
        if not values or min(values) >= -tol:
            continue            # cuts nothing off
        bit = 1 << len(bit_of)
        bit_of[i] = len(bit_of)
        plus = [k for k, v in enumerate(values) if v > tol]
        minus = [k for k, v in enumerate(values) if v < -tol]
        new_rays = []
        new_sets = []
        if plus:
            far = [(sets[k], k, _count(sets[k]) == rank - 1) for k in minus]
            need = rank - 2
            for p in plus:
                zp = sets[p]
                vp = values[p]
                yp = rays[p]
                simple = _count(zp) == rank - 1
                for zq, q, simple_q in far:
                    z = zp & zq
                    if _count(z) < need:
                        continue
                    if not (simple or simple_q):
                        hits = 0
                        for other in sets:
                            if other & z == z:
                                hits += 1
                                if hits > 2:
                                    break
                        if hits > 2:
                            continue
                    vq = values[q]
                    new_rays.append(norm([vp * t - vq * s for s, t in zip(yp, rays[q])]))
                    new_sets.append(z | bit)
        keep = [k for k, v in enumerate(values) if v >= -tol]
        sets = [sets[k] if values[k] > tol else sets[k] | bit for k in keep] + new_sets
        rays = [rays[k] for k in keep] + new_rays
        if tol and len(rays) > _most(len(bit_of), rank - 1):
            return lines, rays, [], False       # too many: the zeros contradict each other

    zero = []
    sound = True
    for i, a in enumerate(rows):
        b = bit_of.get(i)
        if tol:
            values = [sum(map(mul, a, y)) for y in rays]
            if values and min(values) < -4 * tol:
                sound = False
            if b is None:
                marks = ["1" if v <= tol else "0" for v in values]
            else:
                marks = ["1" if v <= tol or z >> b & 1 else "0" for v, z in zip(values, sets)]
        elif b is None:
            marks = ["0" if sum(map(mul, a, y)) else "1" for y in rays]
        else:
            marks = ["1" if z >> b & 1 else "0" for z in sets]
        zero.append(int("".join(marks), 2) if marks else 0)
    return lines, rays, zero, sound


def maximal(sets):
    """The members of a collection of bit sets that lie in no other member."""
    kept = []
    for z in sorted(set(sets), key=_count, reverse=True):
        for other in kept:
            if z & other == z:
                break
        else:
            kept.append(z)
    return set(kept)


# ---------------------------------------------------------------- order

def arrange(rows, keep=None):
    """All ordering of vertices, rays and inequalities.

    Computed side (keep is None): sorted. Given side: rows come in the order found
    in Sage's answers before anything is removed; a row not in keep is overwritten
    by the last one, and its place is looked at again.
    """
    if keep is None:
        return sorted(rows)
    rows = list(rows)
    i = 0
    while i < len(rows):
        if rows[i] in keep:
            i += 1
        else:
            last = rows.pop()
            if i < len(rows):
                rows[i] = last
    return rows


# ---------------------------------------------------------------- exact elimination

def echelon(rows, columns):
    """Reduced echelon basis as (pivot column, primitive row), pivots in this order."""
    rows = list(rows)
    basis = []
    for c in columns:
        for k, r in enumerate(rows):
            if r[c]:
                break
        else:
            continue
        pivot = [(c, rows.pop(k))]
        rows = [r for r in (reduce_row(r, pivot) for r in rows) if any(r)]
        basis = [(q, reduce_row(r, pivot)) for q, r in basis] + pivot
    out = []
    for c, r in basis:
        for x in r:
            if x:
                break
        out.append((c, r if x > 0 else tuple([-y for y in r])))
    return out


def reduce_row(row, basis):
    """The row, times a positive number, made zero in the pivot columns."""
    for c, b in basis:
        v = row[c]
        if v:
            p = b[c]
            if p < 0:
                p, v = -p, -v
            row = _primitive([p * x - v * y for x, y in zip(row, b)])
    return row


def _given(rows, zero, count, two_sided, dim):
    """Minimal description of the given side: (two-sided rows, other rows)."""
    full = (1 << count) - 1
    basis = echelon(two_sided + [r for r, z in zip(rows, zero) if z == full],
                    range(dim - 1, -1, -1))
    top = maximal([z for z in zero if z != full])
    order = []
    keep = set()
    seen = set()
    for r, z in zip(rows, zero):
        if z == full:
            continue
        r = reduce_row(r, basis)
        if r not in seen:
            seen.add(r)
            order.append(r)
            if z in top:
                keep.add(r)
    return [r for c, r in basis], arrange(order, keep)


def _computed(lines, rays, dim):
    """Normal form of the computed side: (two-sided rows, other rows)."""
    basis = echelon(lines, range(dim))
    return [r for c, r in reversed(basis)], arrange([reduce_row(r, basis) for r in rays])


def _is_float(*groups):
    return any(isinstance(x, float) for g in groups for r in g for x in r)


def v_to_h(points, rays, lines, dim):
    """(eqs, ieqs, lines, gens) of the hull of points, rays and lines."""
    if _is_float(points, rays, lines):
        return _v_to_h_float(points, rays, lines, dim)
    two = [_primitive(tuple(r) + (0,)) for r in lines if any(r)]
    rows = {_primitive(tuple(p) + (1,)) for p in points}
    rows.update([_primitive(tuple(r) + (0,)) for r in rays if any(r)])
    rows = sorted(rows)
    out_lines, out_rays, zero, _ = convert(rows, two, dim + 1)
    lines, gens = _given(rows, zero, len(out_rays), two, dim)
    eqs, ieqs = _computed(out_lines, out_rays, dim)
    return eqs, [r for r in ieqs if any(r[:dim])], lines, gens


def h_to_v(ieqs, eqns, dim):
    """(eqs, ieqs, lines, gens) of {x : ieqs >= 0, eqns = 0}, or None if empty."""
    if _is_float(ieqs, eqns):
        return _h_to_v_float(ieqs, eqns, dim)
    unit = (0,) * dim + (1,)
    two = [_primitive(tuple(r[1:]) + (r[0],)) for r in eqns if any(r)]
    rows = {_primitive(tuple(r[1:]) + (r[0],)) for r in ieqs if any(r)}
    rows.add(unit)
    rows = sorted(rows)
    out_lines, out_rays, zero, _ = convert(rows, two, dim + 1)
    if not any([y[dim] for y in out_rays]):
        return None
    eqs, ieqs = _given(rows, zero, len(out_rays), two, dim)
    lines, gens = _computed(out_lines, out_rays, dim)
    return eqs, [r for r in ieqs if r != unit], lines, gens


# ---------------------------------------------------------------- incidence

def incidence(ieqs, gens, dim):
    """For each generator the set of numbers of the inequalities that vanish on it.

    ieqs and gens as v_to_h or h_to_v return them. Floats: an inequality vanishes on a
    vertex when that is closer to its plane than 4 EPS times half of the largest width
    of the vertices (more, if they lie so far out that their rounding is larger), and on
    a ray when a.r is below 4 EPS for a and r of largest absolute value 1."""
    if not _is_float(ieqs, gens):
        return [{i for i, a in enumerate(ieqs) if not sum(map(mul, a, g))} for g in gens]
    points = [g for g in gens if g[dim]]
    size, far = _box(points, dim)[1:]
    limit = 4 * EPS
    if size:
        limit = max(limit, 4 * NOISE * far / size)
    rows = []
    for a in ieqs:
        m = max(map(abs, a[:dim]))
        rows.append(tuple([x / m for x in a]))
    out = []
    for g in gens:
        if g[dim]:
            if len(points) == 1:        # the only vertex lies on every facet
                out.append(set(range(len(ieqs))))
                continue
            top = limit * size
        else:
            g = _unit(g)
            top = limit
        out.append({i for i, a in enumerate(rows) if abs(fsum(map(mul, a, g))) <= top})
    return out


# ---------------------------------------------------------------- floats

def _solve(rows, eqs, n, tolerances):
    """convert for float rows of largest absolute value 1, with the first of the
    tolerances whose result passes the check; if none does, exactly.

    Returns (lines, rays, zero, tolerance used)."""
    for tol in tolerances:
        lines, rays, zero, sound = convert(
            [tuple([int(x * ROW) for x in r]) for r in rows],
            [tuple([int(x * ROW) for x in r]) for r in eqs], n, tol)
        if sound:
            break
    else:
        tol = 0.0
        lines, rays, zero, sound = convert([_primitive(map(Fraction, r)) for r in rows],
                                           [_primitive(map(Fraction, r)) for r in eqs], n)
    # ints divide correctly rounded, whatever their size
    return [_unit(r) for r in lines], [_unit(r) for r in rays], zero, tol


def _echelon_float(rows, dim, tol):
    """Like echelon, pivots 1.0, taken from the last coordinate, listed upwards."""
    rows = [_unit(r) for r in rows]
    basis = []
    columns = list(range(dim - 1, -1, -1))
    limit = max(4 * tol, 1e-14)
    while rows and columns:
        for c in columns:
            k = max(range(len(rows)), key=lambda i: abs(rows[i][c]))
            if abs(rows[k][c]) > limit:
                break
        else:
            if not limit:
                break
            limit = 0.0
            continue
        columns.remove(c)
        p = rows.pop(k)
        p = tuple([1.0 if j == c else x / p[c] for j, x in enumerate(p)])
        rows = [_unit(_clear(r, [(c, p)])) for r in rows]
        basis = [(q, _clear(r, [(c, p)])) for q, r in basis] + [(c, p)]
    return sorted(basis)


def _clear(row, basis):
    for c, b in basis:
        v = row[c]
        if v:
            row = tuple([0.0 if j == c else x - v * y
                         for j, (x, y) in enumerate(zip(row, b))])
    return row


def _drop_small(row, dim, tol):
    """Coordinates below tol times the largest one become 0.0."""
    limit = tol * max([abs(x) for x in row[:dim]] or [0.0])
    return tuple([0.0 if abs(x) <= limit else x for x in row[:dim]]) + tuple(row[dim:])


def _least_one(row):
    """Scaled so that the smallest nonzero absolute value is 1."""
    m = min([abs(x) for x in row if x])
    return tuple([x / m + 0.0 for x in row])


def _key(row):
    return [float("%.9g" % x) for x in row]


def _arrange_float(rows):
    """Computed side: sorted, looking at nine digits first."""
    return sorted(rows, key=lambda r: (_key(r), r))


def _independent(rows, wanted, typed):
    """The first `wanted` independent rows, as typed. rows have unit size."""
    out = []
    left = list(enumerate(rows))
    for limit in (1e-6, 1e-12, 0.0):
        basis = []
        out = []
        for i, r in left:
            if len(out) == wanted:
                break
            for c, b in basis:
                r = _clear(r, [(c, b)])
            m = max(map(abs, r))
            if m > limit:
                c = max(range(len(r)), key=lambda j: abs(r[j]))
                basis.append((c, tuple([1.0 if j == c else x / r[c] for j, x in enumerate(r)])))
                out.append(i)
        if len(out) == wanted:
            break
    return [tuple([float(x) + 0.0 for x in typed[i]]) for i in out]


def _rank_float(rows, tol):
    rows = [r for r in rows if any(r)]
    rank = 0
    while rows:
        m, i, c = max([(abs(x), i, c) for i, r in enumerate(rows) for c, x in enumerate(r)])
        if m <= max(4 * tol, 1e-14):
            break
        p = rows.pop(i)
        p = tuple([x / p[c] for x in p])
        rows = [_clear(r, [(c, p)]) for r in rows]
        rank += 1
    return rank


def _given_float(rows, typed, zero, lines, rays, two, two_typed, skip, tol):
    """Given side: (two-sided rows, other rows), the user's numbers in his order."""
    full = (1 << len(rays)) - 1
    top = maximal([z for z in zero if z != full])
    last = {z: i for i, z in enumerate(zero) if z in top}
    implicit = [i for i, z in enumerate(zero) if z == full]
    n = len(rows[0])
    wanted = n - _rank_float(lines + rays, tol) if two or implicit else 0
    both = _independent(two + [rows[i] for i in implicit], wanted,
                        two_typed + [typed[i] for i in implicit])
    dropped = {last[zero[skip]]} if skip is not None and zero[skip] in last else ()
    kept = [i for i in sorted(last.values()) if i not in dropped]
    return both, [tuple([float(x) + 0.0 for x in typed[i]]) for i in kept]


def _box(points, dim):
    """Centre, half of the largest width, and size of the centre."""
    centre = []
    size = 0.0
    for column in list(zip(*points))[:dim]:
        c = min(column) / 2 + max(column) / 2
        centre.append(c)
        size = max(size, max(column) - c, c - min(column))
    return centre, size, max([abs(c) for c in centre] or [0.0])


def _v_to_h_float(points, rays, lines, dim):
    points = [tuple(map(float, p)) for p in points]
    rays = [tuple(map(float, r)) for r in rays if any(r)]
    lines = [tuple(map(float, r)) for r in lines if any(r)]
    centre, size, far = _box(points, dim)
    tol = EPS
    if size <= 1e-12 * far or not size:
        size = far or 1.0       # all points are the same but for rounding
    else:
        tol = max(tol, NOISE * far / size)
    typed = [r + (0.0,) for r in rays] + [p + (1.0,) for p in points]
    rows = [_unit(r) + (0.0,) for r in rays]
    rows += [tuple([(x - c) / size for x, c in zip(p, centre)]) + (1.0,) for p in points]
    two = [_unit(r) + (0.0,) for r in lines]
    order = sorted(range(len(rows)), key=rows.__getitem__)
    out_lines, out_rays, zero, tol = _solve([rows[i] for i in order], two, dim + 1,
                                             (tol, tol * 1e-3))
    back = [0] * len(rows)
    for i, z in zip(order, zero):
        back[i] = z
    lines, gens = _given_float(rows, typed, back, out_lines, out_rays, two,
                               [r + (0.0,) for r in lines], None, tol)

    def place(row):
        # from the box to the user's coordinates, times size
        a = row[:dim]
        parts = [row[dim] * size] + [-x * c for x, c in zip(a, centre)]
        b = fsum(parts)
        top = max(map(abs, a))
        if abs(b) <= max(tol * size * top, 4 * NOISE * max(map(abs, parts))):
            b = 0.0
        return a + (b,)

    basis = _echelon_float(out_lines, dim, tol)
    small = max(tol, 1e-14)
    eqs = []
    for c, r in basis:
        r = place(_drop_small(r, dim, small))
        eqs.append(tuple([x / r[c] + 0.0 for x in r]))
    ieqs = []
    for r in out_rays:
        r = _clear(r, basis)
        top = max([abs(x) for x in r[:dim]] or [0.0])
        if top <= small * abs(r[dim]):
            continue            # 1 >= 0
        ieqs.append(_least_one(place(_drop_small(r, dim, small))))
    return eqs, _arrange_float(ieqs), lines, gens


def _h_to_v_float(ieqs, eqns, dim):
    def read(source, two_sided):
        rows, typed = [], []
        for r in source:
            r = tuple(map(float, r))
            a, b = r[1:], r[0]
            m = max([abs(x) for x in a] or [0.0])
            if m:
                rows.append((tuple([x / m for x in a]), b / m))
                typed.append(a + (b,))
            elif b < 0 or (two_sided and b):
                return None
        return rows, typed

    one, two = read(ieqs, False), read(eqns, True)
    if one is None or two is None:
        return None
    rows, typed = one
    two, two_typed = two
    unit = (0.0,) * dim + (1.0,)

    def solve(centre, size, tolerances):
        def scaled(r):
            a, b = r
            return _unit(tuple([x * size for x in a])
                         + (fsum([b] + [x * c for x, c in zip(a, centre)]),))
        here = [unit] + [scaled(r) for r in rows]
        order = [0] + sorted(range(1, len(here)), key=here.__getitem__)
        both = [scaled(r) for r in two]
        lines, rays, zero, tol = _solve([here[i] for i in order], both, dim + 1, tolerances)
        back = [0] * len(here)
        for i, z in zip(order, zero):
            back[i] = z
        small = max(tol, 1e-14)
        points = [tuple([c + size * (x / y[dim]) for x, c in zip(y, centre)])
                  for y in rays if y[dim] > small]
        return points, lines, rays, back, both, here, small

    # First pass: where the polyhedron is, and how large.
    offsets = sorted([abs(b) for a, b in rows + two if b])
    guess = offsets[len(offsets) // 2] if offsets else 1.0
    origin = [0.0] * dim
    points = solve(origin, guess, (FIRST, EPS))[0]
    if not points:
        points = solve(origin, guess, (EPS,))[0]
        if not points:
            return None
    centre, size, far = _box(points, dim)
    if size <= EPS * far or not size:
        size = far or guess
    tol = max(EPS, NOISE * far / size)
    points, lines, rays, zero, both, here, small = solve(centre, size, (tol, tol * 1e-3))
    if not points:
        return None
    eqs, out = _given_float(here, [unit] + typed, zero, lines, rays, both, two_typed, 0, small)

    basis = _echelon_float([r[:dim] + (0.0,) for r in lines], dim, small)
    basis = [(c, _drop_small(r, dim, small)) for c, r in basis]
    gens = []
    for y in rays:
        if y[dim] <= small:
            y = _drop_small(_clear(y[:dim] + (0.0,), basis), dim, small)
            if any(y):
                gens.append(_least_one(y))
    for x in points:
        y = _clear(x + (0.0,), basis)[:dim]
        limit = max(small * size, 4 * NOISE * max([far] + [abs(t) for t in x]))
        gens.append(tuple([0.0 if abs(t) <= limit else t for t in y]) + (1.0,))
    return eqs, out, [tuple([x + 0.0 for x in r]) for c, r in basis], _arrange_float(gens)
