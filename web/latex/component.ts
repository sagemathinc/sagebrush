// The LaTeX editor as a component (for the Sage agent's "LaTeX proof" answers on the questions site): the editor and
// its live preview in a box of the host's page, with no files, no Save and no title bar. The host keeps the text
// (onChange) and may read the preview's groups and their source ranges, to anchor a grader's annotations.
// Offsets are JS string indices into getText() (UTF-16 code units, as a textarea's selectionStart).
// (in the page module, /sagebrush-latex.js, beside mount(): the worker and the core are shared, not bundled twice)
import { createEditor } from "./editor";
import { admitInput, engineInputs, includedCount, type Known } from "./inputs";
import { PAGE_CSS } from "./style";

export type LatexEditor = {
  getText(): string;
  setText(text: string): void;
  rendered(): Promise<void>;
  previewRoot(): HTMLElement;
  groups(): { el: HTMLElement; start: number; end: number }[];
  sourceRangeOf(range: Range): { start: number; end: number } | null;
  previewRangesOf(start: number, end: number): HTMLElement[];
  on(ev: "rendered", f: () => void): () => void;
  destroy(): void;
  /** The code items of the text the preview shows (the check's), or null while it is behind. */
  items(): unknown[] | null;
  /** Draws the preview again (after the host changed `opts.sage`'s results). */
  redraw(): void;
};

// (in a box: the page's own rules, under .tex-page, with these on top)
const EMBED_CSS = `
.tex-page.tex-embed { position: relative; inset: auto; left: auto; width: 100%; height: 100%; min-height: 240px; z-index: auto; border: 1px solid #d5d9d6; border-radius: 6px; overflow: hidden; }
body.wsfiles .tex-page.tex-embed { left: auto; }
.tex-page.tex-embed .page { margin: 8px auto; padding: 16px 20px 24px 20px; }
.tex-page.tex-embed .tex-status { padding: 2px 8px; font-size: 12px; min-height: 0; }
@media (max-width: 700px) {
  .tex-page.tex-embed .tex-main { flex-direction: column; }
  .tex-page.tex-embed .tex-left, .tex-page.tex-embed .tex-right { flex: 1 1 50%; display: block; }
  .tex-page.tex-embed .tex-left { border-right: 0; border-bottom: 1px solid #ccc; }
}
.tex-page.tex-embed.tex-only-preview .tex-left { display: none !important; }
/* (a box narrower than 520 px, by its own width, not the window's: the agents pane at 320-520 px, as dragged; source
   above, preview below, each the box's full width, so the source isn't ~18 characters a line and display equations
   and their numbers fit; board's B2-1 and O-1) */
.tex-page.tex-embed { container: sb-tex / inline-size; }
@container sb-tex (max-width: 520px) {
  .tex-page.tex-embed .tex-main { flex-direction: column; }
  .tex-page.tex-embed .tex-left, .tex-page.tex-embed .tex-right { flex: 1 1 50%; display: block; }
  .tex-page.tex-embed .tex-left { border-right: 0; border-bottom: 1px solid #ccc; }
}
`;
let styled = false;

/** The editor in `root` (its children replaced), with `opts.text`. `onChange` is called after the person's edits
 * (debounced, 300 ms; not after the host's own setText); `readOnly` makes the source read only; `layout: "preview"` shows the preview alone (a grader's view).
 * `inputs`: the files \input and \include read, for a text at `docPath` whose files never change (the share page's):
 * `read(path)` gives a path's bytes, null if there is no such file, or throws why it isn't given. */
export function mountEditor(root: HTMLElement, opts: { text: string; onChange?(text: string): void; readOnly?: boolean; layout?: "split" | "preview"; sage?: { wrapper: string | null; saved: unknown[] }; inputs?: { docPath: string; read(path: string): Promise<Uint8Array | null> } }): LatexEditor {
  if (!styled) {
    styled = true;
    const st = document.createElement("style"); st.textContent = PAGE_CSS + EMBED_CSS; document.head.appendChild(st);
    // (KaTeX's stylesheet, from beside this module)
    if (!document.getElementById("sb-katex")) {
      const link = document.createElement("link"); link.id = "sb-katex"; link.rel = "stylesheet"; link.href = new URL("katex/katex.min.css", import.meta.url).href; document.head.appendChild(link);
    }
  }
  root.textContent = "";
  const box = document.createElement("div"); box.className = "tex-page tex-embed" + (opts.layout === "preview" ? " tex-only-preview" : "");
  const status = document.createElement("div"); status.className = "tex-status"; status.setAttribute("role", "status"); status.setAttribute("aria-live", "polite");
  const main = document.createElement("div"); main.className = "tex-main";
  const left = document.createElement("div"); left.className = "tex-left";
  const right = document.createElement("div"); right.className = "tex-right";
  const preview = document.createElement("div"); preview.className = "page tex-preview";
  right.appendChild(preview); main.append(left, right); box.append(main, status); root.appendChild(box);
  let timer: ReturnType<typeof setTimeout> | undefined, gone = false;
  // (\input and \include: each path TeX would look at asked of the host once, in TeX's order, and bounded as the page
  //  bounds them (inputs.ts); the host's files never change, so none is read again)
  const ri = opts.inputs;
  const inputs = ri ? { docPath: ri.docPath, known: new Map<string, Known>(), version: 0 } : undefined;
  const wanted = new Set<string>();
  let kept = 0, reading = false;
  const readInputs = async (refs: string[]) => {
    if (!ri || !inputs) return;
    for (const p of engineInputs(inputs.docPath, inputs.known).wanted(refs)) wanted.add(p);
    if (reading || !wanted.size) return;
    reading = true;
    let changed = false;
    try {
      for (const p of wanted) {
        wanted.delete(p);
        if (inputs.known.has(p) || inputs.known.size >= 1024) continue;
        let k: Known;
        try {
          const b = await ri.read(p);
          k = b === null ? { absent: true } : admitInput(b, kept, includedCount(inputs.known as Map<string, Known>), undefined, p);
          if (b && "text" in k) kept += b.length;
        } catch (e) { k = { why: String((e as Error)?.message ?? e).slice(0, 200) }; }
        if (gone) return;
        inputs.known.set(p, k); changed = true;
      }
    } finally { reading = false; }
    if (changed && !gone) { inputs.version++; E.request(); }
  };
  const E = createEditor({
    left, right, preview, text: opts.text, readOnly: !!opts.readOnly, sage: opts.sage,
    workerUrl: new URL("sagebrush-latex-worker.js", import.meta.url),
    say: (t) => { status.textContent = t; },
    onEdit: () => { if (!opts.onChange) return; clearTimeout(timer); timer = setTimeout(() => opts.onChange!(E.getText()), 300); },
    ...(inputs ? { inputs, onInputRefs: (refs: string[]) => void readInputs(refs) } : {}),
  });
  return {
    ...viewOf(E),
    setText: (t) => E.setText(t),
    destroy: () => { gone = true; clearTimeout(timer); E.destroy(); root.textContent = ""; },
    items: () => E.lastCheck()?.sage ?? null,
    redraw: () => E.request(),
  };
}

/** An editor's preview as the comments read it (and as mountEditor's host does): shared by the component and the page. */
export function viewOf(E: ReturnType<typeof createEditor>): Omit<LatexEditor, "setText" | "destroy" | "items" | "redraw"> {
  return {
    getText: () => E.getText(),
    // (resolves once the preview shows the text as it is now: at once if it already does)
    rendered: () => new Promise<void>((res) => { if (E.posCurrent()) return res(); const off = E.onRendered(() => { off(); res(); }); }),
    previewRoot: () => E.preview,
    groups: () => E.groups(),
    // a selection in the preview: its group's source range, narrowed to the selected text when that text is found in
    // it (as the double-click does); null while the preview is behind the source, or outside the groups
    sourceRangeOf: (range) => {
      if (!E.posCurrent()) return null;
      const k = E.groupOf(range.startContainer);
      return k < 0 ? null : E.findIn(k, range.toString());
    },
    // the groups whose source ranges meet [start, end) (a point, start === end, meets the group it falls in)
    previewRangesOf: (start, end) => E.groups().filter((g) => (start === end ? g.start <= start && start < g.end : g.start < end && start < g.end)).map((g) => g.el),
    on: (_ev, f) => E.onRendered(f, true),
  };
}
