"""np.load and np.save of .npy files, imported on first use (not at `import numpy`)."""
from numpy import array, asarray, frombuffer


_NPY_TYPES = {"f8": "float64", "f4": "float32", "i8": "int64", "i4": "int32", "i2": "int16", "i1": "int8",
              "u8": "uint64", "u4": "uint32", "u2": "uint16", "u1": "uint8", "b1": "bool"}


def _read(f, n):
    # (as NumPy's _read_bytes: a stream's short reads repeated until n bytes or its end)
    data = b""
    while len(data) < n:
        r = f.read(n - len(data))
        if not r:
            break
        data += r
    return data


def load(file):
    # (a stream read only as far as its record goes, as NumPy's: the next np.load reads the next record)
    stream = None
    if isinstance(file, (bytes, bytearray)):
        data = bytes(file)
    elif hasattr(file, "read"):
        stream = file
        # (the magic string one read, as NumPy's np.load reads it: a shorter read not a .npy file)
        data = file.read(6)
        if data == b"\x93NUMPY":
            data += _read(file, 4)
        if data[6:7] not in (b"\x01", b""):
            data += _read(file, 2)
    else:
        with open(file, "rb") as f:
            data = f.read()
    if data[:6] != b"\x93NUMPY":
        if data[:2] == b"PK":
            raise ValueError("np.load: .npz archives are not supported yet")
        raise ValueError("np.load: not a .npy file (the pickle format is not supported)")
    major = data[6]
    if major == 1:
        hlen, start = data[8] | (data[9] << 8), 10
    else:
        hlen, start = int.from_bytes(data[8:12], "little"), 12
    import re as _re
    if stream is not None:
        data += _read(stream, hlen)
    header = data[start:start + hlen].decode("latin1")
    m_d = _re.search(r"'descr':\s*'([^']*)'", header)
    m_f = _re.search(r"'fortran_order':\s*(True|False)", header)
    m_s = _re.search(r"'shape':\s*\(([^)]*)\)", header)
    if not (m_d and m_f and m_s):
        raise ValueError("np.load: cannot read the header %r" % header)
    descr, fortran = m_d.group(1), m_f.group(1) == "True"
    shape = tuple(int(x) for x in m_s.group(1).replace(" ", "").split(",") if x)
    body = data[start + hlen:]
    count = 1
    for d in shape:
        count *= d
    order, kind = descr[0], descr[1:]
    # (a payload shorter than its shape: NumPy's error)
    need = count * int(kind[1:]) * (4 if kind[0] == "U" else 1) if kind[1:].isdigit() else 0
    if stream is not None:
        body = _read(stream, need)
    if len(body) < need:
        raise ValueError("EOF: reading array data, expected %d bytes got %d" % (need, len(body)))
    if kind.startswith("U"):
        n = int(kind[1:])
        bo = "big" if order == ">" else "little"
        items = ["".join(chr(int.from_bytes(body[4 * (n * i + k):4 * (n * i + k + 1)], bo)) for k in range(n))
                 for i in range(count)]
        a = array(items, dtype="%sU%d" % (">" if order == ">" else "<", max(n, 1)))
    elif kind not in _NPY_TYPES:
        raise ValueError("np.load: dtype %r is not supported" % descr)
    else:
        a = frombuffer(body, dtype=(">" if order == ">" else "<") + kind if kind != "b1" else "bool", count=count)
        # (a writeable array of its own, as NumPy's load reads into one:
        # frombuffer's of bytes is read-only)
        a = a.copy()
    # (a Fortran-order array as NumPy's load makes it: the transpose of the C-order read, F-contiguous)
    if fortran:
        return a.reshape(tuple(reversed(shape))).T if len(shape) > 1 else a.reshape(shape)
    return a.reshape(shape)


def save(file, arr):
    a = asarray(arr)
    kinds = {v: k for k, v in _NPY_TYPES.items()}
    kind = kinds.get(str(a.dtype))
    fortran = False
    if a.dtype.kind == "U":
        # (a string array: each element's code points, a lone surrogate too, UTF-32 in the dtype's byte order,
        # NUL-padded to the dtype's length, as NumPy writes '<Un' or '>Un'; one only F-contiguous in Fortran order,
        # as NumPy's)
        n = a.dtype.itemsize // 4
        bo = "big" if a.dtype.byteorder == ">" else "little"
        fortran = a.ndim > 1 and a.flags.f_contiguous and not a.flags.c_contiguous
        kind, body = "U%d" % n, b"".join(b"".join(ord(c).to_bytes(4, bo) for c in s).ljust(4 * n, b"\0")
                                         for s in (a.T if fortran else a).ravel().tolist())
    elif kind is None:
        raise ValueError("np.save: dtype %s is not supported" % a.dtype)
    else:
        body = a.tobytes()
    descr = ("|" if kind in ("u1", "i1", "b1") else ">" if a.dtype.kind == "U" and a.dtype.byteorder == ">" else "<") + kind
    shape = tuple(a.shape)
    header = "{'descr': '%s', 'fortran_order': %s, 'shape': %s, }" % (descr, fortran, "(%s,)" % shape[0] if len(shape) == 1 else str(shape))
    pad = 64 - (10 + len(header) + 1) % 64
    header = header + " " * pad + "\n"
    out = b"\x93NUMPY\x01\x00" + bytes([len(header) & 255, len(header) >> 8]) + header.encode("latin1") + body
    if hasattr(file, "write"):
        file.write(out)
        return
    if not str(file).endswith(".npy"):
        file = str(file) + ".npy"
    with open(file, "wb") as f:
        f.write(out)
