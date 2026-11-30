"""Issue, filter and capture Python warnings."""

import sys

filters = [
    ("default", None, DeprecationWarning, "__main__", 0),
    ("ignore", None, DeprecationWarning, None, 0),
    ("ignore", None, PendingDeprecationWarning, None, 0),
    ("ignore", None, ImportWarning, None, 0),
    ("ignore", None, ResourceWarning, None, 0),
]
defaultaction = "default"
_onceregistry = {}
_filters_version = 0
_ACTIONS = {"error", "ignore", "always", "all", "default", "module", "once"}
_OMITTED = object()
_warning_frame = getattr(sys, "_sagebrush_warning_frame", None)
try:
    from _pyjs_types import stands_for_c as _stands_for_c
except ImportError:
    # (CPython tools importing this library: their C functions have no frames)
    def _stands_for_c(f):
        return f
_partial_call = None


class WarningMessage:
    def __init__(self, message, category, filename, lineno, file=None, line=None, source=None):
        self.message = message
        self.category = category
        self.filename = filename
        self.lineno = lineno
        self.file = file
        self.line = line
        self.source = source
        self._category_name = category.__name__ if category else None

    def __str__(self):
        return ("{message : %r, category : %r, filename : %r, lineno : %s, line : %r}"
                % (self.message, self._category_name, self.filename, self.lineno, self.line))


def formatwarning(message, category, filename, lineno, line=None):
    out = "%s:%s: %s: %s\n" % (filename, lineno, category.__name__, message)
    if line:
        out += "  %s\n" % line.strip()
    return out


def showwarning(message, category, filename, lineno, file=None, line=None):
    _showwarnmsg_impl(WarningMessage(message, category, filename, lineno, file, line))


_showwarning_orig = showwarning


def _showwarnmsg_impl(msg):
    file = sys.stderr if msg.file is None else msg.file
    if file is None:
        return
    text = formatwarning(msg.message, msg.category, msg.filename, msg.lineno, msg.line)
    try:
        file.write(text)
    except OSError:
        pass


def _matches(pattern, value):
    if pattern is None:
        return True
    if type(pattern) is str:
        if not isinstance(value, str):
            raise TypeError("warning filter requires a string")
        return pattern == value
    return bool(pattern.match(value))


def _action(category, text, module, lineno):
    from operator import index

    if not isinstance(filters, list):
        raise ValueError("warnings.filters must be a list")
    for item in filters:
        if not isinstance(item, tuple) or len(item) != 5:
            raise ValueError("warnings.filters item must be a 5-tuple")
        action, msg, cat, mod, line = item
        if not isinstance(action, str):
            raise TypeError("warning action must be a string")
        matches_message = _matches(msg, text)
        matches_module = _matches(mod, module)
        matches_category = issubclass(category, cat)
        line = index(line)
        if not -sys.maxsize - 1 <= line <= sys.maxsize:
            raise OverflowError("warning filter line number does not fit in ssize_t")
        if matches_message and matches_module and matches_category and line in (0, lineno):
            return action
    if not isinstance(defaultaction, str):
        raise TypeError("warnings.defaultaction must be a string")
    return defaultaction


def warn(message, category=None, stacklevel=1, source=None, *, skip_file_prefixes=()):
    from operator import index

    stacklevel = index(stacklevel)
    if not -sys.maxsize - 1 <= stacklevel <= sys.maxsize:
        raise OverflowError("stacklevel does not fit in ssize_t")
    if not isinstance(skip_file_prefixes, tuple):
        raise TypeError("skip_file_prefixes must be a tuple of strings")
    # (the tuple's own items, as CPython's PyTuple_GET_SIZE and PyTuple_GET_ITEM read them: a subclass's
    # __len__ and __iter__ are not consulted)
    skip_file_prefixes = tuple.__getitem__(skip_file_prefixes, slice(None))
    if isinstance(message, Warning):
        category = type(message)
    elif category is None:
        category = UserWarning
    if not issubclass(category, Warning):
        raise TypeError("category must be a Warning subclass")
    if not all(isinstance(prefix, str) for prefix in skip_file_prefixes):
        raise TypeError("skip_file_prefixes must be a tuple of strings")
    if skip_file_prefixes:
        stacklevel = max(stacklevel, 2)

    # The runtime supplies the code location and live globals, including
    # for exec/compile frames, whose filename need not match __file__.
    try:
        # CPython tools can also import this library when they add lib/ to sys.path.
        # (the runtime's frames are the Python ones, as CPython's stacklevel counts them: a function standing for
        # a C one, _stands_for_c's, has none)
        _mark_partial()
        frame = sys._getframe(1) if _warning_frame is None else _warning_frame()
        skip_internal = frame is not None and not _is_internal(frame.f_code.co_filename)
        while stacklevel > 1 and frame is not None:
            frame = frame.f_back
            if skip_internal:
                while frame is not None:
                    filename = frame.f_code.co_filename
                    if not (_is_internal(filename) or filename.startswith(skip_file_prefixes)):
                        break
                    frame = frame.f_back
            stacklevel -= 1
        if frame is None:
            filename, lineno, namespace = "<sys>", 0, sys.__dict__
        else:
            filename, lineno, namespace = frame.f_code.co_filename, frame.f_lineno, frame.f_globals
    except (AttributeError, RuntimeError):
        # (where the runtime can't verify the stack, as on JavaScriptCore: CPython's own fallback for a caller past
        # the stack, so the warning is still shown, attributed to <sys>)
        filename, lineno, namespace = "<sys>", 0, sys.__dict__

    registry = namespace.setdefault("__warningregistry__", {})
    module = namespace.get("__name__", "<string>")
    if module is not None and not isinstance(module, str):
        module = "<string>"
    _warn_explicit(message, category, filename, lineno, module, registry, None, source)


def _is_internal(filename):
    return "importlib" in filename and "_bootstrap" in filename


def _mark_partial():
    # (functools.partial is a C type in CPython, and its call has no frame; Sagebrush's is functools.py's own
    # Python class, whose __call__ stands for C once functools is imported)
    global _partial_call
    functools = sys.modules.get("functools")
    call = getattr(getattr(functools, "partial", None), "__call__", None)
    if call is not _partial_call and getattr(call, "__qualname__", None) == "partial.__call__" \
            and getattr(getattr(call, "__code__", None), "co_filename", None) == getattr(functools, "__file__", None):
        _partial_call = _stands_for_c(call)


def warn_explicit(message, category, filename, lineno, module=_OMITTED, registry=None, module_globals=None, source=None):
    from operator import index

    if not isinstance(filename, str):
        raise TypeError("filename must be a string")
    lineno = index(lineno)
    if not -2147483648 <= lineno <= 2147483647:
        raise OverflowError("line number does not fit in C int")
    line = None
    if module_globals is not None:
        if not isinstance(module_globals, dict):
            raise TypeError("module_globals must be a dict")
        spec = module_globals.get("__spec__")
        loader = getattr(spec, "loader", None)
        if loader is None:
            loader = module_globals.get("__loader__")
        get_source = getattr(loader, "get_source", None)
        name = getattr(spec, "name", None)
        if name is None:
            name = module_globals.get("__name__", _OMITTED)
        if get_source is not None and name is not _OMITTED:
            try:
                code = get_source(name)
            except ImportError:
                code = None
            if code is not None:
                lines = code.splitlines()
                if 1 <= lineno <= len(lines):
                    line = lines[lineno - 1]
    if module is _OMITTED:
        module = filename[:-3] if filename.endswith(".py") else filename or "<unknown>"
    _warn_explicit(message, category, filename, lineno, module, registry, line, source)


def _refresh_registry(registry):
    # (True when the registry was from an older filters version and is now cleared: as CPython's
    # already_warned, a cleared registry isn't searched, so an unhashable key isn't looked up there)
    if not isinstance(registry, dict):
        raise TypeError("warning registry must be a dict")
    version = dict.get(registry, "version")
    if type(version) is not int or version != _filters_version:
        dict.clear(registry)
        dict.__setitem__(registry, "version", _filters_version)
        return True
    return False


def _warn_explicit(message, category, filename, lineno, module, registry, line, source):
    if module is None:
        return
    if registry is not None and not isinstance(registry, dict):
        raise TypeError("registry must be a dict or None")

    if isinstance(message, Warning):
        text = str(message)
        category = type(message)
    else:
        text = message
        message = category(message)

    key = (text, category, lineno)
    if registry is not None:
        if not _refresh_registry(registry) and dict.get(registry, key):
            return
    action = _action(category, text, module, lineno)
    if action == "ignore":
        return
    if action == "error":
        if not issubclass(category, BaseException):
            raise TypeError("warning category must be an exception type")
        raise message if isinstance(message, category) else category(message)

    if action not in ("always", "all"):
        if registry is not None:
            dict.__setitem__(registry, key, True)
        if action == "once" and registry is None:
            registry = _onceregistry
        if action in ("once", "module") and registry is not None:
            key = (text, category)
            if not _refresh_registry(registry) and dict.get(registry, key):
                return
            dict.__setitem__(registry, key, True)
        elif action not in ("default", "module"):
            raise RuntimeError("unrecognized warning action: %r" % action)

    if showwarning is _showwarning_orig:
        _showwarnmsg_impl(WarningMessage(message, category, filename, lineno, line=line, source=source))
    else:
        showwarning(message, category, filename, lineno, None, line)


# (CPython's C functions, _warnings': frames CPython doesn't have)
for _f in (warn, warn_explicit, _warn_explicit, _action, _matches, _refresh_registry):
    _stands_for_c(_f)
del _f


def _check_lineno(lineno):
    if not isinstance(lineno, int):
        raise TypeError("lineno must be an int")
    if lineno < 0:
        raise ValueError("lineno must be nonnegative")


def filterwarnings(action, message="", category=Warning, module="", lineno=0, append=False):
    if action not in _ACTIONS:
        raise ValueError("invalid warning action: %r" % action)
    if not isinstance(message, str):
        raise TypeError("message must be a string")
    if not isinstance(category, type) or not issubclass(category, Warning):
        raise TypeError("category must be a Warning subclass")
    if not isinstance(module, str):
        raise TypeError("module must be a string")
    _check_lineno(lineno)
    if message or module:
        import re
    _add_filter((action, re.compile(message, re.I) if message else None, category,
                 re.compile(module) if module else None, lineno), append)


def simplefilter(action, category=Warning, lineno=0, append=False):
    if action not in _ACTIONS:
        raise ValueError("invalid warning action: %r" % action)
    _check_lineno(lineno)
    _add_filter((action, None, category, None, lineno), append)


def _add_filter(item, append):
    if not append:
        if item in filters:
            filters.remove(item)
        filters.insert(0, item)
    elif item not in filters:
        filters.append(item)
    _filters_mutated()


def _filters_mutated():
    global _filters_version
    _filters_version += 1


_filters_mutated_lock_held = _filters_mutated


def resetwarnings():
    filters[:] = []
    _filters_mutated()


class catch_warnings:
    def __init__(self, *, record=False, module=None, action=None, category=Warning, lineno=0, append=False):
        self._record = record
        self._module = sys.modules["warnings"] if module is None else module
        self._entered = False
        self._filter = None if action is None else (action, category, lineno, append)

    def __enter__(self):
        if self._entered:
            raise RuntimeError("cannot enter catch_warnings twice")
        self._entered = True
        module = self._module
        self._filters = module.filters
        module.filters = self._filters[:]
        self._showwarning = module.showwarning
        self._showwarnmsg_impl = module._showwarnmsg_impl
        module._filters_mutated_lock_held()
        log = None
        if self._record:
            log = []
            module._showwarnmsg_impl = log.append
            module.showwarning = module._showwarning_orig
        if self._filter is not None:
            module.simplefilter(*self._filter)
        return log

    def __exit__(self, *exc):
        if not self._entered:
            raise RuntimeError("cannot exit catch_warnings before entering")
        module = self._module
        module.filters = self._filters
        module.showwarning = self._showwarning
        module._showwarnmsg_impl = self._showwarnmsg_impl
        module._filters_mutated_lock_held()


# The decorator follows CPython's _py_warnings (PSF License, see cdn/LICENSE-CPython.txt).
def deprecated(msg, /, *, category=DeprecationWarning, stacklevel=1):
    if not isinstance(msg, str):
        raise TypeError("deprecation message must be a string")
    return _Deprecated(msg, category, stacklevel)


class _Deprecated:
    def __init__(self, message, category, stacklevel):
        self.message = message
        self.category = category
        self.stacklevel = stacklevel

    def __call__(self, obj, /):
        message, category, stacklevel = self.message, self.category, self.stacklevel
        if category is None:
            obj.__deprecated__ = message
            return obj

        from functools import wraps

        if isinstance(obj, type):
            from types import MethodType

            original_new = obj.__new__

            @wraps(original_new)
            def __new__(cls, /, *args, **kwargs):
                if cls is obj:
                    warn(message, category, stacklevel + 1)
                if original_new is not object.__new__:
                    return original_new(cls, *args, **kwargs)
                if cls.__init__ is object.__init__ and (args or kwargs):
                    raise TypeError("deprecated class takes no arguments")
                return original_new(cls)

            obj.__new__ = staticmethod(__new__)
            if "__init_subclass__" in obj.__dict__:
                original_init_subclass = obj.__init_subclass__
                if isinstance(original_init_subclass, MethodType):
                    original_init_subclass = original_init_subclass.__func__

                @wraps(original_init_subclass)
                def __init_subclass__(*args, **kwargs):
                    warn(message, category, stacklevel + 1)
                    return original_init_subclass(*args, **kwargs)
            else:
                def __init_subclass__(cls, **kwargs):
                    warn(message, category, stacklevel + 1)
                    return super(obj, cls).__init_subclass__(**kwargs)

            obj.__init_subclass__ = classmethod(__init_subclass__)
            __new__.__deprecated__ = __init_subclass__.__deprecated__ = message
            obj.__deprecated__ = message
            return obj

        if not callable(obj):
            raise TypeError("deprecated requires a class or callable")
        import inspect

        @wraps(obj)
        def wrapper(*args, **kwargs):
            warn(message, category, stacklevel + 1)
            return obj(*args, **kwargs)

        if inspect.iscoroutinefunction(obj):
            inspect.markcoroutinefunction(wrapper)
        obj.__deprecated__ = wrapper.__deprecated__ = message
        return wrapper


class _OptionError(Exception):
    pass


def _setoption(option):
    fields = option.split(":")
    if len(fields) > 5:
        raise _OptionError("too many fields (max 5): %r" % option)
    action, message, category, module, lineno = [
        field.strip() for field in fields + [""] * (5 - len(fields))
    ]
    for name in ("default", "always", "all", "ignore", "module", "once", "error"):
        if name.startswith(action):
            action = name
            break
    else:
        raise _OptionError("invalid action: %r" % action)
    if category:
        package, _, name = category.rpartition(".")
        try:
            mod = __import__(package or "builtins", None, None, [name])
        except ImportError:
            raise _OptionError("invalid module name: %r" % package) from None
        cat = getattr(mod, name, None)
        if not isinstance(cat, type) or not issubclass(cat, Warning):
            raise _OptionError("invalid warning category: %r" % category)
    else:
        cat = Warning
    try:
        line = int(lineno) if lineno else 0
        _check_lineno(line)
    except (ValueError, OverflowError):
        raise _OptionError("invalid lineno %r" % lineno) from None
    if message or module:
        import re
        message = re.escape(message)
        module = re.escape(module) + r"\z" if module else ""
    filterwarnings(action, message, cat, module, line)


for _option in getattr(sys, "_sagebrush_warnoptions", getattr(sys, "warnoptions", ())):
    try:
        _setoption(_option)
    except _OptionError as _error:
        print("Invalid -W option ignored:", _error, file=sys.stderr)


# (CPython 3.14's _py_warnings._deprecated, PSF License; see cdn/LICENSE-CPython.txt: what the standard library calls
# to warn of a deprecation, pathlib's among them)
_DEPRECATED_MSG = "{name!r} is deprecated and slated for removal in Python {remove}"


def _deprecated(name, message=_DEPRECATED_MSG, *, remove, _version=sys.version_info):
    """Warn that *name* is deprecated or should be removed.

    RuntimeError is raised if *remove* specifies a major/minor tuple older than
    the current Python version or the same version but past the alpha.

    The *message* argument is formatted with *name* and *remove* as a Python
    version tuple (e.g. (3, 11)).

    """
    remove_formatted = f"{remove[0]}.{remove[1]}"
    if (_version[:2] > remove) or (_version[:2] == remove and _version[3] != "alpha"):
        msg = f"{name!r} was slated for removal after Python {remove_formatted} alpha"
        raise RuntimeError(msg)
    else:
        msg = message.format(name=name, remove=remove_formatted)
        warn(msg, DeprecationWarning, stacklevel=3)
