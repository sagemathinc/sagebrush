// ci: web-sync.11 order=63 chrome
// TimeTravel's versions stay in the browser that made them (web/workspace/tt-on.ts off, as this version of the page is):
// My files synced with the real /api/cloud/v1 in Miniflare, files edited with versions kept as the editors do it, and nothing
// of them in the drive, nor noted, nor said before a sign-out. The same with it on, so that these rows would tell.
//   CHROME=chromium node web/cloud/sync/test-timetravel-here.mjs
import { checks, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify;
const code = [["../timetravel/log.ts", "TextLog"], ["../notebook/stores.js", "IdbPatchStore, openHistoryDb"], ["tt-ask.ts", "ask"], ["tt-hidden.ts", "whole"], ["cloud-volume.ts", "volumeFetch"], ["my-files-ws.ts", "identOf"], ["../notebook/history.js", "* as hist"]];
const HELP = `(() => {
  const key = async (path) => "file:" + m.identOf(await ws.stat(path)) + ":text";
  window.edit = async (path, ...texts) => {
    if (!(await ws.stat(path))) await put(path, "");
    for (const t of texts) {
      const log = await new m.TextLog(m.hist, new m.IdbPatchStore(await m.openHistoryDb(), await key(path))).init();
      log.came(t, {}); await log.close(); await put(path, t);
    }
    return true;
  };
  window.here = async (path) => { const log = await new m.TextLog(m.hist, new m.IdbPatchStore(await m.openHistoryDb(), await key(path))).init(), l = log.versions().map((v) => log.textAt(v.time)); await log.close(); return l; };
  // (everything the drive's newest snapshot has, whatever the page hides of it)
  window.drive = async () => {
    const vid = mf.view.vid, all = m.whole((await mf.h.keys.open(vid)).repo), f = m.volumeFetch(mf.client, vid), head = await mf.client.head(vid);
    await all.loadIndex(head.index, f);
    return (await all.diff(null, await all.snapshot(head.snapshot, f), f)).map((d) => d.path).sort();
  };
  window.state = async (path) => ({ drive: await drive(), asked: await m.ask(await key(path)), waits: await mf.versionsWaiting(), side: !!mf.versionsSide(), noted: (await indexedDB.databases()).some((d) => d.name === "sagebrush-timetravel") });
  return true;
})()`;
const start = async (r, i, name) => {
  const P = await r.tab(i);
  await P.ev(HELP); await P.ev(`boot(${J(name)})`); await P.until("settled()", 30000);
  return P;
};
const all = async (P) => { await P.ev(`edit("/notes/a.md", "one", "one two", "one two three")`); await P.ev(`edit("/b.md", "x", "x y")`); await P.ev(`mf.flush(20000).then(() => new Promise((r) => setTimeout(r, 4000))).then(() => mf.flush(20000)).then(() => true)`); return P.ev(`state("/notes/a.md")`); };

const r = await rig({ account: "7e7e7e7e-0002-4a9f-8a9f-a9f1a9f1c002", n: 2, code });
try {
  const a = await start(r, 0, "dev-a"), off = await all(a);
  ok(J(off.drive) === J(["b.md", "notes/a.md"]), "the drive has the files, and nothing in .sagebrush/history", off.drive);
  ok(J(await a.ev(`here("/notes/a.md")`)) === J(["one", "one two", "one two three"]), "this browser has every version of its own", await a.ev(`here("/notes/a.md")`));
  ok(J(off.asked) === J({ why: "none" }) && !off.side, "a page that shows TimeTravel is told of no others'", [off.asked, off.side]);
  ok(J(off.waits) === "[]" && !off.noted, "none is said to wait before a sign-out, none is noted as sent", [off.waits, off.noted]);
  // ---- the same, on: the rows above would tell
  globalThis.sbHistories = true;
  const b = await start(r, 1, "dev-b"), on = await all(b);
  ok(on.drive.some((p) => /^[.]sagebrush.history/.test(p)) && on.noted, "(on, they'd be there)", on);
} catch (e) { ok(false, "the suite ran to its end: " + (e?.stack ?? e)); } finally { await r.close(); }
done();
