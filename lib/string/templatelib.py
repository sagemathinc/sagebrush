"""Support for template string literals (t-strings)."""
# Written for Sagebrush from the Python 3.14 documentation of string.templatelib
# and PEP 750. Template and Interpolation are the runtime's builtin types
# (src/runtime/templatelib.ts), which a t"..." literal makes, as CPython's
# are its C types.

t = t"{0}"
Template = type(t)
Interpolation = type(t.interpolations[0])
del t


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


def _template_unpickle(*args):
    # (Template.__reduce__'s: the strings and the interpolations, alternating)
    strings, interpolations = args
    parts = []
    for k, i in enumerate(interpolations):
        parts.append(strings[k])
        parts.append(i)
    parts.extend(strings[len(interpolations):])
    return Template(*parts)
