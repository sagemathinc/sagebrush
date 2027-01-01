// ci: web-hosts.1 order=80 chrome
// A computer's saved folder put back when Cloud has an older copy than the newest one known of (page/host-drive.ts), in headless Chrome:
// what's said, and that one copy put back once the person says so.  The computer and the site are stand-ins.
//   CHROME=google-chrome node web/agents/test-older-copy.mjs          (PICTURES=/dir: each state as a picture)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, PICTURES = process.env.PICTURES;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const LAB = "l".repeat(26), V = "v_aaaaaaaaaaaaaaaaaaaaaa";
/** in place of the modules that reach the computer, the account's keys and the copy itself */
const STUBS = {
  "agents/page/dom": `export const toast = () => {};`,
  "agents/page/hosts": `export const onForgot = new Set();`,
  "agents/page/host-live": `export const linkOf = () => page.L, openLink = async () => false;`,
  "workspace/hostlink/host-copy": `export const DRIVE_API = "/api/drive/v1/", hostCopy = () => ({});`,
  "workspace/hostlink/copy-access": `export const accessStore = () => ({ get: async (h) => page.kept.get(h) ?? null, put: async (h, a) => void page.kept.set(h, a), saw: async () => {}, mark: async () => {}, marked: async () => null, drop: async (h) => void page.kept.delete(h), keepOnly: async () => {} });`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ ready: async () => { page.asked.push("ready"); await page.slow; return page.ready; }, seal: async (h, v, p) => { page.asked.push("seal " + p); return p === "another" ? "other" : page.how; }, open: async (h, v) => page.opens?.[v] ?? null, press: async (v, at) => { page.asked.push("press " + v); return page.keys === false ? null : { at, signer: "dev1", sig: "s".repeat(86) }; } });`,
  "workspace/sign-in-again": `export const signInAgainUrl = () => "/again", signedInAgain = async () => { page.how = page.after; };`,
};
const dir = mkdtempSync(join(tmpdir(), "sb-older-copy-"));
writeFileSync(join(dir, "entry.ts"), `export * from ${J(join(here, "page/host-drive.ts"))}; export { OWNER_KEY, HOSTS_KEY } from ${J(join(here, "../workspace/hostlink/sign-out.ts"))}; export { SIGNED_IN_KEY } from ${J(join(here, "../workspace/signed-in.ts"))}; export { setAccountHere } from ${J(join(here, "page/account-here.ts"))};`);
writeFileSync(join(dir, "build.mjs"), `const S = ${J(STUBS)}; const r = await Bun.build({ entrypoints: [${J(join(dir, "entry.ts"))}], target: "browser", plugins: [{ name: "stand-ins", setup(b) { b.onLoad({ filter: new RegExp("/web/(" + Object.keys(S).join("|") + ")\\\\.ts$") }, (f) => ({ contents: S[f.path.match(/\\/web\\/(.+)\\.ts$/)[1]], loader: "js" })); } }] }); if (!r.success) { console.error(r.logs.join("\\n")); process.exit(1); } process.stdout.write(await r.outputs[0].text());`);
const js = execFileSync("bun", [join(dir, "build.mjs")], { encoding: "utf8", maxBuffer: 64 << 20, cwd: here });
rmSync(dir, { recursive: true, force: true });
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><meta charset="utf-8">${styles}<body><script type="module">
const q = JSON.parse(sessionStorage.page ?? "{}");
window.page = { kept: new Map(), asked: [], ready: "ready", how: "sealed", after: "sealed", seals: true, slow: null, L: null, ...q };
window.opened = []; window.open = (u) => { opened.push(u); };
/** the computer: what it keeps outlives a reload of the page */
const host = (window.host = { status: q.status ?? { on: false, state: "off" }, calls: [] });
const said = () => ({ ...host.status, ...(page.seals ? { seals: true } : {}) });
const on = { on: true, site: location.origin, volume: ${J(V)}, folder: "/home/a/work", git: false, skip: [], saved: null };
const does = {
  "drive.status": said, "fs.home": () => ({ home: "/home/a" }), "fs.list": () => ({ entries: [] }), "drive.reach": () => ({ reached: true }),
  "drive.look": () => ({ files: 12, bytes: 3_400_000, left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] }, stopped: null }),
  "drive.access": () => ({ volume: ${J(V)}, password: "made-up", folder: "/home/a/work", generation: 7, at: 1790000000000, snapshot: "b".repeat(64) }),
  "drive.on": (p) => { host.status = p.seal ? { ...on, state: "stopped", why: "seal" } : { ...on, state: "saving" }; return said(); },
  "drive.sealed": (p) => { if (p.volume === ${J(V)} && host.status.why === "seal") host.status = { ...on, state: "saving" }; return said(); },
  "drive.restore": (p) => { host.restored = p; host.status = { ...host.status, restore: { folder: p.folder, state: "done", done: { files: 3, bytes: 9, had: 0, kept: 0, names: [] } } }; return said(); },
  "drive.off": () => { host.status = { ...on, on: false, state: "off" }; return said(); },
};
const record = { id: ${J(LAB)}, name: "Lab", key: "L".repeat(42) + "A", port: 7000, paired: 1 };
page.L = { record, gen: 1, state: new Set(), notify: new Set(), client: { call: async (m, p) => { host.calls.push(m); return m === "drive.status" && page.old ? { error: { code: -32601, message: "no such method" } } : { result: does[m](p) }; } } };
let place = q.place ?? null;
window.fetch = async (u, o) => {
  const what = String(u).split("/api/drive/v1/")[1];
  if (what === "hosts" && o?.method === "POST") { place = { host: record.id, volume: ${J(V)}, on: true }; return Response.json({ volume: ${J(V)}, grant: "g", made: true }); }
  if (what === "hosts/restore") return Response.json({ volume: ${J(V)}, grant: "r" });
  if (what === "hosts/delete") { place = null; return Response.json({ done: true }); }
  return Response.json({ limit: 5e9, hosts: place ? [place] : [] });
};
const m = await import("/s.js");
localStorage.setItem(m.HOSTS_KEY, JSON.stringify([record])); localStorage.setItem(m.OWNER_KEY, "a"); localStorage.setItem(m.SIGNED_IN_KEY, "a"); m.setAccountHere("a");
m.followDrive(record);
window.reload = () => { sessionStorage.page = JSON.stringify({ status: host.status, place, ready: page.ready, how: page.how, seals: page.seals }); location.reload(); };
window.show = () => m.openDriveDialog(record, "/work"); window.line = () => m.driveLine(record.id);
window.dlg = () => document.querySelector("dialog.sb-drive-dlg[open]");
window.button = (l) => [...(dlg()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === l);
window.ready = true;</script>`;

const B = await browser();
try {
  const P = await B.tab();
  B.handlers.add((m) => {
    if (m.sessionId !== P.sessionId || m.method !== "Fetch.requestPaused") return;
    const path = new URL(m.params.request.url).pathname, [type, body] = path === "/s.js" ? ["text/javascript", js] : path === "/agents/" ? ["text/html", html] : ["text/plain", ""];
    void P.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: type }], body: Buffer.from(body).toString("base64") });
  });
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  const OURS = "https://sagebrush.space";
  const open = async (origin, set = {}) => {
    // (what a page before kept for its own reload)
    await P.ev(`(() => { try { sessionStorage.clear(); } catch {} return true; })()`);
    await P.send("Page.navigate", { url: `${origin}/agents/?${++count0}` });
    await P.until(`window.ready === true && location.search === "?${count0}"`, 20000);
    await P.ev(`(Object.assign(page, ${J(set)}), show(), true)`);
    await P.until(`/12 files/.test(dlg()?.innerText ?? "") && !/Checking/.test(dlg().innerText)`, 10000);
  };
  let count0 = 0;
  const text = () => P.ev(`dlg()?.innerText ?? ""`), calls = () => P.ev(`host.calls.filter((c) => /on$|sealed|off/.test(c)).join()`);
  const has = (t, ms = 5000) => P.until(`(dlg()?.innerText ?? "").includes(${J(t)})`, ms).then(() => true, () => false);
  const press = (l) => P.ev(`(() => { const b = button(${J(l)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const off = (l) => P.ev(`button(${J(l)})?.disabled ?? null`);
  const picture = async (name) => { if (PICTURES) writeFileSync(join(PICTURES, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };

  // ---- a copy that isn't the newest known of: put back only for the person's yes, that one alone
  await open(OURS); await press("Save in Cloud"); await has("saving in Cloud…");
  const older = async (asks) => { await P.ev(`(host.status = { ...host.status, state: "saved", saved: { time: 1790000000000, files: 3, bytes: 9, left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] } }, restore: { folder: "/home/a/back", state: "stopped", why: "older", ...${J(asks)} } }, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.access")`, 10000); await P.ev(`(show(), true)`); };
  await older({ asks: { snapshot: "a".repeat(64), time: 1780000000000, volume: V } });
  ok((await has("Nothing was restored to ~/back: Cloud has an older copy than the last one that was saved, or another one. It's from ")) && !/go on from there/.test(await text()) && (await P.ev(`!!button("Restore the older copy…")`)), "an older copy: nothing was put back, it's said from when it is, and that one can be asked for", await text()); await picture("10-older");
  await press("Restore the older copy…");
  ok((await has("Restore an older copy of Lab")) && (await has("Choose a new or an empty folder.")) && (await has("What was saved in that one may be missing here.")) && (await P.ev(`dlg().querySelector("input").value`)) === "~/work restored", "…what may be missing is said first, and a folder of its own is proposed", await text()); await picture("11-older-asked");
  await press("Restore the older copy"); await has("Restored to ~/work restored");
  ok((await P.ev(`JSON.stringify([host.restored?.older, host.restored?.snapshot, host.restored?.at, host.restored?.folder])`)) === J(["a".repeat(64), "b".repeat(64), 1790000000000, "/home/a/work restored"]), "…and that very one is asked for, with the newest that's known", await P.ev("host.restored ?? null"));
  await press("Restore…"); await has("Restore the copy of Lab"); await press("Restore"); await P.until(`host.restored?.older === undefined`, 5000).catch(() => {});
  ok((await P.ev(`host.restored?.older === undefined`)), "the yes was for that once: the next time none goes along", await P.ev("host.restored"));
  await older({ asks: { snapshot: "a".repeat(64), time: 1780000000000, volume: "v_bbbbbbbbbbbbbbbbbbbbbb" } });
  ok((await has("Nothing was restored to ~/back")) && (await P.ev(`!!button("Restore…") && !button("Restore the older copy…")`)), "…of a copy that isn't among the account's: it's said, and that one isn't offered", await text());
  ok(P.errors.length === 0, "no error on the page", P.errors);
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await B.close(); }
console.log(`older-copy: ${failures ? `${failures} of ${count} FAILED` : `all ${count} passed`}`);
process.exit(failures ? 1 : 0);
