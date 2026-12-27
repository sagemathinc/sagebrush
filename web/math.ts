// Math in Markdown cells: KaTeX, loaded the first time a cell has math.
// Its stylesheet and fonts are served beside this module (dist/katex/), so
// pages elsewhere on the site (web/embed) find them too.
import katex from "katex";
import { newMacros, sharedMacros, unnumbered } from "./math-macros.js";

let css: Promise<void> | null = null;
/** KaTeX's stylesheet, added once, and the fonts nearly every formula has: resolved once they are there (or failed, or
 *  haven't come in 3 s), so math is first shown as it stays. (A line with a formula is half a pixel higher in KaTeX's font
 *  than in the one that stands in for it till then: all below it would move as the font comes.) */
export function ready(): Promise<void> {
  // (a page that carries the stylesheet itself, an exported board, or has asked for it already, agents/first-paint.js, has
  //  #sb-katex: a link's sheet is there once it has loaded)
  css ??= Promise.race([new Promise<void>((done) => {
    const has = document.getElementById("sb-katex");
    if (has && !(has instanceof HTMLLinkElement && !has.sheet)) return done();
    const link = has ?? Object.assign(document.createElement("link"), { rel: "stylesheet", href: new URL("katex/katex.min.css", import.meta.url).href });
    for (const e of ["load", "error"]) link.addEventListener(e, () => done());
    if (!has) document.head.appendChild(link);
  }).then(() => Promise.all(FONTS.map((f) => document.fonts.load(f)))), new Promise((r) => setTimeout(r, 3000))]).then(() => {}, () => {});
  return css;
}
const FONTS = ["1em KaTeX_Main", "italic 1em KaTeX_Math", "1em KaTeX_Size1", "1em KaTeX_Size2"];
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
 *  `macros`): what one defines at its top level (\newcommand, \def) the later ones know. `still`: put there once the fonts
 *  they're set in are there, the rarer ones too (\mathbb, \mathbf), all at once; at once if they are already. */
export function typeset(root: Element, opts: { macros?: Record<string, string>; tex?: (s: string) => string; together?: boolean; still?: boolean } = {}) {
  void ready();
  const shared = newMacros(), made: [HTMLElement, HTMLElement, string | undefined][] = [];
  for (const el of root.querySelectorAll<HTMLElement>(".math[data-tex]")) {
    try {
      const tex = opts.tex ? opts.tex(el.dataset.tex ?? "") : el.dataset.tex ?? "", into = opts.still ? document.createElement("span") : el;
      if (opts.still) made.push([el, into, el.dataset.tex]);
      katex.render(tex, into, { displayMode: el.classList.contains("display"), throwOnError: false, output: "htmlAndMathml", ...(opts.macros ? { macros: { ...opts.macros }, maxExpand: 1000 } : opts.together ? sharedMacros(tex, shared) : {}) });
      if (opts.together) unnumbered(into);
    } catch {
      // left as the source text
    }
  }
  // (one whose source is another by then has been, or will be, typeset anew)
  const put = () => { for (const [el, into, tex] of made) if (into.firstChild && el.dataset.tex === tex) el.replaceChildren(...into.childNodes); };
  const wait = made.length ? fontsOf(made.map((m) => m[1])) : null;
  if (wait) void wait.then(put); else put();
}
// (the classes of KaTeX's parts whose fonts have been asked for and are there: which font a part has goes by them)
const there = new Set<string>();
/** The fonts `boxes`, formulas typeset and not in the page yet, are set in, loaded: null if they are there; else done once
 *  they are, or haven't come in 3 s. The browser says which: it asks for a font as what's set in it is laid out, seen or not. */
function fontsOf(boxes: HTMLElement[]): Promise<void> | null {
  const names = new Set(boxes.flatMap((b) => [...b.querySelectorAll("[class]")].map((e) => e.getAttribute("class")!)));
  if ([...names].every((c) => there.has(c))) return null;
  const off = document.createElement("div");
  off.style.cssText = "position: fixed; top: 0; left: 0; width: 0; height: 0; overflow: hidden; visibility: hidden";
  off.append(...boxes);
  document.body.append(off);
  off.getBoundingClientRect();
  const late = [...document.fonts].filter((f) => f.status === "loading" && /^["']?KaTeX_/.test(f.family)), all = () => { for (const c of names) there.add(c); };
  off.remove();
  if (!late.length) { all(); return null; }
  return Promise.race([Promise.all(late.map((f) => f.loaded)).then(all), new Promise<void>((r) => setTimeout(r, 3000))]).catch(() => {});
}
