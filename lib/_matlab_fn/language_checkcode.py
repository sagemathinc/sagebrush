"""checkcode's cyclomatic complexity (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

What is counted is the table of MathWorks' page on measuring code complexity: a function starts at 1; while, for,
parfor, if, elseif, try, && and || add 1 each, & and | only in the condition of an if, elseif or while; a switch adds 1
for each case (McCabe) or 1 in all (modified); else, catch, otherwise, return, break and continue add nothing.  The
page says nothing of nested functions, of operators in an anonymous function's body or an arguments block, or of code outside functions:
refused here.  So are the messages about possible problems: a list of only some of them would read as "no others"."""

import builtins as _builtins
import os as _os
import re as _re

import _matlab as _m
from _matlab import _err
from _matlab_fn import bi

_TOKEN = _re.compile(r"""(?P<num>(?:0[xX][0-9a-fA-F]+|0[bB][01]+)(?:[us]\d+)?|(?:\d+(?:\.(?![*/\\^']|\.\.)\d*)?|\.\d+)(?:[eEdD][+-]?\d+)?[ij]?)
    |(?P<name>[^\W\d]\w*)|(?P<op>&&|\|\||==|~=|!=|<=|>=|\.[*/\\^'?]|\S)""", _re.X)
_BLOCKS = {"if", "while", "for", "parfor", "switch", "try", "spmd"}
_KEYWORDS = _BLOCKS | {"function", "end", "else", "elseif", "case", "otherwise", "catch", "return", "break", "continue",
                       "global", "persistent", "classdef"}
# (the keywords after which a new statement can begin on the same line)
_THEN = {"else", "try", "otherwise", "spmd", "end", "return", "break", "continue"}
_COMMAND = _re.compile(r"[ \t]+(?:[^\W\d]|\d|['\"]|[-+*/\\^~<>:@.]+[^\s=\-+*/\\^~<>:@.(])")
_ASSIGNS = _re.compile(r"[ \t]+[-+*/\\^~<>:@.]*=")


def _tokens(src):
    """(kind, text, line, column, space before, bracket depth before it, whether it begins a statement); kind is
    "key", "name", "num", "str", "op" or "nl" (the end of a line that ends a statement)"""
    out = []
    nest = []       # the open brackets
    start = True    # at the start of a statement
    block = 0       # the depth of block comments
    for ln, line in enumerate(src.replace("\r\n", "\n").replace("\r", "\n").split("\n"), 1):
        s = line.strip()
        if s == "%{":
            block += 1
            continue
        if block:
            block -= s == "%}"
            continue
        i, n, joined = 0, len(line), False
        while i < n:
            c = line[i]
            if c in " \t\f\v\xa0\ufeff":
                i += 1
                continue
            if c == "%" or c == "!" and start and not nest:
                break
            if line.startswith("...", i):
                joined = True
                break
            spaced = i == 0 or line[i - 1].isspace()
            prev = out[-1] if out else None
            if c == '"' or c == "'" and not _transposes(prev, spaced, nest, start):
                j = i + 1
                while j < n and (line[j] != c or line.startswith(c, j + 1)):
                    j += 1 if line[j] != c else 2
                out.append(("str", line[i:j + 1], ln, i + 1, spaced, len(nest), start))
                start = False
                i = j + 1
                continue
            m = _TOKEN.match(line, i)
            t, kind = m.group(), m.lastgroup
            after_dot = prev is not None and prev[1] == "." and not spaced
            if kind == "name" and t in _KEYWORDS and not after_dot and not (nest and t == "end"):
                kind = "key"
            tok = (kind, t, ln, i + 1, spaced, len(nest), start)
            i = m.end()
            if kind == "name" and start and not nest and _COMMAND.match(line, i) and not _ASSIGNS.match(line, i):
                # (command syntax: the rest of the line is text)
                out.append(tok)
                break
            if t in "([{" and kind == "op":
                nest.append(t)
            elif t in ")]}" and kind == "op" and nest:
                nest.pop()
            out.append(tok)
            start = not nest and (t in (";", ",") or kind == "key" and t in _THEN)
        if not joined and not (nest and nest[-1] != "("):
            out.append(("nl", "\n", ln, n + 1, True, len(nest), False))
            start = not nest
    return out


def _transposes(prev, spaced, nest, start):
    """whether a ' after the token prev is the transpose"""
    if prev is None or start or prev[0] in ("key", "nl") or spaced and nest and nest[-1] != "(":
        return False
    return prev[0] in ("name", "num", "str") or prev[1] in (")", "]", "}", "'", ".'")


def _operand_end(t):
    return t[0] in ("name", "num", "str") or t[1] in (")", "]", "}", "'", ".'")


class _Function:
    def __init__(self, name):
        self.name = name        # its token
        self.count = {"cyc": 1, "modcyc": 1}


def _name_of(toks, k):
    """the token naming the function whose keyword is toks[k], and where its signature ends"""
    j, name = k + 1, None
    while j < len(toks) and toks[j][0] != "nl" and not (toks[j][1] in (";", ",") and toks[j][5] == 0):
        t = toks[j]
        if t[5] == 0 and t[1] == "=":
            name = None
        elif t[5] == 0 and t[0] == "name" and name is None:
            name = t
        elif t[5] == 0 and t[1] == ".":
            raise _refuse("a function whose name has a dot")
        j += 1
    if name is None:
        raise _refuse("a function without a name")
    return name, j


def _refuse(what):
    return _err("checkcode: the complexity of %s is not supported in Sagebrush." % what)


def _functions(src):
    """the file's functions with their complexities, in the file's order"""
    toks = _tokens(src)
    fns, stack = [], []     # stack: the open blocks, a _Function for a function's
    cur = None
    cond = False            # in the condition of an if, elseif or while
    anon = None             # the bracket depth at which an anonymous function began
    nested = False
    head = False            # nothing but arguments blocks yet in this function
    k = 0
    while k < len(toks):
        kind, t, ln, col, spaced, depth, start = toks[k]
        if kind == "nl" or start or cond and depth == 0 and (t in (",", ";") or kind == "key" or
                                                            spaced and kind in ("name", "num", "str") and _operand_end(toks[k - 1])):
            cond = False
        if anon is not None and (depth < anon or depth == anon and (kind == "nl" or t in (",", ";", ")", "]", "}"))
                                 or kind == "op" and t in (")", "]", "}") and depth == anon):
            anon = None
        if kind == "nl" or kind == "op" and t in (",", ";"):
            k += 1
            continue
        if kind == "key" and t == "classdef":
            raise _refuse("a class definition file")
        if kind == "key" and t == "function":
            name, k = _name_of(toks, k)
            if any(not isinstance(b, _Function) for b in stack):
                raise _refuse("a function inside a block")
            nested = nested or bool(stack)
            cur = _Function(name)
            fns.append(cur)
            stack.append(cur)
            head = True
            continue
        if cur is None:
            raise _refuse("a script")
        if head and start and t == "arguments" and _arguments_block(toks, k):
            stack.append(t)
            k += 1
            while k < len(toks) and not (toks[k][0] == "key" and toks[k][1] == "end"):
                if toks[k][1] in ("&&", "||"):
                    raise _refuse("an arguments block with %s in it" % toks[k][1])
                k += 1
            continue
        if not (kind == "key" and t == "end"):
            head = False
        add = 0, 0
        if kind == "key":
            if t in _BLOCKS:
                stack.append(t)
            if t in ("if", "while", "for", "parfor", "elseif", "try"):
                add = 1, 1
            elif t == "switch":
                add = 0, 1
            elif t == "case":
                add = 1, 0
            elif t == "end":
                if not stack:
                    raise _refuse("a script")
                b = stack.pop()
                if isinstance(b, _Function):
                    cur = next((f for f in reversed(stack) if isinstance(f, _Function)), None)
                k += 1
                continue
            if t in ("if", "elseif", "while"):
                cond = True
        elif kind == "op":
            if t == "@" and k + 1 < len(toks) and toks[k + 1][1] == "(" and anon is None:
                anon = depth
            elif t in ("&&", "||") or t in ("&", "|") and cond:
                if anon is not None:
                    raise _refuse("an anonymous function with %s in it" % t)
                add = 1, 1
        cur.count["cyc"] += add[0]
        cur.count["modcyc"] += add[1]
        k += 1
    if any(not isinstance(b, _Function) for b in stack):
        raise _refuse("a file with a block that has no end")
    # (functions without an end of their own: each one ends where the next begins, and none is nested)
    if nested and len(stack) != len(fns):
        raise _refuse("nested functions")
    if not fns:
        raise _refuse("a file without functions")
    return fns


def _arguments_block(toks, k):
    """whether the name arguments at toks[k] opens a block: alone on its line, or with (Input), (Output), (Repeating)"""
    j = k + 1
    if j < len(toks) and toks[j][1] == "(":
        while j < len(toks) and toks[j][1] != ")":
            if toks[j][0] not in ("op", "name") or toks[j][0] == "name" and toks[j][1] not in ("Input", "Output", "Repeating"):
                return False
            j += 1
        j += 1
    return j >= len(toks) or toks[j][0] == "nl"


def _locate(name, full):
    """the path of the file called name: as given with -fullpath, else in the current folder or on the search path"""
    ext = _os.path.splitext(name)[1].lower()
    if ext in (".mlx", ".mlapp"):
        raise _err("checkcode: %s files are not supported in Sagebrush." % ext)
    p = None
    if full:
        p = name if _os.path.isfile(name) else None
    else:
        host = _m._path_files()
        if host is not None:
            p = host.find_file(name) if ext == ".m" else host.find(name) if host._isvarname(name) else host.find_file(name + ".m")
    if p is None:
        raise _err("checkcode: there is no file %s in the current folder or on the search path." % name)
    return p


def _source(path):
    """the file's text, if MATLAB mode can parse it"""
    with open(path, encoding="utf-8-sig", errors="replace") as fh:
        src = fh.read()
    host = getattr(_builtins, "__pyjs_host__", None)
    if host is not None and "\nraise _m.MatlabError(" in host("matlab_path_file", src, path, path, "")[:80]:
        raise _refuse("a file with a syntax error")
    return src


@bi("checkcode")
def checkcode_(nargout, *args):
    """checkcode(file, '-cyc') or '-modcyc': prints the cyclomatic complexity of each function in a file"""
    names, options = [], []
    for a in args:
        if not _m._istext(a):
            raise _err("checkcode: more than one file in a call, or a name that isn't text, is not supported in Sagebrush.")
        t = _m._text(a)
        (options if t.startswith("-") else names).append(t)
    if not names:
        raise _err("Not enough input arguments.", "MATLAB:minrhs")
    if len(names) > 1:
        raise _err("checkcode: more than one file in a call is not supported in Sagebrush.")
    known = {"-cyc", "-modcyc", "-notok", "-fullpath"}
    for o in options:
        if o not in known:
            raise _err("checkcode: the option '%s' is not supported in Sagebrush." % o)
    kinds = [k for k in ("cyc", "modcyc") if "-" + k in options]
    if not kinds:
        raise _err("checkcode: the search for possible problems is not supported in Sagebrush, only the complexity of "
                   "functions: checkcode(file, '-cyc') or checkcode(file, '-modcyc').")
    if len(kinds) > 1:
        raise _err("checkcode: '-cyc' and '-modcyc' in one call are not supported in Sagebrush.")
    if nargout:
        raise _err("checkcode: output arguments are not supported in Sagebrush: the complexity is printed only.")
    kind = kinds[0]
    for f in _functions(_source(_locate(names[0], "-fullpath" in options))):
        _, name, ln, col, *_rest = f.name
        cols = "%d-%d" % (col, col + len(name) - 1) if len(name) > 1 else "%d" % col
        _m._write("L %d (C %s): The %s cyclomatic complexity of '%s' is %d.\n" % (
            ln, cols, "McCabe" if kind == "cyc" else "modified", name, f.count[kind]))
    _m.warning_("checkcode in Sagebrush shows the complexity only: the code was not searched for possible problems.", note=True)
    return _m.NOVAL
