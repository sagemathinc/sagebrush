// For the suites of the person's hosts in all their browsers (test-hosts-follow*.mjs): the built page in browsers of their own
// (headless Chromiums, each its own profile and session), the real key chain and record in Miniflare, and real hosts
// (host/src, each in a process of its own).
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { startCloud } from "./test-harness.mjs";
import { device, deviceOrigin } from "../../workspace/cloud-devices.mjs";

const here = dirname(fileURLToPath(import.meta.url)), DIST = join(here, "../..", "dist"), ROOT = join(here, "../../..");
export const A = "a9f2a9f2-0011-4a9f-8a9f-a9f2a9f2a911"; export const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failures = 0, count = 0;
export const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 1500) : "")); if (!c) failures++; };
if (!existsSync(join(DIST, "agents", "agents.js")) || !existsSync(join(DIST, "sagebrush-cloud.js"))) {
  console.log("FAIL web/dist has no built Agents page: SAGEBRUSH_AGENTS=1 bun web/build.ts first");
  process.exit(1);
}
export const top = mkdtempSync(join(tmpdir(), "sb-hosts-follow-")), home = join(top, "one"), home2 = join(top, "two");
mkdirSync(home); mkdirSync(home2);
/** Another host's home folder. */
export const homeOf = (name) => { mkdirSync(join(top, name)); return join(top, name); };
// (what the browsers are given: this build, or another tree's)
const SHOWN = join(top, "dist");
symlinkSync(DIST, SHOWN);
export const build = (tree) => { unlinkSync(SHOWN); symlinkSync(tree ? join(tree, "web/dist") : DIST, SHOWN); };
// (the host, asked by lines: what it answers is one line each. OLDER: as one from before browsers said who they are; HOST:
//  another tree's)
writeFileSync(join(top, "host.mjs"), `
if (process.env.OLDER) Bun.plugin({ name: "older", setup: (b) => b.onLoad({ filter: /host\\/src\\/verbs\\/device\\.ts$/ }, async (f) => {
  const now = await Bun.file(f.path).text(), was = now.replaceAll("identities: 1, ", "").replace('"device.identify"', '"device.not1"').replace('"device.refuse"', '"device.not2"').replaceAll("identity: ", "not3: ");
  if (was === now || /identities: 1, |"device\\.(identify|refuse)"/.test(was)) throw new Error("the older host isn't one");
  return { contents: was, loader: "ts" };
}) });
// (the person says yes to each browser that comes in by the host's link: host-yes.mjs. An older tree's host doesn't ask)
const { startHost } = await import(process.env.HOST ? process.env.HOST + "/host/src/main.ts" : ${J(join(ROOT, "host/test/host-yes.mjs"))});
const [home, port, origins, name] = process.argv.slice(2), S = ${J(join(ROOT, "host/test/stubs"))};
const H = startHost({ dir: home + "/.sagebrush-host", name, home, work: home + "/work", origins: origins.split(","), site: origins.split(",")[0], port: Number(port), given: { claude: S + "/claude", codex: S + "/codex" }, log: () => {} });
const say = (x) => console.log(JSON.stringify(x));
say({ port: H.transport.loopbackPort });
for await (const line of console) {
  const [what, arg] = line.split(" ");
  if (what === "pair") say(H.transport.pairing().query);
  else if (what === "devices") say(H.transport.sessions.list().devices.map((d) => ({ name: d.name, identity: d.identity ?? null })));
  // (how many browsers the last list has that it took of an account; -1: it never took one)
  else if (what === "listed") { const f = home + "/.sagebrush-host/account-lists.json", { existsSync, readFileSync } = await import("node:fs"); say(existsSync(f) ? JSON.parse(readFileSync(f, "utf8")).data.lists[0]?.now.length ?? -1 : -1); }
  else if (what === "id") say(H.transport.keys.id);
  // (a browser paired long ago, which never said who it is)
  else if (what === "unsaid") say(H.transport.sessions.hello(Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("base64url"), { code: H.transport.pairing().code, kind: "browser", name: arg }).ok);
  else if (what === "chat") say(H.chats.create("claude", arg).id);
}
`);
/** The first host, "my lab": started again it's the same one, at the same port. */
export const lab = { host: null, port: 0, home, async start(env) { this.host = await start("my lab", home, this.port, env); this.port = this.host.port; }, async stop() { const { p } = this.host; this.host = null; await stop(p); } };
const running = new Set();
export const origins = [];
export const start = async (name, home, port, env = {}) => {
  const p = spawn("bun", [join(top, "host.mjs"), home, String(port), origins.map((o) => o.origin).join(), name], { stdio: ["pipe", "pipe", "inherit"], env: { ...process.env, HOME: home, STUB_LOG: join(home, "stub.log"), ...env } });
  running.add(p); p.once("exit", () => running.delete(p));
  const lines = [], waits = [];
  createInterface({ input: p.stdout }).on("line", (l) => { let v; try { v = JSON.parse(l); } catch { return; } (waits.shift() ?? ((x) => lines.push(x)))(v); });
  const next = () => (lines.length ? Promise.resolve(lines.shift()) : new Promise((r) => waits.push(r)));
  return { p, port: (await next()).port, ask: (q) => { const r = next(); p.stdin.write(q + "\n"); return r; } };
};
export const stop = (p) => new Promise((r) => { p.once("exit", r); p.kill("SIGTERM"); setTimeout(() => p.kill("SIGKILL"), 5000).unref(); });

export const DLG = `document.querySelector("dialog.mfk[open]")`;
export const PLACE = `(() => { const n = [...document.querySelectorAll("#side-files-body .ft-name")].find((x) => x.textContent === "My files" || x.textContent === "This browser"); const row = n?.closest(".ft-row"); return n ? { label: n.textContent, text: row?.querySelector(".ft-status")?.textContent ?? row?.querySelector(".ft-dot")?.title ?? "" } : null; })()`;
export const SECTIONS = `[...document.querySelectorAll("#threads .thost")].map((h) => h.querySelector(".thost-name").textContent)`;
export const ON = `!!document.querySelector("#threads .thost .conn.on")`;
const R2 = { R2_ACCOUNT_ID: "f".repeat(32), R2_PARENT_ACCESS_KEY_ID: "e".repeat(32), R2_PARENT_SECRET_ACCESS_KEY: "d".repeat(64) };
/** `run` with the site and `n` browsers of its own each, signed in as A. */
export async function follow(name, n, run, { accounts = [A] } = {}) {
const h = await startCloud({ accounts, cloud: true, bindings: { SYNC_E2E: "1", ...R2 } });
const browsers = [];
try {
  for (let i = 0; i < n; i++) { origins.push(await deviceOrigin({ target: h.url, cookie: await h.signIn(A), files: SHOWN })); browsers.push(await device()); }
  const PAGE = "/agents/?ui=next&chat&speed=20";
  /** `up`: what says that the page is there (its files don't open while their account isn't signed in). */
  const load = async (P, i, path = PAGE, up = "window.__pageFiles?.w") => {
    const n = P.loads;
    await P.send("Page.navigate", { url: origins[i].origin + path });
    for (let t = 0; t < 150 && P.loads <= n; t++) await sleep(100);
    await P.until(`document.readyState === "complete" && !!${up}`, 30000);
  };
  /** The tab away from the page, on about:blank, and there: Chrome answers Page.navigate a moment before that, and an address it's
   *  given in between is lost, with no answer, where the page being left has a beforeunload listener. */
  const away = async (P) => {
    const { loaderId } = await P.send("Page.navigate", { url: "about:blank" });
    for (const end = Date.now() + 30000; !P.came.has(loaderId); await sleep(10)) if (Date.now() > end) throw new Error("about:blank didn't come in 30 s");
  };
  const sent = [], /** what the pages warned of */ said = [];
  const tab = async (i, path) => {
    const P = await browsers[i].tab();
    browsers[i].handlers.add((m) => {
      if (m.sessionId !== P.sessionId) return;
      if (m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true });
      if (m.method === "Runtime.consoleAPICalled" && /^(warning|error)$/.test(m.params.type)) said.push(`${"abcd"[i]}: ${m.params.args.map((x) => x.value ?? x.description).join(" ")}`);
      if (m.method === "Network.requestWillBeSent" && m.params.request.postData) sent.push(m.params.request.url + " " + m.params.request.postData);
      if (m.method === "Network.webSocketFrameSent" && !/127\.0\.0\.1:\d+\/sagebrush/.test(m.params.url ?? "")) sent.push(m.params.response.payloadData);
    });
    await P.send("Page.enable", {}); await P.send("Runtime.enable", {}); await P.send("Network.enable", { maxPostDataSize: 1 << 20 });
    await load(P, i, path);
    return P;
  };
  const text = (P) => P.ev(`${DLG}?.innerText ?? null`);
  const now = async (P) => J([said.slice(-14), await text(P)]);
  const title = (P, t, ms = 40000) => P.until(`${DLG}?.querySelector("h3")?.textContent === ${J(t)}`, ms).catch(async (e) => { throw new Error(`no dialog ${J(t)}: ${await now(P)}: ${e.message}`); });
  const has = (P, t, ms = 40000) => P.until(`(${DLG}?.innerText ?? "").includes(${J(t)})`, ms).catch(async (e) => { throw new Error(`not said ${J(t)}: ${await now(P)}: ${e.message}`); });
  const seen = (P, x, ms = 40000) => P.until(x, ms).then(() => true, () => false);
  const press = (P, label) => P.ev(`(() => { const b = [...${DLG}.querySelectorAll("button")].find((b) => b.textContent === ${J(label)}); if (!b) throw new Error("no button ${label} in " + ${DLG}.innerText); b.click(); return true; })()`);
  const type = async (P, v) => { await P.until(`!!${DLG}?.querySelector("input:not([type=checkbox])")`, 30000); return P.ev(`(() => { ${DLG}.querySelector("input:not([type=checkbox])").value = ${J(v)}; return true; })()`); };
  const gone = (P) => P.until(`!${DLG}`, 40000).catch(async (e) => { throw new Error(`a dialog stays: ${await now(P)}: ${e.message}`); });
  const menu = (P, label) => P.ev(`(() => { document.querySelector("#acctslot .sbacct-btn").click(); const b = [...document.querySelectorAll("#acctslot .sbacct-menu button")].find((x) => x.textContent === ${J(label)} && !x.hidden); if (!b) return false; b.click(); return true; })()`);
  const saved = (P) => P.until(`/saved/.test((${PLACE})?.text ?? "") && (${PLACE}).label === "My files"`, 40000).catch(async (e) => { throw new Error(`not saved: ${await now(P)}: ${e.message}`); });
  const look = (P) => P.ev(`(document.dispatchEvent(new Event("visibilitychange")), true)`);
  const shot = async (P, name, size) => {
    if (!process.env.SHOTS) return;
    if (size) await P.send("Emulation.setDeviceMetricsOverride", { width: size[0], height: size[1], deviceScaleFactor: 1, mobile: false });
    if (size) await P.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: size[2] ?? "light" }] });
    await sleep(400);
    writeFileSync(join(process.env.SHOTS, `follow-${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  };
  /** The recovery kit's code, saved, and typed back. */
  const keepCode = async (P) => {
    await title(P, "Your recovery kit");
    const code = await P.ev(`${DLG}.querySelector("pre").textContent`);
    await press(P, "I saved it"); await title(P, "Is it there?"); await type(P, code); await press(P, "Go on");
    return code;
  };
  /** `to` approved from `from`: what `from` said as it asked for the digits. */
  const approve = async (from, to) => {
    await title(to, "Approve this browser");
    await title(from, "Is this you?");
    await press(from, "Show code");
    await to.until(`!!${DLG}?.querySelector(".mfk-digits")`, 30000);
    await has(from, "Type the six digits");
    await shot(from, "a-digits", [1280, 800]);
    const said = await text(from), six = await to.ev(`${DLG}.querySelector(".mfk-digits").textContent.replace(/\\D/g, "")`);
    await type(from, six); await press(from, "Go on"); await has(from, "They match"); await press(to, "They match");
    await has(from, "It opens your files");
    const end = await text(from);
    await shot(from, "a-added", [1280, 800]);
    await press(from, "Done"); await gone(from); await gone(to);
    return { said, end };
  };
  /** Paired with the host `x` by its link: whether it's connected then. */
  const pair = async (P, x, on = 1) => {
    await P.ev(`(location.hash = ${J(await x.ask("pair"))}, true)`);
    await P.until(`!!document.querySelector("dialog[open] .sb-yes")`, 30000);
    await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    return seen(P, `document.querySelectorAll("#threads .thost .conn.on").length === ${on}`);
  };
  /** The account's list of hosts written last by `P`: it pins a chat of the first host's. */
  const writes = async (P) => {
    const chat = await lab.host.ask("chat one"), row = `document.querySelector('#threads .thread[data-thread="${chat}"]')`;
    await P.until(`!!${row}`, 30000);
    const n = () => P.ev(`performance.getEntriesByType("resource").filter((r) => /e2e\\/record/.test(r.name)).length`), before = await n();
    if (!(await P.ev(`(() => { const row = ${row}.closest(".trow"); [...row.querySelectorAll("button")].at(-1).click(); const m = [...document.querySelectorAll("[role=menuitem], .menu button, .tmenu button")].find((x) => /^Pin/.test(x.textContent.trim())); m?.click(); return !!m; })()`))) throw new Error("no Pin in the chat's menu");
    for (let i = 0; i < 100 && (await n()) < before + 2; i++) await sleep(100);
  };
  /** `P` in with the recovery code `code`, up to the question about the other browsers. */
  const byCode = async (P, code) => {
    await title(P, "Approve this browser"); await has(P, "Open Sagebrush in a browser you already use");
    await press(P, "Use my recovery code"); await title(P, "Use my recovery code"); await type(P, code); await press(P, "Go on");
    await has(P, "Your recovery code still works", 60000); await press(P, "Go on");
    await title(P, "Your other browsers"); await has(P, "Remove the ticked ones");
  };
  /** Every other browser ticked in that question. */
  const tickAll = (P) => P.ev(`(${DLG}.querySelectorAll("input[type=checkbox]").forEach((x) => { x.checked = true; }), true)`);
  /** What `P` says from there on, each of it answered with "Go on", till one is `end`. */
  const goesOn = async (P, end, ms = 60000) => {
    const said = [];
    for (const t0 = Date.now(); Date.now() - t0 < ms; await sleep(100)) {
      const t = await text(P);
      if (t && !said.includes(t)) said.push(t);
      if (end.test(t ?? "")) break;
      if (/\bGo on$/.test(t ?? "")) await press(P, "Go on").catch(() => {});
    }
    return said;
  };
  /** How many browsers the first host knows as the account's or its own, once there are `n` (or after `ms`). */
  const known = async (n, ms = 30000) => {
    let l = await lab.host.ask("devices");
    for (const t0 = Date.now(); l.length !== n && Date.now() - t0 < ms; l = await lab.host.ask("devices")) await sleep(200);
    return l;
  };
  await run({ writes, byCode, tickAll, goesOn, known, h, browsers, pair, shot, load, away, tab, text, now, title, has, seen, press, type, gone, menu, saved, look, keepCode, approve, sent, said });
} catch (e) {
  count++; failures++;
  console.log("FAIL (stopped)", e?.stack ?? e);
} finally {
  for (const p of running) await stop(p);
  for (const x of browsers) await x.close?.();
  for (const o of origins) await o.close();
  await h.stop();
  rmSync(top, { recursive: true, force: true });
}
console.log(failures ? `${name}: ${failures} of ${count} FAILED` : `${name}: all ${count} passed`);
process.exit(failures ? 1 : 0);
}
