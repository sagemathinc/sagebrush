// ci: web-sync.5 order=25 chrome
// The dialogs of My files' keys (web/workspace/my-files-keys-ui.ts) with the keys' own code (my-files-keys.ts) over a drive
// made up here, in headless Chromium: what needs a drive of many files, or a read that takes long. (The whole of it, on the
// built page against the real server: web/cloud/sync/test-agents-keys.mjs.)
//   - Remove looks first whether an earlier removal waits for that browser, and warns when it may;
//   - Cancel ends a save at once: nothing is read after it, and nothing saved;
//   - each file of a drive with more than one .zip takes can be found and saved by itself; Save all says that it's too much;
//   - a dialog that is gone isn't kept, nor what was typed in it;
//   - which browsers may be cleared by themselves: every one on an iPhone or iPad, but not from the home screen;
//   - the recovery code saved in one tab is saved in this browser's others at once;
//   - the recovery kit names the code, the site, the steps, and the sign-in that it takes as well: the email, or the site's own;
//   - an account with files in the notebook page's sync isn't offered My files, and is told why;
//   - a new recovery code, or a browser locked out, isn't said to be finished before the files' key is sealed for it;
//   - a browser removed: the account's other sign-ins end too, which is said before; where that fails it is said, with Try again,
//     over a reload too; and nobody is signed out for a removal that didn't happen, or for another account;
//   - a key here that can't be read: said, and forgotten only once the person has read what follows; then this browser is
//     approved again, and its old entry offered to be removed. Where it couldn't be added again, that is said instead;
//   - the first browser's recovery kit says so when it keeps its key in a box;
//   - a sign-out asks first when something begun here may still make this browser one of the account's.
//   CHROME=google-chrome node web/workspace/test-my-files-keys-ui.mjs
import { writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { createServer } from "node:http";
import { execFileSync } from "node:child_process";
import { browser } from "../agents/a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 600) : "")); if (!c) failures++; };

const dir = mkdtempSync(join(tmpdir(), "sb-keys-ui-")), entry = join(dir, "entry.ts");
writeFileSync(entry, [["KeysUI", "my-files-keys-ui.ts"], ["KEYS_UI", "my-files-keys-ui.ts"], ["clearsItself", "my-files-keys-ui.ts"], ["sheetPage", "my-files-keys-ui.ts"], ["DriveKeys", "my-files-keys.ts"], ["signOutGuard", "account.ts"]].map(([n, f]) => `export { ${n} } from ${J(join(here, f))};`).join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.saves = []; URL.createObjectURL = (b) => { saves.push(b.size); return "blob:x"; }; URL.revokeObjectURL = () => {};
HTMLAnchorElement.prototype.click = function () { saves.push(this.download); };
/** what a removal has left to do, as the server would say; the drive's files by folder; and its reads, held while \`hold\` is one */
window.seal = { left: 0 }; window.drive = {}; window.reads = 0; window.hold = null;
const read = async () => { reads++; if (hold) await hold.over; return new Uint8Array(1); };
/** the site's part in the other sign-ins: whether it can end them, what it answers, and all it was asked */
window.site = { can: true, account: "a", say: [], asked: [], ...JSON.parse(localStorage.site ?? "{}") };
{ const real = fetch; window.fetch = async (u, i) => {
  if (u === "/api/share/me") return Response.json({ account_id: site.account, sign_out_others: site.can });
  if (String(u).startsWith("/api/relay/v1/")) {
    const path = u.slice(14), r = window.relay, id = i.body && JSON.parse(i.body).id; if (!r) return new Response("", { status: 404 });
    if (r.say?.length) { const [status, v] = r.say.shift(); return Response.json(v, { status }); }
    if (!i.body) return Response.json(path === "keys" ? { account: r.account ?? "a", keys: r.keys } : { tokens: r.tokens });
    r.asked.push(path + " " + id); const l = path === "keys/remove" ? "keys" : "tokens", had = r[l].length; r[l] = r[l].filter((t) => t.id !== id);
    return l === "keys" || r[l].length < had ? Response.json({ ok: true }) : Response.json({ error: "no such token" }, { status: 404 });
  }
  if (u !== "/auth/logout-others") return real(u, i);
  site.asked.push("out " + JSON.parse(i.body).account); const [status, v] = site.say.shift() ?? [200, { ok: true, ended: "others", sessions: 2 }];
  return Response.json(v, { status });
}; window.open = () => { setTimeout(() => dispatchEvent(new Event("focus")), 50); return null; }; }
const others = [{ current: true, at: 1, device: { id: "me", name: "Here", kind: "browser" } }, { current: false, at: 1, device: { id: "o", name: "There", kind: "browser" } }];
const removed = [];
const device = { devices: async (o) => (o?.removed ? [...others, ...removed] : others), recoveryCode: () => ({ status: async () => null, begin: async () => "NEW-CODE-1", drop: async () => "dropped" }), lockedOut: async () => null, letInBy: () => [], codeKnownTo: () => [], codeMadeBy: () => null, resumeEnrollments: async () => {}, heldEnrollments: async () => [], waitingEnrollments: async () => [], behind: false, recoveryUnconfirmed: false, codeAway: () => window.away ?? [] };
// (that the code was saved is kept in IndexedDB, as the page's own record is: another tab told of it finds it there. What is in
//  localStorage comes to another tab only a moment after such a message, sometimes)
const kept = new Promise((ok, no) => { const r = indexedDB.open("test-keys-ui", 1); r.onupgradeneeded = () => r.result.createObjectStore("s"); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
window.codeKept = async (put) => { const t = (await kept).transaction("s", put ? "readwrite" : "readonly"), q = put ? t.objectStore("s").put(1, "saved") : t.objectStore("s").get("saved"); return new Promise((ok, no) => { t.oncomplete = () => ok(!!q.result); t.onerror = () => no(t.error); }); };
if (localStorage.gone) others.splice(1);
// (sent: what the entry comes to, where a row says so)
window.back = () => { if (!others.some((o) => o.device.id === "o")) others.splice(1, 0, { current: false, at: 1, device: { id: "o", name: "There", kind: "browser" } }); delete localStorage.gone; };
const removeBrowser = async (_, id, o) => { site.asked.push("remove " + id); if (site.no) throw Object.assign(new Error("x"), { code: site.no }); await window.sent?.(id, o); removed.push(...others.splice(others.findIndex((o) => o.device.id === id), 1)); localStorage.gone = 1; };
const chunk = async () => ({ removeBrowser, DeviceKeys: { load: async () => (localStorage.phone ? { ...device, alone: true, recoveryUnconfirmed: false, recoverySaved: await codeKept() } : device) }, sealAgain: async () => { const s = seal; await window.slow?.over; return s; }, begunHere: async () => false, VolumeKeys: class { async openOlder() { return { mk: new Uint8Array(32), number: 1, print: "p" }; } } });
const repo = { loadIndex: async () => {}, snapshot: async () => ({}), list: async (_, d) => drive[d] ?? [], read: async (_, p, fetch) => { await fetch("data/a"); await fetch("data/b"); return new TextEncoder().encode(p); } };
const keys = new DriveKeys({ account: "a", core: { openWithKey: async () => repo }, client: { ownVolume: async () => "v", head: async () => ({ index: [], snapshot: "s" }), read }, chunk });
const mf = { view: { state: "locked", need: "unseen", pending: 0, conflicts: [] }, sync: null, onChange: (f) => (f(mf.view), () => {}), unlock: async () => true, recheck: async () => {} };
window.ui = new KeysUI((window.mf = mf), keys);
keys.use(device);
Object.assign(window, { keys, others, device });
window.dlg = () => document.querySelector("dialog.mfk[open]");
window.press = (l) => { const b = [...dlg().querySelectorAll("button")].find((b) => (b.ariaLabel || b.textContent).split(",")[0] === l); if (!b) throw new Error("no " + l + " in " + dlg().innerText); b.click(); };
window.act = (l) => ui.notice().acts.find((a) => a.label === l).run();
window.ready = true;</script>`;
const server = createServer((q, r) => (q.url === "/s.js" ? r.writeHead(200, { "content-type": "text/javascript" }).end(js) : /^\/(\?|$)/.test(q.url) ? r.writeHead(200, { "content-type": "text/html" }).end(html) : r.writeHead(404).end()));
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const B = await browser();
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  await P.until(`window.ready === true`, 10000);
  const has = (t) => P.until(`(dlg()?.innerText ?? "").includes(${J(t)})`, 10000);
  const gone = () => P.until(`!dlg()`, 10000);
  const press = (l) => P.ev(`(press(${J(l)}), true)`);

  {
    const MAC = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15", IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/138.0 Mobile/15E148 Safari/604.1";
    const is = await P.ev(`${J([[IPHONE, 5], [IPHONE, 5, true], [MAC, 5], [MAC, 0], ["Mozilla/5.0 (Linux; Android 15; Pixel 9) Chrome/138.0 Mobile Safari/537.36", 5]])}.map(([userAgent, maxTouchPoints, standalone]) => clearsItself({ userAgent, maxTouchPoints, standalone })).join()`);
    ok(is === "true,false,true,false,false", "cleared by itself: an iPhone's browser, an iPad's that says it's a Mac; not from the home screen, a Mac, or Android", is);
  }

  // ---- a browser that can't keep keys: said with the names of the tests it failed
  for (const [tests, said] of [[["x25519Stored"], "safely (test: x25519Stored). Update it, or use another."], [["ed25519Stored", "x25519Stored"], "safely (tests: ed25519Stored, x25519Stored). Update it"], [undefined, "safely. Update it, or use another."]]) {
    await P.ev(`(void ui.run("Your files", async () => { throw Object.assign(new Error("x"), { code: "no_crypto", tests: ${J(tests) ?? "undefined"} }); }, "here"), true)`);
    ok(await has("This browser can't keep keys " + said).then(() => true, () => false), `a browser that can't keep keys: "${said}"`, await P.ev(`dlg()?.innerText`));
    await press("Close"); await gone();
  }

  // ---- Remove, while this browser hasn't looked whether a removal is unfinished; when looking failed; and with none
  for (const [seal, warns, when] of [[{ left: 1, why: "unseen" }, true, ""], [{ left: 1, why: "failed" }, true, " (also when looking failed)"], [{ left: 0 }, false]]) {
    const before = await P.ev(`(async () => { window.seal = { left: 0 }; await keys.finish(); window.seal = ${J(seal)}; void ui.browsers(); return keys.unfinished; })()`);
    await has("There");
    await press("Remove There");
    await has("can't open anything new");
    const said = await P.ev(`dlg().innerText`);
    ok(before === null && /may be the one that has to finish removing another/.test(said) === warns, warns ? "Remove looks first whether that browser may be the one that has to finish another removal, and says so" + when : "…and with none unfinished it says nothing of it", { before, said });
    await press("Keep it");
    await has("These can open your files");
    await press("Close");
    await gone();
  }
  // ---- a browser removed: the account's hosts are told, and their list written, before the person is asked anything else
  {
    await P.ev(`(async () => {
      window.seal = { left: 0 }; await keys.finish(); window.toldOf = []; window.hostsWere = ui.hosts; const say = (t) => [{ text: t }];
      ui.hosts = new Proxy({ unread: false, refuses: new Set(), sync: async () => { toldOf.synced = (toldOf.synced ?? 0) + 1; }, removed: async (...a) => { toldOf.push(a); if (window.noHosts) throw new Error("no"); return say("my lab answered."); } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => (/^(nameOf|adder)$/.test(k) ? null : []))) });
      Object.assign(keys.current, { removeDevice: async () => {}, codeMadeBy: () => null, codeKnownTo: () => [] }); return true; })()`);
    const once = async () => {
      // (there again, from the time before)
      await P.ev(`(toldOf.length = 0, others.splice(1, 9, ${J({ current: false, at: 1, device: { id: "o", name: "There", kind: "browser" } })}), delete localStorage.gone, void ui.browsers(), true)`);
      await has("There"); await press("Remove There"); await has("can't open anything new"); await press("Remove"); await has("Make a new recovery code?");
      await P.until(`toldOf.length > 0`, 3000).catch(() => {});
      const first = await P.ev(`toldOf.length`), heard = await P.until(`/my lab answered|may not have been told yet/.test(dlg().innerText)`, 3000).then(() => true, () => false);
      await press("Keep my code"); await has("Removed “There”");
      const text = await P.ev(`dlg().innerText`), all = await P.ev(`toldOf.length`); await press("Close"); await gone(); return { first, heard, all, text };
    };
    const kept = await once(); await P.ev(`(window.noHosts = true)`); const failed = await once();
    ok(kept.first === 1 && kept.heard && kept.all === 1 && /my lab answered/.test(kept.text), "a browser removed: its hosts hear of it while it's still asked whether a new code is wanted, and what they answered is said there, and after", kept);
    ok(/may not have been told yet, and may still let it in/.test(failed.text) && /tried again by itself/.test(failed.text) && failed.heard, "…and when they couldn't be told, that is said", failed);
    // (the keys can't go along: nothing is changed, and Try again does it)
    const keysLeft = await P.ev(`(async () => {
      let n = 0; window.sent = async () => { if (n++ < 1) throw Object.assign(new Error("x"), { code: "keys_left", own: true, folders: 3 }); }; toldOf.length = 0; window.noHosts = false;
      back(); void ui.browsers(); const till = async (f) => { for (let i = 0; i < 100 && !f(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); return dlg()?.innerText ?? ""; };
      await till((t) => t.includes("There")); press("Remove There"); await till((t) => t.includes("It can't open anything new")); press("Remove");
      const said = await till((t) => t.includes("Nothing was changed")), told = toldOf.length, first = dlg().querySelector("button.primary").textContent; press("Try again");
      const then = await till((t) => t.includes("Make a new recovery code?")); press("Keep my code"); const end = await till((t) => t.includes("Removed “There”")); return { said, told, first, then, end, n };
    })()`);
    await press("Close"); await gone();
    ok(/isn't removed yet: it can still open your files/.test(keysLeft.said) && /your recovery code works as before: the keys of My files and 3 folders saved from your computers couldn't be brought along just now\./.test(keysLeft.said) && /Until that is finished, a new browser could only look at My files and copy them, and couldn't open 3 folders saved from your computers at all, so keep this page open then/.test(keysLeft.said) && !/Your other browser/.test(keysLeft.said) && keysLeft.told === 0 && keysLeft.first === "Try again" && keysLeft.n === 2 && /Removed “There”/.test(keysLeft.end), "a removal that can't bring every key along: it says that nothing was changed, for which files, and no host is told; Try again removes it", keysLeft);
    const word = await P.ev(`(async () => {
      const calls = []; site.asked.length = 0; window.sent = async (id, o) => { calls.push(!!o?.anyway); if (!o?.anyway) throw Object.assign(new Error("x"), { code: "keys_left", own: false, folders: 1 }); };
      const till = async (f) => { for (let i = 0; i < 100 && !f(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); return dlg()?.innerText ?? ""; }, out = [], outs = [];
      for (const l of ["Not now", "Remove it now anyway"]) { back(); void ui.browsers(); await till((t) => t.includes("There")); press("Remove There"); await till((t) => t.includes("It can't open anything new")); press("Remove"); out.push(await till((t) => t.includes("Nothing was changed")));
        if (l !== "Not now") { press("Sign out the others first"); outs.push(await till((t) => t.includes("Your other browsers are signed out.")), site.asked.join()); }
        press(l);
        if (l === "Not now") { await till((t) => t.includes("These can open your files")); press("Close"); await till((t) => !t); } else { await till((t) => t.includes("Make a new recovery code?")); press("Keep my code"); out.push(await till((t) => t.includes("Removed “There”"))); } }
      return { calls, out, outs }; })()`);
    await press("Close"); await gone();
    ok(/isn't removed yet: it can still open your files/.test(word.outs[0]) && /^remove o,remove o,out /.test(word.outs[1]) && !/sign out your other browsers first/.test(word.outs[0]), "…and before that the account's other sign-ins can be ended, with nothing removed", word.outs);
    ok(J(word.calls) === "[false,false,true]" && /the key of one folder saved from your computers/.test(word.out[0]) && /Until that is finished, a new browser couldn't open one folder saved from your computers at all, so keep this page open then/.test(word.out[0]) && /Removed “There”/.test(word.out[2]), "…Not now leaves it; and only by the person's word it's removed without them, after what that means is said", word);
    // (more than go along at once: another try isn't offered. One that opens nowhere: said first, and it holds nothing up)
    const rest = await P.ev(`(async () => {
      const calls = [], out = [], till = async (f) => { for (let i = 0; i < 100 && !f(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); return dlg()?.innerText ?? ""; }, labels = () => [...dlg().querySelectorAll(".mfk-acts button")].map((b) => b.textContent);
      const third = { current: false, at: 1, device: { id: "q", name: "Phone", kind: "browser" } }; others.push(third);
      for (const [no, answer] of [[{ own: false, folders: 44, over: 44, closed: { own: false, folders: 0 } }, "Not now"], [{ own: false, folders: 0, over: 0, closed: { own: false, folders: 1 } }, "Remove"]]) {
        let n = 0; window.sent = async (id, o) => { calls.push([!!o?.anyway, !!o?.tell]); if (!n++) throw Object.assign(new Error("x"), { code: "keys_left", ...no }); };
        back(); void ui.browsers(); await till((t) => t.includes("There")); press("Remove There"); await till((t) => t.includes("It can't open anything new")); press("Remove");
        await till((t) => /isn't removed yet|changes nothing for/.test(t)); out.push(dlg().innerText, labels().join()); press(answer);
        if (answer === "Not now") { await till((t) => t.includes("These can open your files")); press("Close"); await till((t) => !t); } else { await till((t) => t.includes("Make a new recovery code?")); press("Keep my code"); out.push(await till((t) => t.includes("Removed “There”"))); }
      }
      others.splice(others.indexOf(third), 1); return { calls, out }; })()`);
    await press("Close"); await gone();
    ok(/there are 44 folders more than can be brought along at once/.test(rest.out[0]) && /Your other browser may be able to finish it, if you still have it/.test(rest.out[0]) && rest.out[1] === "Not now,Sign out the others first,Remove it now anyway", "…more folders than can go along: said how many, and Try again isn't offered; another browser may be able to", rest);
    ok(/This browser can't open one folder saved from your computers, whatever is done here\. Removing “There” changes nothing for it/.test(rest.out[2]) && rest.out[3] === "Keep it,Remove" && /Removed “There”/.test(rest.out[4]) && J(rest.calls) === "[[false,true],[false,true],[false,false]]", "…one that this browser can't open is named before, and doesn't hold it up", rest);
    // (a new recovery code waits for a removal that isn't finished)
    const waits = await P.ev(`(async () => { window.seal = { left: 1, why: "failed", behind: { own: true, folders: 0 }, keep: { name: "Old laptop", current: false } }; await keys.finish(); const was = ui.mf.view; ui.mf.view = { state: "saved", pending: 0, conflicts: [] }; const n = ui.notice()?.text; ui.mf.view = was; void ui.newCode();
      for (let i = 0; i < 100 && !/no new recovery code/.test(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); const t = dlg()?.innerText ?? ""; press("Close"); window.seal = { left: 0 }; await keys.finish(); return [t, n]; })()`); await gone();
    ok(/so there is no new recovery code for now\. The one you have still works\. Keep “Old laptop” until this is finished/.test(waits[0]) && /a new browser could only look at My files and copy them\. Keep “Old laptop” until this is finished/.test(waits[1] ?? ""), "a new recovery code while a removal isn't finished: none is made, the one there is still works; and the browser that has to stay is named, in Files too", waits);
    await P.ev(`(delete window.sent, back(), true)`);
    // (after a recovery: each as it is removed, with a later one still in question)
    const two = await P.ev(`(async () => { window.noHosts = false; toldOf.length = 0; let n = -1; ui.offerCode = async () => { n = toldOf.length; }; ui.others = async () => ({ asked: true, removed: ["o"], kept: [] }); const w = [keys.undecided, keys.undecide]; keys.undecided = async () => true; keys.undecide = async () => {}; void ui.choose(); for (let i = 0; i < 100 && n < 0; i++) await new Promise((r) => setTimeout(r, 50)); [keys.undecided, keys.undecide] = w; delete ui.others; delete ui.offerCode; return n; })()`);
    ok(two === 1, "after a recovery too: the hosts hear of it before a new code is offered", two);
    // ("Not finished yet" waits for the person too: said there as well)
    const step = await P.ev(`(async () => { ui.box?.close(); await new Promise((r) => setTimeout(r, 300)); window.seal = { left: 1, why: "failed" }; void ui.flow("x", (b) => ui.lastStep(b, Promise.resolve([{ text: "my lab answered." }]))); for (let i = 0; i < 100 && !/Keep this page open[^]*my lab answered/.test(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); const t = dlg()?.innerText; window.seal = { left: 0 }; return t; })()`);
    ok(/Keep this page open[^]*my lab answered/.test(step ?? ""), "while a removal isn't finished: what the hosts answered is said meanwhile", step); await press("Close"); await gone();
    const many = await P.ev(`(async () => { window.seal = { left: 44, why: "failed", behind: { own: false, folders: 44 } }; await keys.finish(); void ui.flow("x", (b) => ui.lastStep(b)); for (let i = 0; i < 100 && !/Keep this page open/.test(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); const t = dlg()?.innerText; window.seal = { left: 0 }; return t; })()`);
    ok(/Still to go: 44 folders saved from your computers\./.test(many ?? "") && /a new browser couldn't open 44 folders saved from your computers at all/.test(many ?? ""), "…and for how many folders it's still to be done", many); await press("Close"); await gone();
    // (hosts that only a refused list has, and one that can't be read)
    const now = (what) => P.ev(`(async () => { ui.hosts = new Proxy(${what}, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => [])) }); void ui.flow("x", (b) => ui.hostsNow(b, [], [], Promise.resolve([]))); for (let i = 0; i < 100 && !dlg()?.querySelector("button.primary, .mfk-acts button"); i++) await new Promise((r) => setTimeout(r, 50)); const t = [dlg()?.innerText, ui.notice()?.text]; ui.box?.close(); await new Promise((r) => setTimeout(r, 300)); return t; })()`);
    await P.ev(`(async () => { window.seal = { left: 0 }; await keys.finish(); return true; })()`);
    await P.ev(`(window.stood = ui.mf.view, ui.mf.view = { state: "saved", pending: 0, conflicts: [] }, true)`);
    const asked = await now(`{ unread: false, found: () => [{ id: "o", name: "office", at: 1, by: "b", gone: true, long: false, sure: false, lets: "b" }], suspect: true }`), blind = await now(`{ unread: true, suspect: false }`), more = await now(`{ unread: true, suspect: false, names: () => ["lab"] }`);
    await P.ev(`(ui.mf.view = stood, true)`);
    ok(/It has “office”, which this browser can't rely on\. This browser doesn't use it until you say so/.test(asked[0]) && /A browser you removed has changed your list of computers\. A computer may be missing from it/.test(asked[0]) && /listed as “office”/.test(asked[1]) && blind.every((t) => /this browser can't read it/.test(t) && /open Sagebrush there first/.test(t) && /the old one is gone then/.test(t)) && /can't read it/.test(more[1]) && !/gone then/.test(more[1]), "after a recovery: hosts that only a refused list has are named, and a list that can't be read is said, never that there are none", { asked, blind, more });
    // (a refused list with none new: what it left out isn't known)
    const short = await P.ev(`(async () => { const h = { unread: false, suspect: true, toldSuspect() { h.suspect = false; } }, was = ui.mf.view; ui.mf.view = { state: "saved", pending: 0, conflicts: [] }; const out = []; const wrap = () => { ui.hosts = new Proxy(h, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => [])), set: (o, k, v) => { o[k] = v; return true; } }); };
      wrap(); out.push(ui.notice()?.text ?? "", ui.notice()?.acts.map((a) => a.label).join()); ui.notice().acts[0].run(); out.push(ui.notice()?.text ?? ""); h.suspect = true; void ui.flow("x", (b) => ui.hostsNow(b, [], [], Promise.resolve([]))); for (let i = 0; i < 100 && !/A computer may be missing/.test(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); out.push(dlg()?.innerText ?? "", h.suspect); press("Go on"); for (let i = 0; i < 100 && dlg(); i++) await new Promise((r) => setTimeout(r, 50)); out.push(h.suspect); ui.mf.view = was; return out; })()`);
    ok(/A browser you removed has changed your list of computers\. A computer may be missing from it/.test(short[0]) && short[1] === "OK" && short[2] === "" && /A computer may be missing from it/.test(short[3]) && short[4] === true && short[5] === false, "a list last changed by a removed browser, with no host to ask about: said in Files until it's pressed away, and after a recovery", short);
    // (the question about one of them: who added it, and what a yes does)
    const ask = async (h, button) => { await P.ev(`(async () => { window.answered = []; ui.hosts = new Proxy({ unread: false, suspect: true, answer: async (...a) => { answered.push(a); return true; } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => [])) }); void ui.useFound({ id: "o", name: "office", at: 1, by: "Old laptop", gone: true, sure: false, lets: "Old laptop", long: false, ...${J(h)} }); return true; })()`); await has("listed as"); const t = await P.ev(`dlg().innerText`), first = await P.ev(`dlg().querySelector("button.primary").textContent`); await press(button); if (button === "Use it" && !h.sure) await has("pair it again at that computer"); const then = await P.ev(`dlg()?.innerText ?? ""`); if (button === "Use it" && !h.sure) await press("Close"); await gone(); return { t, first, then, did: await P.ev(`answered`) }; };
    const gone1 = await ask({}, "Use it"), nobody = await ask({ by: null, gone: false, lets: "" }, "Take it off"), yours = await ask({ by: "Mac", gone: false, sure: true, lets: "", name: "n".repeat(60) }, "Use it");
    ok(/“Old laptop”, which was removed, added it on/.test(gone1.t) && /may still let in “Old laptop”\. If it's yours, use it, or remove that browser at the computer itself/.test(gone1.t) && gone1.first === "Take it off" && /current pair/.test(gone1.then) && /Until then nothing is sent to it/.test(gone1.then) && gone1.did.length === 0, "a host that a removed browser added: said, with which browser it may let in; Use it does nothing but say how it's paired again there", gone1);
    ok(/We can't tell who added it\./.test(nobody.t) && /may still let in a browser you removed/.test(nobody.t) && J(nobody.did) === `[["o",false]]`, "…one that nobody can tell of: said, and taken off", nobody);
    ok(/“Mac”, which you still have, added it on/.test(yours.t) && yours.t.includes(`“${"n".repeat(39)}…”`) && J(yours.did) === `[["o",true]]`, "…and one that a browser which stays added: a yes uses it; a long name is cut", yours);
    // (a list that can't be read, in a browser with hosts of its own)
    const anew = await P.ev(`(async () => { const done = []; for (const l of ["Keep the old one", "Begin a new list"]) { let n = 0; ui.hosts = new Proxy({ unread: true, names: () => ["lab"], begin: async () => { n++; return true; } }, { get: (o, k) => (k === "then" ? undefined : o[k] ?? (() => [])) }); void ui.beginList(); for (let i = 0; i < 100 && !dlg()?.querySelector("button.primary"); i++) await new Promise((r) => setTimeout(r, 50)); const t = dlg().innerText, first = dlg().querySelector("button.primary").textContent; press(l); for (let i = 0; i < 100 && dlg(); i++) await new Promise((r) => setTimeout(r, 50)); done.push([t, first, n]); } return done; })()`);
    ok(anew.map((x) => x[2]).join() === "0,1" && anew.every(([t, first]) => /The old one is gone then, also for your other browsers/.test(t) && first === "Keep the old one"), "a new list in the place of one that can't be read: only after it says that the old one is gone then", anew);
    await P.ev(`(ui.box?.close(), ui.hosts = hostsWere, delete keys.current.removeDevice, true)`); await gone().catch(() => {});
  }
  // ---- Remove, and the account's other sign-ins with it
  {
    const go = (more = "") => P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?${++visits}` }).then(() => P.until(`location.search === "?${visits}" && window.ready === true && (${more || "true"})`, 10000)), text = () => P.ev(`dlg()?.innerText ?? ""`), note = () => P.ev(`ui.notice()?.text ?? ""`);
    let visits = 0;
    const FAILED = [503, { error: "signing out the others didn't finish; try again" }], OUT = "Your other browsers are signed out.", IN = "“There” is removed, and in at most 15 minutes it can't open your files any more. But it is still signed in, like your other browsers.";
    /** a page of its own whose site is this; "Remove There" asked for, and what is said before the press */
    const begin = async (site) => {
      await P.ev(`(localStorage.clear(), localStorage.site = ${J(J(site))}, true)`); await go();
      await P.ev(`(ui.mf.view = { state: "idle", pending: 0, conflicts: [] }, void ui.browsers(), true)`);
      await has("These can open your files"); await press("Remove There"); await has("can't open anything new");
      return text();
    };
    /** what comes after it: whether the recovery code was there too */
    const code = async () => { await has("Was your recovery code saved on “There”"); await press("Keep my code"); };
    const idle = `(ui.mf.view = { state: "idle", pending: 0, conflicts: [] }, true)`, asked = () => P.ev(`site.asked.join()`), kept = () => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-end-sign-ins")).length`);
    let before = await begin({ can: true });
    const early = await asked(); await press("Remove"); await code(); await has(OUT); let said = await text();
    ok(/Your other browsers are signed out too: sign in there again/.test(before) && /What you typed in those stays, and your computers stay connected/.test(before) && /secure your email first/.test(before) && early === "" && /Removed “There”/.test(said) && (await asked()) === "remove o,out a" && (await kept()) === 0 && (await note()) === "", "a browser removed: said before that the others are signed out, and what to secure first; done once it's removed, and nothing is left to do", { before, said, asked: await asked() });
    await press("Close"); await gone();

    await begin({ can: true, say: [FAILED, FAILED, FAILED] }); await press("Remove"); await has(IN);
    await press("Try again"); await P.until(`site.asked.length === 4`, 10000); await has(IN); said = await text();
    ok(/didn't work/.test(said) && !said.includes(OUT), "…signing out fails once it's removed: said just so, with Try again", said);
    await press("Close"); await code(); await has("Files says so until they are signed out"); await press("Close"); await gone();
    const files = await note(); await P.ev(`(localStorage.site = "{}", true)`); await go(idle); await P.until(`!!ui.notice()`, 10000);
    const after = await note(); await P.ev(`(act("Sign them out"), true)`); await has(OUT);
    ok(files === IN && after === IN && (await asked()) === "out a" && (await kept()) === 0, "…over a reload too, at the top of Files, whose button does it", { files, after, asked: await asked() });
    await press("Done"); await gone(); ok((await note()) === "", "…and then nothing is said any more");

    await begin({ can: true, say: [[401, { error: "fresh_auth_required" }], [403, { error: "way_not_ready", ways: ["magic"] }]] }); await press("Remove"); await has("with the code we email you"); said = await text();
    await press("Sign in"); await code(); await has(OUT); ok(/Sign in once more, with the code we email you: only then/.test(said), "…where the last sign-in isn't one that will do: which one will is said, and it goes on after it", said);
    await press("Close"); await gone();

    before = await begin({ can: false }); await press("Remove"); await code(); await has("This site can't end sign-ins from here"); said = await text();
    ok(!/signed out too/.test(before) && !said.includes(OUT) && (await asked()) === "remove o" && (await kept()) === 0, "a site that can't end them: not said before, said after, and not asked", { before, said });
    await press("Close"); await gone();

    await begin({ can: true, no: "stale" }); await press("Remove"); await has("Your browsers changed meanwhile");
    ok((await asked()) === "remove o" && (await kept()) === 0 && (await note()) === "", "a removal that was refused: nobody is signed out for it, now or later", await asked());
    await press("Close"); await gone();

    await begin({ can: true, account: "b" }); await press("Remove"); await has("Another account is signed in");
    ok((await asked()) === "remove o" && (await kept()) === 1, "another account signed in here since: none of its sign-ins ends", await asked());
    await press("Close"); await code(); await has("Files says so"); await press("Close"); await gone();

    // (the page went away between the removal and the rest)
    await P.ev(`(async () => { const k = "sagebrush-end-sign-ins:" + (await keys.id()); localStorage.clear(); localStorage.setItem(k, JSON.stringify({ ids: ["o"], names: ["There"], gone: false })); return true; })()`);
    await go(idle); await new Promise((r) => setTimeout(r, 500)); const not = await note();
    await P.ev(`(localStorage.gone = 1, true)`); await go(idle); await P.until(`!!ui.notice()`, 10000);
    ok(not === "" && (await note()) === IN, "a page closed right after the removal: the next one finds the browser gone and says what is left; and nothing while it's still there", { not, now: await note() });
    await P.ev(`(localStorage.clear(), true)`); await go();
  }
  // ---- after a removal: the relay tokens and keys that the account still has
  {
    let visits = 0;
    const at = (d) => Math.floor(new Date(2026, 11, d, 15).getTime() / 1000), text = () => P.ev(`dlg()?.innerText ?? ""`), asked = () => P.ev(`relay.asked.join()`);
    const T = (id, d, more = {}) => ({ id, label: `Token ${id}`, created: at(d), last_used: null, last_host: null, revoked: null, ...more });
    const RELAY = { tokens: [T("new", 20, { browser: "Firefox on Linux", signed_in: at(18) }), T("old", 3, { last_used: at(5) }), T("off", 21, { revoked: at(22) })], keys: [{ id: "k", label: "Lab key", created: at(12), last_used: null }], asked: [] };
    const TITLE = "Relay tokens and keys", begin = async (relay) => {
      await P.ev(`(localStorage.clear(), true)`);
      await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?relay${++visits}` }); await P.until(`location.search === "?relay${visits}" && window.ready === true`, 10000);
      await P.ev(`(window.relay = ${J(relay)}, ui.mf.view = { state: "idle", pending: 0, conflicts: [] }, void ui.browsers(), true)`);
      await has("These can open your files"); await press("Remove There"); await has("can't open anything new"); await press("Remove"); await has("Make a new recovery code?"); await press("Keep my code");
    };
    const rows = () => P.ev(`[...dlg().querySelectorAll(".rl-row")].map((r) => [r.querySelector("b").textContent, [...r.querySelectorAll(".rl-bad")].some((m) => m.getClientRects().length)])`);
    const since = (v) => P.ev(`(() => { const i = dlg().querySelector("input[type=date]"); i.value = ${J(v)}; i.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    const inRow = (n, l) => P.ev(`(() => { const b = [...[...dlg().querySelectorAll(".rl-row")][${n}].querySelectorAll("button")].find((b) => b.textContent === ${J(l)}); b?.click(); return !!b; })()`);

    await begin(RELAY); await has(TITLE);
    const first = await rows(), said = await text();
    ok(J(first) === J([["Token new", false], ["Lab key", false], ["Token old", false]]) && said.split("We can't tell if it was made since").length === 4 && said.includes("Whoever had “There” may have made one") && !/made since then/i.test(said) && /made Dec 20, 2026 by Firefox on Linux, signed in Dec 18, 2026 ·/.test(said) && said.split("by an unknown browser").length === 3, "a browser removed: the tokens and keys that still work are listed, newest first, and none is marked unasked", [first, said]);
    await since("2026-12-12"); const marked = await rows(), many = await text(); await since("2026-12-13"); const one = await rows(); await since("2026-12-25"); const none = await text(); await since(""); const cleared = await rows();
    ok(J(marked.map(([, m]) => m)) === "[true,true,false]" && many.includes("2 were made since then") && J(one.map(([, m]) => m)) === "[true,false,false]" && none.includes("None was made since then") && J(cleared) === J(first), "…the day it was last there: those made on that day or later are marked, and only those", [marked, one, none, cleared]);
    if (process.env.SHOTS) { await since("2026-12-12"); writeFileSync(join(process.env.SHOTS, "relay-left.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); }
    await inRow(0, "Remove"); const warns = await text(); await inRow(0, "Keep"); const kept = await asked();
    await inRow(0, "Remove"); await inRow(0, "Remove it"); await P.until(`relay.asked.length === 1`, 10000); await inRow(1, "Remove"); await inRow(1, "Remove it"); await P.until(`dlg().innerText.split("Removed").length === 3`, 10000);
    ok(warns.includes("can't be reached through Sagebrush until you connect it again") && warns.includes("won't hear any more that the browser was removed") && warns.includes("browsers remove CODE") && kept === "" && (await asked()) === "tokens/revoke new,keys/remove k", "…each goes by its own road, after a word on what it cuts off; Keep removes nothing", [warns, kept, await asked()]);
    await P.ev(`(relay.say = [[409, { error: "no" }]], true)`); await inRow(2, "Remove"); await inRow(2, "Remove it"); await has("That didn't work"); await P.ev(`(relay.tokens = [], true)`); await inRow(2, "Remove"); await inRow(2, "Remove it"); await P.until(`dlg().innerText.split("Removed").length === 4`, 10000);
    ok(true, "…a refusal is said and can be tried again; one that is gone already counts as removed");
    await press("Done"); await has("Removed “There”"); await press("Close"); await gone();

    await begin({ ...RELAY, say: [[500, {}], [500, {}]] }); await has("couldn't be looked at"); await press("Try again"); await has("Token new"); await press("Done"); await has("Removed “There”"); await press("Close"); await gone();
    ok(true, "…a list that can't be read is said to be so, and read on another try");
    await begin({ ...RELAY, account: "b" }); await has("Another account is signed in"); const theirs = await text(); await press("Go on"); await has("Removed “There”"); await press("Close"); await gone();
    ok(!theirs.includes("Token new"), "…another account signed in here since: its tokens aren't shown", theirs);
    for (const [relay, what] of [[null, "a site without a relay"], [{ ...RELAY, tokens: [], keys: [] }, "none left"], [{ ...RELAY, say: [[403, {}], [403, {}]] }, "a relay closed to this account"]]) {
      await begin(relay); await has("Removed “There”"); ok(!(await text()).includes(TITLE), `…${what}: nothing is asked`); await press("Close"); await gone();
    }

    // (the end of a recovery, whichever browsers stay)
    for (const removed of [["o"], []]) {
      await P.ev(`(window.relay = ${J(RELAY)}, Object.assign(keys, { undecided: async () => true, undecide: async () => {} }), others.length > 1 || others.push({ current: false, at: 1, device: { id: "o", name: "There", kind: "browser" } }), void ui.choose(), true)`);
      await has("no longer have");
      if (removed.length) { await P.ev(`(() => { const t = dlg().querySelector("input[type=checkbox]"); t.checked = true; return true; })()`); await press("Remove the ticked ones"); await has("Make a new recovery code?"); await press("Keep my code"); await has("signed out"); await press("Go on"); } else { await press("I still have all of these"); await has("These can still open your files"); await press("Go on"); }
      await has(TITLE); const q = await text();
      ok(q.includes("Token new") && q.includes("Whoever had a browser of yours"), `in with the recovery code, ${removed.length ? "one removed" : "all kept"}: the tokens and keys are listed too`, q);
      await press("Done");
      await gone();
    }
    // (a lost one that let another in)
    const LET = (n) => `others.splice(1, 9, { current: false, at: 1, device: { id: "lap${n}", name: "Laptop", kind: "browser" } }, { current: false, at: 1, device: { id: "x${n}", name: "Phone", kind: "browser", by: "lap${n}" } })`;
    await P.ev(`(${LET(1)}, void ui.choose(), true)`); await has("let in by “Laptop”"); const tick = (l) => P.ev(`([...dlg().querySelectorAll("input[type=checkbox]")].forEach((t, i) => { t.checked = ${J(l)}[i]; }), true)`);
    await tick([true, false]); await press("Remove the ticked ones"); await has("“Phone” was let in by one that you're removing"); const stays = await P.ev(`others.length`), marks = await P.ev(`[...dlg().querySelectorAll("input[type=checkbox]")].map((t) => t.checked).join()`);
    await tick([true, true]); await press("Remove the ticked ones"); await has("Make a new recovery code?"); await press("Keep my code"); await has("signed out"); await press("Go on"); await has(TITLE); await press("Done"); await gone();
    ok(stays === 3 && marks === "true,false" && (await P.ev(`others.length`)) === 1, "…one that a lost browser let in is marked, and asked about before anything is removed, and isn't ticked by itself", [stays, marks]);
    await P.ev(`(keys.undecided = async () => false, relay.tokens = [], relay.keys = [], ${LET(2)}, void ui.browsers(), true)`); await has("These can open your files"); await press("Remove Laptop"); await has("can't open anything new"); await press("Remove"); await has("Make a new recovery code?"); await press("Keep my code"); await has("Removed “Laptop”"); const left = await text(); await press("Close"); await gone();
    ok(/up to 15 minutes/.test(left) && left.includes("\n“Phone” was let in by it, and can still open your files"), "a browser removed from the list: it may still read for a while, and what it let in is named", left);

    // ---- whom each computer lets in, by its own answer: before the tokens
    const D = (code, name, d, more = {}) => ({ key: "k-" + code, code, name, current: false, added: at(d) * 1000, lastUsed: 0, by: "", whose: "yours", id: null, ...more });
    const AT = { ones: { lab: [D("ME", "Here", 1, { current: true, id: "me" }), D("LAP", "There", 2, { by: "ME", id: "o" }), D("TWO", "Second", 20, { by: "LAP", whose: "other" }), D("OLD", "", 3, { whose: "unnamed" }), D("DSK", "Desk", 4, { by: "ME" })], far: [D("ME", "Here", 1, { current: true, id: "me" })] }, refuses: ["lab"], off: ["home"], says: [] };
    const computers = async (o) => {
      await P.ev(`(localStorage.clear(), true)`);
      await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?at${++visits}` }); await P.until(`location.search === "?at${visits}" && window.ready === true`, 10000);
      await P.ev(`(() => { const H = window.H = ${J({ ...AT, asked: [], ...o })}, codes = {}, L = ["lab", "far", "home"]; window.relay = ${J(RELAY)};
        ui.hosts = { refuses: new Set(), unread: false, suspect: false, sync: async () => {}, names: () => L, addedBy: () => [], knownAt: () => [], cameBy: () => [], recovered: async () => {}, asks: () => [], found: () => [], onChange: () => () => {},
          removed: async (ids) => { for (const h of H.refuses) ui.hosts.refuses.add(h); for (const h of H.refuses) H.ones[h] = H.ones[h].filter((d) => !ids.includes(d.id)); return []; },
          paired: async () => { H.asked.push("list"); return L.map((h) => { const on = !H.off.includes(h) && !!H.ones[h]; for (const d of on ? H.ones[h] : []) codes[h + d.code] = d; return { host: h, name: h, on, refuses: ui.hosts.refuses.has(h), ones: on ? H.ones[h] : [] }; }); },
          codeAt: (h, c) => codes[h + c] ?? null, endAt: async (h, k) => { H.asked.push(h + " " + k); return H.says.shift() ?? "removed"; } };
        ui.mf.view = { state: "idle", pending: 0, conflicts: [] }; return true; })()`);
    };
    const AT_TITLE = "Browsers at your computers", away = async () => { await P.ev(`(void ui.browsers(), true)`); await has("These can open your files"); await press("Remove There"); await has("can't open anything new"); await press("Remove"); await has("Make a new recovery code?"); await press("Keep my code"); };
    const lines = () => P.ev(`[...dlg().querySelectorAll(".rl-row")].map((r) => [r.querySelector("b").textContent, r.querySelectorAll("small")[1].textContent, r.querySelectorAll("button").length])`), did = () => P.ev(`H.asked.join()`);
    await computers(); await away(); await has(AT_TITLE); const theirsAt = await lines(), whole = await text();
    ok(/lab\s+Removed there: this computer answered/.test(whole) && /far\s+This computer hasn't confirmed the removal/.test(whole) && /home\s+Off, or not connected to this page\. It will learn of the removal when it's back online/.test(whole) && whole.split("Removed there").length === 2, "a browser removed: each computer has its own line, and only the one that answered so is said to have let go of it", whole);
    ok(J(theirsAt.map(([n, , b]) => [n, b])) === J([["Second", 1], ["Desk", 1], ["A browser or app without a name", 1], ["Here (this browser)", 0], ["Here (this browser)", 0]]) && /Let in by “There”, which you removed/.test(theirsAt[0][1]) && /We can't tell/.test(theirsAt[1][1]) && !/removed/.test(theirsAt[1][1]) && /never said whose it is\. /.test(theirsAt[2][1]) && /by “There” · TWO/.test(whole) && /by this browser · DSK/.test(whole), "…whom it lets in, newest first, with who let each in: what the removed one let in is marked, by its name, and one that never said whose it is", theirsAt);
    if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "computers-left.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    ok(/Terminals and agents that browser started may still be running there, and what it left for later/.test(whole) && (await P.ev(`[...dlg().querySelectorAll("pre")].slice(-2).map((x) => x.textContent).join("|")`)) === "~/.sagebrush-host/bin/current pause|~/.sagebrush-host/bin/current resume" && !(await P.ev(`[...dlg().querySelectorAll("button")].some((b) => /Stop everything/.test(b.textContent))`)), "…what it started may go on: said, with the computer's own commands, each in a box of its own; nothing is stopped by itself", whole);
    await since("2026-12-04"); const dated = await lines(), counted = await text();
    ok(counted.includes("2 were let in since then") && /Let in since then/.test(dated[1][1]) && !/since/.test(dated[2][1]), "…the day it was last there marks those let in since", dated);
    await inRow(0, "Remove"); await inRow(0, "Keep"); const keptAt = await did(); await P.ev(`(H.says = ["no", "refused", "away"], true)`);
    for (const w of ["has no such browser any more", "This computer refused, and still lets it in", "No answer, so it may still be let in"]) { await inRow(0, "Remove"); await inRow(0, "Remove it"); await has(w); }
    const notYet = (await text()).split("Removed there").length; await inRow(0, "Remove"); await inRow(0, "Remove it"); await P.until(`dlg().innerText.split("Removed there").length === 3`, 10000);
    ok(keptAt === "list,list" && notYet === 2 && (await did()) === "list,list" + ",lab k-TWO".repeat(4), "…Remove ends one there, and it's said to be gone only once that computer answers that it did", [keptAt, notYet, await did()]);
    await press("Done"); await has(TITLE); const day = await P.ev(`dlg().querySelector("input[type=date]").value`), carried = await text(); await press("Done"); await has("Removed “There”"); await press("Close"); await gone();
    ok(day === "2026-12-04" && carried.includes("2 were made since then"), "…then the tokens and keys, by the day that was said already", [day, carried]);
    await computers({ refuses: [], ones: { far: [D("ME", "Here", 1, { current: true, id: "me" }), D("OLD", "", 3, { whose: "unnamed" })] } }); await away(); await has(AT_TITLE); const unsure = await lines(); await press("Done"); await press("Done"); await press("Close"); await gone();
    ok(/so it may be the one you removed/.test(unsure[0][1]), "a computer that hasn't confirmed it, with a browser paired before it said who it is: that may be the one", unsure);
    await computers({ off: ["lab", "far", "home"] }); await away(); await has(AT_TITLE); const allOff = await text(); await press("Done"); await press("Done"); await press("Close"); await gone();
    ok(!allOff.includes("Removed there") && allOff.split("browsers remove CODE").length === 4 && !/last have it/.test(allOff), "no computer can be asked: each is named, with what to run there, and nothing is said to be done", allOff);
    for (const off of [["lab", "far", "home"], ["far", "home"]]) {
      await computers({ off }); await P.ev(`(Object.assign(keys, { undecided: async () => true, undecide: async () => {} }), void ui.choose(), true)`); await has("no longer have"); await press("I still have all of these"); await has("These can still open your files"); await press("Go on"); await has("Your computers"); const hostsSaid = await text(); await press("Go on");
      await has(off.length === 3 ? TITLE : AT_TITLE); const at1 = await text(); if (off.length < 3) { await press("Done"); await has(TITLE); } await press("Done"); await gone();
      ok(/look at “Paired with” in its window/.test(hostsSaid) && !/Removed there|learn of the removal/.test(at1), `in with the recovery code, ${off.length === 3 ? "no computer connected yet: where to look later is said" : "one connected, nobody removed: its browsers are listed, and nothing is said of a removal"}`, [hostsSaid, at1]);
    }
    await P.ev(`(localStorage.clear(), true)`); await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?after` }); await P.until(`location.search === "?after" && window.ready === true`, 10000);
  }
  // ---- a removed browser that may know the code in use: one line, until a new code is made or the person keeps it
  {
    const line = "may know your recovery code, which still works", open = async () => { await P.ev(`(void ui.browsers(), true)`); await has("These can open your files"); return P.ev(`dlg().innerText`); };
    const shut = async () => { await press("Close"); await gone(); };
    const none = await open(); await shut();
    await P.ev(`(window.away = [{ id: "x1", name: "Old laptop" }], true)`);
    const one = await open(); await shut();
    const again = await open(); await press("Keep my code");
    await P.until(`dlg() && !dlg().innerText.includes(${J(line)}) && dlg().innerText.includes("These can open your files")`, 10000); await shut();
    const kept = await open(); await shut();
    await P.ev(`(window.away.push({ id: "x2", name: "Tablet" }), true)`);
    const next = await open(); await press("Make a new code");
    await P.until(`dlg() && !dlg().innerText.includes("These can open your files")`, 10000);
    const made = await P.ev(`dlg().innerText`);
    ok(!none.includes(line) && [one, again].every((t) => t.includes("You removed “Old laptop”. Whoever has it " + line)) && !kept.includes(line) && next.includes("You removed “Tablet”. Whoever has it " + line) && made.includes("NEW-CODE-1"),
      "a removed browser that may know the code in use: said among the browsers until the person keeps the code, and again for another one; Make a new code begins one", { made, one, kept, next });
    await P.ev(`(window.away = [], true)`); await press("Cancel"); await gone();
  }
  ok(await P.ev(`!Object.values(ui).some((v) => v?.el)`), "a dialog that is gone isn't kept, nor what was typed in it");

  // ---- the files to copy: Cancel while one is read
  const files = `Array.from({ length: 3 }, (_, i) => ({ name: "f" + i, type: "file", size: 2, mtime_ms: 1 }))`;
  const list = async (what) => {
    await P.ev(`(drive = { "": ${what} }, act("I have none"), true)`);
    await has("Save a copy of these files");
    await press("Save a copy of these files");
    await has("f0");
  };
  for (const how of ["Save f1", "Save all"]) {
    await list(files);
    await P.ev(`(hold = {}, hold.over = new Promise((r) => { hold.end = r; }), reads = 0, saves.length = 0, true)`);
    await press(how);
    await P.until(`reads === 1`, 10000);
    await press("Cancel");
    await gone();
    await P.ev(`(hold.end(), hold = null, new Promise((r) => setTimeout(() => r(true), 300)))`);
    const r = await P.ev(`({ reads, saves })`);
    ok(r.reads === 1 && r.saves.length === 0, `${how}, then Cancel while a file is read: nothing more is read, and nothing saved`, r);
  }

  // ---- more files than one .zip takes, in one folder
  await list(`Array.from({ length: 20_001 }, (_, i) => ({ name: "f" + i, type: "file", size: 2, mtime_ms: 1 }))`);
  const rows = () => P.ev(`dlg().querySelectorAll(".mfk-row").length`);
  const first = [await rows()];
  await press("Show more (19");
  first.push(await rows());
  await P.ev(`(() => { const i = dlg().querySelector("input"); i.value = "F20000"; i.dispatchEvent(new Event("input")); saves.length = 0; return true; })()`);
  first.push(await rows());
  await press("Save f20000");
  await has("Saved.");
  const one = await P.ev(`[...saves]`);
  await press("Save all");
  await has("too much to save at once");
  ok(J(first) === "[200,400,1]" && J(one) === J([6, "f20000"]) && (await P.ev(`saves.length`)) === 2, "20,001 files: more of them shown by a button, any found by its name and saved; Save all says that it's too much at once", { first, one });
  await press("Close");
  await gone();

  // ---- a sign-out that leaves the copies here, "Forget this browser too" ticked: forgotten only once that's said again
  for (const [why, words] of [["missing", /missing or damaged in Cloud.*may be needed to repair your files/s], ["asked", /couldn't be asked/], ["page", /Reload the page and try again/], ["closed", /can't open your files in Cloud(?!.*can still open).*wasn't forgotten either.*Its keys stay here/s]]) for (const both of [false, true]) {
    await P.ev(`(window.forgets = 0, ui.keys.forget = async () => { window.forgets++; }, ui.forgets = async () => true, ui.mf.clear = async () => ({ done: false, wiped: 0, kept: 2, open: [], why: ${J(why)} }), window.outs = ui.signOut(0), true)`);
    await has("Forget this browser too"); await P.ev(`(dlg().querySelector("input[type=checkbox]").checked = true, true)`); await press("Sign out");
    await has("Sign out all the same");
    const told = await P.ev(`dlg().innerText`), before = await P.ev(`forgets`);
    await press(both ? "Forget it and sign out" : "Sign out all the same");
    ok(words.test(told) && before === 0 && (await P.ev(`outs`)) === true && (await P.ev(`forgets`)) === (both ? 1 : 0), `a sign-out that keeps the copies (${why}): this browser isn't forgotten ${both ? "until that's said again" : "unless that's said again"}`, { told, before });
    await gone();
  }
  // ---- a sign-out that leaves a file whose name is too long to go through Trash
  for (const trash of [["/a long name.txt"], []]) {
    await P.ev(`(ui.mf.clear = async () => ({ done: true, wiped: 2, kept: 1, open: [], long: ["/a long name.txt"], trash: ${J(trash)} }), window.outs = ui.signOut(0), true)`);
    await has("Sign out?"); await press("Sign out");
    await has("too long to delete here"); const told = await P.ev(`dlg()?.innerText`);
    ok(/This file stays/.test(told) && /a long name\.txt/.test(told) && /Rename it.* and try again/.test(told) && /empty Trash/.test(told) === !!trash.length, `a sign-out that leaves a file whose name is too long: said, with its name, and ${trash.length ? "that emptying Trash helps" : "nothing of Trash, where that isn't why"}`, told);
    await press("Sign out"); ok((await P.ev(`outs`)) === true, "…and signed out all the same"); await gone();
  }
  // ---- an account with files in the notebook page's sync, which can't set My files up yet
  {
    const r = await P.ev(`(async () => {
      const no = async () => { throw Object.assign(new Error("no"), { code: "plaintext_log", status: 404 }); }, mk = (held) => new DriveKeys({ account: "a", core: {}, client: {}, chunk: async () => ({ DeviceKeys: { load: held ? no : async () => null, standing: async () => "none", create: no } }) });
      const need = [await mk(true).need(), await mk(false).need()], was = ui.mf.view, tell = [];
      window.earlier = new KeysUI({ view: { state: "locked", need: "earlier", pending: 0 }, onChange: (f) => tell.push(f), unlock: async () => true, lookOther: async () => { window.looked = true; return null; } }, mk(true));
      for (const f of tell) f({ state: "locked", need: "earlier", pending: 0 });
      await new Promise((r) => setTimeout(r, 300));
      return { need, notice: earlier.notice(), asked: !!dlg() };
    })()`);
    ok(J(r.need) === '["earlier","setup"]' && /still there, and nothing changes for them/.test(r.notice.text) && r.notice.acts.length === 0 && !r.asked, "an account with files in the notebook page's sync: said at the top of Files, with nothing to press, and nothing asked", r);
    for (const [what, how] of [["Set up, in a page that didn't know yet", "setUp"], ["Use My files here", "useHere"]]) {
      await P.ev(`(window.looked = false, void earlier.${how}(), true)`);
      await has("still there, and nothing changes for them");
      const said = await P.ev(`({ text: dlg().innerText, looked })`);
      ok(/can't be set up for this account yet/.test(said.text) && !said.looked, what + ": the same words, and nothing else", said);
      await press("Close");
      await gone();
    }
    await P.ev(`(earlier.stop?.(), true)`);
  }

  // ---- this browser counts as removed only where its own reading of the key chain found that; else it's asked to be approved, or nothing is said
  {
    const is = await P.ev(`(async () => { const out = {}, no = (code, more = {}) => async () => { throw Object.assign(new Error(code), { code, ...more }); };
      for (const [k, load, standing] of [["removed", no("no_device", { removed: true, device: "d" }), "one"], ["not in it", no("no_device", { removed: false, device: "d" }), "one"], ["no word on it", no("no_device"), "one"], ["begun anew", async () => null, "one"], ["refused", no("server", { status: 403 }), "one"], ["sign-in refused", no("sign_in", { status: 401 }), "one"]])
        out[k] = await new DriveKeys({ account: "a", core: {}, client: {}, chunk: async () => ({ DeviceKeys: { load, standing: async () => standing } }) }).need().catch(() => "error");
      return out; })()`);
    const by = await P.ev(`(async () => { const out = []; for (const older of [true, false, undefined]) { const k = new DriveKeys({ account: "a", core: {}, client: {}, chunk: async () => ({ DeviceKeys: { load: async () => { throw Object.assign(new Error("no_device"), { code: "no_device", removed: true, device: "d", older }); }, standing: async () => "one" } }) }); await k.need(); out.push(k.byOlder); } return out; })()`);
    ok(J(by) === J([true, false, false]), "…and whether by one that had been there for a while: only where the key chain's reader says so", by);
    ok(is.removed === "removed" && Object.entries(is).every(([k, v]) => k === "removed" || v !== "removed"), "removed: only as the key chain says it of this very browser; not where it's missing there, the chain was begun anew, or the site refuses", is);
  }

  // ---- the recovery kit
  {
    const kit = (o) => P.ev(`new DOMParser().parseFromString(sheetPage(${J({ code: "ab-cd", site: "a.site", account: "me@x.org", date: "today", ...o })}), "text/html").body.innerText.replace(/\\s+/g, " ")`);
    const mail = await kit({ mail: true }), own = await kit({ mail: false }), odd = await kit({ mail: true, account: "<b>x</b>" });
    ok(["ab-cd", "a.site", "today", "me@x.org"].every((x) => mail.includes(x) && own.includes(x)) && /two things to open your files: this code, and access to your email \(me@x\.org\)\. Be sure you can read that mail without this computer\./.test(mail) && /Without both, nobody can get your files back then, not even us\. So it is too if that mail account is gone\./.test(mail), "the recovery kit: the code, the site, the date, who signs in, and that it takes their email too", mail);
    ok(/this code, and your sign-in \(me@x\.org\)/.test(own) && !/mail/.test(own.replace("me@x.org", "")) && odd.includes("<b>x</b>"), "…on somebody's own site: their sign-in there; a name is only text", [own, odd]);
    ok([mail, own].every((x) => /“Approve this browser”, then “Use my recovery code”\.\s*Type the code\. If the page refuses it, load the page again and type it once more\.\s*The code goes on working after you use it\. This kit is good until you make a new code\./.test(x)), "…its steps, and that it's still good after them", mail);
  }

  // ---- a new recovery code put in use, and the files' key not stored for its epoch yet
  for (const [why, then] of [["failed", "Finish"], ["sign_in", "Finish"], ["unseen", "Done"]]) {
    await P.ev(`(async () => {
      ui.mf.view = { state: "idle", pending: 0, conflicts: [] }; await keys.finish(); keys.codeSaved = async () => {}; ui.showCode = async () => true;
      Object.assign(keys.current, { ofCode: true, recoveryCode: () => ({ status: async () => null, begin: async () => "a code", finish: async () => [], drop: async () => "none" }) });
      window.seal = { left: 0 }; void ui.newCode(); return true;
    })()`);
    await has("Get a new code"); await P.ev(`(window.seal = { left: 1, why: ${J(why)} }, true)`); await press("Get a new code");
    if (why === "sign_in") { await has("Sign in again first"); await press("Cancel"); }
    await has("Your new code works"); const half = await P.ev(`({ text: dlg().innerText, buttons: [...dlg().querySelectorAll("button")].map((b) => b.textContent), files: ui.notice()?.text })`);
    ok(/The old one isn't fully out of use yet: Files says when it is\./.test(half.text) && !/opens nothing/.test(half.text) && half.buttons.includes("Finish") === (then === "Finish") && /replacing your recovery code/i.test(half.files ?? ""), `a new code, and what it opens isn't sealed for it yet (${why}): the old one isn't said to be dead, and Files says that it isn't finished`, half);
    if (then === "Finish") { await P.ev(`(window.seal = { left: 0 }, true)`); await press("Finish"); await has("The old one opens nothing any more"); ok(!(await P.ev(`dlg().innerText`)).includes("isn't fully"), "…Finish does it, and then it is said"); }
    await press("Done"); await gone();
  }
  // (a try that began before the new code, and ends after it, knows nothing of it)
  await P.ev(`(async () => {
    window.seal = { left: 0 }; await keys.finish(); void ui.newCode(); return true;
  })()`);
  await has("Get a new code");
  await P.ev(`(async () => {
    window.slow = Promise.withResolvers(); slow.over = slow.promise; void keys.finish(); await new Promise((r) => setTimeout(r, 50));
    window.seal = { left: 1, why: "failed" }; KEYS_UI.slowMs = 300; return true;
  })()`);
  await press("Get a new code"); await has("Putting it in use");
  await has("it's still being tried"); const waits = await P.ev(`dlg().innerText`);
  ok(/Putting it in use…\s*This takes longer than usual\. Keep this page open: it's still being tried\. If nothing changes, load the page again and look whether it was done\./.test(waits), "what takes long: said, that it's still being tried, and what the person can do", waits);
  await P.ev(`(KEYS_UI.slowMs = 20000, slow.resolve(), window.slow = null, true)`); await has("Your new code works");
  ok(/isn't fully out of use yet/.test(await P.ev(`dlg().innerText`)), "a try that began before the new code was put in use doesn't count for it: the old code isn't said to be dead", await P.ev(`dlg().innerText`));
  await press("Done"); await gone();
  await P.ev(`(async () => { window.seal = { left: 0 }; await keys.finish(); Object.assign(keys.current, { ofCode: false }); ui.mf.view = { state: "locked", need: "unseen", pending: 0, conflicts: [] }; return true; })()`);

  // ---- a change of keys that isn't finished, and what waits for it
  {
    const at = (view, seal, ofCode = false) => P.ev(`(async () => { ui.mf.view = ${J({ state: "error", pending: 2, conflicts: [], ...view })}; Object.assign(keys.current, { ofCode: ${ofCode} }); window.seal = ${J(seal)}; await keys.finish(); return ui.notice()?.text ?? null; })()`);
    const day = 86400000, now = Date.now(), long = new Date(now - 3 * day).toLocaleDateString("en-US", { month: "short", day: "numeric" });
    for (const [seal, ofCode] of [[{ left: 1, why: "sign_in" }, false], [{ left: 1, why: "failed" }, false], [{ left: 1, why: "failed" }, true]]) {
      const goes = await at({ state: "saved", pending: 0 }, seal, ofCode), waits = await at({ waits: now - 3600000 }, seal, ofCode), days = await at({ waits: now - 3 * day }, seal, ofCode);
      ok(!/only here|since/.test(goes) && waits === goes + " Until then, what you change is only here." && days === waits + ` Nothing has been saved in Cloud since ${long}.`, `not finished (${seal.why}${ofCode ? ", a new code" : ""}): said that changes wait only where they do, and since when after a day`, [goes, waits, days]);
    }
    await P.ev(`(window.notes = { otherKey: true, removed: ["a.txt"] }, ui.mf.keyNotes = () => notes, ui.mf.readKeyNotes = () => { notes = { otherKey: notes.otherKey && false, removed: notes.seen ? [] : notes.removed, seen: true }; }, true)`);
    const one = await at({ state: "saved", pending: 0 }, { left: 0 });
    const two = await P.ev(`(ui.notice().acts[0].run(), ui.notice().text)`), three = await P.ev(`(notes = { otherKey: false, removed: ["1", "2", "3", "4", "5", "6", "7"] }, ui.notice().text)`), none = await P.ev(`(notes = { otherKey: false, removed: [] }, ui.notice()?.key?.startsWith("wereremoved") ?? false)`);
    ok(/had another key/.test(one) && /Nothing was deleted/.test(one), "another key than the other browsers had: said", one);
    ok(/another browser removed “a\.txt”.*put it back from Trash/.test(two) && /removed 7 files: “1”.*“5”.* 2 more/.test(three) && !none, "files removed just before the new key: named, five of many; and gone once read", [two, three, none]);
    // (the removal's own words, with the switch and without)
    for (const on of [false, true]) {
      await P.ev(`(async () => { const its = keys.chunk, c = await keys.chunk(); keys.chunk = async () => ({ ...c, TURNS: { on: ${on} } }); window.box = { name: () => {}, ask: async (x) => { window.asked = x.map((y) => y.textContent).join(" "); return "Keep it"; } }; await ui.remove(box, keys.current, { id: "x", name: "Laptop" }); keys.chunk = its; return true; })()`);
      const names = await P.ev(`!!ui.hosts?.names().length`), words = await P.ev(`asked`);
      ok(/files already on that device stay there/.test(words) && /Once it hears of this, it no longer shows what was typed there for your computers, in chats or files, and isn't sent or saved yet\. That text may still be on that device\./.test(words) === names && /What it could open before, it may still be able to open/.test(words) && /What you save in My files from now on it can't read/.test(words) === on, `removing a browser: ${on ? "both halves are said" : "nothing is promised of a new key"}`, words);
    }
    await P.ev(`(delete ui.mf.keyNotes, delete ui.mf.readKeyNotes, ui.mf.view = { state: "locked", need: "unseen", pending: 0, conflicts: [] }, true)`);
  }

  // ---- …and where this browser couldn't be forgotten either: both are said, with the files' names
  for (const [what, r, words] of [["a name too long", { open: [], long: ["/a long name.txt"], trash: [] }, /too long to delete here.*a long name\.txt/s], ["still open in a tab", { open: ["/open.txt"] }, /still open in a tab.*open\.txt/s],
    ["one of each", { open: ["/open.txt"], long: ["/a long name.txt"], trash: [] }, /still open in a tab.*open\.txt.*too long to delete here.*a long name\.txt/s]]) {
    await P.ev(`(ui.keys.forget = async () => { throw new Error("no"); }, ui.forgets = async () => true, ui.mf.clear = async () => (${J({ done: true, wiped: 2, kept: 1, ...r })}), window.outs = ui.signOut(0), true)`);
    await has("Forget this browser too"); await P.ev(`(dlg().querySelector("input[type=checkbox]").checked = true, true)`); await press("Sign out");
    await has("Sign out all the same"); const told = await P.ev(`dlg()?.innerText`);
    ok(/it wasn't forgotten/.test(told) && words.test(told), `a sign-out that leaves a file (${what}) and can't forget this browser: both are said, with the file's name`, told);
    await press("Sign out all the same"); ok((await P.ev(`outs`)) === true, "…and signed out all the same"); await gone();
  }
  // ---- …and where it was forgotten, the question about the files that stay says what staying means; where it wasn't asked for, not
  for (const on of [true, false]) {
    await P.ev(`(ui.forgotten = false, ui.keys.forget = async () => {}, ui.forgets = async () => true, ui.mf.clear = async () => (${J({ done: true, wiped: 2, kept: 1, open: ["/open.txt"] })}), window.outs = ui.signOut(0), true)`);
    await has("Forget this browser too"); await P.ev(`(dlg().querySelector("input[type=checkbox]").checked = ${on}, true)`); await press("Sign out");
    await has("still open in a tab"); const told = await P.ev(`dlg()?.innerText`);
    ok(/This browser was forgotten already: if you stay, it has to be approved again\./.test(told) === on && (await P.ev(`ui.forgotten`)) === on, `a file still open, this browser ${on ? "forgotten: staying needs an approval, and that is said" : "not forgotten: nothing of an approval"}`, told);
    await press("Sign out"); ok((await P.ev(`outs`)) === true, "…and signed out"); await gone();
  }
  // ---- a browser that came in with the recovery code, locked out: stopped halfway, then finished, its last step later
  {
    await P.ev(`(async () => {
      window.shown = []; window.tries = []; window.still = null; window.no = Object.assign(new Error("x"), { code: "unconfirmed" });
      others[1].device.code = true; others[1].device.by = null;
      ui.mf.view = { state: "idle", pending: 0, conflicts: [] }; ui.showCode = async (b, code) => { shown.push(code); return false; }; window.seal = { left: 0 }; await keys.finish();
      Object.assign(keys.current, { ofCode: true, recoveryUnconfirmed: true, chain: async () => {}, letInBy: (id) => [others[1].device, { id: "t", name: "Third" }], lockedOut: async () => still, leaveLockOut: async () => { still = null; },
        lockOut: async (x) => { tries.push(x.id); if (no) throw no; still = null; window.seal = { left: 1, why: "failed" }; return { code: "the new code", removed: ["o", "t"], confirm: async () => {} }; } });
      window.was = no; window.no = Object.assign(new Error("x"), { code: "code_replaced" });
      // (the answer that the words wait for takes a while: until then the box doesn't have its new title either)
      window.fetch0 ??= window.fetch; window.fetch = (u, o) => (String(u) === "/api/share/me" ? new Promise((r) => setTimeout(r, 300)).then(() => fetch0(u, o)) : fetch0(u, o));
      void ui.browsers(); return true;
    })()`);
    await has("These can open your files"); await press("Remove There"); await has("It came in with your recovery code"); await press("Lock it out"); await has("isn't locked out");
    const held = await P.ev(`({ text: dlg().innerText, shown: shown.length, files: ui.notice()?.text ?? "" })`); await press("Close"); await gone();
    ok(/came in with a recovery code that has been replaced since/.test(held.text) && /Nothing was changed/.test(held.text) && held.shown === 0 && !/Locking out/.test(held.files), "a browser that may not lock that one out: why is said, and that nothing was changed", held);
    ok(/somebody has one of your browsers\. Change the password/.test(held.text) && !/Google/.test(held.text) && !/Sign out everywhere/.test(held.text), "…and what to do then, where the site has no Sign out everywhere, and how the person signs in isn't known", held.text);
    // (some keys can't go along with it: the same question as with any removal, and nothing is changed before the person's word)
    const along = await P.ev(`(async () => {
      const calls = [], outs = [], lock = keys.current.lockOut, till = async (f) => { for (let i = 0; i < 100 && !f(dlg()?.innerText ?? ""); i++) await new Promise((r) => setTimeout(r, 50)); return dlg()?.innerText ?? ""; };
      window.sent = async (id, o) => { calls.push([id, !!o?.anyway]); throw Object.assign(new Error("x"), o?.anyway ? { code: "cancelled" } : { code: "keys_left", own: true, folders: 1 }); };
      keys.current.lockOut = async (x, remove) => { await remove(x.id); };
      for (const l of ["Not now", "Try again", "Remove it now anyway"]) {
        if (l !== "Remove it now anyway") { void ui.browsers(); await till((t) => t.includes("These can open your files")); press("Remove There"); await till((t) => t.includes("It came in with your recovery code")); press("Lock it out"); }
        outs.push(await till((t) => t.includes("isn't removed yet"))); const n = calls.length; press(l);
        if (l === "Not now") { await till((t) => !t.includes("isn't removed yet")); if (dlg()) press("Close"); await till((t) => !t); outs.push(ui.notice()?.text ?? ""); }
        else for (let i = 0; i < 100 && calls.length === n; i++) await new Promise((r) => setTimeout(r, 50));
      }
      const end = await till((t) => t.includes("isn't locked out")); press("Close"); await till((t) => !t); delete window.sent; keys.current.lockOut = lock; return { calls, outs, end, shown: shown.length };
    })()`); await gone();
    ok(J(along.calls) === '[["o",false],["o",false],["o",false],["o",true]]' && [0, 2, 3].every((i) => /“There” isn't removed yet[^]*Nothing was changed, and your recovery code works as before: the keys of My files and one folder/.test(along.outs[i])) && !/Locking out/.test(along.outs[1]) && /Nothing was changed: “There” can still open your files, and the old recovery code still works/.test(along.end) && along.shown === 0, "Lock it out, where some keys can't go along: it asks as any removal does; Not now leaves all as it is, and only by the person's word it goes on without them", along);
    const by = {};
    for (const how of ["google", "password", "magic"]) {
      await P.ev(`(window.fetch0 ??= window.fetch, window.fetch = (u, o) => String(u) === "/api/share/me" ? Promise.resolve(new Response(JSON.stringify({ signed_in_with: ${J(how)} }))) : fetch0(u, o), void ui.flow("Remove", async () => { throw Object.assign(new Error("x"), { code: "code_replaced" }); }), true)`);
      await has("can't sign in again"); by[how] = await P.ev(`({ text: dlg().innerText, link: dlg().querySelector("a")?.href ?? null })`); await press("Close"); await gone();
    }
    await P.ev(`(window.fetch = fetch0, true)`);
    ok(/Change your password at Google, so/.test(by.google.text) && /myaccount\.google/.test(by.google.link) && [by.password, by.magic].every((x) => !/Google/.test(x.text) && x.link === null) && /your Sagebrush password/.test(by.password.text) && /your email account/.test(by.magic.text), "…it names the way this person signs in, and Google only where it's that", by);
    await P.ev(`(window.__sbEverywhere = () => { window.went = !dlg(); }, void ui.flow("Remove", async () => { throw Object.assign(new Error("x"), { code: "code_replaced" }); }), true)`);
    await has("Sign out everywhere, and change the password"); await press("Sign out everywhere…"); await P.until(`window.went !== undefined`, 10000);
    ok((await P.ev(`went`)) === true, "…any change refused for that says it, with Sign out everywhere where there is one: in its own window, once this one is gone"); await P.ev(`(delete window.__sbEverywhere, true)`);
    await P.ev(`(tries.length = 0, no = was, still = { id: "o", name: "There", left: ["Third"], code: true }, void ui.browsers(), true)`);
    await has("These can open your files"); await press("Remove There"); await has("It came in with your recovery code");
    const asks = await P.ev(`dlg().innerText`); await press("Lock it out"); await has("Not finished yet");
    const half = await P.ev(`({ text: dlg().innerText, shown: shown.length })`); await press("Close"); await gone();
    const files = await P.ev(`ui.notice()`);
    ok(/It let in “Third”/.test(asks) && /Only remove it/.test(asks) && /you get a new recovery code/.test(asks), "Remove, for a browser that came in with the recovery code: what it let in is said, and Lock it out offered", asks);
    ok(/“Third” can still open your files, and the old recovery code still works/.test(half.text) && half.shown === 0 && /Locking out “There” isn't finished: “Third” can still open/.test(files?.text), "stopped halfway: which half is said, there and in Files", { half, files });
    await P.ev(`(no = null, act("Finish"), true)`); await has("isn't fully out of use yet");
    const late = await P.ev(`({ text: dlg().innerText, shown, tries })`);
    ok(J([late.shown, late.tries]) === '[["the new code"],["o","o"]]' && /“There” is removed, and your new code works/.test(late.text) && !/opens nothing/.test(late.text) && /haven't saved your new recovery code/.test(late.text), "Finish goes on with the same one, and shows the new code; the old one isn't said to be dead before it is", late);
    await P.ev(`(window.seal = { left: 0 }, true)`); await press("Finish"); await has("The old recovery code opens nothing");
    ok(/Your other browsers are signed out too/.test(asks) && (await P.ev(`dlg().innerText`)).includes("Your other browsers are signed out.") && (await P.ev(`site.asked.at(-1)`)) === "out a", "…and with it the account's other sign-ins, which was said before", await P.ev(`site.asked`));
    await press("Done"); await gone();
    ok((await P.ev(`shown.length`)) === 1 && !/Locking out/.test((await P.ev(`ui.notice()?.text`)) ?? ""), "…Finish does the last step, and nothing more is said of it");
    await P.ev(`(() => { delete others[1].device.code; delete others[1].device.by; Object.assign(keys.current, { ofCode: false, recoveryUnconfirmed: undefined, letInBy: () => [], lockedOut: async () => null }); ui.mf.view = { state: "locked", need: "unseen", pending: 0, conflicts: [] }; return true; })()`);
  }
  // ---- a sign-out while something begun here may still finish
  const out = await P.ev(`(async () => {
    const asks = [], go = (begun) => { globalThis.__sbAccountHooks = { signOut: () => null, unsent: async () => 0, begun: async () => begun }; return signOutGuard(); };
    window.confirm = (t) => { asks.push(t); return false; };
    return { yes: await go(true), no: await go(false), asks };
  })()`);
  ok(out.yes === false && out.no === true && out.asks.length === 1 && /begun here, may still finish/.test(out.asks[0]), "a sign-out where My files isn't open says that what was begun here may still finish, and only then", out);

  // ---- a sign-out that deletes the copies, but for files with something typed that isn't in them
  for (const [open, typed, want] of [[[], ["/paper.tex"], ["This file stays in this browser: what was last typed in it isn't saved in it yet. Once you're signed in here again, open it to go on.", "paper.tex"]],
    [["/Plan.board.json"], ["/paper.tex"], ["This file is still open in a tab. What was typed there last and isn't saved yet is deleted.", "click outside the note", "Plan", "paper.tex"]], [["/Plan.board.json"], [], ["isn't saved yet is deleted"]], [[], [], null]]) {
    await P.ev(`(mf.clear = async () => ({ done: true, wiped: 1, kept: 1, open: ${J(open)}, typed: ${J(typed)} }), window.end = null, void ui.signOut(0).then((x) => { window.end = x; }), true)`); await has("Sign out?"); await press("Sign out");
    if (want) {
      await has("isn't saved"); const t = await P.ev(`dlg().innerText`);
      ok(want.every((w) => t.includes(w)) && (typed.length > 0 || !/stays? in this browser/.test(t)), `a sign-out with ${open.length} open and ${typed.length} closed: each named, and what becomes of its last words`, t);
      await press("Sign out");
    }
    await P.until(`window.end === true`, 5000).catch(() => {});
    ok((await P.ev(`window.end`)) === true, `…and it goes on to sign out${want ? "" : ": with nothing of the kind, nothing is asked"}`);
    await gone();
  }

  // ---- a key that can't be read
  {
    await P.ev(`(localStorage.clear(), true)`); await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?lost` });
    await P.until(`window.ready === true && location.search === "?lost"`, 10000);
    await P.ev(`(() => { window.did = []; window.can = false; const lost = { device: "me" };
      window.DK = { load: async () => { if (!did.includes("forgot")) throw Object.assign(new Error("lost"), { code: "key_lost", lost }); return did.includes("added") ? device : null; }, standing: async () => "exists", canBe: async () => { did.push("can"); return can; },
        enroll: async () => ({ code: async () => "123456", confirmCode() { did.push("confirmed"); }, approved: async () => {}, finish: async () => { did.push("added"); return device; }, cancel: async () => {} }),
        create: async () => ({ keys: { ...device, boxed: did.includes("box") }, recoveryCode: "aaaa-bbbb", confirm: async () => {} }) };
      keys.chunk = async () => ({ DeviceKeys: DK, sealAgain: async () => ({ left: 0 }), forgetLost: async (a, l) => { did.push(l === lost ? "forgot" : "another"); return true; } });
      keys.undecide = async () => {}; mf.unlock = async () => { mf.view.need = (await keys.need()) ?? undefined; return !mf.view.need; };
      return mf.unlock(); })()`);
    const notice = await P.ev(`ui.notice().text`), asks = async () => { await P.ev(`(act("What now?"), true)`); await has("Your files here stay"); return P.ev(`dlg().innerText`); };
    const never = await asks(), noButton = await P.ev(`[...dlg().querySelectorAll("button")].map((b) => b.textContent)`);
    await press("Close"); await gone();
    ok(/can't read its key for your files, so nothing is synced in this tab\. Every file here is kept/.test(notice) && /can't be added again here/.test(never) && J(noButton) === J(["Close"]) && J(await P.ev(`did`)) === J(["can"]), "a key that can't be read, where another couldn't be kept: that is said, and nothing is forgotten", [notice, never, noButton]);
    await P.ev(`can = true`);
    const words = await asks();
    await press("Cancel"); await gone();
    const kept = await P.ev(`did.includes("forgot")`);
    // (found good while the question is open: a look that comes then, and one that was asked before and answers after it)
    const good = [];
    for (const late of [false, true]) {
      await asks();
      await P.ev(`(async () => { const load = (window.lostLoad = DK.load); let end; if (${late}) { const held = new Promise((r) => (end = r)); let n = 0; DK.load = () => (n++ ? Promise.resolve(device) : held.then(load)); const first = keys.need(); while (!n) await new Promise((r) => setTimeout(r, 5)); await keys.need(); end(); await first; } else { DK.load = async () => device; await keys.need(); } DK.load = async () => device; return true; })()`);
      await press("Forget the key"); await has("can read its key again"); await press("Close"); await gone();
      good.push(await P.ev(`did.includes("forgot")`));
      await P.ev(`DK.load = lostLoad, mf.unlock().then(() => true)`);
    }
    ok(J(good) === J([false, false]), "…a key found good while the question is open isn't forgotten, and that is said", good);
    await asks(); await press("Forget the key"); await has("123 456").catch(() => has("They match"));
    const forgot = await P.ev(`did.filter((x) => x === "forgot").length`);
    await press("They match"); await has("Its old entry is still in the list");
    await press("Show the list"); await has("These can open your files");
    ok(/changes not yet sent are kept/.test(words) && /you need another browser that opens your files, or your recovery code\./.test(words) && /remove this browser's old entry/.test(words) && !kept && forgot === 1, "…else it's told first, and forgotten only at the person's word; approved again, its old entry is offered to be removed", [words, kept, forgot]);
    await press("Close"); await gone();
    const sheet = async (box) => { await P.ev(`(did = ${J(box ? ["box"] : [])}, void ui.setUp(), true)`); await has("you need two things to open your files"); const t = await P.ev(`dlg().innerText`); await press("Later"); await gone(); return /only browser that can open your files so far/.test(t); };
    ok((await sheet(true)) && !(await sheet(false)), "the first browser's sheet says that it's the only one, where its key is in a box");
  }

  // ---- two tabs of an iPhone's browser, the account's only one, which doesn't know whether the code was saved
  const Q = await B.tab();
  for (const T of [P, Q]) {
    await T.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?phone` });
    await T.until(`window.ready === true && location.search === "?phone"`, 10000);
    // (asked already, this visit)
    await T.ev(`(async () => { localStorage.phone = 1; sessionStorage.setItem("sagebrush-myfiles-asked:safe", "1"); Object.defineProperty(navigator, "userAgent", { value: "iPhone" }); await keys.need(); return true; })()`);
  }
  const both = async () => [await P.ev(`ui.unsafe()`), await Q.ev(`ui.unsafe()`)], unsaid = await both();
  await Q.ev(`(window.told = 0, new BroadcastChannel("sagebrush-myfiles-code").onmessage = () => { told++; }, true)`);
  // (as after "I have my code", and its last characters typed)
  await P.ev(`(() => { const d = keys.current; void ui.saved(d, async () => { d.recoverySaved = true; await codeKept(true); localStorage.saved = 1; await new Promise((r) => (window.goSaved = r)); }); return true; })()`);
  await Q.until(`!!localStorage.saved`, 10000);
  await new Promise((r) => setTimeout(r, 300)); const early = await Q.ev(`told`); // (nobody is told before it's kept)
  await P.ev(`(goSaved(), true)`);
  await Q.until(`ui.unsafe() === null`, 15000).catch(() => {});
  const said = await both();
  ok(early === 0 && J([unsaid, said]) === J([["check", "check"], [null, null]]), "the code found to be saved in one tab: another one of this browser knows at once, without being looked at", [unsaid, said, early]);
  ok([...P.errors, ...Q.errors].length === 0, "no page exceptions", [...P.errors, ...Q.errors].slice(0, 3));
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  server.close();
}
console.log(failures ? `my-files-keys-ui: ${failures} of ${count} failed` : `my-files-keys-ui: all ${count} passed`);
process.exit(failures ? 1 : 0);
