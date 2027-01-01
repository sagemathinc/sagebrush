// Messages between agents that wait (messages.ts), past what its list holds: each in a file of its own in <host>/messages/more,
// on disk before its sender hears that it's held. As those in the list go, these move into it, in the order they came: the list
// is written whole at each change, so it stays short, and a released version, which knows only the list, still reads all of it.
//   - Those from one agent to another keep their order: while one waits here, the next goes behind it, never into the list.
//   - In memory is only what's needed to choose one; its text is read from the disk as it moves.
//   - One that has moved is in the list, on disk, before its file is removed: found in both, it's the one in the list.
import { rmSync } from "node:fs";
import { join } from "node:path";
import { filesIn, openFolder, readState, type StateFormat, writeState } from "../state-file.ts";
import type { Held } from "./messages.ts";

/** what waits, list and files together: messages and bytes of one agent's, of all, and for one other computer */
export const WAIT = { each: 2000, all: 20_000, eachBytes: 32 << 20, allBytes: 256 << 20, share: 1 / 4 };
/** One of them. to: whom it's for (messages.ts toOf) */
export type Waiting = { file: string; id: string; from: string; to: string; chat: string; host?: string; at: number; expires?: number; notBefore?: number; key: string; bytes: number; /** its file is still to be removed */ gone?: true };
// (release/own.ts knows its files by this name too)
const NAME = /^(\d{12})\.json$/;

export function openMore(o: { dir: string; isHeld: (x: unknown) => boolean; toOf: (m: Held) => string; log: (s: string) => void }) {
  const FORMAT: StateFormat<Held | null> = {
    name: "a message that waits", version: 1, initial: () => null,
    check: (d: any) => { if (!o.isHeld(d) || typeof d.sent !== "string") throw new Error("not a message that waits"); return d as Held; },
  };
  let all: Waiting[] = [], seq = 0, bytes = 0;
  const of = (file: string, m: Held): Waiting => ({ file, id: m.id, from: m.fromConversation, to: o.toOf(m), chat: m.toConversation, ...(m.host ? { host: m.host } : {}), at: m.at, ...(m.expires !== undefined ? { expires: m.expires } : {}), ...(m.notBefore !== undefined ? { notBefore: m.notBefore } : {}), key: m.sent!, bytes: Buffer.byteLength(m.text) });
  openFolder(o.dir, o.log);
  for (const file of filesIn(o.dir).sort()) {
    const n = NAME.exec(file);
    if (!n) continue;
    seq = Math.max(seq, Number(n[1]));
    // (one that can't be read stays on the disk as it is, and out of the way)
    try { const m = readState(join(o.dir, file), FORMAT); if (m) { const w = of(file, m); all.push(w); bytes += w.bytes; } } catch (e) { o.log(`[messages] ${(e as Error).message}`); }
  }
  /** One that couldn't be removed is over all the same, and tried again. */
  const unlink = (l: Waiting[]) => {
    const failed = new Set<Waiting>();
    for (const w of l) {
      if (!w.gone) { w.gone = true; bytes -= w.bytes; }
      try { rmSync(join(o.dir, w.file), { force: true }); } catch (e) { failed.add(w); o.log(`[messages] ${w.file} is still to be removed: ${(e as Error).message}`); }
    }
    const done = new Set(l.filter((w) => !failed.has(w)));
    if (done.size) all = all.filter((w) => !done.has(w));
  };
  const here = () => all.filter((w) => !w.gone);
  return {
    here, size: () => here().length, bytes: () => bytes,
    find: (f: (w: Waiting) => boolean) => all.find((w) => !w.gone && f(w)),
    /** Kept, on disk; throws if it couldn't be. m.sent is set. */
    add(m: Held) {
      const file = `${String(seq + 1).padStart(12, "0")}.json`;
      writeState(join(o.dir, file), FORMAT, m);
      seq++;
      const w = of(file, m); all.push(w); bytes += w.bytes;
    },
    /** Its message; null: it can't be read, or it isn't the one it was, and nobody gets it. */
    read(w: Waiting): Held | null {
      try { const m = readState(join(o.dir, w.file), FORMAT); if (m && m.id === w.id && m.fromConversation === w.from && o.toOf(m) === w.to) return m; o.log(`[messages] ${w.file} isn't what it was: left as it is`); } catch (e) { o.log(`[messages] ${(e as Error).message}`); }
      return null;
    },
    remove: unlink,
    /** …out of the way, its file left as it is */
    leave(w: Waiting) { if (!w.gone) bytes -= w.bytes; all = all.filter((x) => x !== w); },
    /** what couldn't be removed before */
    tidy() { const l = all.filter((w) => w.gone); if (l.length) unlink(l); },
  };
}
