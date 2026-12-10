"""Sage's preparser for CPython: Sage syntax to plain Python over
`sagebrush.sage` (the same rules as src/sagepre.ts, which the browser
runtime uses, plus what its grammar does there: `^` is a power and integer
literals are Sage Integers, so 2/3 is exact).

    from sagebrush.preparse import preparse
    preparse("R.<x> = QQ[]; f = x^2 - 1/2")
    # "R = QQ['x']; (x,) = R._first_ngens(1); f = x**Integer(2) - Integer(1)/Integer(2)"

    [a..b], [a,b..c], (a..b)   ellipsis_range(a,Ellipsis,b), ellipsis_iter(...)
    100r, 1.5r                 raw Python literals: 100, 1.5
    2j, 1e-400j                ComplexNumber(0, '2'), ComplexNumber(0, '1e-400')
    2jr, 2rj                   a raw Python complex literal: 2j
    7, 0x1f                    Integer(7), Integer(0x1f)
    1.5, 2e3                   RealNumber('1.5'), RealNumber('2e3')
    a^b, a^^b                  a**b, a ^ b (xor)
    R.0                        R.gen(0)
    R.<x,y> = ...              R = ...; (x, y,) = R._first_ngens(2)
    f(x, y) = expr             __tmp__=var("x,y"); f = symbolic_expression(expr).function(x,y)

Lines keep their numbers; nothing inside string literals or comments
changes (except the fields of f-strings, which are code).
"""

import re
import sys

_OPEN, _CLOSE = "([{", ")]}"


def _strip(code):
    """String literals and comments replaced by \\0N\\0 placeholders."""
    lits = []
    out = []
    i, n = 0, len(code)
    while i < n:
        c = code[i]
        if c == "#":
            j = code.find("\n", i)
            e = n if j < 0 else j
            lits.append(code[i:e])
            out.append("\0%d\0" % (len(lits) - 1))
            i = e
            continue
        if c in "'\"":
            triple = code.startswith(c * 3, i)
            q = c * 3 if triple else c
            # (a string prefix, r, b, f, ..., stays in the code)
            j = i + len(q)
            while j < n:
                if code[j] == "\\":
                    j += 2
                    continue
                if code.startswith(q, j):
                    j += len(q)
                    break
                if not triple and code[j] == "\n":
                    break
                j += 1
            lits.append(code[i:j])
            out.append("\0%d\0" % (len(lits) - 1))
            i = j
            continue
        out.append(c)
        i += 1
    return "".join(out), lits


def _restore(code, lits):
    return re.sub(r"\0(\d+)\0", lambda m: lits[int(m.group(1))], code)


def _containing_block(code, i):
    depth, s = 0, i
    while s >= 0:
        ch = code[s]
        if ch in _CLOSE:
            depth += 1
        elif ch in _OPEN:
            if depth == 0:
                break
            depth -= 1
        s -= 1
    if s < 0 or code[s] == "{":
        return None
    depth, e = 0, i
    while e < len(code):
        ch = code[e]
        if ch in _OPEN:
            depth += 1
        elif ch in _CLOSE:
            if depth == 0:
                break
            depth -= 1
        e += 1
    if e >= len(code):
        return None
    return s, e + 1


def _ellipsis(code):
    ix = code.find("..")
    while ix != -1:
        if code[ix + 2:ix + 3] == "." or (ix > 0 and code[ix - 1] == "."):
            ix = code.find("..", ix + 3)
            continue
        b = _containing_block(code, ix)
        if not b:
            ix = code.find("..", ix + 2)
            continue
        s, e = b
        args = code[s + 1:e - 1].replace("..", ",Ellipsis,")
        args = re.sub(r",\s*,", ",", args)
        args = re.sub(r",\s*$", "", args)
        args = re.sub(r";\s*", ", step=", args, count=1)
        kind = "range" if code[s] == "[" else "iter"
        code = "%s(ellipsis_%s(%s))%s" % (code[:s], kind, args, code[e:])
        ix = code.find("..")
    return code


# a number not preceded by an identifier character, a dot or a placeholder (a mark, which \w does not match, is
# checked by _after_name: क2, कि2 are names)
_NUM = re.compile(r"(?<![\w.\0])((?:0[xXoObB][0-9a-fA-F_]+)|(?:\d[\d_]*\.(?:\d[\d_]*)?|\.\d[\d_]*|\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)([jJ][rR]|[rR][jJ]|[rRjJ]|)(?!\w)")


def _underscores_ok(lit):
    """Whether a decimal literal's underscores are where Python allows them: each between two digits."""
    return not re.search(r"__|^_|_$|_(?!\d)|(?<!\d)_", lit)


def _after_name(m):
    # (whether the match starts right after a character that continues a name though \w does not match it: a mark,
    # as in कि2, or a connector, as in x‿2)
    i = m.start()
    return i > 0 and ("a" + m.string[i - 1]).isidentifier()


def _numbers(code):
    # 12.factor() -> (12).factor(), but not 1.e5, 1.5, 3.j or 3.rj
    code = re.sub(r"(?<![\w.\0])(\d[\d_]*)\.(?=[A-Za-z_])(?![eE][+-]?\d)(?![jJ][rR]?(?!\w)|[rR][jJ](?!\w))",
                  lambda m: m.group(0) if _after_name(m) else "(%s)." % m.group(1), code)

    def num(m):
        lit, suffix = m.group(1), m.group(2)
        if _after_name(m):
            return m.group(0)
        if suffix in ("r", "R"):
            return lit
        if len(suffix) == 2:
            return lit + "j"  # 2jr: a raw Python complex
        if suffix:
            # (an imaginary literal is Sage's, as its preparser makes it: not a Python complex, which rounds 1e-400j to 0
            # and 1e400j to infj before Sage sees it; a hex, octal or binary one stays, as Python refuses it, and so does
            # one whose underscores Python refuses, 1__2j or 1_j: its SyntaxError, as Sage's)
            if re.match(r"0[xXoObB]", lit) or not _underscores_ok(lit):
                return m.group(0)
            return "ComplexNumber(0, '%s')" % lit
        if re.match(r"0[xXoObB]", lit):
            return "Integer(%s)" % lit
        if re.search(r"[.eE]", lit):
            return "RealNumber('%s')" % lit.replace("_", "")
        return "Integer(%s)" % lit

    return _NUM.sub(num, code)


def _powers(code):
    return code.replace("^^", "\1").replace("^", "**").replace("\1", "^")


# (names as Python allows them: letters of any script, P.<α> = QQ[], and the marks after them, P.<का> = QQ[], which
# \w does not match: any character past ASCII, the names then checked by str.isidentifier)
_NAME = r"[^\W\d][\w\u0080-\U0010ffff]*"
_GENS = re.compile(r"^(\s*)(" + _NAME + r")\.<\s*([^\W\d][\w\s,\u0080-\U0010ffff]*)>\s*=\s*(.+?)\s*$", re.S)


def _statements(s):
    """A line's statements: split at each ';' outside brackets (string literals are placeholders by now), in one
    pass; joined with ';' they are the line again."""
    out, depth, at = [], 0, 0
    for i, c in enumerate(s):
        if c in "([{":
            depth += 1
        elif c in ")]}":
            # (a bracket opened on an earlier line closes at depth 0: a = (\n1); P.<t> = QQ[])
            depth = max(depth - 1, 0)
        elif c == ";" and depth == 0:
            out.append(s[at:i])
            at = i + 1
    out.append(s[at:])
    return out


def _trailing_comment(line, lits):
    # (the line without its comment, and the comment: a placeholder of a literal starting with '#', last on the line)
    c = re.search(r"\s*(\0(\d+)\0)\s*$", line)
    if c and lits and lits[int(c.group(2))].startswith("#"):
        return line[:c.start()], c.group(1)
    return line, ""


def _generators(line, lits=()):
    # (a comment after the declaration stays after it: P.<t> = QQ[]  # c)
    code, comment = _trailing_comment(line, lits)
    if ".<" not in code:
        return line
    # (each statement of the line, as Sage: z = 1; P.<t> = QQ[]; S.<u> = QQ[])
    parts = _statements(code)
    out = [_generator(p) for p in parts]
    return line if out == parts else ";".join(out) + comment


def _generator(stmt):
    m = _GENS.match(stmt)
    if not m:
        return stmt
    indent, name, gens, rhs = m.groups()
    names = [g.strip() for g in gens.split(",") if g.strip()]
    if not all(n.isidentifier() for n in [name] + names):
        return stmt
    tup = "(%s,)" % ", ".join("'%s'" % g for g in names)
    if rhs.endswith("[[]]"):
        # R.<t> = QQ[[]]: power series
        rhs = rhs[:-4] + "[[%s]]" % ", ".join("'%s'" % g for g in names)
    elif rhs.endswith("[]"):
        rhs = rhs[:-2] + "[%s]" % tup
    elif rhs.endswith("()"):
        rhs = rhs[:-1] + "names=%s)" % tup
    elif rhs.endswith(")"):
        rhs = rhs[:-1] + ", names=%s)" % tup
    return "%s%s = %s; (%s,) = %s._first_ngens(%d)" % (indent, name, rhs, ", ".join(names), name, len(names))


_CALC = re.compile(r"^(\s*)(" + _NAME + r")\s*\(([^()=]+)\)\s*=(?!=)\s*(.+)$", re.S)


def _calculus(line, lits=()):
    # (a comment after the definition stays after it: f(x) = x^2  # c)
    code, comment = _trailing_comment(line, lits)
    # (each statement of the line, as Sage: z = 1; f(t) = t^2; g(u) = u)
    parts = _statements(code)
    out = [_definition(p) for p in parts]
    return line if out == parts else ";".join(out) + ("  " + comment if comment else "")


def _definition(stmt):
    m = _CALC.match(stmt)
    if not m:
        return stmt
    indent, f, args, expr = m.groups()
    vs = [v.strip() for v in args.split(",")]
    if not f.isidentifier() or not all(v.isidentifier() for v in vs):
        return stmt
    return '%s__tmp__=var("%s"); %s = symbolic_expression(%s).function(%s)' % (indent, ",".join(vs), f, expr.strip(), ",".join(vs))


def _expression(code):
    code = _ellipsis(code)
    # R.0 -> R.gen(0), QQ['x'].0, C.0.ideal() (a digit after a dot is not a
    # number literal); before the numbers, which would read .0 as a float
    code = re.sub(r"(\b[A-Za-z_]\w*|[)\]])\.(\d+)\b(?![ \t]*[(\w])", r"\1.gen(\2)", code)
    code = _numbers(code)
    code = _powers(code)
    return code


def _fstring(lit, raw=False):
    out, i = [], 0
    while i < len(lit):
        c = lit[i]
        if c in "{}" and lit[i + 1:i + 2] == c:
            out.append(c + c)
            i += 2
            continue
        if c != "{":
            out.append(c)
            i += 1
            continue
        depth, j = 0, i + 1
        while j < len(lit):
            d = lit[j]
            if d in "([{":
                depth += 1
            elif d in ")]":
                depth -= 1
            elif d == "}" and depth == 0:
                break
            elif d == "}":
                depth -= 1
            elif d in ":!" and depth == 0 and lit[j + 1:j + 2] != "=":
                break
            j += 1
        inner, ls = _strip(lit[i + 1:j])
        expr = _expression(inner)
        if lit[:1] == "'" and sys.version_info < (3, 12):
            # (before Python 3.12 a field can't reuse its string's quote: the quotes the preparser adds,
            # ComplexNumber(0, '1'), are then the other kind; from 3.12 on they stay as Sage writes them, so a debug
            # field, f'{1j=}', shows Sage's text; the field's own strings are still placeholders here)
            debug = re.fullmatch(r"(.*[^=!<>])(=\s*)", inner, re.S)
            text = _restore(_expression(debug.group(1)), ls) + debug.group(2) if debug else ""
            if debug and "'" in text and not raw and lit[:3] != "'''":
                # (a debug field whose text has the string's quote: written out as the literal text Python 3.12
                # would show, quote escaped, then the value, as = gives it: repr unless a conversion or a format
                # spec follows; so f'{1j=}' shows ComplexNumber(0, '1')= on 3.10 too)
                esc = text.replace("\\", "\\\\").replace("{", "{{").replace("}", "}}").replace("'", "\\'")
                out.append(esc + "{" + _restore(_expression(debug.group(1)).replace("'", '"'), ls)
                           + ("!r" if lit[j:j + 1] == "}" else ""))
                i = j
                continue
            expr = expr.replace("'", '"')
        out.append("{" + _restore(expr, ls))
        i = j
    return "".join(out)


def _logical_lines(code):
    """The code's logical lines, which joined with newlines are the code again: its physical lines, joined while a
    bracket is open (string literals and comments are placeholders by now), so a declaration or definition whose
    statement, or whose right-hand side, spans lines is one: a = (\n1); P.<t> = PolynomialRing(\nQQ)."""
    out, at, depth = [], 0, 0
    for m in re.finditer(r"[(\[{]|[)\]}]|\n", code):
        c = m.group(0)
        if c == "\n":
            if depth == 0:
                out.append(code[at:m.start()])
                at = m.end()
        elif c in "([{":
            depth += 1
        else:
            depth = max(depth - 1, 0)
    out.append(code[at:])
    return out


def preparse(source):
    """Sage source to Python source (for `from sagebrush.sage import *`)."""
    code, lits = _strip(source)
    code = _expression(code)
    code = "\n".join(_calculus(_generators(line, lits), lits) for line in _logical_lines(code))

    def lit(m):
        prefix, k = m.group(1), int(m.group(2))
        s = lits[k]
        if re.search(r"[fF]", prefix):
            s = _fstring(s, raw=bool(re.search(r"[rR]", prefix)))
        return prefix + s

    return re.sub(r"([rRbBuUfF]*)\0(\d+)\0", lit, code)
