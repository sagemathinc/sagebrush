// ci: web-sync.10 order=50 chrome
// My files on the Agents page's next UI, end to end: the built page (web/dist) on two devices (headless Chromiums, each
// its own profile and session) against the REAL /api/cloud/v1 and /api/share/me in Miniflare (test-harness.mjs
// startCloud), each device's origin serving the built site and forwarding the rest (cloud-devices.mjs deviceOrigin):
//   - signed in, the page opens My files: the passphrase asked (the account has none yet: it's made); the Files tree's
//     place for this browser's files is "☁ My files", its line "saved";
//   - a file that was in this browser before: the notice "1 file is stored only in this browser." with Move them to
//     Cloud; moved, it goes up;
//   - offline (the browser's own, through CDP), a new file: the line says "offline · 1 change waiting to sync"; back
//     online it goes up by itself and the line says "saved";
//   - the other device, signed in to the same account: its passphrase asked to open the same My files; it has both
//     files;
//   - the workspace's own account sync is off on the page (one sync on these files), its line saying why;
//   - Sign out with a change not in Cloud yet: asked first; staying keeps the page and the change, which goes up later;
//   - an open file's edit that can't be saved (the file changed elsewhere meanwhile, "Not saved"), then Sign out: the
//     text is kept as a copy beside the file, and goes up with the account's other changes;
//   - the account's lookup failing (503) as the page loads, a file made offline: once back online the account is read
//     again, My files starts by itself and the file goes up;
//   - the memory and the board for every agent: made on one device, on the other once synced, the person's word there once
//     they say that browser is theirs; not among the files shown; gone from the browser at Sign out;
//   - Not now on the notice, then another file held back: the notice is back.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/agents/test-agents-my-files.mjs
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "../cloud/sync/test-harness.mjs";
import { device, deviceOrigin, offline } from "../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, "..", "dist");
const A = "a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1a901";
const PASS = "correct horse battery staple, the agents page";
let failures = 0, count = 0;
const J = JSON.stringify;
const ok = (c, msg, detail) => {
  count++;
  console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 700) : ""));
  if (!c) failures++;
};
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}

// (the tree's place row for this browser's files: its label and its line)
const PLACE = `(() => { const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"); const row = n?.closest(".ft-row"); return n ? { label: n.textContent, line: row?.querySelector(".ft-status")?.textContent ?? row?.querySelector(".ft-dot")?.title ?? "", icon: !!row?.querySelector('.ft-ic [data-icon="mine"]') } : null; })()`;
const W = `window.__pageSync.owner.w`;

const h = await startCloud({ accounts: [A], cloud: true });
const devices = [], origins = [];
try {
  for (const cookie of [await h.signIn(A), await h.signIn(A)]) origins.push(await deviceOrigin({ target: h.url, cookie, files: DIST }));
  for (let i = 0; i < 2; i++) devices.push(await device());
  // (each tab's JS dialogs (confirm): recorded, answered as `answer` says)
  const dialogs = [];
  let answer = false;
  const tab = async (i) => {
    const P = await devices[i].tab();
    devices[i].handlers.add((m) => {
      if (m.sessionId !== P.sessionId || m.method !== "Page.javascriptDialogOpening") return;
      dialogs.push(m.params.message);
      void P.send("Page.handleJavaScriptDialog", { accept: answer });
    });
    await P.send("Page.navigate", { url: origins[i].origin + "/agents/?ui=next&chat&speed=20" });
    await P.until(`document.readyState === "complete" && !!window.__pageSync?.owner`, 30000);
    return P;
  };
  const passphrase = async (P, pass) => {
    await P.until(`!!document.querySelector("dialog[open] input[type=password]")`, 30000);
    const title = await P.ev(`document.querySelector("dialog[open] b")?.textContent`);
    await P.ev(`(() => { const d = document.querySelector("dialog[open]"); d.querySelector("input[type=password]").value = ${J(pass)}; [...d.querySelectorAll("button")].find((b) => b.textContent === "OK").click(); return true; })()`);
    return title;
  };
  const line = (P) => P.ev(PLACE);
  const put = (P, p, text) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)})).then(() => true)`);
  const get = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);

  // ---- device a: signed in, My files made; a file from before held, then moved
  const a = await tab(0);
  await a.until(`!!document.querySelector("dialog[open] input[type=password]")`, 30000);
  await put(a, "/before.txt", "here before My files");
  const t1 = await passphrase(a, PASS);
  ok(t1 === "Choose a passphrase for My files", "a: signed in, no My files yet: a passphrase chosen to make it", t1);
  await a.until(`(${PLACE})?.label === "My files" && (${PLACE}).line === "saved"`, 30000);
  const p1 = await line(a);
  ok(p1.label === "My files" && p1.icon && p1.line === "saved", "a: the Files tree's place is ☁ My files, its line \"saved\"", p1);
  await a.until(`!!document.querySelector("#side-files-body .ft-notice")`);
  const notice = await a.ev(`document.querySelector("#side-files-body .ft-notice").textContent`);
  ok(/^1 file is stored only in this browser\./.test(notice) && notice.includes("Move them to Cloud") && notice.includes("Not now"), "a: the file from before: the notice, Move them to Cloud or Not now", notice);
  await a.ev(`[...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === "Move them to Cloud").click()`);
  await a.until(`!document.querySelector("#side-files-body .ft-notice") && (${PLACE}).line === "saved"`, 30000);
  ok((await a.ev(`document.querySelector("#toast")?.textContent ?? ""`)).startsWith("Moved 1 file into My files"), "a: moved: the notice gone, said, the line back to saved");

  // ---- offline, a new file; back online it goes up by itself
  await offline(a, true);
  await a.until(`navigator.onLine === false`);
  await put(a, "/offline.txt", "made offline on the Agents page");
  await a.until(`(${PLACE}).line === "offline · 1 change waiting to sync"`, 20000);
  ok(true, "a: offline, a new file: the line says \"offline · 1 change waiting to sync\"");
  await offline(a, false);
  await a.until(`(${PLACE}).line === "saved"`, 30000);
  ok(true, "a: back online: it goes up by itself, the line \"saved\"");

  // ---- the workspace's own sync off here: one sync on these files
  const own = await a.ev(`({ client: !!window.__pageSync.owner.client, reason: window.__pageSync.owner.own.reason ?? null })`);
  ok(!own.client && own.reason === "My files (Cloud) syncs this browser's files", "a: the workspace's own account sync runs no client on this page, its line saying why", own);

  // ---- device b: the same My files, opened with the passphrase; both files there
  const b = await tab(1);
  const t2 = await passphrase(b, PASS);
  ok(t2 === "Unlock My files", "b: signed in to the same account: its passphrase asked to open the same My files", t2);
  await b.until(`(${PLACE})?.line === "saved"`, 30000);
  const got = [await get(b, "/before.txt"), await get(b, "/offline.txt")];
  ok(J(got) === J(["here before My files", "made offline on the Agents page"]), "b: both files are there", got);

  // ---- the memory and the board for every agent (page/global.ts): in My files, so the same in both browsers
  // (the page's own code, once more on its storage, as another tab has it)
  const G = async (P, run) => P.ev(`(async () => { const g = window.__g ??= await (await import("/agents/global.js")).openGlobal(); ${run} })()`);
  const nid = await G(a, `await g.call("board.post", { title: "Quiet hours", text: "No restarts" }); return (await g.call("memory.write", { kind: "decision", description: "Tabs, never spaces" })).result.note.id;`);
  await b.until(`(async () => { const g = window.__g ??= await (await import("/agents/global.js")).openGlobal(); return !!g.notes.get(${J(nid)}); })()`, 40000);
  const g1 = await G(b, `const m = (await g.call("board.mine", {})).result.posts, s = g.copy.strangers(); return { note: g.notes.get(${J(nid)}).provenance, standing: g.notes.standing(new Set(["global"])), post: m.map((x) => [x.text, x.doubt, x.holds]), codes: s.map((x) => x.code) };`);
  const codeA = await G(a, `return g.copy.code;`);
  ok(g1.note === "relayed" && !g1.standing.includes("Tabs") && J(g1.post) === J([["No restarts", true, false]]) && J(g1.codes) === J([codeA]), "b: a decision and a post made on a are there, waiting: b doesn't know that browser yet, and shows the code a shows", [g1, codeA]);
  const g2 = await G(b, `await g.copy.vouch(g.copy.strangers()[0].key, true); return { standing: g.notes.standing(new Set(["global"])), post: (await g.call("board.mine", {})).result.posts.map((x) => x.holds), left: g.copy.strangers().length };`);
  ok(g2.standing.includes("Tabs, never spaces") && J(g2.post) === "[true]" && g2.left === 0, "b: once the person says that browser is theirs, both are their word", g2);
  const listed = await a.ev(`${W}.list("/").then((l) => l.map((e) => e.path ?? e.name))`);
  ok(!listed.some((x) => /sagebrush/.test(x)) && !/\.sagebrush/.test(await a.ev(`document.querySelector("#side-files-body").textContent`)), "a: the files they're kept in don't show among the person's", listed);

  // ---- sign out with a change not in Cloud yet: asked; staying keeps the page and the change
  await offline(a, true);
  await a.until(`navigator.onLine === false`);
  await put(a, "/unsent.txt", "not in Cloud yet");
  await a.until(`(${PLACE}).line === "offline · 1 change waiting to sync"`, 20000);
  const loads = a.loads;
  answer = false;
  await a.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === "Sign out").click(); return true; })()`);
  await a.until(`true`).then(() => new Promise((r) => setTimeout(r, 200)));
  for (let i = 0; i < 100 && !dialogs.length; i++) await new Promise((r) => setTimeout(r, 100));
  ok(dialogs.length === 1 && /^1 change in My files hasn't reached Cloud yet/.test(dialogs[0]), "a: Sign out offline with a change not in Cloud: asked first", dialogs);
  await new Promise((r) => setTimeout(r, 500));
  ok(a.loads === loads && (await get(a, "/unsent.txt")) === "not in Cloud yet", "a: …staying: the page stays signed in, the change kept");
  await offline(a, false);
  await a.until(`(${PLACE}).line === "saved"`, 30000);
  await b.until(`window.__pageSync.owner.w.stat("/unsent.txt").then((e) => !!e)`, 30000);
  ok((await get(b, "/unsent.txt")) === "not in Cloud yet", "a: …and it goes up once online; b has it");
  const quiet = (p) => p.catch((e) => { console.log("  (" + String(e?.message ?? e).slice(0, 200) + ")"); return null; });

  // ---- the account's lookup failing as the page loads; a file made offline goes up once it's read again
  {
    let hits = 0;
    origins[0].rewrite((url) => (url.startsWith("/api/share/me") && hits++ === 0 ? 503 : null));
    answer = true; // (leaving the page with the pane's unsaved text: the browser's own question, answered)
    const n = a.loads;
    await a.send("Page.navigate", { url: origins[0].origin + "/agents/?ui=next&chat&speed=20" });
    for (let i = 0; i < 150 && a.loads === n; i++) await new Promise((r) => setTimeout(r, 100));
    await a.until(`document.readyState === "complete" && !!window.__pageSync?.owner`, 30000);
    for (let i = 0; i < 100 && hits === 0; i++) await new Promise((r) => setTimeout(r, 100));
    await offline(a, true);
    await a.until(`navigator.onLine === false`);
    await put(a, "/after-lookup-failed.txt", "made while the account couldn't be read");
    await offline(a, false);
    const up = (await quiet(a.until(`(${PLACE})?.label === "My files" && (${PLACE}).line === "saved"`, 40000))) !== null;
    await quiet(b.until(`${W}.stat("/after-lookup-failed.txt").then((e) => !!e)`, 30000));
    ok(hits >= 1 && up && (await get(b, "/after-lookup-failed.txt")) === "made while the account couldn't be read", "a: the account's lookup failed (503) as the page loaded, a file made offline: back online, My files starts by itself and the file goes up", { hits, place: await line(a) });
    origins[0].rewrite(null);
  }

  // ---- Not now hides the files held back then; one held back since is said
  {
    const NOTE = `document.querySelector("#side-files-body .ft-notice")?.textContent ?? ""`;
    const me = await a.ev(`localStorage.getItem("sagebrush-signed-in")`);
    await a.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
    await put(a, "/signed-out-1.txt", "one");
    await a.until(`/^1 file is stored only/.test(${NOTE})`, 10000);
    await a.ev(`[...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === "Not now").click()`);
    await a.until(`${NOTE} === ""`, 5000);
    await put(a, "/signed-out-2.txt", "two");
    await quiet(a.until(`/^2 files are stored only/.test(${NOTE})`, 10000));
    ok(/^2 files are stored only in this browser/.test(await a.ev(NOTE)), "a: Not now, then another file held back: said again", await a.ev(NOTE));
    await a.ev(`(localStorage.setItem("sagebrush-signed-in", ${J(me)}), true)`);
  }
  const errors = [...a.errors, ...b.errors].filter((e) => !/WebSocket|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|net::/.test(String(e)));
  ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));

  // ---- an open file's edit that couldn't be saved: Sign out keeps it as a copy
  {
    const ROW = (name) => `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && !r.classList.contains('ft-place') && r.querySelector('.ft-name')?.textContent === ${J(name)})`;
    await put(a, "/stale.txt", "first version");
    await a.until(`(${PLACE}).line === "saved"`, 30000);
    await b.until(`${W}.stat("/stale.txt").then((e) => !!e)`, 30000);
    await a.until(`!!${ROW("stale.txt")}`, 10000);
    await a.ev(`(${ROW("stale.txt")}.click(), true)`);
    await a.until(`[...document.querySelectorAll('#artifacts .mode-toggle')].some((t) => !t.hidden && t.offsetParent !== null) && [...document.querySelectorAll('#artifacts .saved')].some((s) => s.textContent === "Saved")`, 20000);
    await a.ev(`(() => { const t = [...document.querySelectorAll('#artifacts .mode-toggle')].find((x) => !x.hidden && x.offsetParent !== null); if (t.textContent !== "View") t.click(); return true; })()`);
    await a.until(`!!document.querySelector('#artifacts textarea.code-edit')`);
    // (changed elsewhere as it's typed in, before that is saved: an edit made after such a change goes on top of it)
    await a.ev(`(() => { const ta = document.querySelector('#artifacts textarea.code-edit'); ta.value += " plus my edit"; ta.dispatchEvent(new Event("input")); return ${W}.putFile("/stale.txt", new TextEncoder().encode("changed elsewhere")).then(() => true); })()`);
    await a.until(`[...document.querySelectorAll('#artifacts .saved')].some((s) => /^Not saved/.test(s.textContent)) || [...document.querySelectorAll('#artifacts .pane-bar')].some((x) => !x.hidden && /changed elsewhere/.test(x.textContent))`, 10000);
    const loads0 = a.loads;
    await a.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === "Sign out").click(); return true; })()`);
    for (let i = 0; i < 150 && a.loads === loads0; i++) await new Promise((r) => setTimeout(r, 100));
    // (the open files are closed first, and what couldn't be saved is kept beside its file, sent as the account's changes are)
    const KEPT = `${W}.list("/").then(async (l) => { for (const e of l) { const p = e.path ?? "/" + e.name; if (/stale/.test(p) && p !== "/stale.txt" && new TextDecoder().decode((await ${W}.read(p)).content) === "first version plus my edit") return p; } return null; })`;
    const copy = (await quiet(b.until(`${KEPT}.then((p) => !!p)`, 30000))) !== null ? await b.ev(KEPT) : null;
    ok(!!copy && (await get(b, "/stale.txt")) === "changed elsewhere", "a: Sign out with an open file's edit that couldn't be saved (changed elsewhere meanwhile): kept as a copy beside it, which the other device has, and nothing written over", { copy, stale: await get(b, "/stale.txt") });
    await quiet(a.until(`document.readyState === "complete"`, 20000));
    const left = await quiet(a.ev(`(async () => { for (let i = 0; i < 40; i++) { const db = (await indexedDB.databases()).find((x) => x.name === "sagebrush-global-v1"); if (!db) return 0; const n = await new Promise((r) => { const q = indexedDB.open("sagebrush-global-v1"); q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains("records")) { d.close(); return r(0); } const c = d.transaction("records").objectStore("records").count(); c.onsuccess = () => { d.close(); r(c.result); }; }; q.onerror = () => r(-1); }); if (n === 0) return 0; await new Promise((r) => setTimeout(r, 250)); } return "still there"; })()`));
    ok(left === 0, "a: signed out: this browser's copy of the memory and the board is gone", left);
  }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally {
  for (const d of devices) await d.close().catch(() => {});
  for (const o of origins) await o.close().catch(() => {});
  await h.stop();
}
console.log(failures ? `${failures} FAILED` : `${count}/${count} passed`);
process.exit(failures ? 1 : 0);
