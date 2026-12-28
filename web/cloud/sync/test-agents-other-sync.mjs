// ci: web-sync.13 order=46 runner=bun chrome
// The notebook page's sync and My files on the Agents page, in one browser: the built pages (web/dist) in headless Chromium,
// against the sync server, Cloud and the account in Miniflare (test-harness.mjs startCloud, SYNC_E2E on). One sync has a
// browser's files, and it changes from the one to the other only when the person says so:
//   1. the notebook page's sync on: opening the Agents page changes nothing; the top of Files says whose the files are, with
//      one button; so again after a reload and in a second tab, and a browser without the account's keys isn't asked about them;
//   2. the question cancelled (its button, Escape): nothing changed, and not asked again by itself;
//   3. a file that sync lists and hasn't brought: the question can't be answered with yes until it's here;
//   4. yes: this browser is My files' copy, in both tabs, its files held back until they are moved; the notebook page's sync
//      is off here and says why; no request deleted anything on the server; after a reload it stays so;
//   5. that sync on as an earlier version left it (its files synced as they are): the same as 1 and 4;
//   6. what an earlier version left, with nothing on; and that sync on as another account: asked too, in its own words;
//   7. that sync turned off here before: My files opens as in any browser.
//   CHROME=chromium bun web/cloud/sync/test-agents-other-sync.mjs     (after SAGEBRUSH_AGENTS=1 bun web/build.ts)
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { notYet, waitFor } from "../../test-deadline.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";
import { turnOn } from "../../workspace/ref-chain.mjs";

const DIST = join(dirname(fileURLToPath(import.meta.url)), "../..", "dist"), J = JSON.stringify;
const acct = (n) => `a9f1a9f1-000${n}-4a9f-8a9f-a9f1a9f1a90${n}`;
let failures = 0, count = 0;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : ""));
  if (!c) failures++;
};
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}

const NOTICE = `document.querySelector("#side-files-body .ft-notice")`, DLG = `document.querySelector("dialog.mfk[open]")`, W = `window.__pageFiles.w`;
/** What the Agents page shows of My files, and what this browser's workspace says. */
const IS = `(async () => {
  const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"), get = (k) => new Promise((r) => { const q = ${W}.ws.transaction("meta").objectStore("meta").get(k); q.onsuccess = () => r(q.result ?? null); });
  const lease = await get("sync:current"), bound = await get("myfiles-keys");
  return { label: n?.textContent, row: n?.parentElement?.textContent, notice: ${NOTICE}?.textContent ?? null, dialog: ${DLG}?.innerText ?? null, bound: !!bound, held: bound?.held.length ?? 0, lease: lease && { off: !!lease.off, why: lease.why } };
})()`;
const SYNCED = "This browser's files are synced by the notebook page.Use My files here instead…", ANOTHER = "This browser's files are synced with another account, and only while it is signed in.Use My files here instead…", EARLIER = "This browser has files of an earlier sync.Use My files here instead…";

const h = await startCloud({ accounts: [1, 2, 3, 4, 5, 6].map(acct), cloud: true, bindings: { SYNC_E2E: "1", R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) } });
const open = [];
/** A browser of the account `id`, with an origin of its own; every request its pages make is kept in `asked`. */
async function browserOf(id) {
  const session = id ? await h.signIn(id) : "", B = await device(), o = await deviceOrigin({ target: h.url, cookie: session, files: DIST }), asked = [];
  open.push(B, o);
  o.refuse((method, url) => { asked.push(method + " " + url); return false; });
  const tab = async (path, ready) => {
    const P = await B.tab();
    B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    await P.send("Page.navigate", { url: o.origin + path });
    await P.until(ready, 30000);
    // (turnOn's: whether it came to be)
    const until = (x, ms) => P.until(x, ms).then(() => true, (e) => { console.log("     (" + String(e?.message ?? e).slice(0, 160) + ")"); return false; });
    return Object.assign(Object.create(P), { ev: (x) => P.ev(x), until, must: (x, ms) => P.until(x, ms), reload: async () => { await P.ev(`(window.was = true)`); await P.send("Page.reload"); await P.until(`!window.was && (${ready})`, 30000); }, close: () => P.send("Page.close").catch(() => {}) });
  };
  return {
    o, asked, id,
    agents: () => tab("/agents/?ui=next&chat&speed=20", `document.readyState === "complete" && !!window.__pageFiles?.w`),
    notebook: async () => { const p = await tab("/", `!!window.sagebrush?.workspace && /^Welcome/.test(document.title)`); await p.ev(`(localStorage.setItem("sagebrush-files-sidebar", "1"), true)`); await p.reload(); await p.must(`!!document.querySelector("#wssidebar .fh button[aria-label=More]")`, 30000); return p; },
  };
}
const is = (P) => P.ev(IS);
/** Until `f(is)`; what it was last, whether or not it came. */
const comes = async (P, f, ms = 30000) => {
  let v = null;
  await P.send("Page.bringToFront"); // (a page behind another draws nothing)
  await waitFor("comes", f, async () => { v = await is(P); return f(v); }, ms).catch((e) => console.log("     (" + String(e?.message ?? e).slice(0, 160) + ")"));
  return v;
};
const press = (P, at, label) => P.must(`(() => { const b = [...(${at}?.querySelectorAll("button") ?? [])].find((x) => x.textContent === ${J(label)}); b?.click(); return !!b; })()`, 20000);
// (in front: a browser tells a page behind another nothing of a dialog that closes)
const ask = async (P) => { await P.send("Page.bringToFront"); await press(P, NOTICE, "Use My files here instead…"); await P.must(`${DLG}?.querySelector("h3")?.textContent === "Use My files here?" && !!${DLG}.querySelector("button")`, 20000); return P.ev(`${DLG}.innerText`); };
const inWs = (P, w, code) => P.ev(`(async () => { const w = ${w}; const change = (store, f) => new Promise((res, rej) => { const tx = w.ws.transaction(store, "readwrite"); f(tx.objectStore(store)); tx.oncomplete = () => res(true); tx.onerror = () => rej(tx.error); }); ${code} })()`);
/** Whether My files has settled on being another sync's here: seen for longer than a start takes. */
const stays = async (P, notice) => { const first = await comes(P, (v) => v.notice === notice); await new Promise((r) => setTimeout(r, 1500)); const v = await is(P); return { ok: first?.notice === notice && v.notice === notice && !v.bound && !v.dialog, v }; };
const deleted = (b) => b.asked.filter((x) => /^DELETE /.test(x) || /\/(delete|forget|reset)\b/.test(x));
/** The notebook page's sync turned on in `b`, with files. */
async function synced(b) {
  const p = await b.notebook();
  await p.ev(`(async () => { const w = window.sagebrush.workspace; await w.create("/own.txt", { content: "own" }); await w.mkdir("/d"); await w.create("/d/in.txt", { content: "inside" }); })()`);
  const how = await turnOn(p, null, null, 30000), line = `document.querySelector("#wssidebar .fsync")?.textContent ?? ""`;
  return { p, on: how === "first" && (await p.until(`/^Synced/.test(${line})`, 40000)), line: () => p.ev(line) };
}
const allText = (P) => P.ev(`(async () => { const out = {}; for (const f of ["/own.txt", "/d/in.txt"]) out[f] = await ${W}.read(f).then((r) => new TextDecoder().decode(r.content), () => null); return out; })()`);
const TEXT = J({ "/own.txt": "own", "/d/in.txt": "inside" });
/** Yes, and what comes of it: this browser My files' copy (its keys made on the way where the account has none). */
async function yes(P) {
  await press(P, DLG, "Use My files here");
  for (const end = Date.now() + 60000; Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
    if ((await is(P)).bound) break;
    await P.ev(`(() => { const b = [...(${DLG}?.querySelectorAll("button") ?? [])].find((x) => x.textContent === "I saved it"); b?.click(); return !!b; })()`).catch(notYet);
  }
  await P.ev(`(() => { [...(${DLG}?.querySelectorAll("button") ?? [])].find((x) => x.textContent === "I saved it")?.click(); return true; })()`);
}

try {
  // ---- 1 to 4: the notebook page's sync on
  {
    const b = await browserOf(acct(1)), { p, on, line } = await synced(b);
    ok(on, "1: the notebook page's sync is on in this browser", await line());
    const g = await b.agents(), one = await stays(g, SYNCED);
    ok(one.ok && one.v.label === "My files" && one.v.row.includes("synced by the notebook page") && one.v.lease && !one.v.lease.off, "1: the Agents page opened: it says that the notebook page syncs these files, and is no copy of My files", one.v);
    await g.reload();
    const again = await stays(g, SYNCED), g2 = await b.agents(), two = await stays(g2, SYNCED);
    ok(again.ok && two.ok, "1: …the same after a reload, and in a second tab", { again: again.v, two: two.v });
    await p.ev(`window.sagebrush.workspace.create("/later.txt", { content: "later" }).then(() => true)`);
    ok(await p.until(`/^Synced/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "")`, 20000), "1: …while the notebook page goes on syncing", await line());

    const said = await ask(g);
    ok(/go into My files, encrypted/.test(said) && !/only here/.test(said) && /notebook page stops syncing/.test(said) && /Nothing on the server is deleted/.test(said) && !/another account/.test(said), "2: the button's question says what happens", said);
    await press(g, DLG, "Cancel");
    const no = await stays(g, SYNCED);
    await inWs(g, W, `const e = await w.stat("/later.txt"); await change("entries", (s) => s.put({ ...e, created: 1 }));`);
    const early = await ask(g);
    ok(/1 file is from before this browser kept who was signed in\. It goes too\./.test(early) && /^later\.txt$/m.test(await g.ev(`(${DLG}.querySelector("details summary").click(), ${DLG}.querySelector("details").innerText)`)) && !/from before/.test(said), "2: a file from before this browser kept who was signed in: the question says that it goes too, and which", { early, said });
    await g.ev(`(${DLG}.dispatchEvent(new Event("cancel", { cancelable: true })), ${DLG}.close(), true)`);
    const esc = await stays(g, SYNCED);
    ok(no.ok && esc.ok && !esc.v.lease.off, "2: cancelled, or closed: nothing changed, and nothing is asked by itself", { no: no.v, esc: esc.v });

    // (that sync another account's by the time yes is pressed, before the question says so)
    await ask(g);
    await inWs(g, W, `window.lease = await new Promise((r) => { const q = w.ws.transaction("meta").objectStore("meta").get("sync:current"); q.onsuccess = () => r(q.result); }); await change("meta", (s) => s.put({ ...window.lease, ns: "0".repeat(64) + ":1:0123456789abcdef" }, "sync:current")); [...${DLG}.querySelectorAll("button")].find((x) => x.textContent === "Use My files here").click();`);
    const now = await g.until(`/to another account/.test(${DLG}?.innerText ?? "") && [...${DLG}.querySelectorAll("button")].some((x) => x.textContent === "Use My files here")`, 20000);
    ok(now && !(await is(g)).bound, "2: yes pressed as that sync became another account's: asked again, saying so");
    await press(g, DLG, "Cancel");
    await inWs(g, W, `await change("meta", (s) => s.put(window.lease, "sync:current"));`);
    const none = await stays(g, SYNCED);
    ok(none.ok && !none.v.lease.off, "2: …not given again: nothing is switched once that sync is this account's again", none.v);

    // (the notebook page closed, or it would bring the file at once)
    await p.close();
    await inWs(g, W, `window.own = await w.stat("/own.txt"); await change("entries", (s) => s.put({ ...window.own, remote: true, fetch: window.own.sha256 }));`);
    const wait = await ask(g), buttons = await g.ev(`[...${DLG}.querySelectorAll("button")].map((x) => x.textContent)`);
    ok(/1 file isn't in this browser yet/.test(wait) && J(buttons) === J(["Close"]), "3: a file that sync lists and hasn't brought: said, with no yes to give", { wait, buttons });
    await inWs(g, W, `await change("entries", (s) => s.put(window.own));`);
    await g.must(`[...(${DLG}?.querySelectorAll("button") ?? [])].some((x) => x.textContent === "Use My files here")`, 15000);
    ok(!(await is(g)).bound, "3: …once it's here, the question is there again, and nothing was decided by itself");
    // (a large folder's move of that sync begun in the files here, as its page was closed)
    await inWs(g, W, `await change("entries", (s) => s.put({ path: "\\u0001rw", rid: "test", kind: "plan", published: true, rev: 1, n: 0, fails: 0, at: Date.now() }));`);
    const mid = await g.until(`/still moving your files here/.test(${DLG}?.innerText ?? "")`, 15000), only = await g.ev(`[...${DLG}.querySelectorAll("button")].map((x) => x.textContent)`);
    ok(mid && J(only) === J(["Close"]) && !(await is(g)).bound, "3: a folder's move of that sync in the middle of the files here: said, with no yes to give", { mid, only, said: await g.ev(`${DLG}?.innerText ?? null`) });
    await inWs(g, W, `await change("entries", (s) => s.delete("\\u0001rw"));`);
    await g.must(`[...(${DLG}?.querySelectorAll("button") ?? [])].some((x) => x.textContent === "Use My files here")`, 15000);

    await yes(g);
    const mine = await comes(g, (v) => v.bound && !v.notice), other = await comes(g2, (v) => v.bound && !/notebook page/.test((v.notice ?? "") + v.row));
    ok(mine.bound && mine.held === 1 && mine.lease.off && mine.lease.why === "myfiles" && !mine.notice, "4: yes: this browser is My files' copy, that sync off, its files the account's, and only the untouched Welcome held back", mine);
    ok(other.bound && other.row?.includes("My files") && !/notebook page/.test(other.row), "4: …in the other tab too", other);
    const nb = await b.notebook(), why = await nb.until(`/My files/.test(document.querySelector("#wssidebar .fsync")?.textContent ?? "") || /My files/.test(document.querySelector("#wssidebar .fsync")?.title ?? "")`, 20000);
    ok(why, "4: …the notebook page's sync says that My files syncs these files", await nb.ev(`document.querySelector("#wssidebar .fsync")?.outerHTML ?? null`));
    ok(J(await allText(g)) === TEXT && deleted(b).length === 0, "4: …every file is as it was, and nothing on the server was deleted", { text: await allText(g), asked: deleted(b) });
    await g.reload();
    const kept = await comes(g, (v) => v.bound && !v.notice);
    ok(kept.bound && kept.lease.off && kept.held === 1 && !/notebook page/.test(kept.row + kept.notice), "4: …and it stays so after a reload", kept);
    // (another browser of the account, with nothing here before)
    const far = await browserOf(acct(1)), f = await far.agents();
    const there = await comes(f, (v) => !!v.dialog || !!v.notice);
    ok(!there.bound && !!(there.dialog || there.notice) && !/notebook page/.test(there.notice ?? ""), "4: …another browser of the account is asked for its approval, and for nothing of that sync", there);
  }

  // ---- 5: the same sync, as an earlier version left it on
  {
    const b = await browserOf(acct(2)), { p, on } = await synced(b);
    await inWs(p, "window.__sbTestWs", `await change("meta", (s) => s.put(2, "sync:proto"));`);
    await p.close();
    const g = await b.agents(), v = await stays(g, SYNCED);
    ok(on && v.ok && !v.v.lease.off, "5: an earlier version's sync on here: nothing changes as the Agents page opens", v.v);
    await ask(g);
    await yes(g);
    const mine = await comes(g, (x) => x.bound && !x.notice);
    ok(mine.bound && mine.held === 1 && !mine.notice && mine.lease.off && J(await allText(g)) === TEXT && deleted(b).length === 0, "5: …yes: My files' copy, every file here, nothing deleted on the server", { mine, asked: deleted(b) });
  }

  // ---- 6 and 7: other states, put here before anyone is signed in
  const PUT = `await w.create("/own.txt", { content: "own" });`, other = "0".repeat(64) + ":1:0123456789abcdef";
  for (const [n, what, put, notice, says] of [
    [3, "6: what an earlier version left, nothing on", `await change("meta", (s) => s.put(2, "sync:proto"));`, EARLIER, /^(?!.*notebook page).*only here until you move them/s],
    [4, "6: that sync on as another account", `await change("meta", (s) => { s.put({ ns: ${J(other)}, gen: 1 }, "sync:current"); s.put(1, "sync:epoch"); s.put(3, "sync:proto"); });`, ANOTHER, /to another account/],
    [5, "7: that sync turned off here before", `await change("meta", (s) => { s.put({ ns: ${J(other)}, gen: 2, off: true }, "sync:current"); s.put(2, "sync:epoch"); s.put(3, "sync:proto"); });`, null],
  ]) {
    const b = await browserOf(null), g = await b.agents();
    await inWs(g, W, PUT + put);
    b.o.session(await h.signIn(acct(n)));
    await g.reload();
    if (notice) {
      const v = await stays(g, notice);
      ok(v.ok, `${what}: asked first`, v.v);
      const said = await ask(g);
      ok(says.test(said), `${what}: …in its own words`, said);
      await yes(g);
    } else {
      await g.must(`${DLG}?.querySelector("h3")?.textContent === "Your recovery sheet"`, 40000);
      await press(g, DLG, "I saved it");
    }
    const mine = await comes(g, (x) => x.bound && /^1 file is stored only/.test(x.notice ?? ""));
    ok(mine.bound && mine.held === 1 && !(mine.lease && !mine.lease.off), `${what}: ${notice ? "…yes: " : ""}My files' copy, the file held back`, mine);
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const x of open) await x.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
