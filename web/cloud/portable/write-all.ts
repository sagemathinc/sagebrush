import { writeSync } from "node:fs";

/**
 * Every byte of `data` written to `fd`, or an error.  One write() may store only a part and say so by its count alone,
 * with no error: a disk with room for a part does that, and only the next write says it is full.
 */
export function writeAll(fd: number, data: Uint8Array | string): void {
  const b = typeof data === "string" ? new TextEncoder().encode(data) : data;
  for (let o = 0; o < b.byteLength; ) {
    const n = writeSync(fd, b, o, b.byteLength - o);
    if (n <= 0) throw Object.assign(new Error(`ENOSPC: ${o} of ${b.byteLength} bytes written, and no more accepted`), { code: "ENOSPC" });
    o += n;
  }
}
