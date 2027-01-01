// ci: web-hosts.1 order=93 chrome
// An agent's request to put folders away, or to bring one back (page/away-cards.ts), in headless Chrome. The computer is a stand-in.
//   - what the computer found, and the agent's own words apart from it, as text alone;
//   - the yes names the request as it was shown, with the folders that were kept ticked and what each needs;
//   - one that changed meanwhile is shown anew, and nothing is approved; only the person's own press decides;
//   - how each folder fares, and no card where the computer can't do it.
//   CHROME=google-chrome node web/agents/test-away-cards.mjs          (PICTURES=/dir: each state as a picture)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, PICTURES = process.env.PICTURES;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : "")); if (!c) failures++; };
/** in place of the modules that reach the computer and the page's chats */
const STUBS = {
  "agents/page/dom": `export const toast = (t) => page.toasts.push(t);`,
  "agents/page/hosts": ``,
  "agents/page/session": `export const state = page.state;`,
  "agents/page/hooks": `export const hooks = { threadRender: page.renders };`,
  "agents/page/host-live": `export const linkOf = () => page.L, openLink = async () => false;`,
  "workspace/hostlink/host-copy": `export const hostCopy = () => ({});`,
  "workspace/hostlink/copy-access": `export const accessStore = () => ({ get: async () => null });`,
  "workspace/hostlink/copy-keys": `export const copyKeys = () => ({ ready: async () => null });`,
};
const dir = mkdtempSync(join(tmpdir(), "sb-away-cards-"));
writeFileSync(join(dir, "entry.ts"), `export * from ${J(join(here, "page/away-cards.ts"))}; export { setAccountHere } from ${J(join(here, "page/account-here.ts"))}; export { OWNER_KEY } from ${J(join(here, "../workspace/hostlink/sign-out.ts"))}; export { SIGNED_IN_KEY } from ${J(join(here, "../workspace/signed-in.ts"))};`);
writeFileSync(join(dir, "build.mjs"), `const S = ${J(STUBS)}; const r = await Bun.build({ entrypoints: [${J(join(dir, "entry.ts"))}], target: "browser", plugins: [{ name: "stand-ins", setup(b) { b.onLoad({ filter: new RegExp("/web/(" + Object.keys(S).join("|") + ")\\\\.ts$") }, (f) => ({ contents: S[f.path.match(/\\/web\\/(.+)\\.ts$/)[1]], loader: "js" })); } }] }); if (!r.success) { console.error(r.logs.join("\\n")); process.exit(1); } process.stdout.write(await r.outputs[0].text());`);
const js = execFileSync("bun", [join(dir, "build.mjs")], { encoding: "utf8", maxBuffer: 64 << 20, cwd: here });
rmSync(dir, { recursive: true, force: true });
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("\n");
const html = `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}<body style="display:block;overflow:auto"><div class="composer-wrap"><textarea></textarea></div><script type="module">
window.page = { toasts: [], state: { current: "c1", threads: [] }, renders: [], L: null };
const host = (window.host = { calls: [], requests: [], sha: {} });
const does = {
  "away.requests": () => ({ requests: host.requests }), "away.request": ({ id }) => ({ request: { ...host.requests.find((r) => r.id === id), sha: host.sha[id] ?? "a".repeat(64) } }),
  "away.approve": ({ id, folders }) => { const r = host.requests.find((x) => x.id === id), parts = (folders ?? [{ folder: r.back.folder }]).map((f, i) => ({ folder: f.folder, run: "r" + i, state: "running", at: Date.now() })); host.requests = host.requests.map((x) => (x.id === id ? { ...x, state: "approved", parts } : x)); return { parts }; },
  "away.decline": ({ id }) => { host.requests = host.requests.map((x) => (x.id === id ? { ...x, state: "declined" } : x)); return { declined: true }; }, "away.run": () => ({ run: { run: "r0", kind: "away", folder: "/home/a/work", at: Date.now(), state: "running", step: "save", done: 1, of: 4 } }),
};
const record = { id: "llllllllllllllllllllllllll", name: "Lab", key: "k", port: 7000, paired: 1 };
page.L = { record, gen: 1, state: new Set(), notify: new Set(), client: { call: async (m, p) => { host.calls.push([m, p]); if (host.silent === m) return {}; if (host.none || host.no?.[0] === m) return { error: { code: 1, message: host.no?.[1] ?? "no such method" } }; return { result: structuredClone(does[m](p)) }; } } };
window.fetch = async () => new Response("", { status: 404 });
const m = (window.m = await import("/s.js"));
localStorage.setItem(m.OWNER_KEY, "a"); localStorage.setItem(m.SIGNED_IN_KEY, "a"); m.setAccountHere("a");
m.mountAways((h, chat) => h === record.id && chat.startsWith("c"), () => { page.redrawn = (page.redrawn ?? 0) + 1; });
page.off = m.awayHost(record, page.L);
window.told = () => { for (const f of page.L.notify) f("away.changed"); };
window.shown = () => document.getElementById("host-aways");
window.button = (l) => [...(shown()?.querySelectorAll("button") ?? [])].find((b) => b.textContent === l);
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
  const text = () => P.ev(`shown()?.innerText ?? ""`), until = (x, ms = 5000) => P.until(x, ms).then(() => true, () => false), has = (t, ms) => until(`(shown()?.innerText ?? "").includes(${J(t)})`, ms);
  const sent = (m) => P.ev(`host.calls.filter((c) => c[0] === ${J(m)}).map((c) => c[1])`), off = (l) => P.ev(`button(${J(l)})?.disabled ?? null`);
  /** the person's own press, with the mouse */
  const press = async (l, settle = 500, clicks = 1) => {
    await P.ev(`(button(${J(l)})?.scrollIntoView({ block: "nearest" }), true)`); await sleep(settle);
    const at = await P.ev(`(() => { const b = button(${J(l)})?.getBoundingClientRect(); return b ? [b.x + b.width / 2, b.y + b.height / 2] : null; })()`);
    if (!at) return false;
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: at[0], y: at[1], button: "left", clickCount: clicks });
    return true;
  };
  const tick = (part, n = 0) => P.ev(`([...shown().querySelectorAll("label")].filter((l) => (${J(part)} === "No" ? l.textContent === "No" : l.textContent.includes(${J(part)})))[${n}].querySelector("input").click(), true)`);
  const picture = async (name) => { if (PICTURES) writeFileSync(join(PICTURES, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const FACTS = { folder: "/home/a/work", look: "i1", disk: "1:2", files: 12345, folders: 40, links: 2, bytes: 3.4e9, asks: [], again: [{ path: "node_modules", files: 9000, bytes: 2e8 }], againMore: 0, out: { n: 0, paths: [] } };
  const ASK = { id: "w00000001", at: Date.now(), by: { conversation: "c1", title: "Thesis", handle: "tidy" }, why: "It's 3 GB <img src=x onerror=window.bad=1> and you said the disk is full.", state: "waiting", put: { paths: ["/home/a/work"], facts: [FACTS] }, room: [{ folder: "/home/a/work", needs: 3.5e9, free: 12e9 }] };
  const TWO = { ...ASK, put: { paths: ["/home/a/work", "/home/a/old"], facts: [FACTS, { ...FACTS, folder: "/home/a/old", look: "i2", files: 7, again: [], asks: [{ why: "hard", n: 2, paths: ["x"] }] }] }, room: [] };
  const BACK = { id: "w00000002", at: Date.now(), by: { conversation: "c1", title: "Thesis", handle: null }, why: "", state: "waiting", back: { folder: "f1", name: "~/<b>data</b>", computer: "Attic", here: false, files: 3, bytes: 5000, at: 5, version: "v1", state: "final", to: "/home/a/again", disk: "1:3", reads: true } };
  const show = async (requests, more = {}) => { await P.ev(`(host.requests = [], localStorage.removeItem("sagebrush-away-cards-read"), Object.assign(host, { no: null, none: false, silent: null, sha: {} }), told(), true)`); await until("!shown()"); await P.ev(`(Object.assign(host, { calls: [], requests: ${J(requests)} }, ${J(more)}), told(), true)`); };

  // ---- what's asked
  await show([{ ...ASK, state: "looking", put: { paths: ["/home/a/work"] }, room: undefined, seen: { folder: "/home/a/work", files: 7, bytes: 5000 } }]);
  ok((await has("Looking at /home/a/work… 7 files, 4.9 KB.")) && (await off("Close the folder")) === null && (await off("Decline")) === false && (await P.ev(`m.awayWaiting("c1").length`)) === 0, "while the computer looks: how far, nothing to say yes to, and it isn't said to wait for them", await text());
  await show([ASK]); await has("12,345 files"); let t = await text();
  ok(t.startsWith("@tidy asks to close 1 folder") && t.includes("“It's 3 GB <img src=x onerror=window.bad=1> and you said the disk is full.”") && !(await P.ev("window.bad ?? 0")) && (await P.ev(`shown().querySelector(".clq-why").textContent.startsWith("“") && !shown().querySelector(".sb-away-part").textContent.includes("disk is full")`)), "who asks and its own words, quoted, apart from what the computer found, and only text", t);
  ok(t.includes("/home/a/work") && t.includes("It needs 3.26 GB in Cloud; 11.18 GB is free.") && t.includes("Leave out node_modules: 9,000 files") && (await P.ev(`[...shown().querySelectorAll("input")].every((b) => !b.checked)`)) && (await off("Close the folder")) === true, "what the computer found; nothing is ticked beforehand", t); await picture("c1-put");
  ok(J(await P.ev(`m.awayWaiting("c1").map((w) => w.text)`)) === J(["Close 1 folder"]) && (await P.ev(`m.awayWaiting("c2").length`)) === 0 && (await P.ev("page.redrawn > 0")), "the chat list says that it waits, on that chat alone");
  await P.ev(`(page.state.current = "c2", page.renders.forEach((f) => f()), true)`); ok(await until("!shown()"), "in another chat: no card"); await P.ev(`(page.state.current = "c1", page.renders.forEach((f) => f()), true)`); await has("12,345 files");
  await tick("No"); ok((await off("Close the folder")) === false, "…the yes, once the person says that no other program keeps it the same elsewhere");
  await P.ev(`(button("Close the folder").click(), true)`); await sleep(600); await press("Close the folder", 500, 2); await sleep(300);
  ok(!(await sent("away.approve")).length, "a script's press, or the second of a double click, isn't the person's yes", await sent("away.approve"));
  await tick("node_modules"); await press("Close the folder"); await has("Saving it in Cloud") || await has("How far is it?");
  ok(J(await sent("away.approve")) === J([{ id: ASK.id, sha: "a".repeat(64), folders: [{ folder: "/home/a/work", leave: ["node_modules"], agreed: [] }] }]), "their own press: the yes names the request as it was shown, and what's left out", await sent("away.approve"));
  ok((await has("Saving it") || await has("Working")) && (await P.ev(`m.awayWaiting("c1").length`)) === 0, "then how it fares, and nothing waits any more", await text()); await picture("c2-runs");
  await press("How far is it?"); ok(await until(`document.querySelector("dialog.sb-away-dlg[open]")?.innerText.includes("Saving it in Cloud… 25%")`), "how far it is, on a press"); await P.ev(`(document.querySelector("dialog.sb-away-dlg").close(), true)`);

  // ---- several, and fewer of them
  await show([TWO]); await has("/home/a/old"); t = await text(); ok(t.includes("asks to close 2 folders") && t.includes("2 files have a second name"), "two folders, each with its own facts", t);
  await tick("No", 0); ok((await off("Close the folders")) === true, "a yes to one of them isn't one to the other"); await tick("No", 1); ok((await off("Close the folders")) === true, "…nor to what the other needs a yes for"); await tick("second name"); ok((await off("Close the folders")) === false, "…with all of them it can go"); await picture("c3-two");
  await tick("second name"); await tick("/home/a/old"); await press("Close the folders"); await has("How far is it?"); ok(J((await sent("away.approve"))[0]?.folders) === J([{ folder: "/home/a/work", leave: [], agreed: [] }]), "one folder left out: the yes is for the other alone", await sent("away.approve"));
  await show([TWO]); await has("/home/a/old"); await tick("/home/a/work"); await tick("/home/a/old"); ok((await off("Close the folders")) === true, "none left: that's a Decline, not a yes");

  // ---- what stands in the way
  await show([ASK]); await has("12,345 files"); await tick("No"); await P.ev(`(host.requests = [{ ...host.requests[0], put: { ...host.requests[0].put, facts: [{ ...host.requests[0].put.facts[0], files: 99999 }] } }], host.sha = { [host.requests[0].id]: "b".repeat(64) }, true)`); await press("Close the folder");
  ok((await has("Not approved: it changed since it was shown here.")) && (await has("99,999 files")) && !(await sent("away.approve")).length && (await off("Close the folder")) === true, "changed since: shown anew, nothing approved, and what was ticked for the old one doesn't count", await text());
  await show([ASK], { no: ["away.approve", "another folder is there now"] }); await has("12,345 files"); await tick("No"); await press("Close the folder"); ok(await has("Not approved: another folder is there now"), "refused: why", await text());
  await show([ASK], { silent: "away.approve" }); await has("12,345 files"); await tick("No"); await press("Close the folder"); ok((await has("didn't answer, so it may have begun")) && (await sent("away.approve")).length === 1, "no answer: that isn't said to have failed, and it's sent once", await text());
  await show([{ ...ASK, room: [{ folder: "/home/a/work", needs: 3.5e9, free: 1e9 }] }]); await has("only 954 MB is free"); await tick("No"); ok((await off("Close the folder")) === true, "too little room: said, and no yes to it", await text());
  await show([{ ...ASK, put: { ...ASK.put, facts: [FACTS, { ...FACTS, folder: "/home/a/old" }] }, room: ["work", "old"].map((n) => ({ folder: "/home/a/" + n, needs: 3.5e9, free: 5e9 })) }]); await has("/home/a/old"); await tick("No", 0); await tick("No", 1);
  ok((await off("Close the folder")) === true && (await has("Together they need 6.52 GB in Cloud, and only 4.66 GB is free.")), "each would fit, both together don't: said, and no yes to both", await text()); await tick("/home/a/old"); ok((await off("Close the folder")) === false && !(await text()).includes("Together"), "…but to one of them");
  await show([{ ...ASK, put: { ...ASK.put, facts: [{ ...FACTS, asks: [{ why: "later", n: 1, paths: ["q"] }] }] } }]); await has("can't ask for yet"); await tick("No"); ok((await off("Close the folder")) === true, "something this page doesn't know: no yes to it here");
  await show([{ ...ASK, put: { paths: ["/home/a/work"], facts: [{ folder: "/home/a/work" }] } }, { ...BACK }]); await has("open a closed folder"); ok((await P.ev(`shown().children.length`)) === 1, "a request that can't be shown whole isn't shown, so nobody says yes to it");
  await show([ASK]); await has("12,345 files"); await press("Decline"); ok((await until("!shown()")) && J(await sent("away.decline")) === J([{ id: ASK.id }]) && !(await sent("away.approve")).length, "Decline: it's gone");

  // ---- bringing one back
  await show([BACK]); await has("Attic"); t = await text();
  ok(t.startsWith('"Thesis" asks to open a closed folder') && t.includes("~/<b>data</b>, closed on Attic: 3 files, 4.9 KB.") && t.includes("Into this folder on Lab: /home/a/again") && t.includes(`"Thesis" will be able to read what's in it`) && !t.includes("another version"), "which folder, from which computer, into which, and that the agent can read it then", t); await picture("c4-back");
  await press("Open it"); await has("How far is it?"); ok(J(await sent("away.approve")) === J([{ id: BACK.id, sha: "a".repeat(64) }]), "the yes, for just that", await sent("away.approve"));
  await show([{ ...BACK, back: { ...BACK.back, want: "v0" } }]); ok(await has("It's another version than the one that is held."), "an older version: said");

  // ---- what became of each
  const parts = (...p) => ({ ...TWO, state: "approved", parts: p });
  await show([parts({ folder: "/home/a/work", run: "r1", state: "saved", at: 5, left: [{ path: "node_modules", files: 2, bytes: 9 }] }, { folder: "/home/a/old", state: "stays", why: "another folder is in its place now" })]); await has("/home/a/old"); t = await text();
  ok(t.includes("Saved in Cloud and checked. Before you move the folder, look here whether you can:") && !t.includes("You can move") && t.includes("You left out, so it isn't in the copy: node_modules (2 files, ") && t.includes("It wasn't begun.") && !t.includes("still in its place") && t.includes("another folder is in its place now"), "each as the computer said; whether it may go to the Trash is only said where that's asked", t); await picture("c5-parts");
  await show([parts({ folder: "/home/a/work", state: "unknown", why: "Sagebrush stopped as it was to begin" })]); await has("isn't known whether it began"); t = await text(); ok(!/failed|still in its place|Trash/.test(t) && t.includes("Sagebrush stopped as it was to begin"), "whether it began isn't known: said so, not that it failed", t);
  await press("Put this aside"); ok(await until("!shown()"), "read, and put aside"); await P.ev("(told(), true)"); await sleep(300); ok(!(await P.ev("!!shown()")), "…and it stays away"); await P.ev(`(host.requests = host.requests.map((r) => ({ ...r, parts: [{ folder: "/home/a/work", run: "r1", state: "trashed", at: 5 }] })), told(), true)`); ok(await has("The folder is in the Trash."), "…till something else became of it", await text());

  // ---- a computer that can't
  await show([ASK], { none: true }); await sleep(400); ok(!(await P.ev("!!shown()")) && (await P.ev(`m.awayWaiting("c1").length`)) === 0, "a computer that refuses: no card");
  await show([ASK]); await has("12,345 files"); await P.ev("(page.off(), true)"); ok(await until("!shown()"), "a computer that's taken off the page takes its cards along"); await P.ev(`(page.off = m.awayHost(page.L.record, page.L), true)`); await has("12,345 files");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await show([{ ...TWO, put: { ...TWO.put, facts: TWO.put.facts.map((f) => ({ ...f, folder: f.folder + "y".repeat(200) })) } }]); await has("yyyy"); ok(await P.ev("document.documentElement.scrollWidth <= 390 && shown().scrollWidth <= shown().clientWidth"), "on a phone it fits, with long names too"); await picture("c6-phone");
  ok(P.errors.length === 0, "no error on the page", P.errors);
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await B.close(); }
console.log(`away-cards: ${failures ? `${failures} of ${count} FAILED` : `all ${count} passed`}`);
process.exit(failures ? 1 : 0);
