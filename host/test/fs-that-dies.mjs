// node:fs, as the host's own files import it in a suite that kills a host, or the program of an agent outside, at any step (one-that-dies.mjs): each call that
// changes something on the disk, and each thing it says to the other side, is one step. At the step it's told, the
// process is killed: just before it, or half way through a write. And a disk that's full, while `full` is so.
import * as fs from "node:fs";
export * from "node:fs";
export { default } from "node:fs";

export const S = { step: 0, at: 0, half: false, full: false, paths: /./, /** told of each step, before it */ tell: null, /** there's no room for folders of such a name, though there is for a line more in a file */ noFolders: null };
/** how much of each file is on the disk itself, by its last fsync; and the names of those open now */
export const whole = new Map(); const names = new Map();
const fds = new Map(), die = () => { process.kill(process.pid, "SIGKILL"); for (;;) Bun.sleepSync(1000); };
export function step(partly) { if (!S.at) return; S.step++; S.tell?.(S.step); if (S.step === S.at) { if (S.half) partly?.(); die(); } }
const mine = (p) => S.paths.test(String(p)), full = () => { if (S.full) throw Object.assign(new Error("ENOSPC: no space left on device, write"), { code: "ENOSPC" }); };
export function openSync(p, flags, ...r) {
  const makes = typeof flags === "string" ? /[wa]/.test(flags) : !!(flags & fs.constants.O_CREAT);
  if (makes && mine(p)) { full(); step(); }
  const fd = fs.openSync(p, flags, ...r);
  if (makes && mine(p)) fds.set(fd, 1); else fds.delete(fd);
  if (mine(p)) names.set(fd, String(p)); else names.delete(fd);
  return fd;
}
export function writeSync(fd, data, ...r) { if (fds.has(fd)) { full(); const b = Buffer.from(data); step(() => fs.writeSync(fd, b.subarray(r[0] ?? 0, (r[0] ?? 0) + (b.length >> 1)))); } return fs.writeSync(fd, data, ...r); }
export function appendFileSync(p, data, o) { if (mine(p)) { full(); step(() => { const b = Buffer.from(data); fs.appendFileSync(p, b.subarray(0, b.length >> 1), o); }); } return fs.appendFileSync(p, data, o); }
export function writeFileSync(p, data, o) { if (mine(p)) { full(); step(() => { const b = Buffer.from(data); fs.writeFileSync(p, b.subarray(0, b.length >> 1), o); }); } whole.delete(String(p)); return fs.writeFileSync(p, data, o); }
export function mkdirSync(p, ...r) { if (S.noFolders?.test(String(p))) throw Object.assign(new Error("ENOSPC: no space left on device, mkdir"), { code: "ENOSPC" }); if (mine(p) && !fs.existsSync(p)) { full(); step(); } return fs.mkdirSync(p, ...r); }
export function fsyncSync(fd) { fs.fsyncSync(fd); const p = names.get(fd); if (p !== undefined) whole.set(p, fs.fstatSync(fd).size); }
export function renameSync(a, b) { if (mine(b)) step(); fs.renameSync(a, b); if (whole.has(String(a))) { whole.set(String(b), whole.get(String(a))); whole.delete(String(a)); } else whole.delete(String(b)); }
export function unlinkSync(p) { if (mine(p)) step(); return fs.unlinkSync(p); }
export function rmSync(p, ...r) { if (mine(p) && fs.existsSync(p)) step(); return fs.rmSync(p, ...r); }
