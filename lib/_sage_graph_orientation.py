"""Orientations of a graph with the least largest outdegree, or weight of a vertex's outgoing edges: read on the first use
of Graph.minimum_outdegree_orientation."""
import heapq
import math
from fractions import Fraction as _Frac

from _sage_graph import _Clock, _ratio, _sa


def _work_clock(tick):
    """What counts the steps of a weighted search: a _Clock, or, if the
    session sets graphs.orientation_work (lib/_limits.py; it is unlimited
    unless it is set), one that also stops the search past that many."""
    import _limits
    most, clock = _limits.finalize()["graphs.orientation_work"], _Clock(tick)
    if most == math.inf:
        return clock
    done = 0

    def count(steps=1):
        nonlocal done
        done += steps
        if done > most:
            raise NotImplementedError("this weighted orientation takes more than the limit graphs.orientation_work")
        clock(steps)
    return count


def _exact_weight(w):
    """A finite real weight as a rational number if it is one, as every float
    of any precision is; else (a symbolic or an algebraic number) itself.

    EXAMPLES::

        sage: from _sage_graph_orientation import _exact_weight
        sage: _exact_weight(0.5), _exact_weight(RealField(200)(3)), _exact_weight(sqrt(2))
        (1/2, 3, sqrt(2))
    """
    if hasattr(w, "exact_rational"):
        w = w.exact_rational()
    try:
        p, q = _ratio(w)
    except TypeError:
        return w
    return _sa().QQ(p) / q


def _infinite(w):
    """1 or -1 for a real number that is +Infinity or -Infinity, None for NaN,
    else 0. No number is turned into a float for this: a finite one can be
    larger than every float, and would be infinite then.

    EXAMPLES::

        sage: from _sage_graph_orientation import _infinite
        sage: _infinite(10^400/3), _infinite(-RealField(200)(10)^400), _infinite(sqrt(2)*10^400)
        (0, 0, 0)
        sage: _infinite(oo), _infinite(float('-inf')), _infinite(RealField(200)(oo)), _infinite(float('nan'))
        (1, -1, 1, None)
    """
    if type(w).__name__ == "Expression":
        infinity = _sa().infinity
        return 1 if bool(w == infinity) else -1 if bool(w == -infinity) else 0
    if bool(w != w):
        return None
    if w and w + w == w:  # (no finite number but 0)
        return 1 if w > 0 else -1
    return 0


def _finite_weights(weights):
    """Weights for the search in place of real ones, of which some may be
    infinite; None if one is +Infinity: its edge leaves some vertex, whose
    load is +Infinity then, so that all orientations are equally good.

    A vertex with an edge of weight -Infinity has the load -Infinity. In its
    place comes -m, where m is more than twice the sum s of the sizes of all
    others: the load of such a vertex is then less than -s, and so less than
    that of any vertex without such an edge, as it has to be. So the largest
    load is a true one unless every vertex has such an edge, and the least of
    the largest ones belongs to an orientation that is best for -Infinity too.

    EXAMPLES::

        sage: from _sage_graph_orientation import _finite_weights
        sage: _finite_weights([1, -oo, -3]), _finite_weights([1, oo])
        ([1, -17, -3], None)
        sage: _finite_weights([oo, -oo])
        Traceback (most recent call last):
        ...
        ValueError: weights +Infinity and -Infinity have no sum
    """
    sizes = [_infinite(w) for w in weights]
    if 1 in sizes:
        if -1 in sizes:
            raise ValueError("weights +Infinity and -Infinity have no sum")
        return None
    if -1 not in sizes:
        return weights
    signs, m = _Signs(), 0
    for w, size in zip(weights, sizes):
        if not size:
            r = signs.bounds(signs.form(_exact_weight(w)), 320)
            if r is None:
                raise NotImplementedError("weights that are too large for our real numbers cannot be compared")
            low, high, x, d, _ = r
            high = max(-low, high)
            m += (high << x if x > 0 else high >> -x) // d + 2
    return [-1 - 2 * m if size else w for w, size in zip(weights, sizes)]


def _root_bits(e, nodes):
    """(a, b) such that the algebraic number e is U/L for algebraic integers U
    and L all of whose conjugates are at most 2^a and 2^b in size. Both are in
    the field made by the roots in nodes, {root: degree}. A TypeError if e is
    not seen to be algebraic by its form.

    EXAMPLES::

        sage: from _sage_graph_orientation import _root_bits
        sage: nodes = {}; _root_bits(sqrt(2) + 1/3, nodes), list(nodes.values())
        ((4, 2), [2])
    """
    from _sage_expr import Expression, _atom, _ball_signs

    def plus(x, y):
        return max(x[0] + y[1], x[1] + y[0]) + 1, x[1] + y[1]

    def fraction(p, q):
        return (abs(p) - 1).bit_length() if p else 0, (q - 1).bit_length()

    def element(v):
        c = [_ratio(x) for x in v._c] or [(0, 1)]
        if v._gen is None:
            return fraction(*c[0])
        g = [_ratio(x) for x in v._gen.g]
        common = math.lcm(*(q for _, q in g))
        g = [abs(p) * (common // q) for p, q in g]
        nodes["field", id(v._gen)] = len(g) - 1
        # (Cauchy: a root is at most 1 + max |g_i/g_n|; g_n times it is integral)
        root = fraction(g[-1] + max(g[:-1]), 1)[0], fraction(g[-1], 1)[0]
        total = fraction(*c[-1])
        for x in reversed(c[:-1]):
            total = plus((total[0] + root[0], total[1] + root[1]), fraction(*x))
        return total

    if not isinstance(e, Expression):
        return element(e)
    s = e._s
    if _atom(s) is not None:
        return element(_atom(s))
    if s[:1] == "n":
        return fraction(*map(int, s[1:-1].split("/")))
    if s[:1] == "z":
        nodes["i"] = 2
        x, y = [fraction(*map(int, t.split("/"))) for t in s[1:].split(";")[:2]]
        return plus(x, y)
    kind, *parts = e._op()
    if kind in ("add", "mul"):
        total = None
        for t in parts:
            x = _root_bits(Expression(t), nodes)
            total = x if total is None else plus(total, x) if kind == "add" else (total[0] + x[0], total[1] + x[1])
        return total
    if kind == "pow" and parts[1][:1] == "n":
        x, y = _root_bits(Expression(parts[0]), nodes)
        p, q = map(int, parts[1][1:-1].split("/"))
        if q > 1:
            # (the root of U/L is that of U*L^(q - 1), divided by L)
            nodes[q, parts[0]] = q
            x = -(-(x + (q - 1) * y) // q)
        return (x * p, y * p) if p >= 0 else (y * -p, x * -p)
    if kind in ("fun:sin", "fun:cos", "fun:tan"):
        turn = Expression(parts[0]) / _sa().pi
        if turn._s[:1] == "n":
            # twice the sine or cosine is integral, and so is every conjugate at most 2
            nodes["i"], nodes["turn", turn._s] = 2, 2 * int(turn._s[1:-1].split("/")[1])
            return 1, 1
    if kind == "fun:abs" and _ball_signs(Expression(parts[0]), 128)[1] == 0:
        return _root_bits(Expression(parts[0]), nodes)
    raise TypeError("%s is not seen to be algebraic" % (e,))


def _with_logs(e):
    """The constant e with sinh, cosh, tanh, arcsinh, arctan, arcsin and arccos
    of real numbers written with exp and log."""
    from _sage_expr import Expression, _ball_signs
    kind, *parts = e._op()
    if not parts or not (kind in ("add", "mul", "pow") or kind.startswith("fun:")):
        return e
    parts = [_with_logs(Expression(t)) for t in parts]
    if kind in ("add", "mul"):
        total = parts[0]
        for t in parts[1:]:
            total = total + t if kind == "add" else total * t
        return total
    if kind == "pow":
        return parts[0] ** parts[1]
    sa, x = _sa(), parts[0]
    exp, log, i = sa.exp, sa.log, sa.SR(sa.I)
    if len(parts) == 1 and _ball_signs(x, 128)[1] == 0:
        if kind in ("fun:sinh", "fun:cosh"):
            return (exp(x) - exp(-x) if kind == "fun:sinh" else exp(x) + exp(-x)) / 2
        if kind == "fun:tanh":
            return (exp(x) - exp(-x)) / (exp(x) + exp(-x))
        if kind == "fun:arcsinh":
            return log(x + sa.sqrt(x * x + 1))
        if kind == "fun:arctan":
            return (log(1 + i * x) - log(1 - i * x)) / (2 * i)
        if kind in ("fun:arcsin", "fun:arccos") and _ball_signs(1 - x * x, 128)[0] == 1:
            y = -i * log(i * x + sa.sqrt(1 - x * x))
            return y if kind == "fun:arcsin" else sa.pi / 2 - y
    return e


def _log_of(e):
    """The logarithm of a positive constant, that of each factor and power
    apart. A TypeError if a factor isn't seen to be positive."""
    from _sage_expr import Expression, _ball_signs, _const_sign
    if _ball_signs(e, 128) != (1, 0) and _const_sign(e) != 1:
        raise TypeError("not seen to be positive")
    kind, *parts = e._op()
    if kind == "mul":
        return sum(_log_of(Expression(t)) for t in parts)
    if kind == "pow" and _ball_signs(Expression(parts[1]), 128)[1] == 0:
        return Expression(parts[1]) * _log_of(Expression(parts[0]))
    return _sa().log(e)


class _Signs:
    """The exact signs of sums of real weights that are rational, algebraic or
    symbolic.

    A sum is a dictionary {atom: rational coefficient}, without zeros. An atom
    is None (the number 1), ("a", an element of AA) or ("s", the wire form of
    a symbolic constant). Its sign is known when an enclosure, computed to
    more and more bits, doesn't contain 0. That it is 0 has to be proved:

    - for algebraic numbers by a bound. A nonzero algebraic integer U, of a
      field of degree at most d and with all conjugates at most 2^a in size,
      is at least 2^(-a(d - 1)) in size, since the product of the conjugates
      is a whole number and not 0; so U/L is at least 2^(-a(d - 1) - b) if L
      is at most 2^b (C. Burnikel, S. Funke, K. Mehlhorn, S. Schirra and
      S. Schmitt, A separation bound for real algebraic expressions, ESA 2001);
    - for others by our symbolic ring, whose == is a proof where it says that
      constants without floats are equal. (That it doesn't say so is none that
      they are different.)

    Two numbers may be close because they are equal but for a tiny part. So
    the sum is tried without that part first, and if it is 0, this relation
    takes one atom out of all later sums. If nothing is proved, and 81920 bits
    don't separate a sum from 0, that is a NotImplementedError.

    EXAMPLES::

        sage: from _sage_graph_orientation import _Signs
        sage: s = _Signs()
        sage: x, y, z = s.form(sqrt(2)*sqrt(3)), s.form(sqrt(6)), s.form(sqrt(6) - 10^-9000)
        sage: s.sign(s.plus(x, y, -1)), s.sign(s.plus(x, z, -1)), s.sign(s.plus(z, x, -1))
        (0, 1, -1)
    """

    def __init__(self, clock=None):
        self.clock = clock or _Clock(None)
        self.relations, self.boxes = [], {}

    @staticmethod
    def plus(x, y, c=1):
        """x + c*y"""
        total = dict(x)
        for k, v in y.items():
            v = total.get(k, 0) + c * v
            if v:
                total[k] = v
            else:
                total.pop(k, None)
        return total

    def form(self, w):
        """A weight as such a sum."""
        from _sage_expr import Expression, _atom, _exact_values
        try:
            w = _Frac(*_ratio(w))
            return {None: w} if w else {}
        except TypeError:
            pass
        if not isinstance(w, Expression):
            if w._gen is None:
                return self.form(w._q())
            QQ = _sa().QQ
            first, scale = [_Frac(*_ratio(x)) for x in (w._c[0], next(x for x in w._c[1:] if x))]
            w = (w - QQ(first.numerator) / first.denominator) / (QQ(scale.numerator) / scale.denominator)
            return self.plus({("a", w): scale}, {None: first} if first else {})
        # (a float in it is the exact fraction that it is)
        w = _exact_values(w._log2_value())
        if w is None:
            raise NotImplementedError("weights with this symbolic value cannot be compared")
        kind, *parts = w._op()
        total = {}
        for s in parts if kind == "add" else [w._s]:
            c, t = _Frac(1), Expression(s)
            kind, *parts = t._op()
            if kind == "mul":
                numbers = [x for x in parts if x[:1] == "n"]
                for x in numbers:
                    c *= _Frac(x[1:-1])
                if numbers:
                    t = t * (_sa().QQ(c.denominator) / c.numerator)
            if t._s[:1] == "n":
                t = {None: _Frac(t._s[1:-1])}
            else:
                t = self.form(_atom(t._s)) if _atom(t._s) is not None else {("s", t._s): _Frac(1)}
            total = self.plus(total, t, c)
        return total

    def box(self, atom, bits):
        """(low, high, x, rough): an enclosure low*2^x to high*2^x of an atom;
        rough if more bits don't make it narrower; None if these bits are too
        few."""
        if (atom, bits) in self.boxes:
            return self.boxes[atom, bits]
        import _sage_expr
        self.clock(bits >> 6)
        rough = False
        if atom[0] == "a":
            try:
                v, _, r = atom[1]._ball(bits * 3 // 10 + 4)
            except (ArithmeticError, ValueError) as error:
                raise NotImplementedError("weights that are too close to each other cannot be compared") from error
        else:
            e = _sage_expr.Expression(atom[1])
            r = _sage_expr._ball(e, bits)
            if r is None:
                return None
            if r != "base":
                ((p, x), (q, y)), ((low, _), (high, _)) = r
                if low > 0 or high < 0:
                    raise ValueError("%s is no real number" % (e,))
                z = min(x, y)
                if max(x, y) - z > 1 << 28:
                    return None
                r = self.boxes[atom, bits] = p << x - z, q << y - z, z, False
                return r
            # (zeta, erf, ...: only some digits, with a bound for their error)
            import _sage_expr_const
            r = _sage_expr_const._ball(e, 0) if _sage_expr_const._real(e, 0) else None
            if r is None:
                raise NotImplementedError("weights with the value %s cannot be compared" % (e,))
            (v, r), rough = [_Frac(*_ratio(x.exact_rational())) for x in r], True
            r *= 4
        v, r = _Frac(v), _Frac(r)
        x = bits + 8 + max(0, v.denominator.bit_length() - abs(v.numerator).bit_length())
        low, high = v - r, v + r
        r = self.boxes[atom, bits] = ((low.numerator << x) // low.denominator, -((-high.numerator << x) // high.denominator), -x, rough)
        return r

    def bounds(self, form, bits):
        """(low, high, x, d, rough): the sum is from low*2^x/d to high*2^x/d."""
        d, rows, rough = math.lcm(*(c.denominator for c in form.values())), [], False
        for atom, c in form.items():
            c = c.numerator * (d // c.denominator)
            r = (1, 1, 0, False) if atom is None else self.box(atom, bits)
            if r is None:
                return None
            low, high, x, y = r
            rows.append((c * low, c * high, x) if c > 0 else (c * high, c * low, x))
            rough = rough or y
        x = min((x for _, _, x in rows), default=0)
        if any(y - x > 1 << 28 for _, _, y in rows):
            raise NotImplementedError("weights that are too large or too small for our real numbers cannot be compared")
        return sum(low << y - x for low, _, y in rows), sum(high << y - x for _, high, y in rows), x, d, rough

    def reduced(self, form):
        for atom, relation in self.relations:
            if atom in form:
                form = self.plus(form, relation, -form[atom] / relation[atom])
        return form

    def value(self, atom):
        from _sage_expr import Expression
        return atom[1] if atom[0] == "a" else Expression(atom[1])

    def gap(self, form):
        """b such that the sum is 0 or at least 2^-b in size, or None if it is
        not seen to be algebraic."""
        nodes, total = {}, (0, 0)
        try:
            for atom, c in form.items():
                x, y = _root_bits(self.value(atom), nodes) if atom else (0, 0)
                x, y = x + abs(c.numerator).bit_length(), y + c.denominator.bit_length()
                total = max(total[0] + y, total[1] + x) + 1, total[1] + y
        except TypeError:
            return None
        return (math.prod(nodes.values()) - 1) * total[0] + total[1]

    def symbolic(self, form):
        """The sum as an element of our symbolic ring."""
        sa = _sa()
        total = sa.SR(0)
        for atom, c in form.items():
            c = sa.QQ(c.numerator) / c.denominator
            total = total + (c * sa.SR(self.value(atom)) if atom else c)
        return total

    def proved(self, form):
        """Whether our symbolic ring proves that the sum is 0: as it is, with
        logarithms, or, if it has two terms, by the logarithm of their ratio."""
        def ratio():
            (a, x), (b, y) = form.items()
            if (x > 0) == (y > 0):
                raise TypeError("not of different signs")
            return _log_of(self.symbolic({a: abs(x)})) - _log_of(self.symbolic({b: abs(y)}))
        for make in (lambda: self.symbolic(form), lambda: _with_logs(self.symbolic(form)), ratio):
            if make is ratio and len(form) != 2:
                break
            self.clock(1000)
            try:
                e = make()
                if bool(e == 0) or bool(e.expand() == 0):
                    return True
                rest = self.reduced(self.form(e.expand()))
                while rest and make is not ratio and rest != form and self.pair(rest):
                    rest = self.reduced(rest)
                if not rest:
                    return True
            except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError, RecursionError):
                pass
        return False

    def zero(self, form):
        """Whether the sum is proved to be 0, by its bound if that is near."""
        gap = self.gap(form)
        return self.sign(form) == 0 if gap is not None and gap <= 1 << 16 else self.proved(form)

    def pair(self, form):
        """Whether some atom of the sum is found to be a rational multiple of
        another one; this relation is kept."""
        size = {}
        for atom in form:
            r = self.bounds({atom: _Frac(1)}, 320)
            if r is not None and not r[-1] and r[0]:
                size[atom] = r[0] * _Frac(2) ** r[2]
        for a in size:
            for b in size:
                if a is None or a == b:
                    continue
                c = (size[a] / size[b]).limit_denominator(1 << 30)
                if c and abs(size[a] / size[b] - c) * 2 ** 200 < abs(c):
                    relation = {a: _Frac(1), b: -c}
                    if self.zero(relation):
                        self.relate(relation)
                        return True
        return False

    def sign(self, form):
        """-1, 0 or 1."""
        form = self.reduced(form)
        bits, gap, tried = 320, None, False
        while form:
            if len(form) == 1 and None in form:
                return 1 if form[None] > 0 else -1
            r, rough = self.bounds(form, bits), False
            if r is not None:
                low, high, x, d, rough = r
                if low > 0 or high < 0:
                    return 1 if low > 0 else -1
                if gap is not None and max(-low, high).bit_length() + x - d.bit_length() < -gap:
                    break
            if (bits > 1000 or rough) and not tried:
                tried, gap = True, self.gap(form)
                # the same without what is tiny beside the rest
                most = max(map(abs, form.values()))
                head = {k: (c / most).limit_denominator(1 << 100) for k, c in form.items()}
                head = {k: c for k, c in head.items() if c}
                hard = gap is None or gap > 1 << 16
                if head != {k: c / most for k, c in form.items()} and any(head) and self.zero(head):
                    self.relate(head)
                elif hard and self.proved(form):
                    break
                elif not hard or not self.pair(form):
                    continue
                form, bits, gap, tried = self.reduced(form), 320, None, False
                continue
            if r is None and bits > 20000:
                raise NotImplementedError("weights that are too large for our real numbers, or whose value they cannot give to so many digits, cannot be compared")
            if gap is None and (rough or bits > 80000) or bits > 1 << 26:
                raise NotImplementedError("these weights cannot be compared: a difference of two sums is less than 2^-%d, "
                                          "and it is not known whether it is 0" % (40 if rough else bits - bits // 64))
            bits *= 2
        if form:
            self.relate(form)
        return 0

    def relate(self, form):
        """Keep that this sum is 0."""
        form = self.reduced(form)
        atom = next((k for k in form if k), None)
        if atom:
            self.relations.append((atom, form))


def _sums_as_ints(weights, clock=None):
    """Integers that stand for real weights without exact fractions, and less
    for their sums and differences (with fewer than 2^60 terms).

    Each integer holds an approximation, 200 bits long for the largest weight,
    and below it, 64 bits for each weight, how often each occurs (weights that
    are proved equal are counted together). These add up like the weights,
    fast and without error. The approximations decide which of two sums is
    less, unless they are very close. Then the sign of the difference itself
    decides, which _Signs finds exactly, or refuses. The third result is a
    difference from which on two sums compare as the integers do.

    EXAMPLES::

        sage: from _sage_graph_orientation import _sums_as_ints
        sage: (a, b, c), less, near = _sums_as_ints([sqrt(2), sqrt(8), sqrt(2) + 10^-90])
        sage: less(a, b), less(a + a, b), less(b, a + a), less(a, c), less(c + c, b)
        (True, False, False, True, False)
        sage: (a, b), less, near = _sums_as_ints([pi, pi + 10^-20000])
        sage: less(a, b), less(b, a), less(a + b, b + a)
        (True, False, False)
    """
    signs = _Signs(clock)
    forms = [signs.form(w) for w in weights]
    forms = [signs.reduced(f) if signs.sign(f) else {} for f in forms]
    if not any(forms):
        return [0] * len(weights), lambda a, b: a < b, 0
    bits, off = 320, 1
    while off:
        # each value from low to high, in units so small that the largest has 400 bits
        rows, bits = [signs.bounds(f, bits) for f in forms], 2 * bits
        if None in rows:
            if bits > 40000:
                raise NotImplementedError("weights that are too large or too small for our real numbers cannot be compared")
            continue
        unit = max(max(-low, high).bit_length() + x - d.bit_length() for low, high, x, d, _ in rows if high or low) - 400

        def units(y, x, d):
            return (y << x - unit) // d if x >= unit else y // (d << unit - x)
        rows = [(units(low, x, d), units(high, x, d) + 1, rough) for low, high, x, d, rough in rows]
        top = max(max(low, -high) for low, high, _ in rows)
        if top > 0:
            off = (max(high - low for low, high, _ in rows) << 200) // top
            if any(rough for _, _, rough in rows):
                break
    kinds, near, alike, which = [], [], {}, []
    for f, (low, high, _) in zip(forms, rows):
        v = ((low + high << 200) + top) // (2 * top)
        for i in alike.setdefault(v >> 100, []):
            try:
                if f == kinds[i] or signs.sign(signs.plus(f, kinds[i], -1)) == 0:
                    break
            except NotImplementedError:
                pass  # (it may not matter)
        else:
            i = len(kinds)
            kinds.append(f)
            near.append(v)
            alike[v >> 100].append(i)
        which.append(i)
    low = 64 * len(kinds)
    # (errors of at most one unit for each term cannot reach 2^80; larger ones, of zeta(3) and the like, count)
    unsure = max(80, (off + 1).bit_length() + (8 * len(weights) ** 2).bit_length()) if off else 80
    known = {}

    def sign(rest):
        total = {}
        for f in kinds:
            c = ((rest + (1 << 63)) & ((1 << 64) - 1)) - (1 << 63)
            rest = (rest - c) >> 64
            if c:
                total = signs.plus(total, f, c)
        return signs.sign(total) < 0

    def less(a, b):
        d = a - b
        about = d >> low
        if about >> unsure not in (0, -1):
            return about < 0
        rest = d - (about << low)
        if not rest:
            return False
        if rest not in known:
            known[rest] = sign(rest)
        return known[rest]
    return [(near[i] << low) + (1 << 64 * i) for i in which], less, 1 << low + unsure + 1


def _least_outdegree(n, ends, tick=None, clock=None):
    """An orientation whose largest outdegree is as small as possible.

    Paths are reversed that lead from a vertex of the largest outdegree k to
    one of at most k - 2 (Venkateswaran, Minimizing maximum indegree, Discrete
    Appl. Math. 143, 2004; Borradaile and others, Egalitarian graph
    orientations, arXiv:1212.2178). If there is none, let R be all that the
    vertices of outdegree k reach: no edge leaves R, so there are more than
    (k - 1)|R| edges inside R, and some vertex of R has outdegree k or more in
    every orientation.

    EXAMPLES::

        sage: from _sage_graph_orientation import _least_outdegree
        sage: tails = _least_outdegree(4, [(0, 1), (0, 2), (0, 3), (1, 2), (1, 3), (2, 3)])
        sage: max(tails.count(v) for v in range(4))
        2
    """
    clock = clock or _Clock(tick)
    clock(n + len(ends))
    tails, leaving = [], [[] for _ in range(n)]
    for e, (a, b) in enumerate(ends):
        tail = a if len(leaving[a]) <= len(leaving[b]) else b
        tails.append(tail)
        leaving[tail].append(e)
    k = max(map(len, leaving), default=0)
    while k > 1:
        clock(n)
        sources = [v for v in range(n) if len(leaving[v]) == k]
        if not sources:
            k -= 1
            continue
        # how far each vertex is from them, up to the first ones that can take an edge
        level, layer, near = [0] * n, sources, False
        for s in sources:
            level[s] = 1
        while layer and not near:
            following = []
            for v in layer:
                clock()
                for e in leaving[v]:
                    a, b = ends[e]
                    w = b if tails[e] == a else a
                    if not level[w]:
                        level[w] = level[v] + 1
                        following.append(w)
                        near = near or len(leaving[w]) <= k - 2
            layer = following
        if not near:
            break
        # shortest paths, as many as there are until each is blocked (Dinitz):
        # a reversed edge leads back one level, so none is taken twice
        at = [0] * n  # leaving[v][at[v]] is the next edge to try
        for s in sources:
            path = [s]
            while path:
                clock()
                v = path[-1]
                row, i = leaving[v], at[v]
                if len(row) <= k - 2:
                    for x, y in zip(path, path[1:]):
                        row, i = leaving[x], at[x]
                        e, row[i] = row[i], row[-1]
                        row.pop()
                        leaving[y].append(e)
                        tails[e] = y
                    break
                w = -1
                while i < len(row):
                    e = row[i]
                    a, b = ends[e]
                    w = b if tails[e] == a else a
                    if level[w] == level[v] + 1:
                        break
                    i += 1
                at[v] = i
                if i < len(row):
                    path.append(w)
                else:
                    path.pop()
                    if path:
                        at[path[-1]] += 1
    return tails


# The search for weights is for one part of the graph (a component) and one
# bound at a time: is there an orientation in which every load is less than the
# bound? Two methods take turns, each with twice the steps of its last turn:
#
# _Prices bounds what all vertices together can take, and tries both ends of
#   an edge where that doesn't decide. It is the faster one nearly always.
# _Learner decides single edges and learns a clause from every contradiction
#   (J. Marques-Silva and K. Sakallah, GRASP: a search algorithm for
#   propositional satisfiability, IEEE Trans. Computers 48, 1999; the two
#   watched literals and the activities: M. Moskewicz and others, Chaff, DAC
#   2001; reasons from sums: D. Chai and A. Kuehlmann, A fast pseudo-Boolean
#   constraint solver, DAC 2003). It is complete for all graphs.

class _Learner:
    """Whether positive weights can be given each to one of its edge's two
    ends so that no end v gets caps[v] or more.

    The literal 2e says that edge e leaves its first end, 2e + 1 its second.
    less compares two sums; if it is None they are whole numbers, and else two
    sums need it only if they differ by no more than near. At a vertex, what
    can still leave it is what fits into its room; an edge that doesn't has to
    leave its other end. The reason for this, some edges that leave the vertex
    already, and which together with this one are too heavy, is looked up only
    when a contradiction is traced back.

    EXAMPLES::

        sage: from _sage_graph import _Clock; from _sage_graph_orientation import _Learner
        sage: s = _Learner(3, [(0, 1), (1, 2), (0, 2)], [3, 2, 2], None, 0, _Clock(None))
        sage: s.start([4, 4, 4]); s.run(100), s.tails()
        (True, [0, 1, 2])
        sage: s.start([3, 3, 3]); s.run(100)
        False
    """

    def __init__(self, n, ends, weights, less, near, clock):
        self.n, self.ends, self.w, self.less, self.near, self.clock = n, ends, weights, less, near, clock
        m = len(ends)
        self.tail = [v for pair in ends for v in pair]
        self.at = [[] for _ in range(n)]  # the literals of a vertex, the heaviest edge first
        for e in sorted(range(m), key=lambda e: -weights[e]):
            for l in (2 * e, 2 * e + 1):
                self.at[self.tail[l]].append(l)
        self.value, self.level, self.place, self.reason = [None] * (2 * m), [0] * m, [0] * m, [None] * m
        self.trail, self.starts, self.head = [], [], 0  # the literals in the order of their time, where each level starts
        self.caps = None
        heavy = max(weights) or 1
        self.active, self.unit = [x / heavy for x in weights], 1.0
        self.wish = [2 * e for e in range(m)]  # the literal that an edge had last: tried first
        self.forget()

    def over(self, x):
        """Whether what exceeds a cap by x is too much."""
        if self.less is None:
            return x >= 0
        return x > self.near or x >= -self.near and not self.less(x, 0)

    def forget(self):
        self.learned, self.watch, self.most = [], [[] for _ in range(2 * len(self.w))], 1500

    def start(self, caps):
        """Begin with new caps. What was learned stays true if none is larger."""
        if self.caps is None or any(x > y for x, y in zip(caps, self.caps)):
            self.forget()
            self.back(-1)
        else:
            self.back(0)
        self.caps = list(caps)
        self.room = list(caps)
        for l in self.trail:
            self.room[self.tail[l]] -= self.w[l >> 1]
        self.head = 0
        self.fresh, self.pause, self.since = True, 100, 0
        # A vertex that can take all its edges takes them, which only helps the
        # others; so on with what is left. The search need not decide these.
        self.taker = [None] * len(self.w)
        left = [sum(self.w[l >> 1] for l in row) for row in self.at]
        todo = [v for v in range(self.n) if not self.over(left[v] - caps[v])]
        done = set(todo)
        for v in todo:  # (it grows)
            self.clock()
            for l in self.at[v]:
                e = l >> 1
                if self.taker[e] is None:
                    self.taker[e] = l
                    u = self.tail[l ^ 1]
                    left[u] -= self.w[e]
                    if u not in done and not self.over(left[u] - caps[u]):
                        done.add(u)
                        todo.append(u)
        self.hard = [e for e, l in enumerate(self.taker) if l is None]

    def tails(self):
        """The ends that the edges leave."""
        value, tail = self.value, self.tail
        chosen = (2 * e if value[2 * e] else 2 * e + 1 if value[2 * e] is False else self.taker[e] for e in range(len(self.w)))
        return [None if l is None else tail[l] for l in chosen]  # (None: still open)

    def put(self, l, why):
        e = l >> 1
        self.value[l], self.value[l ^ 1] = True, False
        self.level[e], self.place[e], self.reason[e] = len(self.starts), len(self.trail), why
        self.trail.append(l)
        self.room[self.tail[l]] -= self.w[e]

    def back(self, level):
        """Undo all levels above this one (-1: everything)."""
        if level < 0:
            at = 0
        elif len(self.starts) > level:
            at = self.starts[level]
        else:
            return
        value, room, tail, w, wish = self.value, self.room if self.trail else None, self.tail, self.w, self.wish
        for l in self.trail[at:]:
            e = l >> 1
            value[l] = value[l ^ 1] = None
            room[tail[l]] += w[e]
            wish[e] = l
        del self.trail[at:], self.starts[max(level, 0):]
        self.head = at

    def spread(self):
        """All that follows from what is put so far; the vertex or the clause
        with a contradiction, or None."""
        value, w, at, tail, room, trail, watch = self.value, self.w, self.at, self.tail, self.room, self.trail, self.watch
        near, exact, put, clock = self.near, self.less is not None, self.put, self.clock
        while self.head < len(trail):
            clock()
            l = trail[self.head]
            self.head += 1
            v = tail[l]
            free = room[v] - near
            if free <= 0 and self.over(-room[v]):
                return v
            for f in at[v]:
                x = w[f >> 1]
                if x < free:
                    break
                if value[f] is None and (not exact or self.over(x - room[v])):
                    put(f ^ 1, v)
            no = l ^ 1
            row = watch[no]
            if row:
                keep = []
                for i, c in enumerate(row):
                    if c[0] == no:
                        c[0], c[1] = c[1], no
                    if value[c[0]]:
                        keep.append(c)
                        continue
                    for k in range(2, len(c)):
                        x = c[k]
                        if value[x] is not False:
                            c[1], c[k] = x, no
                            watch[x].append(c)
                            break
                    else:
                        keep.append(c)
                        if value[c[0]] is False:
                            keep += row[i + 1:]
                            watch[no] = keep
                            return c
                        put(c[0], c)
                watch[no] = keep
        return None

    def because(self, why, l):
        """The literals that together led to l, or (None) to a contradiction."""
        if type(why) is list:
            return [x ^ 1 for x in why if x != l]
        w, place, value, over = self.w, self.place, self.value, self.over
        x, before = -self.caps[why], len(self.trail)
        if l is not None:
            x, before = x + w[l >> 1], place[l >> 1]
        found = []
        for f in self.at[why]:  # (the heaviest first: few are enough)
            if value[f] and place[f >> 1] < before:
                found.append(f)
                x += w[f >> 1]
                if over(x):
                    break
        # without those that are not needed, the latest first
        for f in sorted(found, key=lambda f: -place[f >> 1]):
            if over(x - w[f >> 1]):
                x -= w[f >> 1]
                found.remove(f)
        return found

    def learn(self, why):
        """The clause that a contradiction teaches, its first literal the only
        one of the last level, and the level at which this one follows."""
        level, active, trail, reason = self.level, self.active, self.trail, self.reason
        now, seen, out, count, l, i = len(self.starts), set(), [], 0, None, len(trail) - 1
        while True:
            for q in self.because(why, l):
                e = q >> 1
                if level[e] and e not in seen:
                    seen.add(e)
                    active[e] += self.unit
                    if level[e] == now:
                        count += 1
                    else:
                        out.append(q ^ 1)
            while trail[i] >> 1 not in seen:
                i -= 1
            l = trail[i]
            i -= 1
            count -= 1
            if not count:
                break
            why = reason[l >> 1]
        # (a literal that follows from the others is left out)
        out = [q for q in out if reason[q >> 1] is None
               or any(level[x >> 1] and x >> 1 not in seen for x in self.because(reason[q >> 1], q ^ 1))]
        out.sort(key=lambda q: -level[q >> 1])
        return [l ^ 1] + out, level[out[0] >> 1] if out else 0

    def shorten(self):
        """Leave out half of the clauses, the long and old ones."""
        used = {id(c) for c in self.reason if type(c) is list}
        half = len(self.learned) // 2
        rank = sorted(range(len(self.learned)), key=lambda i: (len(self.learned[i]) > 3, i < half, len(self.learned[i])))
        stay = set(rank[:half])
        self.learned = [c for i, c in enumerate(self.learned) if i in stay or id(c) in used]
        self.watch = [[] for _ in self.watch]
        for c in self.learned:
            self.watch[c[0]].append(c)
            self.watch[c[1]].append(c)
        self.most += 300

    def run(self, steps):
        """True: there is one (tails()). False: there is none. None: not known
        after so many contradictions; the next call goes on."""
        if self.fresh:
            for v, row in enumerate(self.at):
                if self.over(-self.room[v]):
                    return False
                for f in row:
                    if self.value[f] is None and self.over(self.w[f >> 1] - self.room[v]):
                        self.put(f ^ 1, v)
            self.fresh = False
        value, active, clock = self.value, self.active, self.clock
        while True:
            why = self.spread()
            if why is not None:
                if not self.starts:
                    return False
                clause, level = self.learn(why)
                self.back(level)
                if len(clause) > 1:
                    self.watch[clause[0]].append(clause)
                    self.watch[clause[1]].append(clause)
                    self.learned.append(clause)
                self.put(clause[0], clause)
                self.unit *= 1.06
                if self.unit > 1e100:
                    active[:] = [x * 1e-100 for x in active]
                    self.unit *= 1e-100
                self.since += 1
                steps -= 1
                continue
            if steps <= 0:
                return None
            if self.since >= self.pause:
                self.since, self.pause = 0, self.pause * 1.1
                self.back(0)
                if len(self.learned) > self.most:
                    self.shorten()
                continue
            clock()
            best, pick = -1, None
            for e in self.hard:
                if active[e] > best and value[2 * e] is None:
                    best, pick = active[e], e
            if pick is None:
                return True
            self.starts.append(len(self.trail))
            self.put(self.wish[pick], None)


class _Prices:
    """The same question as _Learner's, by prices: whole numbers f(e) >= 0, one
    for each edge. A vertex can take only a set of edges that fits below its
    cap, and earns at most the largest sum of their prices then. If all
    vertices together can earn less than the sum of all prices there is no
    solution, whatever the prices are: so nothing rests on how they were found.
    (These are the dual solutions of the configuration linear program: N. Bansal
    and M. Sviridenko, The Santa Claus problem, STOC 2006; for graphs: T.
    Ebenlendr, M. Krcal and J. Sgall, Graph balancing: a special case of
    scheduling unrelated parallel machines, SODA 2008.)

    Good prices are found an edge at a time: with the others as they are, an
    end begins to want the edge at some price, and between those of the two
    ends is the best one, of which we take the middle (coordinate ascent). The
    same numbers show what the bound becomes if the edge leaves this end or the
    other, so an edge can often be settled at once. If that doesn't decide, the
    search tries both ends of an edge with a high price.

    For a vertex with many edges, whose sets take more than most steps to list,
    a bound by its room alone takes their place (bound), until enough of its
    edges are settled.

    EXAMPLES::

        sage: from _sage_graph import _Clock; from _sage_graph_orientation import _Prices
        sage: over = lambda x: x >= 0
        sage: s = _Prices(3, [(0, 1), (1, 2), (0, 2)], [3, 2, 2], [4, 4, 4], over, -1, _Clock(None)); s.run(1000), s.tails()
        (True, [0, 1, 2])
        sage: s = _Prices(3, [(0, 1), (1, 2), (0, 2)], [3, 2, 2], [3, 3, 3], over, -1, _Clock(None)); s.run(1000)
        False

    over is _Learner's; a set that fits below a cap weighs at most cap + near.
    """

    most = 3000

    def __init__(self, n, ends, weights, caps, over, near, clock):
        self.clock, self.over, self.near, self.work = clock, over, near, 0
        self.tail = [v for pair in ends for v in pair]
        self.w, self.at, self.bit = weights, [[] for _ in range(n)], [0] * len(self.tail)
        for e in sorted(range(len(ends)), key=lambda e: -weights[e]):
            for l in (2 * e, 2 * e + 1):
                self.at[self.tail[l]].append(l)
        for row in self.at:  # (the literals of a vertex, the heaviest edge first)
            for i, l in enumerate(row):
                self.bit[l] = 1 << i
        bits = max(weights).bit_length()
        self.price = [max(0, w >> bits - 30 if bits > 30 else w << 30 - bits) + 1 for w in weights]
        self.fine = bits + 30  # (so many more bits when prices are divided by weights)
        self.open = [True] * len(ends)
        # gain: the sum of the open edges' prices less what the vertices can earn
        self.gain = self.total = sum(self.price)
        self.usual = self.total // len(ends)
        self.value = [None] * len(self.tail)
        # the sets of open edges that a vertex can take, only those to which none can be
        # added, each with the room that it leaves, or if they are too many (room,); what they
        # earn; the most of it; and which sets have an edge and which don't
        self.sets, self.earns, self.top = [None] * n, [None] * n, [0] * n
        self.having, self.lacking = [None] * len(self.tail), [None] * len(self.tail)
        self.trail, self.tried = [], []
        self.queue, self.queued, self.must, self.may = [], [False] * len(ends), [], []
        for v in range(n):
            sets = self.largest(v, caps[v])
            self.place(v, (caps[v],) if sets is None else sets)
        for v in range(n):
            self.touch(v)

    def largest(self, v, cap):
        """The sets that leave v below cap and to which no edge can be added,
        each with the room that is left; None if there are too many."""
        row = [l for l in self.at[v] if self.open[l >> 1]]
        w, over, found, k, steps = [self.w[l >> 1] for l in row], self.over, [], len(row), 0
        rest, tail = [0] * (k + 1), [0] * (k + 1)
        for i in reversed(range(k)):
            rest[i], tail[i] = rest[i + 1] + w[i], tail[i + 1] + self.bit[row[i]]

        todo = [] if over(-cap) else [(0, cap, 0)]
        while todo and steps < self.most:
            steps += 1
            i, room, chosen = todo.pop()
            if not over(rest[i] - room):
                # nothing can be added: the edge left out last, the lightest
                # one of those, was too much together with these
                found.append((chosen + tail[i], room - rest[i]))
                continue
            todo.append((i + 1, room, chosen))
            if not over(w[i] - room):
                todo.append((i + 1, room - w[i], chosen + self.bit[row[i]]))
        self.clock(steps)
        self.work += steps
        return None if todo else found

    def place(self, v, sets):
        """Give v these sets (none at all: a contradiction), or, if they are
        too many, only a room, (room,)."""
        self.sets[v], open, price = sets, self.open, self.price
        if type(sets) is tuple:
            self.bound(v)
            return
        earns = [0] * len(sets)
        for l in self.at[v]:
            if open[l >> 1]:
                b, x, k = self.bit[l], price[l >> 1], 0
                having, lacking = self.having[l], self.lacking[l] = [], []
                for q, _ in sets:
                    if q & b:
                        having.append(k)
                        earns[k] += x
                    else:
                        lacking.append(k)
                    k += 1
        self.earns[v] = earns
        top = max(earns, default=0)
        self.gain += self.top[v] - top
        self.top[v] = top

    def bound(self, v):
        """What v can earn at most, by its room alone: with a rent p/q for each
        unit of weight, the rent of the whole room and what each edge is worth
        beyond its own rent. The best rent is that of the first edge that has
        no room left, if those with the best price for their weight go first
        (G. Dantzig, Discrete-variable extremum problems, Oper. Res. 5, 1957);
        any other is right too."""
        w, price, most = self.w, self.price, self.sets[v][0] + self.near
        row = [l >> 1 for l in self.at[v] if self.open[l >> 1]]
        self.clock(len(row) + 1)
        self.work += len(row)
        room, p, q = most, 0, 1
        for e in sorted(row, key=lambda e: -(price[e] << self.fine) // (max(w[e], 0) + 1)):
            room -= w[e]
            if room < 0:
                p, q = price[e], w[e]
                break
        total = p * most
        for e in row:
            x = price[e] * q - p * w[e]
            if x > 0:
                total += x
        self.earns[v] = p, q, total
        top = total // q
        self.gain += self.top[v] - top
        self.top[v] = top

    def touch(self, v):
        """The edges of v are to be looked at (again). One that is in none of
        its sets has to leave the other end; one that is in all can as well
        leave v."""
        sets = self.sets[v]
        loose = type(sets) is tuple
        if loose:
            fits = not self.over(sum(self.w[l >> 1] for l in self.at[v] if self.open[l >> 1]) - sets[0])
        for l in self.at[v]:
            e = l >> 1
            if self.open[e]:
                if loose:
                    if fits:
                        self.may.append(l)
                    elif self.over(self.w[e] - sets[0]):
                        self.must.append(l ^ 1)
                elif not self.having[l]:
                    self.must.append(l ^ 1)
                elif not self.lacking[l]:
                    self.may.append(l)
                if not self.queued[e]:
                    self.queued[e] = True
                    self.queue.append(e)

    def put(self, l):
        """Let the edge leave the end of l; whether both ends have sets then."""
        e, a, b = l >> 1, self.tail[l], self.tail[l ^ 1]
        self.trail.append((l, self.sets[a], self.sets[b]))
        self.open[e], self.value[l], self.value[l ^ 1] = False, True, False
        self.gain -= self.price[e]
        self.total -= self.price[e]
        bit, sets = self.bit[l], self.sets[a]
        if type(sets) is tuple:
            self.place(a, [] if self.over(self.w[e] - sets[0]) else (sets[0] - self.w[e],))
        else:
            self.place(a, [(q ^ bit, room) for q, room in sets if q & bit])
        self.place(b, self.without(b, l ^ 1))
        if not self.sets[a] or not self.sets[b]:
            return False
        self.touch(a)
        self.touch(b)
        return True

    def without(self, b, l):
        """The sets of b when the edge of l leaves its other end."""
        if type(self.sets[b]) is tuple:
            return self.sets[b]
        light = [(self.bit[f], self.w[f >> 1]) for f in reversed(self.at[b]) if self.open[f >> 1]]
        sets, bit, x = [], self.bit[l], self.w[l >> 1]
        for q, room in self.sets[b]:
            if q & bit:
                q ^= bit
                room += x
                # if an open edge can be added now, that is another one of the sets already
                if any(not self.over(y - room) for other, y in light if not q & other):
                    continue
            sets.append((q, room))
        self.clock(len(sets))
        return sets

    def back(self, length):
        """Undo all but the first edges put. The prices stay as they are."""
        changed = {}
        while len(self.trail) > length:
            l, changed[self.tail[l]], changed[self.tail[l ^ 1]] = self.trail.pop()
            e = l >> 1
            self.open[e], self.value[l], self.value[l ^ 1] = True, None, None
            self.gain += self.price[e]
            self.total += self.price[e]
        for v, sets in changed.items():
            self.place(v, sets)
        for v in changed:
            self.touch(v)

    def four(self, e):
        """The most that the first end can earn with e and without it (e's own
        price not counted), and the same for the second end."""
        found = []
        for l in (2 * e, 2 * e + 1):
            earns, one, none = self.earns[self.tail[l]], 0, 0
            if type(earns) is tuple:
                p, q, y = earns
                x = self.price[e] * q - p * self.w[e]
                if x > 0:
                    y -= x
                found += (y - p * self.w[e]) // q, y // q
                continue
            for k in self.having[l]:
                x = earns[k]
                if x > one:
                    one = x
            for k in self.lacking[l]:
                x = earns[k]
                if x > none:
                    none = x
            one -= self.price[e]
            found += one, none if none > one else one
        return found

    def settle(self, looks):
        """Better prices, and all edges that they settle; whether there is a
        contradiction. After so many looks at an edge only what is new counts."""
        price, tail, open, earns, top = self.price, self.tail, self.open, self.earns, self.top
        having, at = self.having, self.at
        queue, queued, must, may = self.queue, self.queued, self.must, self.may
        small, i, work = self.total // (100 * len(price)) + 1, 0, 0
        try:
            while True:
                if must:
                    l = must.pop()
                    if open[l >> 1]:
                        if not self.put(l):
                            return True
                    elif not self.value[l]:
                        return True
                    continue
                if self.gain > 0:
                    return True
                if may:
                    l = may.pop()
                    if open[l >> 1]:
                        must.append(l)
                    continue
                if i >= len(queue):
                    return False
                e = queue[i]
                i += 1
                queued[e] = False
                if not open[e]:
                    continue
                if i == looks:
                    small = self.total
                l = 2 * e
                a, b, x = tail[l], tail[l + 1], price[e]
                work += len(earns[a]) + len(earns[b])
                a1, a0, b1, b0 = self.four(e)
                # what the gain is if e leaves its first or its second end
                rest = self.gain - x + top[a] + top[b]
                if rest - a1 - b0 > 0:
                    must.append(l + 1)
                if rest - b1 - a0 > 0:
                    must.append(l)
                if must:
                    continue
                more = (a0 - a1 + b0 - b1 >> 1) - x
                if more:
                    x += more
                    price[e] = x
                    self.total += more
                    self.gain += more
                    for v, l, y in ((a, l, max(a0, a1 + x)), (b, l + 1, max(b0, b1 + x))):
                        row = earns[v]
                        if type(row) is tuple:
                            self.bound(v)
                        else:
                            for k in having[l]:
                                row[k] += more
                            self.gain += top[v] - y
                            top[v] = y
                    if not -small <= more <= small:
                        for v in (a, b):
                            for f in at[v]:
                                f >>= 1
                                if open[f] and not queued[f]:
                                    queued[f] = True
                                    queue.append(f)
        finally:
            for e in queue[i:]:
                queued[e] = False
            queue.clear()
            must.clear()
            may.clear()
            self.clock(i + 1)
            self.work += work + 100

    def run(self, work):
        """As _Learner's, but by the sets looked at."""
        self.work = 0
        while True:
            if not all(self.sets) or self.settle(max(300, 0 if self.tried else 20 * len(self.price))):
                if not self.tried:
                    return False
                length, l = self.tried.pop()
                self.back(length)
                self.must.append(l ^ 1)
                continue
            # (what follows for a vertex that has a list of its sets now)
            for v, sets in enumerate(self.sets):
                if type(sets) is tuple:
                    sets = self.largest(v, sets[0])
                    if sets is not None:
                        self.place(v, sets)
                        self.touch(v)
            if self.queue:
                continue
            left = [e for e, o in enumerate(self.open) if o]
            if not left:
                return True
            if 0 < self.total < self.usual * len(left) >> 3:  # (small prices would be too coarse)
                more = self.usual * len(left) // self.total + 1
                self.price = [x * more for x in self.price]
                self.earns = [row if type(row) is tuple else [x * more for x in row] for row in self.earns]
                self.top = [x * more for x in self.top]
                self.gain *= more
                self.total *= more
                for v, sets in enumerate(self.sets):
                    if type(sets) is tuple:
                        self.bound(v)
            best = None
            for e in left:
                a1, a0, b1, b0 = self.four(e)
                x, a, b = self.price[e], self.tail[2 * e], self.tail[2 * e + 1]
                p, q = self.top[a] + self.top[b] - x - a1 - b0, self.top[a] + self.top[b] - x - b1 - a0
                worth = x - max(p, q)
                if best is None or worth > best:
                    best, l = worth, 2 * e + (p > q)
            self.tried.append((len(self.trail), l))
            self.must.append(l)
            if self.work > work:  # (each call gets at least one step on)
                return None

    def tails(self):
        """As _Learner's."""
        return [self.tail[2 * e + (not x)] for e, x in enumerate(self.value[::2])]


class _Loads:
    """The search in one component: ends, and weights of any sign, the
    heaviest (without sign) first. less compares two sums, whole says whether
    the weights are whole numbers, near is _Learner's.

    An edge of negative weight w that leaves a is the same as w at both ends
    for certain, and an edge of weight -w that leaves b. So the search has
    only weights that are not negative, and base[v] is what v has anyway.

    EXAMPLES::

        sage: from _sage_graph import _Clock; from _sage_graph_orientation import _Loads
        sage: search = _Loads(3, [(0, 1), (1, 2)], [3, 2], lambda x, y: x < y, True, 0, _Clock(None))
        sage: search.loads(search.below(4)), search.below(3) is None
        ([3, 0, 2], True)
    """

    def __init__(self, n, ends, weights, less, whole, near, clock):
        self.n, self.ends, self.weights, self.less, self.whole, self.clock = n, ends, weights, less, whole, clock
        self.base, self.turned = [0] * n, [bool(less(w, 0)) for w in weights]
        for (a, b), w, turned in zip(ends, weights, self.turned):
            if turned:
                self.base[a] += w
                self.base[b] += w
        self.size = [-w if turned else w for w, turned in zip(weights, self.turned)]
        self.random = 1  # (its own numbers: the same answer each time)
        self.learner = _Learner(n, ends, self.size, None if whole else less, near, clock)

    def largest(self, values):
        values = iter(values)
        top = next(values)
        for x in values:
            if self.less(top, x):
                top = x
        return top

    def loads(self, tails):
        load = [0] * self.n
        for v, w in zip(tails, self.weights):
            load[v] = load[v] + w
        return load

    def other(self, tails):
        """From the edges as they are to those with positive weights, or back."""
        return [a + b - v if turned else v for (a, b), v, turned in zip(self.ends, tails, self.turned)]

    def first(self):
        """A good orientation: each edge, the heaviest first, leaves the end
        with the smaller load; then single edges are turned round as long as
        the larger load of their two ends falls."""
        load, tails = [0] * self.n, []
        for e, (a, b) in enumerate(self.ends):
            v = b if self.less(load[b], load[a]) else a
            tails.append(v)
            load[v] = load[v] + self.weights[e]
        for _ in range(20):
            changed = False
            for e, (a, b) in enumerate(self.ends):
                self.clock()
                v, w = (a, b) if tails[e] == a else (b, a)
                x, y = load[v] - self.weights[e], load[w] + self.weights[e]
                if self.less(self.largest((x, y)), self.largest((load[v], load[w]))):
                    tails[e], load[v], load[w], changed = w, x, y, True
            if not changed:
                break
        return self.keep(self.other(tails))

    def keep(self, tails):
        """This orientation for the edges as they are; the next search starts
        from it."""
        self.learner.back(0)  # (which sets wishes too)
        self.learner.wish = [2 * e + (v == b) for e, ((_, b), v) in enumerate(zip(self.ends, tails))]
        return self.other(tails)

    def densest(self):
        """For whole numbers: a bound that the least load cannot be below. For
        any set of vertices the edges between them weigh as much as leaves these
        vertices, so one has the mean of it or more. The sets here are all that
        are left as the vertex with the lightest edges goes, one after the other
        (M. Charikar, Greedy approximation algorithms for finding dense
        components in a graph, APPROX 2000)."""
        load, at = list(self.base), self.learner.at
        for e, (a, b) in enumerate(self.ends):
            load[a] += self.size[e]
            load[b] += self.size[e]
        total, best = sum(self.base) + sum(self.size), None
        heap, left = [(x, v) for v, x in enumerate(load)], self.n
        heapq.heapify(heap)
        while left:
            x, v = heapq.heappop(heap)
            if x != load[v]:
                continue  # (an old entry, or v has gone)
            self.clock(len(at[v]))
            mean = -(-total // left)
            if best is None or mean > best:
                best = mean
            total, left, load[v] = total - x, left - 1, None
            for l in at[v]:
                u = self.learner.tail[l ^ 1]
                if load[u] is not None:
                    load[u] -= self.size[l >> 1]
                    heapq.heappush(heap, (load[u], u))
        return best

    def walk(self, caps, steps):
        """Look for an orientation that keeps to the caps by turning single
        edges away from vertices that have too much, each time the one that
        leaves the least too much in all, but not one turned shortly before
        (tabu search: F. Glover, ORSA J. Computing 1, 1989). It may find none
        though there is one. For whole numbers only, and caps from 0 on."""
        ends, size = self.ends, self.size
        load, rows = [-c for c in caps], [set() for _ in caps]
        tails = [self.learner.tail[l] for l in self.learner.wish]
        for e, v in enumerate(tails):
            load[v] += size[e]
            rows[v].add(e)
        over = [v for v, x in enumerate(load) if x > 0]
        spot, rest, random = {v: i for i, v in enumerate(over)}, [0] * len(ends), self.random
        for now in range(steps):
            if not over:
                return tails
            if not now & 255:
                self.clock(256)
            random = random * 1103515245 + 12345 & 0x7fffffff
            v = over[(random >> 8) % len(over)]
            much, best, late = load[v], None, None
            for e in rows[v]:
                a, b = ends[e]
                u, x = b if v == a else a, size[e]
                y = load[u]
                more = x if y > 0 else y + x if y + x > 0 else 0
                more -= x if x < much else much
                if rest[e] <= now:
                    if best is None or more < best:
                        best, pick, to = more, e, u
                elif best is None and (late is None or rest[e] < late):
                    late, pick, to = rest[e], e, u
            x = size[pick]
            rows[v].discard(pick)
            rows[to].add(pick)
            tails[pick] = to
            load[v] -= x
            load[to] += x
            rest[pick] = now + 4 + (random >> 16) % 8
            if load[v] <= 0:
                i, u = spot.pop(v), over.pop()
                if u != v:
                    over[i], spot[u] = u, i
            if load[to] > 0 and to not in spot:
                spot[to] = len(over)
                over.append(to)
        self.random = random
        return None

    def parts(self):
        """The parts into which the edges fall that _Learner has not settled at
        once: the edges, the vertices, and _Prices for each."""
        s = self.learner
        s.back(0)
        head = list(range(self.n))

        def find(v):
            while head[v] != v:
                head[v] = v = head[head[v]]
            return v
        hard = [e for e in s.hard if s.value[2 * e] is None]
        for e in hard:
            a, b = self.ends[e]
            head[find(a)] = find(b)
        rows, parts = {}, []
        for e in hard:
            rows.setdefault(find(self.ends[e][0]), []).append(e)
        for row in rows.values():
            number = {}
            for e in row:
                for v in self.ends[e]:
                    number.setdefault(v, len(number))
            ends = [(number[a], number[b]) for a, b in (self.ends[e] for e in row)]
            parts.append((row, list(number), _Prices(
                len(number), ends, [self.size[e] for e in row], [s.room[v] for v in number],
                s.over, -1 if self.whole else s.near, self.clock)))
        return parts

    def below(self, bound, short=False):
        """An orientation with every load less than bound, or None if there is
        none; False if a short search doesn't find out."""
        s, caps = self.learner, [bound - x for x in self.base]
        s.start(caps)
        answer = s.run(10)
        if answer is None:
            parts, steps, tails = self.parts(), 25, s.tails()
        while answer is None:
            if self.whole:
                # (many edges: more time for the walk, as there are often many solutions)
                dense = len(self.ends) >= 4 * self.n and steps > 25
                found = self.walk([x - 1 for x in caps], (400 if dense else 40) * steps)
                if found:
                    return self.keep(found)
            left = []
            for part in parts:
                row, vertices, prices = part
                found = prices.run(8000 * steps)
                if found is False:
                    return None
                if not found:
                    left.append(part)
                else:
                    for e, v in zip(row, prices.tails()):
                        tails[e] = vertices[v]
            parts = left
            if not parts:
                return self.keep(tails)
            if short:
                return False
            steps *= 2
            answer = s.run(2 * steps)
        return self.keep(s.tails()) if answer else None


def _least_load(n, ends, weights, tick=None):
    """An orientation in which the largest sum of the weights that leave a
    vertex, over all vertices, is as small as possible: for each component
    one is found and then made better until the search shows that nothing
    better is left. NP-hard (Asahiro, Miyano, Ono and Zenmyo, Graph
    orientation algorithms to minimize the maximum outdegree, 2006), so the
    search can take very long.

    EXAMPLES::

        sage: from _sage_graph_orientation import _least_load
        sage: _least_load(3, [(0, 1), (1, 2), (0, 2)], [5, 1, 1])
        [0, 1, 2]
    """
    from functools import cmp_to_key
    import operator
    if not ends:
        return []
    clock = _work_clock(tick)
    clock(n + len(ends))
    weights = [_exact_weight(w) for w in weights]
    try:
        # numbers with exact fractions: whole multiples of one of them
        ratios = [_ratio(w) for w in weights]
        common = math.lcm(*(q for _, q in ratios))
        weights = [p * (common // q) for p, q in ratios]
        unit = math.gcd(*weights) or 1
        weights, less, near = [w // unit for w in weights], operator.lt, 0
        whole = True
    except TypeError:
        whole = False
        weights, less, near = _sums_as_ints(weights, clock)
    same = all(not less(w, weights[0]) and not less(weights[0], w) for w in weights)
    if same and less(0, weights[0]):
        return _least_outdegree(n, ends, clock=clock)

    # the components, each with its edges, the heaviest first
    top = list(range(n))

    def head(v):
        while top[v] != v:
            top[v] = v = top[top[v]]
        return v
    for a, b in ends:
        top[head(a)] = head(b)

    def size(e):
        return -weights[e] if less(weights[e], 0) else weights[e]
    heavy = cmp_to_key(lambda e, f: -1 if less(size(f), size(e)) else 1 if less(size(e), size(f)) else 0)
    parts = {}
    for e in sorted(range(len(ends)), key=heavy):
        parts.setdefault(head(ends[e][0]), []).append(e)
    tails, tasks = [None] * len(ends), []
    for part in parts.values():
        number = {}
        for e in part:
            for v in ends[e]:
                number.setdefault(v, len(number))
        search = _Loads(len(number), [(number[a], number[b]) for a, b in (ends[e] for e in part)],
                        [weights[e] for e in part], less, whole, near, clock)
        found = search.first()
        tasks.append((search.largest(search.loads(found)), len(tasks), part, list(number), search, found))
    # the worst component first: the others need not be better than it is
    needed = 0 if len({v for pair in ends for v in pair}) < n else None  # (a vertex without edges has load 0)
    tasks.sort(key=cmp_to_key(lambda s, t: -1 if less(t[0], s[0]) else 1 if less(s[0], t[0]) else s[1] - t[1]))
    for value, _, part, names, search, found in tasks:
        total, weight = 0, search.weights
        for w in weight:
            total = total + w
        plain = not any(less(w, 0) for w in weight)
        # no orientation is better than the mean load, the heaviest edge or what
        # another component needs
        least = [x for x in (needed, weight[0] if plain else None) if x is not None]
        if whole:
            low, least = max(least + [-(-total // search.n)]), max(least + [search.densest()])
            # first the bounds that are settled at once, by halves
            for _ in range(20):
                if value - low < 2 or least >= value:
                    break
                middle = (low + value) // 2
                better = search.below(middle + 1, True) if middle >= least else None
                if better:
                    found, value = better, max(search.loads(better))
                else:
                    low = middle + 1
                    if better is None:
                        least = max(least, low)
        while (least < value) if whole else less(total, value * search.n) and all(less(x, value) for x in least):
            better = search.below(value)
            if better is None:
                break
            found, value = better, search.largest(search.loads(better))
        if needed is None or less(needed, value):
            needed = value
        for e, v in zip(part, found):
            tails[e] = names[v]
    return tails
