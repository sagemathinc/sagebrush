// ci: web-sync.10 order=51 chrome
// My files' keys on the Agents page, end to end: the built page (web/dist) in three browsers (headless Chromiums, each
// its own profile and session) against the real /api/cloud/v1 and key chain in Miniflare:
//   - the first browser: set up without a question, its recovery sheet once, then "saved"; neither the code nor a secret key in
//     this browser's storage or on a channel, and no passphrase's key made;
//   - a second one: nothing is answered before Show code; wrong digits add nothing; the right ones, typed in the first and
//     confirmed in the second, do, and its files are there; after a reload it opens without a question;
//   - removed from the first, whose last step fails: said there, over a reload, and finished with Try again; the second says
//     it was removed: its copies of what is in Cloud are gone, what never got there is kept; approved again, all is back;
//   - signed out: the copies go, what isn't in Cloud stays; signed in again it opens by itself, and after Forget this
//     browser it has to be approved;
//   - every browser lost: a third one with the recovery code; the others ticked, and removed, before it opens or sends
//     anything, in any of its tabs, over a reload, a removal that fails and a sign-in given up; the old code
//     opens nothing any more; a new code from the list of browsers;
//   - a recovery that got no answer, stored later: in with it, and a new code asked for;
//   - signed in long ago: asked to sign in again first; the code put off with Later is said until there is a saved one.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-agents-keys.mjs
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin, offline } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), DIST = join(here, "../..", "dist");
const A = "a9f2a9f2-0001-4a9f-8a9f-a9f2a9f2a901", OLD = "a9f2a9f2-0002-4a9f-8a9f-a9f2a9f2a902";
const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}
const PLACE = `(() => { const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"); const row = n?.closest(".ft-row"); return n ? { label: n.textContent, text: row?.querySelector(".ft-status")?.textContent ?? row?.querySelector(".ft-dot")?.title ?? "" } : null; })()`;
const W = `window.__pageFiles.w`;
const DLG = `document.querySelector("dialog.mfk[open]")`;
const NOTE = `(document.querySelector("#side-files-body .ft-notice")?.textContent ?? "")`;

const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const h = await startCloud({ accounts: [A, OLD], cloud: true, bindings: { SYNC_E2E: "1", ...R2 } });
const browsers = [], origins = [];
try {
  // (as an account that signed in with an email has it)
  await (await h.mf.getD1Database("SHARE_DB", "sync")).prepare("UPDATE accounts SET email = ?2 WHERE account_id = ?1").bind(A, "person@example.com").run();
  for (let i = 0; i < 4; i++) {
    origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(i === 3 ? OLD : A), files: DIST }));
    browsers.push(await device());
  }
  const load = async (P, i, path = "/agents/?ui=next&chat&speed=20") => {
    const n = P.loads;
    await P.send("Page.navigate", { url: origins[i].origin + path });
    for (let t = 0; t < 150 && P.loads === n; t++) await new Promise((r) => setTimeout(r, 100));
    await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
  };
  const tab = async (i) => {
    const P = await browsers[i].tab();
    browsers[i].handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    // (what the page's tabs tell each other, for the check below)
    await P.send("Page.enable", {});
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__said = []; { const f = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function (m) { try { window.__said.push(JSON.stringify(m)); } catch {} return f.call(this, m); }; }` });
    await load(P, i);
    return P;
  };
  const title = (P, t, ms = 30000) => P.until(`${DLG}?.querySelector("h3")?.textContent === ${J(t)}`, ms).catch(async (e) => { throw new Error(`no dialog ${J(t)}: ${J([await line(P), await text(P), await P.ev(NOTE), await P.ev("location.href"), P.errors.slice(-3)])}: ${e.message}`); });
  const text = (P) => P.ev(`${DLG}?.innerText ?? null`);
  const has = (P, t, ms = 30000) => P.until(`(${DLG}?.innerText ?? "").includes(${J(t)})`, ms);
  const press = (P, label) => P.ev(`(() => { const b = [...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(label)}); if (!b) throw new Error("no button ${label} in " + ${DLG}.innerText); b.click(); return true; })()`);
  const type = async (P, value) => { await P.until(`!!${DLG}?.querySelector("input:not([type=checkbox])")`, 30000); return P.ev(`(() => { const i = ${DLG}.querySelector("input:not([type=checkbox])"); i.value = ${J(value)}; return true; })()`); };
  const line = (P) => P.ev(`(${PLACE})?.text ?? null`);
  const saved = (P, ms = 40000) => P.until(`/saved/.test((${PLACE})?.text ?? "") && (${PLACE}).label === "My files"`, ms).catch(async (e) => { throw new Error(`not saved: ${J([await line(P), await text(P), await P.ev(NOTE)])}: ${e.message}`); });
  const note = (P, r, ms = 30000) => P.until(`${r}.test(${NOTE})`, ms);
  const act = (P, label) => P.ev(`(() => { [...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === ${J(label)}).click(); return true; })()`);
  const put = (P, p, t) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
  const get = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);
  const menu = (P, label) => P.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); const b = [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === ${J(label)} && !x.hidden); if (!b) return false; b.click(); return true; })()`);
  const gone = (P) => P.until(`!${DLG}`, 30000);
  /** Whoever waits to be approved now, as `by` sees it, answered with Not me in P: a browser that went in with the code
   *  instead has left its request, for ten minutes, and the question about it would come over whatever P does next. */
  const notMe = async (P, by = P) => {
    const all = await by.ev(`(async () => {
      const m = await import("/sagebrush-e2e.js"), db = await new Promise((r) => { const o = indexedDB.open("sagebrush-e2e-v1"); o.onsuccess = () => r(o.result); });
      const [id] = await new Promise((r) => { const q = db.transaction("devices").objectStore("devices").getAllKeys(); q.onsuccess = () => r(q.result); });
      db.close();
      return (await m.DeviceKeys.load(id)).waitingEnrollments();
    })()`);
    await P.ev(`(localStorage.setItem("sagebrush-myfiles-notme", JSON.stringify([...new Set([...JSON.parse(localStorage.getItem("sagebrush-myfiles-notme") ?? "[]"), ...${J(all)}])])), true)`);
    // (one it was just about to ask, or asks already)
    for (let i = 0; i < 20; i++) { if (await P.ev(`${DLG}?.querySelector("h3")?.textContent === "Is this you?"`)) await press(P, "Not me"); await sleep(100); }
  };
  /** what is kept here of recoveries whose other browsers are still to be decided about; `add`: one more, as another tab's */
  const unsaid = (P, add = false) => P.ev(`(async () => {
    const id = ${add} ? await new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const q = r.result.transaction("pins").objectStore("pins").getAllKeys(); q.onsuccess = () => { r.result.close(); ok(q.result[0]); }; }; }) : null;
    return await new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-others-v1", 1); r.onerror = () => no(r.error); r.onupgradeneeded = () => r.result.createObjectStore("unsaid"); r.onsuccess = () => { const tx = r.result.transaction("unsaid", "readwrite"), s = tx.objectStore("unsaid"); if (id) s.put(1, id); const q = s.count(); tx.oncomplete = () => { r.result.close(); ok(q.result); }; }; });
  })()`);
  /** everything this browser keeps, as text: its storage's values, the keys' own objects as what they are */
  const kept = (P) => P.ev(`(async () => {
    const out = [JSON.stringify({ ...localStorage }), JSON.stringify({ ...sessionStorage }), ...window.__said];
    const show = (v) => v instanceof CryptoKey ? "CryptoKey(" + v.type + ", extractable " + v.extractable + ")" : v instanceof Uint8Array ? "bytes(" + v.length + ")" : v && typeof v === "object" ? "{" + Object.entries(v).map(([k, x]) => k + ": " + show(x)).join(", ") + "}" : String(v);
    for (const { name } of await indexedDB.databases()) if (/e2e|volume-seen/.test(name)) out.push(await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = async () => { const t = []; for (const s of r.result.objectStoreNames) t.push(s + ": " + await new Promise((k) => { const q = r.result.transaction(s).objectStore(s).getAll(); q.onsuccess = () => k(q.result.map(show).join("; ")); })); r.result.close(); ok(t.join(" | ")); }; }));
    return out;
  })()`);

  // ---- the first browser
  const a = await tab(0);
  await title(a, "Your recovery sheet");
  ok(await a.ev(`document.activeElement?.tagName === "H3"`), "a: My files is set up without a question, no button holding the focus");
  const code = await a.ev(`${DLG}.querySelector("pre").textContent`), said = await text(a), email = (await a.ev(`fetch("/api/share/me").then((r) => r.json()).then((x) => x.email ?? "")`)), host = await a.ev("location.host");
  // (what Save writes and Print prints)
  await a.ev(`(() => { window.sheets = []; const f = URL.createObjectURL; URL.createObjectURL = (b) => { if (b.type === "text/html") b.text().then((t) => sheets.push(t)); return f.call(URL, b); }; HTMLAnchorElement.prototype.click = function () { sheets.name = this.download; }; const src = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "srcdoc"); Object.defineProperty(HTMLIFrameElement.prototype, "srcdoc", { get: src.get, set(v) { sheets.push(v.replace("<h1>", "<script>window.print = () => { parent.printed = document.body.innerText; }</" + "script><h1>")); src.set.call(this, sheets.at(-1)); } }); return true; })()`);
  await press(a, "Save");
  await a.until(`sheets.length === 1`);
  await press(a, "Print");
  await a.until(`typeof window.printed === "string"`);
  const sheets = await a.ev(`[sheets[0], printed]`), year = String(new Date().getFullYear());
  ok(sheets.every((s) => [code, host, email, year].every((x) => s.includes(x))) && !!email && [host, email].every((x) => said.includes(x)), "a: a recovery sheet to save and to print: the code, the site, the account's email and the date", { sheets, said, email });
  ok(code.replace(/[^A-Za-z0-9]/g, "").length >= 26 && /lose the code too, nobody can open them/.test(said), "a: its recovery code, and what losing it means", said);
  await a.ev(`(${DLG}.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  await new Promise((r) => setTimeout(r, 7000)); // (as somebody who prints it: the page looks at its keys again meanwhile)
  const beside = await a.ev(NOTE);
  ok(!/haven't saved/.test(beside), "a: with the sheet up, Files doesn't say as well that no code was saved", beside);
  await press(a, "I saved it");
  await saved(a);
  await gone(a);
  ok((await a.ev(NOTE)) === "", "a: My files is on, and nothing is asked any more", await a.ev(NOTE));
  await put(a, "/first.txt", "from the first browser");
  await saved(a);
  {
    const all = (await kept(a)).join("\n"), bare = code.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
    ok(!all.toLowerCase().replace(/[^a-z0-9]/g, "").includes(bare) && /CryptoKey\(private, extractable false\)/.test(all) && !/extractable true\)/.test(all.replace(/CryptoKey\(public, extractable true\)/g, "")), "a: the code isn't kept here, and the private keys can't be read out", all.slice(-600));
  }

  // ---- a second browser, approved from the first
  const approveFrom = async (from, to, wrongFirst = false) => {
    await title(to, "Approve this browser");
    await title(from, "Is this you?", 40000);
    const before = [await text(from), await to.ev(`!!${DLG}.querySelector(".mfk-digits")`)];
    await press(from, "Show code");
    await to.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000);
    await has(from, "Type the six digits");
    const six = await to.ev(`${DLG}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`), shown = await text(from);
    if (wrongFirst) {
      await type(from, String((Number(six) + 1) % 1e6).padStart(6, "0"));
      await press(from, "Go on");
      await has(from, "Not those digits");
    }
    await type(from, six);
    await press(from, "Go on");
    await has(from, "They match");
    const early = await to.ev(`fetch("/api/sync/v1/e2e/chain?from=0").then((r) => r.json()).then((c) => c.entries.map((e) => JSON.parse(e).body.op).at(-1))`);
    await press(to, "They match");
    await has(from, "It opens your files now");
    await press(from, "Done");
    await saved(to);
    await gone(to);
    return { before, six, shown, early };
  };
  const b = await tab(1);
  {
    const r = await approveFrom(a, b, true);
    ok(!/\d{3} ?\d{3}/.test(r.before[0]) && r.before[1] === false, "b waits; a asks, and no digits are anywhere before Show code", r.before);
    ok(/^\d{6}$/.test(r.six) && !r.shown.replace(/\D/g, "").includes(r.six), "b shows six digits, and a only asks for them", r);
    ok(r.early !== "add", "wrong digits are refused, and b isn't added before it has confirmed too", r.early);
    ok((await get(b, "/first.txt")) === "from the first browser", "b: its files are there");
  }
  await load(b, 1);
  await saved(b);
  ok(!(await b.ev(`!!${DLG}`)) && (await b.ev(NOTE)) === "", "b: after a reload My files opens without a question");
  await put(b, "/second.txt", "from the second browser");
  await saved(b);
  await a.until(`${W}.stat("/second.txt").then((e) => !!e)`, 30000);

  // ---- b removed from a; its last step fails at first
  // (what b sent is read back a few seconds after: only those copies are deleted)
  await b.until(`(() => {
    const at = (p) => { for (const [k, v] of Object.entries(localStorage)) if (k.startsWith(p) && !/:(pull|copies)$/.test(k)) try { return JSON.parse(v); } catch {} return null; };
    const base = at("sagebrush-cloud-folder:"), read = at("sagebrush-myfiles-read:");
    return !!base?.files?.["second.txt"] && read?.generation === base.generation && read.not.length === 0;
  })()`, 60000);
  await offline(b, true);
  await put(b, "/only-here.txt", "never got to Cloud");
  origins[0].refuse((method, url) => method === "PUT" && url.includes("/volume-key/"));
  ok(await menu(a, "Browsers and recovery…"), "a: the account's menu has the list of browsers");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  const rows = await a.ev(`[...${DLG}.querySelectorAll(".mfk-row")].map((r) => r.innerText.replace(/\\s+/g, " "))`);
  ok(/this browser/.test(rows[0]) && !/Remove/.test(rows[0]) && /Remove/.test(rows[1]) && rows.every((r) => /added .*20\d\d/.test(r)), "a: both browsers, each with its date; the other can be removed", rows);
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
  await press(a, "Remove");
  await has(a, "isn't finished yet", 40000);
  await press(a, "Close");
  await note(a, /Removing a browser isn't finished yet/);
  await load(a, 0);
  await note(a, /Removing a browser isn't finished yet/, 40000);
  ok(true, "a: a removal whose last step failed is said, after a reload too");
  origins[0].refuse(null);
  await act(a, "Try again");
  await a.until(`!/isn't finished/.test(${NOTE})`, 30000);
  ok(true, "a: Try again finishes it");
  await saved(a);
  // (another tab of b's is in a recovery as this one finds b removed: what that one left to be said isn't this one's to end)
  await unsaid(b, true);
  await offline(b, false);
  await title(b, "This browser was removed", 60000);
  const still = await unsaid(b);
  const told = await text(b);
  ok((await get(b, "/first.txt")) === null && (await get(b, "/second.txt")) === null && (await get(b, "/only-here.txt")) === "never got to Cloud", "b: told it was removed: its copies of what is in Cloud are gone, what never got there is kept", { told, files: [await get(b, "/first.txt"), await get(b, "/second.txt"), await get(b, "/only-here.txt")] });
  ok(/2 files that are in Cloud were deleted here/.test(told) && /1 file that may be only here is kept/.test(told), "b: and how many", told);
  await a.until(`Promise.all(["/first.txt", "/second.txt"].map((p) => ${W}.stat(p))).then((x) => x.every(Boolean))`);
  await press(b, "Approve it again");
  await approveFrom(a, b);
  ok(still === 1 && (await unsaid(b)) === 0, "b: a recovery begun in another tab still asks which browsers stay after this one was found removed, and no more once it's approved", { still, now: await unsaid(b) });
  await b.until(`${W}.stat("/second.txt").then((e) => !!e)`, 30000);
  await a.until(`${W}.stat("/only-here.txt").then((e) => !!e)`, 30000);
  ok((await get(b, "/first.txt")) === "from the first browser" && (await get(a, "/only-here.txt")) === "never got to Cloud" && (await get(a, "/first.txt")) !== null, "b: approved again, all is back, and what was only there has gone up; nothing was removed on a");

  // ---- signing out
  const signIn = async (P, i) => { origins[i].session(await h.signIn(A)); await load(P, i); };
  {
    await saved(b);
    await new Promise((r) => setTimeout(r, 6000));
    // (a file open: what is shown stays as it is until the answer is yes)
    const shown = `[location.href, document.querySelector("#artifacts")?.offsetParent != null && document.querySelector("#artifacts").innerText.includes("from the first browser")].join()`;
    await b.ev(`([...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === "first.txt").click(), true)`);
    await b.until(`(${shown}).endsWith("true")`, 30000);
    const at = await b.ev(shown);
    await menu(b, "Sign out");
    await title(b, "Sign out?");
    const asks = await text(b), under = await b.ev(shown);
    await press(b, "Stay");
    await gone(b);
    ok(/copies of files that are in Cloud are deleted/.test(asks) && /only runs out deletes nothing/.test(asks) && (await get(b, "/first.txt")) !== null && under === at && (await b.ev(shown)) === at, "b: Sign out says what it does here; Stay changes nothing, what is shown neither", asks);
    // (how many changes wait can't be told: said, never taken for none)
    await b.ev(`(window.stays = window.__sbAccountHooks.signOut(null), true)`);
    await title(b, "Sign out?");
    const unknown = await text(b);
    await press(b, "Stay");
    ok(/^.*It isn't known whether all your changes in My files have reached Cloud yet\./s.test(unknown) && !/null/.test(unknown) && (await b.ev(`stays`)) === false, "b: …it can't be told whether changes wait: said so", unknown);
    await gone(b);
    const n = b.loads;
    await menu(b, "Sign out");
    await title(b, "Sign out?");
    await press(b, "Sign out");
    for (let t = 0; t < 400 && b.loads === n; t++) await new Promise((r) => setTimeout(r, 100));
    await b.until(`document.readyState === "complete" && !!document.querySelector("#acctslot .sbacct-in")`, 30000);
    // (this browser's files are closed to whoever is there now: read from its database)
    const left = await b.ev(`(async () => { const out = []; for (const { name } of await indexedDB.databases()) { const db = await new Promise((ok) => { const r = indexedDB.open(name); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); if (!db) continue; for (const s of db.objectStoreNames) if (s === "entries") out.push(...await new Promise((k) => { const q = db.transaction(s).objectStore(s).getAll(); q.onsuccess = () => k(q.result.filter((e) => e.kind !== "folder").map((e) => e.path)); })); db.close(); } return out; })()`);
    ok(b.loads > n && !left.some((p) => /first|second|only-here/.test(p)), "b: signed out, its copies are gone", left);
    await signIn(b, 1);
    await saved(b);
    ok(!(await b.ev(`!!${DLG}`)) && (await get(b, "/first.txt")) === "from the first browser" && (await get(a, "/first.txt")) !== null, "b: signed in again, it opens by itself, its files back; none was removed in Cloud");
    const n2 = b.loads;
    await menu(b, "Sign out");
    await title(b, "Sign out?");
    await b.ev(`(${DLG}.querySelector("input[type=checkbox]").checked = true)`);
    await press(b, "Sign out");
    await title(b, "Forget this browser too?");
    await has(b, "a browser you approved and didn't forget");
    await press(b, "Forget it too");
    for (let t = 0; t < 400 && b.loads === n2; t++) await new Promise((r) => setTimeout(r, 100));
    await signIn(b, 1);
    await title(b, "Approve this browser", 40000);
    await has(b, "Open Sagebrush in a browser you already use");
    ok(true, "b: with Forget this browser it has to be approved again");
    await press(b, "Cancel");
  }

  // ---- every browser lost: the recovery code
  const c = await tab(2);
  await title(c, "Approve this browser");
  await has(c, "Open Sagebrush in a browser you already use");
  await press(c, "Use my recovery code");
  await title(c, "Use my recovery code");
  // (a browser whose localStorage is full, until it is said)
  const room = await c.ev(`(() => { let n = 0; for (let k = 1 << 22; k >= 1; k >>= 1) for (;;) { try { localStorage.setItem("full-" + n, "x".repeat(k)); n++; } catch { break; } } try { localStorage.setItem("sagebrush-more", "1"); return true; } catch { return false; } })()`);
  ok(!room, "(c's localStorage is full)");
  await type(c, "not a code");
  await press(c, "Go on");
  await has(c, "doesn't open your files");
  ok((await unsaid(c)) === 1, "c: a wrong code doesn't end what another tab's recovery left to be said");
  await type(c, code);
  await press(c, "Go on");
  await title(c, "Your recovery sheet", 40000);
  const code2 = await c.ev(`${DLG}.querySelector("pre").textContent`);
  // (nothing is opened or sent under the sheet or the list, however often My files looks again (it does when the browser is
  //  back online), nor by another tab: a browser that isn't removed yet could still open it)
  const inCloud = async () => (await (await h.mf.getR2Bucket("CLOUD_BUCKET", "sync")).list()).objects.map((o) => `${o.key} ${o.etag}`).sort().join();
  let n = 0;
  const before = await inCloud(), waits = async (P) => {
    await P.send("Page.bringToFront"); // (a page behind another isn't drawn again)
    for (let i = 0; i < 3; i++) { await P.ev(`(dispatchEvent(new Event("online")), true)`); await sleep(1500); }
    await put(P, `/while-${++n}.txt`, "written meanwhile");
    await sleep(3000);
    return { cloud: (await inCloud()) === before, first: await get(P, "/first.txt"), place: await P.ev(PLACE) };
  };
  const c1 = await tab(2), under = [await waits(c), await waits(c1)];
  // (the page reloaded at the sheet: the list all the same; the code, which nobody saved, is asked for after)
  // (behind its other tab first, which looks for browsers that wait meanwhile: there is this one's own request, from before
  //  it used the code. Then behind a page that isn't Sagebrush's: asked once it's looked at)
  await c1.send("Page.bringToFront");
  await load(c, 2);
  await sleep(13000);
  const first = await c1.ev(`${DLG}?.querySelector("h3")?.textContent ?? null`);
  ok(first !== "Is this you?", "c: no browser that waits is asked about before it's said which others stay", first);
  const front = await browsers[2].tab();
  await front.send("Page.bringToFront");
  await c1.ev(`(${DLG}?.close(), true)`);
  await c.send("Page.bringToFront");
  await title(c, "Your other browsers");
  await has(c, "Keep all");
  under.push(await waits(c1), await waits(c));
  ok(under.every((x) => x.cloud && x.first === null && /not syncing yet/.test(x.place?.text)), "c: until the other browsers were decided about, nothing of My files is opened or sent, in either of its tabs", under);
  const ticks = await c.ev(`[...${DLG}.querySelectorAll("input[type=checkbox]")].map((x) => x.checked)`);
  ok(code2 !== code && ticks.length >= 2 && ticks.every(Boolean) && (await get(c, "/first.txt")) === null, "c: with the code, a new one; then the other browsers, all ticked, before anything opens", { ticks });
  // (the removal fails, then wants a sign-in that is given up, in both ways, then the list can't be read: asked again each
  //  time, and nothing opened or sent meanwhile)
  await c.ev(`(() => { const real = window.fetch; window.fault = null; window.fetch = (u, o) => {
    const url = String(u?.url ?? u), chain = url.includes("/e2e/chain"), post = o?.method === "POST";
    if (fault === "fails" && chain && post) return Promise.resolve(new Response("{}", { status: 503, headers: { "content-type": "application/json" } }));
    if (fault === "sign in" && chain && post) return Promise.resolve(new Response('{"error":"fresh_auth_required"}', { status: 401, headers: { "content-type": "application/json" } }));
    if (fault === "no list" && chain && !post) return Promise.reject(new TypeError("Failed to fetch"));
    return real(u, o);
  }; window.open = () => null; return true; })()`);
  const again = [], listed = async () => { await title(c, "Your other browsers"); await has(c, "aren't removed yet: they can still open your files"); again.push(await waits(c), { boxes: await c.ev(`document.querySelectorAll("dialog.mfk").length`), ticks: await c.ev(`[...${DLG}.querySelectorAll("input[type=checkbox]")].map((x) => x.checked).join()`) }); };
  await c.ev(`(fault = "fails", ${DLG}.querySelectorAll("input[type=checkbox]")[0].checked = false, true)`);
  await press(c, "Remove the ticked ones");
  await listed();
  await c.ev(`(fault = "sign in", true)`);
  await press(c, "Remove the ticked ones");
  await has(c, "Sign in again first");
  await press(c, "Cancel");
  await listed();
  await press(c, "Remove the ticked ones");
  await has(c, "Sign in again first");
  await press(c, "Sign in");
  await has(c, "Sign in in the new tab");
  await press(c, "Cancel");
  await listed();
  ok(again.filter((x) => "cloud" in x).every((x) => x.cloud && x.first === null && /not syncing yet/.test(x.place?.text)) && again.filter((x) => "boxes" in x).every((x) => x.boxes === 1 && x.ticks.startsWith("false,true")), "c: a removal that fails, or whose sign-in is given up: asked again, as it was ticked, and still nothing is opened or sent", again);
  await c.ev(`(fault = "no list", true)`);
  await press(c, "Remove the ticked ones");
  await has(c, "nothing is opened here", 60000);
  const unread = [await waits(c), await c.ev(`[...${DLG}.querySelectorAll("button")].map((b) => b.textContent).join()`)];
  ok(unread[0].cloud && unread[0].first === null && unread[1] === "Keep all,Try again", "c: …the list not to be read: said, and the same", unread);
  await c.ev(`(fault = null, true)`);
  await press(c, "Try again");
  await c.until(`!!${DLG}?.querySelector("input[type=checkbox]")`, 30000);
  // (…and reloaded at the list, twice, the same)
  await load(c, 2);
  await has(c, "Remove the ones you lost", 40000);
  await load(c, 2);
  await has(c, "Remove the ones you lost", 40000);
  const back = [await waits(c), await unsaid(c)];
  ok(back[0].cloud && back[0].first === null && /not syncing yet/.test(back[0].place?.text) && back[1] === 1, "c: the page reloaded before it was said, its localStorage full: asked again, nothing opened or sent", back);
  await c.ev(`(Object.keys(localStorage).filter((k) => k.startsWith("full-")).forEach((k) => localStorage.removeItem(k)), true)`);
  await notMe(c);
  await c.ev(`(${DLG}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`);
  await press(c, "Remove the ticked ones");
  await saved(c, 60000);
  await gone(c);
  ok((await get(c, "/first.txt")) === "from the first browser", "c: its files are there");
  await c1.send("Page.bringToFront");
  await saved(c1, 60000);
  await c.send("Page.bringToFront");
  ok((await unsaid(c)) === 0, "c: …said: it's kept no longer");
  await c1.send("Page.close");
  await title(a, "This browser was removed", 60000);
  ok((await get(a, "/first.txt")) === null, "a: removed with the rest, its copies gone");
  await press(a, "Approve it again");
  await title(a, "Approve this browser");
  await has(a, "Open Sagebrush in a browser you already use");
  await press(a, "Use my recovery code");
  await title(a, "Use my recovery code");
  await type(a, code);
  await press(a, "Go on");
  await has(a, "doesn't open your files");
  ok(true, "a: the code used opens nothing any more");
  await press(a, "Cancel");
  // (a new one, from the list)
  await notMe(c);
  await c.until(`!${DLG}`);
  await menu(c, "Browsers and recovery…");
  await c.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 1`, 30000);
  await press(c, "New recovery code");
  await has(c, "It replaces the one you have");
  await press(c, "Get a new code");
  await title(c, "Your recovery sheet");
  let code3 = await c.ev(`${DLG}.querySelector("pre").textContent`);
  await press(c, "I saved it");
  await has(c, "Your new code works now");
  await press(c, "Done");
  ok(code3 !== code2, "c: a new recovery code, in use at once");
  // (what was written while My files waited)
  await note(c, /\d files are stored only in this browser/);
  await act(c, "Move them to Cloud");
  await c.until(`!/stored only/.test(${NOTE})`, 30000);
  for (let i = 0; i < 40 && (await inCloud()) === before; i++) await sleep(500);
  await saved(c);
  ok((await inCloud()) !== before, "c: …and what was written meanwhile goes up once it's chosen", { c: await line(c) });

  // ---- a new code whose request gets no answer: the old one can't be kept, and the person may not have the new one
  {
    await c.ev(`(() => { const real = window.fetch; let lost = false; window.fetch = (u, o) => { const url = String(u?.url ?? u); if (o?.method === "POST" && url.includes("/e2e/chain")) lost = true; return lost && url.includes("/e2e/") ? Promise.reject(new TypeError("Failed to fetch")) : real(u, o); }; window.back = () => { window.fetch = real; return true; }; return true; })()`);
    await menu(c, "Browsers and recovery…");
    await has(c, "These can open your files");
    await press(c, "New recovery code");
    await has(c, "It replaces the one you have");
    await press(c, "Get a new code");
    await title(c, "Your recovery sheet");
    await press(c, "I saved it");
    await c.until(`[...(${DLG}?.querySelectorAll("button") ?? [])].map((b) => b.textContent).join() === "Close"`, 60000);
    await press(c, "Close");
    await gone(c);
    await c.ev(`back()`);
    await note(c, /new recovery code isn't in use yet/);
    await act(c, "Finish");
    await title(c, "Your new recovery code");
    await press(c, "Keep the old one");
    await has(c, "may be in use already, so the old one can't be kept");
    ok(await c.ev(`![...${DLG}.querySelectorAll("button")].some((b) => b.textContent === "Keep the old one")`), "c: a new code whose request got no answer: it says that the old one can't be kept", await text(c));
    await press(c, "I don't have it");
    await title(c, "Your recovery sheet");
    code3 = await c.ev(`${DLG}.querySelector("pre").textContent`);
    await press(c, "I saved it");
    await has(c, "Your new code works now");
    await press(c, "Done");
    await gone(c);
    ok((await c.ev(NOTE)) === "", "c: …and another new one takes its place", await c.ev(NOTE));
    // (another tab, at its Sync panel say, puts one in use while this one still asks what is to become of it)
    await c.ev(`(() => { const real = window.fetch; let lost = false; window.fetch = (u, o) => { const url = String(u?.url ?? u); if (o?.method === "POST" && url.includes("/e2e/chain")) lost = true; return lost && url.includes("/e2e/") ? Promise.reject(new TypeError("Failed to fetch")) : real(u, o); }; window.back = () => { window.fetch = real; return true; }; return true; })()`);
    await menu(c, "Browsers and recovery…");
    await has(c, "These can open your files");
    await press(c, "New recovery code");
    await has(c, "It replaces the one you have");
    await press(c, "Get a new code");
    await title(c, "Your recovery sheet");
    code3 = await c.ev(`${DLG}.querySelector("pre").textContent`);
    await press(c, "I saved it");
    await c.until(`[...(${DLG}?.querySelectorAll("button") ?? [])].map((b) => b.textContent).join() === "Close"`, 60000);
    await press(c, "Close");
    await gone(c);
    await c.ev(`back()`);
    await note(c, /new recovery code isn't in use yet/);
    await act(c, "Finish");
    await title(c, "Your new recovery code");
    await c.ev(`(async () => {
      const m = await import("/sagebrush-e2e.js"), db = await new Promise((r) => { const o = indexedDB.open("sagebrush-e2e-v1"); o.onsuccess = () => r(o.result); });
      const [id] = await new Promise((r) => { const q = db.transaction("devices").objectStore("devices").getAllKeys(); q.onsuccess = () => r(q.result); });
      db.close();
      return (await m.DeviceKeys.load(id)).recoveryCode().finish(${J(code3)});
    })()`);
    await press(c, "Keep the old one");
    await has(c, "Your new code works now");
    ok(true, "c: a new code that another tab put in use meanwhile isn't said to be given up");
    await press(c, "Done");
    await gone(c);
  }

  // ---- a recovery whose request gets no answer, and is stored a moment later
  {
    const lose = (P) => P.ev(`(() => { const real = window.fetch; let lost = false; window.fetch = (u, o) => { const url = String(u?.url ?? u); if (o?.method === "POST" && url.includes("/e2e/chain") && !window.late) { lost = true; window.back = () => { lost = false; return true; }; window.late = async () => { lost = false; window.fetch = real; return (await real(u, o)).status; }; } return lost && url.includes("/e2e/") ? Promise.reject(new TypeError("Failed to fetch")) : real(u, o); }; return true; })()`);
    const recover = async (P, typed) => {
      await title(P, "Approve this browser");
      await has(P, "Open Sagebrush in a browser you already use");
      await press(P, "Use my recovery code");
      await title(P, "Use my recovery code");
      await type(P, typed);
      await notMe(P, c);
      await press(P, "Go on");
    };
    await a.until(`!${DLG}`);
    await lose(a);
    await act(a, "Approve this browser");
    await recover(a, code3);
    await has(a, "It isn't known yet whether that worked", 60000);
    await press(a, "Close");
    await gone(a);
    // (stored only once the person has begun again)
    await a.ev(`back()`);
    await act(a, "Approve this browser");
    await has(a, "Open Sagebrush in a browser you already use");
    ok((await a.ev(`late()`)) === 201, "(the first try stored after all)");
    await recover(a, code3);
    await has(a, "It replaces the one you have", 60000);
    await press(a, "Get a new code");
    await title(a, "Your recovery sheet");
    const code4 = await a.ev(`${DLG}.querySelector("pre").textContent`);
    await press(a, "I saved it");
    await has(a, "Your new code works now");
    await press(a, "Done");
    await title(a, "Your other browsers");
    await has(a, "Keep all");
    await press(a, "Keep all");
    await saved(a, 60000);
    await gone(a);
    ok((await get(a, "/first.txt")) === "from the first browser" && (await a.ev(NOTE)) === "", "a: tried again, it is in with the first try, and asked for a new code, since nobody saw that one's");
    // (and stored before the person goes on: nothing is left to approve)
    await b.until(`!${DLG}`);
    await lose(b);
    await act(b, "Approve this browser");
    await recover(b, code4);
    await has(b, "It isn't known yet whether that worked", 60000);
    await press(b, "Close");
    await gone(b);
    ok((await b.ev(`late()`)) === 201, "(the same in b)");
    await act(b, "Approve this browser");
    await has(b, "Remove the ones you lost", 40000);
    const shut = await get(b, "/first.txt");
    await press(b, "Keep all");
    await saved(b, 60000);
    await gone(b);
    await note(b, /haven't saved a recovery code/);
    ok(shut === null && (await get(b, "/first.txt")) === "from the first browser", "b: Approve this browser asks which other browsers stay, then opens its files, and a recovery code is asked for", shut);
  }

  // ---- a sign-in of before the last 15 minutes; and the code put off
  {
    // (its session as one of an hour ago)
    const cookie = await h.signIn(OLD), db = await h.mf.getD1Database("SHARE_DB", "sync");
    await db.prepare("UPDATE sessions SET reauth_ms = ?2 WHERE token_hash = ?1").bind(createHash("sha256").update(cookie.split("=")[1]).digest("hex"), Date.now() - 3600_000).run();
    origins[3].session(cookie);
    const d = await tab(3);
    await title(d, "My files");
    await has(d, "Sign in again to set it up");
    ok((await d.ev(`${W}.list("/").then((l) => l.length >= 0)`)) && !(await d.ev(`localStorage.getItem("sagebrush-myfiles-bound")`)), "d: signed in a while ago: asked to sign in again first, and nothing is set up yet");
    await press(d, "Not now");
    await note(d, /only in this browser/);
    await act(d, "Set up My files");
    await has(d, "Sign in again to set it up");
    await d.ev(`(window.open = (u) => { window.asked = u; return null; }, true)`);
    await press(d, "Sign in");
    await has(d, "Sign in in the new tab");
    ok(new URL(await d.ev("window.asked"), h.url).searchParams.get("return") === "/agents/?signed-in-again", "d: the sign-in is in a tab of its own", await d.ev("window.asked"));
    await d.ev(`(window.dispatchEvent(new Event("focus")), true)`);
    await has(d, "You haven't signed in again yet");
    await press(d, "Sign in");
    await has(d, "Sign in in the new tab");
    origins[3].session(await h.signIn(OLD));
    await d.ev(`(window.dispatchEvent(new StorageEvent("storage", { key: "sagebrush-signed-in-again" })), true)`);
    await title(d, "Your recovery sheet");
    await press(d, "Later");
    await saved(d);
    await gone(d);
    await note(d, /haven't saved a recovery code/);
    await load(d, 3);
    await note(d, /haven't saved a recovery code/, 40000);
    ok(true, "d: signed in again: set up; the code put off is said, after a reload too");
    // (the only browser, and nobody has a code: it can be signed out, never forgotten)
    const forget = async () => { await menu(d, "Sign out"); await title(d, "Sign out?"); await d.ev(`(${DLG}.querySelector("input[type=checkbox]").checked = true)`); await press(d, "Sign out"); await title(d, "Forget this browser too?"); };
    const choices = () => d.ev(`[...${DLG}.querySelectorAll(".mfk-acts button")].map((x) => x.textContent)`);
    await saved(d);
    const loads = d.loads;
    await forget();
    await has(d, "No other browser can open your files");
    const first = [await text(d), await choices()];
    await press(d, "Stay");
    await gone(d);
    ok(/haven't saved a recovery code/.test(first[0]) && first[1].join() === "Stay,Only sign out" && d.loads === loads && /haven't saved/.test(await d.ev(NOTE)), "d: with no other browser and no code saved, Forget this browser isn't there to choose; Stay changes nothing", first);
    await act(d, "Get a new code");
    await has(d, "It replaces the one you have");
    await press(d, "Get a new code");
    await title(d, "Your recovery sheet");
    // (what was sent is read back meanwhile, for which the page looks at its keys again)
    await new Promise((r) => setTimeout(r, 7000));
    await press(d, "I saved it");
    await has(d, "Your new code works now");
    await press(d, "Done");
    await d.until(`!/recovery code/.test(${NOTE})`, 30000);
    ok(d.errors.length === 0, "d: a new one saved: nothing is said any more", d.errors.slice(0, 3));
    const n = d.loads;
    await forget();
    await has(d, "No other browser can open your files");
    const then = [await text(d), await choices()];
    await press(d, "Only sign out");
    for (let t = 0; t < 400 && d.loads === n; t++) await new Promise((r) => setTimeout(r, 100));
    origins[3].session(await h.signIn(OLD));
    await load(d, 3);
    await saved(d, 40000);
    ok(/only your recovery code can/.test(then[0]) && then[1].join() === "Stay,Forget it too,Only sign out", "d: with a code saved it can be chosen, once more; Only sign out, and it opens by itself when signed in again", then);
  }
  const files = (await (await h.mf.getR2Bucket("CLOUD_BUCKET", "sync")).list({ prefix: "v/" })).objects.map((o) => o.key);
  ok(files.some((f) => f.endsWith("/HEAD")) && !files.some((f) => f.includes("/keys/")), "no drive has a key file, as one with a passphrase would", files.slice(0, 20));
  const errors = [...a.errors, ...b.errors, ...c.errors].filter((e) => !/WebSocket|Failed to fetch|NetworkError|ERR_INTERNET_DISCONNECTED|net::/.test(String(e)));
  ok(errors.length === 0, "no page exceptions", errors.slice(0, 3));
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  for (const b of browsers) await b.close?.().catch(() => {});
  for (const o of origins) await o.close?.();
  await h.stop();
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
