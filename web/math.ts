// Math in Markdown cells: KaTeX, loaded the first time a cell has math.
// Its stylesheet and fonts are served beside this module (dist/katex/), so
// pages elsewhere on the site (web/embed) find them too.
import katex from "katex";
import { newMacros, sharedMacros, unnumbered } from "./math-macros.js";

let css: Promise<void> | null = null;
/** KaTeX's stylesheet, added once: resolved once it has loaded (or failed), so math is first shown already styled. */
export function ready(): Promise<void> {
  // (a page that carries the stylesheet itself, an exported board, has #sb-katex)
  css ??= document.getElementById("sb-katex") ? Promise.resolve() : new Promise<void>((done) => {
    const link = Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("katex/katex.min.css", import.meta.url).href });
    link.onload = link.onerror = () => done();
    document.head.appendChild(link);
  });
  return css;
}
// (which commands KaTeX itself defines, asked once each: a chat's own macros may not redefine them)
const known = new Map<string, boolean>();
/** True when KaTeX has `name` ("\\le") of its own (a command, a symbol or a macro): rendering it alone doesn't fail
 *  with "Undefined control sequence". */
export function defines(name: string): boolean {
  let v = known.get(name);
  if (v === undefined) {
    try { katex.renderToString(name, { throwOnError: true, strict: "ignore" }); v = true; } catch (e) { v = !/Undefined control sequence/.test(String((e as Error)?.message)); }
    known.set(name, v);
  }
  return v;
}
/** Each .math[data-tex] under root, typeset. `macros`: KaTeX macros to use (a chat's: agents/chat-macros.ts), copied for
 *  each formula so a \gdef in one can't leak into the next; KaTeX's own maxExpand bounds them. `tex`: each formula's
 *  source as it's rendered (a chat's: its definitions taken out, since they apply through `macros`). `together` (without
 *  `macros`): what one defines at its top level (\newcommand, \def) the later ones know. */
export function typeset(root: Element, opts: { macros?: Record<string, string>; tex?: (s: string) => string; together?: boolean } = {}) {
  void ready();
  const shared = newMacros();
  for (const el of root.querySelectorAll<HTMLElement>(".math[data-tex]")) {
    try {
      const tex = opts.tex ? opts.tex(el.dataset.tex ?? "") : el.dataset.tex ?? "";
      katex.render(tex, el, { displayMode: el.classList.contains("display"), throwOnError: false, output: "htmlAndMathml", ...(opts.macros ? { macros: { ...opts.macros }, maxExpand: 1000 } : opts.together ? sharedMacros(tex, shared) : {}) });
      if (opts.together) unnumbered(el);
    } catch {
      // left as the source text
    }
  }
}
