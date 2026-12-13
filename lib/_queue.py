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
    # (CPython's _PyTime_FromSecondsObject, as SimpleQueue.get converts its timeout: a float, or an int by __index__;
    # a NaN, a time out of PyTime_t's range; then a negative one refused. The type is the object's own, not the
    # __class__ it reports; a subclass gives its value: a float's without its overrides, an int's without its
    # __index__. An __index__ that is missing, raises TypeError or returns a non-int is the TypeError, with no
    # context; a strict int subclass returned is CPython's DeprecationWarning, at get's caller, naming the type by
    # type's own __name__, not a metaclass's)
    tp = type(timeout)
    if issubclass(tp, float):
        timeout = float.__float__(timeout)
        if timeout != timeout:
            raise ValueError("Invalid value NaN (not a number)")
    elif issubclass(tp, int):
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
    if abs(timeout) * 1e9 >= 2.0 ** 63:
        raise OverflowError("timestamp out of range for C PyTime_t")
    if timeout < 0:
        raise ValueError("'timeout' must be a non-negative number")
    return timeout


class SimpleQueue:
    """Simple, unbounded, reentrant FIFO queue."""

    def __init__(self):
        self._queue = deque()

    def put(self, item, block=True, timeout=None):
        """Put the item on the queue.

        The optional 'block' and 'timeout' arguments are ignored, as this method
        never blocks.  They are provided for compatibility with the Queue class."""
        self._queue.append(item)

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
        if self._queue:
            return self._queue.popleft()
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
        return len(self._queue) == 0

    def qsize(self):
        """Return the approximate size of the queue (not reliable!)."""
        return len(self._queue)

    def __reduce_ex__(self, protocol):
        raise TypeError("cannot pickle '_queue.SimpleQueue' object")

    __class_getitem__ = classmethod(types.GenericAlias)


Empty.__module__ = SimpleQueue.__module__ = "_queue"
