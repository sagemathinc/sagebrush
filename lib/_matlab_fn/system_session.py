"""more and pause: the settings they keep, and give back (lib/_matlab_fn/__init__.py: a file for each area,
loaded at its first call). Sagebrush doesn't page its output or wait; design rules from the public
documentation page of each function."""

from _matlab import Char, NOVAL, _arr, _err, _isnumlike, _istext, _numel, _text
from _matlab_fn import bi

# (more's page length, None for the default; pause's setting)
_page = [None]
_pause = ["on"]


def pausing():
    """whether pause pauses: False after pause('off')"""
    return _pause[0] == "on"


def _number(v):
    """v's value if it is one real number, else None"""
    if _istext(v) or not _isnumlike(v) or _numel(v) != 1:
        return None
    x = _arr(v).reshape(-1)[0]
    return None if x.dtype.kind == "c" else x.item()


def _whole(v, what):
    n = _number(v)
    if n is None or not 1 <= n < float("inf") or n != int(n):
        raise _err(what + " must be a positive integer.")
    return float(n)


def _no_output(nargout):
    if nargout:
        raise _err("Too many output arguments.", "MATLAB:maxlhs")


def _lines():
    """the default page length: the terminal's lines, or 24 where there is none"""
    try:
        import shutil
        n = shutil.get_terminal_size((80, 24)).lines
    except (ImportError, AttributeError, OSError, ValueError):
        n = 24
    return float(n) if n > 0 else 24.0


@bi("more")
def more_(nargout, state=None):
    """more on, more off, more(n) and A = more(...), the page length there was before the call; output isn't paged"""
    if state is None:
        if nargout:
            raise _err("more: with an output, give 'on', 'off' or the number of lines of a page.")
        return NOVAL
    before = _lines() if _page[0] is None else _page[0]
    if _istext(state):
        w = _text(state).strip().lower()
        if w.isdecimal():
            # (command syntax: more 20)
            _page[0] = _whole(float(w), "more: the page length")
        elif w == "off":
            # (more off, then more on: the default length again)
            _page[0] = None
        elif w != "on":
            raise _err("more: the argument must be 'on', 'off' or the number of lines of a page.")
    else:
        _page[0] = _whole(state, "more: the page length")
    return before if nargout else NOVAL


@bi("pause")
def pause_(nargout, state=None):
    """pause('on'), pause('off'), pause('query') and s = pause(state), the setting there was; pause and pause(n) don't wait"""
    if state is None or not _istext(state):
        _no_output(nargout)
        if state is not None and _number(state) is None:
            raise _err("pause: the argument must be a number of seconds, 'on', 'off' or 'query'.")
        return NOVAL
    w, before = _text(state).lower(), _pause[0]
    if w not in ("on", "off", "query"):
        raise _err("pause: the setting must be 'on', 'off' or 'query'.")
    if w == "query":
        return Char(before)
    _pause[0] = w
    return Char(before) if nargout else NOVAL
