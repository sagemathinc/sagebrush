"""The property validators update_traces needs, ported from plotly 7.1.0's _plotly_utils/basevalidators.py and
_plotly_utils/utils.py (MIT; Copyright (c) 2016-2026 Plotly Technologies Inc.): the same checks and messages, for
the values Sagebrush's scatter3d traces draw. A per-point array of sizes, symbols or hover templates is valid in
plotly but not drawn here, so it raises NotImplementedError (after plotly's ValueError for one with an element
plotly refuses); colors, a number (through the colorscale) or a list of colors too, are passed on to Plotly.js as
plotly passes them."""

import numbers
import re
import textwrap

__all__ = ["Number", "Boolean", "String", "Enumerated", "Flaglist", "Color", "DataArray", "Compound",
           "find_closest_string", "type_str"]


def type_str(v):
    if not isinstance(v, type):
        v = type(v)
    return "'%s.%s'" % (v.__module__, v.__name__)


def _is_homogeneous_array(v):
    if type(v).__name__ in ("ndarray", "Series", "Index"):
        return True
    if hasattr(v, "__array__") or hasattr(v, "__array_interface__"):
        try:
            import numpy as np
            return np.array(v).shape != ()
        except ImportError:
            return False
    return False


def _numpy_scalar(v, *names):
    """Whether v is a NumPy scalar, or an instance of a subclass of one, whose NumPy class is one of names (any
    NumPy scalar when none is given). Sagebrush's NumPy scalars subclass int or float, but in NumPy only float64
    subclasses a builtin and bool is not a Number."""
    np_bases = [b.__name__ for b in type(v).__mro__ if b.__module__ == "numpy"]
    return "generic" in np_bases and (not names or any(n in names for n in np_bases))


def _is_array(v):
    return isinstance(v, (list, tuple)) or _is_homogeneous_array(v)


def levenshtein(s1, s2):
    if len(s1) < len(s2):
        return levenshtein(s2, s1)
    if len(s2) == 0:
        return len(s1)
    previous_row = range(len(s2) + 1)
    for i, c1 in enumerate(s1):
        current_row = [i + 1]
        for j, c2 in enumerate(s2):
            current_row.append(min(previous_row[j + 1] + 1, current_row[j] + 1, previous_row[j] + (c1 != c2)))
        previous_row = current_row
    return previous_row[-1]


def find_closest_string(string, strings):
    return sorted(strings, key=lambda s: (levenshtein(s, string), s))[0]


class _Validator:
    array_ok = False

    def __init__(self, plotly_name, parent_name):
        self.plotly_name = plotly_name
        self.parent_name = parent_name

    def raise_invalid_val(self, v):
        raise ValueError("""
    Invalid value of type {typ} received for the '{name}' property of {pname}
        Received value: {v}

{desc}""".format(name=self.plotly_name, pname=self.parent_name, typ=type_str(v), v=repr(v),
                 desc=self.description()))

    def raise_invalid_elements(self, invalid_els):
        raise ValueError("""
    Invalid element(s) received for the '{name}' property of {pname}
        Invalid elements include: {invalid}

{desc}""".format(name=self.plotly_name, pname=self.parent_name, invalid=invalid_els[:10], desc=self.description()))

    def invalid_elements(self, v):
        """The elements of the array v that plotly refuses, in order (raising its ValueError itself when it refuses
        v as a whole)"""
        return []

    def refuse_array(self, v):
        if self.array_ok and _is_array(v):
            # (an array plotly refuses is refused as plotly does, before Sagebrush's refusal of a valid one)
            bad = self.invalid_elements(v)
            if bad:
                self.raise_invalid_elements(bad)
            raise NotImplementedError("update_traces: a per-point %s.%s (a list or array) is not in Sagebrush's "
                                      "plotly" % (self.parent_name, self.plotly_name))

    def _array_line(self):
        return "\n      - A tuple, list, or one-dimensional numpy array of the above" if self.array_ok else ""


class Number(_Validator):
    def __init__(self, plotly_name, parent_name, min=None, max=None, array_ok=False):
        super().__init__(plotly_name, parent_name)
        self.min_val = float("-inf") if min is None and max is not None else min
        self.max_val = float("inf") if max is None and min is not None else max
        self.has_min_max = min is not None or max is not None
        self.array_ok = array_ok

    def description(self):
        desc = "    The '%s' property is a number and may be specified as:" % self.plotly_name
        if not self.has_min_max:
            desc += "\n      - An int or float"
        else:
            desc += "\n      - An int or float in the interval [%s, %s]" % (self.min_val, self.max_val)
        return desc + self._array_line()

    def in_range(self, e):
        if not self.has_min_max:
            return True
        # (a NumPy number compared as NumPy compares it, by its exact value: an integer past 2**53 too, and a
        # complex number in NumPy's order, its real part and then its imaginary part)
        if _numpy_scalar(e, "integer"):
            e = int(e)
        elif _numpy_scalar(e, "complexfloating"):
            e = complex(e)
            return (self.min_val, 0) <= (e.real, e.imag) <= (self.max_val, 0)
        return self.min_val <= e <= self.max_val  # (NaN is out of every range)

    def invalid_elements(self, v):
        if _is_homogeneous_array(v):
            # (plotly takes an array of integers or floats only, by its own dtype before converting it: a pandas
            # str or object column is not numeric; then checks its values' range)
            import numpy as np
            if getattr(getattr(v, "dtype", None), "kind", "iuf") not in "iuf":
                self.raise_invalid_val(v)
            a = np.asarray(v)
            if a.dtype.kind not in "iuf":
                self.raise_invalid_val(v)
            return [e for e in a.ravel().tolist() if not self.in_range(e)]
        # (a list or tuple: its non-numbers first, then the numbers out of range)
        bad = [e for e in v if not isinstance(e, numbers.Number) or _numpy_scalar(e, "bool", "bool_")]
        return bad or [e for e in v if not self.in_range(e)]

    def validate_coerce(self, v):
        if v is None:
            return v
        self.refuse_array(v)
        if not isinstance(v, numbers.Number) or _numpy_scalar(v, "bool", "bool_"):
            self.raise_invalid_val(v)
        if not self.in_range(v):
            self.raise_invalid_val(v)
        return v


class Boolean(_Validator):
    def description(self):
        return ("    The '%s' property is a boolean and must be specified as:\n"
                "      - A boolean value: True or False" % self.plotly_name)

    def validate_coerce(self, v):
        if v is not None and not isinstance(v, bool):
            self.raise_invalid_val(v)
        return v


class String(_Validator):
    """plotly's non-strict string: a number is converted to a string."""

    def __init__(self, plotly_name, parent_name, array_ok=False):
        super().__init__(plotly_name, parent_name)
        self.array_ok = array_ok

    def description(self):
        return ("    The '%s' property is a string and must be specified as:\n      - A string\n"
                "      - A number that will be converted to a string" % self.plotly_name) + self._array_line()

    def validate_coerce(self, v):
        if v is None or isinstance(v, str):
            return v
        self.refuse_array(v)
        if isinstance(v, (int, float)) and (not _numpy_scalar(v) or _numpy_scalar(v, "float64")):
            return str(v)
        self.raise_invalid_val(v)


class Enumerated(_Validator):
    def __init__(self, plotly_name, parent_name, values, array_ok=False):
        super().__init__(plotly_name, parent_name)
        self.values = values
        self.array_ok = array_ok

    def description(self):
        vals = "\n".join(textwrap.wrap(repr(self.values), initial_indent=" " * 12, subsequent_indent=" " * 12,
                                       break_on_hyphens=False))
        return ("    The '%s' property is an enumeration that may be specified as:\n"
                "      - One of the following enumeration values:\n%s" % (self.plotly_name, vals)) + self._array_line()

    def in_values(self, e):
        return any(e == x for x in self.values)

    def invalid_elements(self, v):
        return [e for e in v if not self.in_values(e)]

    def validate_coerce(self, v):
        if v is None:
            return v
        self.refuse_array(v)
        if not self.in_values(v):
            self.raise_invalid_val(v)
        # (a NumPy bool is the bool it equals, as plotly's JSON writes it)
        return bool(v) if type(v).__name__ == "bool_" else v


class Flaglist(_Validator):
    def __init__(self, plotly_name, parent_name, flags, extras):
        super().__init__(plotly_name, parent_name)
        self.flags = flags
        self.extras = extras

    def description(self):
        return ("    The '{n}' property is a flaglist and may be specified\n    as a string containing:\n"
                "      - Any combination of {flags} joined with '+' characters\n        (e.g. '{eg}')\n"
                "        OR exactly one of {extras} (e.g. '{eg_extra}')").format(
                    n=self.plotly_name, flags=self.flags, eg="+".join(self.flags[:2]), extras=self.extras,
                    eg_extra=self.extras[-1])

    def validate_coerce(self, v):
        if v is None:
            return v
        w = v.strip() if isinstance(v, str) else v
        if isinstance(w, str) and w in self.extras:
            return w
        if isinstance(w, str):
            parts = [e.strip() for e in re.split("[,+]", w)]
            if all(f in self.flags for f in parts):
                return "+".join(parts)
        self.raise_invalid_val(v)


class Color(_Validator):
    """A CSS color string; plotly also takes a number through the trace's colorscale and per-point arrays,
    which Sagebrush's plotly refuses."""

    re_spaces_to_remove = re.compile(r"(?<!(\d|%|g)) | (?!\d)")
    re_hex = re.compile(r"#([A-Fa-f0-9]{3}|[A-Fa-f0-9]{4}|[A-Fa-f0-9]{6}|[A-Fa-f0-9]{8})")
    re_rgb_etc = re.compile(
        r"((rgb|hsl)a?|hwb|(ok)?(lab|lch))\([\d.]+(%|deg)?([ ,] ?[\d.]+%?){2}([ /,] ?[\d.]+%?)?\)"
        r"|color\([\w-]+([ ,] ?[\d.]+){3,4}\)")
    re_ddk = re.compile(r"var\(\-\-.*\)")
    named_colors = frozenset((
        "aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown "
        "burlywood cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan "
        "darkgoldenrod darkgray darkgrey darkgreen darkkhaki darkmagenta darkolivegreen darkorange darkorchid "
        "darkred darksalmon darkseagreen darkslateblue darkslategray darkslategrey darkturquoise darkviolet "
        "deeppink deepskyblue dimgray dimgrey dodgerblue firebrick floralwhite forestgreen fuchsia gainsboro "
        "ghostwhite gold goldenrod gray grey green greenyellow honeydew hotpink indianred indigo ivory khaki "
        "lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan lightgoldenrodyellow "
        "lightgray lightgrey lightgreen lightpink lightsalmon lightseagreen lightskyblue lightslategray "
        "lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine "
        "mediumblue mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise "
        "mediumvioletred midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab "
        "orange orangered orchid palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru "
        "pink plum powderblue purple red rosybrown royalblue rebeccapurple saddlebrown salmon sandybrown "
        "seagreen seashell sienna silver skyblue slateblue slategray slategrey snow springgreen steelblue tan "
        "teal thistle tomato turquoise violet wheat white whitesmoke yellow yellowgreen").split())

    def __init__(self, plotly_name, parent_name, colorscale_path=None, array_ok=False):
        super().__init__(plotly_name, parent_name)
        self.colorscale_path = colorscale_path
        self.array_ok = array_ok

    def description(self):
        desc = """\
    The '{n}' property is a color and may be specified as a string in the following formats:
      - hex or short hex (e.g. '#d3d3d3', '#d3d')
      - hex or short hex with alpha (e.g. '#d3d3d380', '#d3d8')
      - rgb (e.g. 'rgb(255, 0, 0)', 'rgb(255 0 0)')
      - rgba (e.g. 'rgba(255, 0, 0, 0.5)', 'rgba(255 0 0 / 0.5)')
      - hsl (e.g. 'hsl(0, 100%, 50%)', 'hsl(0deg 100% 50%)')
      - hsla (e.g. 'hsla(0, 100%, 50%, 0.5)', 'hsla(0deg 100% 50% / 0.5)')
      - hwb (e.g. 'hwb(0 0% 100%)')
      - lab/lch/oklab/oklch (e.g. 'oklch(0.7 0.15 180)')
      - color (e.g. 'color(display-p3 1 0 0)')
      - named colors (full list: https://www.w3.org/TR/css-color-4/#named-color)
      - Any other supported CSS 4 color format: https://www.w3.org/TR/css-color-4/""".format(n=self.plotly_name)
        if self.colorscale_path:
            desc += ("\n      - A number that will be interpreted as a color\n        according to %s"
                     % self.colorscale_path)
        if self.array_ok:
            desc += "\n      - A list or array of any of the above"
        return desc

    @classmethod
    def is_color(cls, v):
        s = re.sub(" +", " ", v.strip())
        s = re.sub(cls.re_spaces_to_remove, "", s).lower()
        return bool(cls.re_hex.fullmatch(s) or cls.re_rgb_etc.fullmatch(s) or cls.re_ddk.fullmatch(s)
                    or s in cls.named_colors)

    def scalar(self, v):
        """v validated as one color, or None"""
        if isinstance(v, numbers.Number) and self.colorscale_path:
            return v.item() if hasattr(v, "item") else v
        if isinstance(v, str) and self.is_color(v):
            return v
        return None

    def validate_coerce(self, v):
        if v is None:
            return v
        if self.array_ok and _is_array(v):
            # (a color per point, or a number per point through the colorscale: a list, as plotly's JSON has it)
            nd = type(v).__name__ == "ndarray"
            if nd and v.ndim == 0:
                # (plotly keeps a 0-d array of numbers as a one-element array, and refuses any other 0-d array)
                if not (self.colorscale_path and v.dtype.kind in "iuf"):
                    raise TypeError("iteration over a 0-d array")
                v = v.reshape(1)
            # (an N-d array's elements flattened, checked one by one)
            items = v.reshape(-1).tolist() if nd else v.tolist() if hasattr(v, "tolist") else list(v)
            if _is_homogeneous_array(v) and self.colorscale_path and all(
                    isinstance(e, numbers.Number) and not isinstance(e, bool) for e in items):
                # (an array of numbers kept as the trace's own array: plotly's JSON writes it typed)
                return v.copy() if hasattr(v, "dtype") and hasattr(v, "copy") else items
            checked = [self.scalar(e) for e in items]
            bad = [e for e, c in zip(items, checked) if c is None]
            if bad:
                self.raise_invalid_elements(bad)
            if nd and v.ndim > 1:
                return v.copy()  # (an N-d array of colors kept with its shape: plotly's JSON writes nested lists)
            return tuple(checked)  # (a list or tuple presented as a tuple, as plotly's)
        c = self.scalar(v)
        if c is None:
            self.raise_invalid_val(v)
        return c


class DataArray(_Validator):
    def description(self):
        return ("    The '%s' property is an array that may be specified as a tuple,\n"
                "    list, numpy array, or pandas Series" % self.plotly_name)

    def validate_coerce(self, v):
        if v is not None and not _is_array(v):
            self.raise_invalid_val(v)
        return v


class Compound(_Validator):
    def __init__(self, plotly_name, parent_name, class_name):
        super().__init__(plotly_name, parent_name)
        self.class_name = class_name

    def description(self):
        return ("    The '{n}' property is an instance of {c}\n    that may be specified as:\n"
                "      - An instance of :class:`plotly.graph_objs.{p}.{c}`\n"
                "      - A dict of string/value properties that will be passed\n        to the {c} constructor").format(
                    n=self.plotly_name, c=self.class_name, p=self.parent_name)
