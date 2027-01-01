// ci: web-sync.1 order=70 runner=bun
// The Agents page's modules start in the order their imports say, and some import each other in a circle. One that, as it
// starts, uses what a later one makes finds nothing there, and the page doesn't load. So: no module of the page uses, outside
// its functions, a name from a module that starts after it: from page.ts on, and from each module of page/ on, as a suite or
// another page loads one alone. Read from the source, as the bundler takes it; no browser.
//   bun web/agents/test-agents-start-order.mjs
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import ts from "typescript-api";
import { check } from "../../host/test/kit.mjs";

const { ok, done } = check("agents-start-order"), ROOT = new URL("../../", import.meta.url).pathname;
const file = (from, to) => { const p = join(dirname(from), to.replace(/\?.*$/, "")); return [p, p + ".ts", p + ".js", p + ".mjs", join(p, "index.ts"), join(p, "index.js"), p.replace(/\.js$/, ".ts")].find((f) => /\.(ts|js|mjs)$/.test(f) && existsSync(f) && statSync(f).isFile()); };

/** Of a module: the ones it starts first, in order, and the names it uses as it starts itself: [name, module, export]. */
function read(path, text = readFileSync(path, "utf8")) {
  const src = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true, path.endsWith(".ts") ? ts.ScriptKind.TS : ts.ScriptKind.JS), first = [], names = new Map(), uses = [], reexports = new Map(), makes = new Set();
  const type = (n) => n.kind === ts.SyntaxKind.InterfaceDeclaration || n.kind === ts.SyntaxKind.TypeAliasDeclaration || ts.isTypeNode(n);
  /** (a name used only as a type is dropped, and an import of nothing else with it) */
  const real = new Set(), all = (n) => { if (type(n) || ts.isImportDeclaration(n)) return; if (ts.isIdentifier(n)) real.add(n.text); ts.forEachChild(n, all); };
  all(src);
  for (const s of src.statements) {
    if (!(ts.isImportDeclaration(s) || ts.isExportDeclaration(s)) || !s.moduleSpecifier?.text.startsWith(".")) continue;
    const to = file(path, s.moduleSpecifier.text), c = s.importClause;
    if (!to || s.isTypeOnly || c?.isTypeOnly) continue;
    if (ts.isExportDeclaration(s)) {
      first.push(to);
      if (s.exportClause?.elements) for (const e of s.exportClause.elements) { if (!e.isTypeOnly) reexports.set(e.name.text, [to, (e.propertyName ?? e.name).text]); } else reexports.set("*", [...(reexports.get("*") ?? []), to]);
      continue;
    }
    const b = c?.namedBindings, l = [...(c?.name ? [[c.name.text, "default"]] : []), ...(b?.elements ? b.elements.filter((e) => !e.isTypeOnly).map((e) => [e.name.text, (e.propertyName ?? e.name).text]) : b ? [[b.name.text, "*"]] : [])].filter(([n]) => real.has(n));
    if (c && !l.length) continue;
    first.push(to);
    for (const [n, what] of l) names.set(n, [to, what]);
  }
  /** what runs as the module starts: not what's in a function, but for one that's called where it stands, or in a microtask
   *  (where a module waits as it starts, that comes before the ones after it) */
  const run = (n) => {
    if (type(n) || ts.isImportDeclaration(n) || ts.isExportDeclaration(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n) || ts.isAccessor(n) || ts.isConstructorDeclaration(n)) return;
    if (ts.isArrowFunction(n) || ts.isFunctionExpression(n)) { let p = n.parent; while (ts.isParenthesizedExpression(p)) p = p.parent; if (!(ts.isCallExpression(p) && (!p.arguments.includes(n) || p.expression.getText() === "queueMicrotask"))) return; }
    if (ts.isPropertyDeclaration(n) && !n.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) return;
    if (ts.isPropertyAccessExpression(n)) return run(n.expression);
    if (ts.isPropertyAssignment(n)) return run(n.initializer);
    if (ts.isIdentifier(n) && names.has(n.text)) uses.push([n.text, ...names.get(n.text), src.getLineAndCharacterOfPosition(n.getStart()).line + 1]);
    ts.forEachChild(n, run);
  };
  for (const s of src.statements) run(s);
  // (a function declared as one is there before anything starts)
  for (const s of src.statements) if (ts.isFunctionDeclaration(s) && s.name) makes.add(s.name.text);
  return { first, uses, reexports, early: makes };
}
const known = new Map();
/** …of a file, read once */
const readOnce = (p) => { let m = known.get(p); if (!m) known.set(p, (m = read(p))); return m; };
/** The uses that come too soon, from `entry` on. `texts`: what stands in for a file. */
export function tooSoon(entry, texts = {}) {
  const mods = new Map(), order = new Map();
  const start = (p) => { if (mods.has(p)) return; const m = p in texts ? read(p, texts[p]) : readOnce(p); mods.set(p, m); for (const f of m.first) start(f); order.set(p, order.size); };
  start(entry);
  /** where a name is really made */
  const made = (p, what, seen = new Set()) => {
    const m = mods.get(p);
    if (!m || seen.has(p)) return null;
    seen.add(p);
    if (m.reexports.has(what) && what !== "*") return made(...m.reexports.get(what), seen);
    return [p, what];
  };
  const bad = [];
  for (const [p, m] of mods) for (const [name, to, what, line] of m.uses) {
    const at = made(to, what);
    if (at && order.get(at[0]) >= order.get(p) && !mods.get(at[0]).early.has(at[1])) bad.push(`${relative(ROOT, p)}:${line} uses ${name}, which ${relative(ROOT, at[0])} makes later`);
  }
  return { bad: [...new Set(bad)], modules: mods.size, has: (p) => mods.has(join(ROOT, p)) };
}

const r = tooSoon(join(ROOT, "web/agents/page.ts"));
ok(r.modules > 200, "the page's modules are read", r.modules);
ok(!r.bad.length, "none uses, as it starts, what a later one makes", r.bad);
const way = tooSoon(join(ROOT, "web/agents/page/host-way.ts")).bad;
ok(!way.length, "…nor where host-way.ts is loaded first", way);
const live = tooSoon(join(ROOT, "web/agents/page/host-live.ts")), drags = ["render", "connection", "linux-tab"].filter((f) => live.has(`web/agents/page/${f}.ts`));
ok(!drags.length, "what connects the hosts brings nothing along that draws the page (a kernel on a host starts without one)", drags);
const each = readdirSync(join(ROOT, "web/agents/page")).filter((f) => f.endsWith(".ts")), bad = new Set(each.flatMap((f) => tooSoon(join(ROOT, "web/agents/page", f)).bad.map((b) => `${b} (${f} first)`)));
ok(each.length > 80 && !bad.size, "…nor whichever module of the page is loaded first", [each.length, ...bad].slice(0, 12));
done();
