// The line of a file its address names ("lab:~/fit.py:10", "…:10-20"), shown as the file is opened by it: a code view
// scrolls there and marks it for a moment; the editor scrolls there with the lines selected. A file still being read goes
// there as it's drawn. Markdown that's drawn, notebooks and pictures have no lines: opened as they are.

type Lines = [number, number];
/** how long a file may take to be drawn after it was asked for (a slow host), and how long the mark stays */
const WAIT_MS = 20_000, MARK_MS = 2_500;
const wanted = new Map<string, { lines: Lines; till: number; timer: ReturnType<typeof setTimeout> }>();
const views = new Map<string, Set<() => boolean>>();
const keyOf = (thread: string, place: string, path: string) => `${thread}\u0000${place}\u0000${path}`;

/** The person opened a place's file at these lines. */
export function wantLines(thread: string, place: string, path: string, lines: Lines | undefined) {
  const k = keyOf(thread, place, path);
  const old = wanted.get(k);
  if (old) { clearTimeout(old.timer); wanted.delete(k); }
  if (!lines) return;
  const timer = setTimeout(() => wanted.delete(k), WAIT_MS);
  wanted.set(k, { lines, till: Date.now() + WAIT_MS, timer });
  for (const f of views.get(k) ?? []) if (f()) return;
}
/** A view of a place's code or text. `at`: what shows it now, the drawn text or the editor's field; null: nothing with
 *  lines, yet. `drawn`: to be called as it's drawn; `off`: as it's let go. */
export function lineView(thread: string, place: string, path: string, at: () => HTMLElement | null): { drawn: () => void; off: () => void } {
  const k = keyOf(thread, place, path), its = views.get(k) ?? new Set();
  const go = () => {
    const w = wanted.get(k), el = w && at();
    if (!w || !el || !el.offsetParent) return false;
    clearTimeout(w.timer);
    wanted.delete(k);
    if (w.till >= Date.now()) toLines(el, w.lines);
    return true;
  };
  views.set(k, its.add(go));
  return { drawn: () => void go(), off: () => { its.delete(go); if (!its.size && views.get(k) === its) views.delete(k); } };
}
/** Where lines are in a text: from the first's start to the last's end (past its end: the last line). */
export function spanOf(text: string, [from, to]: Lines): [number, number] {
  let a = 0;
  for (let n = 1; n < from; n++) { const i = text.indexOf("\n", a); if (i < 0) break; a = i + 1; }
  if (a && a === text.length) a = text.lastIndexOf("\n", a - 2) + 1;
  let b = text.indexOf("\n", a);
  for (let n = from; n < to && b >= 0; n++) b = text.indexOf("\n", b + 1);
  return [a, b < 0 ? text.length : b];
}
function toLines(el: HTMLElement, lines: Lines) {
  if (el instanceof HTMLTextAreaElement) {
    const [a, b] = spanOf(el.value, lines), before = el.value.slice(0, a).split("\n").length - 1;
    el.focus({ preventScroll: true });
    el.setSelectionRange(a, b);
    el.scrollTop = before * parseFloat(getComputedStyle(el).lineHeight) - el.clientHeight / 3;
    return;
  }
  const text = el.textContent ?? "", [a, end] = spanOf(text, lines), r = document.createRange();
  // An empty line has no glyphs. Include its newline so the range has a rectangle for it too.
  const b = text[end] === "\n" && (end === a || text[end - 1] === "\n") ? end + 1 : end;
  const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let n = 0, begun = false;
  for (let t = walker.nextNode(); t; t = walker.nextNode()) {
    const len = t.nodeValue!.length;
    if (!begun && a < n + len) { r.setStart(t, a - n); begun = true; }
    if (begun && b <= n + len) { r.setEnd(t, b - n); break; }
    n += len;
  }
  if (!begun) return;
  const top = el.getBoundingClientRect().top, high = parseFloat(getComputedStyle(el).lineHeight), at = r.getClientRects(), first = at[0], last = at[at.length - 1];
  if (!first) return;
  const mark = Object.assign(document.createElement("div"), { className: "place-lines" });
  mark.style.top = `${first.top + first.height / 2 - high / 2 - top}px`;
  mark.style.height = `${last.top - first.top + high}px`;
  el.append(mark);
  setTimeout(() => mark.remove(), MARK_MS);
  let box: HTMLElement | null = el;
  while (box && !(box.scrollHeight > box.clientHeight && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
  if (box) box.scrollTop += first.top - box.getBoundingClientRect().top - box.clientHeight / 3;
}
