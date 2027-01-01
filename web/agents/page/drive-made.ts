// Folders in a saved folder that a program can make again, such as a Python environment (drive.status: `made`, `said`), in the
// folder's dialog. One that the saved copy has goes on being saved until the person says otherwise: a question. One that its own
// program marked as a cache is left out: said quietly. Each answer can be changed.
import { sizeText } from "../../workspace/size-text";
import { button, el } from "./view-bits";

/** `more`: there was more in it than was counted; `was`: the saved copy has it */
type Again = { path: string; files: number; bytes: number; more?: true; was: boolean };
export type Made = { n: number; list: Again[] };
export type Said = { path: string; keep: boolean }[];

const size = (a: Again) => `${a.more ? "at least " : ""}${a.files.toLocaleString("en")} file${a.files === 1 ? "" : "s"}, ${sizeText(a.bytes)}`;

/** The block; `act` says the person's word to the host (none: this browser doesn't reach it now) */
export function madeBlock(made: Made | undefined, said: Said | undefined, act: ((p: { path: string; keep: boolean }) => (b: HTMLButtonElement) => unknown) | null): HTMLElement[] {
  const answered = new Set(said?.map((s) => s.path)), open = made?.list.filter((a) => !answered.has(a.path)) ?? [];
  const asks = open.filter((a) => a.was), left = open.filter((a) => !a.was), out: HTMLElement[] = [];
  const press = (text: string, path: string, keep: boolean) => (act ? [" ", button(text, act({ path, keep }))] : []);
  for (const a of asks) {
    out.push(el("p", { className: "sb-drive-made", textContent: `${a.path} looks like something a program can make again (${size(a)}). It's in your saved copy. Go on saving it?` }));
    if (act) out.push(el("div", { className: "row" }, ...press("Go on saving it", a.path, true), ...press("Leave it out", a.path, false)));
  }
  if (asks.length) out.push(el("p", { className: "muted small sb-drive-made-what", textContent: "Until you answer, it goes on being saved. What you leave out stays on the computer, and only earlier versions of the copy have it." }));
  if (left.length) out.push(el("details", { className: "muted small sb-drive-made-left" }, el("summary", { textContent: `Left out, as a program can make it again: ${left.length === 1 ? left[0].path : `${left.length} folders`}` }), ...left.map((a) => el("div", {}, `${a.path} (${size(a)})`, ...press("Save it too", a.path, true)))));
  const more = made ? made.n - made.list.length : 0;
  if (more > 0) out.push(el("p", { className: "muted small sb-drive-made-more", textContent: `And ${more.toLocaleString("en")} more like ${made!.list.length === 1 ? "it" : "these"}.` }));
  if (said?.length) out.push(el("details", { className: "muted small sb-drive-made-said" }, el("summary", { textContent: "What you chose to save or leave out" }), ...said.map((s) => el("div", {}, `${s.path}: ${s.keep ? "saved" : "left out"}`, ...press(s.keep ? "Leave it out" : "Save it too", s.path, !s.keep)))));
  return out;
}
