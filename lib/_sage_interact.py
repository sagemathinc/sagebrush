# rewritten from public sources: Sage 10.10 printed answers, CSS Color Module Level 4 §6.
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
    def __new__(cls, r="blue", g=None, b=None):
        if g is not None or b is not None:
            r = (r, g, b)
        if isinstance(r, str):
            if not r.startswith("#"):
                if r == "automatic":
                    r = "lightblue"
                if r == "rebeccapurple" or r not in CSS_COLORS:
                    raise ValueError("unrecognized color name %r" % r)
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

    def html_color(self):
        return "#" + "".join("%02x" % int(x * 255) for x in self)
