# Sage 10.10: moduli and precisions that are NumPy numbers. (A file of its own: the preparsed files of
# test_modular_arithmetic and test_integer_symbolic also run under a plain CPython, without NumPy.)
import numpy
def show(label, f):
    try:
        value = f()
        print(label, "->", value, "|", value.parent())
    except Exception as e:
        print(label, "!!", type(e).__name__, str(e))

for k in (7, -7, 5, 1, -1, 0, 7.5):
    show("a residue modulo numpy.float64(%s)" % k, lambda: inverse_mod(Mod(3, 7), numpy.float64(k)))
    show("an element of GF(9) modulo numpy.float64(%s)" % k, lambda: inverse_mod(GF(9, 'c')(2), numpy.float64(k)))
for k in (2, 0, -1):
    show("round(pi, numpy.int64(%s))" % k, lambda: round(pi, numpy.int64(k)))
