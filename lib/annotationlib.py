"""annotationlib (Python 3.14): a definition's annotations, as values, forward references or strings.

Sagebrush evaluates annotations when the def or class statement runs (as CPython did before 3.14), so there is no
lazy evaluation to steer: VALUE and FORWARDREF give the values, and STRING gives each value as type_repr spells it
(not the annotation's source text, which isn't kept). An `__annotate__` function a class namespace supplies (as
dataclasses.make_dataclass does) is asked for the format itself, as CPython asks it.
"""

import enum
import sys
import types

__all__ = [
    "Format",
    "ForwardRef",
    "call_annotate_function",
    "get_annotations",
    "annotations_to_string",
    "type_repr",
]


class Format(enum.IntEnum):
    VALUE = 1
    VALUE_WITH_FAKE_GLOBALS = 2
    FORWARDREF = 3
    STRING = 4


class ForwardRef:
    """A name in an annotation that could not be evaluated yet: its text, and where to look it up."""

    def __init__(self, arg, *, module=None, owner=None, is_argument=True, is_class=False):
        if not isinstance(arg, str):
            raise TypeError(f"Forward reference must be a string -- got {arg!r}")
        self.__forward_arg__ = arg
        self.__forward_module__ = module
        self.__owner__ = owner
        self.__forward_is_argument__ = is_argument
        self.__forward_is_class__ = is_class

    def evaluate(self, *, globals=None, locals=None, type_params=None, owner=None, format=Format.VALUE):
        """The value the reference names: looked up in `globals` and `locals`, else in its module's or owner's."""
        owner = owner if owner is not None else self.__owner__
        if globals is None and self.__forward_module__ is not None:
            globals = getattr(sys.modules.get(self.__forward_module__), "__dict__", None)
        if globals is None and owner is not None:
            module = sys.modules.get(getattr(owner, "__module__", None))
            globals = getattr(module, "__dict__", None)
        if locals is None and isinstance(owner, type):
            locals = dict(vars(owner))
        try:
            return eval(self.__forward_arg__, dict(globals or {}), locals)
        except NameError:
            if format == Format.FORWARDREF:
                return self
            raise

    def __eq__(self, other):
        if not isinstance(other, ForwardRef):
            return NotImplemented
        return self.__forward_arg__ == other.__forward_arg__ and self.__forward_module__ == other.__forward_module__

    def __hash__(self):
        return hash((self.__forward_arg__, self.__forward_module__))

    def __repr__(self):
        module = "" if self.__forward_module__ is None else f", module={self.__forward_module__!r}"
        return f"ForwardRef({self.__forward_arg__!r}{module})"


def type_repr(value):
    """A value in an annotation as source would spell it: a class or function by its (module-qualified) name."""
    if isinstance(value, (type, types.FunctionType, types.BuiltinFunctionType)):
        if value.__module__ == "builtins":
            return value.__qualname__
        return f"{value.__module__}.{value.__qualname__}"
    if value is ...:
        return "..."
    return repr(value)


def annotations_to_string(annotations):
    """A dict of annotations with each value that isn't a string already spelled by type_repr."""
    return {n: t if isinstance(t, str) else type_repr(t) for n, t in annotations.items()}


def call_annotate_function(annotate, format, *, owner=None):
    """Call an `__annotate__` function for `format`; one that supports only VALUE gives the values (as strings for
    STRING)."""
    if format == Format.VALUE_WITH_FAKE_GLOBALS:
        raise ValueError("The VALUE_WITH_FAKE_GLOBALS format is for internal use only")
    try:
        return annotate(format)
    except NotImplementedError:
        if format == Format.VALUE:
            raise
    annotations = annotate(Format.VALUE)
    return annotations_to_string(annotations) if format == Format.STRING else annotations


def get_annotations(obj, *, globals=None, locals=None, eval_str=False, format=Format.VALUE):
    """A new dict of the annotations of a class (its own, not its bases'), a function or a module."""
    if eval_str and format != Format.VALUE:
        raise ValueError("eval_str=True is only supported with format=Format.VALUE")
    if format == Format.VALUE_WITH_FAKE_GLOBALS:
        raise ValueError("The VALUE_WITH_FAKE_GLOBALS format is for internal use only")
    annotations = None
    annotate = getattr(obj, "__annotate__", None)
    if format != Format.VALUE and callable(annotate):
        try:
            annotations = annotate(format)
        except NotImplementedError:
            annotations = None
    if annotations is None:
        try:
            annotations = obj.__annotations__
        except AttributeError:
            if isinstance(obj, (type, types.ModuleType)) or callable(obj):
                return {}
            raise TypeError(f"{obj!r} does not have annotations") from None
    if annotations is None:
        return {}
    if not isinstance(annotations, dict):
        raise ValueError(f"{obj!r}.__annotations__ is neither a dict nor None")
    annotations = dict(annotations)
    if format == Format.STRING:
        return annotations_to_string(annotations)
    if not eval_str:
        return annotations
    if isinstance(obj, type):
        module = sys.modules.get(obj.__module__)
        obj_globals = getattr(module, "__dict__", None)
        obj_locals = dict(vars(obj))
    elif isinstance(obj, types.ModuleType):
        obj_globals = obj_locals = getattr(obj, "__dict__", None)
    else:
        functools = sys.modules.get("functools")
        unwrapped = obj
        while True:
            if hasattr(unwrapped, "__wrapped__"):
                unwrapped = unwrapped.__wrapped__
                continue
            if functools is not None and isinstance(unwrapped, functools.partial):
                unwrapped = unwrapped.func
                continue
            break
        obj_globals = getattr(unwrapped, "__globals__", None)
        obj_locals = None
    if globals is None:
        globals = obj_globals
    if locals is None:
        locals = obj_locals
    return {k: v if not isinstance(v, str) else eval(v, globals, locals) for k, v in annotations.items()}
