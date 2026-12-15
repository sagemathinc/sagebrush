"""Run only in the oracle interpreter. Never import NumPy in the coordinator."""
import ast
import contextlib
import ctypes
import datetime
import hashlib
import io
import json
import math
import os
import platform
import re
import subprocess
import sys
from pathlib import Path

from compare import decode

sys.tracebacklimit = 0


def theta(mp, z, branches):
    if z.real < 0 and z.imag == 0:
        if branches.get("negative_real_axis") != "copysign(pi, imag)":
            raise ValueError("missing negative-real-axis branch")
        return math.copysign(1, z.imag) * mp.pi
    return mp.atan2(z.imag, z.real)


def power(mp, z, w, branches):
    log_z = mp.mpc(mp.log(mp.hypot(z.real, z.imag)), theta(mp, z, branches))
    return mp.exp(mp.mpc(w.real, w.imag) * log_z)


def fixtures(branches):
    try:
        import mpmath
    except ImportError:
        return "unavailable"
    if mpmath.__version__ != "1.3.0":
        raise ValueError("referee requires mpmath 1.3.0")
    mp = mpmath.mp
    with mp.workprec(256):
        for zero, expected in [(-0., complex(17.800720977640488, 14.786006499422168)),
                               (+0., complex(.03324182700885666, .027612020368333014))]:
            value = complex(power(mp, complex(-2., zero), 1j, branches))
            if not abs(value - expected) <= 3 * math.ulp(abs(expected)):
                raise ValueError(f"complex power signed-zero fixture failed for {zero}")
    return "mpmath 1.3.0, 256 bits, both signed-zero fixtures passed"


def dispatch(np):
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        runtime = np.show_runtime()
    text = buf.getvalue() + (repr(runtime) if runtime is not None else "")
    found = re.search(r"""['"]found['"]\s*:\s*(\[[^\]]*\])""", text)
    if not found:
        raise ValueError("show_runtime did not report active dispatch")
    return ast.literal_eval(found[1]), text


def blas():
    try:
        from threadpoolctl import threadpool_info
    except ImportError:
        pass
    else:
        pools = [p for p in threadpool_info() if p["internal_api"] == "openblas"]
        if pools:
            return [(p["architecture"], p["num_threads"]) for p in pools]
    files = {line.split(maxsplit=5)[-1].strip() for line in Path("/proc/self/maps").read_text().splitlines()
             if "openblas" in line.lower() and ".so" in line}
    pools = []
    for path in sorted(files):
        lib = ctypes.CDLL(path)
        for prefix in ("scipy_openblas_", "openblas_", "scipy_openblas64_", "openblas64_"):
            for suffix in ("", "64_", "_64_", "64", "_"):
                core = getattr(lib, prefix + "get_corename" + suffix, None)
                threads = getattr(lib, prefix + "get_num_threads" + suffix, None)
                if core and threads:
                    core.restype = ctypes.c_char_p
                    pools.append((core().decode(), threads()))
                    break
            else:
                continue
            break
        else:
            raise ValueError("OpenBLAS runtime symbols unavailable")
    return pools


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


def redact(text):
    text = re.sub(r"""node=['"][^'"]*['"]""", "node='<host>'", text)
    return re.sub(r"""(?<=['"])/[^'"]+""", "<absolute-path>", text)


def provenance(request):
    out = {"recorded_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(),
           "python": sys.version, "reference": "NumPy",
           "environment": {k: os.environ[k] for k in request["keys"]},
           "referee": fixtures(request["branches"])}
    if request["unchecked"]:
        return dict(out, provenance="unchecked")
    raw = subprocess.check_output(["lscpu"], text=True)
    cpu = dict(line.split(":", 1) for line in raw.splitlines() if ":" in line)
    flags = cpu["Flags"].strip()
    if platform.machine().lower() not in ("x86_64", "amd64") or "avx2" not in flags.split():
        raise ValueError("requires an x86-64 CPU with AVX2")
    import numpy as np
    if np.__version__ != "2.5.1":
        raise ValueError(f"expected NumPy 2.5.1, got {np.__version__}")
    found, runtime = dispatch(np)
    if found != request["expected"]:
        raise ValueError(f"expected dispatch {request['expected']}, got {found}")
    pools = blas()
    if not pools or any(p != ("Haswell", 1) for p in pools):
        raise ValueError(f"expected OpenBLAS Haswell with one thread, got {pools}")
    config = np.show_config(mode="dicts")
    text = json.dumps(config, indent=2) + "\n" + runtime
    from importlib import metadata
    packages = []
    for name in ("numpy", "threadpoolctl", "mpmath"):
        with contextlib.suppress(metadata.PackageNotFoundError):
            packages.append(f"{name}=={metadata.version(name)}")
    return dict(out, provenance="checked", version=np.__version__, platform=platform.platform(),
                cpu="\n".join(line for line in raw.splitlines() if not line.startswith("Flags:")),
                cpu_model=cpu["Model name"].strip(),
                cpu_metadata={"omitted": ["Flags"], "raw_sha256": digest(raw)},
                cpu_feature_metadata={"omitted": True, "sha256": digest(flags)},
                active_dispatch=found, openblas_core=pools[0][0], num_threads=pools[0][1],
                build_dependencies=json.loads(redact(json.dumps(config["Build Dependencies"]))),
                numpy_config_and_runtime=redact(text),
                runtime_redaction={"format": "absolute-path-and-host-redacted-v1",
                                   "raw_sha256": digest(text)},
                packages="\n".join(packages), recording_method="Shared C4 observer, fresh namespaces",
                comparison="Exact except for stated per-component ulp bounds",
                clean_room="Black-box execution only")


class Instrument(ast.NodeTransformer):
    """C3 nodes are opaque. Capture operands before an out= write on an oracle replay."""
    def visit_Call(self, node):
        self.generic_visit(node)
        if isinstance(node.func, ast.Attribute) and node.func.attr == "power":
            node.args.insert(0, node.func)
            node.func = ast.Name("_fz_capture", ast.Load())
        return node

    def visit_BinOp(self, node):
        self.generic_visit(node)
        if isinstance(node.op, ast.Pow):
            return ast.Call(ast.Name("_fz_capture", ast.Load()),
                            [ast.Name("_fz_pow", ast.Load()), node.left, node.right], [])
        return node


def eligible(z, w, branches):
    return (all(map(math.isfinite, (z.real, z.imag, w.real, w.imag))) and
            z.real != 0 and w.real != 0 and w.imag != 0 and
            (z.imag != 0 or (z.real < 0 and "negative_real_axis" in branches)))


def referee(request):
    import numpy as np
    from mpmath import mp
    from operator import pow as binary_power
    sys.path.insert(0, request["module_dir"])
    records = []

    def capture(fn, x, y, *args, **kwargs):
        a, b = np.array(x, copy=True), np.array(y, copy=True)
        mask = np.array(kwargs.get("where", True), copy=True)
        result = fn(x, y, *args, **kwargs)
        r = np.asarray(result)
        if r.dtype.kind == "c" and a.dtype.kind in "fciub" and b.dtype.kind in "fciub":
            records.append((r.copy(), np.broadcast_to(a, r.shape),
                            np.broadcast_to(b, r.shape), np.broadcast_to(mask, r.shape)))
        return result

    source = Instrument().visit(ast.parse(request["source"]))
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        exec(compile(ast.fix_missing_locations(source), "<power replay>", "exec"),
             {"_fz_capture": capture, "_fz_pow": binary_power, "__name__": "__main__"})
    ok = []
    branches = request["branches"]
    for case in request["cases"]:
        p, dtype, i = case["path"], case["dtype"], case["index"]
        # Require an unambiguous replay of the exact observed result, including sign bits.
        matches = [(a.flat[i], b.flat[i]) for r, a, b, mask in records
                   if str(r.dtype) == dtype and list(r.shape) == case["shape"]
                   and r.flat[i].tobytes().hex() == case["bits"] and mask.flat[i]]
        if len(matches) != 1:
            continue
        z, w = map(complex, matches[0])
        if not eligible(z, w, branches) or any(complex(v) != v.item() for v in matches[0]):
            continue
        a, b = (decode(case[k], dtype, p) for k in ("numpy", "sagebrush"))
        if not (a and b and math.isfinite(a) and math.isfinite(b)) or (a < 0) != (b < 0):
            continue
        with mp.workprec(256):
            exact = power(mp, z, w, branches)
            target = exact.imag if p.endswith("[1]") else exact.real
            # Both errors are measured in the same unit, one ulp of the exact result.
            if mp.isfinite(target) and abs(target - b) <= abs(target - a):
                ok.append(p)
    return ok


if __name__ == "__main__":
    try:
        data = json.load(sys.stdin)
        print(json.dumps(referee(data) if "cases" in data else provenance(data)))
    except Exception as exc:
        print(type(exc).__name__, str(exc), file=sys.stderr)
        sys.exit(2)
