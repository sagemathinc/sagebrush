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

# (a whole word: the if of `0 if"a"else 1` is no prefix f)
_PREFIX = re.compile(r"(?<!\w)(?:[bft]?r|r?[bft]|u)\Z", re.I)
# In code: a run without strings, comments, brackets and what may end a field; in a string: a run of plain text, an
# escape (r"\"" has a quote in it, raw or not), and \N{EM DASH}, a character and not a field unless the string is raw
_RUN = re.compile(r"""[^#'"()\[\]{}:!]+""")
_COMMENT = re.compile(r"[^\r\n]*")
_TEXT = re.compile(r"""[^\\'"{}\r\n]+""")
_ESCAPE = re.compile(r"\\(?:\r\n|.)?", re.S)
_NAMED = re.compile(r"""\\N\{[^{}'"\\\r\n]*\}?""")

# The f-strings and fields open at once that are read: past 149 f-strings, each with a field and two more in its format
# specs, Python refuses the source ("too many nested f-strings or t-strings")
_MAX_OPEN = 1000


class _Code:
    """Code, the source itself or an f-string field's expression, with its strings and comments taken out: each is a
    placeholder \\0N\\0 in the text (a string's prefix stays before it).

    around: the f-string whose field it is (None: the source); end: what ends the field, one of ! : }; done: its
    Python, for a field with its {."""

    def __init__(self, around=None):
        self.text, self.lits, self.around, self.end, self.done = [], [], around, "", ""

    def literal(self, lit):
        self.text.append("\0%d\0" % len(self.lits))
        self.lits.append(lit)


class _String:
    """A string from its opening quote on, parts: its text as written and, if it has fields, their code.

    around: the f-string it is in a field of, or None; quotes: those of the one-quote f-strings around its fields' code,
    its own included."""

    def __init__(self, quote, prefix, around, parts):
        self.quote, self.around, self.parts = quote, around, parts
        self.raw, self.fields = "r" in prefix, "f" in prefix or "t" in prefix
        self.quotes = (around.quotes if around else "") + (quote if len(quote) == 1 else "")


def _read(source):
    """The source's code, and every field's in the order they open (so an inner one comes after those around it); None
    when f-strings are nested past Python's limit.

    One pass, with the open strings and fields on a stack, reading them as CPython 3.12 and later do (src/py-scan.ts
    is the same scanner): a field is code, with its own strings, comments, line breaks and f-strings, whatever quotes
    these use (PEP 701); {{ and }} are text, but in a format spec a { opens a field, up to the first field in it.  A
    string left open ends at its line's end, or the source's, and no text is lost."""
    root = _Code()
    codes = [root]
    # (the open strings and fields: [the _Code or _String, open brackets (in a spec: the fields it had), whether a
    #  field is past its ! or a string is in a format spec])
    stack = [[root, 0, False]]
    i, n = 0, len(source)
    while i < n:
        top = stack[-1]
        item, c = top[0], source[i]
        if isinstance(item, _Code):
            # (a conversion's text is the f-string's)
            put = item.around.parts.append if top[2] else item.text.append
            field = item.around is not None and not top[1]
            if c == "#":
                j = _COMMENT.match(source, i).end()
                if top[2]:
                    put(source[i:j])
                else:
                    item.literal(source[i:j])
            elif c in "'\"":
                q = c * 3 if source.startswith(c * 3, i) else c
                j = i + len(q)
                p = _PREFIX.search(source, max(0, i - 3), i)
                # (one in a conversion, x!"a", which Python refuses, is more of the text around it)
                f = _String(q, p.group().lower() if p else "", item.around, item.around.parts if top[2] else [])
                f.parts.append(q)
                if not top[2]:
                    item.literal(f)
                stack.append([f, 0, False])
            elif c == "}" and field:
                j = i + 1
                item.end = item.end or c
                item.around.parts.append(c)
                stack.pop()
                stack[-1][1] += 1
            elif c in _OPEN:
                j = i + 1
                top[1] += 1
                put(c)
            elif c in _CLOSE:
                j = i + 1
                top[1] = max(0, top[1] - 1)
                put(c)
            elif c == ":" and field:
                # (a : outside brackets always starts the spec, f'{x:=>8}': a walrus in a field is parenthesised)
                j = i + 1
                item.end = item.end or c
                item.around.parts.append(c)
                stack.append([item.around, 0, True])
            elif c == "!" and field and not top[2] and source[i + 1:i + 2] != "=":
                j = i + 1
                item.end, top[2] = c, True
                item.around.parts.append(c)
            else:
                m = _RUN.match(source, i)
                j = m.end() if m else i + 1
                put(source[i:j])
        else:
            # (the string's text, or a format spec's in it, then above the spec's field)
            spec, put = top[2], item.parts.append
            if c == "\\":
                if item.fields and source[i + 1:i + 2] in ("{", "}"):
                    j = i + 1
                else:
                    m = _NAMED.match(source, i) if item.fields and not item.raw else None
                    j = (m or _ESCAPE.match(source, i)).end()
                put(source[i:j])
            elif source.startswith(item.quote, i) or len(item.quote) == 1 and c in "\r\n":
                # (closed, or left open at its line's end, or in a spec, for Python to refuse)
                j = i if c in "\r\n" else i + len(item.quote)
                put(source[i:j])
                while stack[-1][0] is not item or stack[-1][2]:
                    stack.pop()
                stack.pop()
            elif item.fields and c == "{":
                if not (spec and not top[1]) and source[i + 1:i + 2] == "{":
                    j = i + 2
                    put("{{")
                else:
                    j = i + 1
                    code = _Code(item)
                    codes.append(code)
                    put(code)
                    stack.append([code, 0, False])
            elif item.fields and c == "}":
                j = i + 1
                if spec:
                    del stack[-2:]
                    stack[-1][1] += 1
                elif source[i + 1:i + 2] == "}":
                    j = i + 2
                put(source[i:j])
            else:
                m = _TEXT.match(source, i)
                j = m.end() if m else i + 1
                put(source[i:j])
        i = j
        if len(stack) > _MAX_OPEN:
            return None
    return codes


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
    # (the line without its comment, and the comment: a placeholder too, last on the line)
    c = re.search(r"\s*(\0(\d+)\0)\s*$", line)
    if c and lits and isinstance(lits[int(c.group(2))], str):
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


def _literals(text, code):
    """The \\0N\\0 placeholders in the text put back, the code of an f-string's fields done before."""
    def lit(m):
        s = code.lits[int(m.group(1))]
        return s if isinstance(s, str) else "".join([p if isinstance(p, str) else p.done for p in s.parts])

    return re.sub(r"\0(\d+)\0", lit, text)


def _requote(expr, quotes):
    """The strings the preparser added to a field, RealNumber('1.5'), in a quote none of the f-strings around it ends
    with, as Sage writes them: the other quote, or str().join(map(chr, [49, 46, 53])) when both are taken."""
    if "'" not in quotes:
        return expr
    if '"' not in quotes:
        return expr.replace("'", '"')
    return re.sub(r"'([^']*)'", lambda m: "str().join(map(chr, [%s]))" % ", ".join(str(ord(ch)) for ch in m.group(1)),
                  expr)


def _field(code):
    """An f-string's field from its { to the end of its expression, preparsed."""
    fstring, inner = code.around, "".join(code.text)
    expr = _expression(inner)
    if fstring.around is not None:
        # (an f-string in another's field: the strings the preparser adds take a quote that none of the f-strings
        # around them ends with, as Sage writes them, so the code is the same on every Python version)
        expr = _requote(expr, fstring.quotes)
    elif fstring.quote == "'" and sys.version_info < (3, 12):
        # (before Python 3.12 a field can't reuse its string's quote, though a '''-string's field can use ':
        # the quotes the preparser adds, ComplexNumber(0, '1'), are then the other kind; from 3.12 on they stay
        # as Sage writes them, so a debug field, f'{1j=}', shows Sage's text; the field's own strings are still
        # placeholders here)
        debug = re.fullmatch(r"(.*[^=!<>])(=\s*)", inner, re.S)
        text = _literals(_expression(debug.group(1)), code) + debug.group(2) if debug else ""
        if debug and "'" in text and not fstring.raw:
            # (a debug field whose text has the string's quote: written out as the literal text Python 3.12
            # would show, quote escaped, then the value, as = gives it: repr unless a conversion or a format
            # spec follows; so f'{1j=}' shows ComplexNumber(0, '1')= on 3.10 too.  Not in a raw string, where
            # \' keeps its backslash: there Sage's preparse() itself writes rf'{ComplexNumber(0, "1")=}')
            esc = text.replace("\\", "\\\\").replace("{", "{{").replace("}", "}}").replace("'", "\\'")
            return (esc + "{" + _literals(_expression(debug.group(1)).replace("'", '"'), code)
                    + ("!r" if code.end == "}" else ""))
        expr = expr.replace("'", '"')
    return "{" + _literals(expr, code)


def preparse(source):
    """Sage source to Python source (for `from sagebrush.sage import *`)."""
    # (a NUL, which Python refuses, is the placeholders')
    codes = None if "\0" in source else _read(source)
    if codes is None:
        return source
    # (inner fields first, so each one's text is made once from theirs, without recursion)
    for code in reversed(codes[1:]):
        code.done = _field(code)
    root = codes[0]
    text = _expression("".join(root.text))
    # (a line ends where Python's does, at a carriage return too; the ends are every second piece)
    lines = re.split(r"(\r\n|[\r\n])", text)
    lines[::2] = [_calculus(_generators(line, root.lits), root.lits) for line in lines[::2]]
    text = "".join(lines)
    return _literals(text, root)
