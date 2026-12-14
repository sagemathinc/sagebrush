"""plotly.io for Sagebrush: a figure as plotly's JSON (to_json, write_json) and shown (show), as plotly 7.1.0's.
Its other names (to_html, to_image, from_json, templates, renderers, ...) are not in Sagebrush yet and say so.

The JSON is plotly's "json" engine's: json.dumps, compact unless pretty=True (indented by 2), with <, > and / escaped
as \\u003c, \\u003e and \\u002f so it is safe inside HTML. Ported from plotly.py 7.1.0's plotly/io/_json.py
(to_json, to_json_plotly, write_json, _safe; MIT, NOTICE.md)."""

__all__ = ["to_json", "write_json", "show"]

_SWAP = (("<", "\\u003c"), (">", "\\u003e"), ("/", "\\u002f"))


def _fig_dict(fig):
    if isinstance(fig, dict):
        import copy
        return copy.deepcopy(fig)
    to_dict = getattr(fig, "to_dict", None)
    if to_dict is None:
        raise ValueError("\nThe fig parameter must be a dict or Figure.\n    Received value of type %s: %s"
                         % (type(fig), fig))
    return to_dict()


def to_json(fig, validate=True, pretty=False, remove_uids=True, engine=None):
    """The figure (a Figure or its dict) as a JSON string, as plotly.io.to_json."""
    import json
    if engine not in (None, "auto", "json", "orjson"):
        raise ValueError("Invalid json engine: %s" % engine)
    d = _fig_dict(fig)
    if remove_uids:
        for trace in d.get("data", []):
            trace.pop("uid", None)
    out = json.dumps(d, indent=2) if pretty else json.dumps(d, separators=(",", ":"))
    for c, r in _SWAP:
        out = out.replace(c, r)
    return out


def write_json(fig, file, validate=True, pretty=False, remove_uids=True, engine=None):
    """The figure's JSON (to_json) written to file: a path (a str or os.PathLike) or an object with write()."""
    s = to_json(fig, validate=validate, pretty=pretty, remove_uids=remove_uids, engine=engine)
    if isinstance(file, str) or hasattr(file, "__fspath__"):
        with open(file, "w", encoding="utf-8") as f:
            f.write(s)
    else:
        file.write(s)


def show(fig, renderer=None, validate=True, **kwargs):
    """The figure shown in the notebook, as fig.show()."""
    fig.show(renderer=renderer, **kwargs)


try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)


def __getattr__(name):
    # (plotly's message, its name quoted as repr() does; a public name says it is not in Sagebrush yet)
    raise _missing("module 'plotly.io' has no attribute %r" % (name,), name, __name__)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
