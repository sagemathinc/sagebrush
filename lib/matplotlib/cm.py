"""matplotlib.cm: ScalarMappable (what a colorbar shows: a colormap and the values
it spans), the colormaps by name (cm.viridis) and their registry
(matplotlib.colormaps), with matplotlib 3.11.1's names and errors."""
try:
    from _not_yet import missing as _missing
except ImportError:  # (this file under CPython, loaded by path: the plain AttributeError)
    def _missing(msg, name, mod):
        return AttributeError(msg)
from collections.abc import Mapping as _Mapping
from _cmap_data import NAMES_ALL as _NAMES_ALL, KNOWN as _KNOWN
from matplotlib.colors import Colormap, Normalize

_SEE = ("\nSee `matplotlib.bivar_colormaps()` and `matplotlib.multivar_colormaps()` for bivariate and"
        " multivariate colormaps")


def _invalid(value, what, names=_NAMES_ALL):
    # (the message, with its closest names: matplotlib._cmaps, imported for an error only)
    from matplotlib._cmaps import invalid
    return invalid(value, what, names)


def _cmap(cmap):
    """A cmap= argument as matplotlib checks it (ScalarMappable, imshow,
    scatter, contourf): None (the default), a Colormap, or a name"""
    if cmap is None or isinstance(cmap, Colormap):
        return cmap
    if not isinstance(cmap, str) or cmap not in _KNOWN:
        raise ValueError(_invalid(cmap, "cmap") + _SEE)
    return cmap


class ColormapRegistry(_Mapping):
    """matplotlib.colormaps: each colormap by name (a new one each time)."""

    def __getitem__(self, item):
        if item not in _KNOWN:
            raise KeyError(_invalid(item, "colormap"))
        return Colormap(item)

    def __iter__(self):
        return iter(_NAMES_ALL)

    def __len__(self):
        return len(_NAMES_ALL)

    def __contains__(self, item):
        return item in _KNOWN

    def __call__(self):
        """The names of the colormaps (as list(colormaps); pyplot's colormaps())."""
        return list(_NAMES_ALL)

    def __str__(self):
        return "ColormapRegistry; available colormaps:\n" + ", ".join(repr(n) for n in _NAMES_ALL)

    def get_cmap(self, cmap):
        if cmap is None:
            # (rcParams['image.cmap'], as matplotlib's)
            from matplotlib import rcParams
            return self[rcParams["image.cmap"]]
        if isinstance(cmap, Colormap):
            return cmap
        if isinstance(cmap, str):
            if cmap not in _KNOWN:
                raise ValueError(_invalid(cmap, "cmap"))
            return self[cmap]
        raise TypeError("get_cmap expects None or an instance of a str or Colormap . you passed %s of type %s"
                        % (repr(cmap), type(cmap)))


_colormaps = ColormapRegistry()


class ScalarMappable:
    """A colormap over [vmin, vmax] (norm's, or the array's range after set_array)."""

    def __init__(self, norm=None, cmap=None):
        self.norm = norm if norm is not None else Normalize()
        self.set_cmap(cmap)
        self._A = None

    def set_array(self, A):
        import numpy as np
        # (a copy, as matplotlib's: an array changed later leaves the one set)
        self._A = A if A is None else np.array(A)
        if A is not None and (self.norm.vmin is None or self.norm.vmax is None):
            # (the norm's own autoscaling, from the finite values: a LogNorm's from the positive ones)
            full = np.asarray(A)
            fin = np.isfinite(full) if full.dtype.kind == "f" else None
            if fin is None or fin.all():
                # (every value finite, or none at all: the array as it is, its shape kept for a custom norm)
                self.norm.autoscale_None(full)
            elif fin.any():
                # (the finite values; sagebrush has no masked arrays, so they come flattened)
                self.norm.autoscale_None(full[fin])
            else:
                # (values, none finite: matplotlib's wholly masked array, whose bounds are 0, as zeros in its shape
                # and dtype (float32 kept), through the norm's own autoscale_None (TwoSlopeNorm's adjustments, a
                # subclass's own))
                self.norm.autoscale_None(np.zeros(full.shape, dtype=full.dtype))

    def get_array(self):
        return self._A

    def get_clim(self):
        return (self.norm.vmin, self.norm.vmax)

    def set_clim(self, vmin=None, vmax=None):
        if isinstance(vmin, (tuple, list)):
            vmin, vmax = vmin
        if vmin is not None:
            self.norm.vmin = vmin
        if vmax is not None:
            self.norm.vmax = vmax

    def get_cmap(self):
        return self.cmap

    def set_cmap(self, cmap):
        cmap = _cmap(cmap)
        if cmap is None:
            from matplotlib import rcParams
            cmap = rcParams["image.cmap"]
        self.cmap = cmap if isinstance(cmap, Colormap) else Colormap(cmap)

    def to_rgba(self, x, alpha=None, bytes=False, norm=True):
        # (through the norm, which autoscales from x where its bounds are missing, as matplotlib's: a LogNorm's
        # map, a BoundaryNorm's indices)
        import numpy as np
        # (x as an array, as matplotlib's ma.asarray: a custom norm is given an array, not a list)
        if isinstance(x, np.ndarray) and x.ndim == 3:
            return self._image_rgba(x, alpha, bytes, norm)
        x = np.asarray(x)
        return self.cmap(self.norm(x) if norm else x, alpha=alpha, bytes=bytes)

    @staticmethod
    def _image_rgba(x, alpha, bytes, norm):
        # (an (M, N, 3) or (M, N, 4) array is colors already: matplotlib's Colorizer._pass_image_data)
        import numpy as np
        if x.shape[2] not in (3, 4):
            raise ValueError("Third dimension must be 3 or 4")
        if x.shape[2] == 3:
            alpha = 1 if alpha is None else alpha
            rgba = np.empty(x.shape[:2] + (4,), dtype=x.dtype)
            rgba[:, :, :3] = x
            rgba[:, :, 3] = np.uint8(alpha * 255) if x.dtype == np.uint8 else alpha
        else:
            rgba = x
        if rgba.dtype.kind == "f":
            bad = np.isnan(x).any(axis=2)
            if bad.any():
                rgba = rgba.copy()
                rgba[bad, :] = 0
            if norm and (rgba.max() > 1 or rgba.min() < 0):
                raise ValueError("Floating point image RGB values must be in the [0,1] range")
            return (rgba * 255).astype(np.uint8) if bytes else rgba
        if rgba.dtype != np.uint8:
            raise ValueError("Image RGB array must be uint8 or floating point; found %s" % rgba.dtype)
        return rgba if bytes else rgba.astype(np.float32) / 255


def get_cmap(name=None, lut=None):
    """A colormap by name (viridis by default), or the one given, as
    matplotlib.colormaps.get_cmap.  (matplotlib 3.11.1 has no cm.get_cmap:
    it stays, as Sagebrush's Core API has it.)"""
    if lut is not None:
        # (matplotlib's: the colormap resampled to lut colors)
        return _colormaps.get_cmap(name).resampled(lut)
    return _colormaps.get_cmap(name)


# the colormaps by name: cm.viridis, cm.gray, ... (and their reverses, cm.viridis_r)
for _n in _NAMES_ALL:
    globals()[_n] = Colormap(_n)


def __getattr__(name):
    msg = "module 'matplotlib.cm' has no attribute %r" % name
    raise _missing(msg, name, __name__)


try:
    __import__("_not_yet").install(__name__)
except ImportError:  # (this file under CPython, loaded by path: no hook to install)
    pass
