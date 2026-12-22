"""_queue, CPython's C module (Modules/_queuemodule.c), in Python: Empty, and SimpleQueue, with the C module's get
(its timeout's checks, the item, then the wait) and the docstrings of CPython 3.14's Lib/queue.py _PySimpleQueue
(PSF License; see cdn/LICENSE-CPython.txt), under the C module's names, so queue.Empty and queue.SimpleQueue are
_queue's, as in CPython. One thread runs here: a wait on an empty queue sleeps its timeout out, then raises Empty;
one without a timeout, which only another thread could end, is a RuntimeError, never a hang."""
import _pyjs_types
import types
from collections import deque

__all__ = ["Empty", "SimpleQueue"]


class Empty(Exception):
    "Exception raised by Queue.get(block=0)/get_nowait()."


def _tname(o):
    # (%T: the type's fully qualified name, without builtins or __main__: its own __module__ and __qualname__, as
    # type's descriptors give them, not a metaclass's; a __module__ that isn't a str leaves the qualname alone)
    t = type(o)
    m = type.__getattribute__(t, "__module__")
    q = type.__getattribute__(t, "__qualname__")
    return q if not isinstance(m, str) or m in ("builtins", "__main__") else m + "." + q


def _special(obj, name):
    # (obj's special method, as CPython's _PyObject_LookupSpecial: its type's MRO, bound by its type's __get__)
    found, a = _pyjs_types.lookup(type(obj), name)
    if not found:
        return _MISSING
    found, get = _pyjs_types.lookup(type(a), "__get__")
    return get(a, obj, type(obj)) if found else a


_MISSING = object()


def _timeout_seconds(timeout):
    # (CPython's _PyTime_FromSecondsObject, as SimpleQueue.get converts its timeout to nanoseconds, rounded up: a
    # float, or an int by __index__; a NaN, then nanoseconds out of PyTime_t's [-2**63, 2**63), then negative ones
    # refused, so a float above -1e-9 is a timeout of 0. A float or int (by its type, not its __class__) is its own
    # value, whatever a subclass overrides (__index__, __float__, its arithmetic). Another type's __index__ is found
    # as a special method; one that is missing, raises TypeError or returns a non-int is the TypeError, with no
    # context; a strict int subclass returned is its own value, with CPython's DeprecationWarning at get's caller,
    # naming the type by type's own __name__, not a metaclass's)
    tp = type(timeout)
    if issubclass(tp, float):
        timeout = float.__float__(timeout)
        if timeout != timeout:
            raise ValueError("Invalid value NaN (not a number)")
        ns = timeout * 1e9
        if not -2.0 ** 63 <= ns < 2.0 ** 63:
            raise OverflowError("timestamp out of range for C PyTime_t")
        if ns <= -1.0:
            raise ValueError("'timeout' must be a non-negative number")
        return timeout
    if issubclass(tp, int):
        timeout = int.__index__(timeout)
    else:
        f = _special(timeout, "__index__")
        v = _MISSING
        if f is not _MISSING:
            try:
                v = f()
            except TypeError:
                pass
        if v is _MISSING or not issubclass(type(v), int):
            raise TypeError(f"'{_tname(timeout)}' object cannot be interpreted as an integer or float")
        if type(v) is not int:
            import warnings
            warnings.warn("__index__ returned non-int (type %s).  The ability to return an instance of a strict "
                          "subclass of int is deprecated, and may be removed in a future version of Python."
                          % type.__dict__["__name__"].__get__(type(v)), DeprecationWarning, stacklevel=3)
        timeout = int.__index__(v)
    ns = timeout * 1000000000
    if not -2 ** 63 <= ns < 2 ** 63:
        raise OverflowError("timestamp out of range for C PyTime_t")
    if ns < 0:
        raise ValueError("'timeout' must be a non-negative number")
    return timeout


class SimpleQueue:
    """Simple, unbounded, reentrant FIFO queue."""
    __slots__ = ("_queue",)

    def __new__(*args, **kwargs):
        # (as the C type's: its type checked, then no arguments unless a subclass has its own __init__ to take them;
        # object's __init__, which ignores them, and no __dict__; cls taken from args, so a keyword cls is an argument)
        if not args:
            raise TypeError("_queue.SimpleQueue.__new__(): not enough arguments")
        cls, args = args[0], args[1:]
        if not isinstance(cls, type):
            raise TypeError(f"_queue.SimpleQueue.__new__(X): X is not a type object ({type(cls).__name__})")
        if not issubclass(cls, SimpleQueue):
            raise TypeError(f"_queue.SimpleQueue.__new__({cls.__name__}): {cls.__name__} is not a subtype of "
                            "_queue.SimpleQueue")
        if (args or kwargs) and (cls is SimpleQueue or _inherits_object_init(cls)):
            if args:
                raise TypeError("SimpleQueue() takes no positional arguments")
            if kwargs:
                raise TypeError("SimpleQueue() takes no keyword arguments")
        self = object.__new__(cls)
        _ITEMS.__set__(self, deque())
        return self

    def __setattr__(*args, **kwargs):
        # (object's slot wrapper's argument checks, then, on a SimpleQueue itself, the C type's refusals)
        if not args:
            raise TypeError("descriptor '__setattr__' of 'object' object needs an argument")
        if kwargs:
            raise TypeError("wrapper __setattr__() takes no keyword arguments")
        if len(args) != 3:
            raise TypeError(f"__setattr__ expected 2 arguments, got {len(args) - 1}")
        self, name, value = args
        if type(self) is not SimpleQueue or (isinstance(name, str) and name == "__class__"):
            return object.__setattr__(self, name, value)
        _no_setting(self, name)

    def __delattr__(*args, **kwargs):
        if not args:
            raise TypeError("descriptor '__delattr__' of 'object' object needs an argument")
        if kwargs:
            raise TypeError("wrapper __delattr__() takes no keyword arguments")
        if len(args) != 2:
            raise TypeError(f"expected 1 argument, got {len(args) - 1}")
        self, name = args
        if type(self) is not SimpleQueue or (isinstance(name, str) and name == "__class__"):
            return object.__delattr__(self, name)
        _no_setting(self, name)

    def put(self, item, block=True, timeout=None):
        """Put the item on the queue.

        The optional 'block' and 'timeout' arguments are ignored, as this method
        never blocks.  They are provided for compatibility with the Queue class."""
        _ITEMS.__get__(self).append(item)

    def get(self, block=True, timeout=None):
        """Remove and return an item from the queue.

        If optional args 'block' is true and 'timeout' is None (the default),
        block if necessary until an item is available. If 'timeout' is
        a non-negative number, it blocks at most 'timeout' seconds and raises
        the Empty exception if no item was available within that time.
        Otherwise ('block' is false), return an item if one is immediately
        available, else raise the Empty exception ('timeout' is ignored
        in that case)."""
        # (as the C module's: the timeout checked first, then an item taken if there is one; on an empty queue the
        # wait no other thread can end: a timeout slept out, then Empty, and no timeout the single thread's refusal)
        if block and timeout is not None:
            timeout = _timeout_seconds(timeout)
        if _ITEMS.__get__(self):
            return _ITEMS.__get__(self).popleft()
        if not block:
            raise Empty
        if timeout is None:
            raise RuntimeError("SimpleQueue.get(): only one thread runs here, so nothing else could end the wait")
        if timeout > 0:
            import time
            time.sleep(timeout)
        raise Empty

    def put_nowait(self, item):
        """Put an item into the queue without blocking.

        This is exactly equivalent to `put(item, block=False)` and is only provided
        for compatibility with the Queue class."""
        return self.put(item, block=False)

    def get_nowait(self):
        """Remove and return an item from the queue without blocking.

        Only get an item if one is immediately available. Otherwise
        raise the Empty exception."""
        return self.get(block=False)

    def empty(self):
        """Return True if the queue is empty, False otherwise (not reliable!)."""
        return len(_ITEMS.__get__(self)) == 0

    def qsize(self):
        """Return the approximate size of the queue (not reliable!)."""
        return len(_ITEMS.__get__(self))

    def __reduce_ex__(self, protocol):
        raise TypeError("cannot pickle '_queue.SimpleQueue' object")

    __class_getitem__ = classmethod(types.GenericAlias)


# (the queue's deque: the slot's descriptor, taken off the class with __slots__, as the C type has neither, so a
# subclass's own _queue is its own and an instance's deque is not an attribute)
_ITEMS = SimpleQueue.__dict__["_queue"]
del SimpleQueue._queue, SimpleQueue.__slots__
_OBJECT_INIT = object.__dict__["__init__"]
_TYPE_DICT, _TYPE_MRO = type.__dict__["__dict__"], type.__dict__["__mro__"]
# (the names CPython 3.14's _queue.SimpleQueue and object have in their __dict__s, where a C type's instance's
# setattr finds them read-only)
_TYPE_NAMES = frozenset((
    "__class_getitem__", "__doc__", "__module__", "__new__", "empty", "get", "get_nowait", "put", "put_nowait",
    "qsize", "__class__", "__delattr__", "__dir__", "__eq__", "__format__", "__ge__", "__getattribute__",
    "__getstate__", "__gt__", "__hash__", "__init__", "__init_subclass__", "__le__", "__lt__", "__ne__",
    "__reduce__", "__reduce_ex__", "__repr__", "__setattr__", "__sizeof__", "__str__", "__subclasshook__"))


def _inherits_object_init(cls):
    # (CPython's check that a subclass's tp_init is still the C type's, object's: the first __init__ in its MRO's
    # dicts, whatever kind of object it is, is object's own; read by type's own descriptors, as the C slots are, so a
    # metaclass's __dict__ or __mro__ property doesn't hide them)
    for klass in _TYPE_MRO.__get__(cls):
        namespace = _TYPE_DICT.__get__(klass)
        if "__init__" in namespace:
            return namespace["__init__"] is _OBJECT_INIT
    return True


def _no_setting(self, name):
    # (CPython's PyObject_GenericSetAttr on a _queue.SimpleQueue, a C type's instance with no __dict__: the names in
    # the type's and object's dicts read-only, any other name missing, with the exception's name and obj)
    if not isinstance(name, str):
        raise TypeError(f"attribute name must be string, not '{type(name).__name__}'")
    if name in _TYPE_NAMES:
        raise AttributeError(f"'_queue.SimpleQueue' object attribute '{name}' is read-only")
    raise AttributeError(f"'_queue.SimpleQueue' object has no attribute '{name}' and no __dict__ for setting new "
                         "attributes", name=name, obj=self)


Empty.__module__ = SimpleQueue.__module__ = "_queue"
