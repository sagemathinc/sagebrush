"""web (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

From the function's documentation page: external sites and mailto: addresses go to the system's browser, text:// and
local files to MATLAB's HTML Viewer; status 1 says that the system's browser could not be found.

Sagebrush starts no program on a person's computer and fetches nothing.  So an address is shown as a link where the host
shows HTML (a notebook) and written on stderr elsewhere, with status 1; a text:// page is shown as HTML output, or
written to a temporary file.  What the page leaves open is refused."""

import _matlab as _m
from _matlab import NOVAL, Char, Str, StrArr, _dims, _err, _text, warning_
from _matlab_fn import bi

_OPTIONS = ("-browser", "-new", "-noaddressbox", "-notoolbar")


class _Page:
    """what the host shows: HTML, and the text for a host without it"""

    def __init__(self, html, plain):
        self.html, self.plain = html, plain

    def _repr_mimebundle_(self, include=None, exclude=None):
        return {"text/html": self.html, "text/plain": self.plain}

    def __repr__(self):
        return self.plain


def _word(v, what):
    """a character row vector or a string scalar, as text"""
    if type(v) is Str and type(v.s) is str or type(v) is StrArr and len(v.a) == 1 and type(v.a[0]) is str or \
            type(v) is Char and _dims(v)[0] <= 1 and len(_dims(v)) == 2:
        return _text(v)
    raise _err("web: %s must be a character vector or a string scalar." % what)


def _in_file():
    """whether the program is a file that is run: its host shows no HTML, and display() would print the page's text form
    among the program's output.  A cell's and a prompt's code is named <cell> or <stdin>"""
    return not _m._src[0].startswith("<")


def _show(page):
    if _in_file():
        return False
    from _graphics import host_display
    return host_display(page)


def _link(url):
    h = url.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;").replace('"', "&quot;")
    return _Page('<a href="%s">%s</a>' % (h, h), "Open in a browser: " + url)


def _saved(html):
    """the path of a new temporary file with the page (its byte order mark tells a browser that it is UTF-8)"""
    import os
    import tempfile
    try:
        fd, path = tempfile.mkstemp(prefix="sagebrush-web-", suffix=".html")
        os.close(fd)
        with open(path, "w", encoding="utf-8") as f:
            f.write("\ufeff" + html)
    except OSError as e:
        raise _err("web: the page can't be shown here, and no file could be written for it (%s)." % e)
    return path


@bi("web")
def web_(nargout, *args):
    """an address as a link to open, or a text:// page as HTML output"""
    if not args:
        raise _err("web without an address opens an empty HTML Viewer, which is not supported in Sagebrush.")
    url = _word(args[0], "the address")
    opts = [_word(o, "an option") for o in args[1:]]
    for o in opts:
        if o not in _OPTIONS:
            raise _err("web: unknown option '%s'; the options are %s." % (o, ", ".join(_OPTIONS)))
    if nargout > 1:
        raise _err("web: the HTML Viewer's handle and address (the second and third output) are not supported in Sagebrush.")
    scheme = url.partition(":")[0].lower()
    if scheme == "text" and url[4:7] == "://":
        if "-browser" in opts:
            raise _err("web: a text:// page can't be opened in the system browser.")
        if nargout:
            raise _err("web: the status of a text:// page is not supported in Sagebrush (its value is not documented).")
        html = url[7:]
        if not _show(_Page(html, "<HTML page>")):
            warning_("web: Sagebrush has no HTML Viewer here. The page was written to %s" % _saved(html), note=True)
        return NOVAL
    rest = url[len(scheme) + 1:]
    if not (scheme in ("http", "https") and rest[:2] == "//" and rest[2:3] not in ("", "/") or scheme == "mailto" and rest):
        raise _err("web: only http://, https://, mailto: and text:// addresses are supported in Sagebrush; "
                   "local files and documentation pages are not.")
    if any(ord(c) < 32 or 127 <= ord(c) < 160 for c in url):
        raise _err("web: the address has a control character.")
    if not _in_file():
        _show(_link(url))  # (at a prompt, its text form)
    elif not nargout:
        warning_("web: Sagebrush starts no browser. The address to open is %s" % url, note=True)
    return 1.0 if nargout else NOVAL
