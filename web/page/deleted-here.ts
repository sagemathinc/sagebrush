// A notebook's or board's page whose file is deleted while it is open: by another tab, an agent, or another device of the
// account's (My files). The page says so, and until when it can be had back: what is written in a notebook goes on into
// the file in Trash; a board there takes nothing, so its page keeps that. The person brings it back; the page takes nothing
// out of Trash by itself. Emptying Trash leaves a document that was written in since, in /Recovered (Workspace.dropContents). Deleted for good, it is a file again once the person
// says so, or changes something in it.
import { RECOVERED, TRASH, within } from "../workspace/paths";
import type { Workspace } from "../workspace/api";

/** The document shown; `keep`: made a file again as it is shown, once it is deleted for good; `back`: it is out of Trash,
 * by this page or another; `kept`: whether what is shown is stored, though no file has it. */
export type Shown = { kind: "notebook" | "board"; ref: string; name: string; keep(): Promise<unknown>; back?(): unknown; kept?(): Promise<boolean> };

/** Follows the document `shown()` gives (null: none of this browser's files); returns what is to be called as another is shown
 * and, with `true`, after each save of it: a change made after it was deleted for good makes it a file again. `said`: a line for the page's status; `stored`: whether what is shown is kept in a file, and
 * whether that is in Trash. */
export function followDeleted(w: Workspace, shown: () => Shown | null, said: (text: string) => void, stored: (is: boolean, trashed: boolean) => void = () => {}) {
  let gone: { ref: string; forGood: boolean } | null = null, bar: HTMLElement | null = null, busy = false, asked = 0;
  // (a document no entry names yet is a new one, not a deleted one)
  const listed = new Set<string>();
  const clear = () => { gone = null; bar?.remove(); bar = null; };
  const draw = (o: Shown, forGood: boolean) => {
    if (!bar) {
      bar = Object.assign(document.createElement("div"), { id: "sb-deleted" });
      bar.setAttribute("role", "status");
      // (on a phone below, where it covers no menu)
      bar.style.cssText = `position:fixed;left:50%;transform:translateX(-50%);${matchMedia("(max-width: 640px)").matches ? "bottom:calc(84px + env(safe-area-inset-bottom));width:max-content" : "top:44px"};z-index:60;max-width:min(720px,94vw);background:#fff8e1;color:#5d4200;border:1px solid #e0b84a;border-radius:6px;padding:6px 12px;font:14px/1.4 system-ui,sans-serif;display:flex;gap:10px;align-items:center`;
      bar.append(document.createElement("span"), document.createElement("button"));
      document.body.append(bar);
    }
    const [text, button] = bar.children as unknown as [HTMLElement, HTMLButtonElement];
    text.textContent = forGood ? `This ${o.kind} was deleted for good. What is shown here isn't kept anywhere.` : `This ${o.kind} was deleted: it's in Trash, and gone once Trash is emptied, unless you change it.${o.kind === "board" ? " What you change here is saved once it's restored." : ""}`;
    button.textContent = forGood ? "Keep it" : "Restore";
    button.onclick = () => void restore();
  };
  async function restore(): Promise<void> {
    const o = shown();
    if (busy || !o || gone?.ref !== o.ref) return;
    busy = true;
    try {
      if (gone.forGood || !(await w.takeOut(o.kind, o.ref))) await o.keep();
    } catch (e) {
      said(`"${o.name}" was deleted, and couldn't be put back: ${(e as Error)?.message ?? e}`);
    } finally { busy = false; }
    await look();
  }
  async function check(saved = false): Promise<void> {
    const o = shown(), n = ++asked;
    if (!o) return clear();
    const p = await w.pathOf(o.kind, o.ref);
    if (n !== asked || shown()?.ref !== o.ref) return;
    if (p) listed.add(o.ref);
    if (p ? within(p, TRASH) : listed.has(o.ref)) {
      gone = { ref: o.ref, forGood: !p };
      draw(o, !p);
      stored(!!p, !!p);
      if (saved && !p && (await o.kept?.()) && gone?.ref === o.ref) await restore();
      return;
    }
    const was = gone?.ref === o.ref;
    clear();
    if (!was) return;
    stored(true, false);
    await o.back?.();
    said(p && within(p, RECOVERED) ? `"${o.name}" was changed after it was deleted, so it was kept: it's in Recovered now` : `"${o.name}" is back in your files`);
  }
  const look = (saved?: boolean) => check(saved === true).catch((e) => console.warn("workspace: a deletion:", e));
  w.watch((c) => {
    const o = shown();
    if (o && (gone || !listed.has(o.ref) || c.ops?.some((x) => ["remove", "emptyTrash", "forget"].includes(x.op)))) void look();
  });
  return look;
}
