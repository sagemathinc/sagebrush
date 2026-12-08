# ast.literal_eval, queue, hashlib.blake2b/blake2s, bz2 and importlib.util/resources: what networkx imports.
# The .out is CPython 3.14.10's (python3 -I); Sagebrush prints the same lines.
import sys
print("== ast.literal_eval")
import ast
cases = ['1', '-1', '+1.5', '--1', '1+2j', '-1-2j', '1+2', '2j+1', '"a" "b"', "b'x'", 'u"s"', '(1, [2, {3: 4}], {5})',
         'set()', 'set([1])', '{}', '{**a}', 'None', 'True', '...', '  \t 7', '\n7', '1_000', '0x1F', '1e400', '-0.0',
         'x', 'f(1)', 'a.b', 'f([1,2,3,4,5])', 'f(g(h(i(j(1)))))', 'lambda x, *y, z=1, **k: x', '[x for x in y if x]',
         'f"a{b!r:>{w}}"', 'a[1:2]', 'not x', 'a < b < c', '"abc" * 3', '(yield)', 'await x', 'a and b', '(x := 1)',
         't"x{y}"', '1 +', '(', ' 1\n 2', '{[1]: 2}', '[1,\n x]', "'''a\nb''' + x", '-"a"', '1 if 2 else 3', '*a',
         '{1, 2, 1}', '((1))', '()', '[]', '-(1)', '0o17', '1.5e-3j']
for s in cases:
    try:
        r = ast.literal_eval(s)
        print(repr(s), "->", type(r).__name__, repr(r))
    except Exception as e:
        print(repr(s), "!", type(e).__name__, e)
for v in (5, None, [1]):
    try: ast.literal_eval(v)
    except Exception as e: print(type(e).__name__, e)
print(ast.Constant.__mro__[1:], ast.Load(), ast.Name._fields, ast.Name._attributes, ast.expr.__module__)
print("== queue")
import queue, threading
q = queue.PriorityQueue()
for x in (5, 1, 4, (2, 'b'), ) if False else (5, 1, 4, 2):
    q.put(x)
print([q.get() for _ in range(4)], q.empty(), q.qsize())
try: q.get_nowait()
except queue.Empty as e: print("Empty", type(e).__module__)
f = queue.Queue(maxsize=1); f.put(1)
try: f.put_nowait(2)
except queue.Full: print("Full")
l = queue.LifoQueue(); [l.put(i) for i in range(3)]; print([l.get() for _ in range(3)])
s = queue.SimpleQueue(); s.put(1); s.put(2); print(s.get(), s.qsize(), type(s).__name__)
qq = queue.Queue(); qq.put(1); qq.task_done(); qq.join(); print('joined')
qq.shutdown()
try: qq.put(1)
except queue.ShutDown: print("ShutDown")
try: queue.Queue().get(timeout=0.01)
except queue.Empty: print("timeout Empty")
print(queue.SimpleQueue[int], queue.Empty.__mro__)
s = queue.SimpleQueue()
try: s.get(timeout=0.01)
except queue.Empty: print('simple timeout')
try: s.get(timeout=-1)
except ValueError as e: print(e)
print("== blake2")
import hashlib
b = hashlib.blake2b
print(b, b.__module__, b.SALT_SIZE, b.PERSON_SIZE, b.MAX_KEY_SIZE, b.MAX_DIGEST_SIZE, hashlib.blake2s.SALT_SIZE, hashlib.blake2s.MAX_DIGEST_SIZE)
h = b(b'abc', digest_size=16); print(h.name, h.digest_size, h.block_size, repr(h)[:24], h.hexdigest())
for alg in (hashlib.blake2b, hashlib.blake2s):
    for n in (0, 1, 63, 64, 65, 127, 128, 129, 200, 256, 300):
        data = bytes(range(256)) * 2
        print(alg.__name__, n, alg(data[:n]).hexdigest()[:32], alg(data[:n], digest_size=20, key=b'k' * 7, salt=b's', person=b'p', fanout=2, depth=3, leaf_size=9, node_offset=5, node_depth=1, inner_size=11, last_node=True).hexdigest())
    x = alg(); x.update(b'a' * 100); y = x.copy(); y.update(b'b' * 100); x.update(b'c'); print(x.hexdigest()[:16], y.hexdigest()[:16])
    print(alg(key=b'z' * alg.MAX_KEY_SIZE).hexdigest()[:16], alg(b'', key=b'x').hexdigest()[:16])
for kw in [dict(digest_size=0), dict(digest_size=65), dict(key=b'x'*65), dict(salt=b'x'*17), dict(person=b'x'*17), dict(fanout=-1), dict(fanout=256), dict(depth=0), dict(depth=256), dict(leaf_size=-1), dict(leaf_size=2**32), dict(node_offset=-1), dict(node_offset=2**64), dict(node_depth=256), dict(inner_size=65), dict(inner_size=-1), dict(node_depth=-1)]:
    try: b(**kw); print('ok', kw)
    except Exception as e: print(type(e).__name__, e)
for kw in [dict(digest_size=33), dict(key=b'x'*33), dict(salt=b'x'*9), dict(node_offset=2**48), dict(node_offset=2**48 - 1)]:
    try: hashlib.blake2s(**kw); print('ok', kw)
    except Exception as e: print(type(e).__name__, e)
for f in (lambda: b('s'), lambda: b(b'', string=b''), lambda: setattr(h, 'name', 'x'), lambda: hashlib.new('BLAKE2S'), lambda: b(key='k')):
    try: f(); print('ok')
    except Exception as e: print(type(e).__name__, e)
print(hashlib.new('blake2b', b'x', digest_size=8).hexdigest(), hashlib.new('blake2s', b'x').name, b(string=b'q').hexdigest()[:8])
print('blake2b' in hashlib.algorithms_guaranteed, 'blake2s' in hashlib.algorithms_available)
# (RFC 7693 Appendix A's test vectors: BLAKE2b-512 and BLAKE2s-256 of b"abc")
print(hashlib.blake2b(b"abc").hexdigest()[:32], hashlib.blake2s(b"abc").hexdigest())
print("== bz2")
import bz2
print(bz2.BZ2File.__name__, callable(bz2.open), callable(bz2.compress), callable(bz2.decompress))
print("== importlib.util and importlib.resources")
import importlib.util, importlib.resources, json, json.decoder, pathlib
print(importlib.util.resolve_name("..b", "a.c.d"), importlib.util.resolve_name("x.y", None))
for args in ((".b", None), ("...b", "a")):
    try: importlib.util.resolve_name(*args)
    except ImportError as e: print("ImportError", e)
p = importlib.resources.files("json")
print(type(p) is type(pathlib.Path()), p.name, (p / "decoder.py").is_file(), importlib.resources.files(json.decoder) == p, importlib.resources.files(json) == p)
with importlib.resources.as_file(p / "x.py") as q:
    print(q == p / "x.py")
