// The problems made exact with TeX Live's and LaTeX's names (tex-names.ts): in the names' chunk with them, fetched
// only when a render has a package the preview doesn't list or a command it doesn't know (worker.ts); the CLI
// imports it. engine/packages.mjs says which packages the preview draws and which are harmless.
// (a near miss: one letter added, dropped or changed, or two swapped: \uspackage, \sectoin, \textbg; not \State for
//  \date, nor biblatex's \footcite for \footnote)
function near(a, b) {
  const most = 1;
  if (Math.abs(a.length - b.length) > most) return false;
  const n = a.length, m = b.length, d = [];
  for (let i = 0; i <= n; i++) { d.push([i]); for (let j = 1; j <= m; j++) d[i].push(i ? 0 : j); }
  for (let i = 1; i <= n; i++) for (let j = 1; j <= m; j++) {
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
  }
  return d[n][m] <= most;
}

// (the preamble's own commands: a near miss of one of these is a misspelling, whatever published packages the
//  document loads (not its own code: below); any other command's near miss may be a package's or the document's (\newcommandx is xargs', \gate quantikz's, \Title a
//  conference class's), so it is said only when nothing unlisted is loaded)
const CORE = new Set(["documentclass", "usepackage", "RequirePackage"]);

/** The problems made exact with the names: a "package" TeX Live doesn't have becomes "nopkg" (LaTeX's
 * error), one it has "unsupported"; a "command" LaTeX doesn't document, of 4 letters or more, one edit from one it
 * does (a near miss), becomes "undefined", as LaTeX reports it: always for a near miss of a CORE command (\uspackage), and for any
 * other only when every package the document loads is one the preview lists (another could define it: pst-node's
 * \ncline is no misspelt \cline). Without the names: packages.mjs unclassified. */
/** @param {{kind: string, name: string}[]} problems @param {{PACKAGES: Set<string>, COMMANDS: Set<string>}} names */
export function classify(problems, names) {
  // (any package the preview doesn't draw, said, harmless, beside the .tex or not looked for yet, or a class other than
  //  the standard ones, may define a command near one of LaTeX's)
  const others = problems.some((p) => p.kind === "package" || p.kind === "quietpackage");
  // (the document's own code loaded (a style beside it, a class other than the standard ones): it may define even a
  //  name one letter from \usepackage (\usepackages), so then no near miss is said at all)
  const own = problems.some((p) => p.own);
  return problems.map((p) => {
    if (p.kind === "package") return { ...p, kind: names.PACKAGES.has(p.name) ? "unsupported" : "nopkg" };
    if ((p.kind === "command" || p.kind === "precommand") && p.name.length >= 4 && /^[A-Za-z]+$/.test(p.name) && !names.COMMANDS.has(p.name)) {
      const miss = (c) => near(p.name, c) && p.name.toLowerCase() !== c.toLowerCase();   // (\Title is no misspelt \title)
      if (!own) for (const c of CORE) if (miss(c)) return { ...p, kind: "undefined", near: c };
      if (!others) for (const c of names.COMMANDS) if (miss(c)) return { ...p, kind: "undefined", near: c };
    }
    // (a preamble command not misspelt, and a harmless package: nothing is said, as before)
    return p.kind === "precommand" || p.kind === "quietpackage" ? null : p;
  }).filter((p) => p !== null);
}
