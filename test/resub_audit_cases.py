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
# (round 2: the __getitem__ check by type lookup, a metaclass's attribute access unused; a callback's or a literal
# template's bytearray-subclass exports taken at the join, all held until read; super().__buffer__; a refused simple
# export never released)
class Meta(type):
    def __getattribute__(cls, name):
        if name == '__getitem__': raise AttributeError('class lookup blocked')
        return super().__getattribute__(name)
class TM(str, metaclass=Meta): pass
show("2 metaclass blocks class lookup", lambda: re.sub('a', TM(r'<\g<0>>'), 'a'))
counter = [0]
class BC(bytearray):
    def __buffer__(self, flags): return memoryview(b'%d' % counter[0])
def bump(m):
    counter[0] += 1
    return BC(b'2')
show("3 callback results exported at the join", lambda: re.sub(b'a', bump, b'aa'))
class BS(bytearray):
    def __buffer__(self, flags): return super().__buffer__(flags)
show("3 super().__buffer__", lambda: (re.sub(b'a', lambda m: BS(b'<a>'), b'a'), re.sub(b'a', BS(rb'<\g<0>>'), b'a')))
active = set()
class BA(bytearray):
    def __buffer__(self, flags):
        v = memoryview(b'%d' % (len(active) + 1))
        active.add(id(v)); self.held = getattr(self, 'held', []) + [v]
        return v
    def __release_buffer__(self, view): active.discard(id(view))
show("3 join exports held together", lambda: (re.sub(b'a', BA(b'x'), b'aa'), len(active)))
log2 = []
class BL(bytearray):
    def __buffer__(self, flags): log2.append(flags); return memoryview(b'abcdef')[::2]
    def __release_buffer__(self, v): log2.append('release')
show("3 refused simple export not released", lambda: (re.sub(b'a', BL(b'x'), b'aa'), log2[:]))
# (final check: a join reads every export after acquiring them all, so a shared memory a later export changes is read
# as it is then; bytearray.__release_buffer__ releases the view it is given)
shared = bytearray(b'0')
class BShared(bytearray):
    def __buffer__(self, flags):
        shared[0] = self[0]
        return memoryview(shared)
first_shared = BShared(b'2')
def replace_shared(m):
    if m.start() == 0:
        return first_shared
    first_shared[0] = 49
    return BShared(b'2')
show("3 shared mutable exports", lambda: re.sub(b'a', replace_shared, b'aa'))
def released():
    b = bytearray(b'x'); v = b.__buffer__(0); b.__release_buffer__(v)
    try: v[0]
    except ValueError as e: return (v == b'x', str(e))
show("3 bytearray release", released)
# (re-check: bytearray's own release ends only a view it gave out itself; an export released meanwhile is read from the
# memory acquired)
owned = memoryview(b'x')
class BOwned(bytearray):
    def __buffer__(self, flags): return owned
show("3 caller-owned view kept", lambda: (re.sub(b'a', lambda m: BOwned(b'x'), b'a'), owned == b'x'))
views_rel = []
class BRel(bytearray):
    def __buffer__(self, flags):
        if views_rel:
            try: views_rel[0].release()
            except BufferError: pass
        views_rel.append(memoryview(b'x'))
        return views_rel[-1]
show("3 export released during acquisition", lambda: re.sub(b'a', lambda m: BRel(b'x'), b'aa'))
# (re-check: bytearray's release ends any view of its own memory, a slice of its export too, as CPython checks the
# view's exporter)
class BSlice(bytearray):
    def __buffer__(self, flags): return super().__buffer__(flags)[:1]
def sliced_release():
    b = BSlice(b'xy'); v = b.__buffer__(0); b.__release_buffer__(v)
    try: v[0]
    except ValueError as e: return (v == b'x', str(e), re.sub(b'a', lambda m: BSlice(b'zq'), b'a'))
show("3 sliced own export released", sliced_release)
# (re-check: a join, or a comparison, never ends a memoryview the exporter's __buffer__ handed out, one it keeps too;
# only a class's own __release_buffer__ is called, bytearray's built-in one being for a direct call)
class BKept(bytearray):
    def __buffer__(self, flags):
        if hasattr(self, 'v'):
            return self.v
        return super().__buffer__(flags)
def kept_view():
    b = BKept(b'x')
    b.v = memoryview(b)[:1]
    r = re.sub(b'a', lambda m: b, b'a')
    return (r, b.v == b'x', b.v[0], bytearray(b'x') == b, b.v[0])
show("3 exporter's kept view not ended", kept_view)
