// What the suites of the Agents page without a network share: the built site served with its pages' headers, some of its
// files another build's, some failing or slow; other builds of the page; and the page driven.
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join } from "node:path";
import { handleMoved } from "../agents-moved.ts";

// (the site's folder, where the page is the first one; without it, web/dist, where it is at /agents/: web/build.ts SITE_MOVED)
const HERE = join(import.meta.dirname, ".."), PUBLIC = join(HERE, "site", "public");
const DIST = process.env.SITE ?? (existsSync(join(PUBLIC, "notebook.html")) ? PUBLIC : join(HERE, "dist"));
/** The page's address without its first "/", its file, and its name in sw.js. */
export const PAGE = existsSync(join(DIST, "notebook.html")) ? "" : "agents/", PAGE_FILE = PAGE + "index.html", KEY = PAGE || "./";
export const sha = (b) => createHash("sha256").update(b).digest("hex"), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const file = (p) => readFileSync(join(DIST, p));
const SW = file("sw.js").toString();
export const part = (n, text = SW) => JSON.parse(new RegExp(`^const ${n} = (.*);$`, "m").exec(text)[1]);
export const BUILD = JSON.parse(file("agents/build.json")).build, SCRIPT = `agents/agents-${BUILD}.js`, VERSION = part("VERSION");
/** What every Python cell needs of the library. */
export const PYTHON = part("LAZY").filter((f) => /^lib\/(core|mod-pyjs-pretty|mod-display-budget)\./.test(f));

/** Another build of the Agents page: its script under its own name, its page, and the worker that lists them; `changed`:
 * other files of it, by the name they have here ([the name there, its bytes]). */
export const build = (n, changed = {}) => {
  const id = sha("build " + n + BUILD).slice(0, 16), script = `agents/agents-${id}.js`, files = new Map(), names = new Map([[SCRIPT, script]]);
  files.set(script, Buffer.from(file(SCRIPT).toString().replaceAll(BUILD, id) + `\n// build ${n}\n`));
  files.set(PAGE_FILE, Buffer.from(file(PAGE_FILE).toString().replaceAll(BUILD, id)));
  files.set("agents/build.json", Buffer.from(JSON.stringify({ build: id })));
  for (const [was, [name, bytes]] of Object.entries(changed)) (names.set(was, name), files.set(name, Buffer.from(bytes)));
  const digests = part("DIGESTS");
  const entry = (p, was) => ({ ...digests[was], size: files.get(p).length, sha256: sha(files.get(p)) });
  digests[KEY] = entry(PAGE_FILE, KEY);
  for (const [was, name] of names) {
    const d = entry(name, was);
    delete digests[was];
    digests[name] = d;
  }
  const named = (l) => l.map((f) => names.get(f) ?? f), pages = Object.fromEntries(Object.entries(part("PAGES")).map(([p, l]) => [p, named(l)]));
  const line = (t, name, v) => t.replace(new RegExp(`^const ${name} = .*;$`, "m"), () => `const ${name} = ${JSON.stringify(v)};`);
  files.set("sw.js", Buffer.from(line(line(line(line(SW, "VERSION", id), "DIGESTS", digests), "PAGES", pages), "LAZY", named(part("LAZY")))));
  return { id, script, files };
};

const TYPES = part("TYPES");
const headersIn = (text) => Object.fromEntries(Object.entries(part("DIGESTS", text)).filter(([, d]) => d.headers).map(([p, d]) => ["/" + p.replace(/^\.\//, ""), d.headers]));
export const PAGE_HEADERS = headersIn(SW);
const dirs = new Map([[DIST, PAGE_HEADERS]]);
const headersAt = (dir) => dirs.get(dir) ?? dirs.set(dir, headersIn(readFileSync(join(dir, "sw.js"), "utf8"))).get(dir);
/** The built site with its pages' headers (`dir`: another build's folder in its place): `other`, files given in place of its own; `failing`, answered 503; `slow`, answered
 * once the promise is; `moved`, redirected to another name; `aged`, what the browser's own cache may give again without asking; `asked`, what was asked for. */
export function site() {
  let server, port = 0;
  const S = {
    dir: DIST, other: new Map(), failing: new Set(), slow: new Map(), moved: new Map(), aged: new Set(), asked: [],
    start() {
      server = Bun.serve({ port, hostname: "127.0.0.1", idleTimeout: 60, async fetch(req) {
        const path = decodeURIComponent(new URL(req.url).pathname), p = path.slice(1) + (path.endsWith("/") ? "index.html" : path === "/notebook" ? ".html" : "");
        if (path.startsWith("/api/")) return Response.json({ error: "not here" }, { status: path === "/api/share/me" ? 401 : 404 });
        S.asked.push(p);
        // (as the site's Worker: web/agents-moved.ts)
        if (existsSync(join(S.dir, "notebook.html"))) { const r = handleMoved(req); if (r) return r; }
        await S.slow.get(p);
        if (S.moved.has(p)) return new Response(null, { status: 302, headers: { Location: "/" + S.moved.get(p), "Cache-Control": "no-store" } });
        if (S.failing.has(p)) return new Response("busy", { status: 503 });
        const f = join(S.dir, p), body = S.other.get(p) ?? (existsSync(f) && statSync(f).isFile() ? readFileSync(f) : null);
        if (!body) return new Response("not found", { status: 404, headers: { "Cache-Control": "no-store" } });
        return new Response(body, { headers: { "Cache-Control": S.aged.has(p) ? "max-age=3600" : "no-cache", "Cross-Origin-Opener-Policy": "same-origin", "Cross-Origin-Embedder-Policy": "require-corp", "Content-Type": TYPES[extname(p).slice(1)] ?? "application/octet-stream", ...headersAt(S.dir)[path] } });
      } });
      port = server.port;
      S.origin = `http://localhost:${port}`;
    },
    stop: () => server.stop(true),
  };
  S.start();
  return S;
}

/** A tab on the site: going to a page, a new notebook and a cell run in it, and what the browser keeps of which build. */
export function driven(P, S) {
  const seen = async (expr, ms = 30_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const up = `document.readyState === "complete" && !!document.querySelector("#editor .mb") && document.body.classList.contains("ui-next") && !document.body.classList.contains("first")`;
  // (its own way there: a page made by the worker has no message box to wait for)
  const go = async (q = "?ui=next", at = "/" + PAGE) => { await P.ev(`(window.__left = true)`); await P.send("Page.navigate", { url: S.origin + at + q }); return seen(`!window.__left && ${at === "/" + PAGE ? up : `document.readyState === "complete"`}`); };
  // (a new notebook's first cell, with nothing in it: the notebook open before may be there still, beside it)
  const cell = `[...document.querySelectorAll(".cell")].find((c) => /^\\[1\\]/.test(c.innerText.trim()) && c.getClientRects().length && c.querySelector("textarea")?.value === "")?.querySelector("textarea")`;
  const NOT_RUN = "This code wasn't run: the sandboxed runner didn't start";
  const press = async () => { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, modifiers: 8 }); };
  const shows = (text) => `[...document.querySelectorAll(".cell")].some((c) => c.innerText.includes(${JSON.stringify(text)}))`;
  const run = async (code, want) => {
    await P.ev(`(() => { const t = ${cell}; t.focus(); t.value = ${JSON.stringify(code)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await press();
    await seen(`${shows(want)} || ${shows(NOT_RUN)}`, 30_000);
    return P.ev(shows(want));
  };
  /** The same without a server, where the interpreter's sandbox can't be had: a run asked for before the page knows that isn't
   * run, and the cell says so and to run it again (design/runner.md); run again as it says, it runs in the page's own. */
  const runOffline = async (code, want) => {
    if (await run(code, want)) return true;
    if (!(await P.ev(shows(NOT_RUN)))) return false;
    await P.ev(`(() => { const t = [...document.querySelectorAll(".cell textarea")].find((t) => t.value === ${JSON.stringify(code)} && t.getClientRects().length); t.focus(); return true; })()`);
    await press();
    return seen(`${shows(want)} && !${shows(NOT_RUN)}`, 30_000);
  };
  // (looked for and pressed in one go: Home may be drawn again meanwhile)
  const home = async (what) => { await go("?ui=next&home"); return seen(`(() => { const e = document.querySelector('#home [data-home="${what}"]'); e?.click(); return !!e; })()`); };
  /** Every file that's open is closed, by its tab's ×. */
  const shut = () => seen(`(() => { for (const b of document.querySelectorAll("[data-close]")) if (b.getClientRects().length) { b.click(); return false; } return !document.querySelector("iframe"); })()`);
  const notebook = async () => { await home("notebook"); return seen(`!!${cell}`); };
  const kept = (p) => P.ev(`(async () => { for (const k of await caches.keys()) if (k.startsWith("sagebrush-") && await (await caches.open(k)).match(${JSON.stringify("/" + p)})) return k.slice(10); return ""; })()`);
  // (in that build's own store: the one before may have the same file a moment longer)
  const keptIn = (p, version) => P.ev(`caches.has(${JSON.stringify("sagebrush-" + version)}).then(async (y) => y && !!(await (await caches.open(${JSON.stringify("sagebrush-" + version)})).match(${JSON.stringify("/" + p)})))`);
  const keptBy = async (p, version, ms = 60_000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(200)) if ((await kept(p).catch(() => "")) === version) return true; return false; };
  const made = () => P.ev(`window.__sbPageBuild + " " + [...document.scripts].map((s) => s.src).filter((s) => /agents-/.test(s)).map((s) => /agents-(.*)\\.js/.exec(s)[1]).join()`);
  const cells = () => P.ev(`[...document.querySelectorAll(".cell")].map((c) => c.innerText).join("|").slice(0, 300)`);
  // (another build asked for, and what came of it over: it's there, or given up)
  const over = `navigator.serviceWorker.getRegistration().then((r) => !r.installing && !r.waiting && r.active?.state === "activated")`;
  const update = async () => { await P.ev(`navigator.serviceWorker.getRegistration().then((r) => r.update()).then(() => true, (e) => e.message)`); await seen(over, 60_000); };
  return { seen, go, run, runOffline, home, shut, notebook, kept, keptIn, keptBy, made, cells, update };
}
