// Random programs of file operations for test/file-fuzz.test.ts: open in every writing mode, small and large writes
// (9 MiB, above CPython's write buffer on any file system), flush, seeks, close, dropping a file, reader opens, write
// statements, `with` writers, os.replace, os.rename and os.remove, over two paths. A seeded generator (mulberry32), so the same seed is the same program on every host; the
// files a program leaves are compared with CPython 3.14.10's (test/file_fuzz.out).
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function fuzzProgram(seed: number): string {
  const r = mulberry32(seed);
  const int = (lo: number, hi: number) => lo + Math.floor(r() * (hi - lo + 1));
  const pick = <T>(xs: T[]): T => xs[Math.floor(r() * xs.length)];
  const L = ["import os", "H = {}"];
  const n = int(4, 14);
  for (let i = 0; i < n; i++) {
    const k = int(0, 2);
    const P = pick(["'p'", "'q'"]);
    const op = r();
    if (op < 0.22) {
      const m = pick(["w", "wb", "a", "ab", "r+", "rb+"]);
      L.push(`try:\n    H[${k}] = open(${P}, '${m}')\nexcept OSError:\n    pass`);
    } else if (op < 0.5) {
      const big = r() < 0.12;
      const count = big ? pick([1, 3, 9 << 20]) : int(1, 5);
      const ch = pick(["A", "B", "C", "X", "Y", "Z"]);
      L.push(`if ${k} in H and not H[${k}].closed:\n    h = H[${k}]\n    h.write(('${ch}' * ${count}).encode() if 'b' in h.mode else '${ch}' * ${count})`);
    } else if (op < 0.56) {
      L.push(`if ${k} in H and not H[${k}].closed: H[${k}].flush()`);
    } else if (op < 0.64) {
      L.push(`if ${k} in H and not H[${k}].closed: H[${k}].seek(${pick(["0", "0, 2", "1"])})`);
    } else if (op < 0.7) {
      L.push(`if ${k} in H and not H[${k}].closed: H[${k}].close()`);
    } else if (op < 0.75) {
      L.push(`if ${k} in H and 'a' not in H[${k}].mode: del H[${k}]`);
    } else if (op < 0.82) {
      L.push(`try:\n    open(${P}).close()\nexcept OSError:\n    pass`);
    } else if (op < 0.88) {
      L.push(`open(${P}, 'w').write('${pick(["S", "NEW", "LONGERTEXT"])}')`);
    } else if (op < 0.92) {
      L.push(`with open(${P}, 'w') as g: g.write('W')`);
    } else if (op < 0.95) {
      L.push(`try:\n    os.replace('q', 'p')\nexcept OSError:\n    pass`);
    } else if (op < 0.98) {
      L.push(`try:\n    os.rename('p', 'q')\nexcept OSError:\n    pass`);
    } else {
      L.push(`try:\n    os.remove(${P})\nexcept OSError:\n    pass`);
    }
  }
  L.push("for k in sorted(H):\n    if not H[k].closed: H[k].close()");
  return L.join("\n") + "\n";
}

// (what a program left in its directory: each file's name, size and SHA-1 prefix, in name order)
export function listing(dir: string): string {
  const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
  return fs.readdirSync(dir).sort().map((f: string) => {
    const b = fs.readFileSync(path.join(dir, f));
    return `${f}=${b.length}:${crypto.createHash("sha1").update(b).digest("hex").slice(0, 8)}`;
  }).join(";");
}
