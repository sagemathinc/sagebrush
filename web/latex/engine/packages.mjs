// Packages in the LaTeX preview: which ones it draws, which ones need nothing drawn, and what it says about the rest.
// A reviewed list, the engine's (the renderer says the packages, the worker and the CLI classify) (William, Dec 7 2026: a package that doesn't exist is an error, as LaTeX's; a real package the
// preview doesn't support is said once, at its \usepackage; an environment it can't draw is a placeholder naming it).
//   SUPPORTED: what the preview draws (all of the package, or the parts documents use: articles/latex/02-how-it-differs.md).
//   HARMLESS: packages whose effect the preview doesn't need to show (encodings, fonts, page layout, spacing, headers,
//     programming helpers): nothing is said. Their commands, if the preview doesn't know one, are still said one by one.
//   boxPackage: drawn by the lazy chunk unless a local package supplies the name.
//   Anything else: "package" problems, made exact by classify() with the names chunk (tex-names.ts): a package TeX Live
//   doesn't have is LaTeX's "File `x.sty' not found"; one it has is "not supported in the preview yet".
export const SUPPORTED = new Set([
  // mathematics (KaTeX)
  "amsmath", "amssymb", "amsfonts", "amsthm", "amscd", "mathtools", "latexsym", "bm", "mathrsfs", "cancel", "gensymb",
  "upgreek", "stmaryrd", "dsfont", "bbm",
  // structure, text, lists, references
  "enumitem", "enumerate", "verbatim", "url", "hyperref", "cleveref", "nameref", "xspace", "appendix", "makeidx", "todonotes",
  "fancybox", "ulem", "soul",
  // floats, graphics, tables
  "graphicx", "graphics", "float", "caption", "wrapfig", "pdfpages", "booktabs", "tabularx", "longtable", "array",
  "multicol", "xcolor", "color",
  // code
  "listings", "minted", "fancyvrb",
  // citations
  "natbib", "cite",
  // TikZ
  "tikz", "pgf",
  // Sagebrush's code in documents
  "sagetex", "pythontex",
]);
export const HARMLESS = new Set([
  // input and font encodings, fonts
  "inputenc", "fontenc", "textcomp", "lmodern", "times", "mathptmx", "helvet", "courier", "palatino", "mathpazo", "charter",
  "newtxtext", "newtxmath", "txfonts", "pxfonts", "fourier", "libertine", "fontspec", "unicode-math", "cmap", "microtype",
  "anyfontsize", "babel", "polyglossia", "csquotes", "lua-unicode-math",
  // page layout, spacing, headers and footers
  "geometry", "fullpage", "fancyhdr", "setspace", "indentfirst", "parskip", "ragged2e", "lastpage", "titlesec",
  "titletoc", "tocloft", "tocbibind", "sectsty", "footmisc", "placeins", "afterpage", "changepage", "hyphenat", "lineno",
  "chngcntr", "titling", "authblk", "eso-pic", "lscape", "pdflscape", "flafter", "needspace", "bookmark",
  // programming and engine helpers
  "etoolbox", "xparse", "calc", "ifthen", "ifxetex", "ifluatex", "ifpdf", "iftex", "kvoptions", "epstopdf", "xkeyval",
  "keyval", "comment", "import", "subfiles", "datetime", "scrhack",
]);
// (LaTeX's standard classes and the ones the preview draws: any other may define commands of its own)
export const STANDARD_CLASSES = new Set(["article", "report", "book", "letter", "minimal", "proc", "slides", "amsart", "amsbook", "amsproc", "beamer"]);
// (a drawing environment the preview doesn't draw, and the package it comes from: its placeholder names both. Not a box
//  of text (mdframed, algorithmic): its content is shown in a plain box, as before)
export const ENV_PACKAGE = {
  tikzcd: "tikz-cd", psmatrix: "pst-node", pspicture: "pstricks", axis: "pgfplots", circuitikz: "circuitikz", forest: "forest", xy: "xy",
};

// These also need the ordinary local package lookup. The renderer supplies them only in its absence.
export const boxPackage = (name, where) => (name === "tcolorbox" || name === "framed") && where[name] !== "local";

/** The packages a \usepackage line names that the preview neither draws nor ignores: a "package" problem each. */
export function needsSaying(name) { return !SUPPORTED.has(name) && !HARMLESS.has(name); }

const hasOpt = (opt, o) => String(opt ?? "").split(",").some((x) => x.trim() === o);
/** Whether equations are numbered on the left after this class or package, was: before it (amsmath's own option, which mathtools and empheq pass on, has the last word). */
export const numbersLeft = (kind, names, opt, was) => kind === "pkg" ? (names.some((n) => /^(?:amsmath|mathtools|empheq)$/.test(n)) ? !hasOpt(opt, "reqno") && (was || hasOpt(opt, "leqno")) : was)
  : /^ams(art|book|proc)$/.test(names) ? !hasOpt(opt, "reqno") : hasOpt(opt, "leqno");
/** Whether amsmath may be loaded with these: with it \nonumber takes an equation's number away, without it the number stays
 * (pdflatex, each class named here and each package the preview knows). One not known counts as loading it. */
export const mayLoadAms = (kind, names, opt) => kind === "pkg" ? names.some((n) => /^(amsmath|mathtools|newtxmath|(lua-)?unicode-math)$/.test(n) || needsSaying(n))
  : !/^((ext)?(article|report|book)|letter|proc|scr(artcl|reprt|book)|memoir|IEEEtran|llncs|elsarticle|revtex4-[12]|achemso|mnras)$/.test(names) || hasOpt(opt, "amsmath");

/** Whether the problems need the names chunk to be made exact. */
export function needsNames(problems) { return problems.some((p) => p.kind === "package" || p.kind === "command" || p.kind === "precommand"); }

/** Without the names (their chunk failed): a package said as unsupported; what only the names could make exact, not
 * said (a preamble command, a harmless package). */
export function unclassified(problems) {
  return problems.filter((p) => p.kind !== "precommand" && p.kind !== "quietpackage").map((p) => (p.kind === "package" ? { ...p, kind: "unsupported" } : p));
}
