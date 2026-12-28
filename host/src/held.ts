// The file whose lock this process holds (lock.ts): closing any descriptor of it, however it was opened, would let go of the
// lock. So whatever opens files by names it's given asks here first: a name outside the host's folder can lead to it (a hard
// link). Known by its device and number, not by a name.
import { statSync } from "node:fs";

const held = new Set<string>();
const idOf = (st: { dev: number; ino: number }) => `${st.dev}:${st.ino}`;
export const holds = (path: string) => { const id = idOf(statSync(path)); held.add(id); return () => { held.delete(id); }; };
export const isHeldFile = (st: { dev: number; ino: number }) => held.has(idOf(st));
/** …at `path` now, links followed. */
export function isHeldAt(path: string): boolean { if (!held.size) return false; try { return isHeldFile(statSync(path)); } catch { return false; } }
