"""_queue, CPython's C module (Modules/_queuemodule.c), in Python: Empty, and SimpleQueue, with the C module's get
(its timeout's checks, the item, then the wait) and the docstrings of CPython 3.14's Lib/queue.py _PySimpleQueue
(PSF License; see cdn/LICENSE-CPython.txt), under the C module's names, so queue.Empty and queue.SimpleQueue are
_queue's, as in CPython. One thread runs here: a wait on an empty queue sleeps its timeout out, then raises Empty;
one without a timeout, which only another thread could end, is a RuntimeError, never a hang."""
import types
from collections import deque

__all__ = ["Empty", "SimpleQueue"]


class Empty(Exception):
    "Exception raised by Queue.get(block=0)/get_nowait()."


def _timeout_seconds(timeout):
    # (CPython's _PyTime_FromSecondsObject, as SimpleQueue.get converts its timeout: a float, or an int by __index__;
    # a NaN, a time out of PyTime_t's range; then a negative one refused)
    if isinstance(timeout, float):
        if timeout != timeout:
            raise ValueError("Invalid value NaN (not a number)")
    else:
        try:
            timeout = timeout.__index__()
        except AttributeError:
            raise TypeError(f"'{type(timeout).__name__}' object cannot be interpreted as an integer or float") from None
    if abs(timeout) * 1e9 >= 2.0 ** 63:
        raise OverflowError("timestamp out of range for C PyTime_t")
    if timeout < 0:
        raise ValueError("'timeout' must be a non-negative number")
    return timeout


class SimpleQueue:
    """Simple, unbounded, reentrant FIFO queue."""
    __slots__ = ("_queue",)

    def __new__(cls, *args, **kwargs):
        # (as the C type's: no arguments, checked unless a subclass has its own __init__ to take them; object's
        # __init__, which ignores them, and no __dict__)
        if cls is SimpleQueue or cls.__init__ is object.__init__:
            if args:
                raise TypeError("SimpleQueue() takes no positional arguments")
            if kwargs:
                raise TypeError("SimpleQueue() takes no keyword arguments")
        self = object.__new__(cls)
        object.__setattr__(self, "_queue", deque())
        return self

    def __setattr__(self, name, value):
        if type(self) is not SimpleQueue or name == "__class__":
            return object.__setattr__(self, name, value)
        _no_setting(name)

    def __delattr__(self, name):
        if type(self) is not SimpleQueue or name == "__class__":
            return object.__delattr__(self, name)
        _no_setting(name)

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


def _no_setting(name):
    # (CPython's PyObject_GenericSetAttr on a _queue.SimpleQueue, a C type's instance with no __dict__: the type's
    # attributes read-only, any other name refused; its slot here and __slots__ are not the C type's attributes)
    if not isinstance(name, str):
        raise TypeError(f"attribute name must be string, not '{type(name).__name__}'")
    if name not in ("_queue", "__slots__") and hasattr(SimpleQueue, name):
        raise AttributeError(f"'_queue.SimpleQueue' object attribute '{name}' is read-only")
    raise AttributeError(f"'_queue.SimpleQueue' object has no attribute '{name}' and no __dict__ for setting new "
                         "attributes")


Empty.__module__ = SimpleQueue.__module__ = "_queue"
