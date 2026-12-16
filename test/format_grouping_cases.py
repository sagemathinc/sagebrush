# format() as CPython 3.14's (the Codex audit X07): fractional-digit grouping after the precision (',' or '_',
# Python 3.14), the omitted float type switching to exponent notation at precision - 1 (one sooner than 'g'), and
# the grouping checked against the presentation type (',' with decimal and float types only; '_' with those and
# b, o, x, X; neither with n or c).  Values and exception types compared with CPython line for line by
# format-grouping.test.ts
def show(v, s):
    try:
        r = repr(format(v, s))
    except Exception as e:
        r = "!! " + type(e).__name__
    print(f"{v!r} {s!r} | {r}")
# F1: fractional grouping, alone and with integral grouping, zero padding, alignment, every float type
for v in (1234.56789, 1.23456789, 0.0, -0.5, 12345678.987654321, 1e-7, 1 / 3, 2.5e300, -1.5e-5, float("inf"), float("nan"), -0.0):
    for s in (".6_f", ",.6_f", "_.6,f", ".7_g", ".7_e", ".5_%", ".4_", ".10_", ".3_F", "._f", ".0_f", ".1_f", "010.7_f", ">20.7_f",
              "020.7_f", "012,.5_f", "017,.5_", "=_.3_f", "010_.3_f", "+.4_E", " .9_G", "#.0_f", "z.3_f", ".12_e", ".2_g", "^25,.8_f"):
        show(v, s)
for v in (complex(1.23456, 2.5), 1j, complex(-1234.5678, 0.000123)):
    for s in (".5_f", "._f", ",.3,g", ".4_e", ">30.6_f", "_.3_"):
        show(v, s)
for v in (12, -12345, True):
    for s in ("._d", "._x", "._", "_._", ".2_x", ".2,", "_.3_e", ".3_%", "._n"):
        show(v, s)
for v in ("ab", ""):
    for s in ("._", ".1_", ",.1", ">5._"):
        show(v, s)
for v in (12.5, 1.5):
    for s in ("._n", "_.3_n", ".", ".f", "._", ".,"):
        show(v, s)
# F2: the omitted type's exponent cutoff
for v in (0.0, 2.675, 10.0, 99.0, 100.0, 1.0, 9.5, 0.0001, 0.00001, 123456.0, 1e16, 5.0, 123.0, 99.99, 999.5, -0.0, 1234.5678, 1e-5, 0.5):
    for s in (".1", ".1g", ".2", ".2g", ".3", ".4", ".5", ".6", ".0", "", ".17", "#.3", "#.3g", "+.2", "010.2", ".2%"):
        show(v, s)
# F3: grouping against the presentation type
for v in (1, -255, 65, True, 1.0, 12345):
    for s in (",b", ",o", ",x", ",X", "_b", "_o", "_x", "_X", "_n", ",n", "_c", ",c", ",d", "_d", "#,x", "#_x", ",.2_b", ",", "_", ",e", "_%", "010_b", "_g"):
        show(v, s)
for s in (",s", "_s", ",", "_"):
    show("abc", s)
# str.format and f-strings take the same specs
print("{:,.6_f}".format(1234.56789), f"{1234.56789:_.3,f}", "{0:.4_e}".format(12.25))
