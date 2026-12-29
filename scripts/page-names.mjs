// The Agents page uses no name, export or module that isn't there. The bundler takes such a script without a word, and the
// page then fails where the person first gets to it: a clean merge of two changes, one that takes an import away and one
// that uses it, is enough.  tsconfig.web-page.json lists the page's scripts, and by their words the few things that are
// known: whatever else tsc says of them fails, and so does what this check can't read. tsc looks twice, the second time
// without Node's names (setImmediate, process), which a browser hasn't either.
//   node scripts/page-names.mjs [PROJECT]     (no build needed, a few seconds; test/tsc-web.test.ts runs it in CI)
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, posix, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript-api";

const ROOT = join(fileURLToPath(import.meta.url), "..", "..");
/** what tsc says of a name, an export or a module that isn't there (by its words: it has a number for each kind of advice
 *  that may follow them): never one of those known. Of a .js file only these count: tsc guesses there what an object has. */
const MISSING = /^Cannot find (?:name|namespace|module) |^No value exists in scope |has no (?:exported member|default export)|does not exist on type 'typeof import\(|^Module .* declares .* locally, but it is (?:not )?exported|^File .* is not a module/;
/** …of a package's type, where the package is stood in for (below): no name of the page's */
const STOOD_IN = 2709;
/** how much of what tsc says is compared: the rest may spell out a long type */
const SAID = 120;

const dir = join(ROOT, process.argv[2] ?? ""), named = process.argv[2] ? "tsconfig.json" : "tsconfig.web-page.json", config = join(dir, named);
/** files; build: the script that builds them; otherEntries: what it says of entry points that this check can't read, none
 *  of them the page's; known: the type errors there are, by file; nodeTypes: the packages whose types bring Node's;
 *  nodeLines: the lines that use a name of Node's where it is, asked first; typesOnly: files of which the page takes the
 *  types alone: nothing of them runs in it */
const { files, build, otherEntries = [], known = {}, nodeTypes = [], nodeLines = {}, typesOnly = [] } = JSON.parse(readFileSync(config, "utf8"));
const bad = [], old = [];
/** What's listed, each once: `take` says whether it was still there, `left` what nothing was found for. */
const listOf = (lists) => { const l = Object.entries(lists).flatMap(([file, texts]) => texts.map((text) => ({ file, text }))); return { take(file, text) { const i = l.findIndex((x) => x.file === file && x.text === text); if (i >= 0) l.splice(i, 1); return i >= 0; }, left: l }; };
const parse = (file) => ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, /\.[mc]?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
const walk = (n, f) => { f(n); ts.forEachChild(n, (c) => walk(c, f)); };

// ---- the scripts the build makes on their own, loaded by their address, to which no import leads: each mention of entry
// points in it is a list of paths written out, or known not to be the page's
const src = parse(join(dir, build)), others = listOf({ [build]: otherEntries }), pages = new Set();
const textOf = (n) => n.getText(src).replace(/\s+/g, " ");
const unread = (n) => { if (!others.take(build, textOf(n))) bad.push(`${build}: entry points that this check can't read (${textOf(n).slice(0, 200)}): write each path out in the list, entrypoints: [join(here, "agents", "page.ts")]; or if none is the page's, add this to otherEntries in ${named}`); };
const bare = (n) => { while (ts.isAsExpression(n) || ts.isTypeAssertionExpression(n) || ts.isParenthesizedExpression(n)) n = n.expression; return n; };
const pathOf = (n) => (ts.isCallExpression(n) && textOf(n.expression) === "join" && n.arguments.length > 1 && textOf(n.arguments[0]) === "here" && n.arguments.slice(1).every(ts.isStringLiteralLike) ? posix.join("web", ...n.arguments.slice(1).map((a) => a.text)) : null);
walk(src, (n) => {
  if (ts.isCallExpression(n) && textOf(n.expression) === "Bun.build") {
    const o = n.arguments[0] && bare(n.arguments[0]);
    if (!o || !ts.isObjectLiteralExpression(o) || !o.properties.some((p) => p.name && /^["'`]?entrypoints["'`]?$/i.test(textOf(p.name))) || o.properties.some((p) => ts.isSpreadAssignment(p) || (p.name && ts.isComputedPropertyName(p.name)))) unread(n);
  }
  if (!((ts.isIdentifier(n) || ts.isStringLiteralLike(n)) && /^entrypoints$/i.test(n.text))) return;
  const p = n.parent, list = ts.isPropertyAssignment(p) && p.name === n ? bare(p.initializer) : null;
  if (list && ts.isArrayLiteralExpression(list)) for (const e of list.elements) { const f = pathOf(e); if (f) pages.add(f); else unread(e); }
  // (all of it: o.entrypoints.push)
  else { let whole = list ? p : n; while (!list && (ts.isPropertyAccessExpression(whole.parent) || ts.isElementAccessExpression(whole.parent))) whole = whole.parent; unread(whole); }
});
if (!pages.has("web/agents/page.ts")) bad.push(`${build}: the page's own script isn't found in it as this check reads it`);
for (const f of pages) if (f.startsWith("web/agents/") && !files.includes(f)) bad.push(`${f}: built for the page, so it belongs in ${named}`);
for (const { text } of others.left) bad.push(`${build}: doesn't say ${text} any more: take it out of otherEntries in ${named}`);

// ---- what tsc says
/** tsc's errors for a config, { file, at, code, text, line }, and the files it read */
function look(project) {
  const r = spawnSync(process.execPath, [join(ROOT, "node_modules", "typescript", "bin", "tsc"), "-p", project, "--pretty", "false", "--listFiles"], { cwd: ROOT, encoding: "utf8", timeout: 120_000, maxBuffer: 64 << 20 });
  if (r.error || r.signal) bad.push(`tsc could not run: ${r.error?.message ?? r.signal}`);
  const out = ((r.stdout ?? "") + (r.stderr ?? "")).split("\n");
  const errors = out.flatMap((l) => { const m = /^(?:(.+?)\((\d+),\d+\): )?error TS(\d+): (.*)/.exec(l); return m ? [{ file: m[1] ?? "", at: Number(m[2]), code: Number(m[3]), text: m[4].replaceAll(ROOT + "/", ""), line: l }] : []; });
  if (r.status && !errors.length) bad.push(`tsc ended with ${r.status}: ${out.join("\n").slice(0, 500)}`);
  return { errors, read: out.filter((l) => l.startsWith(ROOT + "/") && !l.includes("/node_modules/") && !/\.d\.[mc]?ts$/.test(l)) };
}
const t0 = Date.now(), first = look(config), said = new Set(first.errors.map((e) => e.line)), was = listOf(known);
for (const e of first.errors) {
  if (typesOnly.includes(e.file)) continue;
  if (e.file && !MISSING.test(e.text)) {
    if (/\.[mc]?jsx?$/.test(e.file)) continue;
    const text = `TS${e.code}: ${e.text}`.slice(0, SAID);
    if (was.take(e.file, text)) { old.push(e); continue; }
  }
  bad.push(e.line);
}

// …and without Node's names: the packages that bring them stood in for, and a file of our own that must fail
const tmp = mkdtempSync(join(tmpdir(), "page-names-")), lines = listOf(nodeLines), fine = new Set();
try {
  const probe = join(tmp, "probe.ts"), none = join(tmp, "none.d.ts"), project = join(tmp, "tsconfig.json");
  writeFileSync(probe, "export const node = [setImmediate, process];\n");
  writeFileSync(none, nodeTypes.map((m) => `declare module ${JSON.stringify(m)};\n`).join(""));
  writeFileSync(project, JSON.stringify({ extends: config, compilerOptions: { types: [], paths: Object.fromEntries(nodeTypes.map((m) => [m, [none]])) }, files: [...files.map((f) => join(dir, f)), probe] }));
  const { errors } = look(project), mine = errors.filter((e) => e.file.endsWith("probe.ts"));
  if (mine.length !== 2) bad.push(`a package that the page uses brings Node's types, so a name only Node has wouldn't be found: add the package to nodeTypes in ${named}`);
  for (const e of errors) {
    if (mine.includes(e) || said.has(e.line) || e.code === STOOD_IN || typesOnly.includes(e.file)) continue;
    // (a line of these is so for each name in it)
    const at = `${e.file}:${e.at}`;
    if (fine.has(at) || (e.file && lines.take(e.file, readFileSync(join(ROOT, e.file), "utf8").split("\n")[e.at - 1].trim()))) { fine.add(at); continue; }
    bad.push(`${e.line.replace(/ Do you need to install .*/, "")} (a browser hasn't what Node has. Where it's asked for first, on the same line, add the line to nodeLines in ${named})`);
  }
} finally { rmSync(tmp, { recursive: true, force: true }); }
for (const { file, text } of lines.left) bad.push(`${file}: hasn't this line any more, or needn't be excused for it: take it out of nodeLines in ${named}: ${text}`);

// ---- the files of which only the types are taken: no script of the page's imports, or loads, anything else of them
for (const t of typesOnly) for (const f of first.read) {
  if (f === join(ROOT, t) || !readFileSync(f, "utf8").includes(basename(t).replace(/\.\w+$/, ""))) continue;
  const its = (s) => s && ts.isStringLiteralLike(s) && [s.text, `${s.text}.ts`, s.text.replace(/js$/, "ts")].some((x) => resolve(dirname(f), x) === join(ROOT, t));
  const typed = (c) => !!c && (c.isTypeOnly || (!c.name && !!(c.namedBindings ?? c).elements?.length && (c.namedBindings ?? c).elements.every((x) => x.isTypeOnly)));
  walk(parse(f), (n) => {
    const spec = n.moduleSpecifier ?? (ts.isCallExpression(n) ? n.arguments[0] : null);
    if (its(spec) && !(ts.isImportDeclaration(n) ? typed(n.importClause) : ts.isExportDeclaration(n) && (n.isTypeOnly || typed(n.exportClause)))) bad.push(`${f.slice(ROOT.length + 1)}: takes more than types from ${t}, which uses Node: import type, or take the file out of typesOnly in ${named}`);
  });
}

for (const l of bad) console.error(l);
console.log(`page names: ${bad.length ? "FAILED" : "ok"}, ${files.filter((f) => existsSync(join(dir, f))).length} scripts, ${old.length} known type errors, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
if (!bad.length && was.left.length) console.log(`(mended, so they can go from known in ${named}:\n${was.left.map((x) => `${x.file}: ${x.text}`).join("\n")})`);
process.exit(bad.length ? 1 : 0);
