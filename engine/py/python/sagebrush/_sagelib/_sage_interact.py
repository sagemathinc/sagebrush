# rewritten from public sources: Sage's manual (sage.plot.colors), Sage 10.10 printed answers,
# CSS Color Module Level 4 §6; Python's colorsys converts between RGB, HSV and HLS.
import colorsys
import math

from _graphics import CSS_COLORS


def _channel(x):
    x = float(x)
    if not math.isfinite(x):
        raise ValueError("a color channel must be finite")
    if x == 1:
        return x
    fraction = math.modf(x)[0]
    return fraction + 1 if fraction < 0 else fraction


class Color(tuple):
    """A color, from a name, a hexadecimal string or three numbers.

    EXAMPLES::

        sage: __import__('_sage_interact').Color('red')  # sagebrush only
        RGB color (1.0, 0.0, 0.0)
        sage: __import__('_sage_interact').Color('#00ff00')  # sagebrush only
        RGB color (0.0, 1.0, 0.0)
        sage: __import__('_sage_interact').Color(1/2, 1, 1, space='hsv')  # sagebrush only
        RGB color (0.0, 1.0, 1.0)
    """
    def __new__(cls, r="blue", g=None, b=None, space="rgb"):
        if g is not None or b is not None:
            r = (r, g, b)
        if space != "rgb":
            # (Sage takes a triple given as one argument for RGB here, whatever the space)
            if g is None or b is None:
                raise ValueError("give the three numbers of a color space other than RGB one by one")
            if space == "hsv":
                r = colorsys.hsv_to_rgb(*map(_channel, r))
            elif space == "hls":
                r = colorsys.hls_to_rgb(*map(_channel, r))
            elif space == "hsl":
                h, s, l = map(_channel, r)
                r = colorsys.hls_to_rgb(h, l, s)
            else:
                raise ValueError("the space of a color is 'rgb', 'hsv', 'hls' or 'hsl'")
        if isinstance(r, str):
            if not r.startswith("#"):
                if r == "automatic":
                    r = "lightblue"
                if r == "rebeccapurple" or r not in CSS_COLORS:
                    raise ValueError("unknown color %r" % r)
                r = CSS_COLORS[r]
            digits = r[1:]
            if len(digits) == 3:
                digits = "".join(c * 2 for c in digits)
            if len(digits) != 6 or any(c not in "0123456789abcdefABCDEF" for c in digits):
                raise ValueError("expected three or six hex digits after #")
            r = tuple(int(digits[i:i+2], 16) / 255.0 for i in (0, 2, 4))
        if not isinstance(r, (tuple, list)):
            raise TypeError("give a color name, hex string or RGB triple")
        if len(r) != 3:
            raise ValueError("RGB needs three channels")
        return tuple.__new__(cls, tuple(map(_channel, r)))

    def __repr__(self):
        return "RGB color " + repr(tuple(self))

    def __eq__(self, other):
        return isinstance(other, Color) and tuple.__eq__(self, other)

    def __ne__(self, other):
        return not self == other

    __hash__ = tuple.__hash__

    def rgb(self):
        """Red, green and blue, each from 0 to 1.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('blue').rgb()  # sagebrush only
            (0.0, 0.0, 1.0)
        """
        return tuple(self)

    def hsv(self):
        """Hue, saturation and value.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('blue').hsv()  # sagebrush only
            (0.6666666666666666, 1.0, 1.0)
        """
        return colorsys.rgb_to_hsv(*self)

    def hls(self):
        """Hue, lightness and saturation.

        EXAMPLES::

            sage: __import__('_sage_interact').Color(1, 1/2, 1/2).hls()  # sagebrush only
            (0.0, 0.75, 1.0)
        """
        return colorsys.rgb_to_hls(*self)

    def hsl(self):
        """Hue, saturation and lightness.

        EXAMPLES::

            sage: __import__('_sage_interact').Color(1, 1/2, 1/2).hsl()  # sagebrush only
            (0.0, 1.0, 0.75)
        """
        h, l, s = self.hls()
        return h, s, l

    def blend(self, color, fraction=0.5):
        """The color between this one and another: fraction 0 is this one, 1 the other.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('red').blend(__import__('_sage_interact').Color('blue'))  # sagebrush only
            RGB color (0.5, 0.0, 0.5)
            sage: __import__('_sage_interact').Color('red').blend(__import__('_sage_interact').Color('blue'), 0.25)  # sagebrush only
            RGB color (0.75, 0.0, 0.25)
        """
        if not isinstance(color, Color):
            raise TypeError("a color blends with another Color")
        t = float(fraction)
        return Color(tuple((1 - t) * x + t * y for x, y in zip(self, color)))

    def lighter(self, fraction=1 / 3):
        """This color blended with white.

        EXAMPLES::

            sage: __import__('_sage_interact').Color(0, 0, 0).lighter(0.5)  # sagebrush only
            RGB color (0.5, 0.5, 0.5)
        """
        return self.blend(Color((1, 1, 1)), fraction)

    def darker(self, fraction=1 / 3):
        """This color blended with black.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('red').darker(0.5)  # sagebrush only
            RGB color (0.5, 0.0, 0.0)
        """
        return self * (1 - float(fraction))

    def __add__(self, other):
        return self.blend(other) if isinstance(other, Color) else NotImplemented

    __radd__ = __add__

    def __mul__(self, factor):
        t = float(factor)
        return Color(tuple(x * t for x in self))

    __rmul__ = __mul__

    def __truediv__(self, divisor):
        return self * (1 / float(divisor))

    def html_color(self):
        """The color in hexadecimal, for a web page.

        EXAMPLES::

            sage: __import__('_sage_interact').Color('red').html_color()  # sagebrush only
            '#ff0000'
        """
        return "#" + "".join("%02x" % int(x * 255) for x in self)
