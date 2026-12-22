"""Run the tutorial cases under SciPy (--oracle) or the Sagebrush CLI."""
import sys

sys.tracebacklimit = 0

import json
import math
import struct
import warnings


def encode(value):
    if isinstance(value, np.ndarray):
        return {"array": str(value.dtype), "shape": list(value.shape),
                "values": encode(value.tolist())}
    if isinstance(value, np.generic):
        return {"scalar": str(value.dtype), "value": encode(value.item())}
    if value is None or isinstance(value, (str, bool)):
        return value
    if isinstance(value, int):
        return {"integer": str(value)}
    if isinstance(value, float):
        return {"float64": "nan" if math.isnan(value) else struct.pack(">d", value).hex()}
    if isinstance(value, complex):
        return {"complex": [encode(value.real), encode(value.imag)]}
    if isinstance(value, dict):
        return {key: encode(item) for key, item in value.items()}
    if isinstance(value, (list, tuple)):
        return {"sequence": type(value).__name__, "values": [encode(item) for item in value]}
    raise TypeError("unencodable observation: " + type(value).__name__)


def observe(case):
    row = {"id": case["id"]}
    scope = {}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter("always")
        phase = "setup"
        try:
            exec(case["setup"], scope)
            phase = "expression"
            value = eval(case["expression"], scope)
        except Exception as error:
            row["error"] = {"class": type(error).__name__, "message": str(error), "phase": phase}
        else:
            row["value"] = encode(value)
    row["warnings"] = [{"class": w.category.__name__, "message": str(w.message)} for w in caught]
    return row


def oracle_metadata(path):
    import hashlib
    import os
    import platform
    import scipy

    versions = {"system": "SciPy", "version": scipy.__version__,
                "numpy": np.__version__, "python": platform.python_version()}
    expected = {"system": "SciPy", "version": "1.18.1", "numpy": "2.5.1", "python": "3.14.10"}
    if platform.python_implementation() != "CPython" or versions != expected:
        raise SystemExit("wrong oracle: " + repr(versions))
    environment = {"OPENBLAS_CORETYPE": "Haswell", "OPENBLAS_NUM_THREADS": "1",
                   "OMP_NUM_THREADS": "1", "NPY_DISABLE_CPU_FEATURES": "X86_V4 AVX512_ICL AVX512_SPR"}
    for key, value in environment.items():
        if os.environ.get(key) != value:
            raise SystemExit("oracle requires " + key + "=" + value)

    from numpy._core._multiarray_umath import __cpu_features__, __cpu_dispatch__
    if any(__cpu_features__.get(name) for name in __cpu_dispatch__
           if name == "X86_V4" or name.startswith("AVX512")):
        raise SystemExit("oracle requires NumPy dispatch without AVX-512")

    def sha256(filename):
        with open(filename, "rb") as stream:
            return hashlib.sha256(stream.read()).hexdigest()

    return {**versions, "environment": environment, "cases_sha256": sha256(path),
            "recorder_sha256": sha256(__file__)}


if __name__ == "__main__":
    if len(sys.argv) < 2 or sys.argv[2:] not in ([], ["--oracle"]):
        raise SystemExit("usage: record.py cases.json [--oracle]")
    import numpy as np

    path = sys.argv[1]
    output = {"format": 1}
    if "--oracle" in sys.argv:
        output["oracle"] = oracle_metadata(path)
    with open(path, encoding="utf-8") as stream:
        inputs = json.load(stream)
    if inputs["format"] != 1:
        raise SystemExit("unexpected case format")
    output["cases"] = [observe(case) for case in inputs["cases"]]
    print(json.dumps(output, sort_keys=True, indent=2))
