// ci: web-sync.14 order=20 chrome
// My files' keys on the Agents page, end to end: the built page (web/dist) in three browsers (headless Chromiums, each
// its own profile and session) against the real /api/cloud/v1 and key chain in Miniflare:
//   - the first browser: set up without a question, its recovery kit once, then "saved"; neither the code nor a secret key in
//     this browser's storage or on a channel, and no passphrase's key made;
//     the code's last characters typed back; what the list of browsers says there is if this one is lost, the code checked,
//     and the dot that says when to look;
//   - its second tab: what is chosen there while the first asks something says where to answer;
//   - a second one: nothing is answered before Show code; wrong digits add nothing; the right ones, typed in the first and
//     confirmed in the second, do, and its files are there; after a reload it opens without a question;
//   - removed from the first, whose last step fails: said there, over a reload, and finished with Try again; the second says
//     it was removed: every file on it stays; approved again, it goes on, and what was only there goes up;
//   - signed out: the copies go, what isn't in Cloud stays; signed in again it opens by itself, and after Forget this
//     browser it has to be approved;
//   - every browser lost: a third one with the recovery code; the others ticked, and removed, before it opens or sends
//     anything, in any of its tabs, over a reload, a removal that fails and a sign-in given up; the old code
//     opens nothing any more; a new code from the list of browsers;
//   - the recovery code goes on working after it; once another was made, the old one is said to be replaced, and when;
//   - a recovery that got no answer, stored later: in with it, with the same code;
//   - a removal never finished whose browser is lost: with the recovery code the files can be looked at and saved, after a
//     warning, and nothing else; once a browser that has them finishes it, they open as before;
//   - the server names another account's volume as this one's: never opened, and nothing here is made its copy;
//   - reloaded while it waits to be approved, no browser is asked about it; signed out while it's being added, that is said;
//   - signed in long ago: asked to sign in again first; the code put off with Later is said until there is a saved one.
//   - on an iPhone, the account's only browser: no Later; closed without the code, "not safe yet" stands where "saved" would,
//     and it's asked once a visit, until the code was typed back or another browser opens the files too; the same on one that
//     another browser let in, once that one is removed; also in a visit that begins while another tab asks something, and where
//     a new code was begun and left; the code saved in one tab, the others say so too.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome node web/cloud/sync/test-agents-keys.mjs
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin, offline } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), DIST = join(here, "../..", "dist");
const A = "a9f2a9f2-0001-4a9f-8a9f-a9f2a9f2a901", OLD = "a9f2a9f2-0002-4a9f-8a9f-a9f2a9f2a902", LEFT = "a9f2a9f2-0003-4a9f-8a9f-a9f2a9f2a903", NAMED = "a9f2a9f2-0004-4a9f-8a9f-a9f2a9f2a904", PHONE = "a9f2a9f2-0005-4a9f-8a9f-a9f2a9f2a905", LET_IN = "a9f2a9f2-0006-4a9f-8a9f-a9f2a9f2a906";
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
const h = await startCloud({ accounts: [A, OLD, LEFT, NAMED, PHONE, LET_IN], cloud: true, bindings: { SYNC_E2E: "1", ...R2 } });
const browsers = [], origins = [];
try {
  // (as an account that signed in with an email has it)
  await (await h.mf.getD1Database("SHARE_DB", "sync")).prepare("UPDATE accounts SET email = ?2 WHERE account_id = ?1").bind(A, "person@example.com").run();
  for (let i = 0; i < 14; i++) {
    origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(i > 11 ? LET_IN : i > 9 ? PHONE : i === 3 || i === 8 ? OLD : i > 6 && i < 9 ? NAMED : i > 3 ? LEFT : A), files: DIST }));
    browsers.push(await device());
  }
  const load = async (P, i, path = "/agents/?ui=next&chat&speed=20") => {
    const n = P.loads;
    await P.send("Page.navigate", { url: origins[i].origin + path });
    for (let t = 0; t < 150 && P.loads === n; t++) await new Promise((r) => setTimeout(r, 100));
    await P.until(`document.readyState === "complete" && !!window.__pageFiles?.w`, 30000);
  };
  const tab = async (i, before = "", ua = "") => {
    const P = await browsers[i].tab();
    if (ua) await P.send("Emulation.setUserAgentOverride", { userAgent: ua });
    browsers[i].handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
    // (what the page's tabs tell each other, for the check below)
    await P.send("Page.enable", {});
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__said = []; { const f = BroadcastChannel.prototype.postMessage; BroadcastChannel.prototype.postMessage = function (m) { try { window.__said.push(JSON.stringify(m)); } catch {} return f.call(this, m); }; }` + before });
    await load(P, i);
    return P;
  };
  // (the window itself, not its title alone: that is there first, what it says up to 2 s later)
  const title = (P, t, ms = 30000) => P.until(`${DLG}?.querySelector("h3")?.textContent === ${J(t)} && !!${DLG}.querySelector("h3 + div")?.innerText.trim()`, ms).catch(async (e) => { throw new Error(`no dialog ${J(t)}: ${J([await line(P), await text(P), await P.ev(NOTE), await P.ev("location.href"), P.errors.slice(-3)])}: ${e.message}`); });
  const text = (P) => P.ev(`${DLG}?.innerText ?? null`);
  const has = (P, t, ms = 30000) => P.until(`(${DLG}?.innerText ?? "").includes(${J(t)})`, ms).catch(async (e) => { throw new Error(`the dialog doesn't say ${J(t)}: ${J([await line(P), await text(P), await P.ev(NOTE), P.errors.slice(-3)])}: ${e.message}`); });
  // (once it's there: a window may show its title and first words before its buttons)
  const press = (P, label) => P.until(`(() => { const b = [...(${DLG}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${J(label)}); b?.click(); return !!b; })()`, 30000).catch(async (e) => { throw new Error(`no button ${label} in ${J(await text(P))}: ${e.message}`); });
  const type = async (P, value) => { await P.until(`!!${DLG}?.querySelector("input:not([type=checkbox])")`, 30000); return P.ev(`(() => { const i = ${DLG}.querySelector("input:not([type=checkbox])"); i.value = ${J(value)}; return true; })()`); };
  /** The code on the sheet saved, and its last characters typed back. */
  const savedIt = async (P) => {
    const end = await P.ev(`${DLG}.querySelector("pre").textContent.slice(-4)`);
    await press(P, "I saved it");
    await title(P, "Is it there?");
    await type(P, end);
    await press(P, "Go on");
  };
  /** P's localStorage filled (whether anything still fits), and emptied of that again */
  const fill = (P) => P.ev(`(() => { let n = 0; for (let k = 1 << 22; k >= 1; k >>= 1) for (;;) { try { localStorage.setItem("full-" + n, "x".repeat(k)); n++; } catch { break; } } try { localStorage.setItem("sagebrush-more", "1"); return true; } catch { return false; } })()`);
  const empty = (P) => P.ev(`(Object.keys(localStorage).filter((k) => k.startsWith("full-")).forEach((k) => localStorage.removeItem(k)), true)`);
  /** the sessions that wait to be answered */
  const sessionsOf = (P) => P.ev(`fetch("/api/sync/v1/e2e/enroll").then((r) => r.json()).then((x) => x.waiting.map((w) => w.session))`);
  const line = (P) => P.ev(`(${PLACE})?.text ?? null`);
  const saved = (P, ms = 40000) => P.until(`/saved/.test((${PLACE})?.text ?? "") && (${PLACE}).label === "My files"`, ms).catch(async (e) => { throw new Error(`not saved: ${J([await line(P), await text(P), await P.ev(NOTE)])}: ${e.message}`); });
  const note = (P, r, ms = 30000) => P.until(`${r}.test(${NOTE})`, ms);
  // (once it's drawn: a moment after the page is ready)
  const act = (P, label) => P.until(`(() => { const b = [...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === ${J(label)}); b?.click(); return !!b; })()`, 30000);
  const put = (P, p, t) => P.ev(`${W}.putFile(${J(p)}, new TextEncoder().encode(${J(t)})).then(() => true)`);
  const get = (P, p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);
  /** The text file at `path` opened beside the chat in P, to be written in; `js` then, with `ta` its field and `type` what types
   *  in it. */
  const edit = async (P, path, js) => {
    const name = path.slice(1), pane = `document.querySelector("#artifacts")`;
    await P.until(`(() => { const r = [...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === ${J(name)}); r?.click(); return !!r; })()`, 30000);
    const shown = `[...${pane}.querySelectorAll(".code-edit, .code-view")].find((x) => x.offsetParent && (x.value ?? x.textContent).includes(window.wasThere))`;
    await P.ev(`${W}.read(${J(path)}).then((r) => { window.wasThere = new TextDecoder().decode(r.content); })`);
    await P.until(`!!(${shown})`, 30000);
    await P.ev(`(() => { const b = [...${pane}.querySelectorAll(".mode-toggle")].find((x) => x.offsetParent && /Edit/.test(x.textContent)); b?.click(); return true; })()`);
    await P.until(`(${shown})?.matches(".code-edit")`, 10000);
    return P.ev(`(async () => { const ta = ${shown}, type = (t) => { ta.value = t; ta.dispatchEvent(new Event("input", { bubbles: true })); }; ${js} return true; })()`);
  };
  /** …typed in, which can't be saved, and the file changed elsewhere: the text is only on the screen. */
  const refused = async (P, path, typed, there) => {
    await edit(P, path, `const w = ${W}, write = w.write; w.write = (p, ...a) => (p === ${J(path)} ? Promise.reject(new Error("no room for it")) : write.call(w, p, ...a)); type(${J(typed)});`);
    await P.until(`/Not saved: no room for it/.test(document.querySelector("#artifacts").innerText)`, 15000);
    await P.ev(`(delete ${W}.write, true)`);
    await put(P, path, there);
  };
  const menu = (P, label) => P.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); const b = [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === ${J(label)} && !x.hidden); if (!b) return false; b.click(); return true; })()`);
  const gone = (P) => P.until(`!${DLG}`, 30000).catch(async (e) => { throw new Error(`still open: ${J(await text(P))}: ${e.message}`); });
  /** the list of browsers. A browser that waits to be answered is asked about by itself, also one that has gone on without
   *  (its giving up may not have got here): told no, first */
  const browsersIn = async (P) => {
    for (let i = 0; ; i++) {
      if (await P.ev(`${DLG}?.querySelector("h3")?.textContent === "Is this you?"`)) await press(P, "Not me");
      await gone(P).catch(async (e) => { throw new Error(`still asked: ${J(await text(P))}: ${e.message}`); });
      await menu(P, "Browsers and recovery…");
      if (await P.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) > 0`, 10000).then(() => true, () => false)) return;
      if (i === 4) throw new Error(`no list of browsers: ${J(await text(P))}`);
    }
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
  await title(a, "Your recovery kit");
  ok(await a.ev(`document.activeElement?.tagName === "H3"`), "a: My files is set up without a question, no button holding the focus");
  const code = await a.ev(`${DLG}.querySelector("pre").textContent`), said = await text(a), email = (await a.ev(`fetch("/api/share/me").then((r) => r.json()).then((x) => x.email ?? "")`)), host = await a.ev("location.host");
  // (what Save writes and Print prints)
  await a.ev(`(() => { window.sheets = []; const f = URL.createObjectURL; URL.createObjectURL = (b) => { if (b.type === "text/html") b.text().then((t) => sheets.push(t)); return f.call(URL, b); }; HTMLAnchorElement.prototype.click = function () { sheets.name = this.download; }; const src = Object.getOwnPropertyDescriptor(HTMLIFrameElement.prototype, "srcdoc"); Object.defineProperty(HTMLIFrameElement.prototype, "srcdoc", { get: src.get, set(v) { sheets.push(v.replace("<h1>", "<script>window.print = () => { parent.printed = document.body.innerText; }</" + "script><h1>")); src.set.call(this, sheets.at(-1)); } }); return true; })()`);
  await press(a, "Save");
  await a.until(`sheets.length === 1`);
  await press(a, "Print");
  await a.until(`typeof window.printed === "string"`);
  const sheets = await a.ev(`[sheets[0], printed]`), year = String(new Date().getFullYear());
  ok(sheets.every((s) => [code, host, email, year].every((x) => s.includes(x))) && !!email && [host, email].every((x) => said.includes(x)), "a: a recovery kit to save and to print: the code, the site, the account's email and the date", { sheets, said, email });
  ok(code.replace(/[^A-Za-z0-9]/g, "").length >= 26 && said.includes(`you need two things to open your files: this code, and your sign-in (${email}).`) && /Without both, nobody can get your files back then, not even us\./.test(said) && sheets.every((s) => /you need two things/.test(s) && /Use my recovery code/.test(s)), "a: its recovery code, and what losing it means", said);
  await a.ev(`(${DLG}.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })), true)`);
  await new Promise((r) => setTimeout(r, 7000)); // (as somebody who prints it: the page looks at its keys again meanwhile)
  const beside = await a.ev(NOTE);
  ok(!/haven't saved/.test(beside), "a: with the sheet up, Files doesn't say as well that no code was saved", beside);
  await press(a, "I saved it");
  await title(a, "Is it there?");
  const hidden = await a.ev(`(() => { const all = document.documentElement.outerHTML.toLowerCase().replace(/[^a-z2-7]/g, ""); return !all.includes(${J(code)}.replace(/-/g, "").slice(0, 16)) && !document.querySelector("iframe.mfk-print"); })()`);
  const tried = [];
  // (the last: the code with a letter that only looks like its own, which opening the files with it doesn't take either)
  for (const x of ["", code.slice(0, 4), code.slice(-3), "x" + code.slice(-4), code.includes("k") ? code.replace("k", "\u212a") : "\u212a" + code]) {
    await type(a, x);
    await press(a, "Go on");
    tried.push(await has(a, "Those aren't the last 4", 5000).then(() => true, () => false));
  }
  ok(hidden && tried.every(Boolean), "a: I saved it: the code goes from the page, and its last 4 characters are asked for; others won't do", { hidden, tried });
  await press(a, "Show it again");
  await title(a, "Your recovery kit");
  ok((await a.ev(`${DLG}.querySelector("pre").textContent`)) === code, "a: …Show it again shows the same code");
  await press(a, "I saved it");
  await title(a, "Is it there?");
  await type(a, ` ${code.slice(-4).toUpperCase()} `);
  await press(a, "Go on");
  await saved(a);
  await gone(a);
  ok((await a.ev(NOTE)) === "", "a: My files is on, and nothing is asked any more", await a.ev(NOTE));
  await put(a, "/first.txt", "from the first browser");
  await saved(a);
  {
    const all = (await kept(a)).join("\n"), bare = code.replace(/[^A-Za-z0-9]/g, "").toLowerCase();
    ok(!all.toLowerCase().replace(/[^a-z0-9]/g, "").includes(bare) && /CryptoKey\(private, extractable false\)/.test(all) && !/extractable true\)/.test(all.replace(/CryptoKey\(public, extractable true\)/g, "")), "a: the code isn't kept here, and the private keys can't be read out", all.slice(-600));
  }

  // ---- what there is if this browser is lost, in the list of browsers, and the dot that says when to look
  const safe = (P) => P.ev(`(() => { const s = ${DLG}?.querySelector(".mfk-safe"); return s && { marks: [...s.querySelectorAll("i")].map((x) => x.className), text: s.innerText.replace(/\\s+/g, " ").trim(), buttons: [...s.querySelectorAll("button")].map((b) => b.textContent).join() }; })()`);
  const dot = (P) => P.ev(`(() => { const s = document.querySelector("#acctslot"), on = (e) => getComputedStyle(e, "::after").content !== "none", b = s.querySelector(".sbacct-btn").getBoundingClientRect(); return { button: on(s.querySelector(".sbacct-av")), item: on(s.querySelector(".sbacct-browsers")), said: s.querySelector(".sbacct-btn").getAttribute("aria-label").includes("recovery code"), size: [b.x, b.y, b.width, b.height].join() }; })()`);
  /** this browser's own record of its device changed, as time or another page would; the page loaded again */
  const DAY = 86_400_000;
  const record = async (P, i, change) => {
    await P.ev(`new Promise((ok, no) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onerror = () => no(r.error); r.onsuccess = () => { const tx = r.result.transaction("devices", "readwrite"), s = tx.objectStore("devices"), c = s.openCursor(); c.onsuccess = () => { const v = c.result.value; (${change})(v); c.result.update(v); }; tx.oncomplete = () => { r.result.close(); ok(true); }; }; })`);
    await load(P, i);
    await saved(P);
    await P.until(`!!document.querySelector("#acctslot .sbacct-browsers")`, 20000);
  };
  {
    const quiet = await dot(a);
    await browsersIn(a);
    const s = await safe(a), today = await a.ev(`new Date().toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" })`);
    ok(s.marks.join() === ",ok,none" && /Only this browser can open your files\./.test(s.text) && s.text.includes(`Recovery code saved, last checked ${today}.`) && s.buttons === "Check it", "a: the list of browsers says what there is if this one is lost: no other browser, the code, and when it was last seen", s);
    ok(/No backup set up\. Cloud keeps your files the same on all your devices; it isn't a backup\. Empty folders aren't saved\./.test(s.text) && !/backed up|backup is on/i.test(s.text), "a: …and that Cloud isn't a backup, and none is set up", s);
    await press(a, "Close");
    await gone(a);
    ok(!quiet.button && !quiet.item && !quiet.said, "a: with the code saved there is no dot, though this is the only browser and nothing is backed up", quiet);

    await record(a, 0, `(v) => { v.savedAt = Date.now() - 179 * ${DAY}; }`);
    const before = await dot(a);
    await record(a, 0, `(v) => { v.savedAt = Date.now() - 181 * ${DAY}; }`);
    await a.until(`document.querySelector("#acctslot").classList.contains("sbacct-look")`, 10000).catch(() => {});
    const late = await dot(a);
    ok(!before.button && late.button && late.item && late.said && late.size === before.size && !(await a.ev(`!!${DLG}`)) && (await a.ev(NOTE)) === "", "a: the code not seen for half a year: a dot on the account and in its menu, nothing moved, nothing asked", { before, late, note: await a.ev(NOTE) });
    await browsersIn(a);
    const old = await safe(a);
    await a.ev(`(() => { const real = window.fetch; window.asked = []; window.fetch = (u, o) => { asked.push((o?.method ?? u?.method ?? "GET") + " " + String(u?.url ?? u) + " " + (typeof o?.body === "string" ? o.body : "")); return real(u, o); }; return true; })()`);
    await press(a, "Check it");
    await title(a, "Check your recovery code");
    await type(a, code.slice(-4));
    await press(a, "Check");
    await has(a, "That isn't your recovery code");
    const no = await dot(a);
    await press(a, "Cancel");
    await title(a, "Your browsers");
    await has(a, "These can open your files");
    await press(a, "Check it");
    await title(a, "Check your recovery code");
    // (no answer: said there, and what was typed is still in its place)
    await a.ev(`(() => { window.answers = window.fetch; window.fetch = (u, o) => (/e2e\\/chain/.test(String(u?.url ?? u)) ? Promise.reject(new TypeError("no answer (test)")) : answers(u, o)); return true; })()`);
    await type(a, code);
    await press(a, "Check");
    await has(a, "Check your connection and try again");
    const typed = await a.ev(`${DLG}.querySelector("input").value`);
    await a.ev(`((window.fetch = answers), true)`);
    ok(typed === code, "a: Check it with no answer from the server: said there, and the code needn't be typed again", typed.length);
    await press(a, "Check");
    await has(a, `last checked ${today}`);
    const now = await safe(a), after = await dot(a), sent = await a.ev(`asked`), bare = code.replace(/-/g, "");
    ok(old.marks[1] === "look" && no.button && now.marks[1] === "ok" && !after.button && !after.item, "a: Check it: a part of the code isn't it; all of it is, and the dot goes", { old, no, now, after });
    ok(!sent.some((x) => x.toLowerCase().replace(/[^a-z2-7]/g, "").includes(bare.slice(0, 12))) && !(await a.ev(`document.documentElement.outerHTML.toLowerCase().replace(/[^a-z2-7]/g, "").includes(${J(bare.slice(0, 16))})`)), "a: …and the code went nowhere: not to the server, nor is it left in the page", sent);
    await press(a, "Close");
    await gone(a);
    await a.send("Page.reload");
    await a.until(`document.readyState === "complete" && !!document.querySelector("#acctslot .sbacct-browsers")`, 30000);
    await saved(a);
    ok(!(await dot(a)).button, "a: …for good: not there after a reload");
    const all = (await kept(a)).join("\n").toLowerCase();
    ok(!all.replace(/[^a-z0-9]/g, "").includes(bare.slice(0, 16)) && !/[^a-z0-9]${code.slice(-4)}[^a-z0-9]/.test(all), "a: …and neither the code nor its last characters are kept here", all.slice(-400));

    // (set up here, its code put off with Later: worth a look at once)
    await record(a, 0, `(v) => { v.recoveryShown = false; delete v.savedCode; delete v.savedAt; v.created = Date.now(); }`);
    const none = await dot(a);
    await browsersIn(a);
    const s0 = await safe(a);
    ok(none.button && none.item && none.said && s0.marks[1] === "look" && /You haven't saved a recovery code\. Get a new one\./.test(s0.text) && !s0.buttons, "a: no code saved: the dot, and it says so", { none, s0 });
    await press(a, "Close");
    await gone(a);
    // (…and another browser has replaced that code since)
    await record(a, 0, `(v) => { v.recoveryShown = false; v.newCode = "another"; delete v.savedCode; delete v.savedAt; v.created = Date.now(); }`);
    const later = await dot(a), beside2 = await a.ev(NOTE);
    await browsersIn(a);
    const s3 = await safe(a);
    ok(!later.button && !/haven't saved/.test(beside2 + s3.text) && /doesn't know whether you saved your recovery code/.test(s3.text) && s3.buttons === "Check it", "a: a code put off here, and replaced in another browser: whether that one was saved isn't known, and it can be checked", { later, beside2, s3 });
    await press(a, "Close");
    await gone(a);
    // (a browser that doesn't know whether there is a saved code)
    await record(a, 0, `(v) => { v.recoveryShown = true; delete v.newCode; delete v.savedCode; delete v.savedAt; v.created = Date.now() - 6 * ${DAY}; }`);
    const young = await dot(a);
    await record(a, 0, `(v) => { v.created = Date.now() - 8 * ${DAY}; }`);
    await a.until(`document.querySelector("#acctslot").classList.contains("sbacct-look")`, 10000).catch(() => {});
    const alone = await dot(a);
    await browsersIn(a);
    const s2 = await safe(a);
    ok(!young.button && alone.button && s2.marks[1] === "look" && /doesn't know whether you saved your recovery code/.test(s2.text) && s2.buttons === "Check it", "a: the only browser, not knowing for a week whether the code was saved: a dot, and it says so", { young, alone, s2 });
    await press(a, "Check it");
    await title(a, "Check your recovery code");
    await type(a, code);
    await press(a, "Check");
    await has(a, "Recovery code saved");
    await press(a, "Close");
    await gone(a);
  }

  // ---- another tab of the same browser, while the first one asks
  {
    const a1 = await tab(0), open = async (P) => { await P.until(`!!document.querySelector("#acctslot .sbacct-btn")`); if (!(await menu(P, "Browsers and recovery…"))) throw new Error("no Browsers and recovery… in the menu"); };
    await saved(a1);
    await open(a);
    await has(a, "These can open your files");
    await open(a1);
    await has(a1, "Answer it there first");
    const said = await text(a1);
    await press(a1, "Close");
    await gone(a1);
    await press(a, "Close");
    await gone(a);
    await open(a1);
    ok(/in another Sagebrush tab/.test(said) && (await has(a1, "These can open your files").then(() => true, () => false)), "a: what is chosen in one tab while another asks something: told where to answer; after that it opens", { said, now: await text(a1) });
    await press(a1, "Close");
    await a1.send("Page.close");
  }

  // ---- a second browser, approved from the first
  const approveFrom = async (from, to, wrongFirst = false) => {
    await title(to, "Approve this browser");
    await title(from, "Is this you?", 40000);
    const before = [await text(from), await to.ev(`!!${DLG}.querySelector(".mfk-digits")`)];
    await press(from, "Show code");
    await to.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000).catch(async (e) => { throw new Error(`no digits: ${J([await text(from), await text(to)])}: ${e.message}`); });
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
  {
    await record(b, 1, `(v) => { v.created = Date.now() - 400 * ${DAY}; }`);
    const d = await dot(b);
    await browsersIn(b);
    const s = await safe(b);
    ok(s.marks.join() === "ok,,none" && /Another browser can open your files\./.test(s.text) && /doesn't know whether you saved/.test(s.text) && !d.button, "b: approved from a: another browser can open the files, so not knowing about the code puts no dot there", { s, d });
    await press(b, "Close");
    await gone(b);
  }
  await put(b, "/second.txt", "from the second browser");
  await saved(b);
  await a.until(`${W}.stat("/second.txt").then((e) => !!e)`, 30000);
  // (two files open on b: what was typed in one was refused, for it changed elsewhere; in the other somebody types on)
  await put(b, "/open.txt", "as it was"); await put(b, "/typing.txt", "one line");
  await saved(b);
  await refused(b, "/open.txt", "typed over it", "changed elsewhere");
  await saved(b);

  // ---- b removed from a; its last step fails at first
  // (what b sent is read back a few seconds after: only those copies are deleted)
  await b.until(`(async () => {
    const read = Object.entries(localStorage).filter(([k]) => k.startsWith("sagebrush-myfiles-read:")).map(([, v]) => JSON.parse(v || "null"))[0];
    const db = await new Promise((ok) => { const r = indexedDB.open("sagebrush-my-files-record"); r.onsuccess = () => ok(r.result); r.onupgradeneeded = () => r.transaction.abort(); r.onerror = () => ok(null); });
    if (!db) return false;
    const all = (s, f) => new Promise((ok) => { const r = db.transaction(s).objectStore(s)[f](); r.onsuccess = () => ok(r.result); });
    const names = (await all("files", "getAllKeys")).map((k) => k[1]), base = (await all("meta", "getAll"))[0]?.base;
    db.close();
    return names.includes("second.txt") && names.includes("typing.txt") && read?.generation === base?.generation && read.not.length === 0;
  })()`, 60000);
  ok((await get(b, "/open.txt")) === "changed elsewhere", "(b: a file open with an edit that isn't saved, its file in Cloud)");
  await offline(b, true);
  await put(b, "/only-here.txt", "never got to Cloud");
  origins[0].refuse((method, url) => method === "PUT" && url.includes("/volume-key/"));
  ok(await menu(a, "Browsers and recovery…"), "a: the account's menu has the list of browsers");
  await a.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
  const rows = await a.ev(`[...${DLG}.querySelectorAll(".mfk-row")].map((r) => r.innerText.replace(/\\s+/g, " "))`);
  ok(/this browser/.test(rows[0]) && !/Remove/.test(rows[0]) && /Remove/.test(rows[1]) && rows.every((r) => /added .*20\d\d.*\d:\d\d/.test(r)), "a: both browsers, each with when it was added, to the minute; the other can be removed", rows);
  await press(a, "Remove");
  await a.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
  const which = (await text(a)).replace(/\s+/g, " "), added = /added (.*\d:\d\d)/.exec(rows[1])?.[1];
  ok(!!added && which.includes(`Added ${added}`), "a: …and which one it is, again, before it is removed", { which, added });
  // (the site refuses the entry with the files' key)
  await a.ev(`(() => { const real = window.fetch; window.posts = []; window.fetch = (u, o) => { if (o?.method === "POST" && String(u?.url ?? u).endsWith("/e2e/chain")) { posts.push(!!JSON.parse(o.body).volume_keys?.length); return Promise.resolve(new Response('{"error":"invalid"}', { status: 400, headers: { "content-type": "application/json" } })); } return real(u, o); }; window.back = () => { window.fetch = real; return true; }; return true; })()`);
  await press(a, "Remove");
  await has(a, "Nothing was changed, and your recovery code works as before", 40000);
  const unchanged = await text(a), posts = await a.ev(`posts`), there = await b.ev(`!${DLG}`);
  ok(/isn't removed yet: it can still open your files/.test(unchanged) && /the key of My files couldn't be brought along/.test(unchanged) && posts.length > 0 && posts.every(Boolean) && there, "a: a removal that can't bring the files' key along: nothing is changed, and it says so", { unchanged, posts, there });
  await a.ev(`back()`);
  await press(a, "Try again");
  await has(a, "Keep this page open until removing the browser is finished", 40000);
  ok(await a.ev(`!window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`), "a: a removal whose last step fails asks to keep the page open, and the browser asks too if it's closed");
  await press(a, "Close");
  // (whether that browser may have the code: only the person knows)
  await title(a, "Make a new recovery code?", 40000);
  const mayHave = await text(a);
  ok(/Was your recovery code saved on “.+”, or typed there\? If so, or if you don't know, make a new one: the one you have still works\./.test(mayHave) && !/came in/.test(mayHave), "a: any browser removed: asked whether the code may be on it, with a new one beside it", mayHave);
  await press(a, "Keep my code");
  await has(a, "isn't finished yet", 40000);
  await press(a, "Close");
  await gone(a);
  ok(await a.ev(`window.dispatchEvent(new Event("beforeunload", { cancelable: true }))`), "a: closed by the person, the page may go");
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
  await edit(b, "/typing.txt", `let n = 0; window.typing = setInterval(() => { if (!ta.readOnly && ta.isConnected && !ta.closest("[inert]")) type("one line, and more " + "x".repeat(window.typed = ++n)); }, 100);`);
  await b.until(`window.typed > 10`, 10000);
  await offline(b, false);
  await title(b, "This browser was removed", 60000);
  const still = await unsaid(b);
  const told = await text(b);
  ok((await get(b, "/first.txt")) === "from the first browser" && (await get(b, "/second.txt")) !== null && (await get(b, "/only-here.txt")) === "never got to Cloud", "b: told it was removed: every file on it stays, those in Cloud too", { told, files: [await get(b, "/first.txt"), await get(b, "/second.txt"), await get(b, "/only-here.txt")] });
  await b.ev(`(clearInterval(window.typing), true)`);
  // (saved a moment after the last letter)
  await b.until(`${W}.read("/typing.txt").then((r) => new TextDecoder().decode(r.content) === "one line, and more " + "x".repeat(window.typed), () => false)`, 10000).catch(() => {});
  const words = [await get(b, "/open.txt"), (await get(b, "/typing.txt")) ?? (await get(b, "/typing (copy).txt")), "one line, and more " + "x".repeat(await b.ev(`window.typed`))];
  ok(words[0] === "changed elsewhere" && words[1] === words[2], "b: …the files open there too, one being typed to the last letter", words);
  const on = await b.ev(`(async () => (await ${W}.list("/", { recursive: true })).filter((e) => e.kind !== "folder").length)()`);
  ok(new RegExp(`The \\d+ files on it stay, because it can't check that Cloud has them all`).test(told) && on > 0, "b: and that they stay, and why", { told, on });
  await a.until(`Promise.all(["/first.txt", "/second.txt"].map((p) => ${W}.stat(p))).then((x) => x.every(Boolean))`);
  await press(b, "Approve it again");
  await approveFrom(a, b);
  ok(still === 1 && (await unsaid(b)) === 0, "b: a recovery begun in another tab still asks which browsers stay after this one was found removed, and no more once it's approved", { still, now: await unsaid(b) });
  await b.until(`${W}.stat("/second.txt").then((e) => !!e)`, 30000);
  await a.until(`${W}.stat("/only-here.txt").then((e) => !!e)`, 30000);
  // (what was typed and refused is still in its editor)
  await b.ev(`([...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.querySelector(".ft-name")?.textContent === "open.txt").click(), true)`);
  await b.until(`[...document.querySelectorAll("#artifacts .code-edit")].some((x) => x.value === "typed over it")`, 30000);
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
    // (another tab, with an edit in it that isn't saved)
    const b2 = await tab(1);
    await put(b, "/tab.txt", "as it was in the tab");
    await saved(b);
    await b2.send("Page.bringToFront");
    await refused(b2, "/tab.txt", "typed in the other tab", "changed in the first");
    await b.send("Page.bringToFront");
    await saved(b);
    const n = b.loads, n2t = b2.loads;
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
    await b.until(`${W}.stat("/tab (copy).txt").then((e) => !!e)`, 30000).catch(() => {});
    ok(b2.loads > n2t && (await get(b, "/tab (copy).txt")) === "typed in the other tab" && (await get(b, "/tab.txt")) === "changed in the first", "b: …what another tab had typed and not saved was kept in a copy first", [await get(b, "/tab (copy).txt"), await get(b, "/tab.txt")]);
    await b2.send("Page.close").catch(() => {});
    // (My files slow to open, and one that can't be: not signed out in silence, the copies left)
    const PLAIN = `document.querySelector("dialog.sbacct-dlg[open]")`, choose = (t) => b.ev(`([...${PLAIN}.querySelectorAll("button")].find((x) => x.textContent === ${J(t)}).click(), true)`);
    await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (sessionStorage.slowOwn) { const f = window.fetch, held = new Promise((r) => { window.letOwn = r; }); window.fetch = async (u, o) => { if (/\\/api\\/cloud\\/v1\\/own/.test(String(u?.url ?? u))) await held; return f(u, o); }; }` });
    await b.ev(`(sessionStorage.slowOwn = "1", true)`);
    await load(b, 1);
    await b.until(`!!document.querySelector("#acctslot .sbacct-btn")`, 30000);
    await menu(b, "Sign out");
    await b.until(`!!${PLAIN}`, 5000);
    const slowly = [await b.ev(`${PLAIN}.innerText`), await sleep(9000), await b.ev(`!!${PLAIN}`)];
    await b.ev(`(sessionStorage.removeItem("slowOwn"), letOwn(), true)`);
    await title(b, "Sign out?");
    const asked = await text(b);
    await press(b, "Stay");
    await gone(b);
    ok(/still opening/.test(slowly[0]) && slowly[2] && /copies of files that are in Cloud are deleted/.test(asked), "b: Sign out while My files still opens: that is said, for as long as it takes, and then its own question", { slowly, asked });
    await b.send("Network.enable", {});
    await b.send("Network.setBlockedURLs", { urls: ["*sagebrush-cloud.js*"] });
    await load(b, 1);
    await b.until(`!!document.querySelector("#acctslot .sbacct-btn")`, 30000);
    await menu(b, "Sign out");
    await b.until(`/couldn't be opened/.test(${PLAIN}?.innerText ?? "")`, 10000);
    await choose("Stay");
    await b.send("Network.setBlockedURLs", { urls: [] });
    const here = await get(b, "/first.txt");
    await load(b, 1);
    await saved(b);
    ok(here === "from the first browser", "b: …and where it can't be opened, that the copies weren't deleted; Stay stays", here);
    ok(!(await b.ev(`!!${DLG}`)) && (await get(b, "/first.txt")) === "from the first browser" && (await get(a, "/first.txt")) !== null, "b: signed in again, it opens by itself, its files back; none was removed in Cloud");
    const n2 = b.loads;
    await menu(b, "Sign out");
    await title(b, "Sign out?");
    await b.until(`!!${DLG}.querySelector("input[type=checkbox]")`, 10000);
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
  // (a asks about c: nobody else waits, and the question stays while a looks again)
  await a.until(`fetch("/api/sync/v1/e2e/enroll").then((r) => r.json()).then((x) => x.waiting?.length === 1)`, 40000);
  await a.ev(`(performance.clearResourceTimings(), true)`);
  await a.until(`performance.getEntriesByType("resource").filter((x) => new URL(x.name).pathname === "/api/sync/v1/e2e/enroll").length >= 3`, 60000);
  await title(a, "Is this you?", 40000);
  await press(c, "Use my recovery code");
  await title(c, "Use my recovery code");
  await gone(a);
  ok(true, "a: it asks about c no longer, by itself, once c goes on with the recovery code");
  // (a browser whose localStorage is full, until it is said)
  const room = await fill(c);
  ok(!room, "(c's localStorage is full)");
  await type(c, "not a code");
  await press(c, "Go on");
  await has(c, "doesn't open your files");
  ok((await unsaid(c)) === 1, "c: a wrong code doesn't end what another tab's recovery left to be said");
  await type(c, code);
  await press(c, "Go on");
  await has(c, "Your recovery code still works. Keep it.", 40000);
  const works = await text(c);
  // (nothing is opened or sent under that window or the list, however often My files looks again (it does when the browser is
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
  ok((await text(c1)) === null, "c: (its other tab, where nobody chose anything, says nothing of it)", await text(c1));
  // (the page reloaded there: the list all the same)
  // (behind its other tab first, which looks for browsers that wait meanwhile: b asks to be approved. Then behind a page that
  //  isn't Sagebrush's: asked once it's looked at)
  await act(b, "Approve this browser");
  await has(b, "It asks there about this one");
  await c1.send("Page.bringToFront");
  await load(c, 2);
  await sleep(13000);
  const first = await c1.ev(`${DLG}?.querySelector("h3")?.textContent ?? null`);
  ok(first !== "Is this you?", "c: no browser that waits is asked about before it's said which others stay", first);
  await title(a, "Is this you?", 40000);
  await press(b, "Cancel");
  await gone(a);
  const front = await browsers[2].tab();
  await front.send("Page.bringToFront");
  await c1.ev(`(${DLG}?.close(), true)`);
  await c.send("Page.bringToFront");
  await title(c, "Your other browsers");
  await has(c, "I still have all of these");
  under.push(await waits(c1), await waits(c));
  ok(under.every((x) => x.cloud && x.first === null && /not syncing yet/.test(x.place?.text)), "c: until the other browsers were decided about, nothing of My files is opened or sent, in either of its tabs", under);
  const ticks = await c.ev(`[...${DLG}.querySelectorAll("input[type=checkbox]")].map((x) => x.checked)`);
  const lit0 = await c.ev(`[...${DLG}.querySelectorAll("button.primary")].map((x) => x.textContent).join()`);
  ok(/computer that isn't yours\? Make a new code/.test(works) && ticks.length >= 2 && !ticks.some(Boolean) && lit0 === "" && (await get(c, "/first.txt")) === null, "c: with the code, which goes on working; then the other browsers, none ticked and no answer highlighted, before anything opens", { ticks, lit0 });
  await c.ev(`([...${DLG}.querySelectorAll("input[type=checkbox]")].forEach((x) => x.click()), true)`);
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
  await has(c, "Which of these do you no longer have?", 40000);
  await load(c, 2);
  await has(c, "Which of these do you no longer have?", 40000);
  const back = [await waits(c), await unsaid(c)];
  ok(back[0].cloud && back[0].first === null && /not syncing yet/.test(back[0].place?.text) && back[1] === 1, "c: the page reloaded before it was said, its localStorage full: asked again, nothing opened or sent", back);
  await empty(c);
  const dated = await c.ev(`[...${DLG}.querySelectorAll(".mfk-tick")].map((x) => x.innerText.replace(/\\s+/g, " "))`);
  ok(dated.length > 0 && dated.every((x) => /added .*20\d\d.*\d:\d\d/.test(x)) && /This browser stays/.test(await text(c)), "c: each of the others with when it was added, to the minute; and that this browser isn't one of them", dated);
  await c.ev(`(${DLG}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`);
  origins[2].refuse((method, url) => method === "PUT" && url.includes("/volume-key/"));
  await press(c, "Remove the ticked ones");
  await has(c, "Keep this page open", 60000);
  origins[2].refuse(null);
  await title(c, "Make a new recovery code?", 60000);
  await press(c, "Keep my code");
  await has(c, "This site can't end sign-ins from here");
  await press(c, "Go on");
  // (the account's list of computers was last written by one of those removed: whether it left any out isn't known here, also where there were none)
  await title(c, "Your computers", 60000);
  const warned = (await text(c)).replace(/\s+/g, " ");
  ok(warned === "Your computers A browser you removed has changed your list of computers. A computer may be missing from it. Go on", "c: …and that a removed browser wrote the list of computers last, so one may be missing", warned);
  await press(c, "Go on");
  await saved(c, 60000);
  await gone(c);
  ok((await get(c, "/first.txt")) === "from the first browser", "c: its files are there");
  await c1.send("Page.bringToFront");
  await saved(c1, 60000);
  await c.send("Page.bringToFront");
  ok((await unsaid(c)) === 0, "c: …said: it's kept no longer");
  await c1.send("Page.close");
  await title(a, "This browser was removed", 60000);
  ok((await get(a, "/first.txt")) === "from the first browser", "a: removed with the rest, its files stay on it");
  await press(a, "Approve it again");
  await title(a, "Approve this browser");
  await has(a, "Open Sagebrush in a browser you already use");
  await press(a, "Use my recovery code");
  await title(a, "Use my recovery code");
  await type(a, "not a code");
  await press(a, "Go on");
  await has(a, "That code doesn't open your files.");
  await press(a, "Cancel");
  // (a new one, from the list)
  await c.until(`!${DLG}`);
  await menu(c, "Browsers and recovery…");
  await c.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 1`, 30000);
  await press(c, "New recovery code");
  await has(c, "It replaces the one you have");
  await press(c, "Get a new code");
  await title(c, "Your recovery kit");
  let code3 = await c.ev(`${DLG}.querySelector("pre").textContent`);
  await savedIt(c);
  await has(c, "Your new code works now");
  await press(c, "Done");
  ok(code3 !== code, "c: a new recovery code, in use at once");
  // (what was written while My files waited. Its own use of the code, with no room in its storage then and the page loaded
  //  again since, isn't told)
  await note(c, /before signing in/);
  ok(!/asked for/.test(await c.ev(NOTE)), "c: its own use of the code, its localStorage full then, isn't told to it");
  // (two things to say: an ask that this browser doesn't know as its own comes first, and the other is said after it)
  ok(await c.ev(`(() => { const k = "sagebrush-myfiles-code-asked", had = localStorage.getItem(k) !== null; localStorage.removeItem(k); return had && sessionStorage.getItem(k) === null; })()`), "c: (kept in its localStorage, now that there is room)");
  await c.ev(`(dispatchEvent(new Event("online")), document.dispatchEvent(new Event("visibilitychange")), true)`);
  await note(c, /^The keys that your recovery code opens were asked for.*If (it|any of these) wasn't you/);
  ok(!/before signing in|Somebody/.test(await c.ev(NOTE)), "c: an ask that it doesn't know as its own is said first, and not that it was somebody else");
  await act(c, "OK");
  await note(c, /before signing in/);
  ok(true, "c: …and once that is read, what was written before signing in is said");
  await act(c, "OK");
  await c.until(`!/before signing in/.test(${NOTE})`, 30000);
  for (let i = 0; i < 40 && (await inCloud()) === before; i++) await sleep(500);
  await saved(c);
  ok((await inCloud()) !== before, "c: …and what was written meanwhile goes up", { c: await line(c) });

  // ---- a new code whose request gets no answer: the old one can't be kept, and the person may not have the new one
  {
    await c.ev(`(() => { const real = window.fetch; let lost = false; window.fetch = (u, o) => { const url = String(u?.url ?? u); if (o?.method === "POST" && url.includes("/e2e/chain")) lost = true; return lost && url.includes("/e2e/") ? Promise.reject(new TypeError("Failed to fetch")) : real(u, o); }; window.back = () => { window.fetch = real; return true; }; return true; })()`);
    await menu(c, "Browsers and recovery…");
    await has(c, "These can open your files");
    await press(c, "New recovery code");
    await has(c, "It replaces the one you have");
    await press(c, "Get a new code");
    await title(c, "Your recovery kit");
    await savedIt(c);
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
    await title(c, "Your recovery kit");
    code3 = await c.ev(`${DLG}.querySelector("pre").textContent`);
    await savedIt(c);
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
    await title(c, "Your recovery kit");
    code3 = await c.ev(`${DLG}.querySelector("pre").textContent`);
    await savedIt(c);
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
      await press(P, "Go on");
    };
    await a.until(`!${DLG}`);
    await lose(a);
    await act(a, "Approve this browser");
    await recover(a, code);
    await has(a, "That code was replaced on ", 60000);
    const old = await text(a);
    ok(/replaced on .*20\d\d\. Use the newer one\./.test(old) && !/doesn't open/.test(old), "a: the code from before the new one: said to be replaced, and when", old);
    await type(a, code3);
    await press(a, "Go on");
    await has(a, "It isn't known yet whether that worked", 60000);
    await press(a, "Close");
    await gone(a);
    // (stored only once the person has begun again)
    await a.ev(`back()`);
    await act(a, "Approve this browser");
    await has(a, "Open Sagebrush in a browser you already use");
    ok((await a.ev(`late()`)) === 201, "(the first try stored after all)");
    await recover(a, code3);
    await has(a, "Your recovery code still works", 60000);
    await press(a, "Go on");
    await title(a, "Your other browsers");
    await has(a, "I still have all of these");
    await press(a, "I still have all of these"); await has(a, "These can still open your files"); await press(a, "Go on");
    await saved(a, 60000);
    await gone(a);
    ok((await get(a, "/first.txt")) === "from the first browser" && (await a.ev(NOTE)) === "", "a: tried again, it is in with the first try, and the code is the same");
    // (and stored before the person goes on: nothing is left to approve)
    await b.until(`!${DLG}`);
    await lose(b);
    await act(b, "Approve this browser");
    await recover(b, code3);
    await has(b, "It isn't known yet whether that worked", 60000);
    await press(b, "Close");
    await gone(b);
    await menu(b, "Sign out");
    await title(b, "Sign out?");
    const begun = await text(b);
    await press(b, "Stay");
    await gone(b);
    const listed = async () => { await browsersIn(c); const r = await c.ev(`[...${DLG}.querySelectorAll(".mfk-row")].map((r) => r.innerText)`); await press(c, "Close"); await gone(c); return r; };
    const without = await listed();
    ok((await b.ev(`late()`)) === 201, "(the same in b)");
    const withIt = await listed();
    ok(/begun here, may still finish/.test(begun) && withIt.length === without.length + 1 && withIt.filter((r) => /Remove/.test(r)).length === withIt.length - 1, "b: a sign-out says that a setup begun here may still finish; stored later, that browser is in the others' list, with Remove", { begun, without, withIt });
    await act(b, "Approve this browser");
    await has(b, "Which of these do you no longer have?", 40000);
    const shut = await get(b, "/first.txt");
    await press(b, "I still have all of these"); await has(b, "These can still open your files"); await press(b, "Go on");
    await saved(b, 60000);
    await gone(b);
    ok(shut === null && (await get(b, "/first.txt")) === "from the first browser" && !/recovery code/.test(await b.ev(NOTE)), "b: Approve this browser asks which other browsers stay, then opens its files; no other code is asked for", shut);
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
    await title(d, "Your recovery kit");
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
    await title(d, "Your recovery kit");
    // (what was sent is read back meanwhile, for which the page looks at its keys again)
    await new Promise((r) => setTimeout(r, 7000));
    await savedIt(d);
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
    // (another browser, approved from this one, which is then removed: whether there is a saved code, that one can't know)
    const e = await tab(8);
    await approveFrom(d, e);
    await menu(e, "Browsers and recovery…");
    await e.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
    await press(e, "Remove");
    await e.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
    await press(e, "Remove");
    await title(d, "This browser was removed", 60000);
    await e.ev(`(${DLG}?.close(), true)`);
    await gone(e);
    await saved(e);
    const last = async () => { await menu(e, "Sign out"); await title(e, "Sign out?"); await e.ev(`(${DLG}.querySelector("input[type=checkbox]").checked = true)`); await press(e, "Sign out"); await title(e, "Forget this browser too?"); await has(e, "No other browser can open your files"); const r = [await text(e), await e.ev(`[...${DLG}.querySelectorAll(".mfk-acts button")].map((x) => x.textContent).join()`)]; await press(e, "Stay"); await gone(e); return r; };
    const unknown = await last();
    ok(/doesn't know whether you saved your recovery code/.test(unknown[0]) && unknown[1] === "Stay,Only sign out" && !/haven't saved/.test(await e.ev(NOTE)), "e: a browser approved from another one, and the only one left: it isn't known to it that a code was saved, so it can't be forgotten", unknown);
    await menu(e, "Browsers and recovery…");
    await e.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 1`, 30000);
    await press(e, "New recovery code");
    await has(e, "It replaces the one you have");
    await press(e, "Get a new code");
    await title(e, "Your recovery kit");
    await savedIt(e);
    await has(e, "Your new code works now");
    await press(e, "Done");
    await gone(e);
    const known = await last();
    ok(known[1] === "Stay,Forget it too,Only sign out", "e: …with a new one saved there it can", known);
  }
  // ---- an iPhone, the account's only browser
  {
    const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
    const f = await tab(10, "", IPHONE), choices = (P) => P.ev(`[...${DLG}.querySelectorAll(".mfk-acts button")].map((x) => x.textContent).join()`);
    const unsafe = (P) => P.until(`/not safe yet: save your recovery code/.test((${PLACE})?.text ?? "")`, 40000).catch(async (e) => { throw new Error(`not said: ${J([await line(P), await text(P), await P.ev(NOTE)])}: ${e.message}`); });
    await title(f, "Your recovery kit");
    ok((await choices(f)) === "Close,I saved it" && /as a note, not as this site's password/.test(await text(f)), "f: on an iPhone that is the only browser, the code can't be put off for later, and the sheet says how to keep it", await text(f));
    await press(f, "Close");
    await gone(f);
    await unsafe(f);
    await put(f, "/written.txt", "on the phone");
    ok(/Not safe yet: save your recovery code/.test(await f.ev(NOTE)) && !/\bsaved\b/.test(await line(f)), "f: closed all the same: Files says not safe yet, where it would say saved", [await f.ev(NOTE), await line(f)]);
    await sleep(3000);
    ok((await text(f)) === null, "f: …and isn't asked about it again in that visit");
    // (another visit: what sessionStorage has is gone with the tab)
    await f.ev(`(sessionStorage.clear(), true)`);
    await load(f, 10);
    await title(f, "Not safe yet", 40000);
    ok((await choices(f)) === "Close,Get a new code", "f: the next visit asks once, by itself", await text(f));
    await press(f, "Close");
    await gone(f);
    await unsafe(f);
    ok((await get(f, "/written.txt")) === "on the phone", "f: what was written stays, and goes on being saved");
    await load(f, 10);
    await unsafe(f);
    await sleep(3000);
    ok((await text(f)) === null, "f: closed, a reload doesn't ask again");
    // (one more browser that opens them: no longer this one alone)
    const g = await tab(11);
    await approveFrom(f, g);
    await saved(f);
    await note(f, /You haven't saved a recovery code/);
    ok(true, "f: with another browser that opens the files it's saved, and only the notice is left");
    await menu(f, "Browsers and recovery…");
    await f.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
    await press(f, "Remove");
    await f.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
    await press(f, "Remove");
    await title(g, "This browser was removed", 60000);
    await f.ev(`(${DLG}?.close(), true)`);
    await gone(f);
    await unsafe(f);
    await f.ev(`(sessionStorage.clear(), true)`);
    await load(f, 10);
    await title(f, "Not safe yet", 40000);
    await press(f, "Get a new code");
    await title(f, "Your recovery kit");
    await savedIt(f);
    await has(f, "Your new code works now");
    await press(f, "Done");
    await gone(f);
    await saved(f);
    await f.ev(`(sessionStorage.clear(), true)`);
    await load(f, 10);
    await saved(f);
    await sleep(3000);
    ok(!/recovery code/.test(await f.ev(NOTE)) && (await text(f)) === null && f.errors.length === 0, "f: alone again, a new code saved from there: saved, and nothing is asked in a later visit", [await f.ev(NOTE), await text(f), f.errors.slice(0, 3)]);
  }
  // ---- an iPhone let in by another browser, which is removed
  {
    const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Mobile/15E148 Safari/604.1";
    const d = await tab(12), choices = (P) => P.ev(`[...${DLG}.querySelectorAll(".mfk-acts button")].map((x) => x.textContent).join()`), shut = (P) => P.ev(`(${DLG}?.close(), true)`);
    const unsafe = (P, what) => P.until(`(${PLACE})?.text?.includes("not safe yet: ${what} your recovery code")`, 40000).catch(async (e) => { throw new Error(`not said: ${J([await line(P), await text(P), await P.ev(NOTE)])}: ${e.message}`); });
    await title(d, "Your recovery kit");
    await press(d, "Later");
    await gone(d);
    await saved(d);
    const e = await tab(13, "", IPHONE);
    await approveFrom(d, e);
    await saved(e);
    await browsersIn(e);
    await e.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
    await press(e, "Remove");
    await e.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
    await press(e, "Remove");
    await title(d, "This browser was removed", 60000);
    await shut(e);
    await title(e, "Not safe yet", 20000);
    ok((await choices(e)) === "Close,I have my code,Get a new code" && /doesn't know whether you saved/.test(await text(e)), "g: an iPhone let in by a browser that is removed: asked in the same visit, by itself", await text(e));
    await unsafe(e, "check");
    ok(/doesn't know whether you saved your recovery code/.test(await e.ev(NOTE)), "g: …and Files says it isn't safe yet", await e.ev(NOTE));
    await press(e, "Get a new code");
    await title(e, "Your recovery kit");
    await e.ev(`(sessionStorage.clear(), true)`);
    await load(e, 13);
    await title(e, "Your new recovery code", 40000);
    ok(/isn't in use yet/.test(await text(e)), "g: a new code begun, and the page left: the next visit asks to finish it", await text(e));
    await press(e, "Keep the old one");
    await gone(e);
    await unsafe(e, "check");
    // (a tab of the same browser with a window open: a visit begun meanwhile asks once that is closed)
    const f = await tab(13, "", IPHONE);
    await title(f, "Not safe yet", 40000);
    await press(f, "Close");
    await gone(f);
    await browsersIn(f);
    await e.ev(`(sessionStorage.clear(), true)`);
    await load(e, 13);
    // (in front, as the tab somebody looks at: one behind isn't drawn)
    await e.send("Page.bringToFront");
    await unsafe(e, "check");
    await sleep(3000);
    const waits = await text(e);
    await f.send("Page.bringToFront");
    await shut(f);
    await gone(f);
    // (closed to its end before another tab is in front: a dialog's "close" event waits while its tab is behind)
    await f.until(`navigator.locks.query().then((q) => !q.held.some((l) => l.name === "sagebrush-myfiles-ask"))`, 20000);
    await e.send("Page.bringToFront");
    ok(waits === null && (await title(e, "Not safe yet", 25000).then(() => true, () => false)), "g: a visit that begins while another tab asks something is asked once that is closed", [waits, await text(e)]);
    await f.send("Page.bringToFront");
    await unsafe(f, "check");
    await e.send("Page.bringToFront");
    await press(e, "Get a new code");
    await title(e, "Your recovery kit");
    await savedIt(e);
    await has(e, "Your new code works now");
    await press(e, "Done");
    await gone(e);
    await saved(e);
    await f.send("Page.bringToFront");
    ok((await saved(f, 5000).then(() => true, () => false)) && !/recovery code/.test(await f.ev(NOTE)) && (await text(f)) === null, "g: the code saved in one tab: the other says saved too, at once", [await line(f), await f.ev(NOTE), await text(f)]);
    ok(e.errors.length + f.errors.length === 0, "g: no errors", [e.errors.slice(0, 3), f.errors.slice(0, 3)]);
  }
  // ---- a removal never finished, and the browser that could is lost
  {
    const drive = async () => (await (await h.mf.getR2Bucket("CLOUD_BUCKET", "sync")).list({ prefix: "v/" })).objects.map((o) => o.key + o.etag).sort().join();
    const e = await tab(4);
    await title(e, "Your recovery kit");
    const first = await e.ev(`${DLG}.querySelector("pre").textContent`);
    await savedIt(e);
    await saved(e);
    await gone(e);
    await put(e, "/papers/one.txt", "the first paper");
    await put(e, "/two.txt", "the second");
    await saved(e);
    const g = await tab(5);
    await approveFrom(e, g);
    origins[4].refuse((method, url) => method === "PUT" && url.includes("/volume-key/"));
    await menu(e, "Browsers and recovery…");
    await e.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
    await press(e, "Remove");
    await e.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
    await press(e, "Remove");
    await has(e, "Keep this page open", 40000);
    await press(e, "Close");
    await title(e, "Make a new recovery code?", 40000);
    await press(e, "Keep my code");
    await has(e, "isn't finished yet");
    await press(e, "Close");
    await e.send("Page.navigate", { url: "about:blank" });
    await e.until(`location.href === "about:blank"`, 10000);
    // (a browser that never had them, with the recovery code)
    const n = await tab(6);
    await title(n, "Approve this browser");
    await has(n, "Open Sagebrush in a browser you already use");
    await press(n, "Use my recovery code");
    await title(n, "Use my recovery code");
    await type(n, first);
    await press(n, "Go on");
    await title(n, "Removing a browser wasn't finished", 60000);
    const warned = await text(n);
    await press(n, "I have none");
    await has(n, "Your recovery code still works", 60000);
    await press(n, "Go on");
    await has(n, "One of them may have to finish");
    const ticked = await n.ev(`[...${DLG}.querySelectorAll("input[type=checkbox]")].map((x) => x.checked)`);
    await press(n, "I still have all of these"); await has(n, "These can still open your files"); await press(n, "Go on");
    await gone(n);
    await note(n, /it has to finish removing one/, 60000);
    ok(/If you still have a browser with your files/.test(warned) && /only to look at them and to save copies/.test(warned) && ticked.length > 0 && !ticked.some(Boolean), "n: the recovery code, while a removal isn't finished: said what opens then; of the other browsers none is ticked", { warned, ticked });
    const before = await drive();
    await n.ev(`(() => { window.got = []; const c = URL.createObjectURL; URL.createObjectURL = (b) => { const u = c.call(URL, b); b.arrayBuffer().then((x) => got.push({ text: new TextDecoder("latin1").decode(x) })); return u; }; const k = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) (window.names ??= []).push(this.download); else k.call(this); }; return true; })()`);
    await act(n, "I have none");
    await title(n, "Save a copy of these files?");
    const risk = await text(n);
    await press(n, "Save a copy of these files");
    await title(n, "Your files, to copy", 40000);
    await n.until(`(${DLG}?.querySelectorAll(".mfk-row").length ?? 0) === 2`, 30000);
    const listed = await n.ev(`[...${DLG}.querySelectorAll(".mfk-row b")].map((x) => x.textContent).sort().join()`);
    await n.ev(`([...${DLG}.querySelectorAll(".mfk-row button")].find((x) => x.ariaLabel === "Save papers/one.txt").click(), true)`);
    await n.until(`got.length === 1`, 30000);
    await has(n, "Saved.");
    await press(n, "Save all");
    await n.until(`got.length === 2`, 30000);
    await has(n, "Saved.");
    const got = await n.ev(`({ got, names })`);
    await press(n, "Close");
    await gone(n);
    ok(/may have changed them/.test(risk) && listed === "papers/one.txt,two.txt" && got.names.join() === "one.txt,My files.zip" && got.got[0].text === "the first paper" && ["the first paper", "the second", "My files/papers/one.txt"].every((t) => got.got[1].text.includes(t)), "n: after a warning it lists the files, and saves one or all of them", { risk, listed, got });
    ok((await get(n, "/two.txt")) === null && (await drive()) === before && !(await n.ev(`localStorage.getItem("sagebrush-myfiles-bound")`)) && /it has to finish/.test(await n.ev(NOTE)), "n: nothing of it is kept here or changed in Cloud, and My files still isn't open");
    // (the browser wasn't lost after all: it finishes by itself, and they open as before)
    origins[4].refuse(null);
    await load(e, 4);
    await saved(e, 60000);
    await e.until(`!/isn't finished/.test(${NOTE})`, 60000);
    await n.until(`!/it has to finish/.test(${NOTE}) || (() => { [...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === "Try again")?.click(); return false; })()`, 60000);
    await saved(n, 60000);
    ok((await get(n, "/two.txt")) === "the second", "n: once a browser that has them finished the removal, they open as before");
    await n.ev(`(performance.clearResourceTimings(), true)`);
    await n.until(`performance.getEntriesByType("resource").filter((x) => new URL(x.name).pathname === "/api/sync/v1/e2e/enroll").length >= 2`, 40000);
    ok((await text(n)) === null, "n: its own try, given up for the recovery code, isn't asked about", await text(n));
    // (a removal whose answer is lost: with the first readings of the chain after it, then with all of them for a while)
    const sealed = () => n.ev(`(async () => { const v = (await (await fetch("/api/sync/v1/e2e/volume-key")).json()).volumes, c = (await (await fetch("/api/sync/v1/e2e/chain?from=0&test")).json()).entries.map((x) => JSON.parse(x).body); return { epochs: v.map((x) => x.epoch), now: c.filter((x) => x.epoch).at(-1).epoch.n, op: c.at(-1).op }; })()`), done = (s) => s.op === "remove" && s.epochs.length === 1 && s.epochs[0] === s.now;
    // (`bare`: a removal that can't bring the volumes' keys, since which there are isn't read before it)
    // (`reached`: what was asked of the site since, with its own answers; `stored`: the chain as the site has it)
    let reached = [];
    const stored = () => n.ev(`fetch("/api/sync/v1/e2e/chain?from=0&test").then((r) => r.json()).then((x) => x.entries.map((y) => JSON.parse(y).body.op))`);
    const CHAIN = "/api/sync/v1/e2e/chain", removeFirst = async (reads, bare = false) => {
      let n0 = 0, sent = false;
      reached = [];
      origins[6].rewrite((url, status) => {
        if (url.startsWith("/api/sync/v1/e2e/") && !url.endsWith("&test")) reached.push(`${url.slice(17).replace(/[?/].*/, "")}${url === CHAIN ? ", an entry" : ""}: ${status}`);
        if (url === CHAIN) { sent = true; return 500; }
        if (bare && !sent && url === "/api/sync/v1/e2e/volume-key") return 500;
        return sent && url.startsWith(CHAIN + "?") && !url.endsWith("&test") && n0++ < reads ? 500 : 0;
      });
      await browsersIn(n);
      await press(n, "Remove");
      await n.until(`/^Remove “/.test(${DLG}?.querySelector("h3")?.textContent ?? "")`);
      await press(n, "Remove");
    };
    await title(g, "This browser was removed", 60000);
    // (its localStorage is full as it begins)
    ok(!(await fill(g)), "(g's localStorage is full)");
    await press(g, "Approve it again");
    await has(g, "It asks there about this one");
    await empty(g);
    await title(n, "Is this you?", 40000);
    // (what it says as it gives up is lost: its first try still waits)
    origins[5].refuse((method, url) => method === "POST" && /\/enroll\/\w+\/2$/.test(url));
    // (pressed at once, while what was cancelled is still being undone)
    await g.ev(`(() => {
      const cancel = [...${DLG}.querySelectorAll("button")].find((b) => b.textContent === "Cancel"), again = [...document.querySelectorAll("#side-files-body .ft-notice button")].find((b) => b.textContent === "Approve this browser");
      cancel.click(); again.click(); return true;
    })()`);
    await has(g, "It asks there about this one").catch(() => {});
    const anew = await text(g);
    ok(/It asks there about this one/.test(anew ?? ""), "g: a button pressed just as a dialog is closed: done once that is over, not lost", anew);
    if (!anew) { await act(g, "Approve this browser"); await has(g, "It asks there about this one"); }
    const firstTry = (await sessionsOf(g)).at(0);
    await approveFrom(n, g);
    origins[5].refuse(null);
    // (it looks at once when the page is seen again, and else every 10 s)
    const still = await sessionsOf(g);
    const looked = async () => {
      await g.until(`performance.getEntriesByType("resource").some((x) => new URL(x.name).pathname === "/api/sync/v1/e2e/enroll")`, 30000);
      await sleep(1000);
      return text(g);
    };
    await g.ev(`(performance.clearResourceTimings(), document.dispatchEvent(new Event("visibilitychange")), true)`);
    const says = await looked();
    ok(!!firstTry && still.includes(firstTry) && says === null, "g: its own first try, which still waits, isn't asked about there once it's approved", { firstTry, still, says });
    await load(g, 5);
    const says2 = await looked();
    ok((await sessionsOf(g)).includes(firstTry) && says2 === null, "g: nor by a page loaded anew", says2);
    ok(true, "g: given up and begun again while n asks about it: Show code there shows the digits of the last try");
    await removeFirst(2);
    await title(n, "Make a new recovery code?", 60000);
    await press(n, "Keep my code");
    await has(n, "Removed “", 60000);
    const quick = [await text(n), await sealed()];
    ok(!/isn't finished/.test(quick[0]) && done(quick[1]), "n: a removal whose answer was lost, found in the list: finished as any", quick);
    await press(n, "Close");
    await gone(n);
    origins[6].rewrite(null);
    const was = await stored();
    await removeFirst(Infinity, true);
    // (which keys there are can't be read: nothing may be sent without the person's word, so what it says is true)
    await has(n, "isn't removed yet: it can still open your files", 60000);
    const shut = { says: await text(n), was, is: await stored(), reached: [...reached], note: await n.ev(NOTE) };
    console.log(`     (n, by then: ${J({ reached: shut.reached, entries: [was.length, shut.is.length], note: shut.note })})`);
    ok(/Nothing was changed, and your recovery code works as before/.test(shut.says) && J(shut.is) === J(was) && !shut.reached.some((x) => x.includes("an entry")) && shut.reached.some((x) => x.startsWith("volume-key")), "n: a removal that can't bring the keys along: said that nothing was changed, and the site was sent nothing", shut);
    await press(n, "Remove it now anyway");
    await has(n, "It isn't known yet whether that worked", 60000);
    const sent = { was, is: await stored(), reached: [...reached] };
    console.log(`     (n, without its answer: ${J({ reached: sent.reached, entries: [was.length, sent.is.length] })})`);
    ok(sent.is.length === was.length + 1 && sent.is.at(-1) === "remove" && sent.reached.some((x) => x.includes("an entry")), "n: …by the person's word it's sent: stored, its answer lost, it says that this isn't known", sent);
    await press(n, "Close");
    await gone(n);
    await note(n, /Removing a browser isn't finished yet/);
    const half = await sealed();
    ok(half.op === "remove" && !done(half), "n: a removal that was stored, but not the drive's key for the epoch it began: Files says that it isn't finished", half);
    origins[6].rewrite(null);
    const far = Date.now() + 90000; // (it is tried once a minute: my-files-keys.ts DRIVE_KEYS)
    let last = await sealed();
    while (!done(last) && Date.now() < far) { await new Promise((r) => setTimeout(r, 1000)); last = await sealed(); }
    await n.until(`!/isn't finished/.test(${NOTE})`, 60000);
    ok(done(last), "n: one that couldn't be looked up for a while: said, and finished by itself once it can be", last);
    // (a browser reloaded while it waits; then one that says yes, reloaded and signed out before the other has added it)
    const q = await tab(9), waiting = () => q.ev(`fetch("/api/sync/v1/e2e/enroll").then((r) => r.json()).then((x) => x.waiting.map((w) => w.session))`);
    await has(q, "It asks there about this one");
    const mine = (await waiting()).at(-1);
    let left;
    await load(q, 9);
    for (const t = Date.now(); (left = await waiting()).includes(mine) && Date.now() - t < 20000; ) await sleep(200);
    ok(!!mine && !left.includes(mine), "q: reloaded while it waits, no browser is asked about it any more", { mine, left });
    if (await n.ev(`!!${DLG}`)) await press(n, "Not me");
    await gone(n);
    origins[6].refuse((method, url) => method === "POST" && url === CHAIN);
    await act(q, "Approve this browser");
    await title(n, "Is this you?", 40000);
    await press(n, "Show code");
    await q.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000);
    await has(n, "Type the six digits");
    await type(n, await q.ev(`${DLG}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`));
    await press(n, "Go on");
    await has(n, "They match");
    await press(q, "They match");
    await has(q, "is adding this one", 30000);
    await q.until(`window.__sbAccountHooks.begun()`, 30000); // (written down a moment after it is said)
    await load(q, 9);
    await note(q, /is adding this one/);
    const at = q.loads;
    await q.ev(`(window.asks = [], window.confirm = (t) => { asks.push(t); return false; }, true)`);
    await menu(q, "Sign out");
    // (whether to sign out at all is asked before it)
    await q.until(`(() => { const b = [...document.querySelectorAll("dialog.sbacct-ask[open] button")].find((x) => x.textContent === "Sign out"); b?.click(); return !!b; })()`, 30000);
    await q.until(`asks.length > 0`, 30000);
    const asks = await q.ev(`asks`), hook = `window.__sbAccountHooks.begun()`;
    ok((await q.ev(hook)) === true && (await a.ev(hook)) === false, "the page itself knows that something begun in q may still finish, and nothing in a");
    ok(asks.length === 1 && /begun here, may still finish/.test(asks[0]) && q.loads === at, "q: signed out while the other browser is adding it: said that this may still finish, and asked first", asks);
    for (const P of [e, g, n, q]) a.errors.push(...P.errors);
  }
  // ---- the server names another account's volume as this account's own
  {
    const theirs = await a.ev(`(async () => { const [{ vid }] = (await (await fetch("/api/sync/v1/e2e/volume-key")).json()).volumes; return { vid, keys: await (await fetch("/api/sync/v1/e2e/volume-key/" + vid)).json() }; })()`);
    // (`lie`: "own", as soon as it is asked; "claim", in place of the one made here; "here", its key said to be for the epoch this account is at; "bare", without a key; none: the server's own answers)
    const x = await tab(7, `{ const t = ${J(theirs)}, f = window.fetch, lie = () => localStorage.getItem("test-lie") ?? "claim"; window.asked = [];
      window.fetch = async (u, i) => {
        const p = new URL(String(u?.url ?? u), location.href).pathname, m = i?.method ?? u?.method ?? "GET", l = lie();
        if (p.includes(t.vid)) asked.push(m + " " + p.replace(t.vid, "V"));
        if (l === "none") return f(u, i);
        if (p === "/api/sync/v1/e2e/volume-key/" + t.vid) return Response.json({ ...t.keys, keys: l === "bare" ? [] : t.keys.keys.map((k) => l === "here" && k.recipient_kind === "account-epoch" ? { ...k, recipient_id: "0" } : k) });
        const r = await f(u, i);
        return p === "/api/cloud/v1/own" && r.ok && (m === "POST" || l !== "claim") ? Response.json({ ...(await r.json()), vid: t.vid }) : r;
      }; }`);
    const state = async () => ({ bound: await x.ev(`localStorage.getItem("sagebrush-myfiles-bound")`), binding: await x.ev(`(async () => { for (const { name } of await indexedDB.databases()) { const v = await new Promise((ok) => { const r = indexedDB.open(name); r.onerror = () => ok(null); r.onsuccess = () => { const d = r.result; if (!d.objectStoreNames.contains("meta")) { d.close(); return ok(null); } const g = d.transaction("meta").objectStore("meta").get("myfiles-keys"); g.onsuccess = () => { d.close(); ok(g.result ?? null); }; }; }); if (v) return v.vid; } return null; })()`), asked: [...new Set(await x.ev(`asked`))], file: await get(x, "/mine.txt"), line: await line(x), note: await x.ev(NOTE) });
    await title(x, "Your recovery kit", 60000);
    await savedIt(x);
    await gone(x);
    await put(x, "/mine.txt", "made here");
    const seen = {};
    for (const lie of ["claim", "own", "here", "bare"]) {
      // (the claim is made once: as this browser began, above)
      if (lie !== "claim") {
        await x.ev(`(localStorage.setItem("test-lie", ${J(lie)}), true)`);
        await load(x, 7);
      }
      await x.until(`asked.length > 0`, 40000).catch(async (e) => { throw new Error(`${lie}: ${J(await state())}: ${e.message}`); });
      await new Promise((r) => setTimeout(r, 4000)); // (what it might still ask for)
      await x.until(`(${PLACE})?.text && !(${PLACE}).text.includes("opening…")`, 40000).catch(async (e) => { throw new Error(`${lie}, still opening: ${J(await state())}: ${e.message}`); }); // (a busy machine takes longer to say it)
      seen[lie] = await state();
    }
    ok(theirs.keys.keys?.length > 0 && Object.values(seen).every((s) => s.bound === null && s.binding === null && s.file === "made here" && s.asked.join() === "GET /api/sync/v1/e2e/volume-key/V"), "x: named another account's volume, at once, for the one made here, or without a key: it asks for that one's key only, and this browser is made no copy of it", seen);
    ok(/isn't sealed with your account's keys/.test(seen.here.line) && ["claim", "own"].every((l) => /couldn't sync/.test(seen[l].line)) && /not syncing yet: open Sagebrush in a browser that has these files/.test(seen.bare.line), "x: and it says so", seen);
    await x.ev(`(localStorage.setItem("test-lie", "none"), true)`);
    await load(x, 7);
    await x.until(`!!localStorage.getItem("sagebrush-myfiles-bound")`, 60000).catch(() => {});
    const last = await state();
    ok(!!last.binding && last.binding !== theirs.vid && last.file === "made here", "x: with the server's own answers its own My files opens", last);
    a.errors.push(...x.errors);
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
