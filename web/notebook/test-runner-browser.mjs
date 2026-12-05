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
// the board, whose gate a Firefox leg doesn't reach; in the apps (web/tauri-ipc.ts tauri()) never)
{
  const { readFileSync } = await import("node:fs");
  const read = (f) => readFileSync(new URL(f, import.meta.url), "utf8");
  // (and the app is told by the IPC module, never by window.__TAURI__, which the desktop app's pages don't have: the
  // notebook page calls tauri() in its gate; the board's TAURI is tauri()'s value, its one assignment, and no line of
  // the board's code reads __TAURI__. Code only: block and standalone line comments are left out. The notebook page's
  // self-test does read window.__TAURI__, to check it isn't there)
  const code = (src) => src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^[ \t]*\/\/[^\r\n]*/gm, "");
  const noGlobal = (src) => !code(src).split("\n").some((l) => !/^\s*\/\//.test(l) && /\.__TAURI__\b/.test(l));
  const apps = {
    "the notebook page": (src) => /^import \{ tauri \} from "\.\/tauri-ipc\.ts";$/m.test(code(src)),
    "the board": (src) => /^import \{ tauri \} from "\.\.\/tauri-ipc";$/m.test(code(src)) && /^const TAURI = tauri\(\);?$/m.test(code(src)) && (code(src).match(/\bTAURI\s*=(?!=)/g) ?? []).length === 1 && noGlobal(src),
  };
  // (and the gate is what picks the worker: the board's engine gets runnerHere and nothing else at every call; the
  // notebook page makes a RunnerWorker only behind RUNNER)
  const callSites = {
    "the notebook page": (src) => { const lines = code(src).split("\n").filter((l) => /new RunnerWorker\(/.test(l)); return lines.length > 0 && lines.every((l) => /RUNNER && !runnerGaveUp \? new RunnerWorker\(/.test(l)); },
    "the board": (src) => { const calls = [...code(src).matchAll(/siteEngine\(([^)]*\)), ([^)]*)\)/g)]; return calls.length > 0 && calls.every((m) => m[2] === "runnerHere"); },
  };
  for (const [what, file, gate] of [["the notebook page", "../index.html", /const RUNNER = [^\n]*crossOriginIsolated === true && RUNNER_BROWSER && !tauri\(\);/], ["the board", "../board/page.ts", /crossOriginIsolated === true && RUNNER_BROWSER && !TAURI;/]]) {
    const src = read(file);
    ok(gate.test(src) && !/"userAgentData" in navigator/.test(src) && /import \{ RUNNER_BROWSER \} from "\.\.?\/(notebook\/)?runner-browser\.js";/.test(src), `${what} (${file.slice(3)}) runs code in the runner by RUNNER_BROWSER, never by userAgentData`);
    ok(apps[what](src), `${what} (${file.slice(3)}) knows it is in an app by web/tauri-ipc.ts tauri(), never by window.__TAURI__`);
    ok(callSites[what](src), `${what} (${file.slice(3)}) picks the runner by that gate alone`);
  }
  // (the checks discriminate)
  const board = read("../board/page.ts"), page = read("../index.html");
  ok(!apps["the board"](board.replace("const TAURI = tauri();", "const TAURI = (window as any).__TAURI__;")) && !apps["the board"](board.replace('import { tauri } from "../tauri-ipc";', "")),
    "the board's TAURI from window.__TAURI__, or without the IPC module's import: refused");
  ok(!apps["the board"](board.replace("const TAURI = tauri();", "/*\nconst TAURI = tauri();\n*/\nconst TAURI = (window as any).__TAURI__;")),
    "the board's tauri() declaration in a comment, a live window.__TAURI__ one beside it: refused");
  ok(apps["the board"](board.replace("const TAURI = tauri();", "const TAURI = tauri()")), "the board's declaration without its semicolon: still accepted");
  // Original regression controls from https://github.com/sagemathinc/sagebrush/issues/4166,
  // reported in https://github.com/sagemathinc/sagebrush/pull/4113#issuecomment-7441994090.
  const ipcComment = "// TAURI = tauri() uses the app IPC helper.";
  ok([ipcComment + "\n", "  " + ipcComment + "\n", "\t" + ipcComment + "\r\n"].every((comment) =>
    apps["the board"](board.replace("const TAURI = tauri();", comment + "const TAURI = tauri();"))),
    "the board's standalone assignment comment, also indented or before CRLF: still accepted");
  ok(!apps["the board"](board.replace("const TAURI = tauri();", "const TAURI = tauri();\nTAURI = null;")),
    "the board's additional executable TAURI assignment: refused");
  ok(!apps["the board"](board.replace("const TAURI = tauri();", "// const TAURI = tauri();\nconst TAURI = null;")),
    "the board's tauri() declaration only in a line comment: refused");
  ok(!callSites["the board"](board.replace("siteEngine(new URL(\"../\", import.meta.url), runnerHere)", "siteEngine(new URL(\"../\", import.meta.url), runnerHere || TAURI)")),
    "the board's engine given more than runnerHere (runnerHere || TAURI): refused");
  ok(!callSites["the notebook page"](page.replace("RUNNER && !runnerGaveUp ? new RunnerWorker(", "!runnerGaveUp ? new RunnerWorker(")),
    "the notebook page's RunnerWorker without RUNNER: refused");
}
console.log(fails.length ? `${fails.length} of ${n} failed` : `${n}/${n} passed`);
process.exit(fails.length ? 1 : 0);
