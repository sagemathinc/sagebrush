"""plotly for Sagebrush: a small plotly, written for Sagebrush, that emits figure JSON for a lazy, self-hosted Plotly.js renderer.

    import plotly.express as px
    fig = px.line_3d(x=t, y=y, z=z, labels=dict(x="t", y="y", z="z"))
    fig.show()

What it has is plotly.express's line_3d, from arrays or from a table's columns with color= splitting the rows
into colored lines, and the figure's show(). A notebook loads its own pinned Plotly.js bundle only when a
figure is displayed, then caches it for offline use. No CDN is used. The Python facade stays lightweight;
the rest of plotly isn't here and its other names raise
NotImplementedError."""

__version__ = "7.1.0"

__all__ = ["express", "colors"]


def __getattr__(name):
    if name in ("graph_objects", "io", "subplots", "figure_factory", "offline"):
        raise NotImplementedError("plotly.%s is not in Sagebrush's plotly (it has plotly.express.line_3d)" % name)
    raise AttributeError("module 'plotly' has no attribute %r" % (name,))
