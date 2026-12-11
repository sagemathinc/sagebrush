# GF(p) and Z/nZ convert a NaN float or RDF element as Sage's integer conversion does (issue #5390): int()'s
# ValueError, as ZZ(float('nan')) and ZZ(RDF('nan')) are in Sage (sage-tests/test_integer_conversion.out,
# test_ec_point_protocol.out), and as GF(7)(SR(RDF('NaN'))) is in Sage 10.10; an RR NaN stays a TypeError, as
# ZZ(RR('NaN')) is (sage-tests/test_padic_ext.out). Infinities are unchanged (TypeError).
def show(s):
    try:
        print("%s -> %r" % (s, eval(s)))
    except Exception as e:
        print("%s !! %s: %s" % (s, type(e).__name__, e))
for s in ["GF(7)(SR(RDF('NaN')))", "GF(7)(RDF('NaN'))", "GF(7)(float('nan'))", "GF(7)(-float('nan'))",
          "GF(2)(RDF('NaN'))", "Integers(8)(SR(RDF('NaN')))", "Integers(8)(float('nan'))",
          "Mod(float('nan'), 7)", "matrix(GF(7), [[float('nan')]])", "GF(7)['x']([RDF('NaN')])",
          "GF(7)(RR('NaN'))", "GF(7)(SR(RR('NaN')))", "GF(7)(RealField(100)('NaN'))",
          "GF(7)(float('inf'))", "GF(7)(SR(RDF('-inf')))", "GF(7)(RDF(3))", "GF(7)(SR(RDF(3)))", "GF(7)(float(2.5))"]:
    show(s)
# int()'s own ValueError, not a NaN's text, for a float subclass refusing int(); a user's float class named RealNumber
# is a float, not RR; a NumPy float32 (no float in Sage) stays a TypeError, a float64 is a float (Codex, #10591)
import numpy as np
class RefusingFloat(float):
    def __int__(self):
        raise ValueError("integer conversion unavailable")
class RealNumber(float):
    pass
# (a NumPy float32 subclass's NaN too stays a TypeError, by its first NumPy class)
class Float32Subclass(np.float32):
    pass
for s in ["GF(7)(RefusingFloat(3.0))", "GF(7)(RealNumber('nan'))", "GF(7)(np.float32('nan'))",
          "Integers(8)(np.float32('nan'))", "GF(7)(np.float64('nan'))", "GF(7)(np.float32(3))",
          "GF(7)(Float32Subclass('nan'))", "GF(2)(Float32Subclass('nan'))", "Integers(8)(Float32Subclass('nan'))"]:
    show(s)
