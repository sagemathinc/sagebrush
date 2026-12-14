# np.float_power computes in the loop NumPy selects, float64 or complex128: an operand of a complex dtype (or a Python
# complex) computes in complex128, so a complex input keeps its imaginary part (no ComplexWarning, no NaN), and
# float_power([2+0j], 0.5) is complex128; anything else computes in float64, a Python scalar weak (NEP 50). Operands
# that are all 0-d give a NumPy scalar. Values are shown to 12 significant digits (#14617; found by the NumPy
# differential fuzzer, #14608).
import numpy as np
import warnings


def fmt(v):
    if isinstance(v, complex):
        return "(%s, %s)" % (fmt(v.real), fmt(v.imag))
    return "%.12g" % v


def show(label, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        with np.errstate(all="ignore"):
            try:
                r = f()
                a = np.asarray(r)
                res = "%s %s %s" % (type(r).__name__, a.dtype, [fmt(v) for v in a.ravel().tolist()])
            except Exception as e:
                res = "%s: %s" % (type(e).__name__, e)
    print(label, "->", res, sorted(set(x.category.__name__ for x in w)))


print("== the fuzzer's reproductions")
show("float_power([1j], [1j])", lambda: np.float_power(np.array([1j]), np.array([1j])))
show("float_power([2+0j], 0.5)", lambda: np.float_power([2 + 0j], 0.5))

print("== complex operands compute in complex128")
c64 = np.array([1j, 2 + 0j, -1 + 1j, -8 + 0j], np.complex64)
c128 = np.array([1j, 2 + 0j, -1 + 1j, -8 + 0j])
for name, x in [("complex64", c64), ("complex128", c128)]:
    for yl, y in [("2", 2), ("0.5", 0.5), ("1/3", 1 / 3), ("1j", 1j), ("-1", -1), ("True", True),
                  ("int8 3", np.int8(3)), ("float32 0.5", np.float32(0.5)), ("complex64 1j", np.complex64(1j)),
                  ("same", x), ("float64 [0.5]", np.array([0.5])), ("int16 [2]", np.array([2], np.int16))]:
        show("float_power(%s, %s)" % (name, yl), lambda: np.float_power(x, y))
        show("float_power(%s, %s) reversed" % (yl, name), lambda: np.float_power(y, x))
print("== a Python complex with a real array")
for dt in ["bool", "int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64", "float32", "float64"]:
    a = np.array([1, 2, 0], dt) if dt != "bool" else np.array([True, False])
    show("float_power(%s, 1j)" % dt, lambda: np.float_power(a, 1j))
    show("float_power(%s, 2+0j)" % dt, lambda: np.float_power(a, 2 + 0j))
    show("float_power(0.5j, %s)" % dt, lambda: np.float_power(0.5j, a))
print("== real operands stay float64")
for dt in ["bool", "int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64", "float32", "float64"]:
    a = np.array([1, 2, 0], dt) if dt != "bool" else np.array([True, False])
    for yl, y in [("2", 2), ("0.5", 0.5), ("True", True), ("-1", -1), ("float32 [3]", np.array([3], np.float32)),
                  ("int8 [2]", np.array([2], np.int8))]:
        show("float_power(%s, %s)" % (dt, yl), lambda: np.float_power(a, y))
print("== scalars and 0-d operands")
for xl, x in [("1j", 1j), ("2", 2), ("2.5", 2.5), ("complex64 1j", np.complex64(1j)), ("float32 2", np.float32(2)),
              ("int8 2", np.int8(2)), ("0-d complex128", np.array(1j)), ("0-d int8", np.array(2, np.int8)),
              ("[1j]", [1j]), ("[2, 3]", [2, 3])]:
    for yl, y in [("1j", 1j), ("0.5", 0.5), ("3", 3), ("0-d float32", np.array(0.5, np.float32)), ("complex128 2", np.complex128(2))]:
        show("float_power(%s, %s)" % (xl, yl), lambda: np.float_power(x, y))
print("== special values")
show("float_power([0j], [0j])", lambda: np.float_power(np.array([0j]), np.array([0j])))
show("float_power([0j], -1)", lambda: np.float_power(np.array([0j]), -1))
show("float_power([-8+0j], 1/3)", lambda: np.float_power(np.array([-8 + 0j]), 1 / 3))
show("float_power([-8.0], 1/3)", lambda: np.float_power(np.array([-8.0]), 1 / 3))
show("float_power([nan+0j], 2)", lambda: np.float_power(np.array([complex(np.nan, 0)]), 2))
show("float_power([2+0j], nan)", lambda: np.float_power(np.array([2 + 0j]), np.nan))
show("float_power(2d complex64, column)", lambda: np.float_power(np.array([[1j, 2], [3, 4j]], np.complex64), np.array([[2], [0.5]])))
print("== errors")
show("float_power(complex [3], [2, 3])", lambda: np.float_power(np.array([1j, 2, 3]), np.array([2, 3])))
show("float_power(int8 [2], 10**400)", lambda: np.float_power(np.array([2], np.int8), 10 ** 400))
print("== a Python int past 2**53 goes to the float64 or complex128 loop as float() converts it, not through int64")
for xl, x, yl, y in [("2**53+1", 2 ** 53 + 1, "[1j]", np.array([1j])), ("[1.]", np.array([1.0]), "2**53+1", 2 ** 53 + 1),
                     ("[2.]", np.array([2.0]), "2**64", 2 ** 64), ("2**64", 2 ** 64, "[0.5]", np.array([0.5])),
                     ("-2**63-1", -2 ** 63 - 1, "[1j]", np.array([1j])), ("2**64", 2 ** 64, "1j", 1j),
                     ("2**53+1", 2 ** 53 + 1, "2**64", 2 ** 64), ("2**1024", 2 ** 1024, "[1j]", np.array([1j]))]:
    show("float_power(%s, %s)" % (xl, yl), lambda: np.float_power(x, y))


class Reading:
    """an array-like whose every conversion reads the next value: converted once, it is the first"""
    def __init__(self, values):
        self.values = iter(values)

    def __array__(self, dtype=None, copy=None):
        return np.array([next(self.values)], dtype=dtype)


class I(int):
    pass


class F(float):
    pass


class C(complex):
    pass


print("== an array-like is converted once; a subclass of int, float or complex is strong, as an array of it")
show("float_power(Reading, 2)", lambda: np.float_power(Reading([2.0, 3.0]), 2))
show("float_power(2, Reading)", lambda: np.float_power(2, Reading([3.0, 5.0])))
show("float_power(Reading complex, 2)", lambda: np.float_power(Reading([1j, 2j]), 2))
show("float_power(I(2), 3)", lambda: np.float_power(I(2), 3))
show("float_power(float32 [2], F(0.5))", lambda: np.float_power(np.array([2.0], np.float32), F(0.5)))
show("float_power(C(1j), 2)", lambda: np.float_power(C(1j), 2))
show("float_power(complex64 [1j], C(2))", lambda: np.float_power(np.array([1j], np.complex64), C(2)))
