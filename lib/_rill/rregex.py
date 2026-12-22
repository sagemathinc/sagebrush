"""R's extended regular expressions (its default regex, TRE), as Python's re reads them, for patterns matched
against names: dplyr's matches() and ls(pattern =).  Moved here from dplyr/tidyselect.py unchanged.

What differs, observed with R 4.5.3 as a black box: a bracket expression's POSIX classes ([[:digit:]]) are ranges
here, a backslash inside brackets is itself, and $ is the end of the name (never before a final newline, as
Python's is).  Refused: a class Rill doesn't map, an equivalence class or collating element, and a class used where
a name isn't ASCII (R's classes take the locale's letters).
"""

from .eval import NotSupported

# (POSIX character classes in a bracket expression, as ASCII ranges: Python's re has no such classes)
_POSIX = {"alpha": "a-zA-Z", "digit": "0-9", "alnum": "a-zA-Z0-9", "upper": "A-Z", "lower": "a-z",
          "space": " \\t\\n\\r\\f\\v", "blank": " \\t", "xdigit": "0-9A-Fa-f",
          "punct": "!-/:-@\\[-`{-~", "cntrl": "\\x00-\\x1f\\x7f", "print": " -~", "graph": "!-~"}


# (TRE's word characters: letters, the ASCII digits and "_", R 4.5.3 in C.UTF-8: "\u00b2" is no word character, "\u00e9"
# is one.  Python's \\w also takes other alphanumerics, which _word() leaves out for the names at hand)
def _word(names):
    import re
    odd = sorted({c for n in names for c in n if not c.isascii() and c.isalnum() and not c.isalpha()})
    letters = "[^\\W\\d_]" if not odd else "(?:(?![%s])[^\\W\\d_])" % re.escape("".join(odd))
    return "(?:%s|[0-9_])" % letters


def translate(p, names, what):
    """Pattern p as Python's re reads R's extended regular expressions; names, the strings it will be matched
    against; what, the call a refusal names ("matches()")."""
    out, i, used = [], 0, False
    while i < len(p):
        c = p[i]
        if c == "\\":
            # (TRE's word boundaries: \< starts a word, \> ends one; R 4.5.3's ls(pattern = "\\<x") lists x, #16133)
            esc = p[i:i + 2]
            if esc in ("\\<", "\\>"):
                w = _word(names)
                out.append("(?<!%s)(?=%s)" % (w, w) if esc == "\\<" else "(?<=%s)(?!%s)" % (w, w))
            else:
                out.append(esc)
            i += 2
            continue
        if c != "[":
            # ($ is the end of the name, never before a final newline as Python's is)
            out.append("\\Z" if c == "$" else c)
            i += 1
            continue
        # (a bracket expression: "]" first, or after "^", is a literal)
        j = i + 1
        body = ["["]
        if j < len(p) and p[j] == "^":
            body.append("^")
            j += 1
        if j < len(p) and p[j] == "]":
            body.append("\\]")
            j += 1
        while j < len(p) and p[j] != "]":
            if p.startswith("[:", j):
                k = p.find(":]", j + 2)
                cls = p[j + 2:k] if k >= 0 else None
                if cls not in _POSIX:
                    raise NotSupported("%s with this character class" % what)
                body.append(_POSIX[cls])
                used = True
                j = k + 2
            elif p.startswith("[=", j) or p.startswith("[.", j):
                raise NotSupported("%s with this bracket expression" % what)
            else:
                # (a backslash is itself inside brackets, R 4.5.3: "[\\.]" matches "." or "\\")
                body.append("\\" + p[j] if p[j] in "[\\" else p[j])
                j += 1
        if j >= len(p):
            raise NotSupported("%s with an unclosed bracket" % what)
        out.append("".join(body) + "]")
        i = j + 1
    if used and any(not name.isascii() for name in names):
        raise NotSupported("%s with a character class on names that aren't ASCII" % what)
    return "".join(out)
