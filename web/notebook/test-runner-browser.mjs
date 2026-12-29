// ci: web-runner order=374 runner=bun
// Which browsers run code in the sandboxed runner (web/notebook/runner-browser.js): every one, WebKit's too (Safari, and
// iOS browsers built on it, whose runner starts a data: worker), from the user agents those browsers send. A page's own
// run in Chromium, Firefox and WebKit is web/share/test-runner-engines.mjs.
//   bun web/notebook/test-runner-browser.mjs
let n = 0;
const fails = [];
const ok = (c, what) => { n++; if (!c) { fails.push(what); console.log("FAIL " + what); } else console.log("ok   " + what); };
import { runnerBrowser } from "./runner-browser.js";
const runs = async (nav) => runnerBrowser(nav);
const chromium = (ua) => ({ userAgent: ua, userAgentData: { brands: [] } });
const plain = (ua) => ({ userAgent: ua });
const CASES = [
  ["Chrome on Linux", chromium("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"), true],
  ["Edge on Windows", chromium("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36 Edg/141.0.0.0"), true],
  ["headless Chromium", chromium("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) HeadlessChrome/141.0.0.0 Safari/537.36"), true],
  ["Firefox on Linux", plain("Mozilla/5.0 (X11; Linux x86_64; rv:145.0) Gecko/20100101 Firefox/145.0"), true],
  ["Firefox on macOS", plain("Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:145.0) Gecko/20100101 Firefox/145.0"), true],
  ["Safari on macOS", plain("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15"), true],
  ["Safari on iPhone", plain("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1"), true],
  ["Chrome on iPhone (WebKit)", plain("Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/141.0.0.0 Mobile/15E148 Safari/604.1"), true],
  ["Firefox on iPad (WebKit)", plain("Mozilla/5.0 (iPad; CPU OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/145.0 Mobile/15E148 Safari/605.1.15"), true],
  // (a Chromium page whose userAgentData is gone, as web/test-runner-pill.mjs makes one: the runner too)
  ["Chromium without userAgentData", plain("Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36"), true],
];
for (const [what, nav, want] of CASES) {
  const got = await runs(nav);
  ok(got === want, `${what}: ${want ? "runs in the runner" : "no runner"} (${got})`);
}
ok((await runs(undefined)) === false, "outside a browser (no navigator): no runner");
// (both pages that run code in the runner decide by this check, not by Chromium's userAgentData: the notebook page and
// the board, whose gate a Firefox leg doesn't reach; in the apps (web/tauri-ipc.ts tauri()) never. Read from the parsed
// code (@babel/parser), so comments, formatting and an operator that turns the gate around are seen as what they are)
{
  const { readFileSync } = await import("node:fs");
  const { parse } = await import("@babel/parser");
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  // (the notebook page's code is its <script id="app">; the board's is page.ts)
  const appScript = (html) => { const tag = '<script id="app">', at = html.indexOf(tag) + tag.length; return html.slice(at, html.indexOf("</script>", at)); };
  const SKIP = new Set(["loc", "start", "end", "extra", "leadingComments", "trailingComments", "innerComments", "range"]);
  const kids = (n) => Object.keys(n).filter((k) => !SKIP.has(k)).flatMap((k) => (Array.isArray(n[k]) ? n[k] : [n[k]])).filter((c) => c && typeof c.type === "string");
  // every node of the code, with its parent (null where the code doesn't parse)
  const nodes = (src, ts) => {
    let program;
    try { program = parse(src, { sourceType: "module", plugins: ts ? ["typescript"] : [] }).program; } catch { return null; }
    const out = [], visit = (n, parent) => { out.push({ n, parent }); for (const c of kids(n)) visit(c, n); };
    visit(program, null);
    return out;
  };
  const id = (n, name) => n?.type === "Identifier" && n.name === name;
  const not = (n, test) => n?.type === "UnaryExpression" && n.operator === "!" && test(n.argument);
  const call0 = (n, name) => n?.type === "CallExpression" && id(n.callee, name) && n.arguments.length === 0;
  // the terms of an && chain, or null where any || or ?? joins them
  const conj = (n) => n?.type === "LogicalExpression" ? (n.operator === "&&" ? ((a, b) => a && b && [...a, ...b])(conj(n.left), conj(n.right)) : null) : [n];
  const coi = (n) => n?.type === "BinaryExpression" && n.operator === "===" && n.left?.type === "MemberExpression" && !n.left.computed && id(n.left.object, "globalThis") && id(n.left.property, "crossOriginIsolated") && n.right?.type === "BooleanLiteral" && n.right.value === true;
  // a name in any form the code can spell it: an identifier (a member, optional or not, or a destructured key), a string
  // (a computed member, "x" in y) or a template's text
  const mentions = (all, name) => all.some(({ n }) => (n.type === "Identifier" && n.name === name) || (n.type === "StringLiteral" && n.value.includes(name)) || (n.type === "TemplateElement" && (n.value.cooked ?? n.value.raw).includes(name)));
  // a property read by that name: a member (optional or not), a destructured key, or the name as a whole string or
  // template anywhere (a computed key, an `in` test, Reflect.has, Object.hasOwn; escapes decoded); a string that only
  // contains it (a message) is no read
  const member = (p) => p?.type === "MemberExpression" || p?.type === "OptionalMemberExpression";
  const reads = (all, name) => {
    const parent = new Map(all.map(({ n, parent }) => [n, parent]));
    const str = (n) => (n?.type === "StringLiteral" ? n.value : n?.type === "TemplateLiteral" && n.quasis.length === 1 ? n.quasis[0].value.cooked : null);
    return all.some(({ n, parent: p }) =>
      (id(n, name) && member(p) && p.property === n && !p.computed) ||
      str(n) === name ||
      (id(n, name) && p?.type === "ObjectProperty" && p.key === n && parent.get(p)?.type === "ObjectPattern"));
  };
  // whether a pattern (the left of an assignment) binds the name: never a member it writes
  const binds = (n, name) => {
    if (!n) return false;
    switch (n.type) {
      case "Identifier": return n.name === name;
      case "ObjectPattern": return n.properties.some((p) => binds(p.type === "RestElement" ? p.argument : p.value, name));
      case "ArrayPattern": return n.elements.some((e) => binds(e, name));
      case "AssignmentPattern": return binds(n.left, name);
      case "RestElement": return binds(n.argument, name);
      case "TSAsExpression": case "TSNonNullExpression": case "TSSatisfiesExpression": case "ParenthesizedExpression": return binds(n.expression, name);
      default: return false;
    }
  };
  // a name's one declaration (const, initialised) and no assignment to it anywhere, destructured too
  const onlyDecl = (all, name) => {
    const decls = all.filter(({ n }) => n.type === "VariableDeclarator" && id(n.id, name));
    const assigned = all.some(({ n }) => (n.type === "AssignmentExpression" && binds(n.left, name)) || (n.type === "UpdateExpression" && id(n.argument, name)));
    return decls.length === 1 && !assigned ? decls[0].n : null;
  };
  // (and the gate reads no module-level name declared after it: that name would be in its temporal dead zone, and the
  // page would throw on start; a destructured name or a class too)
  const patternNames = (n) => {
    if (!n) return [];
    switch (n.type) {
      case "Identifier": return [n.name];
      case "ObjectPattern": return n.properties.flatMap((p) => patternNames(p.type === "RestElement" ? p.argument : p.value));
      case "ArrayPattern": return n.elements.flatMap(patternNames);
      case "AssignmentPattern": return patternNames(n.left);
      case "RestElement": return patternNames(n.argument);
      default: return [];
    }
  };
  const noLaterNames = (all, decl) => {
    if (!decl) return false;
    const parent = new Map(all.map(({ n, parent }) => [n, parent]));
    const inFunction = (n) => { for (let p = parent.get(n); p; p = parent.get(p)) if (/Function|ArrowFunction|ClassMethod|ObjectMethod/.test(p.type)) return true; return false; };
    const later = new Set(all.filter(({ n }) => (n.type === "VariableDeclarator" || n.type === "ClassDeclaration") && n.start > decl.start && !inFunction(n)).flatMap(({ n }) => patternNames(n.id)));
    const used = all.filter(({ n, parent: p }) => n.type === "Identifier" && n.start >= decl.init.start && n.end <= decl.init.end && !(member(p) && p.property === n && !p.computed));
    return !used.some(({ n }) => later.has(n.name));
  };
  // a value import (not import type, nor { type x })
  const imports = (all, what, from) => all.some(({ n }) => n.type === "ImportDeclaration" && n.importKind !== "type" && from.test(n.source.value) && n.specifiers.some((s) => s.type === "ImportSpecifier" && s.importKind !== "type" && id(s.imported, what) && id(s.local, what)));
  const gateOk = (all, decl, app) => { const t = decl && conj(decl.init); return !!t && t.some((x) => id(x, "RUNNER_BROWSER")) && t.some(coi) && t.some(app) && noLaterNames(all, decl); };

  const page = {
    gate: (all) => !!all && gateOk(all, onlyDecl(all, "RUNNER"), (x) => not(x, (a) => call0(a, "tauri"))) && imports(all, "RUNNER_BROWSER", /^\.\/notebook\/runner-browser\.js$/) && !reads(all, "userAgentData"),
    app: (all) => !!all && imports(all, "tauri", /^\.\/tauri-ipc\.ts$/),
    // (a RunnerWorker only in the branch RUNNER && !runnerAway() chooses, those two terms and nothing else)
    pick: (all) => {
      if (!all) return false;
      const parent = new Map(all.map(({ n, parent }) => [n, parent]));
      const made = all.filter(({ n }) => n.type === "NewExpression" && id(n.callee, "RunnerWorker")).map(({ n }) => n);
      return made.length > 0 && made.every((n) => {
        for (let c = n, p = parent.get(c); p; c = p, p = parent.get(c)) if (p.type === "ConditionalExpression") { const t = conj(p.test); return p.consequent === c && !!t && t.length === 2 && t.some((x) => id(x, "RUNNER")) && t.some((x) => not(x, (a) => call0(a, "runnerAway"))); }
        return false;
      });
    },
  };
  // (the LaTeX editor's worker classes, texSandbox(): the browser's RunnerWorker by RUNNER alone, else in the desktop app
  // (desktopApp(), web/desktop-app.ts) AppTexWorker as its RunnerWorker, the app's engine (#1540); elsewhere none)
  // (a key's one property in an object of plain, uncomputed keys, the key an identifier or a string)
  const propOf = (obj, name) => {
    if (obj?.type !== "ObjectExpression" || obj.properties.some((p) => p.type !== "ObjectProperty" || p.computed)) return null;
    const ps = obj.properties.filter((p) => id(p.key, name) || (p.key.type === "StringLiteral" && p.key.value === name));
    return ps.length === 1 ? ps[0] : null;
  };
  const workers = (obj, runner) => id(propOf(obj, "WorkerKernel")?.value, "WorkerKernel") && id(propOf(obj, "RunnerWorker")?.value, runner);
  // (texSandbox and AppTexWorker are declared at the script's top level, a const and a class, and never written; the
  // selector is a plain arrow (not async: a Promise is truthy, where null turns Run off), and every use calls it and
  // hands its value straight to a call (latexBoot, mountTex), never gated again. The choice itself is texSandboxFor
  // (web/latex/boot.ts, run case by case in web/latex/test-latex-units.mjs): the page's part is to call it, imported
  // from there and never shadowed, with RUNNER alone as `runner`, desktopApp() as `desktop`, and its own classes, each
  // under its own name, in two objects of exactly those keys)
  const exactly = (obj, keys) => obj?.type === "ObjectExpression" && obj.properties.length === keys.length && keys.every((k) => propOf(obj, k));
  const truthOf = (n, name) => id(n, name) || not(n, (a) => not(a, (b) => id(b, name)));
  const CLASSES = ["WorkerKernel", "RunnerWorker", "AppTexWorker"];
  page.tex = (all) => {
    if (!all) return false;
    const parent = new Map(all.map(({ n, parent }) => [n, parent]));
    const top = (n) => parent.get(n)?.type === "Program";
    const decl = onlyDecl(all, "texSandbox"), f = decl?.init, stmt = decl && parent.get(decl);
    const c = f?.type === "ArrowFunctionExpression" && !f.async && f.params.length === 0 && f.body?.type === "CallExpression" && id(f.body.callee, "texSandboxFor") && f.body.arguments.length === 2 ? f.body : null;
    const [o, w] = c ? c.arguments : [];
    const cls = all.filter(({ n }) => (n.type === "ClassDeclaration" || n.type === "ClassExpression") && id(n.id, "AppTexWorker")).map(({ n }) => n);
    const uses = all.filter(({ n }) => id(n, "texSandbox") && n !== decl?.id).map(({ n }) => n);
    const shadowed = all.some(({ n }) => ((n.type === "VariableDeclarator" || n.type === "FunctionDeclaration" || n.type === "ClassDeclaration") && id(n.id, "texSandboxFor")) || (n.type === "AssignmentExpression" && binds(n.left, "texSandboxFor")));
    return !!c && stmt.kind === "const" && top(stmt) &&
      exactly(o, ["runner", "desktop"]) && truthOf(propOf(o, "runner").value, "RUNNER") && call0(propOf(o, "desktop").value, "desktopApp") &&
      exactly(w, CLASSES) && CLASSES.every((k) => id(propOf(w, k).value, k)) &&
      imports(all, "texSandboxFor", /^\.\/latex\/boot\.ts$/) && !shadowed &&
      imports(all, "desktopApp", /^\.\/desktop-app\.ts$/) &&
      cls.length === 1 && cls[0].type === "ClassDeclaration" && top(cls[0]) &&
      !all.some(({ n }) => (n.type === "AssignmentExpression" && binds(n.left, "AppTexWorker")) || (n.type === "UpdateExpression" && id(n.argument, "AppTexWorker"))) &&
      uses.length > 0 && uses.every((u) => { const p = parent.get(u); const g = parent.get(p); return p?.type === "CallExpression" && p.callee === u && p.arguments.length === 0 && g?.type === "CallExpression" && g.arguments.includes(p); });
  };
  const board = {
    gate: (all) => !!all && gateOk(all, onlyDecl(all, "runnerHere"), (x) => not(x, (a) => id(a, "TAURI"))) && imports(all, "RUNNER_BROWSER", /^\.\.\/notebook\/runner-browser\.js$/) && !reads(all, "userAgentData"),
    // (TAURI is tauri()'s value, its one assignment; __TAURI__ nowhere in the board's code, in any spelling)
    app: (all) => !!all && imports(all, "tauri", /^\.\.\/tauri-ipc$/) && call0(onlyDecl(all, "TAURI")?.init, "tauri") && !mentions(all, "__TAURI__"),
    pick: (all) => { if (!all) return false; const calls = all.filter(({ n }) => n.type === "CallExpression" && id(n.callee, "siteEngine")).map(({ n }) => n); return calls.length > 0 && calls.every((c) => c.arguments.length === 2 && id(c.arguments[1], "runnerHere")); },
  };
  const pageSrc = appScript(read("../index.html")), boardSrc = read("../board/page.ts");
  const P = (src) => nodes(src, false), B = (src) => nodes(src, true);
  for (const [what, file, checks, all] of [["the notebook page", "index.html", page, P(pageSrc)], ["the board", "board/page.ts", board, B(boardSrc)]]) {
    ok(checks.gate(all), `${what} (${file}) runs code in the runner by RUNNER_BROWSER, never by userAgentData, and never in an app`);
    ok(checks.app(all), `${what} (${file}) knows it is in an app by web/tauri-ipc.ts tauri(), never by window.__TAURI__`);
    ok(checks.pick(all), `${what} (${file}) picks the runner by that gate alone`);
  }
  ok(page.tex(P(pageSrc)), "the notebook page's LaTeX editor (texSandbox) takes the runner by RUNNER alone, and AppTexWorker in the desktop app");

  // (the checks discriminate: each edit below is made to the real source at the node the parse finds, so the source's
  // own formatting never matters; refused, or, where it changes nothing, accepted)
  const at = (src, ts, find, what) => { const all = nodes(src, ts); const hit = all && all.map(({ n }) => n).find(find); if (!hit) throw new Error(`the mutant's node isn't in the source: ${what}`); return hit; };
  const splice = (src, n, text) => src.slice(0, n.start) + text + src.slice(n.end);
  const before = (src, n, text) => src.slice(0, n.start) + text + src.slice(n.start);
  const after = (src, n, text) => src.slice(0, n.end) + text + src.slice(n.end);
  const text = (src, n) => src.slice(n.start, n.end);
  // the page's nodes
  const pRunnerInit = at(pageSrc, false, (n) => n.type === "VariableDeclarator" && id(n.id, "RUNNER"), "RUNNER").init;
  const pTauriTerm = conj(pRunnerInit).find((x) => not(x, (a) => call0(a, "tauri")));
  const pCoi = conj(pRunnerInit).find(coi).left;
  const pRB = conj(pRunnerInit).find((x) => id(x, "RUNNER_BROWSER"));
  const pPick = at(pageSrc, false, (n) => n.type === "ConditionalExpression" && n.consequent?.type === "NewExpression" && id(n.consequent.callee, "RunnerWorker"), "the RunnerWorker conditional");
  const pRunnerInTest = conj(pPick.test).find((x) => id(x, "RUNNER"));
  const pRunnerStmt = at(pageSrc, false, (n) => n.type === "VariableDeclaration" && n.declarations.some((d) => id(d.id, "RUNNER")), "RUNNER's statement");
  const pSearch = at(pageSrc, false, (n) => n.type === "MemberExpression" && id(n.object, "location") && id(n.property, "search") && n.start >= pRunnerInit.start && n.end <= pRunnerInit.end, "location.search in RUNNER");
  // (RUNNER reading a name declared just below it; the later edit made first, so the earlier node's offsets hold)
  const laterBelow = (decl) => splice(after(pageSrc, pRunnerStmt, "\n" + decl), pSearch, "runnerSearch");
  // (texSandbox's nodes)
  // (found by key, an identifier or a string, so a quoted key in the page doesn't break the setup)
  const texNodes = (src) => {
    const decl = at(src, false, (n) => n.type === "VariableDeclarator" && id(n.id, "texSandbox"), "texSandbox"), call = decl.init.body, [o, w] = call.arguments;
    return { decl, call, o, w, runner: propOf(o, "runner"), desktop: propOf(o, "desktop"), rw: propOf(w, "RunnerWorker"), aw: propOf(w, "AppTexWorker") };
  };
  const { decl: pTexDecl, call: pTexCall, o: pTexO, w: pTexW, runner: pTexRunner, desktop: pTexDesktop, rw: pTexRW, aw: pTexAW } = texNodes(pageSrc);
  const pTexStmt = at(pageSrc, false, (n) => n.type === "VariableDeclaration" && n.declarations.some((d) => id(d.id, "texSandbox")), "texSandbox's statement");
  const pTexClass = at(pageSrc, false, (n) => n.type === "ClassDeclaration" && id(n.id, "AppTexWorker"), "class AppTexWorker");
  const pTexImport = at(pageSrc, false, (n) => n.type === "ImportDeclaration" && n.specifiers.some((s) => id(s.local, "texSandboxFor")), "texSandboxFor's import");
  // (a texSandbox() handed to a call, found by the selector, so the callee's own name (an import alias) never matters)
  const pTexBoot = at(pageSrc, false, (n) => n.type === "CallExpression" && n.arguments.some((a) => a.type === "CallExpression" && id(a.callee, "texSandbox")), "a call given texSandbox()").arguments.find((a) => a.type === "CallExpression" && id(a.callee, "texSandbox"));
  // (the classes' keys quoted in the page: the check still holds, and the desktop class swapped is still refused; the later edit first)
  const quotedSrc = ((src) => { const q = texNodes(src); return splice(splice(src, q.aw, '"AppTexWorker": AppTexWorker'), q.rw, '"RunnerWorker": RunnerWorker'); })(pageSrc);
  const qTex = texNodes(quotedSrc);
  // the board's nodes
  const bStmt = (name) => at(boardSrc, true, (n) => n.type === "VariableDeclaration" && n.declarations.some((d) => id(d.id, name)), name);
  const declOf = (stmt, name) => stmt.declarations.find((d) => id(d.id, name));
  const bTauriStmt = bStmt("TAURI"), bTauriInit = declOf(bTauriStmt, "TAURI").init;
  const bHereStmt = bStmt("runnerHere"), bHereDecl = declOf(bHereStmt, "runnerHere"), bHereInit = bHereDecl.init;
  const bNotTauri = conj(bHereInit).find((x) => not(x, (a) => id(a, "TAURI")));
  const bRB = conj(bHereInit).find((x) => id(x, "RUNNER_BROWSER"));
  const bCall = at(boardSrc, true, (n) => n.type === "CallExpression" && id(n.callee, "siteEngine"), "siteEngine(...)");
  const bTauriImport = at(boardSrc, true, (n) => n.type === "ImportDeclaration" && n.specifiers.some((s) => id(s.local, "tauri")), "tauri's import");
  const bRBImport = at(boardSrc, true, (n) => n.type === "ImportDeclaration" && n.specifiers.some((s) => id(s.local, "RUNNER_BROWSER")), "RUNNER_BROWSER's import");
  const bRBSpec = bRBImport.specifiers.find((s) => id(s.local, "RUNNER_BROWSER"));
  const cases = [
    ["the notebook page's gate reversed (!RUNNER)", page.pick, P(splice(pageSrc, pRunnerInTest, "!RUNNER")), false],
    ["the notebook page's gate widened (desktopApp() || ...)", page.pick, P(splice(pageSrc, pPick.test, "desktopApp() || " + text(pageSrc, pPick.test))), false],
    ["the notebook page's RunnerWorker without RUNNER", page.pick, P(splice(pageSrc, pPick.test, "!runnerAway()")), false],
    ["the notebook page's RUNNER without !tauri()", page.gate, P(splice(pageSrc, pTauriTerm, "true")), false],
    ["the notebook page's RUNNER joined by || instead", page.gate, P(splice(pageSrc, pRunnerInit, "(" + text(pageSrc, pRunnerInit) + ") || !tauri()")), false],
    ["the notebook page's isolation read as a computed key (globalThis[crossOriginIsolated])", page.gate, P(splice(pageSrc, pCoi, "globalThis[crossOriginIsolated]")), false],
    ["the notebook page's gate requiring navigator?.userAgentData", page.gate, P(splice(pageSrc, pRB, "RUNNER_BROWSER && !!navigator?.userAgentData")), false],
    ["the notebook page's gate requiring navigator[\"userAgentData\"]", page.gate, P(splice(pageSrc, pRB, 'RUNNER_BROWSER && !!navigator["userAgentData"]')), false],
    ["the board's TAURI from window.__TAURI__", board.app, B(splice(boardSrc, bTauriInit, "(window as any).__TAURI__")), false],
    ["the board without the IPC module's import", board.app, B(splice(boardSrc, bTauriImport, "")), false],
    ["the board's tauri() declaration in a comment, a live window.__TAURI__ one beside it", board.app, B(splice(boardSrc, bTauriStmt, "/*\n" + text(boardSrc, bTauriStmt) + "\n*/\nconst TAURI = (window as any).__TAURI__;")), false],
    ["the board's TAURI reassigned later", board.app, B(after(boardSrc, bTauriStmt, "\nTAURI = null;")), false],
    ["the board reading (window as any)?.__TAURI__ elsewhere", board.app, B(after(boardSrc, bTauriStmt, "\nconst viaGlobal = !!(window as any)?.__TAURI__;")), false],
    ["the board's runnerHere without !TAURI", board.gate, B(splice(boardSrc, bNotTauri, "true")), false],
    ["the board's runnerHere reassigned by destructuring", board.gate, B(after(boardSrc, bHereStmt, "\n({ runnerHere } = { runnerHere: RUNNER_BROWSER });")), false],
    ["the board's RUNNER_BROWSER a type-only import (import type)", board.gate, B(splice(boardSrc, bRBImport, text(boardSrc, bRBImport).replace(/^import\s+/, "import type "))), false],
    ["the board's RUNNER_BROWSER a type-only specifier ({ type RUNNER_BROWSER })", board.gate, B(splice(boardSrc, bRBSpec, "type RUNNER_BROWSER")), false],
    ["the board's gate requiring a destructured userAgentData", board.gate, B(splice(boardSrc, bRB, "RUNNER_BROWSER && !!(({ userAgentData }: any) => userAgentData)(navigator)")), false],
    ["the board's engine given more than runnerHere (runnerHere || TAURI)", board.pick, B(splice(boardSrc, bCall.arguments[1], "runnerHere || TAURI")), false],
    ["the notebook page's RUNNER reading runnerGaveUp, declared after it (it would throw on start)", page.gate, P(splice(pageSrc, pTauriTerm, "!runnerGaveUp && !tauri()")), false],
    ["the notebook page's gate requiring navigator[`userAgent\\u0044ata`] (an escaped template key)", page.gate, P(splice(pageSrc, pRB, "RUNNER_BROWSER && !!navigator[`userAgent\\u0044ata`]")), false],
    ["the notebook page's RunnerWorker also requiring Reflect.has(navigator, \"userAgentData\")", page.pick, P(after(pageSrc, pPick.test, ' && Reflect.has(navigator, "userAgentData")')), false],
    ["the notebook page's gate requiring Reflect.has(navigator, \"userAgentData\")", page.gate, P(after(pageSrc, pRunnerInit, ' && Reflect.has(navigator, "userAgentData")')), false],
    ["the board's gate requiring Object.hasOwn(navigator, \"userAgentData\")", board.gate, B(after(boardSrc, bHereInit, ' && Object.hasOwn(navigator, "userAgentData")')), false],
    ["the notebook page's RUNNER reading runnerSearch, destructured after it (const { search: runnerSearch } = location)", page.gate, P(laterBelow("const { search: runnerSearch } = location;")), false],
    ["the notebook page's RUNNER reading runnerSearch, array-destructured after it", page.gate, P(laterBelow("const [runnerSearch] = [location.search];")), false],
    ["the LaTeX editor's runner widened (runner: desktopApp() || RUNNER)", page.tex, P(splice(pageSrc, pTexRunner.value, "desktopApp() || RUNNER")), false],
    ["the LaTeX editor's runner reversed (runner: !RUNNER)", page.tex, P(splice(pageSrc, pTexRunner.value, "!RUNNER")), false],
    ["the LaTeX editor's runner always on (runner: true)", page.tex, P(splice(pageSrc, pTexRunner.value, "true")), false],
    ["the LaTeX editor's runner written as RUNNER itself (no !!)", page.tex, P(splice(pageSrc, pTexRunner.value, "RUNNER")), true],
    ["the LaTeX editor's AppTexWorker outside the desktop app (desktop: true)", page.tex, P(splice(pageSrc, pTexDesktop.value, "true")), false],
    ["the LaTeX editor's desktop gate inverted (desktop: !desktopApp())", page.tex, P(splice(pageSrc, pTexDesktop.value, "!desktopApp()")), false],
    ["the LaTeX editor's flags given a third key", page.tex, P(after(pageSrc, pTexDesktop, ", app: true")), false],
    ["the LaTeX editor's desktop class the browser's RunnerWorker (AppTexWorker: RunnerWorker)", page.tex, P(splice(pageSrc, pTexAW.value, "RunnerWorker")), false],
    ["the LaTeX editor's runner class AppTexWorker (RunnerWorker: AppTexWorker)", page.tex, P(splice(pageSrc, pTexRW.value, "AppTexWorker")), false],
    ["the LaTeX editor's classes also spreading the browser's in after AppTexWorker", page.tex, P(after(pageSrc, pTexAW, ", ...{ AppTexWorker: RunnerWorker }")), false],
    ["the LaTeX editor's classes naming AppTexWorker twice (the later key wins)", page.tex, P(after(pageSrc, pTexAW, ", AppTexWorker: RunnerWorker")), false],
    ["the LaTeX editor's two objects swapped", page.tex, P(splice(pageSrc, pTexCall, `texSandboxFor(${text(pageSrc, pTexW)}, ${text(pageSrc, pTexO)})`)), false],
    ["the LaTeX editor's selector handing its classes on without texSandboxFor", page.tex, P(splice(pageSrc, pTexCall, text(pageSrc, pTexW))), false],
    ["the LaTeX editor's texSandboxFor imported from another module", page.tex, P(splice(pageSrc, pTexImport.source, '"./latex/other.ts"')), false],
    ["the LaTeX editor's texSandboxFor reassigned later", page.tex, P(after(pageSrc, pRunnerStmt, "\ntexSandboxFor = (o, w) => w;")), false],
    ["the LaTeX editor's AppTexWorker reassigned later", page.tex, P(after(pageSrc, pRunnerStmt, "\nAppTexWorker = RunnerWorker;")), false],
    ["the LaTeX editor's selector made async (a Promise, truthy where null would turn Run off)", page.tex, P(splice(pageSrc, pTexDecl.init, "async " + text(pageSrc, pTexDecl.init))), false],
    ["the LaTeX editor's AppTexWorker declared only inside if (desktopApp()) { ... }", page.tex, P(splice(pageSrc, pTexClass, "if (desktopApp()) {\n" + text(pageSrc, pTexClass) + "\n}")), false],
    ["the LaTeX editor's AppTexWorker updated (AppTexWorker++)", page.tex, P(after(pageSrc, pTexClass, "\nAppTexWorker++;")), false],
    ["the LaTeX editor's selector declared with let", page.tex, P(splice(pageSrc, pTexStmt, text(pageSrc, pTexStmt).replace(/^const\b/, "let"))), false],
    ["the LaTeX editor given the selector, not its classes (texSandbox uncalled)", page.tex, P(splice(pageSrc, pTexBoot, "texSandbox")), false],
    ["the LaTeX editor given its classes only by RUNNER (RUNNER ? texSandbox() : null), never AppTexWorker", page.tex, P(splice(pageSrc, pTexBoot, "RUNNER ? texSandbox() : null")), false],
    ["the LaTeX editor's class keys both quoted (\"RunnerWorker\": ...)", page.tex, P(quotedSrc), true],
    ["the LaTeX editor's class keys both quoted, the desktop class the browser's RunnerWorker", page.tex, P(splice(quotedSrc, qTex.aw, '"AppTexWorker": RunnerWorker')), false],
    ["the board's runnerHere in a declaration list after another name", board.gate, B(before(boardSrc, bHereDecl, "runnerFlag = 1, ")), true],
    ["the board writing runnerHere to a DOM dataset", board.gate, B(after(boardSrc, bHereStmt, "\ndocument.documentElement.dataset.runnerHere = String(runnerHere);")), true],
    ["the board logging a message naming userAgentData", board.gate, B(after(boardSrc, bHereStmt, '\nconsole.debug("The runner does not require userAgentData");')), true],
    ["the board's RUNNER_BROWSER import with a line break after import", board.gate, B(splice(boardSrc, bRBImport, text(boardSrc, bRBImport).replace(/^import\s+/, "import\n"))), true],
    ["the board's TAURI declaration without its semicolon", board.app, B(splice(boardSrc, bTauriStmt, text(boardSrc, bTauriStmt).replace(/;\s*$/, ""))), true],
    ["the board's engine call wrapped across lines", board.pick, B(before(boardSrc, bCall.arguments[1], "\n      ")), true],
    ["a line comment above the board's TAURI quoting its declaration", board.app, B(before(boardSrc, bTauriStmt, "// " + text(boardSrc, bTauriStmt) + " (the app's IPC helper)\n")), true],
  ];
  for (const [what, check, all, want] of cases) ok(check(all) === want, `${what}: ${want ? "accepted" : "refused"}`);
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
