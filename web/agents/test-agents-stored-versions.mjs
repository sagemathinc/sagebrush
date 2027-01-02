// ci: web-artifacts.1 order=60 runner=bun chrome
// Versions that lie in a browser as TimeTravel stores them (stored-versions.json: the rows of a Markdown file, a Python file,
// a whiteboard, a LaTeX document and a space of a host, and of a Markdown file of this browser), put in its databases before anything of those files is
// opened: each file's TimeTravel shows every one of them, in order, with its text; the next change is one more after them;
// and the stored rows stay as they were.
//   (build web/dist first: SAGEBRUSH_AGENTS=1 bun web/build.ts)
//   CHROME=google-chrome bun web/agents/test-agents-stored-versions.mjs
import "../own-home.mjs";
import "./with-gl.mjs";
import { readFileSync } from "node:fs";
import { ok, sleep, suite } from "./notebook-behind-rig.mjs";
import { on, put } from "./host-timetravel-rig.mjs";

const FILES = JSON.parse(readFileSync(new URL("stored-versions.json", import.meta.url), "utf8")), OWN = "own.md", isBoard = (n) => /\.board\.json$/.test(n), isSpace = (n) => /\.space\.json$/.test(n), isTex = (n) => /\.tex$/.test(n), HOSTS = Object.keys(FILES).filter((n) => n !== OWN);
/** The text of each version */
const TEXTS = {
  "kept.md": ["# Notes\n\nThe first line.\n", "# Notes Second.\n\nThe first line.\n", "# Notes Second. Third.\n\nThe first line.\n", "# Notes Second. Third.\n\nTheir first line.\n"],
  "kept.py": ["def f(x):\n    return x\n", "def f(x):\n    return x\n\ny = f(1)\n", "def f(x):\n    return x\n\ny = f(1)\n\nz = f(2)\n"],
  "kept.board.json": ["At first.", "And then.", "At last."],
  "kept.tex": ["Hello there.", "Hello you.", "Hello all."].map((t) => FILES["kept.tex"].text.replace("Hello all.", t)),
  "kept.space.json": ["At first.", "And then.", "At last."],
  "own.md": ["# Own\n\nWords.\n", "# Own More.\n\nWords.\n", "# Own More. And more.\n\nWords.\n"],
};
for (const n of HOSTS) put(n, FILES[n].text);
put("other.py", "a = 1\n"); put("other.board.json", FILES["kept.board.json"].text);

await suite(async (first) => {
  const A = on(first), { ev, until, seen, press } = A, J = JSON.stringify;
  await A.frameCalls();
  const pane = `document.querySelector("#artifacts .pane-host:not([hidden])")`, q = (s) => `${pane}?.querySelector(${J(s)})`, T = (s) => `${q(".tt-panel:not([hidden])")}?.querySelector(${J(s)})`;
  // (the LaTeX editor is in a frame, and so are its menu and its TimeTravel)
  const frame = `${q("iframe.tex-frame")}?.contentDocument`, F = (s) => `${frame}?.querySelector(".tt-panel:not([hidden])")?.querySelector(${J(s)})`;
  const EDIT = `location.pathname === "/frame/board/" && !/look=1/.test(location.search) && window.sagebrushEdit && !sagebrushEdit.isEnded && sagebrush.board.snapshot()?.doc?.nodes`, LOOK = `location.pathname === "/frame/board/" && /look=1/.test(location.search) && window.sagebrush?.board?.snapshot()?.doc?.nodes`;
  const wait = async (f, ms = 20000) => { for (const t = Date.now(); Date.now() - t < ms; await sleep(100)) { const r = await f().catch(() => null); if (r) return r; } return null; };
  const write = async (text) => { await wait(() => A.inFrame(EDIT, "true")); await A.inFrame(EDIT, `sagebrush.board.edit((d) => { d.nodes[0].text = ${J(text)}; }).then(() => true)`); await sleep(900); };
  /** `f` with one of the two databases open */
  const db = (n, mode, f) => ev(`new Promise((ok, no) => { const r = indexedDB.open(${J(isBoard(n) ? "sagebrush-board-history" : "sagebrush-history")}); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction("history", ${J(mode)}), s = t.objectStore("history"); let out; t.oncomplete = () => { r.result.close(); ok(out); }; t.onabort = () => no(t.error); (${f})(s, (x) => { out = x; }); }; })`);
  const rows = (n, nb) => db(n, "readonly", `(s, done) => { const a = s.getAll(IDBKeyRange.bound([${J(nb)}, ""], [${J(nb)}, "\\uffff"])); a.onsuccess = () => done(a.result.map((x) => [x.time, JSON.stringify(x.env)])); }`);

  // (another file of each kind is changed first: the databases are there, and say how this host's files are named)
  await A.openFile("other.py"); await A.type("b = 2\n"); await A.openFile("other.board.json"); await write("Changed.");
  const named = await wait(() => db("other.py", "readonly", `(s, done) => { const a = s.getAllKeys(); a.onsuccess = () => done(a.result.map(([k]) => k).find((k) => k.endsWith(":/proj/other.py")) ?? null); }`));
  const mine = `globalThis[Symbol.for('sagebrush.file-locations.v1')].registered.get('browser')`;
  const fid = await ev(`${mine}.create("/${OWN}", ${J(FILES[OWN].text)}).then(() => ${mine}.read("/${OWN}")).then((r) => r.version.split(":")[0])`);
  const nbOf = (n) => (n === OWN ? `file:${fid}:text` : named.slice(0, -"other.py".length) + n);
  for (const n in FILES) await db(n, "readwrite", `(s, done) => { for (const [time, env] of ${J(FILES[n].rows)}) s.put({ nb: ${J(nbOf(n))}, time, env }); done(true); }`);

  const ownRow = `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === "browser" && r.dataset.path === "/${OWN}")`;
  const open = async (n) => {
    if (n !== OWN) return A.openFile(n);
    if (!(await seen(`!!${ownRow}`, 2000))) await press(`[...document.querySelectorAll("#side-files-body .ft-row.ft-place")].find((r) => r.dataset.place === "browser")`);
    await until(`!!${ownRow}`, 10000); await press(ownRow); await until(`${q(".place-name")}?.textContent === "${OWN}"`, 10000);
  };
  /** The versions TimeTravel shows of the open file, the oldest first: each one's text */
  const shown = async (n, many) => {
    const t = isTex(n) ? F : T, info = () => ev(`${t(".tt-info")}?.textContent ?? ""`), count = async () => +(/ of (\d+)/.exec(await info())?.[1] ?? 0), l = [];
    if (isTex(n)) {
      const at = (s) => `${frame}?.querySelector(${J(s)})`;
      await until(`!!${at(".tex-more")} && !${at(".tex-more")}.hidden`, 40000); await press(at(".tex-more")); await until(`!!${at('[data-f="timetravel"]')}`, 5000); await press(at('[data-f="timetravel"]'));
    } else await A.travel();
    await wait(async () => (await count()) >= many, 8000); const all = await count();
    if (!isBoard(n) && !isSpace(n)) await press(t('[data-view="source"]'));
    for (let i = all; i > 0; i--) {
      await wait(async () => (await info()).startsWith(`Version ${i} of `), 5000);
      const text = isSpace(n) ? () => ev(`${T("iframe")}?.contentWindow?.space3d?.space?.nodes[0].text ?? null`) : isBoard(n) ? () => A.inFrame(LOOK, `sagebrush.board.snapshot().doc.nodes[0].text`) : () => ev(`${t(".tt-body pre")}?.textContent`);
      // (the version before is there for a moment)
      let x = null; for (const s = Date.now(); Date.now() - s < (isSpace(n) ? 15000 : 3000); await sleep(80)) { x = await text().catch(() => null); if (x !== null && x !== l[0]) break; }
      l.unshift(x);
      if (i > 1) await press(t('button[title="Older version"]'));
    }
    await press(t('button[aria-label="Close TimeTravel"]')); return l;
  };
  for (const n in FILES) {
    const want = TEXTS[n];
    await open(n); await sleep(500);
    const was = await shown(n, want.length);
    ok(`SV-${n}`, J(was) === J(want), "every stored version is there, in order, with its text", was);
    if (isBoard(n)) await write("One more.");
    // (these two are written on the host, by another program)
    else if (isSpace(n) || isTex(n)) { put(n, FILES[n].text.replace(/At last\.|Hello all\./, "One more.")); await sleep(5000); }
    else await A.type(n === "kept.py" ? "w = 0\n" : " One more.");
    const after = await shown(n, want.length + 1);
    ok(`SV-more-${n}`, after.length === want.length + 1 && J(after.slice(0, -1)) === J(want) && /One more\.|w = 0/.test(after.at(-1)), "the next change is one more after them", after);
    const now = new Map(await rows(n, nbOf(n)));
    ok(`SV-same-${n}`, FILES[n].rows.every(([time, env]) => now.has(time) && J(sorted(JSON.parse(now.get(time)))) === J(sorted(env))) && now.size === want.length + 1, "and what was stored is as it was", [...now.keys()]);
  }
});
function sorted(x) { return Array.isArray(x) ? x.map(sorted) : x && typeof x === "object" ? Object.fromEntries(Object.keys(x).sort().map((k) => [k, sorted(x[k])])) : x; }
