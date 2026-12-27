"""Polyhedra: from generators to inequalities and back.

Rewritten from public sources: K. Fukuda, Lecture: Polyhedral Computation (2015),
sections 3.5, 3.6, 7.1 and 9.1 (double description method, Lemma 9.1, lexmin order);
R.-J. Jing, M. Moreno Maza, D. Talaashrafi, arXiv 1811.01510v2, section 2.2.1
(adjacent rays, Proposition 1, Lemma 12); H. Le Verge, INRIA report 1662 (1992),
sections 2-6; V. Kaibel, M. E. Pfetsch, arXiv math/0106043v2 (2002), section 2.1
(faces from incidences); the prose of the Sage manual (Polyhedra)
and printed answers of Sage 10.10.

Rows are homogeneous with the extra entry last: a point v is (v, 1), a ray (r, 0),
an inequality a.x + b >= 0 is (a, b). Entries are ints and Fractions (exact), or
floats (with a tolerance).

v_to_h(points, rays, lines, dim) and h_to_v(ieqs, eqns, dim) return
(eqs, ieqs, lines, gens, on); h_to_v returns None for the empty polyhedron. on[k] is
the set of numbers of the ieqs that vanish on gens[k].
Over floats, sign(row, gen, scale) is the one test for membership, with
scale = scale_of(lines, gens, dim) of the polyhedron the row belongs to.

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

Floats, form of the result. The typed side keeps the user's numbers and order, only
redundant rows go; vertices have w = 1.0 and rays come before them. The computed side is
sorted, by nine digits first. Inequalities and rays computed have smallest nonzero entry
1.0, equations and lines 1.0 at their pivot, listed from the lowest pivot up. Not
promised: the same lists for the same polyhedron typed in another way, last digits, and
the order of computed rows that agree in nine digits.

Floats, what is decided and how.
1. Short numbers are what was typed. If the entries are decimals of few digits (after
   moving the first point to 0 and taking out a common factor, integers up to SHORT),
   the work is exact, on these decimals: integers written as floats, 0.1, 2.75.
2. Otherwise the doubles are taken as they are, without rounding, and each is allowed an
   error of NOISE times itself, for the coordinates of points NOISE times the largest one
   in that column. Dimension, equations, lines and emptiness depend on that alone: an
   inequality counts as an equation, or as contradicting others, only if a positive
   combination of such inequalities is 0 up to these errors (_only_noise), or if the
   exact work on the doubles says so. Rows computed for two bodies with a common facet
   differ by more than the last place, so of such inequalities only as many become
   equations as the generators leave room for (dimension + 1 - rank); the others say
   nothing more. Neither does a row that the equations have made smaller than its own
   error everywhere on the body. An entry becomes 0 only if no typed row notices
   more of it than its own error (_tidy).
3. Which generators lie on which inequality is decided once, in the conversion, in units
   of half the width of the polyhedron (its vertices modulo lines, each coordinate for
   itself; a power of 2, so the real tolerance is up to twice as large), where
   |a.y| <= tol counts as 0. (No unit is smaller than FAR times the coordinates, whose
   errors would drown the tolerance. For inequalities the units are found by trial runs,
   from the distances at which the rows cut the axes.) The candidates, in this order: double description with tol
   EPS and 1e-9, but not if a value lies between tol and GAP tol, as then the tolerance
   would cut through a cluster; corners: the tolerances COARSE only find out where about
   the vertices are, each is moved to a true corner of the rows nearby, corners still
   missing on some facet are added, and the incidences are read off at them; then the
   finer LEVELS. The first is taken that passes the check below and for which, as
   printed, by `sign`, every typed and computed row holds on every typed and computed
   generator, those left out as redundant too, and is 0 where they are incident. If
   there is none, the doubles are taken as exact numbers, without any tolerance.
4. The check. If no value came within tol of 0 but by construction, all signs were
   right, and the result is the exact one. Otherwise the lattice of closed sets of the
   incidences is built (for the cone over the polyhedron, so that rays are covered) and
   must be graded of the right length, with the generators as its lowest and the facets
   as its highest proper elements; every interval of length 2 has 4 elements, every
   one of length 3 is a single polygon, Euler's relation holds below and above each
   face, the facets are connected through ridges, and the generators at infinity form a
   face. Up to dimension 3 this suffices: the lattice is that of a closed connected
   surface with Euler number 2, a sphere, any two faces meet in a face, so its graph is
   planar and 3-connected, and by Steinitz's theorem it belongs to a polytope. (A
   projective map sends the face at infinity there.) From dimension 4 on these
   conditions are necessary, not sufficient: an incidence that satisfies them all, but is
   that of no polytope (there are such spheres from dimension 4 on), would be let
   through; no such result has been seen. The exact work has no such gap.
5. The common part of two bodies (h_to_v with their generators as bodies). Corners
   computed in a few steps miss each other by more than NOISE. So if the common part is
   empty, or if some row is almost 0 on all of it, the work is done once more, where
   each row may be off by TOUCH times the width of the body across that row, the thinner
   one of the two. The result counts only if an inequality has become an equation, that
   is, if they touch. It satisfies each row up to 8 times that allowance. A small or
   thin body is measured by its own width, so it stays; without bodies nothing changes.
6. Several equations, as of flat bodies: those that agree but for rounding are not taken
   for a contradiction, if the result misses no row by more than MISS times its terms.
   How much rounding is put down to them is tried in two steps (_eliminate); the doubles
   as exact numbers, by which such bodies would hardly ever meet, come last.
"""
from fractions import Fraction
from math import comb, frexp, fsum, gcd
from operator import mul, sub

EPS = 1e-8          # tolerance for lying on a facet, in units of half the width
LEVELS = (EPS, 1e-9, 1e-10, 1e-11, 1e-13, 0.0)      # what is tried, one after the other
COARSE = (1e-7, 1e-6, 1e-5, 1e-4)       # and then these, see _corners
GAP = 8             # nothing may lie between a tolerance and this many times it
SLACK = 3e-8        # tolerance of sign: more than what a result may miss by
TOUCH = 5e-11       # of the size of two bodies: gaps up to 2 to 4 times this are touching
MISS = 1e-10        # of its terms: by how much a row may be missed where equations agree
BITS = 50           # NOISE = 2^-50 of a typed double: a few units in its last place
SHORT = 10 ** 8     # integers up to here are exact
FAR = 2.0 ** -24    # least unit beside the distance from 0, whose errors are 2^-50 of it
RAY = 1 << 200      # size of the rays where a tolerance is used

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


def _most(g, d):
    """The largest number of vertices of a d-polytope with g facets (McMullen;
    Fukuda's lecture, Theorem 7.2)."""
    if g <= d:
        return g + 1
    return comb(g - (d + 1) // 2, d // 2) + comb(g - 1 - d // 2, (d - 1) // 2)


def convert(rows, eqs, n):
    """Generators of the cone {y : a.y >= 0 for a in rows, a.y = 0 for a in eqs}.

    Rows are integer tuples. Returns (lines, rays, zero): primitive integer rows, and
    bit k of zero[i] tells whether rows[i] vanishes on rays[k]."""
    lines = [tuple([int(i == j) for j in range(n)]) for i in range(n)]
    rays = []
    sets = []           # for each ray: the inserted rows vanishing on it
    bit_of = {}         # row number -> its bit in sets

    # Rows that do not vanish on the lines: each one uses up a line.
    for source, two_sided in ((eqs, True), (rows, False)):
        for at, a in enumerate(source):
            for where, y in enumerate(lines):
                p = sum(map(mul, a, y))
                if p:
                    break
            else:
                continue
            pivot = lines.pop(where)
            if p < 0:
                p = -p
                pivot = tuple([-x for x in pivot])
            for group in (lines, rays):
                for k, y in enumerate(group):
                    v = sum(map(mul, a, y))
                    if v:
                        group[k] = _primitive([p * s - v * t for s, t in zip(y, pivot)])
            if not two_sided:
                bit = 1 << len(bit_of)
                bit_of[at] = len(bit_of)
                sets = [z | bit for z in sets]
                sets.append(bit - 1)
                rays.append(pivot)

    rank = len(rays)
    # Every equation vanishes on what is left.
    for i, a in enumerate(rows):
        if i in bit_of:
            continue
        values = [sum(map(mul, a, y)) for y in rays]
        if not values or min(values) >= 0:
            continue            # cuts nothing off
        bit = 1 << len(bit_of)
        bit_of[i] = len(bit_of)
        rays, sets = _cut(rays, sets, values, 0, bit, rank, _primitive, True)

    zero = []
    for i, a in enumerate(rows):
        b = bit_of.get(i)
        if b is None:
            marks = ["0" if sum(map(mul, a, y)) else "1" for y in rays]
        else:
            marks = ["1" if z >> b & 1 else "0" for z in sets]
        zero.append(int("".join(marks[::-1]), 2) if marks else 0)
    return lines, rays, zero


def _cut(rays, sets, values, tol, bit, rank, norm, sure):
    """The step of the double description method: the rays, and the rows vanishing on
    them, after a new row (its bit, its values on the rays) is put in. Values up to tol
    count as 0. sure: rank - 1 rows that vanish on one ray only are independent."""
    plus = [k for k, v in enumerate(values) if v > tol]
    minus = [k for k, v in enumerate(values) if v < -tol]
    new_rays = []
    new_sets = []
    if plus:
        far = [(sets[k], k, sure and _count(sets[k]) == rank - 1) for k in minus]
        need = rank - 2
        for p in plus:
            zp = sets[p]
            vp = values[p]
            yp = rays[p]
            simple = sure and _count(zp) == rank - 1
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
    return [rays[k] for k in keep] + new_rays, sets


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
    """(eqs, ieqs, lines, gens, on) of the hull of points, rays and lines."""
    if _is_float(points, rays, lines):
        return _v_to_h_float(points, rays, lines, dim)
    two = [_primitive(tuple(r) + (0,)) for r in lines if any(r)]
    rows = {_primitive(tuple(p) + (1,)) for p in points}
    rows.update([_primitive(tuple(r) + (0,)) for r in rays if any(r)])
    rows = sorted(rows)
    out_lines, out_rays, zero = convert(rows, two, dim + 1)
    lines, gens = _given(rows, zero, len(out_rays), two, dim)
    eqs, ieqs = _computed(out_lines, out_rays, dim)
    ieqs = [r for r in ieqs if any(r[:dim])]
    return eqs, ieqs, lines, gens, incidence(ieqs, gens, dim)


def h_to_v(ieqs, eqns, dim, bodies=None):
    """(eqs, ieqs, lines, gens, on) of {x : ieqs >= 0, eqns = 0}, or None if empty.

    bodies: for the common part of two bodies over floats, whose rows these are together,
    their two lists gens. Then a gap or an overlap of about TOUCH times their size counts as
    touching. Exact entries: no difference."""
    if _is_float(ieqs, eqns):
        return _h_to_v_float(ieqs, eqns, dim, bodies)
    unit = (0,) * dim + (1,)
    two = [_primitive(tuple(r[1:]) + (r[0],)) for r in eqns if any(r)]
    rows = {_primitive(tuple(r[1:]) + (r[0],)) for r in ieqs if any(r)}
    rows.add(unit)
    rows = sorted(rows)
    out_lines, out_rays, zero = convert(rows, two, dim + 1)
    if not any([y[dim] for y in out_rays]):
        return None
    eqs, ieqs = _given(rows, zero, len(out_rays), two, dim)
    lines, gens = _computed(out_lines, out_rays, dim)
    ieqs = [r for r in ieqs if r != unit]
    return eqs, ieqs, lines, gens, incidence(ieqs, gens, dim)


# ---------------------------------------------------------------- incidence

def incidence(ieqs, gens, dim):
    """For each generator the set of numbers of the inequalities that vanish on it.
    Exact rows only: over floats take what v_to_h and h_to_v return."""
    return [{i for i, a in enumerate(ieqs) if not sum(map(mul, a, g))} for g in gens]


# ---------------------------------------------------------------- floats: membership

def _reduce_point(p, basis):
    for c, l in basis:
        f = p[c] / l[c]
        if f:
            p = [0.0 if j == c else x - f * y for j, (x, y) in enumerate(zip(p, l))]
    return p


def scale_of(lines, gens, dim):
    """What `sign` needs of a polyhedron over floats: half the width of its vertices in
    each coordinate, after moving them along the lines to 0 in one coordinate a line."""
    basis = []
    for l in lines:
        l = _reduce_point(list(map(float, l[:dim])), basis)
        c = max(range(dim), key=lambda j: abs(l[j]))
        if l[c]:
            basis.append((c, l))
    points = [_reduce_point(g[:dim], basis) if basis else g for g in gens if g[dim]]
    if len(points) < 2:
        return (0.0,) * dim
    return tuple([max(x) / 2 - min(x) / 2 for x in list(zip(*points))[:dim]])


def _slack(row, scale):
    """(by how much a.x + b may miss 0 on the body, widths for rays, |a| in these)."""
    top = max(scale, default=0.0)
    at_point = SLACK * fsum([abs(a) * w for a, w in zip(row, scale)])
    # A coordinate in which the body is flat has no unit of its own.
    units = [w or top or 1.0 for w in scale]
    return at_point, units, fsum([abs(a) * w for a, w in zip(row, units)])


def sign(row, gen, scale):
    """-1, 0 or 1: the sign of row.gen, 0 within the tolerance.

    row is an inequality or equation (a, b), gen a point (x, 1) or a ray (r, 0), scale
    what scale_of gave for the polyhedron. On points it is 0 up to SLACK times
    the sum of |a_i| scale_i, about 1e-7 of the size of the body and less, or up to four
    times NOISE of the sum of |a_i x_i| and |b|. On rays SLACK is relative to |a| |r|,
    both in these units and without them. Positive factors of row or ray don't matter."""
    m = max(map(abs, row), default=0.0)
    if m > 1e90 or 0.0 < m < 1e-90:
        row = [x / m for x in row]
    m = max(map(abs, gen))
    if m > 1e90 or 0.0 < m < 1e-90:
        gen = [x / m for x in gen]
    terms = list(map(mul, row, gen))
    v = fsum(terms)
    noise = fsum(map(abs, terms)) * 2.0 ** (2 - BITS)
    if abs(v) <= noise:
        return 0
    at_point, units, size = _slack(row, scale)
    if gen[-1]:
        limit = at_point * gen[-1]
    else:
        longest = size * max([abs(r) / w for r, w in zip(gen, units)])
        limit = max(min(SLACK * longest, SLACK * max(map(abs, row[:-1])) * max(map(abs, gen))),
                    longest * 2.0 ** (2 - BITS))
    return 0 if abs(v) <= limit else 1 if v > 0 else -1


def _all_hold(rows, gens, scale, two_sided, slack=None):
    """Whether sign(row, gen, scale) >= 0 (== 0 if two_sided) for all of these; slack:
    by how much each row may miss that on points, or one number, times its terms."""
    for k, row in enumerate(rows):
        limit = _slack(row, scale)[0]
        for g in gens:
            v = sum(map(mul, row, g))
            if two_sided or not v >= 0.0:
                if g[-1] and -limit <= v <= limit:
                    continue
                s = sign(row, g, scale)
                if s < 0 or (two_sided and s):
                    if not (slack and g[-1] and abs(v) <= (
                            slack[k] * g[-1] if isinstance(slack, list) else
                            slack * fsum([abs(a * x) for a, x in zip(row, g)]))):
                        return False
    return True


# ---------------------------------------------------------------- floats: the check

def _transpose(sets, size):
    out = [0] * size
    for k, z in enumerate(sets):
        bit = 1 << k
        while z:
            low = z & -z
            out[low.bit_length() - 1] |= bit
            z ^= low
    return out


def _members(z):
    out = []
    while z:
        low = z & -z
        out.append(low.bit_length() - 1)
        z ^= low
    return out


def _connected(parts):
    """Whether these bit sets hang together through common members."""
    reached = parts[0]
    left = parts[1:]
    while left:
        rest = []
        for z in left:
            if z & reached:
                reached |= z
            else:
                rest.append(z)
        if len(rest) == len(left):
            return False
        left = rest
    return True


def is_polyhedral(sets, size, n, infinite):
    """The check of the docstring. sets[k]: the facets (numbers below size) that vanish
    on generator k of a pointed cone of dimension n; infinite: the bit set of the
    generators at infinity."""
    count = len(sets)
    if n == 1:
        return count == 1 and not infinite
    if min(count, size) < n:
        return False
    items = _transpose(sets, size)
    if infinite:                    # they must be a face
        common = (1 << size) - 1
        for k in _members(infinite):
            common &= sets[k]
        if not common or infinite != sum([1 << k for k, z in enumerate(sets)
                                          if z & common == common]):
            return False
    if size > count:
        items, size, count = sets, count, size
    # The closed sets, numbered from the bottom up: rank, those covered, those below.
    number = {(1 << count) - 1: 0}
    covers = [0]
    below = [1]
    levels = [1]                    # for each rank the bit set of its members
    current = [((1 << count) - 1, 0)]
    while current:
        above = {}
        for r, inside in current:
            here = 1 << number[r]
            step = {}
            for i, z in enumerate(items):
                if not inside >> i & 1:
                    z &= r
                    step[z] = step.get(z, 0) | 1 << i
            kept = []
            for z in sorted(step, key=_count, reverse=True):
                for other in kept:
                    if z & other == z:
                        break
                else:
                    kept.append(z)
                    old = above.get(z)
                    if old is None:
                        if z in number:
                            return False        # not graded
                        above[z] = [inside | step[z], here]
                    elif old[0] != inside | step[z]:
                        return False
                    else:
                        old[1] |= here
        if not above:
            break
        if len(levels) > n:
            return False
        mask = 0
        current = []
        for z, (inside, under) in above.items():
            k = number[z] = len(covers)
            mask |= 1 << k
            covers.append(under)
            b = 1 << k
            for j in _members(under):
                b |= below[j]
            below.append(b)
            current.append((z, inside))
        levels.append(mask)
    if len(levels) != n + 1 or _count(levels[n]) != 1 or number.get(0) != len(covers) - 1:
        return False
    if _count(levels[1]) != size or _count(levels[n - 1]) != count:
        return False                # not every one is a facet or an extreme ray
    top = len(covers) - 1
    upper = _transpose(covers, top + 1)
    above = [0] * (top + 1)
    for k in range(top, -1, -1):
        b = 1 << k
        for j in _members(upper[k]):
            b |= above[j]
        above[k] = b
    for rank in range(n + 1):
        for g in _members(levels[rank]):
            for part, skip in ((below[g], rank == 0), (above[g], rank == n)):
                if not skip and sum([-_count(part & m) if r & 1 else _count(part & m)
                                     for r, m in enumerate(levels)]):
                    return False
            if rank < 2:
                continue
            under = _members(covers[g])
            one = two = 0
            for f in under:
                z = covers[f]
                if two & z:
                    return False
                two |= one & z
                one |= z
            if one != two:
                return False
            if rank > 2 and len(under) > 5:
                for e in _members(below[g] & levels[rank - 3]):
                    parts = [covers[f] & above[e] for f in under if below[f] >> e & 1]
                    if len(parts) > 5 and not _connected(parts):
                        return False
    return _connected([covers[f] for f in _members(covers[top])])


# ---------------------------------------------------------------- floats: conversion

def _fixed(row):
    """The integer row scaled to largest absolute value RAY."""
    m = max(map(abs, row)) or 1
    return tuple([x * RAY // m for x in row])


def _tolerant(rows, first, n, limits):
    """convert for a pointed cone of full dimension, |a.y| <= limits[i] counting as 0
    for rays y of size 1; first: numbers of n independent rows.

    Returns (rays, zero, clear, close), or None if the zeros contradict each other; clear:
    no value came within the limit of 0 but by construction; close: a value that doesn't
    count as 0 is less than GAP limits."""
    lines = [tuple([RAY if i == j else 0 for j in range(n)]) for i in range(n)]
    rays = []
    sets = []
    bit_of = {}
    for at in first:
        a = rows[at]
        values = [sum(map(mul, a, y)) for y in lines]
        where = max(range(len(lines)), key=lambda k: abs(values[k]))
        p = values.pop(where)
        pivot = lines.pop(where)
        if not p:
            return None
        if p < 0:
            p = -p
            pivot = tuple([-x for x in pivot])
        lines = [_fixed([p * s - v * t for s, t in zip(y, pivot)]) if v else y
                 for v, y in zip(values, lines)]
        for k, y in enumerate(rays):
            v = sum(map(mul, a, y))
            if v:
                rays[k] = _fixed([p * s - v * t for s, t in zip(y, pivot)])
        bit = 1 << len(bit_of)
        bit_of[at] = len(bit_of)
        sets = [z | bit for z in sets] + [bit - 1]
        rays.append(pivot)
    clear = True
    for i, a in enumerate(rows):
        if i in bit_of:
            continue
        values = [sum(map(mul, a, y)) for y in rays]
        tol = limits[i] * RAY
        if not values or min(values) >= -tol:
            continue
        for v in values:
            if -tol <= v <= tol:
                clear = False
                break
        bit = 1 << len(bit_of)
        bit_of[i] = len(bit_of)
        rays, sets = _cut(rays, sets, values, tol, bit, n, _fixed, clear)
        if not clear:
            # Rays that came out twice, or on fewer rows than another one, are one ray.
            one = dict(zip(sets, rays))
            good = maximal(one)
            if len(good) < len(rays):
                sets = [z for z in one if z in good]
                rays = [one[z] for z in sets]
        if n > 1 and len(rays) > _most(len(bit_of), n - 1):
            return None
    zero = []
    close = False
    for i, a in enumerate(rows):
        b = bit_of.get(i)
        tol = limits[i] * RAY
        wide = GAP * tol
        z = 0
        for k, y in enumerate(rays):
            v = sum(map(mul, a, y))
            known = b is not None and sets[k] >> b & 1
            if v <= tol or known:
                if v < -2 * tol or v > 2 * tol:
                    return None
                z |= 1 << k
                if not known:
                    clear = False
            elif v < wide:
                close = True
        zero.append(z)
    return rays, zero, clear, close


def _basis(rows, numbers, n, least):
    """n - 1 of these rows, independent, chosen by complete pivoting; fewer if a pivot
    is below least."""
    work = [(i, list(rows[i])) for i in numbers]
    free = list(range(n))
    chosen = []
    for _ in range(n - 1):
        best = 0.0
        for k, (i, r) in enumerate(work):
            for j in free:
                v = abs(r[j])
                if v > best:
                    best, at, c = v, k, j
        if best < least:
            break
        i, pivot = work.pop(at)
        free.remove(c)
        chosen.append(i)
        for k, r in work:
            f = r[c] / pivot[c]
            if f:
                for j in free:
                    r[j] -= f * pivot[j]
    return chosen


def _inverse(rows):
    """The columns of the inverse of a square matrix of doubles; None if singular."""
    n = len(rows)
    table = [list(r) + [float(k == j) for j in range(n)] for k, r in enumerate(rows)]
    for c in range(n):
        k = max(range(c, n), key=lambda i: abs(table[i][c]))
        p = table[k][c]
        if abs(p) < 1e-14:
            return None
        table[c], table[k] = table[k], table[c]
        table[c] = [x / p for x in table[c]]
        for i in range(n):
            f = table[i][c]
            if i != c and f:
                table[i] = [x - f * t for x, t in zip(table[i], table[c])]
    return list(zip(*table))[n:]


def _lowest(rows, noise, numbers, start, n):
    """The ray near start at which the sum of n - 1 well-chosen ones of the numbered rows
    is least, while all rows are >= 0: dual simplex method. None if that fails."""
    chosen = _basis(rows, numbers, n, 1e-9)
    if len(chosen) < n - 1:
        return None
    cost = [1.0] * (n - 1)
    for _ in range(100):
        columns = _inverse([rows[i] for i in chosen] + [start])
        if columns is None:
            return None
        y = columns[n - 1]
        worst = 0.0
        for i, a in enumerate(rows):
            v = sum(map(mul, a, y)) / noise[i]
            if v < worst and i not in chosen:
                worst, at = v, i
        if worst >= -4.0:
            return y
        ways = [sum(map(mul, rows[at], q)) for q in columns[:n - 1]]
        out = [(cost[k] / x, -x, k) for k, x in enumerate(ways) if x > 1e-9]
        if not out:
            return None
        ratio, x, k = min(out)
        cost = [max(c - ratio * x, 0.0) for c, x in zip(cost, ways)]
        cost[k] = ratio
        chosen[k] = at
    return None


def _steady(rows, noise, y, start, n, tol):
    """The corner y again, from better chosen rows. Rows that are nearly dependent leave
    it room to slide by more than noise; so it is also taken where one more row, nearly 0
    at y, meets the well-conditioned ones. The try on which most rows vanish up to tol
    (or noise) and none is negative."""
    noise = [max(tol, 8 * e) for e in noise]
    values = [(sum(map(mul, a, y)), i) for i, a in enumerate(rows)]
    zeros = [i for v, i in values if v <= noise[i]]
    tries = []
    for limit in (1e-13, 1e-12, 1e-11, 1e-10, 1e-9, 1e-8, 1e-7):
        tries.append(_basis(rows, [i for v, i in values if v <= limit], n, 1e-9))
    good = _basis(rows, zeros, n, 1e-4)
    if len(good) == n - 2:
        tries += [good + [i] for v, i in values if v <= 1e-6 and i not in zeros]
    most, best = len(zeros), y
    done = []
    for chosen in tries:
        if len(chosen) < n - 1 or chosen in done:
            continue
        done.append(chosen)
        columns = _inverse([rows[i] for i in chosen] + [start])
        if columns is None:
            continue
        other = columns[n - 1]
        count = 0
        for a, e in zip(rows, noise):
            v = sum(map(mul, a, other))
            if v < -e:
                break
            count += v <= e
        else:
            if count > most:
                most, best = count, other
    return best


def _corners(rows, noise, got, n):
    """The rays of got, a result of _tolerant, each moved to a corner of all the rows
    nearby: (corner, ray). Nearly parallel rows may have spoilt them, or, if the tolerance
    was coarse, been taken for one. rows are doubles of size 1."""
    rays, zero = got[:2]
    out = []
    for start, z in zip(rays, _transpose(zero, len(rays))):
        start = [x / RAY for x in start]
        y = _lowest(rows, noise, _members(z), start, n)
        if y is not None:
            out.append((y, start))
    return out


def _proposal(rows, noise, corners, n, tol, found):
    """The incidences read off at these corners. This is right if it passes the check,
    which it won't if corners are missing. found: what an earlier call has seen, bit set
    of the rows -> (corner, whether another row is near); it grows. Returns (rays, zero,
    False, close) as _tolerant."""
    limits = [max(tol, 16 * e) for e in noise]

    def seen(y):
        m = max(map(abs, y))
        y = [x / m for x in y]
        z = 0
        near = False
        for i, a in enumerate(rows):
            v = sum(map(mul, a, y))
            if v <= limits[i]:
                if v < -limits[i]:
                    return y, None, False
                z |= 1 << i
            elif v < GAP * tol:
                near = True
        return y, z, near
    for y, start in corners:
        first, z, near = seen(y)
        if z is not None and any([z & other == z and max(map(abs, map(sub, first, got[0]))) < 1e-6
                                  for other, got in found.items()]):
            continue
        y, z, near = seen(_steady(rows, noise, y, start, n, tol))
        if z is not None:
            found[z] = y, near
    good = maximal(found)
    rays = [_fixed([int(x * 2.0 ** 100) for x in found[z][0]]) for z in found if z in good]
    return rays, _transpose([z for z in found if z in good], len(rows)), False, \
        any([near for y, near in found.values()])


def _missing(rows, noise, got, n):
    """Corners that got, a result of _proposal, lacks: where the known corners of a facet
    don't span it, another corner is on it and, as a rule, on the facets lacking one too
    that share most corners with it. As _corners."""
    rays, zero = got[:2]
    rays = [[x / RAY for x in r] for r in rays]
    poor = [i for i, z in enumerate(zero)
            if z and len(_basis(rays, _members(z), n, 1e-9)) < n - 1]
    out = []
    done = set()
    for i in poor:
        near = sorted(poor, key=lambda j: -(zero[i] & zero[j]).bit_count())[:3 * n]
        chosen = _basis(rows, near, n, 1e-9)
        if len(chosen) < n - 1 or tuple(sorted(chosen)) in done:
            continue
        done.add(tuple(sorted(chosen)))
        start = list(map(sum, zip(*[rays[k] for k in _members(zero[i])])))
        y = _lowest(rows, noise, chosen, start, n)
        if y is not None:
            out.append((y, start))
    return out


def _attempts(rows, noise, first, n, scout, known):
    """Results for the incidences, one after the other, as (tol, (rays, zero, clear)).
    rows are integers, noise bounds the error of a row on a ray of size 1. known: the
    results of _tolerant so far for the same rows, by tol."""
    tops = [max(map(abs, r)) or 1 for r in rows]

    def run(tol):
        if tol not in known:
            known[tol] = _tolerant(rows, first, n, [max(int(tol * 2.0 ** 60) * m >> 60, e)
                                                    for m, e in zip(tops, noise)])
        return known[tol]

    def fit(got, tol):
        # A tolerance counts only if nothing lies just beyond it.
        return got and got[0] and (got[2] or not tol or not got[3])
    if scout:
        for tol in LEVELS[:1] + COARSE + LEVELS[1:]:
            yield tol, run(tol)
        return
    results = []
    for tol in LEVELS[:2]:
        got = run(tol)
        results.append(got)
        if fit(got, tol):
            yield tol, got
    unit = [[x / m for x in r] for r, m in zip(rows, tops)]
    small = [e / m + 2.0 ** -BITS for e, m in zip(noise, tops)]
    corners = []

    def proposals(known, tol):
        count = 0
        found = {}
        for _ in range(12):
            got = _proposal(unit, small, known, n, tol, found)
            yield got
            if len(got[0]) <= count:
                return
            count = len(got[0])
            known = _missing(unit, small, got, n)
    for tol in COARSE:
        got = run(tol)
        if got and got[0]:
            new = _corners(unit, small, got, n)
            corners += new
            for t in (0.0, 1e-10, 1e-9, EPS):
                for got in proposals(new, t):
                    if fit(got, t):
                        yield tol, got
    for tol in LEVELS[2:]:
        got = run(tol)
        results.append(got)
        if fit(got, tol):
            yield tol, got
    for got in results:
        if got and got[0]:
            corners += _corners(unit, small, got, n)
            for got in proposals(corners, 0.0):
                if got[0]:
                    yield 1.0, got


def _whole(row):
    """The doubles as integers, times one power of 2."""
    pairs = [x.as_integer_ratio() for x in row]
    m = max([q for p, q in pairs], default=1)
    return [p * (m // q) for p, q in pairs]


def _eliminate(two, rows, dim, bits):
    """Solves the two-sided rows for one coordinate each and puts that into the others.

    two and rows hold pairs (row, size) of integer rows; an entry is known up to NOISE
    times its size. Returns (basis, picked, rows, solvable): basis has (column, row),
    each 0 in the other's columns; picked are the numbers of the rows used. A two-sided
    row of which less than 2^-bits of each size is left follows from the others but for
    noise, and is not used; whether it holds the caller has to see at the end."""
    basis = []
    picked = []
    left = dict(enumerate(two))
    solvable = True
    for limit in (20, 33, None):        # well-conditioned ones first, else as typed
        for i in sorted(left):
            row, size = left[i]
            for c, b in basis:
                row, size = _without(row, size, b, c)
            top = max(map(abs, row[:dim]), default=0)
            if not top:
                if abs(row[dim]) << bits > (size[dim] if bits else 0):
                    solvable = False
                del left[i]
                continue
            if limit is not None and top << limit < max(size[:dim]):
                continue
            if bits and basis and all([abs(x) << bits <= s for x, s in zip(row[:dim], size)]):
                del left[i]
                continue
            c = max(range(dim), key=lambda j: abs(row[j]))
            basis = [(q, _without(b[0], b[1], (row, size), c)) for q, b in basis]
            basis.append((c, (row, size)))
            picked.append(i)
            del left[i]
    for c, b in basis:
        rows = [_without(r, s, b, c) for r, s in rows]
    return basis, sorted(picked), rows, solvable


def _without(row, size, other, c):
    """The row made 0 in column c by means of other; what is only noise becomes 0."""
    f = row[c]
    if not f:
        return row, size
    b, e = other
    p = b[c]
    if p < 0:
        p, f = -p, -f
    size = [p * s + abs(f) * t for s, t in zip(size, e)]
    row = [p * x - f * y for x, y in zip(row, b)]
    row = [0 if abs(x) << BITS <= s else x for x, s in zip(row, size)]
    row[c] = size[c] = 0
    g = gcd(*row, *size)
    if g > 1:
        row, size = [x // g for x in row], [x // g for x in size]
    return row, size


def _independent(rows, noise, n):
    """(numbers of a largest set of independent rows, their columns): Gaussian
    elimination with complete pivoting, the last column first. noise bounds the error
    of each entry; what stays below it is 0. Rows have size 1."""
    rows = [list(r) for r in rows]
    noise = [list(r) for r in noise]
    left = list(range(len(rows)))
    free = list(range(n))
    picked = []
    columns = []
    at, c = max(left, key=lambda i: abs(rows[i][n - 1])), n - 1
    while True:
        picked.append(at)
        columns.append(c)
        left.remove(at)
        free.remove(c)
        pivot, error = rows[at], noise[at]
        p = pivot[c]
        best = 0.0
        for i in left:
            r, e = rows[i], noise[i]
            f = r[c] / p
            g = abs(f)
            doubt = (e[c] + g * error[c]) / abs(p) + g * 2.0 ** -52
            if doubt:
                for j in free:
                    r[j] -= f * pivot[j]
                    e[j] += g * error[j] + doubt * abs(pivot[j])
            for j in free:
                v = abs(r[j])
                if v > best and v > 2 * e[j]:
                    best, next_at, next_c = v, i, j
        if not best:
            return picked, columns
        at, c = next_at, next_c


def _solve_kernel(rows, columns, n):
    """For each other column j: (j, the vector that is 1 there, 0 in the rest of them,
    and makes these rows vanish)."""
    out = []
    table = [[Fraction(x) for x in r] for r in rows]
    done = []
    for c in columns:
        k = next(k for k, r in enumerate(table) if r[c])
        p = table.pop(k)
        p = [x / p[c] for x in p]
        table = [[x - r[c] * y for x, y in zip(r, p)] if r[c] else r for r in table]
        done = [(q, [x - r[c] * y for x, y in zip(r, p)] if r[c] else r) for q, r in done]
        done.append((c, p))
    for j in range(n):
        if j not in columns:
            y = [Fraction(int(i == j)) for i in range(n)]
            for c, p in done:
                y[c] = -p[j]
            out.append((j, y))
    return out


def _power(x):
    """The least power of 2 that is at least x > 0, as a Fraction."""
    m, e = frexp(x)
    e -= m == 0.5
    return Fraction(1 << e) if e >= 0 else Fraction(1, 1 << -e)


class _Frame:
    """Units: the point c becomes 0 and w_j the length 1 in coordinate j. In them
    a point (x, h) is ((x - h c) / w, h), and a row (a, b) is (a w, b + a.c)."""

    def __init__(self, centre, width):
        self.c = [Fraction(x) for x in centre]
        self.w = [_power(x) for x in width]

    def point(self, row, size):
        h = row[-1]
        return ([(x - h * c) / w if h else x / w for x, c, w in zip(row, self.c, self.w)] + [h],
                [s / w for s, w in zip(size, self.w)] + [0])

    def row(self, row, size):
        return ([x * w for x, w in zip(row, self.w)] + [row[-1] + sum(map(mul, row, self.c))],
                [s * w for s, w in zip(size, self.w)]
                + [size[-1] + sum([s * abs(c) for s, c in zip(size, self.c)])])

    def row_back(self, y):
        a = [x / w for x, w in zip(y, self.w)]
        return a + [y[-1] - sum(map(mul, a, self.c))]

    def point_back(self, y):
        h = y[-1]
        return [x * w + h * c for x, w, c in zip(y, self.w, self.c)] + [h]


def _integers(row, size):
    """The two rows of dyadic Fractions as integers, by one factor, large enough for
    NOISE times a size to be one, too."""
    m = 1
    for x in row:
        m = max(m, x.denominator)
    for x in size:
        m = max(m, x.denominator)
    top = max(map(abs, row))
    while top and top * m < 1 << 2 * BITS:
        m <<= BITS
    return [int(x * m) for x in row], [int(x * m) for x in size]


def _across(y, base):
    """y less its components along the base: pairs (vector, its square), orthogonal."""
    y = [Fraction(x) for x in y]
    for b, square in base:
        f = sum(map(mul, y, b)) / square
        y = [x - f * t for x, t in zip(y, b)]
    return y


def _only_noise(rows, noise, n):
    """Whether these inequalities alone leave no room for any of them to be positive,
    but for noise. (If rows vanish on a whole cone, a positive combination of such rows
    is 0, so that no others are needed to see it.) Rays are only given up to the lines
    on which all these rows are 0; each is taken as short as it can be, at right angles
    to them, as it notices the rows most then."""
    lines, rays, zero = convert([_primitive(r) for r in rows], [], n)
    base = []
    for y in lines:
        y = _across(y, base)
        base.append((y, sum(map(mul, y, y))))
    rays = [_across(y, base) for y in rays]
    return all([sum(map(mul, a, y)) <= 4 * e * max(map(abs, y)) for y in rays
                for a, e in zip(rows, noise)])


def _box(points, dim):
    """(centre, half the width) in each coordinate; a width of only noise is 0."""
    centre, width = [], []
    for x in list(zip(*points))[:dim]:
        low, high = min(x), max(x)
        centre.append(low / 2 + high / 2)
        w = high / 2 - low / 2
        width.append(w if w > max(abs(low), abs(high)) * 2.0 ** (1 - BITS) else 0.0)
    return centre, width


def _reach(rows, n):
    """For each coordinate the size that the errors of the points go by."""
    return [max([float(Fraction(s[j], r[-1])) for r, s in rows if r[-1]]) for j in range(n)]


def _with_rays(reach, width, rays, before):
    """The width where the body, but for noise, is only as wide as its rays make it.
    reach: the size of the coordinates, whose errors no unit may be small beside;
    before: units to begin with, whose size is kept if there is one vertex only."""
    n = len(width)
    rays = [[abs(float(x)) for x in r[:n]] for r in rays]
    rays = [r for r in rays if any(r)]
    if not rays:
        return width
    if not any(width):                  # one vertex: units in which the rays are alike
        units = [1.0] * n
        for _ in range(4):
            most = [0.0] * n
            for r in rays:
                m = max([x / u for x, u in zip(r, units)])
                most = [max(p, x / m) for p, x in zip(most, r)]
            units = [p or u for p, u in zip(most, units)]
        scale = max([c / u for c, u in zip(reach, units)]) * FAR
        scale = max([scale] + [w / u for w, u in zip(before, units)]) or 1.0
        return [u * scale for u in units]
    out = list(width)
    for r in rays:
        # as long as fits into the width of the other coordinates
        for j, x in enumerate(r):
            t = [w / y for i, (w, y) in enumerate(zip(width, r))
                 if w and y and i != j and w > width[j] * 2.0 ** 20 * x / y]
            if x and t:
                out[j] = max(out[j], min(t) * x)
    return out


def _cone(rows, n, is_row, at_infinity, scout, known):
    """One conversion in given units: yields (lines, rays, zero, implicit, tolerance) for
    finer and finer tolerances; implicit are the rows that are 0 everywhere, zero is then
    the choice of them that are to be equations, with lines and rays None. The caller
    takes the first that suits him, the last one is exact and has to. scout: only the units
    are wanted, so the first result is given without the check, and no exact one.
    known: a dict for _attempts, the same for the same rows only.

    rows: pairs of integer rows (entries, sizes). Vectors are given back as lists
    of numbers, size about 1."""
    tops = [max(map(abs, r)) or 1 for r, s in rows]
    unit = [[x / m for x in r] for (r, s), m in zip(rows, tops)]
    order = sorted(range(len(rows)), key=unit.__getitem__)
    if is_row:                      # 1 >= 0 is the first one
        order.remove(0)
        order.insert(0, 0)
    error = [[x / m * 2.0 ** -BITS for x in rows[i][1]] for i, m in enumerate(tops)]
    first, columns = _independent([unit[i] for i in order], [error[i] for i in order], n)
    lines = []
    keep = sorted(columns)
    if len(keep) < n:
        lines = _solve_kernel([rows[order[k]][0] for k in first], columns, n)
    small = [[rows[i][0][c] for c in keep] for i in order]
    noise = [sum([rows[i][1][c] for c in keep]) + (1 << BITS) - 1 >> BITS for i in order]
    size = len(keep)
    place = {i: k for k, i in enumerate(order)}
    full_of = lambda rays: (1 << len(rays)) - 1

    def wide(y):
        out = [0] * n
        for c, x in zip(keep, y):
            out[c] = x
        return out

    for tol, got in _attempts(small, noise, first, size, scout, known):
        if got is None or not got[0]:
            continue
        rays, zero, clear, close = got
        full = full_of(rays)
        implicit = [k for k, z in enumerate(zero) if z == full]
        if scout:
            if is_row and 0 in implicit:
                continue
            yield (lines, [wide(y) for y in rays], [zero[place[i]] for i in range(len(rows))],
                   [], tol)
            return
        if implicit:
            # Only noise makes an equation out of an inequality.
            if tol not in LEVELS or is_row and 0 in implicit or \
                    not is_row and any([order[k] not in at_infinity for k in implicit]):
                continue
            if all([abs(sum(map(mul, small[k], y))) <= 4 * noise[k] * RAY
                    for k in implicit for y in rays]) and \
                    _only_noise([small[k] for k in implicit], [noise[k] for k in implicit], size):
                # As many equations as the rays leave room for. The other rows are 0 on
                # all rays but for noise; what is left of them must not cut the body.
                rank = len(_basis([[x / RAY for x in y] + [0.0] for y in rays],
                                  range(len(rays)), size + 1, 1e-7))
                needed = _basis([[x / (max(map(abs, r)) or 1) for x in r] + [0.0] for r in small],
                                implicit, size + 1,
                                max([64.0 * noise[k] / max(map(abs, small[k])) for k in implicit]
                                    + [1e-15]))
                if len(needed) < size - rank:
                    continue            # two of them alike: they leave more than the rays
                needed = needed[:size - rank]
                yield None, None, [order[k] for k in needed], [order[k] for k in implicit], tol
            continue
        kinds = maximal(zero)
        facets = sorted(kinds)
        if is_row:
            infinite = zero[0]
        else:
            numbers = {z: k for k, z in enumerate(facets)}
            infinite = 0
            for z, i in zip(zero, order):
                if z in numbers and i in at_infinity:
                    infinite |= 1 << numbers[z]
            if any([numbers.get(z) is not None and infinite >> numbers[z] & 1
                    and i not in at_infinity for z, i in zip(zero, order)]):
                continue            # a point and a ray on the same facets
        if not clear:
            # generators: the rays y for rows, the typed ones for points
            if is_row:
                good = is_polyhedral(_transpose(facets, len(rays)), len(facets), size, infinite)
            else:
                good = is_polyhedral(facets, len(rays), size, infinite)
            if not good:
                continue
        yield lines, [wide(y) for y in rays], [zero[place[i]] for i in range(len(rows))], [], tol
    if scout:
        return
    exact = [_primitive(r) for r in small]
    none, rays, zero = convert(exact, [], size)
    full = full_of(rays)
    implicit = [order[k] for k, z in enumerate(zero) if z == full]
    yield (lines, [wide(y) for y in rays], [zero[place[i]] for i in range(len(rows))],
           implicit, None)


def _tidy(y, rows, frame, kind, keep):
    """y back in the user's coordinates, where an entry that is only noise is 0.

    An entry may go if no row notices more of it than the error of the row allows. rows:
    (absolute entries, sizes), both as doubles divided by the row's largest entry. kind:
    "point", "ray" (or line) or "row"; keep: a column that stays, or None."""
    size = [abs(float(x)) for x in y]
    noise = [sum(map(mul, s, size)) * 2.0 ** -BITS for r, s in rows]

    def unseen(x, j):
        return all([x * r[j] <= e for (r, s), e in zip(rows, noise)])
    if kind == "point":
        y = frame.point_back(y)
        for j, w in enumerate(frame.w):
            if y[j] and unseen(float(abs(y[j]) / w), j):
                y[j] = 0
        return y
    last = len(y) - 1
    y = [0 if x and j != keep and j < last and unseen(float(abs(x)), j) else x
         for j, x in enumerate(y)]
    if kind == "ray":
        return [x * w for x, w in zip(y, frame.w)] + [0]
    y = frame.row_back(y)
    if y[-1] and unseen(float(abs(y[-1])), last):
        y[-1] = 0
    return y


def _short(rows, points):
    """The rows as integers if the typed decimals are short, else None."""
    out = [[Fraction(repr(x)) for x in r] for r in rows]
    if points:
        start = out[points[0]]
        moved = [[x - s for x, s in zip(out[i], start)] for i in points]
        flat = [x for r in moved for x in r]
        if flat and max(map(abs, _primitive(flat))) > SHORT:
            return None
        points = set(points)
        return out if all([max(map(abs, _primitive(r)), default=0) <= SHORT
                           for i, r in enumerate(out) if i not in points]) else None
    return out if all([max(map(abs, _primitive(r)), default=0) <= SHORT for r in out]) else None


def _pivots(basis, dim, exact):
    """Reduced echelon basis, pivots 1, taken from the last coordinate, listed upwards."""
    rows = [list(r) for r in basis]
    out = []
    for limit in (Fraction(1, 10 ** 6), 0):
        for c in range(dim - 1, -1, -1):
            if not rows:
                break
            tops = [max(map(abs, r[:dim])) for r in rows]
            k = max(range(len(rows)), key=lambda i: abs(rows[i][c]) / tops[i])
            if abs(rows[k][c]) <= limit * tops[k]:
                continue
            p = rows.pop(k)
            p = [Fraction(x) / p[c] for x in p]
            rows = [_minus(r, p, c, exact) for r in rows]
            out = [(q, _minus(r, p, c, exact)) for q, r in out] + [(c, p)]
    return sorted(out, key=lambda t: t[0])


def _minus(row, p, c, exact):
    """row made 0 in column c, where p is 1; what is only noise becomes 0,
    unless the numbers are exact."""
    f = row[c]
    if not f:
        return row
    out = []
    for x, y in zip(row, p):
        t = f * y
        z = x - t
        out.append(0 if not exact and abs(z) * (1 << BITS) <= abs(x) + abs(t) else z)
    out[c] = 0
    return out


def _least_one(row):
    """As doubles, scaled so that the smallest nonzero absolute value is 1."""
    m = min([abs(x) for x in row if x])
    if max(map(abs, row)) > m * 10 ** 300:
        m = max(map(abs, row))
    return tuple([_double(x, m) for x in row])


def _double(x, m):
    if isinstance(x, int) and isinstance(m, int):
        return x / m + 0.0
    return float(Fraction(x) / m) + 0.0


def _arrange_float(rows):
    """Order of the computed side: sorted, looking at nine digits first."""
    keys = [([float("%.9g" % x) for x in r], r) for r in rows]
    return sorted(range(len(rows)), key=keys.__getitem__)


def _convert_float(typed, two_typed, dim, is_row, exact=False, near=None, bits=0):
    """Both conversions. typed: rows of doubles, the extra entry last; for inequalities
    (is_row) the first one is 1 >= 0. Returns the typed two-sided rows needed, the other
    typed rows needed, basis and rows of the computed side, and the incidences as pairs
    (typed, computed); None if empty. exact: on the doubles as they are.
    near: what _near gave, by how much each row may be off, and where to begin.
    bits: see _eliminate."""
    points = [] if is_row else [i for i, r in enumerate(typed) if r[dim]]
    drop = dim if not is_row else dim + 1
    entries = [r[:drop] for r in typed + two_typed]
    short = [[Fraction(x) for x in r] for r in entries] if exact else \
        None if near else _short(entries, points)
    two = list(range(len(typed), len(typed) + len(two_typed)))
    if short is not None:
        rows = [tuple(r) + ((r_typed[dim],) if not is_row else ())
                for r, r_typed in zip(short, typed + two_typed)]
        rows = [_primitive([Fraction(x) for x in r]) for r in rows]
        lines, rays, zero = convert(rows[:len(typed)], [rows[i] for i in two], dim + 1)
        full = (1 << len(rays)) - 1
        if is_row and zero[0] == full:
            return None
        both = two + [i for i in range(len(typed)) if zero[i] == full]
        wanted = dim + 1 - len(echelon(lines + rays, range(dim + 1)))
        needed = []
        for i in both:
            if len(needed) == wanted:
                break
            if len(echelon([rows[k] for k in needed + [i]], range(dim + 1))) > len(needed):
                needed.append(i)
        return _finish(typed, two_typed, needed, lines, rays, zero, dim, is_row, True)

    whole = [_whole(r) for r in typed + two_typed]
    pairs = [(r, list(map(abs, r))) for r in whole]
    if is_row:
        pairs[0] = (whole[0], [0] * (dim + 1))
    if near:
        for i, x in enumerate(near[0]):
            whole_row, size = pairs[i]
            j = max(range(dim + 1), key=lambda j: abs(whole_row[j]))
            unit = whole_row[j] / Fraction((typed + two_typed)[i][j])
            pairs[i] = whole_row, size[:dim] + [size[dim] + int(x * unit * 2 ** BITS)]
    if points:
        # Points: the error of a coordinate goes by its largest value in any of them.
        top = tuple([max([abs(typed[i][j]) for i in points]) for j in range(dim)])
        for i in points:
            both = _whole(typed[i] + top)
            pairs[i] = (both[:dim + 1], both[dim + 1:] + [both[dim]])
    extra = []
    noise = []
    while True:
        again = False
        both = two + extra
        others = [i for i in range(len(typed)) if i not in extra and i not in noise]
        basis, picked, rows, solvable = _eliminate([pairs[i] for i in both],
                                                   [pairs[i] for i in others], dim,
                                                   bits)
        if not solvable:
            return None
        gone = {c for c, b in basis}
        free = [j for j in range(dim) if j not in gone] + [dim]
        n = len(free)
        rows = [([r[j] for j in free], [s[j] for j in free]) for r, s in rows]
        # 0 >= a constant: contradictory, if that is more than noise where the body is.
        below = [(r, s) for r, s in rows if is_row and r[-1] < 0 and not any(r[:-1])]
        alive = [k for k, (r, s) in enumerate(rows) if any(r[:-1]) or r[-1] > 0]
        numbers = [others[k] for k in alive]
        rows = [rows[k] for k in alive]
        at_infinity = {k for k, (r, s) in enumerate(rows) if not r[-1]}
        starts, cuts = _first_units(rows, n - 1, is_row)
        if near:
            starts.insert(0, tuple([[float(x[j]) for j in free[:-1]] for x in near[1:]]))
        centre, width = starts.pop(0)
        begin = [] if is_row else width
        reach = [] if is_row else _reach(rows, n - 1)
        answer = None
        scout = is_row or bool(at_infinity)
        turn = lowered = 0
        used = doubtful = None
        alone = True
        while True:
            turn += 1
            frame = _Frame(centre, width)
            change = frame.row if is_row else frame.point
            here = [_integers(*change(r, s)) for r, s in rows]
            empty = []
            if is_row:
                # Below its own error in the whole box a row says nothing there.
                empty = [k for k, (r, s) in enumerate(here)
                         if k and sum(map(abs, r)) << BITS <= (64 if scout else 4) * sum(s)]
                for k in empty:
                    here[k] = [0] * (n - 1) + [1], [0] * n
            if (centre, width, empty) != used:
                used = centre, width, empty
                known = {}
            for got in _cone(here, n, is_row, at_infinity, scout, known):
                lines, rays, zero, implicit, tol = got
                if implicit:
                    if is_row and (0 in implicit or not (lines is None or rays)):
                        return None
                    chosen = implicit if zero is None or tol is None else zero
                    extra = extra + [numbers[k] for k in chosen]
                    noise = noise + [numbers[k] for k in implicit if k not in chosen]
                    again = True
                    break
                if not rays:
                    if is_row:
                        return None
                    continue
                # vertices: do these units fit?
                if is_row:
                    seen = [frame.point_back([Fraction(x, y[-1]) for x in y])
                            for k, y in enumerate(rays) if not zero[0] >> k & 1]
                else:
                    kinds = maximal(zero)
                    seen = [[Fraction(x, r[-1]) for x in r] for (r, s), z in zip(rows, zero)
                            if r[-1] and z in kinds]
                seen = [[float(x) for x in p] for p in seen]
                if not seen:
                    continue
                new_centre, new_width = _box(seen, n - 1)
                if is_row:
                    reach = list(map(abs, new_centre))
                one_vertex = all([w <= abs(c) * FAR for w, c in zip(new_width, new_centre)])
                new_width = _with_rays(reach, new_width, [
                    [x * w for x, w in zip(y, frame.w)]
                    for k, y in enumerate(rays) if zero[0] >> k & 1]
                    if is_row else [r for r, s in rows if not r[-1]], begin)
                if scout and is_row and alone and one_vertex:
                    far = _far(here, rays, zero[0])
                    if far:         # one vertex near, the rest far away: units for all
                        alone = False
                        far = [[float(x) for x in frame.point_back(y)[:-1]] for y in far]
                        far = _box(far + seen, n - 1)
                        starts.append((far[0], [w or u for w, u in zip(far[1], width)]))
                if scout and is_row and 0.0 in new_width and lowered < 20:
                    # Flat, or its unit is far too big: try the next smaller distance.
                    less = [max([x for x in c if x < u / 8], default=0.0) if not w else 0.0
                            for c, u, w in zip(cuts, width, new_width)]
                    if any(less):
                        width = [x or u for x, u in zip(less, width)]
                        lowered += 1
                        turn -= 1
                        answer = None
                        fits = False
                        break
                fits = True
                goal = []
                for j, w in enumerate(new_width):
                    unit = float(frame.w[j])
                    goal.append(max(w or unit, reach[j] * FAR))
                    if one_vertex and abs(new_centre[j] - centre[j]) > unit * 1e-10 \
                            and turn < 5:
                        fits = False    # only as near as the tolerance: once more from there
                    if not (goal[j] / 2 <= unit <= 8 * goal[j]
                            and abs(new_centre[j] - centre[j]) <= 4 * unit):
                        fits = False
                if not fits and turn < 9 and tol is not None:
                    centre, width = new_centre, goal
                    answer = None
                    break
                if scout:
                    if fits and is_row and _far(here, rays, zero[0]):
                        doubtful = doubtful or (centre, width)
                        fits = False
                        turn = 9
                    break
                if below and any([all([-r[-1] << BITS > 2 * (s[-1] + sum(map(mul, s, p)))
                                       for p in [[abs(Fraction(x)) for x in p] for p in seen]])
                                  for r, s in below]):
                    return None
                result = _back(rays, zero, lines, here, frame, free, basis, dim, is_row)
                every = [(1 << len(rays)) - 1] * len(typed)
                for k, z in zip(numbers, zero):
                    every[k] = z
                if is_row:
                    for k in empty:
                        every[numbers[k]] = (1 << len(rays)) - 1
                needed = [both[i] for i in picked]
                answer = _finish(typed, two_typed, needed, result[0], result[1], every,
                                 dim, is_row, False,
                                 near[0] if near else MISS if bits else None)
                if answer[-1]:
                    return answer
            else:
                fits = not scout
                turn = 9
            if again or answer is not None:
                break
            if scout and not fits and turn > 4 and starts:
                centre, width = starts.pop(0)
                turn = lowered = 0
                continue
            if scout and (fits or turn > 4):
                scout = False
                if not fits and doubtful:
                    centre, width = doubtful
        if not again:
            if near:
                return answer if answer and answer[-1] else None
            if (extra or two and is_row) and not bits and answer and not answer[-1]:
                # The equations were wrong: a row given is broken.
                return _convert_float(typed, two_typed, dim, is_row, True)
            return answer


def _far(here, rays, infinite):
    """Points beyond the vertices known: where a ray at infinity breaks a row by more than
    noise, there may be vertices so far away that they only look like rays."""
    out = []
    for k in _members(infinite):
        y = [x / RAY for x in rays[k][:-1]]
        best = None
        for r, s in here:
            v = sum(map(mul, r, y))
            if v < -4 * sum(map(mul, s, map(abs, y))) * 2.0 ** -BITS and r[-1] > 0:
                t = r[-1] / -v
                best = t if best is None else min(best, t)
        if best is not None:
            out.append([Fraction(x * best) for x in y] + [1])
    return out


def _first_units(rows, n, is_row):
    """Units to begin with, as (list of (centre, units), distances for each coordinate):
    the box of all points, or for rows the distances from 0 at which they cut each axis.
    First the shortest ones, as an entry that is only noise makes a very long one; then
    the middle ones, the lower and the upper, as a row that passes 0 closely makes a very
    short one."""
    if not is_row:
        seen = [[float(Fraction(x, r[-1])) for x in r] for r, s in rows if r[-1]]
        centre, width = _box(seen, n)
        reach = _reach(rows, n)
        width = _with_rays(reach, width, [r for r, s in rows if not r[-1]], [])
        top = max(width, default=0.0) or max(reach, default=0.0) or 1.0
        return [(centre, [max(w or top, c * FAR) for w, c in zip(width, reach)])], \
            [[] for _ in range(n)]
    units = None
    starts = []
    for _ in range(2):
        cuts = [[] for _ in range(n)]
        for r, s in rows:
            # The second time without rows that pass 0 closely: their distance is noise.
            if r[-1] and (units is None or abs(r[-1]) * 10 ** 6 > max(
                    [abs(x) * u for x, u in zip(r, units)], default=0)):
                for j in range(n):
                    if r[j]:
                        cuts[j].append(abs(Fraction(r[-1], r[j])))
        every = sorted([x for c in cuts for x in c])
        middle = every[len(every) // 2] if every else Fraction(1)
        if units is None:
            first = cuts
            starts.append([min(c, default=middle) for c in cuts])
        units = [sorted(c)[(len(c) - 1) // 2] if c else middle for c in cuts]
    starts.append(units)
    starts.append([sorted(c)[len(c) // 2] if c else middle for c in cuts])
    return [([0.0] * n, [float(u) for u in units]) for units in starts], \
        [[float(x) for x in c] for c in first]


def _back(rays, zero, lines, here, frame, free, basis, dim, is_row):
    """Lines and rays of the cone in the user's coordinates, all of them."""
    n = len(free)

    def full(y):
        out = [0] * (dim + 1)
        for j, x in zip(free, y):
            out[j] = x
        for c, (b, e) in basis:
            terms = [b[j] * out[j] for j in free if b[j] and out[j]]
            v = sum(terms)
            if abs(v) * 2 ** BITS > sum(map(abs, terms)):
                out[c] = Fraction(-v) / b[c]
        return out

    scaled = []
    for r, s in here:
        m = max(map(abs, r)) or 1
        scaled.append(([abs(x) / m for x in r], [x / m for x in s]))
    out_lines = []
    for c, y in lines:
        m = max(map(abs, y))
        # The rows are flat in direction c, so they can't tell what matters there.
        out_lines.append(full(_tidy([x / m for x in y], scaled, frame,
                                    "ray" if is_row else "row", c)))
    out_rays = []
    for k, y in enumerate(rays):
        m = max(map(abs, y))
        kind = "row" if not is_row else "ray" if zero[0] >> k & 1 else "point"
        out_rays.append(full(_tidy([Fraction(x, m) for x in y], scaled, frame, kind, None)))
    return out_lines, out_rays


def _finish(typed, two_typed, needed, lines, rays, zero, dim, is_row, exact, slack=None):
    """The result as printed. Returns (two-sided typed, typed, basis, computed, pairs,
    whether every row holds on every generator, and with 0 where they are incident)."""
    all_typed = typed + two_typed
    full = (1 << len(rays)) - 1
    basis = _pivots(lines, dim, exact) if lines else []
    rows = []
    places = []
    top = maximal([z for z in zero if z != full])
    for k, y in enumerate(rays):
        for c, p in basis:
            y = _minus(y, p, c, exact)
        if is_row:
            if zero[0] >> k & 1:
                y = _least_one(list(y[:dim]) + [0])
            else:
                y = tuple([_double(x, y[dim]) for x in y[:dim]]) + (1.0,)
        else:
            # A facet without a vertex lies at infinity: 1 >= 0. (Points that are no
            # vertices may be so far from a single one that they look like rays.)
            if not any([zero[i] >> k & 1 for i, r in enumerate(typed)
                        if r[dim] and (zero[i] in top or not top)]):
                continue
            y = _least_one(y)
        rows.append(y)
        places.append(k)
    order = _arrange_float(rows)
    rows = [rows[k] for k in order]
    places = [places[k] for k in order]
    last = {z: i for i, z in enumerate(zero) if z in top}
    if is_row:
        last.pop(zero[0], None)
    kept = sorted(last.values())
    if not is_row and not kept:
        kept = [max([i for i, r in enumerate(typed) if r[dim]])]
    plus = lambda r: tuple([x + 0.0 for x in r])
    typed_two = [plus(all_typed[i]) for i in needed]
    typed_kept = [plus(all_typed[i]) for i in kept]
    computed_two = [tuple([float(x) + 0.0 for x in r]) for c, r in basis]
    pairs = [(a, b) for a, i in enumerate(kept) for b, k in enumerate(places) if zero[i] >> k & 1]
    if is_row:
        scale = scale_of(computed_two, rows, dim)
        given = [r for r in typed if any(r[:dim])]
        at = [[8 * float(x) for x in s] for s in (slack[1:len(typed)], slack[len(typed):])] \
            if isinstance(slack, list) else (slack, slack)
        good = _all_hold(given, rows, scale, False, at[0]) \
            and _all_hold(two_typed, rows, (0.0,) * dim if slack else scale, True, at[1]) \
            and _all_hold(given + two_typed, computed_two, scale, True)
    else:
        scale = scale_of(typed_two, typed_kept, dim)
        good = _all_hold(rows, typed, scale, False) \
            and _all_hold(computed_two, all_typed, scale, True) \
            and _all_hold(rows, two_typed, scale, True)
    # The incidences, too, have to be seen by sign.
    if is_row:
        good = good and all([_all_hold([typed_kept[a]], [rows[b]], scale, True,
                                        [8 * float(slack[kept[a]])] if isinstance(slack, list)
                                        else slack)
                              for a, b in pairs])
    else:
        good = good and all([not sign(rows[b], typed_kept[a], scale) for a, b in pairs])
    return typed_two, typed_kept, computed_two, rows, pairs, good


def _v_to_h_float(points, rays, lines, dim):
    typed = [tuple(map(float, r)) + (0.0,) for r in rays if any(r)]
    typed += [tuple(map(float, p)) + (1.0,) for p in points]
    two = [tuple(map(float, r)) + (0.0,) for r in lines if any(r)]
    lines, gens, eqs, ieqs, pairs, good = _convert_float(typed, two, dim, False)
    on = [set() for g in gens]
    for g, a in pairs:
        on[g].add(a)
    return eqs, ieqs, lines, gens, on


def _near(typed, two_typed, bodies, dim):
    """For the common part of two bodies, given by their generators: by how much each of
    these rows may be off, TOUCH times the width of the body, across the row, that is
    thinner there (a body flat in that direction doesn't count, if both are flat it is
    the width of the box around), and centre and half the width of where they meet."""
    points = [[list(map(Fraction, g[:dim])) for g in b if g[dim]] for b in bodies]
    boxes = [[(min(x), max(x)) for x in zip(*p)] for p in points]
    flat = Fraction(1, 2 ** (BITS - 4))
    out = []
    for r in typed + two_typed:
        a = list(map(Fraction, r[:dim]))
        widths = []
        for p, box in zip(points, boxes):
            values = [sum(map(mul, a, x)) for x in p]
            w = max(values) - min(values)
            around = sum([abs(x) * (v - u) for x, (u, v) in zip(a, box)])
            size = sum([abs(x) * max(abs(u), abs(v)) for x, (u, v) in zip(a, box)])
            widths.append((w <= flat * size, w, around))
        solid = [w for f, w, around in widths if not f]
        out.append(min(solid or [around for f, w, around in widths if around] or [0])
                   * Fraction(TOUCH))
    centre, width = [], []
    for (a, b), (c, d) in zip(*boxes):
        centre.append((max(a, c) + min(b, d)) / 2)
        width.append(min([x for x in (b - a, d - c) if x], default=0) / 2)
    top = max(width, default=0) or 1
    return out, centre, [w or top for w in width]


def _touching(typed, two, bodies, dim, got):
    """The common part of two bodies that touch but for a small gap or overlap; got if
    they don't."""
    near = _near(typed, two, bodies, dim)
    if got is not None:
        # Is there a row that is almost 0 on all of it?
        there = [g for g in got[3] if g[dim]]
        if not any([max([sum(map(mul, r, g)) for g in there]) <= 4 * x
                    for r, x in zip(typed[1:], near[0][1:])]):
            return got
    other = _convert_float(typed, two, dim, True, False, near, 31)
    # An inequality has to become an equation, or they don't touch; if there was nothing,
    # it may have been the equations that contradict each other by their rounding.
    return other if other and set(other[0]) & set(typed if got else typed + two) else got


def _h_to_v_float(ieqs, eqns, dim, bodies=None):
    typed = [(0.0,) * dim + (1.0,)]
    for r in ieqs:
        r = tuple(map(float, r[1:])) + (float(r[0]),)
        if any(r[:dim]):
            typed.append(r)
        elif r[dim] < 0:
            return None
    two = []
    for r in eqns:
        r = tuple(map(float, r[1:])) + (float(r[0]),)
        if any(r[:dim]):
            two.append(r)
        elif r[dim]:
            return None
    got = None
    for bits in (BITS - 6, BITS - 12) if len(two) > 1 else ():
        if got is None or not got[-1]:
            got = _convert_float(typed, two, dim, True, False, None, bits)
    if got is None or not got[-1]:
        got = _convert_float(typed, two, dim, True)
    if bodies and dim and all([any([g[dim] for g in b]) for b in bodies]):
        got = _touching(typed, two, bodies, dim, got)
    if got is None:
        return None
    eqs, ieqs, lines, gens, pairs, good = got
    on = [set() for g in gens]
    for a, g in pairs:
        on[g].add(a)
    return eqs, ieqs, lines, gens, on
