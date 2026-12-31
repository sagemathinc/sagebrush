// What the person's windows are told as their chats go on. As ever, for a page that asks for nothing else: the whole list
// at each change (chat.list), and every event of every chat (chat.event). With many chats at work that is nearly all a
// host sends, and a page has no use for most of it. So a window may ask for less, each for itself:
//   - chat.list {changes: true}: the list once, with its number n, and from then on what changed in it: chat.changed {n,
//     chats, gone, archived?}: the rows that are new or not as they were, whole, the ids of those that are gone, and all
//     the archived ones if those aren't as they were (each has a marked row in chats too, chat.ts listed). Its n is one more
//     than the last; one that finds another there has missed something, and asks for the list again.
//   - chat.follow {conversations}: from then on it's told these chats' events, and of the others only what may call the
//     person, or shows that they were there (forPerson): a page can tell them of a chat that isn't open in it.
import { brief } from "./chat-end.ts";
import type { LogEvent } from "./log.ts";

type Row = { id: string; lastReply?: string };
/** The list, and the archived ones beside it (verbs/chat.ts listed). */
type List = { chats: Row[]; archived?: Row[] };
type Window = { id?: string; onClose?(f: () => void): unknown };
type Note = { method: string; params: unknown };
type Told = { method: string; params: List };
/** Something for each of the person's windows, by its connection's id (transport.ts), and whether it is a page or an app of theirs, not a
 *  program; null: nothing for that one. */
type Each = (make: (window: string, page?: boolean) => Note | null) => void;

/** The list for a program, which an agent can run: without what other agents wrote last. */
export const withoutReplies = <T extends List>(l: T): T => ({ ...l, chats: l.chats.map(({ lastReply: _, ...c }) => c) });
/** One note for all, as each may have it. */
const fits = (note: Told | null) => { let bare: Told | undefined; return (page?: boolean): Note | null => (page || !note ? note : (bare ??= { ...note, params: withoutReplies(note.params) })); };

/** What an agent says of its turn, that turn's end, and that the person wrote. */
const forPerson = ({ method, params }: LogEvent) => {
  const type = (params.event as { type?: unknown } | undefined)?.type;
  return method === "turn.event" ? type === "turn_meta" || type === "turn_finished" : method === "chat.message" && params.author === "person";
};

export class ListChanges {
  private n = 0;
  /** the rows as they were last told, by id, while a window takes the changes */
  private told = new Map<string, string>();
  /** …and the archived ones, all in one */
  private off = "";
  private takes = new Set<string>();
  private follows = new Map<string, { chats: ReadonlySet<string>; brief: boolean }>();
  constructor(private list: () => List, private each: Each) {}

  /** The list may have changed. */
  tell() {
    const all = this.list(), some = fits(this.changed(all)), whole = fits({ method: "chat.list", params: all });
    this.each((w, page) => (this.takes.has(w) ? some : whole)(page));
  }

  /** The list for a window that takes the changes from now on, and its number. (What is new in it goes to the others that
   *  take them first: the next change is counted from here for all.) */
  take(w: Window, page = false): List & { n?: number } {
    const all = this.list(), its = page ? all : withoutReplies(all);
    if (w.id === undefined) return its;
    const id = w.id, some = this.changed(all, true), fit = fits(some);
    if (some) this.each((x, p) => (x !== id && this.takes.has(x) ? fit(p) : null));
    if (!this.takes.has(id)) { this.takes.add(id); w.onClose?.(() => { this.takes.delete(id); if (!this.takes.size) { this.told.clear(); this.off = ""; } }); }
    return { ...its, n: this.n };
  }

  /** The chats whose events a window is told from now on, in place of those it named before. `short`: each in short, as
   *  chat.events gives them with `brief`. */
  follow(w: Window, chats: readonly string[], short: boolean) {
    if (w.id === undefined) return;
    const id = w.id, was = this.follows.has(id);
    this.follows.set(id, { chats: new Set(chats), brief: short });
    if (!was) w.onClose?.(() => this.follows.delete(id));
  }

  /** Something happened in a chat. */
  happened(e: LogEvent) {
    const chat = String(e.params.conversation), whole: Note = { method: "chat.event", params: { event: e } };
    let short: Note | undefined;
    this.each((w) => {
      const f = this.follows.get(w);
      if (!f) return whole;
      if (!f.chats.has(chat)) return forPerson(e) ? whole : null;
      return f.brief ? (short ??= { method: "chat.event", params: { event: brief(e) } }) : whole;
    });
  }

  /** What isn't as it was last told; null: nothing (or nobody takes the changes: then nothing is kept for them). */
  private changed({ chats: all, archived }: List, taking = false): Told | null {
    if (!taking && !this.takes.size) return null;
    const now = new Map(all.map((c) => [c.id, JSON.stringify(c)]));
    const chats = all.filter((c) => this.told.get(c.id) !== now.get(c.id)), gone = [...this.told.keys()].filter((id) => !now.has(id));
    const off = JSON.stringify(archived ?? []), other = !!archived && off !== this.off;
    this.told = now; this.off = off;
    if (!chats.length && !gone.length && !other) return null;
    const params: List & { n: number; gone: string[] } = { n: ++this.n, chats, gone, ...(other ? { archived } : {}) };
    return { method: "chat.changed", params };
  }
}
