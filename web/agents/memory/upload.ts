// In the Memory window: a file of notes uploaded, as Download writes it (view.ts): from another browser, site or time.
// The person says for whom the notes are, and whether the marks of those they had confirmed hold here too; without that,
// they wait to be confirmed, as any note that says what the person decided.
import { cut, el, type Kid, plural, whole } from "../window/window";
import { importAll, type Imported, marked } from "./bulk";
import type { Host, Memory } from "./data";

type One = Record<string, unknown>;
type Button = (label: string, key: string, run: (e: MouseEvent) => unknown, cls?: string, props?: Record<string, unknown>) => HTMLButtonElement;
type Up = {
  file: string; notes: One[]; /** left out: those replaced or hidden */ past: number;
  to: string; keep: boolean; /** sent so far, while it's under way */ at?: number; done?: Imported; undone?: boolean; undoing?: boolean };
/** the longest file read: characters */
export const FILE_MAX = 100_000_000;
const objects = (l: unknown[]) => l.filter((x): x is One => !!x && typeof x === "object" && !Array.isArray(x));

/** What a file says: its notes, or why it's none. */
export function readNotes(text: string): { notes: One[] } | { no: string } {
  let v: any;
  try { v = JSON.parse(text.replace(/^\ufeff/, "")); } catch { return { no: "it isn't a JSON file" }; }
  if (v?.format !== "sagebrush-memory" || !Array.isArray(v.notes)) return { no: "it isn't a file of notes, as Download all makes them" };
  if (v.version !== 1) return { no: "a newer version made it: load this page again, then try once more" };
  const notes = objects(v.notes);
  return notes.length ? { notes } : { no: "there are no notes in it" };
}
/** Those of a file that are uploaded: not the replaced and hidden ones. */
export function uploads(all: One[]) {
  const notes = all.filter((n) => n.archived !== true && !n.superseded_by);
  return { notes, past: all.length - notes.length };
}
/** Those that go to a place: one that stays on its host is for one host's agents only, never for every host's. */
const goes = (u: { notes: One[]; to: string }) => (u.to === "global" ? u.notes.filter((n) => n.private !== true) : u.notes);
const group = (n: One) => typeof n.scope === "string" && n.scope.startsWith("group:");

export function openUpload(o: { memory: Memory; draw: () => void; say: (words: string) => void; button: Button }) {
  const { memory, draw, button } = o;
  let up: Up | null = null, round = 0;
  const many = (n: number) => n.toLocaleString("en");
  /** Where notes can go: every host at once, or one there is. */
  const places = () => memory.all().filter((h) => h.has !== false);
  const forWhom = (h: Host) => (h.id === "global" ? "Every agent on every computer" : `Every agent on ${h.name}`);
  /** The person chooses a file. */
  function choose(only: string) {
    const f = el("input", "", { type: "file", accept: ".json,application/json" });
    f.onchange = () => { const x = f.files?.[0]; if (x) void read(x, only); };
    f.click();
  }
  async function read(f: File, only: string) {
    const mine = ++round;
    let r: ReturnType<typeof readNotes>;
    try { r = f.size > FILE_MAX ? { no: "it's too long" } : readNotes(await f.text()); } catch { r = { no: "it couldn't be read" }; }
    if (mine !== round) return;
    const l = places(), to = l.find((h) => h.id === only) ?? l.find((h) => h.on) ?? l[0];
    if ("no" in r) { up = null; o.say(`${cut(f.name, 80)} wasn't uploaded: ${r.no}.`); }
    else if (!to) o.say("None of your computers can keep notes.");
    else { up = { file: f.name, ...uploads(r.notes), to: to.id, keep: false }; o.say(""); }
    draw();
  }
  async function send(u: Up) {
    const host = u.to, mine = round;
    u.at = 0; o.say(""); draw();
    // (one for a group stays for that group on a host; every host has no groups)
    const notes = goes(u).map((n) => ({ ...n, scope: host === "global" ? "global" : group(n) ? n.scope : "host" }));
    let r: Imported;
    try { r = await importAll(memory.asks(host), notes, { confirmed: u.keep && marked(notes) > 0, progress: (n) => { u.at = n; if (up === u) draw(); } }); }
    catch (e) { r = { made: 0, same: 0, confirmed: 0, refused: [], stopped: String((e as Error)?.message ?? e) }; }
    if (mine !== round || up !== u) return;
    u.at = undefined; u.done = r;
    void memory.load(host);
    draw();
  }
  async function undo(u: Up) {
    u.undoing = true; draw();
    const a = await memory.call(u.to, "memory.undo", { entry: u.done!.entry });
    u.undoing = false;
    if (up !== u) return;
    if ("ok" in a) { u.undone = true; o.say(""); void memory.load(u.to); } else o.say(a.no);
    draw();
  }
  const close = () => { up = null; round++; o.say(""); draw(); };
  function body(): Kid[] {
    const u = up!, h = memory.get(u.to), line = (...k: Kid[]) => el("p", "", {}, ...k), l = goes(u), n = l.length, stay = u.notes.length - n;
    const name = whole([["", cut(u.file, 80)]]);
    if (u.done) {
      const r = u.done, where = u.to === "global" ? "for every agent on every computer" : `on ${h?.name ?? "that computer"}`;
      return [
        r.stopped ? line(`The upload stopped: ${r.stopped}${r.made + r.same ? " Upload the same file again to go on: what's there already is skipped." : ""}`) : "",
        !u.undone && r.stopped && !(r.made + r.same) ? "" : line(u.undone ? `Taken back: the ${plural(r.made, "note")} it added ${r.made === 1 ? "is" : "are"} hidden from agents, but for any changed since.` : `Added ${plural(r.made, "note")} ${where}${r.confirmed ? `, ${many(r.confirmed)} confirmed` : ""}.${r.same ? ` ${many(r.same)} ${r.same === 1 ? "was" : "were"} there already.` : ""}`),
        r.masked && !u.undone ? line(`${many(r.masked)} had a key that computer knows: [key] is in its place.`) : "",
        r.refused.length ? line(`${plural(r.refused.length, "note")} ${r.refused.length === 1 ? "wasn't" : "weren't"} added:`) : "",
        r.refused.length ? el("ul", "mem-refused", { tabIndex: 0, role: "region", "aria-label": "Not added", "data-scroll": "refused" }, ...r.refused.slice(0, 200).map((x) => el("li", "", {}, ...whole([["", cut(String(l[x.at]?.description ?? "A note without words"), 100)], ["mem-why", `: ${x.why}`]]))), r.refused.length > 200 ? el("li", "", {}, `and ${many(r.refused.length - 200)} more`) : "") : "",
        el("div", "mem-acts", {}, button("Done", "upload done", close, "btn primary"), r.entry && !u.undone ? button("Undo", "upload undo", () => undo(u), "btn", { disabled: !!u.undoing }) : ""),
      ];
    }
    const busy = u.at !== undefined, to = places(), pick = el("select", "", { "data-key": "upload to", disabled: busy }, ...to.map((x) => el("option", "", { value: x.id, disabled: !x.on }, `${forWhom(x)}${x.on ? "" : " (not connected)"}`)));
    pick.value = u.to; pick.onchange = () => { u.to = pick.value; draw(); };
    const marks = marked(l), keep = el("input", "", { type: "checkbox", checked: u.keep, disabled: busy, "data-key": "upload keep" });
    keep.onchange = () => { u.keep = keep.checked; draw(); };
    const groups = l.filter(group).length;
    return [
      line(`${plural(n, "note")} to upload from `, ...name, "."),
      u.past ? line(`${many(u.past)} replaced or hidden ${u.past === 1 ? "one is" : "ones are"} left out.`) : "",
      el("label", "mem-field", {}, el("span", "", {}, "For"), pick),
      stay ? line(`${many(stay)} marked to stay on ${stay === 1 ? "its" : "their"} computer ${stay === 1 ? "is" : "are"} left out: choose one computer to take ${stay === 1 ? "it" : "them"} along.`) : "",
      groups && u.to === "global" ? line(`${many(groups)} of them ${groups === 1 ? "was" : "were"} for one group of agents only: here every agent gets ${groups === 1 ? "it" : "them"}.`) : "",
      marks ? el("label", "mem-keep", {}, keep, el("span", "", {}, `Keep the confirmed marks (${many(marks)})`)) : "",
      marks ? el("p", "mem-none", {}, u.keep ? "Agents take those as your word at once." : "Without it agents have them as notes, not as your word. One press makes them that.") : "",
      busy ? el("p", "", { role: "status" }, `Uploading ${many(u.at!)} of ${many(n)}…`) : "",
      // (only the person's own press, never a script's)
      el("div", "mem-acts", {}, button(n === 1 ? "Upload it" : `Upload ${many(n)}`, "upload go", (e) => { if (e.isTrusted && !busy) void send(u); }, "btn primary", { disabled: busy || !n || !h?.on }), button("Cancel", "upload cancel", close, "btn", { disabled: busy })),
    ];
  }
  return {
    choose, body,
    on: () => !!up,
    close: () => { if (up && up.at === undefined) { up = null; round++; } },
    /** a host forgotten, or signed out: nothing of it stays */
    gone: () => { up = null; round++; },
    left: () => { if (up && !memory.get(up.to)) { up = null; round++; } },
    sig: () => up && [up.file, up.notes.length, up.to, up.keep, up.at, up.undone, up.undoing, up.done && [up.done.made, up.done.stopped], places().map((h) => [h.id, h.name, h.on])],
  };
}
