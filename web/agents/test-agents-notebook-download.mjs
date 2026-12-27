// ci: web-artifacts-files.1 order=53 runner=bun chrome
// A notebook beside a chat leaves it whole (web/agents/notebook-whole.ts). A picture pasted into a Markdown cell is a
// file of this browser's: the .ipynb of File > Download, of a copy and of what a failed close kept has it inside, as
// Jupyter keeps it (base64), and what couldn't be put in is said. The notebook closed meanwhile, or a Plotly figure
// that can't be drawn, takes nothing out of it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-download.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, JS = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + JS(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const PNG = "iVBORw0KGgoAAAANSUhEUgAAAAMAAAACCAIAAAASFvFNAAAAEElEQVR4nGM4IScHQQxwFgBBAAYZPEVBlgAAAABJRU5ErkJggg==";
const SHOWN = `#artifacts .pane-host:not([hidden])`, CELL = `document.querySelector("${SHOWN} .nb-root .cell.markdown")`, REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]`;
const PLOTLY = "application/vnd.plotly.v1+json", FIGURE = { data: [{ type: "scatter", x: [1, 2], y: [3, 4] }], layout: {}, config: {} };
const nbOf = (cells) => JS({ cells, metadata: {}, nbformat: 4, nbformat_minor: 5 });
const text = (id, source, attachments) => ({ cell_type: "markdown", id, metadata: {}, source: [source], ...(attachments ? { attachments } : {}) });
const code = (id, source, outputs = []) => ({ cell_type: "code", execution_count: null, id, metadata: {}, outputs, source: [source] });
const LOOK = nbOf([text("m1", "look:\n"), code("c1", "z = 3")]);
const DRAWN = nbOf([text("m1", "look: ![p](attachment:p.png)", { "p.png": { "image/png": PNG } }), code("c1", "fig", [{ output_type: "display_data", metadata: {}, data: { [PLOTLY]: FIGURE, "text/plain": ["a figure"] } }])]);

// (in each page: what it downloads and what it says, kept)
const WATCH = `(() => {
  window.__dl = []; window.__said = [];
  const make = URL.createObjectURL, go = HTMLAnchorElement.prototype.click, made = new Map();
  URL.createObjectURL = (b) => { const u = make.call(URL, b); made.set(u, b); return u; };
  HTMLAnchorElement.prototype.click = function () { if (!this.download) return go.call(this); const name = this.download; void made.get(this.href).text().then((text) => window.__dl.push({ name, text })); };
  addEventListener("DOMContentLoaded", () => new MutationObserver(() => { const t = document.querySelector("#toast"); if (t && !t.hidden) window.__said.push(t.textContent); }).observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ["hidden"] }));
})()`;
// (another place, writable, of one page: what is made there is kept in window.__place)
const PLACE = (files) => `(() => {
  const enc = new TextEncoder(), dec = new TextDecoder(), files = window.__place = new Map(Object.entries(${JS(files)})), subs = new Set();
  const sha = async (t) => Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", enc.encode(t))), (x) => x.toString(16).padStart(2, "0")).join("");
  const R = ${REG}, no = async () => { throw new Error("no"); };
  R.registered.set("machine:test", { id: "machine:test", label: "Test machine", kind: "machine", caps: {}, writable: () => true, status: () => "online", onChange: (f) => (subs.add(f), () => subs.delete(f)),
    async list(dir) { return dir === "/" ? [...files].map(([path, t]) => ({ path, kind: "file", size: t.length, mtime_ms: 0, version: "1" })) : []; },
    async read(p) { return { bytes: enc.encode(files.get(p)), version: "1", sha256: await sha(files.get(p)) }; },
    async versions(ps) { return ps.map((path) => ({ path, version: "1" })); },
    async writeIfUnchanged(p, b) { files.set(p, dec.decode(b)); return { ok: true, version: "1", sha256: await sha(files.get(p)) }; },
    async create(path, b) { if (files.has(path)) throw Object.assign(new Error("exists"), { code: "exists" }); files.set(path, dec.decode(b)); return { path, kind: "file", size: b.length, mtime_ms: 0, version: "1" }; },
    rename: no, trash: no, mkdir: no, async unlink() {} });
  for (const f of [...R.watchers]) f();
  return true;
})()`;

const B = await browser();
const held = [];
let errors = [];
/** `blocked`: requests for it wait (held); `none`: they fail, from before the page opens. */
async function page(blocked = "", none = "") {
  const P = await B.tab();
  P.until = async (x, ms = 15000) => { const t = Date.now(); for (;;) { if (await P.ev(x).catch(() => false)) return true; if (Date.now() - t > ms) return false; await sleep(40); } };
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: WATCH });
  if (blocked) {
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Fetch.requestPaused") held.push(m.params.requestId); });
    await P.send("Fetch.enable", { patterns: [{ urlPattern: `*${blocked}*` }] });
  }
  if (none) {
    await P.send("Network.enable");
    await P.send("Network.setCacheDisabled", { cacheDisabled: true });
    await P.send("Network.setBypassServiceWorker", { bypass: true });
    await P.send("Network.setBlockedURLs", { urls: [`*${none}*`] });
  }
  /** (how the script came, should one that's blocked be there all the same) */
  P.came = () => P.ev(`performance.getEntriesByType("resource").filter((x) => x.name.includes(${JS(none)})).map((x) => [x.name, x.initiatorType, x.transferSize, x.encodedBodySize, x.workerStart, x.deliveryType])`);
  await P.navigate(`${site}/agents/?ui=next&speed=20&setup=0`);
  await P.until(`document.readyState === "complete" && !!${REG}?.registered.get("browser")`);
  P.open = async (name, doc) => {
    if (doc) await P.ev(`(async () => { await ${REG}.registered.get("browser").createByPerson(${JS("/" + name)}, new TextEncoder().encode(${JS(doc)})); return true; })()`);
    const row = `[...document.querySelectorAll("nav.side *")].find((e) => !e.children.length && e.textContent.trim() === ${JS(name)})`;
    await P.until(`!!${row}`);
    await P.ev(`(${row}.click(), true)`);
  };
  // (…and loaded: its cells are drawn a moment before the pane has it, and until then File > Download says it isn't loaded)
  P.shown = (word = "look:") => P.until(`!!${CELL}?.querySelector(".mdout")?.textContent.includes(${JS(word)}) && /^Saved/.test(document.querySelector("${SHOWN} .hnb-saved")?.textContent ?? "")`);
  P.file = async (item) => {
    const btn = `document.querySelector('${SHOWN} [data-nb="filebtn"]')`;
    await P.ev(`(${btn}.click(), true)`);
    await P.ev(`(document.getElementById(${btn}.getAttribute("aria-controls")).querySelector('[data-f="${item}"]').click(), true)`);
  };
  P.close = async () => { await P.ev(`(document.querySelector("#close").click(), true)`); return P.until(`!document.querySelector(".nb-root")`); };
  // (the next file downloaded, as a notebook)
  P.taken = async (ms = 15000) => { await P.until(`window.__dl.length > 0`, ms); const d = await P.ev(`window.__dl.shift() ?? null`); let doc = null; try { doc = JSON.parse(d.text); } catch {} return { name: d?.name, doc }; };
  P.said = (word) => P.until(`window.__said.some((t) => t.includes(${JS(word)}))`, 5000);
  P.bar = (word, ms) => P.until(`document.querySelector("#artifacts .pane-bar:not([hidden])")?.textContent.includes(${JS(word)})`, ms);
  P.press = (label) => P.ev(`(() => { const b = [...document.querySelectorAll("#artifacts .pane-bar button")].find((x) => x.textContent.startsWith(${JS(label)})); b?.click(); return !!b; })()`);
  P.paste = async () => {
    await sleep(300);
    await P.ev(`(${CELL}.querySelector(".mdout").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true })), true)`);
    await P.until(`!!${CELL}.querySelector("textarea")?.offsetParent`);
    await P.ev(`(() => { const dt = new DataTransfer(), t = ${CELL}.querySelector("textarea"); dt.items.add(new File([Uint8Array.from(atob(${JS(PNG)}), (c) => c.charCodeAt(0))], "p.png", { type: "image/png" })); t.focus(); t.dispatchEvent(new ClipboardEvent("paste", { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    return P.until(`/attachment:[0-9a-f]{24}\\.png/.test(${CELL}.querySelector("textarea").value)`);
  };
  // (a notebook as the workspace keeps it, by its name)
  P.record = (name) => P.ev(`new Promise((done) => { const r = indexedDB.open("sagebrush"); r.onsuccess = () => { const db = r.result, q = db.transaction("notebooks").objectStore("notebooks").getAll(); q.onsuccess = () => { db.close(); done(q.result.find((x) => x?.name === ${JS(name)}) ?? null); }; }; })`);
  P.picture = async (name) => { for (let i = 0; i < 100; i++) { const f = Object.values((await P.record(name))?.cells?.[0]?.attachments ?? {})[0]?.["sagebrush/file"]; if (f) return f; await sleep(50); } return null; };
  P.move = (from, to) => P.ev(`(async () => { await ${REG}.registered.get("browser").rename(${JS(from)}, ${JS(to)}); return true; })()`);
  P.over = async () => { errors.push(...P.errors); await B.send("Target.closeTarget", { targetId: P.targetId }); };
  return P;
}
const pictures = (doc) => Object.values(doc?.cells?.[0]?.attachments ?? {}).map((a) => a["image/png"]);
const ids = (doc) => (doc?.cells ?? []).map((c) => c.id).join();
const both = (doc) => ids(doc) === "m1,c1" && pictures(doc).join() === PNG && !JS(doc).includes("sagebrush/file");
const figure = (doc) => doc?.cells?.[1]?.outputs?.[0]?.data ?? {};

try {
  // ---- a pasted picture
  const P = await page();
  await P.open("pictures.ipynb", LOOK);
  ok("ND-open", await P.shown(), "the notebook is shown beside the chat");
  ok("ND-paste", await P.paste(), "a picture pasted into its Markdown cell");
  const at = await P.picture("pictures");
  await P.file("ipynb");
  const d1 = await P.taken();
  ok("ND-download", d1.name === "pictures.ipynb" && both(d1.doc), "File > Download: the .ipynb has the picture in it, as Jupyter keeps it", d1);

  // (its file gone: said; put back: in the next one)
  await P.move(at, "/away.png");
  await P.file("ipynb");
  const d2 = await P.taken();
  ok("ND-missing", ids(d2.doc) === "m1,c1" && !pictures(d2.doc).length && await P.said("Downloaded, but one picture isn't in it"), "a picture whose file is gone: the rest is downloaded, and it's said", [d2, await P.ev(`window.__said`)]);
  await P.move("/away.png", at);

  // ---- a close that can neither save nor keep a copy: what it kept, downloaded, has the picture put back since
  await P.ev(`(() => { navigator.locks.request("sagebrush-workspace", () => new Promise((r) => (window.__free = r))); return true; })()`);
  await P.until(`typeof window.__free === "function"`);
  await P.ev(`(() => { const t = document.querySelector("${SHOWN} .cell.code textarea, ${SHOWN} .cell:not(.markdown) textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await P.send("Input.insertText", { text: "  # late" });
  await sleep(700);
  await P.ev(`(document.querySelector("#close").click(), true)`);
  const stays = await P.bar("couldn't be saved or kept", 20000);
  await P.press("Download a copy");
  const d3 = await P.taken();
  ok("ND-recover", stays && d3.name === "pictures (copy).ipynb" && both(d3.doc) && /# late/.test([].concat(d3.doc.cells[1].source).join("")), "Download a copy after a failed close: the edit, and the picture as its file is now", [stays, d3]);
  await P.ev(`(window.__free(), window.__said = [], true)`);
  await P.move(at, "/away.png");
  await P.press("Download a copy");
  const d9 = await P.taken();
  ok("ND-recover-missing", ids(d9.doc) === "m1,c1" && !pictures(d9.doc).length && await P.said("Downloaded, but one picture isn't in it"), "…and with the file gone again, it says so", [d9, await P.ev(`window.__said`)]);
  await P.move("/away.png", at);
  await P.press("Try again");
  await P.until(`!document.querySelector(".nb-root")`);
  const kept = await P.record("pictures (copy)");
  ok("ND-kept", /# late/.test(kept?.cells?.[1]?.code ?? "") && both(kept), "…and the copy that Try again keeps has the picture in it", kept?.cells);

  // ---- the notebook closed while its picture is still being read
  await P.open("closing.ipynb", LOOK);
  await P.shown();
  await P.paste();
  await P.picture("closing");
  await P.ev(`new Promise((ready) => { const r = indexedDB.open("sagebrush-workspace"); r.onsuccess = () => { const db = r.result, t = db.transaction(["fileBytes", "blobs"], "readwrite"), st = t.objectStore("blobs"); let on = true; window.__read = () => (on = false); const spin = () => { if (on) st.get("none").onsuccess = spin; }; spin(); t.oncomplete = () => db.close(); ready(true); }; })`);
  await P.file("ipynb");
  const shut = await P.close(), early = await P.ev(`window.__dl.length`);
  await P.ev(`(window.__read(), true)`);
  const d4 = await P.taken();
  ok("ND-closed", shut && early === 0 && d4.name === "closing.ipynb" && both(d4.doc), "closed while Download still reads its picture: the .ipynb is the notebook as it was at the click", [shut, early, d4]);

  // ---- Save as a copy…, of a notebook whose file went to the Trash
  await P.open("moved.ipynb", LOOK);
  await P.shown();
  await P.paste();
  await P.picture("moved");
  await P.ev(`${REG}.registered.get("browser").trash("/moved.ipynb").then(() => true)`);
  const offered = await P.bar("Save as a copy", 10000);
  await P.press("Save as a copy");
  await P.bar("Saved as /moved (copy).ipynb.", 10000);
  const copy = await P.record("moved (copy)");
  ok("ND-copy", offered && both(copy), "Save as a copy…: the copy has the picture in it, not the name of another notebook's file", [offered, copy?.cells]);
  await P.close();
  await P.open("moved (copy).ipynb");
  await P.shown();
  await P.file("ipynb");
  const d5 = await P.taken();
  ok("ND-copy-download", d5.name === "moved (copy).ipynb" && both(d5.doc), "…and its own .ipynb has it", d5);
  await P.over();

  // ---- a Plotly figure with no picture yet: still loading, then drawn; here and in another place
  const Q = await page("sagebrush-plotly.js");
  await Q.ev(PLACE({ "/there.ipynb": DRAWN }));
  await Q.open("figure.ipynb", DRAWN);
  await Q.shown();
  await Q.until(`!!document.querySelector("sb-plotly-output")`);
  await Q.file("ipynb");
  await Q.close();
  const d6 = await Q.taken(20000);
  ok("ND-figure-closed", d6.name === "figure.ipynb" && both(d6.doc) && JS(figure(d6.doc)[PLOTLY]) === JS(FIGURE) && await Q.said("one figure has only its data in it"), "closed while Download waits for a Plotly figure: both cells, the figure's data, and what isn't there is said", [d6, await Q.ev(`window.__said`)]);
  await Q.open("there.ipynb");
  await Q.shown();
  const loading = await Q.until(`!!document.querySelector("sb-plotly-output")`);
  await Q.file("duplicate");
  const gone = await Q.close(), soon = await Q.ev(`window.__place.size`);
  await Q.until(`window.__place.has("/there (copy).ipynb")`, 20000);
  const c1 = JSON.parse(await Q.ev(`window.__place.get("/there (copy).ipynb") ?? "null"`));
  ok("ND-place-closed", loading && gone && soon === 1 && both(c1) && JS(figure(c1)[PLOTLY]) === JS(FIGURE), "Save a copy in another place, closed meanwhile: both cells, the picture and the figure's data", [loading, gone, soon, c1]);
  await Q.open("figure.ipynb");
  await Q.shown();
  await Q.until(`!!document.querySelector("sb-plotly-output")`);
  await Q.file("ipynb");
  await sleep(300);
  await Q.send("Fetch.disable");
  const d7 = await Q.taken(20000);
  ok("ND-figure", both(d7.doc) && /^iVBOR/.test(figure(d7.doc)["image/png"] ?? "") && JS(figure(d7.doc)[PLOTLY]) === JS(FIGURE), "a figure still being drawn is waited for: its picture is in the .ipynb beside its data", [ids(d7.doc), Object.keys(figure(d7.doc))]);
  await Q.over();

  // ---- the renderer can't be loaded
  const R = await page("", "sagebrush-plotly.js");
  await R.ev(PLACE({ "/off.ipynb": DRAWN }));
  await R.open("offline.ipynb", DRAWN);
  await R.shown();
  const refused = await R.until(`!!document.querySelector("sb-plotly-output[data-error]")`);
  await R.file("ipynb");
  const d8 = await R.taken();
  ok("ND-offline", refused && both(d8.doc) && JS(figure(d8.doc)[PLOTLY]) === JS(FIGURE) && await R.said("one figure has only its data in it"), "a figure that can't be drawn: the .ipynb is downloaded with its data, and it's said", [refused, await R.came(), d8, await R.ev(`window.__said`)]);
  await R.open("off.ipynb");
  await R.shown();
  const alsoRefused = await R.until(`document.querySelectorAll("${SHOWN} sb-plotly-output[data-error]").length === 1 && !!document.querySelector("${SHOWN} .hnb-line")?.textContent.includes("Test machine")`);
  await R.file("duplicate");
  await R.until(`window.__place.has("/off (copy).ipynb")`);
  const c2 = JSON.parse(await R.ev(`window.__place.get("/off (copy).ipynb") ?? "null"`));
  ok("ND-place-offline", alsoRefused && both(c2) && JS(figure(c2)[PLOTLY]) === JS(FIGURE), "…and so is Save a copy in another place", [alsoRefused, await R.came(), c2, await R.ev(`window.__said`)]);
  await R.over();

  // ---- not loaded: no file
  const S = await page("", "sagebrush-notebook.js");
  await S.open("unread.ipynb", LOOK);
  await S.until(`!!document.querySelector('${SHOWN} [data-nb="filebtn"]')`);
  await S.file("ipynb");
  const told = await S.said("Not downloaded: the notebook isn't loaded");
  ok("ND-unread", told && (await S.ev(`window.__dl.length`)) === 0, "a notebook that isn't loaded: no empty file, and it's said", [told, await S.ev(`[window.__dl, window.__said]`)]);
  await S.over();
  ok("ND-errors", !errors.length, "no error in the pages", errors);
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-download: ${failures} of ${n} FAILED` : `notebook-download: all ${n} passed`);
process.exit(failures ? 1 : 0);
