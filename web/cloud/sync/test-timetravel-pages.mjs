// ci: web-sync.11 order=62 chrome
// TimeTravel over two browsers of one account, as a person sees it, on the built pages against the real /api/cloud/v1 in
// Miniflare: a Markdown file and a notebook in the Agents page, a whiteboard and a LaTeX file on their own pages, edited in
// one browser; each one's TimeTravel in the other has every version, says which browser made it, shows it and reverts to it.
// And: nothing of it is fetched before TimeTravel is shown; a page alone, with no Agents page open, says that the others'
// versions aren't shown; and after a sign-in as somebody else none of them is shown any more.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-timetravel-pages.mjs     (SHOTS=folder: pictures)
import "../../workspace/tt-on-suites.mjs";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify, W = "window.__pageFiles.w", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const r = await rig({ account: "7e7e7e7e-0003-4a9f-8a9f-a9f1a9f1c003", built: true });
for (const d of r.devices) { const tab = d.tab.bind(d); d.tabs = []; d.tab = async (...x) => { const P = await tab(...x); d.tabs.push(P); return P; }; }
const shot = async (P, name) => { if (!process.env.SHOTS) return; await sleep(300); writeFileSync(join(process.env.SHOTS, `tt-${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
const put = (P, p, text) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
const row = (name) => `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.dataset.place === "browser" && x.querySelector(".ft-name")?.textContent === ${J(name)})`;
const synced = (P) => P.until(`/^saved/.test((${PLACE}).line)`, 30000);
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`;
const openFile = async (P, name) => { await P.until(`!!${row(name)}`, 30000); await P.ev(`(${row(name)}.click(), true)`); await P.until(`!!${PANE} && ${PANE}.textContent.includes(${J(name)})`, 20000); };
/** The page's own words for the version shown, and which there are, gone through from the newest. */
const walk = async (P, at) => {
  const out = [];
  for (let i = 0; i < 40; i++) {
    await sleep(60);
    await P.until(`${at.info} !== "" && !/Loading/.test(${at.info})`, 10000);
    // (another browser's is read off the page: there a moment later)
    await P.until(`(() => { const t = ${at.body}; const was = window.__was; window.__was = t; return t === was; })()`, 5000).catch(() => {});
    out.push([await P.ev(at.info), await P.ev(at.body)]);
    if (await P.ev(`${at.older}.disabled`)) break;
    await P.ev(`(${at.older}.click(), true)`);
  }
  return out.reverse();
};
const count = (l) => Number(/of (\d+)/.exec(l.at(-1)?.[0] ?? "")?.[1]);
const fetched = (P) => P.ev(`performance.getEntriesByType("resource").some((x) => /sagebrush-tt[.]js/.test(x.name))`);
/** Every version of this history the other browsers are to have is in the drive: the page that syncs says so. */
const sentAll = (P) => P.until(`window.__pageFiles.mf.flush(20000).then(() => window.__pageFiles.mf.versionsWaiting()).then((l) => !!l && !l.length)`, 90000);

try {
  const a = await r.tab(0), b = await r.tab(1);
  await synced(a);

  // ---- a Markdown file, in the Agents page
  await put(a, "/draft.md", "# Draft\n\nfirst\n");
  await openFile(a, "draft.md");
  const more = `${PANE}.querySelector(".place-more")`, item = `document.querySelector('[data-f="timetravel"]')`;
  const typed = async (P, text) => {
    const turn = `[...${PANE}.querySelectorAll(".mode-toggle")].find((x) => !x.hidden && /Edit$|^View$/.test(x.textContent))`;
    await P.until(`!!${turn}`, 20000);
    await P.ev(`(/Edit/.test(${turn}.textContent) && ${turn}.click(), true)`);
    // (its last line, clicked)
    const LAST = `[...${PANE}.querySelectorAll(".me p")].filter((e) => e.checkVisibility()).at(-1)`;
    await P.until(`!!${LAST}`, 10000);
    const [x, y] = await P.ev(`(() => { const q = ${LAST}.getBoundingClientRect(); return [q.x + 20, q.y + q.height / 2]; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
    for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "End", code: "End", windowsVirtualKeyCode: 35 });
    await P.send("Input.insertText", { text });
    await sleep(900);
    await P.until(`${PANE}.querySelector(".saved")?.textContent === "Saved"`, 15000);
  };
  await typed(a, " and more");
  await typed(a, " and the rest");
  ok(!(await fetched(a)), "edited: nothing of what shows TimeTravel is fetched");
  await sentAll(a);
  await openFile(b, "draft.md");
  await b.until(`${PANE}.textContent.includes("and the rest")`, 30000);
  const T = { info: `(${PANE}.querySelector(".tt-info")?.textContent ?? "")`, body: `(${PANE}.querySelector(".tt-body")?.innerText ?? "")`, older: `${PANE}.querySelector('button[title="Older version"]')` };
  const travel = async (P) => { await P.until(`!!${more} && !${more}.hidden`, 15000); await P.ev(`(${more}.click(), true)`); await P.until(`!!${item}`, 5000); await P.ev(`(${item}.click(), true)`); await P.until(`/Version|No versions/.test(${T.info})`, 20000); };
  await travel(b);
  await b.until(`/of ([3-9])/.test(${T.info})`, 20000);
  await shot(b, "md-newest");
  let l = await walk(b, T);
  ok(["first", "first and more", "first and more and the rest"].every((t) => l.some(([, x]) => x.trim().endsWith(t))), "Markdown: every version made in one browser is in the other's TimeTravel", l);
  ok(l.some(([i]) => /Chrome on Linux/.test(i)), "…with the browser that made it", l.map(([i]) => i));
  ok(await b.ev(`[...${PANE}.querySelectorAll(".tt-panel button")].filter((x) => /Clear history/.test(x.textContent) && x.offsetParent).length === 0`), "…and no Clear history: it would clear it here alone");
  await shot(b, "md-oldest");
  await b.ev(`([...${PANE}.querySelectorAll(".tt-panel button")].find((x) => /Revert/.test(x.textContent)).click(), true)`);
  await b.until(`${W}.read("/draft.md").then((r) => new TextDecoder().decode(r.content).trim().endsWith("first"))`, 15000).then(() => ok(true, "…reverted there to one made in the other"), (e) => ok(false, "…reverted there to one made in the other", e.message));

  // ---- a notebook, in the Agents page
  await a.ev(`${W}.create("/sums.ipynb", { mode: "python", content: { mode: "python", cells: [{ id: "c1", code: "1 + 1" }] } }).then(() => true)`);
  await openFile(a, "sums.ipynb");
  const CELL = `${PANE}.querySelector(".nb-root .cell textarea")`;
  await a.until(`!!${CELL}`, 40000);
  for (const t of ["1 + 2", "1 + 2 + 3"]) {
    await a.ev(`(() => { const t = ${CELL}; t.focus(); t.value = ${J(t)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await sleep(1500);
  }
  await sentAll(a);
  await openFile(b, "sums.ipynb");
  const N = { info: `(${PANE}.querySelector(".hnb-ttinfo")?.textContent ?? "")`, body: `(${PANE}.querySelector(".hnb-tt .cell textarea")?.value ?? ${PANE}.querySelector(".hnb-tt .cell")?.innerText ?? "")`, older: `${PANE}.querySelector('.hnb-tt button[title="Older version"]')` };
  await b.until(`!!${CELL}`, 40000);
  await b.ev(`([...document.querySelectorAll('[data-nb="timetravel"]')].at(-1).click(), true)`);
  await b.until(`/of ([3-9])/.test(${N.info})`, 30000).catch(() => {});
  await shot(b, "notebook-newest");
  l = await walk(b, N);
  ok(["1 + 1", "1 + 2", "1 + 2 + 3"].every((t) => l.some(([, x]) => x.trim() === t)), "a notebook edited beside a chat: every version is in the other browser's TimeTravel", l);
  ok(l.some(([i]) => /Chrome on Linux/.test(i)), "…with the browser that made it", l.map(([i]) => i));
  await shot(b, "notebook-oldest");

  // ---- the notebook's own page, with the Agents page open and without it
  const ref = await b.ev(`${W}.stat("/sums.ipynb").then((e) => e.ref)`), n = await r.devices[1].tab();
  await n.send("Page.navigate", { url: r.origins[1].origin + "/?nb=" + ref });
  const I = { info: `document.querySelector("#ttinfo").textContent`, body: `(document.querySelector("#ttview .cell textarea")?.value ?? "")`, older: `document.querySelector("#ttprev")` };
  await n.until(`document.readyState === "complete" && !!window.sagebrush?.history && !!document.querySelector("#cells .cell textarea")`, 60000);
  await n.ev(`(document.querySelector("#ttbtn").click(), true)`);
  await n.until(`/of ([3-9])/.test(${I.info})`, 30000).catch(() => {});
  l = await walk(n, I);
  ok(["1 + 1", "1 + 2", "1 + 2 + 3"].every((t) => l.some(([, x]) => x.trim() === t)), "…and on the notebook's own page", l);
  await shot(n, "notebook-page");
  if (process.env.SHOTS) {
    const at = (width, dark) => Promise.all([n.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 1, mobile: false }), n.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] })]);
    await at(390, false); await shot(n, "notebook-page-narrow"); await at(1280, true); await shot(n, "notebook-page-dark"); await at(1280, false);
  }

  // ---- a whiteboard, on its own page
  const boardOf = async (P, d, p) => { const at = await P.ev(`${W}.stat(${J(p)}).then((e) => e?.ref)`), q = await r.devices[d].tab(); await q.send("Page.navigate", { url: r.origins[d].origin + "/board/?doc=local:" + at }); await q.until(`document.readyState === "complete" && !!window.sagebrush?.board?.snapshot?.().doc`, 60000); return q; };
  await a.ev(`${W}.create("/plan.board.json", { content: { title: "Plan", nodes: [{ id: "n1", title: "Start", x: 40, y: 40 }] } }).then(() => true)`);
  const p = await boardOf(a, 0, "/plan.board.json");
  for (const t of ["Then", "At last"]) { await p.ev(`Promise.resolve(window.sagebrush.board.edit((d) => { d.nodes[0].title = ${J(t)}; })).then(() => true)`); await sleep(1200); }
  await sentAll(a);
  await b.until(`${W}.stat("/plan.board.json").then((e) => !!e && ${W}.read("/plan.board.json")).then((r) => !!r && JSON.stringify(r.content instanceof Uint8Array ? new TextDecoder().decode(r.content) : r.content).includes("At last"), () => false)`, 30000);
  const q = await boardOf(b, 1, "/plan.board.json"), at = (s) => `document.querySelector('[data-sbb="${s}"]')`;
  await q.ev(`(${at("timetravel")}.click(), true)`);
  await q.until(`/of ([3-9])/.test(${at("ttwhen")}.textContent)`, 30000).catch(() => {});
  const titles = [];
  const max = Number(await q.ev(`${at("ttslider")}.max`));
  for (let i = max; i >= 0; i--) { await q.ev(`(${at("ttslider")}.value = "${i}", ${at("ttslider")}.dispatchEvent(new Event("input")), true)`); await sleep(400); titles.push([await q.ev(`${at("ttwhen")}.textContent`), await q.ev(`["Start", "Then", "At last"].filter((t) => document.body.innerText.includes(t)).join()`)]); }
  ok(["Start", "Then", "At last"].every((t) => titles.some(([, x]) => x === t)), "a whiteboard: every version is in the other browser's TimeTravel, and drawn", titles);
  await shot(q, "board-oldest");

  // ---- a LaTeX file, on its own page
  const texOf = async (P, d) => { const fid = await P.ev(`${W}.stat("/paper.tex").then((e) => e?.fid)`), x = await r.devices[d].tab(); await x.send("Page.navigate", { url: r.origins[d].origin + "/?tex=" + fid }); await x.until(`document.readyState === "complete" && !!document.querySelector(".tex-more")`, 60000); return x; };
  await put(a, "/paper.tex", "\\documentclass{article}\\begin{document}\nHello\n\\end{document}\n");
  const x = await texOf(a, 0), SRC = `[...document.querySelectorAll("textarea")].find((t) => t.value.includes("documentclass"))`;
  await x.until(`!!${SRC}`, 30000);
  for (const t of ["Hello world", "Hello world, again"]) { await x.ev(`(() => { const t = ${SRC}; t.focus(); t.value = t.value.replace(/Hello.*/, ${J(t)}); t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`); await sleep(1500); }
  await sentAll(a);
  await b.until(`${W}.read("/paper.tex").then((r) => new TextDecoder().decode(r.content).includes("again"), () => false)`, 30000);
  const y = await texOf(b, 1), X = { info: `(document.querySelector(".tt-info")?.textContent ?? "")`, body: `(document.querySelector(".tt-body")?.innerText ?? "")`, older: `document.querySelector('.tt-panel button[title="Older version"]')` };
  await y.ev(`(document.querySelector(".tex-more").click(), true)`);
  await y.until(`!!${item}`, 10000);
  await y.ev(`(${item}.click(), true)`);
  await y.until(`/of ([3-9])/.test(${X.info})`, 30000).catch(() => {});
  l = await walk(y, X);
  ok(["Hello\n", "Hello world\n", "Hello world, again\n"].every((t) => l.some(([, s]) => (s + "\n").includes(t))), "a LaTeX file: every version is in the other browser's TimeTravel", l);
  await shot(y, "latex-oldest");

  // ---- somebody else signed in, in another tab: the notebook's page, still open, shows this browser's own alone
  const many = count([[await n.ev(I.info)]]);
  await n.ev(`(window.__who = localStorage.getItem("sagebrush-signed-in"), localStorage.setItem("sagebrush-signed-in", "0".repeat(64)), true)`);
  ok(await n.until(`/aren't shown now/.test(${I.info}) || !document.querySelector("#ttinfo")?.checkVisibility()`, 15000).then(() => true, () => false), "signed in as somebody else: the other browsers' versions are shown no more", [many, await n.ev(I.info)]);
  await n.ev(`(localStorage.setItem("sagebrush-signed-in", window.__who), true)`);

  // ---- nobody to ask
  await b.send("Page.navigate", { url: "about:blank" });
  const alone = await r.devices[1].tab();
  await alone.send("Page.navigate", { url: r.origins[1].origin + "/?nb=" + ref });
  await alone.until(`document.readyState === "complete" && !!window.sagebrush?.history && !!document.querySelector("#cells .cell textarea")`, 60000);
  await alone.ev(`(document.querySelector("#ttbtn").click(), true)`);
  ok(await alone.until(`/Versions made in other browsers aren't shown now/.test(${I.info})`, 10000).then(() => true, () => false), "no page has My files open: said, and this browser's own versions are shown", await alone.ev(I.info));
  await shot(alone, "notebook-alone");
} catch (e) { for (const [i, d] of r.devices.entries()) for (const [j, P] of (d.tabs ?? []).entries()) await shot(P, `failed-${i}-${j}`).catch(() => {}); ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { await r.close(); }
done();
