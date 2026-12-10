# np.deg2rad (np.radians) of float32 and int16 (#4367, PR #8433): NumPy multiplies by float32(pi/180) in float32, so
# a result can differ by an ulp from the float64 product rounded once (-41.124). Each result's bits, compared with
# CPython's NumPy line by line (test/numpy-deg2rad-f32.test.ts).
import struct

import numpy as np

bits = lambda v: struct.unpack("<I", struct.pack("<f", v))[0]

x = np.concatenate([np.float32([-41.124, 13.019, 0.1, -0.0, 1e-40, 3e38, np.inf, -np.inf, np.nan]),
                    np.linspace(-720, 720, 4001, dtype=np.float32) * np.float32(1.0000001)])
for v in (np.radians(x), np.deg2rad(x), np.deg2rad(x[::-3]), np.radians(np.arange(-300, 300, 7, dtype=np.int16))):
    print(v.dtype, [bits(t) for t in v.tolist()])
for s in (np.float32(-41.124), np.float32(13.019), np.int16(-90)):
    r = np.radians(s)
    print(type(r).__name__, r.dtype, bits(float(r)))
