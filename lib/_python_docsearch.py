"""Python mode's functions for the notebook's search box: what Sagebrush
provides of numpy (with linalg, fft, random and polynomial), scipy.constants, scipy.fft, scipy.integrate,
scipy.io, scipy.linalg, scipy.datasets, scipy.ndimage, scipy.signal and scipy.signal.windows, scipy.sparse and scipy.sparse.linalg, scipy.spatial, math, cmath, fractions, itertools, functools, collections,
random, bisect, heapq, time, datetime and matplotlib (pyplot, Axes, Figure), as JSON entries in the form of
lib/_pyjs_docsearch.py's index.

    sagebrush -m _python_docsearch --index    (web/build.ts: docs-index-python.json)
    sagebrush --search "linear system" --mode python

The significant functions are the catalog's entries (catalog/python/*.json,
lib/_catalog.py): a signature, a summary, examples with their output, what
differs from upstream and a status, written for Sagebrush. Every other public
function and class of those modules is listed too (public_names(); the
catalog's missing.txt), with lib/_python_examples.py's summary or its
docstring's first paragraph.
"""

import json as _json
import sys as _sys

# (index name, module to import, the attribute path in it)
MODULES = [
    ("numpy", "numpy", ""), ("numpy.linalg", "numpy", "linalg"), ("numpy.fft", "numpy", "fft"),
    ("numpy.random", "numpy", "random"), ("numpy.polynomial", "numpy", "polynomial"),
    ("scipy.constants", "scipy.constants", ""), ("scipy.fft", "scipy.fft", ""),
    ("scipy.integrate", "scipy.integrate", ""), ("scipy.io", "scipy.io", ""),
    ("scipy.io.wavfile", "scipy.io.wavfile", ""), ("scipy.linalg", "scipy.linalg", ""),
    ("scipy.datasets", "scipy.datasets", ""), ("scipy.ndimage", "scipy.ndimage", ""), ("scipy.signal", "scipy.signal", ""),
    ("scipy.signal.windows", "scipy.signal.windows", ""),
    ("scipy.sparse", "scipy.sparse", ""), ("scipy.sparse.csgraph", "scipy.sparse.csgraph", ""),
    ("scipy.sparse.linalg", "scipy.sparse.linalg", ""),
    ("scipy.spatial", "scipy.spatial", ""), ("scipy.spatial.distance", "scipy.spatial.distance", ""),
    ("math", "math", ""), ("cmath", "cmath", ""), ("fractions", "fractions", ""), ("itertools", "itertools", ""),
    ("functools", "functools", ""), ("collections", "collections", ""), ("random", "random", ""),
    ("bisect", "bisect", ""), ("heapq", "heapq", ""), ("time", "time", ""), ("datetime", "datetime", ""),
    # (matplotlib's pyplot, and the methods of its Axes and Figure, by matplotlib's names)
    ("matplotlib.pyplot", "matplotlib.pyplot", ""), ("matplotlib.axes.Axes", "matplotlib.pyplot", "Axes"),
    ("matplotlib.figure.Figure", "matplotlib.pyplot", "Figure"),
]


def _module(modname, attr):
    mod = __import__(modname)
    for part in modname.split(".")[1:]:
        mod = getattr(mod, part)
    if attr:
        mod = getattr(mod, attr)
    return mod


def _summary(obj):
    from _pyjs_help import _cleandoc
    doc = getattr(obj, "__doc__", None)
    if not isinstance(doc, str):
        return ""
    return _cleandoc(doc).split("\n\n")[0].replace("\n", " ")


from _pyjs_docsearch import prompted as _prompted


def _examples_text(exs):
    """a function's examples as a Python prompt shows them: the code, then
    what it prints"""
    if not exs:
        return ""
    parts = [_prompted(code) + ("\n" + output.rstrip("\n") if output else "") for code, output in exs]
    return "\n\nExamples:\n\n" + "\n\n".join(parts)


def _index_module(name):
    return next((m for m, _, _ in sorted(MODULES, key=lambda t: -len(t[0])) if name.startswith(m + ".")), name.rsplit(".", 1)[0])


def resolve(name):
    """The object a catalog name of Python mode names, or None (for its link
    to the source: lib/_catalog.py SOURCES)"""
    index_name = next((m for m, _, _ in sorted(MODULES, key=lambda t: -len(t[0])) if name.startswith(m + ".")), None)
    if index_name is None:
        return None
    try:
        obj = _module(*next((mn, a) for i, mn, a in MODULES if i == index_name))
        for part in name[len(index_name) + 1:].split("."):
            obj = getattr(obj, part)
        return obj
    except Exception:
        return None


def public_names():
    """Every public function and class of the modules Python mode indexes,
    by their index names (the catalog gate: each has an entry or is in
    catalog/python/missing.txt)"""
    return [e["name"] for e in _rest(set())]


def build_index():
    """[{name, module, kind, signature, summary, doc, examples, open_problem,
    ...}] for Python mode's libraries: the catalog's entries first (all their
    fields, `doc` ending with the examples as a Python prompt shows them),
    then the rest of each module's public names"""
    import _catalog
    out = []
    seen = set()
    for e in _catalog.index("python"):
        seen.add(e["name"])
        e = dict(e, module=_index_module(e["name"]))
        e["doc"] = (e.get("doc") or e["summary"]) + _examples_text([(x["code"], x["expected"]) for x in e["examples"]])
        out.append(e)
    out += _rest(seen, [e["name"] for e in out])
    out += [e for e in _module_notes() if e["name"] not in seen]
    return out + _pypi(set(e["name"] for e in out))


# (a module's own entry, where what it does here needs saying: the host's
# time zone, and what refuses)
_NOTES = {
    "time": "time: the host's clocks, and its time zone: UTC unless the host gives one. On a UTC or GMT host "
            "everything is exact. With another zone, UTC offsets are exact (localtime()'s fields, tm_gmtoff, "
            "timezone, altzone, daylight), but tm_isdst is shown as unknown and refuses any other use, and "
            "tm_zone, tzname and strftime's %Z refuse (NotImplementedError), as do mktime() with an isdst of 0 or 1 "
            "or a skipped or repeated local time; tzname is then not in dir(time). strptime() and tzset() refuse.",
    "datetime": "datetime: CPython's datetime (its pure-Python _pydatetime, with the C module's messages). With a "
                "host time zone other than UTC or GMT, astimezone() of a naive datetime, or with no argument, "
                "refuses (NotImplementedError: it needs the zone's name); strptime() refuses (it needs calendar "
                "and locale).",
}


def _module_notes():
    return [{"name": m, "module": m, "kind": "module", "signature": "", "summary": t, "doc": t, "examples": [],
             "open_problem": False, "catalog": False} for m, t in _NOTES.items()]


def _bare(obj):
    # (a function without what is wrapped around it: np.max and np.amax are two functions, as NumPy's are, of one)
    while getattr(obj, "__wrapped__", None) is not None:
        obj = obj.__wrapped__
    return obj


# (what a curated package is for, where its name doesn't say it, for the words a person looks for)
_ABOUT = {
    "pint": "Units of measurement: quantities with units, conversions, temperatures, NumPy arrays with units, units of your own",
}


def _pypi(seen):
    """The curated PyPI packages' entries (packages/pypi-*/, the build's
    registry): each module, saying its pinned version, that it is from PyPI,
    how to import it and each known difference from CPython
    (packages/pypi-<name>/known.json), and its public classes and functions"""
    import builtins
    reader = getattr(builtins, "__pyjs_package_registry__", None)
    reg = _json.loads(reader()) if reader is not None else None
    out = []
    for pid, pkg in sorted(((reg or {}).get("packages") or {}).items()):
        info = pkg.get("pypi")
        if not info:
            continue
        mods = sorted(m for m, p in reg["modules"].items() if p == pid and "." not in m)
        note = "From PyPI, pinned version %s (%s)" % (info["version"], pid.rsplit("@", 1)[0])
        try:
            differences = _json.loads(builtins.__pyjs_package_known__(pid))
        except Exception:
            differences = []  # (a browser that can't fetch the package now: its import below is left out too)
        reasons = {}  # (each reason once, with its tests)
        for k in differences:
            reasons.setdefault(k["reason"], []).append(k["test"].split(".")[-1])
        known = "".join(" Known difference: %s: %s." % (", ".join(tests), reason) for reason, tests in reasons.items())
        for modname in mods:
            about = _ABOUT.get(modname)
            summary = "%s %s: `import %s`.%s %s; imported on first use.%s" % (info["project"], info["version"], modname, " %s." % about if about else "", note, known)
            out.append({"name": modname, "module": modname, "kind": "module", "signature": "", "summary": summary, "doc": summary,
                        "examples": [], "open_problem": False, "catalog": False, "pypi": {"project": info["project"], "version": info["version"], "known": differences}})
            try:
                mod = __import__(modname)
            except Exception:
                continue
            for n in sorted(dir(mod)):
                full = modname + "." + n
                obj = getattr(mod, n, None)
                if n.startswith("_") or full in seen or not callable(obj) or isinstance(obj, type(_sys)):
                    continue
                where = getattr(obj, "__module__", None)
                if not (isinstance(where, str) and where.split(".")[0] == modname):
                    continue
                seen.add(full)
                summary = (_summary(obj) + " " if _summary(obj) else "") + "(%s.)" % note
                out.append({"name": full, "module": modname, "kind": "class" if isinstance(obj, type) else "function", "signature": "", "summary": summary,
                            "doc": summary, "examples": [], "open_problem": False, "catalog": False, "pypi": {"project": info["project"], "version": info["version"]}})
    return out


def _rest(seen, documented=()):
    """The index's entries for the public names not in seen"""
    import _python_examples as E
    out = []
    # (the documented functions' objects, for naming an alias by them)
    known = {}
    for name in list(documented) + list(E.SUMMARIES):
        index_name = next((m for m, _, _ in sorted(MODULES, key=lambda t: -len(t[0])) if name.startswith(m + ".")), None)
        if index_name is None:
            continue
        try:
            obj = getattr(_module(*next((mn, a) for i, mn, a in MODULES if i == index_name)), name[len(index_name) + 1:])
            known.setdefault(id(_bare(obj)), name)
        except Exception:
            pass
    for index_name, modname, attr in MODULES:
        try:
            mod = _module(modname, attr)
        except Exception:
            continue
        for n in sorted(dir(mod)):
            full = index_name + "." + n
            if n.startswith("_") or full in seen:
                continue
            obj = getattr(mod, n, None)
            if not callable(obj) or isinstance(obj, type(_sys)):
                continue
            # (a name another module defines, imported here: not this module's)
            where = getattr(obj, "__module__", None)
            if not index_name.startswith("numpy") and isinstance(where, str) and where.split(".")[0] not in (modname.split(".")[0], "_" + modname.split(".")[0]):
                continue
            seen.add(full)
            alias = known.get(id(_bare(obj)))
            summary = E.SUMMARIES.get(full) or (("Another name for %s." % alias) if alias and alias != full else _summary(obj))
            out.append({
                "name": full,
                "module": index_name,
                "kind": "class" if isinstance(obj, type) else "function",
                "signature": "",
                "summary": summary,
                "doc": summary,
                "examples": [],
                "open_problem": False,
                # (a public name with no catalog entry yet: catalog/python/missing.txt)
                "catalog": False,
            })
    return out


def main(argv):
    if "--index" in argv:
        print(_json.dumps(build_index(), separators=(",", ":")))
        return 0
    print("usage: sagebrush -m _python_docsearch --index")
    return 2


if __name__ == "__main__":
    _sys.exit(main(_sys.argv[1:]))
