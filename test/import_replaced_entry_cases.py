# A module that replaces its own sys.modules entry while it runs (the lazy-module idiom) is imported as the
# replacement, as CPython's _load_unlocked returns sys.modules[name] after exec: through a Python file and through
# a sys.meta_path loader; plain import, importlib.import_module, and from-import, and the parent's attribute. Its
# output is CPython 3.14.10's, written into test/import-replaced-entry.test.ts.
import importlib
import os
import sys
import tempfile
import types

sys.dont_write_bytecode = True
d = tempfile.mkdtemp()
sys.path.insert(0, d)
os.makedirs(os.path.join(d, "rp"))
with open(os.path.join(d, "rp", "__init__.py"), "w") as f:
    f.write("")
src = "import sys, types\nm = types.ModuleType(__name__)\nm.value = 42\nsys.modules[__name__] = m\n"
for leaf in ("a", "b", "c"):
    with open(os.path.join(d, "rp", leaf + ".py"), "w") as f:
        f.write(src)
with open(os.path.join(d, "top_replaced.py"), "w") as f:
    f.write(src)

import top_replaced
print("file import:", top_replaced is sys.modules["top_replaced"], getattr(top_replaced, "value", None))
r = importlib.import_module("rp.a")
import rp
print("file import_module:", r is sys.modules["rp.a"], r is rp.a, getattr(r, "value", None))
import rp.b
print("file dotted import:", rp.b is sys.modules["rp.b"], getattr(rp.b, "value", None))
from rp import c
print("file from-import:", c is sys.modules["rp.c"], getattr(c, "value", None))


class Loader:
    def create_module(self, spec):
        return None

    def exec_module(self, module):
        m = types.ModuleType(module.__name__)
        m.value = 7
        sys.modules[module.__name__] = m


class Finder:
    def find_spec(self, name, path=None, target=None):
        if name not in ("meta_replaced", getattr(Finder, "child", None)):
            return None
        try:
            from importlib.machinery import ModuleSpec
        except ImportError:  # (Sagebrush's import reads only the spec's loader)
            return types.SimpleNamespace(name=name, loader=Loader())
        return ModuleSpec(name, Loader())


sys.meta_path.insert(0, Finder())
meta_replaced = importlib.import_module("meta_replaced")
print("meta_path import_module:", meta_replaced is sys.modules["meta_replaced"], getattr(meta_replaced, "value", None))
os.makedirs(os.path.join(d, "mp"))
with open(os.path.join(d, "mp", "__init__.py"), "w") as f:
    f.write("")
Finder.child = "mp.meta"
r = importlib.import_module("mp.meta")
import mp
print("meta_path dotted:", r is sys.modules["mp.meta"], r is mp.meta, getattr(r, "value", None))

# (a package that replaced itself with an object that has __path__: from-import still loads its submodule)
os.makedirs(os.path.join(d, "rq"))
with open(os.path.join(d, "rq", "__init__.py"), "w") as f:
    f.write("import sys, types\nsys.modules[__name__] = types.SimpleNamespace(__name__=__name__, __path__=__path__, __spec__=None)\n")
with open(os.path.join(d, "rq", "c.py"), "w") as f:
    f.write("value = 42\n")
from rq import c as rqc
print("replaced package from-import:", rqc.value)
