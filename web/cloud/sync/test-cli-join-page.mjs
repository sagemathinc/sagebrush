// ci: web-sync.13 order=57 chrome
// Adding a command-line device from the browser (web/workspace/sync-e2e-panel.ts, "Add a command-line device…";
// DeviceKeys.inviteCli; plans/sb-cloud-login-join.md), in headless Chromium with real WebCrypto and IndexedDB, against the
// sync server in Miniflare. The browser's side is the page's own; this file plays the terminal, and the server when it
// lies:
//   - offered only where the site offers it, and only for the account this browser's keys are for; it needs a recent sign-in;
//   - the code is in the open dialog alone; the terminal's digits are the page's; nothing is approved before the click;
//   - the digits differ, a Cancel, the dialog closed by the browser: nothing added, and the code ended at the server;
//   - a message changed on its way is refused before anything of it is shown;
//   - a sign-in that got too old meanwhile: the add waits for the person, as a browser's does;
//   - the account's command-line devices are listed, their names as text, and Remove ends one's access.
//   CHROME=google-chrome node web/cloud/sync/test-cli-join-page.mjs
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "../../agents/a14-cases.mjs";
import { startCloud } from "./test-harness.mjs";
import { useCrypto, webCrypto } from "../../workspace/fleet/core/index.mjs";
import { keyFromSeed, keyId } from "../../workspace/fleet/core/ed25519.mjs";
import { b64 as b64u, idOfBytes, newId, random, unb64 } from "../../workspace/fleet/core/bytes.mjs";
import { canonText } from "../../workspace/fleet/core/canonical.mjs";
import * as E from "../../workspace/e2e/core/index.mjs";
import { cliTokenMessage } from "../../workspace/e2e/cli-token.mjs";
import { CliJoinChannel, readCliCode } from "../../workspace/e2e/cli-join.mjs";

useCrypto(webCrypto());
const here = dirname(fileURLToPath(import.meta.url)), ws = join(here, "../../workspace"), J = JSON.stringify;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 700) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const build = (file, target) => execFileSync("bun", ["build", file, "--format", "esm", "--target", target], { encoding: "utf8", maxBuffer: 64 << 20 });
const load = async (file) => import("data:text/javascript;base64," + Buffer.from(build(join(ws, file), "node")).toString("base64"));
const [{ parsePhase, phaseText, commitOf, shortCode }, { hpke }] = await Promise.all([load("e2e/enroll-wire.ts"), load("e2e/hpke.ts")]);

const A = "c4c4c4c4-0011-4c4c-8c4c-c4c4c4c4c411", OTHER = "c4c4c4c4-0012-4c4c-8c4c-c4c4c4c4c412";
const sha = (b) => createHash("sha256").update(b).digest("hex"), hashA = sha("sagebrush-account\n" + A);
const rate = (ns) => ({ namespace_id: ns, simple: { limit: 1_000_000, period: 60 } });
const h = await startCloud({ accounts: [A], cloud: true, bindings: { SYNC_E2E: "1", CLOUD_CLI: "1", CLOUD_CLI_JOIN: "1" }, limits: { CLOUD_DEVICE_IP: rate("71301"), CLOUD_DEVICE_FAIL: rate("71302") } });

// ---- the page: the section, its chunk, and a proxy to the server with the session, which can lie
const dir = mkdtempSync(join(tmpdir(), "sb-cli-join-")), entry = join(dir, "entry.ts");
writeFileSync(entry, [`export * as Panel from ${J(join(ws, "sync-e2e-panel.ts"))};`, `export * as K from ${J(join(ws, "e2e-start.ts"))};`, `export { e2eAccountOf } from ${J(join(ws, "e2e-here.ts"))};`].join("\n"));
const js = build(entry, "browser");
rmSync(dir, { recursive: true, force: true });
const html = `<!doctype html><body><div id="box"></div><script type="module">import * as m from "/s.js"; Object.assign(window, m);
window.T = { confirms: [], answer: true, copied: null, logs: [] };
Object.defineProperty(navigator, "clipboard", { value: { writeText: async (t) => { T.copied = t; } } });
for (const k of ["log", "info", "warn", "error", "debug"]) { const o = console[k].bind(console); console[k] = (...a) => { T.logs.push(a.map(String).join(" ")); o(...a); }; }
const deps = { chain: async () => { const r = await fetch("/api/sync/v1/e2e/chain?from=0"); const b = r.status === 200 ? await r.json() : null; return { status: r.status, entries: b?.entries }; },
  chunk: async () => K, hash: async () => ${J(hashA)}, sync: () => ({ on: true, used: true }), enable: async () => {}, reason: () => undefined, reconcile: () => {},
  confirm: (t) => { T.confirms.push(t); return T.answer; }, prompt: (t, v) => v, modalHost: document.body };
window.section = () => { window.sec?.dispose(); const box = document.getElementById("box"); box.replaceChildren(); window.sec = Panel.e2eSection(box, deps); return window.sec; };
window.text = () => document.getElementById("box").innerText;
window.buttons = () => [...document.querySelectorAll("#box button")].map((b) => b.textContent);
window.dlg = () => document.querySelector(".e2e-enroll-dialog");
window.pres = () => [...(dlg()?.querySelectorAll("pre") ?? [])].map((p) => p.textContent);
window.click = (label) => { const b = [...document.querySelectorAll("button")].find((x) => x.textContent === label); if (!b) throw new Error("no button " + label); b.click(); return true; };
window.idle = () => !dlg() && !sec.busy();
window.ready = true;</script>`;
const cookie = await h.signIn(A);
ok((await h.enable(cookie)).status === 200, "(sync on)");
// (`before` a request reaches the server: a status it gets instead; `after`: a status in place of the server's answer)
const lie = { off: false, account: null, one: null, before: null, after: null };
const server = createServer(async (req, res) => {
  const u = new URL(req.url, "http://x");
  if (u.pathname === "/s.js") return res.writeHead(200, { "content-type": "text/javascript" }).end(js);
  if (!u.pathname.startsWith("/api/")) return res.writeHead(200, { "content-type": "text/html" }).end(html);
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const answer = (status, body) => res.writeHead(status, { "content-type": "application/json" }).end(body);
  if (u.pathname === "/api/sync/v1/e2e/enroll-cli" && req.method === "GET") {
    if (lie.off) return answer(404, `{"error":"not found"}`);
    if (lie.account) return answer(200, J({ account: lie.account }));
  }
  const said = await lie.before?.(req.method, u.pathname);
  if (said) return answer(said, `{"error":"no"}`);
  const r = await h.fetchAt(h.url, u.pathname + u.search, { method: req.method, headers: { cookie, origin: h.url, ...(req.headers["content-type"] ? { "content-type": req.headers["content-type"] } : {}) }, ...(chunks.length ? { body: Buffer.concat(chunks) } : {}) });
  let body = await r.text();
  if (lie.one && req.method === "GET" && r.status === 200 && /\/enroll\/[a-z2-7]{26}\/1$/.test(u.pathname)) body = J({ ...JSON.parse(body), msg: lie.one(JSON.parse(body).msg) });
  const lost = await lie.after?.(req.method, u.pathname);
  answer(lost || r.status, lost ? `{"error":"no"}` : body);
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));

const db = await h.mf.getD1Database("SHARE_DB", "sync");
const signedIn = (ago) => db.prepare("UPDATE sessions SET reauth_ms = ?2 WHERE token_hash = ?1").bind(sha(cookie.split("=")[1]), Date.now() - ago).run();
const OLD = 16 * 60_000;
const objects = await h.mf.getDurableObjectNamespace("SYNC_ACCOUNT", "sync"), object = objects.get(objects.idFromName("acct:" + hashA));
const codes = async () => (await object.testCodes()).map((c) => c.state);

// ---- the terminal: as sb cloud login goes
let addr = 0;
const ask = async (token, method, path, json) => {
  const r = await h.fetchAt(h.url, "/api/cloud/v1/" + path, { method, headers: { "cf-connecting-ip": `10.9.${++addr >> 8}.${addr & 255}`, ...(token ? { authorization: "Bearer " + token } : {}), ...(json ? { "content-type": "application/json" } : {}) }, ...(json ? { body: J(json) } : {}) });
  return { status: r.status, ...JSON.parse((await r.text()) || "{}") };
};
const until = async (f, ms = 20000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(150)) { const v = await f(); if (v) return v; } return null; };
async function terminal(pasted, name) {
  const code = await readCliCode(pasted), ctx = { aud: code.aud, account: idOfBytes(Uint8Array.from(Buffer.from(sha("sagebrush-account\n" + code.account).slice(0, 32), "hex"))) };
  const sign = await keyFromSeed(random(32)), kem = await E.newKem(), id = newId(), nN = random(32), wire = new CliJoinChannel(code, "device");
  const rec = { id, name, kind: "cli", sign: b64u(sign.raw), kem: b64u(kem.publicRaw) };
  const first = { account: code.account, session: code.session, access: code.access, msg: await wire.seal(phaseText({ v: 1, account: ctx.account, device: rec, commit: await commitOf(rec, nN) })) };
  const joined = await ask(null, "POST", "device/join", first), t = joined.token;
  const message = (n, ms) => until(async () => { const r = await ask(t, "GET", "device/join/message/" + n); return r.status === 200 ? r.msg : null; }, ms);
  let m2, at, last;
  return {
    id, code, joined, message,
    async digits() {
      m2 = parsePhase(2, await wire.open(await message(2)));
      await ask(t, "POST", "device/join/message/3", { msg: await wire.seal(phaseText({ v: 1, nN: b64u(nN) })) });
      return shortCode(code.session, rec, m2.device, nN, unb64(m2.nE));
    },
    async answer() {
      const m4 = parsePhase(4, await wire.open(await message(4)));
      at = await E.replayFrom((await ask(t, "GET", "device/join/chain?from=0")).entries.map((e) => new TextEncoder().encode(e)), ctx, {});
      const by = at.devices.get(m2.device.id), want = E.nextBody(at, ctx, "add", { device: rec, pop: null });
      if (by?.removed !== null || b64u(by.sign) !== m2.device.sign || at.head !== m2.head.hash || canonText(m4.draft) !== canonText(want)) throw new Error("not this device's add");
      const mac = await E.respond(hpke, kem, unb64(m4.enc), await E.preEntryHash(want)), final = { ...want, pop: { enc: m4.enc, mac: b64u(mac) } };
      const cosig = await sign.sign(E.signedBytes(E.CHAIN_TYPE, E.deviceSigner(m2.device.id, { key: await keyId("ed25519", unb64(m2.device.sign)) }), final));
      last = await ask(t, "POST", "device/join/message/5", { msg: await wire.seal(phaseText({ v: 1, mac: b64u(mac), cosig: b64u(cosig) })) });
      return last.status;
    },
    /** its own add, just after the head it checked; then its own token, and the epoch's secret opened */
    async finish(ms) {
      const news = await until(async () => { const r = await ask(t, "GET", `device/join/chain?from=${at.seq + 1}`); return r.entries?.length ? r.entries : null; }, ms);
      if (!news) return null;
      const state = (await E.applyChainEntry(at, new TextEncoder().encode(news[0]), ctx)).state;
      if (b64u(state.devices.get(id).sign) !== rec.sign) throw new Error("another device's add");
      const { challenge } = await ask(null, "POST", "device/challenge", { account: code.account, device: id });
      const s = await ask(null, "POST", "device/token", { account: code.account, device: id, challenge, sig: b64u(await sign.sign(cliTokenMessage({ ...ctx, challenge, signer: id }))) });
      const w = await ask(s.token, "GET", "device/wrapper");
      const got = await E.openWrapper({ hpke, state, ctx, bytes: new TextEncoder().encode(w.wrapper), me: { kind: "device", id, recipient: kem }, seen: () => false });
      return { token: s.token, opened: got.S.length === 32 };
    },
  };
}
const chain = async () => (await (await h.fetchAt(h.url, "/api/sync/v1/e2e/chain?from=0", { headers: { cookie, origin: h.url } })).json()).entries.length;

const B = await browser();
let tab = null;
try {
  const P = (tab = await B.tab());
  await P.send("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  await P.until(`window.ready === true`, 15000);
  await P.ev(`(async () => { const r = await K.DeviceKeys.create("laptop", e2eAccountOf(${J(hashA)})); await r.confirm(); return true; })()`);
  const ADD = "Add a command-line device…", MATCH = "They match: add this device";
  const W = await P.ev(`({ SIGN_IN: Panel.CLI_SIGN_IN, MISMATCH: Panel.MISMATCH_LINE, LIST: Panel.CLI_LIST, INTRO: Panel.CLI_INTRO, CARE: Panel.CLI_CARE })`);
  // (the button to add one comes when the site has said that it offers it, after the rest is shown)
  const look = async () => { await P.until(`buttons().includes(${J(ADD)})`, lie.off || lie.account ? 500 : 5000).catch(() => {}); return P.ev(`({ text: text(), buttons: buttons(), dialog: !!dlg() })`); };
  const draw = async () => { await P.ev(`section().refresh().then(() => true)`); await look(); };
  /** the button, and the code the dialog then shows */
  const start = async () => { await look(); await P.ev(`click(${J(ADD)})`); await P.until(`pres().length === 2`, 15000); return P.ev(`pres()[1]`); };
  const digits = async () => { await P.until(`dlg() && [...dlg().querySelectorAll("button")].some((b) => b.textContent === ${J(MATCH)})`, 20000); return P.ev(`({ code: pres()[0], text: dlg().innerText })`); };

  // ---- where it is offered
  await draw();
  ok(J((await look()).buttons) === J(["Approve a new device…", ADD]), "offered beside approving a browser", await look());
  for (const [what, l] of [["the site doesn't offer it", { off: true }], ["the server names another account", { account: OTHER }], ["the server names no account", { account: "x" }]]) {
    Object.assign(lie, l);
    await draw();
    ok(J((await look()).buttons) === J(["Approve a new device…"]), `${what}: not offered`, await look());
    Object.assign(lie, { off: false, account: null });
  }

  // ---- a recent sign-in first
  await signedIn(OLD);
  await draw();
  await P.ev(`click(${J(ADD)})`);
  await P.until(`idle() && text().includes(Panel.CLI_SIGN_IN)`, 15000);
  {
    const a = await P.ev(`(() => { const a = document.querySelector("#box a[href^='/auth/']"); return { href: a?.getAttribute("href"), tab: a?.target, errors: document.querySelectorAll("#box .error").length, dialog: !!dlg() }; })()`);
    ok(a.href === "/auth/login?reauth=1&return=%2F" && a.tab === "_blank" && a.errors === 0 && !a.dialog && (await codes()).length === 0, "an old sign-in: asked to confirm it, and no code made", a);
  }
  await signedIn(0);

  // ---- the whole of it
  const NAME = `<img src=x onerror="window.pwned=1"> build server`;
  let kept;
  {
    const code = await start(), d = await P.ev(`({ text: dlg().innerText, command: pres()[0] })`);
    ok(/^sbdev1-[a-z2-7]{62}$/.test(code) && d.command === "sb cloud login" && d.text.includes(W.INTRO) && d.text.includes(W.CARE) && J(await codes()) === J(["open"]), "the dialog: the command to run, and a code, open at the server", d);
    await P.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 700, deviceScaleFactor: 1, mobile: false });
    const wide = await P.ev(`({ page: document.documentElement.scrollWidth, box: dlg().scrollWidth - dlg().clientWidth })`);
    ok(wide.page <= 360 && wide.box <= 0, "the code fits a narrow window", wide);
    if (process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
    await P.send("Emulation.clearDeviceMetricsOverride");
    await P.ev(`click("Copy the code")`);
    ok((await P.ev(`T.copied`)) === code, "Copy copies the code, whole");
    const n = await chain(), t = await terminal(` ${code}\n`, NAME);
    await P.until(`dlg()?.innerText.includes("Checking the other computer")`, 15000).catch(() => {});
    ok(!(await P.ev(`dlg().innerText`)).replace(/\s/g, "").includes(code.slice(7, 40)), "used, and the terminal's digits not there yet: the code is off the dialog");
    const here = await t.digits(), page = await digits();
    ok(t.joined.status === 200 && page.code.replace(" ", "") === here && /^\d{6}$/.test(here), "the terminal joins, and both show the same six digits", { here, page });
    const inert = () => P.ev(`({ els: document.querySelectorAll("img").length, pwned: window.pwned === 1 })`);
    ok(page.text.includes(`“${NAME}”`) && page.text.includes("chose that name itself") && J(await inert()) === J({ els: 0, pwned: false }), "the device's name, as text, and that it chose it itself", page.text);
    const leaks = await P.ev(`(async () => { const c = ${J(code)}.slice(7, 40); const all = (s) => new Promise((ok) => { const r = indexedDB.open("sagebrush-e2e-v1"); r.onsuccess = () => { const g = r.result.transaction(s).objectStore(s).getAll(); g.onsuccess = () => { r.result.close(); ok(JSON.stringify(g.result)); }; }; });
      return { dom: document.documentElement.outerHTML.includes(c), local: JSON.stringify(localStorage).includes(c), pending: (await all("pending")).includes(c), logs: T.logs.some((l) => l.includes(c)) }; })()`);
    ok(Object.values(leaks).every((x) => x === false), "the code, once used, is nowhere in the page, its storage or the console", leaks);
    await sleep(2000);
    ok((await t.message(4, 1)) === null && (await chain()) === n, "no click yet: nothing approved, nothing added");
    await P.ev(`click(${J(MATCH)})`);
    ok((await t.answer()) === 201, "the click: the terminal gets the draft of its own add, and answers");
    await P.until(`idle() && text().includes("Added")`, 20000);
    const v = await look(), f = await t.finish();
    ok(f?.opened && (await chain()) === n + 1, "added: the terminal finds its add, signs in by itself and opens the account's epoch", f);
    ok(v.text.includes(`Added the command-line device “${NAME}”.`) && v.text.includes(W.LIST) && J(v.buttons) === J(["Approve a new device…", ADD, "Remove…"]) && J(await inert()) === J({ els: 0, pwned: false }), "the section says so, and lists the device, its name as text", v);
    kept = { ...f, id: t.id };
    ok((await terminal(code, "again")).joined.status === 403, "the code is used");
  }

  // ---- ended before the click: nothing added, and the code ended at the server
  const gone = async (what, end, words) => {
    const n = await chain(), code = await start(), t = await terminal(code, "nobody");
    await t.digits();
    await digits();
    await end();
    // (idle comes just before the section is drawn again, with what it says)
    await P.until(`idle() && !text().includes("Added") && ${words ? `text().includes(${J(words)})` : `!document.querySelector("#box .error")`}`, 20000);
    const v = await look();
    ok((words ? v.text.includes(words) : !(await P.ev(`document.querySelectorAll("#box .error").length`))) && (await chain()) === n && (await ask(t.joined.token, "GET", "device/join/message/2")).status === 410, `${what}: nothing added, and the terminal is told the code has ended`, v);
  };
  await gone("They're different", () => P.ev(`click("They're different")`), W.MISMATCH);
  await gone("Cancel, by closing the dialog", async () => {
    for (let i = 0; i < 3; i++) { for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27, nativeVirtualKeyCode: 27 }); await sleep(200); }
  }, null);
  {
    const code = await start();
    await P.ev(`click("Cancel")`);
    await P.until(`idle()`, 20000);
    ok((await terminal(code, "late")).joined.status === 403 && !(await P.ev(`document.documentElement.outerHTML`)).includes(code.slice(7, 40)), "Cancel before it is used: the code works no more, and is gone from the page");
  }

  // ---- a message changed by the server: refused before anything of it is shown
  for (const [what, change] of [["a name changed", (m) => m.replace("build", "guild")], ["the MAC left out", (m) => JSON.parse(m).msg]]) {
    lie.one = change;
    const n = await chain(), code = await start();
    await terminal(code, "build box");
    await P.until(`idle() && text().includes(Panel.MISMATCH_LINE)`, 20000);
    const v = await look();
    ok(v.text.includes(W.MISMATCH) && !v.text.includes("guild") && (await chain()) === n && (await codes()).every((s) => s !== "open"), `${what} on the way: setup stops, and the code is ended`, v);
    lie.one = null;
  }

  // ---- the sign-in too old by the time of the add: it waits for the person, and the terminal with it
  {
    const n = await chain(), t = await terminal(await start(), "slow box");
    await t.digits();
    await digits();
    await signedIn(OLD);
    await P.ev(`click(${J(MATCH)})`);
    await t.answer();
    await P.until(`idle() && buttons().includes("Finish adding it")`, 20000);
    const v = await look();
    ok(v.text.includes(await P.ev(`Panel.cliHeldLine("slow box")`)) && !v.text.includes("Added") && (await chain()) === n, "the sign-in too old for the add: asked about, by its name", v);
    await signedIn(0);
    await P.ev(`click("Finish adding it")`);
    await P.until(`idle() && text().includes("Added")`, 20000);
    ok((await t.finish())?.opened && (await chain()) === n + 1, "confirmed and finished: added, and the terminal goes on");
  }

  // ---- a cancel, whatever the server does
  {
    const posts = [], CANCEL = /\/enroll-cli\/[a-z2-7]{26}\/cancel$/;
    const NOT_ENDED = await P.ev(`Panel.CLI_NOT_ENDED`);
    let go;
    lie.before = (m, p) => (m === "GET" && /\/enroll\/[a-z2-7]{26}\/1$/.test(p) ? new Promise((r) => { go = () => r(null); }) : null);
    await start();
    for (let i = 0; !go && i < 100; i++) await sleep(50);
    await P.ev(`click("Cancel")`);
    await P.until(`idle()`, 4000).catch(() => {});
    ok(!!go && (await P.ev(`idle()`)) && !(await codes()).includes("open") && !(await look()).text.includes(NOT_ENDED), "Cancel while a request is unanswered: the dialog is gone and the code ended, at once");
    go();
    // (later in the exchange too: this browser's own message unanswered, then the terminal's last one)
    for (const [what, method, phase] of [["its own first message", "POST", 2], ["the terminal's last message", "GET", 5]]) {
      const n = await chain();
      go = null;
      lie.before = (m, p) => (m === method && new RegExp(`/enroll/[a-z2-7]{26}/${phase}$`).test(p) ? new Promise((r) => { go = () => r(null); }) : null);
      const t = await terminal(await start(), "left box");
      if (phase === 5) { await t.digits(); await digits(); await P.ev(`click(${J(MATCH)})`); }
      for (let i = 0; !go && i < 200; i++) await sleep(50);
      await P.ev(`click("Cancel")`);
      await P.until(`idle()`, 4000).catch(() => {});
      ok(!!go && (await P.ev(`idle()`)) && (await ask(t.joined.token, "GET", "device/join/message/2")).status === 410 && (await chain()) === n, `Cancel while ${what} is unanswered: at once too, and the terminal is told`);
      go();
    }
    lie.before = (m, p) => (CANCEL.test(p) ? (posts.push(p), 503) : null);
    await start();
    await P.ev(`click("Cancel")`);
    await P.until(`idle() && text().includes(Panel.CLI_NOT_ENDED)`, 15000);
    ok(posts.length === 2 && (await codes()).filter((s) => s === "open").length === 1, "the server doesn't end the code: asked twice, and the person is told", posts);
    lie.before = null;
    const s = posts[0].split("/").at(-2);
    await h.fetchAt(h.url, "/api/sync/v1/e2e/enroll-cli/" + s + "/cancel", { method: "POST", headers: { cookie, origin: h.url, "content-type": "application/json" }, body: "{}" });
    // (made at the server, the answer lost: six in a row, more than the four an account may have at once)
    lie.after = (m, p) => (m === "POST" && p.endsWith("/enroll-cli") ? 502 : null);
    for (let i = 0; i < 6; i++) { await draw(); await P.ev(`click(${J(ADD)})`); await P.until(`idle() && !!document.querySelector("#box .error")`, 15000); }
    lie.after = null;
    ok(!(await codes()).includes("open"), "a code whose making got no answer is ended, so none keeps its place", await codes());
  }

  // ---- held, then not added: its terminal is told; and nothing is added once the code is about to end
  {
    const held = async (name) => {
      const t = await terminal(await start(), name);
      await t.digits();
      await digits();
      await signedIn(OLD);
      await P.ev(`click(${J(MATCH)})`);
      await t.answer();
      await P.until(`idle() && buttons().includes("Finish adding it")`, 20000);
      await signedIn(0);
      return t;
    };
    const n = await chain(), told = async (t) => (await ask(t.joined.token, "GET", "device/join/chain?from=0")).status;
    // (the server's longest name, wide letters all, in a narrow window)
    const WIDE = "W".repeat(64);
    await P.send("Emulation.setDeviceMetricsOverride", { width: 360, height: 700, deviceScaleFactor: 1, mobile: false });
    let t = await held(WIDE);
    ok((await P.ev(`document.documentElement.scrollWidth`)) <= 360, "a long name stays in a narrow window");
    await P.send("Emulation.clearDeviceMetricsOverride");
    await P.ev(`click("Don't add it")`);
    await P.until(`idle() && !text().includes("WWW")`, 15000);
    ok((await told(t)) === 410 && (await chain()) === n, "Don't add it: nothing added, and the terminal is told that the code has ended");
    t = await held("late box");
    const asked = [];
    lie.before = (m, p) => { if (m === "POST" && p.endsWith("/e2e/chain")) asked.push(p); return null; };
    await P.ev(`(window.realNow = Date.now, Date.now = () => realNow() + 9.6 * 60000, click("Finish adding it"))`);
    await P.until(`idle() && text().includes(Panel.LAPSED_LINE)`, 15000);
    await P.ev(`(Date.now = realNow, true)`);
    ok(!asked.length && (await told(t)) === 410 && (await chain()) === n, "finished when the terminal could no longer see it: not sent, and both are told", asked);
    lie.before = null;
  }

  // ---- the section doesn't wait for whether the site offers this; and an add that a later try confirms is listed
  {
    let go, tries = 0;
    lie.before = (m, p) => (m === "GET" && p.endsWith("/enroll-cli") ? new Promise((r) => { go = () => r(null); }) : null);
    await P.ev(`section().refresh().then(() => true)`);
    const early = await P.ev(`buttons()`);
    go();
    ok(early[0] === "Approve a new device…" && !early.includes(ADD) && (await look()).buttons.includes(ADD), "the rest of the section is there before the site has said whether it offers this", early);
    lie.before = null;
    const t = await terminal(await start(), "retry box");
    await t.digits();
    await digits();
    lie.before = (m, p) => (m === "POST" && p.endsWith("/e2e/chain") && ++tries <= 2 ? 503 : null);
    await P.ev(`click(${J(MATCH)})`);
    await t.answer();
    await P.until(`idle() && [...document.querySelectorAll("#box li")].some((l) => l.textContent.includes("retry box"))`, 20000);
    lie.before = null;
    ok(tries === 3 && (await t.finish())?.opened, "added at the third try, by itself: listed, without opening the section again", tries);
    await P.ev(`T.answer = true; [...document.querySelectorAll("#box li")].find((l) => l.textContent.includes("retry box")).querySelector("button").click(); true`);
    await P.until(`idle() && text().includes("Removed")`, 20000);
  }

  // ---- too many at once
  {
    const post = (p, b) => h.fetchAt(h.url, "/api/sync/v1/e2e/enroll-cli" + p, { method: "POST", headers: { cookie, origin: h.url, "content-type": "application/json" }, body: J(b) });
    const open = [];
    for (let i = 0; i < 5; i++) { const s = newId(), r = await post("", { session: s, access_hash: b64u(random(32)) }); if (r.status === 201) open.push(s); }
    await draw();
    await P.ev(`click(${J(ADD)})`);
    await P.until(`idle() && document.querySelector("#box .error")`, 15000);
    ok((await look()).text.includes("Too many device setups"), "too many codes at once: said so", await look());
    for (const s of open) await post(`/${s}/cancel`, {});
  }

  // ---- the list, and Remove: whatever the sign-in's age, and where none can be added
  {
    await signedIn(OLD);
    lie.off = true;
    await draw();
    const v = await look(), n = await chain();
    ok(v.text.includes(NAME) && v.text.includes("slow box") && J(v.buttons) === J(["Approve a new device…", "Remove…", "Remove…"]), "both are listed, also where none can be added", v);
    const mine = `[...document.querySelectorAll("#box li")].find((l) => l.textContent.includes("build server")).querySelector("button").click()`;
    await P.ev(`T.answer = false; ${mine}; true`);
    await sleep(500);
    ok((await chain()) === n && (await ask(kept.token, "GET", "device/wrapper")).status === 200, "asked first: not confirmed, nothing removed");
    await P.ev(`T.answer = true; ${mine}; true`);
    await P.until(`idle() && text().includes("Removed")`, 20000);
    const after = await look();
    ok(J(after.buttons) === J(["Approve a new device…", "Remove…"]) && !after.text.split("Removed")[0].includes("build server") && (await P.ev(`T.confirms.at(-1)`)) === (await P.ev(`Panel.cliRemoveConfirm(${J(NAME)})`)), "removed: off the list", after);
    const r = await ask(kept.token, "GET", "device/wrapper");
    ok(r.status === 403 && r.error?.code === "removed" && (await chain()) === n + 1, "and its access has ended", r);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e), await tab?.ev(`({ text: text(), dialog: dlg()?.innerText ?? null, logs: T.logs.slice(-5) })`).catch(() => null));
} finally {
  await B.close?.();
  server.close();
  await h.stop();
}
console.log(failures ? `${count - failures}/${count} passed` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
