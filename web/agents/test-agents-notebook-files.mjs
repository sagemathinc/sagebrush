// ci: web-artifacts-files.1 order=59 runner=bun chrome
// Python in a notebook beside a chat on the Agents page and this browser's files (web/notebook/page-kernel.ts), in headless
// Chrome on the built page: it reads and imports what is beside it, asks before it changes one, keeps the change, and sees
// what others change; one from elsewhere has no files until it's let; and every notebook, and the Console, runs in the
// runner's frame, never in a worker of the page itself.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-files.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname, J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, n = 0, server;
const ok = (id, c, msg, detail) => { n++; if (!c) failures++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""}`); };
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const B = await browser();
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, ART = `[...${PANE}?.querySelectorAll(".nb-root") ?? []].find((x) => x.offsetParent && x.querySelector(".cell"))`;
const REG = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
const nb = (...codes) => J({ cells: codes.map((code, i) => ({ cell_type: "code", id: `c${i}`, metadata: {}, execution_count: null, outputs: [], source: [code] })), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, nbformat: 4, nbformat_minor: 5 });

try {
  const P = await B.tab();
  // (the workers the page itself starts, and the runner's frames)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (self === top) { window.__workers = []; window.Worker = class extends Worker { constructor(u, o) { super(u, o); window.__workers.push(String(u)); } }; }` });
  const go = async () => {
    await P.send("Page.navigate", { url: `${site}/agents/?ui=next&chat&speed=20&setup=0` });
    await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
  };
  await go();
  const put = (path, text, who = "createByPerson") => P.ev(`${REG}.${who}(${J(path)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  const text = (path) => P.ev(`${REG}.read(${J(path)}).then((r) => new TextDecoder().decode(r.bytes), () => null)`);
  const settled = async (path, want, ms = 5000) => { let t; for (const end = Date.now() + ms; (t = await text(path)) !== want && Date.now() < end; ) await sleep(50); return t; };
  const open = async (path, cells) => {
    const name = path.split("/").pop(), row = (t) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(t)})`;
    const dir = path.split("/").slice(1, -1);
    for (const d of dir) { await P.until(`!!${row(d)}`, 15000); if (!(await P.until(`!!${row(name)}`, 1500).then(() => true, () => false))) await P.ev(`(${row(d)}.click(), true)`); }
    await P.until(`!!${row(name)}`, 15000);
    await P.ev(`(${row(name)}.click(), true)`);
    await P.until(`!!${PANE} && ${ART}?.querySelectorAll(".cell").length === ${cells}`, 20000);
    await sleep(300);
  };
  const DLG = `document.querySelector("dialog.nb-ask[open]")`, ask = (ms = 15000) => P.until(`!!${DLG}`, ms).then(() => P.ev(`${DLG}.innerText`), () => null);
  const cell = (i) => `${ART}.querySelectorAll(".cell")[${i}]`;
  const begin = (i) => P.ev(`(${cell(i)}.querySelector(".runb").click(), true)`);
  const idle = (ms = 60000) => P.until(`!${ART}.querySelector(".cell.running, .cell.queued")`, ms);
  const out = (i) => P.ev(`${cell(i)}.querySelector(".out")?.innerText.trim() ?? ""`);
  const run = async (i) => { await begin(i); await sleep(60); await idle(); return out(i); };
  /** a real press of a question's button, as a mouse makes it */
  const press = async (label, wait = 650) => {
    if (wait) await sleep(wait);
    const r = await P.ev(`(() => { const b = [...${DLG}.querySelectorAll("button")].find((x) => x.textContent === ${J(label)}); if (!b) return null; const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
    if (!r) return false;
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: r[0], y: r[1], button: "left", clickCount: 1 });
    return true;
  };

  await put("/proj/data.csv", "a,b\n1,2\n");
  await put("/proj/helper.py", "def twice(x):\n    return 2 * x\n");
  await put("/proj/mine.ipynb", nb(
    `import os\nprint(os.getcwd(), open("data.csv").read().split())`,
    `import helper\nprint(helper.twice(21))`,
    `kept = 5\nwith open("out.txt", "w") as f: f.write("made here")\nprint("kept", kept)`,
    `import os as o\no.remove("out.txt")\no.rename("data.csv", "moved.csv")\nprint(sorted(o.listdir()))`,
    `print(open("moved.csv").read())`,
    `open("/top.txt", "w").write("x")`,
    `open("/other/a.txt", "w").write("x")`,
  ));
  await put("/other/seen.txt", "seen");
  await open("/proj/mine.ipynb", 7);
  await sleep(500);
  const before = await P.ev(`({ workers: window.__workers.filter((u) => /sagebrush-worker/.test(u)), frames: document.querySelectorAll('iframe[src*="runner/"]').length })`);
  ok("NF-open", !before.workers.length && !before.frames, "a notebook only opened starts no interpreter", before);

  const a = await run(0);
  ok("NF-read", a === "/proj ['a,b', '1,2']", "it reads the file beside it, and works in its folder", a);
  ok("NF-frame", (await P.ev(`document.querySelectorAll('iframe[src*="runner/"][sandbox="allow-scripts"]').length`)) === 1, "its Python runs in the runner's frame");
  const h = await run(1);
  ok("NF-import", h === "42", "it imports the module beside it", h);

  // ---- a change is asked about while the cell waits
  await begin(2);
  const q = await ask();
  ok("NF-ask", /trying to save out\.txt in \/proj/.test(q ?? "") && /Don't allow/.test(q) && /Allow once/.test(q) && /Allow in \/proj/.test(q) && (await text("/proj/out.txt")) === null, "a file written: asked first, by its name and folder, nothing made yet", q);
  await P.ev(`([...${DLG}.querySelectorAll("button")].at(-1).click(), true)`);
  await press("Allow in /proj", 0);
  ok("NF-early", !!(await P.ev(`!!${DLG}`)), "a press the page's own code makes, or one made at once, answers nothing");
  await press("Allow in /proj");
  await idle();
  ok("NF-allow", (await out(2)) === "kept 5" && (await settled("/proj/out.txt", "made here")) === "made here", "allowed: the same run goes on, and the file is there", [await out(2), await text("/proj/out.txt")]);
  const m = await run(3);
  ok("NF-more", !(await P.ev(`!!${DLG}`)) && m === "['helper.py', 'moved.csv']", "in that folder nothing more is asked", m);
  ok("NF-gone", (await settled("/proj/out.txt", null)) === null && (await settled("/proj/moved.csv", "a,b\n1,2\n")) === "a,b\n1,2\n" && (await text("/proj/data.csv")) === null, "deleted and renamed here, so it is in this browser's files", [await text("/proj/out.txt"), await text("/proj/moved.csv")]);

  // ---- what others change
  await P.ev(`(async () => { const L = ${REG}, r = await L.read("/proj/moved.csv"); return L.writeIfUnchanged("/proj/moved.csv", new TextEncoder().encode("changed outside"), r.sha256); })()`);
  await sleep(600);
  const c = await run(4);
  ok("NF-outside", c === "changed outside", "a file changed elsewhere is so for a running interpreter too", c);

  // ---- the top folder, and no
  await begin(5);
  const top = await ask();
  ok("NF-top", /at the top of this browser's files/.test(top ?? "") && !/Allow in/.test(top), "a file at the top: only by File's Permissions", top);
  await press("Don't allow"); await idle();
  ok("NF-top-no", /PermissionError/.test(await out(5)) && (await text("/top.txt")) === null, "not allowed: the cell says so, and nothing is made", await out(5));
  await begin(6); await ask(); await press("Don't allow"); await idle();
  await begin(6); await sleep(300); await idle();
  ok("NF-no", !(await P.ev(`!!${DLG}`)) && /PermissionError/.test(await out(6)) && (await text("/other/a.txt")) === null, "…and it isn't asked again", await out(6));

  // ---- the same record as the notebook page's, and kept
  const rec = await P.ev(`(() => { const r = JSON.parse(localStorage.getItem("sagebrush-grants")); return Object.values(r.docs).map((d) => d.write); })()`);
  ok("NF-record", J(rec) === '[["/proj"]]', "what is allowed is in the notebook page's own record", rec);
  await P.ev(`([...document.querySelectorAll('[data-f="permissions"]')].at(-1).click(), true)`);
  const perms = await ask(3000);
  ok("NF-permissions", /change files only in \/proj/.test(perms ?? "") && /can read this browser's files/.test(perms), "File's Permissions says what it may do", perms);
  await press("Allow file changes anywhere"); await sleep(100); await press("Close");
  const t2 = await run(5);
  ok("NF-widened", (await settled("/top.txt", "x")) === "x", "allowed anywhere there: from the next run on", [t2, await text("/top.txt")]);

  // ---- one that came from elsewhere
  await put("/proj/theirs.ipynb", nb(`import os\nprint(os.path.exists("moved.csv"), os.listdir())`, `print(open("moved.csv").read())`, `print(open("never.csv").read())`, `print(open("../other/seen.txt").read())`), "create");
  await open("/proj/theirs.ipynb", 4);
  await begin(2); await idle(); await sleep(500);
  ok("NF-none", /FileNotFoundError/.test(await out(2)) && !(await P.ev(`!!${DLG}`)), "from elsewhere: a file that isn't there is asked about by nobody", await out(2));
  await begin(0);
  const r = await ask(); await idle();
  ok("NF-elsewhere", /trying to read moved\.csv in \/proj/.test(r ?? "") && (await out(0)) === "False []", "it has none of the files, and what it looked for is asked about", [r, await out(0)]);
  await press("Allow in /proj"); await sleep(500);
  const e1 = await run(1);
  ok("NF-let", e1 === "changed outside", "let: it reads what is in that folder", e1);

  await begin(3);
  const up = await ask(); await idle();
  ok("NF-up", /trying to read seen\.txt in \/other/.test(up ?? "") && /FileNotFoundError/.test(await out(3)), "…and nothing outside it, nor by ..: that is asked about anew", [up, await out(3)]);
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await P.until(`!${DLG}`, 3000);
  await put("/proj/theirs2.ipynb", nb(`import helper as his`, `import os as o2\nprint(o2.listdir("/"), o2.listdir("/other") if o2.path.isdir("/other") else "none")`, `import glob\nprint(glob.glob("*"))`), "create");
  await open("/proj/theirs2.ipynb", 3);
  await begin(2);
  const list = await ask(); await idle();
  ok("NF-list", /trying to read what is in \/proj/.test(list ?? "") && (await out(2)) === "[]", "a folder it lists is empty, and asked about", [list, await out(2)]);
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  await P.until(`!${DLG}`, 3000);
  await begin(0);
  const imp = await ask(); await idle();
  ok("NF-import-elsewhere", /trying to read helper\.py in \/proj/.test(imp ?? "") && /ModuleNotFoundError/.test(await out(0)), "a module beside it that it imports: the same", [imp, await out(0)]);
  await press("Don't allow");
  await begin(1); await sleep(300); await idle(); await sleep(400);
  ok("NF-no-reads", !(await P.ev(`!!${DLG}`)) && (await out(1)) === "['proj'] none", "not allowed: no file, no name, and it isn't asked again, whatever it tries", await out(1));

  // ---- it stays one from elsewhere: changed here, copied, renamed
  await P.ev(`(() => { const t = ${cell(2)}.querySelector("textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`);
  await P.send("Input.insertText", { text: "\nprint(1)" });
  await sleep(700);
  await P.until(`${PANE}.querySelector(".hnb-saved")?.textContent.startsWith("Saved")`, 10000);
  await P.ev(`${REG}.copy("/proj/theirs2.ipynb", "/proj/theirs2 (copy).ipynb").then(() => true)`); // (Files' own)
  const made = (p) => P.ev(`window.__pageFiles.w.stat(${J(p)}).then((e) => e?.made ?? null)`);
  const copies = () => P.ev(`window.__pageFiles.w.list("/proj").then((l) => l.map((e) => e.path).filter((p) => /theirs2.*cop/i.test(p)))`);
  let copy = [];
  for (let i = 0; i < 50 && !(copy = await copies()).length; i++) await sleep(100);
  await P.ev(`window.__pageFiles.w.rename("/proj/theirs2.ipynb", "/proj/called mine.ipynb").then(() => true)`);
  const marks = [await made("/proj/mine.ipynb"), await made("/proj/called mine.ipynb"), await made(copy[0] ?? "/proj")];
  ok("NF-mark", copy.length === 1 && marks[0] !== "elsewhere" && marks[1] === "elsewhere" && marks[2] === "elsewhere", "changed, renamed and copied here, it's still one from elsewhere, and so is its copy", [copy, marks]);
  const held = await P.ev(`document.querySelectorAll('iframe[src*="runner/"]').length`);
  await put("/proj/eager.ipynb", J({ ...JSON.parse(nb(`open("/proj/ran.txt", "w").write("x")`, `1`, `2`, `3`, `4`)), metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" }, autorun: true, run: "all", sagebrush: { autorun: true, budget: 1e9, run: true } } }), "create");
  await open("/proj/eager.ipynb", 5);
  await sleep(1000);
  ok("NF-opened", (await P.ev(`document.querySelectorAll('iframe[src*="runner/"]').length`)) === held && (await text("/proj/ran.txt")) === null, "one that asks to be run is only opened");

  // ---- the frame: no network, and nothing of this site's storage
  const frames = (await B.send("Target.getTargets", { filter: [{}] })).targetInfos.filter((t) => t.type === "iframe" && /runner\//.test(t.url));
  const inside = async () => {
    const code = `(async () => { const t = async (f) => { try { await f(); return "reached"; } catch (e) { return e.name; } }; return JSON.stringify({ origin: self.origin, net: await t(() => fetch(${J(site)} + "/version.json")), far: await t(() => fetch("https://example.org/", { mode: "no-cors" })), local: await t(() => localStorage.length), idb: await t(() => new Promise((r, no) => { const q = indexedDB.open("sagebrush"); q.onsuccess = r; q.onerror = () => no(q.error); })), page: await t(() => parent.document.body) }); })()`;
    if (frames.length) {
      const { sessionId } = await B.send("Target.attachToTarget", { targetId: frames[0].targetId, flatten: true });
      return JSON.parse((await B.send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true }, sessionId)).result.value);
    }
    const tree = (await P.send("Page.getFrameTree")).frameTree.childFrames.find((f) => /runner\//.test(f.frame.url));
    const { executionContextId } = await P.send("Page.createIsolatedWorld", { frameId: tree.frame.id });
    return JSON.parse((await P.send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: true, contextId: executionContextId })).result.value);
  };
  const s = await inside();
  ok("NF-frame-shut", s.origin === "null" && s.net === "TypeError" && s.far === "TypeError" && s.local === "SecurityError" && s.idb !== "reached" && s.page === "SecurityError", "the frame reaches no network, none of this site's storage, and not the page", s);
  const py = await P.ev(`[...document.querySelectorAll('iframe[src*="runner/"]')].every((f) => f.getAttribute("sandbox") === "allow-scripts")`);
  ok("NF-frame-sandbox", py, "every one of them is sandboxed, scripts alone allowed");

  // ---- one whose entry doesn't say who made it, as one that came by sync
  const unmark = (path) => P.ev(`(async () => { let had = 0; for (const { name } of await indexedDB.databases()) { const d = await new Promise((r, n) => { const q = indexedDB.open(name); q.onsuccess = () => r(q.result); q.onerror = () => n(q.error); }); if (d.objectStoreNames.contains("entries")) await new Promise((r) => { const tx = d.transaction("entries", "readwrite"), st = tx.objectStore("entries"), g = st.get(${J(path)}); g.onsuccess = () => { if (g.result) { had++; delete g.result.made; st.put(g.result); } }; tx.oncomplete = r; tx.onabort = r; }); d.close(); } return had; })()`);
  await put("/proj/synced.ipynb", nb(`print(open("moved.csv").read())`, `2`));
  const had = await unmark("/proj/synced.ipynb");
  await open("/proj/synced.ipynb", 2);
  await begin(0);
  const un0 = await ask(); await idle();
  ok("NF-unmarked", had === 1 && (await made("/proj/synced.ipynb")) === null && /trying to read moved\.csv in \/proj/.test(un0 ?? "") && /FileNotFoundError/.test(await out(0)), "its entry doesn't say who made it: asked first too", [had, un0, await out(0)]);
  await press("Don't allow");

  // ---- a notebook of another place, and the Console
  await P.ev(`(() => { const bytes = new TextEncoder().encode(${J(nb("print(6 * 7)"))}), subs = new Set();
    const loc = { id: "machine:test", label: "Test machine", kind: "machine", caps: {}, place: { name: "testbox" }, writable: () => true, status: () => "online", onChange: (f) => (subs.add(f), () => subs.delete(f)),
      async list(d) { return d === "/" ? [{ path: "/far.ipynb", kind: "file", size: bytes.length, mtime_ms: 0, version: "1" }] : []; }, async read() { return { bytes: bytes.slice(), version: "1", sha256: "0".repeat(64) }; },
      async versions(ps) { return ps.map((p) => ({ path: p, version: "1" })); }, async writeIfUnchanged() { return { ok: true, version: "1", sha256: "0".repeat(64) }; } };
    const R = globalThis[Symbol.for("sagebrush.file-locations.v1")]; R.registered.set(loc.id, loc); for (const f of [...R.watchers]) f(); return true; })()`);
  await open("/far.ipynb", 1);
  const far = await run(0);
  ok("NF-place", far === "42", "a notebook of another place runs", far);
  await P.ev(`([...document.querySelectorAll('[data-nb="console"]')].at(-1).click(), true)`);
  const con = await P.until(`document.querySelectorAll('iframe[src*="runner/"]').length === 6`, 20000).then(() => true, () => false);
  const workers = await P.ev(`window.__workers.filter((u) => /sagebrush-worker/.test(u))`);
  ok("NF-sealed", con && !workers.length, "each notebook and the Console in a runner's frame, none in a worker of the page", { con, frames: await P.ev(`document.querySelectorAll('iframe[src*="runner/"]').length`), workers });
  ok("NF-errors", !P.errors.length, "no error in the page", P.errors);

  // ---- where the frame can't start (the tests' own switch): one from elsewhere runs only once the person says so
  await P.send("Page.navigate", { url: `${site}/agents/?ui=next&chat&speed=20&setup=0&runner=0` });
  await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
  await open("/proj/theirs.ipynb", 4);
  await begin(1);
  const un = await ask();
  ok("NF-unsafe", /can't run "theirs\.ipynb" safely/.test(un ?? "") && !(await P.ev(`window.__workers.some((u) => /sagebrush-worker/.test(u))`)), "no frame: one from elsewhere is asked about, not run in the page", un);
  await press("Don't run it"); await idle();
  ok("NF-unsafe-no", !(await P.ev(`window.__workers.some((u) => /sagebrush-worker/.test(u))`)) && /can't start the sealed frame/.test(await out(1)), "…no: it isn't, and it says why", await out(1));
  await open("/proj/synced.ipynb", 2);
  await begin(0);
  const un2 = await ask();
  ok("NF-unsafe-unmarked", /can't run "synced\.ipynb" safely/.test(un2 ?? "") && !(await P.ev(`window.__workers.some((u) => /sagebrush-worker/.test(u))`)), "nor one whose entry doesn't say who made it", un2);
  await press("Don't run it"); await idle();
  await open("/proj/mine.ipynb", 7);
  const own = await run(4);
  ok("NF-own", own === "changed outside", "the person's own runs all the same", own);

  // ---- where the frame can't be had, as without a network: the first run finds that out, and isn't lost
  B.handlers.add((m) => { if (m.method === "Fetch.requestPaused" && m.sessionId === P.sessionId) void P.send("Fetch.failRequest", { requestId: m.params.requestId, errorReason: "InternetDisconnected" }); });
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*/runner/*" }] });
  await go();
  await open("/proj/theirs.ipynb", 4);
  await begin(1);
  const off = await ask();
  ok("NF-away", /can't run "theirs\.ipynb" safely/.test(off ?? "") && !(await P.ev(`window.__workers.some((u) => /sagebrush-worker/.test(u))`)), "the frame can't be had: one from elsewhere is asked about at its first run, and hasn't run", off);
  await press("Don't run it"); await idle();
  ok("NF-away-no", !(await P.ev(`window.__workers.some((u) => /sagebrush-worker/.test(u))`)) && /can't start the sealed frame/.test(await out(1)), "…no: it isn't", await out(1));
  await go();
  await open("/proj/mine.ipynb", 7);
  const away = await run(4);
  ok("NF-away-own", away === "changed outside", "the person's own runs at its first run, once", away);
  await P.send("Fetch.disable");
  await P.ev(`(dispatchEvent(new Event("online")), true)`);
  await open("/proj/theirs.ipynb", 4);
  await begin(1);
  ok("NF-back", await P.until(`document.querySelectorAll('iframe[src*="runner/"]').length === 1`, 15000).then(() => true, () => false) && !/safely/.test(await P.ev(`${DLG}?.innerText ?? ""`)), "a network again: the next one runs in the frame", await P.ev(`${DLG}?.innerText ?? ""`));

  // ---- a finger: down and up on the button counts; not one from before the question could be read, nor one that slid off it
  await P.send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await go();
  const at = (label) => P.ev(`(() => { const r = [...${DLG}.querySelectorAll("button")].find((x) => x.textContent === ${J(label)}).getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  const touch = (type, p) => P.send("Input.dispatchTouchEvent", { type, touchPoints: p ? [p] : [] });
  const there = () => P.ev(`!!${DLG}`);
  for (const [i, label] of ["Don't allow", "Allow once", "Allow in /touch"].entries()) {
    const file = `/touch/made${i}.txt`;
    await put(`/touch/t${i}.ipynb`, nb(`try:\n    open(${J(file)}, "w").write("x"); print("made")\nexcept PermissionError: print("refused")`));
    await open(`/touch/t${i}.ipynb`, 1);
    await begin(0);
    const q = await ask();
    if (!i) {
      let p = await at(label);
      await touch("touchStart", p); await touch("touchEnd");
      const early = await there();
      await sleep(700);
      await touch("touchStart", p); await touch("touchMove", { x: p.x, y: p.y + 150 }); await touch("touchEnd");
      await sleep(400);
      ok("NF-touch-not", early && await there(), "a finger down as the question comes, or slid off the button: nothing is answered", [early, await there()]);
    } else await sleep(700);
    const p = await at(label).catch(() => null);
    if (p) { await touch("touchStart", p); await sleep(60); await touch("touchEnd"); }
    const gone = await P.until(`!${DLG}`, 3000).then(() => true, () => false);
    if (!gone) await press("Don't allow", 0);
    await idle();
    ok(`NF-touch-${i}`, /made\d\.txt/.test(q ?? "") && gone && (await out(0)) === (i ? "made" : "refused") && (await settled(file, i ? "x" : null)) === (i ? "x" : null), `"${label}" with a finger: answered`, [q, gone, await out(0), await text(file)]);
  }
} catch (e) {
  ok("NF-run", false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally { await B.close(); server?.kill(); }
console.log(failures ? `notebook-files: ${failures} of ${n} FAILED` : `notebook-files: all ${n} passed`);
process.exit(failures ? 1 : 0);
