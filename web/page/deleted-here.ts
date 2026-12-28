// A notebook's or board's page whose file is deleted while it is open: by another tab, an agent, or another device of the
// account's (My files). The page says so, with the way back; and what is written in it from then on takes the file out of
// Trash again (Workspace.takeOut), the same document with its history. Else it would go into the file in Trash, where nobody
// looks for it, and be gone with it once Trash is emptied.
import { TRASH, within } from "../workspace/paths";
import type { Workspace } from "../workspace/api";

/** The document shown. */
export type Shown = {
  kind: "notebook" | "board"; ref: string; name: string;
  /** what the person has written in it, as shown now (no results); and as stored (null: not there) */
  written(): string; stored(): Promise<string | null>;
  /** made a file again as it is shown, once it is deleted for good */
  keep(): Promise<unknown>;
};
type Gone = { ref: string; kind: Shown["kind"]; for_good: boolean; was: string };

/** Follows the document `shown()` gives (null: none of this browser's files). `check`: to be called as another is shown and
 * after each save of it; `wrote`: as something may have been written in it. `said`: a line for the page's status; `lost`: what is
 * shown is kept nowhere any more. */
export function followDeleted(w: Workspace, shown: () => Shown | null, said: (text: string) => void, lost: () => void = () => {}) {
  let gone: Gone | null = null, bar: HTMLElement | null = null, back: Promise<void> | null = null, asked = 0;
  // (a document no entry names yet is a new one, not a deleted one)
  const listed = new Set<string>();
  const clear = () => { gone = null; bar?.remove(); bar = null; };
  const draw = (o: Shown) => {
    if (!bar) {
      bar = Object.assign(document.createElement("div"), { id: "sb-deleted" });
      bar.setAttribute("role", "status");
      bar.style.cssText = "position:fixed;left:50%;transform:translateX(-50%);top:44px;z-index:60;max-width:min(720px,94vw);background:#fff8e1;color:#5d4200;border:1px solid #e0b84a;border-radius:6px;padding:6px 12px;font:14px/1.4 system-ui,sans-serif;display:flex;gap:10px;align-items:center";
      bar.append(document.createElement("span"), document.createElement("button"));
      document.body.append(bar);
    }
    const [text, button] = bar.children as unknown as [HTMLElement, HTMLButtonElement];
    text.textContent = gone!.for_good ? `This ${o.kind} was deleted for good. What is shown here isn't kept anywhere.` : `This ${o.kind} was deleted: it's in Trash, and gone once Trash is emptied.`;
    button.textContent = gone!.for_good ? "Keep it" : "Restore";
    button.onclick = () => void restore(false);
  };
  /** `wrote`: because of what was written in it, not by the button. */
  function restore(wrote: boolean): Promise<void> {
    return (back ??= (async () => {
      const o = shown();
      if (!o || gone?.ref !== o.ref) return;
      try {
        if (gone.for_good || !(await w.takeOut(o.kind, o.ref))) await o.keep();
        if (shown()?.ref === o.ref) clear();
        said(wrote ? `"${o.name}" was deleted while you worked on it, so it's back in your files` : `"${o.name}" is back in your files`);
      } catch (e) {
        said(`not saved: "${o.name}" was deleted, and couldn't be put back: ${(e as Error)?.message ?? e}`);
      }
    })().finally(() => { back = null; }));
  }
  const wrote = () => {
    const o = shown();
    if (o && gone?.ref === o.ref && o.written() !== gone.was) return restore(true);
  };
  async function check(): Promise<void> {
    const o = shown(), n = ++asked;
    if (!o) return clear();
    const p = await w.pathOf(o.kind, o.ref), other = () => n !== asked || shown()?.ref !== o.ref;
    if (other()) return;
    if (p) listed.add(o.ref);
    if (p ? !within(p, TRASH) : !listed.has(o.ref)) return clear();
    // (read only now: a large notebook that is where it was isn't read for this)
    const was = await o.stored();
    if (other()) return;
    // (what was stored as the deletion was heard of: what is shown and isn't in that was written since, or was on its way)
    if (gone?.ref !== o.ref) gone = { ref: o.ref, kind: o.kind, for_good: !p, was: was ?? o.written() };
    gone.for_good = !p;
    draw(o);
    // (stored after it was deleted for good: a document again, and no file)
    if (!p && was !== null) return restore(true);
    if (!p) lost();
    await wrote();
  }
  const look = () => check().catch((e) => console.warn("workspace: a deletion:", e));
  w.watch((c) => { if (c.ops?.some((o) => o.op === "remove" || o.op === "emptyTrash" || o.op === "restore" || o.op === "forget" || (gone && o.op === "rename")) || (gone && !c.ops?.length)) void look(); });
  return { check: look, wrote };
}
