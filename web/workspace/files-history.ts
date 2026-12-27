// A file of My files' earlier versions, in a dialog: when each was saved to Cloud and how large it was, newest first,
// listed as they are found; one looked at (read only), or brought back as a new version (my-files.ts bringBack), with Undo.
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
};

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });
const button = (text: string, f: () => void, cls = "") => { const b = el("button", cls, text); b.type = "button"; b.onclick = f; return b; };
const words = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200);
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
  const note = el("p", "muted ft-trash-kept", "Each time this file was saved to Cloud. Bringing one back makes it a new version: the others stay."), list = el("div", "ft-trash-list"), line = el("p", "muted ft-hist-line"), view = el("div", "ft-trash-view"), row = el("div", "row"), cb = button("Close", () => close());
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

  const draw = (h: DriveHistory, v: Version, newest: boolean) => {
    const it = el("div", "ft-trash-item ft-hist-item"), at = new Date(v.time), acts = el("span", "ft-trash-acts");
    it.dataset.snapshot = v.snapshot;
    const was = "/" + v.path === path ? "" : `as ${v.path}`;
    const look = button("Look", () => {
      look.disabled = true;
      h.read(v).then((bytes) => {
        if (!open) return;
        view.replaceChildren(el("div", "ft-trash-view-head", `${nameOf(v.path)} · ${at.toLocaleString()} · read only`));
        const body = el("div", "ft-trash-view-body");
        view.append(body);
        showBytes(body, nameOf(v.path), bytes, ui);
        view.hidden = false;
        view.scrollIntoView({ block: "nearest" });
      }).catch((e) => ui.toast(`Couldn't show it: ${words(e)}`, { ms: 5000 })).finally(() => { look.disabled = false; });
    });
    acts.append(look);
    if (newest) acts.append(el("span", "ft-hist-now", "Newest"));
    else {
      const back = button("Bring back", () => {
        back.disabled = true;
        mf.bringBack(path, v).then((undo) => {
          close();
          if (!undo) return ui.toast(`${name} is that version already`, { ms: 4000 });
          ui.toast(`${name} is as it was on ${at.toLocaleString()}`, { ms: 8000, undo: () => undo().then(() => ui.toast(`${name} is as it was before`, { ms: 3000 }), (e) => ui.toast(`Not undone: ${words(e)}`, { ms: 6000 })) });
        }, (e) => { back.disabled = false; ui.toast(`Not brought back: ${words(e)}`, { ms: 6000 }); });
      }, "primary");
      acts.append(back);
    }
    it.append(Object.assign(el("span", "ft-trash-name", at.toLocaleString()), { title: at.toString() }), el("span", "ft-trash-size", sizeText(v.size)), Object.assign(el("span", "ft-trash-from", was), { title: was }), acts);
    list.append(it);
  };
  try {
    // (what was just changed here: sent first, so it is in the list)
    const waiting = await mf.flush();
    const h = await mf.history();
    let found = 0;
    if (!(await lookThrough(h.versions(path.slice(1).normalize("NFC")), line, () => open, (f) => (closed = f), (v) => draw(h, v, found++ === 0)))) return;
    line.textContent = (found === 0 ? "This file isn't in Cloud yet, so there are no versions of it." : found === 1 ? "There is no earlier version: it was never changed since it was first saved to Cloud." : "That's all of them.") + (waiting && found ? " Changes made just now aren't in Cloud yet, nor in this list." : "");
  } catch (e) {
    if (open) line.textContent = `Couldn't read the earlier versions: ${words(e)}`;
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
