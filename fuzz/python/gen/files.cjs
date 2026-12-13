"use strict";
// The files domain of the Python differential fuzzer (fuzz/python/README.md): random programs of file operations over
// two paths and up to three handles. A seeded generator (mulberry32), so a seed is the same program on every host and in
// every runtime. OPS lists what it can draw, with weights; every review miss adds its operation here (#13680 missed a
// nonzero truncate(n); and a partial read before truncate()). Reader opens go through R(p): CPython prints HELD when a writer of that file is still open there
// (by name or by inode, through gc) and FREE otherwise, Sagebrush prints "-"; the value read follows.

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const MODES = ["w", "wb", "a", "ab", "r+", "rb+", "a+", "w+", "x"];
const SEEKS = ["0", "0, 2", "1", "2", "10"];
// (-1: refused, ValueError; past the end: 20, 100. #13680's reviews: a nonzero size, a refused one)
const TRUNCATES = ["", "0", "1", "2", "3", "4", "5", "8", "20", "100", "-1"];
// (with CR, LF and CRLF: newline translation on read and write, #13680's CRLF truncate)
const CHUNKS = ["A", "B", "C", "X", "Y", "Z", "\\r\\n", "a\\r\\nb", "\\r"];
const SMALL = [1, 2, 3, 4, 5, 6];
// (9 MiB: above CPython's write buffer on any file system, so its result is the same on every host)
const LARGE = [1 << 20, 3 << 20, 9 << 20];

// [name, weight, emit(r, k, P)] : r draws, k a handle number, P a path literal
const OPS = [
  ["open", 20, (r, k, P) => `try:\n    H[${k}] = open(${P}, '${pick(r, MODES)}')\nexcept OSError:\n    pass`],
  ["write", 24, (r, k) => {
    const n = r() < 0.08 ? pick(r, LARGE) : pick(r, SMALL);
    const ch = pick(r, CHUNKS);
    // (n characters exactly, whatever the chunk's length; written through H[k], with no alias left to keep a dropped
    // writer alive)
    return `if ${k} in H and not H[${k}].closed:\n    H[${k}].write(('${ch}' * ${n})[:${n}].encode() if 'b' in H[${k}].mode else ('${ch}' * ${n})[:${n}])`;
  }],
  ["flush", 5, (r, k) => `if ${k} in H and not H[${k}].closed: H[${k}].flush()`],
  ["seek", 8, (r, k) => `if ${k} in H and not H[${k}].closed: H[${k}].seek(${pick(r, SEEKS)})`],
  ["truncate", 5, (r, k) => `if ${k} in H and not H[${k}].closed:\n    try:\n        H[${k}].truncate(${pick(r, TRUNCATES)})\n    except OSError:\n        pass`],
  ["handle-read", 3, (r, k) => `if ${k} in H and not H[${k}].closed and H[${k}].readable(): print(repr(H[${k}].read()))`],
  // (a partial read, then a truncate() with no size cuts where the read-ahead buffer is: #13680's review)
  // (from the start, so the read has data to read: a writer's own handle is at its end)
  ["handle-read-n", 3, (r, k) => `if ${k} in H and not H[${k}].closed and H[${k}].readable():\n    H[${k}].seek(0)\n    print(repr(H[${k}].read(${pick(r, ["1", "2", "5"])})))`],
  ["readline", 2, (r, k) => `if ${k} in H and not H[${k}].closed and H[${k}].readable():\n    H[${k}].seek(0)\n    print(repr(H[${k}].readline()))`],
  ["read-truncate", 2, (r, k) => `if ${k} in H and not H[${k}].closed and H[${k}].readable() and H[${k}].writable():\n    H[${k}].seek(0)\n    print(repr(H[${k}].read(${pick(r, ["1", "2", "5"])}) if ${r() < 0.7 ? "True" : "False"} else H[${k}].readline()), H[${k}].truncate())`],
  ["close", 5, (r, k) => `if ${k} in H and not H[${k}].closed: H[${k}].close()`],
  ["drop", 4, (r, k) => `if ${k} in H and 'a' not in H[${k}].mode: del H[${k}]`],
  ["reader", 8, (r, k, P) => `R(${P})`],
  ["dropped-writer", 3, (r, k, P) => pick(r, [`json.dump(${Math.floor(r() * 10)}, open(${P}, 'w'))`, `open(${P}, 'w').close()`, `open(${P}, 'w').write('')`, `print('a\\r\\nb\\r\\nend', end='', file=open(${P}, 'w'))`])],
  ["statement", 4, (r, k, P) => `open(${P}, 'w').write('${pick(r, ["S", "NEW", "LONGERTEXT"])}')`],
  ["with-writer", 4, (r, k, P) => `with open(${P}, 'w') as g: g.write('W')`],
  ["replace", 3, () => `try:\n    os.replace('q', 'p')\nexcept OSError:\n    pass`],
  ["rename", 3, () => `try:\n    os.rename('p', 'q')\nexcept OSError:\n    pass`],
  ["remove", 1, (r, k, P) => `try:\n    os.remove(${P})\nexcept OSError:\n    pass`],
];

function pick(r, xs) {
  return xs[Math.floor(r() * xs.length)];
}

const PRELUDE = `import os, sys, json
H = {}
def _held(p):
    if hasattr(sys, '_sagebrush_heap_used'):
        return '-'
    import gc, io
    try:
        st = os.stat(p)
    except OSError:
        st = None
    for o in gc.get_objects():
        if isinstance(o, (io.TextIOWrapper, io.BufferedWriter, io.BufferedRandom)) and not o.closed:
            try:
                if o.writable() and st is not None and (lambda f: (f.st_dev, f.st_ino))(os.fstat(o.fileno())) == (st.st_dev, st.st_ino):
                    return 'HELD'
            except Exception:
                pass
    return 'FREE'
def R(p):
    print(_held(p))
    try:
        print(repr(open(p).read()))
    except OSError:
        print('missing')`;

function program(seed) {
  const r = mulberry32(seed);
  const total = OPS.reduce((s, o) => s + o[1], 0);
  const lines = [PRELUDE];
  const n = 4 + Math.floor(r() * 13);
  for (let i = 0; i < n; i++) {
    const k = Math.floor(r() * 3);
    const P = r() < 0.5 ? "'p'" : "'q'";
    let x = r() * total, op = OPS[0];
    for (const o of OPS) {
      if ((x -= o[1]) < 0) {
        op = o;
        break;
      }
    }
    lines.push(op[2](r, k, P));
  }
  lines.push("for k in sorted(H):\n    if not H[k].closed: H[k].close()");
  return lines.join("\n") + "\n";
}

module.exports = { program, OPS: OPS.map(([name, weight]) => ({ name, weight })), MODES, SEEKS, TRUNCATES, mulberry32, pick, PRELUDE, CHUNKS, SMALL };

if (require.main === module) {
  const a = process.argv[2];
  if (a === "--ops") console.log(JSON.stringify(module.exports.OPS));
  else process.stdout.write(program(Number(a)));
}
