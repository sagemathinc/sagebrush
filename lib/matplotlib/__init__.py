"""A subset of matplotlib for sagebrush: matplotlib.pyplot over the SVG
renderer in _graphics.  Figures display inline in the notebook and save as
SVG; see matplotlib.pyplot for what is supported."""

try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
import re as _re

__version__ = "3.10.0+sagebrush"


def use(backend, force=True):
    """Backends do not apply: figures are always SVG."""


def get_backend():
    return "sagebrush-svg"


# rc parameters: one object (matplotlib.rcParams is pyplot.rcParams), with
# every key matplotlib has, at its default until set (matplotlib 3.11.1's,
# _rckeys); any other key is matplotlib's KeyError.  What Sagebrush draws
# from them is pyplot's (font sizes, figure size, dpi and facecolor,
# savefig, and the colours, grid and line widths in _VALIDATE).
class RcParams(dict):
    def __init__(self, *args, **kw):
        super().__init__()
        self.update(*args, **kw)

    def __setitem__(self, key, value):
        d = _defaults()
        if key not in d:
            raise KeyError("%r is not a valid value for rcParam." % (key,))
        # (a key Sagebrush draws is checked as matplotlib checks it; for
        # another, a number for a float key is a float, as matplotlib's
        # validators make it, and other values are kept as given)
        check = _VALIDATE.get(key)
        if check is not None:
            value = check(key, value)
        elif type(d[key]) is bool:
            value = _v_bool(key, value)  # (every key of a boolean default: matplotlib's validate_bool)
        elif type(d[key]) is float and type(value) is not bool:
            if isinstance(value, int):
                value = float(value)
            elif isinstance(value, str):
                try:
                    value = float(value)
                except ValueError:
                    pass
        dict.__setitem__(self, key, value)

    def _given(self, key):
        """the value of a key set to other than its default, or None: such
        a key is drawn as given, one at its default follows the page's light
        or dark theme (so rcdefaults(), style 'default' and
        update(rcParamsDefault) all give back the theme's look)"""
        v = dict.get(self, key)
        return None if v == _defaults()[key] else v

    # (no key is ever removed, as matplotlib's: del, pop and popitem of one
    # are its empty KeyError, and clear() leaves every key as it was)
    def __delitem__(self, key):
        raise KeyError()

    def pop(self, key, *default):
        if key in self:
            raise KeyError()
        if default:
            return default[0]
        raise KeyError(key)

    def popitem(self):
        raise KeyError()

    def clear(self):
        pass

    def update(self, *args, **kw):
        for k, v in dict(*args, **kw).items():
            self[k] = v

    def setdefault(self, key, default=None):
        if key not in self:
            self[key] = default
        return self[key]

    def copy(self):
        return RcParams(self)

    def find_all(self, pattern):
        p = _re.compile(pattern)
        return RcParams({k: v for k, v in self.items() if p.search(k)})

    def __repr__(self):
        return "RcParams({%s})" % ",\n          ".join("%r: %r" % kv for kv in sorted(self.items()))


_CYCLE_MAX = 4096  # (entries a cycler may have: a colour list, not a table)
_TOO_MANY = "cycler: at most %d colours"


def _at_most(values, n):
    """values as a list, refused with a ValueError when there are more than
    n: an iterable is read only as far as its item n + 1"""
    if isinstance(values, (list, tuple)):
        if len(values) > n:
            raise ValueError(_TOO_MANY % n)
        return list(values)
    import itertools
    out = list(itertools.islice(iter(values), n + 1))
    if len(out) > n:
        raise ValueError(_TOO_MANY % n)
    return out


def _fields(s):
    """the comma-separated fields of s, one at a time (not a list of all)"""
    i = 0
    while True:
        j = s.find(",", i)
        yield s[i:] if j < 0 else s[i:j]
        if j < 0:
            return
        i = j + 1


class Cycler:
    """matplotlib's prop_cycle: a cycle of colours (the cycler package's
    Cycler, its 'color' key only).  for d in c gives {'color': ...} dicts."""

    def __init__(self, key, values):
        if key != "color":
            raise NotImplementedError("cycler(%r, ...): Sagebrush cycles colours only ('color')" % (key,))
        self._values = _at_most(values, _CYCLE_MAX)

    @property
    def keys(self):
        return {"color"}

    def by_key(self):
        return {"color": list(self._values)}

    def __iter__(self):
        return iter([{"color": v} for v in self._values])

    def __len__(self):
        return len(self._values)

    def __eq__(self, other):
        return isinstance(other, Cycler) and self._values == other._values

    def __repr__(self):
        return "cycler('color', %r)" % (self._values,)


def cycler(*args, **kwargs):
    """cycler('color', [...]) or cycler(color=[...])"""
    if args and kwargs or len(args) not in (0, 2) or len(kwargs) > 1:
        raise TypeError("cycler(key, values) or cycler(key=values), one key")
    key, values = args if args else next(iter(kwargs.items()))
    return Cycler(key, values)


# Values checked as matplotlib's validators check them, for the keys
# Sagebrush draws (what is kept is what matplotlib keeps); the messages are
# its ValueErrors'.
def _bad(key, msg):
    raise ValueError("Key %s: %s" % (key, msg))


def _v_color(key, v):
    from matplotlib.colors import to_rgba
    try:
        to_rgba(v)
    except (ValueError, TypeError):
        _bad(key, "%r does not look like a color arg" % (v,))
    return v


def _v_color_rc(key, v):
    # (a color as an rc value, as matplotlib's validate_color reads one: a color as it is ('001' a gray, 'C00' the
    # cycle's first), else hex digits without the '#', else the numbers of an RGB(A) tuple in one string, comma
    # separated, in parentheses or brackets or not, read as a Python literal (a list kept a list); a color Sagebrush
    # doesn't read (xkcd) kept as given)
    if isinstance(v, str):
        import ast
        from matplotlib.colors import to_rgba
        def literal(s):
            try:
                c = ast.literal_eval(s.strip())
            except (ValueError, SyntaxError, TypeError, MemoryError, RecursionError):
                return None
            return c if isinstance(c, (tuple, list)) else None
        for c in (v, "#" + v, literal(v)):
            if c is None:
                continue
            try:
                to_rgba(c)
                return c
            except (ValueError, TypeError):
                pass
            except NotImplementedError:
                return v
    return _v_color(key, v)


def _v_color_or_auto(key, v):
    return v if v == "auto" else _v_color_rc(key, v)


def _v_float(key, v):
    try:
        return float(v)
    except (ValueError, TypeError):
        _bad(key, "Could not convert %r to float" % (v,))


_TRUE = ("t", "y", "yes", "on", "true", "1", 1, True)
_FALSE = ("f", "n", "no", "off", "false", "0", 0, False)


def _to_bool(v):
    s = v.lower() if isinstance(v, str) else v
    if type(s) in (int, bool, str):
        if s in _TRUE and not (type(s) is int and s not in (0, 1)):
            return True
        if s in _FALSE and not (type(s) is int and s not in (0, 1)):
            return False
    return None


def _v_bool(key, v):
    """matplotlib's validate_bool: 't', 'y', 'yes', 'on', 'true', '1' (any case), 1 and True (1.0, numpy.True_)
    are True; 'f', 'n', 'no', 'off', 'false', '0', 0 and False are False; anything else ValueError with its value
    as compared (a string lowered), nothing set; an array's own error, with the key, as matplotlib's RcParams"""
    b = v.lower() if isinstance(v, str) else v
    try:
        if b in ("t", "y", "yes", "on", "true", "1", 1, True):
            return True
        if b in ("f", "n", "no", "off", "false", "0", 0, False):
            return False
    except ValueError as e:  # (an array: NumPy's truth-value error)
        raise ValueError("Key %s: %s" % (key, e)) from None
    except TypeError:  # (an uncomparable value)
        pass
    _bad(key, "Cannot convert %r to bool" % (b,))


def _v_axisbelow(key, v):
    if isinstance(v, str) and v.lower() == "line":
        return "line"
    b = _to_bool(v)
    if b is None:
        _bad(key, '%r cannot be interpreted as True, False, or "line"' % (v,))
    return b


_LINESTYLES = ("-", "--", "-.", ":", "solid", "dashed", "dashdot", "dotted", "None", "none", " ", "")


def _v_linestyle(key, v):
    if isinstance(v, str) and v in _LINESTYLES:
        return v
    # (an (offset, on-off sequence) pair of numbers)
    if isinstance(v, tuple) and len(v) == 2 and isinstance(v[1], (tuple, list)):
        try:
            float(v[0]), [float(x) for x in v[1]]
            return v
        except (ValueError, TypeError):
            pass
    _bad(key, "linestyle %r is not a valid on-off ink sequence." % (v,))


def _v_cycle(key, v):
    # (every colour is checked before rcParams changes, as matplotlib's
    # validator does; a Cycler has at most _CYCLE_MAX)
    if isinstance(v, Cycler):
        for c in v._values:
            if isinstance(c, str) and _re.fullmatch(r"C[0-9]+", c):
                _bad(key, "Cannot put cycle reference (%r) in prop_cycler" % (c,))
            _v_color(key, c)
        return v
    if isinstance(v, str):
        # (matplotlib reads "cycler('color', [...])": the colour list only;
        # the fields are read only as far as the cap)
        m = _re.fullmatch(r"\s*cycler\(\s*(['\"])color\1\s*,\s*\[(.*)\]\s*\)\s*", v, _re.S)
        if m:
            vals = (f.strip().strip("'\"") for f in _fields(m.group(2)) if f.strip())
            try:
                cyc = Cycler("color", vals)
                return _v_cycle(key, cyc)
            except ValueError as e:
                msg = str(e)
                if msg == _TOO_MANY % _CYCLE_MAX:
                    _bad(key, "a cycler string: %s" % msg)  # (not the string itself: it may be any size)
                if msg.startswith("Key %s: " % key):
                    msg = msg[len("Key %s: " % key):]
                _bad(key, "%r is not a valid cycler construction: %s" % (v, msg))
        _bad(key, "Sagebrush reads a cycler string of colours only: %r" % (v,))
    _bad(key, "Object is not a string or Cycler instance: %r" % (v,))


def _v_figsize(key, v):
    if isinstance(v, str):
        v = v.split(",")
    try:
        w, h = v
        return [float(w), float(h)]
    except (ValueError, TypeError):
        _bad(key, "Expected 2 values, not %r" % (v,))


_TITLELOCS = dict.fromkeys(("left", "center", "right"))


def _v_titleloc(key, v):
    # (as matplotlib's validator: equal to one of the three, case and all (a string-like value too), kept as that
    # location's own str, whatever the value's __str__ says; ported from Matplotlib 3.11.1's rcsetup
    # ValidateInStrings, matplotlib License; its dict lookup refuses an unhashable value, a list or an array, with
    # TypeError before any comparison; a ValueError there, a writable memoryview's, is that key's, as any)
    try:
        v in _TITLELOCS
        for loc in _TITLELOCS:
            if v == loc:
                return loc
    except ValueError as e:
        _bad(key, str(e))
    _bad(key, "%r is not a valid value for %s; supported values are ['left', 'center', 'right']" % (v, key))


class MatplotlibDeprecationWarning(DeprecationWarning):
    """matplotlib's warning for what it deprecated"""


_FONTSIZES = ("xx-small", "x-small", "small", "medium", "large", "x-large", "xx-large", "smaller", "larger")


def _v_fontsize(key, v):
    """A font size as matplotlib's validate_fontsize reads it: a name (any case: stored in lower case) or a
    number (a float).  Ported from Matplotlib 3.11.1 (rcsetup.validate_fontsize), Matplotlib License
    (PSF-based)."""
    s = v.lower() if isinstance(v, str) else v
    if s in _FONTSIZES:
        return s
    try:
        # (as CPython's float(): a value's own __float__ first, a subclass of bytes too; then bytes-like values as
        # their ASCII text, b'8' and memoryview(b'8') 8.0)
        if isinstance(s, (bytes, bytearray, memoryview)) and not hasattr(type(s), "__float__"):
            return float(bytes(s).decode("ascii"))
        return float(s)
    except ValueError:
        _bad(key, "%s is not a valid font size. Valid font sizes are %s." % (s, ", ".join(_FONTSIZES)))


# (font_manager's weight_dict; here, so that matplotlib.text loads when a text is made, not with rcParams)
_WEIGHTS = {"ultralight": 100, "light": 200, "normal": 400, "regular": 400, "book": 400, "medium": 500, "roman": 500,
            "semibold": 600, "demibold": 600, "demi": 600, "bold": 700, "heavy": 800, "extra bold": 800, "black": 900}


def _v_fontweight(key, v):
    """A font weight as matplotlib's validate_fontweight reads it: a name (its case kept), or a whole number.  Ported
    from Matplotlib 3.11.1 (rcsetup.validate_fontweight), Matplotlib License (PSF-based)."""
    try:
        return v if v in _WEIGHTS else int(v)
    except (TypeError, ValueError):
        _bad(key, "%s is not a valid font weight." % (v,))


def _v_fontsize_none(key, v):
    """A font size or None (also the string 'None'), as matplotlib's validate_fontsize_None reads
    legend.title_fontsize."""
    if v is None or v == "None":
        return None
    return _v_fontsize(key, v)


_LEGEND_LOC_NAMES = ("best", "upper right", "upper left", "lower left", "lower right", "right", "center left",
                     "center right", "lower center", "upper center", "center")


# (ast.literal_eval of what a legend.loc string can be, which Sagebrush has no ast module for: a number (any base,
# underscores, a sign), True, False or None, or a tuple of them, parenthesized or not, each in any number of
# parentheses; anything else _NOT_LITERAL)
_NOT_LITERAL = object()


def _literal(text):
    import re
    num_int = r"0[xX](?:_?[0-9a-fA-F])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+|[1-9](?:_?[0-9])*|0+(?:_?0)*"
    exp = r"(?:[eE][-+]?[0-9](?:_?[0-9])*)"
    num_float = (r"(?:[0-9](?:_?[0-9])*)?\.[0-9](?:_?[0-9])*%s?|[0-9](?:_?[0-9])*\.%s?|[0-9](?:_?[0-9])*%s"
                 % (exp, exp, exp))

    # the tokens, as Python's tokenizer reads them (literal_eval first strips leading spaces and tabs): whitespace is
    # space, tab and form feed; a newline (\n, \r\n or \r) ends the expression outside parentheses (blank lines and
    # comments may follow) and is skipped inside them; '#' starts a comment to the line's end; a backslash before a
    # newline joins the lines (not as the text's end); a line starting a logical line may not be indented (a form feed
    # resets the column) unless it is blank (only a comment or a newline follows, after joined lines too); at most 200
    # parentheses open (Python's SyntaxError past that); a NUL or a lone surrogate anywhere, a comment too, is refused
    # (CPython's "source code string cannot contain null bytes" and its UTF-8 encoding error)
    if any(c == "\x00" or "\ud800" <= c <= "\udfff" for c in text):
        return _NOT_LITERAL
    text = text.lstrip(" \t")
    word = re.compile(r"(?:[0-9A-Za-z_.]|(?<=[eE])[-+])+")
    toks, depth, i, n, ended, bol, indent = [], 0, 0, len(text), False, True, False
    while i < n:
        c = text[i]
        if bol:
            bol, col = False, 0
            while i < n and text[i] in " \t\f":
                col = 0 if text[i] == "\f" else col + 1
                i += 1
            indent = indent or col > 0
        elif c in " \t\f":
            i += 1
        elif c == "#":
            indent = False
            while i < n and text[i] not in "\r\n":
                i += 1
        elif c == "\\":
            if text.startswith("\r\n", i + 1):
                i += 3
            elif text[i + 1:i + 2] in ("\r", "\n"):
                i += 2
            else:
                return _NOT_LITERAL
            if i == n:
                return _NOT_LITERAL
            bol = ended or not toks
        elif c in "\r\n":
            i += 2 if text.startswith("\r\n", i) else 1
            indent = False
            if not depth:
                ended, bol = bool(toks), True
        else:
            if ended or indent:
                return _NOT_LITERAL
            if c in "(),+-":
                depth += {"(": 1, ")": -1}.get(c, 0)
                if depth < 0 or depth > 200:
                    return _NOT_LITERAL
                toks.append(c)
                i += 1
            else:
                # (a name or a number, ASCII only: the exponent's sign stays in the number)
                m = word.match(text, i)
                if not m:
                    return _NOT_LITERAL
                toks.append(("w", m.group()))
                i = m.end()
    if depth or indent:
        return _NOT_LITERAL

    class Bad(Exception):
        pass

    pos = [0]

    def peek():
        return toks[pos[0]] if pos[0] < len(toks) else None

    def take(t):
        if peek() != t:
            raise Bad
        pos[0] += 1

    def elem():
        # a value and whether it is a number constant (which alone may take a sign: "-(1)" but not "-(-1)",
        # "-(True)" or "-(1,)", as literal_eval); parentheses around one value add nothing
        t = peek()
        if t in ("+", "-"):
            pos[0] += 1
            if peek() in ("+", "-"):
                raise Bad
            v, num = elem()
            if not num:
                raise Bad
            return (-v if t == "-" else v), False
        if t == "(":
            pos[0] += 1
            if peek() == ")":
                pos[0] += 1
                return (), False
            v = items(")")
            take(")")
            return v
        if not isinstance(t, tuple):
            raise Bad
        pos[0] += 1
        w = t[1]
        if w in ("True", "False", "None"):
            return {"True": True, "False": False, "None": None}[w], False
        if re.fullmatch(num_int, w):
            return int(w, 0), True
        if re.fullmatch(num_float, w):
            return float(w.replace("_", "")), True
        raise Bad

    def items(close):
        # one value, or a tuple of values separated by commas (a trailing comma too) up to close
        first = elem()
        if peek() != ",":
            return first
        vals = [first[0]]
        while peek() == ",":
            pos[0] += 1
            if peek() == close:
                break
            vals.append(elem()[0])
        return tuple(vals), False

    try:
        v = items(None)[0]
    except Bad:
        return _NOT_LITERAL
    return v if pos[0] == len(toks) else _NOT_LITERAL


def _v_legend_loc(key, v):
    """rcParams' legend.loc as matplotlib's _validate_legend_loc: a location's name in any case (made lower case), a
    code 0 to 10, a pair of numbers, or a string of a code or a pair; else ValueError, nothing set"""
    from numbers import Real
    if isinstance(v, str):
        if v.lower() in _LEGEND_LOC_NAMES:
            return v.lower()
        # (any other string as matplotlib's ast.literal_eval reads it, kept as it is where that fails)
        lit = _literal(v)
        if lit is not _NOT_LITERAL:
            v = lit
    if isinstance(v, int) and 0 <= v <= 10:
        return v
    if isinstance(v, tuple) and len(v) == 2 and all(isinstance(e, Real) for e in v):
        return v
    raise ValueError("Key %s: %s is not a valid legend location." % (key, v))


def _v_date_converter(key, v):
    if v not in ("auto", "concise"):
        raise ValueError("Key %s: %r is not a valid value for date.converter; supported values are ['auto', 'concise']"
                         % (key, v))
    return v


# (numpy.datetime64's ISO 8601 strings: a year of any number of digits, signed or not; then -MM, -DD, a T or a space
# and HH, :MM, :SS, a fraction, and a time zone Z or +-HH[[:]MM], each part optional in turn)
_DATETIME64 = _re.compile(r"([+-]?[0-9]+)(?:-([0-9][0-9])(?:-([0-9][0-9])(?:[T ]([0-9][0-9])(?::([0-9][0-9])"
                          r"(?::([0-9][0-9])(?:\.[0-9]{0,18})?)?)?)?)?)?")
_DATETIME64_TZ = _re.compile(r"(?:Z|[+-]([0-9][0-9])(?::?([0-9][0-9]))?)?[ \t\n\r\f\v]*")
_ASCII_SPACE = " \t\n\r\f\v"


def _datetime64_ok(v):
    """whether numpy.datetime64(v) parses v, with its warnings: None, a date or a datetime, or a string (bytes as
    ASCII): empty, NaT, today or now (any case), or, after leading ASCII whitespace, an ISO 8601 date (ASCII digits)
    and time with a real day and time, seconds with up to 18 fraction digits (the point alone too), then a time-zone
    offset that is a time and trailing whitespace. Like numpy: NaT (and None, and empty) warn that the generic
    timedelta unit is deprecated; anything after a time (a time zone, or what fails) warns that time zones have no
    representation"""
    import datetime
    if v is None or (isinstance(v, str) and v.lower() in ("", "nat")):
        import warnings
        warnings.warn("The 'generic' unit for NumPy timedelta is deprecated, and will raise an error in the future. "
                      "This includes implicit conversion of bare integers (e.g. `+ 1`).Please use a specific unit "
                      "instead.", DeprecationWarning, stacklevel=4)
        return True
    if isinstance(v, (datetime.date, datetime.datetime)):
        return True
    if isinstance(v, bytes):
        try:
            v = v.decode("ascii")
        except UnicodeDecodeError:
            return False
    if not isinstance(v, str):
        return False
    if v.lower() in ("today", "now"):
        return True
    s = v.lstrip(_ASCII_SPACE)
    m = _DATETIME64.match(s)
    if m is None:
        return False
    rest = s[m.end():]
    y = int(m.group(1))
    mo, d, h, mi, sec = (int(g) if g else None for g in m.groups()[1:])
    oh = om = None
    if rest:
        if h is None:
            return False
        import warnings
        warnings.warn("no explicit representation of timezones available for np.datetime64", UserWarning,
                      stacklevel=4)
        t = _DATETIME64_TZ.fullmatch(rest)
        if t is None:
            return False
        oh, om = (int(g) if g else None for g in t.groups())
    leap = y % 4 == 0 and (y % 100 != 0 or y % 400 == 0)
    days = [31, 29 if leap else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
    return ((mo is None or 1 <= mo <= 12) and (d is None or 1 <= d <= days[mo - 1])
            and (h is None or h <= 23) and (mi is None or mi <= 59) and (sec is None or sec <= 59)
            and (oh is None or oh <= 23) and (om is None or om <= 59))


def _v_date_epoch(key, v):
    """matplotlib's _validate_date: what numpy.datetime64 parses, kept as given"""
    if not _datetime64_ok(v):
        raise ValueError("Key %s: %r should be a string that can be parsed by numpy.datetime64" % (key, v))
    return v


def _v_labelcolor(key, v):
    return v if isinstance(v, str) and v == "inherit" else _v_color_rc(key, v)


def _v_tickdir(key, v):
    if not (isinstance(v, str) and v in ("out", "in", "inout")):
        raise ValueError("Key %s: %r is not a valid value for %s; supported values are ['out', 'in', 'inout']" % (key, v, key))
    return v


_VALIDATE = {
    "font.weight": _v_fontweight, "axes.titleweight": _v_fontweight, "axes.labelweight": _v_fontweight,
    "figure.titleweight": _v_fontweight, "figure.labelweight": _v_fontweight,
    "date.converter": _v_date_converter, "date.epoch": _v_date_epoch,
    "legend.fontsize": _v_fontsize, "legend.loc": _v_legend_loc, "legend.title_fontsize": _v_fontsize_none,
    "axes.facecolor": _v_color, "axes.edgecolor": _v_color, "axes.labelcolor": _v_color,
    "axes.titlecolor": _v_color_or_auto, "text.color": _v_color, "xtick.color": _v_color,
    "ytick.color": _v_color, "grid.color": _v_color, "figure.facecolor": _v_color,
    "axes.linewidth": _v_float, "lines.linewidth": _v_float, "grid.linewidth": _v_float, "grid.alpha": _v_float,
    "axes.grid": _v_bool, "axes.axisbelow": _v_axisbelow, "grid.linestyle": _v_linestyle,
    "axes.prop_cycle": _v_cycle, "figure.figsize": _v_figsize, "axes.titlelocation": _v_titleloc,
    **{a + "tick.labelcolor": _v_labelcolor for a in "xy"}, **{a + "tick.direction": _v_tickdir for a in "xy"},
    **{"%stick.%s.%s" % (a, k, n): _v_float for a in "xy" for k in ("major", "minor") for n in ("size", "width", "pad")},
    "patch.edgecolor": _v_color_rc, "patch.force_edgecolor": _v_bool, "patch.linewidth": _v_float,
}

# the keys Sagebrush draws from (the others are kept, and a style that sets
# them says so)
# (axes.titlelocation is validated but not drawn: a title is drawn centered, and a style that sets it says so)
# (the patch keys are drawn for matplotlib.patches shapes only, not bars yet: a style that sets them still says so)
_DRAWN = (frozenset(_VALIDATE) - {"axes.titlelocation", "date.converter", "date.epoch", "patch.edgecolor",
                                  "patch.force_edgecolor", "patch.linewidth"}) | {
    "font.size", "xtick.labelsize", "axes.labelsize", "axes.titlesize", "figure.dpi",
    "lines.markersize", "scatter.edgecolors", "savefig.bbox", "savefig.format", "savefig.transparent", "savefig.facecolor", "savefig.dpi", "savefig.pad_inches",
    "patch.facecolor",
}

_DEFAULTS = []


def _defaults():
    """matplotlib's defaults, read on first use (not at engine startup)"""
    if not _DEFAULTS:
        import json
        from matplotlib import _rckeys
        d = json.loads(_rckeys.DEFAULTS_JSON)
        for k in _rckeys.TUPLES:
            d[k] = tuple(d[k])
        for k in _rckeys.ITEM_TUPLES:
            d[k] = [tuple(v) if isinstance(v, list) else v for v in d[k]]
        d["backend"] = get_backend()
        d["axes.prop_cycle"] = Cycler("color", d["axes.prop_cycle"])
        _DEFAULTS.append(d)
    return _DEFAULTS[0]


rcParams = RcParams()
dict.update(rcParams, _defaults())
rcParamsDefault = RcParams(_defaults())
rcParamsOrig = RcParams(_defaults())

# (rc()'s short names, as matplotlib's)
_RC_ALIASES = {"lw": "linewidth", "ls": "linestyle", "c": "color", "fc": "facecolor", "ec": "edgecolor",
               "mew": "markeredgewidth", "aa": "antialiased"}


def rc(group, **kw):
    """rc('lines', lw=2): rcParams['lines.linewidth'] = 2, for each group given."""
    for g in ((group,) if isinstance(group, str) else group):
        for name, value in kw.items():
            key = "%s.%s" % (g, _RC_ALIASES.get(name, name))
            if key not in _defaults():
                raise KeyError('Unrecognized key "%s" for group "%s" and name "%s"' % (key, g, name))
            rcParams[key] = value


def rcdefaults():
    """Every rc parameter back to its default."""
    dict.clear(rcParams)
    dict.update(rcParams, _defaults())


class _RcContext:
    def __init__(self, rc):
        self._rc = rc

    def __enter__(self):
        self._orig = dict(rcParams)
        try:
            if self._rc:
                rcParams.update(self._rc)
        except BaseException:
            self.__exit__(None, None, None)
            raise
        return self

    def __exit__(self, *exc):
        dict.clear(rcParams)
        dict.update(rcParams, self._orig)
        return False

    def __call__(self, f):  # (as a decorator, as matplotlib's)
        def wrapped(*a, **k):
            with _RcContext(self._rc):
                return f(*a, **k)
        return wrapped


def rc_context(rc=None, fname=None):
    """A with-block in which the given rc parameters apply, restored after it
    exactly as they were (even after an exception)."""
    if fname is not None:
        raise NotImplementedError("rc_context(fname=...): Sagebrush reads no matplotlibrc files")
    return _RcContext(rc)


def __getattr__(name):
    # (matplotlib.colormaps, the registry of colormaps by name, made when
    # first used)
    if name == "colormaps":
        from matplotlib.cm import _colormaps
        return _colormaps
    # (the modules matplotlib's pyplot imports, as attributes of the package: networkx subclasses mpl.text.Text;
    # each imported when first read, so a start that only imports pyplot doesn't load it)
    if name in ("text", "patches", "lines", "collections", "axes", "figure", "gridspec", "image", "legend", "cm",
                "container", "path", "table", "transforms"):
        return __import__("matplotlib." + name, None, None, ["*"])
    msg = "module 'matplotlib' has no attribute %r" % name
    raise _missing(msg, name, __name__)


try:
    __import__("_not_yet").install(__name__, "animation", "axes", "cm", "collections", "figure", "gridspec", "image", "legend", "lines", "patches", "pyplot", "text", "transforms", "style")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
