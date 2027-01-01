// ci: web-hosts.1 order=94 chrome
// What a folder that's put away or brought back needs of a browser (page/away-browser.ts), in headless Chrome. The computer, the site and the
// account's keys are stand-ins.
//   - by itself: the folder's place is made, what opens it is sealed for the account, and only then the computer is told; and after the save,
//     what this browser saw as it opened the copy;
//   - a computer reads a copy only after the person's press, and only the folder they chose, as the copy itself says;
//   - what this browser can't do is said on the run, and the computer isn't told that it was done.
//   CHROME=google-chrome node web/agents/test-away-browser.mjs
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, PICTURES = process.env.PICTURES;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
const STUBS = {
  "agents/page/dom": `export const toast = () => {};`,
  "agents/page/hosts": ``,
  "agents/page/host-live": `export const linkOf = () => page.L, openLink = async () => false;`,
  "workspace/hostlink/host-copy": `export const hostCopy = () => ({});`,
  "workspace/hostlink/copy-access": `export const accessStore = () => ({ get: async () => null });`,
  "workspace/hostlink/opened-word": `export const openedWord = async (o) => { page.did.push(["word", o.host, o.folder, o.files, o.number, await o.kept(o.host, "vol1")]); if (page.word instanceof Error) throw page.word; return page.word; };`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ ready: async () => page.ready, seal: async (...a) => { page.did.push(["seal", ...a]); return page.how; }, open: async (h, v) => page.opens[v] ?? null, kept: async (h, v) => page.kept });`,
  "workspace/sign-in-again": `export const signInAgainUrl = () => "/again", signedInAgain = async () => { page.how = "sealed"; };`,
};
const dir = mkdtempSync(join(tmpdir(), "sb-away-browser-"));
writeFileSync(join(dir, "entry.ts"), `export * from ${J(join(here, "page/away-browser.ts"))}; export * from ${J(join(here, "page/put-away.ts"))}; export { sealAbout } from ${J(join(here, "../../host/src/drive/about.ts"))}; export { setAccountHere } from ${J(join(here, "page/account-here.ts"))}; export { OWNER_KEY } from ${J(join(here, "../workspace/hostlink/sign-out.ts"))}; export { SIGNED_IN_KEY } from ${J(join(here, "../workspace/signed-in.ts"))};`);
writeFileSync(join(dir, "build.mjs"), `const S = ${J(STUBS)}; const r = await Bun.build({ entrypoints: [${J(join(dir, "entry.ts"))}], target: "browser", plugins: [{ name: "stand-ins", setup(b) { b.onLoad({ filter: new RegExp("/web/(" + Object.keys(S).join("|") + ")\\\\.ts$") }, (f) => ({ contents: S[f.path.match(/\\/web\\/(.+)\\.ts$/)[1]], loader: "js" })); } }] }); if (!r.success) { console.error(r.logs.join("\\n")); process.exit(1); } process.stdout.write(await r.outputs[0].text());`);
const js = execFileSync("bun", [join(dir, "build.mjs")], { encoding: "utf8", maxBuffer: 64 << 20, cwd: here });
rmSync(dir, { recursive: true, force: true });
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("\n");
const F1 = "1".repeat(32), F2 = "2".repeat(32), LAB = "l".repeat(26), ATTIC = "k".repeat(26);
const html = `<!doctype html><meta charset="utf-8">${styles}<body><script type="module">
window.page = { did: [], ready: "ready", how: "sealed", kept: { password: "pwK", row: "R" }, word: null, opens: {}, L: null };
window.open = () => { page.did.push(["window"]); return null; };
const host = (window.host = { needs: [], folders: [], run: null, no: null });
const does = { "away.needs": () => ({ needs: host.needs }), "away.store": () => ({ password: "pw1" }), "away.sealed": () => { host.needs = []; return {}; }, "away.opened": () => { host.needs = []; return {}; }, "away.read": () => { host.needs = []; return {}; }, "away.run": () => ({ run: host.run }), "away.folders": () => ({ folders: host.folders }), "away.back": () => ({ run: "b1" }), "fs.home": () => ({ home: "/home/a" }) };
const record = { id: "${LAB}", name: "Lab", key: "k", port: 7000, paired: 1 };
page.L = { record, gen: 1, state: new Set(), notify: new Set(), client: { call: async (m, p) => { if (!["away.needs", "away.run", "away.folders", "fs.home"].includes(m)) page.did.push([m, p]); if (host.silent === m) return {}; if (host.no?.[0] === m) { if (host.no[2]) host.needs = []; return { error: { code: 1, message: host.no[1] } }; } return { result: structuredClone(does[m](p)) }; } } };
const m = (window.m = await import("/s.js"));
const about = async (pw, h, folder, name) => JSON.stringify({ snapshot: "a".repeat(64), about: await m.sealAbout(pw, { host: h, snapshot: "a".repeat(64) }, { name, folder, home: "/home/a", generation: 1, at: 5 }) });
page.heads = { "${F1}": await about("pwA", "${ATTIC}", "/home/a/data", "Attic"), "${F2}": await about("pwB", "${ATTIC}", "/home/a/secret", "Attic") };
page.wsl = await about("pwA", "${ATTIC}", "/home/a/data", "Ubuntu on WSL");
page.list = [{ host: "${ATTIC}", folder: "${F1}", volume: "vA" }, { host: "${ATTIC}", folder: "${F2}", volume: "vB" }];
window.fetch = async (u, init = {}) => {
  const url = new URL(u, location.href), what = url.pathname.replace("/api/drive/v1/", ""), body = init.body ? JSON.parse(init.body) : null;
  if (init.method === "POST") { page.did.push([what, body]); return page.refuse ? Response.json({ error: page.refuse }, { status: 409 }) : Response.json(what === "hosts" ? { volume: "vol1", grant: "hd_1" } : { volume: page.other ?? page.list.find((f) => f.folder === body.folder)?.volume, grant: "hr_1" }); }
  if (what === "hosts") return Response.json({ hosts: [], folders: page.list });
  if (what === "object" && url.searchParams.get("key") === "HEAD" && url.searchParams.get("host") === "${ATTIC}") return new Response(page.heads[url.searchParams.get("folder")]);
  return new Response("", { status: 404 });
};
localStorage.setItem(m.OWNER_KEY, "a"); localStorage.setItem(m.SIGNED_IN_KEY, "a"); m.setAccountHere("a");
page.off = m.awayBrowser(record, page.L);
window.told = () => { for (const f of page.L.notify) f("away.changed"); };
window.dlg = () => document.querySelector("dialog.sb-away-dlg[open]");
window.button = (l) => [...(dlg()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === l);
window.ready = true;</script>`;

const B = await browser(), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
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
  const did = () => P.ev("page.did"), until = (x, ms = 5000) => P.until(x, ms).then(() => true, () => false), has = (t, ms) => until(`(dlg()?.innerText ?? "").includes(${J(t)})`, ms), text = () => P.ev(`dlg()?.innerText ?? ""`);
  const press = (l) => P.ev(`(() => { const b = button(${J(l)}); if (!b || b.disabled) return false; b.click(); return true; })()`);
  const need = async (needs, more = "") => { await P.ev(`(host.needs = [], told(), true)`); await sleep(120); await P.ev(`(Object.assign(host, { no: null, run: { run: "r1", kind: "away", folder: "/home/a/work", at: 5, state: "waits", waits: "browser" } }), Object.assign(page, { did: [], ready: "ready", how: "sealed", kept: { password: "pwK", row: "R" }, refuse: null, other: null }), (() => { ${more} })(), host.needs = ${J(needs)}, told(), true)`); await sleep(350); };
  const look = async (run = "r1") => { await P.ev(`(dlg()?.close(), m.openRun(page.L.record, ${J(run)}), true)`); };
  const STORE = { run: "r1", folder: F1, what: "store" }, OPEN = { run: "r1", folder: F1, what: "open", number: "9".repeat(64), sample: ["a.txt"] }, READ = { run: "b1", folder: F1, what: "read" };

  // ---- the folder's place, and what opens it
  await need([STORE]); let d = await did();
  ok(J(d) === J([["hosts", { host: LAB, folder: F1 }], ["away.store", { run: "r1", volume: "vol1", grant: "hd_1" }], ["seal", LAB, "vol1", "pw1"], ["away.sealed", { run: "r1", volume: "vol1" }]]), "its place is made for that computer, what opens it is sealed, and only then the computer is told", d);
  for (const [how, says] of [["failed", "That didn't work yet"], ["none", "This browser isn't one of your account's."], ["other", "Your account can't open this copy: it keeps another password"], ["sign_in", "Sign in once more"]]) {
    await need([STORE], `page.how = ${J(how)};`); await look(); ok((await has(says)) && !(await did()).some((x) => x[0] === "away.sealed"), `sealing says "${how}": the computer isn't told that it was done, and the run says why`, await text());
    if (how === "other") ok((await text()).includes("Stop this and begin again,"), "…and as it still waits there, that it's to be stopped first", await text());
  }
  await press("Sign in again"); ok(await until(`page.did.some((x) => x[0] === "away.sealed")`), "after signing in once more it goes on by itself", await did());
  await need([STORE], `page.ready = "no_code";`); await look(); ok(!(await did()).length && (await has("It waits until you have a recovery code and have saved it.")) && !!(await P.ev(`!!button("Browsers and recovery…")`)), "without a recovery code nothing is begun, and the run says what is missing, with the way there", [await did(), await text()]);
  for (const [ready, says] of [["unsaved", "until you have saved your recovery code"], ["unfinished", "is finished"], ["failed", "keys couldn't be asked for"]]) { await need([STORE], `page.ready = ${J(ready)};`); await look(); ok((await has(says)) && !(await did()).length, `…the keys are "${ready}": said, and nothing begun`, await text()); }
  await need([STORE], `page.ready = "not_approved";`); await look(); ok(!(await did()).length && (await has("Open this page once in one that is, to finish.")), "a browser that isn't one of the account's: said, and nothing begun");
  await need([STORE], `page.refuse = "at most 20 folders";`); await look(); ok((await has("That didn't work yet: at most 20 folders")) && !(await did()).some((x) => x[0] === "away.store"), "the site refuses: why", await text());
  await need([{ ...STORE, folder: "../x" }, { ...STORE, what: "else" }]); ok(!(await did()).length, "what this page doesn't know isn't done");
  await need([STORE], `host.no = ["away.sealed", "it's sealed already", true];`); await look(); ok(await has("It waits for one of your account's browsers.") && !(await text()).includes("didn't work"), "another browser was faster: nothing is said to have gone wrong", await text());

  // ---- what this browser saw
  const W = { volume: "vol1", snapshot: "a".repeat(64), head: "b".repeat(64), key: "c".repeat(64), row: "-", sums: [{ size: 1, sha256: "d".repeat(64) }], proof: "e".repeat(64) };
  await need([OPEN], `page.word = ${J(W)};`); d = await did(); ok(J(d) === J([["word", LAB, F1, ["a.txt"], "9".repeat(64), { password: "pwK", row: "R" }], ["away.opened", { run: "r1", ...W }]]), "the copy is opened with what the account keeps, and what was seen is told as it is", d);
  for (const no of ["none", "device", "keys"]) { await need([OPEN], `page.word = { no: ${J(no)} };`); await look(); ok(!(await did()).some((x) => x[0] === "away.opened") && !!(await P.ev(`m.needSays(${J(LAB)}, "r1")?.text`)), `not opened here (${no}): said on the run; the computer waits on, for another browser`, await did()); }
  for (const no of ["password"]) { await need([OPEN], `page.word = { no: ${J(no)} }; host.stays = true;`); d = await did(); ok(J(d.at(-1)) === J(["away.opened", { run: "r1", no }]), `it can't be opened (${no}): told, and no word`, d); }
  await need([OPEN], `page.word = { no: "password" }; host.no = ["away.sealed", ""]; `); await P.ev(`(host.needs = ${J([OPEN])}, told(), true)`); await look(); ok((await has("Your account can't open this copy")) && (await has("The folder stays where it is.")), "another password in the account: said plainly", await text()); ok((await text()).includes(". Begin again,"), "…and there it has ended, so nothing is to be stopped", await text());
  for (const [ready, says] of [["no_code", "until you have a recovery code"], ["unsaved", "until you have saved your recovery code"], ["unfinished", "is finished"], ["failed", "That didn't work yet"]]) { await need([OPEN], `page.ready = ${J(ready)}; page.word = ${J(W)};`); await look(); ok((await has(says)) && !(await did()).length && (ready === "failed" || !!(await P.ev(`!!button("Browsers and recovery…")`))), `the account's keys are "${ready}": no word, why, and what mends it`, [await text(), await did()]); }
  await need([OPEN], `page.kept = "sign_in"; page.word = { no: "keys" };`); await look(); ok((await has("Sign in once more")) && !(await did()).some((x) => x[0] === "away.opened"), "sealed for keys that are over: a sign-in first, and no word", await text());
  { const NEXT = { ...OPEN, number: "8".repeat(64) }, words = async () => (await did()).filter((x) => x[0] === "word").map((x) => x[4]);
    await need([OPEN], `page.word = ${J(W)};`); await did(); await P.ev(`(host.needs = ${J([NEXT])}, told(), true)`); await until(`page.did.filter((x) => x[0] === "away.opened").length === 2`);
    ok(J(await words()) === J([OPEN.number, NEXT.number]), "the same run asks again with a new number: opened and told again, for that number", await did()); }
  await need([{ ...OPEN, number: "5" }, { ...OPEN, sample: ["a", "b", "c", "d"] }]); ok(!(await did()).length, "a question without a number of its own, or for more files: not answered");
  await need([OPEN], `page.word = new Error("the copy can't be read now (503)");`); await look(); ok((await has("the copy can't be read now (503)")) && !(await did()).some((x) => x[0] === "away.opened"), "it can't be told now: neither yes nor no is told", await text());

  // ---- reading one, for bringing it back
  const A = { folder: F1, name: "~/data", computer: "Attic", here: false, files: 3, bytes: 5000, at: 5, version: "v1", state: "final" };
  const BACK = `page.opens = { vA: "pwA", vB: "pwB" }; host.run = { run: "b1", kind: "back", folder: "/home/a/data", at: 5, state: "waits", waits: "browser" };`;
  await need([{ ...READ, run: "b0" }], BACK); ok(!(await did()).length, "a computer that asks to read a copy gets nothing by itself", await did());
  await need([], BACK + `host.folders = ${J([A])};`); await P.ev(`(dlg()?.close(), m.openBringBack(page.L.record), true)`); await has("~/data"); await press("Open it…"); await has("Choose a new"); await press("Open it"); await until(`page.did.some((x) => x[0] === "away.back")`); await P.ev(`(host.needs = ${J([READ])}, told(), true)`);
  ok(await until(`page.did.some((x) => x[0] === "away.read")`) && J((await did()).slice(-2)) === J([["hosts/restore", { host: ATTIC, folder: F1 }], ["away.read", { run: "b1", volume: "vA", grant: "hr_1", password: "pwA" }]]), "after the person's press: access to read that one, from the computer it's from", await did());
  await need([], BACK); await P.ev(`(m.mayRead(${J(LAB)}, "b1", ${J(F2)}, "~/data"), host.needs = ${J([{ ...READ, folder: F2 }])}, told(), true)`); await look("b1");
  ok((await has("Lab asks for another folder than the one you chose: /home/a/secret on Attic. It wasn't given.")) && !(await did()).length, "the copy says that it's another folder than the one shown: not given", [await text(), await did()]);
  await need([READ], BACK); await look("b1"); await has("needs your yes to read this copy"); ok(!(await did()).length, "approved in another browser: this one asks first"); await press("Which folder?"); ok(await has("It's the copy of /home/a/data on Attic."), "which folder, by the copy's own word", await text()); await press("Let it read this folder");
  ok(await until(`page.did.some((x) => x[0] === "away.read" && x[1].password === "pwA")`), "…and gives it after the press", await did());
  await need([], BACK + `page.other = "vZ";`); await P.ev(`(m.mayRead(${J(LAB)}, "b1", ${J(F1)}, "~/data"), host.needs = ${J([READ])}, told(), true)`); await sleep(400); ok(!(await did()).some((x) => x[0] === "away.read"), "the site gives access to another copy: what opens this one isn't sent", await did());

  // (a computer's name can have " on " in it)
  await need([], BACK + `page.heads[${J(F1)}] = page.wsl;`); await P.ev(`(m.mayRead(${J(LAB)}, "b1", ${J(F1)}, "~/data"), host.needs = ${J([READ])}, told(), true)`); ok(await until(`page.did.some((x) => x[0] === "away.read")`), "from a computer with a name like \"Ubuntu on WSL\": the same folder", [await did(), await text()]);
  await need([READ], BACK); await look("b1"); await press("Which folder?"); ok(await has("It's the copy of /home/a/data on Ubuntu on WSL."), "…and it's named so"); await press("Let it read this folder"); ok(await until(`page.did.some((x) => x[0] === "away.read")`), "…after the press, too", await text());

  // ---- a question without an answer
  { const asks = () => P.ev("host.asked ?? 0"); await need([]); await P.ev(`(page.timers = [], window.setTimeout = ((was) => (f, ms, ...a) => (ms === 30000 ? (page.timers.push(f), 0) : was(f, ms, ...a)))(window.setTimeout), host.silent = "away.needs", told(), true)`); await sleep(200);
    ok((await P.ev("page.timers.length")) === 1, "no answer to what it needs: asked again later"); await P.ev(`(host.silent = null, page.did = [], host.needs = ${J([STORE])}, page.timers.pop()(), true)`); ok(await until(`page.did.some((x) => x[0] === "away.sealed")`), "…and then it's done", await did());
    await P.ev(`(page.timers = [], host.no = ["away.needs", "no such method"], told(), true)`); await sleep(200); ok((await P.ev("page.timers.length")) === 0, "a computer that can't do it isn't asked on and on"); await P.ev(`(host.no = null, true)`); }

  // ---- before an account is closed: which folders are closed
  { const F3 = "3".repeat(32), held = (s) => ({ held: { state: s, since: 1, copied: 2 } }), l = (x) => P.ev(`(page.kept0 = page.list, page.list = ${J(x)}, m.foldersAway().then((r) => JSON.stringify(r), (e) => "no: " + e.message).finally(() => { page.list = page.kept0; }))`);
    await need([], BACK); const one = await l([{ host: ATTIC, folder: F1, volume: "vA", ...held("final") }, { host: ATTIC, folder: F2, volume: "vB", ...held("begun") }, { host: ATTIC, folder: F3, volume: "vC", ...held("final") }, { host: ATTIC, folder: "4".repeat(32), volume: "vD" }]);
    ok(one === J(["/home/a/data on Ubuntu on WSL", null]), "those that are put away, by what each copy says of itself, and one that this browser can't open; none that is still in its place or only saved", one);
    ok((await l([])) === "[]" && (await P.ev(`m.bringers().then((r) => r.map((x) => x.name).join())`)) === "Lab", "none; and which computer can bring one back");
    await P.ev(`(host.no = ["away.folders", "no such method"], true)`); ok((await P.ev(`m.bringers().then((r) => r.length)`)) === 0, "…not one that can't"); await P.ev(`(host.no = null, page.fetch0 = window.fetch, window.fetch = async () => new Response("{}", { status: 503 }), true)`);
    ok(/^no: /.test(await l([])), "the site doesn't answer: it isn't said that there are none"); await P.ev(`(window.fetch = async () => new Response("", { status: 404 }), true)`); ok((await l([])) === "[]", "a site that saves no folders: none"); await P.ev(`(window.fetch = page.fetch0, true)`); }

  // ---- who is signed in
  await need([]); await P.ev(`(page.did = [], localStorage.setItem(m.SIGNED_IN_KEY, ""), page.word = {}, host.needs = ${J([STORE, { ...OPEN, run: "r2" }])}, told(), true)`); await sleep(400); ok(!(await did()).length, "nobody is signed in: nothing is done for that computer", await did());
  ok(P.errors.length === 0, "no error on the page", P.errors);
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await B.close(); }
console.log(`away-browser: ${failures ? `${failures} of ${count} FAILED` : `all ${count} passed`}`);
process.exit(failures ? 1 : 0);
