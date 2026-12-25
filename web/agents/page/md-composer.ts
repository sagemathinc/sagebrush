// The Agents page: the new Markdown editor as the message box (web/agents/md-editor.ts; the next UI, with a mouse or
// trackpad: a touch screen keeps the plain box). The box the page came with stays until the person first presses a key or
// the mouse in it; then the editor's file is fetched and takes over its text, caret and focus. If it can't be fetched,
// the plain box goes on.
import type { mountComposer } from "../../workspace/agent-chat/composer";
import { fetchEditor, keepSource, mdSource, mdWanted as mdOn, onSource } from "../../mdedit/option";
import { uiNext } from "./ui-flag";

/** Whether it's the box in this page (mdedit/option.ts: on in the next UI, off with ?editor=plain, kept for this browser). */
export const mdWanted = (): boolean => (wanted ??= uiNext() && mdOn());
let wanted: boolean | undefined;
type Box = ReturnType<typeof mountComposer>;
export type MdHost = Pick<import("../md-editor").Parts, "chat" | "nowId" | "picture" | "typeset" | "address" | "asFile"> & {
  /** saves a file for that chat: the text for it, or null (said why) */
  line(chat: string, f: File, width?: number): Promise<string | null>;
  /** adds that text at the end of that chat's draft */
  append(chat: string, line: string): void;
  /** whether as many files may be attached at once (false: said why) */
  few(n: number): boolean;
  /** files are on their way into that chat's text, or one of these is done */
  attaching(chat: string, on: boolean): void;
};
/** The chats that files are on their way into: a message there waits for them (page/send.ts). */
const onWay: string[] = [];
export const fileOnWay = (chat: string, on: boolean) => { if (on) onWay.push(chat); else { const i = onWay.indexOf(chat); if (i >= 0) onWay.splice(i, 1); } };
export const filesOnWay = (chat: string, nowId: (c: string) => string) => onWay.some((c) => nowId(c) === chat);

/** The editor in the box's place from the person's first press or key on. Gives `open`: that at once, done when it's there
 *  (or can't be: then the plain box goes on). */
export function mountMd(box: Box, at: HTMLElement, h: MdHost): { open(): Promise<void> } {
  let composing = false, down = false, asked = false, then: (() => void) | null = null;
  let ed: ReturnType<typeof import("../md-editor").open> | null = null;
  const comp = (e: Event) => { composing = e.type === "compositionstart"; if (!composing) setTimeout(() => then?.(), 0); };
  for (const t of ["compositionstart", "compositionend"]) at.addEventListener(t, comp);
  // (a press of the mouse, until its click is done; or until a key, where the release was over a frame and is never seen)
  const press = () => { down = true; }, up = (e: Event) => { if (e.type !== "blur" || e.target === window) setTimeout(() => { down = false; then?.(); }, 0); }, UPS = ["pointerup", "pointercancel", "blur", "keydown"];
  at.addEventListener("pointerdown", press, true);
  for (const t of UPS) addEventListener(t, up, true);
  // (the one button for everything about how the text looks, beside +: there from the start)
  const button = Object.assign(document.createElement("button"), { type: "button", id: "md-format", className: "icon", textContent: "…", title: "Formatting" });
  button.setAttribute("aria-label", "Formatting"); button.setAttribute("aria-haspopup", "menu"); button.setAttribute("aria-expanded", "false");
  // (…and the Markdown itself, one click either way: Markdown in every editor of the page is as the person last had it)
  const plain = Object.assign(document.createElement("button"), { type: "button", id: "md-plain", textContent: "Markdown" });
  plain.onmousedown = (e) => e.preventDefault();
  const shown = () => { const on = ed ? ed.source() : mdSource(); plain.setAttribute("aria-pressed", String(on)); plain.title = on ? "Show it as it looks" : "Show the Markdown"; };
  plain.onclick = () => {
    if (ed) return void ed.source(!ed.source());
    // (before the editor is there: it opens that way)
    keepSource(!mdSource()); box.focus(); start();
  };
  shown(); onSource(shown);
  document.querySelector("#attach-add")?.after(button, plain);
  // (the caret stays in the box)
  button.onmousedown = (e) => e.preventDefault();
  let pressed: boolean | null = null; // (the menu asked for before the editor is there: by a key, or not)
  button.onclick = (e) => {
    const byKey = e.detail === 0;
    if (ed) return ed.menu(button, byKey);
    pressed = byKey;
    box.focus();
    start();
  };
  const way = (chat: string, on: boolean) => { fileOnWay(chat, on); h.attaching(chat, on); };
  const batches = new WeakMap<object, string>();
  const files = {
    // (the chat they were pasted in, whichever is shown by the time each is read and saved)
    batch(n: number) {
      if (!h.few(n)) return null;
      const chat = h.chat(), b = { stray: (md: string) => h.append(chat, md), end: () => way(chat, false) };
      batches.set(b, chat);
      way(chat, true);
      return b;
    },
    async addFile(f: File, width?: number, batch?: object) {
      const chat = (batch && batches.get(batch)) ?? h.chat();
      way(chat, true);
      try { return await h.line(h.nowId(chat), f, width); /* (one made on a computer meanwhile has another name) */ } finally { way(chat, false); }
    },
  };
  let opening = Promise.resolve();
  const start = () => {
    if (asked) return;
    asked = true;
    opening = fetchEditor<typeof import("../md-editor")>(new URL("./md-editor.js", import.meta.url).href).then(async (c) => {
      // (never under an input method's work: its letters are in the old box; nor between a press and its click, which is
      //  what puts the caret there)
      while (composing || down) await new Promise<void>((ok) => { then = ok; });
      for (const t of ["compositionstart", "compositionend"]) at.removeEventListener(t, comp);
      at.removeEventListener("pointerdown", press, true);
      for (const t of UPS) removeEventListener(t, up, true);
      for (const t of STARTS) at.removeEventListener(t, start, true);
      // (one that fails to open leaves the plain box as it was, for good)
      try { box.swap((p) => (ed = c.open(at, { ...p, ...h, ...files, source: mdSource(), onSource: (on) => { keepSource(on); shown(); } }))); shown(); }
      catch (e) { ed = null; for (const x of at.querySelectorAll(".me, .me-bar")) x.remove(); button.remove(); plain.remove(); console.error(e); }
      if (pressed !== null) (ed as any)?.menu(button, pressed);
    }, () => { asked = false; });
  };
  const STARTS = ["pointerdown", "keydown", "paste", "drop"];
  for (const t of STARTS) at.addEventListener(t, start, true);
  // (+ too: a file picked is shown in the box)
  document.querySelector("#attach-add")?.addEventListener("click", start);
  return { open: () => (start(), opening) };
}
