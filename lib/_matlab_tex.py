"""MATLAB's TeX markup: the default Interpreter ('tex') of titles, subtitles,
axis labels, legends, text and tick labels, as MATLAB's documentation of the
Text properties describes it (its "TeX Markup" table):

- ^ and _: a superscript or subscript of the next character, or of the
  characters within the curly braces;
- \\bf, \\it, \\sl (oblique: drawn italic) and \\rm, and \\fontname{name},
  \\fontsize{points}, \\color{name} and \\color[rgb]{r,g,b}: modifiers, in
  effect until the end of the text (or of the braces they are in: braces
  group, as in TeX and in Octave).  The three values of [rgb] have commas or
  spaces between them, and a letter right after \\bf, \\it, \\sl or \\rm is
  text (\\itv is an italic v): the documentation's examples have both;
- the documented special characters (\\alpha, \\leq, \\infty, ...);
- a backslash before a markup character (\\ { } _ ^) shows the character.

Anything else after a backslash, a ^ or _ with nothing to raise or lower,
unbalanced braces, and the \\color names whose colors the documentation does
not give (gray, darkGreen, orange, lightBlue) are errors, never drawn as
text.  walk() interprets a string once; svg(), plain() and runs() are its
renderings: SVG tspans (the shim's markup hook for MATLAB's figures), the
text alone (for widths and descriptions), and the runs of the 3-D viewer's
scenes.

latex() translates the Interpreter 'latex' into the same markup: a set of
LaTeX's mathematics that text can show, anything else an error."""

import math

import _matlab as _m

# the documentation's table of special characters
SYMBOLS = {
    "alpha": "\u03b1", "angle": "\u2220", "ast": "*", "beta": "\u03b2", "gamma": "\u03b3", "delta": "\u03b4",
    "epsilon": "\u03f5", "zeta": "\u03b6", "eta": "\u03b7", "theta": "\u03b8", "vartheta": "\u03d1",
    "iota": "\u03b9", "kappa": "\u03ba", "lambda": "\u03bb", "mu": "\u03bc", "nu": "\u03bd", "xi": "\u03be",
    "pi": "\u03c0", "rho": "\u03c1", "sigma": "\u03c3", "varsigma": "\u03c2", "tau": "\u03c4",
    "equiv": "\u2261", "Im": "\u2111", "otimes": "\u2297", "cap": "\u2229", "supset": "\u2283",
    "int": "\u222b", "rfloor": "\u230b", "lfloor": "\u230a", "perp": "\u22a5", "wedge": "\u2227",
    "rceil": "\u2309", "vee": "\u2228", "upsilon": "\u03c5", "phi": "\u03d5", "chi": "\u03c7",
    "psi": "\u03c8", "omega": "\u03c9", "Gamma": "\u0393", "Delta": "\u0394", "Theta": "\u0398",
    "Lambda": "\u039b", "Xi": "\u039e", "Pi": "\u03a0", "Sigma": "\u03a3", "Upsilon": "\u03d2",
    "Phi": "\u03a6", "Psi": "\u03a8", "Omega": "\u03a9", "forall": "\u2200", "exists": "\u2203",
    "ni": "\u220b", "cong": "\u2245", "approx": "\u2248", "Re": "\u211c", "oplus": "\u2295",
    "cup": "\u222a", "subseteq": "\u2286", "in": "\u2208", "lceil": "\u2308", "cdot": "\u00b7",
    "neg": "\u00ac", "times": "\u00d7", "surd": "\u221a", "varpi": "\u03d6", "rangle": "\u232a",
    "langle": "\u2329", "sim": "~", "leq": "\u2264", "infty": "\u221e", "clubsuit": "\u2663",
    "diamondsuit": "\u2666", "heartsuit": "\u2665", "spadesuit": "\u2660", "leftrightarrow": "\u2194",
    "leftarrow": "\u2190", "Leftarrow": "\u21d0", "uparrow": "\u2191", "rightarrow": "\u2192",
    "Rightarrow": "\u21d2", "downarrow": "\u2193", "circ": "\u00ba", "pm": "\u00b1", "geq": "\u2265",
    "propto": "\u221d", "partial": "\u2202", "bullet": "\u2022", "div": "\u00f7", "neq": "\u2260",
    "aleph": "\u2135", "wp": "\u2118", "oslash": "\u2205", "supseteq": "\u2287", "subset": "\u2282",
    "o": "\u03bf", "nabla": "\u2207", "ldots": "\u2026", "prime": "\u2032", "0": "\u2205",
    "mid": "|", "copyright": "\u00a9",
}
# \color's names, with the colors the documentation's color table gives them
COLORS = {"red": "#ff0000", "green": "#00ff00", "yellow": "#ffff00", "magenta": "#ff00ff",
          "blue": "#0000ff", "black": "#000000", "white": "#ffffff"}
# \color's other documented names: their colors are not documented
UNDOCUMENTED_COLORS = ("gray", "darkGreen", "orange", "lightBlue")
MODIFIERS = ("bf", "it", "sl", "rm", "fontname", "fontsize", "color")
FONT_STYLES = ("bf", "it", "sl", "rm")  # (the modifiers without an argument)
ESCAPES = "\\{}_^"
PT = 100 / 72  # (pixels a point, as the shim's font sizes)
SUP, SUB, SCRIPT = 0.385, -0.245, 0.7  # (a script's rise, of its parent's size; its size)
# latex()'s fractions, FRAC{numerator}OVER{denominator}: Unicode noncharacters, reserved for a program's internal use
FRAC, OVER = "\ufdd0", "\ufdd1"
FRACTION = (0.44, -0.33)  # (the numerator's rise, the denominator's, at a script's size; Sagebrush's choice)


def _err(s, why):
    raise _m._err("TeX markup in '%s': %s" % (s, why))


def walk(s, emit, size):
    """interpret s; emit(text, state) for each run of text in one state:
    {size (px), rise (px, up), bold, italic (True, False or None: as the
    text's own), color (#rrggbb or None), font (or None), stack}.  stack is
    the scripts the run is in, outermost first, as (id, part): a subscript
    and a superscript on the same base, one right after the other (x_1^2,
    x^2_1), are one id, parts 0 and 1, drawn at the same place (stacked, as
    Octave draws them); any other script is an id of its own, part 0.  A
    fraction (latex()'s) is one id too: numerator, denominator and bar are
    its parts 0, 1 and 2"""
    s = str(s)
    n = len(s)
    st = {"size": float(size), "rise": 0.0, "bold": None, "italic": None, "color": None, "font": None, "stack": ()}
    stack = []  # (state, the script it closes or None) at each open brace
    buf = []
    pending = []  # scripts of one character or symbol: (state to restore, script)
    ids = [0]
    last = [None]  # the script that ended last: (where, kind, id, level)

    def flush():
        if buf:
            emit("".join(buf), dict(st))
            buf.clear()

    def arg(i, what):
        # {...} after a modifier: its text, and where the markup goes on
        if i >= n or s[i] != "{":
            _err(s, "\\%s needs its argument in braces" % what)
        j = s.find("}", i)
        if j < 0:
            _err(s, "\\%s's argument has no closing brace" % what)
        return s[i + 1:j], j + 1

    def script(kind, at):
        # a superscript or subscript: smaller, raised or lowered; the other
        # kind's partner when that one ended just here, on the same base
        flush()
        level = (len(stack), len(pending))
        prev = last[0]
        if prev and prev[0] == at and prev[1] != kind and prev[3] == level:
            sid, part = prev[2], 1
        else:
            ids[0] += 1
            sid, part = ids[0], 0
        old = dict(st)
        st["rise"] += (SUP if kind == "^" else SUB) * st["size"]
        st["size"] *= SCRIPT
        st["stack"] = old["stack"] + ((sid, part),)
        return old, (kind, sid, level)

    def end_char_script():
        # (after the one character or symbol a script raised)
        while pending:
            flush()
            old, info = pending.pop()
            st.clear()
            st.update(old)
            last[0] = (i, info[0], info[1], info[2])

    i = 0
    while i < n:
        c = s[i]
        if c == "\\":
            if i + 1 >= n:
                _err(s, "a backslash at the end")
            d = s[i + 1]
            if d in ESCAPES:
                buf.append(d)
                i += 2
                end_char_script()
                continue
            j = i + 1
            while j < n and (s[j].isalpha() and s[j].isascii()):
                j += 1
            name = s[i + 1:j] if j > i + 1 else (d if d == "0" else "")
            if name == "0":
                j = i + 2
            if not name:
                _err(s, "\\%s is not TeX markup (to show a backslash, write \\\\)" % d)
            if name in SYMBOLS:
                buf.append(SYMBOLS[name])
                i = j
                end_char_script()
                continue
            if name not in MODIFIERS and name[:2] in FONT_STYLES:
                # (letters joined to it: \itv is \it, then v)
                name, j = name[:2], i + 3
            if name not in MODIFIERS:
                _err(s, "\\%s is not supported (MATLAB's documented TeX markup only)" % name)
            if pending:
                _err(s, "\\%s cannot be the one character of a superscript or subscript" % name)
            flush()
            if name == "bf":
                st["bold"] = True
            elif name in ("it", "sl"):
                st["italic"] = True
            elif name == "rm":
                st["bold"], st["italic"] = False, False
            elif name == "fontname":
                v, j = arg(j, name)
                v = v.strip()
                if not is_font(v):
                    _err(s, "\\fontname{%s}: not a font name" % v)
                st["font"] = v
            elif name == "fontsize":
                v, j = arg(j, name)
                try:
                    pt = float(v)
                except ValueError:
                    pt = float("nan")
                if not (math.isfinite(pt) and 0 < pt <= 1000):
                    _err(s, "\\fontsize{%s}: not a size in points" % v)
                st["size"] = pt * PT
            else:  # color
                if j < n and s[j] == "[":
                    k = s.find("]", j)
                    if k < 0 or s[j + 1:k] != "rgb":
                        _err(s, "\\color[...]: only [rgb] is documented")
                    v, j = arg(k + 1, "color[rgb]")
                    try:
                        rgb = [float(t) for t in (v.split(",") if "," in v else v.split())]
                    except ValueError:
                        rgb = []
                    if len(rgb) != 3 or not all(0 <= t <= 1 for t in rgb):
                        _err(s, "\\color[rgb]{%s}: not three values from 0 to 1" % v)
                    st["color"] = "#%02x%02x%02x" % tuple(int(round(t * 255)) for t in rgb)
                else:
                    v, j = arg(j, name)
                    if v in COLORS:
                        st["color"] = COLORS[v]
                    elif v in UNDOCUMENTED_COLORS:
                        _err(s, "\\color{%s} is not supported (its color is not documented): use \\color[rgb]{r,g,b}" % v)
                    else:
                        _err(s, "\\color{%s}: not one of the documented color names" % v)
            i = j
        elif c in "^_":
            if i + 1 >= n:
                _err(s, "%s with nothing after it" % c)
            old, info = script(c, i)
            if s[i + 1] == "{":
                stack.append((old, info))
                i += 2
            else:
                pending.append((old, info))
                i += 1
                if s[i] in "{}^_":
                    _err(s, "%s%s: a superscript or subscript of a markup character" % (c, s[i]))
                if s[i] != "\\":
                    buf.append(s[i])
                    i += 1
                    end_char_script()
        elif c in (FRAC, OVER) and s[i + 1:i + 2] == "{" and (c == FRAC or last[0] and last[0][:2] == (i, FRAC)):
            flush()
            if c == OVER:
                sid, part = last[0][2], 1
            else:
                ids[0] += 1
                sid, part = ids[0], 0
            stack.append((dict(st), (c, sid, None)))
            st["rise"] += FRACTION[part] * st["size"]
            st["size"] *= SCRIPT
            st["stack"] = st["stack"] + ((sid, part),)
            i += 2
        elif c == "{":
            flush()
            stack.append((dict(st), None))
            i += 1
        elif c == "}":
            if not stack:
                _err(s, "a closing brace with no opening one")
            flush()
            old, info = stack.pop()
            st.clear()
            st.update(old)
            i += 1
            if info and info[0] == OVER:
                # (the bar: a dash, drawn as long as the fraction is wide)
                emit("\u2014", dict(st, stack=st["stack"] + ((info[1], 2),)))
            elif info:
                last[0] = (i, info[0], info[1], info[2])
            end_char_script()
        else:
            buf.append(c)
            i += 1
            end_char_script()
    if stack:
        _err(s, "an opening brace with no closing one")
    flush()


def is_font(v):
    """whether v can be a \\fontname"""
    return 0 < len(v) <= 64 and all(ch.isalnum() or ch in " -_" for ch in v)


def check(s):
    """raise an error if s is not MATLAB's documented TeX markup"""
    walk(s, lambda t, st: None, 10.0)


def literal(s):
    """s shown as it is (Interpreter 'none'), as TeX markup: its markup characters escaped"""
    return "".join("\\" + c if c in ESCAPES else c for c in str(s))


def plain(s):
    """s's text alone (for widths and descriptions); a fraction as (a)/(b)"""
    items = []
    walk(s, lambda t, st: items.append((t, st)), 10.0)
    bars = {st["stack"][-1][0] for t, st in items if st["stack"] and st["stack"][-1][1] == 2}
    out = []
    was = None
    for t, st in items:
        now = next((g for g in st["stack"] if g[0] in bars), None)
        if now != was and now:
            out.append(("(", ")/(", ")")[now[1]])
        if not (now and now[1] == 2):
            out.append(t)
        was = now
    return "".join(out)


def _esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def _num(v):
    return ("%.2f" % v).rstrip("0").rstrip(".") or "0"


# a character's width, of its font size: Sagebrush's own rough classes, for
# the advances of stacked scripts (their exact length is set, below)
_NARROW, _SEMI, _WIDE = set("ijl!'.,:;|I`"), set('ftr()[]{}-/ "'), set("mwMW%@")


# (and the spaces of latex())
_SPACES = {"\u2002": 0.5, "\u2003": 1.0, "\u2004": 0.33, "\u2005": 0.25, "\u2009": 0.17}


def _char_em(c):
    if c in _SPACES:
        return _SPACES[c]
    if c in _NARROW:
        return 0.25
    if c in _SEMI:
        return 0.33
    if c in _WIDE:
        return 0.85
    if c.isascii() and c.isupper():
        return 0.68
    if c.isdigit():
        return 0.55
    return 0.52 if c.isascii() else 0.6


def svg(s, size):
    """s as SVG tspans, in a <text> of font size size (px).  A stacked
    pair's two scripts start at the same place and the text after goes on
    from the wider: SVG text cannot be measured where it is made, so each
    run of a pair is given its length (textLength, with lengthAdjust
    spacingAndGlyphs: an estimate from _char_em, its glyphs fitted to it),
    which makes the advances exact; the second script goes back by the
    first's length, and the text after forward by the difference.  A
    fraction's numerator and denominator are centred over its width"""
    items = []
    walk(s, lambda t, st: items.append((t, st)), size)
    paired = {sid for t, st in items for sid, part in st["stack"] if part}
    paths = [tuple((sid, part) for sid, part in st["stack"] if sid in paired) for t, st in items]
    est = [sum(_char_em(c) for c in t) * st["size"] for t, st in items]
    widths = {}  # pair id -> the length of each part (a script; a fraction's numerator, denominator and bar)
    starts = {}  # pair id -> where each part starts

    def width(idx, level):
        # (a run of items: plain ones' lengths, a pair's the wider of its two)
        w, k = 0.0, 0
        while k < len(idx):
            p = paths[idx[k]]
            if len(p) <= level:
                w += est[idx[k]]
                k += 1
                continue
            sid, parts = p[level][0], ([], [], [])
            while k < len(idx) and len(paths[idx[k]]) > level and paths[idx[k]][level][0] == sid:
                parts[paths[idx[k]][level][1]].append(idx[k])
                k += 1
            w0, w1, w2 = width(parts[0], level + 1), width(parts[1], level + 1), 0.0
            starts[sid] = (0.0, 0.0, 0.0)
            for b in parts[2]:
                w2 = est[b] = max(w0, w1) + 0.15 * items[b][1]["size"]
                starts[sid] = ((w2 - w0) / 2, (w2 - w1) / 2, 0.0)
            widths[sid] = (w0, w1, w2)
            w += max(widths[sid])
        return w
    width(list(range(len(items))), 0)
    out = []
    at = 0.0
    for i, (t, st) in enumerate(items):
        prev, cur = paths[i - 1] if i else (), paths[i]
        was, now = dict(prev), dict(cur)
        dx = 0.0
        for sid, part in reversed(prev):
            if sid not in now:
                # (after a pair: on from its widest part)
                dx += max(widths[sid]) - starts[sid][part] - widths[sid][part]
        for sid, part in cur:
            if was.get(sid) != part:
                # (a pair's next part: back to where it starts)
                q = was.get(sid)
                dx += starts[sid][part] - (starts[sid][q] + widths[sid][q] if q is not None else 0.0)
        a = []
        if abs(dx) > 1e-6:
            a.append('dx="%s"' % _num(dx))
        if abs(st["size"] - size) > 1e-6:
            a.append('font-size="%s"' % _num(st["size"]))
        if abs(st["rise"] - at) > 1e-6:
            a.append('dy="%s"' % _num(at - st["rise"]))  # (SVG's y is down)
            at = st["rise"]
        if cur:
            a.append('textLength="%s" lengthAdjust="spacingAndGlyphs"' % _num(est[i]))
        if st["bold"] is not None:
            a.append('font-weight="%s"' % ("bold" if st["bold"] else "normal"))
        if st["italic"] is not None:
            a.append('font-style="%s"' % ("italic" if st["italic"] else "normal"))
        if st["color"]:
            a.append('fill="%s"' % st["color"])
        if st["font"]:
            a.append('font-family="%s"' % _esc(st["font"]))
        out.append("<tspan %s>%s</tspan>" % (" ".join(a), _esc(t)) if a else _esc(t))
    return "".join(out)


def runs(s, base):
    """s for the 3-D viewer's scene: its text when it has no markup's effect,
    else runs {t: text, s: size and r: rise (of the text's own size, base
    pixels in the viewer: a \\fontsize's points become pixels as in the SVG),
    b, i, c: #rrggbb, f: font, j: the stacked pairs it is in, [id, part]}
    (a fraction, part 2 its bar, is not for the viewer: _matlab_plot's
    _scene_within leaves such a figure its SVG)"""
    items = []
    walk(s, lambda t, st: items.append((t, st)), float(base))
    paired = {sid for t, st in items for sid, part in st["stack"] if part}
    out = []

    def emit(t, st):
        r = {"t": t}
        if abs(st["size"] - base) > 1e-9:
            r["s"] = round(st["size"] / base, 4)
        if abs(st["rise"]) > 1e-9:
            r["r"] = round(st["rise"] / base, 4)
        j = [[sid, part] for sid, part in st["stack"] if sid in paired]
        if j:
            r["j"] = j
        for k, key in (("bold", "b"), ("italic", "i")):
            if st[k] is not None:
                r[key] = st[k]
        if st["color"]:
            r["c"] = st["color"]
        if st["font"]:
            r["f"] = st["font"]
        out.append(r)
    for t, st in items:
        emit(t, st)
    if all(len(r) == 1 for r in out):
        return "".join(r["t"] for r in out)
    return out


# ---- the Interpreter 'latex'
#
# LaTeX's own rules: text outside $...$ is text (upright), $...$ is
# mathematics (letters and lowercase Greek italic, spaces ignored, the space
# between two symbols from their classes).  $$...$$ is drawn as $...$ is, at
# the size that fits a label's line (its fractions and integral signs smaller
# than LaTeX's).  What text in one line can't show as LaTeX does (roots,
# matrices, limits above and below, large delimiters, ...) is an error.

_RM, _IT = (False, False), (False, True)  # (bold, italic)
_LOWER = ("alpha beta gamma delta epsilon zeta eta theta vartheta iota kappa lambda mu nu xi pi varpi rho sigma "
          "varsigma tau upsilon phi chi psi omega").split()
_UPPER = "Gamma Delta Theta Lambda Xi Pi Sigma Upsilon Phi Psi Omega".split()
GREEK = dict([(k, SYMBOLS[k]) for k in _LOWER], varepsilon="\u03b5", varrho="\u03f1", varphi="\u03c6")
# (LaTeX's symbols by their class: ordinary, operator, binary, relation, opening, closing, punctuation, inner)
LATEX = {
    "ord": {"infty": "\u221e", "partial": "\u2202", "nabla": "\u2207", "forall": "\u2200", "exists": "\u2203", "neg": "\u00ac",
            "lnot": "\u00ac", "emptyset": "\u2205", "aleph": "\u2135", "wp": "\u2118", "Re": "\u211c", "Im": "\u2111",
            "ell": "\u2113", "hbar": "\u210f", "imath": "\u0131", "angle": "\u2220", "top": "\u22a4", "bot": "\u22a5",
            "triangle": "\u25b3", "vert": "|", "Vert": "\u2016", "|": "\u2016", "backslash": "\\", "clubsuit": "\u2663",
            "diamondsuit": "\u2662", "heartsuit": "\u2661", "spadesuit": "\u2660", "$": "$", "%": "%", "&": "&", "#": "#", "_": "_"},
    "op": {"int": "\u222b", "oint": "\u222e", "sum": "\u2211", "prod": "\u220f"},
    "bin": {"pm": "\u00b1", "mp": "\u2213", "times": "\u00d7", "div": "\u00f7", "cdot": "\u22c5", "ast": "\u2217", "star": "\u22c6",
            "circ": "\u2218", "bullet": "\u2219", "cap": "\u2229", "cup": "\u222a", "wedge": "\u2227", "land": "\u2227", "vee": "\u2228",
            "lor": "\u2228", "oplus": "\u2295", "ominus": "\u2296", "otimes": "\u2297", "oslash": "\u2298", "odot": "\u2299",
            "setminus": "\u2216"},
    "rel": {"leq": "\u2264", "le": "\u2264", "geq": "\u2265", "ge": "\u2265", "neq": "\u2260", "ne": "\u2260", "ll": "\u226a",
            "gg": "\u226b", "equiv": "\u2261", "approx": "\u2248", "cong": "\u2245", "sim": "\u223c", "simeq": "\u2243",
            "propto": "\u221d", "in": "\u2208", "notin": "\u2209", "ni": "\u220b", "subset": "\u2282", "supset": "\u2283",
            "subseteq": "\u2286", "supseteq": "\u2287", "perp": "\u22a5", "parallel": "\u2225", "mid": "\u2223",
            "leftarrow": "\u2190", "gets": "\u2190", "rightarrow": "\u2192", "to": "\u2192", "leftrightarrow": "\u2194",
            "Leftarrow": "\u21d0", "Rightarrow": "\u21d2", "Leftrightarrow": "\u21d4", "uparrow": "\u2191", "downarrow": "\u2193",
            "mapsto": "\u21a6"},
    "open": {"{": "{", "lbrace": "{", "langle": "\u27e8", "lfloor": "\u230a", "lceil": "\u2308"},
    "close": {"}": "}", "rbrace": "}", "rangle": "\u27e9", "rfloor": "\u230b", "rceil": "\u2309"},
    "punct": {"colon": ":"},
    "inner": {"ldots": "\u2026", "dots": "\u2026", "cdots": "\u22ef"},
}
_CLASS = {name: (cls, ch) for cls, names in LATEX.items() for name, ch in names.items()}
_CHARS = dict([(c, ("ord", c)) for c in "0123456789./|@"] + [(c, ("open", c)) for c in "(["] + [(c, ("close", c)) for c in ")]!?"]
              + [(c, ("punct", c)) for c in ",;"] + [(c, ("rel", c)) for c in "=<>:"],
              **{"+": ("bin", "+"), "-": ("bin", "\u2212"), "*": ("bin", "\u2217")})
FUNCTIONS = dict([(k, k) for k in ("arccos arcsin arctan arg cos cosh cot coth csc deg det dim exp gcd hom inf ker lg lim ln log "
                                   "max min Pr sec sin sinh sup tan tanh").split()], liminf="lim\u2009inf", limsup="lim\u2009sup")
# (operators whose scripts LaTeX sets above and below in display style)
_LIMITS = ("sum", "prod", "det", "gcd", "inf", "lim", "liminf", "limsup", "max", "min", "Pr", "sup")
ACCENTS = {"hat": "\u0302", "check": "\u030c", "tilde": "\u0303", "acute": "\u0301", "grave": "\u0300", "dot": "\u0307",
           "ddot": "\u0308", "breve": "\u0306", "bar": "\u0304", "vec": "\u20d7"}
_GAPS = {",": "\u2009", "thinspace": "\u2009", ":": "\u2005", ">": "\u2005", ";": "\u2004", " ": "\u00a0", "enspace": "\u2002",
         "quad": "\u2003", "qquad": "\u2003\u2003"}
_BB = {"C": "\u2102", "H": "\u210d", "N": "\u2115", "P": "\u2119", "Q": "\u211a", "R": "\u211d", "Z": "\u2124"}
_TEXT_CHARS = {"%": "%", "$": "$", "&": "&", "#": "#", "_": "_", "{": "{", "}": "}", "ldots": "\u2026", "dots": "\u2026",
               "copyright": "\u00a9", "S": "\u00a7", "P": "\u00b6", "dag": "\u2020", "ddag": "\u2021"}
# (a line's quotes and dashes, the longest first)
_LIGATURES = (("---", "\u2014"), ("--", "\u2013"), ("``", "\u201c"), ("''", "\u201d"), ("?`", "\u00bf"), ("!`", "\u00a1"),
              ("`", "\u2018"), ("'", "\u2019"))
_ORDER = ("ord", "op", "bin", "rel", "open", "close", "punct", "inner")
# TeX's spaces between two classes (left: the row, right: the column): 1 thin, 2 medium, 3 thick; negative: none in a script
_BETWEEN = {"ord": (0, 1, -2, -3, 0, 0, 0, -1), "op": (1, 1, 0, -3, 0, 0, 0, -1), "bin": (-2, -2, 0, 0, -2, 0, 0, -2),
            "rel": (-3, -3, 0, 0, -3, 0, 0, -3), "open": (0,) * 8, "close": (0, 1, -2, -3, 0, 0, 0, -1),
            "punct": (-1, -1, 0, -1, -1, -1, -1, -1), "inner": (-1, 1, -2, -3, -1, 0, -1, -1)}


class _Latex:
    """one line of LaTeX, translated: its parts are lists of pieces, (text, bold, italic) or markup"""

    def __init__(self, s):
        self.s = s

    def err(self, why):
        raise _m._err("LaTeX markup in '%s': %s" % (self.s, why))

    def no(self, what):
        self.err("%s is not supported in Sagebrush" % what)

    def token(self, t, i):
        """the character or \\command at i, and where the next begins"""
        if t[i] != "\\":
            return t[i], i + 1
        j = i + 1
        while j < len(t) and t[j].isascii() and t[j].isalpha():
            j += 1
        if j == i + 1:
            if j >= len(t):
                self.err("a backslash at the end")
            return t[i:i + 2], i + 2
        k = j
        while k < len(t) and t[k] == " ":
            k += 1
        return t[i:j], k

    def group(self, t, i):
        """the text in the braces that open at i, and where they end"""
        depth, j = 0, i
        while j < len(t):
            if t[j] == "\\":
                j += 1
            elif t[j] == "{":
                depth += 1
            elif t[j] == "}":
                depth -= 1
                if not depth:
                    return t[i + 1:j], j + 1
            j += 1
        self.err("an opening brace with no closing one")

    def arg(self, t, i, what):
        """the argument at i: a group's text, or one character or symbol"""
        while i < len(t) and t[i] == " ":
            i += 1
        if i >= len(t) or t[i] in "}^_&$":
            self.err("%s needs its argument" % what)
        if t[i] == "{":
            return self.group(t, i)
        a, j = self.token(t, i)
        if a[0] == "\\" and a[1:] not in _CLASS and a[1:] not in GREEK and a[1:] not in _UPPER and a[1:] != "prime":
            self.err("%s needs its argument in braces" % what)
        return a, j

    def join(self, pieces):
        """pieces as TeX markup, neighbours of one style together"""
        out, k = [], 0
        while k < len(pieces):
            if isinstance(pieces[k], str):
                out.append(pieces[k])
                k += 1
                continue
            style, t = pieces[k][1:], ""
            while k < len(pieces) and not isinstance(pieces[k], str) and pieces[k][1:] == style:
                t += pieces[k][0]
                k += 1
            t = literal(t)
            out.append("{%s%s{}%s}" % ("\\bf" * style[0], "\\it" * style[1], t) if any(style) else t)
        return "".join(out)

    def text(self, t, style, math=True):
        """text outside of mathematics"""
        out, i = [], 0
        put = lambda c: out.append((c,) + style)
        while i < len(t):
            c = t[i]
            lig = next((l for l in _LIGATURES if t.startswith(l[0], i)), None)
            if lig:
                put(lig[1])
                i += len(lig[0])
            elif c == " ":
                while i < len(t) and t[i] == " ":
                    i += 1
                put(" ")
            elif c == "~":
                put("\u00a0")
                i += 1
            elif c == "$":
                if not math:
                    self.no("$ inside a text command of mathematics")
                if t[i + 1:i + 2] == "$":
                    self.no("$$ with other text on its line, or with nothing between")
                j, depth = i + 1, 0
                while j < len(t) and (t[j] != "$" or depth):
                    if t[j] == "$":
                        self.no("a $ in the braces of mathematics")
                    depth += {"{": 1, "}": -1}.get(t[j], 0)
                    if depth < 0:
                        self.err("a closing brace with no opening one")
                    j += 2 if t[j] == "\\" else 1
                if j >= len(t):
                    self.err("a $ with no closing one")
                out += self.math(t[i + 1:j], None, 0, style)
                i = j + 1
            elif c == "{":
                a, i = self.group(t, i)
                out += self.text(a, style, math)
            elif c == "}":
                self.err("a closing brace with no opening one")
            elif c == "\\":
                a, i = self.token(t, i)
                a = a[1:]
                if a in _TEXT_CHARS:
                    put(_TEXT_CHARS[a])
                elif a in _GAPS and a not in (":", ">", ";"):
                    put(_GAPS[a])
                elif a in ("bf", "it", "rm"):
                    style = (a == "bf", a == "it")
                elif a in ("textbf", "textit", "textrm", "textnormal"):
                    v, i = self.arg(t, i, "\\" + a)
                    out += self.text(v, {"textbf": (True, style[1]), "textit": (style[0], True), "textrm": style}.get(a, _RM), math)
                elif a in _CLASS or a in GREEK or a in _UPPER or a in FUNCTIONS or a in ACCENTS or a in ("frac", "sqrt"):
                    self.err("\\%s is mathematics: write it between dollar signs, $...$" % a)
                else:
                    self.no("\\%s" % a)
            elif c in "^_":
                self.err("%s is mathematics: write it between dollar signs, $...$ (or \\_ for an underscore)" % c)
            elif c in "%#&":
                self.err("%s has a meaning of its own in LaTeX: write \\%s" % (c, c))
            elif not (c.isascii() and c.isprintable()) or c in "<>|\"":
                self.no("the character %s outside of mathematics" % c)
            else:
                put(c)
                i += 1
        return out

    def math(self, t, font, script, style, display=False, whole=True):
        """mathematics: font None (its own), 'rm', 'bf' or 'it'; script: how many scripts it is in; style: the
        surrounding text's, for \\text; whole False: in a fraction or in delimiters, where no other fraction fits"""
        atoms = []  # [class or None (a space), pieces, name]
        i = 0
        letter = {None: _IT, "rm": _RM, "bf": (True, False), "it": _IT}
        while i < len(t):
            c = t[i]
            if c == " ":
                i += 1
                continue
            if c in "^_'":
                i = self.scripts(t, i, atoms, script, style, display)
                continue
            if c == "{":
                a, i = self.group(t, i)
                sub = self.math(a, font, script, style, display, whole)
                atoms.append(["ord", sub, "frac" if any(p[0] == FRAC for p in sub if isinstance(p, str)) else ""])
                continue
            if c == "}":
                self.err("a closing brace with no opening one")
            a, i = self.token(t, i)
            if a[0] != "\\":
                if a.isascii() and a.isalpha():
                    atoms.append(["ord", [(a,) + letter[font]], "letter"])
                elif a in _CHARS:
                    cls, ch = _CHARS[a]
                    atoms.append([cls, [(ch,) + (letter[font] if a.isdigit() and font else _RM)], ""])
                elif a == "~":
                    atoms.append([None, [("\u00a0",) + _RM], ""])
                elif a in "%#&":
                    self.err("%s has a meaning of its own in LaTeX: write \\%s" % (a, a))
                else:
                    self.no("the character %s in mathematics" % a)
                continue
            a = a[1:]
            if a in GREEK:
                atoms.append(["ord", [(GREEK[a],) + _IT], "letter"])
            elif a in _UPPER:
                atoms.append(["ord", [(SYMBOLS[a],) + (letter[font] if font else _RM)], "letter"])
            elif a in _CLASS:
                atoms.append([_CLASS[a][0], [(_CLASS[a][1],) + (_IT if a == "imath" else _RM)], "letter" if a in ("imath", "ell") else a])
            elif a in FUNCTIONS:
                atoms.append(["op", [(FUNCTIONS[a],) + _RM], a])
            elif a in _GAPS:
                atoms.append([None, [(_GAPS[a],) + _RM], ""])
            elif a in ACCENTS:
                v, i = self.arg(t, i, "\\" + a)
                sub = self.math(v, font, script, style)
                if len(sub) != 1 or isinstance(sub[0], str) or len(sub[0][0]) != 1 or not sub[0][0].isalpha():
                    self.no("\\%s over anything but one letter" % a)
                atoms.append(["ord", [(sub[0][0] + ACCENTS[a],) + sub[0][1:]], ""])
            elif a in ("mathrm", "mathbf", "mathit"):
                v, i = self.arg(t, i, "\\" + a)
                atoms.append(["ord", self.math(v, a[4:], script, style, display, whole), "font"])
            elif a in ("rm", "bf", "it"):
                font = a
            elif a == "mathbb":
                v, i = self.arg(t, i, "\\mathbb")
                v = v.replace(" ", "")
                if not (v and v.isascii() and v.isalpha() and v.isupper()):
                    self.no("\\mathbb of anything but capital letters")
                atoms.append(["ord", [(_BB.get(l) or chr(0x1d538 + ord(l) - 65),) + _RM for l in v], ""])
            elif a in ("text", "textrm", "textbf", "textit", "textnormal", "mbox"):
                if a == "mbox" and script:
                    self.no("\\mbox in a script (\\text has the script's size)")
                v, i = self.arg(t, i, "\\" + a)
                st = {"textbf": (True, style[1]), "textit": (style[0], True), "textnormal": _RM}.get(a, style)
                atoms.append(["ord", self.text(v, st, False), ""])
            elif a == "frac":
                if not whole:
                    self.no("a fraction within a fraction or between \\left and \\right")
                n, i = self.arg(t, i, "\\frac")
                d, i = self.arg(t, i, "\\frac")
                n, d = (self.math(v, font, script + 1, style, False, False) for v in (n, d))
                if not n or not d:
                    self.no("a fraction with an empty part")
                atoms.append(["inner", ["%s{%s}%s{%s}" % (FRAC, self.join(n), OVER, self.join(d))], "frac"])
            elif a == "left":
                i = self.delimited(t, i, atoms, font, script, style, display)
            elif a == "right":
                self.err("\\right with no \\left")
            elif a == "prime":
                self.no("\\prime other than as a superscript of its own")
            elif a == "\\":
                self.no("a line break \\\\ (give the lines as a cell array)")
            else:
                self.no("\\%s" % a)
        return self.spaced(atoms, script)

    def delimited(self, t, i, atoms, font, script, style, display):
        """\\left( ... \\right): the delimiters in their usual size, right for one line of symbols"""
        def delimiter(i):
            if i >= len(t):
                self.err("\\left or \\right with no delimiter")
            a, j = self.token(t, i)
            a = a[1:] if a[0] == "\\" else a
            if t[i] != "\\" and a in ".":
                return [], j
            cls, ch = (_CHARS if t[i] != "\\" else _CLASS).get(a, (None, None))
            if ch is None or not (a in ("(", ")", "[", "]", "|", "/", "vert", "Vert", "backslash") or a in LATEX["open"] or a in LATEX["close"]):
                self.err("\\left or \\right with no delimiter")
            return [(ch,) + _RM], j
        while i < len(t) and t[i] == " ":
            i += 1
        first, i = delimiter(i)
        depth, start = 1, i
        while True:
            if i >= len(t):
                self.err("\\left with no \\right")
            if t[i] == "{":
                i = self.group(t, i)[1]
                continue
            at = i
            a, i = self.token(t, i)
            depth += {"\\left": 1, "\\right": -1}.get(a, 0)
            if not depth:
                break
        second, i = delimiter(i)
        atoms.append(["inner", first + self.math(t[start:at], font, script, style, display, False) + second, ""])
        return i

    def scripts(self, t, i, atoms, script, style, display):
        """the primes, superscript and subscript at i, onto the last atom"""
        parts, primes = {}, 0
        order = []
        while i < len(t) and t[i] in "^_' ":
            c = t[i]
            i += 1
            if c == " ":
                continue
            if c == "'":
                if "^" in parts:
                    self.err("two superscripts on one symbol")
                primes += 1
                continue
            v, i = self.arg(t, i, c)
            only = v.replace(" ", "")
            if c == "^" and only and not only.replace("\\prime", "") and not primes:
                # (primes are drawn raised already)
                primes += only.count("\\prime")
                parts["^"] = None
                continue
            if c in parts:
                self.err("two %s on one symbol" % ("superscripts" if c == "^" else "subscripts"))
            parts[c] = self.join(self.math(v, None, script + 1, style))
            order.append(c)
        if not atoms or atoms[-1][0] is None:
            atoms.append(["ord", [], ""])
        base = atoms[-1]
        if base[2] == "frac":
            self.no("a script on a fraction")
        if display and base[2] in _LIMITS:
            self.no("\\%s with scripts in $$...$$, where LaTeX sets them above and below (use $...$)" % base[2])
        base[1] = base[1] + [("\u2032" * primes,) + _RM] * (primes > 0) + ["%s{%s}" % (c, parts[c]) for c in order]
        base[2] = ""
        return i

    def spaced(self, atoms, script):
        """the atoms' pieces, with TeX's spaces between their classes"""
        prev = None
        for a in atoms + [["close", [], ""]]:
            if a[0] is None:
                continue
            if a[0] == "bin" and (prev is None or prev[0] in ("bin", "op", "rel", "open", "punct")):
                a[0] = "ord"  # (a sign)
            if prev and prev[0] == "bin" and a[0] in ("rel", "close", "punct"):
                prev[0] = "ord"
            prev = a
        out, left = [], None
        for cls, pieces, _ in atoms:
            if cls is not None:
                k = _BETWEEN[left][_ORDER.index(cls)] if left else 0
                if k > 0 or k and not script:
                    out.append(("\u2009\u2005\u2004"[abs(k) - 1],) + _RM)
                left = cls
            out += pieces
        return out

    def line(self):
        t = self.s.strip(" ")
        if t[:2] == "$$" and t[-2:] == "$$" and len(t) > 4 and t[-3] not in "\\$":
            j = 2
            while j < len(t) - 2:
                if t[j] == "$":
                    self.no("$$ with other text on its line")
                j += 2 if t[j] == "\\" else 1
            p = self.math(t[2:-2], None, 0, _RM, True)
        else:
            p = self.text(t, _RM)
        # (LaTeX's own font whatever the text's: upright, not bold, with serifs)
        return "\\rm\\fontname{serif}" + self.join(p) if p else ""


def latex(s):
    """s, LaTeX (Interpreter 'latex'), as the TeX markup walk() interprets, each line on its own; an error for what is
    not supported"""
    return "\n".join(_Latex(t).line() for t in str(s).split("\n"))


class Markup:
    """the shim's markup hook (_graphics.Panel's markup option): MATLAB's
    figures' text, interpreted as TeX; family: the tick labels' font (None: the picture's)"""

    def __init__(self, family=None):
        self.family = family

    def svg(self, s, size):
        return svg(s, size)

    def plain(self, s):
        return plain(s)


MARKUP = Markup()
