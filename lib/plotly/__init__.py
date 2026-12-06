"""plotly for Sagebrush: a small plotly, written for Sagebrush, that emits figure JSON for a lazy, self-hosted Plotly.js renderer.

    import plotly.express as px
    fig = px.line_3d(x=t, y=y, z=z, labels=dict(x="t", y="y", z="z"))
    fig.show()

What it has is plotly.express's line_3d, from arrays or from a table's columns with color= splitting the rows
into colored lines, and the figure's update_traces() and show(). A notebook loads its own pinned Plotly.js bundle only when a
figure is displayed, then caches it for offline use. No CDN is used. The Python facade stays lightweight;
the rest of plotly isn't here; its other names raise an AttributeError that says so (the _not_yet module)."""

__version__ = "7.1.0"

__all__ = ["express", "colors"]

try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)


def __getattr__(name):
    # (plotly's own message, its name quoted as repr() does; a public name says it is not in Sagebrush yet)
    raise _missing("module 'plotly' has no attribute %r" % (name,), name, __name__)


try:
    __import__("_not_yet").install(__name__, "express", "colors")
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
