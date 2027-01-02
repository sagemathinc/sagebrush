// The messages of programs (from-program.ts) that can't be given yet: more came in a minute than are given, or their agent
// has many waiting already. Each is a file of its own in <host>/programs, on disk before the program is told it's taken, and
// removed once the wake it became is on disk (watches.ts wakeSaved, under the same key: a stop in between gives it once).
//   - Those for one agent keep their order; those that begin no turn have one of their own, and the others don't wait behind them. The agents take turns, so that many for one don't keep another's waiting.
//   - One whose agent is gone goes with it.
import { randomBytes } from "node:crypto";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { filesIn, openFolder, readState, type StateFormat, writeState } from "../state-file.ts";

/** What a program sent, as it's kept: its own words, never a line made of them, which is made as it's given. */
export type Waiting = { chat: string; key: string; at: number; from: string; text: string; /** it begins no turn */ low?: true };
const NAME = /^(\d{12})\.json$/;
const FORMAT: StateFormat<Waiting | null> = {
  name: "a program's message that waits", version: 1, initial: () => null,
  check: (d: any) => {
    if (!d || !["chat", "key", "from", "text"].every((k) => typeof d[k] === "string" && d[k]) || !Number.isFinite(d.at) || d.low !== undefined && d.low !== true) throw new Error("not a program's message");
    return d as Waiting;
  },
};
type In = { file: string; chat: string; key: string; at: number; low: boolean; /** given: its file is still to be removed */ gone?: true };
export type ProgramQueue = ReturnType<typeof openProgramQueue>;

export function openProgramQueue(o: {
  dir: string;
  log?: (s: string) => void;
}) {
  const log = o.log ?? (() => {}), all: In[] = [];
  let seq = 0, turn = "";
  openFolder(o.dir, log);
  for (const file of filesIn(o.dir).sort()) {
    const n = NAME.exec(file);
    if (!n) continue;
    seq = Math.max(seq, Number(n[1]));
    try { const w = readState(join(o.dir, file), FORMAT); if (w) all.push({ file, chat: w.chat, key: w.key, at: w.at, low: !!w.low }); } catch (e) { log(`[messages] ${(e as Error).message}`); }
  }
  const here = () => all.filter((x) => !x.gone);
  const remove = (x: In) => {
    x.gone = true;
    try { rmSync(join(o.dir, x.file), { force: true }); all.splice(all.indexOf(x), 1); } catch (e) { log(`[messages] ${x.file} is still to be removed: ${(e as Error).message}`); }
  };
  return {
    /** How many wait for an agent, of those that begin no turn (`low`) or of the others; for all. */
    of: (chat: string, low = false) => here().filter((x) => x.chat === chat && x.low === low).length,
    size: () => here().length,
    has: (chat: string, key: string) => here().some((x) => x.chat === chat && x.key === key),
    /** What waits, by agent: how many, and since when. */
    view(): { conversation: string; n: number; oldest: number }[] {
      const by = new Map<string, { conversation: string; n: number; oldest: number }>();
      for (const x of here()) { const v = by.get(x.chat) ?? { conversation: x.chat, n: 0, oldest: x.at }; v.n++; v.oldest = Math.min(v.oldest, x.at); by.set(x.chat, v); }
      return [...by.values()];
    },
    /** Kept, on disk; false: it couldn't be written. */
    add(w: Waiting): boolean {
      const file = `${String(seq + 1).padStart(12, "0")}.json`;
      try { writeState(join(o.dir, file), FORMAT, w); } catch (e) { log(`[messages] a program's message couldn't be kept: ${(e as Error).message}`); return false; }
      seq++;
      all.push({ file, chat: w.chat, key: w.key, at: w.at, low: !!w.low });
      return true;
    },
    /** Gives what can be given now, an agent at a time. there: whether the agent is still here; room: whether one more may
     *  go to it; give: false if it couldn't be, and all wait on. */
    pump(p: { there(chat: string): boolean; room(chat: string, low: boolean): boolean; give(w: Waiting): boolean }) {
      for (const x of all.filter((x) => x.gone || !p.there(x.chat))) remove(x);
      const lane = (x: In) => `${x.chat}${x.low ? " low" : ""}`, chats = [...new Set(here().map(lane))];
      // (from the one after the last that was given something)
      const from = chats.indexOf(turn) + 1;
      let l = [...chats.slice(from), ...chats.slice(0, from)];
      while (l.length) l = l.filter((its) => {
        const x = here().find((x) => lane(x) === its);
        if (!x || !p.room(x.chat, x.low)) return false;
        let w: Waiting | null;
        // (one that can't be read stays on the disk as it is, and out of the way)
        try { w = readState(join(o.dir, x.file), FORMAT); } catch (e) { log(`[messages] ${(e as Error).message}`); all.splice(all.indexOf(x), 1); return true; }
        // (whose file is gone was taken away by hand; one that names another agent than it did isn't given)
        if (!w || w.chat !== x.chat || w.key !== x.key || !!w.low !== x.low) { all.splice(all.indexOf(x), 1); return true; }
        if (!p.give(w)) return false;
        turn = its;
        remove(x);
        return true;
      });
    },
  };
}
