"""The text mat2str gives for a matrix (lib/_matlab.py calls it).

Written from public sources.

Pages (all under https://www.mathworks.com/help/matlab/):
  [mat2str]  ref/mat2str.html      brackets, blanks, semicolons, 15 digits, n, 'class'
  [format]   matlab_prog/formatting-strings.html   %g: n significant digits
  [i]        ref/i.html            the suffix i in a complex constant
  [complex]  ref/complex.html      complex(a,b) from two real parts
  [integers] matlab_prog/integers.html   exact int64 and uint64 values
  [text]     matlab_prog/represent-text-with-character-and-string-arrays.html
  [string]   ref/string.html       a character vector becomes one string; missing
  [strings]  ref/strings.html      strings(m,n), empty where a size is 0
  [char]     ref/char.html         characters from code units 0 to 65535
  [empty]    math/empty-arrays.html   [] is 0-by-0; zeros(m,n) for other sizes
  [false]    ref/false.html, [true] ref/true.html

  [run]      one run in MATLAB R2026b (26.2) Update 2 on 2026-12-27, a table of
             printed answers, made with permission for these questions only
             (test/matlab_mat2str_cases.py has the table)

"Own rule" marks what no page and no row of the run settles.
"""

import itertools
import math
import struct

_INT_BITS = {f"{u}int{b}": (u, b) for u in ("", "u") for b in (8, 16, 32, 64)}
_CLASSES = {"double", "single", "logical", "char", "string", *_INT_BITS}

# Every finite double has fewer than 800 significant decimal digits, and its
# exponent is below 800, so a larger n writes the same text.
_MOST_DIGITS = 800


def mat2str_text(rows, cls, n=None, with_class=False, shape=None):
    """Text that evaluates to the matrix `rows` of class `cls`.

    n is the number of significant digits, 15 by default ([mat2str]); integer
    classes are written exactly when n is left out (own reading: the page
    speaks of 15 digits, but rounding nobody asked for gives another integer);
    with_class adds the class name around the text ([mat2str]);
    shape is (m, n), needed for empty arrays with no rows; the width of a char
    array may count characters or 16-bit code units.
    Raises ValueError for arguments that are not valid.
    """
    if cls not in _CLASSES:
        raise ValueError(f"mat2str: input of class {cls} is not supported.")
    digits = _precision(n)
    height, width = _check_shape(rows, cls, shape)

    if cls == "char":
        # [run]: 'class' adds nothing to 'ab'.
        return _char_text(rows, height, width)
    if cls == "string":
        # Own rule: double quotes already make the class string.
        if height * width == 0:
            return f"strings({height},{width})"
        return _matrix([[_string(v) for v in r] for r in rows])
    if height * width == 0:
        text = _empty_text(cls, height, width)
        return f"{cls}({text})" if with_class else text

    if cls == "logical":
        cells = [["true" if _boolean(v) else "false" for v in r] for r in rows]
    elif cls in _INT_BITS:
        if n is None:
            digits = _MOST_DIGITS  # own reading: no rounding that wasn't asked for
        cells = [[_integer(v, cls, digits) for v in r] for r in rows]
        if with_class and any(
            _size(v) <= digits and int(float(v)) != v for r in rows for v in r
        ):
            # [integers]: a matrix literal passes through double; where n allows
            # every digit, the class is applied to each scalar element to keep them.
            return _matrix([[f"{cls}({c})" for c in r] for r in cells])
    else:
        cells = _float_cells(rows, digits)
    text = _matrix(cells)
    return f"{cls}({text})" if with_class else text


def _precision(n):
    """[mat2str]: a positive integer; 15 when it is left out."""
    if n is None:
        return 15
    if isinstance(n, (int, float)) and not isinstance(n, bool):
        if math.isfinite(n) and n == int(n) and n > 0:
            return min(int(n), _MOST_DIGITS)
    raise ValueError("mat2str: the precision must be a positive integer.")


def _units(row):
    """Number of 16-bit code units, which is how [char] counts characters."""
    return sum(2 if ord(c) > 0xFFFF else 1 for c in row)


def _check_shape(rows, cls, shape):
    if cls == "char":
        if not all(isinstance(r, str) for r in rows):
            raise ValueError("mat2str: each row of a char array must be one string.")
        # Own rule: a caller may count U+1F600 as two code units or one character.
        counts = [[_units(r) for r in rows], [len(r) for r in rows]]
    else:
        if cls == "string" and any(isinstance(r, str) for r in rows):
            raise ValueError("mat2str: each row of a string array must be a list.")
        counts = [[len(r) for r in rows]]
    if shape is None:
        even = [c for c in counts if len(set(c)) == 1]
        shape = (len(rows), (even or counts)[0][0] if rows else 0)
    if len(shape) != 2:
        raise ValueError("mat2str: the input must be a matrix (two dimensions).")
    height, width = shape
    if height * width == 0:
        fits = not any(counts[0])
    else:
        fits = len(rows) == height and any(set(c) == {width} for c in counts)
    if not fits:
        raise ValueError(f"mat2str: the rows do not form a {height}-by-{width} matrix.")
    return height, width


def _matrix(cells):
    """[mat2str]: blanks between elements, semicolons between rows.

    [run]: one element is written without brackets.
    """
    if len(cells) == 1 and len(cells[0]) == 1:
        return cells[0][0]
    return "[" + ";".join(" ".join(r) for r in cells) + "]"


def _empty_text(cls, height, width):
    """Own rule, from the calls that [empty] and [false] document."""
    if cls == "logical":
        return f"false({height},{width})"
    if height == width == 0:
        return "[]"
    return f"zeros({height},{width})"


def _boolean(v):
    if v not in (0, 1):
        raise ValueError("mat2str: a logical element must be true or false.")
    return bool(v)


def _integer(v, cls, digits):
    unsigned, bits = _INT_BITS[cls]
    low, high = (0, 2**bits - 1) if unsigned else (-2 ** (bits - 1), 2 ** (bits - 1) - 1)
    if int(v) != v or not low <= v <= high:
        raise ValueError(f"mat2str: {v} is not a value of class {cls}.")
    v = int(v)
    size = _size(v)
    if size <= digits:
        return str(v)
    # Our reading of [mat2str]: a given n holds for integers too, in the %g form
    # of [format]. Done on the integer itself, as a double may not hold it; a tie
    # goes to the even digit, as in _real.
    unit = 10 ** (size - digits)
    kept, rest = divmod(abs(v), unit)
    if 2 * rest > unit or (2 * rest == unit and kept % 2):
        kept += 1
    exponent = len(str(kept)) - 1 + size - digits
    lead = str(kept).rstrip("0")
    mantissa = lead[0] + ("." + lead[1:] if len(lead) > 1 else "")
    return f"{'-' if v < 0 else ''}{mantissa}e+{exponent:02d}"


def _size(v):
    """Number of decimal digits of an integer."""
    return len(str(abs(int(v))))


def _real(x, digits):
    """[format]: %g, at most `digits` significant digits, no trailing zeros."""
    if math.isnan(x):
        return "NaN"
    if math.isinf(x):
        return "Inf" if x > 0 else "-Inf"
    # Near the largest finite number the rounded text can read back as Inf; that
    # follows from the precision asked for.
    return f"{x:.{digits}g}"


def _float_cells(rows, digits):
    is_complex = any(isinstance(v, complex) for r in rows for v in r)
    if not is_complex:
        return [[_real(float(v), digits) for v in r] for r in rows]
    return [[_complex(complex(v), digits) for v in r] for r in rows]


def _complex(z, digits):
    """One element of a complex matrix.

    [run]: a+bi; the real part alone where the imaginary part is 0 (3 in
    [1+2i 3]); a+1i*Inf, a-1i*Inf, a+1i*NaN where it isn't finite.
    Own rule: complex(a,b) ([complex]) where a+bi or a alone would lose the
    sign of a negative zero.
    """
    a = _real(z.real, digits)
    b = _real(z.imag, digits)
    sign, size = ("-", b[1:]) if b.startswith("-") else ("+", b)
    if not math.isfinite(z.imag):
        return f"{a}{sign}1i*{size}"
    if b == "0":
        return a
    if "-0" in (a, b):
        return f"complex({a},{b})"
    return f"{a}{sign}{size}i"


def _literal(row):
    """[text]: a quote inside a character vector is written twice."""
    return "'" + row.replace("'", "''") + "'"


def _needs_codes(c):
    """Control characters, line separators and lone surrogates."""
    o = ord(c)
    return o < 32 or 127 <= o < 160 or o in (0x2028, 0x2029) or 0xD800 <= o < 0xE000


def _char_text(rows, height, width):
    if height == width == 0:
        return "''"
    if height * width == 0:
        return f"char(zeros({height},{width}))"
    return _quoted_or_codes(rows)


def _quoted_or_codes(rows):
    """Rows of characters as quoted text, or by codes where quotes can't hold them.

    Own rule: a line break can't stand inside quotes, so an array with one is
    given by its codes ([char]). A character above 65535 has no single code
    there; it stays in quotes, and only the characters that need it get codes.
    """
    if not any(_needs_codes(c) for r in rows for c in r):
        return _matrix([[_literal(r)] for r in rows])
    if any(ord(c) > 0xFFFF for r in rows for c in r):
        return _matrix([_pieces(r) for r in rows])
    return f"char({_matrix([_codes(r) for r in rows])})"


def _pieces(row):
    """A row as quoted runs and char(codes) runs, to be joined in brackets."""
    runs = itertools.groupby(row, _needs_codes)
    return [f"char({_matrix([_codes(r)])})" if coded else _literal("".join(r)) for coded, r in runs]


def _codes(chars):
    return [str(ord(c)) for c in chars]


def _string(v):
    """[text]: double quotes around the text, a double quote inside written twice."""
    if v is None:
        # [string]: string converts a missing value to a missing string.
        return "string(missing)"
    if not isinstance(v, str):
        raise ValueError("mat2str: a string element must be text or missing.")
    if any(_needs_codes(c) for c in v):
        # Own rule, as for char: [string] makes one string of a character vector.
        return f"string({_quoted_or_codes([v])})"
    return '"' + v.replace('"', '""') + '"'
