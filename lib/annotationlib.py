# Annotation evaluation follows CPython 3.14's protocol (PSF License, see cdn/LICENSE-CPython.txt).
"""Inspect lazily evaluated annotations."""

import enum
import functools
import types
from _inspect import compiled_annotations as _compiled_annotations

__all__ = ["Format", "ForwardRef", "call_annotate_function", "get_annotations", "type_repr"]


class Format(enum.IntEnum):
    VALUE = 1
    VALUE_WITH_FAKE_GLOBALS = 2
    FORWARDREF = 3
    STRING = 4


class ForwardRef:
    __slots__ = ('__forward_arg__',)

    def __init__(self, arg):
        if not isinstance(arg, str):
            raise TypeError(f"Forward reference must be a string -- got {arg!r}")
        self.__forward_arg__ = arg

    def __repr__(self):
        return f"ForwardRef({self.__forward_arg__!r})"


def type_repr(value):
    if isinstance(value, (type, types.FunctionType, types.BuiltinFunctionType)):
        if value.__module__ == "builtins":
            return value.__qualname__
        return f"{value.__module__}.{value.__qualname__}"
    if value is ...:
        return "..."
    return repr(value)


def call_annotate_function(annotate, format, *, owner=None):
    try:
        return annotate(format)
    except NotImplementedError:
        pass
    if format == Format.STRING:
        try:
            annotate(Format.VALUE_WITH_FAKE_GLOBALS)
        except NotImplementedError:
            value = annotate(Format.VALUE)
            return {k: v if isinstance(v, str) else type_repr(v) for k, v in value.items()}
        except Exception:
            pass
        return _compiled_annotations(annotate, format)
    if format == Format.FORWARDREF:
        try:
            return _compiled_annotations(annotate, format)
        except NotImplementedError:
            return annotate(Format.VALUE)
    raise ValueError(f"Invalid format: {format!r}")

def get_annotations(obj, *, globals=None, locals=None, eval_str=False, format=Format.VALUE):
    if eval_str and format != Format.VALUE:
        raise ValueError("eval_str=True is only supported with format=Format.VALUE")
    if format == Format.VALUE_WITH_FAKE_GLOBALS:
        raise ValueError("The VALUE_WITH_FAKE_GLOBALS format is for internal use only")
    if format not in (Format.VALUE, Format.FORWARDREF, Format.STRING):
        raise ValueError(f"Unsupported format {format!r}")
    if format == Format.FORWARDREF:
        try:
            ann = getattr(obj, '__annotations__', None)
        except Exception:
            pass
        else:
            if ann is not None:
                return dict(ann)
    if format in (Format.FORWARDREF, Format.STRING):
        annotate = getattr(obj, '__annotate__', None)
        if annotate is not None:
            return dict(call_annotate_function(annotate, format, owner=obj))
    ann = getattr(obj, '__annotations__', None)
    if ann is None:
        return {}
    if not isinstance(ann, dict):
        raise ValueError(f"{obj!r}.__annotations__ is neither a dict nor None")
    if format == Format.STRING:
        return {k: v if isinstance(v, str) else type_repr(v) for k, v in ann.items()}
    if not eval_str:
        return dict(ann)
    unwrapped = obj
    while hasattr(unwrapped, '__wrapped__'):
        unwrapped = unwrapped.__wrapped__
    if isinstance(unwrapped, functools.partial):
        unwrapped = unwrapped.func
    if globals is None:
        globals = getattr(unwrapped, '__globals__', None)
    return {k: v if not isinstance(v, str) else eval(v, globals, locals) for k, v in ann.items()}
