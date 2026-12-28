// A file's versions in every browser, asked for by whatever page shows its TimeTravel (a notebook's, a board's, the LaTeX
// editor's frame) and answered by a page of this browser that has the file's place open (the Agents page: My files, the
// hosts). Over a channel of this site's own pages, by the history's key in this browser: a page that has the place says so
// at once, and then what is there, or why not. Nobody there: no answer.
import type { LogFiles } from "./tt-logs.ts";
import { everywhereOn } from "./tt-on.ts";
import type { Listed, Opened } from "./tt-snap.ts";
import { Changed, NotNow, openedOf, type TtFile, type TtPlace } from "./tt-store.ts";

type Msg =
  | { t: "ask"; id: string; key: string }
  /** `by` has the file's place, or it is no file of a place of its */
  | { t: "here"; id: string; by: string } | { t: "none"; id: string }
  /** `listed`: its files by name will do (a page that doesn't know this gives them all) */
  | { t: "read"; id: string; key: string; by: string; listed?: true }
  | { t: "got"; id: string; files: LogFiles | null; name: string; list?: { parts: Listed[]; snaps: Listed[] } }
  /** …and those that are needed then */
  | { t: "get"; id: string; key: string; by: string; names: string[] }
  | { t: "not"; id: string; why: string }
  /** another browser's versions may have come */
  | { t: "news" }
  /** the place is closed: signed out, or another account in. What was shown of it goes */
  | { t: "closed"; name: string; by: string };
const NAME = "sagebrush-timetravel";
export const ASK = { hereMs: 1_500, gotMs: 60_000 };
/** How many histories a page has open for others at once: names and sizes only. */
const OPEN = 20;

/** Answers for one place. `fileOf`: the place's file whose history has this key here. `shut`: what pages show of it goes;
 *  `off`: that too, and nothing is answered any more. */
export function answer(place: TtPlace, fileOf: (key: string) => Promise<TtFile | null> | TtFile | null): { shut(): void; off(): void } {
  if (typeof BroadcastChannel !== "function") return { shut() {}, off() {} };
  const ch = new BroadcastChannel(NAME), by = Math.random().toString(36).slice(2), say = (m: Msg) => { try { ch.postMessage(m); } catch {} };
  // (those opened last, as they were then)
  const open = new Map<string, Opened>();
  let generation = 0;
  ch.onmessage = async (ev) => {
    const m = ev.data as Msg;
    if (m?.t !== "ask" && !((m?.t === "read" || m?.t === "get") && m.by === by)) return;
    const when = generation, reply = (m: Msg) => { if (when === generation) say(m); };
    try {
      const file = await fileOf(m.key);
      if (when !== generation) return;
      if (m.t === "ask" || !file) return say(file ? { t: "here", id: m.id, by } : { t: "none", id: m.id });
      if (m.t === "get") {
        const o = open.get(m.key);
        if (!o) throw new Changed();
        return reply({ t: "got", id: m.id, files: await o.get(m.names), name: place.id });
      }
      if (m.listed && place.open) {
        const o = await place.open(file);
        if (when !== generation) return;
        open.delete(m.key);
        if (o) open.set(m.key, o);
        if (open.size > OPEN) open.delete(open.keys().next().value!);
        return reply({ t: "got", id: m.id, files: null, name: place.id, ...(o ? { list: { parts: o.parts, snaps: o.snaps } } : {}) });
      }
      reply({ t: "got", id: m.id, files: await place.read(file), name: place.id });
    } catch (e) { reply({ t: "not", id: m.id, why: e instanceof Changed ? "changed" : e instanceof NotNow ? e.why : (console.warn("history:", e), "error") }); }
  };
  const unwatch = place.watch?.(() => say({ t: "news" })), shut = () => { generation++; open.clear(); say({ t: "closed", name: place.id, by }); };
  return { shut, off() { unwatch?.(); shut(); ch.close(); } };
}

/** What a history's place has of it: `files` null, nothing yet; `why`: it can't be known now ("nobody": no page of this browser
 *  has places open; "none": those that have don't know this file). */
export type Asked = { files: LogFiles | null; name: string } | { why: string };
/** …to be read from its end: `opened` null, nothing yet. */
export type AskedOpen = { opened: Opened | null; name: string } | { why: string };
export async function askOpen(key: string): Promise<AskedOpen> {
  let from = "";
  const a = await ask(key, { listed: (by) => { from = by; } });
  if ("why" in a) return a;
  if (!a.list) return { opened: a.files && openedOf(a.files), name: a.name };
  return { name: a.name, opened: { ...a.list, async get(names) {
    if (!names.length) return new Map();
    const b = await ask(key, { by: from, names });
    if ("why" in b) throw b.why === "changed" ? new Changed() : new NotNow(b.why === "gone" ? "gone" : "later");
    return b.files ?? new Map();
  } } };
}
/** `listed`: told which page answers, which is then asked (`by`) for files by their names. */
export function ask(key: string, o: { listed?(by: string): void; by?: string; names?: string[] } = {}): Promise<{ files: LogFiles | null; name: string; list?: { parts: Listed[]; snaps: Listed[] } } | { why: string }> {
  if (!everywhereOn()) return Promise.resolve({ why: "none" });
  if (typeof BroadcastChannel !== "function") return Promise.resolve({ why: "nobody" });
  const ch = new BroadcastChannel(NAME), id = Math.random().toString(36).slice(2);
  return new Promise<{ files: LogFiles | null; name: string; list?: { parts: Listed[]; snaps: Listed[] } } | { why: string }>((ok) => {
    let why = "nobody", by = o.by;
    const say = (m: Msg) => ch.postMessage(m), wait = (ms: number) => setTimeout(() => ok({ why }), ms);
    let t = wait(ASK.hereMs);
    ch.onmessage = (ev) => {
      const m = ev.data as Msg;
      // A place can close before its first reply has told the panel its name.
      if (m.t === "closed" && by && m.by === by) return ok({ why: "gone" });
      if (!("id" in m) || m.id !== id) return;
      if (m.t === "none") { if (why === "nobody") why = "none"; }
      // (one of the pages that have it is enough: the first)
      else if (m.t === "here" && !by) { by = m.by; why = "later"; clearTimeout(t); t = wait(ASK.gotMs); o.listed?.(m.by); say({ t: "read", id, key, by: m.by, ...(o.listed ? { listed: true as const } : {}) }); }
      else if (m.t === "got") ok({ files: m.files, name: m.name, ...(m.list ? { list: m.list } : {}) });
      else if (m.t === "not") ok({ why: m.why });
    };
    if (o.by !== undefined) { clearTimeout(t); why = "later"; t = wait(ASK.gotMs); say({ t: "get", id, key, by: o.by, names: o.names ?? [] }); } else say({ t: "ask", id, key });
  }).finally(() => ch.close());
}
/** Told when there may be more, and when a place is closed (its name). Returns off(). */
export function onNews(f: (closed: string | null) => void): () => void {
  if (typeof BroadcastChannel !== "function") return () => {};
  const ch = new BroadcastChannel(NAME);
  ch.onmessage = (ev) => { const m = ev.data as Msg; if (m?.t === "news") f(null); else if (m?.t === "closed") f(m.name); };
  return () => ch.close();
}
