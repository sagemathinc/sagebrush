import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";

// compile()'s filename argument (src/runtime/index.ts compileFilename), as CPython 3.14.10's
// PyUnicode_FSDecoder takes it: a str subclass's value, bytes decoded, an os.PathLike's __fspath__, and anything
// else a TypeError. The expected values are CPython 3.14.10's (audit B1999 item 3). Before the fix a str subclass
// or bytes filename became '[object Object]' and a PathLike raised an internal SystemError.
const CLI = __dirname + "/../src/cli.js";
// (run src through the CLI; what it prints of r is the result)
const py = (src: string): string => execFileSync(process.execPath, [CLI, "-c", src + "\nprint(r)"], { encoding: "utf8" }).trimEnd();

const OUTCOME = `
def outcome(f):
    try:
        return repr(f())
    except Exception as e:
        return type(e).__name__ + ": " + str(e)
`;

test("compile() takes a str subclass, bytes or os.PathLike filename, and refuses anything else", () => {
  const r = py(`${OUTCOME}
import pathlib
class F(str): pass
class P:
    def __fspath__(self): return F('q.py')
class Bad:
    def __fspath__(self): return 3
r = [outcome(lambda f=f: compile('1', f, 'exec').co_filename)
     for f in ['s.py', F('x.py'), b'b.py', pathlib.PurePosixPath('p.py'), P(), 3, Bad(), None]]
r = '|'.join(r)
`);
  assert.equal(
    r,
    [
      "'s.py'",
      "'x.py'",
      "'b.py'",
      "'p.py'",
      "'q.py'",
      "TypeError: expected str, bytes or os.PathLike object, not int",
      "TypeError: expected Bad.__fspath__() to return str or bytes, not int",
      "TypeError: expected str, bytes or os.PathLike object, not NoneType",
    ].join("|"),
  );
});

test("a frame compiled from a str-subclass filename is matched by warn's skip_file_prefixes", () => {
  // (CPython 3.14.10 skips the frame from 'skip.py' and attributes the warning to the outer exec's own line)
  const r = py(`
import warnings
class Filename(str): pass
ns = {}
exec(compile("import warnings\\ndef f():\\n    warnings.warn('w', skip_file_prefixes=('skip.py',))\\n", Filename('skip.py'), 'exec'), ns)
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter('always')
    exec(compile('f()', Filename('skip.py'), 'exec'), ns)
r = [(str(x.message), x.filename) for x in w]
r = repr(r)
`);
  assert.equal(r, "[('w', '<string>')]");
});

test("compile() checks its argument count first, refuses a NUL, keeps a str subclass and binds __fspath__ as CPython", () => {
  // (Codex review round 1: the count is checked before the filename's __fspath__ runs; a NUL in any form is
  // ValueError, reported before the mode; co_filename is the str subclass object itself; a __fspath__ of None, or one
  // whose lookup raises, is no path, while an error inside the method propagates; type names cut at 200 characters)
  const r = py(`${OUTCOME}
calls = []
class P:
    def __fspath__(self):
        calls.append('called')
        return 'f'
class S(str): pass
s = S('q.py')
class SP:
    def __fspath__(self): return s
class D:
    __fspath__ = None
class E:
    @property
    def __fspath__(self): raise ValueError('oops')
class M:
    def __fspath__(self): raise ValueError('inside')
X = type('Q' * 201, (), {})
class XR:
    def __fspath__(self): return X()
r = [
    outcome(lambda: compile('1')),
    outcome(lambda: compile('1', P())),
    outcome(lambda: compile('1', P(), 'exec', 0, False, -1, 2)),
    repr(calls),
    outcome(lambda: compile('1', b'x\\x00y', 'exec').co_filename),
    outcome(lambda: compile('1', S('x\\x00y'), 'exec').co_filename),
    outcome(lambda: compile('1', b'x\\x00y', 'nope')),
    outcome(lambda: compile('1', 'x', None)),
    outcome(lambda: compile('1', s, 'exec').co_filename is s),
    outcome(lambda: compile('1', SP(), 'exec').co_filename is s),
    outcome(lambda: compile('1', D(), 'exec')),
    outcome(lambda: compile('1', E(), 'exec')),
    outcome(lambda: compile('1', M(), 'exec')),
    outcome(lambda: compile('1', X(), 'exec')).count('Q'),
    outcome(lambda: compile('1', XR(), 'exec')).count('Q'),
]
r = '|'.join(map(str, r))
`);
  assert.equal(
    r,
    [
      "TypeError: compile() missing required argument 'filename' (pos 2)",
      "TypeError: compile() missing required argument 'mode' (pos 3)",
      "TypeError: compile() takes at most 6 positional arguments (7 given)",
      "[]",
      "ValueError: embedded null character",
      "ValueError: embedded null character",
      "ValueError: embedded null character",
      "TypeError: compile() argument 'mode' must be str, not None",
      "True",
      "True",
      "TypeError: expected str, bytes or os.PathLike object, not D",
      "TypeError: expected str, bytes or os.PathLike object, not E",
      "ValueError: inside",
      "200",
      "200",
    ].join("|"),
  );
});
