# Audit B2037 (re.sub templates) as CPython 3.14.10: a bytearray subclass's template through its own __buffer__ (its
# exports, their releases, a failed simple export, a literal one read at each match), a bytes subclass's from its own
# storage. (P1 #1, lone surrogates joined inside one replacement, and a str subclass's template with its own
# __getitem__: refused, the documented deviations, pinned in test/python-deviations.test.ts.) test/resub-audit.test.ts;
# the .out is CPython's.
import re
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
class G(str):
    def __getitem__(self, i): return 'Y'
show("2 own getitem, no backslash: literal", lambda: re.sub('a', G('lit'), 'aa'))
class P(str): pass
show("2 plain subclass", lambda: re.sub('a', P(r'[\g<0>]'), 'ab'))
class B(bytearray):
    def __buffer__(self, flags): return memoryview(rb'\g<0>')
show("3 buffer export", lambda: re.sub(b'a', B(rb'\n'), b'a'))
class BB(bytes):
    def __buffer__(self, flags): return memoryview(rb'[\1]')
show("3 bytes subclass: its own storage", lambda: re.sub(b'(a)', BB(b'zz'), b'abc'))
show("3 bytes subclass with groups: its own storage", lambda: re.sub(b'(a)', BB(rb'<\1>'), b'abc'))
show("3 plain bytearray", lambda: re.sub(b'a', bytearray(rb'[\g<0>]'), b'ab'))
log = []
class E(bytearray):
    def __buffer__(self, flags): log.append(flags); return memoryview(rb'<\g<0>>' if flags else rb'\n')
    def __release_buffer__(self, v): log.append('release')
show("3 exports released", lambda: (re.sub(b'a', E(b'zz'), b'a'), log[:]))
log.clear()
class F(bytearray):
    def __buffer__(self, flags):
        log.append(flags)
        if flags == 0: raise BufferError('no')
        return memoryview(rb'<\g<0>>')
show("3 simple export fails: the full one", lambda: (re.sub(b'a', F(b'zz'), b'a'), log[:]))
log.clear()
class N(bytearray):
    def __buffer__(self, flags): log.append(flags); return b'x'
show("3 non-memoryview", lambda: re.sub(b'a', N(b'y'), b'a'))
show("3 non-memoryview log", lambda: log[:])
log.clear()
class L(bytearray):
    def __buffer__(self, flags): log.append(flags); return memoryview(b'L%d' % len(log))
show("3 literal read at each match", lambda: (re.sub(b'a', L(b'zz'), b'aaa'), log[:]))
log.clear()
class S(bytearray):
    def __buffer__(self, flags): log.append(flags); return memoryview(b'abcdef')[::2]
show("3 strided export", lambda: (re.sub(b'a', S(b'zz'), b'aa'), log[:]))
log.clear()
class BE(bytes):
    def __buffer__(self, flags): return memoryview(rb'\t')
show("3 escaped bytes subclass: its own storage", lambda: re.sub(b'a', BE(rb'\n'), b'a'))
show("1 empty groups", lambda: (re.subn(rb'()a', rb'\1' * 2000, b'a' * 10000), re.subn(r'()a', r'\1' * 2000, 'a' * 10000)))
show("ok", lambda: (re.sub('(a)(b)', r'\2\1', 'ab'), re.subn('a', r'\g<0>\g<0>', 'aa')))
