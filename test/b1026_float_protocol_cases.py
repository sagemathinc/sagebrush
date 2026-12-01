"""Regression inputs for the float formatting and NumPy scalar audit."""
import math
import struct
import sys
import warnings

sys.tracebacklimit = 0


def show(run):
    try:
        print(repr(run()))
    except Exception as exc:
        print(type(exc).__name__ + ": " + str(exc))


class S(str):
    pass


class I(int):
    def __float__(self):
        return 2.5


def numpy():
    warnings.simplefilter("ignore", RuntimeWarning)
    import numpy as np
    return np


def round_result(x, digits):
    y = round(x, digits)
    return type(y).__name__, float(y).hex()


def case_1():
    for x, spec in [(-2e306, "z%"), (-2e306, "+z012,.0%"), (-0.0001, "z.0%"), (2e306, "+z%")]:
        show(lambda: format(x, spec))


def case_2():
    show(lambda: format(I(1), S("g")))
    show(lambda: int.__format__(I(1), S("g")))
    show(lambda: format(I(1), "d"))
    show(lambda: format(I(1), "0=8.1f"))

    class Invalid(int):
        def __float__(self):
            return 2

    show(lambda: format(Invalid(1), "g"))


def case_3():
    np = numpy()
    for x, d in [(np.float64(650000), -5), (np.float32(1500), -3),
                 (np.float32(-500), -3), (np.float64(-2500), -3)]:
        show(lambda: round_result(x, d))
    show(lambda: [float(x).hex() for x in np.round(np.array([650000.0, 750000.0]), -5)])


def case_4():
    np = numpy()
    for x, d in [(np.float64(0.1), 23), (np.float64(1.25), 309),
                 (np.float64(1.25), -309), (np.float32(1.25), 39),
                 (np.float64(1.25), 2**31 - 1), (np.float64(1.25), 2**31)]:
        show(lambda: round_result(x, d))


def case_5():
    for text in ["-nan", "+NaN", " NaN ", "-0", "inf"]:
        show(lambda: math.copysign(1.0, float.fromhex(text)))
    show(lambda: struct.pack(">d", math.copysign(math.nan, -1.0)).hex())
    # (the bits through float(), a float subclass and a __float__ hook)
    class F(float):
        pass

    n, = struct.unpack(">d", bytes.fromhex("7ff0000000000001"))
    m, = struct.unpack(">d", bytes.fromhex("fff8123456789abc"))

    class H:
        def __float__(self):
            return m

    show(lambda: struct.pack(">d", float(F(n))).hex())
    show(lambda: struct.pack(">d", F(n)).hex())
    show(lambda: struct.pack(">d", float(H())).hex())
    show(lambda: struct.pack(">d", H()).hex())
    show(lambda: (math.copysign(1.0, H()), math.copysign(1.0, F(m)), math.copysign(H(), 1.0)))


def case_6():
    for order, bits in [(">", "7ff0000000000001"), ("<", "270000000000f0ff"), (">", "fff8123456789abc")]:
        f = order + "d"
        data = bytes.fromhex(bits)
        x, = struct.unpack(f, data)
        show(lambda: (type(x).__name__, math.isnan(x), struct.pack(f, x).hex()))
        show(lambda: struct.pack(f, round(x, 2)).hex())
        show(lambda: (struct.pack(">f", x).hex(), struct.pack(">e", x).hex()))
        dest = bytearray(9)
        struct.pack_into(f, dest, 1, x)
        show(lambda: struct.pack(f, *struct.unpack_from(f, dest, 1)).hex())
    # (native '@f' is a C cast to double: a signaling NaN comes back quieted; '=f', '<f', '>f' and 'e' keep it)
    for f, bits in [("@f", "0100807f"), ("f", "0100807f"), ("=f", "0100807f"), ("<f", "0100807f"),
                    (">f", "7f800001"), ("@f", "0000a07f"), ("@e", "017c"), ("e", "017c")]:
        x, = struct.unpack(f, bytes.fromhex(bits))
        show(lambda: (struct.pack(">d", x).hex(), struct.pack(f, x).hex()))
    show(lambda: struct.pack(">d", struct.Struct("ff").unpack(bytes.fromhex("0100807f0100807f"))[1]).hex())
    # (a signaling NaN narrowed stays signaling while payload is left; f and e unpack bit for bit)
    x, = struct.unpack(">d", bytes.fromhex("7ff4000000000000"))
    show(lambda: (struct.pack(">f", x).hex(), struct.pack(">e", x).hex()))
    for f, bits in [(">f", "7f800001"), ("<f", "0100c0ff"), (">f", "7fa00000"),
                    (">e", "7c01"), ("<e", "01fe"), (">e", "7d00")]:
        x, = struct.unpack(f, bytes.fromhex(bits))
        show(lambda: (math.isnan(x), struct.pack(f, x).hex(), struct.pack(">d", x).hex()))


def case_7():
    class F(float):
        def __str__(self):
            return S("str hook")

    x = F(1)
    for run in [lambda: format(x), lambda: float.__format__(x, S("")),
                lambda: f"{x}", lambda: "x{}".format(x),
                lambda: format(x, "g")]:
        show(lambda: (type(run()).__name__, run()))

    class T(str):
        def __str__(self):
            return "str hook"

    for run in [lambda: format(T("a")), lambda: str.__format__(T("a"), ""),
                lambda: f"{T('a')}", lambda: format(T("a"), "<3")]:
        show(lambda: (type(run()).__name__, run()))


def case_8():
    class A:
        def __format__(self, spec):
            return "called"

    for x in [1.0, 1, "x", A()]:
        show(lambda: format(x, 3))
    for x in [1.0, True, "x", A()]:
        show(lambda: format(x, None))
    show(lambda: float.__format__(1.0, None))


def case_9():
    for spec in [".٠e", "１２.𝟙f", "\0", "6\0", "٠=4,g"]:
        show(lambda: format(1.0, spec))
    show(lambda: format(1j, "\0"))
    for x, spec in [(1, "\0"), ("a", "\0"), (1, ",\0"), (1, ",é"), (1.0, "é"), (1.0, " ")]:
        show(lambda: format(x, spec))

    class J(int):
        pass

    class G(float):
        pass

    class T(str):
        pass

    # (the errors name the object's own type)
    for x, spec in [(True, "é"), (True, "q"), (J(1), "é"), (G(1), "é"), (T("a"), "é"), (G(1), "<<<"), (True, "<<<")]:
        show(lambda: format(x, spec))


def case_10():
    for spec in [".9223372036854775808g", ".9223372036854775807g",
                 ".٩٢٢٣٣٧٢٠٣٦٨٥٤٧٧٥٨٠٨g", "9223372036854775808g",
                 "." + "0" * 25 + "1g"]:
        show(lambda: format(math.inf, spec))


def case_11():
    for n in range(2, 10):
        show(lambda: format(0.0, f"0{n},.0f"))
    s = format(0.0, "0250000,.0f")
    print(len(s), s.count(","), s[:15], s[-15:])
    show(lambda: format(-467, "#012_x"))


def case_12():
    result = S("ok")

    class A:
        def __format__(self, spec):
            return result if isinstance(spec, S) or spec == "g" else 42

    class B:
        def __format__(self, spec):
            return "subclass spec" if isinstance(spec, S) else "exact spec"

    x = A()
    show(lambda: (format(x, S("g")) is result, type(format(x, S("g"))).__name__))
    show(lambda: format(B(), S("g")))
    show(lambda: (type(f"{x:g}").__name__, f"x{x:g}", "{:g}".format(x)))
    # (a template of one field and nothing else gives the __format__ result itself)
    show(lambda: ("{:g}".format(x) is result, "{0:g}".format(x) is result, "{a:g}".format_map({"a": x}) is result))
    show(lambda: (type("x{:g}".format(x)).__name__, type("{:g}{:g}".format(x, x)).__name__, type("{:g}x".format(x)).__name__))

    # (the sole field's result is kept only when it is non-empty)
    class E:
        def __init__(self, r):
            self.r = r

        def __format__(self, spec):
            return self.r

        def __str__(self):
            return self.r

        def __repr__(self):
            return self.r

    for r in [S(""), "", S("ok"), "ok"]:
        e = E(r)
        show(lambda: ("{}".format(e) is r, type("{}".format(e)).__name__, "{x}".format_map({"x": e}) is r,
                      type("{x}".format_map({"x": e})).__name__, "{0}".format(e) is r))
        show(lambda: (type("{!s}".format(e)).__name__, type("{!r}".format(e)).__name__, type("{:x}".format(e)).__name__,
                      type("{:{}}".format(e, "y")).__name__, "{:{}}".format(e, "y") is r, type("{0[0]}".format([e])).__name__))
    show(lambda: format(x, "x"))


def case_13():
    show(lambda: format(1j, S("g")))
    show(lambda: complex.__format__(1j, S("")))
    show(lambda: format(complex(1234, -0.0), S("z,.0f")))


def case_14():
    show(lambda: float.fromhex("1", "2"))
    show(lambda: float.fromhex())
    show(lambda: float.fromhex(string="1"))
    show(lambda: float.fromhex(S("1")))


def case_15():
    for s in ["1p1024!", "1p1024\0", "1.fffffffffffff8p1023x", "-1p1024é",
              "1p1023!", "0p1024!", "1p+!", "  -0x1p-1075 \n",
              "1p1024p", "1p1024P1", "1p1023p", "1p", "1pp", "1p-", "0x1p1024 x"]:
        show(lambda: float.fromhex(s))


def case_16():
    for s in ["\ud800", "1p1024\ud800", "😀\ud800\ud801", "😀"]:
        show(lambda: float.fromhex(s))


def case_17():
    show(lambda: b"%g" % (2**1024))
    show(lambda: "%g" % (2**1024))
    show(lambda: b"%g" % I(1))

    class A:
        def __float__(self):
            raise ValueError("conversion failed")

    show(lambda: b"%g" % A())


def case_18():
    for x in [True, False, I(3), 2**80]:
        show(lambda: tuple((type(y).__name__, y) for y in x.as_integer_ratio()))


def case_19():
    np = numpy()

    class Digits:
        def __index__(self):
            return -3

    show(lambda: round(np.float64(1), 0.0))
    show(lambda: round(np.float32(1), "0"))
    show(lambda: round_result(np.float32(1500), Digits()))
    show(lambda: round_result(np.float64(1.25), False))
    show(lambda: round_result(np.float64(1.25), np.int32(1)))


def case_20():
    np = numpy()
    for x in [1.25, 15, np.float32(1.25)]:
        show(lambda: round(x, np.bool_(True)))
    show(lambda: round(1.25, True))
    for x in [np.float64(1), np.float32(1), np.int32(1), np.int64(1), np.bool_(True)]:
        show(lambda: format(x, "é"))


globals()["case_" + sys.argv[1]]()
