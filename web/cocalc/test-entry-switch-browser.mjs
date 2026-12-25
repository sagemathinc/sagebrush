// ci: web-runner order=598 runner=bun chrome
// The CoCalc entry's "changed on disk" question across a notebook switch, end to end in headless Chromium: the real
// notebook component (web/notebook/notebook.js) over the real CoCalc store (web/cocalc/store.js) on the fake project
// (web/cocalc/fake-session.js), wired as the entry wires it (web/cocalc/entry-writes.js), with real timers (the store's
// 5 s spacing between writes). What's checked is the project's file contents (Codex reviews of #13225, data loss):
//   queued edits: x = 2 saved, x = 3 and x = 4 typed in the write interval, A -> B, the file changed outside to
//     x = 333, back to A before the write lands: the editor shows x = 4, and Save as copy / Overwrite write x = 4;
//   a Reload's discarded edits: after Reload, x = 3330 typed and undone to x = 333, A -> B -> A at once, " + 1"
//     appended: the file becomes x = 333 + 1 (never a discarded version);
//   two queued edits (x = 3, 4, 5): back to A after x = 3 lands and the file changed outside, x = 5 is shown and is
//     what Save as copy or Overwrite writes;
//   Reload while x = 2's write is still on the wire, then A -> B -> A: the discarded x = 2 never comes back;
//   asked, then the file deleted or changed again while B was shown: back on A, the question is about the disk now.
//   CHROME=google-chrome bun web/cocalc/test-entry-switch-browser.mjs
import { spawn } from "node:child_process";
import { copyFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort } from "../test-port.mjs";

const here = new URL(".", import.meta.url).pathname, web = join(here, "..");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "sb-entry-switch-site-")), profile = mkdtempSync(join(tmpdir(), "sb-entry-switch-chrome-"));
let server, chrome, ws, checks = 0;
const fails = [];
const check = (ok, what, detail) => { checks++; if (!ok) fails.push(what + (detail === undefined ? "" : " " + J(detail).slice(0, 400))); };
try {
  writeFileSync(join(site, "entry.js"), [
    `export { createNotebook } from ${J(join(web, "notebook/notebook.js"))};`,
    `export { WorkerKernel } from ${J(join(web, "notebook/worker-kernel.js"))};`,
    `export { CocalcProjectStore } from ${J(join(web, "cocalc/store.js"))};`,
    `export { fakeSession } from ${J(join(web, "cocalc/fake-session.js"))};`,
    `export { wireEntryWrites } from ${J(join(web, "cocalc/entry-writes.js"))};`,
  ].join("\n"));
  const b = await Bun.build({ entrypoints: [join(site, "entry.js")], outdir: site, naming: "all.js", target: "browser", format: "esm" });
  if (!b.success) throw new Error(b.logs.map(String).join("\n").slice(0, 1500));
  copyFileSync(join(here, "test-entry-switch-browser.page.js"), join(site, "page.js"));
  writeFileSync(join(site, "index.html"), '<!doctype html><script type="module" src="/page.js"></script>');
  const files = { "/": "index.html", "/all.js": "all.js", "/page.js": "page.js" };
  server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (req) => {
    const f = files[new URL(req.url).pathname];
    return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : f.endsWith(".css") ? "text/css" : "text/javascript" } }) : new Response(null, { status: 404 });
  } });
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"], detached: true });
  // (the shared helper: it waits as long as loaded CI machines need, and says why when Chrome didn't start)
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
  const r = await ev("window.run()", 150000); // (includes two 5 s write intervals for the unchanged file)
  for (const choice of ["copy", "overwrite"]) {
    const q = r?.queued?.[choice];
    check(q?.asked === true, `queued edits (${choice}): back to A, the question is asked`, q);
    check(q?.editor === "x = 4", `queued edits (${choice}): back to A, the editor shows the newest edit x = 4 (not x = 3)`, q);
    if (choice === "copy") check(q?.copy === "x = 4" && q?.file === "x = 333", "queued edits: Save as copy writes x = 4 to the copy, and the file keeps x = 333", q);
    else check(q?.file === "x = 4", "queued edits: Overwrite writes x = 4 to the file", q);
  }
  check(r?.reload?.file === "x = 333 + 1" && r.reload.editor === "x = 333 + 1", "after Reload, typed then undone, A -> B -> A at once, \" + 1\" appended: the file becomes x = 333 + 1 (no discarded version comes back)", r?.reload);
  for (const choice of ["copy", "overwrite"]) {
    const q = r?.twoQueued?.[choice];
    check(q?.landed === true && q?.asked === true, `two queued edits (${choice}): x = 3 lands, and back on A the question is asked`, q);
    check(q?.editor === "x = 5", `two queued edits (${choice}): back to A, the editor shows the newest edit x = 5`, q);
    if (choice === "copy") check(q?.copy === "x = 5" && q?.file === "x = 333", "two queued edits: Save as copy writes x = 5 to the copy, and the file keeps x = 333", q);
    else check(q?.file === "x = 5", "two queued edits: Overwrite writes x = 5 to the file", q);
  }
  const u = r?.twoQueued?.unchanged;
  check(u?.landed && u.back === "x = 5" && u.clean && u.editor === "x = 5" && u.file === "x = 5", "two queued edits, no outside change: back after x = 3 lands, x = 5 is shown and stays in the clean editor and file", u);
  const ri = r?.reloadInflight;
  check(ri?.back === "x = 333" && ri?.file === "x = 333 + 1" && ri?.editor === "x = 333 + 1", "Reload while the write is on the wire, then A -> B -> A: the editor keeps x = 333, and the file becomes x = 333 + 1", ri);
  const sd = r?.staleAsk?.deleted, sc = r?.staleAsk?.changed;
  check(sd?.reloadDisabled === true && sd?.overwriteDisabled === true && sd?.editor === "x = 2" && sd?.unsaved === true, "asked, then the file deleted while away: back on A, Reload and Overwrite are off and the edit x = 2 is kept", sd);
  check(sc?.editor === "x = 2" && sc?.afterReload === "x = 4" && sc?.file === "x = 4", "asked, then the file changed again to x = 4 while away: back on A, Reload shows x = 4", sc);
  for (const choice of ["copy", "overwrite"]) {
    const q = r?.twoVisits?.[choice];
    check(q?.landed === true && q?.asked === true && q?.editor === "x = 5", `queued edits across two visits (${choice}): back on A, x = 5 shown and the question asked (I1)`, q);
    if (choice === "copy") check(q?.copy === "x = 5" && q?.file === "x = 333", "queued edits across two visits: Save as copy writes x = 5, the file keeps x = 333", q);
    else check(q?.file === "x = 5", "queued edits across two visits: Overwrite writes x = 5", q);
  }
  const la = r?.lateAttach;
  check(la?.overtaken === true && la?.before === "b = 1" && la?.shownB === true && la?.editor === "b = 2" && la?.fileB === "b = 2", "A's attach overtaken by B's: it shows nothing and says so (navWon, #6278), B stays shown, and an edit to B is saved to B (I3)", la);
  const fd = r?.failedRecheck?.deleted, fc = r?.failedRecheck?.changed;
  check(fd?.reloadOff === true && fd?.overwriteOff === true && fd?.afterClick === "x = 2" && fd?.after?.reloadOff === true && fd?.after?.overwriteOff === true && fd?.unsaved === true, "asked, A deleted while away, the return's check fails: Reload and Overwrite off, then a check that succeeds finds it gone: still off, x = 2 kept (I2)", fd);
  check(fc?.reloadOff === true && fc?.overwriteOff === true && fc?.afterClick === "x = 2" && fc?.after?.reloadOff === false && fc?.reloaded === "x = 4", "asked, A changed again while away, the return's check fails: Reload off (no stale x = 3); a check that succeeds brings it back, and it shows x = 4 (I2)", fc);
  const np = r?.noPlaceholder;
  check(np?.placeholder === false && np?.file !== null && !/Can't open/.test(String(np?.editor)), "a failed read on return: the editor isn't the placeholder, and no click writes it to the file", np);
  const hc = r?.heldPoll?.changed, hd = r?.heldPoll?.deleted;
  check(hc?.reloaded === "x = 5", "a poll's read held from before the return, A changed again: the question is about x = 5, never the held x = 4 (I2)", hc);
  check(hd?.reloadOff === true && hd?.overwriteOff === true && hd?.unsaved === true, "a poll's read held from before the return, A deleted: Reload and Overwrite off, the edit kept (I2)", hd);
  const r1 = r?.r6placeholder;
  check(r1?.placeholderInFile === false && r1?.file === "x = 3" && r1?.overwriteOn === false, "R6-1: a failed reopen (the placeholder shown), then a check at once: no Overwrite, and neither Overwrite nor Save as copy writes the placeholder; the file keeps x = 3", r1);
  const r2 = r?.r6typeDuringLoad;
  check(r2?.shownWhileLoading === "b = 1" && r2?.fileB === "b = 2" && r2?.shownA === true && r2?.editor === "x = 1", "R6-2: b = 2 typed into the shown B while A loads: B's file gets it, then A is shown", r2);
  const o6 = r?.r6overlap?.changed, o6d = r?.r6overlap?.deleted;
  check(o6?.editor === "x = 6", "R6-3: overlapping rechecks, the recheck's read answering after the file changed to x = 6, then Reload: x = 6, never x = 5", o6);
  check(o6d?.editor === "x = 2" && o6d?.reloadOff === true && o6d?.overwriteOff === true && o6d?.unsaved === true, "R6-3: …the file deleted instead, then Reload: nothing reloaded, Reload and Overwrite off, the edit x = 2 kept", o6d);
  for (const how of ["typed", "again", "poll"]) {
    const n = r?.note?.[how];
    check(n?.note && n.cells.join() === "y = 2" && n.before === "outside" && n.asked, `typed in place of the "Can't open" note (${how}): it stays shown, the file isn't written, and the question is asked`, n);
    check(n?.file.join() === "y = 2" && n.sameIds && !n.left && !n.unsaved, `typed in place of the "Can't open" note (${how}): Overwrite writes just that`, n);
  }
  const ro = r?.reopened;
  check(ro?.landed && ro.kept === "x = 2", "typed and saved while the file is read again: it stays shown", ro);
  check(ro?.note && ro.back.join() === "x = 2" && ro.state === "clean", "the file gone and back with the same text: shown again", ro);
  const after = await ev("window.runAfter()", 90000);
  for (const how of ["poll", "reopen", "asked twice", "emptied", "plain"]) {
    for (const [step, code] of [["overwritten", "my text"], ["outside", "next version"], ["typed", "mine"], ["emptied", ""]]) {
      const x = after?.[how]?.[step];
      if (how === "emptied" && (step === "outside" || step === "typed")) continue;
      check(x?.file.length === 1 && x.file[0].code === code && J(x.editor) === J(x.file) && x.file[0].id === after[how].overwritten.file[0].id && !x.unsaved && !x.asked,
        `after Overwrite (${how}), ${step}: one cell, the same id and text in the editor and the file, all saved`, x);
    }
  }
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
