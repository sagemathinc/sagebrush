// The lines of each chat's turns (web/workspace/agent-chat/turn-lines.ts), for chat.turns: how many there are and how many
// are unread, without a page having to load the chat.
//   - The log (log.ts) is the only truth. What's kept beside it (turns.json, in the chat's own folder) is there so that a
//     start needn't read long logs again: one that's missing, damaged, another log's, or another version of the host's is
//     made again from the log.
//   - Numbers and ids only: nothing of what was said.
//   - A chat is read when it's first asked about, in slices with the host's other work between them, one chat at a time. An
//     answer waits a moment for it and else says that it's still being read.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { type TurnLine, TurnLines, type TurnState } from "../../../web/workspace/agent-chat/turn-lines.ts";
import { writeFileAtomic } from "../state-file.ts";
import type { ConversationLog, LogEvent } from "./log.ts";

/** chats held in memory at most; the others are read from their files again */
const HELD = 200;
const SLICE_EVENTS = 500, SLICE_BYTES = 4 << 20, REST_MS = 2, SAVE_MS = 60_000, WAIT_MS = 800;

type Held = { l: ConversationLog; t: TurnLines; /** when its last event was */ at: number; lines: TurnLine[] | null; /** its file is behind by a turn or more */ behind: boolean };
export type TurnsAnswer = { lines: Map<string, TurnLine[]>; /** still being read: ask again */ reading: string[]; /** whose log can't be read */ unread: string[] };

export class TurnBook {
  /** the one used last comes last */
  private held = new Map<string, Held>();
  private queue: string[] = [];
  private now: { id: string; gone: boolean } | null = null;
  private bad = new Set<string>();
  private heard: (() => void)[] = [];
  private timer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;

  constructor(private o: { get: (id: string) => ConversationLog | null; version: string; log?: (s: string) => void; saveMs?: number }) {}

  /** The lines of these chats: those that are ready within `wait` ms. One that isn't here is in none of the lists. */
  async ask(ids: readonly string[], wait = WAIT_MS): Promise<TurnsAnswer> {
    const until = performance.now() + wait, open = () => ids.filter((id) => !this.of(id) && !this.bad.has(id) && this.o.get(id));
    for (const id of open()) if (this.now?.id !== id && !this.queue.includes(id)) this.queue.push(id);
    void this.work();
    const lines = new Map<string, TurnLine[]>();
    const take = () => { for (const id of ids) { const h = this.of(id); if (h && !lines.has(id)) { this.held.delete(id); this.held.set(id, h); lines.set(id, (h.lines ??= h.t.lines())); } } };
    // (taken as they come: with more chats than are held, the first are let go before the last are read)
    for (take(); open().some((id) => !lines.has(id)) && !this.stopped; take()) {
      const left = until - performance.now();
      if (left <= 0) break;
      await new Promise<void>((r) => { const t = setTimeout(r, left); this.heard.push(() => { clearTimeout(t); r(); }); });
    }
    return { lines, reading: open().filter((id) => !lines.has(id)), unread: ids.filter((id) => this.bad.has(id)) };
  }

  /** (one that was taken out of the host's chats and is back has a log opened anew: read again) */
  private of(id: string): Held | undefined { const h = this.held.get(id); return h && h.l === this.o.get(id) ? h : undefined; }

  /** An event, as it's logged (chats.ts onEvent). One of a chat that's being read is in its log already. */
  added(e: LogEvent) {
    const id = String(e.params.conversation), h = this.held.get(id);
    if (!h) return;
    h.t.add(e); h.at = e.t; h.lines = null;
    if ((e.params.event as { type?: unknown } | undefined)?.type === "turn_finished") this.fallsBehind(h);
  }
  /** A chat was removed (its folder, with its file, is aside already). */
  removed(id: string) {
    this.held.delete(id); this.bad.delete(id);
    this.queue = this.queue.filter((x) => x !== id);
    if (this.now?.id === id) this.now.gone = true;
  }
  stop() {
    if (this.stopped) return;
    this.stopped = true;
    if (this.timer) clearTimeout(this.timer);
    this.save();
    this.tell();
  }

  private tell() { for (const f of this.heard.splice(0)) f(); }
  private async work() {
    if (this.now) return;
    for (let id; !this.stopped && (id = this.queue.shift());) {
      const now = (this.now = { id, gone: false });
      try { await this.read(id, now); }
      catch (e) { if (!now.gone) { this.bad.add(id); this.o.log?.(`[turns] a chat's turns aren't counted: ${(e as Error).message}`); } }
      this.now = null;
      this.tell();
    }
  }
  private async read(id: string, now: { gone: boolean }) {
    const l = this.o.get(id);
    if (!l) return;
    const was = this.kept(l), t = new TurnLines(was?.state), from = t.last;
    let at = was?.at ?? 0;
    for (let es; (es = l.after(t.last, SLICE_EVENTS, SLICE_BYTES)).length;) {
      for (const e of es) t.add(e);
      at = es.at(-1)!.t;
      await new Promise<void>((r) => setTimeout(r, REST_MS));
      if (now.gone || this.stopped) return;
    }
    // (nothing is waited for from here on: the next event finds it held)
    const h: Held = { l, t, at, lines: null, behind: false };
    this.held.set(id, h);
    // (a long reading isn't done twice, whatever comes)
    if (t.last - from >= SLICE_EVENTS) this.write(h);
    for (const [old, x] of this.held) { if (this.held.size <= HELD) break; if (x.behind) this.write(x); this.held.delete(old); }
  }

  // ---- its file
  private file = (l: ConversationLog) => join(l.dir, "turns.json");
  private kept(l: ConversationLog): { state: TurnState; at: number } | undefined {
    try {
      const f = JSON.parse(readFileSync(this.file(l), "utf8")) as { by?: unknown; created?: unknown; at?: unknown; state?: TurnState }, s = f.state;
      if (f.by !== this.o.version || f.created !== l.meta.created || !s || !Number.isSafeInteger(s.last) || s.last > l.last || !Array.isArray(s.entries) || !s.seqs || typeof s.seqs !== "object") return undefined;
      // (a power cut can cost the log its last events, whose numbers others have by now: this file must be of these)
      if (s.last && l.pick([s.last])[0].t !== f.at) return undefined;
      return { state: s, at: Number(f.at) };
    } catch {}
    return undefined;
  }
  private fallsBehind(h: Held) {
    h.behind = true;
    if (this.stopped || this.timer) return;
    this.timer = setTimeout(() => { this.timer = null; this.save(); }, this.o.saveMs ?? SAVE_MS);
    this.timer.unref?.();
  }
  private save() { for (const h of this.held.values()) if (h.behind) this.write(h); }
  private write(h: Held) {
    h.behind = false;
    // (one that can't be written is made from the log after the next start; a removed chat's stays gone)
    if (this.o.get(h.l.meta.id) === h.l) try { writeFileAtomic(this.file(h.l), JSON.stringify({ by: this.o.version, created: h.l.meta.created, at: h.at, state: h.t.state() })); } catch {}
  }
}
