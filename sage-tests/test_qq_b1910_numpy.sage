# QQ of NumPy floats (audit B1910): a float32 from its printed value, a
# float64 as a float.
import numpy as np
def show(label, f):
    try:
        r = f()
        print(label, r, parent(r))
    except Exception as e:
        print(label, type(e).__name__)

for s in ['0.1', '1e-20', '3.4028235e38', '1e-45', '0.33333334', 'inf', 'nan', '-0.0', '123456.79', '2.5']:
    show("float32 " + s, lambda: QQ(np.float32(s)))
show("float32 1/3", lambda: QQ(np.float32(1) / np.float32(3)))
show("float32 base 0", lambda: QQ(np.float32('0.1'), 0))
show("float64 0.1", lambda: QQ(np.float64('0.1')))
show("float64 1e-20", lambda: QQ(np.float64('1e-20')))
show("float64 0.1 + 0.2", lambda: QQ(np.float64(0.1) + np.float64(0.2)))
show("int64 base 3", lambda: QQ(np.int64(2), 3))
show("int64 base 0", lambda: QQ(np.int64(2), 0))
show("Integer base 2", lambda: QQ(Integer(2), 2))
show("None base 2", lambda: QQ(None, 2))
show("RDF base 0", lambda: QQ(RDF(0.1), 0))
show("float base 0", lambda: QQ(float(0.1), 0))
show("literal base 0", lambda: QQ(1e-20, 0))
show("base keyword", lambda: QQ('10', base=2))
show("base keyword int", lambda: QQ(2, base=3))
