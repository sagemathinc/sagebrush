"""profile and profsave (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

While the Profiler is on, every call of a function written in MATLAB code goes through _Profiler.call; otherwise
nothing is in the way of a call."""

import os as _os
import time as _time

import numpy as np

import _matlab as _m
from _matlab import _err, _istext, _text
from _matlab_fn import bi

_plain = _m.Function.call
_CLOCKS = {"performance": _time.perf_counter, "real": _time.time, "cpu": _time.process_time}


class _Entry:
    __slots__ = ("index", "name", "file", "kind", "calls", "total", "children", "parents", "recursive", "active")

    def __init__(self, index, name, file, kind):
        self.index = index
        self.name = name
        self.file = file
        self.kind = kind
        self.calls = 0
        self.total = 0.0
        # (index -> [calls, seconds], and index -> calls)
        self.children = {}
        self.parents = {}
        self.recursive = False
        self.active = 0


class _Profiler:
    def __init__(self):
        self.on = False
        self.timer = "performance"
        self.history = "timestamp"
        self.size = 5000000
        self.clear()

    def clear(self):
        self.entries = []
        self.byfn = {}
        self.stack = []
        self.events = []

    def entry(self, f):
        e = self.byfn.get(f)
        if e is None:
            g = getattr(f.f, "__globals__", {})
            path = g.get("_mpath") or ""
            main = _os.path.basename(path)[:-2] if path else _m._scriptname() or ""
            if not path:
                src = _m._src[0] if _m._src else None
                path = _os.path.abspath(src) if isinstance(src, str) and _os.path.isfile(src) else ""
            local = f.name != main
            e = self.byfn[f] = _Entry(len(self.entries) + 1, main + ">" + f.name if local and main else f.name, path,
                                      "local function" if local else "MATLAB function")
            self.entries.append(e)
        return e

    def event(self, out, e):
        if self.history != "off" and len(self.events) < self.size:
            self.events.append((out, e.index, _time.time() if self.history == "timestamp" else 0.0))

    def call(self, f, nargout, args, fresh=False):
        e = self.entry(f)
        parent = self.stack[-1] if self.stack else None
        clock = _CLOCKS[self.timer]
        e.calls += 1
        e.recursive = e.recursive or e.active > 0
        e.active += 1
        if parent is not None:
            e.parents[parent.index] = e.parents.get(parent.index, 0) + 1
            c = parent.children.setdefault(e.index, [0, 0.0])
            c[0] += 1
        stack = self.stack
        stack.append(e)
        self.event(0, e)
        t0 = clock()
        try:
            return _plain(f, nargout, args, fresh)
        finally:
            dt = clock() - t0
            e.active -= 1
            if stack is self.stack and stack:
                stack.pop()
                if self.on:
                    self.event(1, e)
            # (a recursive function's time is that of its outermost calls)
            if e.active == 0:
                e.total += dt
            if parent is not None and (e.active == 0 or parent is not e):
                c[1] += dt

    def start(self):
        self.on = True
        _m.Function.call = lambda f, nargout, args, fresh=False: _p.call(f, nargout, args, fresh)

    def stop(self):
        self.on = False
        _m.Function.call = _plain


_p = _Profiler()


def _struct(**fields):
    return _m.Struct([fields], (1, 1), list(fields))


def _structs(rows, names):
    return _m.Struct(rows, (len(rows), 1), list(names))


def _info():
    rows = []
    for e in _p.entries:
        full = e.file + ">" + e.name.split(">")[-1] if e.kind == "local function" and e.file else e.file or e.name
        rows.append({
            "CompleteName": _m.Char(full), "FunctionName": _m.Char(e.name), "FileName": _m.Char(e.file),
            "Type": _m.Char(e.kind),
            "Children": _structs([{"Index": float(k), "NumCalls": float(n), "TotalTime": float(t)} for k, (n, t) in e.children.items()],
                                 ("Index", "NumCalls", "TotalTime")),
            "Parents": _structs([{"Index": float(k), "NumCalls": float(n)} for k, n in e.parents.items()], ("Index", "NumCalls")),
            "IsRecursive": e.recursive, "PartialData": False, "NumCalls": float(e.calls), "TotalTime": float(e.total)})
    stamped = _p.history == "timestamp"
    cols = [[float(o), float(k)] + ([float(int(t)), float(int((t - int(t)) * 1e6))] if stamped else []) for o, k, t in _p.events]
    # (this numpy keeps a MATLAB matrix as its transpose: _m._mat gives the usual one)
    hist = np.array(cols) if cols else np.zeros((0, 4 if stamped else 2))
    names = ("CompleteName", "FunctionName", "FileName", "Type", "Children", "Parents", "IsRecursive", "PartialData",
             "NumCalls", "TotalTime")
    return _struct(FunctionTable=_structs(rows, names), FunctionHistory=hist, Name=_m.Char("MATLAB"))


def _set_options(words):
    if words and _p.on:
        raise _err("profile: the options can't be changed while the Profiler is on: use profile off first.")
    new = {}
    i = 0
    while i < len(words):
        w = words[i].lower()
        i += 1
        if w in ("-nohistory", "-history", "-timestamp"):
            new["history"] = {"-nohistory": "off", "-history": "on", "-timestamp": "timestamp"}[w]
        elif w in ("-timer", "-historysize"):
            if i == len(words):
                raise _err("profile: %s needs a value." % w)
            v = words[i]
            i += 1
            if w == "-timer":
                if v == "processor":
                    raise _err("profile: the timer 'processor' is not supported in Sagebrush: use 'performance', 'cpu' or 'real'.")
                if v not in _CLOCKS:
                    raise _err("profile: the timer must be 'performance', 'processor', 'cpu' or 'real'.")
                new["timer"] = v
            else:
                if not v.isdigit():
                    raise _err("profile: -historysize needs an integer.")
                new["size"] = int(v)
        else:
            raise _err("profile: '%s' is not an action or an option." % words[i - 1])
    for k, v in new.items():
        setattr(_p, k, v)


@bi("profile")
def profile_(nargout, *args):
    """profile on, off, resume, clear, viewer or info, with options: the calls of functions written in MATLAB code
    counted and timed; p = profile('info') gives the results, s = profile('status') the Profiler's state"""
    words = []
    for a in args:
        if _istext(a):
            words.append(_text(a))
        elif _m._isnumlike(a) and _m._numel(a) == 1 and _m._scalar(a) == int(_m._scalar(a)):
            words.append("%d" % _m._scalar(a))
        else:
            raise _err("profile: the action and the options are text.")
    if not words:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    act = None
    if not words[0].startswith("-"):
        act = words.pop(0).lower()
        if act not in ("on", "off", "resume", "clear", "viewer", "info", "status"):
            raise _err("profile: '%s' is not an action or an option." % act)
    if nargout > (1 if act in ("info", "status") else 0):
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    _set_options(words)
    if act == "on":
        _p.clear()
        _p.start()
    elif act == "resume":
        _p.start()
    elif act in ("off", "viewer", "info"):
        _p.stop()
        if act == "info":
            return _info()
        if act == "viewer":
            _m.warning_("Sagebrush has no Profiler window: profsave writes the results as HTML pages, and p = profile('info') gives them.",
                        "Sagebrush:profile:viewer", note=True)
    elif act == "clear":
        _p.stop()
        _p.clear()
    elif act == "status":
        return _struct(ProfilerStatus=_m.Char("on" if _p.on else "off"), DetailLevel=_m.Char("mmex"), Timer=_m.Char(_p.timer),
                       HistoryTracking=_m.Char(_p.history), HistorySize=float(_p.size))
    return _m.NOVAL


# ------------------------------------------------------------------ profsave

_PAGE = """<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>%s</title>
<style>
body { font: 15px/1.5 sans-serif; color: #222; background: #fff; margin: 24px; }
table { border-collapse: collapse; }
th, td { border: 1px solid #ccc; padding: 4px 10px; text-align: left; }
td.n { text-align: right; }
</style>
</head>
<body>
<h1>%s</h1>
%s</body>
</html>
"""


def _esc(t):
    return t.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")


def _table(heads, rows):
    """rows of (HTML, is a number) cells"""
    if not rows:
        return "<p>None.</p>\n"
    return "<table>\n<tr>%s</tr>\n%s</table>\n" % (
        "".join("<th>%s</th>" % h for h in heads),
        "".join("<tr>%s</tr>\n" % "".join('<td class="n">%s</td>' % c if n else "<td>%s</td>" % c for c, n in r) for r in rows))


def _records(v, fields):
    """a structure array's elements as [values of fields]"""
    if type(v) is not _m.Struct:
        if _m._numel(v) == 0:
            return []
        raise _err("profsave: the first input must be a structure that profile('info') returned.")
    if v.a and any(k not in v.fields for k in fields):
        raise _err("profsave: the first input must be a structure that profile('info') returned.")
    return [[_text(e[k]) if _istext(e[k]) else e[k] if type(e[k]) is _m.Struct or _m._numel(e[k]) != 1 else float(_m._scalar(e[k]))
             for k in fields] for e in v.a]


def _pages(info):
    if type(info) is not _m.Struct or len(info.a) != 1 or "FunctionTable" not in info.fields:
        raise _err("profsave: the first input must be a structure that profile('info') returned.")
    fns = _records(info.a[0]["FunctionTable"], ("FunctionName", "FileName", "Type", "NumCalls", "TotalTime", "Children", "Parents"))

    def link(k):
        k = int(k)
        if not 1 <= k <= len(fns):
            raise _err("profsave: a function's Children or Parents name a function that isn't in the table.")
        return '<a href="function%d.html">%s</a>' % (k, _esc(fns[k - 1][0])), False

    num = lambda x: ("%d" % x, True)
    sec = lambda x: ("%.6f" % x, True)
    order = sorted(range(len(fns)), key=lambda k: -fns[k][4])
    pages = {"index.html": _PAGE % ("Profile summary", "Profile summary", _table(
        ("Function", "Calls", "Total time (s)"), [(link(k + 1), num(fns[k][3]), sec(fns[k][4])) for k in order]))}
    for k, (name, file, kind, calls, total, children, parents) in enumerate(fns):
        body = '<p><a href="index.html">Summary</a></p>\n<p>%s%s<br>Calls: %d<br>Total time: %.6f s</p>\n' % (
            _esc(kind), " in " + _esc(file) if file else "", calls, total)
        body += "<h2>Called by</h2>\n" + _table(("Function", "Calls"), [
            (link(i), num(n)) for i, n in _records(parents, ("Index", "NumCalls"))])
        body += "<h2>Calls</h2>\n" + _table(("Function", "Calls", "Total time (s)"), [
            (link(i), num(n), sec(t)) for i, n, t in _records(children, ("Index", "NumCalls", "TotalTime"))])
        pages["function%d.html" % (k + 1)] = _PAGE % (_esc(name), _esc(name), body)
    return pages


@bi("profsave")
def profsave_(nargout, profinfo=None, foldername=None):
    """profsave, profsave(profinfo), profsave(profinfo, foldername): the Profiler's results as HTML pages in a folder
    (profile_results): a summary, index.html, and a page for each function"""
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")
    if _m._latex[0]:
        raise _err("profsave writes files, and code in a LaTeX document can't write files. It works in a .m file or a notebook.")
    if foldername is not None and not (_istext(foldername) and _text(foldername)):
        raise _err("profsave: the folder's name must be a character vector or a string scalar.")
    if profinfo is None:
        _p.stop()
        profinfo = _info()
    pages = _pages(profinfo)
    folder = _os.path.expanduser(_text(foldername)) if foldername is not None else "profile_results"
    try:
        _os.makedirs(folder, exist_ok=True)
        for name, page in pages.items():
            with open(_os.path.join(folder, name), "w", encoding="utf-8") as fh:
                fh.write(page)
    except OSError as e:
        raise _err("profsave: unable to write in the folder '%s': %s." % (folder, e.strerror or e))
    return _m.NOVAL
