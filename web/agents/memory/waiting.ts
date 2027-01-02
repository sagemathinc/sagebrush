// New in the Memory window: what agents wrote down that holds only once the person says so, as one line at the top, "12 new
// notes. Your agents say you said this.", and how many take the place of an older one, with a press that keeps them all and one that shows only them in the list.
//
// Nobody reads pages of notes to confirm that they said something, so the press doesn't ask for it. What holds:
// - it keeps exactly those the line counts as it's drawn, each by its version, and by the version of the older note it takes
//   the place of: what changed since is refused by its computer, and what came since isn't among them;
// - only the person's own press does it, never a script's;
// - Undo, where the computer can take it back. Not for one that took the place of a note that held.
// A kept note is never the yes that has to be given at the moment itself.
import { el, type Kid, plural, type Props } from "../window/window";
import { confirmAll, unconfirmAll } from "./bulk";
import { ending, type Ends, endsOf, EVERY, further, type Host, type Memory, type Note, waits } from "./data";

export type One = { h: Host; n: Note };
/** A note as the line counted it. */
type Counted = { id: string; version: number; further: boolean; /** it takes the place of one that holds */ over: boolean } & Ends;
/** What came of a press on one computer. back: what can be taken back there. */
type Came = { h: Host; did: number; not: number; unsure: boolean; back: { id: string; version: number }[] };
export type WaitingOptions = {
  memory: Memory; draw: () => void; busy: Set<string>; /** what was looked for goes, as only the new ones are shown */ clear: () => void;
  button: (label: string, key: string, run: (e: MouseEvent) => unknown, cls?: string, props?: Props) => HTMLButtonElement;
};
/** Whether it's told as the person's own words (else it's an agent's: a brief, a new version of another's note, a file's). */
export const told = (n: Note) => (n.kind === "decision" || n.kind === "profile") && !(n as Note & { imported?: boolean }).imported;
/** New, and its computer is there to keep it. (What was uploaded there has a line of its own: page/memory-uploads.ts.) Not
 *  one whose file its computer didn't write: that is said only where it's opened, so it's approved there, by itself. */
export const isNew = ({ h, n }: One) => h.on && !n.untrusted && !!waits(h, n) && (h.id === EVERY || !(n as Note & { imported?: boolean }).imported);

export function openWaiting(o: WaitingOptions) {
  const { memory } = o, KEEP = "keep all", UNDO = "undo kept";
  /** what came of the last press, by computer, and which press it was: an answer to one before, or from before the window
   *  was closed or somebody else was here, is dropped */
  let done: { undone: boolean; came: Came[] } | null = null, turn = 0;
  const there = (h: Host) => memory.get(h.id) === h;
  /** …asked only while it's still that one */
  const asks = (h: Host) => { const ask = memory.asks(h.id); return Object.assign(((...a) => (there(h) ? ask(...a) : Promise.resolve({ no: "gone" }))) as typeof ask, { oneConnection: true as const }); };
  /** (one press at a time, of either) */
  const atWork = () => o.busy.has(KEEP) || o.busy.has(UNDO);
  /** only the new ones are shown */
  let only = false;
  const words = (l: One[]) => {
    const n = l.length, said = l.filter((x) => told(x.n)).length, over = l.filter((x) => ending(x.h, x.n)).length;
    return [`${plural(n, "new note")}${said ? "" : " from your agents"}.`,
      said && `Your agents say you said ${said === n ? "this" : `${said.toLocaleString("en")} of them`}.`,
      over && (n === 1 ? "It takes the place of an older one." : `${over.toLocaleString("en")} ${over === 1 ? "takes the place of an older one" : "take the place of older ones"}.`)].filter(Boolean).join(" ");
  };
  /** `run` on each of those computers, and what came of it, said once all have answered. */
  async function press(key: string, undone: boolean, run: () => Promise<Came>[]) {
    if (atWork()) return;
    const mine = ++turn;
    o.busy.add(key); done = null; o.draw();
    try {
      const came = await Promise.all(run());
      // (what isn't done, or isn't known to be, is in the list as it is now)
      for (const x of came) if (there(x.h) && (x.not || x.unsure)) void memory.load(x.h.id);
      if (mine === turn) done = { undone, came };
    } finally { if (mine === turn) o.busy.delete(key); o.draw(); }
  }
  const keep = (l: Map<Host, Counted[]>) => press(KEEP, false, () => [...l].map(async ([h, its]) => {
    const ask = asks(h), x: Came = { h, did: 0, not: 0, unsure: false, back: [] }, over = new Set(its.filter((n) => n.over).map((n) => n.id));
    // (those an older computer can't keep are asked for by themselves, so that they don't hold up the rest)
    for (const part of [its.filter((n) => !n.further), its.filter((n) => n.further)]) {
      if (!part.length || !there(h)) continue;
      const r = await confirmAll(ask, part);
      x.did += r.confirmed;
      if (r.unsure) { x.unsure = true; x.not += r.refused; } else x.not += part.length - r.confirmed;
      x.back.push(...r.versions.filter((v) => !over.has(v.id)));
    }
    // (whether that computer can take it back, it says itself: asked with nothing)
    if (x.back.length) { const can = h.id !== EVERY && there(h) ? await ask("memory.unconfirm", {}) : null; if (!can || !("no" in can) || can.old || can.unsure || !can.said) x.back = []; }
    return x;
  }));
  /** `can`: those the button counted as it was drawn; the others aren't asked, and keep their Undo. */
  const undo = (l: Came[], can: Came[]) => press(UNDO, true, () => l.map(async (x) => {
    const { h, back } = x;
    if (!can.includes(x)) return { h, did: 0, not: 0, unsure: false, back };
    const r = await unconfirmAll(asks(h), back);
    return { h, did: r.back, not: r.refused + r.left.length, unsure: !!r.unsure, back: r.left };
  }));
  function outcome(d: NonNullable<typeof done>): Kid {
    const l = d.came.filter((x) => there(x.h)), sum = (f: (x: Came) => number) => l.reduce((n, x) => n + f(x), 0), did = sum((x) => x.did), not = sum((x) => x.not), unsure = l.some((x) => x.unsure);
    if (!l.length) return null;
    const can = l.filter((x) => x.h.on && x.back.length), of = can.reduce((n, x) => n + x.back.length, 0);
    return el("div", "mem-waits", { role: "status" },
      el("span", "", {}, [did || not || !unsure ? `${plural(did, "note")} ${d.undone ? (did === 1 ? "is new again" : "are new again") : "kept"}.` : "", not ? `${not.toLocaleString("en")} not: look at the list.` : "", unsure ? `We don't know yet whether ${did || not ? "the rest" : "it"} was done.` : ""].filter(Boolean).join(" ")),
      of > 0 && o.button(of === did && !d.undone ? "Undo" : `Undo ${of.toLocaleString("en")}`, UNDO, (e) => { if (e.isTrusted) void undo(l, can); }, "btn", { disabled: atWork() }));
  }
  return {
    /** whether only the new ones are shown: till none is left */
    only: (l: One[]) => (only &&= l.length > 0),
    /** The line: of those in `l`, as they are now. */
    line(l: One[]): Kid[] {
      const busy = o.busy.has(KEEP), counted = new Map<Host, Counted[]>();
      for (const { h, n } of l) counted.set(h, [...(counted.get(h) ?? []), { id: n.id, version: n.version, ...endsOf(h, n), further: further(h, n), over: !!ending(h, n) }]);
      return [
        done && outcome(done),
        l.length > 0 && el("div", "mem-waits", {}, el("span", "", {}, words(l)),
          o.button(busy ? "Keeping…" : l.length === 1 ? "Keep" : "Keep all", KEEP, (e) => { if (e.isTrusted) void keep(counted); }, "btn primary", { disabled: atWork() }),
          o.button(only ? "Show all" : "Show", "show new", () => { only = !only; if (only) o.clear(); o.draw(); }, "btn")),
      ];
    },
    sig: () => [only, done?.undone, done?.came.map((x) => [x.did, x.not, x.unsure, x.back.length])],
    /** the window is closed, or somebody else is here */
    closed() { turn++; o.busy.delete(KEEP); o.busy.delete(UNDO); done = null; only = false; },
  };
}
