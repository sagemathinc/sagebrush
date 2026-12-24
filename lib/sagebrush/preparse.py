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


def _literal_end(code, i, field=False):
    """The end of the comment or string literal that starts at code[i] (a # or a quote).

    field: code[i] is in an f-string's replacement field, where a comment also ends at a bare carriage return, and an
    f-string's own fields are skipped whole, so a quote they reuse (PEP 701) does not end it: f"{ ":" }" in a field."""
    n = len(code)
    c = code[i]
    if c == "#":
        m = re.compile(r"[\r\n]" if field else r"\n").search(code, i)
        return n if m is None else m.start()
    triple = code.startswith(c * 3, i)
    q = c * 3 if triple else c
    k = i
    while k and code[k - 1].isalpha():
        k -= 1
    fstr = field and code[k:i].lower() in ("f", "rf", "fr")
    j = i + len(q)
    while j < n:
        if code[j] == "\\":
            j += 2
            continue
        if code.startswith(q, j):
            return j + len(q)
        if not triple and code[j] == "\n":
            break
        if fstr and code[j] == "{":
            if code[j + 1:j + 2] == "{":
                j += 2
                continue
            j = _field_end(code, j)
            continue
        j += 1
    return j


def _field_end(code, j):
    """The end of the f-string replacement field that starts at code[j] (a {), with the fields nested in its spec."""
    n, depth, j = len(code), 0, j + 1
    while j < n:
        d = code[j]
        if d in "#'\"":
            j = _literal_end(code, j, True)
            continue
        if d in "([{":
            depth += 1
        elif d in ")]}":
            if not depth:
                break
            depth -= 1
        elif not depth and (d == ":" or d == "!" and code[j + 1:j + 2] != "="):
            break
        j += 1
    # (its conversion and format spec: a { starts a nested field, a } ends this one)
    while j < n:
        if code[j] == "{":
            j = _field_end(code, j)
            continue
        if code[j] == "}":
            return j + 1
        j += 1
    return n


def _strip(code):
    """String literals and comments replaced by \\0N\\0 placeholders."""
    lits = []
    out = []
    i, n = 0, len(code)
    while i < n:
        c = code[i]
        if c in "#'\"":
            # (a string prefix, r, b, f, ..., stays in the code)
            j = _literal_end(code, i)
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
    """[a..b] -> (ellipsis_range(a,Ellipsis,b)), (a..b) -> (ellipsis_iter(...)),
    each `..` in the innermost ( or [ around it; a range inside another one
    is rewritten first, on its own."""
    ix, starts = code.find(".."), set()
    while ix != -1:
        if code[ix + 2:ix + 3] == "." or (ix > 0 and code[ix - 1] == "."):
            ix = code.find("..", ix + 3)
            continue
        b = _containing_block(code, ix)
        if b:
            starts.add(b[0])
        ix = code.find("..", ix + 2)
    # (the rightmost first: it holds no other one; its text, once made, is a
    # placeholder in the ones around it, which change only their own text)
    made = []
    for s in sorted(starts, reverse=True):
        e, depth = s + 1, 0
        while depth or code[e] not in ")]}":
            depth += (code[e] in "([{") - (code[e] in ")]}")
            e += 1
        e += 1
        args = re.sub(r"(?<!\.)\.\.(?!\.)", ",Ellipsis,", code[s + 1:e - 1])
        args = re.sub(r",\s*,", ",", args)
        args = re.sub(r",\s*$", "", args)
        args = re.sub(r";\s*", ", step=", args, count=1)
        made.append("(ellipsis_%s(%s))" % ("range" if code[s] == "[" else "iter", args))
        code = "%s\1%d\1%s" % (code[:s], len(made) - 1, code[e:])
    for k in range(len(made) - 1, -1, -1):
        code = code.replace("\1%d\1" % k, made[k], 1)
    return code


# a number not preceded by an identifier character, a dot or a placeholder
_NUM = re.compile(r"(?<![\w.\0])((?:0[xXoObB][0-9a-fA-F_]+)|(?:\d[\d_]*\.(?:\d[\d_]*)?|\.\d[\d_]*|\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?)([jJ][rR]|[rR][jJ]|[rRjJ]|)(?!\w)")


def _underscores_ok(lit):
    """Whether a decimal literal's underscores are where Python allows them: each between two digits."""
    return not re.search(r"__|^_|_$|_(?!\d)|(?<!\d)_", lit)


def _numbers(code):
    # 12.factor() -> (12).factor(), but not 1.e5, 1.5 or 3.j
    code = re.sub(r"(?<![\w.\0])(\d[\d_]*)\.(?=[A-Za-z_])(?![eE][+-]?\d)(?![jJ][rR]?(?!\w))", r"(\1).", code)

    def num(m):
        lit, suffix = m.group(1), m.group(2)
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
            # (a real keeps its underscores, as Sage writes it: f"{1_000.5=}" shows RealNumber('1_000.5'); one whose
            # underscores Python refuses, 1__0.5, stays, for its SyntaxError)
            return "RealNumber('%s')" % lit if _underscores_ok(lit) else m.group(0)
        return "Integer(%s)" % lit

    return _NUM.sub(num, code)


def _powers(code):
    return code.replace("^^", "\1").replace("^", "**").replace("\1", "^")


# (names as Python allows them: letters of any script, P.<α> = QQ[])
_GENS = re.compile(r"^(\s*)([^\W\d]\w*)\.<\s*([^\W\d][\w\s,]*)>\s*=\s*(.+?)\s*$")


def _statements(s):
    """A line's statements: split at each ';' outside brackets (string literals are placeholders by now), in one
    pass; joined with ';' they are the line again."""
    out, depth, at = [], 0, 0
    for i, c in enumerate(s):
        if c in "([{":
            depth += 1
        elif c in ")]}":
            depth -= 1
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


_CALC = re.compile(r"^(\s*)([^\W\d]\w*)\s*\(([^()=]+)\)\s*=(?!=)\s*(.+)$")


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
    if not all(re.match(r"^[^\W\d]\w*$", v) for v in vs):
        return stmt
    return '%s__tmp__=var("%s"); %s = symbolic_expression(%s).function(%s)' % (indent, ",".join(vs), f, expr.strip(), ",".join(vs))


# .0 (or .0r, .0L and .0l, as Sage), a generator's index after a name or a closing bracket
_DOT_NUM = re.compile(r"\.([0-9]+)(?:[rRlL](?!\w))?")
# A keyword is no name: return.5 and x if y else.5 have the number .5, as in Python (Sage 10.10 writes return.gen(5), a
# SyntaxError)
_NO_NAME = frozenset("and as assert await del elif else for from if import in is lambda not or raise return while with yield".split())


def _gen_index(code):
    """R.0 -> R.gen(0r), whatever follows: M.0 in M, M.0in M, R.0(3).  The
    number is a raw one, as Sage's: f'{M.0=}' shows M.gen(0)."""
    def gen(m):
        i = j = m.start()
        if i and code[i - 1] in ")]":
            return ".gen(%sr)" % m[1]
        # (the whole identifier: a\u00b7in and one with a combining mark are names, though \w has neither character)
        while i and ("a" + code[i - 1]).isidentifier():
            i -= 1
        name = code[i:j]
        if not name.isidentifier():
            return m[0]
        return " " + m[0] if name in _NO_NAME else ".gen(%sr)" % m[1]
    return _DOT_NUM.sub(gen, code)


def _expression(code):
    code = _ellipsis(code)
    # R.0 -> R.gen(0), QQ['x'].0, C.0.ideal(); before the numbers, which would read .0 as a float
    code = _gen_index(code)
    code = _numbers(code)
    code = _powers(code)
    return code


def _literals(code, lits, quotes=None):
    """The \\0N\\0 placeholders put back, each f-string's fields preparsed (and those of an f-string in a field).

    quotes: in a field, the quotes of the f-strings around it that end with one character (None: not in a field)."""
    def lit(m):
        prefix, s = m.group(1), lits[int(m.group(2))]
        if re.search(r"[fF]", prefix):
            s = _fstring(s, raw=bool(re.search(r"[rR]", prefix)), quotes=quotes)
        return prefix + s

    return re.sub(r"([rRbBuUfF]*)\0(\d+)\0", lit, code)


def _requote(expr, quotes):
    """The strings the preparser added to a field, RealNumber('1.5'), in a quote none of the f-strings around it ends
    with, as Sage writes them: the other quote, or str().join(map(chr, [49, 46, 53])) when both are taken."""
    if "'" not in quotes:
        return expr
    if '"' not in quotes:
        return expr.replace("'", '"')
    return re.sub(r"'([^']*)'", lambda m: "str().join(map(chr, [%s]))" % ", ".join(str(ord(ch)) for ch in m.group(1)),
                  expr)


# (a backslash and the \\ or \N{...} name after it, in an f-string that isn't raw: \N{EM DASH} is text, not a field)
_ESCAPE = re.compile(r"\\(?:\\|N\{[^{}]*\})")


def _fstring(lit, raw=False, quotes=None):
    # (the quotes its fields' strings can't use when it is in a field: its own, if one character, and those around it)
    inside = (quotes or "") + ("" if lit[:3] in ("'''", '"""') else lit[:1])
    # (fields: how many replacement fields are open past their expression, in a conversion or format spec, where a {
    # always starts a nested field and a } ends the field: {{ and }} are escapes only in the literal text, so
    # f'{x:{{8}.pop()}}' has the nested field {{8}.pop()})
    out, i, fields = [], 0, 0
    while i < len(lit):
        c = lit[i]
        esc = None if raw or c != "\\" else _ESCAPE.match(lit, i)
        if esc:
            out.append(esc.group())
            i = esc.end()
            continue
        if c in "{}" and lit[i + 1:i + 2] == c and not fields:
            out.append(c + c)
            i += 2
            continue
        if c == "}" and fields:
            fields -= 1
        if c != "{":
            out.append(c)
            i += 1
            continue
        fields += 1
        depth, j = 0, i + 1
        while j < len(lit):
            d = lit[j]
            if d in "#'\"":
                # (a string or comment in the field is skipped whole: its :, ! or brackets are not the field's)
                j = _literal_end(lit, j, True)
                continue
            if d in "([{":
                depth += 1
            elif d in ")]":
                depth -= 1
            elif d == "}" and depth == 0:
                break
            elif d == "}":
                depth -= 1
            elif d == ":" and depth == 0:
                # (a top-level : always starts the format spec, f'{x:=>8}': a walrus in a field is parenthesised)
                break
            elif d == "!" and depth == 0 and lit[j + 1:j + 2] != "=":
                break
            j += 1
        inner, ls = _strip(lit[i + 1:j])
        expr = _expression(inner)
        if quotes is not None:
            # (an f-string in another's field: the strings the preparser adds take a quote that none of the f-strings
            # around them ends with, as Sage writes them, so the code is the same on every Python version)
            expr = _requote(expr, inside)
        elif lit[:1] == "'" and lit[:3] != "'''" and sys.version_info < (3, 12):
            # (before Python 3.12 a field can't reuse its string's quote, though a '''-string's field can use ':
            # the quotes the preparser adds, ComplexNumber(0, '1'), are then the other kind; from 3.12 on they stay
            # as Sage writes them, so a debug field, f'{1j=}', shows Sage's text; the field's own strings are still
            # placeholders here)
            debug = re.fullmatch(r"(.*[^=!<>])(=\s*)", inner, re.S)
            text = _literals(_expression(debug.group(1)), ls, inside) + debug.group(2) if debug else ""
            if debug and "'" in text and not raw:
                # (a debug field whose text has the string's quote: written out as the literal text Python 3.12
                # would show, quote escaped, then the value, as = gives it: repr unless a conversion or a format
                # spec follows; so f'{1j=}' shows ComplexNumber(0, '1')= on 3.10 too.  Not in a raw string, where
                # \' keeps its backslash: there Sage's preparse() itself writes rf'{ComplexNumber(0, "1")=}')
                esc = text.replace("\\", "\\\\").replace("{", "{{").replace("}", "}}").replace("'", "\\'")
                out.append(esc + "{" + _literals(_expression(debug.group(1)).replace("'", '"'), ls, inside)
                           + ("!r" if lit[j:j + 1] == "}" else ""))
                i = j
                continue
            expr = expr.replace("'", '"')
        out.append("{" + _literals(expr, ls, inside))
        i = j
    return "".join(out)


def preparse(source):
    """Sage source to Python source (for `from sagebrush.sage import *`)."""
    code, lits = _strip(source)
    code = _expression(code)
    code = "\n".join(_calculus(_generators(line, lits), lits) for line in code.split("\n"))
    return _literals(code, lits)
