"""plotly.io for Sagebrush: a figure as plotly's JSON (to_json, write_json) and shown (show), as plotly 7.1.0's.
Its other names (to_html, to_image, from_json, templates, renderers, ...) are not in Sagebrush yet and say so.

The JSON is plotly's "json" engine's: json.dumps, compact unless pretty=True (indented by 2), with <, > and / escaped
as \\u003c, \\u003e and \\u002f so it is safe inside HTML. Ported from plotly.py 7.1.0's plotly/io/_json.py
(to_json, to_json_plotly, write_json, _safe; MIT, NOTICE.md)."""

__all__ = ["to_json", "write_json", "show"]

_SWAP = (("<", "\\u003c"), (">", "\\u003e"), ("/", "\\u002f"))

# (plotly 7.1.0's named renderers: show() takes one, or several joined by "+")
_RENDERERS = ("plotly_mimetype", "jupyterlab", "nteract", "vscode", "notebook", "notebook_connected", "kaggle", "azure",
              "colab", "cocalc", "databricks", "json", "png", "jpeg", "jpg", "svg", "pdf", "browser", "firefox",
              "chrome", "chromium", "iframe", "iframe_connected", "sphinx_gallery", "sphinx_gallery_png")


def _is_figure(fig):
    from plotly.express import Figure
    return isinstance(fig, Figure)


def _check_scatter3d(trace):
    """A scatter3d trace's properties checked as plotly's Figure(d) checks them (its validators, as update_traces
    uses them): an invalid value or an unknown property is plotly's ValueError, before anything is written. Other
    trace types, and properties Sagebrush's plotly doesn't model, are not checked yet (#15239)."""
    from plotly.express import _Trace
    typed = lambda v: isinstance(v, dict) and "bdata" in v  # (plotly's own typed array, as to_dict writes it)
    props = {k: v for k, v in trace.items()
             if k not in ("type", "uid") and not (k == "scene" and v == "scene") and not (k in ("x", "y", "z") and typed(v))}
    scratch = _Trace([], [], [], "", "#000000")
    for k, v in props.items():
        # (a compound, marker or line, a sub-property at a time: one Sagebrush's plotly doesn't model skips only
        # itself, so marker.opacity=1.5 beside marker.size is still refused)
        parts = [{k: {sk: sv}} for sk, sv in v.items()] if isinstance(v, dict) else [{k: v}]
        for part in parts:
            try:
                scratch.update(part)
            except NotImplementedError:
                pass  # (a property plotly has that Sagebrush's plotly doesn't model, meta say: written as given)


def _validated(d):
    """A figure dict as plotly's Figure(d).to_plotly_json() gives it back for the dicts Sagebrush's figures make: a
    copy, the layout's keys in name order, an ndarray in one of its data arrays (x, y, z, customdata, ids) as
    plotly's typed array. Other arrays (meta, ...) stay as their lists, as plotly writes them, so a hover template's
    %{meta[0]} still indexes them."""
    import copy
    from plotly.express import _json_column
    out = copy.deepcopy(d)
    for trace in out.get("data", ()) or ():
        if isinstance(trace, dict) and trace.get("type") == "scatter3d":
            _check_scatter3d(trace)
        if isinstance(trace, dict):
            for k in ("x", "y", "z", "customdata", "ids"):
                v = trace.get(k)
                if type(v).__name__ == "ndarray" and v.ndim >= 1:
                    trace[k] = _json_column(v)
    lay = out.get("layout")
    if isinstance(lay, dict):
        out["layout"] = {k: lay[k] for k in sorted(lay)}
    return out


def _fig_dict(fig, validate):
    # (as plotly's validate_coerce_fig_to_dict: a Figure's dict, a dict (validated, or itself), or an object's own
    # to_plotly_json())
    if _is_figure(fig):
        return fig.to_dict()
    if isinstance(fig, dict):
        return _validated(fig) if validate else fig
    if hasattr(fig, "to_plotly_json"):
        return fig.to_plotly_json()
    raise ValueError("\nThe fig parameter must be a dict or Figure.\n    Received value of type %s: %s"
                     % (type(fig), fig))


def _default(obj):
    """plotly's PlotlyJSONEncoder.default: an object's to_plotly_json(), a date or time as its isoformat(), anything
    with tolist() as its list, a Decimal as a float."""
    import datetime
    try:
        return obj.to_plotly_json()
    except AttributeError:
        pass
    if isinstance(obj, (datetime.datetime, datetime.date, datetime.time)):
        return obj.isoformat()
    if hasattr(obj, "tolist"):
        return obj.tolist()
    if type(obj).__name__ == "Decimal":
        return float(obj)
    raise TypeError("Object of type %s is not JSON serializable" % type(obj).__name__)


def _strict(v):
    # (NaN and the infinities as null: plotly's encoder makes strict JSON)
    if isinstance(v, float) and v != v or v in (float("inf"), float("-inf")):
        return None
    if isinstance(v, dict):
        return {k: _strict(x) for k, x in v.items()}
    if isinstance(v, list):
        return [_strict(x) for x in v]
    return v


def _to_json_plotly(plotly_object, pretty=False, engine=None):
    """Any plotly object or dict as plotly's JSON, as plotly.io.json.to_json_plotly."""
    import json
    if engine is None or engine == "auto":
        engine = "json"
    if engine == "orjson":
        raise ValueError("The orjson engine requires the orjson package")
    if engine != "json":
        raise ValueError("Invalid json engine: %s" % engine)
    opts = {"indent": 2} if pretty else {"separators": (",", ":")}
    out = json.dumps(plotly_object, default=_default, **opts)
    if "NaN" in out or "Infinity" in out:
        out = json.dumps(_strict(json.loads(out)), **opts)
    for c, r in _SWAP:
        out = out.replace(c, r)
    return out


def to_json(fig, validate=True, pretty=False, remove_uids=True, engine=None):
    """The figure (a Figure, its dict, or a plotly object) as a JSON string, as plotly.io.to_json; with
    validate=False a dict is the one given, and its traces' uids are removed from it."""
    if engine not in (None, "auto", "json", "orjson"):
        raise ValueError("Invalid json engine: %s" % engine)
    d = _fig_dict(fig, validate)
    if remove_uids:
        for trace in d.get("data", []) if isinstance(d, dict) else ():
            if isinstance(trace, dict):
                trace.pop("uid", None)
    return _to_json_plotly(d, pretty=pretty, engine=engine)


def write_json(fig, file, validate=True, pretty=False, remove_uids=True, engine=None):
    """The figure's JSON (to_json) written to file: a path (a str or a pathlib.Path) or an object with write(); any
    other is plotly's ValueError."""
    from pathlib import Path
    s = to_json(fig, validate=validate, pretty=pretty, remove_uids=remove_uids, engine=engine)
    path = Path(file) if isinstance(file, str) else file if isinstance(file, Path) else None
    if path is None:
        try:
            file.write(s)
            return
        except AttributeError:
            pass
        raise ValueError("\nThe 'file' argument '%s' is not a string, pathlib.Path object, or file descriptor.\n" % (file,))
    path.write_text(s, encoding="utf-8")


def _check_renderer(renderer):
    if renderer:  # (None or "" is the default renderer, as plotly's)
        bad = [r for r in str(renderer).split("+") if r not in _RENDERERS]
        if bad:
            raise ValueError("\nInvalid named renderer(s) received: %s" % (bad,))


def show(fig, renderer=None, validate=True, **kwargs):
    """The figure shown in the notebook, as fig.show(); a renderer plotly doesn't name is plotly's ValueError (the
    notebook draws it with its own Plotly.js whichever is named)."""
    _check_renderer(renderer)
    if not _is_figure(fig):
        raise NotImplementedError("plotly.io.show of a figure dict is not in Sagebrush yet: show a plotly express Figure")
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
