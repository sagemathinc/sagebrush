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
    # (CPython's _PyTime_FromSecondsObject, as SimpleQueue.get converts its timeout to nanoseconds, rounded up: a
    # float, or an int by __index__; a NaN, then nanoseconds out of PyTime_t's [-2**63, 2**63), then negative ones
    # refused, so a float above -1e-9 is a timeout of 0. A float or int (by its type, not its __class__) is its own
    # value, whatever a subclass overrides (__index__, __float__, its arithmetic); only another type's __index__ is
    # called, and an int subclass it returns is its own value too)
    if issubclass(type(timeout), float):
        timeout = float.__float__(timeout)
        if timeout != timeout:
            raise ValueError("Invalid value NaN (not a number)")
        ns = timeout * 1e9
        if not -2.0 ** 63 <= ns < 2.0 ** 63:
            raise OverflowError("timestamp out of range for C PyTime_t")
        if ns <= -1.0:
            raise ValueError("'timeout' must be a non-negative number")
        return timeout
    if issubclass(type(timeout), int):
        timeout = int.__index__(timeout)
    else:
        try:
            timeout = timeout.__index__()
        except AttributeError:
            raise TypeError(f"'{type(timeout).__name__}' object cannot be interpreted as an integer or float") from None
        if issubclass(type(timeout), int):
            timeout = int.__index__(timeout)
    ns = timeout * 1000000000 if isinstance(timeout, int) else timeout * 1e9
    if not -2 ** 63 <= ns < 2 ** 63:
        raise OverflowError("timestamp out of range for C PyTime_t")
    if ns < 0:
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
