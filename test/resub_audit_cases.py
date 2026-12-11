# Audit B2037 (re.sub templates) as CPython 3.14.10: a str subclass's template read by its own indexing, a bytes-like
# template through its own __buffer__. (P1 #1, lone surrogates joined inside one replacement: refused, the documented
# deviation, pinned in test/python-deviations.test.ts.) test/resub-audit.test.ts; the .out is CPython's.
import re
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
class T(str):
    def __getitem__(self, i):
        r = str.__getitem__(self, i)
        return 'Y' if r == 'x' else r
show("2 str subclass getitem", lambda: (re.sub('a', T(r'\g<0>x'), 'a'), re.sub('a', T('zx'), 'aa')))
class P(str): pass
show("2 plain subclass", lambda: re.sub('a', P(r'[\g<0>]'), 'ab'))
class B(bytearray):
    def __buffer__(self, flags): return memoryview(rb'\g<0>')
show("3 buffer export", lambda: re.sub(b'a', B(rb'\n'), b'a'))
show("3 plain bytearray", lambda: re.sub(b'a', bytearray(rb'[\g<0>]'), b'ab'))
show("ok", lambda: (re.sub('(a)(b)', r'\2\1', 'ab'), re.subn('a', r'\g<0>\g<0>', 'aa')))
