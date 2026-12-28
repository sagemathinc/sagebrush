"""help, lookfor, doc, docsearch, demo, echodemo (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first
call).

The reference text is Sagebrush's own: the function catalog (lib/_catalog.py) and, for a built-in without an entry, its
docstring and examples (lib/_matlab_docsearch.py). A program's own text is the comments of its files, as MathWorks' pages
on help for programs, classes and folders say where they stand: right below the function or classdef line (or below the
function's arguments blocks), at the start of a script; above a property, event or enumeration member, or else on its
line; a folder's Contents.m. What is ours, as the pages leave it open: letters' case does not matter to lookfor and
docsearch, lookfor finds its keyword inside words too, and the words said where nothing is found.
"""

import os as _os
import re as _re
import sys as _sys
import textwrap as _textwrap

import _matlab as _m
import _matlab_files as _files
from _matlab import NOVAL, _err, _istext, _text, _write
from _matlab_fn import bi

_OPERATORS = {"+": "plus", "-": "minus", "*": "mtimes", ".*": "times", "/": "mrdivide", "./": "rdivide", "\\": "mldivide", ".\\": "ldivide",
              "^": "mpower", ".^": "power", "'": "ctranspose", ".'": "transpose", "==": "eq", "~=": "ne", "<": "lt", "<=": "le", ">": "gt",
              ">=": "ge", "&": "and", "|": "or", "~": "not", ":": "colon"}
_KEYWORDS = ("break case catch classdef continue else elseif end for function global if otherwise parfor persistent return "
             "spmd switch try while").split()
_COMPILED = ("clear", "clearvars", "exist", "who", "whos", "which", "run", "load", "save")  # (the translator's own)


def _word(fname, nargout, args, what):
    """the one text argument, or None without one"""
    if nargout >= 1:
        raise _err("%s with an output is not supported in Sagebrush: it only displays." % fname)
    if not args:
        return None
    if len(args) > 1:
        raise _err("Too many input arguments.", "MATLAB:TooManyInputs")
    t = _text(args[0]).strip() if _istext(args[0]) and _m._dims(args[0])[0] == 1 else ""
    if not t:
        raise _err("%s: the %s must be a character vector or a string scalar with some text in it." % (fname, what))
    return t


def _line(name, text):
    return "%-30s - %s" % (name, text) if text else name


# ---- the reference: the catalog and the built-ins' docstrings

_state = {}


def _catalog_entries():
    if "catalog" not in _state:
        import _catalog
        _state["catalog"] = {e["name"]: e for _, e in _catalog.load("matlab")}
    return _state["catalog"]


def _entry(name):
    """the reference entry of a function of MATLAB mode, or None"""
    e = _catalog_entries().get(name)
    if e is not None:
        return e
    b = _m._B.get(name)
    if b is None or name.startswith("_"):
        return None
    if not b.f.__doc__ and getattr(b.f, "_lazy_module", None):
        # (a stub: its file has the text)
        __import__(b.f._lazy_module)
        b = _m._B[name]
    from _matlab_docsearch import _clean
    from _matlab_examples import examples
    doc = _clean(b.f.__doc__)
    return {"name": name, "signature": "", "summary": " ".join(doc.split("\n\n")[0].split()), "doc": "\n\n".join(doc.split("\n\n")[1:]),
            "examples": [{"code": c, "expected": x} for c, x in examples().get(name, [])]}


def _entries():
    """every function Sagebrush has, by name"""
    if "all" not in _state:
        import _matlab_docsearch
        names = set(_matlab_docsearch.public_names())  # (this loads every built-in's file)
        names.update(n for n, e in _catalog_entries().items())
        _state["all"] = [_entry(n) for n in sorted(names, key=lambda n: (n.lower(), n))]
    return [e for e in _state["all"] if e.get("status") != "absent"]


def _namespace(name):
    """the entries of the functions and classes in a namespace of MATLAB mode's own (containers)"""
    names = [n for n in set(_m._B) | set(_catalog_entries()) if n.startswith(name + ".")]
    return [e for e in map(_entry, sorted(names)) if e.get("status") != "absent"]


def _wrap(text, indent):
    out = []
    for ln in text.split("\n"):
        lead = ln[:len(ln) - len(ln.lstrip())]
        out.extend(_textwrap.wrap(ln.strip(), 78, initial_indent=indent + lead, subsequent_indent=indent + lead, break_long_words=False,
                                  break_on_hyphens=False) or [""])
    return out


def _show_entry(e):
    out = ["%s - %s" % (e["name"], e["summary"]) if e["summary"] else e["name"]]
    if e.get("status") == "absent":
        out += ["", "    Sagebrush does not have this function yet."] + _wrap("Instead: " + e["alternative"], "    ")
    if e.get("signature"):
        out += ["", "    Syntax"] + ["      " + s for s in e["signature"].split("\n")]
    if e.get("doc"):
        out += [""] + _wrap(e["doc"], "    ")
    if e.get("examples") and e.get("status") != "absent":
        out += ["", "    Examples"]
        for x in e["examples"]:
            out += ["      >> " + c for c in x["code"].split("\n")] + ["      " + r if r else "" for r in x["expected"].strip("\n").split("\n")] + [""]
        out.pop()
    if e.get("differs"):
        out += ["", "    In Sagebrush"]
        for d in e["differs"]:
            w = _wrap(d, "        ")
            out += ["      - " + w[0].strip()] + w[1:]
    if e.get("see_also"):
        out += [""] + _wrap("See also " + ", ".join(e["see_also"]), "    ")
    if len(out) == 1 and not e["summary"]:
        out = ["%s is built into Sagebrush, which has no help text for it yet." % e["name"]]
    _write("\n".join(out) + "\n\n")


# ---- a program's own help: the comments of its files


def _read(path):
    try:
        with open(path, encoding="utf-8", errors="replace") as fh:
            return fh.read().split("\n")
    except OSError:
        raise _err("Could not open file %s." % path)


def _comment(lines, i):
    """the comment lines from line i on, without their signs, up to the first line that isn't a comment, and that
    line's number; a block between %{ and %} is part of it"""
    out = []
    while i < len(lines):
        s = lines[i].strip()
        if s == "%{":
            depth = 1
            i += 1
            while i < len(lines) and depth:
                t = lines[i].strip()
                depth += (t == "%{") - (t == "%}")
                if depth:
                    out.append(lines[i].rstrip())
                i += 1
        elif s.startswith("%"):
            out.append(s.lstrip("%"))
            i += 1
        else:
            break
    return out, i


def _parts(line):
    """a line's code, whether ... after it continues the statement, and its comment (None: none); a quote after a name, a
    bracket, a dot or a quote is a transpose, and two quotes within a text are one of its characters"""
    q, end, k = None, None, 0
    while k < len(line):
        c = line[k]
        if end is not None:
            # (what follows ... is no code)
            if c == "%":
                return line[:end], True, line[k + 1:]
        elif q:
            if c == q and line[k + 1:k + 2] == q:
                k += 1
            elif c == q:
                q = None
        elif c == "%":
            return line[:k], False, line[k + 1:]
        elif line.startswith("...", k):
            end = k
        elif c == '"' or c == "'" and not (k and (line[k - 1].isalnum() or line[k - 1] in "_)]}.'")):
            q = c
        k += 1
    return line if end is None else line[:end], end is not None, None


def _statement(lines, i):
    """the statement that starts at line i, its lines continued by ... joined, and the number of the line after it"""
    out, more = "", True
    while more and i < len(lines):
        code, more, _ = _parts(lines[i])
        i += 1
        out += code + " " if more else code
    return out.strip(), i


def _below(lines, i):
    """the comment right below a function's or a class's line, i the number of the line after it, or right below the
    function's arguments blocks"""
    text, _ = _comment(lines, i)
    while not text:
        while i < len(lines) and not lines[i].strip():
            i += 1
        if i == len(lines) or not _re.match(r"arguments\b(?!\s*=)", lines[i].strip()):
            break
        while i < len(lines) and not _re.match(r"end\b", lines[i].strip()):
            i += 1
        i += 1
        text, _ = _comment(lines, i)
    return text


def _file_help(path):
    """a program file's help text, a list of lines"""
    if path.endswith((".mlx", ".mlapp")):
        raise _err("help: Sagebrush does not read %s files (live code files and apps) yet." % _os.path.splitext(path)[1])
    lines = _read(path)
    i = 0
    while i < len(lines) and not lines[i].strip():
        i += 1
    top, i = _comment(lines, i)
    while i < len(lines) and (not lines[i].strip() or lines[i].strip().startswith("%")):
        i += 1 if not lines[i].strip() else _comment(lines, i)[1] - i
    if i < len(lines) and _re.match(r"(function|classdef)\b", lines[i].strip()):
        return _below(lines, _statement(lines, i)[1]) or top
    return top


def _member_help(path, name):
    """the help text of a class's method, property, event or enumeration member in its classdef file; None: it has no
    such member"""
    lines = _read(path)
    i, block, above = 0, None, []
    while i < len(lines):
        s = lines[i].strip()
        if s.startswith("%"):
            above, i = _comment(lines, i)
            continue
        if not s:
            above = []
            i += 1
            continue
        first = i
        st, i = _statement(lines, i)
        if block:
            if _re.match(r"end\b", st):
                block = None
            elif _re.match(r"%s\b" % _re.escape(name), st):
                own = _parts(lines[first])[2]
                text = above or ([own] if own else [])
                return [" %s - %s" % (name, text[0].strip())] + text[1:] if text else []
        elif _re.match(r"(properties|events|enumeration)\s*(\(.*\))?$", st):
            block = st
        else:
            m = _re.match(r"function\s+(?:(?:\[[^\]]*\]|\w+)\s*=\s*)?([\w.]+)", st)
            if m and m.group(1) == name:
                return _below(lines, i)
        above = []
    return None


def _show(text, name):
    if any(t.strip() for t in text):
        _write("\n".join(t.rstrip() for t in text) + "\n\n")
    else:
        _write("%s has no help text.\n" % name)


def _first(text, name):
    """a help text's first line, without the name it may start with"""
    s = next((t.strip() for t in text if t.strip()), "")
    head, _, rest = s.partition(" ")
    return _re.sub(r"^-+\s*", "", rest.strip()) if head.lower() == name.lower() and rest.strip() else s


def _is_file(p):
    try:
        return _os.path.isfile(p)
    except (OSError, ValueError):
        return False


def _is_dir(p):
    try:
        return _os.path.isdir(p)
    except (OSError, ValueError):
        return False


def _find(name):
    """the program file a name, a partial path (folder/name) or a path is, or None"""
    base = name[:-2] if name.endswith(".m") else name
    if "/" not in name:
        if base != name:
            return _files.find_file(name)
        return _files.find(name) if all(name.split(".")) else None
    if _is_file(base + ".m"):
        return base + ".m"
    if _os.path.isabs(name):
        return None
    folder, _, f = base.rpartition("/")
    for d in _files._dirs():
        if ("/" + d.strip("/")).endswith("/" + folder) and _is_file(_os.path.join(d, f + ".m")):
            return _os.path.join(d, f + ".m")
        for sub in (folder, "@" + folder):
            if _is_file(_os.path.join(d, sub, f + ".m")):
                return _os.path.join(d, sub, f + ".m")
    return None


def _member(name):
    """(the class's file, the member) that class.member or class/member names, or None"""
    cls, _, member = name.replace("/", ".").rpartition(".")
    if not all(cls.split(".")) or not member.isidentifier() or not _files.is_class(cls):
        return None
    return _files.find(cls), member


def _folder(name):
    """the folder that a name, a partial path or a path is, or the namespace's of the name; None: none"""
    name = name.rstrip("/") or "/"
    if _os.path.isabs(name):
        return name if _is_dir(name) else None
    for d in _files._dirs():
        if ("/" + d.strip("/")).endswith("/" + name):
            return d
        for sub in (name, _os.path.join(*["+" + p for p in name.split(".")]) if all(name.split(".")) else name):
            if _is_dir(_os.path.join(d, sub)):
                return _os.path.join(d, sub)
    return None


def _show_folder(name, d):
    c = _os.path.join(d, "Contents.m")
    if _is_file(c):
        text = _comment(_read(c), 0)[0]
        if any(t.strip() for t in text):
            _show(text, name)
        else:
            _write("%s is a folder.\n" % name)
        return
    out = []
    for f in sorted(_os.listdir(d), key=lambda f: (f.lower(), f)):
        n, ext = _os.path.splitext(f)
        if ext == ".m":
            out.append("    " + _line(n, _first(_file_help(_os.path.join(d, f)), n)))
        elif ext in (".mlx", ".mlapp"):
            out.append("    " + _line(n, "(a %s file, which Sagebrush does not read)" % ext))
    _write("Contents of %s:\n\n%s\n\n" % (name, "\n".join(out)) if out else "%s is a folder without program files.\n" % name)


# ---- help


def _caller():
    """(whether the program's code that called help is a function's, the names of its file or session)"""
    f = _sys._getframe(1)
    while f is not None and f.f_code.co_filename.endswith(".py"):
        f = f.f_back
    return (False, {}) if f is None else (f.f_code.co_name != "<module>", f.f_globals)


def _named(name):
    """what the calling code has under a name: a variable's value, or a function of the program; None: neither. A
    function's own variables can't be read here"""
    inside, ns = _caller()
    v = ns.get("_k_" + name if name in _m._PYKW else name)
    return None if isinstance(v, _m.Undef) or inside and type(v) is not _m.Function else v


def _own_help(name, member=False):
    """displays the help text of a program's own file or class member; False: there is none of the name. member: the name
    is a variable's class and one of its members, so C.m is the member m, not the file"""
    p = None if member and _member(name) else _find(name)
    if p is not None:
        _show(_file_help(p), name)
        return True
    m = _member(name)
    text = _member_help(*m) if m else None
    if text is None:
        return False
    _show(text, name)
    return True


def _reference(name):
    """displays Sagebrush's reference text; False: there is none of the name"""
    e = _entry(name)
    if e is not None:
        _show_entry(e)
    elif name in _KEYWORDS or name in _COMPILED:
        _write("%s is built into Sagebrush, which has no help text for it yet.\n" % name)
    return e is not None or name in _KEYWORDS or name in _COMPILED


@bi("help")
def help_(nargout, *args):
    """help name displays the help text of a function, class, method, property, variable's class, namespace or folder"""
    name = _word("help", nargout, args, "name")
    if name is None:
        raise _err("help without a name is not supported in Sagebrush: use help NAME, or lookfor WORD to find a function.")
    name = _OPERATORS.get(name, name)
    var, dot, rest = name.partition(".")
    v = _named(var) if var.isidentifier() else None
    found = v is not None and type(v) is not _m.Function
    if found:
        cls = _text(_m._B["class"].call(1, [v]))
        _write("--- help for %s ---\n\n" % (cls + "/" + rest if dot else cls))
        name = cls + dot + rest
    elif type(_named(name)) is _m.Function and _find(name) is None:
        _write("%s is a function of this program, whose comments Sagebrush does not keep.\n" % name)
        return NOVAL
    d = _folder(name)
    if not name.endswith("/") and (_own_help(name, found and bool(dot)) or _reference(name)):
        if d is not None and not found:
            _write("There is also a folder %s: help %s/\n" % (name, name))
    elif d is not None and not found:
        _show_folder(name.rstrip("/") or name, d)
    elif _namespace(name):
        _write("Contents of %s:\n\n%s\n\n" % (name, "\n".join("    " + _line(e["name"], e["summary"]) for e in _namespace(name))))
    else:
        _write("Sagebrush has no help text for '%s'. To search the help texts: lookfor WORD\n" % name)
        if _caller()[0]:
            _write("(In a function, help does not see the function's variables: use help with the name of the class.)\n")
    return NOVAL


# ---- lookfor


def _own_files():
    """(name, help text) of the program files in the current folder and on the path, the first of each name"""
    seen = set()
    for d in _files._dirs():
        try:
            names = sorted(_os.listdir(d))
        except OSError:
            continue
        for f in names:
            n = f[:-2]
            if f.endswith(".m") and _files._isvarname(n) and n not in seen and _is_file(_os.path.join(d, f)):
                seen.add(n)
                try:
                    yield n, _file_help(_os.path.join(d, f))
                except _m.MatlabError:
                    continue  # (a file that can't be read)


@bi("lookfor")
def lookfor_(nargout, *args):
    """lookfor keyword lists the functions with the keyword in their name or the first line of their help text;
    lookfor keyword -all searches the whole help text and shows the lines that have it"""
    args = list(args)
    every = len(args) == 2 and _istext(args[1]) and _text(args[1]).lower() == "-all"
    if len(args) == 2 and not every:
        raise _err("lookfor: the only option is -all.")
    word = _word("lookfor", nargout, args[:1] if every else args, "keyword")
    if word is None:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    low = word.lower()
    out = []
    own = [(n, _first(text, n), text) for n, text in _own_files()]
    names = {n for n, _, _ in own}
    for e in _entries():
        if e["name"] not in names:
            own.append((e["name"], e["summary"], e))
    for n, first, body in own:
        hit = low in n.lower() or low in first.lower()
        if not every:
            if hit:
                out.append(_line(n, first))
            continue
        if type(body) is dict:
            parts = body.get("signature", "").split("\n") + _re.split(r"\n+|(?<=[.!?])\s+(?=[A-Z`'])", body.get("doc") or "")
            if any(low in n.lower() for n in body.get("see_also") or []):
                parts.append("See also " + ", ".join(body["see_also"]))
        else:
            k = next((k for k, t in enumerate(body) if t.strip()), 0)
            parts = body[k + 1:]
        lines = [w for p in parts if low in p.lower() or p.startswith("See also ") and type(body) is dict for w in _wrap(p.strip(), "    ")]
        if hit or lines:
            out += ["%s:" % n, " %s - %s" % (n, first) if first else " " + n] + lines + [""]
    _write("\n".join(out).rstrip("\n") + "\n" if out else "No help text has '%s'.\n" % word)
    return NOVAL


# ---- doc and docsearch


def _query(text):
    """docsearch's expression as a test of a page's text: words, "exact phrases", * for letters within a word, and
    NOT, OR, AND in the order they bind; words side by side are joined by AND"""
    toks = _re.findall(r'"[^"]*"?|[^\s"]+', text)
    pos = [0]

    def bad(why):
        return _err("docsearch: " + why)

    def term():
        if pos[0] == len(toks) or toks[pos[0]] in ("AND", "OR"):
            raise bad("AND, OR and NOT need a word or a phrase after them, and AND and OR one before them.")
        t = toks[pos[0]]
        pos[0] += 1
        if t == "NOT":
            f = term()
            return lambda s: not f(s)
        if t[0] == '"':
            words = t[1:-1].split() if len(t) > 1 and t[-1] == '"' else []
            if not words:
                raise bad("a phrase needs a quotation mark at both ends and a word between them.")
            if "*" in t:
                raise bad("the wildcard * can't be used within an exact phrase.")
            rx = r"\W+".join(_re.escape(w) for w in words)
        else:
            if t[0] == "*":
                raise bad("the wildcard * can't be used at the start of a word.")
            rx = r"\w*".join(_re.escape(w) for w in t.split("*"))
        r = _re.compile(r"(?<!\w)" + rx + r"(?!\w)", _re.I)
        return lambda s: r.search(s) is not None

    def either():
        fs = [term()]
        while pos[0] < len(toks) and toks[pos[0]] == "OR":
            pos[0] += 1
            fs.append(term())
        return lambda s: any(f(s) for f in fs)

    if len(_re.sub(r'[\s*"]', "", text)) < 2:
        raise bad("the expression needs at least two characters other than the wildcard *.")
    fs = [either()]
    while pos[0] < len(toks):
        if toks[pos[0]] == "AND":
            pos[0] += 1
        fs.append(either())
    return lambda s: all(f(s) for f in fs)


def _search(text):
    test = _query(text)
    return [_line(e["name"], e["summary"]) for e in _entries()
            if test("\n".join([e["name"], e["summary"], e.get("signature") or "", e.get("doc") or "", " ".join(e.get("see_also") or [])]))]


@bi("docsearch")
def docsearch_(nargout, *args):
    """docsearch expression lists the functions whose reference text matches: words, "exact phrases", NOT, OR, AND, and
    the wildcard *. MATLAB opens its results in a web browser; Sagebrush writes them"""
    if args and all(_istext(a) for a in args):
        args = [_m.Char(" ".join(_text(a) for a in args))]  # (the words of a command: docsearch plot tools)
    text = _word("docsearch", nargout, args, "expression")
    if text is None:
        raise _err("docsearch without an expression is not supported in Sagebrush: it has no documentation home page to open here.")
    out = _search(text)
    _write("\n".join(out) + "\n" if out else "No reference text matches %s\n" % text)
    return NOVAL


@bi("doc")
def doc_(nargout, *args):
    """doc name displays a function's reference text, else the help text in the program file name.m, else what a search
    for the name finds. MATLAB opens a web browser; Sagebrush writes the text"""
    name = _word("doc", nargout, args, "name")
    if name is None:
        raise _err("doc without a name is not supported in Sagebrush: it has no documentation home page to open here. Use doc NAME.")
    name = _OPERATORS.get(name, name)
    if _reference(name) or _own_help(name):
        return NOVAL
    out = _search('"%s"' % name.replace('"', " ")) if len(_re.sub(r"[\s*\"]", "", name)) >= 2 and "*" not in name else []
    _write("Sagebrush has no reference text for '%s'.\n" % name)
    if out:
        _write("Functions whose text mentions it:\n\n" + "\n".join(out) + "\n")
    return NOVAL


# ---- MathWorks' examples


@bi("demo")
def demo_(nargout, *args):
    """refused: demo opens the pages of MathWorks' example programs, which Sagebrush does not have"""
    raise _err("demo is not supported in Sagebrush: it opens MathWorks' own examples, which Sagebrush does not have. "
               "help NAME shows examples of a function.")


@bi("echodemo")
def echodemo_(nargout, *args):
    """refused: echodemo runs a script section by section, waiting for a click on a link after each"""
    raise _err("echodemo is not supported in Sagebrush: it waits for a click on a link after each section of a script. "
               "To run the whole script: run NAME")
