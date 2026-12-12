"""matplotlib.container for Sagebrush: PieContainer, what Axes.pie returns (as matplotlib 3.11's)."""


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
