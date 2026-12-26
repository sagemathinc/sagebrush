"""How figures are shown, the setting alone, apart from the code that draws
them (lib/_graphics.py, some MB of heap): the sagebrush package has it at
every start, and asking for the mode or setting it loads nothing more."""

# How a figure is shown, in every language: "auto" (the default: its SVG, unless that would be over AUTO_SVG_MAX bytes,
# then a PNG, said in a line under it), "svg", "png" or "both".  A PNG is always drawn at twice the figure's dpi, with
# its size at once in the display's metadata (IPython's "retina"), so it is sharp on a high-density screen.  Set by
# figures() (sagebrush.figures in Python and Sage, sagebrush_figures in MATLAB and Magma) or %config
# InlineBackend.figure_format(s) (lib/_pyjs_magic.py); else the host's (the Jupyter kernel's --figures or
# SAGEBRUSH_FIGURES, src/kernel.ts); else "auto".  A figure's _repr_svg_ and _repr_png_ follow it; its SVG for any
# other use is _sagebrush_svg_ (svg_of).
FIGURE_MODES = ("auto", "svg", "png", "both")


def figure_mode():
    """How figures are shown now: "auto", "svg", "png" or "both"."""
    import builtins
    m = getattr(builtins, "__sagebrush_figures__", None)
    if m is None:
        host = getattr(builtins, "__pyjs_host__", None)
        # (no Sagebrush runtime, CPython with the Python package's copy of this file: its SVG, as before)
        if host is None:
            return "svg"
        m = host("figures")
    return m if m in FIGURE_MODES else "auto"


def figures(mode=None):
    """How figures are shown: "auto" (an SVG, unless it would be over 1 MiB: then a sharp PNG, said under it), "svg",
    "png" (drawn at twice the size, sharp on a high-density screen) or "both"; "reset": the default again.  Without
    an argument, the current one."""
    import builtins
    if mode is None:
        return figure_mode()
    m = str(mode).lower()
    if m == "reset":
        if hasattr(builtins, "__sagebrush_figures__"):
            delattr(builtins, "__sagebrush_figures__")
        return figure_mode()
    if m not in FIGURE_MODES:
        raise ValueError("figures: %r is not a way to show figures: give 'auto', 'svg', 'png' or 'both'" % (mode,))
    builtins.__sagebrush_figures__ = m
    return m
