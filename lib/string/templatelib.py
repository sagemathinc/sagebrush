"""Support for template string literals (t-strings)."""
# Written for Sagebrush from the Python 3.14 documentation of string.templatelib
# and PEP 750: the types a t"..." literal makes (the compiler lowers one to
# R.$i.tstring, src/runtime/builtins.ts), with CPython 3.14's messages.

def convert(obj, /, conversion):
    """Convert *obj* using formatted string literal semantics."""
    if conversion is None:
        return obj
    if conversion == "r":
        return repr(obj)
    if conversion == "s":
        return str(obj)
    if conversion == "a":
        return ascii(obj)
    raise ValueError(f"invalid conversion specifier: {conversion}")


def _final(cls, **kwargs):
    raise TypeError(f"type 'string.templatelib.{cls.__mro__[1].__name__}' is not an acceptable base type")


_FIELDS = ("value", "expression", "conversion", "format_spec")
_NO_VALUE = object()


def _readonly(self, name, *value):
    if name in _FIELDS or name in ("strings", "interpolations", "values"):
        raise AttributeError("readonly attribute")
    raise AttributeError(f"'string.templatelib.{type(self).__name__}' object has no attribute {name!r}"
                         + (" and no __dict__ for setting new attributes" if value else ""))


class Interpolation:
    """Interpolation object"""

    __slots__ = ("_v", "_e", "_c", "_f")
    __match_args__ = _FIELDS

    def __new__(cls, *args, **kwargs):
        # (CPython's argument clinic, and its messages)
        if len(args) > 4:
            raise TypeError(f"Interpolation() takes at most 4 arguments ({len(args)} given)")
        fields = dict(zip(_FIELDS, args))
        for k, v in kwargs.items():
            if k not in _FIELDS:
                raise TypeError(f"Interpolation() got an unexpected keyword argument {k!r}")
            if k in fields:
                raise TypeError(f"argument for Interpolation() given by name ({k!r}) and position ({_FIELDS.index(k) + 1})")
            fields[k] = v
        value = fields.get("value", _NO_VALUE)
        if value is _NO_VALUE:
            raise TypeError("Interpolation() missing required argument 'value' (pos 1)")
        expression = fields.get("expression", "")
        conversion = fields.get("conversion")
        format_spec = fields.get("format_spec", "")
        if not isinstance(expression, str):
            raise TypeError(f"Interpolation() argument 'expression' must be str, not {type(expression).__name__}")
        if conversion is not None:
            if not isinstance(conversion, str):
                raise TypeError(f"Interpolation() argument 'conversion' must be str, not {type(conversion).__name__}")
            if conversion not in ("s", "a", "r"):
                raise ValueError("Interpolation() argument 'conversion' must be one of 's', 'a' or 'r'")
        if not isinstance(format_spec, str):
            raise TypeError(f"Interpolation() argument 'format_spec' must be str, not {type(format_spec).__name__}")
        self = object.__new__(cls)
        object.__setattr__(self, "_v", value)
        object.__setattr__(self, "_e", expression)
        object.__setattr__(self, "_c", conversion)
        object.__setattr__(self, "_f", format_spec)
        return self

    __init_subclass__ = classmethod(_final)
    __setattr__ = lambda self, name, value: _readonly(self, name, value)
    __delattr__ = lambda self, name: _readonly(self, name)

    value = property(lambda self: self._v)
    expression = property(lambda self: self._e)
    conversion = property(lambda self: self._c)
    format_spec = property(lambda self: self._f)

    def __repr__(self):
        return f"Interpolation({self._v!r}, {self._e!r}, {self._c!r}, {self._f!r})"

    def __reduce__(self):
        return (Interpolation, (self._v, self._e, self._c, self._f))


class Template:
    """Template object"""

    __slots__ = ("_s", "_i")

    def __new__(cls, *args, **kwargs):
        if kwargs:
            raise TypeError("Template.__new__ only accepts *args arguments")
        strings = []
        interpolations = []
        last = None
        for a in args:
            if isinstance(a, str):
                if last is None:
                    last = a
                else:
                    last += a
            elif isinstance(a, Interpolation):
                strings.append("" if last is None else last)
                interpolations.append(a)
                last = None
            else:
                raise TypeError(f"Template.__new__ *args need to be of type 'str' or 'Interpolation', got {type(a).__name__}")
        strings.append("" if last is None else last)
        self = object.__new__(cls)
        object.__setattr__(self, "_s", tuple(strings))
        object.__setattr__(self, "_i", tuple(interpolations))
        return self

    __init_subclass__ = classmethod(_final)
    __setattr__ = lambda self, name, value: _readonly(self, name, value)
    __delattr__ = lambda self, name: _readonly(self, name)

    strings = property(lambda self: self._s)
    interpolations = property(lambda self: self._i)
    values = property(lambda self: tuple(i._v for i in self._i))

    def __iter__(self):
        return TemplateIter(self)

    def __add__(self, other):
        if isinstance(other, Template):
            return Template(*self, *other)
        # (another operand's __radd__ first, then CPython's sq_concat message)
        radd = getattr(type(other), "__radd__", None)
        if radd is not None:
            r = radd(other, self)
            if r is not NotImplemented:
                return r
        raise TypeError(f'can only concatenate string.templatelib.Template (not "{type(other).__name__}") '
                        'to string.templatelib.Template')

    def __repr__(self):
        return f"Template(strings={self._s!r}, interpolations={self._i!r})"

    def __reduce__(self):
        return (_template_unpickle, (self._s, self._i))


class TemplateIter:
    # (the strings and interpolations in order, the empty strings left out)
    __slots__ = ("_it",)

    def __init__(self, t):
        object.__setattr__(self, "_it", iter([x for x in _interleave(t._s, t._i) if not isinstance(x, str) or x]))

    __init_subclass__ = classmethod(_final)

    def __iter__(self):
        return self

    def __next__(self):
        return next(self._it)


def _interleave(strings, interpolations):
    parts = []
    for k, i in enumerate(interpolations):
        parts.append(strings[k])
        parts.append(i)
    parts.extend(strings[len(interpolations):])
    return parts


def _template_unpickle(strings, interpolations):
    return Template(*_interleave(strings, interpolations))


# a t-string literal: its strings and each interpolation's four fields,
# alternating (s0, value, expression, conversion, format_spec, s1, ...)
def _from_literal(*parts):
    args = [parts[0]]
    for k in range(1, len(parts), 5):
        i = object.__new__(Interpolation)
        object.__setattr__(i, "_v", parts[k])
        object.__setattr__(i, "_e", parts[k + 1])
        object.__setattr__(i, "_c", parts[k + 2])
        object.__setattr__(i, "_f", parts[k + 3])
        args.append(i)
        args.append(parts[k + 4])
    return Template(*args)


# (named in messages as CPython's C types are, 'string.templatelib.Template')
import _pyjs_types
for _c in (Template, Interpolation, TemplateIter):
    _pyjs_types.c_name(_c, "string.templatelib." + _c.__name__)
del _c, _pyjs_types
