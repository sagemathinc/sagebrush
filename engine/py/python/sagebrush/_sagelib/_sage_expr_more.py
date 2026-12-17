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

# ------------------------------------------------------------------ solve's kernel method
# (solve(..., algorithm='maxima') and the refusal of a wrong []: lib/_sage_expr.py's solve imports this module
# lazily, so this code is outside Sage mode's start)

import re as _re
from fractions import Fraction as _Fraction
import _sage_expr as _E
from _sage_expr import (Solution, _var_name, _sym_s, _one, _to_s, _call, _decide, _expr, _solve_full, solve,
                        _generic, _assume_on, _satisfies, _fresh_family_name, _zero3, _tri)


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
            elif complete:
                return None
            else:
                continue   # (principal answers, algorithm='maxima': the special branch is no principal root; nothing is decided)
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
