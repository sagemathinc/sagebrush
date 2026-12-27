"""What the files of lib/_matlab_fn/files_*.py share: names of files as arguments, and the wildcard *.

The rules are those of the documentation of dir, copyfile, movefile and fileattrib: * stands for any number of
characters of a name, in a folder's name for one level, and *.* only for names with an extension.  Where a page leaves
something open, the function refuses in words or its catalog entry says what Sagebrush does."""

import os as _os

import _fs
import _matlab as _m
from _matlab import Str, StrArr, Cell, _err, _istext, _text


def name_of(v, fname, what="file name"):
    """one local file or folder name, given as a character vector or string scalar"""
    if type(v) is Str and v.s is None or not _istext(v) or _m._dims(v)[0] > 1:
        raise _err("%s: the %s must be a character vector or a string scalar." % (fname, what))
    return local(_text(v), fname)


def local(t, fname):
    """t as a path of this computer, ~ its home folder; a URL is refused"""
    if "://" in t:
        raise _err("%s: files at a URL (%s) are not supported in Sagebrush." % (fname, t))
    if "\0" in t:
        raise _err("%s: a file name can't contain char(0)." % fname)
    return _os.path.expanduser(t)


def names_of(v, fname):
    """the names in a character vector, string array or cell array of character vectors (None: a missing string), and
    the array's size"""
    if type(v) is StrArr:
        return [None if t is None else local(t, fname) for t in v.a], v.shape
    if type(v) is Cell:
        return [name_of(x, fname, "cell array's element") for x in v.a], v.shape
    if type(v) is Str and v.s is None:
        return [None], (1, 1)
    return [name_of(v, fname)], (1, 1)


def real(p):
    """p with its links followed (os.path.realpath doesn't here); a last part that isn't there stays as it is"""
    r = _fs.realpath(p)
    if r is None:
        d, base = _os.path.split(_os.path.abspath(p))
        r = _os.path.join(real(d), base) if base else d
    return r


def identity(st):
    """what tells a file from every other, of its os.stat: the numbers of its disk and file, and what else two names of
    one file have in common (a number beyond 2^53 is rounded here)"""
    return st.st_dev, st.st_ino, st.st_size, st.st_mtime_ns


def full(p):
    """p as an absolute path without . and .. in it, naming what the system finds at p (a .. after a link leaves the
    link's target)"""
    a = _os.path.abspath(p)
    if ".." in p.split("/"):
        d, base = _os.path.split(p.rstrip("/"))
        if base in ("", ".", ".."):
            return real(p) if _os.path.lexists(p) else a
        if _os.path.isdir(d or "."):
            return _os.path.join(real(d or "."), base)
    return a


def matcher(pat):
    """whether a name matches the pattern: * any number of characters, *.* only a name with an extension"""
    if pat == "*.*":
        return lambda s: "." in s and s not in (".", "..")
    # (by its parts between the stars, each at its first place after the one before: no backtracking)
    parts = pat.split("*")
    if len(parts) == 1:
        return lambda s: s == pat
    head, mid, tail = parts[0], [p for p in parts[1:-1] if p], parts[-1]

    def f(s):
        if len(s) < len(head) + len(tail) or not s.startswith(head) or not s.endswith(tail):
            return False
        k, end = len(head), len(s) - len(tail)
        for p in mid:
            k = s.find(p, k, end)
            if k < 0:
                return False
            k += len(p)
        return True
    return f


def check_pattern(t, fname, deep=False):
    """an error for a pattern no page describes"""
    if "?" in t and not _os.path.lexists(t):
        raise _err("%s: only * is a wildcard in Sagebrush, not ? (%s)." % (fname, t))
    for c in t.split("/"):
        if "**" in c and not (deep and c == "**"):
            raise _err("%s: %s" % (fname, "only file separators can stand beside ** (%s)." % t if deep
                                   else "the wildcard ** is not supported in Sagebrush here (%s)." % t))


def expand(t, fname):
    """the files and folders a name with * stands for, in order.  A name that starts with a dot is taken only by a
    pattern that starts with one: a note says when some were left out"""
    check_pattern(t, fname)
    if "*" not in t:
        return [t] if _os.path.lexists(t) else []
    comps = [c for c in t.split("/") if c]
    if t.endswith("/"):
        raise _err("%s: a pattern can't end in a file separator (%s)." % (fname, t))
    at = ["/" if t.startswith("/") else ""]
    hidden = 0
    for k, c in enumerate(comps):
        out = []
        for d in at:
            if "*" not in c:
                p = _os.path.join(d, c)
                if _os.path.lexists(p) if k == len(comps) - 1 else _os.path.isdir(p):
                    out.append(p)
                continue
            f = matcher(c)
            try:
                names = sorted(_os.listdir(d or "."))
            except OSError:
                continue
            for n in names:
                p = _os.path.join(d, n)
                if not f(n) or k < len(comps) - 1 and not _os.path.isdir(p):
                    continue
                if n.startswith(".") and not c.startswith("."):
                    hidden += 1
                    continue
                out.append(p)
        at = out
    if hidden:
        _m.warning_("%s: %d hidden item%s (names that start with a dot) that %s would take %s left alone."
                    % (fname, hidden, "" if hidden == 1 else "s", t, "was" if hidden == 1 else "were"), note=True)
    return at


def columns(names):
    """names in columns, down first, as wide as the window allows"""
    if not names:
        return ""
    w = max(len(n) for n in names) + 2
    per = max(1, _m._WIDTH // w)
    rows = (len(names) + per - 1) // per
    return "".join("".join(n.ljust(w) for n in names[r::rows]).rstrip() + "\n" for r in range(rows))


def option(v, fname, name, allowed):
    """a name-value argument's text value, one of the allowed"""
    t = _text(v) if _istext(v) else None
    if t is None or t.lower() not in allowed:
        raise _err("%s: %s must be %s." % (fname, name, " or ".join('"%s"' % a for a in allowed)))
    return t.lower()
