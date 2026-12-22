"""Matrix Market exchange format. Dense values are stored one per line,
by column, in the lower triangle only for non-general symmetries.
"""

import io
import numpy as np

_DTYPES = {"real": "float64", "integer": "int64", "unsigned-integer": "uint64", "complex": "complex128"}
_SYMMETRIES = ("general", "symmetric", "skew-symmetric", "hermitian")
_SPARSE = "Matrix Market coordinate matrices require scipy.sparse"


def _header(source):
    if hasattr(source, "read"):
        data = source.read()
    else:
        try:
            with open(str(source), "rb") as f:
                data = f.read()
        except FileNotFoundError:
            raise FileNotFoundError("The source file does not exist: %s" % source)
    lines = (data if isinstance(data, str) else data.decode("latin1")).splitlines()
    words = lines[0].lower().split() if lines else []
    if not words or words[0] != "%%matrixmarket":
        raise ValueError("Line 1: Not a Matrix Market file. Missing banner.")
    words.extend([""] * 4)
    obj, storage, field, symmetry = words[1:5]
    for word, valid in ((obj, ("matrix",)), (storage, ("array", "coordinate")),
                        (field, tuple(_DTYPES) + ("pattern",)), (symmetry, _SYMMETRIES)):
        if word not in valid:
            raise ValueError("Line 1: Invalid MatrixMarket header element: %s" % word)
    for i in range(1, len(lines)):
        line = lines[i].strip()
        if not line or line.startswith("%"):
            continue
        try:
            dims = [int(x) for x in line.split()]
        except ValueError:
            raise ValueError("Invalid integer value.")
        count = 2 if storage == "array" else 3
        if len(dims) < count:
            raise ValueError("Invalid integer value.")
        if len(dims) != count:
            raise ValueError("Header dimension line not of length %d" % count)
        if min(dims) < 0:
            raise ValueError("Line %d: Matrix dimensions can't be negative." % (i + 1))
        m, n = dims[:2]
        entries = m * n if storage == "array" else dims[2]
        return (m, n, entries, storage, field, symmetry), lines, i + 1
    raise ValueError("Line %d: Invalid MatrixMarket header: Premature EOF" % (len(lines) + 1))


def mminfo(source):
    """Return rows, columns, entries, storage format, field and symmetry from a Matrix Market header."""
    return _header(source)[0]


def _positions(m, n, symmetry):
    for j in range(n):
        first = 0 if symmetry == "general" else j + int(symmetry == "skew-symmetric")
        for i in range(first, m):
            yield i, j


def mmread(source, *, spmatrix=None):
    """Read a Matrix Market array, expanding the omitted triangle of a symmetric matrix."""
    info, lines, start = _header(source)
    m, n, count, storage, field, symmetry = info
    if storage == "coordinate":
        raise NotImplementedError(_SPARSE)
    if field == "pattern":
        raise ValueError("Array matrices may not be pattern.")
    if symmetry != "general":
        if m != n:
            raise ValueError("Symmetric matrices must be square")
        count = m * (m - 1 if symmetry == "skew-symmetric" else m + 1) // 2
    rows = [(i + 1, lines[i].split()) for i in range(start, len(lines)) if lines[i].strip()]
    if len(rows) < count:
        raise ValueError("Truncated file. Expected another %d lines." % (count - len(rows)))
    if len(rows) > count:
        raise ValueError("Line %d: Too many values in array (file too long)" % rows[count][0])
    a = np.zeros((m, n), dtype=_DTYPES[field])
    for (i, j), (line, tokens) in zip(_positions(m, n, symmetry), rows):
        try:
            if field == "complex":
                value = complex(float(tokens[0]), float(tokens[1]))
            elif field == "real":
                value = float(tokens[0])
            else:
                value = int(tokens[0].split(".")[0])
        except (ValueError, IndexError):
            kind = "integer" if "integer" in field else "floating-point"
            raise ValueError("Line %d: Invalid %s value." % (line, kind))
        a[i, j] += value
        if i != j and symmetry != "general":
            if symmetry == "hermitian":
                value = value.conjugate()
            elif symmetry == "skew-symmetric":
                value = -value
            a[j, i] += value
    return a


def _symmetry(a, symmetry):
    # SciPy's AUTO selects general at 100 rows, even for an identity
    # matrix. None always requests detection.
    if symmetry == "AUTO":
        symmetry = None if a.shape[0] < 100 else "general"
    if symmetry is not None:
        symmetry = symmetry.lower()
        if symmetry not in _SYMMETRIES:
            raise ValueError("Invalid symmetry. Must be one of: " + ", ".join(_SYMMETRIES))
        return symmetry
    if a.shape[0] == a.shape[1]:
        if np.array_equal(a, a.T):
            return "symmetric"
        # The minimum signed integer negates to itself, but skew storage
        # always discards the diagonal. No nonzero uint64 in the supported
        # range has a representable unsigned opposite.
        if (a.dtype.kind != "b" and a.dtype.name != "uint64"
                and not a.diagonal().any() and np.array_equal(a, -a.T)):
            return "skew-symmetric"
        if a.dtype.kind == "c" and np.array_equal(a, a.T.conj()):
            return "hermitian"
    return "general"


def _real(x, precision):
    if precision is not None and precision >= 0:
        return format(float(x), ".%de" % max(0, precision - 1))
    # Normalize the scalar's shortest decimal to one leading digit. The
    # default writer drops E0, positive exponent signs and leading zeros.
    s = str(x).lower()
    sign = "-" if s.startswith("-") else ""
    s = s.lstrip("-")
    if s in ("inf", "nan"):
        return sign + s
    decimal, _, exponent = s.partition("e")
    whole, _, fraction = decimal.partition(".")
    digits = (whole + fraction).lstrip("0")
    if not digits:
        return sign + "0"
    power = int(exponent or "0") + len(digits) - len(fraction) - 1
    tail = digits[1:].rstrip("0")
    return sign + digits[0] + ("." + tail if tail else "") + ("E%d" % power if power else "")


def mmwrite(target, a, comment=None, field=None, precision=None, symmetry="AUTO"):
    """Write a dense Matrix Market array to a filename or a binary stream."""
    if isinstance(target, io.TextIOBase):
        raise TypeError("target stream must be open in binary mode.")
    if hasattr(a, "tocoo"):
        raise NotImplementedError(_SPARSE)
    a = np.asarray(a)
    m, n = a.shape
    symmetry = _symmetry(a, symmetry)
    if field is None or field == "pattern":  # dense arrays always have values
        field = {"b": "integer", "i": "integer", "u": "integer" if a.itemsize < 4 else "unsigned-integer",
                 "f": "real", "c": "complex"}.get(a.dtype.kind)
    elif field in _DTYPES:
        a = a.astype(_DTYPES[field])
    if field not in _DTYPES:
        raise ValueError("Invalid field.")
    lines = ["%%MatrixMarket matrix array " + field + " " + symmetry]
    lines.extend("%" + s for s in (comment or "").split("\n"))
    lines.append("%d %d" % (m, n))
    for i, j in _positions(m, n, symmetry):
        x = a[i, j]
        if field == "complex":
            real, imag = x.real, x.imag
            if a.itemsize == 8:
                real, imag = np.float32(real), np.float32(imag)
            lines.append(_real(real, precision) + " " + _real(imag, precision))
        elif field == "real":
            lines.append(_real(x, precision))
        else:
            lines.append(str(int(x)))
    data = ("\n".join(lines) + "\n").encode("utf-8")
    if hasattr(target, "write"):
        target.write(data)
    else:
        path = str(target)
        with open(path if path.endswith(".mtx") else path + ".mtx", "wb") as f:
            f.write(data)
