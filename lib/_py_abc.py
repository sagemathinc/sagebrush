# CPython 3.14's Lib/_py_abc.py, changed to behave as its C _abc module (Modules/_abc.c), which is what CPython
# runs (PSF License; see cdn/LICENSE-CPython.txt): the abstract names read from the class's __dict__ after
# __init_subclass__, register() and the subclass check take a class by its real type, a direct registration answers without caching, the
# nominal check reads the real MRO by identity (not a metaclass's __mro__ or __eq__), the subclass hook's result must be a bool or NotImplemented, and
# the Sequence/Mapping marks for match statements (__abc_tpflags__, given by register() to the class and its
# subclasses) stay when the registry is cleared.
from _weakrefset import WeakSet

_mro = type.__dict__["__mro__"].__get__

try:
    from _pyjs_types import set_collection_flag as _set_collection_flag, collection_flag as _collection_flag
except ImportError:  # (CPython itself, which keeps its own flags)
    def _set_collection_flag(cls, flag, recursive=False):
        pass

    def _collection_flag(cls):
        return 0

_COLLECTION_FLAGS = (1 << 5) | (1 << 6)  # Py_TPFLAGS_SEQUENCE, Py_TPFLAGS_MAPPING

# (the builtins as they were at import, which no later rebinding in the builtins module reaches, as _abc's
# PyObject_IsSubclass, PyObject_IsInstance and Py_TYPE)
_issubclass, _isinstance, _type = issubclass, isinstance, type


def _is_class(x):
    # (a class by its real type, never its __class__, as _abc's PyType_Check)
    return _issubclass(_type(x), _type)


def get_cache_token():
    """Returns the current ABC cache token.

    The token is an opaque object (supporting equality testing) identifying the
    current version of the ABC cache for virtual subclasses. The token changes
    with every call to ``register()`` on any ABC.
    """
    return ABCMeta._abc_invalidation_counter


class ABCMeta(type):
    """Metaclass for defining Abstract Base Classes (ABCs).

    Use this metaclass to create an ABC.  An ABC can be subclassed
    directly, and then acts as a mix-in class.  You can also register
    unrelated concrete classes (even built-in classes) and unrelated
    ABCs as 'virtual subclasses' -- these and their descendants will
    be considered subclasses of the registering ABC by the built-in
    issubclass() function, but the registering ABC won't show up in
    their MRO (Method Resolution Order) nor will method
    implementations defined by the registering ABC be callable (not
    even via super()).
    """

    # A global counter that is incremented each time a class is
    # registered as a virtual subclass of anything.  It forces the
    # negative cache to be cleared before its next use.
    # Note: this counter is private. Use `abc.get_cache_token()` for
    #       external code.
    _abc_invalidation_counter = 0

    def __new__(mcls, name, bases, namespace, /, **kwargs):
        cls = super().__new__(mcls, name, bases, namespace, **kwargs)
        # Compute set of abstract method names (the class's own __dict__, as
        # __init_subclass__ left it, then the bases' abstract names still
        # abstract here, as _abc's compute_abstract_methods)
        abstracts = {name
                     for name, value in cls.__dict__.items()
                     if getattr(value, "__isabstractmethod__", False)}
        for base in bases:
            for name in getattr(base, "__abstractmethods__", set()):
                value = getattr(cls, name, None)
                if getattr(value, "__isabstractmethod__", False):
                    abstracts.add(name)
        cls.__abstractmethods__ = frozenset(abstracts)
        # Set up inheritance registry
        cls._abc_registry = WeakSet()
        cls._abc_cache = WeakSet()
        cls._abc_negative_cache = WeakSet()
        cls._abc_negative_cache_version = ABCMeta._abc_invalidation_counter
        # (a class asking for the Sequence or Mapping mark, which then leaves its
        # namespace, as _abc_init: an exact int only, a C long, not both marks)
        if "__abc_tpflags__" in cls.__dict__:
            flags = cls.__dict__["__abc_tpflags__"]
            delattr(cls, "__abc_tpflags__")
            if _type(flags) is int:
                if not -(1 << 63) <= flags < (1 << 63):
                    raise OverflowError("Python int too large to convert to C long")
                if flags & _COLLECTION_FLAGS == _COLLECTION_FLAGS:
                    raise TypeError("__abc_tpflags__ cannot be both Py_TPFLAGS_SEQUENCE and Py_TPFLAGS_MAPPING")
                _set_collection_flag(cls, flags & _COLLECTION_FLAGS)
        return cls

    def register(cls, subclass):
        """Register a virtual subclass of an ABC.

        Returns the subclass, to allow usage as a class decorator.
        """
        if not _is_class(subclass):
            raise TypeError("Can only register classes")
        if _issubclass(subclass, cls):
            return subclass  # Already a subclass
        # Subtle: test for cycles *after* testing for "already a subclass";
        # this means we allow X.register(X) and interpret it as a no-op.
        if _issubclass(cls, subclass):
            # This would create a cycle, which is bad for the algorithm below
            raise RuntimeError("Refusing to create an inheritance cycle")
        cls._abc_registry.add(subclass)
        ABCMeta._abc_invalidation_counter += 1  # Invalidate negative cache
        # (the registering class's Sequence or Mapping mark, its own or taken from
        # its bases when made, given to the new virtual subclass and its subclasses)
        flag = _collection_flag(cls)
        if flag:
            _set_collection_flag(subclass, flag, True)
        return subclass

    def _dump_registry(cls, file=None):
        """Debug helper to print the ABC registry."""
        print(f"Class: {cls.__module__}.{cls.__qualname__}", file=file)
        print(f"Inv. counter: {get_cache_token()}", file=file)
        for name in cls.__dict__:
            if name.startswith("_abc_"):
                value = getattr(cls, name)
                if _isinstance(value, WeakSet):
                    value = set(value)
                print(f"{name}: {value!r}", file=file)

    def _abc_registry_clear(cls):
        """Clear the registry (for debugging or testing)."""
        cls._abc_registry.clear()

    def _abc_caches_clear(cls):
        """Clear the caches (for debugging or testing)."""
        cls._abc_cache.clear()
        cls._abc_negative_cache.clear()

    def __instancecheck__(cls, instance):
        """Override for isinstance(instance, cls)."""
        # Inline the cache checking.  An instance whose __class__ raises
        # AttributeError is checked by its type, as CPython 3.14.10's C _abc
        # does (PyObject_GetOptionalAttr, gh-153772); any other exception
        # propagates.
        try:
            subclass = instance.__class__
        except AttributeError:
            subclass = _type(instance)
        if subclass in cls._abc_cache:
            return True
        subtype = _type(instance)
        if subtype is subclass:
            if (cls._abc_negative_cache_version ==
                ABCMeta._abc_invalidation_counter and
                subclass in cls._abc_negative_cache):
                return False
            # Fall back to the subclass check.
            return cls.__subclasscheck__(subclass)
        result = cls.__subclasscheck__(subclass)
        if result:
            return result
        return cls.__subclasscheck__(subtype)

    def __subclasscheck__(cls, subclass):
        """Override for issubclass(subclass, cls)."""
        if not _is_class(subclass):
            raise TypeError('issubclass() arg 1 must be a class')
        # Check cache
        if subclass in cls._abc_cache:
            return True
        # Check negative cache; may have to invalidate
        if cls._abc_negative_cache_version < ABCMeta._abc_invalidation_counter:
            # Invalidate the negative cache
            cls._abc_negative_cache.clear()
            cls._abc_negative_cache_version = ABCMeta._abc_invalidation_counter
        elif subclass in cls._abc_negative_cache:
            return False
        # Check the subclass hook
        ok = cls.__subclasshook__(subclass)
        if ok is True:
            cls._abc_cache.add(subclass)
            return True
        if ok is False:
            cls._abc_negative_cache.add(subclass)
            return False
        if ok is not NotImplemented:
            raise AssertionError("__subclasshook__ must return either False, True, or NotImplemented")
        # Check if it's a direct subclass (by the real MRO and identity, as
        # PyType_IsSubtype)
        if any(c is cls for c in _mro(subclass)):
            cls._abc_cache.add(subclass)
            return True
        # Check if it's a subclass of a registered class (recursive); one
        # registered itself answers at once, uncached
        if subclass in cls._abc_registry:
            return True
        for rcls in list(cls._abc_registry):
            if _issubclass(subclass, rcls):
                cls._abc_cache.add(subclass)
                return True
        # Check if it's a subclass of a subclass (recursive)
        for scls in cls.__subclasses__():
            if _issubclass(subclass, scls):
                cls._abc_cache.add(subclass)
                return True
        # No dice; update negative cache
        cls._abc_negative_cache.add(subclass)
        return False
