"""publish, snapnow and markdowndisp (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

publish runs the file's code in the base workspace with each section break replaced, on its own line, by a call that
says which section begins, so lines keep their numbers; what is printed and drawn between two of these calls is the
section's output.  The markup is that of MathWorks' page on publishing markup; the HTML's form is our own."""

import io as _io
import os as _os
import re as _re
import sys as _sys

import _matlab as _m
from _matlab import _err, _istext, _text
from _matlab_fn import bi

_MARK = "sbq__section"
_BREAK = _re.compile(r"\s*%%(?=\s|$)")
_SUBHEAD = _re.compile(r"\s*%%%(?=\s|$)")
# the publish run going on: None, or the _Run
_run = [None]


class _Section:
    def __init__(self, title, line):
        self.title = title
        # (the break's line in the file, from 0; None: the lines before the first break)
        self.line = line
        self.comments = []
        self.code = []
        # ("text", s), ("error", s) or ("image", file name)
        self.out = []

    def has_code(self):
        return any(s.strip() for s in self.code)

    def works(self):
        """whether a function file's section has code that runs: more than a function line, end and comments"""
        t = [s.strip() for s in self.code]
        return any(s and s[0] != "%" and s != "end" and not _re.match(r"function\b", s) for s in t)


# ------------------------------------------------------------------ the file's sections


def _sections(lines):
    out = [_Section("", None)]
    block = 0
    top = False
    for i, s in enumerate(lines):
        t = s.strip()
        if block or t == "%{":
            block += (t == "%{") - (t == "%}")
            top = False
            out[-1].code.append(s)
            continue
        if _SUBHEAD.match(s) and not top:
            raise _err("publish: line %d: a title without a section break (%%%%%%) after a section's code is not supported "
                       "in Sagebrush yet: put it in the comments that follow a section break." % (i + 1))
        if _BREAK.match(s):
            out.append(_Section(t[2:].strip(), i))
            top = True
        elif top and t.startswith("%"):
            out[-1].comments.append(t[1:].rstrip())
        else:
            top = False
            out[-1].code.append(s)
    return [s for s in out if s.line is not None or s.has_code()]


# ------------------------------------------------------------------ markup


def _esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


_INLINE = _re.compile(
    r"(?P<math>\$\$.+?\$\$|\$(?=\S)[^$]*[^\s$]\$)"
    r"|<<(?P<img>[^<>\s][^<>]*)>>"
    r"|<(?P<url>(?:https?|ftp|file|mailto|matlab):[^\s<>]*)(?:\s+(?P<label>[^<>]*))?>"
    r"|(?<!\w)\|(?P<mono>[^\s|](?:[^|]*[^\s|])?)\|(?!\w)"
    r"|(?<!\w)\*(?P<bold>[^\s*](?:[^*]*[^\s*])?)\*(?!\w)"
    r"|(?<!\w)_(?P<ital>[^\s_](?:[^_]*[^\s_])?)_(?!\w)"
    r"|(?<=\w)\((?P<mark>TM|R)\)", _re.S)


def _inline(t):
    out = []
    at = 0
    for g in _INLINE.finditer(t):
        out.append(_esc(t[at:g.start()]))
        at = g.end()
        k = g.lastgroup
        if k == "math":
            out.append('<span class="equation">%s</span>' % _esc(g.group("math")))
        elif k == "img":
            out.append('<img src="%s" alt="">' % _esc(g.group("img")))
        elif k in ("url", "label"):
            url = g.group("url")
            out.append('<a href="%s">%s</a>' % (_esc(url), _esc((g.group("label") or "").strip() or url)))
        elif k == "mono":
            out.append("<tt>%s</tt>" % _esc(g.group("mono")))
        elif k == "bold":
            out.append("<b>%s</b>" % _inline(g.group("bold")))
        elif k == "ital":
            out.append("<i>%s</i>" % _inline(g.group("ital")))
        else:
            out.append("&trade;" if g.group("mark") == "TM" else "&reg;")
    out.append(_esc(t[at:]))
    return "".join(out)


_KEYWORDS = set("break case catch classdef continue else elseif end for function global if otherwise parfor persistent "
                "return spmd switch try while".split())
_TOKEN = _re.compile(r"(?P<comment>%.*|\.\.\..*)|(?P<dq>\"(?:[^\"\n]|\"\")*\")|(?P<sq>'(?:[^'\n]|'')*')"
                     r"|(?P<word>[A-Za-z]\w*)|(?P<other>\s+|\d[\w.]*|.)")


def _code_line(s):
    """a line of code in HTML; a quote just after a name, a number, a closing bracket, a dot or a quote transposes"""
    out = []
    at = 0
    prev = ""
    while at < len(s):
        g = _TOKEN.match(s, at)
        k, t = g.lastgroup, g.group()
        if k == "sq" and prev and (prev[-1].isalnum() or prev[-1] in "_)]}.'"):
            k, t = "other", "'"
        at += len(t)
        if k == "word" and t in _KEYWORDS and prev[-1:] != ".":
            k = "keyword"
        cls = {"comment": "comment", "dq": "string", "sq": "string", "keyword": "keyword"}.get(k)
        out.append('<span class="%s">%s</span>' % (cls, _esc(t)) if cls else _esc(t))
        # (a keyword is no value: the quote after it begins text)
        prev = " " if k == "keyword" else t
    return "".join(out)


def _code_html(lines, cls="codeinput"):
    lines = list(lines)
    while lines and not lines[0].strip():
        lines.pop(0)
    while lines and not lines[-1].strip():
        lines.pop()
    out = []
    block = 0
    for s in lines:
        t = s.strip()
        if block or t == "%{":
            block += (t == "%{") - (t == "%}")
            out.append('<span class="comment">%s</span>' % _esc(s))
        else:
            out.append(_code_line(s))
    return '<pre class="%s">%s</pre>\n' % (cls, "\n".join(out)) if out else ""


def _include(name, folder):
    p = _os.path.join(folder, name)
    try:
        with open(p, encoding="utf-8") as fh:
            lines = fh.read().split("\n")
    except (OSError, ValueError):
        raise _err("publish: unable to read the included file '%s'." % name)
    return _code_html(lines) if name.lower().endswith(".m") else "<pre>%s</pre>\n" % _esc("\n".join(lines).rstrip("\n"))


def _markup(lines, folder):
    """a section's comment lines, each without its first %, in HTML"""
    out = []
    i, n = 0, len(lines)
    while i < n:
        s = lines[i]
        t = s.strip()
        if not t:
            i += 1
            continue
        if s.startswith("%%"):
            out.append("<h2>%s</h2>\n" % _inline(s[2:].strip()))
            i += 1
            continue
        raw = _re.match(r"<(html|latex)>", t)
        if raw:
            end = "</%s>" % raw.group(1)
            j = next((j for j in range(i, n) if end in lines[j]), None)
            if j is None:
                raise _err("publish: <%s> without %s in the comments of a section." % (raw.group(1), end))
            # (LaTeX markup is for LaTeX output only)
            if raw.group(1) == "html":
                text = "\n".join(x[1:] if x.startswith(" ") else x for x in lines[i:j + 1])
                text = text[text.index("<html>") + 6:]
                out.append(text[:text.rindex(end)].strip("\n") + "\n")
            i = j + 1
            continue
        inc = _re.match(r"<include>\s*(.*?)\s*</include>$", t)
        if inc:
            out.append(_include(inc.group(1), folder))
            i += 1
            continue
        # (a block: up to a blank comment line, or a line with a form of its own)
        j = i + 1
        while j < n and lines[j].strip() and not lines[j].startswith("%%") \
                and not _re.match(r"<(html|latex|include)>", lines[j].strip()):
            j += 1
        block = lines[i:j]
        i = j
        if s.startswith("   "):
            out.append(_code_html([x[3:] if x.startswith("   ") else x.lstrip() for x in block], "language-matlab"))
        elif s.startswith("  "):
            out.append("<pre>%s</pre>\n" % _esc("\n".join(x[2:] if x.startswith("  ") else x.lstrip() for x in block)))
        elif t[:2] in ("* ", "# "):
            items = []
            for x in block:
                x = x.strip()
                if x[:2] == t[:2]:
                    items.append(x[2:].strip())
                else:
                    items[-1] += "\n" + x
            tag = "ul" if t[0] == "*" else "ol"
            out.append("<%s>\n%s</%s>\n" % (tag, "".join("<li>%s</li>\n" % _inline(x) for x in items), tag))
        else:
            out.append("<p>%s</p>\n" % _inline("\n".join(x.strip() for x in block)))
    return "".join(out)


# ------------------------------------------------------------------ the run


def _shot_figures():
    """the visible figures with something in them drawn or changed since they were last captured (as
    _matlab_plot.flush chooses them), their marks taken off"""
    import _matlab_plot as p
    out = []
    for f in list(p._state["figs"]):
        if f.valid and f.dirty:
            f.dirty = False
            if _text(f.props["Visible"]) != "off" and any(a.children or p._text_value(a.title.props["String"]) for a in f.axes()):
                out.append(f)
    return out


class _Run:
    """the output of a publish run, by section: standard output and errors, and the figures"""

    def __init__(self, path, sections):
        self.path = path
        self.sections = sections
        self.now = sections[0]
        self.buf = _io.StringIO()
        self.images = []

    def text(self):
        t = self.buf.getvalue()
        if t:
            self.now.out.append(("text", t))
            self.buf.seek(0)
            self.buf.truncate()

    def snap(self):
        """the figures drawn since the last snapshot, after the text before them"""
        import _matlab_plot as p
        from _graphics import svg_png
        self.text()
        for f in _shot_figures():
            self.images.append(svg_png(p.figure_svg(f)))
            self.now.out.append(("image", len(self.images)))

    def begin(self, k):
        self.snap()
        self.now = self.sections[k]

    def __enter__(self):
        import _matlab_plot as p
        self.std = _sys.stdout, _sys.stderr
        self.flush, self.old = p.flush, [f for f in p._state["figs"] if f.dirty]
        for f in self.old:
            f.dirty = False
        self.mark = _m.Builtin(lambda nargout, k: (self.begin(int(k)), _m.NOVAL)[1], _MARK)
        self.outer, _run[0] = _run[0], self
        self.outer_mark = _m._B.get(_MARK)
        _m._B[_MARK] = self.mark
        # (drawnow updates figures and takes no snapshot: snapnow's page)
        p.flush = lambda: None
        _sys.stdout = _sys.stderr = self.buf
        return self

    def __exit__(self, *exc):
        import _matlab_plot as p
        _sys.stdout, _sys.stderr = self.std
        p.flush = self.flush
        if self.outer_mark is None:
            _m._B.pop(_MARK, None)
        else:
            _m._B[_MARK] = self.outer_mark
        _run[0] = self.outer
        for f in self.old:
            f.dirty = True


def _python(text, name):
    """(kind, the script's own functions, code) of MATLAB text as a file's"""
    import builtins
    host = getattr(builtins, "__pyjs_host__", None)
    if host is None:
        raise _err("publish: running code is not supported in this Sagebrush.")
    priv = _m._path_files().has_private(name)
    py = host("matlab_path_file", text, name, name, "1" if priv else "")
    head, _, body = py.partition("\n")
    words = head.split()
    return words[0], words[1:], body


def _mark_lines(body):
    """{section: "top" for a call at a script's top level, "function" in a function, "block" elsewhere}"""
    found = {}
    lines = body.split("\n")
    call = _re.compile(r"_t\d+ = _m\.paren_r\(\[(\d+)\.0\], .*\b%s\b" % _MARK)
    for i, s in enumerate(lines):
        t = s.lstrip()
        g = call.match(t)
        if g is None:
            continue
        depth = len(s) - len(t)
        where = "top" if depth == 4 else "block"
        d = depth
        for u in reversed(lines[:i]):
            e = len(u) - len(u.lstrip())
            if u.strip() and e < d:
                d = e
                if u.lstrip().startswith("def "):
                    where = "function"
                    break
        found[int(g.group(1))] = where
    return found


def _script_code(lines, sections, path):
    """the script's Python with its section calls, or None for a function file"""
    kind, fns, body = _python("\n".join(lines), path)
    if kind == "#function" and "MATLAB:syntax" in body and body.startswith("import _matlab as _m\nraise "):
        # (raises the syntax error)
        exec(body, {"__name__": "_matlab_publish"})
    if kind == "#class":
        raise _err("publish: running a class definition file is not supported in Sagebrush: use evalCode=false.")
    if kind != "#script":
        return None
    marked = list(lines)
    for k, s in enumerate(sections):
        if s.line is not None:
            marked[s.line] = "%s(%d);" % (_MARK, k)
    kind, fns, body = _python("\n".join(marked), path)
    where = _mark_lines(body) if kind == "#script" else {}
    again = False
    for k, s in enumerate(sections):
        if s.line is not None and where.get(k) != "top":
            if where.get(k) != "function":
                raise _err("publish: line %d: a section break inside a block or a statement is not supported in Sagebrush yet."
                           % (s.line + 1))
            # (in a local function: its code is shown, and what it prints belongs to the section that calls it)
            marked[s.line] = lines[s.line]
            again = True
    if again:
        kind, fns, body = _python("\n".join(marked), path)
    return compile(body, path, "exec"), fns


def _run_text(text):
    kind, fns, body = _python(text + "\n", "<codeToEvaluate>")
    if kind != "#script":
        if "MATLAB:syntax" in body:
            exec(body, {"__name__": "_matlab_publish"})
        raise _err("publish: codeToEvaluate must be statements to run.")
    _m._path_files().run_script(compile(body, "<codeToEvaluate>", "exec"), _m._workspace(), fns)


def _evaluate(run, script, path, opts):
    files = _m._path_files()
    code = opts["codetoevaluate"]
    if script is not None:
        if code:
            _run_text(code)
        files.run_script(script[0], _m._workspace(), script[1])
        return
    name = _os.path.basename(path)[:-2]
    # (a function file is called by name: its folder is searched for the time of the run)
    added = files.find(name) != path
    folder = _os.path.dirname(path)
    if added:
        _m._search_path.insert(0, folder)
        _m._path_cache.clear()
    try:
        if added and files.find(name) != path:
            raise _err("publish: another file named %s.m, found first on the search path, hides this one." % name)
        if code:
            _run_text(code)
        else:
            _m._from_path(name).call(0, [])
    finally:
        if added:
            if folder in _m._search_path:
                _m._search_path.remove(folder)
            _m._path_cache.clear()


def _perform(sections, lines, path, opts):
    """runs the file; the run, with the sections' output in them"""
    import _matlab_plot as p
    script = _script_code(lines, sections, path)
    if script is None and sum(s.works() for s in sections) > 1:
        raise _err("publish: running a function file with code in more than one section is not supported in Sagebrush yet: "
                   "use evalCode=false, or publish a script that calls the function.")
    first = next((s for s in sections if s.works()), sections[-1]) if script is None else sections[0]
    run = _Run(path, sections)
    run.now = first
    fig = None
    try:
        with run:
            if opts["usenewfigure"]:
                fig = p._figure()
                fig.dirty = False
            try:
                _evaluate(run, script, path, opts)
            except (SystemExit, KeyboardInterrupt, MemoryError):
                raise
            except _m.ScriptReturn:
                pass
            except Exception as e:
                if not opts["catcherror"]:
                    raise
                run.snap()
                run.now.out.append(("error", _m._message(e)))
            run.snap()
    finally:
        # (the window opened for the run and never used)
        if fig is not None and fig.valid and not fig.children:
            fig.delete()
    return run


# ------------------------------------------------------------------ the document


_STYLE = """body { font: 15px/1.5 sans-serif; color: #222; background: #fff; max-width: 860px; margin: 24px auto; padding: 0 16px; }
h1 { font-size: 1.5em; } h2 { font-size: 1.2em; }
pre, tt { font-family: monospace; font-size: 13px; }
pre { overflow-x: auto; margin: 12px 0; }
pre.codeinput, pre.language-matlab { background: #f6f6f6; border: 1px solid #ddd; padding: 8px; }
pre.codeoutput { color: #555; } pre.error { color: #b00; }
.keyword { color: #00c; } .comment { color: #287a28; } .string { color: #a020a0; }
"""


def _limit_lines(sections, limit):
    """maxOutputLines: the first `limit` lines of the output"""
    texts = [(s, i) for s in sections for i, o in enumerate(s.out) if o[0] == "text"]
    counts = [len(s.out[i][1].rstrip("\n").split("\n")) for s, i in texts]
    if limit == float("inf") or sum(counts) <= limit:
        return
    if limit > 0 and len(texts) > 1:
        # (the page doesn't say whether each section, or the whole document, has this many)
        raise _err("publish: maxOutputLines is supported in Sagebrush only where all output is in one piece, "
                   "or fits: the output here comes from several.")
    for s, i in reversed(texts):
        if limit == 0:
            del s.out[i]
        else:
            s.out[i] = ("text", "\n".join(s.out[i][1].split("\n")[:int(limit)]) + "\n")


def _html(name, lines, sections, folder, opts, image):
    title = sections[0].title if sections and sections[0].title else name
    document = bool(sections) and bool(sections[0].title) and not sections[0].has_code() and len(sections) > 1
    out = ['<!DOCTYPE html>\n<html>\n<head>\n<meta charset="utf-8">\n<title>%s</title>\n<style>\n%s' % (_esc(title), _STYLE)]
    size = ["max-%s: %dpx;" % (k, opts["max" + k]) for k in ("width", "height") if opts["max" + k] is not None]
    if size:
        out.append("img.figure { %s }\n" % " ".join(size))
    out.append("</style>\n</head>\n<body>\n")
    named = [(k, s) for k, s in enumerate(sections) if s.title and not (document and k == 0)]
    contents = ""
    if named:
        contents = '<h2>Contents</h2>\n<ul class="contents">\n%s</ul>\n' % "".join(
            '<li><a href="#section%d">%s</a></li>\n' % (k + 1, _inline(s.title)) for k, s in named)
    if not document:
        out.append(contents)
    for k, s in enumerate(sections):
        if s.title:
            out.append('<h1 id="section%d">%s</h1>\n' % (k + 1, _inline(s.title)))
        out.append(_markup(s.comments, folder))
        if opts["showcode"]:
            out.append(_code_html(s.code))
        for kind, v in s.out:
            if kind == "image":
                out.append('<p><img class="figure" src="%s" alt=""></p>\n' % _esc(_quote(image % v)))
            elif kind == "error":
                out.append('<pre class="error">%s</pre>\n' % _esc(v))
            elif v.strip():
                t = v.strip()
                if t.startswith("<html>") and t.endswith("</html>"):
                    out.append(t[6:-7] + "\n")
                else:
                    out.append('<pre class="codeoutput">%s</pre>\n' % _esc(v.strip("\n")))
        if document and k == 0:
            out.append(contents)
    # (the code, for reading it back: "--" can't stand in an HTML comment)
    out.append("<!--\nThe code of this page (&#45; stands for a hyphen after another):\n%s\n-->\n</body>\n</html>\n"
               % _re.sub(r"(?<=-)-", "&#45;", "\n".join(lines)))
    return "".join(out)


def _quote(name):
    from urllib.parse import quote
    return quote(name)


# ------------------------------------------------------------------ the options


def _flag(name, v):
    if type(v) is bool:
        return v
    if _m._isnumlike(v) and not _istext(v) and _m._numel(v) == 1:
        x = _m._scalar(v)
        if x == 0 or x == 1:
            return bool(x)
    raise _err("publish: %s must be true or false." % name)


def _count(name, v, least, none):
    if _m._isnumlike(v) and not _istext(v):
        n = _m._numel(v)
        if n == 0 and none:
            return None
        if n == 1:
            x = _m._scalar(v)
            if type(x) is not complex and (x == float("inf") and not none or least <= x < float("inf") and x == int(x)):
                return x
    raise _err("publish: %s must be %s." % (name, "[] or a positive integer" if none else "Inf or a nonnegative integer"))


def _word(name, v):
    if not _istext(v):
        raise _err("publish: %s must be a character vector or a string scalar." % name)
    return _text(v)


_NAMES = ("format", "outputDir", "stylesheet", "createThumbnail", "figureSnapMethod", "imageFormat", "maxHeight", "maxWidth",
          "useNewFigure", "evalCode", "catchError", "codeToEvaluate", "maxOutputLines", "showCode")


def _options(rest):
    pairs = []
    rest = list(rest)
    if rest and type(rest[0]) is _m.Struct:
        st = rest.pop(0)
        if len(st.a) != 1:
            raise _err("publish: the options must be a scalar structure.")
        pairs = [(k, st.a[0][k]) for k in st.fields]
    elif len(rest) % 2:
        pairs = [("format", rest.pop(0))]
    if len(rest) % 2:
        raise _err("publish: options are given as names and values.")
    pairs += [(_word("an option's name", rest[i]), rest[i + 1]) for i in range(0, len(rest), 2)]
    o = {"format": "html", "outputdir": None, "createthumbnail": True, "figuresnapmethod": "entireGUIWindow", "imageformat": "png",
         "maxheight": None, "maxwidth": None, "usenewfigure": True, "evalcode": True, "catcherror": True,
         "codetoevaluate": "", "maxoutputlines": float("inf"), "showcode": True}
    known = {n.lower(): n for n in _NAMES}
    for k, v in pairs:
        key = k.lower()
        name = known.get(key)
        if name is None:
            raise _err("publish: '%s' is not an option of publish." % k)
        if key in ("createthumbnail", "usenewfigure", "evalcode", "catcherror", "showcode"):
            v = _flag(name, v)
        elif key in ("maxheight", "maxwidth"):
            v = _count(name, v, 1, True)
        elif key == "maxoutputlines":
            v = _count(name, v, 0, False)
        else:
            v = _word(name, v)
            t = v.lower()
            if key == "stylesheet" and v:
                raise _err("publish: a stylesheet (XSL) is not supported in Sagebrush.")
            if key == "format":
                if t in ("doc", "ppt", "latex", "xml", "pdf"):
                    raise _err("publish: the format '%s' is not supported in Sagebrush yet: use 'html'." % t)
                if t != "html":
                    raise _err("publish: '%s' is not an output format." % v)
            if key == "figuresnapmethod" and t not in ("entireguiwindow", "print", "getframe"):
                raise _err("publish: figureSnapMethod must be 'entireGUIWindow', 'print' or 'getframe'.")
            if key == "imageformat" and t != "png":
                raise _err("publish: the image format '%s' is not supported in Sagebrush yet: use 'png'." % v)
        o[key] = v
    return o


def _find(name):
    ext = _os.path.splitext(name)[1].lower()
    if ext == ".mlx":
        raise _err("publish: live scripts and live functions (.mlx) can't be published.")
    if ext != ".m":
        name += ".m"
    p = _os.path.expanduser(name)
    if not _os.path.isfile(p):
        p = _m._path_files().find_file(name)
        if p is None:
            raise _err("Unable to find file or directory '%s'." % name, "MATLAB:publish:FileNotFound")
    return _os.path.normpath(_os.path.abspath(p))


@bi("publish")
def publish_(nargout, file, *args):
    """publish(file), publish(file, format), publish(file, Name=Value), publish(file, options): the file run, and its
    code, formatted comments, output and figures written as an HTML page, whose path is the result"""
    if nargout > 1:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if _m._latex[0]:
        raise _err("publish writes files, and code in a LaTeX document can't write files. It works in a .m file or a notebook.")
    opts = _options(args)
    path = _find(_word("the file", file))
    r = _run[0]
    while r is not None:
        if r.path == path:
            raise _err("publish: the file %s is being published now: a file that publishes itself needs evalCode=false."
                       % _os.path.basename(path))
        r = r.outer
    with open(path, encoding="utf-8", errors="replace") as fh:
        text = fh.read().replace("\r\n", "\n").replace("\r", "\n")
    lines = text.split("\n")
    while lines and not lines[-1].strip():
        lines.pop()
    folder = _os.path.dirname(path)
    out = _os.path.join(folder, "html") if not opts["outputdir"] else \
        _os.path.normpath(_os.path.abspath(_os.path.expanduser(opts["outputdir"])))
    name = _os.path.basename(path)[:-2]
    sections = _sections(lines) or [_Section("", None)]
    run = _perform(sections, lines, path, opts) if opts["evalcode"] else None
    _limit_lines(sections, opts["maxoutputlines"])
    image = name.replace("%", "%%") + "_%02d.png"
    page = _html(name, lines, sections, folder, opts, image)
    # (written only once all of it is made: an error leaves no file)
    try:
        _os.makedirs(out, exist_ok=True)
        for k, data in enumerate(run.images if run is not None else ()):
            with open(_os.path.join(out, image % (k + 1)), "wb") as fh:
                fh.write(data)
        target = _os.path.join(out, name + ".html")
        with open(target, "w", encoding="utf-8") as fh:
            fh.write(page)
    except OSError as e:
        raise _err("publish: unable to write in the folder '%s': %s." % (out, e.strerror or e))
    return _m.Char(target)


@bi("snapnow")
def snapnow_(nargout):
    """snapnow: in a file being published, the figures drawn since the last snapshot put into the page; else drawnow"""
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if _run[0] is not None:
        _run[0].snap()
    else:
        p = _sys.modules.get("_matlab_plot")
        if p is not None:
            p.flush()
    return _m.NOVAL


@bi("markdowndisp")
def markdowndisp_(nargout, text):
    """markdowndisp(text): the Markdown text shown; as in MATLAB without its desktop, its source"""
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if not _istext(text):
        raise _err("markdowndisp: the text must be a string scalar or a character vector.")
    t = _text(text)
    if "\b" in t:
        raise _err("markdowndisp: the backspace character is not supported in the text.")
    _m._write(t + "\n")
    return _m.NOVAL
