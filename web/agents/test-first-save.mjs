// ci: web-hosts.1 order=91 chrome
// A computer's folder saved in Cloud for the first time (page/host-drive.ts, page/first-save.ts), in headless Chrome: the dialog itself, on
// a site of ours and on somebody's own.  The computer, the site and the account's keys (hostlink/copy-keys.ts, which has a suite of
// its own) are stand-ins.
//   - on ours nothing is sent to the computer to be saved before there is a recovery code, saved, and this browser may use it;
//     nor to a computer that can't wait for it;
//   - it waits then, and is told to save only once the code opens the copy: after a sign-in, a failure, or a reload of the page;
//   - another key there already: only the person deletes that copy;
//   - on somebody's own site it's saved as before, and first it's said that no recovery code opens it.
//   CHROME=google-chrome node web/agents/test-first-save.mjs          (PICTURES=/dir: each state as a picture)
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
  "agents/page/hosts": ``,
  "agents/page/host-live": `export const linkOf = () => page.L, openLink = async () => false;`,
  "workspace/hostlink/host-copy": `export const hostCopy = () => ({});`,
  "workspace/hostlink/copy-access": `export const accessStore = () => ({ get: async (h) => page.kept.get(h) ?? null, put: async (h, a) => void page.kept.set(h, a), saw: async () => {}, mark: async () => {}, marked: async () => null, drop: async (h) => void page.kept.delete(h), keepOnly: async () => {} });`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ ready: async () => { page.asked.push("ready"); await page.slow; return page.ready; }, seal: async (h, v, p) => { page.asked.push("seal " + p); return p === "another" ? "other" : page.how; }, open: async (h, v) => page.opens?.[v] ?? null, press: async (v, at) => { page.asked.push("press " + v); return page.keys === false ? null : { at, signer: "dev1", sig: "s".repeat(86) }; } });`,
  "workspace/sign-in-again": `export const signInAgainUrl = () => "/again", signedInAgain = async () => { page.how = page.after; };`,
};
const dir = mkdtempSync(join(tmpdir(), "sb-first-save-"));
writeFileSync(join(dir, "entry.ts"), `export * from ${J(join(here, "page/host-drive.ts"))}; export { setAccountHere } from ${J(join(here, "page/account-here.ts"))}; export { OWNER_KEY, HOSTS_KEY } from ${J(join(here, "../workspace/hostlink/sign-out.ts"))}; export { sealAbout } from ${J(join(here, "../../host/src/drive/about.ts"))}; export { onForgot } from ${J(join(here, "page/forgot.ts"))}; export { SIGNED_IN_KEY } from ${J(join(here, "../workspace/signed-in.ts"))};`);
writeFileSync(join(dir, "build.mjs"), `const S = ${J(STUBS)}; const r = await Bun.build({ entrypoints: [${J(join(dir, "entry.ts"))}], target: "browser", plugins: [{ name: "stand-ins", setup(b) { b.onLoad({ filter: new RegExp("/web/(" + Object.keys(S).join("|") + ")\\\\.ts$") }, (f) => ({ contents: S[f.path.match(/\\/web\\/(.+)\\.ts$/)[1]], loader: "js" })); } }] }); if (!r.success) { console.error(r.logs.join("\\n")); process.exit(1); } process.stdout.write(await r.outputs[0].text());`);
const js = execFileSync("bun", [join(dir, "build.mjs")], { encoding: "utf8", maxBuffer: 64 << 20, cwd: here });
rmSync(dir, { recursive: true, force: true });
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}<body><script type="module">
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
  "drive.access": () => ({ volume: ${J(V)}, password: host.password ?? "made-up", folder: "/home/a/work", generation: 7, at: 1790000000000, snapshot: "b".repeat(64) }),
  "drive.on": (p) => { host.status = p.seal ? { ...on, state: "stopped", why: "seal" } : { ...on, state: "saving" }; return said(); },
  "drive.sealed": (p) => { host.grants = [...(host.grants ?? []), p.grant ?? null]; if (p.volume === ${J(V)} && host.status.why === "seal") host.status = { ...on, state: "saving" }; return said(); },
  "drive.made": (p) => {
    host.made = [...(host.made ?? []), p];
    if (page.changed) { page.changed = false; host.status = { ...host.status, made: { n: 1, list: [{ path: "code/env", files: 5, bytes: 10, was: true }] } }; throw { code: -32000, message: "that folder isn't there any more: look again", data: { code: "conflict" } }; }
    host.status = { ...host.status, said: [...(host.status.said ?? []).filter((s) => s.path !== p.path), { path: p.path, keep: p.keep }] }; return said();
  },
  "drive.restoreGently": () => (host.status = { ...host.status, restore: { ...host.status.restore, gentle: true } }),
  "drive.restore": (p) => { host.restored = p; host.status = { ...host.status, restore: { folder: p.folder, state: "done", done: { files: 3, bytes: 9, had: 0, kept: 0, names: [] } } }; return said(); },
  "drive.off": () => { host.status = { ...on, on: false, state: "off" }; return said(); },
};
const record = window.record = { id: ${J(LAB)}, name: "Lab", key: "L".repeat(42) + "A", port: 7000, paired: 1 };
page.L = { record, gen: 1, state: new Set(), notify: new Set(), client: { call: async (m, p) => { host.calls.push(m); return m === "drive.status" && page.old ? { error: { code: -32601, message: "no such method" } } : (() => { try { return { result: does[m](p) }; } catch (error) { return { error }; } })(); } } };
let place = q.place ?? null, aside = q.aside ?? [];
window.fetch = async (u, o) => {
  const what = String(u).split("/api/drive/v1/")[1];
  const sent = o?.body ? JSON.parse(o.body) : {}, apart = sent.aside === undefined ? undefined : aside.find((x) => x.aside === sent.aside);
  if (o?.method === "POST") (page.told ??= []).push([what, sent]);
  if (what.startsWith("object?")) { page.read = what; return Response.json({ snapshot: "c".repeat(64), ...(page.about ? { about: await m.sealAbout("old key", { host: record.id, snapshot: "c".repeat(64) }, page.about) } : {}) }); }
  if (sent.aside !== undefined && !apart) return Response.json({ error: "gone" }, { status: 404 });
  if (apart && what === "hosts/restore") return Response.json({ volume: page.swapped ?? apart.volume, grant: "r2" });
  if (apart && what === "hosts/keep") { delete apart.goes; delete apart.stands; apart.kept = 1798790000; return Response.json({ ok: true }); }
  if (apart && what === "hosts/delete") { page.pressed = [...(page.pressed ?? []), sent]; apart.goes = 1799304800; delete apart.kept; return Response.json({ done: false, asked: 1798700000, goes: apart.goes }); }
  if (what === "hosts" && sent.beside) { if (page.busy) return Response.json({ error: "beside", code: "beside", until: 1799304800 }, { status: 409 }); aside = [{ host: record.id, aside: 1, volume: place.volume, goes: place.goes }]; }
  if (what === "hosts" && o?.method === "POST") { page.posts = (page.posts ?? 0) + 1; if (page.noGrant) return Response.json({ error: "not now" }, { status: 503 }); if (sent.beside && page.keptNow) { const { asked, goes, ...rest } = place; place = { ...rest, on: true }; aside = []; return Response.json({ volume: ${J(V)}, grant: "g" + page.posts, made: false }); } place = { host: record.id, volume: ${J(V)}, on: true, signs: true }; return Response.json({ volume: ${J(V)}, grant: "g" + page.posts, made: true }); }
  if (what === "hosts/restore") return Response.json({ volume: ${J(V)}, grant: "r" });
  if (what === "hosts/off") { page.offs = [...(page.offs ?? []), JSON.parse(o.body)]; place = { ...place, on: false }; return Response.json({ ok: true }); }
  if (what === "hosts/delete") {
    page.pressed = [...(page.pressed ?? []), JSON.parse(o.body)];
    if (page.stale) { page.stale = false; return Response.json({ error: "fresh_auth_required" }, { status: 401 }); }
    if (page.refuses) return Response.json({ error: page.refuses, code: "new", ...page.until }, { status: 403 });
    if (page.empty) { place = null; return Response.json({ done: true }); }
    place = { ...place, on: false, asked: 1798700000, goes: 1799304800 }; return Response.json({ done: false, asked: place.asked, goes: place.goes });
  }
  if (what === "hosts/keep") { const { asked, goes, stands, ...rest } = place; place = rest; return Response.json({ ok: true }); }
  return Response.json({ limit: 5e9, ...(page.atOnce ? {} : { days: page.days ?? 7 }), hosts: place ? [page.short ? { ...place, volume: undefined } : place] : [], ...(aside.length ? { aside } : {}), ...(page.room ? { room: page.room } : {}) });
};
const m = await import("/s.js");
localStorage.setItem(m.HOSTS_KEY, JSON.stringify([record])); localStorage.setItem(m.OWNER_KEY, "a"); localStorage.setItem(m.SIGNED_IN_KEY, "a");
m.setAccountHere("a");
m.followDrive(record);
window.reload = () => { sessionStorage.page = JSON.stringify({ status: host.status, place, aside, opens: page.opens, about: page.about, swapped: page.swapped, short: page.short, ready: page.ready, how: page.how, seals: page.seals, noGrant: page.noGrant }); location.reload(); };
window.show = () => m.openDriveDialog(record, "/work"); window.line = () => m.driveLine(record.id); window.way = m.keysWay; window.only = () => m.onlyPaired(record.id);
window.setAside = (x) => { aside = x; }; window.setPlace = (x) => { place = x && { ...place, ...x }; }; window.forget = () => m.onForgot.forEach((f) => f(record));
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
  const OURS = "https://sagebrush.space", THEIRS = "https://sagebrush.example.org";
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

  // ---- ours: what stands in the way
  for (const [ready, words, act] of [["no_code", "To save folders, get a recovery code first.", "Get a recovery code"], ["unsaved", "Save your recovery code first.", "Browsers and recovery…"], ["not_approved", "Approve this browser first.", "Browsers and recovery…"], ["unfinished", "Finish the change to your browsers first.", "Browsers and recovery…"], ["failed", "Couldn't check your recovery code.", "Try again"], ["another", "Couldn't check your recovery code.", "Try again"]]) {
    await open(OURS, { ready });
    ok((await text()).includes(words) && (await off("Save in Cloud")) === true && (await off(act)) === false && (await calls()) === "", `${ready}: said, with a button for it, and nothing can be saved`, await text());
    if (ready === "no_code") await picture("1-no-code");
  }
  await open(OURS, { seals: false }); ok((await text()).includes("Update Sagebrush on Lab to save its folders.") && (await off("Save in Cloud")) === true, "a computer that can't wait for the code: it's to be updated first", await text()); await picture("2-update");
  await open(OURS, { old: true }); ok((await text()).includes("Update Sagebrush on Lab to save its folders.") && (await off("Save in Cloud")) === true, "…also one that has no word for it", await text());
  // the page's way to the code, and on from there
  await open(OURS, { ready: "no_code" }); await press("Get a recovery code");
  ok(await has("Open My files on this page first"), "no way to a code on this page yet: where one begins", await text());
  await P.ev(`(way.open = () => () => { window.went = true; }, true)`); await press("Get a recovery code");
  ok((await P.ev("window.went === true")) && (await has("Go on")) && (await off("Save in Cloud")) === true, "the page's own way to it opens, and the dialog waits", await text());
  await P.ev(`(page.ready = "ready", true)`); await press("Go on");
  ok((await has("If you lose the recovery code and all your browsers and computers, nobody can open these files, not even us.")) && !(await has("Open My files on this page", 1)) && (await off("Save in Cloud")) === false, "then it can be saved, and who can't open it any more is said before", await text()); await picture("3-ready");
  await P.ev(`(page.ready = "not_approved", true)`); await press("Save in Cloud");
  ok((await has("Approve this browser first.")) && (await calls()) === "", "asked once more as it's pressed: a browser removed meanwhile saves nothing", [await text(), await calls()]);

  // ---- ours: the computer waits until the code opens the copy
  const start = async (set) => { await open(OURS, set); await press("Save in Cloud"); };
  await start({}); ok((await has("saving in Cloud…")) && (await calls()) === "drive.on,drive.sealed" && (await has("Your other browsers and your recovery code open this copy too.")), "sealed at once: told to save, and then who opens it", [await calls(), await text()]);
  ok((await P.ev("[page.posts, host.grants]").then(J)) === J([1, [null]]), "…with the grant that it was turned on with", await P.ev("[page.posts, host.grants]"));
  // (the computer lost what it had, and is turned on anew: the same copy, folder and connection, with another password)
  await P.ev(`(host.password = "another", host.calls = [], host.status = { ...host.status, state: "stopped", why: "seal" }, page.L.notify.forEach((f) => f("drive.changed", { ...host.status, seals: true })), true)`);
  ok((await has("Another of your browsers may still open it")) && (await P.ev(`host.calls.join() + " " + page.asked.filter((x) => /seal/.test(x)).join()`)) === "drive.access seal made-up,seal another", "the same copy waits again with another password: that one is asked for and looked at, and nothing is begun on the word of the first", [await text(), await P.ev("[host.calls, page.asked]")]);
  await start({}); await has("saving in Cloud"); await P.ev(`(page.L.notify.forEach((f) => f("drive.changed", { ...host.status, seals: true, progress: { files: 1, bytes: 1_153_434, ofFiles: 12, ofBytes: 3_355_443 } })), true)`);
  ok((await has("~/work: saving in Cloud: 1.1 MB of 3.2 MB.")) && !/\.\.|…\./.test(await text()), "how far it is", await text()); await picture("4-saving");
  await start({ how: "sign_in" });
  ok((await has("Nothing is saved yet. Sign in again to begin.")) && (await calls()) === "drive.on" && (await P.ev("line()")) === "not saved in Cloud yet: finish setting it up" && (await P.ev(`["Save now", "Pause", "Restore…", "Turn off", "Delete the copy"].every((l) => !button(l)) && !!button("Don't save this folder")`)), "a sign-in too long ago: nothing is saved, it's said, and there's no way round it", [await text(), await calls(), await P.ev("line()")]); await picture("5-sign-in");
  await press("Sign in again"); ok((await has("saving in Cloud…")) && (await calls()) === "drive.on,drive.sealed" && (await P.ev("opened.join()")) === "/again", "…signed in again: it begins", [await text(), await calls()]);
  await start({ how: "failed" }); ok((await has("Nothing is saved yet: your recovery code couldn't be set up for this folder.")) && (await calls()) === "drive.on", "it can't be sealed now: nothing is saved", await text()); await picture("6-failed");
  await press("Try again"); await has("didn't work"); ok((await calls()) === "drive.on", "…nor while it still can't", await calls());
  await P.ev(`(page.how = "sealed", true)`); await press("Try again"); ok((await has("saving in Cloud…")) && (await calls()) === "drive.on,drive.sealed", "…and once it can, it begins", [await text(), await calls()]);
  await open(OURS, { how: "none" }); await P.ev(`(() => { const f = page.L.client.call; page.L.client.call = async (m, p) => { if (m === "drive.on") page.ready = "unfinished"; return f(m, p); }; return true; })()`); await press("Save in Cloud");
  ok((await has("Finish the change to your browsers first.")) && (await has("not saved in Cloud yet: finish setting it up.")) && (await calls()) === "drive.on", "this browser lost its keys just then: nothing is saved, and it's said why", await text());
  // cut off in between: the next page goes on by itself
  await start({ how: "failed" }); await has("couldn't be set up"); await P.ev(`(page.how = "sealed", window.ready = false, reload(), true)`);
  ok(await P.until(`window.ready === true && host.calls.includes("drive.sealed")`, 10000).then(() => true, () => false), "closed in between: the next page seals it and begins by itself", await P.ev("[host.calls, page.asked]").catch(String));
  ok((await P.ev("[page.posts, host.grants]").then(J)) === J([1, ["g1"]]), "…with a new grant, as the one before may have lapsed", await P.ev("[page.posts ?? 0, host.grants]"));
  await start({ how: "failed" }); await has("couldn't be set up"); await P.ev(`(page.how = "sealed", page.noGrant = true, window.ready = false, reload(), true)`);
  await P.until(`window.ready === true && page.posts >= 1`, 10000).catch(() => {}); await P.ev(`(show(), true)`); await has("Nothing is saved yet.");
  ok((await P.ev(`!host.calls.includes("drive.sealed") && host.status.why === "seal"`)) && (await has("Nothing is saved yet.")), "…the site gives none: the computer is told nothing, and it waits on", [await text(), await P.ev("host.calls")]);
  await P.ev(`(page.noGrant = false, true)`); await press("Try again");
  ok((await has("saving in Cloud…")) && (await P.ev("host.grants.length")) === 1 && /^g/.test(await P.ev("host.grants[0]")), "…and once it does, it begins", [await text(), await P.ev("host.grants")]);
  // turned on by this page just now, but another tab was first
  await start({ how: "failed" }); await has("couldn't be set up"); await P.ev(`(() => { page.how = "sealed"; const f = page.L.client.call; page.L.client.call = async (m, p) => { if (m === "drive.status") host.status = { ...host.status, state: "saving", why: undefined }; return f(m, p); }; return true; })()`); await press("Try again"); await new Promise((r) => setTimeout(r, 500));
  ok((await P.ev(`!host.calls.includes("drive.sealed") && page.posts === 1`)), "another tab let it begin meanwhile: nothing more is told, and no new grant ends the one in use", await P.ev("[host.calls, page.posts]"));
  await start({ how: "other" }); ok((await has("Another of your browsers may still open it: try there first.")) && (await calls()) === "drive.on", "another key is there: nothing is saved", await text()); ok((await P.ev(`[...dlg().querySelectorAll("button")].filter((b) => b.textContent === "Delete the copy").length`)) === 1, "…with one button to delete the copy"); await picture("7-other");
  await P.ev(`([...dlg().querySelectorAll(".sb-says button")][0].click(), true)`); ok((await P.ev(`host.status.on && [...dlg().querySelectorAll(".sb-says button")][0].textContent`)) === "Delete it with all its versions", "…and the copy goes only once the person says so twice", await text());
  await P.ev(`([...dlg().querySelectorAll(".sb-says button")][0].click(), true)`); ok((await has("This copy will be deleted on ")) && (await P.ev(`!host.status.on && !!button("Keep it") && !button("Turn on…")`)), "…then it goes after its days, and till then nothing is saved in its place", await text());

  // ---- "Delete the copy": seven days, and "Keep it"
  const savedOne = async (more) => { await start({}); await has("saving in Cloud…"); await P.ev(`(Object.assign(host.status, { state: "saved", saved: { time: 1790000000000, files: 3, bytes: 3_400_000, left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] } } }), Object.assign(page, ${J(more ?? {})}), page.asked = [], page.L.notify.forEach((f) => f("drive.changed", { ...host.status, seals: true })), true)`); await has("saved in Cloud"); };
  await savedOne(); await press("Delete the copy");
  ok((await has("Delete the saved copy of ~/work (3 files, 3.2 MB)? Saving stops now. The copy is deleted after 7 days, and until then you can keep it.")) && (await P.ev("(page.pressed ?? []).length")) === 0 && (await P.ev("host.status.on")), "asked first: which folder, how much, and what happens", await text()); await picture("14-delete-asked");
  await press("Delete it");
  ok((await has("This copy will be deleted on January 7, 2027. Until then you can open and restore it, or keep it.")) && (await P.ev(`JSON.stringify([page.pressed.map((x) => [x.host, x.signer, x.sig?.length, Math.abs(x.at - Date.now() / 1000) < 60]), page.asked.filter((x) => /press/.test(x)), page.kept.size, host.status.on])`)) === J([[[LAB, "dev1", 86, true]], ["press " + V], 1, false]), "signed by this browser; saving has ended, the day is said, and what opens the copy stays here", [await text(), await P.ev("page.pressed")]); await picture("15-goes");
  ok((await P.ev(`!!button("Restore…") && !button("Turn on…") && !button("Delete the copy")`)) && (await P.ev("line()")) === "its copy in Cloud will be deleted on January 7, 2027", "till then it's restored as before, and Files says it", [await text(), await P.ev("line()")]);
  await press("Keep it"); ok((await has("The copy stays. Nothing new is saved until you turn it on again.")) && !(await text()).includes("This copy goes on") && (await P.ev(`!!button("Turn on…") && !!button("Delete the copy")`)), "Keep it: it stays, and the saving is turned on by itself", await text());
  await savedOne({ stale: true }); await press("Delete the copy"); await press("Delete it");
  ok((await has("To delete the copy, sign in again.")) && (await P.ev(`host.status.on && !!button("Sign in again")`)), "a sign-in too long ago: said, and the saving goes on", await text());
  await press("Sign in again"); ok((await has("This copy will be deleted on ")) && (await P.ev("page.pressed.length")) === 2, "…signed in again: then it does", await text());
  await savedOne({ refuses: "This browser came in with a recovery code: for a week it can't delete a saved copy." }); await press("Delete the copy"); await press("Delete it");
  ok((await has("for a week it can't delete a saved copy.")) && (await P.ev("host.status.on")), "the site says no: its words, and the saving goes on", await text());
  for (const other of [true, false]) {
    await savedOne({ refuses: "too new", until: { until: Date.UTC(2027, 0, 5, 20) / 1000, other } }); await press("Delete the copy"); await press("Delete it");
    ok((await has("This browser was added less than 7 days ago. It can delete a saved copy from January ")) && (await text()).includes("An older one of your browsers can do it now.") === other && !/too new/.test(await text()) && (await P.ev("host.status.on")), `a browser added a short time ago: from when it can, and ${other ? "that an older one can now" : "no word of another where there is none"}`, await text());
  }
  await savedOne(); await P.ev(`(setPlace({ asked: 1798700000, goes: 1799304800, stands: true, on: false }), host.status = { ...host.status, on: false, state: "off" }, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`);
  ok((await has("You asked to delete this copy on December 31, 2026. It stays until you say so again.")) && (await P.ev(`!!button("Keep it") && !!button("Delete the copy")`)) && !/will be deleted/.test(await P.ev("line()") ?? ""), "a press that doesn't count any more: it stays, and it's asked again", [await text(), await P.ev("line()")]);
  await savedOne({ keys: false }); await press("Delete the copy"); await press("Delete it"); await has("This copy will be deleted on ");
  ok((await P.ev("JSON.stringify(page.pressed)")) === J([{ host: LAB }]), "an account without keys: asked for without a signature", await P.ev("page.pressed"));

  // (the site's list didn't say which copy it is: asked once more, and nothing is pressed unsigned)
  await savedOne(); await P.ev(`(page.short = true, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`); await has("saved in Cloud");
  await press("Delete the copy"); await P.ev("(page.short = false, true)"); await press("Delete it"); await has("This copy will be deleted on ");
  ok((await P.ev("JSON.stringify([page.pressed?.map((x) => x.signer), page.asked.filter((x) => /press/.test(x))])")) === J([["dev1"], ["press " + V]]), "the list was short: asked again, then signed", await P.ev("[page.pressed, page.asked, page.short]"));
  await savedOne(); await P.ev(`(page.short = true, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`); await has("saved in Cloud");
  await press("Delete the copy"); await press("Delete it"); ok((await has("The site didn't answer. Try again.")) && (await P.ev("page.pressed ?? null")) === null, "…still short: nothing is asked for", [await text(), await P.ev("page.pressed ?? null")]);
  // (forgotten here, with a sign-in that's too old)
  await savedOne({ stale: true }); await P.ev("(dlg().close(), forget(), true)"); await has("Delete its saved copy too?"); await press("Delete it");
  ok((await has("To delete the copy, sign in again.")) && (await P.ev(`!!button("Sign in again") && !opened.length`)), "after Forget, a sign-in that's too old: said, with a button for it", await text());
  await press("Sign in again"); await has("Sign in in the new tab"); await P.ev(`(dispatchEvent(new Event("focus")), true)`);
  ok((await has("It will be deleted on ")) && (await P.ev("opened.length === 1 && page.pressed.length === 2")), "…signed in again: then it goes on", [await text(), await P.ev("[opened, page.pressed]")]);

  // ---- a new copy beside one that is being deleted, and the older copies that lie apart
  const W = "v_bbbbbbbbbbbbbbbbbbbbbb", look = async () => { await P.ev(`(dlg()?.close(), show(), true)`); await P.until("!!dlg()", 5000); };
  const told = (w) => P.ev(`JSON.stringify((page.told ?? []).filter((x) => x[0] === ${J(w)}).map((x) => x[1]))`);
  const goingOne = async (set = {}) => { await savedOne({ opens: { [V]: "old key" }, ...set }); await press("Delete the copy"); await press("Delete it"); await has("This copy will be deleted on "); };
  await goingOne(); ok((await off("Begin a new copy…")) === false && (await told("hosts")).split("}").length === 2, "a copy that is being deleted: a new one can be begun, and none is before it's pressed", [await text(), await told("hosts")]);
  await press("Begin a new copy…"); ok((await has("Begin a new copy in Cloud")) && (await has("This begins a new, empty copy. The older one stays as it is until January ")) && (await has("until then you can restore or keep it.")) && !(await told("hosts")).includes("beside"), "…it's said first what becomes of the older one", await text()); await picture("23-beside");
  await press("Cancel"); ok((await has("This copy will be deleted on ")) && !(await told("hosts")).includes("beside"), "…Cancel: nothing is begun", await text());
  await press("Begin a new copy…"); await P.until(`/12 files/.test(dlg()?.innerText ?? "") && !/Checking/.test(dlg().innerText)`, 10000); await press("Save in Cloud");
  ok((await has("An older copy will be deleted on January ")) && JSON.parse(await told("hosts")).at(-1).beside === true && (await has("saving in Cloud…")), "…pressed: the site is told that it goes beside, and the older one is said apart", [await text(), await told("hosts")]); await picture("24-aside");
  await goingOne({ opens: {} }); await press("Begin a new copy…"); await P.until(`/12 files/.test(dlg()?.innerText ?? "") && !/Checking/.test(dlg().innerText)`, 10000); await press("Save in Cloud");
  ok((await has("Your account's keys don't open the older copy, so nobody could open it once a new one begins.")) && !(await told("hosts")).includes("beside"), "the account's keys don't open the older one: no new one begins", [await text(), await told("hosts")]);
  await goingOne({ busy: true }); await press("Begin a new copy…"); await P.until(`/12 files/.test(dlg()?.innerText ?? "") && !/Checking/.test(dlg().innerText)`, 10000); await press("Save in Cloud");
  ok((await has("An older copy is still there until January ")), "one lies apart already: until when, in words", await text());
  // (another page kept the older copy while this one asked what to save: nothing is saved into it)
  const begun = async (set, meanwhile) => { await goingOne(set); await press("Begin a new copy…"); await P.until(`/12 files/.test(dlg()?.innerText ?? "") && !/Checking/.test(dlg().innerText)`, 10000); await P.ev(`(${meanwhile}, host.calls = [], true)`); await press("Save in Cloud"); }, NOTHING = "Nothing was begun: the older copy isn't being deleted any more";
  for (const [how, set, meanwhile] of [["kept", {}, "setPlace({ goes: undefined, asked: undefined })"], ["a press that doesn't count any more", {}, "setPlace({ stands: true })"], ["kept in the moment of the press", { keptNow: true }, "0"]]) {
    await begun(set, meanwhile); ok((await has(NOTHING)) && !(await calls()).includes("drive.on") && (await off("Save in Cloud")) === null && !/This begins a new, empty copy/.test(await text()) && (await P.ev("host.status.on")) === false, `the older one is there to stay (${how}): nothing is saved into it, and the dialog says how it is`, [await text(), await calls()]);
  }
  await begun({}, "setPlace(null)"); ok((await has("saving in Cloud…")) && JSON.parse(await told("hosts")).at(-1).beside === undefined, "no copy there any more: it begins as a first one", [await text(), await told("hosts")]);
  const apart = async (x, set = {}) => { await savedOne({ opens: { [W]: "old key" }, ...set }); await P.ev(`(setAside([{ host: record.id, aside: 3, volume: ${J(W)}, ...${J(x)} }]), window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`); await has("older copy"); };
  await apart({ goes: 1799304800 }); ok((await has("An older copy will be deleted on January ")) && (await off("Delete it")) === null && (await has("saved in Cloud")), "an older copy that is being deleted: until when, beside the one that is saved to", await text());
  await press("Keep the older copy"); ok((await has("An older copy is kept, since ")) && (await has("Nothing new is saved to it.")) && (await told("hosts/keep")) === J([{ host: LAB, aside: 3 }]), "…kept: that one alone", [await text(), await told("hosts/keep")]);
  await press("Delete it"); ok((await has("Delete the older copy with all its versions?")) && (await told("hosts/delete")) === "[]", "…to delete it is asked twice", await text());
  await press("Delete the older copy"); await has("An older copy will be deleted on "); { const [p] = JSON.parse(await told("hosts/delete")); ok(p?.aside === 3 && p.signer === "dev1" && (await P.ev(`page.asked.includes(${J("press " + W)})`)) && !(await P.ev(`page.asked.includes(${J("press " + V)})`)), "…and signed for that copy, not for the one that is saved to", [p, await P.ev("page.asked")]); }
  await apart({ goes: 1799304800, stands: true }); ok((await has("You asked to delete an older copy. It stays until you say so again.")) && (await off("Delete it")) === false && (await off("Keep the older copy")) === false, "a press for it that doesn't count any more", await text());
  const ABOUT = { name: "Lab", folder: "/home/a/work", home: "/home/a", generation: 41, at: 1780000000000 };
  await apart({}, { about: ABOUT }); await press("Restore the older copy…");
  ok((await has("Restore an older copy of Lab")) && (await has("It's ~/work, as it was on ")) && (await has("Choose a new or an empty folder.")) && (await P.ev(`dlg().querySelector("input").value`)) === "~/work older copy" && (await P.ev("page.read")).includes("&aside=3&key=HEAD"), "to restore it: which folder it is and of when, and a folder of its own is proposed", [await text(), await P.ev("page.read")]); await picture("25-aside-back");
  await press("Restore the older copy"); await P.until("!!host.restored", 5000).catch(() => {});
  ok((await P.ev(`JSON.stringify([host.restored?.volume, host.restored?.password, host.restored?.older, host.restored?.generation, host.restored?.folder, host.restored?.snapshot ?? null])`)) === J([W, "old key", "c".repeat(64), 41, "/home/a/work older copy", null]) && (await told("hosts/restore")) === J([{ host: LAB, aside: 3 }]), "…that very one, with its own key, and only into a new or an empty folder", [await P.ev("host.restored ?? null"), await told("hosts/restore")]);
  await apart({}); await press("Restore the older copy…"); ok((await has("Restore an older copy of Lab")) && (await P.ev(`dlg().querySelector("input").value`)) === "~/Lab older copy", "one that says nothing of itself: by the host's name", await text());
  await apart({}, { swapped: V }); await press("Restore the older copy…"); await has("Restore an older copy of Lab"); await press("Restore the older copy"); ok((await has("That copy isn't the one in Cloud any more.")) && !(await P.ev("!!host.restored")), "the site names another copy: nothing is restored", await text());
  await apart({}, { opens: {} }); await press("Restore the older copy…"); ok((await has("This browser can't open that copy. Try one that is approved for your account.")) && !(await P.ev("!!host.restored")), "a browser that can't open it says so", await text());
  await savedOne(); await P.ev(`(setPlace({ kept: 1798790000 }), window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`); ok(await has("You kept this copy on January "), "a copy that was kept after all: since when", await text());

  // ---- the plan ended, and there's one again while the computer can't reach the site
  const says = (more, room) => P.ev(`(page.room = ${J(room)}, page.L.notify.forEach((f) => f("drive.changed", { ...host.status, seals: true, ...${J(more)} })), true)`), line = (re) => P.until(`${re}.test(window.line() ?? "")`, 5000).then(() => true, () => false);
  await savedOne(); await says({ state: "stopped", why: "reading" }, { max: 5e9, used: 1e9, reading_only: true });
  ok(await line(/your account has no plan now/) && (await says({ state: "offline" }, { max: 5e9, used: 1e9, reading_only: true }), await line(/your account has no plan now/)), "no plan now: the line says so, also while the computer is offline", await P.ev("window.line()"));
  await says({ state: "offline" }, { max: 5e9, used: 1e9 });
  ok(await P.until(`!/plan/.test(window.line() ?? "plan")`, 5000).then(() => true, () => false), "a plan again, and the computer still offline: nothing is said of the plan", await P.ev("window.line()"));

  // ---- a saved copy that the recovery code can't open is never said to be saved, and no more
  const shutNow = async (set, at = {}) => { await savedOne(set); await P.ev(`(setPlace(${J(at)}), window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`); };
  const lineIs = (re) => P.until(`${re}.test(window.line() ?? "")`, 5000).then(() => true, () => false);
  for (const how of ["sign_in", "failed"]) {
    await shutNow({ how }); ok((await lineIs("/^saved, but your recovery code can't open it yet$/")) && (await has("Only browsers paired with that computer open this copy yet, not your recovery code.")) && (await off(how === "sign_in" ? "Sign in again" : "Try again")) === false, `${how}: the line says that it's saved and what is missing, and the dialog has the button`, [await P.ev("window.line()"), await text()]);
    if (how === "sign_in") await picture("21-shut");
  }
  await P.ev(`(page.how = "sealed", true)`); await press("Try again"); ok((await lineIs("/^saved in Cloud /")) && (await has("Your other browsers and your recovery code open this copy too.")), "…once it's sealed, the line says when it was saved", [await P.ev("window.line()"), await text()]);
  await shutNow({ ready: "no_code", how: "none" }); ok((await lineIs("/^saved, but you have no recovery code for it yet$/")) && (await has("You have no recovery code, so if you lose Lab and your browsers, nobody can open this copy.")), "no recovery code at all: said the same way", [await P.ev("window.line()"), await text()]); await picture("22-no-kit");
  await P.ev(`(way.open = () => () => { window.went = true; }, true)`); await press("Make your recovery kit"); ok((await P.ev("window.went === true")) && (await has("Go on")), "…with the page's own way to one", await text());
  await press("Go on"); ok((await has("You have no recovery code yet.")) && (await has("Make your recovery kit")), "…not made yet: that's said, and the way to it stays", await text());
  await P.ev(`(page.ready = "ready", page.how = "sealed", true)`); await press("Make your recovery kit"); await press("Go on"); ok(await lineIs("/^saved in Cloud /"), "…made: the copy is sealed for it, and the line says so", await P.ev("window.line()"));
  await shutNow({ ready: "unsaved" }); ok((await lineIs("/^saved, but you haven't saved your recovery code yet$/")) && (await off("Save your recovery code")) === false, "a recovery code that wasn't saved", await text());
  await shutNow({ how: "none", ready: "not_approved" }, { opens: false }); ok((await lineIs("/can't open it yet/")) && (await has("approve it for your account")), "the site says that nothing it has opens it: said, also in a browser that has no keys", [await P.ev("window.line()"), await text()]);
  await shutNow({ how: "none", ready: "not_approved" }); ok(await lineIs("/^saved in Cloud /"), "a browser that can't tell says nothing of it");
  await shutNow({ how: "sealed" }, { opens: false }); ok(await lineIs("/^saved in Cloud /"), "sealed by this browser just now: what the site said before doesn't count", await P.ev("window.line()"));

  // (a browser that never met the host, and the host is away)
  const strange = async (at, more = "") => { await P.ev(`(() => { try { sessionStorage.clear(); } catch {} sessionStorage.page = ${J("")} + JSON.stringify({ place: { host: ${J(LAB)}, volume: ${J(V)}, on: true, ...${J(at)} } }); return true; })()`); await P.send("Page.navigate", { url: `${OURS}/agents/?${++count0}` }); await P.until(`window.ready === true && location.search === "?${count0}"`, 20000); await P.ev(`(show(), ${more || "true"})`); await P.until(`!!dlg() && !/Checking/.test(dlg().innerText)`, 10000); };
  await strange({ opens: false }); ok(await P.until(`/^only a browser or computer paired with it can open its copy in Cloud; the recovery kit can't yet$/.test(only() ?? "")`, 5000).then(() => true, () => false), "a copy that nothing here opens, nor the account's keys: Files can say why", await P.ev("only()"));
  await strange({ opens: true }); await strange({}); ok((await P.ev("only()")) === null, "…one that they open, or of which the site says nothing: no such word", await P.ev("only()"));
  await shutNow({ how: "none", ready: "not_approved" }, { opens: false }); ok((await P.ev("only()")) === null, "…nor in a browser that is paired and opens it", await P.ev("only()"));

  // ---- folders that a program can make again: asked where the copy has them, and saved until the person says otherwise
  const VENV = { path: "code/<b>venv</b>", files: 2100, bytes: 52_428_800, more: true, was: true }, CACHE = { path: "code/target", files: 1, bytes: 1_048_576, was: false };
  const madeNow = async (made, said) => { await savedOne(); await P.ev(`(Object.assign(host.status, ${J({ made, said })}), host.calls = [], host.made = [], page.L.notify.forEach((f) => f("drive.changed", { ...host.status, seals: true })), true)`); };
  const chose = () => P.ev("JSON.stringify(host.made)"), QUESTION = "code/<b>venv</b> looks like something a program can make again (at least 2,100 files, 50 MB). It's in your saved copy. Go on saving it?";
  await madeNow(); await new Promise((r) => setTimeout(r, 200));
  ok(!/program can make/.test(await text()) && !(await P.ev(`!!dlg().querySelector("[class*=sb-drive-made]")`)), "a computer that names no such folder: nothing is said of any", await text());
  await madeNow({ n: 23, list: [VENV, CACHE] });
  ok((await has(QUESTION)) && (await has("Until you answer, it goes on being saved.")) && (await chose()) === "[]", "a folder that a program can make again, and that the copy has: asked, by its own name, and nothing is told to the computer before", await text()); await picture("20-made");
  ok((await text()).includes("Left out, as a program can make it again: code/target") && (await P.ev(`[...dlg().querySelectorAll(".sb-drive-made")].length`)) === 1 && (await P.ev(`!dlg().querySelector(".sb-drive-made-left").open`)), "…one that its program marked as a cache: said quietly, without a question", await text());
  ok((await text()).includes("And 21 more like these."), "…and how many more there are than were listed", await text());
  await press("Leave it out"); await P.until(`!!dlg()?.querySelector(".sb-drive-made-said")`, 5000).catch(() => {});
  ok((await chose()) === J([{ path: VENV.path, keep: false }]) && !(await text()).includes("Go on saving it?") && (await P.ev(`dlg().querySelector(".sb-drive-made-said")?.textContent ?? ""`)).includes(`${VENV.path}: left out`), "Leave it out: that folder alone is told, the question goes, and the choice stands there", [await chose(), await text()]);
  await P.ev(`(dlg().querySelector(".sb-drive-made-said").open = true, true)`); await P.ev(`(dlg().querySelector(".sb-drive-made-said button").click(), true)`); await P.until(`/: saved/.test(dlg()?.querySelector(".sb-drive-made-said")?.textContent ?? "")`, 5000).catch(() => {});
  ok((await chose()) === J([{ path: VENV.path, keep: false }, { path: VENV.path, keep: true }]) && (await P.ev(`dlg().querySelector(".sb-drive-made-said").textContent`)).includes(`${VENV.path}: saved`), "…and can be changed", await chose());
  await madeNow({ n: 1, list: [CACHE] }); await has("code/target"); await P.ev(`(dlg().querySelector(".sb-drive-made-left button").click(), true)`); await P.until("host.made.length === 1", 5000).catch(() => {});
  ok((await chose()) === J([{ path: CACHE.path, keep: true }]), "Save it too, for one that was left out", await chose());
  await madeNow({ n: 1, list: [VENV] }); await has(QUESTION); await P.ev("(page.changed = true)"); await press("Go on saving it");
  ok((await has("code/env looks like something a program can make again (5 files,")) && !(await text()).includes(VENV.path) && (await has("isn't there any more")), "it changed since: what there is now is asked, and it's said why", await text());
  await madeNow({ n: 1, list: [VENV] }); await has(QUESTION); await P.ev(`(page.L.client = null, page.L.notify.forEach((f) => f("drive.changed", { ...host.status, seals: true })), true)`); await P.until(`!button("Leave it out")`, 5000).catch(() => {});
  ok((await text()).includes(QUESTION) && (await off("Leave it out")) === null && (await off("Go on saving it")) === null, "the computer isn't reached: still said, with nothing to press", await text());

  // ---- a copy that isn't the newest known of: put back only for the person's yes, that one alone
  await start({}); await has("saving in Cloud…");
  const older = async (asks) => { await P.ev(`(host.status = { ...host.status, state: "saved", saved: { time: 1790000000000, files: 3, bytes: 9, left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] } }, restore: { folder: "/home/a/back", state: "stopped", why: "older", ...${J(asks)} } }, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.access")`, 10000); await P.ev(`(show(), true)`); };
  await older({ asks: { snapshot: "a".repeat(64), time: 1780000000000, volume: V } });
  ok((await has("Nothing was restored to ~/back: Cloud has an older copy than the last one that was saved, or another one. It's from ")) && !/go on from there/.test(await text()) && (await P.ev(`!!button("Restore the older copy…")`)), "an older copy: nothing was put back, it's said from when it is, and that one can be asked for", await text()); await picture("12-older");
  await press("Restore the older copy…");
  ok((await has("Restore an older copy of Lab")) && (await has("Choose a new or an empty folder.")) && (await has("What was saved in that one may be missing here.")) && (await P.ev(`dlg().querySelector("input").value`)) === "~/work restored", "…what may be missing is said first, and a folder of its own is proposed", await text()); await picture("13-older-asked");
  await press("Restore the older copy"); await has("Restored to ~/work restored");
  ok((await P.ev(`JSON.stringify([host.restored?.older, host.restored?.snapshot, host.restored?.at, host.restored?.folder])`)) === J(["a".repeat(64), "b".repeat(64), 1790000000000, "/home/a/work restored"]), "…and that very one is asked for, with the newest that's known", await P.ev("host.restored ?? null"));
  ok((await P.ev(`JSON.stringify(page.kept.get(record.id).snapshot)`)) === J({ id: "b".repeat(64), at: 1790000000000 }), "the newest version's name is kept with the time it belongs to", await P.ev("page.kept.get(record.id)"));
  // (an older page raised the time alone: the name isn't that version's)
  await P.ev(`(page.kept.set(record.id, { ...page.kept.get(record.id), at: 1790000000001 }), true)`); await press("Restore…"); await has("Restore the copy of Lab"); await press("Restore"); await P.until("host.restored?.at === 1790000000001", 5000).catch(() => {});
  ok((await P.ev("host.restored?.at === 1790000000001 && host.restored.snapshot === undefined")), "…and a name of another time isn't sent", await P.ev("host.restored")); await P.ev(`(page.kept.set(record.id, { ...page.kept.get(record.id), at: 1790000000000 }), true)`);
  await press("Restore…"); await has("Restore the copy of Lab"); await press("Restore"); await P.until(`host.restored?.older === undefined`, 5000).catch(() => {});
  ok((await P.ev(`host.restored?.older === undefined`)), "the yes was for that once: the next time none goes along", await P.ev("host.restored"));
  // (one under way: slower for others on the line, where that computer can)
  const restoring = async (r) => { await P.ev(`(host.status = { ...host.status, restore: { folder: "/home/a/back", state: "running", progress: { files: 1, bytes: 1, ofFiles: 3, ofBytes: 9 }, ...${J(r)} } }, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.access")`, 10000); await P.ev(`(show(), true)`); };
  await restoring({}); await P.until(`!!button("Stop restoring")`, 5000).catch(() => {}); ok(await P.ev(`!!button("Stop restoring") && !button("Go gently")`), "being put back, by a computer that can't give way: only Stop");
  await restoring({ gentle: false }); await P.until(`!!button("Go gently")`, 5000).catch(() => {}); await press("Go gently"); ok(await P.until(`host.calls.includes("drive.restoreGently") && !button("Go gently") && !!button("Stop restoring")`, 5000).then(() => true, () => false), "…or it gives way to others on the line, once it's asked to", await text());
  await restoring({ state: "stopped", why: "room" }); ok(await has("there isn't enough room on the disk: up to 1 GB of it stays free"), "no room on the disk: how much stays free, too", await text());
  await older({ asks: { snapshot: "a".repeat(64), time: 1780000000000, volume: "v_bbbbbbbbbbbbbbbbbbbbbb" } });
  ok((await has("Nothing was restored to ~/back")) && (await P.ev(`!button("Restore the older copy…")`)), "…of a copy that isn't in Cloud any more: no button for it", await text());

  // ---- a site that deletes at once promises no days
  await open(OURS, { atOnce: true }); await press("Save in Cloud"); await has("saving in Cloud…"); await press("Delete the copy");
  ok((await has("The copy is deleted at once, for good.")) && !/7 days|you can keep it/.test(await text()), "a site that says of a copy who signs for it, and not that it waits: no days are promised", await text());
  await savedOne(); await press("Delete the copy"); await has("after 7 days"); await P.ev(`(page.atOnce = true)`); await press("Delete it");
  ok((await has("Nothing was deleted: the site would delete the copy sooner now than was said.")) && !(await P.ev("(page.pressed ?? []).length")) && (await P.ev("host.status.on")), "it's put back to before, after that was said: nothing is pressed", [await text(), await P.ev("page.pressed")]);
  await open(OURS, { days: 3 }); await press("Save in Cloud"); await has("saving in Cloud…"); await press("Delete the copy"); ok(await has("The copy is deleted after 3 days, and until then you can keep it."), "the number is the site's", await text());
  await start({ how: "other" }); ok((await has("with all its versions: that takes 7 days")), "…with another key in the way: the days, where the site waits", await text());
  await start({ how: "other", atOnce: true }); ok((await has("with all its versions. That happens at once, for good.")), "…and none where it doesn't", await text());

  // ---- the computer says no, and used the grant before
  await open(OURS, { refuses: "sign for it" }); await P.ev(`(page.L.client.call = ((was) => async (m, p) => (m === "drive.on" ? { error: { code: 1, message: "no" } } : was(m, p)))(page.L.client.call), true)`); await press("Save in Cloud");
  ok((await P.until(`(page.offs ?? []).length === 1`, 5000).then(() => true, () => false)) && (await P.ev(`JSON.stringify([page.offs, page.pressed.map((x) => x.grant)])`)) === J([[{ host: LAB, grant: "g1" }], ["g1"]]), "the new place can't be deleted: its grant ends all the same", await P.ev("[page.offs, page.pressed]"));

  // ---- a copy that may lack files
  for (const [x, say, l] of [[{ whole: false, doubt: 1798700000 }, "This copy may not be whole: some of its files may be missing.", "its copy in Cloud may not be whole"], [{ whole: false }, "It couldn't be checked just now whether this copy is whole.", "can't tell now whether its copy in Cloud is whole"]]) {
    await open(OURS, {}); await press("Save in Cloud"); await has("saving in Cloud…");
    await P.ev(`(setPlace(${J(x)}), host.status = { ...host.status, state: "saved", saved: { time: Date.now() - 60000, files: 3, bytes: 9 } }, window.ready = false, reload(), true)`); await P.until(`window.ready === true && host.calls.includes("drive.status")`, 10000); await P.ev(`(show(), true)`);
    ok((await has(say)) && (await P.ev("line()")) === l && !/saved in Cloud/i.test(await text()) && (await P.ev(`!!button("Restore…")`)), `${J(x)}: said in the dialog and in Files, and nowhere that it's saved`, [await text(), await P.ev("line()")]);
    await press("Delete the copy"); await press("Delete it"); await has("This copy will be deleted on "); await press("Keep it");
    ok((await has("The copy stays, but it may not be whole.")) && (await has(say)), "…also once it's kept after all", await text());
  }
  // ---- somebody's own site
  await open(THEIRS, { ready: "no_code", seals: false }); ok((await text()).includes("Your recovery code can't open this folder. Only browsers paired with Lab can. If you lose Lab and all of them, nobody can.") && (await off("Save in Cloud")) === false, "somebody's own site: said that no code opens it, and it can be saved", await text()); await picture("8-self-hosted");
  await press("Save in Cloud"); ok((await has("saving in Cloud…")) && (await calls()) === "drive.on", "…at once, as before", [await text(), await calls()]);
  await open(THEIRS, {}); ok((await text()).includes("Your recovery code can't open this folder yet."), "…and where the account has a code: not yet", await text()); await picture("9-self-hosted-code");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await open(OURS, {}); ok((await P.ev("document.documentElement.scrollWidth <= 390 && dlg().getBoundingClientRect().right <= 390")), "on a phone it fits"); await picture("10-phone"); await start({ how: "sign_in" }); await has("Sign in again to begin"); await picture("11-phone-sign-in");
  ok(P.errors.length === 0, "no error on the page", P.errors);
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await B.close(); }
console.log(`first-save: ${failures ? `${failures} of ${count} FAILED` : `all ${count} passed`}`);
process.exit(failures ? 1 : 0);
