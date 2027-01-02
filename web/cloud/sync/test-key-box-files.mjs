// ci: web-sync.13 order=66 chrome
// What a person changes in a browser whose own key can't be read (web/workspace/e2e/device-keys.ts `key_lost`) isn't lost:
// My files (web/workspace/my-files.ts) with the account's real keys, in two headless Chromiums of one account against the
// real /api/cloud/v1 and key chain in Miniflare; one of them doesn't give X25519 keys back from IndexedDB
// (web/workspace/lost-x25519.mjs) and keeps its key in a box. The key lost, the page opened again: files made, changed and
// deleted there stay, nothing of them goes up, and the other browser changes others; the key forgotten and the browser
// approved again: all of it is in Cloud, and in both.
//   CHROME=google-chrome node web/cloud/sync/test-key-box-files.mjs
import { checks, rig } from "./my-files-rig.mjs";
import { LOST_X25519 } from "../../workspace/lost-x25519.mjs";

const A = "a9f1a9f1-0041-4a9f-8a9f-a9f1a9f1b041", J = JSON.stringify, { ok, done } = checks();
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
const BOOT = `window.opens = async (device) => {
  const core = m.coreModule.wasmCore ?? m.coreModule.mockCore ?? m.coreModule.core ?? m.coreModule.default;
  window.ws ??= await m.Workspace.open({ name: "mf-ws", mainName: "mf-main" });
  await m.signedIn.setSignedInHere(${J(A)});
  const client = new m.CloudClient("", { device: () => keys.device() });
  window.keys = new m.DriveKeys({ account: ${J(A)}, core, client, chunk: async () => m.e2e });
  window.mf = new m.MyFiles({ ws, account: ${J(A)}, core, client, device, keys });
  await mf.start();
  return [mf.view.state, mf.view.need ?? null];
};
window.set = async (f) => { const d = indexedDB.open("sagebrush-e2e-v1"); await new Promise((r) => (d.onsuccess = r)); const tx = d.result.transaction("devices", "readwrite"), s = tx.objectStore("devices"), k = await new Promise((r) => { const q = s.getAllKeys(); q.onsuccess = () => r(q.result[0]); }), v = await new Promise((r) => { const q = s.get(k); q.onsuccess = () => r(q.result); }); s.put(f(v), k); await new Promise((r) => (tx.oncomplete = r)); d.result.close(); return true; };
window.sent = () => requests.filter((r) => !r.startsWith("GET")).length; true`;
const FILES = ["/kept.txt", "/changed.txt", "/new.txt", "/gone.txt", "/theirs.txt", "/both.txt"];

const r = await rig({ account: A, n: 2, more: { bindings: { SYNC_E2E: "1", SYNC_KEY_BOX: "on", ...R2 } }, code: [["my-files-keys.ts", "DriveKeys"], ["e2e-start.ts", "* as e2e"]] });
try {
  const tab0 = r.devices[1].tab;
  r.devices[1].tab = async (...a) => { const P = await tab0(...a); await P.send("Page.addScriptToEvaluateOnNewDocument", { source: LOST_X25519 }); return P; };
  const start = async (i) => { const P = await r.tab(i); await P.ev(BOOT); return P; };
  /** the browser \`P\` approved by \`by\`; \`syncs\`: its tab that syncs */
  const approve = async (by, P, syncs = P) => {
    const s = await P.ev(`(async () => { window.en = await m.e2e.DeviceKeys.enroll("its", await keys.id()); return en.session; })()`);
    await by.ev(`(async () => { window.ap = await keys.current.approveEnrollment(${J(s)}, { pollMs: 50 }); return true; })()`);
    const [x, y] = await Promise.all([P.ev(`en.code({ pollMs: 50 })`), by.ev(`ap.code({ pollMs: 50 })`)]);
    if (x !== y) throw new Error("the digits differ");
    await by.ev(`ap.approve().then(() => { window.added = ap.complete({ pollMs: 50 }); return true; })`);
    await P.ev(`(async () => { en.confirmCode(${J(x)}); await en.approved({ pollMs: 50 }); keys.use(await en.finish({ pollMs: 50 })); return true; })()`);
    await by.ev(`added.then(() => true)`);
    await P.ev(`mf.unlock().then(() => true)`);
    await syncs.until(`settled()`, 40000);
  };
  const a = await start(0);
  const need = await a.ev(`opens("dev-a")`);
  await a.ev(`(async () => { const made = await m.e2e.DeviceKeys.create("one", await keys.id()); await made.confirm(); keys.use(made.keys); await mf.unlock(); return true; })()`);
  await a.until(`settled()`, 40000);
  await a.ev(`(async () => { for (const [p, t] of ${J([["/kept.txt", "kept"], ["/changed.txt", "one"], ["/gone.txt", "to delete"], ["/both.txt", "a\nb\nc\nd\ne\n"]])}) await put(p, t); await mf.flush(); return true; })()`);
  await a.until(`settled()`, 40000);

  let b = await start(1);
  await b.ev(`opens("dev-b")`);
  await approve(a, b);
  const all = `Promise.all(${J(FILES)}.map(get))`;
  ok(need[1] === "setup" && (await b.ev(`keys.current.boxed`)) === true && J(await b.ev(all)) === J(["kept", "one", null, "to delete", null, "a\nb\nc\nd\ne\n"]), "(a browser with its key in a box has the account's files)", [need, await b.ev(all)]);

  for (const [what, change] of [["its box doesn't open", `(v) => { v.kem.box[20] ^= 1; return v; }`], ["its row comes back as nothing", `() => null`]]) {
    const n = what.startsWith("its row") ? "2" : "1";
    await b.ev(`set(${change})`);
    await b.ev(`(mf.stop(), true)`);
    // (the page opened again: nothing of the key is in memory)
    b = await start(1);
    await b.ev(`opens("dev-b")`); await b.until(`mf.view.need === "lost"`, 10000).catch(() => {}); const state = await b.ev(`[mf.view.state, mf.view.need ?? null]`), before = await b.ev(`sent()`);
    await b.ev(`(async () => { await put("/changed.txt", "changed ${n} while lost"); await put("/new.txt", "made ${n} while lost"); if ((await get("/gone.txt")) !== null) await ws.remove("/gone.txt"); await put("/both.txt", (await get("/both.txt")).replace(/a.*\\n/, "a${n} from it\\n")); return true; })()`);
    await a.ev(`(async () => { await put("/theirs.txt", "theirs ${n}"); await put("/both.txt", (await get("/both.txt")).replace(/e.*\\n/, "e${n} from the other\\n")); await mf.flush(); return true; })()`);
    await a.until(`settled()`, 40000);
    // (what looks again by itself has its time)
    await new Promise((x) => setTimeout(x, 1500));
    const there = await b.ev(all), quiet = (await b.ev(`sent()`)) - before, other = await a.ev(all);
    ok(J(state) === J(["locked", "lost"]) && quiet === 0 && there[0] === "kept" && there[1] === `changed ${n} while lost` && there[2] === `made ${n} while lost` && there[3] === null && there[5].startsWith(`a${n} from it\n`), `${what}: said to be lost; what's changed there stays, and nothing is sent`, [state, quiet, there]);
    ok(other[1] !== there[1] && other[2] !== there[2], "…nor is it in the other browser", other);
    const forgot = await b.ev(`keys.forgetLost(keys.lost)`), after = await b.ev(`mf.unlock().then(() => [mf.view.state, mf.view.need])`), still = await b.ev(all);
    ok(forgot === true && J(after) === J(["locked", "approve"]) && J(still) === J(there), "…its key forgotten: every file as it was, and it asks to be approved", [forgot, after, still]);
    await approve(a, b);
    await b.ev(`mf.flush().then(() => true)`); await b.until(`settled()`, 40000);
    await a.until(`mf.flush().then(() => get("/new.txt")).then((t) => t === "made ${n} while lost")`, 40000); await a.until(`settled()`, 40000);
    const both = `a${n} from it\nb\nc\nd\ne${n} from the other\n`, want = J(["kept", `changed ${n} while lost`, `made ${n} while lost`, null, `theirs ${n}`, both]), got = [await b.ev(all), await a.ev(all)];
    ok(got.every((x) => J(x) === want), "…approved again: what was changed, made and deleted meanwhile is in Cloud and in both, with what the other one changed", got);
  }
  // (two tabs of it: one has the files open, and the key is forgotten in the other)
  {
    const two = await start(1);
    await two.ev(`opens("dev-b")`); await two.until(`mf.view.state !== "starting"`, 20000); await two.ev(`mf.unlock()`);
    const open = await b.ev(`[mf.sync.unlocked, mf.view.holder]`), had = await b.ev(all);
    await two.ev(`set(() => null)`);
    // (at that moment the open tab can't ask how the account's browsers are, though everything else of Cloud's answers it)
    await b.ev(`(() => { const real = window.fetch; window.cut = true; window.fetch = (u, ...x) => window.cut && /e2e\\/chain/.test(String(u?.url ?? u)) ? Promise.reject(new TypeError("no answer")) : real(u, ...x); return true; })()`);
    const forgot = await two.ev(`keys.need().then(() => keys.forgetLost(keys.lost)).then(async (f) => { window.forgets = mf.sync.unlocked; const busy = mf.unlock(); await mf.unlock(false, f); await busy; return f; })`);
    await b.until(`mf.view.state === "locked"`, 10000).catch(() => {});
    const itself = await two.ev(`[forgets, mf.sync.unlocked, mf.view.state, mf.view.need ?? null]`);
    ok(J(itself) === J([true, false, "locked", "approve"]), "a tab with the files open in which the key is forgotten closes too, also where it's busy opening at that moment", itself);
    const untold = await b.ev(`[mf.view.state, mf.view.need ?? null, mf.sync.unlocked]`), before = await b.ev(`sent()`);
    await b.ev(`put("/changed.txt", "changed in the open tab")`); await new Promise((x) => setTimeout(x, 1500));
    const cut = [untold, (await b.ev(`sent()`)) - before, await b.ev(`get("/changed.txt")`), await a.ev(`mf.flush().then(() => get("/changed.txt"))`)];
    ok(J(cut.slice(0, 3)) === J([["locked", null, false], 0, "changed in the open tab"]) && cut[3] !== "changed in the open tab", "forgotten in another tab, while the one with the files open can't ask how the account's browsers are: closed at once all the same, and what's changed there then isn't sent", cut);
    await b.ev(`(window.cut = false, true)`);
    await b.until(`mf.view.state === "locked" && mf.view.need === "approve"`, 10000).catch(() => {});
    const says = await b.ev(`[mf.view.state, mf.view.need ?? null]`);
    await new Promise((x) => setTimeout(x, 1500));
    const now = await b.ev(all), quiet = (await b.ev(`sent()`)) - before;
    ok(J(open) === "[true,true]" && forgot === true && J(says) === J(["locked", "approve"]) && quiet === 0 && now[1] === "changed in the open tab" && J(now.with(1, null)) === J(had.with(1, null)), "forgotten in another tab: the one with the files open says that this browser must be approved; its files stay, one changed there too, and nothing is sent", [open, forgot, says, quiet, now]);
    // (the tab that syncs is still the first)
    await approve(a, two, b);
    await a.until(`mf.flush().then(() => get("/changed.txt")).then((t) => t === "changed in the open tab")`, 40000);
    ok(J(await b.ev(all)) === J(now) && J(await two.ev(all)) === J(now), "…approved again in the other: the change reaches Cloud, and every file is as it was", await b.ev(all));
    await two.send("Page.close");
  }
  const names = await a.ev(`keys.current.devices().then((l) => l.map((x) => x.device.name).sort())`), fresh = await a.ev(`ws.list("/").then((l) => l.map((e) => e.path).filter((p) => /conflict/i.test(p)))`);
  ok(J(names) === J(["its", "its", "its", "its", "one"]) && fresh.length === 0, "its earlier entries are in the list to be removed, and no file is there twice", [names, fresh]);
  // (a workspace that isn't the account's copy yet: opened for the first time, and held while it is made one)
  {
    const first = await start(1);
    await first.ev(`(async () => {
      window.ws = await m.Workspace.open({ name: "mf-first", mainName: "mf-first-main" });
      await put("/first.txt", "made before");
      const bind = m.MyFiles.prototype.bindNow, held = new Promise((r) => (window.release = r));
      m.MyFiles.prototype.bindNow = async function (...x) { if (!window.binding) { window.binding = true; await held; } return bind.apply(this, x); };
      window.opened = opens("dev-first");
      return true;
    })()`);
    await first.until(`window.binding === true && keys.current !== null`, 20000);
    const forgot = await b.ev(`(async () => { await set(() => null); await keys.need(); const f = await keys.forgetLost(keys.lost); await mf.unlock(false, true); new BroadcastChannel("sagebrush-myfiles:mf-first").postMessage({ t: "keys", gone: true }); return f; })()`);
    await first.until(`mf.view.state === "locked" && mf.view.need === "approve"`, 10000).catch(() => {});
    const says = await first.ev(`[mf.view.state, mf.view.need ?? null]`), before = await first.ev(`sent()`);
    // (from here on it can't ask how the account's browsers are)
    await first.ev(`(() => { const real = window.fetch; window.cut = true; window.fetch = (u, ...x) => window.cut && /e2e\\/chain/.test(String(u?.url ?? u)) ? Promise.reject(new TypeError("no answer")) : real(u, ...x); return true; })()`);
    await first.ev(`(release(), opened.then(() => true))`);
    await first.ev(`put("/first.txt", "changed after")`); await new Promise((x) => setTimeout(x, 2500));
    const then = await first.ev(`[mf.view.state, mf.view.need ?? null, !!mf.sync?.unlocked]`), quiet = (await first.ev(`sent()`)) - before;
    ok(forgot === true && J(says) === J(["locked", "approve"]) && then[0] === "locked" && then[2] === false && quiet === 0 && (await first.ev(`get("/first.txt")`)) === "changed after", "forgotten in another tab while one opens the files for the first time: that opening attaches nothing when it goes on; nothing is sent, and its file stays", [forgot, says, then, quiet]);
  }
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await r.close(); }
done();
