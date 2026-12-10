"""matplotlib.font_manager for sagebrush: FontProperties, as matplotlib's,
with its size only (points or a named size, resolved against
rcParams["font.size"] when it is made, at least 1).  A legend takes one as
prop= or title_fontproperties=, and Legend.set_title as prop=.  Its other
properties (family, style, variant, weight, stretch, a font file) are
refused with NotImplementedError rather than drawn without them.

    import matplotlib.pyplot as plt
    from matplotlib.font_manager import FontProperties
    plt.plot([1, 2], label="a")
    leg = plt.legend(prop=FontProperties(size=14))
    print(leg.get_texts()[0].get_fontsize())   # 14.0
"""

from matplotlib.text import _font_size

# (FontProperties' properties other than the size, and their setters: not in Sagebrush yet)
_OTHER = ("family", "style", "variant", "weight", "stretch", "fname", "math_fontfamily")
_SETTERS = ("set_family", "set_name", "set_style", "set_slant", "set_variant", "set_weight", "set_stretch",
            "set_file", "set_fontconfig_pattern", "set_math_fontfamily")


class FontProperties:
    """A font's properties; only its size is in Sagebrush."""

    def __init__(self, family=None, style=None, variant=None, weight=None, stretch=None, size=None, fname=None,
                 math_fontfamily=None):
        given = [n for n, v in zip(_OTHER, (family, style, variant, weight, stretch, fname, math_fontfamily))
                 if v is not None]
        if given:
            # (refused, rather than a font drawn without them)
            raise NotImplementedError("FontProperties(%s=...) is not supported by sagebrush's matplotlib: only size="
                                      % ", ".join(given))
        self.set_size(size)

    def get_size(self):
        """The size in points."""
        return self._size

    def get_size_in_points(self):
        return self._size

    def set_size(self, size):
        """Points or a named size ('large': 1.2 times rcParams["font.size"]
        now); None rcParams["font.size"]; at least 1."""
        self._size = _font_size(size)
        # (a NaN size its own: equal to itself and its copies, not to another NaN size, as CPython's NaN floats are
        # each their own object, which Sagebrush's floats are not)
        self._nan = object() if self._size != self._size else None

    def copy(self):
        c = FontProperties.__new__(FontProperties)
        c._size, c._nan = self._size, self._nan
        return c

    def __eq__(self, other):
        # (as matplotlib's, which compares hashes: the other's hash taken, an unhashable other a TypeError; a NaN size
        # equal only to itself and its copies)
        hash(other)
        if not isinstance(other, FontProperties):
            return False
        return self._nan is other._nan if self._nan is not None or other._nan is not None else self._size == other._size

    def __hash__(self):
        return hash(("FontProperties", self._size))

    def __getattr__(self, name):
        if name in _SETTERS:
            raise NotImplementedError("FontProperties.%s is not supported by sagebrush's matplotlib: only the size"
                                      % name)
        raise AttributeError("'FontProperties' object has no attribute %r" % name)
