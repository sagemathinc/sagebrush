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
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (self === top) { window.__workers = []; window.Worker = class extends Worker { constructor(u, o) { super(u, o); window.__workers.push(String(u)); } }; window.__ports = []; window.MessageChannel = class extends MessageChannel { constructor() { super(); window.__ports.push(this.port1); } }; }` });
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
  ok("NF-gone", (await settled("/proj/out.txt", null)) === null && (await settled("/proj/moved.csv", "a,b\n1,2\n")) === "a,b\n1,2\n" && (await settled("/proj/data.csv", null)) === null, "deleted and renamed here, so it is in this browser's files", [await text("/proj/out.txt"), await text("/proj/moved.csv")]);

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

  // ---- nothing in the files is lost: what it can't read isn't written over, a rename that can't be keeps what it was
  await go();
  const esc = async () => { for (let still = 0; still < 4; ) { if (await P.ev(`!!${DLG}`)) { still = 0; await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); } else still++; await sleep(150); } };
  const kind = (path) => P.ev(`window.__pageFiles.w.stat(${J(path)}).then((e) => e?.kind ?? null)`);
  const said = (re, ms = 5000) => P.until(`${re}.test(document.body.innerText)`, ms).then(() => true, () => false);
  for (const [p, t] of [["log.txt", "old\n"], ["x.txt", "theirs"], ["w.txt", "theirs"], ["src.txt", "source"]]) await put(`/keep/${p}`, t);
  await put("/keep/sub/inside.ipynb", nb("1"));
  await put("/keep/far.ipynb", nb(`with open("log.txt", "a") as f: f.write("new\\n")`, `open("x.txt", "x").write("mine")`, `open("w.txt", "w").write("mine")`,
    `import os as o3\nopen("t.txt", "w").write("n")\no3.replace("t.txt", "log.txt")`,
    `import os as o4\nopen("n1.txt", "w").write("a")\nwith open("n1.txt", "a") as f: f.write("b")\no4.rename("n1.txt", "n2.txt")\nopen("n1.txt", "w").write("c")\nprint(open("n2.txt").read())`), "create");
  await open("/keep/far.ipynb", 5);
  await begin(0); await ask(); await press("Allow in /keep"); await idle();
  const over = await ask(3000);
  ok("NF-unread-append", (await out(0)).includes("PermissionError") && (await settled("/keep/log.txt", "?", 800)) === "old\n" && /trying to write log\.txt in \/keep.*there already/s.test(over ?? ""), "it adds to a file it can't read: refused in words and asked about, and the file is as it was", [await out(0), await text("/keep/log.txt"), over]);
  await esc();
  // (ended: it has said something. The question may come after that)
  const ended = async (i) => { await begin(i); await P.until(`!!(${cell(i)}.querySelector(".out")?.innerText.trim())`, 60000); await idle(); await ask(1500); await esc(); };
  await ended(1); await ended(2);
  ok("NF-unread-write", /Error/.test(await out(1)) && /PermissionError/.test(await out(2)) && (await settled("/keep/x.txt", "?", 800)) === "theirs" && (await text("/keep/w.txt")) === "theirs", '"x" and "w" the same: no file it can\'t read is replaced', [await out(1), await out(2), await text("/keep/x.txt"), await text("/keep/w.txt")]);
  await ended(3);
  ok("NF-unread-rename", /PermissionError/.test(await out(3)) && (await settled("/keep/t.txt", "n")) === "n" && (await text("/keep/log.txt")) === "old\n", "nor by a rename onto it", [await out(3), await text("/keep/t.txt"), await text("/keep/log.txt")]);
  await begin(4); await P.until(`!!(${cell(4)}.querySelector(".out")?.innerText.trim())`, 60000); await idle();
  const fresh = !(await P.ev(`!!${DLG}`)); await esc();
  ok("NF-unread-new", fresh && (await out(4)) === "ab" && (await settled("/keep/n2.txt", "ab")) === "ab" && (await settled("/keep/n1.txt", "c")) === "c", "a new file it makes, adds to, renames and makes again: kept, and nothing asked", [await out(4), await text("/keep/n2.txt"), await text("/keep/n1.txt")]);
  await begin(0); await ask(); await press("Allow in /keep"); await idle(); await sleep(500);
  await begin(0); await idle();
  ok("NF-unread-let", (await settled("/keep/log.txt", "old\nnew\n")) === "old\nnew\n", "let it read there: it adds to the file", [await out(0), await text("/keep/log.txt")]);
  await esc();

  await put("/keep/own.ipynb", nb(`import os\nos.rename("src.txt", "far.ipynb")\nprint("done")`, `import os as p1\nopen("src.txt", "w").write("other")\np1.remove("far.ipynb")`,
    `import os as p2\np2.makedirs("a/b")\np2.mkdir("gone")\np2.rmdir("gone")\np2.rename("a", "c")\nopen("c/f.txt", "w").write("1")\np2.rename("c", "d")\nopen("d/f.txt", "w").write("2")`, `import os as p3\np3.rmdir("sub")`, `import os as p4\np4.rename("sub", "sub2")\nprint(p4.path.isdir("sub2"))`,
    `import os as p5\np5.rename("d", "d/b/e")`, `import shutil, os as p6\np6.mkdir("tmp")\nopen("tmp/a.txt", "w").write("x")\nshutil.rmtree("tmp")\np6.makedirs("res")\nopen("res/a.txt", "w").write("x")\np6.rename("res", "res2")\nshutil.rmtree("res2")\nprint([x for x in p6.listdir() if x in ("tmp", "res", "res2")])`));
  await open("/keep/own.ipynb", 7);
  await begin(0); await ask(); await press("Allow in /keep"); await idle();
  const told = await said("/src\\.txt isn't renamed/");
  ok("NF-rename-no", told && (await settled("/keep/src.txt", "?", 800)) === "source" && (await kind("/keep/far.ipynb")) === "notebook", "a rename onto a notebook isn't kept: said, and the file is where it was", [told, await text("/keep/src.txt"), await kind("/keep/far.ipynb")]);
  await begin(1); await idle();
  ok("NF-rename-after", (await settled("/keep/src.txt", "?", 800)) === "source" && (await kind("/keep/far.ipynb")) === "notebook", "…and what Python does after, taking it for moved, neither writes over it nor deletes the notebook", [await text("/keep/src.txt"), await kind("/keep/far.ipynb")]);
  await begin(2); await idle();
  const kinds = async () => J([await kind("/keep/d"), await kind("/keep/d/b"), await text("/keep/d/f.txt"), await kind("/keep/a"), await kind("/keep/c"), await kind("/keep/gone")]);
  for (let i = 0; i < 40 && (await kinds()) !== '["folder","folder","2",null,null,null]'; i++) await sleep(100);
  ok("NF-folders", (await kinds()) === '["folder","folder","2",null,null,null]', "folders made, removed and renamed, an empty one too, are so in this browser's files", [await kinds(), await out(2)]);
  await begin(3); await idle();
  const saidSub = await said("/sub isn't deleted/");
  await begin(4); await idle();
  for (let i = 0; i < 30 && !(await kind("/keep/sub2/inside.ipynb")); i++) await sleep(100);
  ok("NF-folder-more", saidSub && (await out(4)) === "True" && (await kind("/keep/sub2/inside.ipynb")) === "notebook" && (await kind("/keep/sub")) === null, "a folder with a notebook in it isn't deleted as empty, said so, and is renamed with it", [saidSub, await out(4), await kind("/keep/sub2/inside.ipynb"), await kind("/keep/sub")]);
  await begin(5); await idle();
  ok("NF-folder-into", /OSError/.test(await out(5)) && (await kind("/keep/d/b")) === "folder" && (await text("/keep/d/f.txt")) === "2", "a folder renamed into itself: Python's error, and nothing moved", [await out(5), await kinds()]);

  const twice = [];
  for (let i = 0; i < 2; i++) { await begin(6); await idle(); await sleep(800); twice.push(await out(6)); }
  ok("NF-folder-twice", J(twice) === '["[]","[]"]' && !(await kind("/keep/tmp")) && !(await kind("/keep/res")) && !(await kind("/keep/res2")), "a folder made, written into and deleted or renamed stays so: the cell runs again", twice);

  // ---- what File's Permissions… says before the first Run holds in that run; reading taken away or given in another tab
  await put("/keep/first.ipynb", nb(`v = 1\nopen("made.txt", "w").write(open("src.txt").read())`, `print("v" in globals())`, `print(open("src.txt").read())`), "create");
  await open("/keep/first.ipynb", 3);
  await P.ev(`([...document.querySelectorAll('[data-f="permissions"]')].at(-1).click(), true)`);
  await ask(3000); await press("Allow file changes anywhere"); await sleep(100); await press("Allow reading all files"); await sleep(100); await press("Close");
  await begin(0); await sleep(300);
  await Promise.race([idle(), ask(20000)]);
  const early = !(await P.ev(`!!${DLG}`)); await esc(); await idle();
  ok("NF-before", early && (await settled("/keep/made.txt", "source")) === "source", "allowed before the first Run: it reads and writes in it, and nothing is asked", [early, await out(0), await text("/keep/made.txt")]);
  const Q = await B.tab();
  await Q.send("Page.navigate", { url: `${site}/version.json` });
  await Q.until(`location.origin === ${J(new URL(site).origin)} && document.readyState === "complete"`, 10000);
  const reads = (from, to) => Q.ev(`(() => { const r = JSON.parse(localStorage.getItem("sagebrush-grants")); let n = 0; for (const d of Object.values(r.docs)) if (${from}) { d.read = ${J(to)}; n++; } localStorage.setItem("sagebrush-grants", JSON.stringify(r)); return n; })()`);
  await P.send("Page.bringToFront");
  const cut = await reads(`d.read?.includes("/") && d.write?.includes("/")`, []);
  await sleep(1500);
  const v = await run(1); await begin(2); await idle(); await esc();
  ok("NF-tab-less", cut === 1 && v === "False" && /FileNotFoundError/.test(await out(2)), "reading taken away in another tab: it starts anew, without what it was given", [cut, v, await out(2)]);
  const gave = await reads(`d.write?.includes("/")`, ["/"]);
  await sleep(1500);
  await begin(2); await idle();
  ok("NF-tab-more", gave >= 1 && (await out(2)) === "source", "…and given there: it has the files", [gave, await out(2)]);
  await B.send("Target.closeTarget", { targetId: Q.targetId });
  await P.send("Page.bringToFront");

  // ---- a folder renamed brings nothing it can't read to where it reads, and makes nothing Python's that it didn't have
  await put("/data9/pub.txt", "public"); await put("/priv9/deep/secret.txt", "secret");
  for (const p of ["box/a.txt", "other.txt"]) await put(`/nb9/${p}`, "theirs");
  await put("/nb9/reach.ipynb", nb(`print(open("/data9/pub.txt").read())`, `import os as r1\nr1.mkdir("/priv9")\nr1.rename("/priv9", "/data9/x")`,
    `import os as r2\nr2.mkdir("/priv9")\nr2.rename("/data9", "/gone9")\nr2.rename("/priv9", "/data9")`, `import os as r3\nr3.mkdir("/priv9")\nr3.rename("/priv9", "/away9")`,
    `import os as r4\nprint([[f for f in fs] for d, _, fs in r4.walk("/") if fs])`), "create");
  await open("/nb9/reach.ipynb", 5);
  await P.ev(`([...document.querySelectorAll('[data-f="permissions"]')].at(-1).click(), true)`);
  await ask(3000); await press("Allow file changes anywhere"); await sleep(100); await press("Close");
  await begin(0); await ask(); await press("Allow in /data9"); await sleep(600);
  const pub = await run(0);
  const fresh9 = async () => { await go(); await open("/nb9/reach.ipynb", 5); await begin(4); await idle(); const x = await out(4); await esc(); return x; };
  await begin(1); const asks9 = await ask(5000); await idle(); await sleep(500); await esc();
  const in1 = [await text("/priv9/deep/secret.txt"), await kind("/data9/x")], sees1 = await fresh9();
  ok("NF-reach-into", pub === "public" && in1[0] === "secret" && in1[1] === null && /trying to move secret\.txt in \/priv9\/deep/.test(asks9 ?? "") && sees1 === "[['pub.txt']]", "a folder with a file it can't read, renamed to below one it reads: not renamed, asked about, and not read after a restart", [pub, in1, asks9, sees1]);
  await begin(2); await idle(); await sleep(800); await esc();
  const in2 = [await text("/priv9/deep/secret.txt"), await kind("/data9"), await text("/gone9/pub.txt")], sees2 = await fresh9();
  ok("NF-reach-as", in2[0] === "secret" && in2[1] === null && in2[2] === "public" && !/secret/.test(sees2), "…nor to the name of the folder it reads, that one renamed away first", [in2, sees2]);
  await begin(3); await idle();
  ok("NF-reach-out", (await settled("/away9/deep/secret.txt", "secret")) === "secret" && (await kind("/priv9")) === null && !/secret/.test(await fresh9()), "to where it doesn't read: renamed whole, with what it can't read", [await text("/away9/deep/secret.txt"), await kind("/priv9")]);
  // (as its interpreter's own messages, where a run can't wait for the page's answer, or made up)
  const says = (m) => P.ev(`(() => { const u = (t) => new TextEncoder().encode(t); window.__ports.at(-1).dispatchEvent(new MessageEvent("message", { data: ${m} })); return true; })()`);
  await says(`{ fsChanged: "/nb9/box/a.txt", data: u("mine") }`); await sleep(400); await esc();
  await says(`{ fsRename: { from: "/nb9/box", to: "/nb9/box2", changes: [["/nb9/box/a.txt", null], ["/nb9/box2/a.txt", u("mine")]], dirs: [""] } }`); await sleep(400);
  await says(`{ fsChanged: "/nb9/box2/a.txt", data: u("mine") }`); await sleep(500); await esc();
  const box = await text("/nb9/box2/a.txt");
  await says(`{ fsChanged: "/nb9/box2/a.txt", data: null }`); await sleep(500);
  ok("NF-had", box === "theirs" && (await text("/nb9/box2/a.txt")) === "theirs", "a file it can't read, moved with its folder, is still not Python's: neither written over nor deleted", [box, await text("/nb9/box2/a.txt")]);
  await says(`{ fsRename: { from: "/nb9/box2", to: "/nb9/box3", changes: [["/nb9/other.txt", u("mine")]], dirs: [""] } }`); await sleep(400);
  await says(`{ fsChanged: "/nb9/other.txt", data: u("mine") }`); await sleep(500); await esc();
  ok("NF-had-named", (await text("/nb9/other.txt")) === "theirs" && (await kind("/nb9/box3")) === null, "a rename that names a file from elsewhere does nothing, and the file is as it was", [await text("/nb9/other.txt"), await kind("/nb9/box3")]);

  // ---- a file its code made is its own only till another changes it
  await put("/pub7/p.txt", "p"); await put("/pub7/d0/x.txt", "x");
  await put("/mk/m.ipynb", nb(`with open("log.txt", "a") as f1: f1.write("mine\\n")`, `with open("gone.txt", "a") as f2: f2.write("mine\\n")`, `import os as k1\nk1.makedirs("/mk/d", exist_ok=True)\nwith open("/mk/d/f.txt", "w") as f3: f3.write("mine")`,
    `import os as k2\nk2.rename("/mk/d", "/pub7/d")`, `print(open("/pub7/p.txt").read())`, `import os as k3\nk3.remove("log.txt")`), "create");
  const edit = (path, t) => P.ev(`(async () => { const L = ${REG}, r = await L.read(${J(path)}); return (await L.writeIfUnchanged(${J(path)}, new TextEncoder().encode(${J(t)}), r.sha256)).ok; })()`);
  await open("/mk/m.ipynb", 6);
  await P.ev(`([...document.querySelectorAll('[data-f="permissions"]')].at(-1).click(), true)`);
  await ask(3000); await press("Allow file changes anywhere"); await sleep(100); await press("Close");
  await begin(4); await ask(); await press("Allow in /pub7"); await sleep(500);
  for (const i of [0, 1, 2]) { await begin(i); await idle(); await sleep(300); await esc(); }
  await begin(0); await idle(); await sleep(300);
  const own2 = [await settled("/mk/log.txt", "mine\nmine\n"), await text("/mk/gone.txt"), await text("/mk/d/f.txt")];
  await edit("/mk/log.txt", "person\n"); await edit("/mk/d/f.txt", "person");
  await says(`{ fsChanged: "/mk/log.txt", data: u("mine") }`); await sleep(500); await esc();
  const forged = await text("/mk/log.txt");
  await begin(0); await idle(); const said0 = await out(0); await sleep(400); await esc();
  await begin(5); await idle(); const said5 = await out(5); await sleep(400); await esc();
  ok("NF-made-edited", J(own2) === J(["mine\nmine\n", "mine\n", "mine"]) && forged === "person\n" && /PermissionError/.test(said0) && /PermissionError/.test(said5) && (await text("/mk/log.txt")) === "person\n", "made by its code, then changed by the person: neither added to nor deleted, and said", [own2, forged, said0, said5, await text("/mk/log.txt")]);
  await P.ev(`window.__pageFiles.w.remove("/mk/gone.txt").then(() => true)`); await put("/mk/gone.txt", "another\n"); await sleep(300);
  await begin(1); await idle(); const said1 = await out(1); await sleep(400); await esc();
  ok("NF-made-replaced", /PermissionError/.test(said1) && (await text("/mk/gone.txt")) === "another\n", "…deleted, and another put there: the same", [said1, await text("/mk/gone.txt")]);
  await begin(3); const asks3 = await ask(5000); await idle(); await sleep(400); await esc();
  ok("NF-made-moved", (await text("/mk/d/f.txt")) === "person" && (await kind("/pub7/d")) === null && /trying to move f\.txt in \/mk\/d/.test(asks3 ?? ""), "…and its folder renamed to where it reads: not renamed, and asked about", [await text("/mk/d/f.txt"), await kind("/pub7/d"), asks3]);
  await begin(0); await ask(); await press("Allow in /mk"); await idle(); await sleep(800);
  await begin(0); await idle();
  ok("NF-made-let", (await settled("/mk/log.txt", "person\nmine\n")) === "person\nmine\n", "let it read there: it adds to what the person wrote", [await out(0), await text("/mk/log.txt")]);
  await esc();

  // ---- what others changed as a cell ran: the other interpreters, and its own, have what is there, not what the code took it for
  await go();
  for (const [p, t] of [["/mv/d/x.txt", "x\n"], ["/mv/d/y.txt", "y\n"], ["/dl/start.txt", "s"], ["/lt/late.txt", "in Cloud\n"]]) await put(p, t);
  await put("/mv/looks.ipynb", nb(`print(open("/mv/d/y.txt").read())`, `with open("/mv/e/x.txt", "a") as b1: b1.write("other\\n")`, `with open("/dl/log.txt", "a") as b2: b2.write("other\\n")`, `with open("/lt/late.txt", "a") as b3: b3.write("mine\\n")`));
  await put("/mv/moves.ipynb", nb(`import os as v0, time as v1\nopen("/mv/begun.txt", "w").write("1")\nv1.sleep(4)\nv0.rename("/mv/d", "/mv/e")\nprint("renamed")`, `with open("/mv/e/new.csv", "a") as v2: v2.write("row\\n")`));
  await put("/dl/deletes.ipynb", nb(`with open("log.txt", "w") as w0: w0.write("mine\\n")`, `import os as w1, time as w2\nopen("begun.txt", "w").write("1")\nw2.sleep(4)\nw1.remove("log.txt")\nprint("removed")`), "create");
  const allow = async (path, cells = 2) => { await open(path, cells); await P.ev(`([...document.querySelectorAll('[data-f="permissions"]')].at(-1).click(), true)`); await ask(3000); await press("Allow file changes anywhere"); await sleep(100); await press("Close"); };
  await allow("/mv/looks.ipynb", 4);
  const y = await run(0);
  await allow("/mv/moves.ipynb");
  await begin(0);
  await settled("/mv/begun.txt", "1", 30000);
  await put("/mv/d/new.csv", "uploaded\n"); await edit("/mv/d/x.txt", "edited\n");
  await idle(); await settled("/mv/e/new.csv", "uploaded\n"); await sleep(500);
  const renamed = await out(0);
  await run(1);
  await open("/mv/looks.ipynb", 4); await run(1);
  ok("NF-now-moved", y === "y" && renamed === "renamed" && (await settled("/mv/e/new.csv", "uploaded\nrow\n")) === "uploaded\nrow\n" && (await settled("/mv/e/x.txt", "edited\nother\n")) === "edited\nother\n" && (await kind("/mv/d")) === null, "a folder renamed as a file came into it and another was edited: both Pythons have them as they are, and add to them", [y, renamed, await text("/mv/e/new.csv"), await text("/mv/e/x.txt"), await kind("/mv/d")]);
  await allow("/dl/deletes.ipynb");
  await run(0); await settled("/dl/log.txt", "mine\n");
  await begin(1);
  await settled("/dl/begun.txt", "1", 30000);
  await edit("/dl/log.txt", "person\n");
  await idle();
  const saidDel = await said("/log\\.txt isn't deleted/"); await esc();
  const left = await text("/dl/log.txt");
  await open("/mv/looks.ipynb", 4); await run(2);
  ok("NF-now-deleted", saidDel && left === "person\n" && (await settled("/dl/log.txt", "person\nother\n")) === "person\nother\n", "deleted by its code as the person changed it: it stays, that is said, and the others have it still", [saidDel, left, await text("/dl/log.txt")]);
  await P.ev(`(async () => { const d = await new Promise((r) => { const q = indexedDB.open("sagebrush-workspace"); q.onsuccess = () => r(q.result); }), t = d.transaction("entries", "readwrite"), s = t.objectStore("entries"), g = s.get("/lt/late.txt"); g.onsuccess = () => s.put({ ...g.result, remote: true }); await new Promise((r) => (t.oncomplete = r)); d.close(); return true; })()`);
  await run(3);
  ok("NF-now-late", (await said("/late\\.txt isn't saved in this browser: its contents haven't come/")) && (await P.ev(`window.__pageFiles.w.stat("/lt/late.txt").then((e) => e.remote === true && e.size === 9)`)), "a file whose contents are still to come from Cloud: the person's own notebook doesn't write over it either, and says so", await P.ev(`window.__pageFiles.w.stat("/lt/late.txt")`));

  // ---- a large folder renamed and made again at once: the workspace is busy with it for a while, and what is written then is kept
  await P.ev(`(async () => { const w = window.__pageFiles.w; await w.mkdir("/big/frames"); for (let i = 0; i < 1100; i += 100) await Promise.all(Array.from({ length: 100 }, (_, k) => w.create("/big/frames/" + (i + k) + ".txt", { content: new TextEncoder().encode("old") }))); return true; })()`);
  await go();
  await put("/big/again.ipynb", nb(`import os as g0\ng0.rename("/big/frames", "/big/before")\ng0.makedirs("/big/frames")\nfor i in range(3): open(f"/big/frames/{i}.txt", "w").write("new")\ng0.remove("/big/before/5.txt")\nprint(len(g0.listdir("/big/before")))`, `1`));
  await allow("/big/again.ipynb");
  // (another tab applying it, for some seconds more)
  await P.ev(`(navigator.locks.request("sagebrush-workspace-rewrite", async () => { while (!(await window.__pageFiles.w.stat("/big/before"))) await new Promise((r) => setTimeout(r, 20)); await new Promise((r) => setTimeout(r, 2500)); }), true)`);
  const many = await run(0);
  ok("NF-now-large", many === "1099" && (await settled("/big/frames/2.txt", "new", 60000)) === "new" && (await text("/big/frames/0.txt")) === "new" && (await text("/big/before/0.txt")) === "old" && (await settled("/big/before/5.txt", null, 60000)) === null && !(await said("/isn't (saved|made|renamed|deleted) in this browser/", 500)), "more than a thousand files renamed, and new ones written at the old name at once: all are kept", [many, await text("/big/frames/0.txt"), await text("/big/frames/2.txt"), await text("/big/before/0.txt"), await text("/big/before/5.txt")]);
  await esc();

  // ---- a file the person changed while a cell ran that then writes it: Python and the workspace have the same after each cell
  await go();
  const cross = { edit: ["edit", "a"], del: ["remove", "a"], ren: ["rename", "a"], delw: ["remove", "w"] };
  for (const k of Object.keys(cross)) await put(`/xc/${k}/a.txt`, "first\n");
  await put("/xc/crosses.ipynb", nb(...Object.entries(cross).flatMap(([k, [, mode]]) => [`import time as x${k}\nopen("${k}/begun.txt", "w").write("1")\nx${k}.sleep(2)\nopen("${k}/a.txt", "${mode}").write("+one\\n")\nprint("ran")`, `with open("${k}/a.txt", "a") as y${k}: y${k}.write("+two\\n")\nprint(open("${k}/a.txt").read().split())`])));
  await allow("/xc/crosses.ipynb", 8);
  for (const [i, [k, [what, mode]]] of Object.entries(cross).entries()) {
    const at = `/xc/${k}/a.txt`, one = mode === "w" ? "+one\n" : "first\n+one\n", two = one + "+two\n", W = "window.__pageFiles.w";
    await begin(2 * i);
    await settled(`/xc/${k}/begun.txt`, "1", 30000);
    if (what === "edit") await edit(at, "person\n"); else await P.ev(`${W}.${what}(${J(at)}${what === "rename" ? `, ${J(`/xc/${k}/b.txt`)}` : ""}).then(() => true)`);
    await idle();
    const first = await settled(at, one), told = what !== "edit" || (await said("/a\\.txt was changed while this notebook's code ran, and the code has written over that/"));
    const was = what !== "edit" ? "person\n" : await P.ev(`(async () => { const w = ${W}; for (const v of await w.history(${J(at)})) { const t = new TextDecoder().decode(await w.versionById(${J(at)}, v.id)); if (t === "person\\n") return t; } return null; })()`);
    await sleep(300); await esc();
    const py = await run(2 * i + 1), there = await settled(at, two), b = what === "rename" ? await text(`/xc/${k}/b.txt`) : "first\n";
    ok(`NF-crossed-${k}`, first === one && told && was === "person\n" && py === J(two.trim().split("\n")).replaceAll('"', "'").replaceAll(",", ", ") && there === two && b === "first\n", `${what} as the cell ran, then written by it, and added to by the next: the same in Python and there${what === "edit" ? ", said, and the person's text is an earlier version" : ""}`, [first, told, was, py, there, b]);
  }

  // ---- Run all: the file changes once, while the first of the cells runs, and each of them adds a line: every line is there,
  //      those of the cells that ran long after it too
  await go();
  const all4 = ["del", "ren", "edit", "nb"], RUNALL = `[...document.querySelectorAll("[data-nb=runall]")].find((b) => b.offsetParent)`, five = "0\n1\n2\n3\n4\n5\n";
  await put("/ra/other.ipynb", nb(`open("nb/a.txt", "a").write("other\\n")\nprint("added")`, "1"));
  await allow("/ra/other.ipynb");
  await run(1);
  for (const k of all4) {
    const at = `/ra/${k}/a.txt`, W = "window.__pageFiles.w", book = `/ra/${k}.ipynb`;
    await put(at, "0\n");
    await put(book, nb(`import time\nopen("${k}/begun.txt", "w").write("1")\ntime.sleep(${k === "nb" ? 4 : 1.5})\nopen("${k}/a.txt", "a").write("1\\n")`, ...[2, 3, 4, 5].map((i) => `time.sleep(0.8)\nopen("${k}/a.txt", "a").write("${i}\\n")`), `print(open("${k}/a.txt").read().split())`));
    await allow(book, 6);
    if (!(await P.ev(`(() => { const b = ${RUNALL}; b?.click(); return !!b; })()`))) throw new Error("no Run all here");
    await settled(`/ra/${k}/begun.txt`, "1", 30000);
    if (k === "edit") await edit(at, "person\n"); else if (k === "del") await P.ev(`${W}.remove(${J(at)}).then(() => true)`); else if (k === "ren") await P.ev(`${W}.rename(${J(at)}, ${J(`/ra/${k}/b.txt`)}).then(() => true)`);
    else { await open("/ra/other.ipynb", 2); await run(0); await open(book, 6); }
    await P.until(`!${ART}.querySelector(".cell.running, .cell.queued") && !!${ART}.querySelectorAll(".cell")[5].querySelector(".out")?.innerText.trim()`, 60000);
    const there = await settled(at, five), py = (await out(5)).replace(/\W+/g, " ").trim();
    ok(`NF-runall-${k}`, there === five && py === "0 1 2 3 4 5", `${{ del: "the file is deleted", ren: "the file is renamed", edit: "the person changes the file", nb: "another notebook adds to the file" }[k]} during the first of five cells that each add a line: all five are there, and in Python`, [there, py]);
    await esc();
  }

  // (a JSON file that each cell reads, changes and writes whole: never the empty one from between its open and its write)
  await put("/ra/json/j.json", "[0]");
  await put("/ra/json.ipynb", nb(`import time, json\nopen("json/begun.txt", "w").write("1")\ntime.sleep(1.5)\nL1 = json.load(open("json/j.json"))\nL1.append(1)\nwith open("json/j.json", "w") as f1: json.dump(L1, f1)`, ...[2, 3, 4, 5].map((i) => `time.sleep(0.8)\nL${i} = json.load(open("json/j.json"))\nL${i}.append(${i})\nwith open("json/j.json", "w") as f${i}: json.dump(L${i}, f${i})`)));
  await allow("/ra/json.ipynb", 5);
  if (!(await P.ev(`(() => { const b = ${RUNALL}; b?.click(); return !!b; })()`))) throw new Error("no Run all here");
  await settled("/ra/json/begun.txt", "1", 30000);
  await edit("/ra/json/j.json", '["person"]');
  await sleep(1000);
  await idle();
  await sleep(1500);
  await idle();
  const inJson = await text("/ra/json/j.json").then((t) => JSON.parse(t || "null")), stopped = (await P.ev(`${ART}.innerText`)).includes("Error");
  // (a cell may run once more, as it reads what another wrote)
  ok("NF-runall-json", Array.isArray(inJson) && [1, 2, 3, 4, 5].every((i) => inJson.includes(i)) && !stopped, "a JSON file each of five cells reads, changes and writes, the person's change during the first: none of them stops, and it has what each added", [inJson, stopped]);
  await esc();

  // ---- cells that write one file one after the other while what the first wrote still waits (another file before it takes
  //      long): the person's change, made as the first ran or once it had ended, is said, and is an earlier version; so is
  //      what the first wrote where Python then went on from the person's text
  await go();
  await P.ev(`(() => { const w = window.__pageFiles.w, slowed = new Set(); for (const m of ["create", "putFile"]) { const f = w[m]; w[m] = async function (p, ...a) { if (/slow\\.txt$/.test(p) && !slowed.has(p)) { slowed.add(p); await new Promise((r) => setTimeout(r, 4000)); } return f.call(this, p, ...a); }; } return true; })()`);
  for (const k of ["during", "after"]) {
    const at = `/wt/${k}/log.txt`, W = "window.__pageFiles.w";
    await put(at, "0\n");
    await put(`/wt/${k}.ipynb`, nb(`import time\nopen("${k}/begun.txt", "w").write("1")\ntime.sleep(${k === "during" ? 1.5 : 0})\nopen("${k}/slow.txt", "w").write("s")\nopen("${k}/log.txt", "a").write("1\\n")`, `open("${k}/log.txt", "a").write("2\\n")\nprint(open("${k}/log.txt").read().split())`));
    await allow(`/wt/${k}.ipynb`, 2);
    await begin(0);
    await settled(`/wt/${k}/begun.txt`, "1", 30000);
    if (k === "after") await idle();
    await edit(at, "person\n");
    await idle();
    const py = await run(1), waited = (await text(`/wt/${k}/slow.txt`)) === null, want = k === "during" ? "0\n1\n2\n" : "person\n2\n";
    const there = await settled(at, want, 10000), told = await said("/log\\.txt was changed while this notebook's code ran, and the code has written over that/");
    const were = await P.ev(`(async () => { const w = ${W}, r = []; for (const v of await w.history(${J(at)})) r.push(new TextDecoder().decode(await w.versionById(${J(at)}, v.id))); return r; })()`);
    ok(`NF-waiting-${k}`, waited && there === want && py === J(want.trim().split("\n")).replaceAll('"', "'").replaceAll(",", ", ") && told && were.includes("person\n") && were.includes("0\n1\n"), `the file changed ${k === "during" ? "as the first cell runs" : "once the first cell has ended"}, before what that wrote is saved, and the next writes it too: said, and both are earlier versions`, [waited, there, py, told, were]);
    await esc();
  }
  // (and deleted by a third cell while all of it waits: what the second wrote is in Trash. The rule itself, at random:
  //  web/notebook/test-page-files-random.mjs)
  {
    const at = "/wt/gone/log.txt";
    await put(at, "0\n");
    await put("/wt/gone.ipynb", nb(`import os\nopen("gone/slow.txt", "w").write("s")\nopen("gone/log.txt", "a").write("1\\n")`, `open("gone/log.txt", "a").write("2\\n")`, `os.remove("gone/log.txt")`));
    await allow("/wt/gone.ipynb", 3);
    await run(0);
    await edit(at, "person\n");
    await idle();
    await run(1);
    await run(2);
    const waited = (await text("/wt/gone/slow.txt")) === null, gone = await settled(at, null, 10000);
    const trash = () => P.ev(`(async () => { const w = window.__pageFiles.w; for (const e of await w.list("/Trash", { recursive: true })) if (e.kind === "file" && /\\/log[^/]*\\.txt$/.test(e.path)) return new TextDecoder().decode((await w.read(e.path)).content); return null; })()`);
    // (the first runs once more, as its file was changed: its line may be there again)
    let was; for (let i = 0; i < 100 && !(was = await trash())?.startsWith("person\n2\n"); i++) await sleep(100);
    ok("NF-waiting-deleted", waited && gone === null && !!was?.startsWith("person\n2\n"), "the file deleted by a third cell while what the first two wrote waits: in Trash with what the second wrote after the person's change", [waited, gone, was]);
    await esc();
  }
  // (a temporary file, and a journal beside the data, made and deleted over and over: the last of each in Trash; the file of an
  //  earlier cell: each time. Other notebooks are open, which are shown each of them)
  {
    await put("/wt/temp.ipynb", nb(`open("temp/mine.txt", "w").write("early")`, `import os, time\nos.makedirs("temp", exist_ok=True)\nfor i in range(80):\n    with open("temp/log.data", "a") as d, open("temp/data-journal", "w") as j:\n        j.write(f"j{i}"); d.write(f"{i} ")\n    os.remove("temp/data-journal")\n    with open("temp/x.tmp", "w") as f: f.write(f"x{i}")\n    os.remove("temp/x.tmp")\n    time.sleep(0.004)`, `import os, time\nfor i in range(4):\n    with open("temp/mine.txt", "w") as f: f.write(f"m{i}")\n    os.remove("temp/mine.txt")\n    time.sleep(0.02)`));
    await P.ev(`window.__pageFiles.w.mkdir("/wt/temp").then(() => true, () => true)`);
    await allow("/wt/temp.ipynb", 3);
    await run(0); await run(1); await run(2);
    const data = await settled("/wt/temp/log.data", Array.from({ length: 80 }, (_, i) => `${i} `).join(""), 15000);
    const trash = () => P.ev(`(async () => { const w = window.__pageFiles.w, r = {}; for (const e of await w.list("/Trash", { recursive: true })) { const n = /\\/(data-journal|x|mine)( \\(\\d+\\))?(\\.\\w+)?$/.exec(e.path)?.[1]; if (n) (r[n] ??= []).push(await w.read(e.path).then((x) => new TextDecoder().decode(x.content), () => "")); } for (const n in r) r[n] = [...new Set(r[n])].sort(); return JSON.stringify(r); })()`);
    const want = J({ "data-journal": ["j79"], mine: ["m0", "m1", "m2", "m3"], x: ["x79"] }), same = (t) => J(Object.fromEntries(Object.entries(JSON.parse(t)).sort())) === want;
    let was; for (let i = 0; i < 100 && !same(was = await trash()); i++) await sleep(100);
    ok("NF-temporary", same(was) && data?.endsWith("79 "), "temporary files made and deleted eighty times: the last of each is in Trash; one of an earlier cell's, four times: each", [was, data?.slice(-20)]);
    await esc();
  }
  // (deleted by the person in the very moment that what the code wrote is saved)
  {
    const at = "/wt/then/log.txt";
    await put(at, "0\n");
    await put("/wt/then.ipynb", nb(`open("then/log.txt", "a").write("1\\n")`));
    await allow("/wt/then.ipynb", 1);
    await P.ev(`(() => { const w = window.__pageFiles.w, f = w.putFile; w.putFile = async function (p, ...a) { if (p !== ${J(at)}) return f.call(this, p, ...a); w.putFile = f; const s = w.stat; w.stat = async function (q) { const e = await s.call(this, q); if (q === p) { w.stat = s; await w.remove(p); } return e; }; return f.call(this, p, ...a); }; return true; })()`);
    await run(0);
    const there = await settled(at, "0\n1\n", 10000), told = await said("/log\\.txt was deleted (or renamed )?while this notebook's code ran, and the code has written it again/"), wrong = await P.ev(`/isn't saved in this browser/.test(document.body.innerText)`);
    ok("NF-deleted-then", there === "0\n1\n" && told && !wrong, "deleted by the person as what the code wrote is being saved: there again with it, and said", [there, told, wrong]);
    await esc();
  }

  // ---- a file over the size this browser keeps: not saved (its name may be there, empty), said, and Python has it (the limit made small here)
  await go();
  await put("/ol/large.ipynb", nb(`open("large.bin", "w").write("x" * 3000)\nopen("small.txt", "w").write("small\\n")\nprint("wrote")`, `print(len(open("large.bin").read()))`));
  await allow("/ol/large.ipynb");
  await P.ev(`(() => { const w = window.__pageFiles.w; w.limits = { ...w.limits, maxFileBytes: 2000 }; return true; })()`);
  const wrote = await run(0), saidLarge = await said("/large\\.bin isn't saved in this browser: a file is at most 2000 bytes\\. It's only in Python's memory: gone when Python stops or the page is loaded again/");
  await settled("/ol/small.txt", "small\n"); await sleep(500); await esc();
  const large = await run(1);
  ok("NF-only-large", wrote === "wrote" && saidLarge && !(await text("/ol/large.bin")) && (await text("/ol/small.txt")) === "small\n" && large === "3000", "a file larger than this browser keeps: said, the others saved, and Python has it", [wrote, saidLarge, await text("/ol/large.bin"), await text("/ol/small.txt"), large]);

  // (and under the cell, not only in the notice, which is gone by the end of a long one)
  const under = (i) => P.ev(`${cell(i)}.querySelector(":scope > .nb-written")?.innerText.trim() ?? ""`), underIs = async (i, want, ms = 5000) => { let t; for (const end = Date.now() + ms; (t = await under(i)) !== want && Date.now() < end; ) await sleep(50); return t; };
  const only = "It's only in Python's memory: gone when Python stops or the page is loaded again.", largeSays = `/ol/large.bin isn't saved in this browser: a file is at most 2000 bytes. ${only}`;
  ok("NF-under", (await under(0)) === largeSays && (await under(1)) === "", "a file that wasn't saved is named under the cell that wrote it, with why; the saved one isn't; another cell's run leaves it", [await under(0), await under(1)]);
  await P.ev(`(() => { const w = window.__pageFiles.w; w.limits = { ...w.limits, maxFileBytes: 1e8 }; return true; })()`);
  const wrote2 = await run(0), bytes2 = (await settled("/ol/large.bin", "x".repeat(3000)))?.length;
  ok("NF-under-gone", wrote2 === "wrote" && bytes2 === 3000 && (await underIs(0, "")) === "", "run again and saved: nothing is said of it", [wrote2, bytes2, await under(0)]);

  // (each cell with its own `os`: one that used another's would run again by itself after that one, and rename what it names)
  // (while the cell runs, and once it's over: a second try that is saved, one deleted, one renamed, five more, two reasons)
  await put("/ut/tries.ipynb", nb(`import time\nopen("again.bin", "w").write("first")\ntime.sleep(1)\nopen("again.bin", "w").write("second")\nopen("lost.bin", "w").write("one")\ntime.sleep(7)\nprint("done")`,
    `import os as t1\nfor n in ("a.bin", "b.bin"): open(n, "w").write(n)\nt1.remove("a.bin")\nt1.rename("b.bin", "c.bin")\nprint("done")`,
    `for i in range(6): open(f"many{i}.bin", "w").write("x")\nopen("wide.txt", "w").write("x" * 3000)\nprint("done")`,
    `import os as t3\nopen("lost.bin", "w").write("one")\nt3.rename("c.bin", "d.txt")\nprint("done")`));
  await allow("/ut/tries.ipynb", 4);
  await P.ev(`(() => { const w = window.__pageFiles.w; let first = true; window.__refuse = (p) => /^\\/ut\\/.*\\.bin$/.test(p) && (!/again/.test(p) || first && !(first = false)); w.limits = { ...w.limits, maxFileBytes: 2000 };
    for (const m of ["create", "write", "putFile"]) { const f = w[m]; w[m] = function (p, ...a) { return window.__refuse(p) ? Promise.reject(new DOMException("no room", "QuotaExceededError")) : f.call(this, p, ...a); }; } return true; })()`);
  await begin(0);
  const soon = await said("/lost\\.bin isn't saved/", 30000), during = await under(0), runs = await P.ev(`${cell(0)}.classList.contains("running")`);
  await idle();
  const lostSays = `/ut/lost.bin isn't saved in this browser: no room. ${only}`, lost0 = await underIs(0, lostSays);
  ok("NF-under-long", soon && runs && during === "" && lost0 === lostSays && (await text("/ut/again.bin")) === "second", "a long cell: said under it once it's over; what a second try saved isn't named", [soon, runs, during, lost0, await text("/ut/again.bin")]);
  await run(1);
  const now1 = await underIs(1, `/ut/c.bin isn't saved in this browser: no room. ${only}`);
  ok("NF-under-now", now1 === `/ut/c.bin isn't saved in this browser: no room. ${only}`, "one it deleted again isn't named, one it renamed is, by its name now", now1);
  await run(2);
  const wide = `/ut/many0.bin, /ut/many1.bin, /ut/many2.bin and 3 more aren't saved in this browser: no room. They're only in Python's memory: gone when Python stops or the page is loaded again.\n/ut/wide.txt isn't saved in this browser: a file is at most 2000 bytes. ${only}`, six = await underIs(2, wide);
  ok("NF-under-many", six === wide, "more than four: how many; and each reason in its own line", six);
  await P.ev(`(window.__refuse = () => false, true)`);
  await run(3);
  ok("NF-under-later", (await underIs(0, "")) === "" && (await settled("/ut/lost.bin", "one")) === "one", "saved by another cell later: not said any more", [await under(0), await under(1), await under(3), await text("/ut/lost.bin")]);
  const saved = await P.ev(`${REG}.read("/ut/tries.ipynb").then((r) => new TextDecoder().decode(r.bytes))`);
  ok("NF-under-file", !/isn't saved|aren't saved/.test(saved), "none of it is in the saved notebook", saved?.slice(0, 300));
  await esc();

  // ---- what couldn't be saved is only in its Python: a rename of its folder takes it along, and nothing takes its place
  await go();
  await put("/uk/old.tmp/log.bin", "older\n");
  await put("/uk/keeps.ipynb", nb(`import os as u0\nu0.makedirs("new.tmp", exist_ok=True)\nopen("new.tmp/big.bin", "w").write("only here\\n")\nopen("new.tmp/small.txt", "w").write("small\\n")\nu0.rename("new.tmp", "new")\nprint("moved")`, `print(open("new/big.bin").read(), open("new/small.txt").read())`, `import os as u2\nopen("old.tmp/log.bin", "w").write("today's\\n")\nu2.rename("old.tmp", "old")\nprint("moved")`, `print(open("old/log.bin").read())`));
  await allow("/uk/keeps.ipynb", 4);
  // (no room for these two)
  await P.ev(`(() => { const w = window.__pageFiles.w; for (const m of ["create", "write", "putFile"]) { const f = w[m]; w[m] = function (p, ...a) { return /^\\/uk\\/.*\\.bin$/.test(p) ? Promise.reject(new DOMException("no room", "QuotaExceededError")) : f.call(this, p, ...a); }; } return true; })()`);
  const kept0 = await run(0), saidBig = await said("/big\\.bin isn't saved in this browser: no room\\. It's only in Python's memory: gone when Python stops or the page is loaded again/");
  await settled("/uk/new/small.txt", "small\n"); await sleep(500); await esc();
  const has0 = await run(1);
  ok("NF-only-new", kept0 === "moved" && saidBig && (await text("/uk/new/big.bin")) === null && /^only here\s+small$/.test(has0), "a new file that couldn't be saved, its folder renamed: said, and Python has it under the new name", [kept0, saidBig, has0]);
  ok("NF-only-under", (await under(0)) === `/uk/new/big.bin isn't saved in this browser: no room. ${only}`, "…and the cell names it by that", await under(0));
  const kept2 = await run(2), saidLog = await said("/log\\.bin isn't saved in this browser/");
  await settled("/uk/old/log.bin", "older\n"); await sleep(500); await esc();
  const has2 = await run(3);
  ok("NF-only-older", kept2 === "moved" && saidLog && (await text("/uk/old/log.bin")) === "older\n" && has2 === "today's", "one there already whose new contents couldn't be saved, its folder renamed: Python has the new ones, not the older", [kept2, saidLog, has2, await text("/uk/old/log.bin")]);

  // ---- the page goes while files are still being saved: it asks, and the notebook shows it; what
  // isn't confirmed as saved is said at the next opening. (The queue and its note alone: web/notebook/test-files-saving.mjs)
  {
    await go();
    await put("/sv/keep.ipynb", nb(`for i in range(6): open(f"k{i}.txt", "w").write(str(i))\nprint("done")`,
      // (with m0 there already it writes only the first that is missing)
      `import os as s1\nmost = 1 if s1.path.exists("m0.txt") else 4\nfor i in range(4):\n    if most and not s1.path.exists(f"m{i}.txt"):\n        open(f"m{i}.txt", "w").write(str(i))\n        most -= 1\nprint("done")`));
    await allow("/sv/keep.ipynb");
    let asked = 0, leave = false;
    const answer = (m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked++; void P.send("Page.handleJavaScriptDialog", { accept: leave }); } };
    B.handlers.add(answer);
    // (from the one after `n` more on, no change is made till it is let go)
    const hold = (n) => P.ev(`(() => { const w = window.__pageFiles.w; let c = 0; window.__held = 0; const wait = new Promise((r) => { window.__letGo = () => { c = -Infinity; r(); }; });
      const f = w.putFile; w.putFile = async function (p, ...a) { if (/^\\/sv\\/k\\d/.test(p) && ++c > ${n}) { window.__held++; await wait; } return f.call(this, p, ...a); }; return true; })()`);
    const state = () => P.ev(`[...document.querySelectorAll(".hnb-saved")].find((x) => x.offsetParent)?.textContent ?? ""`), stateIs = async (want) => { let t; for (const end = Date.now() + 5000; (t = await state()) !== want && Date.now() < end; ) await sleep(50); return t; };
    const there = async (c, k) => (await Promise.all(Array.from({ length: k }, (_, i) => text(`/sv/${c}${i}.txt`)))).map((t, i) => t === String(i));
    await hold(2);
    await begin(0); await idle(); await P.until("window.__held > 0", 15000);
    await sleep(1500); // (the notebook's own save, of the cell's output, is over by then)
    const during = await stateIs("Saving…"), loads = P.loads;
    void P.send("Page.reload").catch(() => {});
    for (let i = 0; i < 100 && !asked; i++) await sleep(50);
    await sleep(500);
    ok("NF-saving-asks", during === "Saving…" && asked === 1 && P.loads === loads, "a cell's files still being saved: shown, and a reload asks first", [during, asked, P.loads - loads]);
    // (a sign-out's own wait for what is open: it ends once they are saved, not before)
    await P.ev("(window.__flushed = false, window.__sbAccountHooks.flush().then(() => { window.__flushed = true; }), true)");
    await sleep(1000);
    const early = await P.ev("window.__flushed"), saving = await P.ev("window.__sbAccountHooks.saving()");
    await P.ev("(window.__letGo(), true)");
    const after = await stateIs("Saved");
    ok("NF-saving-stayed", after === "Saved" && (await there("k", 6)).every(Boolean), "the person stays: all are saved, and that is shown", [after, await there("k", 6)]);
    const flushed = await P.until("window.__flushed", 15000).then(() => true, () => false);
    const over = await P.ev("window.__sbAccountHooks.saving()");
    ok("NF-saving-flush", early === false && saving === true && flushed && over === false, "what waits for the open files before a sign-out waits for these too, and knows that they're being saved", [early, saving, flushed, over]);
    asked = 0;
    await go(); await open("/sv/keep.ipynb", 2); await sleep(500);
    const noted = () => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-files-saving:")).map((k) => localStorage.getItem(k))`);
    ok("NF-saving-quiet", !asked && (await under(0)) === "" && !(await noted()).length, "left once all is saved: no question, and nothing said or noted", [asked, await under(0), await noted()]);
    // (the third file of four, and the one after it, are not saved)
    await P.ev(`(() => { const w = window.__pageFiles.w, wait = new Promise(() => {}), put = w.putFile; window.__held = 0;
      w.putFile = function (p, ...a) { return p === "/sv/m2.txt" ? (window.__held++, wait) : put.call(this, p, ...a); }; return true; })()`);
    await begin(1); await idle(); await P.until("window.__held > 0", 15000); await sleep(200);
    leave = true; asked = 0;
    const was = P.loads;
    await P.send("Page.reload").catch(() => {});
    for (let i = 0; i < 400 && P.loads === was; i++) await sleep(50);
    await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
    await open("/sv/keep.ipynb", 2);
    const one = (p) => `1 file that Python wrote may not be saved here: ${p}. Run the cell again to write it again.\nOK`, two = "2 files that Python wrote may not be saved here: /sv/m2.txt, /sv/m3.txt. Run the cell again to write them again.\nOK";
    const m = await there("m", 4), under1 = await underIs(1, two);
    ok("NF-saving-said", asked === 1 && J(m) === "[true,true,false,false]" && under1 === two && (await under(0)) === "", "left all the same: what isn't saved is said under its cell, and under no other", [asked, m, under1, await under(0)]);
    await begin(1); await idle();
    const again = await underIs(1, one("/sv/m3.txt"));
    ok("NF-saving-again", again === one("/sv/m3.txt") && J(await there("m", 4)) === "[true,true,true,false]", "the cell run again, which writes one of them: the other is said still", [again, await there("m", 4)]);
    await begin(1); await idle();
    for (let i = 0; i < 100 && (await noted()).length; i++) await sleep(50);
    ok("NF-saving-all", (await under(1)) === "" && (await there("m", 4)).every(Boolean) && !(await noted()).length, "and again, which writes that: nothing is said or noted any more", [await under(1), await there("m", 4), await noted()]);
    // (Python restarted while one file is being saved and five wait: none of them is written)
    await hold(0);
    await begin(0); await idle(); await P.until("window.__held > 0", 15000); await sleep(200);
    await P.ev(`([...document.querySelectorAll("button, [role=menuitem]")].filter((x) => x.textContent.trim().startsWith("Restart interpreter")).at(-1).click(), true)`);
    await sleep(500); await P.ev("(window.__letGo(), true)"); await sleep(1000);
    const was2 = P.loads; asked = 0;
    await P.send("Page.reload").catch(() => {});
    for (let i = 0; i < 400 && P.loads === was2; i++) await sleep(50);
    await P.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
    await open("/sv/keep.ipynb", 2);
    const all6 = "6 files that Python wrote may not be saved here: /sv/k0.txt, /sv/k1.txt, /sv/k2.txt and 3 more. Run the cell again to write them again.\nOK", under0 = await underIs(0, all6);
    await P.ev(`(${cell(0)}.querySelector(":scope > .nb-written button")?.click(), true)`);
    ok("NF-saving-restart", asked === 0 && under0 === all6 && (await under(0)) === "" && !(await noted()).length, "Python restarted while files wait: those that were never saved are said at the next opening, until the person has read it", [asked, under0, await under(0), await noted()]);
    // (the Console's, whose cells have no place: as a page that is gone left it)
    await P.ev(`(() => { const w = window.__pageFiles.w; localStorage.setItem("sagebrush-files-saving:console:gone.1", JSON.stringify({ of: w.filesOf ?? "", workspace: w.identity.workspace, at: Date.now(), cells: [[null, [["/sv/c.txt", "file"]], 0]] })); return true; })()`);
    await P.ev(`([...document.querySelectorAll('[data-nb="console"]')].at(-1).click(), true)`);
    const line = () => P.ev(`document.querySelector(".sb-console:not([hidden]) .nb-written")?.innerText.trim() ?? ""`), its = "1 file that Python wrote may not be saved here: /sv/c.txt. Run what wrote it again to write it again.\nOK";
    for (let i = 0; i < 400 && (await line()) !== its; i++) await sleep(50);
    await sleep(6000);
    const stays = await line(), n1 = (await noted()).length;
    await P.ev(`(document.querySelector(".sb-console .nb-written button")?.click(), true)`);
    ok("NF-saving-console", stays === its && n1 === 1 && (await line()) === "" && !(await noted()).length, "what the Console's Python wrote is said in it, until it's read", [stays, n1, await line(), await noted()]);
    await go();
    B.handlers.delete(answer);
  }

  // ---- one notebook in two tabs, whose cell reads a file and writes it: what one's run writes doesn't rerun the other's, which
  // says that it isn't up to date
  {
    await go();
    await put("/twice/n.txt", "0");
    await put("/twice/count.ipynb", nb(`n = int(open("n.txt").read())\nopen("n.txt", "w").write(str(n + 1))\nprint("was", n)`));
    await open("/twice/count.ipynb", 1);
    await begin(0); await ask(); await press("Allow in /twice"); await idle();
    const Q = await B.tab(), first = await out(0);
    await Q.send("Page.navigate", { url: `${site}/agents/?ui=next&chat&speed=20&setup=0` });
    await Q.until(`document.readyState === "complete" && !!document.querySelector("#editor textarea, #editor .mb-block") && !!${REG}`, 40000);
    const row = (t) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(t)})`;
    if (!(await Q.until(`!!${ART}?.querySelector(".cell")`, 1500).then(() => true, () => false))) {
      await Q.until(`!!${row("twice")}`, 15000);
      if (!(await Q.until(`!!${row("count.ipynb")}`, 1500).then(() => true, () => false))) await Q.ev(`(${row("twice")}.click(), true)`);
      await Q.until(`!!${row("count.ipynb")}`, 15000);
      await Q.ev(`(${row("count.ipynb")}.click(), true)`);
      await Q.until(`!!${ART}?.querySelector(".cell")`, 20000);
    }
    await sleep(500);
    await Q.ev(`(${cell(0)}.querySelector(".runb").click(), true)`);
    await Q.until(`/was 1/.test(${cell(0)}.querySelector(".out")?.innerText ?? "")`, 60000).catch(() => {});
    await sleep(3000);
    const now = await text("/twice/n.txt"), stale = await P.until(`${cell(0)}.classList.contains("stale")`, 3000).then(() => true, () => false);
    await sleep(2000);
    ok("NF-two-tabs", first === "was 0" && now === "2" && (await text("/twice/n.txt")) === "2" && stale, "a cell that reads a file and writes it, in two tabs: run in one, it isn't run again in the other, which shows it as not up to date", { first, now, later: await text("/twice/n.txt"), stale });
    await run(0);
    ok("NF-two-tabs-again", (await settled("/twice/n.txt", "3")) === "3", "…till it's run there", await text("/twice/n.txt"));
    await B.send("Target.closeTarget", { targetId: Q.targetId });
    await P.send("Page.bringToFront");
  }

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
