// ci: checks.3 order=156 runner=bun
// The notebook's toolbar is one toolbar on two pages: index.html has it in its markup (the first paint) and its script,
// and the Agents page's notebooks (web/agents/notebook-chrome.ts) draw it with notebookBar() (web/notebook-bar.ts). The
// words, titles, entries and order the module draws are index.html's: checked here, so the two never drift apart. (The
// notebook page still wires its own copy of the behavior; moving it onto the module is a change of its own.)
//   bun web/test-notebook-bar.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
const here = new URL(".", import.meta.url).pathname;
const { languageQuestion, AUTORUN, BAR_TEXT, MODES, MODE_TITLE, LANG_NAME, REACTIVE_ABOUT } = await import(join(here, "notebook-bar.ts"));
const html = readFileSync(join(here, "index.html"), "utf8");
let failures = 0, passes = 0;
const ok = (c, msg, d) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && d !== undefined ? "  " + JSON.stringify(d).slice(0, 400) : "")); if (c) passes++; else failures++; };
const bar = /<div class="bar" role="toolbar" aria-label="Notebook">([\s\S]*?)\n  <\/div>/.exec(html)?.[1] ?? "";
ok(!!bar, "index.html has the toolbar");
const tag = (id) => new RegExp(`<(button|select|input)[^>]*\\bid="${id}"[^>]*>`).exec(bar)?.[0] ?? "";
const attr = (t, a) => new RegExp(`\\b${a}="([^"]*)"`).exec(t)?.[1]?.replace(/&gt;/g, ">").replace(/&lt;/g, "<").replace(/&amp;/g, "&");
const text = (id) => new RegExp(`id="${id}"[^>]*>([^<]*)`).exec(bar)?.[1];
for (const [key, id] of [["runall", "runall"], ["stop", "stop"], ["add", "add"], ["runstale", "runstale"], ["file", "filebtn"]]) {
  const t = tag(id);
  ok(attr(t, "title") === BAR_TEXT[key][1], `#${id}'s title is the module's`, { page: attr(t, "title"), module: BAR_TEXT[key][1] });
  const words = text(id).replace(/^[▶■] /, "").trim();
  ok(words === BAR_TEXT[key][0], `#${id}'s words are the module's`, { page: words, module: BAR_TEXT[key][0] });
}
ok(attr(tag("morebtn"), "title") === BAR_TEXT.more[1] && attr(tag("morebtn"), "aria-label") === BAR_TEXT.more[0], "#morebtn's title and label are the module's");
ok(attr(tag("autorun"), "title") === BAR_TEXT.autorun[1] && attr(tag("autorun"), "aria-label") === BAR_TEXT.autorun[0], "#autorun's title and label are the module's");
const opts = (id) => [...(new RegExp(`id="${id}"[^>]*>([\\s\\S]*?)</select>`).exec(bar)?.[1] ?? "").matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)].map((m) => [m[1], m[2]]);
ok(JSON.stringify(opts("autorun")) === JSON.stringify(AUTORUN), "Auto's entries are the module's", { page: opts("autorun"), module: AUTORUN });
ok(JSON.stringify(opts("mode").map(([v]) => v)) === JSON.stringify(MODES), "the language menu's entries are the module's, in its order", opts("mode"));
ok(opts("mode").every(([v, t]) => LANG_NAME[v] === t), "…each named as the module names it");
ok(attr(tag("mode"), "title") === MODE_TITLE.python && attr(tag("mode"), "aria-label") === BAR_TEXT.mode[0], "the language menu's first title and label are the module's");
ok(attr(tag("docsearch"), "placeholder") === BAR_TEXT.search[0] && attr(tag("docsearch"), "aria-label") === BAR_TEXT.search[1], "the search's placeholder and label are the module's");
// (the order: the same controls, left to right)
const order = [...bar.matchAll(/\bid="(runall|stop|add|runstale|autorun|docsearch|mode|filebtn|morebtn)"/g)].map((m) => m[1]);
ok(JSON.stringify(order) === JSON.stringify(["runall", "stop", "add", "runstale", "autorun", "docsearch", "mode", "filebtn", "morebtn"]), "the module's order is index.html's", order);
const about = /<dialog id="reactivedlg"[\s\S]*?<\/dialog>/.exec(html)?.[0] ?? "";
ok(about.includes(`>${REACTIVE_ABOUT.title}<`) && REACTIVE_ABOUT.paras.every((p) => about.includes(`<p>${p}</p>`)), "Auto's About… says what index.html's #reactivedlg says");
// (the Agents page's notebooks wire the module's toolbar, its File menu, Console and Terminal)
const chrome = readFileSync(join(here, "agents", "notebook-chrome.ts"), "utf8");
ok(/notebookBar\(/.test(chrome) && /reactiveControls\(\{/.test(chrome) && /runOrStop\(/.test(chrome) && /mayChangeLanguage\(/.test(chrome) && /mountDocSearch\(\{/.test(chrome) && /fitBar\(bar/.test(chrome) && /renderFileMenu\(/.test(chrome), "the Agents page's notebooks wire the toolbar with the module's (and the File menu's renderFileMenu)");
ok(/consolePanel\(\{/.test(chrome) && /shellTerminal\(\{/.test(chrome), "…and open the notebook page's Console and Terminal (web/notebook-console.ts, web/shell/open-shell.ts)");
// (the question on changing the language: it doesn't say that Python code won't run in Sage)
const q = (a, b) => languageQuestion(a, b, (m) => (m === "cpython" ? "python" : m === "octave" ? "matlab" : m));
ok(/Most Python code runs in Sage too/.test(q("python", "sage")) && q("cpython", "sage").endsWith(q("python", "sage").split("\n\n")[1]) && !/won't run/.test(q("python", "sage") + q("sage", "python")) && /won't run as MATLAB until it is rewritten/.test(q("python", "matlab")), "the question on changing the language says what happens to the code", [q("python", "sage"), q("sage", "python"), q("python", "matlab")]);
ok(/from MATLAB \(GNU Octave\) to Python\?/.test(q("octave", "python")), "\u2026and names each language as the menu does, Octave too", q("octave", "python"));
ok(/confirm\(languageQuestion\(/.test(html), "\u2026and the page asks the module's");
console.log(failures ? `${failures} FAILED, ${passes} passed` : `all ${passes} passed`);
process.exit(failures ? 1 : 0);
