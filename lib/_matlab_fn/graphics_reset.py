"""reset (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call)."""

import _matlab as _m
from _matlab_fn import bs


@bs("reset")
def reset_(h):
    """reset(h): the properties of figures and axes at their defaults, but for Position, Units and, on a figure, its
    number, its window's behaviour and tools, PaperPosition and PaperUnits; what they hold stays"""
    if isinstance(h, _m.ValueObj):
        # (reset(ds): the datastore as if nothing had been read)
        from _matlab_fn import files_datastore
        return files_datastore.reset_(h)
    import _matlab_plot as p
    objs = _m._handles(h)
    for o in objs:
        o.check_valid()
        if not isinstance(o, (p.Figure, p.Axes)):
            raise _m._err("reset: only figures and axes are supported in Sagebrush, not a %s object." % o.TYPE)
    for o in objs:
        o.reset_own()
        o.touch()
