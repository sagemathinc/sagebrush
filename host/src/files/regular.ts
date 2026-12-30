// A file read where an agent, or its program, names the path: never what isn't one (a pipe nobody writes to would hold
// the whole host, a device never ends), and never more than was asked for, whatever its size is said to be (a file of
// /proc says 0).
import { closeSync, constants, fstatSync, openSync, readSync } from "node:fs";

/** A file's bytes; null: it isn't a file, or has more than `max` bytes. Throws where it can't be opened or read. */
export function regularBytes(path: string, max: number): Buffer | null {
  // (opened without waiting, then looked at: what's at the path may change in between)
  const fd = openSync(path, constants.O_RDONLY | (constants.O_NONBLOCK ?? 0));
  try {
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > max) return null;
    const parts: Buffer[] = [];
    for (let had = 0, next = st.size + 1; ; next = 65_536) {
      const b = Buffer.allocUnsafe(Math.min(next, max + 1 - had)), n = readSync(fd, b, 0, b.length, null);
      if (!n) return Buffer.concat(parts);
      parts.push(b.subarray(0, n)); had += n;
      if (had > max) return null;
    }
  } finally { closeSync(fd); }
}
