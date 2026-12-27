"""readtable, readcell, importdata, detectImportOptions and the import options objects, for text files
(lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

Rules: MathWorks' pages of these functions, of delimitedTextImportOptions and fixedWidthImportOptions, and of setvaropts,
setvartype, getvaropts and preview.  The pages say that a file's delimiter, header, names and types are detected, but not
how.  Here a detection is made only where the whole file agrees with one reading (derived here: `detect`, `delimiter_of`);
where two readings are possible, the call is refused with the argument that decides it."""

import re

import numpy as np

import _matlab as _m
import _matlab_datetime as _dt
from _matlab import Cell, Char, Str, StrArr, Struct, ValueObj, _err
from _matlab_fn import bi, bs

# (tables_table is imported where a table is made: importing it registers the functions of tables)


def cellstr(s, shape=None):
    return Cell([Char(x) for x in s], shape or (1, len(s)))

# ------------------------------------------------------------------ arguments


def text_of(v, what):
    if not _m._istext(v) or _m._text(v) is None:
        raise _err("%s must be a character vector or a string." % what)
    return _m._text(v)


def list_of(v, what):
    """one text, a string array or a cell array of character vectors, as Python strings"""
    if _m._istext(v):
        return [text_of(v, what)]
    if type(v) is StrArr and None not in v.a:
        return list(v.a)
    if type(v) is Cell and all(_m._istext(x) and _m._text(x) is not None for x in v.a):
        return [_m._text(x) for x in v.a]
    if _m._isnumlike(v) and _m._numel(v) == 0:
        return []
    raise _err("%s must be text, a string array or a cell array of character vectors." % what)


def truth(v, what):
    if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1 and float(_m._farr(v).reshape(-1)[0]) in (0.0, 1.0):
        return bool(_m._farr(v).reshape(-1)[0])
    raise _err("%s must be true or false." % what)


def whole(v, what, least=0):
    if _m._isnumlike(v) and not _m._istext(v) and _m._numel(v) == 1:
        x = float(_m._farr(v).reshape(-1)[0])
        if x >= least and x == np.floor(x) and x != np.inf:
            return int(x)
    raise _err("%s must be %s integer." % (what, "a positive" if least else "a nonnegative"))


def pairs(name, args, known):
    """name-value arguments as {known name: value}, the names in any case"""
    if len(args) % 2:
        raise _err("%s: name-value arguments come in pairs." % name)
    low = {k.lower(): k for k in known}
    out = {}
    for i in range(0, len(args), 2):
        k = text_of(args[i], "%s: an argument's name" % name)
        if k.lower() not in low:
            raise _err(("%s: the argument '%s' " % (name, k)) + "is not supported in Sagebrush for text files.")
        out[low[k.lower()]] = args[i + 1]
    return out


def choice(v, what, known):
    s = text_of(v, what).lower()
    if s not in known:
        raise _err("%s must be %s." % (what, " or ".join("'%s'" % k for k in known)))
    return s

# ------------------------------------------------------------------ the file


_OTHER = {".xls": "spreadsheet", ".xlsx": "spreadsheet", ".xlsm": "spreadsheet", ".xlsb": "spreadsheet", ".xltx": "spreadsheet",
          ".xltm": "spreadsheet", ".ods": "spreadsheet", ".json": "JSON", ".xml": "XML", ".docx": "Microsoft Word", ".html": "HTML",
          ".htm": "HTML", ".xhtml": "HTML", ".gz": "compressed", ".zip": "compressed", ".tar": "compressed"}


def local_file(name, v, filetype=None, any_text=False):
    """the path of the text file a reading function names"""
    import os
    f = text_of(v, "%s: the file name" % name)
    if re.match(r"[A-Za-z][A-Za-z0-9+.-]+://", f):
        raise _err("%s: reading from an internet address is not supported in Sagebrush: download the file first." % name)
    ext = os.path.splitext(f)[1].lower()
    if filetype is not None:
        t = text_of(filetype, "%s: FileType" % name).lower()
        if t == "fixedwidth":
            raise _err("%s: finding the columns of a fixed-width file is not supported in Sagebrush: give them with fixedWidthImportOptions." % name)
        if t not in ("text", "delimitedtext"):
            raise _err("%s: the file type '%s' is not supported in Sagebrush: only text files are." % (name, t))
    elif ext in _OTHER:
        raise _err("%s: %s files are not supported in Sagebrush yet." % (name, _OTHER[ext]))
    elif ext not in (".txt", ".dat", ".csv") and not any_text:
        raise _err("%s: the extension '%s' doesn't say what kind of file it is: add FileType=\"text\"." % (name, ext))
    p = _m._data_file(f)
    if p is None:
        raise _err("Unable to find or open '%s'. Check the path and filename or file permissions." % f, "MATLAB:textio:textio:FileNotFound")
    return p


_CODECS = {"": None, "system": "utf-8", "utf-8": "utf-8", "us-ascii": "ascii", "iso-8859-1": "latin-1", "windows-1252": "cp1252"}


def codec(v, what="Encoding"):
    s = text_of(v, what)
    if s.lower() not in _CODECS:
        raise _err("The encoding '%s' is not supported in Sagebrush yet: UTF-8, US-ASCII, ISO-8859-1 and windows-1252 are." % s)
    return _CODECS[s.lower()]


def load(path, enc):
    """a file's text, in the encoding given (a Python codec) or, for None, in UTF-8"""
    with open(path, "rb") as fh:
        data = fh.read()
    if data[:3] == b"\xef\xbb\xbf" and enc in (None, "utf-8"):
        data = data[3:]
    elif enc is None and data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        raise _err("Files in UTF-16 are not supported in Sagebrush yet.")
    try:
        return data.decode(enc or "utf-8")
    except UnicodeDecodeError:
        if enc is None:
            raise _err("The file isn't in UTF-8: give its Encoding, for example Encoding=\"ISO-8859-1\" or \"windows-1252\".")
        raise _err("The file has bytes that its encoding doesn't have.")


ENDINGS = ["\\n", "\\r", "\\r\\n"]


def lines_of(text, endings=None):
    """the lines between line ends; the last is "" where the file ends with one"""
    ends = [_m._escapes(e) for e in endings or ENDINGS]
    if "" in ends:
        raise _err("LineEnding must not be empty.")
    if "\r\n" in ends:
        # (with \r\n, each of the two alone ends a line too: the pages of LineEnding)
        ends += ["\r", "\n"]
    if set(ends) == {"\n", "\r", "\r\n"}:
        return (text.replace("\r\n", "\n").replace("\r", "\n") if "\r" in text else text).split("\n")
    return text.split(ends[0]) if len(ends) == 1 else re.split("|".join(re.escape(e) for e in sorted(set(ends), key=len, reverse=True)), text)


def table_lines(path, enc, endings):
    """a file's lines without the empty one after the last line end"""
    s = lines_of(load(path, enc), endings)
    return s[:-1] if s[-1] == "" else s


def uncommented(lines, style, blank):
    """(number from 1, line) of the lines outside comments"""
    out = list(enumerate(lines, 1))
    if not style:
        return out
    if len(style) > 2 or "" in style:
        raise _err("CommentStyle must be one or two texts.")
    if len(style) == 1:
        return [(i, s) for i, s in out if not s.lstrip(blank).startswith(style[0])]
    keep, inside = [], False
    for i, s in out:
        at = s.find(style[1]) if inside else -1
        if not inside and s.lstrip(blank).startswith(style[0]):
            inside = True
            at = s.find(style[1], s.find(style[0]) + len(style[0]))
        elif not inside:
            keep.append((i, s))
            continue
        if at >= 0:
            inside = False
            if s[at + len(style[1]):].strip(blank):
                raise _err("Line %d goes on after the end of a comment: that is not supported in Sagebrush yet." % i)
    return keep

# ------------------------------------------------------------------ fields


def cut(line, delims, number, joined=False):
    """a line's fields as they are written: a field that begins with a double quote goes on to the closing one"""
    if '"' not in line:
        if joined:
            return re.split("(?:%s)+" % "|".join(re.escape(d) for d in delims), line)
        if len(delims) == 1:
            return line.split(delims[0])
        return re.split("|".join(re.escape(d) for d in delims), line)
    out, i, n = [], 0, len(line)
    seps = re.compile("(?:%s)%s" % ("|".join(re.escape(d) for d in delims), "+" if joined else ""))
    while True:
        j = i
        while j < n and line[j] in " \t\b" and not seps.match(line, j):
            j += 1
        if j < n and line[j] == '"':
            k = closing(line, j)
            if k is None:
                # ("abc"": the quotes at its end are a closing one and a lone one, setvaropts' page)
                if not (line.endswith('""') and not seps.search(line, j)):
                    raise _err("Line %d has a quoted field without a closing quote: a field that goes over a line's end is not "
                               "supported in Sagebrush yet." % number)
                k = n - 1
            j = k + 1
        m = seps.search(line, j)
        if m is None:
            out.append(line[i:])
            return out
        out.append(line[i:m.start()])
        i = m.end()


def closing(s, i):
    """the place of the quote that closes the one at i, a doubled quote being one character of the text; None without"""
    k = s.find('"', i + 1)
    if k == i + 1 and s[k + 1:k + 2] not in ("", '"'):
        return k
    while k >= 0:
        if s[k + 1:k + 2] != '"':
            return k
        k = s.find('"', k + 2)
    return None


def unquote(s):
    """a field's text without its quotes, by the table of QuoteRule 'remove' on setvaropts' page"""
    if s[:1] != '"' or len(s) < 2:
        return s
    if s[1] == '"' and len(s) > 2 and s[2] != '"':
        return s[2:]
    k = closing(s, 0)
    if k is None:
        k = s.find('"', 1)
        return s if k < 0 else s[1:k] + s[k + 1:]
    rest = s[k + 1:]
    if rest.count('"') == 1:
        rest = rest.replace('"', "")
    return s[1:k].replace('""', '"') + rest


def split_line(line, o, number):
    """the fields of a line of a delimited file, by the options' rules for delimiters"""
    d = o.delims()
    if not d:
        return [line]
    joined = o.p["ConsecutiveDelimitersRule"] == "join"
    if joined and " " in d:
        line = line.rstrip(o.blank() + " ") if o.p["TrailingDelimitersRule"] == "ignore" else line
    f = cut(line, d, number, joined)
    rule = o.p["LeadingDelimitersRule"]
    if rule != "keep" and len(f) > 1 and f[0] == "":
        if rule == "error":
            raise _err("Line %d begins with a delimiter." % number)
        f = f[1:]
    if o.p["TrailingDelimitersRule"] == "error" and len(f) > 1 and f[-1] == "":
        raise _err("Line %d ends with a delimiter." % number)
    if o.p["ConsecutiveDelimitersRule"] == "error" and "" in f[1:-1]:
        raise _err("Line %d has consecutive delimiters." % number)
    return f


def split_fixed(line, o, number):
    """the fields of a line of a fixed-width file, and the place of one the line ends in (None without)"""
    out, i, n = [], 0, len(line)
    partial = None
    for k, w in enumerate(o.p["VariableWidths"]):
        if i >= n:
            break
        if i + w > n:
            partial = k
        out.append(line[i:i + w])
        i += w
    rest = line[i:]
    # (blanks after the last field are no extra column: not confirmed)
    return (out + [rest] if rest.strip(o.blank()) else out), partial

# ------------------------------------------------------------------ what a field is


_NUM = re.compile(r"[+-]?(?:\d+\.?\d*|\.\d+)(?:[eEdD][+-]?\d+)?")
_WORDS = {"nan": np.nan, "+nan": np.nan, "-nan": np.nan, "inf": np.inf, "+inf": np.inf, "-inf": -np.inf}
_HEX = re.compile(r"0[xX][0-9a-fA-F]+|0[bB][01]+")
_HMS = re.compile(r"-?\d+:[0-5]\d:[0-5]\d")
_CLOCK = re.compile(r"-?\d+(?::\d+){1,3}(?:\.\d+)?")
_MONTH = "(?:%s)[a-z]*" % "|".join(x[:3] for x in _dt._MONTHS)
_DATE = re.compile(r"(?:\d{1,4}([-./])\d{1,2}\1\d{1,4}|\d{1,4}[- ./]%s[- .,/]+\d{1,4}|%s\.? \d{1,2},? \d{4})(?:[T ,].*)?" % (_MONTH, _MONTH), re.I)
_COMPLEX = re.compile(r"[+-]?[\d.]+(?:[eE][+-]?\d+)?(?:\s*[+-]\s*[\d.]+(?:[eE][+-]?\d+)?)?\s*[ij]")
_CALLED = {"n": "numbers", "x": "hexadecimal or binary numbers", "t": "durations", "d": "dates", "s": "text", "?": "times"}


def kind_of(s):
    """what a field's text is: n a number, x hexadecimal or binary, t hh:mm:ss, d a date, ? another time, s text, "" empty"""
    if not s:
        return ""
    if _NUM.fullmatch(s):
        return "n"
    c = s[0]
    if c in "+-nNiI" and s.lower() in _WORDS:
        return "n"
    if c.isdigit() or c == "-":
        if _HEX.fullmatch(s):
            return "x"
        if _HMS.fullmatch(s):
            return "t"
        if _CLOCK.fullmatch(s):
            return "?"
        if _DATE.fullmatch(s):
            return "d"
        if _COMPLEX.fullmatch(s):
            raise _err("Reading complex numbers ('%s') from a table's file is not supported in Sagebrush yet." % s)
    elif c.isalpha() and _DATE.fullmatch(s):
        return "d"
    return "s"


def plain(s, blank):
    """a field's text without blanks around it and without its quotes"""
    s = s.strip(blank)
    return unquote(s).strip(blank) if s[:1] == '"' else s


def number_of(s):
    w = _WORDS.get(s.lower())
    return w if w is not None else float(s.replace("d", "e").replace("D", "e"))


def dates(texts, infmt=None):
    """texts as one datetime column that shows them as they are written; without an input format all must agree in one"""
    try:
        return _dt._datetime_text(_m._strarr(texts, (len(texts), 1)), infmt, {}, None, True)
    except _m.MatlabError as e:
        if infmt is not None:
            raise
        raise _err("The dates can't be read without doubt: %s For a table's file, set InputFormat with setvaropts, or read them "
                   "as text with DatetimeType=\"text\"." % _message(e))


def _message(e):
    return str(getattr(e, "message", None) or e)


def cell_of(s, blank):
    """one field as readcell gives it"""
    s = plain(s, blank)
    k = kind_of(s)
    if k == "":
        return _m.Missing((1, 1))
    if k == "n":
        return number_of(s)
    if k == "s":
        return Char(s)
    if k == "t":
        return _dt.Duration(np.array([hms(s, 3)]), (1, 1))
    if k == "d":
        return dates([s])
    raise _err("readcell: '%s' could be text or %s: that is not supported in Sagebrush yet." % (s, _CALLED[k]))


def hms(s, n, sep=":", dec=".", unit=(1.0, 60.0, 3600.0, 86400.0)):
    """the milliseconds of n numbers dd:hh:mm:ss, hh:mm:ss or mm:ss, or None"""
    from decimal import Decimal
    m = re.fullmatch(r"(-?)(\d+(?:%s\d+){%d})(?:%s(\d+))?" % (re.escape(sep), n - 1, re.escape(dec)), s)
    if m is None:
        return None
    total = sum(int(x) * int(u) for x, u in zip(reversed(m.group(2).split(sep)), unit))
    ms = Decimal(total) * 1000 + (Decimal("0." + m.group(3)) * 1000 if m.group(3) else 0)
    return float(-ms if m.group(1) else ms)

# ------------------------------------------------------------------ the options of a variable


FLOATS = ("double", "single")
NUMERIC = FLOATS + tuple(_m._INTS)
COMMON = ("Name", "Type", "FillValue", "TreatAsMissing", "QuoteRule", "Prefixes", "Suffixes", "EmptyFieldRule")
OWN = {
    "Text": ("WhitespaceRule",),
    "Numeric": ("ExponentCharacter", "DecimalSeparator", "ThousandsSeparator", "TrimNonNumeric", "NumberSystem"),
    "Logical": ("TrueSymbols", "FalseSymbols", "CaseSensitive"),
    "Datetime": ("DatetimeFormat", "DatetimeLocale", "TimeZone", "InputFormat"),
    "Duration": ("DurationFormat", "InputFormat", "DecimalSeparator", "FieldSeparator"),
}
DEFAULTS = {"QuoteRule": "remove", "EmptyFieldRule": "missing", "WhitespaceRule": "trim", "ExponentCharacter": "eEdD", "DecimalSeparator": ".",
            "ThousandsSeparator": "", "TrimNonNumeric": False, "NumberSystem": "decimal", "TreatAsMissing": [], "Prefixes": [], "Suffixes": [],
            "TimeZone": "", "FieldSeparator": ":"}
CHOICES = {"QuoteRule": ("remove", "keep", "error"), "EmptyFieldRule": ("missing", "error", "auto"),
           "WhitespaceRule": ("trim", "trimleading", "trimtrailing", "preserve"), "NumberSystem": ("decimal", "hex", "binary")}


def group_of(kind):
    if kind in ("char", "string"):
        return "Text"
    if kind in NUMERIC or kind == "auto":
        return "Numeric"
    if kind in ("logical", "datetime", "duration"):
        return kind.capitalize()
    if kind == "categorical":
        raise _err("Importing categorical variables is not supported in Sagebrush yet: import them as 'string' or 'char'.")
    raise _err("'%s' is not a type of a variable to import." % kind)


class Var:
    """one variable's options: its name, its type, and the properties that were set"""
    __slots__ = ("name", "type", "p")

    def __init__(self, name, kind="char", p=None):
        group_of(kind)
        self.name, self.type, self.p = name, kind, dict(p or {})

    def copy(self):
        return Var(self.name, self.type, self.p)

    def get(self, k):
        return self.p.get(k, DEFAULTS.get(k))

    def retype(self, kind):
        """another type: what belongs to the old one only is dropped"""
        old, new = group_of(self.type), group_of(kind)
        if new != old:
            self.p = {k: v for k, v in self.p.items() if k in COMMON and k != "FillValue"}
        self.type = kind

    def set(self, k, v):
        g = group_of(self.type)
        low = {x.lower(): x for x in COMMON + OWN[g]}
        name = low.get(k.lower())
        if name is None:
            raise _err("'%s' is not an option of a variable of type %s." % (k, self.type))
        if name == "Name":
            raise _err("Rename a variable with the options' VariableNames.")
        if name == "Type":
            self.retype(text_of(v, "Type"))
        elif name == "FillValue":
            self.p[name] = self.filler(v)
        elif name in ("TreatAsMissing", "Prefixes", "Suffixes", "TrueSymbols", "FalseSymbols"):
            self.p[name] = list_of(v, name)
        elif name in CHOICES:
            self.p[name] = choice(v, name, CHOICES[name])
        elif name in ("TrimNonNumeric", "CaseSensitive"):
            self.p[name] = truth(v, name)
        else:
            s = text_of(v, name)
            if name == "TimeZone" and s:
                raise _err("Time zones are not supported in Sagebrush yet.")
            if name == "DatetimeLocale" and s != "system" and not s.startswith("en"):
                raise _err("Reading dates in the locale '%s' is not supported in Sagebrush: only in English ones." % s)
            if name == "DecimalSeparator" and (len(s) != 1 or s.isdigit()) or name == "FieldSeparator" and len(s) != 1:
                raise _err("%s must be one character that is no digit." % name)
            if name == "ExponentCharacter" and not s:
                raise _err("ExponentCharacter must not be empty.")
            if name == "DurationFormat":
                _dt._check_dur_format(s)
            elif name == "InputFormat" and g == "Duration":
                duration_format(s)
            elif name == "InputFormat":
                _dt._input_pattern(s, False)
            elif name == "DatetimeFormat" and s not in ("default", "defaultdate", "preserveinput"):
                _dt._check_format(s)
            self.p[name] = s

    def filler(self, v):
        """a FillValue as a value of one row and of the variable's class"""
        g = group_of(self.type)
        if g == "Text":
            if type(v) is _m.Missing or type(v) is Str and v.s is None:
                if self.type == "string":
                    return Str(None)
            return Str(text_of(v, "FillValue")) if self.type == "string" else Char(text_of(v, "FillValue"))
        if g in ("Numeric", "Logical"):
            if not _m._isnumlike(v) or _m._istext(v) or _m._numel(v) != 1 or self.type == "auto":
                raise _err("FillValue must be one number%s." % (": set the variable's type first" if self.type == "auto" else ""))
            return _m._B[self.type].call(1, [v])
        r = v if _m.class_(v) == self.type else _m._B[self.type].call(1, [v])
        if _m._numel(r) != 1:
            raise _err("FillValue must be one %s." % self.type)
        return r

    def fill(self):
        """the value of missing data: FillValue, or the type's own missing value"""
        if "FillValue" in self.p:
            return self.p["FillValue"]
        if self.type == "char":
            return Char("")
        if self.type == "string":
            return Str(None)
        if self.type == "datetime":
            return _dt.Datetime(np.array([np.nan]), (1, 1))
        if self.type == "duration":
            return _dt.Duration(np.array([np.nan]), (1, 1))
        return False if self.type == "logical" else _m._B[self.type if self.type in NUMERIC else "double"].call(1, [np.nan])

    def value(self, k):
        """a property as MATLAB gives it"""
        if k == "Name":
            return Char(self.name)
        if k == "Type":
            return Char(self.type)
        if k == "FillValue":
            return self.fill()
        v = self.get(k)
        if v is None:
            raise _err("The default of '%s' is not known to Sagebrush." % k)
        if type(v) is list:
            return cellstr(v) if v else Cell([], (0, 0))
        return v if type(v) is bool else Char(v)


def duration_format(f):
    """how many fields a duration's input format has, and whether a fraction"""
    m = re.fullmatch(r"(dd:hh:mm:ss|hh:mm:ss|mm:ss)(?:\.(S{1,9}))?|hh:mm", f)
    if m is None:
        raise _err("'%s' is not an input format of durations: dd:hh:mm:ss, hh:mm:ss, mm:ss or hh:mm." % f)
    return f.count(":") + 1, bool(m.group(2)), f == "hh:mm"


def shown(v):
    """a property's value in the display of an options object"""
    if type(v) is bool:
        return "%d" % v
    if type(v) is list:
        return "{%s}" % "  ".join("'%s'" % x for x in v)
    if type(v) is int:
        return "%d" % v
    return "'%s'" % v


class VarOptions(ValueObj):
    """a row of variables' options: getvaropts' result and the options' VariableOptions"""
    __slots__ = ("items",)

    def __init__(self, items):
        self.items = items

    @property
    def mclass(self):
        g = {group_of(v.type) for v in self.items}
        return "matlab.io.%sVariableImportOptions" % (g.pop() if len(g) == 1 else "")

    @property
    def shape(self):
        return (1, len(self.items))

    @property
    def a(self):
        raise _err("This operation on variables' import options is not supported in Sagebrush yet.")

    def copy(self):
        return VarOptions([v.copy() for v in self.items])

    def brief(self, in_cell):
        return ("%s %s" if in_cell else "[%s %s]") % (_m._dimstr(self.shape), self.mclass)

    def paren(self, args):
        k = np.arange(1.0, len(self.items) + 1).reshape((-1, 1))
        k = _m._arr(_m.index(k, args)).reshape(-1)
        return VarOptions([self.items[int(i) - 1] for i in k])

    def getprop(self, name):
        if len(self.items) != 1:
            raise _err("Choose one variable's options first, as in opts.VariableOptions(1).%s." % name)
        v = self.items[0]
        if name not in COMMON + OWN[group_of(v.type)]:
            raise _err("Unrecognized property '%s' of the options of a variable of type %s." % (name, v.type))
        return v.value(name)

    def setprop(self, name, x):
        raise _err("Changing the options of a variable in place is not supported in Sagebrush: use opts = setvaropts(opts, variable, name, value).")

    def blocks(self):
        g = group_of(self.items[0].type) if self.items else ""
        if len(self.items) != 1 or g not in ("Text", "Numeric"):
            raise _err("Display of these variables' options is not supported in Sagebrush yet: only of one text or numeric variable's.")
        v = self.items[0]

        def line(k):
            if k == "FillValue":
                x = v.fill()
                return "<missing>" if type(x) is Str and x.s is None else "'%s'" % _m._text(x) if _m._istext(x) else _m._num2str_g(float(_m._farr(x).reshape(-1)[0]))
            return shown(v.name if k == "Name" else v.type if k == "Type" else v.get(k))
        w = max(len(k) for k in COMMON + OWN[g]) + 4
        out = ["   Variable Properties:"] + ["%s: %s" % (k.rjust(w), line(k)) for k in COMMON]
        out += ["", "   %s Options:" % ("String" if g == "Text" else g)] + ["%s: %s" % (k.rjust(w), line(k)) for k in OWN[g]]
        return ["  %sVariableImportOptions with properties:" % g], ["\n".join(out)], True

# ------------------------------------------------------------------ the options of a file


RULE = ("fill", "error", "omitrow", "omitvar")
ONE_OF = {"ConsecutiveDelimitersRule": ("split", "join", "error"), "LeadingDelimitersRule": ("keep", "ignore", "error"),
          "TrailingDelimitersRule": ("keep", "ignore", "error"), "EmptyLineRule": ("skip", "read", "error"), "MissingRule": RULE,
          "ImportErrorRule": RULE, "ExtraColumnsRule": ("addvars", "ignore", "wrap", "error"), "VariableNamingRule": ("modify", "preserve"),
          "PartialFieldRule": ("keep", "fill", "omitrow", "omitvar", "wrap", "error")}
SHARED = {"Whitespace": "\\b\\t ", "LineEnding": ENDINGS, "CommentStyle": [], "EmptyLineRule": "skip", "Encoding": "", "MissingRule": "fill",
          "ImportErrorRule": "fill", "ExtraColumnsRule": "addvars", "VariableNamingRule": "modify", "DataLines": [(1, np.inf)],
          "VariableNamesLine": 0, "RowNamesColumn": 0, "VariableUnitsLine": 0, "VariableDescriptionsLine": 0}
ONLY = {"Delimited": {"Delimiter": [","], "ConsecutiveDelimitersRule": "split", "LeadingDelimitersRule": "keep", "TrailingDelimitersRule": "ignore"},
        "FixedWidth": {"VariableWidths": [], "PartialFieldRule": "keep"}}
OF_VARS = ("VariableNames", "VariableTypes", "SelectedVariableNames", "VariableOptions")
_DELIMS = {"comma": ",", "space": " ", "tab": "\\t", "semi": ";", "bar": "|"}


def delimiters(v):
    out = [_DELIMS.get(s.lower(), s) for s in list_of(v, "Delimiter")]
    if not out or "" in out:
        raise _err("Delimiter must not be empty.")
    return ["\\t" if s == "\t" else s for s in out]


class Options(ValueObj):
    """DelimitedTextImportOptions and FixedWidthImportOptions: p, the properties of the file; vars, a Var for each variable;
    chosen, the places of SelectedVariableNames (None: all); named, whether the names were given or found, so that
    VariableNamesLine isn't read for them again; first, the file's own headers where names were changed"""
    __slots__ = ("kind", "p", "vars", "chosen", "named", "first")
    shape = (1, 1)
    methods = ("setvartype", "setvaropts", "getvaropts")

    def __init__(self, kind, p, vars, chosen=None, named=False, first=None):
        self.kind, self.p, self.vars, self.chosen, self.named, self.first = kind, p, vars, chosen, named, first

    @property
    def mclass(self):
        return "matlab.io.text.%s" % self.short()

    def short(self):
        return "DelimitedTextImportOptions" if self.kind == "Delimited" else "FixedWidthImportOptions"

    @property
    def a(self):
        raise _err("This operation on import options is not supported in Sagebrush yet.")

    def copy(self):
        return Options(self.kind, dict(self.p), [v.copy() for v in self.vars], None if self.chosen is None else list(self.chosen),
                       self.named, self.first)

    def brief(self, in_cell):
        return ("1×1 %s" if in_cell else "[1×1 %s]") % self.mclass

    def delims(self):
        return [_m._escapes(d) for d in self.p["Delimiter"]]

    def blank(self):
        """the characters around a field that don't count: Whitespace, but not one that is a delimiter"""
        s = _m._escapes(self.p["Whitespace"])
        return "".join(c for c in s if self.kind != "Delimited" or c not in self.delims())

    def picked(self):
        return list(range(len(self.vars))) if self.chosen is None else self.chosen

    def places(self, v, what):
        """variables chosen by name, number or logical values"""
        if type(v) in (Char, Str, StrArr, Cell):
            at = {x.name: i for i, x in enumerate(self.vars)}
            out = []
            for s in list_of(v, what):
                if s not in at:
                    raise _err("%s: the options have no variable '%s'." % (what, s))
                out.append(at[s])
            return out
        if not _m._isnumlike(v):
            raise _err("%s must be names, numbers or logical values." % what)
        a = _m._arr(v).reshape(-1)
        if a.dtype.kind == "b":
            k = np.nonzero(a)[0].tolist()
        else:
            if np.any(~(a >= 1)) or np.any(a != np.floor(a)):
                raise _err("%s: a variable's number must be a positive integer." % what)
            k = [int(x) - 1 for x in a]
        if any(i >= len(self.vars) for i in k):
            raise _err("%s: the options have only %d variables." % (what, len(self.vars)))
        return k

    def getprop(self, name):
        if name == "VariableNames":
            return cellstr([v.name for v in self.vars])
        if name == "VariableTypes":
            return cellstr([v.type for v in self.vars])
        if name == "SelectedVariableNames":
            return cellstr([self.vars[i].name for i in self.picked()])
        if name == "VariableOptions":
            return VarOptions([v.copy() for v in self.vars])
        if name not in self.p:
            raise _err("Unrecognized property '%s' for class '%s'." % (name, self.mclass))
        v = self.p[name]
        if name == "DataLines":
            return _m._box(np.array([[float(x[0]) for x in v], [float(x[1]) for x in v]]))
        if name == "VariableWidths":
            return _m._box(np.array(v, dtype=np.float64).reshape((-1, 1)))
        if type(v) is list:
            return cellstr(v) if v else Cell([], (0, 0))
        return float(v) if type(v) is int else Char(v)

    def setprop(self, name, v):
        if name == "VariableNames":
            from _matlab_fn.tables_table import check_names
            s = list_of(v, name)
            if len(s) != len(self.vars):
                raise _err("VariableNames: %d names for %d variables." % (len(s), len(self.vars)))
            if self.p["VariableNamingRule"] == "modify":
                s = [valid_name(x) for x in s]
            for x, n in zip(self.vars, check_names(s, len(s), ())):
                x.name = n
            self.named, self.first = True, None
        elif name == "VariableTypes":
            s = list_of(v, name)
            if len(s) != len(self.vars):
                raise _err("VariableTypes: %d types for %d variables." % (len(s), len(self.vars)))
            for x, k in zip(self.vars, s):
                x.retype(k)
        elif name == "SelectedVariableNames":
            k = self.places(v, name)
            if len(set(k)) != len(k):
                raise _err("SelectedVariableNames: a variable is named twice.")
            self.chosen = k
        elif name == "VariableOptions":
            if type(v) is not VarOptions or len(v.items) != len(self.vars):
                raise _err("VariableOptions must be the options of all variables: change them with setvaropts.")
            self.vars = [x.copy() for x in v.items]
        elif name not in self.p:
            raise _err("Unrecognized property '%s' for class '%s'." % (name, self.mclass))
        else:
            self.p[name] = self.checked(name, v)
        return self

    def checked(self, name, v):
        if name in ONE_OF:
            return choice(v, name, ONE_OF[name])
        if name == "Delimiter":
            return delimiters(v)
        if name in ("LineEnding", "CommentStyle"):
            return list_of(v, name)
        if name == "Whitespace":
            return text_of(v, name)
        if name == "Encoding":
            codec(v)
            return text_of(v, name)
        if name == "DataLines":
            return data_lines(v)
        if name == "VariableWidths":
            w = _m._farr(v).reshape(-1).tolist()
            if len(w) != len(self.vars) or any(not x >= 1 or x != np.floor(x) or x == np.inf for x in w):
                raise _err("VariableWidths must be a positive integer for each of the %d variables." % len(self.vars))
            return [int(x) for x in w]
        k = whole(v, name)
        if name == "RowNamesColumn" and k > len(self.vars):
            raise _err("RowNamesColumn: the options have only %d variables." % len(self.vars))
        return k

    def blocks(self):
        if self.kind != "Delimited":
            raise _err("Display of FixedWidthImportOptions is not supported in Sagebrush yet: end the statement with a semicolon.")

        def some(s):
            return "{%s%s}" % (", ".join("'%s'" % x for x in s[:3]), " ... and %d more" % (len(s) - 3) if len(s) > 3 else "")

        def line(k):
            v = self.p[k]
            if k == "DataLines":
                v = "[%s]" % "; ".join("%d %s" % (a, "Inf" if b == np.inf else "%d" % b) for a, b in v)
                return "%s: %s" % (k.rjust(29), v)
            return "%s: %s" % (k.rjust(29), shown(v))
        n = len(self.vars)
        out = ["   Format Properties:"] + [line(k) for k in ("Delimiter", "Whitespace", "LineEnding", "CommentStyle", "ConsecutiveDelimitersRule",
                                                             "LeadingDelimitersRule", "TrailingDelimitersRule", "EmptyLineRule", "Encoding")]
        out += ["", "   Replacement Properties:"] + [line(k) for k in ("MissingRule", "ImportErrorRule", "ExtraColumnsRule")]
        out += ["", "   Variable Import Properties: Set types by name using setvartype"]
        out += ["%s: %s" % (k.rjust(29), s) for k, s in (("VariableNames", some([v.name for v in self.vars])),
                                                         ("VariableTypes", some([v.type for v in self.vars])),
                                                         ("SelectedVariableNames", some([self.vars[i].name for i in self.picked()])),
                                                         ("VariableOptions", "Show all %d VariableOptions " % n))]
        out += ["\tAccess VariableOptions sub-properties using setvaropts/getvaropts", line("VariableNamingRule")]
        out += ["", "   Location Properties:"] + [line(k) for k in ("DataLines", "VariableNamesLine", "RowNamesColumn", "VariableUnitsLine")]
        out += [line("VariableDescriptionsLine") + " ", "\tTo display a preview of the table, use preview"]
        return ["  %s with properties:" % self.short()], ["\n".join(out)], True


def data_lines(v):
    """DataLines as [(first, last), ...]"""
    if not _m._isnumlike(v) or _m._istext(v):
        raise _err("DataLines must be numbers.")
    d = _m._dims(v)
    a = _m._farr(v).reshape(-1).tolist()
    if len(a) == 1:
        r = [(a[0], np.inf)]
    elif len(d) == 2 and d[1] == 2:
        r = list(zip(a[:d[0]], a[d[0]:]))
    else:
        raise _err("DataLines must be a line's number or an N-by-2 array of line numbers.")
    last = 0
    for lo, hi in r:
        if not lo > last or lo != np.floor(lo) or lo == np.inf or not hi >= lo or hi != np.floor(hi):
            raise _err("DataLines must be positive integers, its ranges in increasing order and without overlap; only the last may end with Inf.")
        last = hi
    return [(int(lo), hi if hi == np.inf else int(hi)) for lo, hi in r]


def valid_name(s):
    """a header as a MATLAB identifier, as matlab.lang.makeValidName makes it"""
    from _matlab_json import make_valid_name
    if re.search(r"[^\W_]*\d\s+[a-z]", s):
        # (the pages differ on the letter after a digit and a blank: makeValidName capitalizes it, writetable's example doesn't)
        raise _err("The name for the header '%s' is not known to Sagebrush: keep the header with VariableNamingRule=\"preserve\"." % s)
    return make_valid_name(s)


def names_from(headers, rule):
    """(variable names, the headers where a name was changed or None)"""
    from _matlab_fn.tables_table import unique_names
    out = [h if h else "Var%d" % (j + 1) for j, h in enumerate(headers)]
    if rule == "modify":
        out = [valid_name(h) for h in out]
    changed = any(h and h != x for h, x in zip(headers, out))
    return unique_names(out), list(headers) if changed else None


def created(name, kind, args):
    known = ("NumVariables",) + OF_VARS + tuple(SHARED) + tuple(ONLY[kind])
    opts = pairs(name, args, known)
    n = whole(opts.pop("NumVariables"), "NumVariables", 1) if "NumVariables" in opts else None
    if n is None:
        n = next((len(list_of(opts[k], k)) for k in ("VariableNames", "VariableTypes") if k in opts), None)
    if n is None:
        n = _m._numel(opts["VariableWidths"]) if "VariableWidths" in opts else 1
    o = Options(kind, dict(SHARED, **ONLY[kind]), [Var("Var%d" % (j + 1)) for j in range(n)])
    if "Delimiter" in opts and "Whitespace" not in opts and " " in delimiters(opts["Delimiter"]):
        o.p["Whitespace"] = "\\b\\t"
    for k in sorted(opts, key=lambda k: (k != "VariableNamingRule", k == "SelectedVariableNames")):
        o.setprop(k, opts[k])
    return o


@bs("delimitedTextImportOptions")
def delimitedtextimportoptions_(*args):
    """delimitedTextImportOptions('NumVariables', n, Name=Value): how readtable imports a delimited text file"""
    return created("delimitedTextImportOptions", "Delimited", args)


@bs("fixedWidthImportOptions")
def fixedwidthimportoptions_(*args):
    """fixedWidthImportOptions('NumVariables', n, Name=Value): how readtable imports a text file with fields of fixed widths"""
    return created("fixedWidthImportOptions", "FixedWidth", args)


def import_options(name, v):
    if type(v) is not Options:
        raise _err("%s: the first input must be the import options of a text file." % name)
    return v.copy()


@bs("setvartype")
def setvartype_(opts, *args):
    """setvartype(opts, selection, type): the options with other types of the variables selected (all without a selection)"""
    o = import_options("setvartype", opts)
    if len(args) not in (1, 2):
        raise _err("setvartype: give the options, the variables and their type.")
    k = o.places(args[0], "setvartype") if len(args) == 2 else list(range(len(o.vars)))
    t = list_of(args[-1], "setvartype: the type")
    if len(t) == 1:
        t = t * len(k)
    if len(t) != len(k):
        raise _err("setvartype: give one type, or one for each variable selected.")
    for i, x in zip(k, t):
        o.vars[i].retype(x)
    return o


@bs("setvaropts")
def setvaropts_(opts, *args):
    """setvaropts(opts, selection, Name, Value): the options with other options of the variables selected (all without a selection)"""
    o = import_options("setvaropts", opts)
    k = list(range(len(o.vars)))
    if len(args) % 2:
        k, args = o.places(args[0], "setvaropts"), args[1:]
    if not args:
        raise _err("setvaropts: give an option's name and value.")
    named = [(text_of(args[i], "setvaropts: an option's name"), args[i + 1]) for i in range(0, len(args), 2)]
    # (the type first: the other options are the new type's)
    for name, v in sorted(named, key=lambda x: x[0].lower() != "type"):
        for i in k:
            o.vars[i].set(name, v)
    return o


@bs("getvaropts")
def getvaropts_(opts, which=None):
    """getvaropts(opts, selection): the options of the variables selected"""
    o = import_options("getvaropts", opts)
    return VarOptions([o.vars[i] for i in (range(len(o.vars)) if which is None else o.places(which, "getvaropts"))])

# ------------------------------------------------------------------ detection


def delimiter_of(lines, never=""):
    """the delimiter that the lines agree on; "" for a single column.  A character is it if every line has it from the first
    one that does; of two such characters the one that every line has equally often.  Blanks count only without another.
    never: characters that stand in the numbers"""
    bare = [re.sub(r'"[^"]*"', "Q", s) if '"' in s else s for s in lines]
    found = []
    for d in (x for x in ",\t;|" if x not in never):
        n = [s.count(d) for s in bare]
        if any(n):
            first = next(i for i, x in enumerate(n) if x)
            # (a line that is one number is a short one: the fields after it are missing)
            found.append((d, all(x or kind_of(s.strip()) == "n" for x, s in zip(n[first:], bare[first:])), len(set(n[first:])) == 1, first))
    full = [f for f in found if f[1]]
    if len(full) > 1:
        full = [f for f in full if f[2]] or full
    if len(full) == 1:
        return full[0][0]
    if found:
        raise _err("The file's delimiter can't be told without doubt: give it, for example Delimiter=\",\".")
    if any(re.search(r"\d[-/]\d+ +\d+:\d", s) for s in bare):
        raise _err("The blanks between dates and times could be delimiters: give Delimiter.")
    n = {len(s.split()) for s in bare}
    if n == {1}:
        return ""
    if len(n) > 1:
        raise _err("The file's lines have different numbers of words and no other delimiter: give Delimiter.")
    return " "


SEPARATORS = ("DecimalSeparator", "ThousandsSeparator")
NUMBER_ARGS = ("TrimNonNumeric", "ExponentCharacter") + SEPARATORS
FILE_ARGS = ("FileType", "Encoding", "Delimiter", "Whitespace", "LineEnding", "CommentStyle", "ConsecutiveDelimitersRule", "MultipleDelimsAsOne",
             "LeadingDelimitersRule", "TrailingDelimitersRule", "EmptyLineRule", "NumHeaderLines", "ExpectedNumVariables", "ExtraColumnsRule",
             "MissingRule", "ImportErrorRule", "DateLocale", "TreatAsMissing")
TABLE_ARGS = FILE_ARGS + ("ReadVariableNames", "ReadRowNames", "RowNamesColumn", "VariableNamesLine", "VariableUnitsLine",
                          "VariableDescriptionsLine", "VariableNamingRule", "PreserveVariableNames", "TextType", "DatetimeType", "DurationType",
                          "HexType", "BinaryType") + NUMBER_ARGS


def english(v):
    s = text_of(v, "DateLocale")
    if s != "system" and not s.startswith("en"):
        raise _err("Reading dates in the locale '%s' is not supported in Sagebrush: only in English ones." % s)


def scanned(name, path, opts):
    """(options with the file's delimiter, [(line number, fields)] of its lines after the header lines that were given)"""
    o = Options("Delimited", dict(SHARED, **ONLY["Delimited"]), [])
    if "DateLocale" in opts:
        english(opts["DateLocale"])
    for k in FILE_ARGS:
        if k in opts and k in o.p:
            o.p[k] = o.checked(k, opts[k])
    lines = table_lines(path, codec(opts["Encoding"]) if "Encoding" in opts else None, o.p["LineEnding"])
    if not o.p["Encoding"]:
        o.p["Encoding"] = "UTF-8"
    skip = whole(opts["NumHeaderLines"], "NumHeaderLines") if "NumHeaderLines" in opts else 0
    kept = [(i, s) for i, s in uncommented(lines, o.p["CommentStyle"], " \t\b") if i > skip]
    full = [s for _, s in kept if s.strip(" \t\b")]
    if not full:
        raise _err("%s: the file has no lines to read." % name)
    if "Delimiter" not in opts:
        never = "".join(text_of(opts[k], k) for k in SEPARATORS if k in opts)
        d = delimiter_of(full, never)
        # (a single column: a comma, unless it stands in the numbers; then a character that no line has)
        o.p["Delimiter"] = [{"\t": "\\t", "": "," if "," not in never else "\\t"}.get(d, d)]
        if d == " ":
            o.p["ConsecutiveDelimitersRule"] = o.checked("ConsecutiveDelimitersRule", opts.get("ConsecutiveDelimitersRule", Char("join")))
            o.p["LeadingDelimitersRule"] = o.checked("LeadingDelimitersRule", opts.get("LeadingDelimitersRule", Char("ignore")))
    if "MultipleDelimsAsOne" in opts:
        o.p["ConsecutiveDelimitersRule"] = "join" if truth(opts["MultipleDelimsAsOne"], "MultipleDelimsAsOne") else "split"
    if "Whitespace" not in opts:
        o.p["Whitespace"] = "\\b" + "".join(x for x in ("\\t", " ") if x not in o.p["Delimiter"])
    if " " in o.p["Delimiter"] and "Delimiter" in opts and not {"ConsecutiveDelimitersRule", "MultipleDelimsAsOne"} & set(opts):
        if any(re.search(r"  |^ ", s.rstrip()) for s in full):
            raise _err("%s: the file has consecutive or leading blanks: say what they mean with ConsecutiveDelimitersRule=\"join\" or \"split\"." % name)
    blank, rule = o.blank(), o.p["EmptyLineRule"]
    rows = []
    for i, s in kept:
        if not s.strip(blank):
            if rule == "error":
                raise _err("%s: line %d is empty." % (name, i))
            if rule == "skip":
                continue
        rows.append((i, split_line(s, o, i)))
    # (a delimiter at the end of every line ends the last field)
    if o.p["TrailingDelimitersRule"] == "ignore" and rows and all(len(f) > 1 and not f[-1].strip(blank) for _, f in rows):
        rows = [(i, f[:-1]) for i, f in rows]
    return o, rows


def rectangle(name, rows, opts, blank, cells=False):
    """(the lines of the table, its width): the first line with several fields says how many; lines of one text before it are
    header lines"""
    if "ExpectedNumVariables" in opts:
        n = whole(opts["ExpectedNumVariables"], "ExpectedNumVariables", 1)
        at = 0
    else:
        at = next((k for k, (_, f) in enumerate(rows) if len(f) > 1), 0)
        n = len(rows[at][1]) if rows else 0
        if at and ("NumHeaderLines" in opts or cells or any(kind_of(plain(f[0], blank)) != "s" for _, f in rows[:at])):
            raise _err("%s: line %d has fewer fields than line %d: say how many lines come before the table with NumHeaderLines, or how "
                       "many columns it has with ExpectedNumVariables." % (name, rows[0][0], rows[at][0]))
    if "ExtraColumnsRule" not in opts:
        for i, f in rows[at:]:
            if len(f) > n and any(x.strip(blank) for x in f[n:]):
                raise _err("%s: line %d has %d fields, more than the %d of line %d: say what to do with ExtraColumnsRule, or give "
                           "NumHeaderLines or the Delimiter." % (name, i, len(f), n, rows[at][0]))
    return rows[at:], n


def one_kind(name, j, column, numbers):
    """the kind of all of a column's fields that aren't empty; refused where they differ"""
    seen = {}
    for k, i in zip(column, numbers):
        if k and k not in seen:
            seen[k] = i
    if len(seen) > 1:
        a, b = sorted(seen, key=seen.get)[:2]
        raise _err("%s: column %d has %s in line %d and %s in line %d. Name texts that stand for missing data with TreatAsMissing, the lines "
                   "before the table with NumHeaderLines, or give the types with delimitedTextImportOptions." % (name, j + 1, _CALLED[a], seen[a], _CALLED[b], seen[b]))
    return next(iter(seen), "")


def detect(name, path, opts):
    """import options from a file: the names where the first line is text over a column of something else"""
    o, rows = scanned(name, path, opts)
    blank = o.blank()
    p = o.p
    lines = {k: whole(opts[k], k) for k in ("VariableNamesLine", "VariableUnitsLine", "VariableDescriptionsLine") if k in opts}
    fields = dict(rows)
    p.update(lines)
    top = max(list(lines.values()) + [0])
    for k, i in lines.items():
        if i and i not in fields:
            raise _err("%s: %s: line %d is empty, a comment or not in the file." % (name, k, i))
    if top:
        rows = [(i, f) for i, f in rows if i > top]
        if not rows:
            raise _err("%s: the file has no data after line %d." % (name, top))
    rows, n = rectangle(name, rows, opts, blank)
    read = truth(opts["ReadVariableNames"], "ReadVariableNames") if "ReadVariableNames" in opts else None
    if lines.get("VariableNamesLine") == 0 and read is None or lines.get("VariableNamesLine") and read is False:
        read = False
    missing = set(list_of(opts["TreatAsMissing"], "TreatAsMissing")) if "TreatAsMissing" in opts else set()

    how = Var("", "double")
    for k in NUMBER_ARGS:
        if k in opts:
            how.set(k, opts[k])
    strict = Var("", "double", dict(how.p, TrimNonNumeric=False))

    def kind(s):
        k = kind_of(s) if s not in missing else ""
        if how.p and k in ("n", "s"):
            k = "n" if numbers_in(strict, [s], ())[0] is not None else "s"
        return k

    def kinds(f):
        s = [plain(x, blank) for x in f[:n]]
        return [kind(x) for x in s] + [""] * (n - len(s))
    table = [kinds(f) for _, f in rows]
    numbers = [i for i, _ in rows]
    names_line = lines.get("VariableNamesLine", 0) if read is not False else 0
    if read and not names_line:
        names_line, table, numbers = numbers[0], table[1:], numbers[1:]
    elif read is None and not names_line:
        # (derived here: the first line is names if it is all text and a column under one of them isn't)
        head = table[0]
        rest = [one_kind(name, j, [r[j] for r in table[1:]], numbers[1:]) for j in range(n)]
        over = [j for j in range(n) if head[j] == "s" and rest[j] not in ("", "s")]
        if over and not set(head) - {"", "s"}:
            names_line, table, numbers = numbers[0], table[1:], numbers[1:]
        elif over or not set(head) - {"", "s"}:
            raise _err("%s: it can't be told without doubt whether line %d has the variables' names: say so with ReadVariableNames=true or false."
                       % (name, numbers[0]))
    if not table:
        raise _err("%s: the file has names but no data, so the variables' types can't be told." % name)
    types = [type_of(name, j, one_kind(name, j, [r[j] for r in table], numbers), opts,
                     {plain(f[j], blank)[:2].lower() for _, f in rows[-len(table):] if j < len(f)} - {""}) for j in range(n)]
    if how.get("TrimNonNumeric"):
        for i, f in rows[-len(table):]:
            for x, t in zip(f, types):
                if t in ("char", "string") and re.search(r"\d", x):
                    raise _err("%s: with TrimNonNumeric, '%s' in line %d could be a number or text: give the types with setvartype or "
                               "delimitedTextImportOptions." % (name, x, i))
    p["VariableNamesLine"] = names_line
    p["DataLines"] = [(numbers[0], np.inf)]
    if "PreserveVariableNames" in opts:
        p["VariableNamingRule"] = "preserve" if truth(opts["PreserveVariableNames"], "PreserveVariableNames") else "modify"
    if "VariableNamingRule" in opts:
        p["VariableNamingRule"] = o.checked("VariableNamingRule", opts["VariableNamingRule"])
    headers = [plain(x, blank) for x in fields[names_line][:n]] if names_line else []
    headers += [""] * (n - len(headers))
    names, o.first = names_from(headers, p["VariableNamingRule"])
    o.vars = [Var(x, t) for x, t in zip(names, types)]
    o.named = True
    if "ReadRowNames" in opts and truth(opts["ReadRowNames"], "ReadRowNames"):
        p["RowNamesColumn"] = 1
    if "RowNamesColumn" in opts:
        p["RowNamesColumn"] = o.checked("RowNamesColumn", opts["RowNamesColumn"])
    for j, v in enumerate(o.vars):
        if v.type in _m._INTS:
            # (HexType and BinaryType name the class; the fields are hexadecimal or binary still)
            v.p["NumberSystem"] = "hex" if any(plain(f[j], blank)[:2].lower() == "0x" for _, f in rows[-len(table):] if j < len(f)) else "binary"
        if missing:
            v.set("TreatAsMissing", opts["TreatAsMissing"])
        if v.type == "double":
            v.p.update(how.p)
    return o


def type_of(name, j, k, opts, starts=()):
    """the type of a variable whose fields are all of kind k; starts: their first two characters"""
    char = choice(opts["TextType"], "TextType", ("char", "string")) if "TextType" in opts else "char"
    if k == "":
        raise _err("%s: column %d is empty, so its type can't be told: give the types with delimitedTextImportOptions." % (name, j + 1))
    if k == "n":
        return "double"
    if k == "x":
        said = {a: choice(opts[a], a, ("auto", "text") + tuple(_m._INTS)) for a in ("HexType", "BinaryType") if a in opts}
        if {"0x", "0b"} <= set(starts) and said:
            raise _err("%s: column %d has hexadecimal and binary numbers: HexType and BinaryType with such a column are not supported in "
                       "Sagebrush." % (name, j + 1))
        t = said.get("HexType" if "0x" in starts else "BinaryType", "auto")
        return char if t == "text" else t
    if k == "d" and "DatetimeType" in opts and choice(opts["DatetimeType"], "DatetimeType", ("datetime", "text")) == "text":
        return char
    if k in "t?" and "DurationType" in opts and choice(opts["DurationType"], "DurationType", ("duration", "text")) == "text":
        return char
    if k == "?":
        raise _err("%s: the times in column %d could be hours and minutes or minutes and seconds, or have a fraction: read them as text with "
                   "DurationType=\"text\", or set the type and InputFormat with setvartype and setvaropts." % (name, j + 1))
    return {"d": "datetime", "t": "duration", "s": char}[k]


@bs("detectImportOptions")
def detectimportoptions_(filename, *args):
    """detectImportOptions(filename, Name=Value): the import options that a delimited text file asks for"""
    name = "detectImportOptions"
    opts = pairs(name, args, TABLE_ARGS)
    o = detect(name, local_file(name, filename, opts.get("FileType")), opts)
    if o.p["Delimiter"] == [" "] and o.p["ConsecutiveDelimitersRule"] == "join" and "ConsecutiveDelimitersRule" not in opts:
        raise _err("detectImportOptions: a file with columns between blanks could have fixed widths: give Delimiter and "
                   "ConsecutiveDelimitersRule, or make the options with fixedWidthImportOptions.")
    return o

# ------------------------------------------------------------------ reading with options


def records(name, lines, o, limit=None):
    """[(line number, fields)] of the lines of DataLines, by the rules for empty lines, extra columns and partial fields;
    a field is its text, None where the line has none, or PARTIAL"""
    n, blank = len(o.vars), o.blank()
    if o.kind != "Delimited" and not o.p["VariableWidths"]:
        raise _err("%s: the options have no VariableWidths." % name)
    kept = uncommented(lines, o.p["CommentStyle"], " \t\b")
    kept = [(i, s) for lo, hi in o.p["DataLines"] for i, s in kept if lo <= i <= hi]
    if limit is not None:
        kept = kept[:limit]
    out, extra = [], 0
    rule, wide, part = o.p["EmptyLineRule"], o.p["ExtraColumnsRule"], o.p.get("PartialFieldRule")
    for i, s in kept:
        if not s.strip(blank):
            if rule == "error":
                raise _err("%s: line %d is empty." % (name, i))
            if rule == "skip":
                continue
        if o.kind == "Delimited":
            f = split_line(s, o, i)
            if len(f) == n + 1 and not f[-1].strip(blank) and o.p["TrailingDelimitersRule"] == "ignore":
                f = f[:-1]
        else:
            f, k = split_fixed(s, o, i)
            if k is not None and part != "keep":
                if part == "error":
                    raise _err("%s: line %d ends within field %d." % (name, i, k + 1))
                if part == "wrap":
                    raise _err("PartialFieldRule 'wrap' is not supported in Sagebrush yet.")
                f[k] = None if part == "fill" else PARTIAL
        if len(f) > n:
            if wide == "error":
                raise _err("%s: line %d has %d fields, more than the %d variables." % (name, i, len(f), n))
            if wide == "wrap":
                out += [(i, f[k:k + n]) for k in range(0, len(f), n)]
                continue
            if wide == "ignore":
                f = f[:n]
            else:
                extra = max(extra, len(f) - n)
        out.append((i, f))
    n += extra
    return [(i, f + [None] * (n - len(f))) for i, f in out], extra


PARTIAL = object()


def converted(v, column, numbers, blank):
    """([one value for each field], None or 'missing' or 'error' or 'partial' for each): the fields of a variable by its options"""
    g, p = group_of(v.type), v.get
    marks, texts = [], []
    missing, quote, empty, space = set(p("TreatAsMissing")), p("QuoteRule"), p("EmptyFieldRule"), v.get("WhitespaceRule")
    low = {s.lower() for s in missing} if g == "Logical" and p("CaseSensitive") is not True else None
    pre = sorted(p("Prefixes"), key=len, reverse=True)
    post = sorted(p("Suffixes"), key=len, reverse=True)
    for raw in column:
        if raw is None or raw is PARTIAL:
            marks.append("missing" if raw is None else "partial")
            texts.append("")
            continue
        s = raw.strip(blank)
        mark = None
        if s[:1] == '"' and quote != "keep":
            if quote == "error":
                mark = "error"
            else:
                s = raw = unquote(s)
        if g == "Text":
            s = raw if space == "preserve" else raw.lstrip(blank) if space == "trimleading" else raw.rstrip(blank) if space == "trimtrailing" else raw.strip(blank)
        else:
            s = s.strip(blank)
        if s in missing or low and s.lower() in low:
            mark = "missing"
        else:
            for x in pre:
                if x and s.startswith(x):
                    s = s[len(x):]
                    s = s.lstrip(blank) if space in ("trim", "trimleading") else s
                    break
            for x in post:
                if x and s.endswith(x):
                    s = s[:-len(x)]
                    s = s.rstrip(blank) if space in ("trim", "trimtrailing") else s
                    break
        if mark is None and s == "":
            mark = "missing" if empty == "missing" else "error" if empty == "error" or g != "Text" else None
        marks.append(mark)
        texts.append(s)
    vals = [None if m else s for m, s in zip(marks, texts)]
    if g == "Text":
        return vals, marks
    good = {"Numeric": numbers_in, "Logical": logicals_in, "Datetime": datetimes_in, "Duration": durations_in}[g](v, vals, numbers)
    for i, (x, m) in enumerate(zip(good, marks)):
        if m is None and x is None:
            marks[i] = "error"
    return good, marks


def numbers_in(v, vals, numbers):
    system = v.get("NumberSystem")
    if v.type == "auto" or system != "decimal":
        return [None if s is None else based(s, v.type, system) for s in vals]
    dec, exp, sep = v.get("DecimalSeparator"), v.get("ExponentCharacter"), v.get("ThousandsSeparator")
    if dec == sep:
        raise _err("DecimalSeparator and ThousandsSeparator must differ.")
    if dec == "." and exp == "eEdD" and not sep and not v.get("TrimNonNumeric"):
        return [None if s is None else float(s.replace("d", "e").replace("D", "e")) if _NUM.fullmatch(s) else hexadecimal(s) for s in vals]
    d = re.escape(dec)
    digits = r"\d{1,3}(?:%s\d{3})+|\d+" % re.escape(sep) if sep else r"\d+"
    pat = re.compile(r"([+-]?)(?:(%s)(?:%s(\d*))?|%s(\d+))(?:[%s]([+-]?\d+))?" % (digits, d, d, re.escape(exp)))
    out = []
    for s in vals:
        if s is None or s.lower() in _WORDS:
            out.append(None if s is None else _WORDS[s.lower()])
            continue
        m = pat.fullmatch(s)
        if m is None and v.get("TrimNonNumeric"):
            at = [x for x in re.finditer(r"[+-]?[\d%s%s]*\d[\d%s%s]*(?:[%s][+-]?\d+)?" % ((re.escape(dec + sep),) * 2 + (re.escape(dec + sep), "", re.escape(exp))), s)]
            if len(at) > 1:
                raise _err("TrimNonNumeric: '%s' has more than one number: that is not supported in Sagebrush." % s)
            m = pat.fullmatch(at[0].group().rstrip(sep + dec)) if at else None
        if m is None:
            if sep and re.fullmatch(r"[+-]?[\d%s]+(?:%s\d*)?" % (re.escape(sep), d), s):
                raise _err("ThousandsSeparator: the digits of '%s' are not in groups of three: that is not supported in Sagebrush." % s)
            out.append(None)
            continue
        out.append(float("%s%s.%se%s" % (m.group(1), (m.group(2) or "0").replace(sep, "") if sep else m.group(2) or "0", m.group(3) or m.group(4) or "0", m.group(5) or "0")))
    return out


def hexadecimal(s):
    if s.lower() in _WORDS:
        return _WORDS[s.lower()]
    if _HEX.fullmatch(s):
        raise _err("'%s' in a variable of decimal numbers: set its NumberSystem with setvaropts." % s)
    return None


def based(s, kind, system):
    """a hexadecimal or binary number"""
    b = {"0x": 16, "0b": 2}.get(s[:2].lower()) if system == "decimal" or s[:2].lower() == {"hex": "0x", "binary": "0b"}[system] else None
    t = s[2:] if b else s
    b = b or {"hex": 16, "binary": 2}.get(system)
    if b is None or not re.fullmatch("[0-9a-fA-F]+" if b == 16 else "[01]+", t):
        return None
    if kind in FLOATS:
        raise _err("Hexadecimal and binary numbers are imported as integers: set the variable's type to one.")
    x = int(t, b)
    if x > 2 ** 53:
        raise _err("Integers above 2^53 ('%s') are not supported in Sagebrush yet." % s)
    if kind.startswith("int") and x > 2 ** (int(kind[3:]) - 1) - 1:
        raise _err("'%s' does not fit in %s: reading it as a negative number is not supported in Sagebrush." % (s, kind))
    return float(x)


def logicals_in(v, vals, numbers):
    true, false = v.p.get("TrueSymbols"), v.p.get("FalseSymbols")
    t, f = set(true or ("true", "1")), set(false or ("false", "0"))
    if v.get("CaseSensitive") is not True:
        t, f = {x.lower() for x in t}, {x.lower() for x in f}
        vals = [s if s is None else s.lower() for s in vals]
    out = []
    for s, i in zip(vals, numbers):
        if s is not None and s not in t and s not in f and not (true and false):
            raise _err("'%s' in line %d as a logical value: set the variable's TrueSymbols and FalseSymbols with setvaropts." % (s, i))
        out.append(None if s is None or s not in t and s not in f else s in t)
    return out


def datetimes_in(v, vals, numbers):
    """milliseconds; the format they are written in goes to v's own copy of the options, as "read" """
    at = [i for i, s in enumerate(vals) if s is not None and s.lower() != "nat"]
    out = [None if s is None else np.nan for s in vals]
    fmt = v.p.get("InputFormat")
    if fmt is None:
        t = dates([vals[i] for i in at]) if at else None
        v.p["read"] = t.fmt if t is not None else None
        for i, x in zip(at, t.a.tolist() if at else []):
            out[i] = x
        return out
    pattern, groups = _dt._input_pattern(fmt, False)
    today = [int(x[0]) for x in _dt._fields(_dt._now(0.0, None, True).a)[:3]]
    old = any(c == "y" for c, _ in _dt._tokens(fmt))
    for i in at:
        out[i] = _dt._read_input(pattern, groups, vals[i], today[0] - 50, today, old)
    v.p["read"] = fmt
    return out


def durations_in(v, vals, numbers):
    fmt = v.p.get("InputFormat")
    n, frac, short = duration_format(fmt) if fmt else (None, True, False)
    sep, dec = v.get("FieldSeparator"), v.get("DecimalSeparator")
    out = []
    for s in vals:
        if s is None or s.lower() == "nan":
            out.append(None if s is None else np.nan)
            continue
        k = n or s.count(sep) + 1
        if not fmt and k == 2:
            raise _err("'%s' could be hours and minutes or minutes and seconds: set the variable's InputFormat with setvaropts." % s)
        if short:
            x = hms(s + sep + "00", 3, sep, dec)
        else:
            x = hms(s, k, sep, dec) if 2 <= k <= 4 and (frac or dec not in s) else None
        out.append(x)
    return out


def assembled(v, vals):
    """a variable of n rows from its values, None being the fill value"""
    n = len(vals)
    fill = v.fill()
    if v.type == "char":
        return Cell([_m.cp(fill) if s is None else Char(s) for s in vals], (n, 1))
    if v.type == "string":
        return _m._strarr([fill.s if s is None else s for s in vals], (n, 1))
    if v.type == "datetime":
        f = v.p.get("DatetimeFormat", "preserveinput")
        a = np.array([fill.a[0] if x is None else x for x in vals], dtype=np.float64)
        fmt = {"default": None, "defaultdate": _dt.DEFAULT_DATE, "preserveinput": v.p.get("read")}.get(f, f)
        return _dt.Datetime(a, (n, 1), fmt, fmt is None and not np.any(np.mod(a[np.isfinite(a)], 86400000.0)))
    if v.type == "duration":
        a = np.array([fill.a[0] if x is None else x for x in vals], dtype=np.float64)
        return _dt.Duration(a, (n, 1), v.p.get("DurationFormat"))
    if v.type == "logical":
        return _m._box(np.array([bool(fill) if x is None else x for x in vals], dtype=bool).reshape((1, n)))
    kind, f = v.type, 0.0 if v.type == "auto" else float(_m._farr(fill).reshape(-1)[0])
    a = np.array([f if x is None else x for x in vals], dtype=np.float64).reshape((1, n))
    if kind == "auto":
        # (the smallest unsigned class that has them all: detected data types, readtable's HexType)
        if None in vals:
            raise _err("Missing data among hexadecimal or binary numbers is not supported in Sagebrush yet: set the variable's type.")
        top = max(vals + [0.0])
        kind = next(k for k, b in (("uint8", 8), ("uint16", 16), ("uint32", 32), ("uint64", 64)) if top < 2.0 ** b)
    if kind.endswith("int64") and np.any(np.abs(a[np.isfinite(a)]) > 2.0 ** 53):
        raise _err("Integers above 2^53 are not supported in Sagebrush yet.")
    a = _m._box(a)
    return a if kind == "double" else _m._B[kind].call(1, [a])


def read(name, path, o, enc=None, read_names=None, row_names=None, limit=None):
    """readtable with import options"""
    from _matlab_fn.tables_table import Table, check_names, check_rows, unique_names
    lines = table_lines(path, enc if enc is not None else codec(Char(o.p["Encoding"])), o.p["LineEnding"])
    blank, n = o.blank(), len(o.vars)

    def header(k):
        i = o.p[k]
        if i > len(lines):
            raise _err("%s: %s is %d, and the file has %d lines." % (name, k, i, len(lines)))
        f = split_line(lines[i - 1], o, i) if o.kind == "Delimited" else split_fixed(lines[i - 1], o, i)[0]
        return ([plain(x, blank) for x in f] + [""] * n)[:n]
    names, first = [v.name for v in o.vars], o.first
    if read_names and not o.p["VariableNamesLine"]:
        raise _err("%s: ReadVariableNames is true, but the options' VariableNamesLine is 0." % name)
    if read_names or read_names is None and o.p["VariableNamesLine"] and not o.named:
        names, first = names_from(header("VariableNamesLine"), o.p["VariableNamingRule"])
    rows, extra = records(name, lines, o, limit)
    vars = [v.copy() for v in o.vars] + [Var("ExtraVar%d" % (k + 1)) for k in range(extra)]
    names = names + [v.name for v in vars[n:]]
    if extra and len(set(names)) != len(names):
        raise _err("%s: a variable already has the name of an extra column." % name)
    side = o.p["RowNamesColumn"]
    if row_names and not side:
        side = 1
    elif row_names is False:
        side = 0
    picked = [j for j in o.picked() if j != side - 1] + list(range(n, n + extra))
    numbers = [i for i, _ in rows]
    drop, cols = set(), {}
    rule = {"missing": o.p["MissingRule"], "error": o.p["ImportErrorRule"], "partial": o.p.get("PartialFieldRule")}
    for j in picked:
        vals, marks = converted(vars[j], [f[j] for _, f in rows], numbers, blank)
        cols[j] = vals
        for i, m in enumerate(marks):
            if m is None:
                continue
            r = rule[m]
            if r == "error":
                raise _err("%s: line %d, variable '%s': %s" % (name, numbers[i], names[j], "the data is missing." if m == "missing" else
                                                              "'%s' can't be read as %s." % (rows[i][1][j], vars[j].type)))
            if r == "omitrow":
                drop.add(i)
            elif r == "omitvar":
                cols.pop(j, None)
    keep = [i for i in range(len(rows)) if i not in drop]
    picked = [j for j in picked if j in cols]
    out = [assembled(vars[j], [cols[j][i] for i in keep] if drop else cols[j]) for j in picked]
    called = [names[j] for j in picked]
    dims, side_names = ["Row", "Variables"], None
    if side:
        s = [plain(rows[i][1][side - 1] or "", blank) if rows[i][1][side - 1] is not PARTIAL else "" for i in keep]
        side_names = check_rows(cellstr(s, (len(s), 1)), len(keep))
        # (the first dimension is named after the names' column where names are read: readtable's page)
        if o.p["VariableNamesLine"] and read_names is not False:
            dims[0] = (header("VariableNamesLine")[side - 1] if o.p["VariableNamingRule"] == "preserve" else names[side - 1]) or "Row"
    for k in (0, 1):
        # (a variable called Row or Variables keeps its name and the dimension takes another: not confirmed)
        if dims[k] in called:
            dims[k] = unique_names([dims[k]], called)[0]
    check_names(called, len(called), dims)
    t = Table(out, called, len(keep), side_names, dims)
    for k, p in (("VariableUnitsLine", "VariableUnits"), ("VariableDescriptionsLine", "VariableDescriptions")):
        if o.p[k]:
            s = header(k) + [""] * extra
            t.meta[p] = [s[j] for j in picked]
    if first is not None and read_names is not False:
        if "VariableDescriptions" not in t.meta:
            t.meta["VariableDescriptions"] = [(first + [""] * extra)[j] for j in picked]
        _m.warning_("Headers of the file were changed to make them valid names of variables. The file's own headers are in the table's "
                    "VariableDescriptions; VariableNamingRule=\"preserve\" keeps them as names.", "MATLAB:table:ModifiedAndSavedVarnames")
    return t


WITH_OPTIONS = ("ReadVariableNames", "ReadRowNames", "DateLocale", "Encoding")


@bs("readtable")
def readtable_(filename, *args):
    """readtable(filename, opts, Name=Value): a delimited text file, or one of fixed widths, as a table"""
    name = "readtable"
    if args and type(args[0]) is Options:
        opts = pairs(name, args[1:], WITH_OPTIONS)
        if "DateLocale" in opts:
            english(opts["DateLocale"])
        flags = [truth(opts[k], k) if k in opts else None for k in WITH_OPTIONS[:2]]
        return read(name, local_file(name, filename, any_text=True), args[0], codec(opts["Encoding"]) if "Encoding" in opts else None, *flags)
    opts = pairs(name, args, TABLE_ARGS)
    path = local_file(name, filename, opts.get("FileType"))
    return read(name, path, detect(name, path, opts), codec(opts["Encoding"]) if "Encoding" in opts else None)


@bs("preview")
def preview_(filename, opts=None):
    """preview(filename, opts): the table of the first eight lines of the data that the import options choose"""
    if not _m._istext(filename) or type(opts) is not Options:
        raise _err("preview of anything but a text file with its import options is not supported in Sagebrush yet.")
    return read("preview", local_file("preview", filename, any_text=True), opts, limit=8)


def readcell_(filename, *args):
    """readcell(filename, opts, Name=Value): the fields of a delimited text file as numbers, text, dates and durations in cells"""
    name = "readcell"
    if args and type(args[0]) is Options:
        o = args[0]
        opts = pairs(name, args[1:], ("DateLocale", "Encoding"))
        if "DateLocale" in opts:
            english(opts["DateLocale"])
        path = local_file(name, filename, any_text=True)
        if o.p["MissingRule"] != "fill" or o.p.get("PartialFieldRule", "keep") not in ("keep", "error"):
            raise _err("readcell: a MissingRule other than 'fill' and a PartialFieldRule other than 'keep' are not supported in Sagebrush yet.")
        rows, extra = records(name, table_lines(path, codec(opts["Encoding"] if "Encoding" in opts else Char(o.p["Encoding"])), o.p["LineEnding"]), o)
        picked = o.picked() + list(range(len(o.vars), len(o.vars) + extra))
        rows, blank = [[f[j] for j in picked] for _, f in rows], o.blank()
        n = len(picked)
    else:
        opts = pairs(name, args, FILE_ARGS)
        for k in ("MissingRule", "ImportErrorRule", "ExtraColumnsRule", "TreatAsMissing"):
            if k in opts:
                raise _err("readcell: %s is not supported in Sagebrush yet." % k)
        o, rows = scanned(name, local_file(name, filename, opts.get("FileType")), opts)
        blank = o.blank()
        rows, n = rectangle(name, rows, opts, blank, cells=True)
        rows = [f[:n] + [None] * (n - len(f)) for _, f in rows]
    return Cell([_m.Missing((1, 1)) if f[j] is None else cell_of(f[j], blank) for j in range(n) for f in rows], (len(rows), n))

# ------------------------------------------------------------------ importdata


@bi("importdata")
def importdata_(nargout, filename, delimiter=None, headers=None):
    """importdata(filename, delimiter, headerlines): the numbers of a text file, with a line of column headers a structure"""
    import os
    name = "importdata"
    f = text_of(filename, "importdata: the file name")
    if f == "-pastespecial":
        raise _err("importdata: Sagebrush has no clipboard to read from.")
    if os.path.splitext(f)[1].lower() == ".mat" and delimiter is None:
        if nargout > 1:
            raise _err("importdata: a MAT-file has no delimiter.")
        import _matlab_mat
        return _matlab_mat.load({}, [filename], 1)
    path = local_file(name, filename, any_text=os.path.splitext(f)[1].lower() not in _OTHER and not re.fullmatch(
        r"\.(jpe?g|png|gif|tiff?|bmp|cur|ico|hdf|p[bgpn]m|ras|xwd|wav|mp3|mp4|m4a|flac|ogg|og[av]|au|avi|mov|wk1|cdf|nc|h5|fits?)", os.path.splitext(f)[1].lower()))
    lines = table_lines(path, None, None)
    while lines and not lines[-1].strip():
        lines.pop()
    if headers is not None:
        h = whole(headers, "importdata: the number of header lines")
    else:
        h = next((i for i, s in enumerate(lines) if re.search(r"\d|nan|inf", s, re.I) and not re.sub(r"(?i)nan|inf|\d[ed][+-]?\d|[\d\s.,;|+-]", "", s)), None)
        if h is None:
            raise _err("importdata: the file has no lines of numbers only: use readtable or readcell.")
    body = lines[h:]
    if not body or any(not s.strip() for s in body):
        raise _err("importdata: empty lines among the numbers are not supported in Sagebrush yet: use readmatrix.")
    d = _m._escapes(text_of(delimiter, "importdata: the delimiter")) if delimiter is not None else delimiter_of(body)
    if delimiter is not None and len(d) != 1:
        raise _err("importdata: the delimiter must be one character.")

    def split(s):
        s = s.strip() if d in ("", " ") else s
        return [x.strip() for x in (s.split() if d == " " else s.split(d) if d else [s])]
    rows = [split(s) for s in body]
    n = len(rows[0])
    for i, r in enumerate(rows):
        if len(r) != n or any(kind_of(x) != "n" for x in r):
            raise _err("importdata: line %d is not %d numbers: row headers and missing data are not supported in Sagebrush yet; use readtable." % (h + i + 1, n))
    if nargout > 1 and not d:
        raise _err("importdata: a file of one column has no delimiter to return.")
    a = _m._box(np.array([number_of(r[j]) for j in range(n) for r in rows]).reshape((n, len(rows))))
    if h:
        head = split(lines[h - 1])
        if h != 1 or len(head) != n:
            raise _err("importdata: header lines other than one line with a text for each column are not supported in Sagebrush yet: use readtable.")
        a = Struct([{"data": a, "textdata": cellstr(head), "colheaders": cellstr(head)}], (1, 1), ["data", "textdata", "colheaders"])
    return a if nargout <= 1 else [a, Char(d), float(h)][:nargout]
