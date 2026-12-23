"""matplotlib.container for Sagebrush: Container and BarContainer, what Axes.bar, barh and hist return, and PieContainer,
what Axes.pie returns (as matplotlib 3.11's)."""


class Container(tuple):
    """A tuple of artists that belong together, with a label of its own, as matplotlib's."""

    def __new__(cls, *args, **kwargs):
        return tuple.__new__(cls, args[0])

    def __init__(self, kl, label=None):
        self._remove_method = None
        self._label = str(label) if label is not None else None

    def __repr__(self):
        return "<%s object of %d artists>" % (type(self).__name__, len(self))

    def get_label(self):
        return self._label

    def set_label(self, s):
        self._label = str(s) if s is not None else None

    def get_children(self):
        return [c for c in self if c is not None]

    def remove(self):
        """Take its artists off their Axes (the limits stay), as matplotlib's."""
        for c in self:
            if c is not None:
                c.remove()
        if self._remove_method:
            self._remove_method(self)


class BarContainer(Container):
    """What Axes.bar, barh and hist return: the bars, a tuple of matplotlib.patches.Rectangle; patches, a list of them;
    errorbar, the bars' ErrorbarContainer or None; datavalues, their lengths as an array; orientation, 'vertical' or
    'horizontal'."""

    def __init__(self, patches, errorbar=None, *, datavalues=None, orientation=None, **kwargs):
        self.patches = patches
        self.errorbar = errorbar
        self.datavalues = datavalues
        self.orientation = orientation
        super().__init__(patches, **kwargs)

    @property
    def datavalues(self):
        # (Axes.bar's kept as a list until read: a bar plot alone doesn't load NumPy)
        v = self._datavalues
        if type(v) is _Values:
            import numpy as np
            v = self._datavalues = np.array(v.values)
        return v

    @datavalues.setter
    def datavalues(self, v):
        self._datavalues = v

    def set_label(self, s):
        super().set_label(s)
        prim = getattr(self, "_prim", None)
        if prim is not None and getattr(prim, "_container", None) is self:
            prim.options["label"] = None if self._label is None or self._label.startswith("_") else self._label

    def _ends(self, upright, flat):
        if self.orientation not in ("vertical", "horizontal"):
            raise ValueError("orientation must be 'vertical' or 'horizontal'.")
        return [(upright if self.orientation == "vertical" else flat)(p) for p in self.patches]

    @property
    def bottoms(self):
        """The bars' lower ends."""
        return self._ends(lambda p: p.get_y(), lambda p: p.get_x())

    @property
    def tops(self):
        """The bars' upper ends."""
        return self._ends(lambda p: p.get_y() + p.get_height(), lambda p: p.get_x() + p.get_width())

    @property
    def position_centers(self):
        """The middles of the bars, along the axis they stand on."""
        return self._ends(lambda p: p.get_x() + p.get_width() / 2, lambda p: p.get_y() + p.get_height() / 2)


class _Values:
    """a BarContainer's datavalues, not an array yet"""

    def __init__(self, values):
        self.values = values


class PieContainer:
    """What Axes.pie returns, as matplotlib 3.11's: its wedges; its texts (the labels', then autopct's, the non-empty
    lists); values, a read-only copy of the sizes given, and fracs, their fractions (normalized) read now, as
    matplotlib's; indexed (wedges, labels[, autotexts]), unpacked so, no len()."""

    def __init__(self, wedges, labels, autotexts, values, normalize, has_pct):
        self.wedges = list(wedges)
        self._texts = [list(labels)] + ([list(autotexts)] if has_pct else [])
        self._values, self._normalize = values, normalize

    @property
    def texts(self):
        return [t for t in self._texts if t]

    @property
    def values(self):
        result = self._values.copy()
        result.flags.writeable = False
        return result

    @property
    def fracs(self):
        if self._values.dtype == object:
            # (integers past 2**53, held as Python's: as NumPy's int64 x / x.sum(), each and the exact sum as floats)
            import numpy as np
            vals = self._values.tolist()
            total = sum(vals) if self._normalize else 1
            result = np.array([float(v) / float(total) for v in vals])
            result.flags.writeable = False
            return result
        result = self._values / self._values.sum() if self._normalize else self._values
        if result is self._values:
            result = result.view()
        result.flags.writeable = False
        return result

    def __getitem__(self, key):
        return (self.wedges, *self._texts)[key]

    def __repr__(self):
        return "<matplotlib.container.PieContainer object at 0x%x>" % (id(self) & 0xffffffffffff)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
