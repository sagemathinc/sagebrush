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
//   - an account with files in the notebook page's sync isn't offered My files, and is told why;
//   - a new recovery code, or a browser locked out, isn't said to be finished before the files' key is sealed for it;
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
writeFileSync(entry, [["KeysUI", "my-files-keys-ui.ts"], ["clearsItself", "my-files-keys-ui.ts"], ["DriveKeys", "my-files-keys.ts"], ["signOutGuard", "account.ts"]].map(([n, f]) => `export { ${n} } from ${J(join(here, f))};`).join("\n"));
const js = execFileSync("bun", ["build", entry, "--format", "esm", "--target", "browser"], { encoding: "utf8", maxBuffer: 64 << 20 });
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.saves = []; URL.createObjectURL = (b) => { saves.push(b.size); return "blob:x"; }; URL.revokeObjectURL = () => {};
HTMLAnchorElement.prototype.click = function () { saves.push(this.download); };
/** what a removal has left to do, as the server would say; the drive's files by folder; and its reads, held while \`hold\` is one */
window.seal = { left: 0 }; window.drive = {}; window.reads = 0; window.hold = null;
const read = async () => { reads++; if (hold) await hold.over; return new Uint8Array(1); };
const others = [{ current: true, at: 1, device: { id: "me", name: "Here", kind: "browser" } }, { current: false, at: 1, device: { id: "o", name: "There", kind: "browser" } }];
const device = { devices: async () => others, recoveryCode: () => ({ status: async () => null }), lockedOut: async () => null, letInBy: () => [], resumeEnrollments: async () => {}, heldEnrollments: async () => [], waitingEnrollments: async () => [], behind: false };
const chunk = async () => ({ DeviceKeys: { load: async () => (localStorage.phone ? { ...device, alone: true, recoveryUnconfirmed: false, recoverySaved: !!localStorage.saved } : device) }, sealAgain: async () => { const s = seal; await window.slow?.over; return s; }, begunHere: async () => false, VolumeKeys: class { async openOlder() { return new Uint8Array(32); } } });
const repo = { loadIndex: async () => {}, snapshot: async () => ({}), list: async (_, d) => drive[d] ?? [], read: async (_, p, fetch) => { await fetch("data/a"); await fetch("data/b"); return new TextEncoder().encode(p); } };
const keys = new DriveKeys({ account: "a", core: { openWithKey: async () => repo }, client: { ownVolume: async () => "v", head: async () => ({ index: [], snapshot: "s" }), read }, chunk });
const mf = { view: { state: "locked", need: "unseen", pending: 0, conflicts: [] }, sync: null, onChange: (f) => (f(mf.view), () => {}), unlock: async () => true, recheck: async () => {} };
window.ui = new KeysUI(mf, keys);
keys.use(device);
Object.assign(window, { keys, others });
window.dlg = () => document.querySelector("dialog.mfk[open]");
window.press = (l) => { const b = [...dlg().querySelectorAll("button")].find((b) => (b.ariaLabel || b.textContent).split(",")[0] === l); if (!b) throw new Error("no " + l + " in " + dlg().innerText); b.click(); };
window.act = (l) => ui.notice().acts.find((a) => a.label === l).run();
window.ready = true;</script>`;
const server = createServer((q, r) => (q.url === "/s.js" ? r.writeHead(200, { "content-type": "text/javascript" }).end(js) : q.url === "/" || q.url === "/?phone" ? r.writeHead(200, { "content-type": "text/html" }).end(html) : r.writeHead(404).end()));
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
    await has("It can't open your files any more");
    const said = await P.ev(`dlg().innerText`);
    ok(before === null && /may be the one that has to finish removing another/.test(said) === warns, warns ? "Remove looks first whether that browser may be the one that has to finish another removal, and says so" + when : "…and with none unfinished it says nothing of it", { before, said });
    await press("Keep it");
    await has("These can open your files");
    await press("Close");
    await gone();
  }
  ok(await P.ev(`!Object.values(ui).some((v) => v?.el)`), "a dialog that is gone isn't kept, nor what was typed in it");

  // ---- the files to copy: Cancel while one is read
  const files = `Array.from({ length: 3 }, (_, i) => ({ name: "f" + i, type: "file", size: 2, mtime_ms: 1 }))`;
  const list = async (what) => {
    await P.ev(`(drive = { "": ${what} }, act("I have none"), true)`);
    await has("Show my files");
    await press("Show my files");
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

  // ---- a new recovery code put in use, and the files' key not stored for its epoch yet
  for (const [why, then] of [["failed", "Finish"], ["sign_in", "Finish"], ["unseen", "Done"]]) {
    await P.ev(`(async () => {
      ui.mf.view = { state: "idle", pending: 0, conflicts: [] }; await keys.finish(); keys.codeSaved = async () => {}; ui.showCode = async () => true;
      Object.assign(keys.current, { ofCode: true, recoveryCode: () => ({ status: async () => null, begin: async () => "a code", finish: async () => [], drop: async () => "none" }) });
      window.seal = { left: 1, why: ${J(why)} }; void ui.newCode(); return true;
    })()`);
    await has("Get a new code"); await press("Get a new code");
    if (why === "sign_in") { await has("Sign in again first"); await press("Cancel"); }
    await has("Your new code works"); const half = await P.ev(`({ text: dlg().innerText, buttons: [...dlg().querySelectorAll("button")].map((b) => b.textContent), files: ui.notice()?.text })`);
    ok(/The old one isn't fully out of use yet: Files says when it is\./.test(half.text) && !/opens nothing/.test(half.text) && half.buttons.includes("Finish") === (then === "Finish") && /replacing your recovery code/i.test(half.files ?? ""), `a new code, and what it opens isn't sealed for it yet (${why}): the old one isn't said to be dead, and Files says that it isn't finished`, half);
    if (then === "Finish") { await P.ev(`(window.seal = { left: 0 }, true)`); await press("Finish"); await has("The old one opens nothing any more"); ok(!(await P.ev(`dlg().innerText`)).includes("isn't fully"), "…Finish does it, and then it is said"); }
    await press("Done"); await gone();
  }
  // (a try that began before the new code, and ends after it, knows nothing of it)
  await P.ev(`(async () => {
    window.seal = { left: 0 }; await keys.finish(); window.slow = Promise.withResolvers(); slow.over = slow.promise; void keys.finish(); await new Promise((r) => setTimeout(r, 50));
    window.seal = { left: 1, why: "failed" }; void ui.newCode(); return true;
  })()`);
  await has("Get a new code"); await press("Get a new code"); await has("Putting it in use");
  await P.ev(`(slow.resolve(), window.slow = null, true)`); await has("Your new code works");
  ok(/isn't fully out of use yet/.test(await P.ev(`dlg().innerText`)), "a try that began before the new code was put in use doesn't count for it: the old code isn't said to be dead", await P.ev(`dlg().innerText`));
  await press("Done"); await gone();
  await P.ev(`(async () => { window.seal = { left: 0 }; await keys.finish(); Object.assign(keys.current, { ofCode: false }); ui.mf.view = { state: "locked", need: "unseen", pending: 0, conflicts: [] }; return true; })()`);

  // ---- …and where this browser couldn't be forgotten either: both are said, with the files' names
  for (const [what, r, words] of [["a name too long", { open: [], long: ["/a long name.txt"], trash: [] }, /too long to delete here.*a long name\.txt/s], ["still open in a tab", { open: ["/open.txt"] }, /still open in a tab.*open\.txt/s],
    ["one of each", { open: ["/open.txt"], long: ["/a long name.txt"], trash: [] }, /still open in a tab.*open\.txt.*too long to delete here.*a long name\.txt/s]]) {
    await P.ev(`(ui.keys.forget = async () => { throw new Error("no"); }, ui.forgets = async () => true, ui.mf.clear = async () => (${J({ done: true, wiped: 2, kept: 1, ...r })}), window.outs = ui.signOut(0), true)`);
    await has("Forget this browser too"); await P.ev(`(dlg().querySelector("input[type=checkbox]").checked = true, true)`); await press("Sign out");
    await has("Sign out all the same"); const told = await P.ev(`dlg()?.innerText`);
    ok(/it wasn't forgotten/.test(told) && words.test(told), `a sign-out that leaves a file (${what}) and can't forget this browser: both are said, with the file's name`, told);
    await press("Sign out all the same"); ok((await P.ev(`outs`)) === true, "…and signed out all the same"); await gone();
  }
  // ---- a browser that came in with the recovery code, locked out: stopped halfway, then finished, its last step later
  {
    await P.ev(`(async () => {
      window.shown = []; window.tries = []; window.still = null; window.no = Object.assign(new Error("x"), { code: "unconfirmed" });
      others[1].device.code = true; others[1].device.by = null;
      ui.mf.view = { state: "idle", pending: 0, conflicts: [] }; ui.showCode = async (b, code) => { shown.push(code); return false; }; window.seal = { left: 0 }; await keys.finish();
      Object.assign(keys.current, { ofCode: true, recoveryUnconfirmed: true, chain: async () => {}, letInBy: (id) => [others[1].device, { id: "t", name: "Third" }], lockedOut: async () => still, leaveLockOut: async () => { still = null; },
        lockOut: async (x) => { tries.push(x.id); if (no) throw no; still = null; window.seal = { left: 1, why: "failed" }; return { code: "the new code", removed: ["o", "t"], confirm: async () => {} }; } });
      window.was = no; window.no = Object.assign(new Error("x"), { code: "code_replaced" }); void ui.browsers(); return true;
    })()`);
    await has("These can open your files"); await press("Remove There"); await has("It came in with your recovery code"); await press("Lock it out"); await has("isn't locked out");
    const held = await P.ev(`({ text: dlg().innerText, shown: shown.length, files: ui.notice()?.text ?? "" })`); await press("Close"); await gone();
    ok(/came in with a recovery code that has been replaced since/.test(held.text) && /Nothing was changed/.test(held.text) && held.shown === 0 && !/Locking out/.test(held.files), "a browser that may not lock that one out: why is said, and that nothing was changed", held);
    ok(/somebody has one of your browsers\. Change the password/.test(held.text) && !/Google/.test(held.text) && !/Sign out everywhere/.test(held.text), "…and what to do then, where the site has no Sign out everywhere, and how the person signs in isn't known", held.text);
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
    await P.ev(`(window.seal = { left: 0 }, true)`); await press("Finish"); await has("the old recovery code opens nothing");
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

  // ---- two tabs of an iPhone's browser, the account's only one, which doesn't know whether the code was saved
  const Q = await B.tab();
  for (const T of [P, Q]) {
    await T.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/?phone` });
    await T.until(`window.ready === true && location.search === "?phone"`, 10000);
    // (asked already, this visit)
    await T.ev(`(async () => { localStorage.phone = 1; sessionStorage.setItem("sagebrush-myfiles-asked:safe", "1"); Object.defineProperty(navigator, "userAgent", { value: "iPhone" }); await keys.need(); return true; })()`);
  }
  const both = async () => [await P.ev(`ui.unsafe()`), await Q.ev(`ui.unsafe()`)], unsaid = await both();
  // (as after "I have my code", and its last characters typed)
  await P.ev(`(() => { const d = keys.current; void ui.saved(d, async () => { d.recoverySaved = true; localStorage.saved = 1; }); return true; })()`);
  await Q.until(`ui.unsafe() === null`, 15000).catch(() => {});
  const said = await both();
  ok(J([unsaid, said]) === J([["check", "check"], [null, null]]), "the code found to be saved in one tab: another one of this browser knows at once, without being looked at", [unsaid, said]);
  ok([...P.errors, ...Q.errors].length === 0, "no page exceptions", [...P.errors, ...Q.errors].slice(0, 3));
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close?.();
  server.close();
}
console.log(failures ? `my-files-keys-ui: ${failures} of ${count} failed` : `my-files-keys-ui: all ${count} passed`);
process.exit(failures ? 1 : 0);
