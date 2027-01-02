# Python deviations

The places where Sagebrush's Python knowingly differs from CPython (the reference is the newest 3.14 patch release
CI pins), each by a ruling, with the reason and the test that pins Sagebrush's behaviour.  Anything else that
differs from CPython is a bug.

## Unboxed NaNs share one identity

Parsing a NaN with `float` preserves its identity, so two conversions produce distinct keys and a
repeated reference still matches itself. Arithmetic can produce unboxed JavaScript NaNs, which
share one identity. All NaNs still hash to zero.

| Input | CPython | Sagebrush |
|---|---|---|
| `x = float("inf"); (x-x) is (x-x)` | `False` | `True` |
| `hash(float("nan"))` | the object's identity hash | `0` |

The remaining deviations from the November 29, 2026 ruling are pinned by `test/python-deviations.test.ts`.

## A lone surrogate is never joined into a pair

A str is a JavaScript string, UTF-16 code units, so a high surrogate followed by a low one is the code point they
encode.  Joining two strs that would make such a pair out of lone surrogates (by `+`, `join`, a format string, an
f-string) is refused with `NotImplementedError`, rather than making a str that would read as one code point where
CPython's has two.  Lone surrogates on their own (`chr(0xd800)`, `len`, `repr`, joined with anything but the
other half) are CPython's.

| Input | CPython | Sagebrush |
|---|---|---|
| `chr(0xd800) + chr(0xdc00)` | a str of two code points | `NotImplementedError` |
| `(chr(0xd800) + chr(0xdc00)) == chr(0x10000)` | `False` | `NotImplementedError` (from the `+`) |
| `len(chr(0xd800))`, `repr(chr(0xdc00))` | `1`, `'\udc00'` | the same |
| `re.sub('.', '\\g<0>\udc00', '\ud800')` (a group and a literal in one replacement) | a str of two code points | `NotImplementedError` |

Ruling: November 29, 2026.  Pinned by `test/python-deviations.test.ts`.

## A list changed and changed back while it sorts

While `list.sort` runs, the list is empty, and a key function or comparison that adds to it gets CPython's
`ValueError("list modified during sort")` at the end, the sorted items restored.  CPython notices any change by the
list's allocation, so one that adds an item and removes it again is that ValueError too; Sagebrush notices the items
left in the list at the end, so that one sorts without the error.

| Input | CPython | Sagebrush |
|---|---|---|
| a key that does `a.append(0)` | `ValueError`, `a` the sorted items | the same |
| a key that does `a.append(0); a.pop()` | `ValueError`, `a` the sorted items | no error, `a` the sorted items |

Ruling: November 29, 2026.  Pinned by `test/python-deviations.test.ts`.

## A class lives as long as its bases

Each base holds its subclasses strongly (the list behind `type.__subclasses__()`), so a class is never collected
while its bases live, even after the last other reference goes: `weakref.ref(cls)()` stays the class after
`gc.collect()`, and the class stays in its bases' `__subclasses__()`.  CPython keeps that list weakly.  ABC
registries hold their classes weakly, as CPython's, but this list keeps the class anyway.  In practice, code that
makes many classes in a loop (`type()`, `namedtuple`, dataclass factories) keeps them all alive, so memory grows
for the session.

| Input | CPython | Sagebrush |
|---|---|---|
| `class T: pass`, then `class S(T): pass`, `del S`, `gc.collect()`, `len(T.__subclasses__())` | `0` | `1` |
| `abc` registration of a temporary class, then `del`, `gc.collect()`, `ref() is None` | `True` | `False` |

Ruling: November 29, 2026 (a weak subclass list is on the runtime backlog, to be built if a real workload or a
memory guard report shows the growth matters).  Pinned by `test/python-deviations.test.ts`.

## No default limit on int and str conversions

`sys.get_int_max_str_digits()` is 0, no limit, where CPython's default is 4300: Sagebrush has no fixed caps on a
user's computation (README.md), and converts a big int to or from decimal text in time that grows gently with its
size, Stop interrupting it.  A limit set with `sys.set_int_max_str_digits(n)` is CPython's.

| Input | CPython | Sagebrush |
|---|---|---|
| `sys.get_int_max_str_digits()`, `sys.flags.int_max_str_digits`, `sys.int_info.default_max_str_digits` | `4300` | `0` |
| `len(str(10**4300))` | `ValueError` | `4301` |
| `int('1' * 4301)` | `ValueError` | the int |

Pinned by `test/python-deviations.test.ts`.

## A dict changed in place while it is iterated

Changing a dict while iterating over it, without changing its size (one key deleted and another added), is
implementation-defined: the language reference says it "may raise RuntimeError or fail to iterate over all entries".
CPython's result follows its index table (a compaction can skip a key); Sagebrush's follows insertion order and may
raise `RuntimeError("dictionary keys changed during iteration")` instead.  Either way the iteration ends, never
yields a key twice and raises nothing but `RuntimeError`; a change of size raises CPython's `RuntimeError`.

| Input | CPython | Sagebrush |
|---|---|---|
| `d = dict.fromkeys(range(5)); it = iter(d); next(it); del d[0]; d[5] = 0; list(it)` | `[2, 3, 4, 5]` | `RuntimeError` |
| `d = {0: 0}; i = reversed(d.items()); d.popitem(); d[1] = 1; list(i)` | `[(1, 1)]` | `[]` |

Ruling: December 10, 2026 (audit B1430).  Pinned by `test/python-deviations.test.ts` and
`test/dict_audit_cases.py`.

## Attribute names that look like integers come first in an instance dict

An instance's attributes are a JavaScript object's properties, and JavaScript lists integer-like property names
(`'0'`, `'2'`) first, in ascending order, before the others in insertion order.  Such names can only be made through
`vars()`, `setattr()` or `__dict__`, and only their order differs; an order record would cost every attribute
store.

| Input | CPython | Sagebrush |
|---|---|---|
| `v = vars(c); v['2'] = 2; v['1'] = 1; v['b'] = 3; list(v)` | `['2', '1', 'b']` | `['1', '2', 'b']` |

Ruling: December 10, 2026 (audit B1430).  Pinned by `test/python-deviations.test.ts`.

## Assigning `__dict__` shares the dict or refuses

`o.__dict__ = d` makes `d` the instance's attribute dict, as CPython's: afterwards `o.__dict__ is d`, and a change on
either side shows on the other.  An instance's attributes are a JavaScript object's properties, though, which take str
keys only and belong to one object.  So a `d` that cannot be shared that way is refused with `NotImplementedError`,
saying why, and the instance is left as it was: a dict subclass, a dict with a key that is not a plain str, another object's attribute dict, or a dict that has been iterated (an iterator
over it would not follow the attributes).  A key naming the runtime's own field of the instance's layout (as `'n'`
on a `bytes` subclass) is refused with setattr's `AttributeError`.  After sharing, storing a non-str key into `d` is a `TypeError`.  A copy is
never made silently.

| Input | CPython | Sagebrush |
|---|---|---|
| `class D(dict): pass; o.__dict__ = D(x=1)` | accepted | `NotImplementedError` (a dict subclass) |
| `o.__dict__ = {1: 2}` | accepted | `NotImplementedError` (a key that is not a str) |
| `d = {}; o.__dict__ = d; d[1] = 'one'` | accepted | `TypeError` |

Ruling: December 11, 2026 (audit B1430 P1 #6: "follow CPython ... if the runtime really can't alias, refuse with a
clear error and a documented difference; a silent copy is the one thing that's not OK").  Pinned by
`test/python-deviations.test.ts` and `test/dict_audit_cases.py`.

## A variable named `__classdict__` inside an inlined comprehension

`__classdict__` is the name of a class body's implicit class-dictionary cell, and Sagebrush's compiler uses the same
spelling, so a user variable of that name read from inside an inlined (list, set or dict) comprehension in a class
body resolves to the user's binding.  Fixing it needs a compiler-level rename; user code essentially never names the
variable.

| Input | CPython | Sagebrush |
|---|---|---|
| `__classdict__ = {'x': 2}` then `class C:` with `x = 1` and `print([(lambda: __classdict__['x'])() for i in (0,)])` | `[1]` | `[2]` |
| `__classdict__ = 1`, then in `f()`: `__classdict__ = 2` and `class C:` with `print([__classdict__ for i in (0,)])` | `[1]` | `[2]` |

Ruling: December 10, 2026 (audit B1396 P1 #4 and #5; backlog issue #10760).  Pinned by `test/python-deviations.test.ts`.

## Time is POSIX time, also under a leap-second zone

`time` and `datetime` count POSIX seconds, which have no leap seconds, as the Python documentation assumes.  When a
process starts with `TZ` naming a leap-second-aware zone (a `right/` zone, such as `TZ=right/UTC`), glibc's
`gmtime` and `localtime` count the leap seconds in that zone's data, so CPython's own conversions there are shifted by
the leap seconds since 1972 (27 by 2024).  Sagebrush's stay POSIX.

| Input, with `TZ=right/UTC` | CPython | Sagebrush |
|---|---|---|
| `datetime.fromtimestamp(1730615400.25, timezone.utc)` | `2024-11-03 06:29:33.250000+00:00` | `2024-11-03 06:30:00.250000+00:00` |
| `datetime.fromtimestamp(1730613600, ZoneInfo('America/New_York'))` | `01:59:33-04:00`, fold 0 | `01:00:00-05:00`, fold 1 |

Ruling: December 10, 2026 (a property of the host's libc set-up, not of datetime's semantics).  Pinned by
`test/python-deviations.test.ts`.

## A str subclass's `re` template with its own `__getitem__` is refused

CPython's template parser reads a replacement template with a backslash by indexing it, one item at a time and lazily,
so a str subclass's own `__getitem__` decides what the template says; and it caches compiled templates by equality, so
an equal plain str compiled first decides it instead.  Sagebrush doesn't emulate either: such a template is refused
with `NotImplementedError` rather than read from its str value, which would be a silently different result; one
whose `__getitem__` merely forwards to `str.__getitem__` is refused too, as Sagebrush can't tell the two apart.  The
class's own `__getitem__` is found along its MRO, as type lookup finds it (a metaclass's attribute access and a
descriptor's `__get__` unused).  A template without a backslash is a literal, as in CPython, and `str(template)` reads
the value.  `Match.expand` reads every template that way in CPython, with a backslash or without, so there any template of
such a class is refused.

| Input, with `class T(str): def __getitem__(self, i): ...` | CPython | Sagebrush |
|---|---|---|
| `re.sub('a', T(r'\g<0>'), 'a')` | what `T.__getitem__` returns, item by item (or a cached template's result) | `NotImplementedError` |
| `re.sub('a', T('lit'), 'a')` | `'lit'` | the same |
| `re.match('a', 'a').expand(T('lit'))` | what `T.__getitem__` returns, item by item | `NotImplementedError` |

Ruling: December 11, 2026 (refuse with a clear error and a documented difference, never a silent one; audit B2037).
Pinned by `test/python-deviations.test.ts`.

## `match` finds nothing when `endpos` is before `pos`

The documentation of `Pattern.search` says of `endpos`: "If *endpos* is less than *pos*, no match will be found". CPython
3.14.10 keeps to that in `search`, `fullmatch`, `findall` and `finditer`, and in `match` for most patterns, but its
`match` of an empty pattern skips the check. Sagebrush finds nothing in any of them.

| Input | CPython 3.14.10 | Sagebrush |
|---|---|---|
| `re.compile("").match("abc", 3, 1)` | `<re.Match object; span=(3, 3), match=''>` | `None` |
| `re.compile("").search("abc", 3, 1)` | `None` | `None` |

## A memoryview never pins a bytearray's size

CPython counts each memoryview of a bytearray (or array) as an export of its buffer until the view is released or
freed, and refuses to re-size the buffer meanwhile (`BufferError`).  Sagebrush has no reference counting, so a view
that is merely dropped is never freed; counting it would lock the bytearray for good after a temporary
`bytes(memoryview(b)[...])`.  Not even a `with memoryview(b) as m:` block counts: a generator suspended inside one and
then dropped is closed by CPython's reference counting, which Sagebrush can't do deterministically, so its block would
never end.  A re-size while a view exists is accepted.  The view then reads the bytearray's current contents
while all of its items still lie in it; once the bytearray has shrunk below the view's last item, every use of the
view (its length, an item, a slice, an assignment, `tobytes()`) raises `BufferError`, so nothing past the end is read
or written.

| Input | CPython | Sagebrush |
|---|---|---|
| `b = bytearray(b'ab'); v = memoryview(b); del b[::2]` | `BufferError` | accepted (`b == b'b'`) |
| `b = bytearray(b'ab')`, then inside `with memoryview(b):`, `del b[::2]` | `BufferError` | accepted (`b == b'b'`) |
| `b = bytearray(b'abcdef'); m = memoryview(b); del b[2:]; m[5]` | `BufferError` at the `del` | `BufferError` at `m[5]` (and at `len(m)`, `m[3] = 65`) |
| `b = bytearray(b'ab'); m = memoryview(b); b[0] = 120; m[0]` | `BufferError` at a re-size only; here `120` | `120` |
| `b = bytearray(b'ab'); it = struct.iter_unpack('B', b); b.append(33); list(it)` | `BufferError` at the `append` | accepted, `[(97,), (98,)]` |
| `b = bytearray(b'abcd'); it = struct.iter_unpack('B', b); next(it); del b[1:]; next(it)` | `BufferError` at the `del` | `BufferError` at the second `next(it)` |

Ruling: December 11, 2026 (audit B1532 P1 #6).  Pinned by `test/python-deviations.test.ts`.

A method that holds a buffer only while it runs (`replace`, `join`, `translate`, `maketrans`, `find`, `re.sub`, a
memoryview's slice assignment) does count it, as CPython does: a re-size from a callback meanwhile is a `BufferError`.

## `bytes.partition` gives back the separator itself, a Python class's too

Python's documentation: "Split the sequence at the first occurrence of *sep*, and return a 3-tuple containing the part
before the separator, the separator itself or its bytearray copy, and the part after the separator."  For a separator
whose class has its own `__buffer__` in Python, CPython 3.14 gives an internal `_buffer_wrapper` object, which has no
use of its own; Sagebrush gives the separator.  `rpartition` likewise.

| Input | CPython 3.14.10 | Sagebrush |
|---|---|---|
| `b'xaby'.partition(s)[1]`, `s` an object whose `__buffer__` gives `memoryview(b'ab')` | `<_buffer_wrapper object at 0x...>` | `s` |

## A NumPy array never pins its buffer's size

NumPy's arrays over a bytearray or an `array.array` (`np.frombuffer(b)`, `np.asarray(b)`) hold a memoryview of it, so
CPython refuses to re-size the buffer until the last of them is freed.  Counting them here would lock the buffer after
`np.frombuffer(b, 'u1').sum()` until JavaScript happened to collect the temporary array, if ever, so a program that
appends to its buffer between two such calls would fail.  They follow the memoryview rule above instead: a re-size is
accepted, the array then reads and writes the buffer's current contents, and once the buffer is too short for the
array, every use of its data raises `BufferError`, so nothing past the end is read or written.  (An array NumPy makes
with `np.ndarray(shape, dtype, b)` pins nothing in NumPy either.)  The difference shows only in a program that re-sizes
a buffer while an array of it is still in use: NumPy stops it at the re-size, Sagebrush at the array's next use, or, if
the array still fits, not at all.

| Input | NumPy | Sagebrush |
|---|---|---|
| `b = bytearray(2); np.frombuffer(b, 'u1').sum(); b.append(1)` | accepted | accepted |
| `b = bytearray(2); a = np.frombuffer(b, 'u1'); b.append(1)` | `BufferError` | accepted, `a` still the first two bytes |
| `b = bytearray(2); a = np.frombuffer(b, 'u1'); del b[1:]; a.sum()` | `BufferError` at the `del` | `BufferError` at `a.sum()` |
| `c = array.array('i', [1, 2]); a = np.asarray(c); c.pop(0); a[0]` | `BufferError` at the `pop` | `BufferError` at `a[0]` |

This applies the memoryview ruling above to arrays.  Pinned by `test/python-deviations.test.ts`.

## NumPy: an assignment between overlapping arrays reads its source first

`a[...] = b` where `a` and `b` share memory gives what it would give if they did not.  NumPy 2.5.1 copies an overlapping
source too, except for two 1-D arrays whose strides have the same sign: there it assigns in place, in one direction,
which is right only for equal item sizes and strides.  For others it reads bytes it has already overwritten.

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `b = bytearray([5, 6, 7, 8] + [0] * 12); np.ndarray(4, '<i4', b)[:] = np.ndarray(4, 'u1', b); b.hex()` | `05000000000000000000000000000000` | `05000000060000000700000008000000` |
| the same with the source copied first | `05000000060000000700000008000000` | `05000000060000000700000008000000` |

Pinned by `test/python-deviations.test.ts`.

## NumPy: a sort by swapped parts, and a write outside an empty array

`np.lexsort` of byte-swapped complex keys (`>c8`, `>c16`) swaps each number's bytes as one unit in NumPy 2.5.1, which
also exchanges its real and imaginary parts, so the keys are ordered by their imaginary parts first.  NumPy's own
`argsort` of the same array, and its `lexsort` of the same numbers in native order, order them by the real parts first.
Sagebrush gives that order for both.

`a.flat[True] = x` stores at the iterator's cursor.  For an array with no elements NumPy stores anyway, outside the
array.  Sagebrush converts `x` first, with NumPy's error if it cannot be converted, then raises `IndexError`.

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `np.lexsort((np.array([0, 2j, 2, 1+1j], '>c8'),))` | `[0, 2, 3, 1]` | `[0, 1, 3, 2]` |
| `np.lexsort((np.array([0, 2j, 2, 1+1j], '<c8'),))` | `[0, 1, 3, 2]` | `[0, 1, 3, 2]` |
| `np.argsort(np.array([0, 2j, 2, 1+1j], '>c8'))` | `[0, 1, 3, 2]` | `[0, 1, 3, 2]` |
| `a = np.zeros(0); a.flat[True] = 1` | accepted | `IndexError` |

Pinned by `test/python-deviations.test.ts`.

## A file not yet closed shows what it holds before its file is opened for reading

CPython's reference counting closes a file object as soon as its last reference goes, so
`json.dump(x, open(p, "w"))` followed by `json.load(open(p))` reads back what was written. Sagebrush has no reference
counts, so it cannot tell a dropped file from one still held.

Before a file is opened to read, update or append (any mode but `"w"` and `"x"`), each unclosed writer that would write
it writes what it holds there. Only a writer of the very file being opened shows: the file it opened, by device and inode, wherever
`os.rename` has moved it, so a file removed or replaced since is not written, nor is another file now at the
writer's name. It shows only what the file's truncations since then left of it (nothing, after an open for writing by
`open()` or an `open(F, "w").write(S)` statement), which CPython's dropped writer would have been written before and
truncated by; and, for one that doesn't append, only while the file holds what that writer last left there, so a file
another writer or statement has written since keeps that newer data.

At the end of the cell or program, a writer that has shown is not written again over what was written since, nor are the
bytes a later truncation cut from a file: `json.dump(a, open(p, "w"))`, then `json.dump(b, open(p, "w"))`, leaves
`b` alone, however much longer `a` is (#14351). An unclosed appender's bytes are always written then, before a
newer writer's: `f = open(p, "a"); f.write("older")`, then `f = open(p, "w"); f.write("new")`, leaves `newer`, as in
CPython, which closes the first `f` only after the truncation. With `del f` between the two CPython leaves `new`;
Sagebrush, which cannot see the `del`, still leaves `newer`. A writer still held
writes all it holds at its own `flush()` or `close()`, as CPython's does.

For a dropped file this is CPython's result. A file still held shows too, where CPython's buffer would hold a small
write back:

| Input | CPython | Sagebrush |
|---|---|---|
| `json.dump({"a": 1}, open(p, "w")); json.load(open(p))` | `{'a': 1}` | the same |
| `f = open(p, "w"); f.write("x"); del f; open(p).read()` | `'x'` | the same |
| `h = open(p, "w"); h.write("x"); open(p).read()` (h still held) | `''` | `'x'` |
| `h = open(p, "a"); h.write("x"); open(p).read()` (h still held) | `''` | `'x'` |
| `h = open(p, "a"); h.write("A"); open(p, "a").write("B"); h.close()` (h held until then) | `'BA'` | `'AB'` |

Ruling: December 12, 2026 (#13676, accepted: CPython's result for a held writer depends on its buffer size, and
showing the written bytes cannot lose data). A writer dropped only after a later open (`f = open(p, "w")` over an
unclosed `f`) can still differ; the lifetime design is #14002, with #14006 and #13865. A differential fuzzer
(test/file-fuzz.test.ts) pins the files random programs leave against CPython's. Pinned by `test/file-dropped.test.ts` and the divergence test in `test/file-once.test.ts` (rows 8 to 10).

## Drawing an infinite hist bar adds no "invalid value encountered in dot" warning

When `plt.hist(..., density=True)` makes an infinite density (an `overflow` or `divide by zero` in NumPy's
`count / width / total`) and draws it as bars (the default `histtype='bar'`), Matplotlib 3.11.1 transforms the bar's
infinite extent with `np.dot` (its `transforms.py`, line 2496), and NumPy adds its own `RuntimeWarning: invalid value
encountered in dot` after np.histogram's warnings.  Sagebrush's drawing doesn't go through NumPy, so it gives only
np.histogram's warnings.  Drawn as steps (`histtype='step'`), Matplotlib gives no such warning, and Sagebrush's warnings
are Matplotlib's exactly.

| Input | Matplotlib 3.11.1 (NumPy 2.5.1) | Sagebrush |
|---|---|---|
| `plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True)` | `overflow encountered in divide`, then `invalid value encountered in dot` | `overflow encountered in divide` |
| `plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True, cumulative=True)` | `overflow encountered in divide`, then `invalid value encountered in dot` twice | `overflow encountered in divide` |
| `plt.hist([0., 1.], bins=[0, 4e-309, 1], density=True, histtype='step')` | `overflow encountered in divide` | `overflow encountered in divide` |

Ruling: December 14, 2026 (review of #7017, issue #4025): the bar rows stay bars and pin Sagebrush's output, with
Matplotlib's quoted beside them, rather than being redrawn as steps.  Pinned by `test/python-deviations.test.ts`, and
row by row in `test/pyplot-hist-numpy-rules.test.ts` (listed in `test/pyplot-hist-numpy-rules.deviations.md`).

## The LU factors of an integer matrix in Fortran order multiply back to it

SciPy 1.18.1's `scipy.linalg.lu` gives factors of an integer matrix in Fortran order whose product P L U is not the
matrix.  Sagebrush's are the factors of the matrix, the same as for its C-ordered copy.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `p, l, u = lu(np.asfortranarray([[20, 3], [7, 25]])); p @ l @ u` | `[[20, 3], [63, 32.95]]` | `[[20, 3], [7, 25]]`, to rounding |

Under the standing rule of December 22, 2026 (give the provably right answer where the reference is wrong), without a
ruling on this item.  The product is the check.  Pinned by `test/python-deviations.test.ts`.

## Generalized Schur forms where LAPACK over- or underflows, stalls or refuses

`scipy.linalg.qz` and `ordqz` follow SciPy 1.18.1, but for pencils where its answer is wrong or missing.
`notes/scipy-qz-design.md` has the whole list, with the reason and the check for each. The main ones:

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `ordqz([[1e-200, 2e-200], [0, -3e-200]], 1e200*np.eye(2), sort="lhp")[2].real` | `[1e-200, -3e-200]`: `alpha / beta` underflows, so nothing is selected | `[-3e-200, 1e-200]` |
| `ordqz(np.diag([1., 2.]), np.diag([1e-309, 2.]), sort="iuc", output="complex")[3].real.min()` | `0.0`: a finite eigenvalue becomes infinite | `1e-309` |
| `ordqz(np.diag([1., -1e-309]), np.diag([1e160, 1e-309]))[3]` | `[1e160, 0.0]`: scaling the matrix makes a finite eigenvalue, -1, infinite | `[1e-309, 1e160]`, the eigenvalue -1 first |
| `ordqz([[1e308, -1e308], [1e308, 1e308]], 1e308*np.eye(2))[2:4]` | `alpha` and `beta` are all 0: a sum overflows | `alpha / beta` is 1+1j and 1-1j |
| `qz([[1, 1, 0], [0, 1, 1], [1, 0, 1]], np.eye(3))` | warns that the iteration failed | converges |

Under the standing rule of December 22, 2026 (give the provably right answer where the reference is wrong), without a
ruling on this item.  The factors reproduce the pencil, and `Q` and `Z` are orthogonal, to a small
multiple of n times the unit roundoff.  Pinned by `test/python-deviations.test.ts` and `test/scipy_qz_properties.py`.

## NumPy functions that give a wrong value for a numpy.matrix

Some NumPy 2.5.1 functions flatten a matrix with `ravel`, which leaves a matrix of one row, and then compute with it as
if it had one dimension.  Sagebrush gives the value the function has for the same ndarray.  `m = np.matrix([[1, 2], [3, 4]])`:

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `np.median(m)` | `matrix([[1., 2., 3., 4.]])` | `2.5` |
| `np.nanmedian(m)`, `np.percentile(m, 50)`, `np.quantile(m, 0.5)`, `np.nanpercentile(m, 50)`, `np.nanquantile(m, 0.5)` | `matrix([[1., 2., 3., 4.]])` | `2.5` |
| `np.linalg.vector_norm(m)` | `array([1., 2., 3., 4.])` | `5.477225575051661` |
| `np.vdot(m, m)` | `matrix([[1]])` | `30` |
| `np.roll(m, 1)` | `matrix([[1, 2], [3, 4]])` | `matrix([[4, 1], [2, 3]])` |
| `np.ediff1d(m)` | an empty matrix | `matrix([[1, 1, 1]])` |
| `np.apply_along_axis(sum, 0, m)` | `matrix([[1, 2], [3, 4]])` | `matrix([[4, 6]])` |
| `np.append(m, m)`, `np.concatenate([m, m], axis=None)` | `ValueError` | `matrix([[1, 2, 3, 4, 1, 2, 3, 4]])` |

Under the standing rule of December 22, 2026 (give the provably right answer where the reference is wrong), without a
ruling on this item.  The check is the value for `np.asarray(m)`.  Pinned by `test/python-deviations.test.ts`.

## np.log1p of a small complex number keeps its digits

NumPy 2.5.1 computes the real part of a complex `log1p(z)` as `log(hypot(1 + x, y))`, which loses a small `z`: the digits that
`1 + x` rounds away, which `log1p` is there to keep.  Its real `log1p` keeps them, and so does Sagebrush's complex one.

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `np.log1p(1e-20 + 0j)` | `0j` | `(1e-20+0j)` |
| `np.log1p(1e-10 + 1e-5j)` | `(1.5000001239980566e-10+9.999999998666668e-06j)` | `(1.4999999998249999e-10+9.999999998666668e-06j)` |

Under the standing rule of December 22, 2026 (give the provably right answer where the reference is wrong), without a
ruling on this item.  The check is the power series, z - z^2/2 + z^3/3 - z^4/4.  Pinned by `test/python-deviations.test.ts`.

## np.log1p, np.expm1 and np.exp2 of large complex numbers

NumPy 2.5.1 takes the hypot of `1 + x` and `y` in `log1p`, which overflows where the logarithm is small; multiplies an infinite
exponential by the sine of 0 in `expm1`; and reduces the angle of `exp2` after rounding `y log 2`, in complex64 and in complex128.
Sagebrush gives the values of the functions.

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `np.log1p(1.3e308 + 1.3e308j)` | `(inf+0.7853981633974483j)` | `(709.8051464969135+0.7853981633974483j)` |
| `np.log1p(np.complex64(3e38 + 3e38j))` | `(inf+0.78539819j)` | `(88.943420+0.78539819j)` |
| `np.expm1(np.complex64(90))`, `np.expm1(800 + 0j)` | `(inf+nanj)`, with "invalid value" | `(inf+0j)` |
| `np.exp2(np.complex64(2.0**69 * 1j))` | `-0.378836-0.925464j` | `-0.376763-0.926310j` |

Under the standing rule of December 22, 2026 (give the provably right answer where the reference is wrong), without a
ruling on this item.  The checks are the definitions in 80 digits.  Pinned by `test/python-deviations.test.ts`.

## np.einsum of a matrix in three dimensions, and in a dtype of the other byte order

An optimized `np.einsum` in NumPy 2.5.1 reshapes its operands with their own `reshape`, which a `numpy.matrix` answers with
two dimensions: a product with three axes loses one, and most of its numbers.  With a `dtype=` whose bytes are in the other
order, NumPy's sum has the right bytes, read in the wrong order.  `m = np.matrix([[1, 2], [3, 4]])`:

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `np.einsum('ij,jk->ijk', m, m, optimize=True)` | `matrix([[1, 4], [9, 16]])` | `array([[[1, 2], [6, 8]], [[3, 6], [12, 16]]])` |
| `np.einsum('i->', np.array([100, 100], np.int8), dtype='>i4')` | `-939524096` | `200` |

Under the standing rule of December 22, 2026 (give the provably right answer where the reference is wrong), without a
ruling on this item.  The check is the same call for `np.asarray(m)`, and with `dtype='i4'`.  Pinned by
`test/python-deviations.test.ts`.

## scipy.spatial.distance: integer vectors do not wrap around

SciPy's scalar metrics subtract and multiply integer vectors in the vectors' own type, so `uint8`, `int8` and the
other narrow or unsigned types wrap around, and the products of boolean vectors are booleans.  Its `pdist` and
`cdist` convert the same rows to `float64` first and give the right distance.  Sagebrush's scalar metrics subtract as
`int64` (`cityblock`, `chebyshev`, `euclidean`, `minkowski`, `seuclidean`, `mahalanobis`) or convert to `float64`
(`cosine`, `canberra`), so they agree with `cdist`.  Two `uint64` vectors subtract the smaller entry from the larger.
`int64` differences of 2**63 and above still wrap around, as SciPy's do, and so do `cityblock` sums past 64 bits and the
products in `russellrao` and `sokalsneath`.  Where nothing wraps, values and dtypes are SciPy's;
`chebyshev` returns `np.int64` when the largest difference doesn't fit the vectors' type.

With `u, v = np.array([[10, 250], [20, 240]], np.uint8)`, `p, q = np.array([[100, -100], [-100, 100]], np.int8)` and
`x, y = np.array([[1, 1, 0, 0], [1, 0, 1, 1]], bool)`:

| Input | SciPy 1.18.1 | SciPy's `cdist` | Sagebrush |
|---|---|---|---|
| `cityblock(u, v)` | `np.uint64(256)` | `20.0` | `np.uint64(20)` |
| `chebyshev(u, v)` | `np.uint8(246)` | `10.0` | `np.uint8(10)` |
| `euclidean(u, v)` | `246.20316813558676` | `14.142135623730951` | `14.142135623730951` |
| `cosine(u, v)` | `0.0` | `0.0009313580280889688` | `0.0009313580280889688` |
| `chebyshev(p, q)` | `np.int8(56)` | `200.0` | `np.int64(200)` |
| `cosine(x, y)` | `0.0` | `0.5917517095361371` | `0.5917517095361369` |
| `canberra(np.int8([-128, 5]), [1, 2])` | `-0.5871766029246344` | `1.4285714285714286` | `1.4285714285714286` |

Checked against exact integer arithmetic by `test/scipy-deviations.test.ts`.

## Undefined scipy statistics and distances are NaN, not 0

In two places SciPy returns 0 for a value that has no definition, and its own neighbouring path returns NaN for the
same data.  Sagebrush returns NaN in both.

- `pdist` and `cdist` with `'jensenshannon'`, for two rows that each hold a NaN: SciPy's kernel skips every term that
  isn't positive, all of them once both sums are NaN, and an empty sum is distance 0, that of identical rows.  SciPy's
  `jensenshannon(u, v)` returns NaN.
- `stats.spearmanr(..., nan_policy='omit')` where one sample is constant once the NaNs are dropped: the ranks have
  zero variance, so the coefficient is 0/0.  SciPy's masked path reads the data under the mask, 0.0, and tests it as a
  correlation of 0.  The same samples without the NaN give NaN and a `ConstantInputWarning`.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `pdist([[nan, 1, 2], [5, nan, 0]], 'jensenshannon')` | `[0.0]` | `[nan]` |
| `jensenshannon([nan, 1, 2], [5, nan, 0])` | `nan` | the same |
| `spearmanr([1, nan, 3, 4, 6], [2, 5, 2, 2, 2], nan_policy='omit')` | statistic `0.0`, p-value `1.0` | `nan`, `nan` |
| `spearmanr([1, 3, 4, 6], [2, 2, 2, 2])` | `nan`, `nan` | the same |

Pinned by `test/scipy-deviations.test.ts`.

## ode's dop853 calls f once per stage

SciPy 1.18.1's `dop853` calls `f` again at the start of a step when its flag `irtrn` is at least 2. That flag is the
return value of a `solout` callback, and without one the code never sets it (`scipy/integrate/src/dop.c`: `dopri5` has
the missing `else { irtrn = 0; }`), so SciPy reads an uninitialised variable. In one process the first run makes 25
calls and every later run of the same problem makes 27. Sagebrush never makes the extra call.

It shows only when `f` counts its calls or changes the state in place:

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| calls of `f` for `ode(f).set_integrator('dop853', first_step=.25, max_step=.25)`, `y' = 0` from 0 to 0.5 | 25 in a new process, then 27 | 25 |
| the same with `if t == .5: y[0] += 1` in `f`: `integrate(.5)`, then `integrate(1.)` | `[2.]`, `[4.]` | `[2.]`, `[3.]` |

**Proof.** The two integrations evaluate `f` at the state for t = 0.5 twice: at the end of the first and at the start of
the second. Each adds 1, so 1 becomes 3. SciPy's own `dopri5`, which sets the flag, gives `[2.]`, `[3.]`. Pinned by
`test/python-deviations.test.ts`.

## An exception is copied with its slots, and without calling its class's own `__init__`

`copy.copy`, `copy.deepcopy` and `pickle` make an exception again as `type(e)(*e.args)` and then set the entries of its
`__dict__`. In CPython this fails, or gives another exception, for ordinary kinds of class; Sagebrush copies them.

| Input | CPython 3.14.10 | Sagebrush |
|---|---|---|
| `class E(ValueError): __slots__ = ("code",)`; `e.code = 7`; `copy.copy(e).code` | AttributeError: the value is lost | `7` |
| `class F(Exception)` with `def __init__(self, a, b): super().__init__(a); self.b = b`; `copy.copy(F(1, 2)).b` | TypeError: `__init__()` missing 1 required positional argument | `2` |
| `class H(Exception)` with `def __init__(self, n): super().__init__(hex(n))`; `copy.copy(H(15)).args` | TypeError: `'str'` object cannot be interpreted as an integer | `('0xf',)` |
| `class D(Exception)` with `def __init__(self, n): super().__init__(n * 2)`; `copy.copy(D(3)).args` | `(12,)` | `(6,)` |

**Rule.** The values of a class's `__slots__` are added to the state that `__reduce__` returns, whose entries
`__setstate__` sets as attributes. An exception whose class has its own `__init__`, a Python function, is made without
it (`copyreg.__newobj__`), as `pickle` makes any other object, and its built-in fields (`errno`, `lineno`, ...) are in the
state too. (Not one whose own `__new__` can't take `e.args`.) Where `__dict__` has an entry with the name of a slot or
a field, the state is `(__dict__, the rest, None)`. Any other exception is reduced as CPython's.

**Proof.** `copy` documents a new object with the same contents; the copies above have the same `args`, fields, slots and
`__dict__` as the original. The pickles load in CPython too, but those whose state is three items. Pinned by
`test/exception-fields.test.ts`.

## SciPy: the more accurate value, and input it refuses

In these cases SciPy 1.18.1 is less accurate, or refuses input that has only one sensible meaning.  The exact values
come from rational or high-precision arithmetic.

| Input (`d` is `scipy.spatial.distance`, `s` is `scipy.special`, `quad` is `scipy.integrate.quad`) | SciPy 1.18.1 | Sagebrush | Why ours is right |
|---|---|---|---|
| `s.jv(.5, 22.)` | `-0.0015056923282148668` | `-0.0015056923282148616` | The true value is `-0.00150569232821486151...` |
| `s.jv(80.5, 0.01)` | `0.0` | `9.094633182301687e-306` | The true value is `9.09463318230167...e-306`, a normal double |
| `s.roots_gegenbauer(3, 175)[1][0]` | `0.022441663715148524` | `0.022441663715153954` | Relative error 9e-16 against 2.4e-13 |
| `s.roots_gegenbauer(20, -.5 + 2e-14)[1][1]` | `0.4225958869737275` | `0.8451917739472992` | The true value is `0.84519177394729924...` |
| `s.roots_legendre(1000)[1][0]` | `7.413338282814252e-06` | `7.413338416432072e-06` | The true value is `7.4133384164320...e-06`; in SciPy the weights beside the ends lose digits as the rule grows |
| `quad(lambda x: exp(-x), 1, inf, weight='cos', wvar=0)[0]` | `1.0000000000000002` | `0.3678794411714423` | The integral is `e**-1`, `0.36787944117144232...`; QUADPACK integrates from 0 instead of 1 when `wvar` is 0, without a warning.  The same for `-inf` to `b` |
| `quad(lambda x: 1j, 1, 0, complex_func=True)[0]` | `1j` | `(-0-1j)` | From 1 to 0 the integral is `-1j`, as SciPy's own of the imaginary part alone, `quad(lambda x: 1, 1, 0)[0]`, is `-1.0`.  The same for every complex integral with `b < a`, with a weight or without, finite or to infinity; the error estimate and `full_output` don't change |
| `d.pdist([[0]*6, [1]*6], d.hamming)` | `[0.9999999999999999]` | `[1.0]` | All 6 entries differ; SciPy's own `'hamming'` gives `[1.0]` |
| `d.cdist([[0, 1]], [[1, 1]], d.hamming, w=[1, 1])` | `AttributeError` | `[[0.5]]` | SciPy's value for `w=np.array([1, 1])` |
| `KDTree([[0], [1]]).query_ball_point([[0], [1]], [[0, 1]])` | `ValueError` | `[[0], [0, 1]]` | SciPy's value for the radii as an array |

Ruling: December 22, 2026 (where the reference is provably wrong or less accurate, Sagebrush keeps the right answer).
Pinned by `test/python-deviations.test.ts`.

## `ast.unparse` of a long expression

`len(ast.unparse(ast.parse('+'.join(['a']*500))))` is `1997` here: 500 names and 499 separators of three characters.
CPython 3.14 raises `RecursionError` at its default recursion limit, and also gives 1997 once the limit is raised.

Ruling: December 22, 2026 (an answer that is right where the reference only runs out of stack is kept).  Pinned by
`test/python-deviations.test.ts`.

## NumPy: the nearer complex product and power

In these two cases NumPy 2.5.1's result is not the nearest one, and Sagebrush's is.

| Input | NumPy 2.5.1 | Sagebrush | Exact value |
|---|---|---|---|
| `np.complex64(2)**np.complex64(3+4j)`, imaginary part | `2.8854926` | `2.8854928` | `2.88549272551...`, and ours is the nearest float32 |
| `(a*a)[0].real` with `a = np.array([0.1+0.1j])` | `-8.326672684688674e-19` | `0.0` | 0, as the two parts are equal |
| `(b*b.conj())[0].imag` with `b = np.array([0.1+0.3j])` | `-1.6653345369377347e-18` | `0.0` | 0, as the two products cancel |

Ruling: December 22, 2026 (where the reference is less accurate, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## NumPy and pandas: more values nearer to the exact one

| Input | Reference | Sagebrush | Exact value |
|---|---|---|---|
| `np.complex64(3+4j)**1.5` | `2.0000005+11.000001j` | `2+11j` | $(2 + i)^3 = 2 + 11i$ |
| `np.complex64(1j)**100` | `1+2.9406276e-06j` | `1-6.1232338e-15j` | $i^{100} = 1$ |
| `np.prod(a).real` with `a = np.array([[1.2+1.5j, 1+0.8j], [1, 1]], np.complex64).T` | `0.0` | `2.9802322387695312e-08` | `2.9802322387695312e-08` for the float32 entries |
| `d.sum(axis=None)`, `d.mean(axis=None)` with `d = pd.DataFrame(np.array([[.25, 1.3, .1], [.4, .5, .6], [.7, .8, 1.1]]).T, dtype='float32')` | `5.7499995`, `0.63888884` | `5.75`, `0.6388889` | `5.75000000745...`, `0.63888888971...` |
| `pd.DataFrame([r, r]).sum(axis=1)` with `r = [1e16, 1., 1e16, 0., 1., 1., -1., -1e16, -1e16]` | `0.0`, `0.0` | `2.0`, `2.0` | 2 |

The references are NumPy 2.5.1 and pandas 3.1.0. In the two pandas sums only the order of the additions differs:
Sagebrush's sum is the nearer one for these inputs, and pandas' is for some others.

Ruling: December 22, 2026 (where the reference is less accurate, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## Small singular values of matrices with rows or columns of very different size

| Input | NumPy 2.5.1 | Sagebrush | Exact value |
|---|---|---|---|
| `np.linalg.svdvals(D @ M)[-1]` with `D = np.diag([1e-12, 1, 1e12])`, `M = np.array([[2., 1, 1], [1, 3, 1], [1, 1, 4]])` | `0.0` | `1.468576323488312e-12` | `1.46857632348831...e-12` |
| `np.linalg.cond([[1, 0, 1e-5], [0, 1e-50, 0], [0, 0, 1e-5], [0, 0, 0], [0, 0, 0]])` | `inf` | `1.00000000005e+50` | `1.00000000005...e+50` |

LAPACK's result has an error up to $\varepsilon\sigma_1$ in each singular value, which can be all of a small one. Where the
matrix is well conditioned once its rows and columns are scaled to one size, Sagebrush looks for the small values by Jacobi
rotations too (`src/runtime/jacobi_svd.ts`). They are taken only where they are proved: with
$\|A v_j - \sigma_j u_j\| \le 2^{-42} \sigma_j$ for all $j$ together (or the same of $A^T$, for a square matrix), computed with
twice the digits, and orthonormal $u_j$ and $v_j$, each $\sigma_j$ is right to a relative $10^{-12}$ (Ostrowski's theorem). For
any other matrix, and for every one with more than 50 rows and more than 50 columns, where this would take 10 times as long and
more, the usual result stays (that of LAPACK's dbdsqr), so a small value can still be lost, as NumPy loses it.

`svdvals`, `cond` and `matrix_rank` with a `tol` of 0 use this. `svd` with its vectors, and `pinv`, need the proof for $A$ and
$A^T$ both, because a vector's tiny entries count there: for the first matrix above, `np.linalg.svd` still gives NumPy's `0.0`.

With `hermitian=True` and a NaN in the lower triangle, the singular values are NaN where NumPy's or the iteration's would be
finite numbers. `pinv` stays as NumPy's there.

Pinned by `test/linalg-orthogonal.test.ts`.

## `sin` and `cos`: the nearest float

`math.sin`, `math.cos`, `np.sin` and `np.cos` give the float nearest to the exact value. The C library that CPython
calls, and NumPy 2.5.1, are sometimes one float beside it: in 20 of 12,000 values, for arguments with three decimals
between -7 and 7.

| Input | CPython 3.14.10 and NumPy 2.5.1 (Linux, glibc) | Sagebrush |
|---|---|---|
| `math.cos(1.31)`, `np.cos(1.31)` | `0.2578500325326696` | `0.25785003253266964` |
| `math.sin(-6.501)`, `np.sin(-6.501)` | `-0.21609646799079418` | `-0.2160964679907942` |

Pinned by `test/python-deviations.test.ts`, which compares with a Taylor series in exact fractions.

## NumPy, pandas and Matplotlib: answers the definition decides, or that depend on the CPU

| Input | Reference | Sagebrush | Why |
|---|---|---|---|
| `np.floor_divide(np.float32(3e7), np.float32(1.3))`, and so `np.divmod` | `23076922.0` | `23076924.0` | The floor of the exact quotient is 23076923; the nearest float32, even in a tie, is 23076924 |
| `np.nanquantile([[1., nan, 3.], [4., 5., nan]], .5, axis=1, method="inverted_cdf", weights=[1, 2, 3])` | `IndexError` | `array([3., 5.])` | One weight for each column, as `np.quantile` takes them |
| `np.nanquantile(np.arange(12.).reshape(2, 2, 3), [[.25, .75]], axis=(0, 2)).shape` | `(2, 2, 1)` | `(1, 2, 2)` | The dimensions of `q` come first, as the documentation of NumPy says and `np.quantile` gives |
| `np.nanquantile(np.array([[nan, nan], [1, 4]], "f"), [.1], axis=1)[0, 1]` | `np.float32(1.3)` | `np.float64(1.3)` | The type is that of `np.quantile` for the same `q`. NumPy takes it from the first slice alone, here one of NaNs only |
| `np.fft.irfft(np.array([7+0j])[:0], n=4)` | four times `1.75`, but four times `2.25` with 9 in place of 7 | four zeros | The input is empty in both cases; padded with zeros, as documented, its transform is zero |
| `np.power(-0.0, 0.5)` | `-0.0` | `0.0` | IEEE 754's `pow(-0, y)` is `+0` for $y > 0$ that isn't an odd integer. (`np.power([-0., -0.], 0.5)` is `-0.0` in both, which that rule makes wrong in both.) |
| `s = pd.Series([1, 2]); g = s.groupby([0, 1]); s.loc[2] = 3; g.sum()` | `1, 5` | `1, 2` | The new row has no key; pandas' own `g.size()` and the groups themselves leave it out |
| `pd.DataFrame({'a': [3.5]}).astype('float32').pow(np.array(-2, dtype='int8'))` | `0.08163265883922577`, or `0.08163265138864517` with the AVX-512 code turned off | `0.08163265138864517` | $4/49 = 0.081632653061\ldots$, and ours is the nearest float32 |
| `np.int64(3) - np.poly1d([1, 2])` | `array([2, 1])` | `poly1d([-1,  1])` | $3 - (x + 2) = 1 - x$, which NumPy too gives for the Python integer 3; an array subtracts 3 from each coefficient |
| `math.trunc(np.float32(1.5))`, `round(np.bool_(True))`, `np.sqrt(2**64)` | `TypeError` | `1`, `1`, `4294967296.0` | Each has a value, which NumPy gives for `np.float64(1.5)`, `np.int64(1)` and `2.0**64` |
| `plt.hist([0, 0], bins=1, weights=[True, True])[0]` | `[1.]` | `[2.]` | A bin's height is the sum of its weights; the reference adds them as Booleans |
| `get_facecolor()` of a flat 3 by 3 `plot_surface` with a different face color for each face, `shade=False` and `view_init(0, 90)` | faces 0, 1, 3, 4, or 1, 0, 4, 3 with that code turned off | 1, 0, 4, 3 | The depths are equal, so the sort decides their order |
| `np.unique([1., 1., 0., -0.])[0]`, and so `np.intersect1d([1., 1., 0., -0.], ['-0.0'])` | `-0.0` and `['-0.0']`, or `0.0` and `[]` with the AVX2 code turned off | `0.0` and `[]` | $0.0$ and $-0.0$ are equal, and NumPy doesn't fix which of them `np.unique` keeps: its sort decides |
| `np.unique_values(['b', 'a', 'c'])` | `['b', 'c', 'a']` or another order: that of its hash table | `['a', 'b', 'c']` | NumPy documents no order, and one that depends on nothing can be relied on; sorted, as `np.unique` gives |
| `np.unpackbits(np.zeros(0, 'uint8'), count=8)` | whatever was in the memory, for instance `[1, 0, 0, 1, 0, 0, 0, 0]` | `[0, 0, 0, 0, 0, 0, 0, 0]` | NumPy leaves the places past an empty array's bits unwritten; its manual says they are zeros |

The references are NumPy 2.5.1, pandas 3.1.0 and Matplotlib 3.11.1. In the two rows of `np.unique` neither answer is more right
than the other; Sagebrush's doesn't depend on the CPU.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## scipy.special and scipy.stats at the edges of the doubles

SciPy's formulas overflow, underflow or cancel at some extreme arguments.  Sagebrush gives the value of the function
there, rounded, or its limit at an infinite argument.  Each value below was checked against mpmath at 400 digits.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `binom.logpmf(1, 1e15, 5e-324)` | `-712.44` | `-709.9012955264706` |
| `binom.logpmf(1, 1e308, 0.5)`, `chi2.logpdf(1e308, 1e308)` | `nan`, `nan` | `-6.931471805599452e+307`, `-355.86361644456764` |
| `betainc(1e-313, 1e-313, 0.3)` | `0.0` | `0.5` |
| `binom(1e5, 2.5)` | `951515020864.0624` | `951515020755.3062` |
| `binom(-0.5, 1e300)`, `binom(0, 1e300)` | `-5.09e-151`, `-2.87e-301` | `5.6418958354775615e-151`, `0.0` |
| `poch(0, -1e5)`, `poch(-1e5, 1e5)`, `poch(inf, -3)` | `nan`, `nan`, `nan` | `0.0`, `inf`, `0.0` |
| `eval_legendre(3.0, inf)`, `eval_legendre(2.0, -inf)` | `nan`, `-inf` | `inf`, `inf` |
| `gamma.pdf(inf, 2)`, `f.pdf(inf, 3, 7.5)`, `chi2.pdf(inf, 4)`, and the `pdf` of 28 more continuous laws at $\pm\infty$ | `nan` | `0.0`; `logpdf`: `-inf` |
| `erf(1e-310 + 27j)`, `erfc(1e-310 + 27j)` | `inf+infj`, `inf-infj` | `4499169.622955824+infj`, `-4499168.622955824-infj` |

- $e^{y^2}$ is past the doubles at $y = 27$, but its product with $x = 10^{-310}$ is not: the real part of the error
  function is about $2 x e^{y^2} / \sqrt{\pi}$ beside the imaginary axis.  The imaginary part, $8.3 \cdot 10^{314}$, is
  past them.
- These densities go to 0 at an infinite argument: each is monotone far out, and its integral is finite. SciPy's formulas
  take the difference of two infinities there. `vonmises` has a period on the whole line, so no limit: NaN in both.
- `poch(0, nan)` is NaN; SciPy gives 0.

Pinned by `test/scipy-deviations.test.ts`.

## scipy.integrate.trapezoid keeps a complex path's imaginary part

SciPy returns the integral in the samples' own type, so real samples at complex points lose the imaginary part of
$\sum (x_{i+1} - x_i)(y_i + y_{i+1}) / 2$, with a `ComplexWarning`.  Sagebrush returns the sum.  Complex samples keep
their type, as SciPy's do.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `trapezoid([1.0, 2.0, 3.0], x=[0j, 1j, 2j])` | `0.0` | `4j` |

Pinned by `test/scipy-deviations.test.ts`.

## scipy.integrate.simpson: narrow integers do not wrap around

For an even number of samples SciPy multiplies the spacing by itself in the common type of the samples and the spacing,
so `int8` and `int16` products wrap around (with a RuntimeWarning).  Sagebrush gives the integral.

| Input | SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `simpson([True] * 4, dx=np.int8(100))` | 541.0909... | 300.0 |
| `simpson(np.int16([0, 1, 2, 3]), dx=np.int16(100))` | 296.0251... | 450.0 |

Pinned by `test/scipy-deviations.test.ts`.

## scipy.sparse: the dense answer where SciPy loses it

With `s = scipy.sparse`, `R = s.csr_array` and `D = s.dok_array`. Ours is what NumPy gives for the same dense arrays.

| Input | SciPy 1.18.1 | Sagebrush | Why ours is right |
|---|---|---|---|
| `R(np.full((1, 49), 7)).mean()`, and with `dtype="int64"` | `6.999999999999999`, `6` | `7.0`, `7` | SciPy scales each entry by 1/49 and adds the rounded terms; the mean of equal numbers is that number |
| `(D([[1, 2], [0, 3]])/2).toarray()`, also `lil_array` and the matrix classes, for integers and booleans | `[[0, 1], [0, 1]]` | `[[0.5, 1.0], [0.0, 1.5]]` | SciPy keeps the integer dtype; its CSR, CSC and COO arrays give our answer |
| `R([[3., 4.]])/R([[1+1j, 2j]])` | `[[1.5, 0.0]]` | `[[1.5-1.5j, -2j]]` | SciPy drops the imaginary parts, with a warning |
| `(D([1, 0, 2]) + 1).toarray()` | `[1, 1, 1]` | `[2, 1, 3]` | SciPy forgets the entries of a vector |
| `R([[np.nan, 1]]) >= R([[1., 1]])`, and `<=` | `[[True, True]]` | `[[False, True]]` | A NaN compares false |
| the sum of an int8 and a float64 `dia_array` | `UFuncTypeError` | the sum | SciPy adds its other formats |
| the product of an empty `dia_array` and another | `RuntimeError` | zeros | SciPy multiplies its other formats |

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts` and `test/scipy_sparse_right.py`.

## SciPy: moments of Booleans, and of narrow truncated normal distributions

| Input | SciPy | Sagebrush |
|---|---|---|
| `skew(x)`, `kurtosis(x)` with `x = [True, False, True, True, False, False, True, False, True, True]` | `212216861.4...`, `4.5e+16` | `-0.40824829...`, `-1.83333333...` |
| `skewtest(x).pvalue`, `kurtosistest(x).pvalue` | `0.0`, `4.5e-25` | `0.4677...`, `0.0057...` |
| `truncnorm.stats(-30, -20, moments="k")` | `5.8836...` | `5.8842...` |
| `truncnorm.stats(100, np.inf, moments="sk")` | `2.17...`, `-1732...` | `1.9994...`, `5.9952...` |
| `truncnorm.moment(3, 0, 1e-4)`, `moment(3, 1, 1 + 1e-9)` | `8.7e-12`, `nan` | `2.5e-13`, `1.0000000015` |
| `truncnorm.moment(4, 1e5, np.inf)` | `nan` | `1.0000000004e20` |
| `truncnorm.moment(5, 100, 101, loc=-100)` | `0.00177` | `1.1976...e-8` |
| `truncnorm.moment(51, -20, 30)`, `moment(151, -39, 45)` | `5.1e-43`, `0.0` | `7.0983...e-23`, `1.0584...e-92` |
| `scipy.special.lpmv(0, 30, 1e200)` | `nan` | `inf` |

SciPy casts the exponents 3 and 4 to Boolean, which makes them 1, and divides rounding errors. Sagebrush's numbers are
those of the same data as the numbers 0 and 1, which SciPy gives too: with $p = 6/10$ the skewness is
$(1-2p)/\sqrt{p(1-p)}$ and the excess kurtosis $(1-6p(1-p))/(p(1-p))$. For `truncnorm` SciPy adds terms at the two ends
that cancel, and expands the moments about `loc` in powers of it; Sagebrush integrates the central moments, and
$(\mathrm{loc} + \mathrm{scale}\,x)^n$ itself.

The reference is SciPy 1.18.1.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## scipy.optimize.lsq_linear: dependent columns

| Input | SciPy | Sagebrush |
|---|---|---|
| `lsq_linear([[1, 1, 0]] * 3 + [[1, 0, 1]] * 3, [0, 1, 4, 9, 16, 25])` | `success=True`, x near `2e15`, cost `69.875` | `x = (55, -40, 95)/9`, cost `206/3 = 68.67` |

The first column is the sum of the others. SciPy divides by a singular value that is only rounding. Sagebrush leaves such
singular values out, as `numpy.linalg.lstsq` does by default, and returns the shortest solution of least cost (for a sparse A, one of least cost). The least cost
is that of the means $5/3$ and $50/3$ of the two halves of b.

The reference is SciPy 1.18.1, whose digits here depend on the machine.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/packs/bounded_nnls_bvls.py`.

## scipy.optimize.minimize, SLSQP: far from 0 without a derivative

| Input | SciPy | Sagebrush |
|---|---|---|
| `minimize(lambda x: -(x[0] + x[1]), [1, 1], method="SLSQP", bounds=[(0, 1e8), (0, 3e8)])` | `success=True`, x = `1e8, 104886525` | `success=True`, x = `1e8, 3e8` |

SciPy's gradient comes from a step of `1.5e-8`, which rounding swallows beyond about `6.7e7`: the difference is 0, and the
point passes for a minimum. Sagebrush takes central differences with a step in proportion to x where rounding would change
the fixed step by a hundredth or more.

The reference is SciPy 1.18.1, whose digits here depend on the machine.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/packs/nonlinear_sqp_filter.py`.

## Matplotlib: categories of an axis shared after something was drawn

Matplotlib gives an Axes that joins an axis with `sharex` after strings were drawn on it (or draws its first strings after
`clear()`) a new list of categories. It moves the lines drawn before to their places in that list, but not bars, points
and bins, whose labels are then another category's. Sagebrush does as Matplotlib where only lines were drawn; else the
list there is stays and new categories come after it.

| Input | Matplotlib 3.11.1 | Sagebrush |
|---|---|---|
| `a.bar(['A','B'], [1,2]); b.sharex(a); b.bar(['B','C'], [3,4])` | ticks B, C: the A bar is over "B" | ticks A, B, C, each bar over its own |
| with `sharex=True`, `b.bar(['A','B'], [1,2]); a.clear(); a.bar(['C','D'], [1,2])` | ticks C, D on both | ticks A, B, C, D |
| `a.plot(['A','B'], [1,2]); b.plot(['B','C'], [1,2]); b.sharex(a)` | ticks A, B: b's points over them | ticks A, B, C, b's line at B and C |

Where bars or points were drawn by strings on both axes before they are joined, the places are as Matplotlib's.
Where a line moves, automatic limits are computed again, also after a layout or a draw; limits set by hand stay.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## NumPy: text that is no number, and the converter of a column

| Input | NumPy 2.5.1 | Sagebrush | Why |
|---|---|---|---|
| `np.fromstring('1,2,\n', sep=',')` | `[1., 2., -1.]`, for integers `[1, 2, 0]`; `np.fromfile` refuses the same text | `[1., 2.]` in both | There is no third number: `'1,2,'` gives two in NumPy too |
| `np.fromstring(' ', sep=' ')`, `np.fromstring('- 1', dtype=int, sep=' ')` | `[-1.]`, `[-1]` | `[]`, `ValueError` | Nothing there is a number |
| `np.fromstring('1+2', dtype=complex, sep=' ')` | `[1.+0.j]` | `ValueError` | The 2 is dropped without a word |
| `np.fromfile` of `1e,3` and `infin` | `[1., 3.]`, `[inf]`; `np.fromstring` refuses both | `ValueError` | `1e` and `infin` are not numbers |
| `np.loadtxt(['1 2'], usecols=[1, 1], converters={1: f})` with `f = lambda s: 10*float(s)` | `[20., 2.]` | `[20., 20.]` | The converter is that of column 1 |
| `np.loadtxt(['1 2'], usecols=-1, converters={1: f})` | `2.0` | `20.0` | Column -1 is column 1, whose converter NumPy leaves out |
| `np.loadtxt(['300'], dtype='u1', converters=np.float32)`, and with `'-1'` and `np.int16` | `44`, `255` | `ValueError` | An unsigned integer of 8 bits holds neither, and `np.loadtxt(['300'], dtype='u1')` refuses it |
| `np.savetxt(f, [1, 2], fmt='%d', encoding='utf-8-sig')` with an `io.BytesIO` | a byte order mark before each line | one, at the beginning | `np.loadtxt` can't read NumPy's file |

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## NumPy: the array of a part of an `np.lib.Arrayterator`

| Input | NumPy 2.5.1 | Sagebrush | Why |
|---|---|---|---|
| `np.asarray(np.lib.Arrayterator(np.arange(4), 2)[1:3])` | `[0, 1, 2, 3]` | `[1, 2]` | The part holds two elements: its `shape` is `(2,)`, its `flat` gives 1 and 2 and its `__array__()` is `[1, 2]` in NumPy too |

NumPy finds the whole array's `__array_interface__` through the iterator before it asks the iterator for its own array.

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## NumPy: `np.sign` of a complex number whose absolute value is too large for its dtype

| Input | NumPy 2.5.1 | Sagebrush | Why |
|---|---|---|---|
| `np.sign(np.complex64(3e38 - 3e38j))` | `-1j` | `0.70710677-0.70710677j` | The direction of the number, as for `3e37 - 3e37j` in NumPy too |
| `np.sign(np.complex128(-1e308 - 1.5e308j))` | `-1j` | about `-0.5547-0.83205j` | The same |

Ruling: December 22, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/python-deviations.test.ts`.

## NumPy and SciPy: a matrix that is singular as stored

| Input | NumPy 2.5.1, SciPy 1.18.1 | Sagebrush |
|---|---|---|
| `np.linalg.solve([[1, 1], [49, 49]], [1, 1])`, a system without a solution | `[-8.8e15, 8.8e15]` | `LinAlgError` |
| `np.linalg.inv`, `np.linalg.matrix_power(A, -1)`, `scipy.linalg.solve` and `inv` of such an A | numbers near 1e16, from SciPy with a `LinAlgWarning`; for other matrices `LinAlgError` | `LinAlgError` |
| `np.linalg.det`, `np.linalg.slogdet`, `np.linalg.cond(A, 1)` of that A | `-5.4e-15`, `(-1.0, -32.8)`, `9e17` | `0.0`, `(0.0, -inf)`, `inf` |

Whether elimination meets a pivot of exactly 0 for a singular matrix depends on how it rounds: NumPy refuses some of them, by the machine's
library, and answers others. Sagebrush asks in two steps (`src/runtime/exact_singular.ts` has the derivation):

1. Four test vectors, fixed in the program, are solved for with the factors that are there. If what the solutions leave over is small
   enough for all four, the matrix counts as regular and isn't asked further. That is a test and no proof: for vectors drawn
   independently of the matrix, a singular one passes it with a chance of at most 2^-40. It would then get the numbers of the elimination,
   as without the test. As the vectors are fixed, so that a matrix gets the same answer every time and on every computer, a singular matrix
   made on purpose against them can slip through.
2. Any other matrix is decided exactly: the stored numbers, which are whole numbers times powers of 2, are eliminated modulo primes. Here
   both answers, singular and regular, are proved.

A regular matrix keeps its answer to the last bit however ill-conditioned it is, without a new warning. There is no size above which the
exact question is left out: it takes longer there, and can be interrupted. Neither step is taken for a matrix with an Inf or NaN.

With an Inf or NaN in the matrix or the right-hand side, elimination here subtracts every row, also one whose multiplier is 0, so the Inf or
NaN reaches everything computed from it. `det`, `slogdet`, `inv` and `solve` then give nan in some places where NumPy 2.5.1 gives a number:

| Input | NumPy 2.5.1 | Sagebrush |
|---|---|---|
| `np.linalg.solve([[nan, 1], [-3, 1]], [1, 2])` | `[nan, 1.25]` | `[nan, nan]` |
| `np.linalg.det([[1, inf, 0], [1, 1, 0], [0, 5, 1]])` | `-inf` | `nan` |

In the second row `-inf` is the better answer: expanding the determinant gives 1 - inf. Ours is nan because the elimination multiplies that
inf by 0. NumPy also warns "invalid value encountered in det" (or "in slogdet"), for that `-inf` too. Sagebrush gives no warning by default;
under `np.errstate(invalid="raise")` it raises where the matrix has a NaN and the result is nan.

The search for a pivot starts from the entry in the pivot's place and passes over a NaN below it; a NaN in that place stays the pivot. Where
that entry is 0, with only 0 and NaN below it, the matrix counts as singular: `det` gives `0.0` and `solve` raises `LinAlgError`. NumPy does
the same for `[[0, 1], [nan, 1]]`, but not always: for one of 4000 random matrices with an Inf or NaN it gave nan where Sagebrush finds such a
column.

This is for `numpy.linalg`'s own functions. Sage mode's matrices over RDF go on skipping a row whose multiplier is 0. MATLAB mode's `\` and
`inv`, and R mode's `solve` and `det`, refuse an Inf or NaN.

A pivot of exactly 0 in the elimination in doubles is the exception: it counts as singular without a proof, as in NumPy. `solve` and `inv`
raise `LinAlgError` then, and `det` gives `0.0`, also for a regular matrix that meets one. In Sagebrush that is
`[[-3, -5, 4], [1, -4, 0], [-1.9999999999999998, -9, 4]]` with the determinant 1/281474976710656, in NumPy
`[[0, -5, 6], [3, 6, -5], [3.0000000000000004, 1, 1]]`, whose determinant isn't 0 either.

`scipy.linalg.lu_factor` gives its factors as before, and `lu_solve` takes them as they are.

Ruling: December 31, 2026 (where the reference is provably wrong, Sagebrush keeps the right answer).  Pinned by
`test/numpy-exact-singular.test.ts`; the answers with an Inf or NaN by `test/numpy-linalg-nonfinite.test.ts`.
