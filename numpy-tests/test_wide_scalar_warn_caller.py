# A scalar's floating-point status warning (divide by zero, overflow) is attributed to the code that did the
# arithmetic, as NumPy's: a module-targeted filter catches it there and not in that code's caller (Codex review of
# 44d8558a: after the warnings rewrite, a stacklevel of 2 named the caller's caller)
import numpy as np, os, shutil, sys, tempfile, warnings

d = tempfile.mkdtemp(prefix="wsw-caller-")
try:
    with open(os.path.join(d, "_wsw_helper.py"), "w") as f:
        f.write("import numpy as np\n"
                "def floordiv(): return np.int64(1) // np.int64(0)\n"
                "def mul(): return np.int64(2**62) * np.int64(4)\n"
                "def add(): return np.int64(2**63 - 1) + np.int64(1)\n"
                "def div(): return np.int64(1) / np.int64(0)\n"
                "def wide_mul(): return np.int64(2**60 + 1) * np.int64(16)\n")
    sys.path.insert(0, d)
    import _wsw_helper as h
    for name in ("floordiv", "mul", "add", "div", "wide_mul"):
        f = getattr(h, name)
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = f()
        print(name, repr(r), [(m.category.__name__, str(m.message), os.path.basename(m.filename)) for m in w])
        for target in (r"^__main__$", r"^_wsw_helper$"):
            with warnings.catch_warnings():
                warnings.simplefilter("ignore")
                warnings.filterwarnings("error", category=RuntimeWarning, module=target)
                try:
                    print("  error filter on", target, "->", repr(f()))
                except RuntimeWarning as e:
                    print("  error filter on", target, "-> raises", e)
finally:
    sys.path.remove(d) if d in sys.path else None
    shutil.rmtree(d)
