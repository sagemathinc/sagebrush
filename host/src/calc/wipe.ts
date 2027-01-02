// A calculation's folder goes, whatever the code left in it: folders without rights, very deep ones, links, many names. No link is
// followed, and names are read as bytes, as one needn't be text: each folder is held open by what it is, and everything is reached from there, never by a whole path that could lead out.
import { randomBytes } from "node:crypto";
import { chmodSync, closeSync, constants, fstatSync, lstatSync, openSync, readdirSync, renameSync, rmdirSync, unlinkSync } from "node:fs";

const PATH_ONLY = 0o10000000, DEEP = 20;
const hold = (p: string | Buffer) => openSync(p, PATH_ONLY | constants.O_DIRECTORY | constants.O_NOFOLLOW), at = (fd: number) => `/proc/self/fd/${fd}`;
/** Removes this folder and what is in it. Throws if something of it can't go. Linux. */
export function wipe(folder: string): void {
  const top = hold(folder); let moved = 0; const own = `.deep-${randomBytes(12).toString("hex")}-`;
  const empty = (fd: number, depth: number) => {
    if (fstatSync(fd).uid !== process.getuid!()) throw new Error("a folder of somebody else's");
    chmodSync(at(fd), 0o700);
    // (again while something is there: what lay too deep comes up here)
    const list = () => readdirSync(at(fd), { encoding: "buffer" });
    for (let names = list(); names.length; names = depth ? [] : list()) for (const n of names) {
      const p = Buffer.concat([Buffer.from(`${at(fd)}/`), n]);
      if (!lstatSync(p).isDirectory()) { unlinkSync(p); continue; }
      const child = hold(p);
      try {
        if (depth >= DEEP) { chmodSync(at(child), 0o700); renameSync(p, `${at(top)}/${own}${moved++}`); continue; }
        empty(child, depth + 1);
      } finally { closeSync(child); }
      rmdirSync(p);
    }
  };
  try { empty(top, 0); } finally { closeSync(top); }
  rmdirSync(folder);
}
