"""Options of MATLAB's text functions that few programs use, imported by lib/_matlab.py at their first use: flags inside
a regular expression that end or start in the middle of it, strsplit's 'RegularExpression', regexprep's 'preservecase'
and ${...}, str2func of an anonymous function's text, and fopen's encodings other than UTF-8, US-ASCII and ISO-8859-1.

The rules are those of MathWorks' reference pages of these functions; where a page leaves a result open, the function
refuses."""

import re as _re
import sys as _sys

import _matlab as _m
from _matlab import Anon, Cell, Char, Function, Str, StrArr, _err, _text

_FLAG = {"i": _re.IGNORECASE, "s": _re.DOTALL, "m": _re.MULTILINE, "x": _re.VERBOSE}
_FLAG_GROUP = _re.compile(r"\(\?([a-zA-Z]*)(?:-([a-zA-Z]*))?([):])")


# ------------------------------------------------------------------ search flags


def flag_groups(p, flags):
    """(the expression, the flags) with its search flags as Python's re takes them: (?i), (?-i) and the others at the
    start become the flags; one further on holds for the rest of the group it is in, (?i:...)"""
    while True:
        g = _FLAG_GROUP.match(p)
        if g is None or g.group(3) != ")":
            break
        on, off = _flag_letters(g)
        for c in on:
            flags |= _FLAG[c]
        for c in off:
            flags &= ~_FLAG[c]
        p = p[g.end():]
    free = bool(flags & _re.VERBOSE)
    out, i, n = [], 0, len(p)
    opened = [0]  # (for each open group, how many flag groups were opened in it)
    while i < n:
        c = p[i]
        j = i + 1
        if c == "\\":
            j = i + 2
        elif p.startswith("(?#", i):
            e = p.find(")", i)
            j = n if e < 0 else e + 1
        elif free and c == "#":
            e = p.find("\n", i)
            j = n if e < 0 else e + 1
        elif c == "[":
            j += p.startswith("^", j)
            j += p.startswith("]", j)
            while j < n and p[j] != "]":
                j += 2 if p[j] == "\\" else 1
            j += 1
        elif c == "(":
            g = _FLAG_GROUP.match(p, i)
            if g is not None and (g.group(1) or g.group(2)):
                on, off = _flag_letters(g)
                if "x" in off and free or "x" in on and g.group(3) == ")":
                    raise _err("Regular expressions: the search flags (?x) and (?-x) are supported only at the start of the expression in Sagebrush.")
                if g.group(3) == ")":
                    out.append(g.group(0)[:-1] + ":")
                    opened[-1] += 1
                    i = g.end()
                    continue
            opened.append(0)
        elif c == ")" and len(opened) > 1:
            out.append(")" * opened.pop())
        elif c == "|" and opened[-1]:
            raise _err("Regular expressions: a search flag before a | of the same group is supported only at the start of the "
                       "expression in Sagebrush; write (?i:...) around what it is for.")
        out.append(p[i:j])
        i = j
    out.append(")" * opened[0])
    return "".join(out), flags


def _flag_letters(g):
    on, off = g.group(1), g.group(2) or ""
    if any(c not in _FLAG for c in on + off):
        raise _err("Regular expressions: %s is no search flag; they are i, s, m and x." % g.group(0))
    return on, off


# ------------------------------------------------------------------ strsplit


def strsplit_regex(nargout, s, t, delims, collapse):
    """strsplit's 'DelimiterType', 'RegularExpression': t split at the matches of the expressions, at one place the
    first listed; with collapse, matches next to each other are one"""
    if len(delims) > 1 and any(_re.search(r"\\[1-9]|\\k<|\(\?\(|\(\?<\w", d) for d in delims):
        raise _err("strsplit: named tokens and references to tokens are supported only in a single regular expression in Sagebrush.")
    parts = []
    for d in delims:
        p, flags = flag_groups(d, _re.DOTALL)
        if flags & _re.VERBOSE:
            raise _err("strsplit: the search flag (?x) is not supported in Sagebrush.")
        on = ("i" if flags & _re.IGNORECASE else "") + ("m" if flags & _re.MULTILINE else "")
        off = "" if flags & _re.DOTALL else "-s"
        parts.append("(?%s:%s)" % (on + off, _m._regex(_m._outer_tokens(p))))
    rx = _re.compile("(?:%s)%s" % ("|".join(parts), "+" if collapse else ""), _re.DOTALL)
    # (a match of no characters splits nothing, as regexp's 'split' without 'emptymatch')
    pieces, found, at = [], [], 0
    for m in rx.finditer(t):
        if m.end() > m.start():
            pieces.append(t[at:m.start()])
            found.append(m.group(0))
            at = m.end()
    pieces.append(t[at:])

    def row(v):
        if type(s) is Str:
            return _m._strarr(v, (1, len(v))) if v else StrArr([], (1, 0))
        return Cell([Char(e) for e in v], (1, len(v)))
    return row(pieces) if nargout < 2 else [row(pieces), row(found)]


# ------------------------------------------------------------------ regexprep


def _case(t, how):
    """t with each character's case changed (one that would become several stays)"""
    return "".join(d if len(d) == 1 else c for c, d in ((c, getattr(c, how)()) for c in t))


# (what a word is: the page doesn't say; a result that depends on it is refused)
_WORDS = (r"\S+", r"\w+", r"[^\W\d_]+")


def _letters(w):
    return [c for c in w if c.lower() != c.upper()]


def _format(t, words):
    """the case format of t by the page's list: 'lower', 'upper', 'each' (the first letter of each word is a capital),
    'first' (of the first word alone); any other text gives lowercase"""
    letters = _letters(t)
    if all(c == c.lower() for c in letters):
        return "lower"
    if all(c == c.upper() for c in letters):
        return "upper"
    ws = [w for w in map(_letters, _re.findall(words, t)) if w]
    if any(c != c.lower() for w in ws for c in w[1:]) or ws[0][0] != ws[0][0].upper():
        return "lower"
    if len(ws) == 1:
        return "one"
    if all(w[0] == w[0].upper() for w in ws):
        return "each"
    return "first" if all(w[0] == w[0].lower() for w in ws[1:]) else "lower"


def _formatted(r, how, words):
    if how in ("lower", "upper"):
        return _case(r, how)
    r = _case(r, "lower")
    out, at, first = [], 0, True
    for w in _re.finditer(words, r):
        k = next((k for k in range(w.start(), w.end()) if r[k].lower() != r[k].upper()), None)
        if k is not None and (first or how == "each"):
            out += [r[at:k], _case(r[k], "upper")]
            at = k + 1
            first = False
    return "".join(out) + r[at:]


def keep_case(t, r):
    """'preservecase': the replacement r in the case format of the text t it replaces"""
    made = set()
    for words in _WORDS:
        how = _format(t, words)
        # (one word with a capital: the format of either of the page's rules for several)
        made.update(_formatted(r, h, words) for h in (("each", "first") if how == "one" else (how,)))
    if len(made) > 1:
        raise _err("regexprep: with 'preservecase', the documentation does not say what case '%s' gets where it replaces '%s'; "
                   "not supported in Sagebrush." % (r[:40], t[:40]))
    return made.pop()


def _command_end(r, i):
    """(the command as pieces, the index after its }) for the ${ whose command starts at r[i]: text (str), or an operator
    ('$', what it names)"""
    out, depth, start, n = [], 0, i, len(r)
    prev = ""
    while i < n:
        c = r[i]
        if c == "$":
            g = _re.compile(r"\$(?:([0-9&`'])|<(\w+)>)").match(r, i)
            if g is None or r[g.end():g.end() + 1].isdigit() and g.group(1) is not None:
                raise _err("regexprep: in ${...}, a $ is followed by one digit, &, `, ' or <name> in Sagebrush.")
            out += [r[start:i], ("$", g.group(1) or (g.group(2),))]
            i = start = g.end()
            prev = ")"
            continue
        if c == '"' or c == "'" and not (prev.isalnum() or prev in ("_", ")", "]", "}", ".", "'")):
            j = i + 1
            while j < n and (r[j] != c or r[j + 1:j + 2] == c):
                j += 2 if r[j] == c else 1
            if j >= n:
                break
            if "$" in r[i:j]:
                raise _err("regexprep: a $ inside a text of a ${...} command is not supported in Sagebrush.")
            i = j + 1
            prev = ")"
            continue
        if c == "}" and depth == 0:
            out.append(r[start:i])
            return out, i + 1
        depth += (c == "{") - (c == "}")
        prev = c
        i += 1
    raise _err("regexprep: a ${ of the replacement has no closing brace.")


def _caller():
    """(the namespace of the MATLAB code that called the built-in, whether that code is the workspace's own)"""
    f = _sys._getframe(1)
    while f is not None and f.f_code.co_filename.endswith(".py"):
        f = f.f_back
    if f is None:
        return {}, False
    return f.f_globals, f.f_code.co_name == "<module>" and f.f_globals is _m._workspace()


# (names without parentheses that are functions in a command of a function's code: any other could be a variable of it)
_CONSTANTS = ("true", "false", "pi", "Inf", "NaN", "newline", "end")


def _names(text):
    """[(name, whether a ( follows)] of the identifiers of MATLAB code, its texts and the fields after dots left out"""
    text = _re.sub(r'"(?:[^"]|"")*"', '""', text)
    text = _re.sub(r"(?<![\w)\]}.'])'(?:[^']|'')*'", "''", text)
    return [(g.group(1), text.startswith("(", g.end()))
            for g in _re.finditer(r"(?<![\w.])([A-Za-z]\w*)", text)]


def _translated(source, name, what):
    """the function `name` that MATLAB source, a function of one statement, defines, in a namespace of its own"""
    import builtins
    host = getattr(builtins, "__pyjs_host__", None)
    py = host("matlab_path_file", source, "<%s>" % name) if host is not None else None
    if py is None:
        raise _err("%s is not supported in Sagebrush here: its text needs the MATLAB translator." % what)
    py = py.partition("\n")[2]
    if "\ndef %s(" % name not in py:
        raise _err("%s: the text is not a valid MATLAB expression." % what, "MATLAB:syntax")
    if len([ln for ln in py.splitlines() if ln.startswith("        _L = ")]) != 1 or py.count("\ndef ") != 1:
        raise _err("%s is not supported in Sagebrush: only one expression is evaluated." % what)
    ns = {"__name__": "_matlab_textopts"}
    exec(py, ns)
    return ns[name]


def _command(pieces, ngroups, names):
    """a function of a match: the text the command of a ${...} gives for it"""
    text, ops = [], []
    for g in pieces:
        if type(g) is str:
            text.append(g)
            continue
        op = g[1]
        if type(op) is tuple and op[0] not in names or type(op) is str and op.isdigit() and int(op) > ngroups:
            raise _err("regexprep: the replacement refers to the token $%s, which the expression does not have." % (op if type(op) is str else "<%s>" % op[0]))
        if op not in ops:
            ops.append(op)
        text.append("sbq__t%d" % ops.index(op))
    code = "".join(text)
    if not code.strip():
        raise _err("regexprep: an empty command, ${}, is not supported in Sagebrush.")
    ws, top = _caller()
    params, values = ["sbq__t%d" % k for k in range(len(ops))], []
    for nm, called in _names(code):
        if nm.startswith("sbq__") or nm in params:
            continue
        v = ws.get(nm, ws.get("_k_" + nm))
        if type(v) is Function:
            # (the page speaks of functions in files; whether a command sees a local one, it doesn't say)
            raise _err("regexprep: the command ${%s} calls %s, a function defined in the program itself: not supported in Sagebrush; "
                       "put it in a file %s.m." % (code_shown(pieces), nm, nm))
        if top and v is not None and _m.wsvar(v) and not nm.startswith("_"):
            params.append(nm)
            values.append(v)
        elif not top and not called and nm not in _CONSTANTS:
            raise _err("regexprep: the command ${%s} uses the name %s in a function, where Sagebrush doesn't see the function's "
                       "variables; pass it in the replacement with sprintf." % (code_shown(pieces), nm))
    f = _translated("function sbq__ = sbq__cmd(%s)\nsbq__ = %s;\nend\n" % (", ".join(params), code), "sbq__cmd",
                    "regexprep: the command ${%s}" % code_shown(pieces))

    def value(m, op):
        if type(op) is tuple:
            return next((m.group(k) for k in names[op[0]] if m.group(k) is not None), "")
        if op == "`":
            return m.string[:m.start()]
        if op == "'":
            return m.string[m.end():]
        return m.group(0 if op == "&" else int(op)) or ""

    def run(m):
        v = _m.paren(f, [Char(value(m, op)) for op in ops] + [_m.cp(x) for x in values], 1)
        if type(v) is Str and v.s is not None or type(v) is Char and len(_m._dims(v)) == 2 and _m._dims(v)[0] <= 1:
            return _text(v)
        raise _err("regexprep: the command ${%s} gives a %s; only a row of characters is supported in Sagebrush (num2str makes one of "
                   "a number)." % (code_shown(pieces), _m.class_(v)))
    return run


def code_shown(pieces):
    return "".join(g if type(g) is str else "$" + (g[1] if type(g[1]) is str else "<%s>" % g[1][0]) for g in pieces)


def rep_segments(s, p, r, ngroups, freespacing):
    """_regex_rep's list for a replacement with commands, ${...}, each a function of the match"""
    if type(s) in (Str, StrArr):
        raise _err("regexprep: the documentation does not say whether a ${...} command gets strings or character vectors from a "
                   "string; not supported in Sagebrush: use char(str).")
    names = {}
    for k, nm in _m._group_names(p, freespacing):
        names.setdefault(nm, []).append(k)
    out, i, start = [], 0, 0
    while i < len(r):
        if r[i] == "\\":
            i += 2
        elif r.startswith("${", i):
            pieces, j = _command_end(r, i + 2)
            out += _m._regex_rep(r[start:i]) + [_command(pieces, ngroups, names)]
            i = start = j
        else:
            i += 1
    return out + _m._regex_rep(r[start:])


# ------------------------------------------------------------------ str2func


def anonymous(t):
    """str2func of an anonymous function's text: a handle that sees no variables, local or private functions"""
    f = _translated("function sbq__ = sbq__str2func()\nsbq__ = %s;\nend\n" % t, "sbq__str2func", "str2func of '%s'" % t[:60])
    h = _m.paren(f, [], 1)
    if type(h) is not Anon:
        raise _err("str2func of '%s': the text is not one anonymous function." % t[:60])
    return h


# ------------------------------------------------------------------ fopen's encodings

# (the name on fopen's page: the label the host's decoder has it under, and the kind.  The host's tables are the WHATWG
# Encoding Standard's, whose "iso-8859-9" and "iso-8859-11" are windows-1254 and windows-874: the same from A0 on, where
# the ISO sets have the control characters before it; "ko": KS X 1001's part of windows-949, "jis" and "euc": JIS X 0208)
_CHARSETS = {"koi8-r": ("KOI8-R", "koi8-r", ""), "koi8-u": ("KOI8-U", "koi8-u", "koi"), "ibm866": ("IBM866", "ibm866", ""),
             "macintosh": ("Macintosh", "macintosh", ""), "iso-8859-9": ("ISO-8859-9", "windows-1254", "iso"),
             "iso-8859-11": ("ISO-8859-11", "windows-874", "iso"), "shift_jis": ("Shift_JIS", "shift_jis", "jis"),
             "euc-jp": ("EUC-JP", "euc-jp", "euc"), "euc-kr": ("EUC-KR", "euc-kr", "ko"),
             "windows-949": ("windows-949", "euc-kr", "uhc"), "cp949": ("CP949", "euc-kr", "uhc")}
for _k in (2, 3, 4, 5, 6, 7, 8, 13, 15):
    _CHARSETS["iso-8859-%d" % _k] = ("ISO-8859-%d" % _k, "iso-8859-%d" % _k, "iso")
for _k in (874, 1250, 1251, 1252, 1253, 1254, 1255, 1256, 1257, 1258):
    _CHARSETS["windows-%d" % _k] = ("windows-%d" % _k, "windows-%d" % _k, "win")

# (characters that systems convert differently in these double-byte sets, the wave dash and its like, and those added to
# the sets later: refused, both ways)
_DIVERGENT = {"jis": "\u2014\u2015\u301c\uff5e\u2016\u2225\u2212\uff0d\u00a2\uffe0\u00a3\uffe1\u00ac\uffe2\\\uff3c~\uffe3\u00a5\u203e",
              "ko": "\u2014\u2015\u301c\uff5e\u223c\u2016\u2225\u00b7\u30fb\u00ad\u20a9\uffe6\u20ac\u00ae\u327e\u3164"}
_DIVERGENT["euc"], _DIVERGENT["uhc"] = _DIVERGENT["jis"], _DIVERGENT["ko"]


def _in_set(kind, a, b):
    """whether the pair of bytes a, b is in the part of the set that is supported"""
    if kind == "jis":
        # (JIS X 0208: rows 1 to 8 and 16 to 84)
        return 0x81 <= a <= 0x84 or 0x88 <= a <= 0x9f and (a > 0x88 or b >= 0x9f) or 0xe0 <= a <= 0xea
    if kind == "euc":
        return b >= 0xa1 and (0xa1 <= a <= 0xa8 or 0xb0 <= a <= 0xf4) or a == 0x8e and 0xa1 <= b <= 0xdf
    if kind == "ko":
        return a >= 0xa1 and b >= 0xa1
    return True


class Charset:
    """a character set's two tables: byte or pair of bytes to character, and back"""

    def __init__(self, name, label, kind):
        import builtins
        host = getattr(builtins, "__pyjs_host__", None)
        table = host("matlab_charset", label) if host is not None else ""
        if not table:
            raise _err("fopen: the encoding '%s' is not supported in Sagebrush here." % name)
        self.name = name
        self.wide = kind in _DIVERGENT
        one = {}
        for b in range(256):
            c = table[b]
            if b < 128:
                c = chr(b)
            elif kind == "iso" and b < 0xa0:
                c = chr(b)
            elif kind == "koi" and b in (0xae, 0xbe):
                # (box drawing characters, RFC 2319, where the standard's table has two Belarusian letters)
                c = "\u255d" if b == 0xae else "\u256c"
            elif c == "\ufffd" or kind == "win" and (ord(c) == b < 0xa0 or c == "\u05ba"):
                # (a byte the set leaves unassigned; U+05BA, windows-1255's CA, only some tables have)
                continue
            elif self.wide and (kind != "jis" or not 0xa1 <= b <= 0xdf):
                continue
            one[b] = c
        self.leads = set()
        self.two = {}
        if self.wide:
            k = 256
            for a in range(0x81, 0xff):
                for b in range(0x40, 0xff):
                    c = table[k]
                    k += 1
                    if c != "\ufffd" and _in_set(kind, a, b) and c not in _DIVERGENT[kind] and not "\ue000" <= c <= "\uf8ff":
                        self.two[a << 8 | b] = c
                self.leads.add(a)
            if kind == "jis":
                self.leads -= set(range(0xa1, 0xe0))
        self.one = one
        self.back = {c: bytes([b]) for b, c in one.items()}
        for ab, c in self.two.items():
            self.back.setdefault(c, bytes([ab >> 8, ab & 255]))

    def encode(self, s):
        out = []
        for c in s:
            b = self.back.get(c)
            if b is None:
                raise _err("Writing the character U+%04X in the encoding %s is not supported in Sagebrush." % (ord(c), self.name))
            out.append(b)
        return b"".join(out)

    def decode(self, raw):
        out, i, n = [], 0, len(raw)
        while i < n:
            b = raw[i]
            c = self.one.get(b)
            i += 1
            if c is None:
                if b in self.leads and i < n:
                    c = self.two.get(b << 8 | raw[i])
                    i += 1
                if c is None:
                    raise _err("Reading the byte %02X as %s is not supported in Sagebrush: it is outside the characters it knows of that "
                               "encoding." % (b, self.name))
            out.append(c)
        return "".join(out)


class CharsetFile(_m._ByteFile):
    """an open file whose text is in a Charset"""
    __slots__ = ()

    def write(self, s):
        return self.raw.write(self.enc.encode(s))

    def readchar(self):
        b = self.raw.read(1)
        if not b:
            self.eof = True
            return ""
        if b[0] in self.enc.leads:
            b += self.raw.read(1)
        return self.enc.decode(b)

    def readline(self, n=None):
        if n is not None:
            return _m._ByteFile.readline(self, n)
        # (no second byte of a pair is a newline)
        line = self.raw.readline()
        if not line.endswith(b"\n") or not self._more():
            self.eof = True
        return self.enc.decode(line)

    def text(self, raw, name):
        """what fscanf and textscan read: they count a character as a byte"""
        if self.enc.wide:
            raise _err("%s: a file in the encoding %s is not supported in Sagebrush yet; read it with fgetl, fgets or fread." % (name, self.enc.name))
        return self.enc.decode(raw)


_made = {}


def charset(name):
    """the Charset of an encoding named on fopen's page"""
    k = name.lower()
    if k not in _CHARSETS:
        raise _err("fopen: the encoding '%s' is not supported in Sagebrush yet." % name)
    if k not in _made:
        _made[k] = Charset(*_CHARSETS[k])
    return _made[k]
