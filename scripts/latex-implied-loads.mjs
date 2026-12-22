// The packages a class or a package loads itself, as pdfLaTeX shows them: for each one, a document of only
// \documentclass (or \documentclass{article}\usepackage{...}) with \listfiles, compiled, and the .sty files of its log's
// file list kept (those in KEEP: the packages whose commands the preview may register, demo-machine.mjs packageCommands).
// Writes web/latex/engine/implied.mjs. Needs pdflatex; a class not installed can be given as a .cls in --cls-dir.
//   node scripts/latex-implied-loads.mjs [--cls-dir DIR] [--check]
import { execFileSync } from "child_process";
import { mkdtempSync, writeFileSync, readFileSync, copyFileSync, readdirSync, rmSync } from "fs";
import { tmpdir } from "os";
import { join, dirname } from "path";
import { fileURLToPath } from "url";

const CLASSES = ["beamer", "acmart", "revtex4-1", "revtex4-2", "mnras", "achemso", "amsart", "amsbook", "amsproc", "aastex631", "aastex701", "article", "report", "book"];
// (a class's options change what it loads (acmart's natbib=false and its formats, beamer's noamsthm, mnras's
//  usenatbib): each class is compiled with each of these options too, and what one adds or removes is kept under
//  "cls:name[option]"; the engine applies those the document gives. An option a class doesn't have changes nothing)
const OPTIONS = {
  acmart: ["manuscript", "acmsmall", "acmlarge", "acmtog", "sigconf", "siggraph", "sigplan", "acmengage", "acmcp", "natbib=false", "screen", "review", "nonacm", "anonymous"],
  beamer: ["noamsthm", "noamssymb", "nohyperref", "handout", "notheorems"],
  "revtex4-1": ["aps", "aip", "nobibnotes", "amsmath", "amssymb"],
  "revtex4-2": ["aps", "aip", "nobibnotes", "amsmath", "amssymb"],
  mnras: ["usenatbib", "nohyperref", "usegraphicx"],
  achemso: ["journal=jacsat", "journal=jpccck", "manuscript=letter", "manuscript=note"],
  amsart: ["noamsfonts", "nomath"], amsbook: ["noamsfonts", "nomath"], amsproc: ["noamsfonts", "nomath"],
  aastex631: ["twocolumn", "modern", "linenumbers", "nohyperref"], aastex701: ["twocolumn", "modern", "linenumbers", "nohyperref"],
};
const PACKAGES = ["hyperref", "doi", "biblatex", "xurl", "uri", "mathtools", "amssymb", "natbib", "cleveref"];
const KEEP = new Set(["hyperref", "url", "natbib", "amsmath", "amssymb", "amsfonts", "amsthm", "graphicx", "xcolor", "geometry", "booktabs", "caption", "float", "setspace", "fancyhdr", "longtable", "ulem", "enumerate", "microtype", "comment", "textcase", "xspace"]);

// (the commands a class may define itself, whatever it loads (the AMS classes' \numberwithin, revtex's \href and \url): for
//  each class, those still defined under every option above are kept as "cmd:name", so a command registered for a
//  package (packageCommands) is defined with such a class too)
const CMDS = ["numberwithin", "eqref", "text", "boldsymbol", "href", "url", "hypersetup", "citeauthor", "citep", "citet", "doublespacing", "onehalfspacing", "theoremstyle", "xspace", "textcolor", "includegraphics"];
const args = process.argv.slice(2), clsDir = args.includes("--cls-dir") ? args[args.indexOf("--cls-dir") + 1] : null;
const out = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "latex", "engine", "implied.mjs");
const dir = mkdtempSync(join(tmpdir(), "implied-"));
if (clsDir) for (const f of readdirSync(clsDir)) if (f.endsWith(".cls")) copyFileSync(join(clsDir, f), join(dir, f));
// (front matter some classes stop without; harmless to the others)
const FRONT = "\\makeatletter\\providecommand\\email[1]{}\\providecommand\\affiliation[1]{}\\makeatother\\title{T}\\author{A}\n";
let lastDefs = new Set();
function loads(cls, pkg, opt = "") {
  const probe = CMDS.map((c) => `\\ifdefined\\${c}\\typeout{SBDEF:${c}}\\fi`).join("");
  const name = "p", tex = `\\listfiles\n\\documentclass${opt ? "[" + opt + "]" : ""}{${cls}}\n${pkg ? `\\usepackage{${pkg}}\n` : ""}${FRONT}\\begin{document}\n${probe}\nx\n\\end{document}\n`;
  writeFileSync(join(dir, name + ".tex"), tex);
  try { execFileSync("pdflatex", ["-interaction=nonstopmode", name + ".tex"], { cwd: dir, stdio: "ignore", timeout: 120000 }); } catch { /* the log still lists the files read */ }
  const log = readFileSync(join(dir, name + ".log"), "latin1"), i = log.indexOf(" *File List*");
  if (i < 0) throw new Error(`${cls}${pkg ? " + " + pkg : ""}: no file list (not installed?)`);
  lastDefs = new Set([...log.matchAll(/SBDEF:([A-Za-z]+)/g)].map((m) => m[1]));
  const files = log.slice(i).split("\n").slice(1).filter((l) => !/^\s*\*{4,}/.test(l)).map((l) => l.trim().split(/\s+/)[0]);
  return [...new Set(files.filter((f) => f.endsWith(".sty")).map((f) => f.slice(0, -4)))].filter((p) => KEEP.has(p) && p !== pkg).sort();
}
const rows = [];
for (const c of CLASSES) {
  const l = loads(c), has = new Set(l);
  let defs = [...lastDefs];
  if (l.length) rows.push(["cls", c, l]);
  const deltas = [];
  for (const o of OPTIONS[c] || []) {
    const lo = loads(c, null, o), los = new Set(lo);
    defs = defs.filter((d) => lastDefs.has(d));
    const d = [...lo.filter((p) => !has.has(p)).map((p) => "+" + p), ...l.filter((p) => !los.has(p)).map((p) => "-" + p)];
    if (d.length) deltas.push(["cls", c + "[" + o + "]", d]);
  }
  rows.push(...deltas);
  if (defs.length) rows.push(["cmd", c, defs.sort()]);
}
for (const p of PACKAGES) { const l = loads("article", p); if (l.length) rows.push(["pkg", p, l]); }
rmSync(dir, { recursive: true, force: true });
const ver = execFileSync("pdflatex", ["--version"], { encoding: "utf8" }).split("\n")[0];
const text = `// Generated by scripts/latex-implied-loads.mjs (${ver}): the packages each class or package loads itself, from its
// \\listfiles in pdfLaTeX (and what a class's option adds, +, or removes, -), of those whose commands the preview may register. Don't edit by hand; run the script again.\n// Its packageCommands is the registration API: a chunk that registers imports it from here, which installs the table.
import { setImplied, registerPackageCommands } from "./demo-machine.mjs";
export const IMPLIED = {
${rows.map(([k, n, l]) => `  "${k}:${n}": "${l.join(" ")}",`).join("\n")}
};
setImplied(IMPLIED);
/** Register commands a package or class defines (demo-machine.mjs's guard: defined only once it is loaded, never over the
 * document's own name). The only way to register, so the table above is always installed first. */
export function packageCommands(spec) { registerPackageCommands(spec); }
`;
if (args.includes("--check")) { if (readFileSync(out, "utf8") !== text) { console.error("implied.mjs is out of date"); process.exit(1); } console.log("implied.mjs is current"); }
else { writeFileSync(out, text); console.log(text); }
