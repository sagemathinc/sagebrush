"""Unit conversions following SciPy 1.18.1 (BSD 3-Clause, see NOTICE.md)."""
import numpy as _np

from ._data import c, zero_Celsius


def _operand(x, op, other):
    # NumPy arithmetic on 0-D arrays returns scalars. Keep the original
    # array when no arithmetic is needed (Kelvin to Kelvin).
    # Object-dtype and big-int input give Python scalars here, which have no dtype.
    if getattr(x, "dtype", None) is not None and x.dtype.kind in "US":
        if op == "divide":
            raise TypeError("ufunc 'divide' not supported for the input types, and the inputs could not be "
                            "safely coerced to any supported types according to the casting rule ''safe''")
        if op == "multiply":
            raise TypeError("The 'out' kwarg is necessary when using the string multiply ufunc directly. "
                            "Use numpy.strings.multiply to multiply strings without specifying 'out'.")
        raise _np._UFuncTypeError("ufunc '%s' did not contain a loop with signature matching types "
                                  "(%r, %r) -> None" % (op, x.dtype, _np.dtype(type(other))))
    return x[()] if isinstance(x, _np.ndarray) and x.ndim == 0 else x


def convert_temperature(val, old_scale, new_scale):
    """Convert temperatures between Celsius, Kelvin, Fahrenheit and Rankine."""
    x = _np.asanyarray(val)
    if x.ndim and x.dtype.kind == "O":
        if old_scale.lower() in ("k", "kelvin") and new_scale.lower() in ("k", "kelvin"):
            return x
        # NumPy's object arithmetic operates on the Python values individually.
        out = _np.empty(x.shape, dtype=object)
        for i, value in enumerate(x.flat):
            out.flat[i] = _convert_temperature(value, old_scale, new_scale)
        return out
    return _convert_temperature(x, old_scale, new_scale)


def _convert_temperature(x, old_scale, new_scale):
    old = old_scale.lower()
    if old in ("c", "celsius"):
        kelvin = _operand(x, "add", zero_Celsius) + zero_Celsius
    elif old in ("k", "kelvin"):
        kelvin = x
    elif old in ("f", "fahrenheit"):
        kelvin = (_operand(x, "subtract", 32) - 32) * 5 / 9 + zero_Celsius
    elif old in ("r", "rankine"):
        kelvin = _operand(x, "multiply", 5) * 5 / 9
    else:
        raise NotImplementedError(f"old_scale={old_scale!r} is unsupported: supported scales "
                                  "are Celsius, Kelvin, Fahrenheit, and Rankine")

    new = new_scale.lower()
    if new in ("c", "celsius"):
        return _operand(kelvin, "subtract", zero_Celsius) - zero_Celsius
    if new in ("k", "kelvin"):
        return kelvin
    if new in ("f", "fahrenheit"):
        return (_operand(kelvin, "subtract", zero_Celsius) - zero_Celsius) * 9 / 5 + 32
    if new in ("r", "rankine"):
        return _operand(kelvin, "multiply", 9) * 9 / 5
    raise NotImplementedError(f"new_scale={new_scale!r} is unsupported: supported scales "
                              "are 'Celsius', 'Kelvin', 'Fahrenheit', and 'Rankine'")


def _light_conversion(val):
    x = _np.asanyarray(val)
    # (a division by zero is reported once, below, whatever the error mode)
    with _np.errstate(divide="ignore"):
        result = c / _operand(x, "divide", c)
    if _np.count_nonzero(x) != x.size:
        _np._fp_report("divide", divide=True)
    return result


def lambda2nu(lambda_):
    """Convert vacuum wavelength in metres to frequency in hertz."""
    return _light_conversion(lambda_)


def nu2lambda(nu):
    """Convert frequency in hertz to vacuum wavelength in metres."""
    return _light_conversion(nu)
