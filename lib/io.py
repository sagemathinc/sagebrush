"""In-memory streams and the io class hierarchy."""

import sys as _sys
import _pyjs_types

SEEK_SET = 0
SEEK_CUR = 1
SEEK_END = 2
DEFAULT_BUFFER_SIZE = 131072


class UnsupportedOperation(OSError, ValueError):
    pass


# (a closed stream's ValueError: CPython's messages differ between the C
# methods, without a full stop, and IOBase's, with one)
_CLOSED = "I/O operation on closed file."


def _bytes_like(b, flags=0):
    """b's bytes, for a write: a bytes-like object (one that exports a buffer,
    as memoryview takes: bytes, bytearray, memoryview, an array, or a class
    with __buffer__, PEP 688, called with flags as CPython's request: 0, or
    BytesIO's 8), or CPython's TypeError; a view that isn't C-contiguous
    (memoryview(b)[::2]) is CPython's BufferError, as its Py_buffer argument
    refuses it.  A method named tobytes is no buffer (CORR-50F-1)."""
    if type(b) is bytes:
        return b
    if isinstance(b, (bytes, bytearray)):
        # (its contents, through memoryview: bytes(b) is what a subclass's __bytes__ gives)
        return bytes(memoryview(b))
    # (a subclass of these with __buffer__ is an exporter, as CPython's)
    if (isinstance(b, (str, int, float, complex, list, tuple, dict, set)) or b is None) and _special(b, "__buffer__") is _MISSING:
        raise TypeError("a bytes-like object is required, not '%s'" % type(b).__name__)
    release = _MISSING
    # (a class's own __buffer__ asked with this request's flags, not memoryview's: memoryview(b) asks a Python-level
    # exporter for a full one, 284; a memoryview or an array is read as memoryview reads it)
    get = _MISSING if isinstance(b, memoryview) else _special(b, "__buffer__")
    if get is _MISSING:
        try:
            view = memoryview(b)
        except TypeError:
            raise TypeError("a bytes-like object is required, not '%s'" % type(b).__name__) from None
    else:
        view = get(flags)
        if not isinstance(view, memoryview):
            raise TypeError("__buffer__ returned non-memoryview object") from None
        release = _special(b, "__release_buffer__")
    if not view.c_contiguous:
        raise BufferError("memoryview: underlying buffer is not C-contiguous")
    data = view.tobytes()
    if release is not _MISSING:
        release(view)
    return data


_SSIZE_MAX = (1 << 63) - 1


def _ssize(v):
    if not -_SSIZE_MAX - 1 <= v <= _SSIZE_MAX:
        raise OverflowError("Python int too large to convert to C ssize_t")
    return v


def _type_lookup(tp, name):
    """name in tp's MRO, as CPython's _PyType_Lookup: the raw attribute (no
    binding; no metaclass __getattribute__, __mro__ or __dict__ consulted),
    or _MISSING"""
    found, v = _pyjs_types.lookup(tp, name)
    return v if found else _MISSING


def _special(obj, name):
    """obj's special method name, as CPython's _PyObject_LookupSpecial: found
    in its type's MRO, not the instance, and bound by the raw __get__ of the
    attribute's type (called as __get__(a, obj, type), as CPython's
    slot_tp_descr_get) if it has one; _MISSING if there is none (an
    attribute, or a __get__, set to None is None, which then fails to be
    called, as CPython's)"""
    tp = type(obj)
    a = _type_lookup(tp, name)
    if a is _MISSING:
        return a
    get = _type_lookup(type(a), "__get__")
    return a if get is _MISSING else get(a, obj, tp)


_MISSING = object()


def _index_hint(hint, msg):
    """StringIO's and a file's readlines hint, as CPython's
    _Py_convert_optional_to_ssize_t: None, or an index (an int's own value;
    else its type's __index__, whose result must be an int), in ssize_t
    range"""
    if hint is None:
        return None
    if isinstance(hint, int):
        v = int.__index__(hint)
    else:
        f = _special(hint, "__index__")
        if f is _MISSING:
            raise TypeError(msg % type(hint).__name__)
        v = f()
        if not isinstance(v, int):
            raise TypeError("__index__ returned non-int (type %s)" % type(v).__name__)
        if type(v) is not int:
            # (a strict subclass's instance, bool's too: CPython 3.14's DeprecationWarning, at the caller's line)
            import warnings
            warnings.warn("__index__ returned non-int (type %s).  The ability to return an instance of a strict "
                          "subclass of int is deprecated, and may be removed in a future version of Python."
                          % type(v).__name__, DeprecationWarning, stacklevel=3)
        v = int.__index__(v)
    if not -_SSIZE_MAX - 1 <= v <= _SSIZE_MAX:
        raise OverflowError("cannot fit '%s' into an index-sized integer" % type(hint).__name__)
    return v


def _int_hint(hint, msg):
    """BytesIO's readlines size: None or an int (its own value), else
    CPython's TypeError"""
    if hint is None:
        return None
    if not isinstance(hint, int):
        raise TypeError(msg % type(hint).__name__)
    return _ssize(int.__index__(hint))


def _readlines(f, hint, stop_at_hint, text):
    """f's lines, as CPython's readlines(hint): all of them for a hint that is
    None, 0 or negative; else up to the line after which their total length
    exceeds the hint (or, stop_at_hint, reaches it, as BytesIO's).  The hint
    is already converted; a text line's length is in characters (Sagebrush's
    strings count one beyond U+FFFF as two)."""
    out = []
    total = 0
    while True:
        line = f.readline()
        if not line:
            return out
        out.append(line)
        total += len(list(line)) if text else len(line)
        if hint is not None and hint > 0 and (total >= hint if stop_at_hint else total > hint):
            return out


class IOBase:
    closed = False

    def _unsupported(self, name):
        raise UnsupportedOperation(name)

    def _checkClosed(self, msg=_CLOSED):
        if self.closed:
            raise ValueError(msg)

    def seek(self, pos, whence=0):
        self._unsupported("seek")

    def tell(self):
        return self.seek(0, 1)

    def truncate(self, pos=None):
        self._unsupported("truncate")

    def flush(self):
        if self.closed:
            raise ValueError("I/O operation on closed file.")

    def close(self):
        if not self.closed:
            try:
                self.flush()
            finally:
                self.closed = True

    def seekable(self):
        return False

    def readable(self):
        return False

    def writable(self):
        return False

    def isatty(self):
        self._checkClosed()
        return False

    def fileno(self):
        self._unsupported("fileno")

    def __enter__(self):
        if self.closed:
            raise ValueError("I/O operation on closed file.")
        return self

    def __exit__(self, *args):
        self.close()

    def readline(self, size=-1):
        res = bytearray()
        while size is None or size < 0 or len(res) < size:
            b = self.read(1)
            if not b:
                break
            res += b
            if res.endswith(b"\n"):
                break
        return bytes(res)

    def readlines(self, hint=None):
        hint = _index_hint(hint, "argument should be integer or None, not '%s'")
        self._checkClosed()
        return _readlines(self, hint, False, isinstance(self, TextIOBase))

    def writelines(self, lines):
        self._checkClosed()
        for line in lines:
            self.write(line)

    def __iter__(self):
        self._checkClosed()
        return self

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def __del__(self):
        pass


class RawIOBase(IOBase):
    def read(self, size=-1):
        if size is None or size < 0:
            return self.readall()
        b = bytearray(size)
        n = self.readinto(b)
        if n is None:
            return None
        return bytes(b[:n])

    def readall(self):
        # (CPython's: None when a non-blocking stream has nothing yet and nothing was read)
        res = bytearray()
        while True:
            data = self.read(DEFAULT_BUFFER_SIZE)
            if not data:
                break
            res += data
        if res:
            return bytes(res)
        return data


class BufferedIOBase(IOBase):
    # (CPython's defaults: a buffered stream's read and write it doesn't define are UnsupportedOperation, by name)
    def read(self, size=-1):
        self._unsupported("read")

    def read1(self, size=-1):
        self._unsupported("read1")

    def readinto(self, b):
        self._unsupported("read")

    def write(self, b):
        self._unsupported("write")

    def detach(self):
        self._unsupported("detach")


class TextIOBase(IOBase):
    encoding = "utf-8"
    errors = "strict"
    newlines = None


class BytesIO(BufferedIOBase):
    def __init__(self, initial_bytes=b""):
        # (emptied first, so a re-init with a bad argument leaves it empty, as
        # CPython's; None is empty, anything else a bytes-like object, as
        # write's, requested C-contiguous)
        self._buf = bytearray()
        self._pos = 0
        if initial_bytes is not None:
            self._buf = bytearray(_bytes_like(initial_bytes, 8))
        self.closed = False

    def _check(self):
        if self.closed:
            raise ValueError("I/O operation on closed file.")

    def getvalue(self):
        self._check()
        return bytes(self._buf)

    def flush(self):
        self._check()

    def __iter__(self):
        return self  # (CPython's BytesIO: even closed; next() then refuses)

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def getbuffer(self):
        return self._buf

    def read(self, size=-1):
        self._check()
        end = len(self._buf) if size is None or size < 0 else self._pos + size
        b = bytes(self._buf[self._pos:end])
        self._pos += len(b)
        return b

    read1 = read

    def read1(self, size=-1):
        # (CPython's BytesIO.read1: read)
        return self.read(size)

    def readinto(self, b):
        data = self.read(len(b))
        b[:len(data)] = data
        return len(data)

    def readline(self, size=-1):
        self._check()
        i = self._buf.find(b"\n", self._pos)
        end = len(self._buf) if i < 0 else i + 1
        if size is not None and size >= 0:
            end = min(end, self._pos + size)
        b = bytes(self._buf[self._pos:end])
        self._pos += len(b)
        return b

    def readlines(self, size=None):
        # (closed first, then the size, as CPython's)
        self._checkClosed()
        return _readlines(self, _int_hint(size, "integer argument expected, got '%s'"), True, False)

    def write(self, b):
        b = _bytes_like(b, 8)  # (the argument first, then closed, as CPython's)
        self._check()
        n = len(b)
        if self._pos > len(self._buf):
            self._buf += bytes(self._pos - len(self._buf))
        self._buf[self._pos:self._pos + n] = b
        self._pos += n
        return n

    def seek(self, pos, whence=0):
        self._check()
        if whence == 0:
            if pos < 0:
                raise ValueError("negative seek value %d" % pos)
            self._pos = pos
        elif whence == 1:
            self._pos = max(0, self._pos + pos)
        elif whence == 2:
            self._pos = max(0, len(self._buf) + pos)
        else:
            raise ValueError("invalid whence (%r, should be 0, 1 or 2)" % whence)
        return self._pos

    def tell(self):
        self._check()
        return self._pos

    def truncate(self, size=None):
        self._check()
        # (CPython's: the size converted as a C long, __index__ once, and a negative one refused)
        if size is None:
            size = self._pos
        elif type(size) is not int:
            from operator import index
            size = index(size)
        if not -(1 << 63) <= size < (1 << 63):
            raise OverflowError("Python int too large to convert to C long")
        if size < 0:
            raise ValueError("negative size value %d" % size)
        del self._buf[size:]
        return size

    def seekable(self):
        self._check()
        return True

    def readable(self):
        self._check()
        return True

    def writable(self):
        self._check()
        return True

    def close(self):
        self.closed = True


class StringIO(TextIOBase):
    _readnl = "\n"

    def __init__(self, initial_value="", newline="\n"):
        if initial_value is not None and not isinstance(initial_value, str):
            raise TypeError(f"initial_value must be str or None, not {type(initial_value).__name__}")
        # (newline as CPython's: None translates "\r\n" and "\r" to "\n" as
        # written, "\r" and "\r\n" are what "\n" is written as, and a line
        # ends at newline, or for "" at any of the three)
        if newline is not None and not isinstance(newline, str):
            raise TypeError(f"newline must be str or None, not {type(newline).__name__}")
        if newline not in (None, "", "\n", "\r", "\r\n"):
            raise ValueError(f"illegal newline value: {newline!r}")
        self._readnl = newline
        if initial_value:
            initial_value = self._translate(initial_value)
        self._parts = [initial_value] if initial_value else []
        # (the value's length, kept so a write at the end needn't join the parts)
        self._len = len(initial_value) if initial_value else 0
        self._pos = 0
        self.closed = False

    def _check(self):
        if self.closed:
            raise ValueError("I/O operation on closed file")

    def _value(self):
        if len(self._parts) > 1:
            self._parts = ["".join(self._parts)]
        return self._parts[0] if self._parts else ""

    def write(self, s):
        # (the argument first, then closed, as CPython's, CORR-606-4)
        if not isinstance(s, str):
            raise TypeError(f"string argument expected, got '{type(s).__name__}'")
        self._check()
        n = len(s)
        s = self._translate(s)
        if self._pos == self._len:
            self._parts.append(s)
            self._len += len(s)
        else:
            v = self._value()
            self._parts = [v[: self._pos] + s + v[self._pos + len(s) :]]
            self._len = len(self._parts[0])
        self._pos += len(s)
        return n

    def _translate(self, s):
        nl = self._readnl
        if nl is None:
            return s.replace("\r\n", "\n").replace("\r", "\n") if "\r" in s else s
        if (nl == "\r" or nl == "\r\n") and "\n" in s:
            return s.replace("\n", nl)
        return s

    def writelines(self, lines):
        self._checkClosed()
        for line in lines:
            self.write(line)

    def getvalue(self):
        self._check()
        return self._value()

    def read(self, size=-1):
        self._check()
        v = self._value()
        end = len(v) if size is None or size < 0 else self._pos + size
        s = v[self._pos : end]
        self._pos += len(s)
        return s

    def readline(self, size=-1):
        self._check()
        v = self._value()
        if self._pos >= len(v):
            return ""
        nl = self._readnl
        if nl == "":
            # (looked for a stretch at a time: a text with only one of the two would be read to its end for each line)
            a, w = self._pos, 256
            while True:
                i = v.find("\n", a, a + w)
                j = v.find("\r", a, a + w if i < 0 else i)
                a += w
                if i >= 0 or j >= 0 or a >= len(v):
                    break
                w *= 2
            if j >= 0:
                i = j + 1 if v.startswith("\n", j + 1) else j
            end = len(v) if i < 0 else i + 1
        else:
            nl = nl or "\n"
            i = v.find(nl, self._pos)
            end = len(v) if i < 0 else i + len(nl)
        if size is not None and size >= 0:
            end = min(end, self._pos + size)
        s = v[self._pos : end]
        self._pos = end
        return s

    def readlines(self, hint=None):
        # (the hint first, then closed, as CPython's)
        hint = _index_hint(hint, "argument should be integer or None, not '%s'")
        self._checkClosed()
        return _readlines(self, hint, False, True)

    def __iter__(self):
        self._checkClosed()
        return self

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def seek(self, pos, whence=0):
        self._check()
        self._pos = pos if whence == 0 else (self._pos + pos if whence == 1 else len(self._value()) + pos)
        return self._pos

    def tell(self):
        self._check()
        return self._pos

    def truncate(self, size=None):
        self._check()
        # (CPython's: the size converted as a Py_ssize_t, _Py_convert_optional_to_ssize_t, and a negative one refused)
        if size is None:
            size = self._pos
        else:
            size = _index_hint(size, "argument should be integer or None, not '%s'")
            if size < 0:
                raise ValueError("Negative size value %d" % size)
        v = self._value()
        self._parts = [v[:size]]
        self._len = len(self._parts[0])
        return size

    def readable(self):
        self._check()
        return True

    def writable(self):
        self._check()
        return True

    def seekable(self):
        self._check()
        return True

    def close(self):
        self.closed = True

    def flush(self):
        pass

    def __enter__(self):
        self._checkClosed()
        return self

    def __exit__(self, *exc):
        self.close()


def text_encoding(encoding, stacklevel=2):
    """A helper function to choose the text encoding (CPython 3.14's io.text_encoding): `encoding` unless it is None;
    then "utf-8" in UTF-8 mode, else "locale" (open()'s locale encoding)."""
    if encoding is None:
        return "utf-8" if getattr(_sys.flags, "utf8_mode", 0) else "locale"
    return encoding


# (io.open is the builtin open, as CPython's: the same object; last, as builtins' open is _pyjs_open's, which uses
# this module's classes)
import builtins as _builtins
open = _builtins.open


# (TextIOWrapper, BufferedReader, BufferedWriter and IncrementalNewlineDecoder: CPython's pure-Python ones, in
# _io_text, which loads on first use, so a program that never wraps a binary stream never reads it)
_LAZY_NAMES = ("TextIOWrapper", "BufferedReader", "BufferedWriter", "IncrementalNewlineDecoder")


def __getattr__(name):
    if name in _LAZY_NAMES:
        import _io_text
        value = getattr(_io_text, name)
        globals()[name] = value
        return value
    raise AttributeError(f"module 'io' has no attribute '{name}'")


def __dir__():
    return sorted(set(globals()) | set(_LAZY_NAMES))
