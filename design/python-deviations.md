# Python deviations

The places where Sagebrush's Python knowingly differs from CPython (the reference is the newest 3.14 patch release
CI pins), each by a ruling, with the reason and the test that pins Sagebrush's behaviour.  Anything else that
differs from CPython is a bug.

## Every NaN is one object

A float is a JavaScript number, which has no identity of its own, so `x is y` is true for any two NaNs, and the
containers' identity shortcut (CPython's `PyObject_RichCompareBool`) follows `is`.  The common cases share one NaN
object in CPython too (`math.nan`, `np.nan`, a NaN stored in a variable), and they match: `[x] == [x]`,
`math.nan in [math.nan]`, `x in {x}`, a shared NaN in tuple ordering.  The cases that differ are NaNs computed apart:

| Input | CPython | Sagebrush |
|---|---|---|
| `x, y = float("nan"), float("nan"); x is y` | `False` | `True` |
| `[float("nan")] == [float("nan")]` | `False` | `True` |
| `len({float("nan"), float("nan")})` | `2` | `1` |
| `hash(float("nan"))` | the object's identity hash | `0` |
| `d = {float("nan"): 1, float("nan"): 2}; len(d), d.get(float("nan"))` | `2`, `None` | `1`, `2` |

Ruling: November 29, 2026 (boxing NaNs, so that each has its own identity, stays a possible later project if a real
workload needs it); the dict-key row added December 10, 2026 (audit B1430), with a backlog item for the runtime
value model.  Pinned by `test/python-deviations.test.ts`.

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

Ruling: December 11, 2026 (audit B1532 P1 #6).  Pinned by `test/python-deviations.test.ts`.

## A file not yet closed is written before its path is opened again

CPython's reference counting closes a file object as soon as its last reference goes, so
`json.dump(x, open(p, "w"))` followed by `json.load(open(p))` reads back what was written. Sagebrush has no reference
counts, so it cannot tell a dropped file from one still held. It keeps CPython's model of a writer otherwise.

**The invariant (CPython's).** A writer is bound to the file it opened, not to its path:

- `os.rename`/`os.replace` of the file or of a directory above it moves the writer with it.
- `os.remove` or a replacement unbinds it; its writes then go nowhere, as a descriptor's do to an unlinked file.
- `os.rename`, `os.replace` and `os.unlink` act on the directory entry, so a symlink named there is the link, not
  its target.
- Its close writes only its own unflushed bytes, at their own position, over the file as it is then. Another writer's
  data or truncation in between stays. "Unflushed" follows CPython 3.14's 128 KiB buffer, counted in encoded bytes: a
  write at least that size goes through, a write that doesn't fit writes what was held, and a seek or truncate writes
  everything.

Sagebrush keeps that, with one exception, the divergence. Every unclosed file with unwritten data is written before
its file is opened again by `open()` or an `open(F, M).write(S)` statement, under any spelling. `sub/../p`, `./p` and a
path through a symlink name one file, as the OS resolves them. For a dropped file this is CPython's result. A file still
held is written early too, where CPython's buffer would hold it back, so it shows before its close. It still owes its
close what CPython had not yet written when the other handle opened it: from then on it writes what CPython's buffer
writes, when it writes it (a seek, a truncate, a write that doesn't fit, flush or close), each run at its own offset,
and an appender appends again what it appended early if that is no longer in the file. A reopen for writing in
between loses nothing. A dropped file is never
closed, so it is not written again over a newer write.

Before `os.remove`, `os.unlink`, `os.rename` or `os.replace` touch a path, its writers and those under it are written
early the same way, so a dropped file reads back under its new name; then they follow the file, or write nowhere once
it is removed or replaced. At the end of a program, and after each notebook cell, unwritten files are written. A writer written early
and still bound in `__main__` is written then the same way, as CPython's finalizer would.

| Input | CPython | Sagebrush |
|---|---|---|
| `json.dump({"a": 1}, open(p, "w")); json.load(open(p))` | `{'a': 1}` | the same |
| `f = open(p, "w"); f.write("x"); del f; open(p).read()` | `'x'` | the same |
| `h = open(p, "w"); h.write("x"); open(p).read()` (h still held) | `''` | `'x'` (the divergence) |
| `h = open(p, "w"); h.write("A"); open(p, "w").close(); h.close()` | `'A'` | the same |
| `f = open(p, "w"); f.write("A"); open(p, "w").write("BBBB"); f.close()` | `'ABBB'` | the same |
| `h = open(p, "w"); h.write("old"); open(p).close(); os.replace(tmp, p); h.close()` | the replacement | the same |
| a held writer in `old/`, `old` renamed to `new` and made again, then a write and close | in `new/`, `old/` kept | the same |
| a 9 MiB held writer, then `with open(p, "w")` writing `new`, then its close | `'new'` | the same |

Every witness from the review rounds of #13680 (TESTS 6a and 6c, the overwrite and `os.remove` programs, Codex's
renamed-directory, `../` spelling, replacement, failed early write, and large-writer programs) is pinned. Each is
checked against CPython 3.14.10 in `test/file_dropped_cases.py`, and for end-of-run contents in
`test/file-dropped.test.ts`.

Other consequences of the divergence:
- A held file written early and then truncated, sought or appended to continues from the written state.
- Two dropped appenders of one path are written in the order they were written to, not the order they were dropped.
- A writer held to the end of a program outside `__main__`'s names (in a list, an object) whose file a reopen truncated
  is not written again at the end, where CPython's finalizer would write it.
- A writer still held when another open truncates its file, and later dropped rather than closed (its last name
  rebound), is not written again, where CPython writes it when it is dropped: a dropped file can't be told from one
  dropped before the truncation, whose data CPython's truncation removes.
- An appender opened after a held writer was written early appends after that writer's bytes, where CPython's lands
  first and the held writer's close then writes over it.
- The buffer is CPython's for a file system whose block size is at most 128 KiB. CPython's is larger on one with
  larger blocks.

Ruling: December 12, 2026 (#13676, accepted: CPython's result for a held writer depends on its buffer, and showing the
written bytes early loses no data). Pinned by `test/file-dropped.test.ts` and the divergence test in
`test/file-once.test.ts` (row 8).
