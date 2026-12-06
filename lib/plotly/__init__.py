"""plotly for Sagebrush: a small plotly, written for Sagebrush, that draws in its own 3D viewer.

    import plotly.express as px
    fig = px.line_3d(x=t, y=y, z=z, labels=dict(x="t", y="y", z="z"))
    fig.show()

What it has is plotly.express's line_3d, from arrays or from a table's columns with color= splitting the rows
into colored lines, and the figure's show(). The figure is Sagebrush's 3D scene, which turns with the mouse in a
notebook and is a still picture elsewhere. It does not load plotly.js or contact a Plotly CDN; the browser uses
Sagebrush's usual library loading and cache. The rest of plotly isn't here; its other names raise an
AttributeError that says so (the _not_yet module)."""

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
