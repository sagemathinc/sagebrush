# arctanh and arccosh of exact reals outside the real domain, numerically (audit B1901 P1 items 1-4, 6), against Sage
# (left out by ruling requests: Sage's NaN for arccosh(+-1/2), and its 53-bit arccosh(1+2^-53) = 0, the argument rounded)
def t(label, fn):
    try:
        print(label, "|", fn())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
# (and Sage's arctanh(+-2^1024), a purely imaginary value: its real part, about 1/x = 5.6e-309, is dropped)
xs = [-oo, -3, -2, -1-2^-30, -1, 0, 1/2, -1/2, 1, 1+2^-53, 1+2^-27, 2, 3, oo]
for x in xs:
    t("arctanh(%s) n" % x, lambda: arctanh(x).n())
    t("arctanh(%s) n100" % x, lambda: arctanh(x).n(100))
    t("arctanh(%s) n200" % x, lambda: arctanh(x).n(200))
for x in [-oo, -2^1024, -3, -2, -1-2^-30, -1, 0, 1, 1+2^-27, 2, 3, 2^1024, oo]:
    t("arccosh(%s) n" % x, lambda: arccosh(x).n())
    t("arccosh(%s) n100" % x, lambda: arccosh(x).n(100))
t("arccosh(1+2^-53) n100", lambda: arccosh(1 + 2^-53).n(100))
t("arctanh(2) real part n100", lambda: arctanh(2).real_part().n(100))
t("arctanh(2) imag part n100", lambda: arctanh(2).imag_part().n(100))
t("arctanh(-3) real part n100", lambda: arctanh(-3).real_part().n(100))
t("arccosh(-2) real part n100", lambda: arccosh(-2).real_part().n(100))
t("arccosh(-2) imag part n100", lambda: arccosh(-2).imag_part().n(100))
t("arctanh(2) + 1 n100", lambda: (arctanh(2) + 1).n(100))
t("2*arccosh(-3) n", lambda: (2 * arccosh(-3)).n())
