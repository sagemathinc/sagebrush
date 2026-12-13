"""plotly.colors for Sagebrush: plotly's default qualitative palette."""


class qualitative:
    """plotly's qualitative color sequences (the default one, Plotly)."""
    Plotly = ["#636EFA", "#EF553B", "#00CC96", "#AB63FA", "#FFA15A", "#19D3F3", "#FF6692", "#B6E880", "#FF97FF",
              "#FECB52"]


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
