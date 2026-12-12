# Source coding declarations (PEP 263), as CPython's tokenizer reads them: an imported module, the declaration on
# the first line or on the second after a comment; compile() of bytes; a UTF-8 declaration; and the SyntaxErrors
# for an unknown codec, undecodable bytes and a non-UTF-8 declaration after a BOM. Its output is CPython 3.14.10's,
# written into test/source-coding.test.ts.
import os
import sys
import tempfile

sys.dont_write_bytecode = True
d = tempfile.mkdtemp()
sys.path.insert(0, d)
files = {
    "lat1": b"# -*- coding: latin-1 -*-\ns = '\xe9'\n",
    "lat2": b"#!/usr/bin/env python3\n# vim: set fileencoding=latin-1 :\ns = '\xa4'\n",
    "u8": "# coding: utf-8\ns = 'é'\n".encode("utf-8"),
    "cp": b"# coding: cp1252\ns = '\x80'\n",
    "third": b"#\n#\n# coding: latin-1\ns = '\xc3\xa9'\n",
    "unknown": b"# coding: no-such-codec\ns = 1\n",
    "bad": b"# coding: ascii\ns = '\xe9'\n",
    "bom": b"\xef\xbb\xbf# coding: latin-1\ns = 1\n",
}
for name, data in files.items():
    with open(os.path.join(d, name + ".py"), "wb") as f:
        f.write(data)
for name in files:
    try:
        m = __import__(name)
        print(name, [hex(ord(c)) for c in m.s])
    except SyntaxError as e:
        print(name, "SyntaxError")
ns = {}
exec(compile(b"# coding: latin-1\nt = '\xe9'\n", "<bytes>", "exec"), ns)
print("compile bytes", hex(ord(ns["t"])))
