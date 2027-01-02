// In the Memory window: the notes the person uploaded that aren't marked as their word yet, confirmed with one press
// and one more to be sure, not one at a time. Those an agent wrote are never among them: they have a line of their own
// (memory/waiting.ts). Nor is one whose file its computer didn't write, which is approved where it's opened; nor one for
// every computer that came from elsewhere, for a computer could say of any that it was uploaded.
import { confirmAll } from "../memory/bulk";
import { type Host, type Memory, type Note, waits } from "../memory/data";
import { el } from "../window/window";
import { toast } from "./dom";
import { GLOBAL, globalNow } from "./global";

/** `draw`: something of it changed. */
export function openUploads(memory: () => Memory | null, draw: () => void) {
  /** what is being asked about: as it was shown then, so what comes meanwhile isn't confirmed unseen */
  let asked: { h: Host; notes: { id: string; version: number }[] }[] | null = null, busy = "";
  const all = (): NonNullable<typeof asked> => (memory()?.all() ?? []).filter((h) => h.on && h.has).map((h) => ({ h, notes: [...h.notes.values()].filter((n: Note & { imported?: true }) => n.imported && !n.untrusted && (h.id !== GLOBAL || globalNow()?.notes.uploadedHere(n.id)) && waits(h, n)).map((n) => ({ id: n.id, version: n.version })) })).filter((x) => x.notes.length);
  const count = (l: NonNullable<typeof asked>) => l.reduce((n, x) => n + x.notes.length, 0);
  // (only the person's own press, never a script's)
  const button = (label: string, key: string, cls: string, run: () => void) => { const b = el("button", cls, { type: "button", "data-key": key, disabled: !!busy }, label); b.onclick = (e: MouseEvent) => { if (e.isTrusted && !busy) run(); }; return b; };
  async function go() {
    const m = memory(), l = m && asked?.map((x) => ({ ...x, ask: m.asks(x.h.id) }));
    if (!l) return;
    const of = count(l);
    let done = 0, kept = 0, no = 0, stopped = "";
    const say = (n: number) => { busy = `Confirming ${n.toLocaleString("en")} of ${of.toLocaleString("en")}…`; draw(); };
    // (whatever comes of it, the buttons come back)
    try {
      say(0);
      for (const { ask, notes } of l) {
        const r = await confirmAll(ask, notes, (n) => say(done + n));
        done += notes.length; kept += r.confirmed; no += r.refused;
        if (r.stopped) stopped = r.stopped;
      }
    } catch (e) { stopped = String((e as Error)?.message ?? e); } finally { busy = ""; asked = null; draw(); }
    toast(`Confirmed ${kept.toLocaleString("en")}.${no ? ` ${no.toLocaleString("en")} changed meanwhile, so not those.` : ""}${stopped ? ` Not all: ${stopped}` : ""}`, 6000);
  }
  return (): HTMLElement[] => {
    // (a sign-out while it asks, or its host forgotten: nothing is asked any more)
    if (!busy && asked?.some((x) => memory()?.get(x.h.id) !== x.h)) asked = null;
    const l = asked ?? all(), n = count(l), many = n.toLocaleString("en");
    if (!n) return [];
    return [el("section", "mem-uploads", {}, el("p", "", {}, busy || (asked ? `Agents will take ${n === 1 ? "it" : `all ${many}`} as your word.` : `${many} uploaded ${n === 1 ? "note isn't" : "notes aren't"} marked as your word.`)),
      busy ? null : el("div", "mem-acts", {}, ...(asked ? [button(`Confirm ${many}`, "uploads yes", "btn primary", () => void go()), button("Not now", "uploads no", "btn", () => { asked = null; draw(); })] : [button(n === 1 ? "Confirm it…" : `Confirm all ${many}…`, "uploads ask", "btn", () => { asked = all(); draw(); })])))];
  };
}
