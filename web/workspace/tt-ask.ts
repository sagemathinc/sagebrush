// A file's versions in every browser, asked for by whatever page shows its TimeTravel (a notebook's, a board's, the LaTeX
// editor's frame) and answered by a page of this browser that has the file's place open (the Agents page: My files, the
// hosts). Over a channel of this site's own pages, by the history's key in this browser: a page that has the place says so
// at once, and then what is there, or why not. Nobody there: no answer.
import type { LogFiles } from "./tt-logs.ts";
import { everywhereOn } from "./tt-on.ts";
import { NotNow, type TtFile, type TtPlace } from "./tt-store.ts";

type Msg =
  | { t: "ask"; id: string; key: string }
  /** `by` has the file's place, or it is no file of a place of its */
  | { t: "here"; id: string; by: string } | { t: "none"; id: string }
  | { t: "read"; id: string; key: string; by: string }
  | { t: "got"; id: string; files: LogFiles | null; name: string }
  | { t: "not"; id: string; why: string }
  /** another browser's versions may have come */
  | { t: "news" }
  /** the place is closed: signed out, or another account in. What was shown of it goes */
  | { t: "closed"; name: string };
const NAME = "sagebrush-timetravel";
export const ASK = { hereMs: 1_500, gotMs: 60_000 };

/** Answers for one place. `fileOf`: the place's file whose history has this key here. `shut`: what pages show of it goes;
 *  `off`: that too, and nothing is answered any more. */
export function answer(place: TtPlace, fileOf: (key: string) => Promise<TtFile | null> | TtFile | null): { shut(): void; off(): void } {
  if (typeof BroadcastChannel !== "function") return { shut() {}, off() {} };
  const ch = new BroadcastChannel(NAME), by = Math.random().toString(36).slice(2), say = (m: Msg) => { try { ch.postMessage(m); } catch {} };
  ch.onmessage = async (ev) => {
    const m = ev.data as Msg;
    if (m?.t !== "ask" && !(m?.t === "read" && m.by === by)) return;
    try {
      const file = await fileOf(m.key);
      if (m.t === "ask" || !file) return say(file ? { t: "here", id: m.id, by } : { t: "none", id: m.id });
      say({ t: "got", id: m.id, files: await place.read(file), name: place.id });
    } catch (e) { say({ t: "not", id: m.id, why: e instanceof NotNow ? e.why : (console.warn("history:", e), "error") }); }
  };
  const unwatch = place.watch?.(() => say({ t: "news" })), shut = () => say({ t: "closed", name: place.id });
  return { shut, off() { unwatch?.(); shut(); ch.close(); } };
}

/** What a history's place has of it: `files` null, nothing yet; `why`: it can't be known now ("nobody": no page of this browser
 *  has places open; "none": those that have don't know this file). */
export type Asked = { files: LogFiles | null; name: string } | { why: string };
export function ask(key: string): Promise<Asked> {
  if (!everywhereOn()) return Promise.resolve({ why: "none" });
  if (typeof BroadcastChannel !== "function") return Promise.resolve({ why: "nobody" });
  const ch = new BroadcastChannel(NAME), id = Math.random().toString(36).slice(2);
  return new Promise<Asked>((ok) => {
    let why = "nobody", asked = false;
    const say = (m: Msg) => ch.postMessage(m), wait = (ms: number) => setTimeout(() => ok({ why }), ms);
    let t = wait(ASK.hereMs);
    ch.onmessage = (ev) => {
      const m = ev.data as Msg;
      if (!("id" in m) || m.id !== id) return;
      if (m.t === "none") { if (why === "nobody") why = "none"; }
      // (one of the pages that have it is enough: the first)
      else if (m.t === "here" && !asked) { asked = true; why = "later"; clearTimeout(t); t = wait(ASK.gotMs); say({ t: "read", id, key, by: m.by }); }
      else if (m.t === "got") ok({ files: m.files, name: m.name });
      else if (m.t === "not") ok({ why: m.why });
    };
    say({ t: "ask", id, key });
  }).finally(() => ch.close());
}
/** Told when there may be more, and when a place is closed (its name). Returns off(). */
export function onNews(f: (closed: string | null) => void): () => void {
  if (typeof BroadcastChannel !== "function") return () => {};
  const ch = new BroadcastChannel(NAME);
  ch.onmessage = (ev) => { const m = ev.data as Msg; if (m?.t === "news") f(null); else if (m?.t === "closed") f(m.name); };
  return () => ch.close();
}
