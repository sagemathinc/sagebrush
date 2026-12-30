// A file of My files' earlier versions, in a dialog: when each was saved to Cloud and how large it was, newest first,
// listed as they are found; one pressed shows its text (read only), and is brought back as a new version from there
// (my-files.ts bringBack), with Undo. Of those saved within a few minutes the last is shown, the others behind "more".
// Before them, those this browser kept as the file was written over here ("In this browser"): Cloud may never have had them.
// And in the Trash, the deleted files only Cloud still has, each put back.
// In the Cloud chunk (cloud-boot.ts), loaded only where My files is.
import type { DriveHistory, Version } from "./cloud-history";
import type { TrashItem } from "./files-tree";
import type { MyFiles } from "./my-files";
import { sizeText } from "./size-text";

export type HistoryUI = {
  toast(text: string, o?: { ms?: number; undo?: () => unknown }): void;
  /** a file shown, read only, in `box` */
  preview?(box: HTMLElement, name: string, bytes: Uint8Array): void;
};
export const HISTORY = {
  /** changes of My files looked through before asking whether to go on, and the time that may take */
  look: 300,
  lookMs: 20_000,
  /** versions no older than this than the one shown are behind its "more" */
  burstMs: 10 * 60_000,
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text: string, f: () => void, cls = "") => { const b = el("button", cls, text); b.type = "button"; b.onclick = f; return b; };
const words = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200);
const isToday = (at: Date) => at.toDateString() === new Date().toDateString();
/** "9:12 PM" (`seconds`: "9:12:36 PM"), with its day before it if that isn't today, or if `day`. */
const timeText = (time: number, seconds = false, day = false) => {
  const at = new Date(time), t = at.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", ...(seconds ? { second: "2-digit" as const } : {}) });
  return !isToday(at) ? `${at.toLocaleDateString([], { dateStyle: "medium" })}, ${t}` : day ? `Today, ${t}` : t;
};
const nameOf = (p: string) => p.slice(p.lastIndexOf("/") + 1);

/** Goes through `found`, giving each to `each` (null: one more change looked through) and saying so in `line`; asks before
 *  it goes on for long. False once `open` says the dialog is closed (`onClose`: given what ends a question then). */
async function lookThrough<T>(found: AsyncGenerator<T | null>, line: HTMLElement, open: () => boolean, onClose: (f: () => void) => void, each: (x: T) => void): Promise<boolean> {
  let looked = 0, n = 0, since = Date.now(), go: (() => void) | null = null;
  onClose(() => go?.());
  for await (const x of found) {
    if (!open()) return false;
    if (x !== null) { each(x); continue; }
    looked++; n++;
    line.textContent = `Looking further back… ${looked} ${looked === 1 ? "change" : "changes"} of My files looked through`;
    if (n < HISTORY.look && Date.now() - since < HISTORY.lookMs) continue;
    line.textContent = `The last ${looked} changes of My files looked through. `;
    await new Promise<void>((r) => { go = r; line.append(button("Look further back", r)); });
    go = null; n = 0; since = Date.now();
    if (!open()) return false;
  }
  return open();
}

/** A notebook's cells, as text with their text output: what a person knows it by (null: not a notebook's text). */
export function notebookText(bytes: Uint8Array): { kind: string; source: string; output: string }[] | null {
  const text = (x: unknown): string => (Array.isArray(x) ? x.join("") : typeof x === "string" ? x : "");
  try {
    const nb = JSON.parse(new TextDecoder().decode(bytes)) as { cells?: { cell_type?: string; source?: unknown; outputs?: { text?: unknown; data?: Record<string, unknown>; ename?: string; evalue?: string }[] }[] };
    if (!Array.isArray(nb.cells)) return null;
    return nb.cells.map((c) => ({ kind: String(c.cell_type ?? "code"), source: text(c.source), output: (c.outputs ?? []).map((o) => text(o.text) || text(o.data?.["text/plain"]) || (o.ename ? `${o.ename}: ${o.evalue ?? ""}` : "")).filter(Boolean).join("\n") }));
  } catch { return null; }
}

/** A version shown in `box`, read only. */
export function showBytes(box: HTMLElement, name: string, bytes: Uint8Array, ui: HistoryUI) {
  const cells = /\.ipynb$/i.test(name) ? notebookText(bytes) : null;
  if (cells) {
    for (const c of cells) {
      box.append(el("pre", `code ft-hist-cell ${c.kind}`, c.source));
      if (c.output) box.append(el("pre", "ft-hist-out", c.output));
    }
    if (!cells.length) box.append(el("p", "muted", "An empty notebook."));
  } else if (ui.preview) ui.preview(box, name, bytes);
  else box.append(el("pre", "code", new TextDecoder().decode(bytes.subarray(0, 200_000))));
}

/** The dialog for the file at `path` ("/a/b.txt"). */
export async function showVersions(mf: MyFiles, path: string, ui: HistoryUI): Promise<void> {
  document.querySelector(".ft-hist")?.remove();
  const dlg = el("div", "host-dlg ft-trash ft-hist"), box = el("div", "host-box ft-trash-box"), name = nameOf(path);
  dlg.dataset.path = path;
  dlg.setAttribute("role", "dialog");
  dlg.setAttribute("aria-label", `Earlier versions of ${name}`);
  let open = true, closed = () => {};
  // (closed too once My files isn't open here: another account, or nobody, is signed in)
  const off = mf.onChange((v) => { if (v.state === "locked" || v.state === "unavailable" || v.state === "other-account") setTimeout(() => close(), 0); });
  const close = () => { open = false; closed(); off(); dlg.remove(); };
  const note = el("p", "muted ft-trash-kept", "Bringing one back keeps the others."), list = el("div", "ft-trash-list"), line = el("p", "muted ft-hist-line"), view = el("div", "ft-trash-view"), row = el("div", "row"), cb = button("Close", () => close());
  view.hidden = true;
  line.setAttribute("role", "status");
  row.append(cb);
  box.append(el("h2", "", `Earlier versions · ${name}`), note, list, line, view, row);
  dlg.append(box);
  dlg.onpointerdown = (e) => { if (e.target === dlg) close(); };
  dlg.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  document.body.append(dlg);
  cb.focus();
  line.textContent = "Looking…";

  type Row = { time: number; /** another is of the same minute */ seconds?: boolean; size: number; as: string; newest: boolean; read(): Promise<Uint8Array>; back(): Promise<(() => Promise<void>) | null> };
  let shown: HTMLElement | null = null, turn = 0;
  /** `v`'s text, under its row `it`, with Bring back beside it; pressed again: put away. */
  const show = async (it: HTMLElement, v: Row) => {
    const same = shown === it, mine = ++turn; // (a read answered late, its row pressed again since, says nothing)
    shown?.setAttribute("aria-expanded", "false");
    shown = null;
    view.hidden = true;
    if (same) return;
    shown = it;
    it.setAttribute("aria-expanded", "true");
    it.focus();
    let bytes: Uint8Array;
    try { bytes = await v.read(); } catch (e) {
      if (open && mine === turn) { shown = null; it.setAttribute("aria-expanded", "false"); ui.toast(`Couldn't show it: ${words(e)}`, { ms: 5000 }); }
      return;
    }
    if (!open || mine !== turn) return;
    const at = new Date(v.time), head = el("div", "ft-trash-view-head ft-hist-view-head"), body = el("div", "ft-trash-view-body");
    head.append(el("span", "", "Read only"));
    if (!v.newest) {
      const back = button(`Bring back ${timeText(v.time, v.seconds)}`, () => {
        back.disabled = true;
        v.back().then((undo) => {
          close();
          if (!undo) return ui.toast(`${name} is that version already`, { ms: 4000 });
          ui.toast(`${name} is as it was on ${at.toLocaleString()}`, { ms: 8000, undo: () => undo().then(() => ui.toast(`${name} is as it was before`, { ms: 3000 }), (e) => ui.toast(`Not undone: ${words(e)}`, { ms: 6000 })) });
        }, (e) => { back.disabled = false; ui.toast(`Not brought back: ${words(e)}`, { ms: 6000 }); });
      }, "primary");
      head.append(back);
    }
    view.replaceChildren(head, body);
    showBytes(body, nameOf(v.as || path), bytes, ui);
    it.after(view);
    view.hidden = false;
    view.scrollIntoView({ block: "nearest" });
  };
  /** Adds versions to `into`, given newest first. */
  const adder = (into: HTMLElement) => {
    let top = 0, rest: HTMLElement | null = null, more: HTMLButtonElement | null = null;
    const minutes = new Map<number, { v: Row; it: HTMLElement }>();
    const say = (x: { v: Row; it: HTMLElement }) => {
      x.it.querySelector(".ft-trash-name")!.textContent = timeText(x.v.time, x.v.seconds, true);
      const back = shown === x.it ? view.querySelector(".primary") : null;
      if (back) back.textContent = `Bring back ${timeText(x.v.time, x.v.seconds)}`;
    };
    return (v: Row): HTMLElement => {
      const at = new Date(v.time), was = v.as === name || !v.as ? "" : `as ${v.as}`, it = button("", () => void show(it, v), "ft-trash-item ft-hist-item");
      it.setAttribute("aria-expanded", "false");
      it.append(Object.assign(el("span", "ft-trash-name"), { title: at.toString() }), el("span", "ft-trash-size", sizeText(v.size)), Object.assign(el("span", "ft-trash-from", was), { title: was }), el("span", "ft-hist-now", v.newest ? "Newest" : ""));
      const minute = Math.floor(v.time / 60_000), its = minutes.get(minute), me = { v, it };
      if (its) { v.seconds = its.v.seconds = true; say(its); } else minutes.set(minute, me);
      say(me);
      if (into.childElementCount && top - v.time <= HISTORY.burstMs) {
        if (!rest) {
          const r = (rest = el("div", "ft-hist-rest")), m = (more = button("", () => { r.hidden = false; m.remove(); (r.firstElementChild as HTMLElement).focus(); }, "ft-hist-more"));
          r.hidden = true;
          into.append(m, r);
        }
        rest.append(it);
        more!.textContent = `${rest.querySelectorAll(".ft-hist-item").length} more just before`;
      } else { top = v.time; rest = more = null; into.append(it); }
      return it;
    };
  };
  // (kept here: first, for it needs no network, and what was typed here last is here before it's anywhere)
  try {
    const kept = await mf.keptHere(path);
    if (!open) return;
    if (kept.length) {
      const here = el("div", "ft-trash-list ft-hist-here");
      note.before(el("h3", "ft-hist-head", "In this browser"), el("p", "muted ft-trash-kept", "The last 20, for 30 days."), here, el("h3", "ft-hist-head", "In Cloud"));
      const add = adder(here);
      for (const v of kept) add({ time: v.time, size: v.size, as: "", newest: false, read: () => mf.readHere(path, v.id), back: () => mf.bringBackHere(path, v.id) }).dataset.kept = String(v.id);
    }
  } catch (e) { console.warn("earlier versions kept here:", e); }
  const offline = () => { line.textContent = "This browser is offline. The versions in Cloud can't be shown now."; };
  if (!navigator.onLine) return offline();
  try {
    // (what was just changed here: sent first, so it is in the list)
    const waiting = await mf.flush();
    const h = await mf.history();
    const add = adder(list);
    let found = 0;
    if (!(await lookThrough(h.versions(path.slice(1).normalize("NFC")), line, () => open, (f) => (closed = f), (v) => { add({ time: v.time, size: v.size, as: "/" + v.path === path ? "" : v.path, newest: found++ === 0, read: () => h.read(v), back: () => mf.bringBack(path, v) }).dataset.snapshot = v.snapshot; }))) return;
    line.textContent = (found === 0 ? "This file isn't in Cloud yet, so there are no versions of it." : found === 1 ? "There is no earlier version: it was never changed since it was first saved to Cloud." : "That's all of them.") + (waiting && found ? " Changes made just now aren't in Cloud yet, nor in this list." : "");
  } catch (e) {
    if (open && !navigator.onLine) offline();
    else if (open) line.textContent = `Couldn't read the earlier versions: ${words(e)}`;
  }
}

/** The deleted files only Cloud still has, each given to `draw` as the Trash shows one, in the Trash's dialog. */
export async function showDeleted(mf: MyFiles, box: HTMLElement, draw: (t: TrashItem, into: HTMLElement) => void): Promise<void> {
  const list = el("div", "ft-trash-list"), line = el("p", "muted ft-hist-line", "Looking in Cloud…"), head = el("h3", "ft-hist-head", "Deleted, and only in Cloud");
  line.setAttribute("role", "status");
  head.hidden = list.hidden = true;
  box.replaceChildren(head, list, line);
  let closed = () => {}, n = 0;
  const open = () => { const on = box.isConnected; if (!on) closed(); return on; };
  // (the dialog is another's: whether it's still there is looked at while a question waits)
  const t = setInterval(open, 1000);
  try {
    await mf.flush();
    const h = await mf.history();
    if (!(await lookThrough(mf.deletedElsewhere(), line, open, (f) => (closed = f), (d) => {
      n++;
      head.hidden = list.hidden = false;
      draw({ name: nameOf(d.path), path: d.path, from: d.path.includes("/") ? "/" + d.path.slice(0, d.path.lastIndexOf("/")) : "", time: d.time, size: async () => sizeText(d.size), read: () => h.read(d),
        restore: async () => { const to = await mf.putBack(d); return `Put back ${nameOf(d.path)}${nameOf(to) !== nameOf(d.path) ? ` as ${nameOf(to)}` : ""}`; } }, list);
    }))) return;
    line.textContent = n ? "" : "Cloud has no other deleted files.";
  } catch (e) {
    if (box.isConnected) line.textContent = `Couldn't look in Cloud: ${words(e)}`;
  } finally { clearInterval(t); }
}
