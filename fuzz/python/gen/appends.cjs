"use strict";
// The appends domain of the Python differential fuzzer (fuzz/python/README.md): the files domain's machinery with
// append-mode handles drawn most (a, ab, a+, ab+), a file seeded with content (CRLF too) before they open, and what a
// handle reports between writes: tell(), read(n), read(), relative seeks, truncate() with and without a size. Added
// after #14313's reviews, each of which found the next append-mode position or truncation edge.
const { mulberry32, pick, PRELUDE, CHUNKS, SMALL } = require("./files.cjs");

const MODES = ["a", "ab", "a+", "ab+", "a", "ab", "a+", "ab+", "w", "r+", "rb+"];
// (relative seeks raise on a text file, as CPython's: caught and printed)
const SEEKS = ["0", "0, 2", "1", "2", "3", "7", "0, 1", "-1, 1", "-1, 2"];
const TRUNCATES = ["", "", "0", "1", "2", "3", "5", "-1"];
const SEEDS = ["b''", "b'xy'", "b'xy\\r\\nz'", "b'line\\r\\n'", "b'hello world'"];

const live = (k) => `${k} in H and not H[${k}].closed`;
const guard = (k, body) => `if ${live(k)}:\n    try:\n        ${body}\n    except Exception as e:\n        print(type(e).__name__)`;

const OPS = [
  ["seed", 4, (r, k, P) => `with open(${P}, 'wb') as g: g.write(${pick(r, SEEDS)})`],
  ["open", 14, (r, k, P) => `try:\n    H[${k}] = open(${P}, '${pick(r, MODES)}')\nexcept OSError:\n    pass`],
  ["write", 24, (r, k) => {
    const ch = pick(r, CHUNKS), n = pick(r, SMALL);
    return guard(k, `h = H[${k}]; h.write(('${ch}' * ${n}).encode() if 'b' in h.mode else '${ch}' * ${n})`);
  }],
  ["empty-write", 2, (r, k) => guard(k, `h = H[${k}]; h.write(b'' if 'b' in h.mode else '')`)],
  ["flush", 4, (r, k) => guard(k, `H[${k}].flush()`)],
  ["seek", 12, (r, k) => guard(k, `print(H[${k}].seek(${pick(r, SEEKS)}))`)],
  ["tell", 10, (r, k) => guard(k, `print(H[${k}].tell())`)],
  ["truncate", 8, (r, k) => guard(k, `print(H[${k}].truncate(${pick(r, TRUNCATES)}))`)],
  ["read", 6, (r, k) => guard(k, `print(repr(H[${k}].read()))`)],
  ["read-n", 5, (r, k) => guard(k, `print(repr(H[${k}].read(${pick(r, ["1", "2", "3"])})))`)],
  ["readline", 2, (r, k) => guard(k, `print(repr(H[${k}].readline()))`)],
  ["close", 5, (r, k) => `if ${live(k)}: H[${k}].close()`],
  ["reader", 6, (r, k, P) => `R(${P})`],
];

function program(seed) {
  const r = mulberry32(seed);
  const total = OPS.reduce((s, o) => s + o[1], 0);
  const lines = [PRELUDE];
  const n = 4 + Math.floor(r() * 13);
  for (let i = 0; i < n; i++) {
    const k = Math.floor(r() * 2);
    const P = r() < 0.75 ? "'p'" : "'q'";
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

module.exports = { program, OPS: OPS.map(([name, weight]) => ({ name, weight })), MODES, SEEKS, TRUNCATES };

if (require.main === module) {
  const a = process.argv[2];
  if (a === "--ops") console.log(JSON.stringify(module.exports.OPS));
  else process.stdout.write(program(Number(a)));
}
