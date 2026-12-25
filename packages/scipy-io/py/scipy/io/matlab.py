"""MATLAB Level 4 and 5 files, following the MAT-File Format specification.

The data in both formats is column-major. Level 5 uses tagged elements
(including nested matrices for cells and structs), Level 4 a fixed header.
"""

from collections.abc import Mapping as _Mapping
import math
import struct
import sys
import time
import warnings
import zlib
import numpy as np

__all__ = ["loadmat", "savemat", "whosmat", "mat_struct", "MatReadError", "MatReadWarning", "MatWriteWarning"]


class MatReadError(Exception):
    pass


class MatReadWarning(UserWarning):
    __module__ = "scipy.io.matlab._miobase"


class MatWriteWarning(UserWarning):
    pass


class mat_struct:
    """One MATLAB struct, with attributes named by _fieldnames."""
    __module__ = "scipy.io.matlab._mio5_params"


# MATLAB array class -> (NumPy name, element type, MATLAB name).
_TYPES = {
    6: ("float64", 9, "double"), 7: ("float32", 7, "single"),
    8: ("int8", 1, "int8"), 9: ("uint8", 2, "uint8"),
    10: ("int16", 3, "int16"), 11: ("uint16", 4, "uint16"),
    12: ("int32", 5, "int32"), 13: ("uint32", 6, "uint32"),
    14: ("int64", 12, "int64"), 15: ("uint64", 13, "uint64"),
}
_CLASS = {v[0]: k for k, v in _TYPES.items()}
_MI = {1: "i1", 2: "u1", 3: "i2", 4: "u2", 5: "i4", 6: "u4", 7: "f4", 9: "f8", 12: "i8", 13: "u8"}
miMATRIX, miCOMPRESSED, miUTF8, miUTF16, miUTF32 = 14, 15, 16, 17, 18
_V4 = (9, 7, 5, 3, 4, 2)
_NAMES = {1: "cell", 2: "struct", 4: "char", 5: "sparse"}
_TRUNCATED = "Mat file appears to be truncated"
_RECORD = "MATLAB record structs require NumPy structured dtypes; use struct_as_record=False"
_SPARSE = "MATLAB sparse matrices require scipy.sparse"
_HDF = "Please use HDF reader for matlab v7.3 files, e.g. h5py"


class _Reader:
    def __init__(self, data, endian):
        self.data, self.p, self.e = data, 0, endian

    def take(self, n):
        start = self.p
        if n < 0 or start + n > len(self.data):
            raise MatReadError(_TRUNCATED)
        self.p += n
        return self.data[start:self.p]

    def element(self):
        tag, size = struct.unpack(self.e + "II", self.take(8))
        if tag >> 16:  # small element: payload occupies the size word
            n = tag >> 16
            if n > 4:
                raise MatReadError("Error in SDE format data")
            return tag & 65535, self.data[self.p - 4:self.p - 4 + n]
        raw = self.take(size)
        if tag != miCOMPRESSED:
            self.take((-size) % 8)
        return tag, raw

    def numbers(self):
        return _numbers(*self.element(), self.e)


def _numbers(tag, data, endian):
    if tag not in _MI:
        raise MatReadError("unsupported data type %d" % tag)
    return np.frombuffer(data, dtype=endian + _MI[tag]).copy()


def _reshape(a, dims):
    return a.reshape(tuple(reversed(dims))).transpose()


def _complex(real, imag):
    a = np.empty(real.shape, dtype="complex64" if real.dtype.name == "float32" else "complex128")
    a.real = real
    a.imag = imag
    return a


def _simplify(obj):
    if isinstance(obj, mat_struct):
        return {k: _simplify(getattr(obj, k)) for k in obj._fieldnames}
    if isinstance(obj, np.ndarray) and obj.ndim and obj.size and isinstance(obj[0], mat_struct):
        return [_simplify(x) for x in obj]
    return obj


class _Loader:
    def __init__(self, version, squeeze_me=False, chars_as_strings=True, mat_dtype=False,
                 struct_as_record=True, simplify_cells=False, matlab_compatible=False,
                 verify_compressed_data_integrity=True, uint16_codec=None, **kw):
        if kw:
            reader = "MatFile5Reader" if version == 5 else "MatFileReader"
            raise TypeError("%s.__init__() got an unexpected keyword argument %r" % (reader, next(iter(kw))))
        self.squeeze = simplify_cells or (squeeze_me and not matlab_compatible)
        self.strings = chars_as_strings and not matlab_compatible
        self.cast = mat_dtype or matlab_compatible
        self.record = struct_as_record and not simplify_cells
        self.simplify = simplify_cells
        self.verify = verify_compressed_data_integrity
        self.codec = uint16_codec

    def info(self, dims, kind):
        if kind == "char" and self.strings:
            dims = dims[:-1]
        if self.squeeze:
            dims = tuple(d for d in dims if d != 1)
        return dims, kind

    def finish(self, a):
        if self.squeeze:
            if not a.size:
                return a.reshape((0,))
            a = a.squeeze()
            if a.ndim == 0:
                return a.item()
        return a

    def chars(self, text, dims, process=True):
        # SciPy lays the decoded text over the declared shape: characters past it are left out, too few are an error.
        n = math.prod(dims)
        if len(text) < n:
            raise TypeError("buffer is too small for requested array")
        text = text[:n]
        if not (self.strings and process):
            return _reshape(np.array(list(text), dtype="U1"), dims)
        # Collect complete strings in column-major order. Converting each
        # character to U1 first loses embedded NULs as trailing padding.
        count = math.prod(dims[:-1])
        rows = [text[i::count] for i in range(count)] if dims[-1] else []
        # (rows of no characters are no strings: an empty array, as SciPy's)
        return _reshape(np.array(rows, dtype="U%d" % max(dims[-1], 1)), dims[:-1] if dims[-1] else (0,))

    def nested(self, r):
        tag, raw = r.element()
        if tag != miMATRIX:
            raise MatReadError("Expecting matrix here")
        if not raw:
            return np.zeros((0, 0))
        inner = _Reader(raw, r.e)
        name, dims, flags = _header(inner)
        return self.matrix(inner, dims, flags)

    def matrix(self, r, dims, flags, process=True):
        # process=False: the unnamed variable, MATLAB's own data, which SciPy leaves as stored.
        finish = self.finish if process else lambda a: a
        cls = flags & 255
        if cls in _TYPES:
            a = r.numbers()
            if flags & 0x800:
                a = _complex(a, r.numbers())
            if self.cast and process:
                if flags & 0x800:
                    # MATLAB loads complex values as complex. SciPy 1.18.1 does so for Level 4 files only, and
                    # drops the imaginary parts here (scipy#17641).
                    dtype = "complex64" if cls == 7 else "complex128"
                else:
                    dtype = bool if flags & 0x200 else _TYPES[cls][0]
                a = a.astype(dtype)
            return finish(_reshape(a, dims))
        if cls == 4:
            tag, data = r.element()
            if not data:
                text = " " * math.prod(dims)  # (no text at all: blanks, whatever type it is said to have, as SciPy's)
            elif tag == miUTF8:
                text = data.decode("utf-8", "replace")
            elif tag in (miUTF16, miUTF32):
                encoding = "utf-16" if tag == miUTF16 else "utf-32"
                text = data.decode(encoding + ("-le" if r.e == "<" else "-be"), "replace")
            elif tag == 4 and self.codec and len("A".encode(self.codec)) - len("".encode(self.codec)) == 2:
                # A two-byte codec needs the original uint16 payload, including both bytes of each unit.
                text = data.decode(self.codec, "replace")
            elif tag in (1, 2):
                text = data.decode("ascii", "replace")
            elif tag == 4:
                units = _numbers(tag, data[:len(data) & -2], r.e).tolist()
                text = bytes(c & 255 for c in units).decode(self.codec, "replace") if self.codec else "".join(map(chr, units))
            else:
                raise ValueError("Type %d does not appear to be char type" % tag)
            return finish(self.chars(text, dims, process))
        if cls == 5:
            raise NotImplementedError(_SPARSE)
        if cls not in (1, 2):
            raise NotImplementedError("MATLAB array class %d" % cls)
        fields = None
        if cls == 2:
            width = int(r.numbers()[0])
            tag, data = r.element()
            fields = [data[i:i + width].split(b"\0")[0].decode("latin1") for i in range(0, len(data), width)]
        # Each cell, and each field of each struct element, is an element of
        # at least 8 bytes: refuse dimensions the remaining data cannot hold
        # before allocating for them. (A fieldless struct reads nothing per
        # element; its allocation goes through the array size limits.)
        per = 8 * (1 if fields is None else len(fields))
        if per and math.prod(dims) * per > len(r.data) - r.p:
            raise MatReadError(_TRUNCATED)
        # A fieldless struct array reads nothing per element, so its size
        # comes from the header alone: refuse one with more elements than the
        # file has bits rather than building an object for each.
        if not per and math.prod(dims) > self.fieldless_limit:
            raise MatReadError("struct array with no fields: %d elements is more than this file can describe"
                               % math.prod(dims))
        if cls == 2:
            if self.record:
                # A fieldless struct loads as an object array of None.
                if not fields:
                    return finish(np.empty(dims, dtype=object))
                # The scalar dictionary representation cannot retain an
                # array's dimensions, field order across records, or an
                # empty array's schema. Never resave those as cells/doubles.
                if dims != (1, 1) or len(set(fields)) != len(fields) or any(
                        not k or k[0] == "_" or k[0].isdigit() for k in fields):
                    raise NotImplementedError(_RECORD)
                return {key: self.nested(r) for key in fields}
        # Assign separately so equal-shaped arrays remain individual objects.
        values = np.empty(math.prod(dims), dtype=object)
        for i in range(values.size):
            if fields is None:
                values[i] = self.nested(r)
            else:
                obj = mat_struct()
                obj._fieldnames = fields
                for key in fields:
                    setattr(obj, key, self.nested(r))
                values[i] = obj
        return finish(_reshape(values, dims))

    def read5(self, r, names, listing, loaded):
        # Nested and compressed matrices share the original file's bound.
        self.fieldless_limit = max(1024, 8 * len(r.data))
        while r.p < len(r.data):
            tag, data = r.element()
            if tag == miCOMPRESSED:
                inflated = _Reader(zlib.decompress(data), r.e)
                tag, data = inflated.element()
                if self.verify and inflated.p != len(inflated.data):
                    raise ValueError("Did not fully consume compressed contents of an miCOMPRESSED element.")
            if tag != miMATRIX:
                raise ValueError("Expecting miMATRIX type here, got %d" % tag)
            matrix = _Reader(data, r.e)
            name, dims, flags = _header(matrix)
            if not listing and name in loaded:
                warnings.warn('Duplicate variable name "%s" in stream - replacing previous with new\n'
                              'Considerscipy.io.matlab.varmats_from_mat to split file into single variable files' % name,
                              MatReadWarning)
            unnamed = not name
            if unnamed:
                name = "__function_workspace__"
            if names is not None and name not in names:
                continue
            if listing:
                cls = flags & 255
                kind = _TYPES[cls][2] if cls in _TYPES else _NAMES.get(cls, "object")
                value = self.info(dims, "logical" if flags & 0x200 else kind)
            else:
                value = self.matrix(matrix, dims, flags, not unnamed)
                if self.simplify:
                    value = _simplify(value)
            yield name, value, flags & 0x400

    def read4(self, r, names, listing):
        while r.p < len(r.data):
            mopt, rows, cols, imag, length = struct.unpack(r.e + "5i", r.take(20))
            name = r.take(length).rstrip(b"\0").decode("latin1")
            precision, kind = divmod(mopt % 100, 10)
            if precision >= len(_V4) or kind > 2 or min(rows, cols) < 0:
                raise MatReadError("Invalid MAT v4 header")
            tag = _V4[precision]
            size = rows * cols * int(_MI[tag][1])
            real = r.take(size)
            if imag:
                imaginary = r.take(size)
            if names is not None and name not in names:
                continue
            dims = (rows, cols)
            if kind == 2:
                raise NotImplementedError(_SPARSE)
            if listing:
                value = self.info(dims, "char" if kind else "double")
            else:
                a = _numbers(tag, real, r.e)
                if kind == 1:
                    value = self.chars("".join(chr(int(x)) for x in a.tolist()), dims)
                else:
                    if imag:
                        a = a + 1j * _numbers(tag, imaginary, r.e)
                    value = _reshape(a, dims)
                value = self.finish(value)
            yield name, value, False


def _header(r):
    flags = struct.unpack(r.e + "II", r.element()[1])[0]
    dims = tuple(int(n) for n in r.numbers().tolist())
    if any(n < 0 for n in dims):
        raise MatReadError("Invalid MATLAB array dimensions")
    name = r.element()[1].decode("latin1")
    return name, dims, flags


def _read(f, appendmat, listing, names, kw):
    if isinstance(f, (bytes, bytearray)):
        data = bytes(f)
    elif hasattr(f, "read"):
        f.seek(0)
        data = f.read()
    else:
        name = str(f)
        try:
            fh = open(name, "rb")
        except OSError:
            if not appendmat or name.endswith(".mat"):
                raise
            fh = open(name + ".mat", "rb")
        with fh:
            data = fh.read()
    if data[:8] == b"\x89HDF\r\n\x1a\n" or data[512:520] == b"\x89HDF\r\n\x1a\n":
        raise NotImplementedError(_HDF)
    if len(data) < 20:
        raise MatReadError(_TRUNCATED)
    if not any(data[:20]):
        raise MatReadError("Mat file appears to be corrupt (first 20 bytes == 0)")
    out = {}
    order = kw.pop("byte_order", None)
    if order == "native":
        order = "<" if sys.byteorder == "little" else ">"
    elif order is not None:
        raise NotImplementedError("MATLAB forced byte order")
    if 0 in data[:4]:
        endian = ">" if data[:2] == b"\0\0" and data[2:4] != b"\0\0" else "<"
        r = _Reader(data, order or endian)
        variables = _Loader(4, **kw).read4(r, names, listing)
    else:
        if len(data) < 128:
            raise MatReadError(_TRUNCATED)
        little = data[126:127] == b"I"
        major, minor = (data[125], data[124]) if little else (data[124], data[125])
        if major == 2:
            raise NotImplementedError(_HDF)
        if major != 1:
            raise ValueError("Unknown mat file type, version %d, %d" % (major, minor))
        r = _Reader(data, order or ("<" if little else ">"))
        r.p = 128
        out = {"__header__": data[:116].rstrip(b" \0"), "__version__": "1.%d" % minor, "__globals__": []}
        variables = _Loader(5, **kw).read5(r, names, listing, out)
    if listing:
        return [(name, shape, kind) for name, (shape, kind), flag in variables]
    for name, value, is_global in variables:
        out[name] = value
        if is_global:
            out["__globals__"].append(name)
        if names is not None:
            names.remove(name)
            if not names:
                break
    return out


def loadmat(file_name, mdict=None, appendmat=True, variable_names=None, squeeze_me=False, mat_dtype=False, **kwargs):
    """Load MATLAB variables into a dictionary. Use struct_as_record=False for attribute access to structs."""
    kwargs.pop("spmatrix", None)  # only affects sparse output
    kwargs.update(squeeze_me=squeeze_me, mat_dtype=mat_dtype)
    names = variable_names
    if isinstance(names, str):
        names = [names]
    elif names is not None:
        names = list(names)
    out = _read(file_name, appendmat, False, names, kwargs)
    if mdict is not None:
        mdict.update(out)
        return mdict
    return out


def whosmat(file_name, *args, **kwargs):
    """List (name, shape, MATLAB class) without decoding matrix values."""
    if len(args) > 1:
        raise TypeError("whosmat() takes from 1 to 2 positional arguments but %d were given" % (len(args) + 1))
    if args and "appendmat" in kwargs:
        raise TypeError("whosmat() got multiple values for argument 'appendmat'")
    return _read(file_name, args[0] if args else kwargs.pop("appendmat", True), True, None, kwargs)


def _elem(tag, payload):
    n = len(payload)
    if n <= 4:
        return struct.pack("<I", tag | (n << 16)) + payload.ljust(4, b"\0")
    return struct.pack("<II", tag, n) + payload + b"\0" * ((-n) % 8)


def _dimensions(a, oned_as):
    if a.ndim == 0:
        return (1, 1)
    if a.ndim > 1:
        return a.shape
    if not a.size:
        return (0, 0)
    return _vector_dimensions(a.size, oned_as)


def _vector_dimensions(size, oned_as):
    if oned_as == "row":
        return (1, size)
    if oned_as == "column":
        return (size, 1)
    raise ValueError('1-D option "%s" is strange' % oned_as)


def _characters(a, v4_order=None, raw_bytes=False):
    width = a.itemsize // 4 if a.dtype.kind == "U" else a.itemsize
    rows = a.ravel(order="F").tolist()
    if a.dtype.kind == "S":
        rows = [s.decode("ascii") for s in rows]
    if v4_order is None and not raw_bytes and not any(rows):
        # Empty character data keeps the array rank, with all extents zero.
        return (0,) * max(2, a.ndim), ""
    if v4_order is not None and width == 1:
        return _dimensions(a, v4_order), "".join(s or "\0" for s in rows)
    # MATLAB uses space padding and stores the character axis last.
    padded = [s.replace("\0", " ").ljust(width) for s in rows]
    return (a.shape or (1,)) + (width,), "".join("".join(col) for col in zip(*padded))


def _write4(name, a, oned_as):
    if isinstance(a, (dict, mat_struct)):
        raise TypeError("Cannot save object arrays in Mat4")
    a = np.asarray(a)
    if a.dtype.kind == "O":
        raise TypeError("Cannot save object arrays in Mat4")
    imag = a.dtype.kind == "c"
    if a.dtype.kind in "SU":
        dims, text = _characters(a, oned_as)
        mopt, data = 51, text.encode("latin1")
    else:
        dims = _dimensions(a, oned_as)
        if imag:
            mopt = 10 if a.dtype.name == "complex64" else 0
            data = a.real.tobytes(order="F") + a.imag.tobytes(order="F")
        else:
            if a.dtype.name not in ("float64", "float32", "int32", "int16", "uint16", "uint8"):
                a = a.astype("float64")
            mopt = 10 * _V4.index(_TYPES[_CLASS[a.dtype.name]][1])
            data = a.tobytes(order="F")
    if len(dims) != 2:
        raise ValueError("Matlab 4 files cannot save arrays with more than 2 dimensions")
    key = name.encode("latin1") + b"\0"
    return struct.pack("<5i", mopt, dims[0], dims[1], int(imag), len(key)) + key + data


class _Writer:
    def __init__(self, oned_as, long_field_names):
        self.oned_as = oned_as
        self.limit = 63 if long_field_names else 31

    def fields(self, obj):
        names = []
        for k in obj:
            if not isinstance(k, str):
                continue
            if k[0] in "_0123456789":
                warnings.warn("Starting field name with a underscore or a digit (%s) is ignored" % k, MatWriteWarning)
            else:
                names.append(k)
        if names:
            _vector_dimensions(1, self.oned_as)
        width = 1 + max((len(k) for k in names), default=0)
        if width > self.limit + 1:
            raise ValueError("Field names are restricted to %d characters" % self.limit)
        table = b"".join(k.encode("ascii").ljust(width, b"\0") for k in names)
        return (_elem(5, struct.pack("<i", width)) + _elem(1, table)
                + b"".join(self.matrix(b"", obj[k]) for k in names))

    def matrix(self, name, obj):
        if isinstance(obj, mat_struct):
            obj = {k: getattr(obj, k) for k in obj._fieldnames}
        elif (not isinstance(obj, (_Mapping, np.ndarray, np.generic))
              and hasattr(obj, "__dict__") and not hasattr(obj, "__array__")):
            obj = {k: v for k, v in vars(obj).items() if not k.startswith("_")}
        if isinstance(obj, _Mapping):
            flags, dims, data = 2, (1, 1), self.fields(obj)
        elif isinstance(obj, bytes):
            # A scalar byte string is already the byte payload of miUTF8.
            raw = obj.replace(b"\0", b" ") or b" "
            flags, dims, data = 4, (1, len(raw)), _elem(miUTF8, raw)
        else:
            if obj is None:
                raise TypeError("Could not convert None (type <class 'NoneType'>) to array")
            # Without text, NumPy promotes bytes and numbers to fixed-width
            # bytes. Use a one-to-one Latin-1 view for width and padding.
            # With text, failed ASCII conversion falls back to the original
            # objects as cells, just like other failed array conversions.
            raw_bytes = False
            try:
                values = obj
                if (isinstance(obj, (list, tuple)) and any(isinstance(x, bytes) for x in obj)
                        and all(isinstance(x, (bytes, str, int, float, complex, np.number)) for x in obj)):
                    raw_bytes = not any(isinstance(x, str) for x in obj)
                    codec = "latin1" if raw_bytes else "ascii"
                    values = [x.decode(codec) if isinstance(x, bytes) else x for x in obj]
                a = np.asarray(values)
            except ValueError:
                a = np.asarray(obj, dtype=object)
            kind = a.dtype.kind
            if kind in "SU":
                dims, text = _characters(a, raw_bytes=raw_bytes)
                flags, data = 4, _elem(miUTF8, text.encode("latin1" if raw_bytes else "utf-8"))
            else:
                dims = _dimensions(a, self.oned_as)
                if kind == "O":
                    if not isinstance(obj, np.ndarray) and a.ndim == 0:
                        raise TypeError("Could not convert %s (type %s) to array" % (obj, type(obj)))
                    flags = 1
                    data = b"".join(self.matrix(b"", x) for x in a.ravel(order="F").tolist())
                elif kind == "V":
                    raise NotImplementedError(_RECORD)
                else:
                    logical, complex_ = kind == "b", kind == "c"
                    if logical:
                        a = a.astype("uint8")
                    real = a.real if complex_ else a
                    cls = _CLASS.get(real.dtype.name)
                    if cls is None:
                        raise NotImplementedError("MATLAB array dtype %s" % a.dtype)
                    flags = cls | (0x200 if logical else 0) | (0x800 if complex_ else 0)
                    tag = _TYPES[cls][1]
                    data = _elem(tag, real.tobytes(order="F"))
                    if complex_:
                        data += _elem(tag, a.imag.tobytes(order="F"))
        body = (_elem(6, struct.pack("<II", flags, 0))
                + _elem(5, struct.pack("<%di" % len(dims), *dims))
                + _elem(1, name) + data)
        return _elem(miMATRIX, body)


def savemat(file_name, mdict, appendmat=True, format="5", do_compression=False, oned_as="row", **kwargs):
    """Write a dictionary to a Level 4 or 5 MAT-file. Dictionaries become structs and object arrays become cells."""
    # Preserve the public positional slots for do_compression and oned_as.
    long_field_names = kwargs.pop("long_field_names", False)
    if kwargs:
        raise TypeError("savemat() got an unexpected keyword argument %r" % next(iter(kwargs)))
    if format == "4":
        if long_field_names:
            raise ValueError("Long field names are not available for version 4 files")
        parts = [_write4(k, v, oned_as) for k, v in mdict.items()]
    elif format == "5":
        header = ("MATLAB 5.0 MAT-file Platform: posix, Created on: " + time.asctime()).encode("ascii")
        parts = [header.ljust(124, b"\0") + b"\0\1IM"]
        writer = _Writer(oned_as, long_field_names)
        for key, val in mdict.items():
            if key[0] == "_":
                warnings.warn("Starting field name with a underscore (%s) is ignored" % key, MatWriteWarning)
                continue
            el = writer.matrix(key.encode("latin1"), val)
            if do_compression:
                z = zlib._deflate(el)
                el = struct.pack("<II", miCOMPRESSED, len(z)) + z
            parts.append(el)
    else:
        raise ValueError("Format should be '4' or '5'")
    data = b"".join(parts)
    if hasattr(file_name, "write"):
        file_name.write(data)
        return
    # Like loadmat, append the extension only if the first open fails.
    name = str(file_name)
    try:
        fh = open(name, "wb")
    except OSError:
        if not appendmat or name.endswith(".mat"):
            raise
        fh = open(name + ".mat", "wb")
    with fh:
        fh.write(data)


__import__("_not_yet").install(__name__)
