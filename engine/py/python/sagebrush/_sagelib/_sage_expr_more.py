"""The exact sign of a constant relation, loaded only when the engine and the
double enclosure cannot decide it (lib/_sage_expr.py _exact_sign): its
algebraic number under a degree cap, after factors proven 0 are pruned."""

from _sage_expr import Expression, _rat_s


_EXACT_SIGN_MAX_DEGREE = 32
_CAPPED = "capped"


def _exact_degree_bound(e):
    """An upper bound for the degree over QQ of a constant built from
    rationals, I, sums, products, rational powers and abs, from its tree
    (abs(z) has degree at most 2*deg(z)^2), or None for any other node; it
    stops past 2^20."""
    from fractions import Fraction
    import operator as o
    from _sage_poly import QQ
    stack, total = [e], 1
    while stack:
        x = stack.pop()
        try:
            Fraction(QQ(x))
            continue
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            pass
        if str(x) == "I":
            total *= 2
            continue
        op = x.operator()
        args = x.operands()
        if op is o.pow and len(args) == 2:
            try:
                q = Fraction(QQ(args[1]))
            except (TypeError, ValueError, ArithmeticError, NotImplementedError):
                return None
            total *= q.denominator
            stack.append(args[0])
        elif op in (o.add, o.mul):
            stack.extend(args)
        elif x._op()[0] == "fun:abs" and len(args) == 1:
            b = _exact_degree_bound(args[0])
            if b is None:
                return None
            total *= 2 * b * b
        else:
            return None
        if total > 1 << 20:
            break
    return total


def _prune_zero(e):
    """e with each product holding a factor proven exactly 0 (an algebraic
    factor under the degree cap) replaced by 0, and such zero terms dropped
    from sums: d*(sqrt(5) + ... + sqrt(19)) with d a denesting identity's
    difference is 0 without building the large field, as Sage proves it."""
    import operator as o
    op = e.operator()
    if op is o.mul:
        fs = e.operands()
        for f in fs:
            if not f.variables() and _exact_sign_capped(f) == 0:
                return Expression(_rat_s(0))
        return e
    if op is o.add:
        ts = [_prune_zero(t) for t in e.operands()]
        r = Expression(_rat_s(0))
        for t in ts:
            r = r + t
        return r
    return e


def _exact_sign(d):
    """The sign of a constant made of rationals, I, sums, products, rational
    powers and abs, decided exactly: 0, 1, -1, or "c" (not real); None when it
    cannot be decided (another kind of constant, or past the degree cap), as
    Sage leaves an unprovable relation False.  Products with a factor proven 0
    are pruned first (_prune_zero)."""
    if len(d._s) > 4000:
        return None
    try:
        d = _prune_zero(d)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError, RecursionError):
        pass
    r = _exact_sign_capped(d)
    return None if r == _CAPPED else r


def _exact_sign_capped(d):
    """The sign of a constant made of rationals, I, sums, products, rational
    powers and abs, decided exactly as an algebraic number: 0, 1, -1, or
    "c" (not real); _CAPPED when its degree is past _EXACT_SIGN_MAX_DEGREE
    (refused from the expression tree's bound, before any field is built, or
    by the algebraic numbers' own degree check, under that cap); None for
    any other constant.  (bool(q*sqrt(2) < p) was False for p^2 - 2*q^2 = 1
    with p, q near 10^7: the double enclosure of the difference held 0;
    bool(8*4^(1/4)*sqrt(2) == 16) was False.)"""
    if len(d._s) > 4000:
        return None
    import _sage_qqbar
    old = _sage_qqbar._degree_cap
    # (a stricter cap already set stays)
    cap = _EXACT_SIGN_MAX_DEGREE if old is None else min(old, _EXACT_SIGN_MAX_DEGREE)
    try:
        bound = _exact_degree_bound(d)
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, AttributeError, RecursionError):
        bound = None
    if bound is not None and bound > cap:
        return _CAPPED
    _sage_qqbar._degree_cap = cap
    try:
        a = _sage_qqbar._convert(d)
        if a == 0:
            return 0
        if a.imag() != 0:
            return "c"
        return 1 if a > 0 else -1
    except NotImplementedError as e:
        return _CAPPED if "more than %d" % cap in str(e) else None
    except (TypeError, ValueError, ArithmeticError, MemoryError):
        return None
    finally:
        _sage_qqbar._degree_cap = old


def _equal_algebraic(a, b):
    """Whether the constants a and b are the same algebraic number, however each is written: each by itself as an element
    of QQbar, so that no field of both is built; None where that isn't decided (pi, say).
    A sum beside 0 is its first term beside the others.

    EXAMPLES::

        sage: bool(SR(8)^(1/8) == SR(2)^(3/8)), bool(SR(8)^(1/8) - SR(2)^(3/8) == 0), bool(SR(8)^(1/8) <= SR(2)^(3/8))
        (True, True, True)
        sage: r = AA(2).sqrt(); a = r^SR(3/4); b = r^(3/4); bool(a == b), bool(b != a), b in [a], bool(a == r^(4/5))
        (True, False, True, False)
    """
    import _sage_expr
    import _sage_qqbar
    if len(a._s) + len(b._s) > 4000 or any(e.is_relational() or _sage_expr._has_float(e) for e in (a, b)):
        return None
    if any(_sage_expr._quick_signs(a - b)):
        return False
    for x, y in ((a, b), (b, a)):
        if x._s == "n0/1;" and y._op()[0] == "add":
            terms = y.operands()
            a, b = terms[0], -sum(terms[1:])
    old = _sage_qqbar._degree_cap
    _sage_qqbar._degree_cap = 64 if old is None else min(old, 64)
    try:
        return bool(_sage_qqbar._convert(a) == _sage_qqbar._convert(b))
    except (TypeError, ValueError, ArithmeticError, NotImplementedError, MemoryError, RecursionError):
        return None
    finally:
        _sage_qqbar._degree_cap = old


# ------------------------------------------------------------------ solve's kernel method
# (solve(..., algorithm='maxima') and the refusal of a wrong []: lib/_sage_expr.py's solve imports this module
# lazily, so this code is outside Sage mode's start)

import re as _re
import math
from fractions import Fraction as _Fraction
import _sage_expr as _E
from _sage_expr import (_ARBITRARY, _assume_on, _assumed_real, _ASSUMPTIONS, _call, _decide, _expr, _FAMILY,
                        _FAMILY_INTEGERS, _Feature, _find_abs, _one, _put_back, _REAL_FUNS, _real_given,
                        _rename_new_apart, _satisfies, _solution_dicts, _solve_abs, _solve_system,
                        _SYM_NAMES, _sym_s, _system_assume, _system_out, _to_s, _var_name,
                        _with_inequalities, Expression, Solution, solve)


_SAGE_INVERSE = {"fun:sin": "arcsin", "fun:cos": "arccos", "fun:tan": "arctan",
                 "fun:sinh": "arcsinh", "fun:cosh": "arccosh", "fun:tanh": "arctanh",
                 "fun:arcsin": "sin", "fun:arccos": "cos", "fun:arctan": "tan"}


def _sage_principal(eq, x, sols):
    """algorithm='maxima': Sage's answer from the complete one: generic
    solutions, or principal ones by the kernel method (_sage_kernel), a
    product factor by factor, else the equation; roots ruled out by the
    assumptions dropped."""
    v = Expression(_sym_s(_var_name(x))) if isinstance(x, str) else x
    unresolved = any(str(s.lhs()) != str(v) for s in sols)
    if not unresolved and not any(isinstance(s, Solution) and s._params for s in sols):
        return [s for s, _ in _generic(sols, eq)]
    r = _sage_kernel(eq, v)
    if r is None and eq.rhs()._s == _to_s(0) and eq.lhs()._op()[0] == "mul":
        r, seen = [], set()
        for c in eq.lhs()._op()[1:]:
            c = Expression(c)
            if _var_name(v) not in c._names():
                continue
            for t in solve(c == 0, v, algorithm="maxima"):
                if str(t) not in seen:
                    seen.add(str(t))
                    r.append(t)
    if r is None:
        return [eq]
    if _E._ASSUMPTIONS:
        names = [_var_name(v)]
        kept = []
        for t in r:
            if str(t.lhs()) != str(v):
                kept.append(t)
                continue
            a = _assume_on([Solution(t._s)], names)
            if a is not None and _satisfies(a):
                kept.append(t)
        r = kept
    return r


def _log_principal(r):
    """log(r) as Sage's solve prints it: q*log(b) for a rational power b^q,
    I*pi + log(-r) for a negative rational, k*log(b) for an integer b^k."""
    op = r._op()
    if op[0] == "rational":
        try:
            q = _Fraction(str(r))
        except (ValueError, ZeroDivisionError):
            q = None
        if q is not None and q < 0:
            return Expression("z0/1;1/1;") * Expression("cp") + _log_principal(Expression(_to_s(-q)))
        if q is not None and q.denominator == 1 and q > 3:
            n = int(q)
            for k in range(n.bit_length(), 1, -1):
                b = round(n ** (1.0 / k))
                for c in (b - 1, b, b + 1):
                    if c > 1 and c ** k == n:
                        return Expression(_to_s(k)) * _one("fun", "log", _to_s(c))
    if op[0] == "pow":
        b, q = Expression(op[1]), Expression(op[2])
        if b._op()[0] == "rational" and q._op()[0] == "rational" and _decide(b > 0) is True:
            return q * _one("fun", "log", b._s)
    return _one("fun", "log", r._s)


def _log_base(r, b):
    """log(r)/log(b), exact where r is a rational power of b (8 and 2: 3)."""
    if b._s == "ce":
        return _log_principal(r)
    w = _log_principal(r) / _one("fun", "log", b._s)
    if r._op()[0] == "rational" and b._op()[0] == "rational":
        try:
            fr, fb = _Fraction(str(r)), _Fraction(str(b))
        except (ValueError, ZeroDivisionError):
            return w
        if fr > 0 and fb > 0 and fb != 1:
            import math
            k = _Fraction(math.log(fr) / math.log(fb)).limit_denominator(64)
            if _call("is_zero", (b ** k - r)._s)[0] == "1":
                return Expression(_to_s(k))
    return w


def _verified(eq, x, sols):
    """(proved, undecided) explicit solutions of eq, three-valued (_zero3)."""
    z = eq.lhs() - eq.rhs()
    v = _expr(x)
    yes, maybe = [], []
    for s in sols:
        if str(s.lhs()) != str(v) or s.rhs().variables():
            continue
        try:
            t = _zero3(z.subs({v: s.rhs()}))
        except (ValueError, ZeroDivisionError, ArithmeticError, TypeError):
            t = None
        if t is True:
            yes.append(s)
        elif t is None:
            maybe.append(s)
    return yes, maybe


def _sage_kernel(eq, v, complete=False):
    """Principal solutions of eq as a polynomial in one kernel h(u) of v (sin,
    exp, b^u, ...), or None; powers b^(k*v + c) as t = b^v (several, or one
    with c = 0 and k > 1); u == h^-1(root) solved recursively; a root 0 of
    b^v skipped; complete=True: every branch of the logarithm."""
    xn = _var_name(v)
    z = eq.lhs() - eq.rhs()
    kern = []

    def walk(e):
        op = e._op()
        if xn not in e._names():
            return True
        k = op[0]
        if k in _SAGE_INVERSE and len(op) == 2:
            kern.append(e)
            return True
        if k == "pow" and xn in Expression(op[2])._names() and xn not in Expression(op[1])._names():
            kern.append(e)
            return True
        if k in ("add", "mul") or (k == "pow" and xn not in Expression(op[2])._names()):
            return all(walk(Expression(c)) for c in op[1:])
        return False

    if not walk(z) or not kern:
        return None
    taken = set(eq._names()) | _E._SYM_NAMES
    tn = "_sage_kernel_t"
    while tn in taken:
        tn += "_"
    t = Expression(_sym_s(tn))
    ops = [k._op() for k in kern]
    rep, base, inv, power = None, None, None, False
    if all(o[0] == "pow" for o in ops) and len(set(o[1] for o in ops)) == 1:
        # powers of one base b: t = b^v when every exponent is k*v + c, k an integer
        b = Expression(ops[0][1])
        lin = []
        for o in ops:
            u = Expression(o[2])
            a = u.diff(v)
            c = u - a * v
            if xn in a._names() or xn in c._names() or not str(a).lstrip("-").isdigit() or str(a) == "0":
                lin = None
                break
            lin.append((a, c))
        distinct = len(set(k._s for k in kern)) > 1
        if lin is not None and (distinct or (str(lin[0][1]) == "0" and int(str(lin[0][0])) > 1)):
            rep = {k: _one("pow", b._s, c._s) * t ** a for k, (a, c) in zip(kern, lin)}
            base, power = v, True
            inv = lambda r, b=b: _log_base(r, b)
    if rep is None:
        if len(set(k._s for k in kern)) != 1:
            return None
        k, o = kern[0], ops[0]
        rep = {k: t}
        if o[0] == "pow":
            base, b = Expression(o[2]), Expression(o[1])
            inv = lambda r, b=b: _log_base(r, b)
            power = True
        else:
            base = Expression(o[1])
            inv = lambda r, f=_SAGE_INVERSE[o[0]]: _one("fun", f, r._s)
    p = z.subs(rep)
    if xn in p._names():
        return None
    roots = []
    for s in _solve_full(p == 0, t):
        # a root valid for generic parameters (t == b/a if a != 0) counts; a
        # branch on an == of the parameters (a == 0) isn't decided by
        # sampling: proved, it counts; else the kernel method gives up (the
        # equation is left to the other paths: the coordinator's round 5)
        if isinstance(s, Solution) and any(c._op()[0] == "rel:Eq" for c in s._conds):
            if all(_tri(c) is True for c in s._conds if c._op()[0] == "rel:Eq"):
                s = Solution(s._s, [c for c in s._conds if c._op()[0] != "rel:Eq"], s._params)
            else:
                return None
        if str(s.lhs()) != str(t) or (isinstance(s, Solution) and (s._params or any(c._op()[0] != "rel:Ne" for c in s._conds))):
            return None
        roots.append(s.rhs())
    if complete and not (power and str(base) == xn):
        return None
    out = []
    for r in roots:
        if power and _call("is_zero", r._s)[0] == "1":
            continue
        w = inv(r)
        if complete:
            # every branch of the logarithm: + 2*pi*I*z/log(b), z an integer
            # (exp(x) == 2: x == 2*I*pi*z1 + log(2), as Sage's to_poly_solve)
            taken = set(eq._names()) | _E._SYM_NAMES
            zn = _fresh_family_name(taken)
            _E._FAMILY_INTEGERS.add(zn)
            _E._SYM_NAMES.add(zn)
            zz = Expression(_sym_s(zn))
            step = 2 * Expression("z0/1;1/1;") * Expression("cp") * zz
            if b._s != "ce":
                step = step / _one("fun", "log", b._s)
            w = w + step
        if str(base) == xn:
            out.append(_one("rel", "==", v._s, w._s))
            continue
        for s in solve(base == w, v, algorithm="maxima"):
            if str(s) not in {str(o) for o in out}:
                out.append(s)
    return out


# The complete solver and its deciders (lib/_sage_expr.py solve; moved here, lazily, so they are
# outside Sage mode's start)

def _fresh_family_name(taken):
    """A new z<k> free in taken and not bound in __main__ (not injected)."""
    try:
        import __main__
        bound = set(vars(__main__))
    except Exception:
        bound = set()
    while True:
        _FAMILY[0] += 1
        n = "z%d" % _FAMILY[0]
        if n not in taken and n not in bound:
            taken.add(n)
            return n


_NONANALYTIC = ("fun:arg", "fun:real_part", "fun:imag_part", "fun:abs", "fun:conjugate", "fun:sign", "fun:sgn",
                "fun:csgn", "fun:floor", "fun:ceil")


def _nonanalytic(c):
    """Whether c involves arg, real_part, imag_part, abs, conjugate, sign,
    floor or ceil: a condition in them can fail on a region of the
    parameters (arg(a) != 0 fails for every a > 0), so it is never dropped
    as generic."""
    todo, seen = [c._s], 0
    while todo and seen < 200:
        t = todo.pop()
        seen += 1
        op = _call("operator", t)
        if op[0] in _NONANALYTIC:
            return True
        todo.extend(k for k in op[1:] if isinstance(k, str) and k)
    return False


def _zero3(d):
    """Whether d is zero: True (proved), False (proved nonzero), None
    (undecided).  A constant by the exact test or certified signs of its
    real and imaginary parts; an expression with variables is zero when the
    exact test says so, nonzero when some rational point gives a proved
    nonzero value (not zero identically), else undecided.
    (Examples: engine/py/test_audit.py.)
    """
    if _call("is_zero", d._s)[0] == "1":
        return True
    if not d.variables():
        # the certified sign of the exact constant (real_part() of a symbolic
        # constant is a double, whose sign certifies nothing): 0 zero, +-1
        # nonzero, "c" not real (so nonzero), else undecided
        try:
            sg = _call("const_sign", d._s)[0]
            if sg == "":
                sg = _exact_sign(d)
        except (ValueError, ArithmeticError, TypeError, NotImplementedError):
            return None
        if sg is None:
            return None
        if sg == "c":
            return False
        return int(sg) == 0
    names = d.variables()
    for pt in ((_Fraction(1, 3), _Fraction(2, 7), _Fraction(5, 11)), (_Fraction(3, 2), _Fraction(-4, 5), _Fraction(7, 3))):
        try:
            e = d.subs({v: pt[k % 3] + k for k, v in enumerate(names)})
        except (ValueError, ZeroDivisionError, ArithmeticError):
            continue
        if not e.variables() and _zero3(e) is False:
            return False
    return None


def _true_for_integers(c, params):
    """Whether a condition on a family's integer parameters holds for every
    integer: imag_part(pi*n1) == 0 (a real assumption on x), proved when
    the argument is affine in the parameters with real coefficients; else
    False (the condition is kept).
    (Examples: engine/py/test_audit.py.)
    """
    if c._op()[0] != "rel:Eq" or _call("is_zero", c.rhs()._s)[0] != "1":
        return False
    op = c.lhs()._op()
    if op[0] != "fun:imag_part" or len(op) != 2:
        return False
    # proved, not sampled: u affine in the parameters, u = c0 + sum c_i*n_i,
    # each c_i an exact constant proved real; then imag_part(u) == 0 for all
    # integers exactly when imag_part(c0) == 0 (else the condition is kept)
    u = Expression(op[1])
    ns = [Expression(_sym_s(p)) for p in params]
    c0 = u.subs({n: 0 for n in ns})
    if c0.variables():
        return False
    for n in ns:
        ci = u.diff(n)
        if ci.variables() or _zero3(ci.imag_part()) is not True:
            return False
        if _zero3((u - c0 - sum(u.diff(m) * m for m in ns)).expand()) is not True:
            return False
    return _zero3(c0.imag_part()) is True


def _assumed(sols, x):
    """The solutions x == v compatible with the assumptions (a family gets
    them as conditions; one they rule out is dropped), as _solve_full
    filters its own (the fallbacks of the default path skipped this)."""
    out = []
    feats = [r for r in _ASSUMPTIONS if isinstance(r, _Feature) and str(r._v) == str(x)]
    for s in sols:
        if feats and isinstance(s, Expression) and s.is_relational() and s.rhs().variables():
            continue   # (x real, x == 2*I*pi*z1 + I*pi: not proved, so not given)
        a = _assume_on([s], [str(x)])
        if a is not None and _satisfies(a):
            out.append(a[0])
    return out


def _kernel_families(eq, x, mu):
    """The kernel method's complete families for eq in x when all of them
    hold under the assumptions and, with multiplicities asked for, none is a
    family (whose members' multiplicities aren't proved); else []."""
    import _sage_expr_more
    ks = _sage_expr_more._sage_kernel(eq, _expr(x), complete=True) or []
    ka = _assumed(ks, x)
    if not ks or len(ka) != len(ks):
        return []
    if mu and any(set(s.rhs()._names()) & _FAMILY_INTEGERS for s in ka):
        return []
    return ka


def _real_proved(w, _left=None):
    """Whether w is proved real by its structure under the assumptions
    (rationals, pi, e, symbols assumed real or bounded, sums and products
    of reals, a positive base to a real power, real functions of reals,
    log of a positive); False when not proved (never "not real").  At most
    200 nodes."""
    left = _left if _left is not None else [200]
    left[0] -= 1
    if left[0] < 0:
        return False
    t = w._s
    if t[:1] in ("n", "f") or t in ("cp", "ce"):
        return True
    op = w._op()
    kids = [Expression(k) for k in op[1:] if isinstance(k, str) and k]
    if op[0] == "symbol":
        n = str(w)
        if n in _FAMILY_INTEGERS:
            return True   # (a family's integer parameter z1)
        for r in _ASSUMPTIONS:
            if isinstance(r, _Feature):
                if str(r._v) == n and r._kind in ("real", "integer", "rational", "even", "odd", "positive", "negative"):
                    return True
            elif r._op()[0] in ("rel:Lt", "rel:Le", "rel:Gt", "rel:Ge") and (str(r.lhs()) == n or str(r.rhs()) == n):
                return True   # (a > 0 bounds a itself; imag_part(a) > 0 says nothing of the kind)
        return False
    if op[0] in ("add", "mul"):
        return all(_real_proved(k, left) for k in kids)
    if op[0] == "pow" and len(kids) == 2:
        b, k = kids
        if not (_real_proved(b, left) and _real_proved(k, left)):
            return False
        return bool(_re.match(r"^n-?[0-9]+/1;$", k._s)) or bool(b > 0)
    if op[0] in ("fun:real_part", "fun:imag_part", "fun:abs", "fun:arg"):
        return True   # (real for any argument)
    if op[0] in _REAL_FUNS:
        return all(_real_proved(k, left) for k in kids)
    if op[0] == "fun:log" and kids:
        return _real_proved(kids[0], left) and bool(kids[0] > 0)
    return False


def _imag_sign(w):
    """+1 or -1 when w is proved I*r with r real and of that sign (sqrt of a
    negative, I times a nonzero real), else None."""
    t = w._s
    if t[:1] == "z":
        re_, im = t[1:].split(";")[:2]
        if re_.split("/")[0] in ("0", "-0") and im.split("/")[0] not in ("0", "-0"):
            return -1 if im.startswith("-") else 1
        return None
    op = w._op()
    kids = [Expression(k) for k in op[1:] if isinstance(k, str) and k]
    if op[0] == "pow" and len(kids) == 2 and kids[1]._s == "n1/2;":
        b = kids[0]
        return 1 if _real_proved(b) and bool(b < 0) else None
    if op[0] == "mul":
        sign, ims = 1, 0
        for k in kids:
            si = _imag_sign(k)
            if si is not None:
                ims += 1
                sign *= si
            elif _real_proved(k) and bool(k > 0):
                pass
            elif _real_proved(k) and bool(k < 0):
                sign = -sign
            else:
                return None
        return sign if ims == 1 else None
    return None


def _nonreal_proved(w):
    """Whether w is proved not real: its imaginary terms (_imag_sign) share a
    sign and the rest are real (-1/2*a^(1/3) - 1/2*I*sqrt(3)*a^(1/3), a > 0)."""
    op = w._op()
    terms = [Expression(k) for k in op[1:] if isinstance(k, str) and k] if op[0] == "add" else [w]
    signs = set()
    for t in terms:
        si = _imag_sign(t)
        if si is not None:
            signs.add(si)
            continue
        top = t._op()
        if top[0] == "fun:log" and len(top) == 2:
            b = Expression(top[1])
            if _real_proved(b) and bool(b < 0):
                signs.add(1)   # (log of a negative: its imaginary part is pi)
                continue
        if not _real_proved(t):
            return False
    return len(signs) == 1


def _resolved_parts(c):
    """c with imag_part(w) -> 0 and arg(w) -> 0 or pi where w is proved real
    (and, for arg, proved positive or negative), so that the branch and
    realness conditions the solver attaches can be decided."""
    rep, todo, seen = {}, [c._s], 0
    while todo and seen < 200:
        t = todo.pop()
        seen += 1
        op = _call("operator", t)
        kids = [k for k in op[1:] if isinstance(k, str) and k]
        if op[0] in ("fun:imag_part", "fun:arg") and len(kids) == 1:
            w = Expression(kids[0])
            if _real_proved(w):
                if op[0] == "fun:imag_part":
                    rep[t] = _to_s(0)
                elif bool(w > 0):
                    rep[t] = _to_s(0)
                elif bool(w < 0):
                    rep[t] = "cp"
            continue
        todo.extend(kids)
    if not rep:
        return c
    out = c._s
    for k in sorted(rep, key=len, reverse=True):
        out = out.replace(k, rep[k])
    try:
        return Expression(out)
    except Exception:
        return c


def _tri(c):
    """Whether the relation c holds under the assumptions: True (proved),
    False (its negation proved; for ==, the difference proved positive or
    negative), None (undecided).  bool(a != b) is True when equality isn't
    proved, so it never disproves an ==.  imag_part and arg of values
    proved real are resolved first (_resolved_parts)."""
    try:
        if c._op()[0] == "rel:Eq" and c.rhs()._s == "n0/1;" and c.lhs()._op()[0] == "fun:imag_part" \
                and _nonreal_proved(Expression(c.lhs()._op()[1])):
            return False   # (imag_part(sqrt(a)) == 0 with a < 0: not real)
    except Exception:
        pass
    c = _resolved_parts(c)
    try:
        tag = c._op()[0]
        if tag == "rel:Ne":
            # (bool(a != b) is True unless a == b is proved: never a proof)
            d = c.lhs() - c.rhs()
            if bool(d > 0) or bool(d < 0) or (not d.variables() and _zero3(d) is False):
                return True
            return False if bool(Expression(_one("rel", "==", c.lhs()._s, c.rhs()._s)._s)) else None
        if bool(c):
            return True
        if tag == "rel:Eq":
            d = c.lhs() - c.rhs()
            return False if (bool(d > 0) or bool(d < 0)) else None
        if tag in ("rel:Lt", "rel:Le", "rel:Gt", "rel:Ge") and _nonreal_proved(c.lhs() - c.rhs()):
            return False   # (a value proved not real satisfies no inequality: x > 0 under x == I*sqrt(a))
        neg = {"rel:Lt": ">=", "rel:Le": ">", "rel:Gt": "<=", "rel:Ge": "<"}.get(tag)
        if neg and bool(Expression(_one("rel", neg, c.lhs()._s, c.rhs()._s)._s)):
            return False
    except Exception:
        pass
    return None


def _about(r, xn):
    """Whether the assumption r is about the variable named xn."""
    if isinstance(r, _Feature):
        return str(r._v) == xn
    try:
        return xn in r._names()
    except Exception:
        return False


def _without_abs(eq):
    """z, where the equation eq says that z is 0, with u in place of each of its factors abs(u)^n, n > 0; None if it
    has no such factor."""
    z = eq.lhs() - eq.rhs()
    out, found = _expr(1), False
    for t in z.operands() if z._op()[0] == "mul" else [z]:
        op = t._op()
        b = Expression(op[1]) if op[0] == "pow" and op[2][:1] == "n" and op[2][:2] != "n-" else t
        if b._op()[0] == "fun:abs":
            found, t = True, Expression(b._op()[1])
        out = out * t
    return out if found else None


def _has_value_at(eq, x, s):
    """Whether both sides of the equation eq have a value at the solution s, as far as that can be told."""
    try:
        v = s[_expr(x)] if isinstance(s, dict) else s.rhs() if str(s.lhs()) == str(x) else None
        if v is None:
            return True
        w = (eq.lhs() - eq.rhs()).subs({x: v})
        return not any(t in w._s for t in ("c?", "cu", "c+", "c-"))
    except KeyError:
        return True
    except (ValueError, ArithmeticError, RuntimeError):
        return False


def _real_members(new, x):
    """The solutions with each family x == a + (b*z1 + c)*I in one integer z1, for real numbers a, b != 0 and c,
    replaced by its real member, if it has one: x real, e^x == 1 has x == 0 only, not every 2*pi*I*z1."""
    out = []
    unit = Expression("z0/1;1/1;")
    for s, m in new:
        names = set(s.rhs()._names()) & _FAMILY_INTEGERS if s.is_relational() and str(s.lhs()) == str(x) else ()
        if len(names) == 1 and set(s.rhs()._names()) == names:
            v, z = s.rhs().expand(), Expression(_sym_s(next(iter(names))))
            b = _one("diff", v._s, str(z), "1") / unit
            v0 = v.subs({z: 0})
            if not b.variables() and _decide(b != 0) is True and _call("is_zero", b.imag_part()._s)[0] == "1":
                k = (-v0.imag_part() / b).simplify_full()
                if _excluded("integer", k):
                    continue   # (e^x == -1: no member is real)
                if k.is_integer():
                    v = v.subs({z: k}).expand()
                    if _call("is_zero", v.imag_part()._s)[0] == "1":
                        conds = [c.subs({z: k}) for c in s._conds] if isinstance(s, Solution) else []
                        if any(_tri(c) is False for c in conds):
                            continue
                        rel = _one("rel", "==", s.lhs()._s, v._s)
                        conds = [c for c in conds if _tri(c) is None]
                        out.append((Solution(rel._s, conds) if conds else rel, m))
                        continue
        out.append((s, m))
    return out


def _checked_roots(new, eq, x, mine):
    """The solutions of eq in x checked against the assumptions on x (mine,
    set aside while solving): each condition they put on a root is decided,
    proved (dropped), disproved (the root dropped) or kept exactly; a root
    whose equation is disproved under them is dropped; a family under a
    property of x (real, integer, ...) isn't verified, so the equation is
    returned unsolved (refused, never filtered by a guess)."""
    xn = str(x)
    feats = [r for r in mine if isinstance(r, _Feature)]
    out = []
    for s, m in new:
        try:
            if not s.is_relational() or s.lhs()._op()[0] != "symbol" or str(s.lhs()) != xn:
                out.append((s, m))
                continue
        except Exception:
            out.append((s, m))
            continue
        v = s.rhs()
        if feats and set(v._names()) & _FAMILY_INTEGERS:
            kinds = {f._kind for f in feats}
            if kinds <= {"real"} and _nonreal_proved(v):
                continue   # (x real, x == 2*I*pi*z1 + I*pi: no member is real)
            if not (kinds <= {"real"} and _real_proved(v)):
                return [(_one("rel", "==", _to_s(0), (eq.lhs() - eq.rhs())._s), 1)]
        a = _assume_on([s if isinstance(s, Solution) else Solution(s._s)], [xn])
        if a is None or not _satisfies(a):
            continue
        s2 = a[0]
        base = list(s._conds) if isinstance(s, Solution) else []
        seen = {str(c) for c in base}
        keep, gone = list(base), False
        for c in (list(s2._conds) if isinstance(s2, Solution) else []):
            if str(c) in seen:
                continue
            t = _tri(c)
            if t is False:
                gone = True
                break
            if t is None:
                keep.append(c)
        if gone:
            continue
        for r in mine:
            # (each assumption on x at the root, numeric roots too: _assume_on
            # leaves those to _satisfies, which can't decide x > 0 at x == I)
            if isinstance(r, _Feature):
                if r._kind == "real" and _nonreal_proved(v) or _excluded(r._kind, v):
                    gone = True
                continue
            c = r.subs({x: v})
            if not c.is_relational():
                continue
            t = _tri(c)
            # (x + y > y says something of x alone)
            many = len(r.variables()) > 1 and len((r.lhs() - r.rhs()).expand().variables()) > 1
            if t is None and not many and not v.variables() and c._op()[0] in ("rel:Lt", "rel:Le", "rel:Gt", "rel:Ge") \
                    and _nonreal_proved((c.lhs() - c.rhs()).expand()):
                t = False
            if t is False and not v.variables() and many and _nonreal_proved(c.lhs() - c.rhs()):
                # (a root that isn't real, under an inequality with another variable too, 1/x >= abs(y) at x == I:
                # kept with its condition, where Sage gives the root)
                t = None
            elif t and not v.variables() and c._op()[0] in ("rel:Lt", "rel:Le", "rel:Gt", "rel:Ge") and _nonreal_proved(c.lhs() - c.rhs()):
                # (I >= 0 is true in the order of the complex numbers, by the imaginary part; an x that was
                # assumed to be at least 0 is real, though, and I is no root)
                t = None if many else False
            if t is False:
                gone = True
            elif t is None and str(c) not in {str(k) for k in keep}:
                keep.append(c)
        if gone:
            continue
        if not (set(v._names()) & _FAMILY_INTEGERS) and _tri(eq.subs({x: v})) is False:
            continue   # (sqrt(x) == -pi*a, a > 0: x == pi^2*a^2 doesn't solve it)
        rel = _one("rel", "==", s.lhs()._s, v._s)
        params = list(s._params) if isinstance(s, Solution) else []
        out.append((Solution(rel._s, keep, params) if keep or params else rel, m))
    return out


def _generic(sols, eq, mults=None):
    """Default-path solutions: families in fresh integer z<k> (conditions on them
    kept), special-parameter branches (a == 0) dropped, other parameter
    conditions dropped (ruling R1, Dec 16 2026: generic, as Sage)."""
    taken = set(eq._names()) | _SYM_NAMES
    for r in _ASSUMPTIONS:
        taken |= set(r._names()) if isinstance(r, Expression) else {str(r._v)}
    mults = mults if mults is not None else [1] * len(sols)
    out = []
    for s, m in zip(sols, mults):
        if not isinstance(s, Solution):
            out.append((s, m))
            continue
        params = list(s._params)
        keep, out_of = [], False
        # (the root's own fresh variables, r1 of an arbitrary root: a
        # condition on them, r1 != 1 at a pole, is the root's, never generic)
        fresh = set(s.rhs()._names()) - set(eq._names()) - set(params)
        for c in s._conds:
            tag = c._op()[0]
            if fresh and set(c._names()) & fresh:
                t = _tri(c)
                if t is False:
                    out_of = True
                    break
                if t is None:
                    keep.append(c)
                continue
            if set(c._names()) & set(params):
                if not _true_for_integers(c, params):
                    keep.append(c)   # (a family's own condition: n1 != 2)
            elif tag == "rel:Eq":
                # (no sampling: an == on the parameters is proved, disproved,
                # or kept exactly; x == r1 if a == 0 and b == 0 keeps both:
                # the coordinator's round 5)
                t = _tri(c)
                if t is False:
                    out_of = True
                    break
                if t is None:
                    keep.append(c)
            elif tag == "rel:Ne":
                t = _tri(c)
                if t is False:
                    out_of = True   # (a != 0 disproved by the assumptions: arg(a) != 0 with a > 0)
                    break
                if t is None and _nonanalytic(c):
                    keep.append(c)   # (arg(a) != 0 fails for all a > 0: kept, not generic)
                # (else a != 0: R1, generic)
            else:
                # (a branch or realness inequality, -pi/2 < arg(a) <= pi/2: it
                # fails on a region, so it is decided under the assumptions,
                # or kept exactly; never dropped unproved: coordinator HOLD)
                t = _tri(c)
                if t is False:
                    out_of = True
                    break
                if t is None:
                    keep.append(c)
        if out_of:
            continue
        rhs = s.rhs()
        if params:
            rep = {}
            for n in params:
                z = _fresh_family_name(taken)
                _FAMILY_INTEGERS.add(z)
                _SYM_NAMES.add(z)
                rep[Expression(_sym_s(n))] = Expression(_sym_s(z))
            rhs = rhs.subs(rep)
            keep = [c.subs(rep) for c in keep]
        rel = _one("rel", "==", s.lhs()._s, rhs._s)
        out.append((Solution(rel._s, keep, []) if keep else rel, m))
    return out


def _zero_at(d, conds=()):
    """Whether d (a derivative at a root) is 0: True (proved: the exact
    zero test), False (proved nonzero: a constant by certified signs, else
    each factor proved nonzero: a nonzero constant, a power of a proved
    nonzero base, a factor f with f != 0 among the root's conditions, or
    one the assumptions put above or below 0), None (undecided).  Never
    sampled (the coordinator: a sample shows a value nonzero at the sample,
    not at the root)."""
    if _call("is_zero", d._s)[0] == "1":
        return True
    if not d.variables():
        return _zero3(d)
    ne = set()
    for c in conds:
        try:
            if c._op()[0] == "rel:Ne":
                ne.add(str(c.lhs() - c.rhs()))
                ne.add(str(c.rhs() - c.lhs()))
        except Exception:
            pass

    def nonzero(f, depth=0):
        if depth > 50:
            return False
        if not f.variables():
            return _zero3(f) is False
        if str(f) in ne:
            return True
        op = f._op()
        if op[0] == "mul":
            return all(nonzero(Expression(k), depth + 1) for k in op[1:] if isinstance(k, str) and k)
        if op[0] == "pow" and _re.match(r"^n[0-9]+/1;$", op[2]):
            return nonzero(Expression(op[1]), depth + 1)
        try:
            return bool(f > 0) or bool(f < 0)
        except Exception:
            return False

    return False if nonzero(d) else None


def _mults_by_count(z, v, roots):
    """The multiplicities k of the explicit roots r of the polynomial z in v
    when z == c*prod((v - r)^k) exactly (the exact zero test, c the leading
    coefficient), each k a lower bound proved by exact zero derivatives at
    r and their sum the degree: each root has exactly that multiplicity, as
    listed; a special
    parameter that makes two of them equal makes them equal in the list too,
    so nothing is overstated (eigenvalues of [[a, b], [b, a]]: a - b and
    a + b).  Else None (the derivative test decides).  Never sampled."""
    try:
        if not roots or any(not isinstance(r, Expression) or str(r.lhs()) != str(v) or
                            (isinstance(r, Solution) and (r._conds or r._params)) for r in roots):
            return None
        n = int(z.degree(v))
        if n < len(roots) or n < 1:
            return None
        # (each root's lower bound: 1 + the derivatives proved exactly 0 there)
        ks = []
        for r in roots:
            k, d = 1, z.diff(v)
            while k < n and _call("is_zero", d.subs({v: r.rhs()})._s)[0] == "1":
                k += 1
                d = d.diff(v)
            ks.append(k)
        if sum(ks) != n:
            return None
        c = z.coefficient(v, n)
        prod = c
        for r, k in zip(roots, ks):
            prod = prod * (v - r.rhs()) ** k
        if _call("is_zero", (z - prod).expand()._s)[0] == "1":
            return ks
    except Exception:
        pass
    return None


def _root_mult(eq, x, s):
    """The multiplicity of the root s.rhs() of eq in x (1 for an unresolved
    equation): the derivatives are tested three-valued (_zero_at, never
    sampled), a proved nonzero
    one ends the count, and an undecided one (or past 1000) refuses with
    NotImplementedError, rather than report a lower multiplicity.
    A root where eq is like (x - a)^(1/n) is a simple one: sqrt(x) at 0, as in Sage.  Another with an infinite
    derivative isn't counted: x^(2/3) == 0 has 2 in Sage, which isn't a multiplicity.
    (Examples: engine/py/test_audit.py.)
    """
    if str(s.lhs()) != str(x):
        return 1
    z = eq.lhs() - eq.rhs()
    v = _expr(x)
    m, d = 0, z
    while True:
        d = d.diff(v)
        m += 1
        conds = s._conds if isinstance(s, Solution) else ()
        try:
            t = _zero_at(d.subs({v: s.rhs()}), conds)
        except (ValueError, ArithmeticError):
            # (no value there: infinite, or 0/0 as for sqrt(x)*sin(x))
            t = False if m == 1 and _like_a_root(z, v, s.rhs(), conds) else None
        if t is False:
            return m
        if t is None or m > 1000:
            raise NotImplementedError("solve: the multiplicity of %s is not determined" % s)


def _with_multiplicities(eq, x, sols):
    """[(s, its multiplicity)] for the principal solutions sols of eq at which eq has a value: abs(x)/sqrt(x) has none at
    0.  Where that leaves one out, or the derivative has no value at one, the equation may have solutions that aren't
    among them, as sin(x)/x == 0 has: refused, unless those left are proved to be all."""
    kept = [s for s in sols if _has_value_at(eq, x, s)]
    d = (eq.lhs() - eq.rhs()).diff(_expr(x)) == 0
    if len(kept) < len(sols) or not all(_has_value_at(d, x, s) for s in kept):
        whole = solve(eq, x)
        if {str(s) for s in whole} != {str(s) for s in kept} or any(
                str(s.lhs()) != str(x) or set(s.rhs()._names()) & _E._FAMILY_INTEGERS for s in whole):
            raise NotImplementedError("solve: the multiplicities of the solutions of %s are not determined" % eq)
    return [(s, _root_mult(eq, x, s)) for s in kept]


def _root_degree(z, v):
    """A number that the denominator of each fractional power of v in z divides, those of a power in a power multiplied:
    6 for sqrt(x)*x^(1/3), 4 for sqrt(sqrt(x) + 1).  None where an exponent isn't a rational number."""
    if str(v) not in z._names() or z.is_symbol():
        return 1
    parts, d = z.operands(), 1
    if z._op()[0] == "pow" and str(v) in parts[0]._names():
        if not _E._is_rational_number(parts[1]):
            return None
        d = _Fraction(_E._py_number(parts[1]._s)).denominator
    ns = [_root_degree(p, v) for p in parts]
    return None if None in ns else d * math.lcm(*ns)


def _like_a_root(z, v, a, conds):
    """Whether z is proved to be like c*(v - a)^(1/n) at v = a, for a whole number n > 1: z^n has a simple root there,
    and the powers before it an infinite derivative."""
    k = _root_degree(z, v)
    if not k:
        return False
    for n in range(2, k + 1):
        if k % n:
            continue
        try:
            d = (z**n).expand().diff(v)
            if _infinite_at(d, v, a, conds):
                continue
            return _zero_at(d.subs({v: a}), conds) is False
        except (ValueError, ArithmeticError):
            return False
    return False


def _infinite_at(d, v, a, conds):
    """Whether 1/d is proved to be 0 at v = a."""
    try:
        q = (1 / d).simplify_rational()
        return (_zero_at(q.numerator(normalize=False).subs({v: a}), conds) is True
                and _zero_at(q.denominator(normalize=False).subs({v: a}), conds) is False)
    except (ValueError, ArithmeticError):
        return False


def _biquadratic(eq, name):
    """Solve an unresolved rational quadratic in x^2 with four simple roots."""
    import math
    x = Expression(_sym_s(name))
    f = eq.lhs() - eq.rhs()
    try:
        if f.degree(x) != 4:
            return None
        cs = f.list(x)
    except ValueError:
        return None
    if len(cs) != 5 or not all(_E._is_rational_number(t) for t in cs):
        return None
    c, d, b, e, a = [_Fraction(_E._py_number(t._s)) for t in cs]
    if d or e or not a or not c:
        return None
    mid = -b / (2*a)
    disc = mid*mid - c/a
    if not disc:
        return None
    # Pull a common square denominator out of the outer square root.
    q = math.isqrt(disc.denominator)
    q = math.lcm(mid.denominator, q if q*q == disc.denominator else disc.denominator)
    scale = math.isqrt(q)
    if scale*scale != q:
        q = scale = 1
    delta = _expr(disc*q*q).sqrt()
    roots = []
    for y in (_expr(mid*q) + delta, _expr(mid*q) - delta):
        z = y.sqrt() / scale
        for value in (-z, z):
            roots.append([Solution((x == value)._s)])
    return roots


def _solve_full(f, *args, **kw):
    """Sagebrush's complete solve: solve(..., conditions=True), and
    what library code solves with.

    For one equation in one variable it differs from Sage, which
    gives generic and principal solutions only: each solution is a
    Solution, with the conditions on the
    parameters under which it is one (sqrt(x) == a has x == a^2 only for
    -pi/2 < arg(a) <= pi/2, the principal square roots), the cases where a
    leading coefficient vanishes are solved too (a*x^2 + x - 1 == 0 also
    has x == 1 when a == 0), and periodic equations give whole families in
    new integer parameters n1, n2, ... (sin(x) == 0: x == pi*n1; a family
    comes from the functions' periods, and is checked at a few integers).
    The answer is meant to be read literally: [] means there is no
    solution, and 0 == f remains whenever not every solution was found or
    a candidate could not be decided (a factor of unknown roots, an
    irrational exponent's other branches).  Each solution comes from an
    exact inversion valid under its conditions, which are decided exactly
    (or by separating enclosures) or left attached; a constant that cannot
    be shown nonzero is never divided by unconditionally.  Assumptions on x become
    conditions on a family (assume(x > 0): x == pi*n1 if pi*n1 > 0);
    'integer' and the like on a family are refused.  Equations with square
    roots are solved by squaring them away, each candidate checked in the
    original equation (sqrt(x) == x - 2: x == 4 only).  Equations in sin,
    cos and tan of arguments linear in x are solved as such (f(u) == f(v),
    a*sin(u) + b*cos(u) == c, polynomials in sin and cos of one angle), and
    families that are one family are merged (sin(x)^2 == 1/4: x == +-pi/6 +
    pi*n); Sage gives these back unsolved or only principal solutions.
    Cubics are solved in radicals, and with three real roots in Viete's
    real trigonometric form (x^3 - 3*x + 1: 2*cos(2/9*pi), ...); roots of
    unity exactly; sums of logarithms by exponentiating, each candidate
    checked (log(x) + log(x - 1) == log(2): x == 2 only).  abs(u) is split
    into u and -u where x is assumed real; for complex x, abs(x) == 2 is a
    circle, which stays unresolved (Sage gives [x == -2, x == 2]).

    Systems: linear ones by elimination; polynomial ones over QQ with
    finitely many solutions through a lex Groebner basis; others by
    substitution (an equation solved for one variable, recursively), with
    variables left free as new symbols r1, r2, ...  (x*y == 0 in x, y has
    both x == 0 and y == 0).  Inequalities given with the equations are
    conditions on their solutions: false ones remove a solution, undecided
    ones are kept beside it.  Not yet complete: exponents that are not
    rational numbers (the principal branch only), and linear systems with
    parameters (their pivots are assumed nonzero).

    EXAMPLES::

        sage: solve(x^2 == 4, x)
        [x == -2, x == 2]
        sage: g = function('g')(x); solve(g^2 == 4, g), solve((x - 1)^2 == 8, x)
        ([g(x) == -2, g(x) == 2], [x == -2*sqrt(2) + 1, x == 2*sqrt(2) + 1])
        sage: var('y')
        y
        sage: solve([x + y == 3, x - y == 1], x, y)
        [[x == 2, y == 1]]
        sage: a = var('a')
        sage: solve(sin(x) == 0, x, conditions=True)  # sagebrush only
        [x == pi*n1 for integer n1]
        sage: solve(a*x^2 + x - 1 == 0, x, conditions=True)  # sagebrush only
        [x == -1/2*sqrt(4*a + 1)/a - 1/2/a if a != 0, x == 1/2*sqrt(4*a + 1)/a - 1/2/a if a != 0, x == 1 if a == 0]
        sage: solve(sqrt(x) == -1, x, conditions=True), solve(a*x == 1, x, conditions=True)  # sagebrush only
        ([], [x == (1/a) if a != 0])
        sage: solve(sqrt(x) == x - 2, x, conditions=True)  # sagebrush only
        [x == 4]
        sage: solve([x^2 + y^2 == 1, y == x], x, y, conditions=True)  # sagebrush only
        [[x == -1/2*sqrt(2), y == -1/2*sqrt(2)], [x == 1/2*sqrt(2), y == 1/2*sqrt(2)]]
        sage: solve(x*y == 0, [x, y], conditions=True)  # sagebrush only
        [[x == 0, y == r2], [x == r1, y == 0]]
        sage: solve([x^2 == 4, x > 0], x, conditions=True)  # sagebrush only
        [[x == 2]]
        sage: solve(sin(x) == cos(x), x, conditions=True)  # sagebrush only
        [x == 1/4*pi + pi*n1 for integer n1]
        sage: solve(cos(2*x) == cos(x), x, conditions=True)  # sagebrush only
        [x == 2/3*pi*n1 for integer n1]
        sage: solve(x^3 - 3*x + 1 == 0, x, conditions=True)  # sagebrush only
        [x == 2*cos(8/9*pi), x == 2*cos(4/9*pi), x == 2*cos(2/9*pi)]
        sage: solve(log(x) + log(x - 1) == log(2), x, conditions=True)  # sagebrush only
        [x == 2]
    """
    # (_raw: without the assumptions, for the system solver's own steps,
    # which apply them to the whole assignment)
    raw = kw.pop("_raw", False)
    many = isinstance(f, (list, tuple))
    # Python's booleans, as Sage takes them: False (alone or in a system) has
    # no solution; True holds for every value, each variable an arbitrary
    # constant c<k> (they were the numbers 0 and 1: solve(False, x) was every x)
    items = list(f) if many else [f]
    if any(g is False for g in items):
        return []
    if items and all(g is True for g in items):
        vs = [w for a in args for w in (a if isinstance(a, (list, tuple)) else [a])]
        if vs:
            cs = []
            # (a fresh name: never one of the unknowns, so solve(True, c1, y) doesn't give c1 == c1, nor a
            # variable an assumption names, whose facts it would inherit, nor any symbol the session made: c3
            # would be the user's c3)
            taken = {str(v) for v in vs} | {n for r in _ASSUMPTIONS if isinstance(r, Expression) for n in r._names()}
            taken |= _SYM_NAMES
            taken |= {str(r._v) for r in _ASSUMPTIONS if isinstance(r, _Feature)}
            for v in vs:
                _ARBITRARY[0] += 1
                while "c%d" % _ARBITRARY[0] in taken:
                    _ARBITRARY[0] += 1
                cs.append(Expression(_sym_s("c%d" % _ARBITRARY[0])))
            if kw.get("solution_dict"):
                return [dict(zip(vs, cs))]
            return [[v == c for v, c in zip(vs, cs)]]
    if many and any(g is True for g in items):
        f = [g for g in f if g is not True]
        if len(f) == 1:
            # (one equation left: solved as one, solve([x == 1, True], x) is [x == 1])
            f, many = f[0], False
    eqs = [_expr(g) for g in (f if many else [f])]
    vs = []
    for a in args:
        if isinstance(a, (list, tuple)):
            vs.extend(a)
        else:
            vs.append(a)
    if not vs:
        names = sorted(set(n for g in eqs for n in g._names()))
        vs = names
    # a function value as the unknown (solve(ed, y) with y = function('y')(x),
    # Sage's way with an ODE's solution: it was "y(x) is not a valid
    # variable"): solved for a new symbol in its place, then put back
    fns = [v for v in vs if isinstance(v, Expression) and not v.is_symbol() and v._op()[0].startswith("fun:")]
    if fns:
        # (not a name of the equations nor of a requested variable:
        # solve([f(x) == 2], f(x), _solve_fn0) took the user's _solve_fn0)
        taken = set(n for g in eqs for n in g._names())
        taken |= set(n for v in vs for n in (_expr(v)._names() if not isinstance(v, str) else [v]))
        # and not a name in the active assumptions (assume(_solve_fn0 > 0)
        # made solve(ff(x) == -2, ff(x)) return [], the review's CORR-9E5-1)
        for r in _ASSUMPTIONS:
            taken |= set(r._names()) if isinstance(r, Expression) else {str(r._v)}
        new = {}
        for k, v in enumerate(fns):
            name = "_solve_fn%d" % k
            while name in taken:
                name += "_"
            taken.add(name)
            new[str(v)] = Expression(_sym_s(name))
        put = {fv: new[str(fv)] for fv in fns}
        eqs2 = [_E._outer_first(g, put) for g in eqs]
        vs2 = [new[str(v)] if str(v) in new else v for v in vs]
        r = _solve_full(eqs2 if many else eqs2[0], *vs2, **kw)
        return _put_back(r, {new[str(fv)]: fv for fv in fns})
    names = [_var_name(v) for v in vs]
    eqs = [g if g.is_relational() else g == 0 for g in eqs]
    # inequalities are conditions on the solutions of the equations (Sage's
    # solve returned [x == 1, -2 > 0]: a false condition kept as a solution)
    ineqs = [g for g in eqs if g._op()[0] != "rel:Eq"]
    eqs = [g for g in eqs if g._op()[0] == "rel:Eq"]
    if not eqs:
        raise NotImplementedError("solve: inequalities without an equation")
    # names the new symbols (r1, n1) must not take: those of the
    # inequalities and the assumptions (assume(x > r1) had its r1 captured:
    # the review's SOLVE2-F4/F6)
    theirs = set(n for q in ineqs for n in q._names())
    if not raw:
        for r in _ASSUMPTIONS:
            theirs |= set(r._names()) if isinstance(r, Expression) else {str(r._v)}
    mine = set(n for g in eqs for n in g._names()) | set(names)
    one = len(eqs) == 1 and len(names) == 1
    if one and not raw and not ineqs and not kw.get("multiplicities") and _assumed_real(names[0]):
        u = _find_abs(eqs[0], names[0])
        if u is not None and _real_given(u, names[0]):
            out = _solve_abs(eqs[0], u, names[0])
            if kw.get("solution_dict"):
                return _solution_dicts([[t] for t in out], 1)
            # a list of equations gives one list per solution, as below
            # (solve([abs(x) == 1], x) was flat: ABS-F3)
            return [[t] for t in out] if many else out
    if not one:
        try:
            r = _call("solve", str(len(eqs)), *[g._s for g in eqs], *names)
        except ValueError as e:
            if "only linear systems" not in str(e) and "underdetermined" not in str(e):
                raise
            # (the inequalities' names are reserved too: a new r1 captured
            # a free r1 of y > r1, the review's SOLVE2-F4)
            sols = _solve_system([g.lhs() - g.rhs() for g in eqs], names, theirs)
            if sols is None:
                raise NotImplementedError("solve: this system (%s) is not solved; it is not polynomial over QQ, or no equation can be solved for one of its variables" % ", ".join(str(g) for g in eqs))
            sols = [_rename_new_apart(sol, theirs, mine) for sol in sols]
            if ineqs:
                sols = _with_inequalities(sols, ineqs, eqs, names)
            if _ASSUMPTIONS and not raw:
                sols = _system_assume(sols, names)
            return _system_out(sols, names, kw)
    else:
        r = _call("solve", str(len(eqs)), *[g._s for g in eqs], *names)
    k, i, sols = int(r[0]), 1, []
    for _ in range(k):
        m = int(r[i])
        part = r[i + 1:i + 1 + m]
        if one:
            # x == v, its conditions, "@int:n" for its integer parameters
            params = [t[5:] for t in part[1:] if t.startswith("@int:")]
            conds = [Expression(t) for t in part[1:] if not t.startswith("@int:")]
            sols.append([Solution(part[0], conds, params)])
        else:
            sols.append([Expression(t) for t in part])
        i += 1 + m
    if one and len(sols) == 1 and sols[0][0].lhs().is_trivial_zero():
        sols = _biquadratic(eqs[0], names[0]) or sols
    sols = [_rename_new_apart(sol, theirs, mine) for sol in sols]
    if ineqs:
        sols = _with_inequalities(sols, ineqs, eqs, names)
    if _ASSUMPTIONS and not raw:
        if one:
            sols = [sol for sol in (_assume_on(sol, names) for sol in sols) if sol is not None and _satisfies(sol)]
        else:
            sols = _system_assume(sols, names)
    if kw.get("multiplicities"):
        if many or len(names) != 1 or kw.get("solution_dict"):
            raise NotImplementedError("solve: multiplicities=True for one equation in one variable")
        out = [s for sol in sols for s in sol]
        z = eqs[0].lhs() - eqs[0].rhs()
        v = Expression(_sym_s(names[0]))
        mults = []
        # an identity (x == x: every x, the solution x == r1) has multiplicity
        # 1, as in Sage, not the loop's cap 1001 (R2-SYMALG-F3)
        identity = _call("is_zero", z._s)[0] == "1" or bool(z.simplify_full() == 0)
        counted = None if identity else _mults_by_count(z, v, out)
        if counted is not None:
            return out, counted
        for s in out:
            mults.append(1 if s.lhs()._op()[0] != "symbol" or identity else _root_mult(eqs[0], v, s))
        return out, mults
    if kw.get("solution_dict"):
        return _solution_dicts(sols, 1 if one else len(names))
    if len(names) == 1 and not many:
        return [s for sol in sols for s in sol]
    return [list(sol) for sol in sols]


def _explicit_solutions(f, args, kw):
    """solve(..., explicit_solutions=True): the solutions of solve that give
    their variable's value (its left side, not on the right one)."""
    from _sage_expr import Solution, _SolutionDict, solve
    if isinstance(f, (list, tuple)) and len(f) == 1 and isinstance(f[0], Expression) \
            and sum(len(a) if isinstance(a, (list, tuple)) else 1 for a in args) <= 1:
        f = f[0]   # (one equation in a list: as one equation, as solve takes it)
    sd, mu = kw.pop("solution_dict", False), kw.get("multiplicities", False)
    r = solve(f, *args, _members=True, **kw)
    sols, mults = r if mu else (r, None)
    if isinstance(sols, list):
        xs = [w for a in args for w in (a if isinstance(a, (list, tuple)) else [a])]
        names = {str(w) for w in xs}

        def explicit(s, inner=False):
            if isinstance(s, (list, tuple)):
                return all(explicit(t, True) for t in s)
            if not isinstance(s, Expression) or not s.is_relational():
                return True
            v = str(s.lhs())
            if xs and v not in names or not xs and not s.lhs().is_symbol():
                # (a condition on the parameters, z != 0, stays with its solution)
                return inner and not names & set(s._names())
            return v not in (s.rhs()._names() if s.lhs().is_symbol() else str(s.rhs()))
        keep = [i for i, s in enumerate(sols) if explicit(s)]
        if len(keep) < len(sols) and isinstance(f, Expression) and kw.get("algorithm") != "maxima":
            # (an equation stays unsolved in the complete answer: at least its principal solutions, cosh(x) == 1 has
            # x == 0, as solve(..., algorithm='maxima') finds and checks them)
            more = solve(f, *args, **dict(kw, algorithm="maxima"))
            more, ms = more if mu else (more, [1] * len(more))
            have = {str(t) for i in keep for t in (sols[i], _principal_member(sols[i]))}
            new = [(s, m) for s, m in zip(more, ms) if explicit(s) and str(s) not in have]
            keep += range(len(sols), len(sols) + len(new))
            sols = sols + [s for s, _ in new]
            mults = mults + [m for _, m in new] if mu else None
        sols = [sols[i] for i in keep]
        if mu:
            mults = [mults[i] for i in keep]
            if not sols and r[0] and isinstance(f, Expression) and solve(f, *args, **dict(kw, multiplicities=False, explicit_solutions=True)):
                # (no solutions would be wrong: sin(x)/x == 0 has x == pi*z)
                raise NotImplementedError("solve: the multiplicities of the solutions of %s are not determined" % f)
        if sd:
            def as_dict(s):
                if isinstance(s, Solution) and s._conds:
                    return _SolutionDict({s.lhs(): s.rhs()}, s._conds, [])
                s = s if isinstance(s, (list, tuple)) else [s]
                d = {t.lhs(): t.rhs() for t in s if not names or str(t.lhs()) in names}
                conds = [t for t in s if names and str(t.lhs()) not in names]
                return _SolutionDict(d, conds, []) if conds else d
            sols = [as_dict(s) for s in sols]
    return (sols, mults) if mu else sols


def _principal_member(s):
    """The member of a family of solutions where its integers are 0: x == log(2) of x == 2*I*pi*z1 + log(2)."""
    if not isinstance(s, Expression) or getattr(s, "_conds", None):
        return s
    zs = [v for v in s.variables() if str(v) in _E._FAMILY_INTEGERS]
    return s.subs({v: 0 for v in zs}) if zs else s


def _roots_apart(f, t):
    """(g, k): f, for t > 0, with t^-m taken out of each root, (1/t^2 + 1)^(1/2) as (1 + t^2)^(1/2)/t, and the common
    denominator k of the exponents that t then has."""
    k, rules = 1, {}
    for p in _E._subexpressions(f, "pow"):
        b, e = p.operands()
        q = _E._py_number(e._s)
        if not isinstance(q, _Fraction) or q.denominator == 1 or str(t) not in b._names():
            continue
        r = b.simplify_rational()
        n, d = r.numerator(normalize=False).expand(), r.denominator(normalize=False).expand()
        if not (n.is_polynomial(t) and d.is_polynomial(t)):
            continue
        low = [min(int(j) for _, j in c.coefficients(t)) for c in (n, d)]
        if low[0] == low[1]:
            continue
        m = (low[0] - low[1]) * q
        k = math.lcm(k, m.denominator)
        rules[p] = ((n / t**low[0]).expand() / (d / t**low[1]).expand())**e * t**_expr(m)
    return (_E._outer_first(f, rules).expand() if rules else f), k


def _limit_exponentials(f, v, a):
    """The limit of f at v = a = +-oo from what the assumptions say of the exponentials in it, a^v and exp(-a*v): a term
    with one that decreases, times a rational function of v, goes to 0; a single one that grows is infinite.  None where
    that doesn't decide."""
    x, up = Expression(_sym_s(v)), 1 if repr(a) == "+Infinity" else -1
    rest, grow, terms = _expr(0), [], f.expand()
    for t in terms.operands() if terms._op()[0] == "add" else [terms]:
        signs, others = set(), _expr(1)
        for p in t.operands() if t._op()[0] == "mul" else [t]:
            if p._op()[0] == "pow" and v in Expression(p._op()[2])._names() and v not in Expression(p._op()[1])._names():
                b, e = Expression(p._op()[1]), Expression(p._op()[2]).expand()
                rate = e.diff(x)
                if v in rate._names():
                    return None
                signs.add(_rate_sign(b, rate, up))
                e = e.subs({x: 0})
                p = b**e
            others = others * p
        if v in others._names() and not (others.numerator(normalize=False).is_polynomial(x)
                                         and others.denominator(normalize=False).is_polynomial(x)):
            return None
        signs.discard(0)
        if not signs:
            rest = rest + t
        elif None in signs or len(signs) > 1:
            return None
        elif signs == {up}:
            grow.append(others)
    if not grow:
        return _E._limit_of(rest, v, a._s, "") if v in rest._names() else rest
    if len(grow) > 1 or v in grow[0]._names() or v in rest._names():
        return None
    if grow[0].variables():
        c = 1 if bool(grow[0] > 0) else -1 if bool(grow[0] < 0) else None
    else:
        c = _E._const_sign(grow[0])
    return Expression("c+" if c > 0 else "c-") if c else None


def _rate_sign(b, rate, up):
    """The sign of rate*log(b), so that b^(rate*v) grows with v (1) or decreases (-1), 0 for a constant, or None if the
    assumptions don't tell.  A b that can be negative or 0 counts only where the power goes to 0 (abs(b) < 1, or > 1)."""
    r = _E._const_sign(rate) if not rate.variables() else 1 if bool(rate > 0) else -1 if bool(rate < 0) else None
    if r == 0:
        return 0
    if r is None:
        return None
    if b._s == "ce":
        return r
    if not b.variables():
        s = _E._const_sign(b - 1) if _E._const_sign(b) == 1 else None
        return None if s is None else s * r
    if bool(b > 1) or r == -up and bool(abs(b) > 1):
        return r
    if bool(b < 1) and (bool(b > 0) or r == up and bool(b > -1)):
        return -r
    return None


def _taylor_beyond(f, points, n):
    """f's Taylor polynomial at infinity (one variable, in powers of 1/x), or
    in several variables, to total degree n: with x = a + t*x' and so on, the
    polynomial in t to order n, at t = 1."""
    taken = set(f._names())
    for v, a in points:
        taken |= set(a._names()) | {v}
    tn = "_taylor_u"
    while tn in taken:
        tn += "_"
    t = Expression(_sym_s(tn))
    infinite = [_E._INFINITIES.get(repr(a)) for _, a in points]
    if len({v for v, _ in points}) != len(points):
        raise ValueError("taylor: a variable is given twice")
    if len(points) == 1:
        sign = infinite[0]
        if sign not in (1, -1):
            raise NotImplementedError("taylor at an unsigned infinity is not available in sagebrush yet")
        # (t = 1/x or -1/x goes to 0 from the right)
        x = Expression(_sym_s(points[0][0]))
        g, k = _roots_apart(f.subs({x: sign / t}), t)
        if k > 1 and sign > 0:
            # (t = u^k for a u > 0: sqrt(x + 1) in powers of 1/sqrt(x))
            g, _ = _roots_apart(f.subs({x: 1 / t**k}), t)
            return g.taylor(t, 0, n * k).subs({t: x**(-_expr(1) / k)})
        return g.taylor(t, 0, n).subs({t: sign / x})
    if any(i is not None for i in infinite):
        raise NotImplementedError("taylor in several variables at infinity is not available in sagebrush yet")
    xs = [(Expression(_sym_s(v)), a) for v, a in points]
    g = f.subs({x: a + t * x for x, a in xs}).taylor(t, 0, n).subs({t: 1})
    return g.subs({x: x - a for x, a in xs if not a.is_trivial_zero()})


def _limit_assumed(f, v, a, d, eqs):
    """The limit of f at v = a under the assumed equalities eqs: f's own limit
    when the equalities agree with it, else the limit of f with them put in
    (assume(a == 0): a^x tends to 0 as x -> 0+, where the limit for a general
    a is 1)."""
    # (a zero denominator or a negative power of 0 there is an error, as the
    # expression itself is undefined)
    g, b = f.subs(eqs), a.subs(eqs)
    try:
        special = _E._limit_of(g, v, b._s, d)
    except _ZeroPower:
        raise
    except (ValueError, NotImplementedError):
        special = None
    try:
        general = _E._limit_of(f, v, a._s, d)
    except (ValueError, ZeroDivisionError, NotImplementedError):
        if special is None:
            raise
        return special
    if special is None:
        return general
    if "Infinity" in repr(general) and repr(general) not in _E._INFINITIES:
        return special   # (+Infinity*(a - y) + 1)
    try:
        if bool(general.subs(eqs) == special):
            return general
    except (ValueError, ZeroDivisionError, NotImplementedError):
        pass
    return special


def _limit_essential(s, v, d):
    """The limit at v = 0 of an expression with exponentials and negative
    powers: from one side as the limit at +oo of the same expression in 1/v
    (or -1/v), where the engine compares exponentials at once (exp(-1/x)/x was
    "too deep" at 0+, x*exp(1/x^2) took most of a minute)."""
    x = Expression(_sym_s(v))

    def side(sign):
        return _one("limit", Expression(s).subs({x: sign / x})._s, v, "c+", "")
    try:
        l = side(-1 if d == "-" else 1)
        # (a result that still holds v is about 1/v: f's own limit instead)
        if v not in l._names() and (d or repr(side(-1)) == repr(l)):
            return l
    except (ValueError, NotImplementedError):
        pass
    return _one("limit", s, v, "n0/1;", d)


class _ZeroPower(NotImplementedError):
    """A power 0^g whose exponent isn't positive near the point of a limit."""


_ZeroPower.__name__ = _ZeroPower.__qualname__ = "NotImplementedError"


def _zero_powers(f, v, a, d):
    """f with each 0^g, g depending on v, replaced by 0, g being proved positive
    near v = a (its limit is positive, or 1/g tends to +oo)."""
    op = f._op()
    if op[0] == "pow" and op[1] == "n0/1;":
        g = Expression(op[2])
        if v not in g._names():
            return f
        try:
            l = _one("limit", g._s, v, a, d)
            up = _E._INFINITIES.get(repr(l))
            if up is None:
                up = 1 if _E._decide(l > 0) is True else _E._INFINITIES.get(repr(_one("limit", (1 / g)._s, v, a, d))) if l.is_trivial_zero() else None
        except (ValueError, NotImplementedError):
            up = None
        if up != 1:
            raise _ZeroPower("limit: a power of 0 whose exponent %s is not known to be positive near the point" % (g,))
        return _expr(0)
    if not any("P{n0/1;}{" in t for t in op[1:]):
        return f
    kids = [_zero_powers(Expression(t), v, a, d) for t in op[1:]]
    if op[0] == "add":
        return sum(kids[1:], kids[0])
    if op[0] == "mul":
        out = kids[0]
        for k in kids[1:]:
            out = out * k
        return out
    if op[0] == "pow":
        return kids[0] ** kids[1]
    if op[0].startswith("fun:"):
        return f.operator()(*kids)
    raise _ZeroPower("limit: a power of 0 inside %s" % (f,))


def _excluded(kind, v):
    """Whether the constant v is proved to lack the property kind."""
    if v.variables():
        return False
    q = _E._py_number(v._s)
    rational = isinstance(q, (int, _Fraction))
    if kind in ("rational", "integer", "even", "odd"):
        return _irrational(v) if not rational else kind != "rational" and _Fraction(q).denominator != 1
    if kind == "irrational":
        return rational
    if kind == "noninteger":
        return rational and _Fraction(q).denominator == 1
    if kind == "imaginary":
        # (0 stays, as in Sage)
        try:
            return rational and q != 0 or _E._const_sign(v.real_part()) in (-1, 1)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return False
    return False


def _irrational(v):
    """Whether the constant v is proved irrational: algebraic of degree above
    1, or a rational function, not constant, with algebraic coefficients, of
    one number known to be transcendental (_transcendental); or a sum of
    logarithms of algebraic numbers and multiples of pi with algebraic
    coefficients, if it is not 0 (Baker), or log(a)/log(b) for positive
    rational numbers a and b, no powers of one number (_log_ratio)."""
    from _sage_qqbar import QQbar

    def algebraic(c):
        try:
            return QQbar(c)
        except (TypeError, ValueError, ArithmeticError, NotImplementedError):
            return None
    q = algebraic(v)
    if q is not None:
        return q.minpoly().degree() > 1
    t = Expression(_sym_s("_irr"))
    if _log_ratio(v) or _sum_of_logs(v, algebraic):
        return True
    for c in _transcendental(v, algebraic):
        w = _expr(v).subs({c: t})
        if "_irr" in w._names():
            w = w.simplify_rational()
        if "_irr" not in w._names():
            continue
        parts = [p.expand() for p in w.numerator_denominator()]
        if not all(p.is_polynomial(t) for p in parts):
            continue
        # (P/Q isn't constant: P'Q - PQ' isn't 0)
        d = (parts[0].diff(t) * parts[1] - parts[0] * parts[1].diff(t)).expand()
        cs = [algebraic(k) for p in parts + [d] for k in p.list(t)]
        if None not in cs and any(algebraic(k) != 0 for k in d.list(t)):
            return True
    return False


# (transcendental at every algebraic number but 0, where they have a value: Lindemann and Weierstrass; the inverse
# functions since sin(a), for a algebraic and not 0, isn't algebraic)
_LINDEMANN = frozenset("fun:" + f for f in ("exp", "sin", "cos", "tan", "sinh", "cosh", "tanh", "arcsin", "arctan", "arcsinh", "arctanh"))
# (these are 0 at 1 and transcendental at every other algebraic number)
_LINDEMANN_AT_1 = frozenset(("fun:arccos", "fun:arccosh"))


def _transcendental(v, algebraic):
    """The numbers in the constant v that are known to be transcendental: pi, e, e^a, sin(a), log(b) and the like for
    algebraic a != 0 and b != 1 (Lindemann), a^b for algebraic a and b, b irrational (Gelfond and Schneider)."""
    import sage_all
    out, todo = [_expr(sage_all.pi)] if "cp" in v._s else [], [v]
    while todo:
        w = todo.pop()
        op = w._op()
        if w._s == "ce":
            out.append(w)
        if len(op) < 2:
            continue
        parts = [Expression(t) for t in op[1:]]
        a = algebraic(parts[-1])
        if a is not None:
            if op[0] in _LINDEMANN or op[0] == "pow" and op[1] == "ce":
                if a != 0:
                    out.append(w)
                    continue
            elif op[0] in _LINDEMANN_AT_1 and a != 1:
                out.append(w)
                continue
            elif op[0] == "fun:log":
                if a not in (0, 1):
                    out.append(w)
                    continue
            elif op[0] == "pow" and a.minpoly().degree() > 1:
                b = algebraic(parts[0])
                if b is not None and b not in (0, 1):
                    out.append(w)
                    continue
        todo.extend(parts)
    return out


def _sum_of_logs(v, algebraic):
    """Whether v = b0 + b1*log(a1) + ... + b*pi with algebraic numbers a and b, the part without b0 not 0: it is
    transcendental (Baker)."""
    v, logs = v.expand(), _expr(0)
    for t in v.operands() if v._op()[0] == "add" else [v]:
        if algebraic(t) is not None:
            continue
        found = 0
        for f in t.operands() if t._op()[0] == "mul" else [t]:
            op = f._op()
            if f._s == "cp" or op[0] == "fun:log" and len(op) == 2 and algebraic(Expression(op[1])) is not None:
                found += 1
            elif algebraic(f) is None:
                return False
        if found != 1:
            return False
        logs = logs + t
    return logs._s != "n0/1;" and any(_E._quick_signs(logs))


def _log_ratio(v):
    """Whether v is q*log(a)/log(b) + r with positive rational numbers a and b, not powers of one rational number, and
    rational q != 0 and r: irrational then, since a^m = b^n has no solution."""
    v = v.expand()
    rest = [t for t in (v.operands() if v._op()[0] == "add" else [v]) if not isinstance(_E._py_number(t._s), (int, _Fraction))]
    if len(rest) != 1:
        return False
    up, down = [], []
    for f in rest[0].operands() if rest[0]._op()[0] == "mul" else [rest[0]]:
        side = up
        if f._op()[0] == "pow" and f._op()[2] == "n-1/1;":
            f, side = f.operands()[0], down
        q = _E._py_number(f._s)
        if isinstance(q, (int, _Fraction)):
            continue
        a = _E._py_number(f.operands()[0]._s) if f._op()[0] == "fun:log" else None
        if not isinstance(a, (int, _Fraction)) or a <= 0 or a == 1:
            return False
        side.append(_Fraction(a))
    if len(up) != 1 or len(down) != 1:
        return False
    # (powers of one number only if the exponents of the primes are proportional: as many steps as Euclid's
    # algorithm takes for them, dividing the larger number by the smaller one)
    a, b = (max(t, 1 / t) for t in (up[0], down[0]))
    for _ in range(10000):
        if a < b:
            a, b = b, a
        if b == 1:
            return False
        c = a / b
        if c.numerator * c.denominator >= a.numerator * a.denominator:
            return True   # (the quotient of two powers of one number g > 1 is a smaller power)
        a = max(c, 1 / c)
    return False
