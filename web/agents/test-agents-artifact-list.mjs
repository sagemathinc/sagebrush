// ci: web-artifacts.1 order=102 runner=bun chrome
// "Artifacts in this chat" (page/art-list.ts), with the scripted demo agent: a file pinned comes first; one archived goes
// behind a line, which says when the agent has written it again, and comes back; several at once by "Select"; two of one name
// say where they are; the header counts what's listed. Kept in this browser over a reload.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-artifact-list.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 800) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const js = JSON.stringify;

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`, page = `${site}/agents/?ui=next&speed=20&chat`;
const B = await browser();
try {
  const P = await B.tab(), D = "dialog.arts-dlg[open]";
  const seen = (e, ms = 6000) => P.until(e, ms).then(() => true, () => false);
  const shot = async (name) => { if (!process.env.SHOTS) return; const { data } = await P.send("Page.captureScreenshot", { format: "png" }); (await import("node:fs")).writeFileSync(join(process.env.SHOTS, `artifact-list-${name}.png`), Buffer.from(data, "base64")); };
  const rows = () => P.ev(`[...document.querySelectorAll(${js(`${D} .arts-item`)})].map((b) => b.dataset.art).join()`);
  const row = (id) => `[...document.querySelectorAll(${js(`${D} .arts-row`)})].find((r) => r.querySelector(".arts-item").dataset.art === ${js(id)})`;
  const press = (e) => P.ev(`(${e}.click(), true)`), named = (within, label) => `[...document.querySelectorAll(${js(`${D} ${within}`)})].find((b) => b.textContent === ${js(label)})`;
  const pick = async (id, label) => { await press(id ? `${row(id)}.querySelector(".arts-more")` : `document.querySelector(${js(`${D} .arts-h .arts-more`)})`); await press(named(".tmenu button", label)); };
  const count = () => P.ev(`document.querySelector("#arts-top").textContent.replace(/\\D/g, "")`), open = async () => { await press(`document.querySelector("#arts-top")`); return seen(`!!document.querySelector(${js(D)})`); };
  const focus = () => P.ev(`document.activeElement.closest(".arts-row")?.querySelector(".arts-item").dataset.art ?? document.activeElement.className`);
  const ask = async (prompt, id) => {
    const turns = await P.ev(`document.querySelectorAll("#log .turn").length`);
    await P.draft(prompt); await P.ev(`(document.querySelector("#send").click(), true)`);
    await P.until(`(() => { const allow = [...document.querySelectorAll("#log button")].find((b) => b.textContent === "Allow"); if (allow) allow.click(); return document.querySelectorAll("#log .turn").length > ${turns} && !!document.querySelector('#artifacts .tab[data-tab="${id}"]') && document.querySelector("#stop").hidden; })()`, 60000);
  };
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await P.navigate(page); await P.ev(`(localStorage.clear(), true)`); await P.navigate(page);
  for (const [p, id] of [["Please fix the failing tests in src/stats.py", "stats-diff"], ["Plot the first partial sums of a Fourier series", "plot-code"], ["Write notes on the eigenvalues of a 2x2 matrix", "doc-eig"]]) await ask(p, id);
  ok(await seen(`document.querySelector("#arts-top").checkVisibility()`) && (await count()) === "3" && await open() && (await rows()) === "doc-eig,plot-code,stats-diff" && await P.ev(`[...document.querySelectorAll(${js(`${D} .arts-item small`)})].every((e) => /\\d:\\d\\d/.test(e.textContent))`), "AL-list: the header's button counts them and lists them, the newest first, each with its time", [await count(), await rows()]);
  await shot("three");

  // (pinned: first, by its button and by its menu; the keyboard stays with it)
  await press(`${row("stats-diff")}.querySelector(".arts-pin")`);
  ok((await rows()) === "stats-diff,doc-eig,plot-code" && (await focus()) === "stats-diff" && await P.ev(`${row("stats-diff")}.querySelector(".arts-pin").getAttribute("aria-pressed") === "true"`), "AL-pin: a pinned one comes first, and has the keyboard still", [await rows(), await focus()]);
  await pick("stats-diff", "Unpin"); ok((await rows()) === "doc-eig,plot-code,stats-diff", "…unpinned by its menu: where it was", await rows());

  // (archived: behind a line; the next one has the keyboard; the count goes down)
  await pick("plot-code", "Archive");
  ok((await rows()) === "doc-eig,stats-diff" && !!(await P.ev(`!!${named("button", "Show 1 archived")}`)) && (await focus()) === "stats-diff" && (await count()) === "2", "AL-archive: archived: behind a line, not counted, the next one has the keyboard", [await rows(), await focus(), await count()]);
  await P.ev(`(document.querySelector(${js(D)}).close(), true)`); await sleep(500); await P.navigate(page);
  ok(await seen(`document.querySelector("#arts-top").checkVisibility()`) && (await count()) === "2" && await open() && (await rows()) === "doc-eig,stats-diff", "AL-kept: so too after a reload", [await count(), await rows()]);
  await P.ev(`(document.querySelector(${js(D)}).close(), true)`);
  await ask("Plot the first partial sums of a Fourier series", "plot-code"); await open();
  ok(!!(await P.ev(`!!${named("button", "Show 1 archived, 1 changed")}`)) && (await rows()) === "doc-eig,stats-diff", "AL-changed: the agent wrote it again: it stays archived, and the line says that it changed", await P.ev(`document.querySelector(${js(D)}).innerText`));
  await press(named("button", "Show 1 archived, 1 changed"));
  ok((await rows()) === "doc-eig,stats-diff,plot-code" && await P.ev(`/changed/.test(${row("plot-code")}.textContent)`), "…shown under the others, marked as changed", await rows());
  await shot("archived");
  await pick("plot-code", "Bring back"); ok((await rows()) === "plot-code,doc-eig,stats-diff" && (await count()) === "3" && !(await P.ev(`!!document.querySelector(${js(`${D} .arts-away`)})`)), "AL-back: brought back: first, as it was written last, and the line is gone", await rows());

  // (another tab wrote at the same moment, not knowing of this one's: both stay, in both)
  await press(`${row("doc-eig")}.querySelector(".arts-pin")`);
  { const Q = await B.tab(); await Q.navigate(page); await Q.until(`document.querySelector("#arts-top").checkVisibility()`, 15000);
    await Q.ev(`(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("sb-art-marks-v1:")), m = JSON.parse(localStorage.getItem(k)); m.pins = m.pins.map((x) => [x[0], 1, 0]); m.w = 7; localStorage.setItem(k, JSON.stringify(m)); return true; })()`);
    const both = `(() => { const m = JSON.parse(localStorage.getItem(Object.keys(localStorage).find((x) => x.startsWith("sb-art-marks-v1:")))); return m.w === 7 && m.pins.some((x) => x[2] === 1); })()`;
    ok(await seen(both) && await Q.until(both, 6000).then(() => true, () => false), "AL-tabs: written by two tabs at once: neither's is lost", await P.ev(`JSON.stringify(Object.entries(localStorage).filter(([k]) => k.startsWith("sb-art")))`)); await Q.close?.(); }
  await press(`${row("doc-eig")}.querySelector(".arts-pin")`);

  // (several at once; Escape leaves that first; Cancel changes nothing)
  await pick("", "Select");
  ok(await P.ev(`${named("menu button", "Archive (0)")}.disabled && !document.querySelector(${js(`${D} .arts-pin`)})`), "AL-select: Select: ticks in place of the rows' buttons, nothing to archive yet");
  for (const id of ["stats-diff", "doc-eig"]) await press(`${row(id)}.querySelector(".arts-item")`);
  ok(!!(await P.ev(`!!${named("menu button", "Archive (2)")}`)) && (await P.ev(`[...document.querySelectorAll(${js(`${D} [role=checkbox]`)})].map((b) => b.getAttribute("aria-checked")).join()`)) === "false,true,true" && (await focus()) === "doc-eig", "…two ticked, and the button says so");
  await shot("select");
  for (const type of ["rawKeyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok(await P.ev(`!!document.querySelector(${js(D)}) && !document.querySelector(${js(`${D} [role=checkbox]`)})`) && (await count()) === "3", "AL-escape: Escape ends the selecting, not the list, and archives nothing");
  await pick("", "Select"); for (const id of ["stats-diff", "doc-eig"]) await press(`${row(id)}.querySelector(".arts-item")`);
  await press(named("menu button", "Archive (2)")); ok((await rows()) === "plot-code" && !!(await P.ev(`!!${named("button", "Show 2 archived")}`)) && (await count()) === "1", "AL-several: both archived by one press", await rows());
  await press(named("button", "Show 2 archived")); for (const id of ["stats-diff", "doc-eig"]) await pick(id, "Bring back");
  await P.ev(`(document.querySelector(${js(D)}).close(), true)`); await sleep(500);

  // (two of one name: each says its folder; the long one's end is what's seen)
  // (a chat of an older page, on another address of the same server: nothing else is kept there)
  const file = (path) => ({ id: path, kind: "code", title: path.split("/").at(-1), path, body: "x = 1\n", turn_id: "T0", lang: "python" });
  const old = { current: "c1", threads: [{ id: "c1", title: "Plots", applied_seq: 4, entries: [{ kind: "user", id: "u1", text: "plot it", time: 1 }], artifacts: [file("/work/notes.md"), file("/work/a/plot.py"), file("/work/a/very/long/path/to/some/folder/that/has/no/end/in/sight/chapter-2/plot.py")] }] };
  const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!localStorage.getItem("sagebrush-agents-index-v1")) localStorage.setItem("sagebrush-agents-preview-v1", ${js(js(old))});` });
  await P.navigate(`${page.replace("127.0.0.1", "localhost")}=c1`); await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier }); await seen(`document.querySelector("#arts-top").checkVisibility()`); await open();
  const dirs = await P.ev(`[...document.querySelectorAll(${js(`${D} .arts-dir`)})].map((e) => e.textContent)`);
  ok(dirs.length === 2 && dirs[1] === "/work/a" && dirs[0].endsWith("/chapter-2"), "AL-folders: two files of one name: each with its folder, the others without", dirs);
  for (const [w, h, touch] of [[1280, 900, false], [390, 780, true], [320, 640, true], [223, 446, true]]) {
    await P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: touch }); await P.send("Emulation.setTouchEmulationEnabled", { enabled: touch }); await sleep(250);
    const m = await P.ev(`(() => { const d = document.querySelector(${js(D)}), r = d.getBoundingClientRect(), l = d.querySelector(".arts-list"); return { left: r.left, right: r.right, w: innerWidth, wide: l.scrollWidth - l.clientWidth, out: [...d.querySelectorAll("button")].filter((b) => b.checkVisibility() && b.getBoundingClientRect().right > r.right + .5).length, names: [...d.querySelectorAll(".arts-item .t")].map((e) => Math.round(e.getBoundingClientRect().width)) }; })()`);
    ok(m.left >= 0 && m.right <= m.w && m.wide <= 0 && !m.out && m.names.every((x) => x >= 40), `AL-${w}: at ${w} px: nothing past the edge, every name to be read`, m);
    await shot(`${w}`);
  }
} catch (e) { ok(false, `it ran to its end: ${e?.stack ?? e}`); }
finally { await B.close?.(); server?.kill(); }
console.log(failures ? `artifact-list: ${failures} FAILED` : "artifact-list: all passed");
process.exit(failures ? 1 : 0);
