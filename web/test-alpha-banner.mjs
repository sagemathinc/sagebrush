// ci: checks.3 order=50
// The early-alpha notice (web/alpha-banner.js, SECURITY.md): shown on
// sagebrush.space's own pages, never in a frame, never once dismissed; and
// put only in the site's pages, never in the board template (which the frame
// CoCalc embeds and downloaded boards are made from), the runner, the
// notebook component, or the page the CLI serves.  The examples gallery's
// pages, which run no script, carry it as static markup instead.
// Run after `bun web/build.ts` and `node scripts/build-cli.mjs`:
//   node web/test-alpha-banner.mjs
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import vm from "node:vm";
import { hasSite, siteDir } from "./site-dir.mts";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
let checks = 0;
const fails = [];
const ok = (cond, what) => {
  checks++;
  if (!cond) {
    fails.push(what);
    console.log("FAIL " + what);
  }
};
const TAG = '<script src="/alpha-banner.js" defer></script>';
const script = readFileSync(join(here, "alpha-banner.js"), "utf8");
const REVISION = /const REVISION = "([^"]+)";/.exec(script)?.[1];

// ---- its behavior, in a small stand-in for a page
function page({ framed = false, crossOrigin = false, dismissed = false, storage = true, narrow, observer = false } = {}) {
  // (dismissed: true is a dismissal of this revision; a string, the value an earlier notice stored)
  const store = new Map(dismissed ? [["sagebrush-alpha-banner-dismissed", dismissed === true ? REVISION : dismissed]] : []);
  const els = [];
  const el = (tag) => {
    const e = { tag, children: [], style: {}, attrs: {}, listeners: {}, textContent: "", id: "" };
    e.setAttribute = (k, v) => (e.attrs[k] = v);
    e.removeAttribute = (k) => delete e.attrs[k];
    // (every listener of a type, in order, as one function a test calls)
    e.addEventListener = (t, f) => {
      const before = e.listeners[t];
      e.listeners[t] = before ? (...a) => (before(...a), f(...a)) : f;
    };
    e.append = (...c) => e.children.push(...c);
    e.remove = () => els.splice(els.indexOf(e), 1);
    Object.defineProperty(e, "isConnected", { get: () => els.includes(e) });
    return e;
  };
  const body = { append: (e) => els.push(e) };
  const vars = new Map();
  const documentElement = { style: { setProperty: (k, v) => vars.set(k, v), removeProperty: (k) => vars.delete(k) } };
  const document = { body, documentElement, createElement: (t) => Object.assign(el(t), { offsetHeight: 22 }), getElementById: (id) => els.find((e) => e.id === id) ?? null, addEventListener: () => {} };
  const localStorage = {
    getItem: (k) => {
      if (!storage) throw new Error("no storage");
      return store.get(k) ?? null;
    },
    setItem: (k, v) => {
      if (!storage) throw new Error("no storage");
      store.set(k, v);
    },
  };
  // (the window's resize listeners, and a ResizeObserver's, when the page has one: what a test fires)
  const resize = new Set();
  const window = { addEventListener: (t, f) => t === "resize" && resize.add(f), removeEventListener: (t, f) => t === "resize" && resize.delete(f) };
  const observed = [];
  class ResizeObserver {
    constructor(f) { this.f = f; this.live = false; }
    observe() { this.live = true; observed.push(this); }
    disconnect() { this.live = false; }
  }
  // (a screen as wide as a phone's, or not: matchMedia; none, as before it was asked)
  if (narrow !== undefined) window.matchMedia = () => ({ matches: narrow, addEventListener: () => {} });
  if (crossOrigin) Object.defineProperty(window, "top", { get: () => { throw new Error("cross-origin"); } });
  else window.top = framed ? {} : window;
  vm.runInNewContext(script, observer ? { window, document, localStorage, ResizeObserver } : { window, document, localStorage });
  // (the bar becomes taller, as when its sentence wraps in a narrower window at the same breakpoint)
  const grow = (h) => {
    for (const e of els) e.offsetHeight = h;
    for (const o of observed) if (o.live) o.f([]);
    for (const f of resize) f();
  };
  return { els, store, vars, grow, observed, resize };
}
{
  const p = page();
  const bar = p.els[0];
  ok(REVISION !== undefined && REVISION !== "1", "the notice has a revision, and it isn't the one-line notice's (\"1\")");
  ok(p.els.length === 1 && bar.id === "sb-alpha-banner" && bar.children[0].textContent === "Early alpha, pre-launch: Sagebrush is not yet security-hardened. Don't store anything sensitive here.", "a page of the site's own shows the notice, in exactly its words");
  const below = Number(/matchMedia\("\(max-width: (\d+)px\)"\)/.exec(script)?.[1]);
  ok(below >= 900, `the short form below ${below} px: the sentence and its link need about 880 px on one line at 15px bold, so a wider window never wraps it`);
  ok(/font:600 15px/.test(bar.style.cssText) && /padding:10px/.test(bar.style.cssText) && /border-top:2px/.test(bar.style.cssText), "large enough not to miss: 15px, bold, padded, with a strong edge");
  ok(/position:fixed/.test(bar.style.cssText) && /bottom:0/.test(bar.style.cssText), "fixed at the window's foot: it moves nothing on the page");
  const printRule = bar.children.find((c) => /@media print/.test(c.textContent ?? ""));
  ok(!!printRule && /#sb-alpha-banner\{display:none!important\}/.test(printRule.textContent) && /--sb-alpha-banner:0px!important/.test(printRule.textContent), "never printed: a page printed or saved as a PDF has no notice, and keeps no room for it");
  ok(p.vars.get("--sb-alpha-banner") === "22px", "and says its height (--sb-alpha-banner), so a page that fills the window keeps clear of it");
  const close = bar.children.find((c) => c.tag === "button");
  close.listeners.click();
  ok(p.els.length === 0 && p.store.get("sagebrush-alpha-banner-dismissed") === REVISION && !p.vars.has("--sb-alpha-banner"), "dismissed, it goes (and its height with it), and this browser remembers which revision it dismissed");
  ok(page({ dismissed: true }).els.length === 0, "and it isn't shown again once dismissed");
  ok(page({ dismissed: "1" }).els.length === 1, "but a dismissal of an earlier revision (the one-line notice's \"1\") doesn't hide this one");
  ok(page({ framed: true }).els.length === 0, "never in a frame (a page another site embeds)");
  ok(page({ crossOrigin: true }).els.length === 0, "never in a cross-origin frame either");
  ok(page({ storage: false }).els.length === 1, "without storage it is still shown (and can be dismissed for the page)");
  // its height follows the bar at every resize, not only at the phone breakpoint (the sentence wraps as a window narrows)
  for (const observer of [true, false]) {
    const r = page({ observer });
    const how = observer ? "with a ResizeObserver" : "without one (the window's resize event)";
    ok(observer ? r.observed.length === 1 && r.resize.size === 0 : r.resize.size === 1, `it watches the bar itself, ${how}`);
    r.grow(66);
    ok(r.vars.get("--sb-alpha-banner") === "66px", `the bar wraps taller at the same breakpoint, and --sb-alpha-banner follows it, ${how}`);
    r.els[0].children.find((c) => c.tag === "button").listeners.click();
    r.grow(88);
    ok(!r.vars.has("--sb-alpha-banner") && r.observed.every((o) => !o.live) && r.resize.size === 0, `dismissed, it stops following (${how})`);
  }
  // a phone's screen: two words, the link itself, the whole sentence its title and what a screen reader says
  const n = page({ narrow: true }).els[0];
  const [text, more] = n.children;
  ok(text.hidden === true && more.textContent === "Early alpha: not yet security-hardened" && /Don't store anything sensitive/.test(more.title) && /Don't store anything sensitive/.test(more.attrs["aria-label"] ?? ""), "on a phone's screen: the short form, a link to the security page, the sentence its title and label");
  ok(/SECURITY\.md$/.test(more.href), "and the link is the security page's");
  const w = page({ narrow: false }).els[0];
  ok(!w.children[0].hidden && w.children[1].textContent === "Security" && !("aria-label" in w.children[1].attrs), "a wide screen: the sentence and its Security link, as before");
}

// ---- where it is put
const read = (p) => (existsSync(p) ? readFileSync(p, "utf8") : null);
// (whether a page loads the notice: a script element for it, not the words in an inline script's text,
// such as the board's code, which knows the tag to take it out: board/export.ts)
const loads = (html) => /<script\b[^>]*\bsrc="\/alpha-banner\.js"/.test(html.replace(/(<script\b[^>]*>)[\s\S]*?(<\/script>)/g, "$1$2"));
const dist = join(here, "dist");
ok(!loads(read(join(here, "board", "index.html"))), "the board template (frame and downloads are made from it) loads no notice");
if (!existsSync(join(dist, "index.html"))) {
  console.log("note: no web/dist (run `bun web/build.ts`): the built pages aren't checked");
} else {
  for (const [p, what] of [
    ["index.html", "the app and landing page"],
    ["s/index.html", "a shared collection's page"],
    ["board/index.html", "the site's board page"],
  ]) ok(read(join(dist, p))?.includes(TAG), `${what} (${p}) loads the notice`);
  for (const [p, what] of [
    ["frame/board/index.html", "the frame CoCalc and other sites embed"],
    ["embed/index.html", "the notebook component's page"],
    ["runner/index.html", "the runner"],
  ]) ok(read(join(dist, p)) !== null && !loads(read(join(dist, p))), `${what} (${p}) has no notice`);
  ok(read(join(dist, "alpha-banner.js")) === script, "the script is in web/dist's root");
  // (the site's copy, which web/build.ts writes only when web/site/ is here: a core-only checkout skips it, saying so)
  if (hasSite) ok(read(join(siteDir, "public", "alpha-banner.js")) === script, "the script is served from the site's root");
  else console.log("site absent: the site copy of alpha-banner.js is not checked");
}
// a board made from the site's board page (exportHtml fetches the page beside it, /board/index.html, which
// carries the notice), the frame, and a file exported again: assemble() takes the notice out (the correctness review on #41)
{
  const code = `import { assemble, unescapeInline, ALPHA_BANNER_TAG } from ${JSON.stringify(join(here, "board", "export.ts"))};
import { readFileSync } from "node:fs";
const site = readFileSync(${JSON.stringify(join(here, "board", "index.html"))}, "utf8").replace("</head>", ALPHA_BANNER_TAG + "</head>");
const once = assemble(site, { doc: "{}", board: "/*board*/", title: "t", generator: "test" });
const tpl = /<script type="text\\/plain" id="sb-template">([\\s\\S]*?)<\\/script>/.exec(once)[1];
const again = assemble(unescapeInline(tpl), { doc: "{}", board: "/*board*/", title: "t", generator: "test" });
const tpl2 = /<script type="text\\/plain" id="sb-template">([\\s\\S]*?)<\\/script>/.exec(again)[1];
const old = assemble(unescapeInline(tpl).replace("</head>", ALPHA_BANNER_TAG + "</head>"), { doc: "{}", board: "/*board*/", title: "t", generator: "test" });
const has = (h) => h.includes('src="/alpha-banner.js"');
console.log(JSON.stringify({ tag: ALPHA_BANNER_TAG, siteHas: has(site), once: has(once), tpl: has(tpl), again: has(again), tpl2: has(tpl2), old: has(old) }));`;
  const r = JSON.parse(execFileSync("bun", ["-e", code], { encoding: "utf8" }));
  ok(r.siteHas && !r.once && !r.tpl, "a board downloaded from the site's board page carries no notice, nor does the template it carries for exporting again: " + JSON.stringify(r));
  ok(!r.again && !r.tpl2, "a board exported again from that download (from its carried template) carries none either");
  ok(!r.old, "nor one exported again from a file whose carried template had the tag");
  ok(read(join(here, "build.ts")).includes(`const ALPHA_BANNER_TAG = '${r.tag.replace("\n", "\\n")}';`), "build.ts puts in exactly the tag assemble() takes out");
}
const atlas = read(join(here, "atlas", "render.ts"));
ok(atlas.includes(TAG), "the atlas's pages (rendered by its Worker) load the notice");
ok(read(join(here, "build-articles.ts")).includes(TAG), "the articles' pages load the notice");
// the examples gallery's pages run no script (web/csp-policy.mts examplesPolicy): the notice is static markup there
// (build-examples.ts ALPHA_NOTICE), the script's words and link, fixed at the window's foot, nothing to dismiss it;
// on every page of the gallery built from the fixture corpus (and of a built site's), none loading the script
{
  const words = /text\.textContent = "([^"]+)";/.exec(script)?.[1], href = /more\.href = "([^"]+)";/.exec(script)?.[1];
  const code = `import { buildExamplesInto, ALPHA_NOTICE } from ${JSON.stringify(join(here, "build-examples.ts"))};
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
const out = mkdtempSync(join(tmpdir(), "alpha-examples-"));
console.error = console.log = () => {};
await buildExamplesInto(out, ${JSON.stringify(join(root, "test", "fixtures", "examples"))});
const pages = readdirSync(join(out, "examples"), { recursive: true }).filter((p) => p.endsWith(".html")).map((p) => [p, readFileSync(join(out, "examples", p), "utf8")]);
rmSync(out, { recursive: true, force: true });
process.stdout.write(JSON.stringify({ notice: ALPHA_NOTICE, pages }));`;
  const r = JSON.parse(execFileSync("bun", ["-e", code], { encoding: "utf8" }));
  const n = r.notice;
  ok(!!words && n.includes(`<span class="long">${words}</span>`) && n.includes(`<a href="${href}"`) && /SECURITY\.md$/.test(href), "the examples gallery's static notice: the script's words, and its link to the security page");
  ok(/^<div id="sb-alpha-banner" role="note" style="position:fixed;left:0;right:0;bottom:0;/.test(n) && /font:600 15px/.test(n) && /border-top:2px/.test(n), "fixed at the window's foot, as large as the script's");
  ok(!/<script|<button|\son[a-z]+=/i.test(n), "with no script, no button and no handler: nothing dismisses it");
  const src = read(join(here, "build-examples.ts"));
  ok(/@media print \{ #sb-alpha-banner \{ display: none !important; \}/.test(src) && /@media \(max-width: 900px\) \{ #sb-alpha-banner \.long \{ display: none; \} #sb-alpha-banner \.short \{ display: inline; \} \}/.test(src), "never printed, and its short form below 900 px (the page's CSS)");
  const gallery = (pages, label) => {
    // (a LaTeX document's preview.html is the rendered document its page frames: no notice, as before)
    const shown = pages.filter(([p]) => !p.endsWith("preview.html"));
    ok(shown.length > 0 && shown.every(([, h]) => h.split(n).length === 2), `${label}: every page (${shown.length}) carries the static notice, once`);
    ok(pages.length > 0 && pages.every(([, h]) => !loads(h) && !h.includes("/alpha-banner.js")), `${label}: no page loads the notice's script`);
  };
  gallery(r.pages, "the examples gallery built from the fixture corpus");
  const walk = (d, rel = "") => (existsSync(join(d, rel)) ? readdirSync(join(d, rel), { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(d, join(rel, e.name)) : e.name.endsWith(".html") ? [[join(rel, e.name), read(join(d, rel, e.name))]] : [])) : []);
  for (const d of [join(dist, "examples"), join(here, "site", "public", "examples")]) if (existsSync(d)) gallery(walk(d), d.slice(here.length + 1));
}
const gen = read(join(root, "build", "cli", "web.gen.js"));
if (gen) {
  const web = new Function(`const globalThis = {}; ${gen}; return globalThis.__SAGEBRUSH_WEB__;`)();
  const cliPage = Buffer.from(web["index.html"], "base64").toString("utf8");
  // (its script, by name: the page's CSS also names the notice's height, --sb-alpha-banner, which is harmless without it)
  ok(!loads(cliPage) && !cliPage.includes("/alpha-banner.js") && cliPage.includes("</head>"), "the page the CLI serves (sagebrush notebook) has no notice");
} else {
  console.log("note: no build/cli/web.gen.js (run node scripts/build-cli.mjs): the CLI's page isn't checked");
}

console.log(`${checks - fails.length}/${checks} passed`);
if (fails.length) process.exit(1);
