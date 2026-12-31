// What the preview can't show or found wrong in a .tex, each problem with its line: `sagebrush latex check`
// (src/latex-cli.ts) and the LaTeX page's latex_check tool (agent-tools.ts) build the same report from the engine's
// result (render.mjs: problems {kind, name, at}, frames {n, title, at}, the SageTeX items) and the images'.

/** A problem; one found in an \input or \include file names it (`file`, relative to the main file's folder), its `line` is
 * that file's, and `input_line` is the main file's line the reading came from. */
export interface Problem { severity: "error" | "warning"; kind: string; name: string; line: number | null; message: string; file?: string; input_line?: number | null }
export interface ImageReport { name: string; found: boolean; path?: string; why?: string }
export interface CheckResult {
  file: string; ok: boolean; class: "beamer" | "other"; outcome: string;
  frames: { n: number; title: string; line: number | null; steps: number }[];
  problems: Problem[];
  images: ImageReport[];
  code: { n: number; mode: string; line: number | null; state: string }[];
}
/** The engine's result, as render.mjs gives it (and the worker passes on). */
export interface EngineCheck {
  outcome: string; beamer: boolean;
  problems: { kind: string; name: string; at: number; file?: string; fline?: number; end?: string; bl?: number }[];
  frames: { n: number; title: string; at: number; steps?: number }[];
  /** The code items in order: refused (err), an expression the preview doesn't show (skip: "here", LaTeX may print it;
   *  "never", LaTeX doesn't either), and their state if they were run (s: ok, error, blocked; msg). */
  sage: { mode: string; err?: string | null; skip?: "here" | "never"; at?: number; s?: string; msg?: string }[];
}

/** The line (1-based) of a source offset, or null for none. */
export function lineOf(text: string, at: number): number | null {
  if (!(at >= 0)) return null;
  let n = 1;
  for (let i = text.indexOf("\n"); i !== -1 && i < at; i = text.indexOf("\n", i + 1)) n++;
  return n;
}

import { staleWhy, BLOCKED, NOT_SHOWN } from "./engine/sagetex.mjs";
import { SOURCE_MESSAGES, SOURCE_ERRORS } from "./diags";

const MESSAGES: Record<string, (name: string) => string> = {
  command: (n) => `\\${n} is not supported by the preview (it shows as a grey \\${n} chip)`,
  environment: (n) => `the ${n} environment is not supported by the preview (its content is shown in a plain box)`,
  "not-rendered": (n) => `${n} is not drawn by the preview (a placeholder is shown instead)`,
  // Both warnings leave the basic box visible.
  "unsupported-option": (n) => "The preview draws the box without " + n,
  "unsupported-library": (n) => MESSAGES["unsupported-option"]("\\" + n),
  // (packages and misspelt commands: the source's own marks too, diags.ts)
  ...SOURCE_MESSAGES,
  // (Codex W01: results whose run imported a file of the .tex's folder since changed or gone: not used)
  stale: (n) => `the SageTeX results beside the .tex aren't used: ${staleWhy(n)}; \`sagebrush latex run\` runs the code again`,
  math: (n) => `KaTeX can't typeset this math: ${n}`,
  mathcommand: (n) => `\\${n} in math is unknown to the preview (shown in red): a typo, or a LaTeX or package command it doesn't have`,
  // (4,096: render.mjs CITE_KEYS, not imported, so this module stays out of the renderer's chunk; test-latex-units checks it)
  cites: (n) => `\\cite{${n}}: past the 4,096 different keys the preview records, so a bibliography it makes from a .bib lists every entry, as \\nocite{*} (a .bbl beside the .tex is used as it is)`,
  lengthexpr: (n) => `\\${n}=\\dimexpr or \\glueexpr: the preview doesn't see the \\relax that ends the expression, so text right after it may be read as part of it`,
  runaway: (n) => `\\${n}: the paragraph ended before its argument was complete (a missing "}"?)`,
  redefined: (n) => `\\newcommand: \\${n} is already defined (LaTeX would stop here; use \\renewcommand)`,
  toolarge: (n) => `${n}: the preview and Present show a placeholder instead (make it smaller, or split it)`,
  "image-embed": (n) => `Image omitted from the self-contained HTML: ${n}`,
  toolong: (n) => `${n}: past the preview's 16 MiB, so the preview stops there (sagebrush latex render shows all of it)`,
  // (Magma, a Sagebrush extension: a name the document defines itself turns ours off; each of ours used, said once)
  own: (n) => (n === "magma" ? "This document defines its own \\magma, so Sagebrush's \\magma{} is off here." : `This document defines its own ${n} environment, so Sagebrush's ${n} is off here.`),
  sbonly: (n) => (n === "magma" ? "Sagebrush only: real LaTeX reports \\magma as an undefined control sequence (no package defines it)." : `Sagebrush only: real LaTeX reports environment ${n} as undefined (no package defines it).`),
};
const ERRORS = new Set(["math", "runaway", "redefined", "image", "expansion", "input", ...SOURCE_ERRORS]);

/** The line of the first \usepackage or \RequirePackage that names package `name`, in a list or alone. */
function pkgLine(text: string, name: string): number | null {
  for (const m of text.matchAll(/\\(?:usepackage|RequirePackage)\s*(?:\[[^\]]*\])?\s*\{([^}]*)\}/g))
    if (m[1].split(",").some((x) => x.trim().replace(/^(\.\/)+/, "") === name)) return lineOf(text, m.index ?? 0);
  return null;
}

/** The first line naming an image (a missing one has no position of its own). */
function lineFind(text: string, name: string): number | null {
  const i = text.indexOf("{" + name + "}");
  return i < 0 ? null : lineOf(text, i);
}

/** `key` (an \input file's path from the top folder, "/a/sec/x.tex") as named from the main file's folder (`docPath`'s),
 * then as the main file is named (`file`, as given): "paper/main.tex" and "/paper/sec/x.tex" give "paper/sec/x.tex". */
export function inputFileName(key: string, docPath: string, file: string): string {
  const from = docPath.split("/").slice(1, -1), to = key.split("/").slice(1);
  let k = 0; while (k < from.length && k < to.length - 1 && from[k] === to[k]) k++;
  const rel = [...from.slice(k).map(() => ".."), ...to.slice(k)].join("/");
  const dir = file.includes("/") ? file.slice(0, file.lastIndexOf("/") + 1) : "";
  return dir + rel;
}

/** The report for `file` (its source `text`), from the engine's result and the images' resolution. `docPath`: the main
 * file's path from the top folder, as the engine's inputs name files, for naming a problem's \input file. */
export function checkResult(file: string, text: string, r: EngineCheck, images: ImageReport[], docPath?: string): CheckResult {
  const problems: Problem[] = [];
  // (a problem found in an \input file: that file and its line, and the main file's line it was read from)
  const inFile = (p: { at: number; file?: string; fline?: number }) => p.file && typeof p.fline === "number" && docPath
    ? { line: p.fline, file: inputFileName(p.file, docPath, file), input_line: lineOf(text, p.at) } : null;
  if (r.outcome !== "ok") problems.push({ severity: "error", kind: "expansion", name: String(r.outcome), line: null, message: `expansion stopped (${r.outcome}): the preview shows the document only up to that point` });
  for (const p of r.problems) {
    const m = MESSAGES[p.kind];
    // (an \input or \include not read: where it was looked for, the renderer's reason)
    const f = inFile(p);
    // (a \documentclass whose class is neither TeX Live's nor a file found beside the .tex: a warning, as the list of
    //  TeX Live's classes may miss one installed (#5850))
    if (p.kind === "class") { problems.push({ severity: "warning", kind: "class", name: p.name, line: lineOf(text, p.at), message: `\\documentclass{${p.name}}: ${p.name}.cls ${(p as any).why || "not found"}, and ${p.name} is not a TeX Live class the preview knows: pdfLaTeX stops with "File \`${p.name}.cls' not found" unless it is installed`, ...(f ?? {}) }); continue; }
    // (an environment ended by another's \end, or still open at \end{document}: LaTeX's own error, with the \begin's line
    //  when it is in the main file (#19368))
    if (p.kind === "envend") { const bl = typeof p.bl === "number" ? lineOf(text, p.bl) : null; problems.push({ severity: "error", kind: "envend", name: p.name, line: lineOf(text, p.at), message: `\\begin{${p.name}}${bl ? ` on line ${bl}` : ""} ended by \\end{${p.end}}: LaTeX stops here (${p.end === "document" ? `a missing \\end{${p.name}}` : `\\end{${p.name}} expected`})`, ...(f ?? {}) }); continue; }
    // (a package beside the .tex that took the expansion past a bound: the document shown without it, as before such
    //  packages were read)
    if (p.kind === "localpkg") { problems.push({ severity: "warning", kind: "localpkg", name: p.name, line: pkgLine(text, p.name), message: `\\usepackage{${p.name}}: the preview couldn't follow ${p.name}.sty (${/^E-/.test((p as any).why || "") ? "expansion stopped: " + (p as any).why : (p as any).why || "expansion stopped"}), so it shows the document without it` }); continue; }
    if (p.kind === "input") { problems.push({ severity: "error", kind: "input", name: p.name, line: lineFind(text, p.name) ?? lineOf(text, p.at), message: `\\input{${p.name}}: ${(p as any).why || "not found"}`, ...(f ?? {}) }); continue; }
    problems.push({ severity: ERRORS.has(p.kind) ? "error" : "warning", kind: p.kind, name: p.name, line: lineOf(text, p.at), message: m ? m(p.name) : `${p.kind}: ${p.name}`, ...(f ?? {}) });
  }
  // (a Magma name the document took over, while another is still ours: the last such note says which still run Magma,
  //  listing exactly those (H6b))
  const owned = new Set(r.problems.filter((p) => p.kind === "own").map((p) => p.name));
  const stillOn = [["magma", "\\magma{}"], ["magmablock", "magmablock"], ["magmasilent", "magmasilent"]].filter(([n]) => !owned.has(n)).map(([, w]) => w);
  const lastOwn = problems.filter((x) => x.kind === "own").pop();
  if (lastOwn && stillOn.length) lastOwn.message += ` ${stillOn.length > 1 ? stillOn.slice(0, -1).join(", ") + " and " + stillOn[stillOn.length - 1] : stillOn[0]} still run${stillOn.length === 1 ? "s" : ""} Magma.`;
  for (const im of images) if (!im.found) problems.push({ severity: "error", kind: "image", name: im.name, line: lineFind(text, im.name), message: `\\includegraphics{${im.name}}: ${im.why}` });
  // (the code items: one refused or failed is an error at its line; one after a failed one (BLOCKED, board's M4, as
  //  the editor and the CLI say it), a warning; an expression LaTeX may print but the preview doesn't show, a warning;
  //  those not run yet, one warning saying how to run them)
  const last = (m?: string) => String(m ?? "").split("\n").map((l) => l.trim()).filter(Boolean).pop() ?? "";
  const code = r.sage.map((it, k) => ({ n: k + 1, mode: String(it.mode), line: lineOf(text, it.at ?? -1),
    state: it.skip ? "not shown" : it.err ? `refused: ${it.err}` : it.s === "ok" ? "ok" : it.s === "error" ? `error: ${last(it.msg)}` : it.s === "blocked" ? "blocked" : "not run" }));
  let notRun = 0;
  // (with any PythonTeX or Magma item, "code item": board's rule, as the preview's banner)
  const what = code.some((c) => /^(py|magma)/.test(c.mode)) ? "code item" : "SageTeX item";
  for (const c of code) {
    if (c.state === "not shown" && r.sage[c.n - 1].skip === "here") problems.push({ severity: "warning", kind: "code", name: String(c.n), line: c.line, message: `${what} ${c.n} (${c.mode}) ${NOT_SHOWN}` });
    if (c.state.startsWith("refused") || c.state.startsWith("error")) problems.push({ severity: "error", kind: "code", name: String(c.n), line: c.line, message: `${what} ${c.n} (${c.mode}) ${c.state.startsWith("refused") ? "can't be run" : "failed"}: ${c.state.replace(/^(refused|error): /, "")}` });
    else if (c.state === "blocked") problems.push({ severity: "warning", kind: "code", name: String(c.n), line: c.line, message: `${what} ${c.n} (${c.mode}): ${BLOCKED}` });
    else if (c.state === "not run") notRun++;
  }
  if (notRun) problems.push({ severity: "warning", kind: "code", name: String(notRun), line: null, message: `${notRun} ${what}${notRun === 1 ? " is" : "s are"} not run yet: \`sagebrush latex run ${file}\` runs them and keeps their results beside it` });
  // (by the main file's line, an \input file's problems at the line that read it; on one line, in reading order, as the
  //  engine gives them: the sort is stable)
  const mainLine = (p: Problem) => (p.file ? p.input_line : p.line) ?? 1e9;
  problems.sort((a, b) => mainLine(a) - mainLine(b));
  return {
    file, ok: !problems.some((p) => p.severity === "error"), class: r.beamer ? "beamer" : "other", outcome: String(r.outcome),
    frames: r.frames.map((f) => ({ n: f.n, title: f.title, line: lineOf(text, f.at), steps: f.steps ?? 1 })),
    problems, images, code,
  };
}

/** The report as lines of text, compiler style (file:line: severity: message). */
export function checkText(r: CheckResult): string {
  const lines: string[] = [];
  lines.push(`${r.file}: ${r.class === "beamer" ? `beamer, ${r.frames.length} frame${r.frames.length === 1 ? "" : "s"}` : "a document"}; ${r.problems.length ? `${r.problems.length} problem${r.problems.length === 1 ? "" : "s"}` : "no problems"}`);
  for (const p of r.problems) lines.push(`${p.file ?? r.file}:${p.line ?? "-"}: ${p.severity}: ${p.message}`);
  return lines.join("\n") + "\n";
}
