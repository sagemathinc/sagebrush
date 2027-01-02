// Where you were in a .tex (design/view-state.md, kind tex): the source's top line and cursor, and the preview's top
// group and the offset in it, kept in this browser and put back when the file is opened again. Its own chunk,
// /sagebrush-latex-view.js, fetched as the page opens a file; the page keeps only the import and the guard that says
// the person has moved before it came (the hardening review's SIZE plan for V1, Nov 10)
import { keepView, savedView, viewToRestore, type View } from "../workspace/view-state";

type Ed = {
  src: HTMLTextAreaElement; hl: HTMLElement;
  groups: () => { el: HTMLElement; start: number; end: number }[];
  onRendered: (f: () => void) => () => void;
};

// the source line of an offset
const lineAt = (t: string, off: number) => { let n = 0; for (let i = t.indexOf("\n"); i >= 0 && i < off; i = t.indexOf("\n", i + 1)) n++; return n; };
const num = (v: unknown, d: number) => (typeof v === "number" && Number.isFinite(v) ? v : d);

/** Keeps `fid`'s view from now on, and puts the kept one back once, after the preview's first layout, unless `moved`
 *  (the person scrolled, typed, clicked or touched before this came) or `target` (the URL has one). Ends with `signal`. */
export function attachView(E: Ed, right: HTMLElement, fid: string, moved: boolean, target: boolean, signal: AbortSignal) {
  const key = { kind: "tex" as const, id: fid }, { src, hl } = E;
  // (a side not shown, the source of a document read as PDF, has no place on the screen: the one it had stays kept, and is
  //  put back when it is shown, also where the person has moved the other side or the address has a target)
  const out = (e: HTMLElement) => !e.clientHeight;
  let had: View = { ...savedView(key) }, laid = false; // (`laid`: the kept view is put back, or isn't to be)
  const from = { y: src.scrollTop, sel: src.selectionStart };
  const later: { src?: () => void; preview?: () => void } = {};
  const read = (): View | null => {
    const v: View = {};
    if (out(src) || later.src || (!laid && !moved && src.scrollTop === from.y && src.selectionStart === from.sel)) { if (had.src) v.src = had.src; } else {
      // (a very long source has no lines behind it, highlight.ts: how far down it is, then)
      const lines = hl.children;
      let line = lines.length ? 0 : -1;
      while (line < lines.length - 1 && (lines[line + 1] as HTMLElement).offsetTop <= src.scrollTop) line++;
      v.src = had.src = { line, sel: src.selectionStart, ...(line < 0 ? { top: src.scrollTop } : {}) };
    }
    if (out(right) || later.preview || !laid) { if (had.preview) v.preview = had.preview; return v; }
    const t = src.value;
    const gs = E.groups(), top = right.getBoundingClientRect().top, g = gs.find((x) => x.el.getBoundingClientRect().bottom > top);
    const max = right.scrollHeight - right.clientHeight;
    if (g) v.preview = had.preview = { anchor: lineAt(t, g.start), dy: Math.round(top - g.el.getBoundingClientRect().top), frac: max > 0 ? right.scrollTop / max : 0 };
    return v;
  };
  // (asked once: its listeners go then, or when the file closes first)
  const ask = viewToRestore(key, right.parentElement ?? right, moved || target);
  let asked = false;
  const restore = () => (asked ? null : ((asked = true), ask()));
  signal.addEventListener("abort", () => void restore());
  const apply = (v: View | null) => {
    // (done, put back or not: the page test's mark)
    right.dataset.view = "1";
    laid = true;
    if (v) had = { ...v };
    const s = (v || out(src) ? had.src : undefined) as View | undefined, p = (v || out(right) ? had.preview : undefined) as View | undefined;
    const put = (e: HTMLElement, side: "src" | "preview", f: () => void) => {
      if (!out(e)) return f();
      later[side] = f;
      const o = new ResizeObserver(() => { if (out(e)) return; o.disconnect(); delete later[side]; f(); });
      o.observe(e); signal.addEventListener("abort", () => o.disconnect());
    };
    if (s) put(src, "src", () => {
      // (the cursor first, the scroll after: placing the cursor can't move the source then)
      const sel = num(s.sel, -1);
      if (sel >= 0 && sel <= src.value.length) src.setSelectionRange(sel, sel);
      const l = hl.children[num(s.line, 0)] as HTMLElement | undefined;
      if (l || s.top) src.scrollTop = l ? l.offsetTop : num(s.top, 0);
    });
    if (p) put(right, "preview", () => {
      // (the group that began on that line; gone, the fraction; else the top: never an error)
      const t = src.value, g = E.groups().find((x) => lineAt(t, x.start) === num(p.anchor, -1));
      if (g) right.scrollTop += g.el.getBoundingClientRect().top - right.getBoundingClientRect().top + num(p.dy, 0);
      else right.scrollTop = Math.max(0, Math.min(1, num(p.frac, 0))) * (right.scrollHeight - right.clientHeight);
    });
  };
  // (once, after the first layout: now if the preview is already there, else at its first render)
  if (E.groups().length) apply(restore());
  else { const off = E.onRendered(() => { off(); apply(restore()); }); signal.addEventListener("abort", off); }
  const kept = keepView(key, read);
  const changed = () => kept.changed();
  // (another view chosen: where a side is now, read before it goes out of sight)
  right.closest(".tex-page")?.addEventListener("click", (e) => { if ((e.target as Element).closest?.(".tex-view")) read(); }, { capture: true, signal });
  for (const [el, evs] of [[src, ["scroll", "keyup", "click"]], [right, ["scroll"]]] as const)
    for (const e of evs) el.addEventListener(e, changed, { passive: true, signal });
  signal.addEventListener("abort", () => kept.stop());
}
