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
  const mentions = (all, name) => all.some(({ n }) => (n.type === "Identifier" && n.name === name) || (n.type === "StringLiteral" && n.value.includes(name)) || (n.type === "TemplateElement" && n.value.raw.includes(name)));
  const binds = (n, name) => id(n, name) || (!!n && typeof n.type === "string" && kids(n).some((c) => binds(c, name)));
  // a name's one declaration (const, initialised) and no assignment to it anywhere, destructured too
  const onlyDecl = (all, name) => {
    const decls = all.filter(({ n }) => n.type === "VariableDeclarator" && id(n.id, name));
    const assigned = all.some(({ n }) => (n.type === "AssignmentExpression" && binds(n.left, name)) || (n.type === "UpdateExpression" && id(n.argument, name)));
    return decls.length === 1 && !assigned ? decls[0].n.init : null;
  };
  // a value import (not import type, nor { type x })
  const imports = (all, what, from) => all.some(({ n }) => n.type === "ImportDeclaration" && n.importKind !== "type" && from.test(n.source.value) && n.specifiers.some((s) => s.type === "ImportSpecifier" && s.importKind !== "type" && id(s.imported, what) && id(s.local, what)));
  const gateOk = (init, app) => { const t = conj(init); return !!t && t.some((x) => id(x, "RUNNER_BROWSER")) && t.some(coi) && t.some(app); };

  const page = {
    gate: (all) => !!all && gateOk(onlyDecl(all, "RUNNER"), (x) => not(x, (a) => call0(a, "tauri"))) && imports(all, "RUNNER_BROWSER", /^\.\/notebook\/runner-browser\.js$/) && !mentions(all, "userAgentData"),
    app: (all) => !!all && imports(all, "tauri", /^\.\/tauri-ipc\.ts$/),
    // (a RunnerWorker only in the branch an && chain holding RUNNER itself chooses)
    pick: (all) => {
      if (!all) return false;
      const parent = new Map(all.map(({ n, parent }) => [n, parent]));
      const made = all.filter(({ n }) => n.type === "NewExpression" && id(n.callee, "RunnerWorker")).map(({ n }) => n);
      return made.length > 0 && made.every((n) => {
        for (let c = n, p = parent.get(c); p; c = p, p = parent.get(c)) if (p.type === "ConditionalExpression") { const t = conj(p.test); return p.consequent === c && !!t && t.some((x) => id(x, "RUNNER")); }
        return false;
      });
    },
  };
  const board = {
    gate: (all) => !!all && gateOk(onlyDecl(all, "runnerHere"), (x) => not(x, (a) => id(a, "TAURI"))) && imports(all, "RUNNER_BROWSER", /^\.\.\/notebook\/runner-browser\.js$/) && !mentions(all, "userAgentData"),
    // (TAURI is tauri()'s value, its one assignment; __TAURI__ nowhere in the board's code, in any spelling)
    app: (all) => !!all && imports(all, "tauri", /^\.\.\/tauri-ipc$/) && call0(onlyDecl(all, "TAURI"), "tauri") && !mentions(all, "__TAURI__"),
    pick: (all) => { if (!all) return false; const calls = all.filter(({ n }) => n.type === "CallExpression" && id(n.callee, "siteEngine")).map(({ n }) => n); return calls.length > 0 && calls.every((c) => c.arguments.length === 2 && id(c.arguments[1], "runnerHere")); },
  };
  const pageSrc = appScript(read("../index.html")), boardSrc = read("../board/page.ts");
  const P = (src) => nodes(src, false), B = (src) => nodes(src, true);
  for (const [what, file, checks, all] of [["the notebook page", "index.html", page, P(pageSrc)], ["the board", "board/page.ts", board, B(boardSrc)]]) {
    ok(checks.gate(all), `${what} (${file}) runs code in the runner by RUNNER_BROWSER, never by userAgentData, and never in an app`);
    ok(checks.app(all), `${what} (${file}) knows it is in an app by web/tauri-ipc.ts tauri(), never by window.__TAURI__`);
    ok(checks.pick(all), `${what} (${file}) picks the runner by that gate alone`);
  }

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
  // the board's nodes
  const bStmt = (name) => at(boardSrc, true, (n) => n.type === "VariableDeclaration" && n.declarations.some((d) => id(d.id, name)), name);
  const bTauriStmt = bStmt("TAURI"), bTauriInit = bTauriStmt.declarations[0].init;
  const bHereStmt = bStmt("runnerHere"), bHereInit = bHereStmt.declarations[0].init;
  const bNotTauri = conj(bHereInit).find((x) => not(x, (a) => id(a, "TAURI")));
  const bRB = conj(bHereInit).find((x) => id(x, "RUNNER_BROWSER"));
  const bCall = at(boardSrc, true, (n) => n.type === "CallExpression" && id(n.callee, "siteEngine"), "siteEngine(...)");
  const bTauriImport = at(boardSrc, true, (n) => n.type === "ImportDeclaration" && n.specifiers.some((s) => id(s.local, "tauri")), "tauri's import");
  const bRBImport = at(boardSrc, true, (n) => n.type === "ImportDeclaration" && n.specifiers.some((s) => id(s.local, "RUNNER_BROWSER")), "RUNNER_BROWSER's import");
  const bRBSpec = bRBImport.specifiers.find((s) => id(s.local, "RUNNER_BROWSER"));
  const cases = [
    ["the notebook page's gate reversed (!RUNNER)", page.pick, P(splice(pageSrc, pRunnerInTest, "!RUNNER")), false],
    ["the notebook page's gate widened (desktopApp() || ...)", page.pick, P(splice(pageSrc, pPick.test, "desktopApp() || " + text(pageSrc, pPick.test))), false],
    ["the notebook page's RunnerWorker without RUNNER", page.pick, P(splice(pageSrc, pPick.test, "!runnerGaveUp")), false],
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
    ["the board's RUNNER_BROWSER a type-only import (import type)", board.gate, B(splice(boardSrc, bRBImport, text(boardSrc, bRBImport).replace(/^import /, "import type "))), false],
    ["the board's RUNNER_BROWSER a type-only specifier ({ type RUNNER_BROWSER })", board.gate, B(splice(boardSrc, bRBSpec, "type RUNNER_BROWSER")), false],
    ["the board's gate requiring a destructured userAgentData", board.gate, B(splice(boardSrc, bRB, "RUNNER_BROWSER && !!(({ userAgentData }: any) => userAgentData)(navigator)")), false],
    ["the board's engine given more than runnerHere (runnerHere || TAURI)", board.pick, B(splice(boardSrc, bCall.arguments[1], "runnerHere || TAURI")), false],
    ["the board's TAURI declaration without its semicolon", board.app, B(splice(boardSrc, bTauriStmt, text(boardSrc, bTauriStmt).replace(/;\s*$/, ""))), true],
    ["the board's engine call wrapped across lines", board.pick, B(before(boardSrc, bCall.arguments[1], "\n      ")), true],
    ["a line comment above the board's TAURI quoting its declaration", board.app, B(before(boardSrc, bTauriStmt, "// " + text(boardSrc, bTauriStmt) + " (the app's IPC helper)\n")), true],
  ];
  for (const [what, check, all, want] of cases) ok(check(all) === want, `${what}: ${want ? "accepted" : "refused"}`);
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
