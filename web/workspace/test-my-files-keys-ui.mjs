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
//   - a key here that can't be read: said, and forgotten only once the person has read what follows; then this browser is
//     approved again, and its old entry offered to be removed. Where it couldn't be added again, that is said instead;
//   - the first browser's sheet says so when it keeps its key in a box;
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
const device = { devices: async () => others, recoveryCode: () => ({ status: async () => null }), resumeEnrollments: async () => {}, heldEnrollments: async () => [], waitingEnrollments: async () => [], behind: false };
const chunk = async () => ({ DeviceKeys: { load: async () => (localStorage.phone ? { ...device, alone: true, recoveryUnconfirmed: false, recoverySaved: !!localStorage.saved } : device) }, sealAgain: async () => seal, begunHere: async () => false, VolumeKeys: class { async openOlder() { return new Uint8Array(32); } } });
const repo = { loadIndex: async () => {}, snapshot: async () => ({}), list: async (_, d) => drive[d] ?? [], read: async (_, p, fetch) => { await fetch("data/a"); await fetch("data/b"); return new TextEncoder().encode(p); } };
const keys = new DriveKeys({ account: "a", core: { openWithKey: async () => repo }, client: { ownVolume: async () => "v", head: async () => ({ index: [], snapshot: "s" }), read }, chunk });
const mf = { view: { state: "locked", need: "unseen", pending: 0, conflicts: [] }, sync: null, onChange: (f) => (f(mf.view), () => {}), unlock: async () => true, recheck: async () => {} };
window.ui = new KeysUI(mf, keys);
keys.use(device);
window.keys = keys; window.mf = mf; window.device = device;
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
  // ---- a key that can't be read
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
  const sheet = async (box) => { await P.ev(`(did = ${J(box ? ["box"] : [])}, void ui.setUp(), true)`); await has("With this code you can open"); const t = await P.ev(`dlg().innerText`); await press("Later"); await gone(); return /only browser that can open your files so far/.test(t); };
  ok((await sheet(true)) && !(await sheet(false)), "the first browser's sheet says that it's the only one, where its key is in a box");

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
  await Q.until(`ui.unsafe() === null`, 3000).catch(() => {});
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
