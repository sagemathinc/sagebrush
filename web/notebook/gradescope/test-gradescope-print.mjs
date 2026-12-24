// ci: web-runner order=598 chrome
// File ▸ PDF for Gradescope… (shown once the notebook has a template) and File ▸ Download ▸ Gradescope template…
// (web/notebook/gradescope) in headless Chromium against the built page, on
// synthetic notebooks only: the PDF Chromium saves from the print view has the template's pages exactly (the cover,
// then each exercise's budget), at the outline's paper size; an exercise longer than its pages is named with how
// much, and saving anyway gives a PDF of variable length that says so on its cover; the preflight names an unrun
// cell, an empty name, and its Fix it goes to the cell; without an outline the headings are found.  The instructor's
// template: budgets default to the handout's pages plus one, are edited, renamed, merged and split, saved into the
// notebook's metadata (and removed); the template PDF has no outputs and exactly the students' page count.
//   (cd web/dist && python3 ../serve.py 8765) &   node web/notebook/gradescope/test-gradescope-print.mjs
// (GS_SHOTS=dir: also the dialogs as PNG and the PDFs, for a look)
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { devtoolsPort, launchChrome } from "../../test-port.mjs";

const url = process.env.SB_URL ?? "http://127.0.0.1:8765/";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0;
const ok = (c, msg) => { console.log((c ? "ok   " : "FAIL ") + msg); if (!c) failures++; };
let cdpPort = Number(process.env.CDP_PORT) || 0;
const { profile, close } = launchChrome("sb-gradescope-", ["--headless", "--no-sandbox", "--disable-gpu", `--remote-debugging-port=${cdpPort}`, "--window-size=1200,900", "about:blank"]);
if (!cdpPort) cdpPort = await devtoolsPort(profile);
let targets;
for (let i = 0; i < 300; i++) { try { targets = await (await fetch(`http://127.0.0.1:${cdpPort}/json`)).json(); break; } catch { await sleep(100); } }
const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let n = 0; const waiting = new Map();
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && waiting.has(m.id)) { waiting.get(m.id)(m.result ?? m.error); waiting.delete(m.id); } };
const send = (method, params = {}) => new Promise((r) => { const id = ++n; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) console.log("  (threw)", r.exceptionDetails.exception?.description?.slice(0, 300)); return r.result?.value; };
const until = async (expr, ms = 30000) => { for (let i = 0; i < ms / 100; i++) { if (await ev(expr)) return true; await sleep(100); } return false; };
const done = async () => { try { ws.close(); } catch {} await close(); };

// ---------------------------------------------------------------- synthetic notebooks
const md = (id, code) => ({ id, type: "markdown", code });
const stream = (text) => ({ output_type: "stream", name: "stdout", text });
const svg = (w, h) => ({ output_type: "display_data", data: { "image/svg+xml": `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><rect x="2" y="2" width="${w - 4}" height="${h - 4}" fill="none" stroke="currentColor"/></svg>`, "text/plain": "plot" }, metadata: {} });
const lines = (k) => Array.from({ length: k }, (_, i) => `line ${i + 1} of the long output`).join("\n") + "\n";
const outline = (pages, paper = "letter") => ({ gradescope: { v: 1, paper, exercises: [
  { id: "exercise-1", title: "Exercise 1", cell: "e1", pages: pages[0] },
  { id: "exercise-2", title: "Exercise 2", cell: "e2", pages: pages[1] },
  { id: "exercise-3", title: "Exercise 3", cell: "e3", pages: pages[2] },
] } });
const notebook = (metadata, name = "Ada Example") => ({ mode: "python", name: "Homework 0", metadata, cells: [
  md("f0", `# Homework 0\n\n**Name:** ${name}\n\nI collaborated with: Grace Example`),
  md("e1", "## Exercise 1. Sums\n\nAdd two numbers."),
  { id: "c1", code: "print(1 + 1)", outputs: [stream("2\n")], n: "1" },
  md("e2", "## Exercise 2: A long output\n\nPrint many lines."),
  { id: "c2", code: "for i in range(120):\n    print(f'line {i + 1} of the long output')", outputs: [stream(lines(120))], n: "2" },
  md("e3", "## Exercise 3) A picture"),
  { id: "c3", code: "plot(x^2)", outputs: [svg(600, 420)], n: "3" },
  { id: "c4", code: "x = 3\nx + 1", outputs: [], n: null },
] });
const load = (doc) => ev(`(async () => { await sagebrush.notebook.load(${JSON.stringify(doc)}); return true; })()`);
// (where a person's click lands on an element: drawn, scrolled into its menu's view, with an area, and on top at its
// centre; null when nothing of it can be clicked: hidden by a style, clipped by its group, or covered. #4172, #8430)
const REACH = `((b) => { if (!b?.checkVisibility({ opacityProperty: true, visibilityProperty: true })) return null; b.scrollIntoView({ block: "nearest" });
  const r = b.getBoundingClientRect(), x = r.left + r.width / 2, y = r.top + r.height / 2;
  return r.width > 0 && r.height > 0 && b.contains(document.elementFromPoint(x, y)) ? { x, y } : null; })`;
// (a mouse click where the element sel names is drawn, as a person's; false, and nothing clicked, when it can't be)
const press = async (sel) => {
  const at = await ev(`${REACH}(document.querySelector(${JSON.stringify(sel)}))`);
  if (at) { for (const type of ["mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, x: at.x, y: at.y, button: "left", clickCount: 1 }); await sleep(50); }
  return !!at;
};
// (the File menu, opened and closed, with Download ▸ opened by mouse clicks as a person opens them: each Gradescope
// entry's label, "hidden" or "none", or "not shown" when it is in the menu but a click can't reach it (a style hiding
// it, or its group's toggle: #4172), and whether the template's is under Download)
const fileItems = async () => {
  const DL = JSON.stringify('#filemenu [data-group="download"]');
  await press("#filebtn");
  const closed = await ev(`!!document.querySelector(${DL})?.nextElementSibling.hidden`);
  if (closed) await press('#filemenu [data-group="download"]');
  const r = await ev(`(() => { const v = (f) => { const b = document.querySelector('#filemenu button[data-f="' + f + '"]'); return b ? (b.hidden ? "hidden" : !${REACH}(b) ? "not shown" : b.textContent.trim()) : "none"; };
    return { gradescope: v("gradescope"), gstemplate: v("gstemplate"), inDownload: !!document.querySelector('#filemenu [data-group="download"] + * [data-f="gstemplate"]') }; })()`);
  // (closed again as they were)
  await ev(`(() => { const g = document.querySelector(${DL}); if (${closed} && g && !g.nextElementSibling.hidden) g.click(); if (!document.querySelector("#filemenu").hidden) document.querySelector("#filebtn").click(); return 1; })()`);
  return r;
};
// (an entry chosen from the File menu as a person chooses it: the menu and the entry's group opened by mouse clicks,
// then a click where the entry is drawn; false when one of them can't be reached)
const fromMenu = async (f) => {
  const sel = `#filemenu button[data-f="${f}"]`;
  await press("#filebtn");
  const g = await ev(`(() => { const box = document.querySelector(${JSON.stringify(sel)})?.closest(".fmgroup"); return box?.hidden ? box.previousElementSibling?.dataset.group ?? null : null; })()`);
  if (g) await press(`#filemenu [data-group="${g}"]`);
  const clicked = await press(sel);
  ok(clicked, `the File menu's data-f="${f}" entry is shown in the opened menu, where a click reaches it`);
  if (!clicked) await ev(`(() => { if (!document.querySelector("#filemenu").hidden) document.querySelector("#filebtn").click(); return 1; })()`);
  return clicked;
};
// (the dialog, opened from the chunk with a print that waits for the test's PDF)
const openT = () => ev(`(async () => {
  const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
  window.__gsPrinting = false;
  m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0", print: () => new Promise((r) => { window.__gsPrinting = true; window.__gsResume = r; }) });
  return true;
})()`);
const rowsT = () => ev(`[...document.querySelectorAll("dialog.gs-tpl tr")].slice(1).map((r) => [r.querySelector("input[type=text]").value, Number(r.querySelector("input[type=number]").value), r.children[2].textContent])`);
const saved = () => ev(`JSON.stringify(sagebrush.notebook.snapshot().metadata?.gradescope ?? null)`);
const open = () => ev(`(async () => {
  const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
  window.__gsPrinting = false;
  m.openGradescope({ nb: sagebrush.notebook, title: "Homework 0", print: () => new Promise((r) => { window.__gsPrinting = true; window.__gsResume = r; }) });
  return true;
})()`);
const dialogText = () => ev(`document.querySelector("dialog.gs-dlg")?.innerText ?? ""`);
const click = (label) => ev(`(() => { const b = [...document.querySelectorAll("dialog.gs-dlg button")].find((b) => b.textContent === ${JSON.stringify(label)}); b?.click(); return !!b; })()`);
// (the PDF Chromium saves of the print view, its pages counted and the first one's size, in points)
const shots = process.env.GS_SHOTS;
const shot = async (name) => { if (shots) writeFileSync(join(shots, name + ".png"), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
async function pdf(name) {
  const r = await send("Page.printToPDF", { preferCSSPageSize: true, printBackground: true });
  if (shots && name) writeFileSync(join(shots, name + ".pdf"), Buffer.from(r.data, "base64"));
  const bytes = Buffer.from(r.data ?? "", "base64").toString("latin1");
  const pages = (bytes.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length;
  const box = /\/MediaBox\s*\[\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*\]/.exec(bytes);
  return { pages, w: box ? Math.round(Number(box[3])) : 0, h: box ? Math.round(Number(box[4])) : 0 };
}
// (the print view as printed: it shows only under print media, so its boxes are measured there)
const printed = async (expr) => { await send("Emulation.setEmulatedMedia", { media: "print" }); try { return await ev(expr); } finally { await send("Emulation.setEmulatedMedia", { media: "" }); } };
const overflowing = `[...document.querySelectorAll("#gs-print .gs-box")].map((b, i) => [i, b.scrollHeight, b.clientHeight]).filter(([, s, c]) => !(c > 0 && s <= c + 1))`;
const resume = () => ev(`(async () => { window.__gsResume?.(); await new Promise((r) => setTimeout(r, 50)); return !document.getElementById("gs-print") && !document.body.classList.contains("gs-printing"); })()`);

try {
  await send("Page.navigate", { url });
  ok(await until("document.querySelector('#status')?.textContent.startsWith('ready')", 60000), "the notebook page is ready");
  // (PDF for Gradescope… works offline the first time: its chunk is among what the service worker keeps as it installs,
  // so it is in the worker's cache once the worker controls the page, before the page has ever loaded it)
  {
    const controlled = await until("navigator.serviceWorker?.controller != null", 30000) || (await send("Page.reload"), await until("document.querySelector('#status')?.textContent.startsWith('ready')", 60000), await until("navigator.serviceWorker?.controller != null", 30000));
    const kept = await ev(`(async () => { for (const k of await caches.keys()) if (await (await caches.open(k)).match("sagebrush-gradescope.js")) return true; return false; })()`);
    ok(controlled && kept, `PDF for Gradescope…'s chunk is kept for offline use as the service worker installs (controlled ${controlled}, kept ${kept})`);
  }

  // the File menu: Gradescope template… under Download on any notebook; PDF for Gradescope… only on a notebook with a
  // template in its metadata
  await load(notebook({}));
  let fm = await fileItems();
  ok(fm.gradescope === "hidden" && fm.gstemplate === "Gradescope template…" && fm.inDownload, `a notebook without a template: no PDF for Gradescope…, and Download ▸ Gradescope template…: ${JSON.stringify(fm)}`);
  await load(notebook(outline([1, 3, 1])));
  fm = await fileItems();
  ok(fm.gradescope === "PDF for Gradescope…" && fm.inDownload, `a notebook with a template: File ▸ PDF for Gradescope…: ${JSON.stringify(fm)}`);
  // (a handout saved before the neutral key: its template under metadata.sagebrush.gradescope, still read)
  await load(notebook({ sagebrush: outline([1, 3, 1]) }));
  ok((await fileItems()).gradescope === "PDF for Gradescope…", "a template under Sagebrush's earlier key gives the entry too");
  await load(notebook(outline([1, 3, 1])));
  // (and Auto, beside it on the bar: 10 s by default, the notebook's and the menu's)
  ok((await ev(`sagebrush.notebook.budget`)) === 10000 && (await ev(`document.querySelector("#autorun").value`)) === "10000", "Auto is 10 s by default");
  // (the instructor's dialog first, from the File menu, in a page where no dialog has been opened: it brings its own style)
  await fromMenu("gstemplate");
  ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 20000), "Gradescope template… opens first, before any other dialog");
  const look = await ev(`(() => { const d = document.querySelector("dialog.gs-tpl"), go = [...d.querySelectorAll("button")].find((b) => b.textContent === "Go to"); return [getComputedStyle(d).borderRadius, getComputedStyle(go).borderStyle]; })()`);
  ok(JSON.stringify(look) === JSON.stringify(["10px", "none"]), `...with the dialogs' style (rounded, Go to a link): ${JSON.stringify(look)}`);
  await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
  await fromMenu("gradescope");
  ok(await until(`!!document.querySelector("dialog.gs-dlg[open] button.primary")`, 20000), "File ▸ PDF for Gradescope… opens the dialog, ready to save");
  await ev(`document.querySelector("dialog.gs-dlg")?.remove()`);

  await ev("sagebrush.notebook.setReactive(true)");
  await load({ mode: "python", cells: [md("e1", "# Exercise 1."), { id: "p", code: "print(42)" },
    md("e2", "# Exercise 2."), { id: "a", code: "a = 42", ms: 0 }] });
  await open();
  await until(`!!document.querySelector("dialog.gs-dlg button.primary")`);
  const preflight = await dialogText();
  ok(preflight.includes("Exercise 1: a code cell hasn't run, so it has no output.") && !preflight.includes("Exercise 2: a code cell hasn't run"),
    "a position alone is unrun, a timed assignment ran even without output");
  await ev(`document.querySelector("dialog.gs-dlg")?.remove()`);
  await load(notebook(outline([1, 3, 1])));

  // fixed length: the cover and each exercise's budget, Letter
  await open();
  ok(await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000), "the dialog measures the exercises");
  let t = await dialogText();
  ok(/3 exercises, 6 pages on Letter/.test(t), `it says the layout: 3 exercises, 6 pages on Letter (${JSON.stringify(t.split("\n")[1])})`);
  ok(await ev(`document.querySelector("dialog.gs-dlg input").value`) === "Ada Example", "the name is the front matter's");
  ok(await ev(`document.querySelectorAll("dialog.gs-dlg input")[1].value`) === "Grace Example", "...and the collaborators");
  ok(/Exercise 3: a code cell hasn't run/.test(t), "the preflight names the cell that hasn't run, in its exercise");
  ok(/should have 6 pages/.test(t), "it says how many pages the PDF must have");
  ok(!/changed since/.test(t), "a notebook just opened (its outputs the saved ones) isn't warned of changed cells");
  await shot("dialog-fixed");
  await click("Save PDF…");
  ok(await until("window.__gsPrinting === true", 10000), "Save PDF… prints the print view");
  let p = await pdf("fixed");
  ok(p.pages === 6, `the PDF has 6 pages (${p.pages})`);
  ok(p.w === 612 && p.h === 792, `...on Letter paper (${p.w}×${p.h} pt)`);
  const heads = await ev(`[...document.querySelectorAll("#gs-print .gs-page")].map((pg) => [...(pg.querySelector(".gs-head")?.children ?? [])].map((c) => c.textContent).join(" | ") || "cover")`);
  ok(heads?.[0] === "cover" && heads[1] === "Homework 0 · Exercise 1 | 2 / 6" && heads[2] === "Homework 0 · Exercise 2 · page 1 of 3 | 3 / 6" && heads[5] === "Homework 0 · Exercise 3 | 6 / 6", `each page's header names its exercise and its page: ${JSON.stringify(heads)}`);
  const cover = await ev(`document.querySelector("#gs-print .gs-cover").innerText`);
  ok(/Ada Example/.test(cover) && /Grace Example/.test(cover) && !/Variable length/.test(cover), "the cover has the name and the collaborators, and no variable-length banner");
  const fill = await printed(overflowing);
  ok(Array.isArray(fill) && fill.length === 0, `printed, no page's content runs past its box: ${JSON.stringify(fill)}`);
  ok(await resume(), "after printing, the print view and its page style are gone");

  // a second print started before the first one's cleanup (which may wait for afterprint) still prints its view
  await load(notebook(outline([1, 3, 1])));
  await ev(`(async () => {
    const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
    window.__gsPrinting = false;
    const first = m.openGradescope({ nb: sagebrush.notebook, title: "Homework 0", print: () => {} });
    for (let i = 0; i < 200 && !document.querySelector("dialog.gs-dlg button.primary"); i++) await new Promise((r) => setTimeout(r, 50));
    document.querySelector("dialog.gs-dlg button.primary").click();
    await new Promise((r) => setTimeout(r, 100));
    m.openGradescope({ nb: sagebrush.notebook, title: "Homework 0", print: () => new Promise((r) => { window.__gsPrinting = true; window.__gsResume = r; }) });
    return true;
  })()`);
  await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
  await click("Save PDF…");
  await until("window.__gsPrinting === true", 10000);
  await sleep(1300);
  p = await pdf();
  ok(p.pages === 6 && (await ev(`document.body.classList.contains("gs-printing") && document.querySelectorAll("#gs-print").length === 1`)), `a print started during the last one's cleanup keeps its view (${p.pages} pages)`);
  await resume();

  // A4, from the outline
  await load(notebook(outline([1, 3, 1], "a4")));
  await open();
  await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
  await click("Save PDF…");
  await until("window.__gsPrinting === true", 10000);
  p = await pdf();
  ok(p.pages === 6 && p.w === 595 && p.h === 842, `an A4 outline gives A4 pages (${p.pages} pages, ${p.w}×${p.h} pt)`);
  await resume();

  // too long: named, by how much; saving anyway is variable length, with the banner
  await load(notebook(outline([1, 1, 1]), "[your name]"));
  await open();
  ok(await until(`/Save anyway/.test(document.querySelector("dialog.gs-dlg")?.innerText ?? "")`, 20000), "an exercise longer than its pages offers Save anyway");
  t = await dialogText();
  ok(/Exercise 2 is about [\d.]+ pages? longer than its 1 page/.test(t), `...naming it and by how much (${JSON.stringify((/Exercise 2 is about[^.]*\.\d*[^.]*/.exec(t) ?? [""])[0])})`);
  ok((await ev(`[...document.querySelectorAll("dialog.gs-dlg button.primary")].map((b) => b.textContent + (b.closest(".over") ? " (in the box)" : "")).join()`)) === "Fix it (in the box)" && !/Save PDF/.test(t), "...with Fix it, in its box, the one primary action, and no fixed-length Save PDF");
  ok(/Your name isn't filled in/.test(t), "a placeholder name counts as no name");
  await shot("dialog-overflow");
  await click("Save anyway (variable length)");
  await until("window.__gsPrinting === true", 10000);
  p = await pdf("variable");
  ok(p.pages === 1 + 1 + 3 + 1, `the variable-length PDF has the pages it needs (${p.pages})`);
  ok((await printed(`[...document.querySelectorAll("#gs-print .gs-box > .gs-b")].every((b) => !b.style.zoom)`)) === true, "...every exercise at full size, nothing shrunk");
  ok(/Variable length/.test(await ev(`document.querySelector("#gs-print .gs-cover").innerText`)), "...and says so on its cover");
  await resume();

  // Fix it goes to the cell
  await load(notebook(outline([1, 3, 1])));
  await open();
  await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
  await ev(`[...document.querySelectorAll("dialog.gs-dlg li")].find((li) => /hasn't run/.test(li.textContent)).querySelector("button").click()`);
  ok(await until(`!document.querySelector("dialog.gs-dlg") && document.activeElement?.closest(".cell") === sagebrush.notebook.cells().find((c) => c.id === "c4").el`, 5000), "Fix it closes the dialog and selects the cell that hasn't run");

  // the fitting stages: text a little smaller, pictures capped, and the printed pages still hold their content
  {
    const doc = notebook(outline([1, 2, 1]));
    doc.cells.find((c) => c.id === "c2").outputs = [stream(lines(95))];
    doc.cells.find((c) => c.id === "c3").outputs = [svg(600, 1000)];
    await load(doc);
    await open();
    await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
    const rows = await ev(`[...document.querySelectorAll("dialog.gs-dlg tr")].slice(1).map((r) => r.lastElementChild.textContent)`);
    ok(rows?.[1] === "fits, text smaller" && rows?.[2] === "fits, pictures smaller", `an exercise fits with smaller text, another with smaller pictures: ${JSON.stringify(rows)}`);
    await click("Save PDF…");
    await until("window.__gsPrinting === true", 10000);
    p = await pdf("stages");
    ok(p.pages === 5, `...and the PDF has the template's 5 pages (${p.pages})`);
    const boxes = await printed(overflowing);
    ok(Array.isArray(boxes) && boxes.length === 0, `...each page's content within its box, as printed: ${JSON.stringify(boxes)}`);
    const last = await printed(`[...document.querySelectorAll("#gs-print .gs-page")][3]?.querySelector(".gs-box").innerText.trim().split("\\n").at(-1)`);
    ok(last === "line 95 of the long output", `...and the long output's last line is on the exercise's last page (${JSON.stringify(last)})`);
    await resume();
  }

  // one line of output taller than a page (a long line wrapped many times): shrunk to the page when it stays readable,
  // else no PDF at all, with the reason; never cut
  {
    const doc = notebook(outline([3, 3, 1]));
    const c1 = doc.cells.find((c) => c.id === "c1");
    c1.code = 'print("' + "x".repeat(20000) + '")\nprint(2)';
    c1.outputs = [stream("x".repeat(20000) + "\n2\n")];
    await load(doc);
    await open();
    ok(await until(`!!document.querySelector("dialog.gs-dlg .over")`, 20000), "a 20,000-character line: the dialog says what's wrong");
    const d = await ev(`(() => { const g = document.querySelector("dialog.gs-dlg"); return { text: g.innerText, primary: [...g.querySelectorAll("button.primary")].map((b) => b.textContent), saves: [...g.querySelectorAll("button")].map((b) => b.textContent).filter((t) => /^Save/.test(t)), row: g.querySelectorAll("tr")[1].lastElementChild.textContent }; })()`);
    ok(/Exercise 1 has a line of output too long to print/.test(d.text) && d.row === "a line too long to print", `...a line too long to print, in Exercise 1 (${JSON.stringify(d.row)})`);
    ok(JSON.stringify(d.primary) === JSON.stringify(["Fix it"]) && d.saves.length === 0, `...Fix it, and no PDF offered, fixed or variable: ${JSON.stringify(d.saves)}`);
    await ev(`document.querySelector("dialog.gs-dlg")?.remove()`);
    // (the code too: a 20,000-character source line is refused as its output is)
    c1.code = 'print("y" * 5000)\nprint(2)';
    c1.outputs = [stream("y".repeat(5000) + "\n2\n")];
    await load(doc);
    await open();
    await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
    const t5 = await ev(`document.querySelector("dialog.gs-dlg")?.innerText ?? "(no dialog)"`);
    ok(/Save PDF…/.test(t5) && !/too long/.test(t5), "a 5,000-character line still prints: Save PDF…");
    await click("Save PDF…");
    await until("window.__gsPrinting === true", 10000);
    p = await pdf("long-line");
    const v = await printed(`({ over: ${overflowing}, whole: document.getElementById("gs-print").textContent.includes("y".repeat(5000)), shrunk: [...document.querySelectorAll("#gs-print .gs-box > .gs-b")].some((b) => Number(b.style.zoom) < 1) })`);
    ok(p.pages === 8 && v.over.length === 0 && v.whole && v.shrunk, `...the template's 8 pages, the whole line on its page, shrunk to fit, nothing past its box (${p.pages}, ${JSON.stringify(v)})`);
    await resume();
  }

  // a cell changed since it ran this session is named
  await load(notebook(outline([1, 3, 1])));
  await ev(`(() => { const c = sagebrush.notebook.cells().find((c) => c.id === "c1").el; c.classList.remove("stale"); c.classList.add("edited"); })()`);
  await open();
  await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
  ok(/Exercise 1: a cell changed since it ran/.test(await dialogText()), "a cell changed since it ran is named, in its exercise");
  await ev(`document.querySelector("dialog.gs-dlg")?.remove()`);

  // no outline: the headings, one page each
  await load(notebook({}));
  await open();
  ok(await until(`/Save anyway|Save PDF/.test(document.querySelector("dialog.gs-dlg")?.innerText ?? "")`, 20000), "without an outline the dialog still opens");
  t = await dialogText();
  ok(/3 exercises, 4 pages/.test(t) && /Found from the headings/.test(t), "...with the headings' exercises, one page each, and says so");
  await ev(`document.querySelector("dialog.gs-dlg")?.remove()`);

  // an outline this code can't read (a later version's): the student's dialog says so before offering the headings
  await load(notebook({ sagebrush: { gradescope: { v: 9 } } }));
  await open();
  ok(await until(`/Save anyway|Save PDF/.test(document.querySelector("dialog.gs-dlg")?.innerText ?? "")`, 20000), "with an unreadable outline the dialog still opens");
  t = await dialogText();
  ok(/Gradescope outline has an unknown version, so the instructor's page setup can't be used/.test(t) && /Found from the headings instead/.test(t) && !/hasn't set the pages up/.test(t), `...naming the unreadable outline before the headings' fallback: ${t.slice(0, 200)}`);
  await ev(`document.querySelector("dialog.gs-dlg")?.remove()`);

  // the instructor's template: found from the headings, budgets the handout's pages plus one
  {
    const doc = notebook({});
    doc.cells.find((c) => c.id === "c2").code = Array.from({ length: 70 }, (_, i) => `# step ${i + 1} of the handout's long code`).join("\n");
    await load(doc);
    await openT();
    ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 20000), "Gradescope template… opens with the headings' 3 exercises");
    let rows = await rowsT();
    ok(JSON.stringify(rows) === JSON.stringify([["Exercise 1", 2, "1 page"], ["Exercise 2", 3, "2 pages"], ["Exercise 3", 2, "1 page"]]), `each budget is the handout's pages (no outputs) plus one: ${JSON.stringify(rows)}`);
    ok(/Not saved yet/.test(await ev(`document.querySelector("dialog.gs-tpl").innerText`)) && (await saved()) === "null", "...and nothing is saved until Save outline");
    ok(/plus one for the answer\. Give an exercise whose answer prints long output or a figure two more/.test(await ev(`document.querySelector("dialog.gs-tpl").innerText`)), "...and says how the defaults are set, and when to give more");
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    await load(notebook({}));
  }
  ok((await fileItems()).gradescope === "hidden", "before its template is saved, the handout's File menu has no PDF for Gradescope…");
  await openT();
  await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 20000);
  // edited: Exercise 1 renamed, Exercise 2 given 3 pages; saved into the notebook
  await ev(`(() => { const r = [...document.querySelectorAll("dialog.gs-tpl tr")]; const t = r[1].querySelector("input[type=text]"); t.value = "Sums"; t.dispatchEvent(new Event("input")); const n = r[2].querySelector("input[type=number]"); n.value = "3"; n.dispatchEvent(new Event("input")); })()`);
  ok(/^3 exercises, 8 pages on Letter/.test(await ev(`document.querySelector("dialog.gs-tpl .sub").textContent`)) && /\(8 pages\)$/.test(await ev(`document.querySelector("dialog.gs-tpl pre.list").textContent`)), "a changed budget changes the status line and the page list alike (8 pages)");
  await click("Save outline");
  await until(`!/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText) && /Saved in this notebook|Not saved/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
  let o = JSON.parse((await saved()) ?? "null");
  ok(o && o.v === 1 && o.paper === "letter" && JSON.stringify(o.exercises.map((e) => [e.title, e.cell, e.pages])) === JSON.stringify([["Sums", "e1", 2], ["Exercise 2", "e2", 3], ["Exercise 3", "e3", 2]]), `Save outline writes the outline into the notebook's metadata: ${JSON.stringify(o?.exercises)}`);
  t = await ev(`document.querySelector("dialog.gs-tpl").innerText`);
  ok(/Saved in this notebook \(layout 1·[0-9a-f]{6}\)/.test(t), "...and says it is saved, with its layout's name");
  // (the dialog is modal: closed first, as a person closes it to reach the File menu, then opened again for what follows)
  await ev(`(() => { [...document.querySelectorAll("dialog.gs-tpl button")].find((b) => b.textContent === "Close")?.click(); return 1; })()`);
  ok((await fileItems()).gradescope === "PDF for Gradescope…", "...and the File menu has PDF for Gradescope… from then on");
  await openT();
  await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 20000);
  // (Save outline says "Saved" only once the notebook's store has written it; a tab that may not write saves nothing)
  {
    const noteT = () => ev(`document.querySelector("dialog.gs-tpl").innerText`);
    const budget = (n) => ev(`(() => { const i = [...document.querySelectorAll("dialog.gs-tpl tr")][2].querySelector("input[type=number]"); i.value = "${n}"; i.dispatchEvent(new Event("input")); return 1; })()`);
    const before = await saved();
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsStore = Object.getOwnPropertyDescriptor(nb, "store"); Object.defineProperty(nb, "store", { get: () => ({ readOnly: true }), configurable: true }); return 1; })()`);
    await budget(4);
    await click("Save outline");
    ok(/Not saved: this notebook is open for editing in another tab/.test(await noteT()) && (await saved()) === before, "in a tab that may not write, Save outline changes nothing and says so");
    await ev(`(() => { const nb = sagebrush.notebook; if (window.__gsStore) Object.defineProperty(nb, "store", window.__gsStore); else delete nb.store; return 1; })()`);
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsSaved = nb.saved; nb.saved = () => Promise.reject(new Error("the store refused it")); return 1; })()`);
    await click("Save outline");
    ok(await until(`/Not saved: the store refused it/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000), "a save that fails says why, not \"Saved\"");
    await openT();
    ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && /Not saved: the store refused it/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000), "...and so does the template opened again, not \"Saved\"");
    await ev(`(() => { const nb = sagebrush.notebook; nb.saved = () => new Promise((r) => { window.__gsDone = r; }); return 1; })()`);
    await click("Save outline");
    ok((await noteT()).includes("Saving…") && (await ev(`[...document.querySelectorAll("dialog.gs-tpl button")].find((b) => b.textContent === "Save outline").disabled`)), "while the store writes it: Saving…, the buttons held");
    await click("Find from headings again");
    ok(await until(`!/Measuring/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000) && (await noteT()).includes("Saving…") && (await ev(`[...document.querySelectorAll("dialog.gs-tpl button")].find((b) => b.textContent === "Save outline").disabled`)), "...also when the exercises are found again meanwhile");
    await openT();
    ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000) && (await noteT()).includes("Saving…") && !/Saved in this notebook/.test(await noteT()) && (await ev(`[...document.querySelectorAll("dialog.gs-tpl button")].find((b) => b.textContent === "Save outline").disabled`)), "...and in the template opened again while it is written: Saving…, not \"Saved\"");
    await ev(`(window.__gsDone(), 1)`);
    ok(await until(`/Saved in this notebook/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000), "...then Saved, once written");
    // (a write that fails while the template opened again is still measuring: Not saved, not "Saved")
    await ev(`(() => { sagebrush.notebook.saved = () => new Promise((_, no) => { window.__gsFail = no; }); return 1; })()`);
    await click("Save outline");
    await ev(`(async () => {
      const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
      window.__gsPrinting = false;
      m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0", print: () => new Promise((r) => { window.__gsPrinting = true; window.__gsResume = r; }) });
      window.__gsFail(new Error("the write timed out"));
      return 1;
    })()`);
    ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring|Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000) && /Not saved: the write timed out/.test(await noteT()), "...and a write that fails while the template opened again measures says so, not \"Saved\"");
    await ev(`(() => { sagebrush.notebook.saved = window.__gsSaved; return 1; })()`);
    await budget(3);
    await click("Save outline");
    await until(`/Saved in this notebook/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000);
  }
  await shot("template-dialog");
  ok((await ev(`document.querySelector("dialog.gs-tpl pre.list").textContent`)) === "Name: page 1\nSums: pages 2–3\nExercise 2: pages 4–6\nExercise 3: pages 7–8\n(8 pages)", "the page list, for Gradescope's outline");
  await click("Template PDF…");
  ok(await until("window.__gsPrinting === true", 20000), "Template PDF… prints");
  p = await pdf("template-pdf");
  ok(p.pages === 8, `the template PDF has the outline's 8 pages (${p.pages})`);
  const tv = await printed(`({ text: document.getElementById("gs-print").innerText, name: document.querySelector("#gs-print .gs-cover .gs-field .v").textContent, over: ${overflowing} })`);
  ok(tv && !/line 1 of the long output/.test(tv.text) && /for i in range/.test(tv.text) && tv.name === "" && /layout 1·[0-9a-f]{6}/.test(tv.text), `...with the handout's code and no outputs, a blank name and the layout's name on the cover (${JSON.stringify({ outputs: /line 1 of the long output/.test(tv?.text), code: /for i in range/.test(tv?.text), name: tv?.name, layout: tv?.text.match(/\d+ pages · layout .*/)?.[0] })})`);
  ok(tv && tv.over.length === 0, "...and no page's content past its box");
  await resume();
  // a student's PDF of the same notebook has the template's pages, and the same layout name
  await open();
  await until(`!!document.querySelector("dialog.gs-dlg button.primary")`, 20000);
  await click("Save PDF…");
  await until("window.__gsPrinting === true", 10000);
  p = await pdf();
  const lay = await ev(`document.querySelector("#gs-print .gs-layout").textContent`);
  ok(p.pages === 8 && lay === tv?.text.match(/8 pages · layout 1·[0-9a-f]{6}/)?.[0], `a student's PDF has the template's 8 pages and its layout (${p.pages}, ${JSON.stringify(lay)})`);
  await resume();
  // merged, split at a selected cell, A4; removed
  await openT();
  await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 20000);
  ok(/Saved in this notebook/.test(await ev(`document.querySelector("dialog.gs-tpl").innerText`)), "the template reopens with the saved outline");
  await ev(`[...document.querySelectorAll("dialog.gs-tpl tr")][3].querySelector("button[title^='Its cells join']").click()`);
  ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 3`, 10000), "Merge up joins Exercise 3 into Exercise 2");
  ok(/Changed since it was saved/.test(await ev(`document.querySelector("dialog.gs-tpl").innerText`)), "...and says the outline changed since it was saved");
  await ev(`sagebrush.notebook.select(sagebrush.notebook.cells().find((c) => c.id === "c3"))`);
  await click("Start an exercise at the selected cell");
  ok(await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 10000), "a selected cell starts an exercise of its own");
  await ev(`(() => { const s = document.querySelector("dialog.gs-tpl select"); s.value = "a4"; s.dispatchEvent(new Event("change")); })()`);
  await until(`!/Measuring/.test(document.querySelector("dialog.gs-tpl .sub").textContent)`, 10000);
  await click("Save outline");
  await until(`!/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText) && /Saved in this notebook|Not saved/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
  o = JSON.parse((await saved()) ?? "null");
  ok(o?.paper === "a4" && JSON.stringify(o.exercises.map((e) => e.cell)) === JSON.stringify(["e1", "e2", "c3"]), `...saved on A4, the new exercise starting at that cell: ${JSON.stringify(o?.exercises)}`);
  await click("Remove outline");
  await until(`!/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
  ok((await saved()) === "null", "Remove outline takes it out of the notebook's metadata");
  // (the modal dialog closed first: the File menu is out of reach under it)
  await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
  ok((await fileItems()).gradescope === "hidden", "...and PDF for Gradescope… out of the File menu");

  // reopened while a write is under way, read as the exercises start being measured (in the same task as the opening,
  // before any measuring finishes): Saving…, both buttons held from the start
  {
    await load(notebook({}));
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsSavedP = nb.saved; nb.saved = () => new Promise((r) => { window.__gsWriteDone = r; }); return 1; })()`);
    await openT();
    await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000);
    await click("Save outline");
    await until(`/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000);
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    const during = await ev(`(async () => {
      const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
      void m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0" });
      const d = document.querySelector("dialog.gs-tpl");
      const b = (t) => [...d.querySelectorAll("button")].find((x) => x.textContent === t);
      return { measuring: /Measuring/.test(d.textContent), saving: /Saving…/.test(d.textContent), save: b("Save outline").disabled, remove: b("Remove outline").disabled };
    })()`);
    ok(during?.measuring && during.saving && during.save && during.remove, `reopened while a write is under way, as the exercises are measured: Saving…, both buttons held (${JSON.stringify(during)})`);
    await ev(`(() => { window.__gsWriteDone?.(); sagebrush.notebook.saved = window.__gsSavedP; return 1; })()`);
    await until(`!/Saving…|Measuring/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
  }

  // a write that settles while the reopened template is still measuring the exercises (an image in one not yet
  // decoded): Saved or why not shown then, Remove outline free again, not only once the exercises are measured
  {
    const pic = notebook(outline([1, 3, 1]));
    pic.cells[1] = md("e1", "## Exercise 1. Sums\n\n![a dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)");
    await load(pic);
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const removeHeld = `[...${tpl}.querySelectorAll("button")].find((b) => b.textContent === "Remove outline").disabled`;
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsSavedM = nb.saved; nb.saved = () => new Promise((_, no) => { window.__gsFailM = no; }); return 1; })()`);
    await openT();
    await until(`${tpl}.querySelectorAll("tr").length === 4 && !/Measuring/.test(${tpl}.innerText)`, 20000);
    await click("Save outline");
    await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
    await ev(`${tpl}?.remove()`);
    await ev(`(() => { window.__gsDecode = HTMLImageElement.prototype.decode; window.__gsImgs = []; HTMLImageElement.prototype.decode = function () { return new Promise((r) => window.__gsImgs.push(r)); }; return 1; })()`);
    await openT();
    const held = await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000) && (await ev(`/Saving…/.test(${tpl}.innerText) && ${removeHeld}`));
    await ev(`(window.__gsFailM(new Error("the write timed out")), 1)`);
    const mid = await until(`/Measuring/.test(${tpl}.innerText) && /Not saved: the write timed out/.test(${tpl}.innerText) && !${removeHeld}`, 5000);
    ok(held && mid, `a write that fails while the reopened template still measures says so then, Remove outline free again: ${(await ev(`${tpl}.innerText`)).replace(/\s+/g, " ").slice(0, 200)}`);
    await ev(`(() => { HTMLImageElement.prototype.decode = window.__gsDecode; window.__gsImgs.forEach((r) => r()); return 1; })()`);
    ok(await until(`!/Measuring/.test(${tpl}.innerText)`, 20000) && /Not saved: the write timed out/.test(await ev(`${tpl}.innerText`)), "...and still once the exercises are measured");
    await ev(`(() => { sagebrush.notebook.saved = window.__gsSavedM; return 1; })()`);
    await ev(`${tpl}?.remove()`);
  }

  // an outline this code can't read, the exercises still being measured (an image not yet decoded): the warning shown
  // from the start, and no Remove outline to delete it before then
  {
    const pic = notebook({ gradescope: { v: 2 } });
    pic.cells[1] = md("e1", "## Exercise 1. Sums\n\n![a dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)");
    await load(pic);
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const remove = `[...${tpl}.querySelectorAll("button")].find((b) => b.textContent === "Remove outline")`;
    await ev(`(() => { window.__gsDecode = HTMLImageElement.prototype.decode; window.__gsImgs = []; HTMLImageElement.prototype.decode = function () { return new Promise((r) => window.__gsImgs.push(r)); }; return 1; })()`);
    await openT();
    const during = await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000) && (await ev(`({ hidden: ${remove}.hidden, note: /couldn't be read \\(.*unknown version\\)/.test(${tpl}.innerText) })`));
    await ev(`(() => { const b = ${remove}; if (!b.hidden && !b.disabled) b.click(); return 1; })()`);
    await sleep(200);
    const kept = await saved();
    ok(during?.hidden && during.note && kept === JSON.stringify({ v: 2 }), `an unreadable outline, while the exercises are measured: the warning shown, Remove outline hidden, the outline kept (${JSON.stringify(during)}, ${kept})`);
    await ev(`(() => { HTMLImageElement.prototype.decode = window.__gsDecode; window.__gsImgs.forEach((r) => r()); return 1; })()`);
    ok(await until(`!/Measuring/.test(${tpl}.innerText)`, 20000) && /couldn't be read/.test(await ev(`${tpl}.innerText`)) && (await ev(`${remove}.hidden`)), "...and still once they are measured");
    await ev(`(() => { const s = ${tpl}.querySelector("select"); s.value = "a4"; s.dispatchEvent(new Event("change")); return 1; })()`);
    ok(await until(`!/Measuring/.test(${tpl}.innerText)`, 20000) && /couldn't be read/.test(await ev(`${tpl}.innerText`)) && !/Not saved yet/.test(await ev(`${tpl}.innerText`)), "...and after the paper is changed");
    await ev(`${tpl}?.remove()`);
  }

  // a write under way as the template is opened again on an outline this code can't read (another revision's {v: 2}),
  // the exercises still being measured: Saving… and the warning both; a write that then fails says why with the warning
  // still there; one that settles on a readable outline (a newer v1) gives no warning, and Remove outline back
  for (const ending of ["fails", "readable"]) {
    const pic = notebook({});
    pic.cells[1] = md("e1", "## Exercise 1. Sums\n\n![a dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)");
    await load(pic);
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const remove = `[...${tpl}.querySelectorAll("button")].find((b) => b.textContent === "Remove outline")`;
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsSavedU = nb.saved; nb.saved = () => new Promise((ok, no) => { window.__gsDoneU = ok; window.__gsFailU = no; }); return 1; })()`);
    await openT();
    await until(`${tpl}.querySelectorAll("tr").length === 4 && !/Measuring/.test(${tpl}.innerText)`, 20000);
    await click("Save outline");
    await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
    await ev(`${tpl}?.remove()`);
    await ev(`(() => { const nb = sagebrush.notebook; const m = nb.snapshot().metadata ?? {}; window.__gsV1 = m.gradescope; nb.setMeta({ metadata: { ...m, gradescope: { v: 2 } } }); return 1; })()`);
    await ev(`(() => { window.__gsDecode = HTMLImageElement.prototype.decode; window.__gsImgs = []; HTMLImageElement.prototype.decode = function () { return new Promise((r) => window.__gsImgs.push(r)); }; return 1; })()`);
    await openT();
    const opened = await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000) && (await ev(`({ saving: /Saving…/.test(${tpl}.innerText), unread: /couldn't be read/.test(${tpl}.innerText), hidden: ${remove}.hidden })`));
    ok(opened?.saving && opened.unread && opened.hidden, `a write under way as the template opens on an unreadable outline: Saving… and the warning, no Remove outline (${ending}: ${JSON.stringify(opened)})`);
    if (ending === "fails") {
      await ev(`(window.__gsFailU(new Error("the write timed out")), 1)`);
      const mid = await until(`/Measuring/.test(${tpl}.innerText) && /Not saved: the write timed out/.test(${tpl}.innerText) && /couldn't be read/.test(${tpl}.innerText) && ${remove}.hidden`, 5000);
      ok(mid, `...a write that fails while it measures: why, with the warning still shown: ${(await ev(`${tpl}.innerText`)).replace(/\s+/g, " ").slice(0, 240)}`);
    } else {
      await ev(`(() => { const nb = sagebrush.notebook; nb.setMeta({ metadata: { ...nb.snapshot().metadata, gradescope: window.__gsV1 } }); window.__gsDoneU(); return 1; })()`);
      const mid = await until(`/Measuring/.test(${tpl}.innerText) && !/Saving…/.test(${tpl}.innerText) && !/couldn't be read/.test(${tpl}.innerText) && !${remove}.hidden && !${remove}.disabled`, 5000);
      ok(mid, `...a write that settles on a readable outline: no unreadable warning, Remove outline back: ${(await ev(`${tpl}.innerText`)).replace(/\s+/g, " ").slice(0, 240)}`);
    }
    await ev(`(() => { HTMLImageElement.prototype.decode = window.__gsDecode; window.__gsImgs.forEach((r) => r()); return 1; })()`);
    const after = await until(`!/Measuring/.test(${tpl}.innerText)`, 20000) && (await ev(`${tpl}.innerText`));
    ok(ending === "fails" ? /Not saved: the write timed out/.test(after) && /couldn't be read/.test(after) : !/couldn't be read/.test(after) && !/Not saved/.test(after), `...and the same once the exercises are measured (${ending}): ${String(after).replace(/\s+/g, " ").slice(0, 240)}`);
    await ev(`(() => { sagebrush.notebook.saved = window.__gsSavedU; return 1; })()`);
    await ev(`${tpl}?.remove()`);
  }

  // a template opened on A (a readable outline) that measures after the page shows B (an outline this code can't
  // read): A's note, not B's warning
  {
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const show = (id) => ev(`(() => { const nb = sagebrush.notebook; const s = { readOnly: false, id: ${JSON.stringify(id)} }; Object.defineProperty(nb, "store", { get: () => s, configurable: true }); return 1; })()`);
    await ev(`(() => { window.__gsStoreW = Object.getOwnPropertyDescriptor(sagebrush.notebook, "store"); return 1; })()`);
    const a = notebook(outline([1, 3, 1]));
    a.cells[1] = md("e1", "## Exercise 1. Sums\n\n![a dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)");
    await show("doc-wa");
    await load(a);
    await ev(`(() => { window.__gsDecode = HTMLImageElement.prototype.decode; window.__gsImgs = []; HTMLImageElement.prototype.decode = function () { return new Promise((r) => window.__gsImgs.push(r)); }; return 1; })()`);
    await openT();
    await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000);
    await show("doc-wb");
    await load(notebook({ gradescope: { v: 2 } }));
    await ev(`(() => { HTMLImageElement.prototype.decode = window.__gsDecode; window.__gsImgs.forEach((r) => r()); return 1; })()`);
    const t = await until(`${tpl} && !/Measuring/.test(${tpl}.innerText)`, 20000) && (await ev(`${tpl}.innerText`));
    ok(/Saved in this notebook/.test(t) && !/couldn't be read/.test(t), `a template that measures after the page shows another notebook with an unreadable outline keeps its own note: ${String(t).replace(/\s+/g, " ").slice(0, 240)}`);
    await ev(`${tpl}?.remove()`);
    await ev(`(() => { const nb = sagebrush.notebook; if (window.__gsStoreW) Object.defineProperty(nb, "store", window.__gsStoreW); else delete nb.store; return 1; })()`);
  }

  // a template reopened on A while its write is pending, the page then showing B, which has no outline: A's note once
  // the write lands is about A's outline; and so is the note of the dialog that made the write
  for (const reopened of [true, false]) {
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const show = (id) => ev(`(() => { const s = { readOnly: false, id: ${JSON.stringify(id)} }; Object.defineProperty(sagebrush.notebook, "store", { get: () => s, configurable: true }); return 1; })()`);
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsStoreP = Object.getOwnPropertyDescriptor(nb, "store"); window.__gsSavedP = nb.saved; nb.saved = () => new Promise((r) => (window.__gsLand = r)); return 1; })()`);
    await show(`doc-pa${reopened}`);
    await load(notebook(outline([1, 3, 1])));
    await openT();
    await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring/.test(${tpl}.innerText)`, 20000);
    await click("Save outline");
    if (reopened) {
      await ev(`${tpl}.remove()`);
      await openT();
      await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring/.test(${tpl}.innerText)`, 20000);
    }
    const waiting = await ev(`${tpl}.innerText`);
    await show("doc-pb");
    await load(notebook({}));
    await ev(`(() => { window.__gsLand(); return 1; })()`);
    await until(`!/Saving…/.test(${tpl}.innerText)`, 5000);
    const t = await ev(`${tpl}.innerText`);
    ok(/Saving…/.test(waiting) && /Saved in this notebook/.test(t) && !/Not saved yet/.test(t), `a template ${reopened ? "opened again" : "left open"} as its outline is written says it is saved, the page showing a notebook without one by then: ${t.replace(/\s+/g, " ").slice(-260)}`);
    await ev(`${tpl}?.remove()`);
    await ev(`(() => { const nb = sagebrush.notebook; if (window.__gsStoreP) Object.defineProperty(nb, "store", window.__gsStoreP); else delete nb.store; nb.saved = window.__gsSavedP; return 1; })()`);
  }

  // a failed save is its notebook's own: another notebook then shown in this page, with its own store, has its own status
  {
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsStoreA = Object.getOwnPropertyDescriptor(nb, "store"); window.__gsSavedA = nb.saved; const a = { readOnly: false }; Object.defineProperty(nb, "store", { get: () => a, configurable: true }); nb.saved = () => Promise.reject(new Error("the write timed out")); return 1; })()`);
    await load(notebook({}));
    await openT();
    await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4`, 20000);
    await click("Save outline");
    ok(await until(`/Not saved: the write timed out/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000), "a save that times out in one notebook says so");
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    await ev(`(() => { const nb = sagebrush.notebook; const b = { readOnly: false }; Object.defineProperty(nb, "store", { get: () => b, configurable: true }); nb.saved = () => Promise.resolve(); return 1; })()`);
    await load(notebook(outline([1, 3, 1])));
    await openT();
    await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000);
    const tb = await ev(`document.querySelector("dialog.gs-tpl").innerText`);
    ok(!/Not saved/.test(tb) && /Saved in this notebook/.test(tb), `...and another notebook shown next in the page has its own saved status, not that failure: ${tb.replace(/\s+/g, " ").slice(0, 160)}`);
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    await ev(`(() => { const nb = sagebrush.notebook; if (window.__gsStoreA) Object.defineProperty(nb, "store", window.__gsStoreA); else delete nb.store; nb.saved = window.__gsSavedA; return 1; })()`);
  }

  // documents named by their store's id (a new store object each time one is opened): a failure the notebook says is
  // a notebook left behind's is never the shown one's; the document left gets it, and has it again when opened again
  {
    const noteT = () => ev(`document.querySelector("dialog.gs-tpl").innerText`);
    const show = (id) => ev(`(() => { const nb = sagebrush.notebook; const s = { readOnly: false, id: ${JSON.stringify(id)} }; Object.defineProperty(nb, "store", { get: () => s, configurable: true }); return 1; })()`);
    const settled = `document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring|Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`;
    // (the notebook's own key for A, taken as A's write is made: what its saved() names a notebook left by)
    const leftError = `Object.assign(new Error("Homework A, a notebook you left: the write timed out"), { left: window.__gsKeyA })`;
    await ev(`(() => { const nb = sagebrush.notebook; window.__gsStoreA = Object.getOwnPropertyDescriptor(nb, "store"); window.__gsSavedA = nb.saved; return 1; })()`);
    // (A's write still under way as B is shown; it fails once A has been left)
    await show("doc-a");
    await load(notebook({}));
    await openT();
    await until(settled, 20000);
    await ev(`(() => { window.__gsKeyA = sagebrush.notebook.docKey; sagebrush.notebook.saved = () => new Promise((_, no) => { window.__gsFailA = no; }); return 1; })()`);
    await click("Save outline");
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    await show("doc-b");
    await load(notebook(outline([1, 3, 1])));
    await ev(`(window.__gsFailA(${leftError}), 1)`);
    // (B's own save: the notebook's saved() still rejects naming A, left; B's write is not that failure)
    await ev(`(() => { sagebrush.notebook.saved = () => Promise.reject(${leftError}); return 1; })()`);
    await openT();
    await until(settled, 20000);
    let t = await noteT();
    ok(!/Not saved/.test(t) && /Saved in this notebook/.test(t), `the document shown next doesn't take the failure of the one left: ${t.replace(/\s+/g, " ").slice(0, 160)}`);
    await click("Save outline");
    await until(`!/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000);
    t = await noteT();
    ok(!/Not saved/.test(t) && /Saved in this notebook/.test(t), `...nor does its own save, when the notebook names the one left: ${t.replace(/\s+/g, " ").slice(0, 160)}`);
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    // (A opened again, through a new store object with the same id: its failure comes back with it)
    await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
    await show("doc-a");
    await load(notebook({}));
    await openT();
    await until(settled, 20000);
    ok(/Not saved: Homework A, a notebook you left: the write timed out/.test(await noteT()), "...and the document left, opened again, still says its save failed, not \"Saved\"");
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    // (a template opened on A while A's write is under way, B shown before it has measured: it says A's write, which
    // fails as A is left)
    await ev(`(() => { window.__gsKeyA = sagebrush.notebook.docKey; sagebrush.notebook.saved = () => new Promise((_, no) => { window.__gsFailA = no; }); return 1; })()`);
    await openT();
    await until(settled, 20000);
    await click("Save outline");
    await ev(`(async () => {
      const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
      m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0", print: () => Promise.resolve() });
      const nb = sagebrush.notebook; const s = { readOnly: false, id: "doc-b" }; Object.defineProperty(nb, "store", { get: () => s, configurable: true });
      window.__gsFailA(${leftError});
      return 1;
    })()`);
    ok(await until(settled, 20000) && /Not saved: Homework A, a notebook you left/.test(await noteT()), `...and a template opened on it that measures after the page shows another says its write failed: ${(await noteT()).replace(/\s+/g, " ").slice(0, 160)}`);
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    // (A's write under way, B shown, then A opened again (a new store, the same id) before the write fails: the write
    // was the A left behind's, and A's template says it failed)
    await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
    await show("doc-a");
    await load(notebook(outline([1, 3, 1])));
    await openT();
    await until(settled, 20000);
    await click("Save outline");
    await until(`/Saved in this notebook/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000);
    await ev(`(() => { window.__gsKeyA = sagebrush.notebook.docKey; sagebrush.notebook.saved = () => new Promise((_, no) => { window.__gsFailA = no; }); return 1; })()`);
    await click("Remove outline");
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    await show("doc-b");
    await load(notebook({}));
    await show("doc-a");
    await load(notebook(outline([1, 3, 1])));
    await ev(`(window.__gsFailA(${leftError}), 1)`);
    await openT();
    await until(settled, 20000);
    t = await noteT();
    ok(/Not saved: Homework A, a notebook you left/.test(t) && !/Saved in this notebook/.test(t), `...and so does it opened again before a write made in it before fails: ${t.replace(/\s+/g, " ").slice(0, 160)}`);
    // (then a save that the notebook writes: Saved again)
    await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
    await click("Save outline");
    ok(await until(`/Saved in this notebook/.test(document.querySelector("dialog.gs-tpl").innerText)`, 5000), "...until a save of it is written");
    // (A's template left open as the page shows B: Save outline writes nothing into B and says why)
    const beforeB = await saved();
    await show("doc-b");
    await click("Save outline");
    t = await noteT();
    ok(/Not saved: the page now shows another notebook/.test(t) && !/Saved in this notebook/.test(t) && (await saved()) === beforeB, `a template left open as the page shows another notebook saves nothing into it, and says so: ${t.replace(/\s+/g, " ").slice(0, 160)}`);
    await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
    // (#5960: A's write still under way as B is shown and A opened again from disk, without it; the write then lands in
    // the reopened A: its template shows the outline now saved, unless its rows were edited meanwhile. Each case: what
    // A's write does, whether it lands as the template opens (still measuring) or once it has measured, and whether
    // the rows are edited first)
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const measuredT = `${tpl}.querySelectorAll("tr").length === 4 && !/Measuring/.test(${tpl}.innerText)`;
    const pagesOf = (row, n) => ev(`(() => { const i = [...${tpl}.querySelectorAll("tr")][${row}].querySelector("input[type=number]"); i.value = "${n}"; i.dispatchEvent(new Event("input")); return 1; })()`);
    const land = (meta) => `(() => { const nb = sagebrush.notebook; nb.setMeta({ metadata: ${JSON.stringify(meta)} }); window.__gsLand(); return 1; })()`;
    for (const [write, early, edit] of [["save", false, false], ["save", true, false], ["save", false, true], ["remove", false, false]]) {
      const what = `${write === "save" ? "a save of 7 pages" : "Remove outline"} landing ${early ? "as the reopened template measures" : "once it has measured"}${edit ? ", its rows edited first" : ""}`;
      await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
      await show("doc-a");
      await load(notebook(outline([2, 3, 1])));
      await openT();
      await until(settled, 20000);
      await ev(`(() => { sagebrush.notebook.saved = () => new Promise((r) => { window.__gsLand = r; }); return 1; })()`);
      if (write === "save") { await pagesOf(1, 7); await click("Save outline"); } else await click("Remove outline");
      await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
      await ev(`${tpl}?.remove()`);
      await show("doc-b");
      await load(notebook({}));
      // (the outline a template finds from the headings, B having none: what A's shows once its outline is removed)
      await openT();
      await until(settled, 20000);
      const found = JSON.stringify(await rowsT());
      await ev(`${tpl}?.remove()`);
      await show("doc-a");
      await load(notebook(outline([2, 3, 1])));
      const landed = write === "save" ? outline([7, 3, 1]) : {};
      if (early) await ev(`(async () => {
        const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
        void m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0" });
        return ${land(landed)};
      })()`);
      else {
        await openT();
        await until(measuredT, 20000);
        if (edit) await pagesOf(2, 4);
        await ev(land(landed));
      }
      ok(await until(`${measuredT} && !/Saving…/.test(${tpl}.innerText)`, 20000), `${what}: the template settles`);
      const rows = await rowsT();
      t = (await noteT()).replace(/\s+/g, " ");
      const removeShown = await ev(`![...${tpl}.querySelectorAll("button")].find((b) => b.textContent === "Remove outline").hidden`);
      if (edit) ok(JSON.stringify(rows.map((r) => r[1])) === "[2,4,1]" && /Changed since it was saved/.test(t), `${what}: the edited rows are kept, changed since the saved 7 pages: ${JSON.stringify(rows)} ${t.slice(0, 200)}`);
      else if (write === "save") ok(JSON.stringify(rows.map((r) => r[1])) === "[7,3,1]" && /Saved in this notebook/.test(t) && !/Changed since/.test(t) && removeShown, `${what}: the template shows the saved outline, Saved: ${JSON.stringify(rows)} ${t.slice(0, 200)}`);
      else ok(JSON.stringify(rows) === found && found !== JSON.stringify([["Exercise 1", 2, "1 page"], ["Exercise 2", 3, "1 page"], ["Exercise 3", 1, "1 page"]]) && /Not saved yet/.test(t) && !/Changed since|Saved in this notebook/.test(t) && !removeShown, `${what}: the template shows the outline found from the headings, not saved yet: ${JSON.stringify(rows)} ${t.slice(0, 200)}`);
      await ev(`${tpl}?.remove()`);
    }
    // (the same with the measuring held (an image in Exercise 1 not yet decoded), as the write lands: a title edited
    // while the reloaded rows are measured is kept; Save outline is held until they are measured, so the budgets of
    // rows not measured yet are never saved)
    {
      const dot = "![a dot](data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==)";
      const picNb = (meta) => { const d = notebook(meta); d.cells[1] = md("e1", `## Exercise 1. Sums\n\n${dot}`); return d; };
      const custom = (pages) => { const m = outline(pages); m.gradescope.exercises.forEach((e, i) => (e.id = `custom-${i + 1}`)); return m; };
      const hold = `(() => { window.__gsDecode = HTMLImageElement.prototype.decode; window.__gsImgs = []; HTMLImageElement.prototype.decode = function () { return new Promise((r) => window.__gsImgs.push(r)); }; return 1; })()`;
      const unhold = `(() => { HTMLImageElement.prototype.decode = window.__gsDecode; window.__gsImgs.splice(0).forEach((r) => r()); return 1; })()`;
      const saveHeld = `[...${tpl}.querySelectorAll("button")].find((b) => b.textContent === "Save outline").disabled`;
      const otherHeld = `[...${tpl}.querySelectorAll("button")].filter((b) => /^(Template PDF…|Copy)$/.test(b.textContent)).every((b) => b.disabled)`;
      // (A saved with meta, its write (made by act) still under way as B is shown; A opened again from disk; B's rows
      // as a template finds them from the headings returned)
      const stale = async (meta, act) => {
        await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
        await show("doc-a");
        await load(picNb(meta));
        await openT();
        await until(settled, 20000);
        await ev(`(() => { sagebrush.notebook.saved = () => new Promise((r) => { window.__gsLand = r; }); return 1; })()`);
        await act();
        await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
        await ev(`${tpl}?.remove()`);
        await show("doc-b");
        await load(picNb({}));
        await openT();
        await until(settled, 20000);
        const found = JSON.stringify(await rowsT());
        await ev(`${tpl}?.remove()`);
        await show("doc-a");
        await load(picNb(meta));
        return found;
      };
      // (a save of 7 pages lands once the reopened template has measured; Exercise 1 renamed while the reloaded rows
      // are measured)
      await stale(outline([2, 3, 1]), async () => { await pagesOf(1, 7); await click("Save outline"); });
      await openT();
      await until(`${measuredT} && /Saving…/.test(${tpl}.innerText)`, 20000);
      await ev(hold);
      await ev(land(outline([7, 3, 1])));
      const heldR = await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000);
      await ev(`(() => { const i = [...${tpl}.querySelectorAll("tr")][1].querySelector("input[type=text]"); i.value = "Sums"; i.dispatchEvent(new Event("input")); return 1; })()`);
      await ev(unhold);
      ok(await until(`${measuredT}`, 20000), "a save landing, then a title edited as the reloaded rows are measured: the template settles");
      let rows = await rowsT();
      t = (await noteT()).replace(/\s+/g, " ");
      ok(heldR && rows[0]?.[0] === "Sums" && JSON.stringify(rows.map((r) => r[1])) === "[7,3,1]" && /Changed since it was saved/.test(t), `...the title edited is kept, on the saved 7 pages, changed since it was saved: ${JSON.stringify(rows)} ${t.slice(0, 200)}`);
      await ev(`${tpl}?.remove()`);
      // (Remove outline of exercises with ids of their own lands as the reopened template first measures; Save outline
      // clicked while the rows found from the headings are still being measured)
      const found = await stale(custom([2, 3, 1]), () => click("Remove outline"));
      await ev(hold);
      await openT();
      const heldF = await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000);
      await ev(land({}));
      await sleep(300);
      const preF = await ev(`({ measuring: /Measuring/.test(${tpl}.innerText), held: ${tpl}.querySelectorAll("tr").length < 2 || ${saveHeld}, pdfCopy: ${otherHeld} })`);
      // (the measure of the rows read at open let finish; the next one, of the rows read again, may be held)
      await ev(`(() => { window.__gsImgs.splice(0).forEach((r) => r()); return 1; })()`);
      await until(`window.__gsImgs.length > 0 || (${measuredT})`, 10000);
      const midF = await ev(`({ measuring: /Measuring/.test(${tpl}.innerText), held: ${tpl}.querySelectorAll("tr").length < 2 || ${saveHeld}, pdfCopy: ${otherHeld} })`);
      await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
      await click("Save outline");
      await ev(unhold);
      ok(await until(`${measuredT} && !/Saving…/.test(${tpl}.innerText)`, 20000), "Remove outline landing as the reopened template measures, Save outline clicked: the template settles");
      rows = await rowsT();
      const kept = JSON.parse((await saved()) ?? "null");
      ok(heldF && preF?.measuring && preF.held && preF.pdfCopy && (!midF?.measuring || (midF.held && midF.pdfCopy)), `...Save outline, Template PDF… and Copy are held while the rows found from the headings are measured: ${JSON.stringify({ preF, midF })}`);
      ok(JSON.stringify(rows) === found && (kept === null || JSON.stringify(kept.exercises.map((e) => e.pages)) === JSON.stringify(JSON.parse(found).map((r) => r[1]))), `...and shows, and saves if anything, the measured budgets: ${JSON.stringify(rows)} (saved ${JSON.stringify(kept?.exercises?.map((e) => e.pages) ?? null)}, found ${found})`);
      await ev(`${tpl}?.remove()`);
      // (Remove outline lands once the reopened template has measured; Exercise 1's budget set while the rows found
      // from the headings are measured: the others still get their measured budgets, and Template PDF… and Copy are
      // held meanwhile)
      const foundR = JSON.parse(await stale(outline([2, 2, 2]), () => click("Remove outline")));
      await openT();
      await until(`${measuredT} && /Saving…/.test(${tpl}.innerText)`, 20000);
      await ev(hold);
      await ev(land({}));
      const heldB = await until(`/Measuring/.test(${tpl}.innerText) && window.__gsImgs.length > 0`, 10000);
      const midB = await ev(`({ save: ${saveHeld}, pdfCopy: ${otherHeld} })`);
      await pagesOf(1, 4);
      await ev(unhold);
      ok(await until(`${measuredT}`, 20000), "Remove outline landing, then a budget set as the rows found from the headings are measured: the template settles");
      rows = await rowsT();
      const wantB = JSON.stringify([4, ...foundR.slice(1).map((r) => r[1])]);
      const freed = await ev(`!${saveHeld} && [...${tpl}.querySelectorAll("button")].filter((b) => /^(Template PDF…|Copy)$/.test(b.textContent)).every((b) => !b.disabled)`);
      ok(heldB && midB?.save && midB.pdfCopy && freed, `...Save outline, Template PDF… and Copy held while they are measured, free after: ${JSON.stringify({ heldB, midB, freed })}`);
      await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
      await click("Save outline");
      await until(`/Saved in this notebook/.test(${tpl}.innerText)`, 5000);
      const keptB = JSON.parse((await saved()) ?? "null");
      ok(JSON.stringify(rows.map((r) => r[1])) === wantB && JSON.stringify(keptB?.exercises?.map((e) => e.pages)) === wantB, `...the budget set is kept and the others are measured, shown and saved as ${wantB}: ${JSON.stringify(rows)} (saved ${JSON.stringify(keptB?.exercises?.map((e) => e.pages) ?? null)})`);
      await ev(`${tpl}?.remove()`);
    }
    // (a save landing whose outline differs from the one read at open only in budgets that give both the same short
    // layout name (58afc5): the template still shows the outline saved)
    {
      const outline4 = (pages) => ({ gradescope: { v: 1, paper: "letter", exercises: pages.map((n, i) => ({ id: `exercise-${i + 1}`, title: `Exercise ${i + 1}`, cell: `e${i + 1}`, pages: n })) } });
      const nb4 = (meta) => { const d = notebook(meta); d.cells.push(md("e4", "## Exercise 4. More")); return d; };
      const settled4 = `${tpl}.querySelectorAll("tr").length === 5 && !/Measuring|Saving…/.test(${tpl}.innerText)`;
      await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
      await show("doc-a");
      await load(nb4(outline4([16, 7, 12, 1])));
      await openT();
      await until(settled4, 20000);
      await ev(`(() => { sagebrush.notebook.saved = () => new Promise((r) => { window.__gsLand = r; }); return 1; })()`);
      await pagesOf(1, 7); await pagesOf(2, 15); await pagesOf(3, 18);
      await click("Save outline");
      await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
      await ev(`${tpl}?.remove()`);
      await show("doc-b");
      await load(nb4({}));
      await show("doc-a");
      await load(nb4(outline4([16, 7, 12, 1])));
      await openT();
      await until(`${tpl}.querySelectorAll("tr").length === 5 && !/Measuring/.test(${tpl}.innerText)`, 20000);
      await ev(land(outline4([7, 15, 18, 1])));
      ok(await until(settled4, 20000), "a save landing with the same short layout name as the outline read at open: the template settles");
      const rows = await rowsT();
      t = (await noteT()).replace(/\s+/g, " ");
      ok(JSON.stringify(rows.map((r) => r[1])) === "[7,15,18,1]" && /Saved in this notebook/.test(t), `...and shows the outline saved, not the one read at open: ${JSON.stringify(rows)} ${t.slice(0, 200)}`);
      // (a budget changed to give the same short name as the saved outline's: changed, not Saved)
      await pagesOf(1, 16); await pagesOf(2, 7); await pagesOf(3, 12);
      t = (await noteT()).replace(/\s+/g, " ");
      ok(/Changed since it was saved/.test(t) && !/Saved in this notebook/.test(t), `...and budgets changed to others with the same short name say changed since it was saved: ${t.slice(0, 200)}`);
      await ev(`${tpl}?.remove()`);
    }
    // (A's write and then B's under way, C shown, then both writes fail as notebooks left, in either order: each
    // template says its own write's failure, not the one that failed last)
    for (const order of [["a", "b"], ["b", "a"]]) {
      for (const d of ["a", "b"]) {
        await show(`doc-${d}`);
        await load(notebook({}));
        await openT();
        await until(settled, 20000);
        await ev(`(() => { window.__gsKey_${d} = sagebrush.notebook.docKey; sagebrush.notebook.saved = () => new Promise((_, no) => { window.__gsFail_${d} = no; }); return 1; })()`);
        await click("Save outline");
        await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
      }
      await show("doc-c");
      await load(notebook({}));
      for (const d of order) await ev(`(window.__gsFail_${d}(Object.assign(new Error("Homework ${d.toUpperCase()}: the write timed out"), { left: window.__gsKey_${d} })), 1)`);
      await ev(`(() => { sagebrush.notebook.saved = () => Promise.resolve(); return 1; })()`);
      for (const d of ["a", "b"]) {
        await show(`doc-${d}`);
        await load(notebook({}));
        await openT();
        await until(settled, 20000);
        t = await noteT();
        ok(new RegExp(`Not saved: Homework ${d.toUpperCase()}: the write timed out`).test(t), `writes of two notebooks left failing in the order ${order}: ${d.toUpperCase()}'s template says its own failure: ${t.replace(/\s+/g, " ").slice(0, 160)}`);
        await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
      }
    }
    await ev(`(() => { const nb = sagebrush.notebook; if (window.__gsStoreA) Object.defineProperty(nb, "store", window.__gsStoreA); else delete nb.store; nb.saved = window.__gsSavedA; return 1; })()`);
    // (the same through the notebook's own save queue and stores: A's write held, then B's (each notebook's its own), C shown;
    // A's times out, then B's times out too or is written. saved() names only A, the first left that failed, to both
    // templates: A's says A's timeout, B's its own timeout, or Saved when B's outline was written)
    const docOfName = (n) => ({ ...notebook({}), name: `Homework ${n}` });
    await ev(`(() => {
      window.__gsStores = {};
      window.__gsMk = (id, doc) => (window.__gsStores[id] = { id, readOnly: false, doc, mode: "ok", held: [],
        load() { return JSON.parse(JSON.stringify(this.doc)); },
        save(d) {
          const settle = (ok, no) => (this.mode === "fail" ? no(new Error("write " + id + " timed out")) : ((this.doc = d), ok(undefined)));
          return this.mode === "hold" ? new Promise((ok, no) => this.held.push({ ok, no, settle })) : new Promise(settle);
        },
        release(mode) { this.mode = mode; for (const h of this.held.splice(0)) h.settle(h.ok, h.no); } });
      return 1;
    })()`);
    for (const bOk of [false, true]) {
      for (const n of ["A", "B"]) {
        await ev(`(async () => { const s = window.__gsMk("q${n}", ${JSON.stringify(docOfName(n))}); await sagebrush.notebook.attach(s); s.mode = "hold"; return 1; })()`);
        await openT();
        await until(settled, 20000);
        await click("Save outline");
        await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
      }
      await ev(`(async () => { await sagebrush.notebook.attach(window.__gsMk("qC", ${JSON.stringify(docOfName("C"))})); return 1; })()`);
      await ev(`(async () => { const s = window.__gsStores; s.qA.release("fail"); s.qB.release(${bOk ? `"ok"` : `"fail"`}); await sagebrush.notebook.saved().catch(() => {}); await new Promise((r) => setTimeout(r, 50)); return 1; })()`);
      for (const n of ["A", "B"]) {
        await ev(`(async () => { await sagebrush.notebook.attach(window.__gsStores.q${n}); return 1; })()`);
        await openT();
        await until(settled, 20000);
        t = await noteT();
        const mine = n === "B" && bOk;
        ok(mine ? /Saved in this notebook/.test(t) && !/Not saved/.test(t) : new RegExp(`Not saved: Homework ${n}, a notebook you left: write q${n} timed out`).test(t), `through the notebook's save queue, B's write ${bOk ? "written" : "timed out"}: ${n}'s template says ${mine ? "Saved" : "its own timeout"}: ${t.replace(/\s+/g, " ").slice(0, 200)}`);
        await ev(`document.querySelector("dialog.gs-tpl")?.remove()`);
      }
      await ev(`(() => { const nb = sagebrush.notebook; nb.detach(); nb.discardUnsaved(); return 1; })()`);
    }
  }

  // through the notebook's own save queue: A's template left open while its outline is written, the page showing B by
  // then.  A's write fails, B's own failing or not; or A's file was changed by something else, its text kept
  // as a copy only, or not at all: never "Saved"; A's written: Saved
  for (const [aOk, bOk, how] of [[false, true, "fail"], [false, false, "fail"], [false, true, "copy"], [false, true, "lost"], [true, true, "ok"]]) {
    const docOfName = (n) => ({ ...notebook({}), name: `Homework ${n}` });
    await ev(`(async () => { const s = window.__gsMk("rA", ${JSON.stringify(docOfName("A"))}); await sagebrush.notebook.attach(s); s.mode = "hold"; return 1; })()`);
    await openT();
    await until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000);
    await click("Save outline");
    await ev(`(async () => { const s = window.__gsMk("rB", ${JSON.stringify(docOfName("B"))}); const nb = sagebrush.notebook; await nb.attach(s); s.mode = "${bOk ? "ok" : "fail"}"; sagebrush.notebook.setMeta({ metadata: { x: 1 } }); const a = window.__gsStores.rA;
      window.__gsCopy = ${how === "copy" ? "nb.onDetachedConflict(async () => {})" : how === "lost" ? 'nb.onDetachedConflict(async () => { throw new Error("no room"); })' : "undefined"};
      if (${how === "copy" || how === "lost"}) a.held.splice(0).forEach((h) => h.no(Object.assign(new Error("changed by something else"), { replaced: true })));
      else a.release("${how}");
      return 1; })()`);
    await until(`!/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
    const t = await ev(`document.querySelector("dialog.gs-tpl").innerText`);
    ok(!/Saving…/.test(t) && (aOk ? /Saved in this notebook/.test(t) && !/Not saved/.test(t) : (how === "lost" ? /Not saved: no room/ : /Not saved: Homework A/).test(t) && !/Saved in this notebook/.test(t)), `A's template left open, its write ${{ ok: "made", fail: "failing", copy: "kept as a copy only", lost: "kept nowhere" }[how]}, B's ${bOk ? "made" : "failing"}: ${aOk ? "Saved" : "Not saved"}: ${t.replace(/\s+/g, " ").slice(-240)}`);
    await ev(`(() => { document.querySelector("dialog.gs-tpl")?.remove(); const nb = sagebrush.notebook; if (window.__gsCopy !== undefined) nb.onDetachedConflict(window.__gsCopy); nb.detach(); nb.discardUnsaved(); return 1; })()`);
  }

  // A's outline kept as a copy only, A being shown again by then: not "Saved" either; and it still says so once an
  // outline of B's has been saved in between; made at last: Saved
  {
    const docOfName = (n) => ({ ...notebook({}), name: `Homework ${n}` }), tpl = () => ev(`document.querySelector("dialog.gs-tpl").innerText`);
    const ready = () => until(`document.querySelectorAll("dialog.gs-tpl tr").length === 4 && !/Measuring|Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 20000);
    const attach = (k, n, mode) => ev(`(async () => { const s = window.__gsMk(${JSON.stringify(k)}, ${JSON.stringify(docOfName(n))}); await sagebrush.notebook.attach(s); s.mode = "${mode}"; return 1; })()`);
    await attach("rA", "A", "hold");
    await openT(); await ready();
    await click("Save outline");
    await ev(`(async () => { const nb = sagebrush.notebook, a = window.__gsStores.rA; window.__gsCopy = nb.onDetachedConflict(async () => {}); await nb.attach(window.__gsMk("rB", ${JSON.stringify(docOfName("B"))})); const back = nb.attach(window.__gsMk("rA", ${JSON.stringify(docOfName("A"))})); await new Promise((r) => setTimeout(r, 100)); a.held.splice(0).forEach((h) => h.no(Object.assign(new Error("changed by something else"), { replaced: true }))); await back; return 1; })()`);
    await until(`!/Saving…/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
    let t = await tpl();
    ok(/Not saved: Homework A/.test(t) && !/Saved in this notebook/.test(t), `A's outline kept as a copy only, A shown again: Not saved: ${t.replace(/\s+/g, " ").slice(-240)}`);
    await attach("rB", "B", "ok");
    await openT(); await ready(); await click("Save outline");
    await until(`/Saved in this notebook/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000);
    ok(true, "B's outline saved in between: Saved");
    await attach("rA", "A", "ok");
    await openT(); await ready();
    t = await tpl();
    ok(/Not saved: Homework A/.test(t), `A's template opened again after that: still Not saved: ${t.replace(/\s+/g, " ").slice(-240)}`);
    await click("Save outline");
    ok(await until(`/Saved in this notebook/.test(document.querySelector("dialog.gs-tpl").innerText) && !/Not saved/.test(document.querySelector("dialog.gs-tpl").innerText)`, 10000), "A's outline saved at last: Saved");
    await ev(`(() => { document.querySelector("dialog.gs-tpl")?.remove(); const nb = sagebrush.notebook; nb.onDetachedConflict(window.__gsCopy); nb.detach(); nb.discardUnsaved(); return 1; })()`);
  }

  // (#5971) an outline this page can't read (an unknown version): Remove outline isn't offered while the exercises are
  // first measured, before the dialog says it can't be read; clicked then, it deletes nothing
  {
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    await load(notebook({ gradescope: { v: 2 } }));
    const during = await ev(`(async () => {
      const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
      void m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0" });
      const d = ${tpl};
      const b = [...d.querySelectorAll("button")].find((x) => x.textContent === "Remove outline");
      const r = { measuring: /Measuring/.test(d.textContent), hidden: b.hidden, disabled: b.disabled };
      b.click();
      return r;
    })()`);
    ok(during?.measuring && during.hidden && during.disabled && (await saved()) === `{"v":2}`, `an unreadable outline: no Remove outline while the exercises are first measured, and the outline stays (${JSON.stringify(during)}, ${await saved()})`);
    ok(await until(`!/Measuring/.test(${tpl}.innerText) && /The saved outline couldn't be read/.test(${tpl}.innerText)`, 20000) && (await saved()) === `{"v":2}`, "...until the dialog says it can't be read");
    await ev(`${tpl}?.remove()`);
  }

  // (#5971) A's write of a 7-page Exercise 2 under way, B shown, A opened again over its older copy (2 pages): once the
  // write is made, A's template shows the outline saved, 7 pages, "Saved", not the older one "Changed since it was
  // saved", also when it is made while the exercises are first measured; an outline changed in the dialog meanwhile
  // (a budget, or the paper while the exercises are first measured) is kept, and said changed, as is a budget typed
  // into the outline written while it is measured again; a dialog whose document is no longer shown keeps its own
  {
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const settled = `${tpl}.querySelectorAll("tr").length === 4 && !/Measuring|Saving…/.test(${tpl}.innerText)`;
    const budgets = () => ev(`[...${tpl}.querySelectorAll("tr")].slice(1).map((r) => Number(r.querySelector("input[type=number]").value))`);
    const budget = (n) => ev(`(() => { const i = [...${tpl}.querySelectorAll("tr")][2].querySelector("input[type=number]"); i.value = "${n}"; i.dispatchEvent(new Event("input")); return 1; })()`);
    const docA = { ...notebook(outline([1, 2, 1])), name: "Homework A" }, docB = { ...notebook(outline([4, 4, 4], "a4")), name: "Homework B" };
    await ev(`(() => {
      window.__gsRs = {};
      // (as a browser's store, whose saves are applied to the notebook shown when they land: it opens before they do)
      window.__gsMkR = (id, doc) => (window.__gsRs[id] = { id, appliesSaves: true, readOnly: false, doc, hold: false, held: [], subs: new Set(),
        load() { return JSON.parse(JSON.stringify(this.doc)); },
        subscribe(f) { this.subs.add(f); return () => this.subs.delete(f); },
        save(d) {
          const write = (ok) => { this.doc = JSON.parse(JSON.stringify(d)); ok(undefined); for (const f of this.subs) f(this.load()); };
          return this.hold ? new Promise((ok) => this.held.push(() => write(ok))) : new Promise(write);
        },
        release() { this.hold = false; for (const w of this.held.splice(0)) w(); } });
      return 1;
    })()`);
    const typedT = `${tpl}.querySelector("input[type=number]") && [...${tpl}.querySelectorAll("tr")][2].querySelector("input[type=number]").value`;
    for (const mode of ["after", "measuring", "edit", "paper", "typed", "away"]) {
      const edit = mode === "edit";
      await ev(`(async () => { const s = window.__gsMkR("r${mode}", ${JSON.stringify(docA)}); await sagebrush.notebook.attach(s); s.hold = true; return 1; })()`);
      await openT();
      await until(settled, 20000);
      await budget(7);
      await click("Save outline");
      await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
      await ev(`${tpl}?.remove()`);
      await ev(`(async () => { await sagebrush.notebook.attach(window.__gsMkR("r${mode}B", ${JSON.stringify(docB)})); return 1; })()`);
      await ev(`(async () => { await sagebrush.notebook.attach(window.__gsRs["r${mode}"]); return 1; })()`);
      if (mode === "measuring" || mode === "paper") await ev(`(async () => {
        const m = await import(new URL("sagebrush-gradescope.js", location.href).href);
        void m.openTemplate({ nb: sagebrush.notebook, title: "Homework 0" });
        if (${mode === "paper"}) { const p = ${tpl}.querySelector("select"); p.value = "a4"; p.dispatchEvent(new Event("change")); }
        else window.__gsRs["r${mode}"].release();
        return 1;
      })()`);
      else await openT();
      await until(`${tpl}.querySelectorAll("tr").length === 4 && !/Measuring/.test(${tpl}.innerText)`, 20000);
      const before = mode === "measuring" ? [1, 2, 1] : await budgets();
      if (edit) await budget(5);
      if (mode === "away") await ev(`(async () => { await sagebrush.notebook.attach(window.__gsRs["r${mode}B"]); return 1; })()`);
      // (typed: 5 into the outline written as soon as it shows, while it is measured again)
      const typing = mode === "typed" && await ev(`new Promise((done) => {
        const mo = new MutationObserver(() => {
          if (${typedT} !== "7") return;
          mo.disconnect();
          const i = [...${tpl}.querySelectorAll("tr")][2].querySelector("input[type=number]");
          const measuring = /Measuring/.test(${tpl}.querySelector(".sub").textContent);
          i.value = "5"; i.dispatchEvent(new Event("input"));
          done(measuring);
        });
        mo.observe(${tpl}, { childList: true, subtree: true });
        window.__gsRs["r${mode}"].release();
      })`);
      if (mode !== "measuring" && mode !== "typed") await ev(`(window.__gsRs["r${mode}"].release(), 1)`);
      const written = await until(`window.__gsRs["r${mode}"].doc.metadata?.gradescope?.exercises?.[1]?.pages === 7`, 5000);
      await until(settled, 20000);
      const t = (await ev(`${tpl}.innerText`)).replace(/\s+/g, " ");
      const after = await budgets();
      const paperT = await ev(`${tpl}.querySelector("select").value`);
      if (mode === "paper") ok(written && after[1] === 2 && paperT === "a4" && /Changed since it was saved/.test(t), `...and keeps the paper chosen while the exercises are first measured, said changed: ${paperT} ${JSON.stringify(after)}: ${t.slice(0, 200)}`);
      else if (mode === "typed") ok(typing && written && after[1] === 5 && /Changed since it was saved/.test(t), `...and keeps a budget typed into the outline written while it is measured again, said changed (typed while measuring: ${typing}): ${JSON.stringify(after)}: ${t.slice(0, 200)}`);
      else if (mode === "away") ok(written && JSON.stringify(after) === "[1,2,1]" && paperT === "letter", `...and a template whose document is no longer shown keeps its own outline, not the one shown: ${paperT} ${JSON.stringify(after)}: ${t.slice(0, 200)}`);
      else if (!edit) ok(before[1] === 2 && written && after[1] === 7 && /Saved in this notebook/.test(t) && !/Changed since it was saved/.test(t), `a template opened over an older copy while its write is made shows the outline written once it is (${mode}): ${JSON.stringify(before)} -> ${JSON.stringify(after)}: ${t.slice(0, 200)}`);
      else ok(written && after[1] === 5 && /Changed since it was saved/.test(t), `...and keeps an outline changed in it meanwhile, said changed: ${JSON.stringify(after)}: ${t.slice(0, 200)}`);
      await ev(`${tpl}?.remove()`);
    }
    await ev(`(() => { const nb = sagebrush.notebook; nb.detach(); nb.discardUnsaved(); return 1; })()`);
  }

  // (#5971, review round 2) A's Remove outline written while A is opened again over its older copy: the outline found
  // from the headings is drawn at once, and a budget typed into Exercise 1 before it is measured leaves Exercise 2 its
  // own: the handout's pages plus one, not the placeholder
  {
    const tpl = `document.querySelector("dialog.gs-tpl")`;
    const two = (pages) => ({ gradescope: { v: 1, paper: "letter", exercises: [
      { id: "exercise-1", title: "Old 1", cell: "e1", pages: pages[0] }, { id: "exercise-2", title: "Old 2", cell: "e2", pages: pages[1] }] } });
    const long = Array.from({ length: 150 }, (_, i) => `x${i} = ${i}`).join("\n");
    const docA = { mode: "python", name: "Homework A", metadata: two([2, 2]), cells: [
      md("f0", "# Homework A"), md("e1", "## Exercise 1. Sums"), { id: "c1", code: "1 + 1", outputs: [] },
      md("e2", "## Exercise 2. Long"), { id: "c2", code: long, outputs: [] }] };
    const docB = { ...notebook({}), name: "Homework B" };
    await ev(`(async () => { const s = window.__gsMkR("rr", ${JSON.stringify(docA)}); await sagebrush.notebook.attach(s); s.hold = true; return 1; })()`);
    await openT();
    await until(`${tpl}.querySelectorAll("tr").length === 3 && !/Measuring/.test(${tpl}.innerText)`, 20000);
    await click("Remove outline");
    await until(`/Saving…/.test(${tpl}.innerText)`, 5000);
    await ev(`${tpl}?.remove()`);
    await ev(`(async () => { await sagebrush.notebook.attach(window.__gsMkR("rrB", ${JSON.stringify(docB)})); return 1; })()`);
    await ev(`(async () => { await sagebrush.notebook.attach(window.__gsRs.rr); return 1; })()`);
    await openT();
    await until(`${tpl}.querySelectorAll("tr").length === 3 && !/Measuring/.test(${tpl}.innerText)`, 20000);
    // (5 typed into Exercise 1 as soon as the headings' outline shows, while it is measured)
    const typing = await ev(`new Promise((done) => {
      const first = () => [...${tpl}.querySelectorAll("tr")][1]?.querySelector("input[type=text]")?.value;
      const mo = new MutationObserver(() => {
        if (first() !== "Exercise 1") return;
        mo.disconnect();
        const i = [...${tpl}.querySelectorAll("tr")][1].querySelector("input[type=number]");
        const measuring = /Measuring/.test(${tpl}.querySelector(".sub").textContent);
        i.value = "5"; i.dispatchEvent(new Event("input"));
        done(measuring);
      });
      mo.observe(${tpl}, { childList: true, subtree: true });
      window.__gsRs.rr.release();
    })`);
    await until(`!/Measuring|Saving…/.test(${tpl}.innerText)`, 20000);
    const takes = await ev(`Number([...${tpl}.querySelectorAll("tr")][2].children[2].textContent.match(/\\d+/)?.[0] ?? 0)`);
    await click("Save outline");
    await until(`!/Saving…/.test(${tpl}.innerText) && /Saved in this notebook|Not saved/.test(${tpl}.innerText)`, 10000);
    const got = await ev(`JSON.stringify(sagebrush.notebook.snapshot().metadata?.gradescope?.exercises?.map((e) => e.pages) ?? null)`);
    ok(typing && takes >= 2 && got === JSON.stringify([5, takes + 1]), `a budget typed into the headings' outline before it is measured leaves the other exercise its own budget (typed while measuring: ${typing}, Exercise 2 takes ${takes}): saved ${got}`);
    await ev(`${tpl}?.remove()`);
    await ev(`(() => { const nb = sagebrush.notebook; nb.detach(); nb.discardUnsaved(); return 1; })()`);
  }

  // nothing to lay out
  await load({ mode: "python", cells: [md("m", "# Notes"), { id: "c", code: "1", outputs: [] }] });
  await open();
  ok(await until(`/no exercises marked/.test(document.querySelector("dialog.gs-dlg")?.innerText ?? "")`, 10000), "a notebook without exercises is told so, and how they are found");
} catch (e) {
  ok(false, `threw: ${e?.stack ?? e}`);
} finally {
  await done();
}
console.log(failures ? `${failures} failed` : "all passed");
process.exit(failures ? 1 : 0);
