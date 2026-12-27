// ci: web-sync.12 order=62 chrome
// TimeTravel's slider over a long history, as a person moves it, on the built pages over two browsers of one account (the real
// /api/cloud/v1 in Miniflare): a thousand versions made in one browser of a Markdown file, a notebook, a whiteboard and a
// LaTeX file; in the other each one's TimeTravel, wherever it's shown, opens at the newest with how many there are, and
// the earlier ones come as the slider is moved to them. It stays where it was put, and the version shown is that one.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-timetravel-long.mjs     (SHOTS=folder: pictures)
import "../../workspace/tt-on-suites.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify, W = "window.__pageFiles.w", N = 1000;
const r = await rig({ account: "7e7e7e7e-0004-4a9f-8a9f-a9f1a9f1c004", built: true });
const pages = [];
for (const d of r.devices) { const tab = d.tab.bind(d); d.tab = async (...x) => { const P = await tab(...x); pages.push(P); return P; }; }
const shot = async (P, name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, `tt-long-${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.dataset.place === "browser" && x.querySelector(".ft-name")?.textContent === ${J(name)})`;
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`;
const openFile = async (P, name) => { await P.until(`!!${row(name)}`, 30000); await P.ev(`(${row(name)}.click(), true)`); await P.until(`!!${PANE} && ${PANE}.textContent.includes(${J(name)})`, 20000); };
/** On the page: a file's history made N versions long, as an editor there makes them, put where it keeps them (`board`: a
 *  whiteboard's), and those that send them told. `at`: the history's key, or how a whiteboard's begins. */
const grow = async (at, kind, doc, N) => {
  const h = await import("/sagebrush-history.js"), board = kind === "board";
  const codec = kind === "notebook" ? h.notebookCodec : h.createImmerDbCodec(board ? { primaryKeys: ["type", "page", "id"], stringCols: ["title", "text", "code", "detail", "label", "intro"] } : { primaryKeys: ["type"], stringCols: ["text"] });
  const open = indexedDB.open(board ? "sagebrush-board-history" : "sagebrush-history"), had = [], envs = [];
  open.onupgradeneeded = () => open.result.createObjectStore("history", { keyPath: ["nb", "time"] });
  const db = await new Promise((ok, no) => { open.onsuccess = () => ok(open.result); open.onerror = () => no(open.error); }), ended = (tx) => new Promise((ok, no) => { tx.oncomplete = ok; tx.onabort = () => no(tx.error); });
  const tx = db.transaction("history", "readonly"), all = tx.objectStore("history").getAll();
  await ended(tx);
  for (const row of all.result) if (row.env && (row.nb === at || (board && row.nb.startsWith(at)))) { at = row.nb; had.push(row.env); }
  const p = await new h.PatchHistory({ loadInitial: async () => ({ patches: had, hasMore: false }), append: (e) => { envs.push(JSON.parse(JSON.stringify(e))); }, subscribe: () => () => {} }, codec).init();
  let d = p.committed();
  if (!had.length) for (const x of doc) d = d.set(x);
  for (let i = had.length; i < N; i++) {
    d = kind === "text" ? d.set({ type: "text", text: doc[0].text.replace("MARK", `mark ${i}.`) }) : kind === "notebook" ? d.set({ type: "cell", id: "c1", input: `"mark ${i}."` }) : d.set({ type: "item", page: "", id: "n1", title: `mark ${i}.` });
    p.commit(d);
  }
  const put = db.transaction("history", "readwrite");
  for (const env of envs) put.objectStore("history").put({ nb: at, time: env.time, env });
  await ended(put);
  db.close();
  new BroadcastChannel("sagebrush-history").postMessage({ from: "test", id: at, env: envs.at(-1) });
  return had.length + envs.length;
};
/** The page's TimeTravel, open: at the newest; then the slider moved to the eleventh, and a step on. (A page may have kept one
 *  more itself, as it opened the file.) */
const walk = async (P, at, name) => {
  const read = async () => { const m = /Version ([\d,.]+) of ([\d,.]+)/.exec(await P.ev(at.info)), [value, max] = await P.ev(`[${at.slider}.value, ${at.slider}.max].map(Number)`); return { n: m && Number(m[1].replace(/\D/g, "")), of: m && Number(m[2].replace(/\D/g, "")), value, max, says: await P.ev(at.info), text: (await P.ev(at.body)).slice(0, 300) }; };
  const shows = (i) => P.until(`/^Version ${i} of/.test(${at.info}) && ${at.body}.includes(${J(`mark ${i - 1}.`)})`, 20000).then(() => true, () => false);
  const go = (n) => P.ev(`(${at.slider}.value = "${n}", ${at.slider}.dispatchEvent(new Event("input")), true)`);
  await P.until(`/ of 1,0/.test(${at.info}) && ${at.body}.includes("mark ${N - 1}.")`, 40000).catch(() => {});
  const first = await read();
  ok(first.of >= N && first.of <= N + 3 && first.n === first.of && first.max === first.of - 1 && first.value === first.max && first.text.includes(`mark ${N - 1}.`), `${name}: TimeTravel opens at the newest, with how many there are`, first);
  await P.ev(`(window.__said = [], new MutationObserver(() => window.__said.push(${at.info})).observe(document.body, { subtree: true, childList: true, characterData: true }), true)`);
  await go(10);
  const there = await shows(11), then = await read(), said = await P.ev("window.__said");
  await shot(P, name.replace(/\W+/g, "-"));
  ok(there && then.value === 10 && then.max === first.max && then.of === first.of, "…moved to the eleventh: it's shown, and the slider stays where it was put", [there, first, then]);
  // (this browser's own are read before a picture is drawn)
  if (!/where it was made/.test(name)) ok(said.some((x) => /^Loading earlier versions/.test(x)), "…read only then, and said so till it was there", said.slice(0, 5));
  if (at.newer) await P.ev(`(${at.newer}.click(), true)`); else await go(11);
  ok(await shows(12), "…and the next from there", await read());
};
const inPane = (s, prop) => `(${PANE}.querySelector(${J(s)})?.${prop} ?? "")`;
const TEXT_PANEL = { info: inPane(".tt-info", "textContent"), body: inPane(".tt-body", "innerText"), slider: `${PANE}.querySelector('.tt-panel input[type="range"]')`, newer: `${PANE}.querySelector('.tt-panel button[title="Newer version"]')` };
const menu = async (P, more) => { const item = `document.querySelector('[data-f="timetravel"]')`; await P.until(`!!${more} && !${more}.hidden`, 60000); await P.ev(`(${more}.click(), true)`); await P.until(`!!${item}`, 10000); await P.ev(`(${item}.click(), true)`); };
const goTo = (P, d, path) => P.send("Page.navigate", { url: r.origins[d].origin + path });

const board = async (P, d, ref) => {
  await goTo(P, d, "/board/?doc=local:" + ref);
  await P.until(`document.readyState === "complete" && !!window.sagebrush?.board?.snapshot?.().doc`, 60000);
  await P.ev(`(document.querySelector('[data-sbb="timetravel"]').click(), true)`);
  return { info: `document.querySelector('[data-sbb="ttwhen"]').textContent`, body: "document.body.innerText", slider: `document.querySelector('[data-sbb="ttslider"]')` };
};

try {
  const a = await r.tab(0), b = await r.tab(1);
  await a.until(`/^saved/.test((${PLACE}).line)`, 30000);
  const put = (p, text) => a.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`), last = `mark ${N - 1}.`;
  const tex = "\\documentclass{article}\\begin{document}\nMARK\n\\end{document}\n", md = "# Draft\n\nMARK\n";
  await put("/long.md", md.replace("MARK", last));
  await put("/long.tex", tex.replace("MARK", last));
  await a.ev(`${W}.create("/long.ipynb", { mode: "python", content: { mode: "python", cells: [{ id: "c1", code: ${J(`"${last}"`)} }] } }).then(() => true)`);
  await a.ev(`${W}.create("/long.board.json", { content: { title: "Plan", nodes: [{ id: "n1", title: ${J(last)}, x: 40, y: 40 }] } }).then(() => true)`);
  // (a whiteboard's page keeps its first version as it opens it, and by what name it does)
  const mine = await r.devices[0].tab(), ref0 = await a.ev(`${W}.stat("/long.board.json").then((e) => e.ref)`);
  await board(mine, 0, ref0);
  await mine.until(`/ of 1 /.test(document.querySelector('[data-sbb="ttwhen"]').textContent)`, 30000);
  await new Promise((r) => setTimeout(r, 500));
  await goTo(mine, 0, "/robots.txt");
  const made = async (p, id, key, kind, doc) => a.ev(`${W}.stat(${J(p)}).then((e) => (${grow})(${J(key)}.replace("ID", e.${id}), ${J(kind)}, ${J(doc)}, ${N}))`);
  const n = [await made("/long.md", "fid", "file:ID:text", "text", [{ type: "text", text: md }]), await made("/long.tex", "fid", "file:ID:text", "text", [{ type: "text", text: tex }]),
    await made("/long.ipynb", "ref", "ID", "notebook", [{ type: "settings", kernel: "python3" }, { type: "cell", id: "c1", pos: 0, input: "", cell_type: "code" }]),
    await made("/long.board.json", "ref", "board:local:ID", "board", [{ type: "doc", page: "", id: "", title: "Plan" }, { type: "item", page: "", id: "n1", title: "", x: 40, y: 40, parent: "", pos: 0 }])];
  ok(n.every((x) => x === N), `${N} versions of a Markdown file, a LaTeX file, a notebook and a whiteboard are made in one browser`, n);
  await a.until(`window.__pageFiles.mf.flush(20000).then(() => window.__pageFiles.mf.versionsWaiting()).then((l) => !!l && !l.length)`, 120000);
  // (a snapshot of each is made then, and goes with the next push of files)
  await a.until(`(async () => { const v = window.__pageFiles.mf.versions, l = await Promise.all([...await v.files()].filter(([, f]) => /long/.test(f.path)).map(([doc, f]) => v.drive.open({ ...f, doc }))); if (l.length === 4 && l.every((o) => o?.snaps.length)) return true;
    await ${W}.putFile("/more.txt", new TextEncoder().encode(String(performance.now()))); await window.__pageFiles.mf.flush(20000); return false; })()`, 60000);

  // ---- beside a chat, in the other browser
  await openFile(b, "long.md");
  await menu(b, `${PANE}.querySelector(".place-more")`);
  await walk(b, TEXT_PANEL, "a Markdown file");
  await openFile(b, "long.ipynb");
  await b.until(`!!${PANE}.querySelector(".nb-root .cell textarea")`, 40000);
  await b.ev(`([...document.querySelectorAll('[data-nb="timetravel"]')].at(-1).click(), true)`);
  await walk(b, { info: inPane(".hnb-ttinfo", "textContent"), body: `(${PANE}.querySelector(".hnb-tt .cell textarea")?.value ?? ${PANE}.querySelector(".hnb-tt .cell")?.innerText ?? "")`, slider: `${PANE}.querySelector('.hnb-tt input[type="range"]')`, newer: `${PANE}.querySelector('.hnb-tt button[title="Newer version"]')` }, "a notebook beside a chat");

  // ---- on their own pages there
  const of = (p, id) => b.ev(`${W}.stat(${J(p)}).then((e) => e.${id})`), own = await r.devices[1].tab();
  await goTo(own, 1, "/?nb=" + await of("/long.ipynb", "ref"));
  await own.until(`document.readyState === "complete" && !!window.sagebrush?.history && !!document.querySelector("#cells .cell textarea")`, 60000);
  await own.ev(`(document.querySelector("#ttbtn").click(), true)`);
  await walk(own, { info: `document.querySelector("#ttinfo").textContent`, body: `(document.querySelector("#ttview .cell textarea")?.value ?? "")`, slider: `document.querySelector("#ttslider")`, newer: `document.querySelector("#ttnext")` }, "a notebook on its own page");
  const ref = await of("/long.board.json", "ref");
  await walk(own, await board(own, 1, ref), "a whiteboard");
  await goTo(own, 1, "/?tex=" + await of("/long.tex", "fid"));
  await own.until(`document.readyState === "complete" && !!document.querySelector(".tex-more")`, 60000);
  await menu(own, `document.querySelector(".tex-more")`);
  await walk(own, { info: `(document.querySelector(".tt-info")?.textContent ?? "")`, body: `(document.querySelector(".tt-body")?.innerText ?? "")`, slider: `document.querySelector('.tt-panel input[type="range"]')`, newer: `document.querySelector('.tt-panel button[title="Newer version"]')` }, "a LaTeX file on its own page");
  // (the newest is a snapshot's: what it was made on is read for its changes)
  const press = (t) => own.ev(`([...document.querySelectorAll(".tt-panel button")].find((x) => x.title === ${J(t)} || x.textContent === ${J(t)}).click(), true)`);
  await press("✕"); await menu(own, `document.querySelector(".tex-more")`);
  await own.until(`/^Version 1,0/.test(document.querySelector(".tt-info")?.textContent ?? "")`, 20000);
  await press("Changes");
  ok(await own.until(`["mark 998.", "mark 999."].every((t) => document.querySelector(".tt-body").textContent.includes(t))`, 20000).then(() => true, () => false), "…the newest one's changes are those since the one before", await own.ev(`document.querySelector(".tt-panel").innerText`));

  // ---- where they were made: nothing but this browser's own, read from its end too, once a page has had it open
  await a.send("Page.navigate", { url: "about:blank" });
  await board(mine, 0, ref0);
  await mine.until(`/ of 1,0/.test(document.querySelector('[data-sbb="ttwhen"]').textContent)`, 30000);
  await new Promise((r) => setTimeout(r, 500));
  // (a snapshot is made as it's opened, which is what it's opened with the next time)
  await walk(mine, await board(mine, 0, ref0), "a whiteboard where it was made");
} catch (e) { for (const [i, P] of pages.entries()) await shot(P, `failed-${i}`).catch(() => {}); ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { await r.close(); }
done();
