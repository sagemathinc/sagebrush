// ci: web-runner order=404 runner=bun chrome
// A notebook edit that changes only a Markdown cell's attachments, saved through the real journal store in headless
// Chromium (IndexedDB), released and loaded again: the saved record and the reloaded notebook hold exactly the
// attachments submitted (Codex B06: the history's record comparison dropped every nested key, so such an edit was
// reported saved but kept the previous bytes). Cases: an attachment's bytes replaced in place, its MIME type changed, a
// second one added, one of two removed, and one of two replaced while the other stays. Then a raw cell's PNG through
// the editor (#21909): a save that doesn't touch it, a save of its own text, the history's latest version and a revert
// (history.docAt, then the editor's replace) each keep it byte for byte, in the stored record and after a reload.
// Then a notebook with such a PNG opened in the artifact pane and closed unchanged (#21920): no copy is left beside it.
//   CHROME=google-chrome bun web/notebook/test-attachment-save.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-attsave-site-")), profile = mkdtempSync(join(tmpdir(), "sb-attsave-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
    `export { pageWorkerLine, sandboxed } from ${J(join(web, "notebook/page-worker.js"))};`,
    `export { pageKernel, sealedWorker } from ${J(join(web, "notebook/page-kernel.ts"))};`,
    `export { browserLocation } from ${J(join(web, "workspace/location-browser.ts"))};`,
    `export { fileTools } from ${J(join(web, "agents/om/file-tools.ts"))};`,
    `export { mountNotebook } from ${J(join(web, "agents/notebook-artifact.ts"))};`,
    `export { wholeNotebook } from ${J(join(web, "agents/notebook-whole.ts"))};`,
    `export { docValue } from ${J(join(web, "workspace/notebook-form.ts"))};`,
    // (what the pane takes from the site's own bundles, below)
    `export * from ${J(join(web, "notebook/history.js"))};`,
    `export { journalClasses, pageControls } from ${J(join(web, "notebook/journal.js"))};`,
    `export { fromFile, toIpynb } from ${J(join(web, "notebook/ipynb.js"))};`,
    `export { IdbStore, IdbPatchStore, openHistoryDb } from ${J(join(web, "workspace/index.ts"))};`,
    `export * as W from ${J(join(web, "workspace/index.ts"))};`,
    `export * as N from ${J(join(web, "notebook/journal.js"))};`,
    `export * as H from ${J(join(web, "notebook/history.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(String(b.logs));
  copyFileSync(join(here, "test-attachment-save.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<script type="module" src="/page.js"></script>');
  // (a MyST notebook's directives, its own asset, as web/build.ts makes it)
  const my = await Bun.build({ entrypoints: [join(web, "myst/index.ts")], outdir: site, naming: "sagebrush-myst.js", target: "browser", format: "esm" });
  if (!my.success) throw new Error(String(my.logs));
  // (the pane loads these two of the site's bundles by name: here the same modules, so one copy of the stores)
  for (const f of ["sagebrush-notebook.js", "sagebrush-history.js"]) writeFileSync(join(site, f), 'export * from "/all.js";');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js", "/sagebrush-myst.js": "sagebrush-myst.js", "/sagebrush-notebook.js": "sagebrush-notebook.js", "/sagebrush-history.js": "sagebrush-history.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore", detached: true });
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await (await fetch(`http://127.0.0.1:${port}/json`, { signal: AbortSignal.timeout(5000) })).json();
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await Promise.race([new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }), sleep(5000).then(() => { throw new Error("DevTools socket timeout"); })]);
  let n = 0;
  const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? "exception"); };
  // (every CDP call with its own deadline)
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms);
    pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); });
    ws.send(J({ id, method, params }));
  });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  for (let i = 0; i < 200 && !(await ev("window.ready === true").catch(() => false)); i++) await sleep(50);
  // (first: nothing here has turned sync's journal on yet)
  const off = await ev("window.runCloseOff()", 60000), os = off?.saved, or = off?.refused;
  check(os?.marked && !os.writer && os.closed && J(os.codes) === J(["x = 2"]) && os.files.length === 1 && os.said.length === 0, "saved without sync's journal, a change its autosave stored, then closed: no copy kept beside it (#22281)", off);
  check(or?.marked && or.closed && J(or.codes) === J(["x = 3"]) && or.files.length === 2 && J(or.copy) === J([["code", "x = 4"]]) && !or.copyMarked && or.said.length > 0, "the same, a later change's save refused, closed: that change kept as a copy, without the store's own mark", or);
  const oo = off?.overlapped;
  check(oo?.closed && J(oo.codes) === J(["x = 1"]) && oo.files.length === 2 && J(oo.copy) === J([["code", "x = 2"]]) && oo.said.some((t) => /kept as/.test(t)), "typed again while a save is under way, then closed, the later save refused: what was typed last kept as a copy, and said", oo);
  const results = await ev("window.run()", 120000);
  check(Array.isArray(results) && results.length === 5, "five attachment-only edits saved and reloaded", results);
  for (const r of results ?? []) {
    check(r.answer === true || r.answer?.saved === true || (r.answer && !r.answer.refused && !/not saved/.test(String(r.answer))), `${r.what}: reported saved`, r.answer);
    check(J(r.saved) === J(r.want), `${r.what}: the saved record holds the attachments submitted`, { want: r.want, saved: r.saved });
    check(J(r.reloaded) === J(r.want), `${r.what}: reloaded by a new store, the same attachments`, { want: r.want, reloaded: r.reloaded });
  }
  const raw = await ev("window.rawResults");
  check(raw.writer && raw.png, "editor holds the journal lock with a raw PNG in storage", raw);
  for (const how of ["edit", "write"]) {
    const r = raw[how];
    check(r.error && /journal.*raw cell attachments|TimeTravel.*raw cell attachments/.test(r.text) && r.unchanged,
      `${how} refused without changing the open notebook or its revision`, r);
  }
  if ("retry" in raw) check(raw.retry, "retry after closing the editor keeps the PNG", raw.reply);
  check(raw.requests === 0, "no write offered to the editor", raw);
  // (a raw cell's attachments through the editor, its history and a revert: the PNG byte for byte, #21909)
  const re = await ev("window.runRawEditor()", 120000);
  check(re?.start === true, "raw editor: the PNG is stored before the editor opens", re);
  for (const k of ["markdown", "rawText", "revert"]) {
    const r = re?.[k];
    check(r?.saved === true, `${r?.what ?? k}: saved`, r);
    check(r?.kept === true, `${r?.what ?? k}: the stored raw cell keeps its PNG byte for byte`, r?.raw);
    check(r?.reloaded === true, `${r?.what ?? k}: a new store's load keeps the PNG`, r);
  }
  check(re?.revert?.restored === true, "a revert to an earlier version: the raw cell's text is the version's", re?.revert);
  check(re?.version?.versions > 0 && re?.version?.kept === true, "the history's latest version keeps the raw cell's PNG byte for byte", re?.version);
  check(re?.older?.found === true, "the history holds the version with the earlier PNG", re?.older);
  check(re?.older?.saved === true, "a revert to the version with the earlier PNG: the stored raw cell holds that PNG byte for byte", re?.older?.raw);
  check(re?.older?.reloaded === true, "a revert to the version with the earlier PNG: a new store's load holds it", re?.older);
  check(re?.fewer?.found === true && re?.fewer?.saved === true, "a revert from attachments x and y to the version with x only: only x is stored", re?.fewer);
  check(re?.fewer?.reloaded === true, "a revert to the version with x only: a new store's load holds only x", re?.fewer);
  check(re?.lag?.saved === true && re?.lag?.kept === true, "a lagging editor's save of another cell keeps the journal's newer raw attachment", re?.lag);
  check(re?.lag?.reloaded === true, "a lagging editor's save: a new store's load holds the heading and the newer attachment", re?.lag);
  // (merged by name with what arrives, and the versions of a notebook)
  const mg = await ev("window.runArriving()", 120000);
  check(J(mg?.both?.merged) === J([["a\nb", { y: { "text/plain": "y" } }, []]]), "two raw cells merged, the lower one's attachment kept", mg?.both);
  check(J(mg?.both?.shown?.map((c) => [c[0], Object.keys(c[1] ?? {}).sort()])) === J([["a\nb", ["x", "y"]]]) && J(mg.both.saved.map((c) => [c[0], Object.keys(c[1] ?? {}).sort()])) === J([["a\nb", ["x", "y"]]]), "an attachment added elsewhere to the upper cell before that is saved: both attachments shown and saved", mg?.both);
  for (const [what, r] of Object.entries(mg?.names ?? {})) check(r.ok && (!r.saved || J(r.saved) === J(r.shown)), `a cell's attachments, ${what}: merged by name`, r);
  check(Object.keys(mg?.names ?? {}).length === 10, "ten merges by name", mg?.names);
  for (const [what, r] of Object.entries(mg?.exact ?? {})) check(r.ok, `exact numbers of a cell's attachments, ${what}: merged, saved, and settled`, r);
  check(Object.keys(mg?.exact ?? {}).length === 8, "eight merges of exact numbers", mg?.exact);
  for (const [what, r] of Object.entries(mg?.back ?? {})) check(r.ok, `a version put back, ${what}: its own numbers, shown and after a reload`, r);
  check(Object.keys(mg?.back ?? {}).length === 4, "four versions put back", mg?.back);
  check(J(mg?.lag) === J({ got: ["x=9007199254740995"], other: "other" }), "an editor behind its history saves another cell: the newer number stays exact", mg?.lag);
  check(mg?.lagBack?.found && J([mg.lagBack.shown, mg.lagBack.got]) === J([["123456789012345679"], ["123456789012345679"]]) && mg.lagBack.past, "…puts back an older version: the later change stands, as for any attachment two sides replaced, and the newer number is in the history", mg?.lagBack);
  for (const r of mg?.lagMerge ?? []) check(r.cells === 2 && r.id === "123456789012345680" && r.list, `…merges the cell with one that has ${r.n} such numbers: the newer number, and all of those`, r);
  check(mg?.lagMerge?.length === 3, "three such merges", mg?.lagMerge);
  for (const [what, r] of Object.entries(mg?.older ?? {})) check(r.said && r.code === "o" && J(r.shown) === J(r.want) && J(r.got) === J(r.want), `a version from before versions noted such numbers, put back: ${what} it has as the notebook does stays exact`, r);
  check(Object.keys(mg?.older ?? {}).length === 2, "two older versions", mg?.older);
  for (const [what, r] of Object.entries(mg?.upgraded ?? {})) check(r.silent && r.said.length === 0 && J(r.shown) === J(r.want) && J(r.got) === J(r.want), `a notebook whose versions say nothing of such numbers, ${what}: saved, the number exact`, r);
  check(Object.keys(mg?.upgraded ?? {}).length === 6, "six such edits", mg?.upgraded);
  const bg = mg?.big;
  check(bg?.before === true && bg.version === true, "a large integer in a raw cell's JSON attachment: exact in the version its history keeps", bg);
  check(bg?.back === true && bg.reloaded === true, "the cell cut, then brought back from that version: the integer exact, shown and after a reload", bg);
  check(bg?.tags === true, "a revert keeps the cell's other metadata, and the integer", bg);
  check(mg?.order?.said.length === 0 && J(mg.order.has) === J(["x", "y"]) && J(mg.order.reloaded) === J(["x", "y"]), "a revert to the same attachments in another order: saved", mg?.order);
  // (the clipboard and Shift+M, #21932 #21933)
  const cb = await ev("window.runClipboard()", 120000);
  check(cb?.copyTwice?.saved === true && cb.copyTwice.kept === true && cb.copyTwice.ids === 3, "copy a raw cell and paste it twice: three raw cells, each with its own id, each keeping the PNG (autosaved)", cb?.copyTwice);
  check(cb?.copyTwice?.reloaded === true, "copy and paste twice: a reload keeps all three PNGs", cb?.copyTwice);
  check(cb?.cutPaste?.saved === true && cb.cutPaste.kept === true && cb.cutPaste.reloaded === true, "cut a Markdown cell and paste it elsewhere: its attachment kept, autosaved and reloaded", cb?.cutPaste);
  check(cb?.undoCut?.saved === true && cb.undoCut.kept === true, "cut, then Z: the restored cell keeps its attachment", cb?.undoCut);
  check(cb?.merge?.saved === true && cb.merge.kept === true && cb.merge.rawText === true, "Shift+M on two raw cells whose attachments share a name: both kept, the lower renamed image-2.png, the raw text kept exactly", cb?.merge);
  check(cb?.merge?.reloaded === true, "Shift+M: a reload keeps both attachments", cb?.merge);
  check(cb?.mdMerge?.saved === true && cb.mdMerge.text === true, "Shift+M on two Markdown cells with clashing names: only the lower cell's image references renamed (an escaped one too); code spans, a fenced block and prose untouched", cb?.mdMerge);
  check(cb?.mdMerge?.attachments === true, "Shift+M on Markdown cells: all four attachments kept, the lower two renamed", cb?.mdMerge);
  check(cb?.mdMerge?.shown === true, "Shift+M on Markdown cells: each image shown is the right attachment", cb?.mdMerge);
  check(cb?.mdMerge?.reloaded === true, "Shift+M on Markdown cells: a reload keeps the text and the attachments", cb?.mdMerge);
  check(cb?.mdPlaces?.text === true, "Shift+M, the same image in two list items and two table cells, and a table's code cell beside an image: each reference renamed in its own place, the code cell untouched", cb?.mdPlaces);
  check(cb?.mdPlaces?.attachments === true && cb.mdPlaces.reloaded === true, "Shift+M, list items and table cells: both attachments kept, saved and reloaded", cb?.mdPlaces);
  check(cb?.mdPlaces?.shown === true, "Shift+M, list items and table cells: each image shown is the right attachment", cb?.mdPlaces);
  for (const [k, what] of [["mdOverRaw", "a Markdown cell over a raw cell"], ["rawOverMd", "a raw cell over a Markdown cell"]]) {
    check(cb?.[k]?.refused === true, `Shift+M, ${what} whose attachments share a name: refused, with a message`, cb?.[k]);
    check(cb?.[k]?.kept === true && cb[k].reloaded === true, `Shift+M refused, ${what}: both cells as they were, saved and reloaded`, cb?.[k]);
  }
  check(cb?.mixedOk?.text === true && cb.mixedOk.attachments === true && cb.mixedOk.reloaded === true, "Shift+M, a Markdown cell over a raw cell with no clashing names: merged, the raw text kept exactly, both attachments kept and reloaded", cb?.mixedOk);
  check(cb?.stepBack?.found === true && cb.stepBack.saved === true && cb.stepBack.kept === true && cb.stepBack.reloaded === true, "a TimeTravel step back over the merge: both cells, each with its own image, saved and reloaded", cb?.stepBack);
  // (what Shift+M shows, exports and refuses)
  const ms = await ev("window.runMerges()", 120000), { A, B } = ms ?? {};
  const merged = (k, text, shown, what, more = () => true) => check(ms?.[k]?.merged && ms[k].text === text && J(ms[k].before) === J(shown) && J(ms[k].after) === J(shown) && !ms[k].said.length && more(ms[k]), `Shift+M, ${what}`, ms?.[k]);
  const refused = (k, what) => check(ms?.[k]?.merged === false && ms[k].asWas && J(ms[k].before) === J(ms[k].after) && ms[k].said.length === 1 && ms[k].said[0].startsWith("Not merged: "), `Shift+M refused, said on the page, both cells as they were: ${what}`, ms?.[k]);
  const see = "![](attachment:a)", ref = "![i]\n\n[i]: attachment:a";
  merged("definition", `${see}\n\n[i]: attachment:a\n\n![i]`, [1, 1], "a definition first in the lower cell stays one");
  merged("indented", `text\n\n    ${see}`, [], "indented code first in the lower cell stays code", (r) => r.codes === 1);
  merged("rawRule", `${see}\n\ntext\n\n---`, [1], "a raw line of dashes doesn't make the text above a heading");
  merged("sameLabelSameImage", `${ref}\n\n\n${ref}`, [1, 1], "one label in both cells for the same image");
  merged("ownLabels", `${ref}\n\n![j]\n\n[j]: attachment:a-2`, [1, 2], "labels of their own, their images sharing a name: each its own image");
  merged("list", `- x\n- ${see}`, [1], "a list that goes on in the lower cell: one list, as close as it was");
  merged("looseList", "- x\n- y\n- z\n\n- w", [], "a close list and a spaced one: one list");
  merged("numbered", "1. x\n1. y", [], "a numbered list that goes on: one list");
  // (the second part of a split cell has no attachments of its own: its image is there again)
  check(ms?.splitAgain?.merged && J(ms.splitAgain.after) === J([1, 1]), "Shift+M, a cell split and merged again: both images", ms?.splitAgain);
  refused("openFence", "a fence left open above an image");
  refused("indentedAfterList", "indented code that would be a list item's text");
  refused("openTag", "an element left open in the upper cell");
  refused("rawInFence", "a raw text that would be in the upper cell's open fence");
  refused("rawLabel", "a raw text that would define the upper cell's label");
  refused("sameLabel", "one label in both cells for different images");
  merged("figure", `${see}\n\n\`\`\`{figure} attachment:a-2\n\`\`\``, [1, 2], "a MyST figure's renamed image");
  merged("colonFigure", `${see}\n\n:::{figure} attachment:a-2\ncaption\n:::`, [1, 2], "a MyST figure between colons, its renamed image");
  merged("note", `${see}\n\n\`\`\`{note}\n![](attachment:a-2)\n\`\`\``, [1, 2], "a renamed image in a MyST note");
  refused("figureCode", "a MyST figure's image to rename beside code with the same address");
  const once = (r) => J(r.names) === J(["a"]) && J(r.exported) === J({ a: A }) && !r.missing.length;
  merged("fileOverRaw", `${see}\n\nr`, [1], "an image in a file over the same one in a raw cell: kept once", once);
  check(ms?.rawOverFile?.merged && ms.rawOverFile.text === `r\n${see}` && once(ms.rawOverFile), "Shift+M, a raw cell over a Markdown cell with the same image in a file: kept once", ms?.rawOverFile);
  merged("twoFiles", `${see}\n\n${see}`, [1, 1], "two files with the same image: kept once", once);
  merged("otherFiles", `${see}\n\n![](attachment:a-2)`, [1, 2], "two files with different images: both kept", (r) => J(r.exported) === J({ a: A, "a-2": B }));
  merged("keyOrder", `${see}\n\nr`, [1], "the same types in another order, a text as a list of its lines: kept once", (r) => r.names.length === 1);
  merged("lines", `${see}\n\nr`, [1], "the same image, its base64 in lines: kept once", once);
  check(ms?.lineList?.merged && ms.lineList.names.length === 1, "Shift+M, the same image, its base64 a list of lines: kept once", ms?.lineList);
  refused("otherJson", "a JSON list and a JSON text, which aren't the same");
  check(ms?.rawTakesFile?.merged && J(ms.rawTakesFile.exported) === J({ a: B }) && !ms.rawTakesFile.missing.length, "a Markdown cell's image merged into a raw cell: exported with its bytes", ms?.rawTakesFile);
  check(ms?.rawSpace?.merged && ms.rawSpace.text === "x\n ", "Shift+M, a raw cell of one space below: the space kept", ms?.rawSpace);
  check(ms?.rawEmpty?.merged && ms.rawEmpty.text === "x", "Shift+M, an empty raw cell below: nothing added", ms?.rawEmpty);
  check(J(ms?.otherShown) === J({ before: ["image/gif", "image/webp"], after: ["image/gif", "image/webp"], names: ["a", "a-2"], cells: 1 }), "Shift+M, the same two pictures in each attachment, another one shown: both kept, each shown", ms?.otherShown);
  check(J(ms?.sameShown?.names) === J(["a"]) && ms.sameShown.after.length === 2 && J(ms.sameShown.before) === J(ms.sameShown.after), "Shift+M, the same two pictures and a text elsewhere among them: kept once", ms?.sameShown);
  check(J(ms?.unreadFiles) === J({ said: [], cells: ["one\n\ntwo", "z"], names: ["a"], at: 0 }), "Shift+M, two files with the same image, not read before: kept once", ms?.unreadFiles);
  check(J(ms?.unreadOther?.names) === J(["a", "a-2"]) && J(ms?.unreadGone?.names) === J(["a", "a-2"]), "Shift+M, two files with other images, or one that is gone: both kept", [ms?.unreadOther, ms?.unreadGone]);
  check(J(ms?.unreadRaw?.cells) === J(["one\n\ntwo", "z"]) && J(ms.unreadRaw.names) === J(["a"]), "Shift+M, a raw cell with the image of a file not read before: merged, kept once", ms?.unreadRaw);
  check(J(ms?.unreadMoved?.cells) === J(["one", "z"]) && !ms.unreadMoved.said.length, "Shift+M, the lower cell cut while the files are read: nothing merged", ms?.unreadMoved);
  check(J(ms?.unreadLeft?.cells) === J(["one\n\ntwo", "z"]) && ms.unreadLeft.at === 1, "Shift+M, another cell chosen while the files are read: merged, that one still chosen", ms?.unreadLeft);
  check(J(ms?.whole) === J({ atts: [A, B], png: "UE5H", but: "" }), "a notebook made whole with a figure drawn for it: a raw cell's file image in it, as a Markdown cell's", ms?.whole);
  // (opened in the artifact pane and closed unchanged, #21920)
  const cl = await ev("window.runClose()", 120000);
  for (const [k, what] of [["written", "a raw PNG written directly"], ["fresh", "a notebook made with a raw PNG, its first journal open"]]) {
    const c = cl?.[k], all = (f) => c?.cycles?.length === 3 && c.cycles.every(f);
    check(all((x) => x.shown && x.writer && x.closed) && c.files.length === 1 && c.said.length === 0, `opened in the pane and closed unchanged three times (${what}): no copy kept beside it`, c);
    check(all((x) => x.kept && x.same) && c.reloaded === true, `opened in the pane and closed unchanged three times (${what}): the content as it was, its PNG too, and after a reload`, c);
  }
  const un = cl?.untouched, ty = cl?.typed;
  check(un?.shown === 1 && un.writer && un.closed && un.files.length === 1 && un.said.length === 0 && un.cells === 0, "a notebook just made, closed untouched in the pane: no copy kept beside it (#21857)", un);
  check(ty?.shown === 1 && ty.writer && ty.closed && ty.files.length === 2 && ty.said.length === 1 && J(ty.copy) === J([["code", "x = 1"]]), "a notebook just made, typed in, its save refused, closed: what was typed kept as a copy", ty);
  const keptAs = (v, cells) => v?.writer && v.closed && v.files.length === 2 && v.said.length === 1 && J(v.copy) === J(cells);
  check(keptAs(cl?.retyped, [["markdown", ""]]), "a notebook just made, its blank cell made Markdown, the save refused, closed: kept as a copy", cl?.retyped);
  check(cl?.crlf?.writer && cl.crlf.closed && cl.crlf.shown === 2 && cl.crlf.files.length === 1 && cl.crlf.said.length === 0, "a notebook with Windows line endings, closed untouched: no copy kept beside it", cl?.crlf);
  check(cl?.crlfRaw?.closed && cl.crlfRaw.files.length === 1 && cl.crlfRaw.said.length === 0 && cl.crlfRaw.codes[0] === "One\r\nTwo", "a raw and a code cell with Windows line endings, closed untouched: no copy, the raw text as it was", cl?.crlfRaw);
  check(cl?.counts?.closed && cl.counts.files.length === 1 && cl.counts.said.length === 0, "counts written otherwise than shown, closed untouched: no copy", cl?.counts);
  check(cl?.copiedOnce?.closed && cl.copiedOnce.files.filter((f) => /copy/.test(f)).length === 1 && J(cl.copiedOnce.copy) === J([["code", "x = 1"]]), "removed with something typed, kept by Save as a copy…, then closed: one copy", cl?.copiedOnce);
  check(cl?.copiedClosing?.closed && cl.copiedClosing.files.filter((f) => /copy/.test(f)).length === 1 && J(cl.copiedClosing.copy) === J([["code", "x = 1"]]), "removed with something typed, kept by Save as a copy…, closed while that copy is being made: one copy", cl?.copiedClosing);
  check(keptAs(cl?.crlfTyped, [["markdown", "One\nTwo"], ["code", "x = 1\ny = 2\nz = 3"]]), "the same, typed in, its save refused, closed: what was typed kept as a copy", cl?.crlfTyped);
  check(keptAs(cl?.emptied, [["code", ""]]), "every cell deleted, the save refused, closed: kept as a copy, and said", cl?.emptied);
  check(errors.length === 0, "no page errors", errors);
} catch (e) {
  check(false, "the run threw: " + String(e?.stack ?? e).slice(0, 600));
} finally {
  ws?.close();
  if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {}
  server?.stop(true);
  await sleep(100);
  rmSync(site, { recursive: true, force: true });
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 });
}
console.log(fails.length ? `FAIL: ${fails.length} of ${checks} checks\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
