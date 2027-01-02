// ci: web-hosts.1 order=92 chrome
// A folder put away, and brought back (page/put-away.ts, page/put-away-says.ts), in headless Chrome. The computer is a stand-in.
//   - what the computer found is shown before anything is asked of it, and the yes names exactly that, with what's left out;
//   - what stops it, what needs a yes of its own, and too little room: no button then;
//   - names of files are text, never markup;
//   - how far it is, what became of it, and nothing said that the computer didn't say;
//   - no answer: said as such, and nothing is sent a second time.
//   CHROME=google-chrome node web/agents/test-put-away.mjs          (PICTURES=/dir: each state as a picture)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, PICTURES = process.env.PICTURES;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const LOOK0 = { id: "i1", sum: "s", folder: "/home/a/work", files: 12345, folders: 40, links: 2, bytes: 3.4e9, stops: [], asks: [], again: [], againMore: 0, out: { n: 0, paths: [] }, needs: 3.5e9, free: 12e9 };
/** in place of the modules that reach the computer, the account's keys and the copy itself */
const STUBS = {
  "agents/page/dom": `export const toast = () => {};`,
  "agents/page/hosts": ``,
  "agents/page/host-live": `export const linkOf = () => page.L, openLink = async () => false;`,
  "workspace/hostlink/host-copy": `export const hostCopy = () => ({});`,
  "workspace/hostlink/copy-access": `export const accessStore = () => ({ get: async (h) => page.kept.get(h) ?? null, put: async (h, a) => void page.kept.set(h, a), saw: async () => {}, mark: async () => {}, marked: async () => null, drop: async (h) => void page.kept.delete(h), keepOnly: async () => {} });`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ ready: async () => { page.asked.push("ready"); await page.slow; return page.ready; }, seal: async (h, v, p) => { page.asked.push("seal " + p); return p === "another" ? "other" : page.how; }, open: async () => null, press: async (v, at) => { page.asked.push("press " + v); return page.keys === false ? null : { at, signer: "dev1", sig: "s".repeat(86) }; } });`,
  "workspace/sign-in-again": `export const signInAgainUrl = () => "/again", signedInAgain = async () => { page.how = page.after; };`,
};
const dir = mkdtempSync(join(tmpdir(), "sb-put-away-"));
writeFileSync(join(dir, "entry.ts"), `export * from ${J(join(here, "page/put-away.ts"))}; export * from ${J(join(here, "page/put-away-says.ts"))}; export { keysWay } from ${J(join(here, "page/host-drive.ts"))}; export { setAccountHere } from ${J(join(here, "page/account-here.ts"))}; export { OWNER_KEY, HOSTS_KEY } from ${J(join(here, "../workspace/hostlink/sign-out.ts"))}; export { SIGNED_IN_KEY } from ${J(join(here, "../workspace/signed-in.ts"))};`);
writeFileSync(join(dir, "build.mjs"), `const S = ${J(STUBS)}; const r = await Bun.build({ entrypoints: [${J(join(dir, "entry.ts"))}], target: "browser", plugins: [{ name: "stand-ins", setup(b) { b.onLoad({ filter: new RegExp("/web/(" + Object.keys(S).join("|") + ")\\\\.ts$") }, (f) => ({ contents: S[f.path.match(/\\/web\\/(.+)\\.ts$/)[1]], loader: "js" })); } }] }); if (!r.success) { console.error(r.logs.join("\\n")); process.exit(1); } process.stdout.write(await r.outputs[0].text());`);
const js = execFileSync("bun", [join(dir, "build.mjs")], { encoding: "utf8", maxBuffer: 64 << 20, cwd: here });
rmSync(dir, { recursive: true, force: true });
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}<body><script type="module">
window.page = { kept: new Map(), asked: [], L: null };
const host = (window.host = { calls: [], look: ${J(LOOK0)}, looks: 0, run: null, folders: [] });
const does = {
  "fs.home": () => ({ home: "/home/a" }), "away.look": () => ({ look: "l" + ++host.looks }), "away.unlook": () => ({}),
  "away.looked": () => (host.slow ? { seen: { files: 7, bytes: 5000 } } : { folder: host.look }),
  "away.put": () => ({ run: "r1" }), "away.back": () => ({ run: "b1" }), "away.run": () => ({ run: host.run }), "away.stop": () => { host.run = { ...host.run, state: "stopped" }; return {}; }, "away.folders": () => ({ folders: host.folders, measured: host.measured }), "away.still": () => ({ still: host.still }), "away.show": () => ({}), "away.keep": () => host.keep ?? {}, "away.set": (p) => { host.run = { ...host.run, gently: p.gently }; return {}; },
};
const record = { id: "llllllllllllllllllllllllll", name: "Lab", key: "k", port: 7000, paired: 1 };
page.L = { record, gen: 1, state: new Set(), notify: new Set(), client: { call: async (m, p) => { host.calls.push([m, p]); if (host.silent === m) return { }; if (host.no?.[0] === m) return { error: { code: 1, message: host.no[1] } }; return { result: does[m](p) }; } } };
window.fetch = async () => new Response("", { status: 404 });
const m = (window.m = await import("/s.js"));
localStorage.setItem(m.OWNER_KEY, "a"); localStorage.setItem(m.SIGNED_IN_KEY, "a"); m.setAccountHere("a");
window.put = () => m.openPutAway(record, "/home/a/work"); window.back = () => m.openBringBack(record); window.can = () => m.canPutAway(record);
window.dlg = () => document.querySelector("dialog.sb-away-dlg[open]");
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
  await P.send("Page.navigate", { url: "https://sagebrush.space/agents/" });
  await P.until("window.ready === true", 20000);
  const text = () => P.ev(`dlg()?.innerText ?? ""`), has = (t, ms = 5000) => P.until(`(dlg()?.innerText ?? "").includes(${J(t)})`, ms).then(() => true, () => false);
  const press = (l) => P.ev(`(() => { const b = button(${J(l)}); if (!b || b.disabled) return false; b.click(); return true; })()`), off = (l) => P.ev(`button(${J(l)})?.disabled ?? null`);
  const sent = (m) => P.ev(`host.calls.filter((c) => c[0] === ${J(m)}).map((c) => c[1])`);
  const shut = () => P.ev(`(dlg()?.close(), true)`);
  const open = async (look = {}, more = {}, how = "put") => { await shut(); await P.ev(`(localStorage.removeItem("sagebrush-put-away-runs"), Object.assign(host, { calls: [], look: { ...${J(LOOK0)}, ...${J(look)} }, run: null, silent: null, no: null, slow: false }, ${J(more)}), ${how}(), true)`); };
  const run = ({ still, ...r }) => P.ev(`(host.still = ${J(still ?? "unsure")}, host.run = { run: "r1", kind: "away", folder: "/home/a/work", by: null, at: ${J(new Date().setHours(14, 5, 0, 0))}, ...${J(r)} }, true)`);
  const tick = (part) => P.ev(`([...dlg().querySelectorAll("label")].find((l) => (${J(part)} === "No" ? l.textContent === "No" : l.textContent.includes(${J(part)}))).querySelector("input").click(), true)`), ALONE = "No";
  const picture = async (name) => { if (PICTURES) writeFileSync(join(PICTURES, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };

  // ---- the look
  await open({}, { slow: true }); ok((await has("Looking at what's in it… 7 files, 4.9 KB")) && (await off("Close the folder")) === null && !(await sent("away.put")).length, "while it looks: how far, and nothing to press but Cancel", await text());
  await press("Cancel"); ok(await P.until(`host.calls.some((c) => c[0] === "away.unlook" && c[1].look === "l" + host.looks)`, 3000).then(() => true, () => false), "Cancel ends the look on the computer too");
  await open(); await has("12,345 files");
  let t = await text(); ok(t.includes("/home/a/work") && t.includes("It needs 3.26 GB in Cloud; 11.18 GB is free.") && t.includes("Until then the folder stays where it is.") && t.includes("nobody can open these files, not even us") && (await off("Close the folder")) === true, "what's in it, what it needs, and what happens", t);
  await tick(ALONE); ok((await off("Close the folder")) === false && !(await sent("away.put")).length, "only once the person says that no other program keeps it the same elsewhere"); await picture("1-facts");
  await run({ state: "running", step: "save", done: 1, of: 4 }); await press("Close the folder");
  ok((await has("Saving it in Cloud… 25%")) && (await has("Keep this page open until it's done")) && J(await sent("away.put")) === J([{ path: "/home/a/work", id: "i1", leave: [], agreed: [] }]), "the yes names what was shown", await sent("away.put")); await picture("2-running");
  for (const w of ["place", "synced", "unsaid", "fixed", "unreadable", "owner", "rights", "special", "name", "disk", "tied", "tracked", "deep", "many", "list", "changing", "extras", "link", "network", "kind", "new-one"]) {
    await open({ stops: [{ why: w, n: 7, paths: ["a/<img src=x onerror=window.bad=1>", "b", "c", "d", "e", "f"] }] }); await has("It can't be closed:"); const s = await text();
    ok((await off("Close the folder")) === null && s.includes("<img src=x") && s.includes("and 2 more") && (w !== "new-one" ? !s.includes("Something in it can't") : s.includes("Something in it can't be closed:")) && !(await P.ev("window.bad ?? 0")), `${w}: it stops, by name, and a name is only text`, s);
    if (w === "tied") await picture("3-stops");
  }
  await open({ asks: [{ why: "hard", n: 3, paths: ["x/one"] }], again: [{ path: "node_modules", files: 9000, bytes: 2e8 }, { path: "web/.venv", files: 10, bytes: 1e6 }], againMore: 4, out: { n: 1, paths: ["to/etc"] } });
  await has("3 files have a second name"); t = await text();
  ok((await off("Close the folder")) === true && t.includes("Leave out node_modules: 9,000 files, 191 MB") && t.includes("4 more like these are saved.") && t.includes("1 link leads out of the folder") && (await P.ev(`[...dlg().querySelectorAll("input")].every((b) => !b.checked)`)), "hard links need a yes of their own; nothing is ticked beforehand", t);
  await picture("4-asks");
  await tick("node_modules"); ok((await off("Close the folder")) === true, "…leaving something out is not that yes"); await tick("second name"); ok((await off("Close the folder")) === true, "…nor is the yes to hard links all"); await tick(ALONE); await run({ state: "running", step: "save" }); await press("Close the folder"); await has("Saving it in Cloud…");
  ok(J(await sent("away.put")) === J([{ path: "/home/a/work", id: "i1", leave: ["node_modules"], agreed: ["hard"] }]), "what was ticked goes along", await sent("away.put"));
  await open({ asks: [{ why: "group", n: 2, paths: ["shared"] }] }); await has("2 entries belong to another group"); await tick(ALONE); ok((await off("Close the folder")) === true && (await text()).includes("They come back in your own group"), "another group: a yes of its own", await text()); await tick("another group"); await run({ state: "running", step: "save" }); await press("Close the folder"); await has("Saving it"); ok(J((await sent("away.put"))[0]?.agreed) === J(["group"]), "…and it goes along", await sent("away.put"));
  await open({ asks: [{ why: "later", n: 1, paths: ["q"] }] }); await has("can't ask for yet"); await tick(ALONE); ok((await has("a yes that this page can't ask for yet")) && (await off("Close the folder")) === true, "something this page doesn't know: no yes to it here");
  await open({ free: 1e9 }); await has("only 954"); await tick(ALONE); ok((await has("only 954 MB is free")) && (await off("Close the folder")) === true, "too little room: said, and it can't begin", await text());
  await open({ free: null }); await has("couldn't be told"); await tick(ALONE); ok((await has("How much is free there couldn't be told.")) && (await off("Close the folder")) === false, "room that isn't known isn't said to be there", await text());
  await open({}, { no: ["away.put", "it changed since"] }); await has("12,345 files"); await tick(ALONE); await press("Close the folder");
  ok((await has("it changed since")) && (await P.until("host.calls.filter((c) => c[0] === 'away.look').length === 2", 3000).then(() => true, () => false)) && (await has("12,345 files")), "refused: why, and it's looked at again", await text());
  await open({}, { silent: "away.put" }); await has("12,345 files"); await tick(ALONE); await press("Close the folder");
  ok((await has("It may have begun")) && (await off("Close the folder")) === null && (await sent("away.put")).length === 1, "no answer: it isn't sent again, nor said to have failed", await text());
  await open({}, { no: ["away.look", "that folder isn't there"] }); ok((await has("that folder isn't there")) && (await off("Look again")) === false, "no look: why");

  await open({ files: 5 }); await has("5 files"); await tick("Yes, or I don't know"); ok((await has("Then it can't be closed: it would go there too.")) && (await off("Close the folder")) === true && (await text()).includes("Is this folder kept the same on other devices by another program?"), "another program keeps it the same elsewhere, or they don't know: that ends it", await text());
  await tick(ALONE); ok((await off("Close the folder")) === false && !(await text()).includes("Then it can't"), "…till they say no");
  // (how long it takes: only what was measured there)
  ok((await text()).includes("How long it takes to close hasn't been measured on Lab yet.") && (await text()).includes("How long it takes to open hasn't been measured on Lab yet."), "nothing measured: said, and no number", await text());
  await open({ measured: { put: { bytes: 2 ** 30, ms: 60000, at: 5 }, back: { bytes: 2 ** 30, ms: 6000, at: 5 }, read: { bytes: 2 ** 30, ms: 6000, at: 5 } } }); await has("12,345 files"); ok(!(await text()).includes("100 GB takes") && (await text()).split("hasn't been measured on Lab yet").length === 4, "what was measured isn't shown yet, whatever comes", await text());
  await P.ev(`(m.speed.shown = true)`);
  await open({ bytes: 10 * 2 ** 30, measured: { put: { bytes: 2 ** 30, ms: 60000, at: Date.UTC(2026, 11, 3, 20) }, back: { bytes: 2 ** 30, ms: 6000, at: Date.now() }, read: { bytes: 2 ** 30, ms: 720_000, at: Date.now() } } });
  ok((await has("100 GB takes about 2 hours to close, and this folder about 10 minutes, by what was measured on Lab: December 3 at ")) && (await has("100 GB takes about 10 minutes to open, and this folder about 1 minute, by what was measured on Lab: ")), "measured: for 100 GB and for this folder, and when", await text()); await picture("10-measured");
  ok((await text()).includes("Read everything back first\nIt takes about 2 hours more, by what was measured on Lab: ") && (await P.ev(`![...dlg().querySelectorAll("label")].find((l) => l.textContent.includes("Read everything back")).querySelector("input").checked`)), "reading everything back is theirs to choose, and what it costs is said", await text());
  await tick(ALONE); await tick("Read everything back"); await run({ state: "running", step: "save" }); await press("Close the folder"); await has("Saving it"); ok((await sent("away.put"))[0]?.read === true, "…and goes along only when it's chosen", await sent("away.put"));
  await open({ bytes: 10 * 2 ** 30, measured: { put: { bytes: 2 ** 30, ms: 60000, at: Date.now(), usual: 2 ** 30 / 120 } } }); ok(await has("100 GB takes about 3 hours to close, and this folder about 20 minutes"), "what is usual there counts, not the last one alone", await text());
  await open({ measured: { put: { bytes: 2 ** 30, ms: 60000, at: 5, limit: "brake" } } }); ok(await has("How long it takes to close hasn't been measured on Lab yet."), "measured while our own brake held it back: that says nothing");
  await open({}, { no: null }); await P.ev(`(page.L.client.call = ((was) => async (m, p) => (m === "away.looked" ? { result: { failed: "it went away" } } : was(m, p)))(page.L.client.call), dlg().close(), put(), true)`); ok(await has("it went away"), "the look failed: why"); await shut();
  await P.ev(`(window.ready = false, location.reload(), true)`); await P.until("window.ready === true", 20000); await open();

  // ---- how far it is, and what became of it
  await open(); await has("12,345 files"); await run({ state: "running", step: "read", done: 5, of: 5 }); await tick(ALONE); await press("Close the folder"); ok(await has("Fetching from the copy, to check it… 99%"), "not 100% while it runs", await text());
  await shut(); await P.ev("(host.calls = [], put(), true)"); ok((await has("Fetching from the copy, to check it… 99%")) && !(await sent("away.look")).length, "closed and opened again: the same run, and no second look");
  const TRASH = "Don't empty the Trash yet: our second copy isn't there yet.";
  const MOVE = "You can move this folder to the Trash.", NOT = "Don't move it yet.", C = { compared: new Date().setHours(14, 5, 0, 0) }, OK = { still: "here" };
  const states = [
    [{ state: "waits", waits: "code" }, ["until you have a recovery code"], []], [{ state: "waits", waits: "browser" }, ["waits for one of your account's browsers"], []], [{ state: "waits", waits: "copy" }, ["Saved in Cloud. " + NOT + " Our second copy isn't there yet."], [MOVE]], [{ state: "waits", waits: "keys" }, ["until the change to your browsers"], []],
    [{ state: "saved", ...C, ...OK }, ["Saved in Cloud and checked: 2:05 PM. Later changes aren't in it. Your recovery code wasn't tried.", MOVE], [NOT, "is in the Trash", "aren't saved", "read back", "compared"]],
    [{ state: "saved", ...C, ...OK, read: true }, ["checked: 2:05 PM. Everything was fetched and compared with the folder. Later", MOVE], [NOT]], [{ state: "saved", ...C }, [NOT + " It couldn't be confirmed just now"], [MOVE]], [{ state: "saved", ...C, still: "something new" }, [NOT], [MOVE]],
    [{ state: "saved", ...C, ...OK, fetched: 100 * 2 ** 20, second: C.compared + 60_000 }, ["checked: 2:05 PM. Every file here had the same contents as in the copy's list. Our second copy has read every piece. We fetched 100 MB as a trial, and they opened. Later changes aren't in it.", MOVE], [NOT, "Everything was"]],
    [{ state: "saved", ...C, ...OK, read: true, second: C.compared + 60_000 }, ["Everything was fetched and compared with the folder. Our second copy has read every piece. Later", MOVE], ["as a trial"]], [{ state: "saved", ...C, ...OK, fetched: 5000 }, ["as a trial"], ["Our second copy"]],
    [{ state: "trashed", ...C, fetched: 5000, second: C.compared + 60_000 }, ["The folder is in the Trash.", "Our second copy has read every piece. We fetched"], [TRASH]], [{ state: "stays", why: "site" }, ["still in its place, all of it", "Cloud can't hold folders this way yet. It's saved as before."], ["can't be told why", "Trash"]],
    [{ state: "saved", ...C, still: "changed" }, ["Changes since 2:05 PM aren't saved. " + NOT], [MOVE, "checked"]], [{ state: "saved", ...C, still: "gone" }, ["isn't in its place any more"], [MOVE, NOT]], [{ state: "saved", ...C, still: "gone", left: [{ path: "node_modules", files: 9000, bytes: 2e8 }] }, ["isn't in its place any more", "You left out, so it isn't in the copy: node_modules"], [MOVE]],
    [{ state: "stays", why: "unmoved" }, ["still in its place, all of it", "The folder couldn't be moved, so it wasn't removed either."], ["can't be told why", "Trash"]], [{ state: "stays", kind: "back", why: "names", names: ["Notes.txt", "notes.txt"] }, ["It wasn't opened.", "Some names differ only in capitals or accents", "Nothing was written over.", "Notes.txt\nnotes.txt"], ["can't be told why"]],
    [{ state: "trashed", where: "/home/a/.Trash/work" }, ["The folder is in the Trash.", TRASH, "It's in /home/a/.Trash/work"], []], [{ state: "removed" }, ["isn't on its computer any more"], []],
    [{ state: "saved", ...C, ...OK, left: [{ path: "node_modules", files: 9000, bytes: 2e8 }] }, [MOVE, "You left out, so it isn't in the copy: node_modules (9,000 files, 191 MB)."], []], [{ state: "trashed", left: [1, 2, 3, 4, 5, 6, 7].map((n) => ({ path: "d" + n, files: 1, bytes: 1 })) }, ["it isn't in the copy: d1 (1 file, ", "and 2 more."], ["d6"]], [{ state: "removed", left: [{ path: "x", files: 1, bytes: 1 }] }, ["You left out"], []],
    [{ state: "stays", why: "stop" }, ["all of it", "You stopped it."], ["Cloud gives"]], [{ state: "stays", why: "password" }, ["Your account can't open this copy", "The folder stays where it is."], ["can't be told why"]],
    [{ state: "stays", why: "busy", who: ["make"] }, ["still in its place, all of it", "Something is still working in it.", "make"], ["Trash"]], [{ state: "stays", why: "differs", names: ["a", "b"], namesTotal: 9 }, ["The copy wasn't the same as the folder.", "and 7 more"], ["Trash"]],
    [{ state: "stays", why: "late" }, ["It couldn't begin within a day of your yes."], ["can't be told why"]], [{ state: "stopped" }, ["It stopped before it was done."], ["Trash", "in its place"]], [{ state: "unclear" }, ["It can't be told how far this got."], ["Trash", "in its place"]], [{ state: "unknown" }, ["It can't be told how far this got."], ["Trash", "in its place", "failed"]],
  ];
  for (const [r, says, not] of states) {
    await run({ state: "running", step: "save" }); await shut(); await P.ev(`(localStorage.setItem("sagebrush-put-away-runs", JSON.stringify({ ["llllllllllllllllllllllllll\\n/home/a/work"]: "r1" })), true)`);
    await run(r); await P.ev("(put(), true)"); await has(says[0]); const s = await text();
    ok(says.every((x) => s.includes(x)) && not.every((x) => !s.includes(x)) && !/free(d|s) /i.test(s), `${J(r)}: said as it is`, s);
    if (r.still === "here" && !r.read) await picture("5-saved");
  }
  await run({ state: "saved", ...C, ...OK, show: true, keeps: true }); await shut(); await P.ev("(put(), true)"); await has(MOVE); await press("Show it in its files"); await press("It's still here, keep saving it");
  ok(await P.until(`["away.show", "away.keep"].every((m) => host.calls.some((c) => c[0] === m && c[1].run === "r1"))`, 3000).then(() => true, () => false), "still in its place: it can be shown there, and saved on"); await run({ state: "saved", ...C, still: "changed" });
  await run({ state: "saved", ...C, ...OK, keeps: true }); await P.ev(`(host.keep = { saved: false, free: 5 }, true)`); await has(MOVE, 8000); await press("It's still here, keep saving it");
  ok((await has("Nothing saves this folder here now. Cloud has this folder as it was on ", 8000)) && /as it was on \w+ \d+ at 2:05\sPM\. If you turn on saving for it, that begins a new copy, and this one stays\./.test(await text()), "nothing saves it here: what Cloud has, and from when", await text());
  await P.ev(`(host.keep = { saved: true }, true)`); await press("It's still here, keep saving it"); ok((await has("This folder goes on being saved here.", 8000)) && !(await text()).includes("Nothing saves"), "…or it goes on being saved"); await run({ state: "saved", ...C, still: "changed" });
  ok((await has("Changes since 2:05 PM aren't saved.", 8000)) && !(await text()).includes("Trash"), "changed after it was compared: what was said of the Trash goes", await text());
  await P.ev(`(host.run = { ...host.run, state: "running", step: "save" }, true)`); await shut(); await P.ev("(put(), true)"); await has("Saving it"); await press("Stop"); ok((await has("It stopped before it was done.")) && J(await sent("away.stop")) === J([{ run: "r1" }]), "Stop");
  await run({ state: "running", step: "save" }); await shut(); await P.ev(`(put(), true)`); await has("Saving it"); await P.ev(`(host.silent = "away.run", true)`); ok((await has("It isn't known how far it is.", 9000)) && !(await text()).includes("Saving it"), "the computer is silent: that's said, and nothing older stays", await text());
  await P.ev(`(host.silent = null, true)`); ok(await has("Saving it", 6000), "…and it goes on once it answers");

  await run({ state: "running", step: "save", gently: false }); await shut(); await P.ev("(put(), true)"); await has("Saving it"); await press("Go gently"); ok(await P.until(`!!button("Go at full speed")`, 5000).then(() => true, () => false), "it can go gently, and at full speed again");
  await P.ev(`(host.no = ["away.run", "no such run"], true)`); ok((await has("knows nothing of it any more", 5000)) && !!(await P.ev(`!!button("Look again")`)), "a run that computer doesn't know any more: said"); await P.ev(`(host.no = null, localStorage.setItem("sagebrush-put-away-runs", JSON.stringify({ ["llllllllllllllllllllllllll\\n/home/a/work"]: "r1" })), true)`);
  // ---- how fast it goes, by what this computer said of it
  const paced = (l) => P.ev(`(() => { const p = m.pace(); return ${J(l)}.map(([at, r]) => p({ state: "running", step: "save", of: 10e9, ...r }, at * 1000)); })()`), MB = 2 ** 20;
  let q = await paced([[0, { done: 0, of: 600 * MB }], [2, { done: 20 * MB, of: 600 * MB }], [10, { done: 100 * MB, of: 600 * MB }], [20, { done: 300 * MB, of: 600 * MB }]]);
  ok(q[0] === "" && q[1] === "" && q[2] === "100 MB of 600 MB, 10 MB a second now. This step takes less than a minute more at that speed." && q[3].includes("15 MB a second"), "its speed and what is left, once there are some seconds to go by", q);
  q = await paced([[0, { done: 0 }], [40, { done: 4000 * MB }], [80, { done: 4040 * MB }], [120, { done: 4080 * MB }]]); ok(q[3].includes(", 1.0 MB a second now") && q[3].includes("about 2 hours more"), "a line that got slower: the last half minute counts", q);
  q = await paced([[0, { done: 5 * MB }], [10, { done: 5 * MB }], [20, { done: 5 * MB, state: "waits" }], [30, { done: 50 * MB, step: "read" }], [31, { done: 60 * MB, step: "hold" }]]); ok(q.every((x) => x === ""), "nothing moves, it waits, another step, or one that isn't counted in bytes: no number", q);
  await run({ state: "running", step: "save", done: 0, of: 600 * MB }); await shut(); await P.ev("(put(), true)"); await has("Saving it"); await P.ev(`(setInterval(() => { if (host.run?.state === "running") host.run = { ...host.run, done: host.run.done + ${2 * MB} }; }, 500), true)`);
  ok(await has("a second now. This step takes", 12000), "it's shown while it runs", await text()); await picture("9-speed");
  await run({ state: "saved", ...C, ...OK }); await has(MOVE, 8000); ok(!(await text()).includes("a second now"), "…and gone when it's over", await text());

  // ---- bringing back
  ok((await P.ev("can()")) === true && (await P.ev(`(host.no = ["away.folders", "putting folders away isn't there yet"], can())`)) === false, "a computer that can't do it: known beforehand");
  const A = { folder: "f1", name: "~/<b>work</b>", computer: "Lab", here: true, files: 3, bytes: 5000, at: Date.now(), version: "v1", state: "final" };
  await open({}, { folders: [] }, "back"); ok(await has("No folder is closed."), "none is away");
  await open({}, { folders: [A, { ...A, folder: "f2", name: "~/half", state: "begun" }] }, "back"); await has("~/half"); t = await text();
  ok(t.includes("~/<b>work</b>") && t.includes("wasn't finished") && (await P.ev(`[...dlg().querySelectorAll("button")].filter((b) => b.textContent === "Open it…").length`)) === 1, "each with where it's from; one that wasn't finished can't be brought back", t); await picture("6-list");
  await press("Open it…"); await has("Choose a new or an empty folder."); await P.ev(`(dlg().querySelector("input").value = "work", true)`); await press("Open it"); ok((await has("Type a folder, such as")) && !(await sent("away.back")).length, "a folder that isn't one: nothing is sent");
  await P.ev(`(dlg().querySelector("input").value = "~/again", true)`); await run({ kind: "back", state: "waits", waits: "browser" }); await picture("7-where"); await press("Open it");
  ok((await has("waits for one of your account's browsers")) && J(await sent("away.back")) === J([{ folder: "f1", to: "/home/a/again", version: "v1" }]), "into the folder that was typed, that very version", await sent("away.back"));
  await run({ kind: "back", state: "back", where: "/home/a/again" }); ok((await has("The folder is here again. The copy in Cloud stays.")) && (await has("It's in /home/a/again")), "it's back, and where");
  await run({ kind: "back", state: "stays", why: "taken" }); ok((await has("It wasn't opened.", 8000)) && (await has("There's something in that folder already.")), "…or not, and why", await text());
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await open({ asks: [{ why: "hard", n: 3, paths: ["x".repeat(200)] }], again: [{ path: "y".repeat(200), files: 1, bytes: 1 }] }); await has("12,345"); ok(await P.ev("document.documentElement.scrollWidth <= 390 && dlg().scrollWidth <= dlg().clientWidth"), "on a phone it fits, with long names too"); await picture("8-phone");
  ok(P.errors.length === 0, "no error on the page", P.errors);
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await B.close(); }
console.log(`put-away: ${failures ? `${failures} of ${count} FAILED` : `all ${count} passed`}`);
process.exit(failures ? 1 : 0);
