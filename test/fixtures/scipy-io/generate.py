"""Regenerate the IO tutorial and docstring fixtures with the pinned SciPy."""
import sys
sys.tracebacklimit = 0
import struct
from io import BytesIO
from pathlib import Path
import numpy as np
import scipy.io as sio
import scipy
from scipy.sparse import coo_array

root = Path(__file__).parent


def save(name, variables, stamp=None):
    f = BytesIO()
    sio.savemat(f, variables, do_compression=stamp is None)
    # Preserve the tutorial's displayed metadata without depending on the
    # generator's clock, or on an installation of Octave.
    header = ("MATLAB 5.0 MAT-file, written by Octave 3.2.3, 2010-05-30 " + stamp + " UTC"
              if stamp else "MATLAB 5.0 MAT-file")
    (root / (name + ".mat")).write_bytes(header.encode().ljust(116, b"\0") + f.getvalue()[116:])


def generate():
    assert sys.version_info[:3] == (3, 14, 10) and scipy.__version__ == "1.18.1" and np.__version__ == "2.5.1"
    cells = np.empty((1, 2), object)
    cells[0, 0] = 1.
    cells[0, 1] = np.array([[2., 3.]])
    save("octave_a", {"a": np.arange(1., 13.).reshape((1, 3, 4), order="F")}, "02:13:40")
    save("octave_struct", {"my_struct": {"field1": 1., "field2": 2.}}, "02:00:26")
    save("octave_cells", {"my_cells": cells}, "02:14:35")
    empty = np.zeros((0, 3), dtype=[("a", "i4")])
    nested = np.empty(1, object)
    nested[0] = empty
    save("records", {"empty": empty, "many": np.zeros((2, 1), empty.dtype), "nested": nested})
    save("testdouble", {"testdouble": np.arange(9.) * np.pi / 4})
    coefficients = np.array([np.sqrt(2.), np.e, np.pi])
    save("teststruct", {"teststruct": {"stringfield": "Rats live on no evil star.",
                                       "doublefield": coefficients, "complexfield": coefficients * (1 + 1j)}})
    save("sparse", {"s": coo_array([[0., 1.], [2., 0.]])})
    # The wavfile.read example uses a big-endian float WAV, 10 ms of stereo.
    samples = np.sin(np.arange(441) * (2 * np.pi * 440 / 44100))
    data = np.column_stack([samples, samples]).astype(">f4").tobytes()
    fmt = struct.pack(">IHHIIHH", 16, 3, 2, 44100, 352800, 8, 32)
    body = b"WAVEfmt " + fmt + b"data" + struct.pack(">I", len(data)) + data
    (root / "stereo.wav").write_bytes(b"RIFX" + struct.pack(">I", len(body)) + body)


if __name__ == "__main__":
    try:
        generate()
    except Exception as e:
        print(type(e).__name__, str(e))
        sys.exit(1)
