// A block of text pasted into the agents page's composer, as CoCalc's chat has it (William, Dec 19: "it shows a preview
// and options: Markdown, Code Block, and a heuristic guess at the code type (e.g. LaTeX), with a default ... control+shift+v
// is always just unformatted paste. This helps enormously when composing messages to AI").
// - A paste of two lines or more, or of PASTE_MIN_CHARS characters, is pasted as it always was, and a bar over the
//   composer offers what it could be instead: [Markdown] (as pasted) [Code block] (fenced) [the language guessed]
//   (fenced with that language), one of them highlighted: the guess where there is one, Markdown for prose and Markdown,
//   Code block otherwise. Enter or a click takes it (Tab moves the highlight), Esc keeps it as pasted; typing on, or
//   leaving the composer, keeps it as pasted too.
// - A smaller paste, a paste into a fenced code block or display math, and Ctrl+Shift+V (Cmd+Shift+V) paste as before,
//   with no bar.
// The behaviour, its threshold (CoCalc: any paste of two lines or more) and the Markdown-or-code hints are adapted from
// CoCalc's frontend (editors/slate/format/auto-format.ts, slate/elements/code-block/editable.tsx's markdownCandidate and
// shouldPreferRichText, misc/detect-language.ts), by permission of the copyright owner; written afresh here.
import { kindOf, splitBlocks, type BlockEditor } from "../../board/blocks";
import { insertText } from "./insert";

/** A pasted text's language, as fenced: `fence` is the fence's info string ("" for none). */
export interface PasteLang { id: string; fence: string; label: string }

/** Below this many characters, a one-line paste is pasted with no bar. */
export const PASTE_MIN_CHARS = 400;
/** A language is guessed only from this score up (the sum of its features' weights, each feature counted at most 5 times). */
export const GUESS_MIN = 4;

/** Whether a paste gets the bar: two non-blank lines or more, or a long line. */
export function isBlockPaste(text: string): boolean {
  const t = text.trim();
  return /\n/.test(t) || t.length >= PASTE_MIN_CHARS;
}

/** Whether a paste after `before` (the field's text up to the caret) goes into a fenced code block or display math still
 *  open there: it's code already. */
export const inOpenBlock = (before: string) => { const last = splitBlocks(before + "\nx").at(-1); return !!last && ["code", "math"].includes(kindOf(last.src)); };

// ---- the guess

type Feature = [RegExp, number, number?]; // a pattern (global), its weight per match, at most this many matches (5)
const L = (id: string, fence: string, label: string): PasteLang => ({ id, fence, label });
const LANG = {
  python: L("python", "python", "Python"), sage: L("sage", "sage", "Sage"), latex: L("latex", "latex", "LaTeX"),
  matlab: L("matlab", "matlab", "MATLAB"), magma: L("magma", "magma", "Magma"), r: L("r", "r", "R"), json: L("json", "json", "JSON"),
  shell: L("shell", "bash", "Shell"), ts: L("ts", "ts", "TypeScript"), js: L("js", "js", "JavaScript"), c: L("c", "c", "C"),
  cpp: L("cpp", "cpp", "C++"), rust: L("rust", "rust", "Rust"), diff: L("diff", "diff", "Diff"),
  traceback: L("traceback", "text", "Traceback"), log: L("log", "text", "Log"),
  markdown: L("markdown", "", "Markdown"), table: L("table", "", "Markdown table"),
};

const PY: Feature[] = [
  [/^[ \t]*def \w+\s*\(.*\)\s*(->\s*[^:\n]+)?:[ \t]*$/gm, 4],
  [/^[ \t]*import [\w.]+(\s+as \w+)?(,\s*[\w.]+)*[ \t]*$/gm, 3],
  [/^[ \t]*from [\w.]+ import /gm, 4],
  [/^[ \t]*class \w+(\(.*\))?:[ \t]*$/gm, 4],
  [/^[ \t]*(if|elif|else|for|while|with|try|except|finally)\b[^\n{};]*:[ \t]*(#.*)?$/gm, 2],
  [/\bself\./g, 1],
  [/\b(None|True|False)\b/g, 1],
  [/\b(print|len|range|enumerate|isinstance|zip)\(/g, 1],
  [/^[ \t]*(>>>|\.\.\.) /gm, 3],
  [/"""|'''/g, 2],
  [/\bf"[^"\n]*\{/g, 2],
  [/^[ \t]*return\b[^;\n]*$/gm, 1],
];
// (Sage: Python and these; a guess of Sage needs one of them)
const SAGE: Feature[] = [
  [/\b(QQ|ZZ|RR|CC|RDF|CDF|QQbar|GF|Zmod|IntegerModRing|PolynomialRing|PowerSeriesRing|LaurentSeriesRing|EllipticCurve|NumberField|CyclotomicField|QuadraticField|FiniteField|MatrixSpace|VectorSpace|ModularForms|CuspForms|ModularSymbols|DirichletGroup|SymmetricGroup|AbelianGroup|HyperellipticCurve|LFunction)\b/g, 3],
  [/\w\.<\w+(,\s*\w+)*>\s*=/g, 6],
  [/^sage: /gm, 6],
  [/\bvar\(\s*['"]/g, 3],
  [/\b(implicit_plot|plot3d|parametric_plot|list_plot|integrate|is_prime|next_prime|factor|divisors|euler_phi|kronecker|binomial)\(/g, 1],
  [/\.(class_number|discriminant|conductor|rank|torsion_order|change_ring|base_ring|charpoly|minpoly|q_expansion)\(/g, 2],
];
const MAGMA: Feature[] = [
  [/:=/g, 3],
  [/\bend (for|if|while|function|procedure|intrinsic|case);/g, 4],
  [/\w+<[\w,\s]+>\s*:=/g, 5],
  [/\b(Rationals|Integers|RealField|ComplexField|RationalField|IntegerRing|FiniteField|Factorization|Discriminant|Conductor|Generators|Ngens|IsPrime|NextPrime|Seqset|Setseq|ClassGroup|MordellWeilGroup|DivisionPolynomial|Eltseq|Coefficients)\(/g, 2],
  [/\[\s*[\w()]+\s*:\s*\w+\s+in\s+/g, 3],
  [/\[\s*-?\d+\s*\.\.\s*\w+\s*\]/g, 2],
  [/^[ \t]*(for|while)\b[^\n;]*\bdo[ \t]*$/gm, 2],
  [/^[ \t]*(if|elif)\b[^\n;]*\bthen[ \t]*$/gm, 2],
  [/;[ \t]*$/gm, 1],
];
const MATLAB: Feature[] = [
  [/^[ \t]*%%/gm, 2],
  [/^[ \t]*%(?!%)/gm, 1],
  [/^[ \t]*function\s+(\[[^\]\n]*\]|\w+)\s*=\s*\w+\s*\(/gm, 5],
  [/^[ \t]*end[ \t]*;?[ \t]*$/gm, 2],
  [/^[ \t]*for\s+\w+\s*=\s*[^:\n]+:[^\n]*$/gm, 3],
  [/(?<![.\w])(disp|fprintf|num2str|numel|linspace|zeros|ones|eye|repmat|reshape|cellfun|arrayfun|isempty|figure|xlabel|ylabel)\(/g, 2],
  [/[\w)\]]\s*\.[*^/]/g, 2],
  [/^[ \t]*\w+(\([^)\n]*\))?\s*=\s*\[[^\]\n]*\];/gm, 2],
  [/\b(elseif|endfunction|endfor|endif|endwhile)\b/g, 2],
  [/~=/g, 2],
  [/\bhold on\b|\bclose all\b|\bclear all\b|\bclc\b/g, 3],
];
const LATEX: Feature[] = [
  [/\\(documentclass|usepackage|begin|end)\s*[{[]/g, 3],
  [/\\(section|subsection|subsubsection|chapter|label|ref|eqref|cite|item|emph|textbf|textit|mathbb|mathcal|mathrm|frac|dfrac|sqrt|sum|int|prod|lim|alpha|beta|gamma|delta|epsilon|varepsilon|lambda|theta|pi|sigma|omega|infty|cdot|leq|geq|neq|subseteq|mapsto|left|right|quad|text|operatorname|hline|newcommand|renewcommand|maketitle|title|author|includegraphics|caption|footnote|href)\b/g, 2],
  [/\$\$|\\\[|\\\]/g, 2],
  [/(^|[^\\$\w])\$[^$\s\\][^$\n]*?[^$\s\\]?\$(?![\w$])/gm, 1],
  [/\\\\[ \t]*$/gm, 1],
];
const R: Feature[] = [
  [/\b(library|require|suppressPackageStartupMessages)\(\s*\w+\s*\)/g, 4],
  [/<-\s*function\s*\(/g, 4],
  [/[\w)\]]\s*<-\s/g, 2],
  [/\bc\(/g, 2],
  [/%>%|%in%|\|>/g, 3],
  [/\b(data\.frame|read\.csv|write\.csv|ggplot|aes|geom_\w+|lm|glm|sapply|lapply|vapply|tapply|mutate|group_by|summarise|tibble|paste0|is\.na|nrow|ncol|seq_len|rnorm|runif|set\.seed)\(/g, 2],
  [/[a-z]\$[a-z]/gi, 1],
  [/\b(TRUE|FALSE|NULL|NA)\b/g, 1],
];
const SHELL: Feature[] = [
  [/^[ \t]*\$ \S/gm, 3],
  [/^[ \t]*(\$\s+)?(sudo|apt|apt-get|brew|yum|dnf|pacman|cd|ls|pwd|mkdir|rm|cp|mv|cat|echo|source|chmod|chown|grep|find|curl|wget|git|pip|pip3|npm|npx|pnpm|yarn|bun|cargo|make|docker|kubectl|ssh|scp|tar|unzip|python|python3|node|sage|conda|uv|tail|head|ps|kill|systemctl|journalctl)\s/gm, 2],
  [/^[ \t]*export [A-Za-z_]\w*=/gm, 3],
  [/;\s*(then|do)[ \t]*$/gm, 3],
  [/^[ \t]*(fi|done|esac)[ \t]*$/gm, 3],
  [/\$\(|\$\{\w+\}/g, 1],
  [/\s(&&|\|\|)\s/g, 1],
  [/\s--?[a-z][\w-]*/g, 0.5, 6],
  [/[^|]\|[ \t]*(grep|sed|awk|sort|uniq|head|tail|wc|xargs|tee|less|jq)\b/g, 2],
];
const JS: Feature[] = [
  [/\b(const|let|var)\s+[\w{[]/g, 2],
  [/=>/g, 2],
  [/\bfunction\s*\w*\s*\([^)\n]*\)\s*\{/g, 2],
  [/\bconsole\.\w+\(/g, 3],
  [/\brequire\(\s*["']/g, 3],
  [/^[ \t]*import\s+[\w{*][^;\n]*\s+from\s+["']/gm, 4],
  [/^[ \t]*export\s+(default|const|function|class|async|interface|type|let)\b/gm, 3],
  [/===|!==/g, 2],
  [/\b(document|window)\.\w+/g, 2],
  [/;[ \t]*$/gm, 0.5],
];
// (TypeScript: JavaScript and these)
const TS: Feature[] = [
  [/\binterface\s+\w+\s*(<[^>\n]*>)?\s*(extends\s+[^{\n]+)?\{/g, 4],
  [/\btype\s+\w+(<[^>\n]*>)?\s*=/g, 3],
  [/[\w)?]\s*:\s*(string|number|boolean|void|any|unknown|never|Record<|Promise<|Array<|readonly )/g, 3],
  [/\bas\s+(const|string|number|any|unknown)\b/g, 3],
  [/\b(readonly|implements|namespace|declare|enum)\s+\w/g, 2],
];
const C: Feature[] = [
  [/^[ \t]*#include\s*[<"]/gm, 4],
  [/^[ \t]*#(define|ifdef|ifndef|endif|pragma)\b/gm, 3],
  [/\bint\s+main\s*\(/g, 4],
  [/\b(printf|scanf|malloc|calloc|realloc|free|sizeof|memcpy|memset|strlen|strcmp)\s*\(/g, 2],
  [/^[ \t]*(static\s+)?(int|void|char|double|float|long|unsigned|size_t|bool)\s+\**\w+\s*\([^)\n]*\)\s*\{?[ \t]*$/gm, 3],
  [/\b(unsigned|size_t|uint\d+_t|int\d+_t|struct|typedef)\s+\**\w/g, 1],
  [/\w->\w/g, 1],
  [/;[ \t]*$/gm, 0.5],
];
// (C++: C and these)
const CPP: Feature[] = [
  [/\bstd::/g, 3],
  [/#include\s*<(iostream|vector|string|map|unordered_map|memory|algorithm|functional|cstdio|cstdlib|cmath)>/g, 4],
  [/\btemplate\s*</g, 3],
  [/\b(cout|cin|cerr|endl)\b/g, 3],
  [/\b(nullptr|constexpr|virtual|override)\b|\b(public|private|protected):/g, 2],
  [/\bclass\s+\w+\s*(:\s*(public|private)\s+\w+\s*)?\{/g, 2],
  [/\bauto\s+[&\w]/g, 1],
];
const RUST: Feature[] = [
  [/\bfn\s+\w+\s*(<[^>\n]*>)?\s*\(/g, 4],
  [/\blet\s+mut\s/g, 4],
  [/\bimpl(<[^>\n]*>)?\s+\w|\bpub(\(crate\))?\s+(fn|struct|enum|mod|trait|const|use)\b|\buse\s+(std|crate|super)::|\btrait\s+\w+|#\[(derive|cfg|test)/g, 3],
  [/\b\w+!\s*[([]/g, 2],
  [/\b(Some|Ok|Err)\(/g, 2],
  [/&mut\s|&self\b|->\s*(Self|Result|Option|Vec|String|bool|u\d+|i\d+|usize|f64)\b/g, 3],
  [/\b(u8|u16|u32|u64|usize|isize|i32|i64|f32|f64|&str)\b/g, 1],
];
const MD: Feature[] = [
  [/^#{2,6}[ \t]+\S/gm, 3],
  [/^#[ \t]+\S/gm, 1],
  [/^[ \t]*[-*+][ \t]+\S/gm, 1],
  [/^[ \t]*\d+\.[ \t]+\S/gm, 1],
  [/\[[^\]\n]+\]\([^)\s]+\)/g, 3],
  [/\*\*[^*\n]+\*\*/g, 2],
  [/(^|\s)`[^`\n]+`/g, 1],
  [/^[ \t]*(```|~~~)/gm, 4],
  [/^>[ \t]/gm, 1],
];

function score(text: string, fs: Feature[]): number {
  let s = 0;
  for (const [re, w, cap = 5] of fs) {
    let n = 0;
    re.lastIndex = 0;
    while (n < cap && re.exec(text)) n++;
    re.lastIndex = 0;
    s += n * w;
  }
  return s;
}

const lines = (t: string) => t.split("\n").filter((l) => l.trim() !== "");

/** The language of a pasted text, from a few decisive signs (JSON that parses, a traceback, a log, a Markdown table, a
 *  diff, a #! line) and otherwise the best score of each language's features; null if nothing scores GUESS_MIN. */
export function guessLanguage(text: string): PasteLang | null {
  const t = text.replace(/\r\n?/g, "\n").trim();
  if (!t) return null;
  if (/^[[{]/.test(t)) { try { JSON.parse(t); return LANG.json; } catch {} }
  const ls = lines(t);
  if (/^Traceback \(most recent call last\)|Traceback \(most recent call last\):?\s*$/m.test(t) || /^\s*File "[^"\n]+", line \d+/m.test(t) && /^\w+(Error|Exception|Interrupt)\b/m.test(t)) return LANG.traceback;
  const frames = t.match(/^[ \t]+at\s+\S.*(:\d+(:\d+)?\)?|\(native\)|\(Native Method\))[ \t]*$/gm)?.length ?? 0;
  if (frames >= 2 || /^thread '[^'\n]*' panicked at/m.test(t)) return LANG.traceback;
  const stamped = t.match(/^\[?(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}|\d{2}:\d{2}:\d{2}[.,\s]|[A-Z][a-z]{2}\s+\d{1,2} \d{2}:\d{2}:\d{2}|(INFO|WARN|WARNING|ERROR|DEBUG|TRACE|FATAL)\b)/gm)?.length ?? 0;
  if (stamped >= 2 && stamped >= ls.length * 0.4) return LANG.log;
  if (/^[ \t]*\|?[ \t]*:?-{3,}:?[ \t]*(\|[ \t]*:?-{3,}:?[ \t]*)+\|?[ \t]*$/m.test(t) && /\|/.test(ls[0])) return LANG.table;
  if (/^diff --git |^--- a\/.*\n\+\+\+ b\/|^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/m.test(t)) return LANG.diff;
  const bang = /^#!\S*\/(env\s+)?(\w+)/.exec(t)?.[2];
  if (bang && /^(ba|z|k|da)?sh$/.test(bang)) return LANG.shell;
  if (bang && /^python/.test(bang)) return LANG.python;
  const py = score(t, PY), sageOnly = score(t, SAGE), js = score(t, JS), tsOnly = score(t, TS), c = score(t, C), cppOnly = score(t, CPP);
  const scores: [PasteLang, number][] = [
    [LANG.python, py], [LANG.sage, sageOnly ? py + sageOnly : 0], [LANG.latex, score(t, LATEX)], [LANG.matlab, score(t, MATLAB)],
    [LANG.magma, score(t, MAGMA)], [LANG.r, score(t, R)], [LANG.shell, score(t, SHELL)], [LANG.js, js], [LANG.ts, tsOnly ? js + tsOnly : 0],
    [LANG.c, c], [LANG.cpp, cppOnly ? c + cppOnly : 0], [LANG.rust, score(t, RUST)], [LANG.markdown, score(t, MD)],
  ];
  // (the best; on a tie, the earlier: Python before Sage only when Sage adds nothing, which can't tie)
  let best: [PasteLang, number] = [LANG.markdown, 0];
  for (const s of scores) if (s[1] > best[1]) best = s;
  return best[1] >= GUESS_MIN ? best[0] : null;
}

// (signs of code, for a text with no language guessed: then Code block is the default, else Markdown; CoCalc's hints)
const CODE_HINTS = [/;[ \t]*$/m, /[{}]/, /=>|::|->|<-|\+=|-=|\*=|\/=|==|!=|<=|>=/, /^\s*(def|class|function|import|from|#include|using|public|private|static)\b/m, /^\s*[A-Za-z_]\w*\s*=\s*\S/m, /^\s*(if|for|while|switch|case|return)\b/m];

export type PasteChoice = "markdown" | "code" | "lang";
/** What a paste could be, and which of those is the default: the language guessed (a code language), else Markdown for
 *  Markdown and prose, else a code block. */
export function pasteChoices(text: string): { guess: PasteLang | null; lang: PasteLang | null; choices: PasteChoice[]; default: PasteChoice } {
  const guess = guessLanguage(text);
  const lang = guess && guess.fence !== "" ? guess : null;
  const choices: PasteChoice[] = lang ? ["markdown", "code", "lang"] : ["markdown", "code"];
  const md = guess?.id === "markdown" || guess?.id === "table" || (!guess && !CODE_HINTS.some((re) => re.test(text)));
  return { guess, lang, choices, default: lang ? "lang" : md ? "markdown" : "code" };
}

/** `text` fenced, with `lang` its info string: a fence longer than any run of backticks in it, the text's blank lines
 *  at its start and end left out; on lines of its own, given what comes before and after it. */
export function fenced(text: string, lang: string, before = "", after = ""): string {
  const body = text.replace(/\r\n?/g, "\n").replace(/^([ \t]*\n)+/, "").replace(/\s+$/, "");
  const run = Math.max(2, ...(body.match(/`+/g) ?? []).map((r) => r.length));
  const f = "`".repeat(run + 1);
  return (before && !before.endsWith("\n") ? "\n" : "") + `${f}${lang}\n${body}\n${f}` + (after && !after.startsWith("\n") ? "\n" : "");
}

// ---- the bar

const CSS = `
.sp-bar { position: absolute; left: 10px; right: 10px; bottom: calc(100% + 6px); z-index: 35; border: 1px solid var(--line, #e3e0d6); border-radius: 10px; background: var(--card, #fff); box-shadow: 0 6px 24px rgba(0,0,0,.13); padding: 8px 10px; font-size: 13px; }
.sp-bar .sp-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
.sp-bar .sp-what { flex: 1; color: var(--muted, #6b6a63); min-width: 10em; }
.sp-bar .sp-btns { display: flex; gap: 6px; }
.sp-bar button { font: inherit; font-size: 13px; padding: 3px 10px; border-radius: 7px; border: 1px solid var(--line, #e3e0d6); background: var(--card, #fff); cursor: pointer; }
.sp-bar button:hover { border-color: light-dark(#b5b0a0, #606461); }
.sp-bar button.on { background: var(--accent2, #4a6b49); border-color: transparent; color: light-dark(#fff, #10140f); }
.sp-bar pre { margin: 6px 0 0; padding: 5px 8px; max-height: 7.5em; overflow: hidden; background: var(--code, #f4f2ec); border-radius: 6px; font-size: 12px; line-height: 1.45; white-space: pre; color: var(--ink, #24231f); }
.sp-bar .sp-more { color: var(--muted, #6b6a63); font-style: italic; }
.sp-bar .sp-keys { margin-top: 4px; font-size: 11.5px; color: var(--muted, #6b6a63); }
`;
const NAMES: Record<PasteChoice, string> = { markdown: "Markdown", code: "Code block", lang: "" };

export interface SmartPaste {
  /** The bar shown, if it is. */
  readonly open: boolean;
  /** The composer's text changed (by the person, or set by the page): the bar goes, the paste kept as pasted. */
  changed(): void;
  /** The bar goes; the paste stays as pasted. */
  dismiss(): void;
}

/** The bar for `editor`, shown in `host` (positioned: the bar sits above it). */
export function mountSmartPaste(editor: BlockEditor, host: HTMLElement): SmartPaste {
  if (!document.querySelector("style[data-sp]")) {
    const s = document.createElement("style");
    s.dataset.sp = "";
    s.textContent = CSS;
    document.head.append(s);
  }
  const bar = document.createElement("div");
  bar.className = "sp-bar";
  bar.hidden = true;
  bar.setAttribute("role", "group");
  bar.setAttribute("aria-label", "Paste as");
  host.prepend(bar);
  const mac = /Mac|iPhone|iPad/.test(navigator.platform);
  let plainUntil = 0; // (Ctrl+Shift+V pressed: the paste it makes, until then, is plain)
  let applying = false;
  // (the paste the bar is for: where it is in the text, what it is, the choices and the one Enter takes)
  let cur: { ta: HTMLTextAreaElement; start: number; text: string; lang: PasteLang | null; choices: PasteChoice[]; on: number } | null = null;

  const dismiss = () => { cur = null; bar.hidden = true; bar.replaceChildren(); };
  const label = (c: PasteChoice) => (c === "lang" ? cur!.lang!.label : NAMES[c]);
  const mark = () => {
    bar.querySelectorAll("button").forEach((b, i) => b.classList.toggle("on", i === cur!.on));
    bar.querySelector(".sp-keys")!.textContent = `Enter: ${label(cur!.choices[cur!.on])} · Tab: another · Esc: keep as pasted · ${mac ? "Cmd" : "Ctrl"}+Shift+V: paste plain, no choice`;
  };

  function show(ta: HTMLTextAreaElement, start: number, text: string) {
    const c = pasteChoices(text);
    cur = { ta, start: start + editor.fieldOffset, text, lang: c.lang, choices: c.choices, on: c.choices.indexOf(c.default) };
    const ls = text.replace(/^([ \t]*\n)+/, "").replace(/\s+$/, "").split("\n"), n = ls.length;
    const what = document.createElement("span");
    what.className = "sp-what";
    what.textContent = `Pasted ${n > 1 ? `${n} lines` : `${text.length} characters`}` + (c.guess ? ` · looks like ${c.guess.label}` : "") + ". Insert as:";
    const btns = document.createElement("span");
    btns.className = "sp-btns";
    for (const choice of c.choices) {
      const b = document.createElement("button");
      b.type = "button";
      b.tabIndex = -1;
      b.dataset.choice = choice;
      b.textContent = choice === "lang" ? c.lang!.label : NAMES[choice];
      b.title = choice === "markdown" ? "Keep the text as it is: Markdown" : choice === "code" ? "A fenced code block, no language" : `A fenced code block of ${c.lang!.label} (\`\`\`${c.lang!.fence})`;
      // (the press doesn't take the focus from the field: the block being written stays open, the paste in it)
      b.onmousedown = (e) => e.preventDefault();
      b.onclick = () => apply(choice);
      btns.append(b);
    }
    const head = document.createElement("div");
    head.className = "sp-head";
    head.append(what, btns);
    const pre = document.createElement("pre");
    pre.textContent = ls.slice(0, 5).map((l) => (l.length > 160 ? l.slice(0, 160) + "…" : l)).join("\n");
    if (n > 5) pre.append("\n", Object.assign(document.createElement("span"), { className: "sp-more", textContent: `… ${n - 5} more line${n - 5 > 1 ? "s" : ""}` }));
    const keys = document.createElement("div");
    keys.className = "sp-keys";
    bar.replaceChildren(head, pre, keys);
    bar.hidden = false;
    mark();
  }

  function apply(choice: PasteChoice) {
    const p = cur;
    dismiss();
    if (!p || choice === "markdown") return;
    const { ta, text } = p, start = p.start - editor.fieldOffset, end = start + text.length;
    // (only while the paste is still there as pasted, in the field being written)
    if (editor.field !== ta || start < 0 || ta.value.slice(start, end) !== text) return;
    const rep = fenced(text, choice === "lang" ? p.lang!.fence : "", ta.value.slice(0, start), ta.value.slice(end));
    applying = true;
    try {
      ta.focus();
      ta.setSelectionRange(start, end);
      // (as typing does, so Ctrl+Z gives the paste back as it was; else set directly, and the editor told)
      const done = insertText(rep) && ta.value.slice(start, start + rep.length) === rep;
      if (!done) { ta.setRangeText(rep, start, end, "end"); ta.dispatchEvent(new Event("input", { bubbles: true })); }
      ta.setSelectionRange(start + rep.length, start + rep.length);
    } finally { applying = false; }
  }

  editor.el.addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.code === "KeyV" || e.key.toLowerCase() === "v")) {
      // (Ctrl+V: an ordinary paste, however soon after a plain one)
      plainUntil = e.shiftKey ? Date.now() + 1000 : 0;
      if (e.shiftKey) { dismiss(); return; }
    }
    if (!cur || e.isComposing) return;
    const plain = !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey;
    if (e.key === "Enter" && plain) apply(cur.choices[cur.on]);
    else if (e.key === "Escape") dismiss();
    else if (e.key === "Tab" && !e.altKey && !e.ctrlKey && !e.metaKey) { cur.on = (cur.on + (e.shiftKey ? cur.choices.length - 1 : 1)) % cur.choices.length; mark(); }
    else return;
    // (taken: not the editor's Enter, nor the page's Escape, which may stop a running turn)
    e.preventDefault();
    e.stopImmediatePropagation();
  }, true);

  editor.el.addEventListener("paste", (e) => {
    dismiss();
    const text = (e.clipboardData?.getData("text/plain") ?? "").replace(/\r\n?/g, "\n");
    // (Ctrl+Shift+V: the editor's own paste, plain, as ever: the first one with something in it, as the browser's own may
    //  have nothing)
    if (Date.now() < plainUntil) { if (text) plainUntil = 0; return; }
    const ta = editor.field;
    if (!ta || e.target !== ta || !isBlockPaste(text)) return;
    const start = ta.selectionStart;
    if (inOpenBlock(ta.value.slice(0, start))) return;
    // (the editor pastes it, as ever; the bar after that)
    setTimeout(() => { if (editor.field === ta && ta.value.slice(start, start + text.length) === text && document.activeElement === ta) show(ta, start, text); });
  }, true);

  // (leaving the composer keeps the paste as pasted)
  editor.el.addEventListener("focusout", () => setTimeout(() => { if (cur && document.activeElement !== cur.ta) dismiss(); }));

  return {
    get open() { return !!cur; },
    changed() { if (cur && !applying) dismiss(); },
    dismiss,
  };
}
