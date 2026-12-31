"""Exact values of the elementary functions of SR at arguments where an identity gives one: a function of an inverse
function (sin(arccos(x)) is sqrt(-x^2 + 1)), an argument with a multiple of pi in it (sin(x + 2*pi) is sin(x), and
cos(2*pi*n) is 1 for an integer n), a multiple of I (tan(-I) is -I*tanh(1)), log(exp(c)), arctan2 of constants and the
size of a product.  All from the definitions of the functions; lib/_sage_expr.py asks here after its engine has left a
call as it is."""

import re as _re

from _sage_expr import (Expression, _AlgebraicWire, _call, _const_sign, _expr, _features, _functions, _has_float,
                        _integral_again, _one, _py_number, _relop, _sym_s)

_INVERSE = _re.compile(r"(?:M2\{n-1/1;\}\{)?F\d+:arc(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh)1\{")
_CIRCULAR = ("sin", "cos", "tan", "cot", "sec", "csc")
_HYPERBOLIC = ("sinh", "cosh", "tanh", "coth", "sech", "csch")
_EVEN = frozenset(("cos", "sec", "cosh", "sech"))
_ODD = frozenset(("arcsin", "arctan", "arccot", "arccsc", "arcsinh", "arctanh", "erf", "erfi", "sin", "tan", "cot", "csc",
                  "sinh", "tanh", "coth", "csch"))
_UNIT = Expression("z0/1;1/1;")
# f(I*u): the factor and the function of u
_TURNED = {"sin": (1, "sinh"), "cos": (0, "cosh"), "tan": (1, "tanh"), "cot": (-1, "coth"), "sec": (0, "sech"), "csc": (-1, "csch"),
           "sinh": (1, "sin"), "cosh": (0, "cos"), "tanh": (1, "tan"), "coth": (-1, "cot"), "sech": (0, "sec"), "csch": (-1, "csc")}
_NAMES = frozenset(_CIRCULAR + _HYPERBOLIC + ("exp", "log", "arctan2"))


def value(name, args):
    """name(*args) where an identity gives it, else None."""
    if name not in _NAMES:
        return None
    try:
        if name == "arctan2":
            return _angle(*args)
        u = args[0]
        s = u._s
        if name == "log":
            # (log(exp(c)) is c for a real c)
            return Expression(u._op()[2]) if s.startswith("P{ce}{") and _real(Expression(u._op()[2])) else None
        if name == "exp":
            return _of_period(name, u) if "{cp}" in s and "z" in s else None
        if s == "n0/1;" and name in ("coth", "csch"):
            return Expression("cu")
        if "arc" in s and _INVERSE.match(s):
            return _of_inverse(name, u)
        if s[0] == "z" or s[:4] in ("M2{z", "M3{z", "M4{z"):
            v = _over_i(u)
            if v is not None:
                k, g = _TURNED[name]
                if not v._names() and _re.match(r"M\d\{n-", v._s):
                    # (tan(-I*sqrt(2)) is -I*tanh(sqrt(2)))
                    v, k = -v, k if name in _EVEN else -k
                r = _functions[g](v)
                return _expr(r) if not k else _UNIT * k * r
        if "cp" in s and name in _CIRCULAR:
            return _of_period(name, u)
    except (ValueError, ArithmeticError, NotImplementedError, TypeError):
        # (no value by these: the call stays as it is)
        return None
    return None


def _real(e):
    """Whether e is proved real: a constant by its enclosure or its operations, or an expression in variables assumed real."""
    from _sage_expr import _is_real
    if e._names():
        return _is_real(e)
    return e._s not in ("c+", "c-") and (_const_sign(e) is not None or _is_real(e))


def _over_i(u):
    """u/I where u is a product with an exact multiple of I, or that multiple alone; else None."""
    c = u if u._s[0] == "z" else u.operands()[0]
    if not c._s.startswith("z0/1;") or not all(t._s[0] in "sPczF" for t in ([] if u._s[0] == "z" else u.operands()[1:])):
        return None
    return -_UNIT * u


# ---------------------------------------------------------------- inverse functions

def _of_inverse(name, u):
    """name(arcsin(v)) and the like, through the sine and cosine (or their hyperbolic forms) of the inner angle; a minus
    sign before it goes out by parity."""
    if u._s[0] == "M":
        r = _of_inverse(name, Expression(u._op()[2]))
        return r if r is None or name in _EVEN else -r
    inner, v = u._op()[0][7:], u.operands()[0]
    if _has_float(v) or (name in _CIRCULAR) != (inner in _CIRCULAR):
        return None
    if name == inner:
        return v
    if inner == "cot" and name not in ("tan", "cot") and v._names() and not _positive(v):
        # (1/(x*sqrt(1/x^2 + 1)) has no value at 0, where sin(arccot(x)) is 1)
        return None
    if inner in ("sinh", "cosh", "tanh"):
        s, c, t = _hyperbolic_parts(inner, v)
        names = _HYPERBOLIC
    else:
        s, c, t = _circular_parts(inner, v)
        names = _CIRCULAR
    k = names.index(name)
    r = (s if k == 0 else c if k == 1 else t if k == 2 else 1 / t if k == 3 else 1 / c if k == 4 else 1 / s)
    if not v._names() and not _agrees(u, k, r):
        return None
    return r


def _circular_parts(inner, v):
    """The sine, cosine and tangent of the principal arcsin(v), ..., for every complex v off the cuts."""
    if inner == "sin":
        c = (1 - v ** 2) ** _half()
        return v, c, v / c
    if inner == "cos":
        s = (1 - v ** 2) ** _half()
        return s, v, s / v
    positive = v.is_numeric() and _const_sign(v) == 1 or not v.is_numeric() and _positive(v)
    if inner == "tan":
        r = (v ** 2 + 1) ** _half()
        return v / r, 1 / r, v
    # (of arctan(1/v), arccos(1/v) and arcsin(1/v): sqrt(1 + 1/v^2) is sqrt(v^2 + 1)/v for a positive v only)
    if inner == "cot":
        r = (v ** 2 + 1) ** _half() / v if positive else (1 + v ** -2) ** _half()
        return 1 / (v * r), 1 / r, 1 / v
    r = (v ** 2 - 1) ** _half() / v if positive else (1 - v ** -2) ** _half()
    return (r, 1 / v, v * r) if inner == "sec" else (1 / v, r, 1 / (v * r))


def _hyperbolic_parts(inner, v):
    if inner == "sinh":
        r = (v ** 2 + 1) ** _half()
        return v, r, v / r
    if inner == "cosh":
        s = (v - 1) ** _half() * (v + 1) ** _half()
        return s, v, s / v
    r = (1 - v ** 2) ** _half()
    return v / r, 1 / r, v


def _half():
    return Expression("n1/2;")


def _positive(v):
    from _sage_expr import _is_positive
    return _is_positive(v)


def _agrees(u, k, r):
    """Whether the closed form r has the value of the k-th function at the constant angle u: an angle on a cut
    (arctanh(2), arcsin(2)) can be the conjugate of the principal one that r belongs to."""
    import cmath
    v = u.operands()[0]
    if v._s[0] == "n":
        q = _py_number(v._s)
        inner = u._op()[0][7:]
        if (inner in ("sin", "cos", "tanh") and abs(q) < 1 or inner in ("sec", "csc") and abs(q) > 1 or inner == "cosh" and q > 1
                or inner in ("tan", "cot", "sinh")):
            return True
    z, w = complex(u.n()), complex(_expr(r).n())
    if u._op()[0][7:] in ("sinh", "cosh", "tanh"):
        s, c = cmath.sinh(z), cmath.cosh(z)
    else:
        s, c = cmath.sin(z), cmath.cos(z)
    t = (s, c, s / c, c / s, 1 / c, 1 / s)[k]
    return abs(t - w) <= 1e-9 * abs(w)


# ---------------------------------------------------------------- multiples of pi

def _of_period(name, u):
    """name(u) without the multiples of its period in u; at an integer multiple of pi alone the value itself."""
    unit = _functions_pi() * _UNIT if name == "exp" else _functions_pi()
    terms = _terms(u)
    rest, dropped, whole = [], 0, _expr(0)
    for t in terms:
        c = t / unit if "{cp}" in t._s or t._s == "cp" else None
        if c is None or not _whole(c):
            rest.append(t)
            continue
        whole = whole + c
        if name == "tan" or parity(c) == 0:
            dropped += 1
        else:
            rest.append(t)
    if len(rest) == 0 or all("{cp}" in t._s or t._s == "cp" for t in rest) and _whole(sum((t / unit for t in rest), _expr(0))):
        # (an integer multiple of pi)
        p = parity(whole)
        if p is None or name in ("cot", "csc"):
            return Expression("cu") if name in ("cot", "csc") else _expr(0) if name in ("sin", "tan") else None
        return _expr(0) if name in ("sin", "tan") else _expr(-1 if p else 1)
    if not dropped:
        return None
    v = rest[0]
    for t in rest[1:]:
        v = v + t
    return _expr(_functions[name](v))


def _functions_pi():
    return Expression("cp")


def _terms(u):
    if "{A" in u._s and u._s[0] == "M" or u._s[0] == "A" and "{cp}" in u._s and "{A" in u._s:
        w = u.expand()
        if len(w._s) < 20 * len(u._s) + 200:
            u = w
    return u.operands() if u._s[0] == "A" else [u]


def _whole(c):
    """Whether c is an integer: a number, or a polynomial with integer coefficients in variables assumed integer."""
    if c._s[0] == "n":
        return c._s.endswith("/1;")
    return bool(c._names()) and _parts_mod_2(c) is not None


def _parts_mod_2(c):
    """c modulo 2 as a set of products of variables (frozensets of names; the empty one is 1), n^k being n; None where
    c isn't such a polynomial."""
    odd = set()
    c = c.expand()
    for t in (c.operands() if c._s[0] == "A" else [c]):
        names, even = set(), False
        for f in (t.operands() if t._s[0] == "M" else [t]):
            if f._s[0] == "n":
                if not f._s.endswith("/1;"):
                    return None
                even = even or _py_number(f._s) % 2 == 0
                continue
            if f._op()[0] == "pow":
                f, k = f.operands()
                if k._s[0] != "n" or not k._s.endswith("/1;") or _py_number(k._s) < 1:
                    return None
            if not f.is_symbol():
                return None
            kinds = _features(f)
            if not kinds & {"integer", "even", "odd"}:
                return None
            if "even" in kinds:
                even = True
            elif "odd" not in kinds:
                names.add(str(f))
        if not even:
            odd ^= {frozenset(names)}
    return odd


def parity(c):
    """0 or 1 for an even or odd integer c, None where that depends on its variables."""
    if c._s[0] == "n":
        return int(_py_number(c._s)) % 2
    odd = _parts_mod_2(c)
    return None if odd is None or any(odd) else len(odd)


# ---------------------------------------------------------------- arctan2 and sizes

def _angle(y, x):
    """arctan2(y, x) of two exact real constants whose signs are decided, or None."""
    if y._names() or x._names() or _has_float(y) or _has_float(x) or not (_const_sign(y) and _const_sign(x)):
        return None
    sx, sy = _const_sign(x), _const_sign(y)
    r = _expr(_functions["arctan"](y / x * (sx * sy)))
    return sy * r if sx > 0 else sy * (_functions_pi() - r)


def size(e):
    """abs(e) of a product with a constant that isn't rational: abs(I*x) is abs(x), abs(pi*x) is pi*abs(x); or None."""
    if e._s[0] != "M":
        return None
    out, rest = _expr(1), []
    for t in e.operands():
        s = t._s
        if s[0] == "z":
            a, b = (abs(_expr(p)) for p in (t.real(), t.imag()))
            out = out * ((a ** 2 + b ** 2) ** _half() if a._s != "n0/1;" else b)
        elif s[0] == "n":
            out = out * abs(_py_number(s))
        elif not t._names() and not _has_float(t) and _const_sign(t):
            out = out * (t if _const_sign(t) > 0 else -t)
        else:
            rest.append(t)
    if out._s == "n1/1;" and len(rest) == len(e.operands()):
        return None
    if not rest:
        return out
    r = rest[0]
    for t in rest[1:]:
        r = r * t
    return out * _one("fun", "abs", r._s)


# ---------------------------------------------------------------- in larger expressions

_CALL = _re.compile(r"F\d+:(sin|cos|tan|cot|sec|csc|sinh|cosh|tanh|coth|sech|csch|log|arctan2|abs|sgn|heaviside|arccos|arcsec"
                    r"|arcsin|arctan|arccot|arccsc|arcsinh|arctanh|erf|erfi)[12]\{|P\{ce\}")
_BRACES = _re.compile(r"[{}]")


def _calls(s, pattern=_CALL):
    """The calls in the wire form s, as (name, wire), an inner one before the one around it."""
    out = {}
    end, inside = {}, []   # (where each brace closes, found once for all calls)
    for b in _BRACES.finditer(s):
        if b[0] == "{":
            inside.append(b.start())
        elif inside:
            end[inside.pop()] = b.end()
    for m in pattern.finditer(s):
        i = m.end() if m[1] is None else m.end() - 1
        if i not in end:
            continue
        while i in end:
            i = end[i]
        out[s[m.start():i]] = m[1] or "exp"
    calls = sorted(((n, w) for w, n in out.items()), key=lambda t: len(t[1]))
    if isinstance(s, _AlgebraicWire):
        return [(n, _AlgebraicWire(w, {k: v for k, v in s.atoms.items() if k in w})) for n, w in calls]
    return calls


def revised(new, old):
    """new, the result of a substitution in old, with the calls that the substitution made evaluated as when one writes
    them: sin(x) at x = arcsin(1/3) is 1/3, abs(x) at x = I*pi is pi."""
    for _ in range(8):
        rules = {}
        for name, w in _calls(new._s):
            if w in old._s:
                continue
            e = Expression(w)
            args = [e] if name == "exp" else e.operands()
            if name == "exp":
                args = [Expression(e._op()[2])]
            if name in ("sgn", "heaviside"):
                r = _functions[name](args[0]) if not args[0]._names() else None
            elif name == "abs":
                r = abs(args[0])
            else:
                r = value(name, args)
            if r is not None and _expr(r)._s != w:
                rules[w] = _expr(r)._s
                break
        if not rules:
            return new
        new = _one("subs", new._s, *[t for p in rules.items() for t in p])
    return new


def secants_out(e):
    """e with arcsec(u) as arccos(1/u) and arccsc(u) as arcsin(1/u), which have enclosures."""
    for name, w in _calls(e._s):
        if name in ("arcsec", "arccsc"):
            u = Expression(w).operands()[0]
            e = _one("subs", e._s, w, _expr(_functions["arccos" if name == "arcsec" else "arcsin"](1 / u))._s)
            return secants_out(e)
    return e


def equal(d):
    """Whether d, the difference of two sides, is 0 by these identities, with each argument u of an odd or even function
    written as the same one of u and -u and arccos(-u) as pi - arccos(u)."""
    start = d._s
    for _ in range(40):
        for name, w in _calls(d._s):
            e = Expression(w)
            args = [Expression(e._op()[2])] if name == "exp" else e.operands()
            r = value(name, args)
            if r is None and name in ("arcsec", "arccsc"):
                r = _functions["arccos" if name == "arcsec" else "arcsin"](1 / args[0])
            r = _oriented(name, args[0]) if r is None else r
            if r is not None and _expr(r)._s != w:
                d = _one("subs", d._s, w, _expr(r)._s)
                break
        else:
            break
    return d._s != start and (d._s == "n0/1;" or _call("is_zero", d.expand()._s)[0] == "1")


def _oriented(name, u):
    v = -u
    first = min((len(u._s), u._s), (len(v._s), v._s))[1]
    r = _signs_out(name, u, v) if first != u._s else None
    if r is None and name in ("sin", "cos", "cot", "sec", "csc") and "cp" in u._s:
        return _shifted(name, u)
    return r


def _signs_out(name, u, v):
    if name in ("arccos", "arcsec"):
        return _functions_pi() - _expr(_functions[name](v))
    if name in _EVEN or name in _ODD:
        r = _expr(_functions[name](v))
        return r if name in _EVEN else -r
    return None


def _shifted(name, u):
    """sin(u) for u = v + pi*k, k an integer: (-1)^k*sin(v)."""
    keep, k = [], _expr(0)
    for t in _terms(u):
        c = t / _functions_pi() if "{cp}" in t._s or t._s == "cp" else None
        if c is None or not _whole(c):
            keep.append(t)
        else:
            k = k + c
    if len(keep) == len(_terms(u)) or not keep:
        return None
    r = _expr(_functions[name](sum(keep[1:], keep[0])))
    return r if name == "cot" else _expr(-1) ** k * r


def with_numbers(e, rules):
    """e with the replacements of rules, {wire: wire}, some of whose keys are numbers.  As in Sage, a number that is an
    argument or an exponent is replaced, and so is the coefficient of a term of a sum; the coefficient of a product
    (and of a term, if a key is a product) and the number in a sum only where something beside it changes; the integers
    0, 1 and -1 never; and 0.1 is the same key as 1/10.  A sum or product that changes isn't a key any more.

    EXAMPLES::

        sage: f = function('f'); y = var('y')
        sage: f(x).diff(x).subs({x: 2, 3: 4})
        D[0](f)(2)
        sage: f(x, y).diff(x, y, y).subs({x: 3, y: 5, 7: 8})
        D[0, 1, 1](f)(3, 5)
        sage: integrate(sin(y*sin(x)), x, 0, 2).subs({y: x, 2: 3})
        integrate(sin(x*sin(x1)), x1, 0, 3)
    """
    def double(s):
        try:
            return float(_py_number(s)) if s[:1] in "nfd" else None
        except OverflowError:
            return _py_number(s)

    doubles = {double(k): (k, v) for k, v in rules.items() if k[:1] in "nfd"}

    def new_of(s):
        if s in ("n0/1;", "n1/1;", "n-1/1;"):
            return Expression(s)
        if s not in rules and s[:1] in "nfd":
            k, v = doubles.get(double(s), (s, s))
            return Expression(v if k[:1] + s[:1] != "nn" else s)
        return Expression(rules.get(s, s))

    products = any(k[:1] == "M" for k in rules)

    def definite(e, f, v, a, b):
        # (its variable is bound: it is no key, and one of that name in a new value is another)
        used = {n for t in rules.values() for n in Expression(t)._names()}
        w = v
        if v._s in rules or str(v) in used:
            used |= set(f._names()).union(*(Expression(t)._names() for t in rules))
            w = Expression(_sym_s(next(n for n in (str(v) + str(i) for i in range(1, len(used) + 2)) if n not in used)))
            f = f.subs({v: w})
        f, a, b = go(f), go(a), go(b)
        if w is not v and str(v) not in f._names():
            f, w = f.subs({w: v}), v
        r = _integral_again([f, w, a, b])
        return new_of(e._s if r._s == e._s else r._s)

    def go(e):
        op = e._op()
        kind = op[0]
        if e.is_numeric() or len(op) < 2:
            return new_of(e._s)
        if kind in ("add", "mul"):
            out, number, changed = _expr(kind == "mul"), None, False
            for t in e.operands():
                if t.is_numeric():
                    number = t
                    continue
                c = None
                if kind == "add" and t._s[:1] == "M" and not products:
                    c = next((f for f in t.operands() if f.is_numeric()), None)
                if c is None:
                    new = go(t)
                else:
                    rest = _expr(1)
                    for f in t.operands():
                        rest = rest * f if f._s != c._s else rest
                    new = new_of(c._s) * go(rest)
                changed = changed or new._s != t._s or c is not None and c._s in rules
                out = out + new if kind == "add" else out * new
            if not changed:
                return new_of(e._s)
            if number is not None:
                out = out + new_of(number._s) if kind == "add" else out * new_of(number._s)
            return out
        if kind == "fun:integrate" and len(op) == 5:
            return definite(e, *(Expression(t) for t in op[1:]))
        new = [go(Expression(t))._s for t in op[1:]]
        if new == list(op[1:]):
            return new_of(e._s)
        if e._s[:1] == "D":
            # (a formal derivative keeps its indices: they stand before the arguments)
            head = e._s[:len(e._s) - sum(len(t) + 2 for t in op[1:])]
            return new_of(head + "".join("{%s}" % t for t in new))
        if kind == "fun:integrate":
            return new_of(_integral_again([Expression(t) for t in new])._s)
        r = (_one("pow", *new) if kind == "pow" else _one("rel", _relop(kind[4:]), *new) if kind[:4] == "rel:"
             else _one("fun", kind[4:], *new))
        return r if r.is_numeric() else new_of(r._s)

    return go(e)
