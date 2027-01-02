"""Exact algebraic constants inside symbolic expressions: their arithmetic, text, substitution, images in radicals,
and the relations that hold one.  Loaded only when an expression meets such a constant (lib/_sage_expr.py _call)."""

import re as _re
from fractions import Fraction as _Fraction

from _sage_expr import (Expression, I, SR, _AlgebraicWire, _FLIPPED, _ObjectExpression, _REL_NEG, _REL_OPS,
                         _algebraic, _algebraic_constant, _atom, _atom_s, _call, _engine, _expr, _one,
                         _py_number, _side_key, _to_s, exp, latex, pi, sin, sinh)


def _with_atoms(s, atoms):
    if "@aa:" not in s:
        return s
    kept = {k: v for k, v in atoms.items() if k in s}
    if not kept:
        raise NotImplementedError("Cannot preserve this algebraic constant. Simplify the expression first.")
    return _AlgebraicWire(s, kept)


def _numeric_op(op, a, b):
    """A numeric result or None for a symbolic operation."""
    from _sage_qqbar import AA, QQbar, _apply
    reverse = _atom(a) is None
    value, other = (_atom(b), a) if reverse else (_atom(a), b)
    if op == "pow" and value is not None:
        if (not reverse and value == 1) or (reverse and not value):
            return "n1/1;"
        if reverse and value == 1:
            return a
    if value is None or (_atom(other) is None and other[0] not in "nzfgdhmw"):
        return None
    symbol = "**" if op == "pow" else _REL_OPS[op]
    if op == "pow":
        from _sage_qqbar import _zero_power
        exponent = _atom(b)
        if exponent is not None:
            if not exponent:
                return "n1/1;"
            if exponent == 1:
                return a
            if not Expression(a):
                return _zero_power(exponent)._s
        elif not value and b.startswith("n"):
            return _zero_power(AA(_py_number(b)))._s if b != "n0/1;" else "n1/1;"
    if other[0] in "fgdhmw":
        r = value._inexact_symbolic(Expression(other), symbol, reverse)
        if r is NotImplemented:
            raise NotImplementedError("Cannot combine these numeric fields. Choose a common precision first.")
        return _atom_s(r) if _algebraic(r) else r._s
    if op == "pow":
        if reverse or not other.startswith("n") or not other.endswith("/1;"):
            return None
        if other == "n0/1;":
            return "n1/1;"
    if other.startswith("z"):
        value, number = QQbar(value), QQbar(Expression(other))
    else:
        number = _py_number(other)
    return _atom_s(_apply(symbol, value, number, reverse))


def _combine(op, *args):
    return _with_atoms(_engine(op, *args)[0], _atoms_in(args))


def _atoms_in(args):
    return {k: v for t in args if isinstance(t, _AlgebraicWire) for k, v in t.atoms.items()}


def _fold(op, terms):
    result = terms[0]
    for t in terms[1:]:
        result = _numeric_op(op, result, t) or _combine(op, result, t)
    return result


def _term(c, body):
    value = _atom(c)
    if body == "n1/1;":
        return c
    if value is not None:
        if not value:
            return "n0/1;"
        if body.startswith("A"):
            return _fold("add", [_reduce_atoms(_combine("mul", c, t))
                                 for t in _call("operator", body)[1:]])
        if value._is_rational() and value._q() in (1, -1):
            return _combine("mul", _to_s(value._q()), body)
    return _combine("mul", c, body)


def _split_term(factors):
    numbers, rest = [], []
    for t in factors:
        (numbers if _atom(t) is not None or t[0] in "nzfgdhmw" else rest).append(t)
    return (_fold("mul", numbers) if numbers else "n1/1;",
            _fold("mul", rest) if rest else "n1/1;")


def _function_argument(t):
    """Expose exact coefficients, rational or with I, only for symbolic function evaluation."""
    if isinstance(t, _AlgebraicWire):
        images = ((k, a._symbolic_()) for k, a in t.atoms.items())
        rules = [v for k, e in images if e is not None for v in (k, _to_s(e))]
        if rules:
            return _with_atoms(_engine("subs", t, *rules)[0], t.atoms)
    return t


def _is_negative(t):
    """Whether the term t of a sum has a minus sign."""
    return t.startswith("n-") or t.startswith("M") and "{n-" in t[:6] or _atom(t) is not None and str(_atom(t)).startswith("-")


def _reduce_atoms(s):
    """Combine numeric factors and like terms after engine operations."""
    if not isinstance(s, _AlgebraicWire) or _atom(s) is not None:
        return s
    tag, *args = _call("operator", s)
    terms = [_reduce_atoms(t) for t in args]
    if tag == "pow":
        if terms[0] == "ce":
            terms[1] = _function_argument(terms[1])
        return _fold(tag, terms)
    if tag.startswith("fun:"):
        terms = [_function_argument(t) for t in terms]
    if tag == "fun:sin" and terms != args:
        return _call("fun", "sin", *terms)[0]
    if tag == "mul":
        c, body = _split_term(terms)
        if c.startswith("n-"):
            for i, t in enumerate(terms):                  # -(-x - a)*y is (x + a)*y
                if t.startswith("A") and all(map(_is_negative, parts := _call("operator", t)[1:])):
                    terms[i] = _fold("add", [_reduce_atoms(_call("neg", u)[0]) for u in parts])
                    return _term(_call("neg", c)[0], _split_term(terms)[1])
        return _term(c, body)
    if tag == "add":
        groups = {}
        for t in terms:
            c, body = _split_term(_call("operator", t)[1:] if t.startswith("M") else [t])
            groups.setdefault(body, []).append(c)
        parts = [_term(_fold("add", cs), body) for body, cs in groups.items()]
        if len(parts) > 1:
            parts = [t for t in parts if _atom(t) is None or _atom(t)]
        return _fold("add", parts)
    rules = [v for t, u in zip(args, terms) if t != u for v in (t, u)]
    return _combine("subs", s, *rules) if rules else s


def _atom_text(s):
    value = _atom(s)
    if value is not None:
        return str(value._q()) if value._is_rational() else str(value)
    s = _rational_powers(s)
    text = _engine("str", s)[0]
    return _placed(text, s, "str") if isinstance(s, _AlgebraicWire) else text


_PLAIN = r"(?:[0-9.]+\??(?:e[+-]?[0-9]+\??)?|[Ii])"     # a number that needs no brackets anywhere
_PIECES = _re.compile(r"(?P<open>\\left\s*(?:\\[A-Za-z]+|.)|[({\[])|(?P<close>\\right\s*(?:\\[A-Za-z]+|.)|[)}\]])"
                      r"|(?P<op>\\(?:neq|leq|geq)(?![A-Za-z])|[=<>!]=|[=<>]|,)|\\,|\\[A-Za-z]+|\\.|(?<![0-9.]e)(?P<sign>[+-])|.", _re.S)


def _placed(text, s, op):
    """The engine's text of s, where every number has a private name, with the numbers written in.

    A number is a whole term, a factor or beside a power or a fraction bar, by the operators and brackets around its name.  It
    gets brackets unless it needs none: as a whole term, as a plain positive number, or as a factor that is itself a product.
    A factor goes to the front of its product, a power stays where it is."""
    tex = op == "latex"
    show, gap = (latex, " \\, ") if tex else (_atom_text, "*")
    factor = _re.compile(_PLAIN + (r"(?: i)?|\\frac\{\d+\}\{\d+\}" if tex else r"(?:\*I)?|\d+/\d+"))
    coefficient = _re.compile(r"(?:\d+|\\frac\{\d+\}\{\d+\}) \\, " if tex else r"\d+(?:/\d+)?\*")
    marks = {}
    for i, key in enumerate(s.atoms):
        marks[chr(0xF0000 + i)] = s.atoms[key], key
        text = text.replace(_engine(op, key)[0], chr(0xF0000 + i))

    def number(value, always=False, where=factor):
        v = str(show(value if tex else _atom_s(value)))
        return v if where.fullmatch(v) and not always else ("\\left(%s\\right)" if tex else "(%s)") % v

    plain = _re.compile(_PLAIN)
    while (at := max(text.rfind(m) for m in marks)) >= 0:
        value = marks[text[at]][0]
        # the product around the name: from `start` (after `sign`) to `end`
        stack, sign, start, end, last, side = [], None, 0, None, len(text), False
        for m in _PIECES.finditer(text):
            if m["open"]:
                stack.append((sign, start))
                if m.start() < at:
                    sign, start = None, m.end()
            elif m["close"]:
                if stack == [None]:
                    last = m.start()
                    break
                if stack:
                    before = stack.pop()
                    if before is not None and m.start() < at:
                        sign, start = before
            elif m["op"] or m["sign"]:
                if m.start() < at:
                    sign, start = m if m["sign"] else None, m.end()
                    side = bool(m["op"]) and m["op"] != ","
                elif stack == [None]:
                    end = m.start() if end is None else end
                    if m["op"]:                            # (the sum ends here)
                        last = m.start()
                        side = side or m["op"] != ","
                        break
            if m.start() == at:
                stack = [None]                             # (what opens from here on closes before the product ends)
        end = last if end is None else end
        start += len(text[start:at]) - len(text[start:at].lstrip())
        head, tail = text[start:at], text[at + 1:end]
        negative = str(show(value if tex else _atom_s(value))).startswith("-")
        if not head and not tail.strip():                  # a whole term
            v = str(show(value if tex else _atom_s(value)))
            if sign and sign["sign"] == "-" and not (negative and " " not in v):
                v = number(value, " " in v or negative)
                negative = False
            elif side and end == last and not sign and (" " in v or "*" in v or tex and negative):
                v = number(value, True)                    # (one side of a relation)
            if end < last:
                # (a sum's number comes last)
                gone = len(text[:at]) if sign is None else sign.start()
                minus = (sign is not None and sign["sign"] == "-") != negative
                others, space = text[end:last].rstrip(), text[len(text[:last].rstrip()):last]
                if sign is None or text[sign.end():sign.end() + 1] != " ":
                    others = others.removeprefix("+ ").replace("- ", "-", 1) if others[:1] == "-" else others.removeprefix("+ ")
                text = text[:gone] + others + (" - " if minus else " + ") + (v[1:] if negative else v) + space + text[last:]
                continue
            if sign and negative:
                v = v[1:]
        elif tail.startswith("^") or head.endswith(("^", "/")):
            v, sign = number(value, where=plain), None
            if tex and head and not head.endswith("\\, "):
                v = "\\, " + v
        else:
            front = coefficient.match(text, start, at)
            if front:
                sign, negative, start = None, False, front.end()
            if negative:
                value = -value
            v = number(value, tex and negative and not (sign and sign["sign"] == "-"))
            if negative and not sign:
                v = "-" + v
            head = text[start:at]
            if head:
                head = head[:-1] if not tex else head.rstrip().removesuffix("\\,").rstrip()
                v += gap + head
            elif tex and tail.strip() and not tail.startswith(" \\, "):
                tail = " \\," + tail if tail.startswith(" ") else gap + tail
            at = start
        rest = tail + text[end:]
        if sign and negative:
            # (a sum's sign, or that at the beginning, takes in the number's)
            i, unary = sign.start(), text[sign.end():sign.end() + 1] != " "
            flipped = "+" if sign["sign"] == "-" else "-"
            text = text[:i] + ("" if unary and flipped == "+" else flipped) + text[i + 1:at] + v + rest
        else:
            text = text[:at] + v + rest
    return text


def _sign_function(name, v):
    """sgn, heaviside or dirac_delta of an irrational or non-real algebraic number: an integer if it is real, else formal."""
    if not v._is_real():
        return Expression(_combine("fun", name, _atom_s(v)))
    from sage_all import Integer
    k = 1 if v > 0 else -1
    return Integer(k if name == "sgn" else k > 0 if name == "heaviside" else 0)


# rewritten from public sources: Sage 10.10 printed answers, DECISIONS-10 §§2–4
def _atom_substitutions(s, pairs):
    # A rule for the entire atom shields its private argument from substitution.
    atoms = getattr(s, "atoms", {})
    rules = dict(zip(pairs[::2], pairs[1::2]))
    numeric = False
    for key, replacement in list(rules.items()):
        value = _atom(key)
        if value is not None:
            image = value._symbolic_()
            if image is not None:
                rules[_to_s(image)] = replacement
        elif key.startswith(("n", "z")):
            from _sage_qqbar import QQbar
            value = QQbar(Expression(key))
        else:
            continue
        if value._is_rational() and value._q() in (0, 1, -1):
            rules.pop(key, None)
            rules.pop(_to_s(value._q()), None)
            continue
        numeric = True
        for t, v in atoms.items():
            if v == value:
                rules[t] = replacement
    for t in atoms:
        rules.setdefault(t, t)

    def visit(t, summand=False):
        if t in rules:
            return rules[t]
        tag, *args = _call("operator", t)
        changes = {a: visit(a, tag == "add") for a in args}
        # A sum's scalar term or a product's overall coefficient changes
        # only with the rest. A coefficient of a summand is part of that term.
        if tag == "add" or tag == "mul" and not summand:
            if all(a == b or Expression(a).is_numeric() for a, b in changes.items()):
                return t
        if all(a == b for a, b in changes.items()):
            return t
        # Protect unchanged siblings that also contain one of the matched atoms.
        return _combine("subs", t, *(item for rule in changes.items() for item in rule))

    if numeric:
        return [s, visit(s)]
    return [item for rule in rules.items() for item in rule]


def _rational_powers(s):
    # Expose only exponents to the polynomial engine. Coefficients stay in AA or QQbar.
    if not isinstance(s, _AlgebraicWire) or _atom(s) is not None:
        return s
    tag, *args = _call("operator", s)
    if tag == "pow":
        value = _atom(args[1])
        if value is not None and value._is_rational():
            return _combine("pow", _rational_powers(args[0]), _to_s(value._q()))
    rules = []
    for t in args:
        u = _rational_powers(t)
        if u != t:
            rules.extend((t, u))
    return _combine("subs", s, *rules) if rules else s


# whether a function is even; arccos(-v) is pi - arccos(v), the others are odd
_PARITY = {"cos": True, "sec": True, "cosh": True, "sech": True, **dict.fromkeys((
    "sin", "tan", "cot", "csc", "arctan", "arcsin", "arccos", "arccot", "arccsc", "sinh", "tanh", "coth", "csch",
    "arcsinh", "arctanh"), False)}
# f(I*v) is I^k*g(v)
_TURNED = {"cos": ("cosh", 0), "tan": ("tanh", 1), "cot": ("coth", 3), "sec": ("sech", 0), "csc": ("csch", 3),
           "sinh": ("sin", 1), "cosh": ("cos", 0), "tanh": ("tan", 1), "coth": ("cot", 3), "sech": ("sec", 0),
           "csch": ("csc", 3)}


def _part_sign(value, i):
    """The sign of the real (i = 0) or imaginary (i = 1) part. (The exact part, that takes seconds at degree 16, only if an
    approximation can't tell it from 0.)"""
    if i and value._is_real():
        return 0
    for digits in (20, 60):
        ball = value._ball(digits)
        if abs(ball[i]) > ball[2]:
            return 1 if ball[i] > 0 else -1
    part = value.imag() if i else value.real()
    return (part > 0) - (part < 0) if part else 0


def _is_imaginary(value):
    return not value._is_real() and not _part_sign(value, 0)


def _positive_argument(name, value):
    """The function called name at value, written with -value."""
    r = Expression(_call("fun", name, _atom_s(-value))[0])
    return (r if _PARITY[name] else pi - r if name == "arccos" else -r)._s


def _signs_out(s, every=False):
    """s with each odd or even function of a number rewritten as a call of that function writes it: cos(x) at x = -v is
    cos(v). With every, also where the call keeps a negative number, so that equal sums become equal texts."""
    if not isinstance(s, _AlgebraicWire) or "{F" not in s:
        return s
    rules = []
    for t, value in s.atoms.items():
        negative = None
        for name in _PARITY:
            f = "F%d:%s1{%s}" % (len(name), name, t)
            if f in s:
                if negative is None:
                    negative = (_part_sign(value, 0) or _part_sign(value, 1)) < 0
                f = _with_atoms(f, s.atoms)
                r = _positive_argument(name, value) if every and negative else _call("fun", name, _atom_s(value))[0]
                if r != f:
                    rules.extend((f, r))
    return _reduce_atoms(_combine("subs", s, *rules)) if rules else s


def _without_zeros(s):
    """s with each sum in it that is exactly 0, as AA(2).sqrt() - sqrt(2), replaced by 0; None if it has none."""
    from _sage_qqbar import _from_expr
    rules, todo = [], [s]
    while todo:
        t = todo.pop()
        if not isinstance(t, _AlgebraicWire) or _atom(t) is not None:
            continue
        op = _call("operator", t)
        if op[0] == "add":
            try:
                if not _from_expr(Expression(t)):
                    rules.extend((t, "n0/1;"))
                    continue
            except (TypeError, ValueError, NotImplementedError, ArithmeticError):
                pass
        todo.extend(op[1:])
    r = _combine("subs", s, *rules) if rules else s
    return None if r == s else r


def _held(name, args):
    """The call of a function with hold=True: the arguments as they are."""
    return _combine("fun", name, *[_function_argument(t) for t in args])


def _function_value(e, prec, digits):
    """n() of an expression with arcsec or arccsc, by arccos and arcsin; at 53 bits also one with a function that has no
    enclosure (erf(r)), from its algebraic numbers in 73 bits, or in 53 where one isn't real or for erf.  None where n()
    has its own way."""
    if ":arcsec1{" in e._s or ":arccsc1{" in e._s:
        from _sage_identities import secants_out
        return secants_out(e).n(prec, digits)
    from _sage_real import N, _asked_prec
    if not _re.search(r"F\d+:(?:erf|zeta|gamma|arc)", e._s) or _asked_prec(prec, digits) not in (None, 53):
        return None
    try:
        return N(e, 53)
    except NotImplementedError:
        pass
    todo = [e]
    while todo:
        t = todo.pop()
        if hasattr(t._s, "atoms"):
            args = [Expression(u) for u in t._op()[1:]]
            if t._op()[0] == "add":
                vs = [complex(a.n()) for a in args]
                if 4 * abs(sum(vs)) < max(map(abs, vs)):
                    # (the terms cancel: arccot(AA(3).sqrt()) - pi/6)
                    return None
            todo += args
    real = ":erf1{" not in e._s and all(a._is_real() for a in e._s.atoms.values())
    rules = [v for t, a in e._s.atoms.items() for v in (t, SR(a.n(73 if real else 53))._s)]
    try:
        return Expression(_engine("subs", str(e._s), *rules)[0]).n(53)
    except NotImplementedError:
        return None


def _released(e):
    """e with the calls that hold=True left evaluated, an inner one before the one around it."""
    from _sage_expr import _functions
    tag, *args = e._op()
    if not args or "F" not in e._s and "{ce}" not in e._s:
        return e
    done = [_released(Expression(t)) for t in args]
    if tag.startswith("fun:") and tag[4:] in _functions:
        return SR(_functions[tag[4:]](*done))
    if tag == "fun:factorial" or tag == "pow" and args[0] == "ce":
        return Expression(_combine(*tag.split(":"), *[t._s for t in done]))
    rules = [v for t, u in zip(args, done) if t != u._s for v in (t, u._s)]
    return Expression(_reduce_atoms(_combine("subs", e._s, *rules))) if rules else e


def _algebraic_call(op, args):
    if op in ("degree", "coefficients", "coefficient", "expand", "diff"):
        args = (_rational_powers(args[0]), *args[1:])
    if op in ("str", "enclose_ball", "n") and _atom(args[0]) is None:
        # (a rational constant prints and is evaluated as the exact number: x, not 1*x)
        args = (_function_argument(args[0]), *args[1:])
        if not isinstance(args[0], _AlgebraicWire):
            return _engine(op, *args)
    if op == "str":
        return [_atom_text(args[0])]
    if op == "operator" and _atom(args[0]) is not None:
        return ["algebraic"]
    if op in ("is_zero", "zero_status") and _atom(args[0]) is not None:
        return ["0" if _atom(args[0]) else "1"]
    if op in ("add", "sub", "mul", "div", "pow"):
        r = _numeric_op(op, *args)
        if r is not None:
            return [r]
        if op == "div" and _atom(args[1]) is not None and not _atom(args[1]):
            raise ZeroDivisionError("Symbolic division by zero")
    if op == "neg" and _atom(args[0]) is not None:
        return [_atom_s(-_atom(args[0]))]
    if op == "fun" and args[0] == "abs" and _atom(args[1]) is not None:
        return [_atom_s(abs(_atom(args[1])))]
    if op in ("is_zero", "zero_status") and _signs_out(args[0], True) == "n0/1;":
        return ["1"]
    if op == "fun":
        reduced = (args[0],) + tuple(_function_argument(t) for t in args[1:])
        if reduced != args:
            return _call(op, *reduced)
    if op == "fun" and args[0] == "sin":
        t = args[1]
        c, body = _split_term(_call("operator", t)[1:] if t.startswith("M") else [t])
        value = _atom(c)
        if value is not None:
            if _is_imaginary(value):
                return [(I * sinh(SR(value.parent()(value.imag())) * Expression(body)))._s]
            if c == t and value._is_real() and _part_sign(value, 0) < 0:
                return [(-sin(SR(-value)))._s]
    if op == "fun" and args[0] in _PARITY and _atom(args[1]) is not None:
        value = _atom(args[1])
        if args[0] in _TURNED and _is_imaginary(value):
            name, k = _TURNED[args[0]]
            return [(I**k * Expression(_call(op, name, _atom_s(value.parent()(value.imag())))[0]))._s]
        if args[0] not in ("cot", "arccsc") and value._is_real() and _part_sign(value, 0) < 0:
            return [_positive_argument(args[0], value)]
    if op == "enclose_ball":
        from _sage_real import _algebraic_box
        try:
            return _algebraic_box(args[0], int(args[1]), args[2])
        except NotImplementedError as err:
            try:
                image = args[0].image()
            except NotImplementedError:
                raise err from None
            box = _engine(op, image, *args[1:])
            if box[0] == "base":
                raise err
            return box
    if op == "n":
        z = complex(Expression(args[0]).n())
        return [repr(z.real), repr(z.imag)]
    if op in ("const_sign", "is_zero"):
        return _engine(op, *(t.image() if isinstance(t, _AlgebraicWire) else t for t in args))
    if op in ("simplify_full", "simplify_rational", "latex"):
        # (a number without radicals keeps its private name in the engine)
        args = [t.image(True) if isinstance(t, _AlgebraicWire) else t for t in args]
        result = _engine(op, *args)
        if not isinstance(args[0], _AlgebraicWire):
            return result
        if op == "latex":
            return [_placed(result[0], args[0], op)]
        return [_reduce_atoms(_with_atoms(result[0], args[0].atoms)), *result[1:]]
    atoms = _atoms_in(args)
    result = [_with_atoms(t, atoms) for t in _engine(op, *args)]
    if op in ("add", "sub", "mul", "div", "pow", "neg", "subs", "expand", "diff", "coefficient"):
        result[0] = _reduce_atoms(result[0])
    return result


class _AlgebraicRelation(Expression):
    """Keep an exact algebraic operand even when it has no scalar wire form."""
    __slots__ = ("_symbol", "_reverse")
    _keeps_operand = True

    def __init__(self, expr, number, op, left):
        self._sides = expr, number
        self._symbol, self._reverse = op, left
        self._h = self._fast = self._repr = None
        self._gaussian = False

    def __getattr__(self, name):
        if name != "_s":
            raise AttributeError(name)
        a, b = self.lhs(), self.rhs()
        self._s = _call("rel", self._symbol, a._s, b._s)[0]
        return self._s

    def is_relational(self):
        return True

    def _side(self, index):
        expr, number = self._sides
        if not index:
            return expr
        try:
            return _expr(number)
        except (TypeError, NotImplementedError):
            from _sage_nf_more import _algebraic as image
            side = _ObjectExpression(number)
            side._s = _atom_s(number if _algebraic(number) else image(number))
            return side

    def _latex_(self):
        a, b = self.lhs(), self.rhs()
        if isinstance(a, _ObjectExpression) or isinstance(b, _ObjectExpression):
            op = {"==": "=", "!=": r"\neq", "<=": r"\leq", ">=": r"\geq"}.get(self._symbol, self._symbol)
            return "%s %s %s" % (latex(getattr(a, "_value", a)), op, latex(getattr(b, "_value", b)))
        return super()._latex_()

    def simplify(self):
        if isinstance(self._s, _AlgebraicWire):
            return self
        return super().simplify()

    def lhs(self):
        return self._side(self._reverse)

    def rhs(self):
        return self._side(not self._reverse)

    left = left_hand_side = lhs
    right = right_hand_side = rhs

    def operator(self):
        from _sage_order import _relations
        return _relations[self._symbol]

    def negation(self):
        return _AlgebraicRelation(*self._sides, _REL_NEG[self._symbol], self._reverse)

    def variables(self):
        return self._sides[0].variables()

    def __repr__(self):
        def side(v):
            text = str(v)
            if (" + " in text or " - " in text or text.startswith("-") and "*" in text
                    or text.endswith("*I") and v is self._sides[0] and v.is_numeric()
                    or "/" in text and not isinstance(v, _ObjectExpression) and v.is_numeric()):
                return "(" + text + ")"
            return text
        a, b = self.lhs(), self.rhs()
        if not isinstance(a, _ObjectExpression) and not isinstance(b, _ObjectExpression):
            return str(_one("rel", self._symbol, a._s, b._s))
        return "%s %s %s" % (side(a), self._symbol, side(b))

    __str__ = __repr__

    def __bool__(self):
        expr, number = self._sides
        test = self.operator()
        if type(number).__name__ == "NumberFieldElement":
            from _sage_nf_more import _algebraic
            from _sage_order import embedded_sign
            image = _algebraic(number)
            if expr._s.startswith("z"):
                from _sage_qqbar import QQbar
                value = QQbar(expr)
                if value.imag() != image.imag():
                    return self._symbol == "!="
                return test(image, value) if self._reverse else test(value, image)
            sign = embedded_sign(image, expr)
            return test(sign if self._reverse else -sign, 0)
        if expr._s in ("c+", "c-"):
            if not number._is_real():
                _, im, err = number._ball(20)
                if im > err or abs(im) <= err and number.imag() > 0:
                    return False
            sign = 1 if expr._s == "c+" else -1
            return test(-sign if self._reverse else sign, 0)
        try:
            value = expr.pyobject()
        except TypeError:
            value = None
        if value is not None:
            return test(number, value) if self._reverse else test(value, number)
        if expr.variables():
            return self._symbol == "!="
        from _sage_qqbar import _symbolic_value
        if self._symbol in ("==", "!="):
            try:
                value = _symbolic_value(expr)
            except NotImplementedError:
                from _sage_expr import _unequal
                if _unequal(expr, Expression(_atom_s(number))):
                    return self._symbol == "!="
                raise
            return (value is not None and number == value) == (self._symbol == "==")
        if not number._is_real():
            if expr._s.startswith(("A", "M")) and "z" in expr._s and _algebraic_constant(expr):
                value = _symbolic_value(expr)
                if (value is not None and not value._is_real() and value.real()._is_rational()
                        and number.imag() == value.imag()):
                    return test(number, value) if self._reverse else test(value, number)
            return False
        sign = number._order_constant(expr)
        if sign is NotImplemented:
            raise NotImplementedError("Cannot establish the order of these real constants exactly.")
        return sign is not None and test(sign if self._reverse else -sign, 0)


_AlgebraicRelation.__name__ = "Expression"


class _IntervalRelation(_AlgebraicRelation):
    """A symbolic comparison with both endpoints available for certification."""

    def _side(self, index):
        expr, box = self._sides
        return _ObjectExpression(box) if index else expr

    def operands(self):
        return [self.lhs(), self.rhs()]

    def negation(self):
        return _IntervalRelation(*self._sides, _REL_NEG[self._symbol], self._reverse)

    def __eq__(self, other):
        if not isinstance(other, _IntervalRelation):
            return NotImplemented
        expr, box = self._sides
        e, b = other._sides
        symbol = self._symbol if self._reverse == other._reverse else _FLIPPED[self._symbol]
        return symbol == other._symbol and box is b and _side_key(expr) == _side_key(e)

    def __ne__(self, other):
        return not self == other

    def __bool__(self):
        from _sage_order import embedded_sign
        from sage_all import AA, QQ
        expr, box = self._sides
        if expr.variables():
            raise TypeError("Substitute real values before comparing an expression with an interval.")
        if expr._s in ("c+", "c-"):
            lo = hi = -1 if expr._s == "c+" else 1
        else:
            try:
                # (an end that the constant equals, as 3 = log(8)/log(2), first: no enclosure tells the two apart)
                # (an infinite end is on its side of every real constant; a NaN is a ValueError)
                lo, hi = ((1 if t > 0 else -1) if abs(t) == float("inf") else
                          0 if bool(expr == QQ(t)) else embedded_sign(AA(QQ(t)), expr) for t in (box._lo, box._hi))
            except (NotImplementedError, ValueError, ArithmeticError):
                raise TypeError("Cannot separate this constant from the interval endpoints.") from None
            if lo < 0 < hi and float in (type(box._lo), type(box._hi)):
                raise TypeError("Cannot separate this constant from the interval endpoints.")
        if self._symbol == "!=":
            return lo > 0 or hi < 0
        test = self.operator()
        if self._reverse:
            return test(lo, 0) and test(hi, 0)
        return test(0, lo) and test(0, hi)


def _quadratic_image(c, m):
    d, b, a = m
    mid = _Fraction(-b, 2*a)
    delta = _expr(mid*mid - _Fraction(d, a)).sqrt()
    positive = c._cmp(mid) > 0 if c._is_real() else c.imag() > 0
    return _expr(mid) + (delta if positive else -delta)


def _coefficient_image(c):
    """An exact radical or rational turn for an algebraic coefficient."""
    if c._is_rational():
        return _expr(c._q())
    g = c._gen
    from _sage_qqbar import AlgebraicNumber, _rational_sqrt
    z = AlgebraicNumber(g, [0, 1])
    if len(g.g) == 3:
        root = _quadratic_image(z, g.g)
    elif g.phase is not None:
        root = exp(_expr(2*g.phase) * pi * I)
    elif g.real and (not any(g.g[1:-1]) or len(g.g) == 5 and not any(g.g[1::2])):
        if not any(g.g[1:-1]):
            q = _Fraction(-g.g[0], g.g[-1])
            root = _expr(abs(q)) ** _Fraction(1, len(g.g)-1)
        else:
            d, b, a = g.g[::2]
            mid = _Fraction(-b, 2*a)
            h = _rational_sqrt(_Fraction(d, a))
            if h is not None and h <= mid:
                u = _expr((mid + h)/2).sqrt()
                v = _expr((mid - h)/2).sqrt()
                root = u + v if (z*z)._cmp(mid) > 0 else u - v
            else:
                root = _quadratic_image(z*z, g.g[::2]).sqrt()
        if z._cmp(0) < 0:
            root = -root
    else:
        m = c._minpoly_coeffs()
        if len(m) == 3:
            return _quadratic_image(c, m)
        if not c._is_real():
            return _coefficient_image(c.real()) + _coefficient_image(c.imag()) * I
        raise NotImplementedError("Cannot express this algebraic number in radicals. "
                                  "Keep the original algebraic value instead.")
    return sum((_expr(a) * root**k for k, a in enumerate(c._c) if a), _expr(0))


def _algebraic_polynomial(xs, terms):
    total = _expr(0)
    for powers, c in terms:
        t = Expression(_atom_s(c))
        for x, k in zip(xs, powers):
            if k:
                t *= x ** k
        total += t
    return total
