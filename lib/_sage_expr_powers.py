"""Powers and signs in symbolic expressions, loaded on first use: Taylor
polynomials, the coefficients of expressions that are no polynomials, the
ordered substitution, and the signs that canonicalize_radical keeps."""

from _sage_expr import (Expression, _Fraction, _SeriesExpr, _call, _expr, _inexact, _one, _py_number, _sym_s,
                        _var_name, e, log, pi)


def exponent_number(v):
    """_py_number's value of an exponent or an order, a real float that has
    an exact short form as that rational (2.0 is 2, 0.5 is 1/2)."""
    if isinstance(v, (float, int, _Fraction)) or type(v).__name__ in ("RealNumberMP", "_RealLiteralMP"):
        if v - v == 0 and _inexact(v):
            from sage_all import QQ
            return QQ(v.exact_rational() if hasattr(v, "exact_rational") else _Fraction(float(v)))
    return v


def same_exponent(a, b):
    """Whether two values of _py_number are one exponent: x^2.0 and x^2, and
    0.1 is 1/10, in the less precise one's field (2 - 2^-60 with 100 bits is
    not 2)."""
    if a is None or b is None or isinstance(a, complex) or isinstance(b, complex):
        return False
    if a == b:
        return True
    ps = [v._R._prec if hasattr(v, "_R") else 53 for v in (a, b) if _inexact(v)]
    if not ps:
        return False
    from _sage_real import RealField
    F = RealField(min(ps))
    return bool(F(a) == F(b))


def temporaries(n, *exprs):
    """n symbols for a computation's own use, none of them in exprs."""
    names = {t for f in exprs for t in f._names()}
    out, i = [], 0
    while len(out) < n:
        t = "__sagebrush_t%d" % i
        i += 1
        if t not in names:
            out.append(Expression("s%d:%s" % (len(t), t)))
    return out


def temporary(*exprs):
    return temporaries(1, *exprs)[0]


def subs_inner_first(s, rules):
    """The substitution of rules (serializations) in s, the operands before
    the whole: {x + 1: y, x: 1} takes x + 1 to 1 + 1 = 2, where x + 1 no
    longer occurs.  (The engine's subs matches the whole first, which is the
    same unless one key can occur in, or be made from, the operands of
    another.)"""
    keys = tuple(rules)
    done = {}

    def go(t):
        if t in done:
            return done[t]
        r, changed, op = t, False, ()
        if any(k in t for k in keys):
            op = _call("operator", t)
            if len(op) > 1:
                kids = dict.fromkeys(op[1:])
                changed = [u for c in kids for v in (go(c),) if v != c for u in (c, v)]
                if changed:
                    r = _call("subs", t, *changed)[0]
        # (a sum or a product whose operands changed isn't matched again, as
        # in Sage: x + y with x and y exchanged is not a rule's x + y)
        if not changed or op[0] not in ("add", "mul"):
            r = rules.get(r, r)
        done[t] = r
        return r
    return Expression(go(s))


def taylor_polynomial(self, *args):
    if len(args) == 3 and not isinstance(args[0], (tuple, list)):
        points, n = [args[:2]], args[2]
    elif len(args) >= 2 and all(isinstance(t, (tuple, list)) and len(t) == 2 for t in args[:-1]):
        points, n = args[:-1], args[-1]
    else:
        raise ValueError("taylor(x, a, n): expected a variable, a point and an order")
    q = exponent_number(n if _inexact(n) else _py_number(_expr(n)._s))
    if _inexact(q) or q is None or q != int(q):
        raise NotImplementedError("Wrong arguments passed to taylor. See taylor? for more details.")
    n = int(q)
    points = [(_var_name(v), _expr(a)) for v, a in points]
    if len(points) > 1:
        return taylor_several(self, points, n)
    (v, a), = points
    x = Expression(_sym_s(v))
    if repr(a) in ("+Infinity", "-Infinity"):
        # in 1/x, at 0
        t = temporary(self)
        return self.subs({x: 1 / t}).taylor(t, 0, n).subs({t: 1 / x})
    t = _one("taylor", self._s, v, a._s, str(n))
    # (the engine keeps the first nonzero term even past the order:
    # taylor(x, x, 0, 0) is 0)
    try:
        N, cs = _SeriesExpr(t, x, a, n + 1)._laurent()
    except ValueError:
        return t
    keep = [(i - N, c) for i, c in enumerate(cs) if not c.is_trivial_zero()]
    if all(i <= n for i, c in keep):
        return t
    return sum((c * (x - a) ** i for i, c in keep if i <= n), _expr(0))


def taylor_several(self, points, n):
    """The terms of total degree at most n in the x - a, for the
    (x, a) of points: the Taylor polynomial in t of the expression at
    a + t*(x - a), at t = 1."""
    if len({v for v, a in points}) < len(points):
        raise TypeError("a Taylor polynomial in several variables needs different variables")
    for v, a in points:
        if repr(a) in ("+Infinity", "-Infinity"):
            # (in 1/x, at 0)
            s, x = temporary(self, *[a for v, a in points]), Expression(_sym_s(v))
            ps = [(_var_name(s), _expr(0)) if w == v else (w, b) for w, b in points]
            return taylor_several(self.subs({x: 1 / s}), ps, n).subs({s: 1 / x})
    t, *us = temporaries(1 + len(points), self, *[a for v, a in points])
    us = [(Expression(_sym_s(v)), a, u) for (v, a), u in zip(points, us)]
    f = self.subs({x: a + t * u for x, a, u in us}).taylor(t, 0, n)
    return f.subs({t: 1}).expand().subs({u: x - a for x, a, u in us})


def coefficient(self, x, n):
    if isinstance(n, str):
        raise TypeError("no canonical coercion from <class 'str'> to Symbolic Ring")
    x = _expr(x)
    if isinstance(n, complex) and complex(n).imag == 0:
        n = complex(n).real
    # (a real number as it is: one of RealField(100) has no symbolic form)
    r = n if _inexact(n) else _py_number(_expr(n)._s)
    q = exponent_number(r)
    n = _expr(n if q is None or isinstance(q, complex) else q)
    if isinstance(q, _Fraction) and q.denominator == 1:
        q = int(q)
    if x.is_symbol():
        if isinstance(q, int) and q >= 0:
            try:
                return _one("coefficient", self._s, _var_name(x), str(q))
            except ValueError:
                pass  # (not a polynomial in x)
    elif q != 1:
        raise TypeError("n != 1 only allowed for s being a variable")
    # (by value: x^2.0 is a term of order 2)
    return sum((c for k, c in power_terms(self, x)
                if k == n._s or same_exponent(_py_number(k), r)), _expr(0))


def power_terms(self, x):
    """[(n, c), ...] with the expansion of self equal to the sum of the
    c*x^n: n (a serialization) the exponent of x among a term's factors,
    c the sum of the other factors' products, which may hold x inside
    (sin(x), 1/(x + 1)). x a variable or another expression."""
    def factors(t):
        for u in t.operands() if t._op()[0] == "mul" else [t]:
            b, k = u.operands() if u._op()[0] == "pow" else (u, _expr(1))
            yield u, b, k
    f = self.expand()
    out = {}
    if x._s[:1] in ("n", "z"):
        return [("n0/1;", f)]
    product = {b._s: k._s for u, b, k in factors(x)} if x._op()[0] == "mul" else None
    if product and any(_py_number(b) is not None and k == "n1/1;" for b, k in product.items()):
        return [("n0/1;", f)]
    for t in f.operands() if f._op()[0] == "add" else [f]:
        n, c = _expr(0), _expr(1)
        if product is not None:
            own = {b._s: k._s for u, b, k in factors(t)}
            n = _expr(int(all(own.get(b) == k for b, k in product.items())))
        for u, b, k in factors(t):
            if product is not None:
                if n._s != "n1/1;" or b._s not in product:
                    c = c * u
            elif u._s == x._s or x.is_symbol() and b._s == x._s:
                n = n + (k if x.is_symbol() else 1)
            else:
                c = c * u
        out.setdefault(n._s, []).append(c)
    return [(n, sum(cs[1:], cs[0])) for n, cs in out.items()]


def coefficients(self, x, sparse):
    """The coefficients of an expression that is no polynomial in x."""
    # not a polynomial: other powers of x, by exponent
    v = _var_name(x if x is not None else self._default_var())
    # (a factor (x + 1)^k or 2^x, not e^x, beside the power of x: the
    # whole term is the coefficient of x^0, as in Sage)
    terms, rest = [], []
    for n, c in power_terms(self, Expression(_sym_s(v))):
        for t in c.operands() if c._op()[0] == "add" else [c]:
            if any(v in k._names() and repr(b) != "e" or v in b._names() and b._op()[0] == "add"
                    for u in (t.operands() if t._op()[0] == "mul" else [t]) if u._op()[0] == "pow"
                    for b, k in [u.operands()]):
                rest.append(t * Expression(_sym_s(v)) ** Expression(n))
            else:
                terms.append((n, t))
    byn = {}
    for n, t in terms + [("n0/1;", t) for t in rest]:
        if n not in byn:
            # (x^2 and x^2.0 are one power, written as the first)
            n = next((k for k in byn if same_exponent(_py_number(k), _py_number(n))), n)
        byn[n] = byn[n] + t if n in byn else t
    terms = [(n, c) for n, c in byn.items() if not c.is_trivial_zero()]
    # (by exponent, 0.5 between 0 and 1; symbolic ones last)
    ks = [exponent_number(_py_number(n)) for n, c in terms]
    real = [isinstance(k, (int, _Fraction)) for k in ks]
    order = sorted(range(len(terms)), key=lambda i: (0, ks[i]) if real[i] else (1, 0))
    if not sparse:
        if any(not r or k != int(k) for r, k in zip(real, ks)):
            raise ValueError("cannot return dense coefficient list with noninteger exponents")
        if any(k < 0 for k in ks):
            raise ValueError("cannot return dense coefficient list with negative valuation")
        n = 1 + max((int(k) for k in ks), default=0)
        import _capacity
        if 8 * n > _capacity.heap_figure() // 4:
            import _memguard
            raise _memguard.memory_guard("The list of %d coefficients" % n, 8 * n, _capacity.heap_figure() // 4, "one list")
        out = [_expr(0)] * n
        for k, (_, c) in zip(ks, terms):
            out[int(k)] = c
        return out
    return [[c, k if isinstance(k, (int, _Fraction)) else Expression(n)]
            for n, c, k in ((*terms[i], _py_number(terms[i][0])) for i in order)]


def signs_kept(f):
    """(g, back) with f = g.subs(back), where g has a fresh symbol t = -b in
    each power (a*(-b))^q and logarithm log(a*(-b)), for a > 0 a number, b a
    variable or a sum: canonicalize_radical then keeps sqrt(-x), where
    I*sqrt(x) has the other sign for x < 0.  A power or logarithm of b
    itself in f leaves (-b)^q as it is, to be combined with it."""
    back = {}
    if "n-" not in f._s:
        return f, back
    nodes, seen, todo = [], set(), [f]
    while todo:
        u = todo.pop()
        if u._s in seen:
            continue
        seen.add(u._s)
        op = u._op()
        if not u._names():
            continue
        if op[0] == "pow" and not op[1] == e._s:
            q = _py_number(op[2])
            if not isinstance(q, int):
                nodes.append((u, Expression(op[1]), Expression(op[2])))
        elif op[0] == "fun:log" and len(op) == 2:
            nodes.append((u, Expression(op[1]), None))
        todo.extend(Expression(t) for t in op[1:])
    split = []
    for u, b, q in nodes:
        g = b.factor() if b._op()[0] == "add" else b
        fs = g.operands() if g._op()[0] == "mul" else [g]
        c = 1
        rest = []
        for t in fs:
            k = _py_number(t._s)
            if isinstance(k, (int, _Fraction)):
                c = c * k
            else:
                rest.append(t)
        split.append((u, q, c, rest))
    def held(k, u):
        return k is not u and k._s in u._s

    def with_reciprocals(ts):
        # (sqrt(-1/x)*sqrt(x) is I: its sign isn't moved to x)
        return {s for t in ts for s in (t._s, (1 / t)._s)}

    def choices(u, q, rest):
        """The factors that can take the sign, the best one last: [(factor's
        index, what is negated, its exponent there), ...]."""
        out = []
        for j, t in enumerate(rest):
            op, k = t._op(), 1
            if op[0] == "pow":
                n = _py_number(op[2])
                # (sqrt(-1/x^3) is sqrt((-x)^(-3)) for x of both signs, as is
                # sqrt(-x^5), but not sqrt(-x^3))
                if isinstance(n, int) and (n == -1 or n % 4 == 1 and q is not None and q._s.endswith("/2;")):
                    t, k = Expression(op[1]), n
                    op = t._op()
            # (a factor whose negative is the base of a power inside this
            # one: sqrt(-x*sqrt(-x)) is (-x)^(3/4))
            inner = k == 1 and any(held(v, u) and d < 0 and [r._s for r in rs] == [t._s] for v, _, d, rs in split)
            # (a power that holds another of the nodes takes the sign whole)
            power = op[0] == "pow" and any(held(v, u) and v._s in t._s for v, _, _, _ in split)
            if inner or power or op[0] in ("symbol", "add") or op[0].startswith("fun:"):
                ks = [q for q in map(_py_number, op[1:]) if isinstance(q, (int, _Fraction))] if op[0] == "add" else []
                # (a sum with a negative constant term, sqrt(1 - x^2) =
                # sqrt(x + 1)*sqrt(1 - x); else the last variable, function or
                # sum of the numerator, where sqrt(-y/x) = sqrt(-y)/sqrt(x)
                # holds for positive x and y; else one of the denominator)
                out.append(((inner, power or any(n < 0 for n in ks), k > 0, max(t._names(), default=""), j), j, t, k))
        return [c[1:] for c in sorted(out, key=lambda c: c[0])]

    # Each node's factor, and the others are left as they are: a node whose
    # factors all are so elsewhere keeps its sign out (sqrt(-x*y)*sqrt(-x) is
    # I*x*sqrt(-y)).
    options = {u._s: choices(u, q, rest) for u, q, c, rest in split if c < 0}
    chosen = {}

    def left(u, c, rest):
        o = chosen.get(u._s)
        return with_reciprocals(t for j, t in enumerate(rest) if o is None or j != o[0])

    fixed = {u._s: with_reciprocals(rest) for u, q, c, rest in split if c > 0}
    for u, q, c, rest in split:
        if options.get(u._s):
            chosen[u._s] = options[u._s][-1]
    for _ in range(4):
        before = dict(chosen)
        for u, q, c, rest in split:
            if c >= 0:
                continue
            plain = set()
            for v, _, d, rs in split:
                # (sqrt(x*sqrt(-x)) is sqrt(x)*(-x)^(1/4): not beside it)
                if v is not u and not held(u, v) and not held(v, u):
                    plain |= fixed[v._s] if d > 0 else left(v, d, rs)
            chosen[u._s] = next((o for o in reversed(options[u._s])
                                 if o[1]._s not in plain or o[2] == 1 and o[1]._op()[0] == "pow"), None)
        if chosen == before:
            break
    rules, made = {}, {}
    for u, q, c, rest in split:
        o = chosen.get(u._s)
        if c >= 0 or o is None:
            continue
        i, t, k = o
        if any(held(v, u) and v._s not in rest[i]._s and (chosen.get(v._s) is None or chosen[v._s][1]._s != t._s) for v, _, _, _ in split):
            continue  # (a power inside this one, beside the factor taken)
        neg = (-t).expand() if t._op()[0] == "add" else -t
        t = made.get(neg._s)
        if t is None:
            t = made[neg._s] = temporaries(len(made) + 1, f)[-1]
            back[t] = neg
        b = _expr(-c) * t ** k
        for j, w in enumerate(rest):
            if j != i:
                b = b * w
        rules[u] = log(b) if q is None else b ** q
    if not rules:
        return f, {}
    # (the outer ones first: their values hold the inner ones as they were)
    for u in sorted(rules, key=lambda u: -len(u._s)):
        f = _one("subs", f._s, u._s, rules[u]._s)
    return f, back


def certainly_irrational(v):
    """Whether the constant v is an algebraic number of degree > 1 (sqrt(2)):
    exactly, through QQbar, or a transcendental one: a*pi + b and a*e^c + b
    (Lindemann), a*log(r) + b for a rational r > 0, r != 1, with a, b and c
    algebraic and a, c nonzero; False when that is not established."""
    def algebraic(t):
        try:
            import _sage_qqbar
            return _sage_qqbar._from_expr(t)
        except Exception:
            return None
    a = algebraic(v)
    if a is not None:
        return a._gen is not None and a.degree() > 1
    v = v.expand()
    rest = [t for t in (v.operands() if v._op()[0] == "add" else [v]) if algebraic(t) is None]
    if len(rest) != 1:
        return False
    fs = [u for u in (rest[0].operands() if rest[0]._op()[0] == "mul" else [rest[0]]) if algebraic(u) is None]
    if len(fs) != 1:
        return False
    op = fs[0]._op()
    if op[0] == "pow" and op[1] == e._s:
        c = algebraic(Expression(op[2]))
        return c is not None and not c.is_zero()
    if op[0] == "pow" and op[1] == pi._s:
        k = _py_number(op[2])
        return isinstance(k, (int, _Fraction)) and k != 0
    if op[0] in ("fun:sin", "fun:cos", "fun:tan", "fun:arctan", "fun:arcsin") and len(op) == 2:
        # (of a nonzero algebraic number, by the same theorem)
        c = algebraic(Expression(op[1]))
        return c is not None and not c.is_zero()
    if op[0] == "fun:log" and len(op) == 2:
        r = _py_number(op[1])
        return isinstance(r, (int, _Fraction)) and r > 0 and r != 1
    return fs[0]._s in (pi._s, e._s)
