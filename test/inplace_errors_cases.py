# The in-place operators' errors as CPython's (#3473): a TypeError names the
# in-place symbol ("+=", "**=", not "+" or "** or pow()"), between numbers
# too, through operator.i* and on a subscript or attribute target; an
# operator a method runs meanwhile names its own; zero (int, bool or float)
# to a negative power is "zero to a negative power". Compared with CPython
# 3.14.10 by inplace-errors.test.ts (inplace_errors_cases.expected)
import operator


class S(str): pass
class I(int): pass
class F(float): pass


class N:
    def __isub__(self, o): return NotImplemented
    def __sub__(self, o): return NotImplemented


class R:
    def __rsub__(self, o):
        try:
            None - 1
        except TypeError as e:
            print("  inner:", e)
        return NotImplemented


class Q:
    def __ipow__(self, o):
        try:
            1 ** None
        except TypeError as e:
            print("  inner:", e)
        try:
            x = 1
            x -= None
        except TypeError as e:
            print("  inner:", e)
        return NotImplemented


class A: pass


ops = ["+=", "-=", "/=", "//=", "%=", "**=", "<<=", ">>=", "&=", "|=", "^=", "@="]
pairs = [(a, "None") for a in ["1", "True", "2**70", "1.5", "None", "'a'", "[1]", "{1}", "S('a')", "I(1)", "F(1.0)", "N()"]]
pairs += [(a, "1.5") for a in ["1", "True", "2**70", "1.5"]] + [("1", "R()")]
for op in ops:
    for a, b in pairs:
        src = f"x = {a}; x {op} {b}"
        try:
            exec(src)
            print(src, "-> ok")
        except Exception as e:
            print(src, "!", type(e).__name__, e)

cases = [
    "x = Q(); x **= 2", "x = 1; x **= Q()",
    "operator.iadd(1, None)", "operator.ipow(1, None)", "operator.imatmul(1, 2)", "operator.isub([1], 1)",
    "x = [1]; x[0] += None", "a = A(); a.v = 1; a.v |= 1.5", "d = {'k': 1}; d['k'] @= 2",
    "1 + None", "1 ** None", "x = 1; x = x - None",
    "0 ** -1", "0.0 ** -1", "False ** -1", "0 ** -2**70", "0 ** -1.0", "pow(0, -1)", "pow(0, -1, None)",
    "x = 0; x **= -1", "x = 0.0; x **= -1", "x = False; x **= -1", "x = 0; x **= -2**70", "x = I(0); x **= -1",
    "x = 2**70 * 0; x **= -1", "x = 0; x **= -1.0",
    "x = float('nan'); x **= None", "x = 1; x |= float('nan')", "x = float('nan'); x @= float('nan')", "x = -0.0; x <<= None",
    "x = 0; x **= -(2**1024)", "x = False; x **= -(2**1024)", "0 ** -(2**1024)", "False ** -(2**1024)", "pow(0, -(2**1024))",
    "(2**1024) ** -1", "0 ** -(2**1023)",
]
for src in cases:
    try:
        exec(src)
        print(src, "-> ok")
    except Exception as e:
        print(src, "!", type(e).__name__, e)
