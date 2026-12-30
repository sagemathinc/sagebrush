// ci: web-hosts.1 order=64 runner=bun chrome
// The list of sign-ins in a host's own window (page/host-accounts.ts), in headless Chromium against the assembled host: the
// list; the buttons of each; signing out, removing and adding, what's said when the host refuses; its place kept as the
// list changes from elsewhere; a host from before these verbs; the terminal's part of the page there and not. The
// host's answers about sign-ins are given here (`acc`), as host/test/test-accounts.mjs tests what the host does.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-accounts.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../test-deadline.mjs";
import { devtoolsPort, startServe } from "../test-port.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";

const here = dirname(fileURLToPath(import.meta.url));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => {
  checks++;
  if (!cond) fails++;
  console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 400) : ""}`);
};

let server;
const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-agents-hostacc-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });

// (the host: its home a temp folder, removed at the end unless KEEP=1; its own folder inside that home)
const home = mkdtempSync(join(tmpdir(), "sb-agents-htacc-"));
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
// (a turn whose message has these words in it goes on until they're others, or none: the page sees it however long that takes)
process.env.STUB_HOLD = join(home, "hold");
const hold = (words) => (words ? writeFileSync(process.env.STUB_HOLD, words) : rmSync(process.env.STUB_HOLD, { force: true }));
const hostOpts = { dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} };
// (the host's calls: `at` one of them: held, or refused, before the host sees it)
const at = {};
const call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { const r = await at[name]?.(raw); return r ?? call0.call(this, name, raw, ctx); };
const H = startHost({ ...hostOpts, port: 0 });
let H2;

let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  let targets;
  for (let i = 0; i < 300 && !targets; i++) targets = await fetch(`http://127.0.0.1:${cdpPort}/json`).then((r) => r.json(), () => sleep(100).then(() => undefined));
  const cdp = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map();
  let exceptions = [], onPaused = null;
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
    else if (m.method === "Fetch.requestPaused") void onPaused(m.params);
    else if (m.method === "Page.javascriptDialogOpening") cdp.send(JSON.stringify({ id: ++n, method: "Page.handleJavaScriptDialog", params: { accept: true } }));
  };
  const send = (method, params = {}) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(JSON.stringify({ id, method, params })); return () => waiting.delete(id); });
  const ev = async (expression) => { const r = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
  const seen = async (expr, ms = 10000) => { try { await until(expr, ms); return true; } catch (e) { return notYet(e); } };
  await send("Runtime.enable");
  await send("Page.enable");
  // (the terminal's part of the page, which fills hooks.hostSignIn: stood in for as the page's script is read, by
  //  window.__sbHostSignIn once this test sets it. What the page's own sets there is let go)
  let filled = 0;
  onPaused = async (p) => {
    const got = await send("Fetch.getResponseBody", { requestId: p.requestId }), js = got?.body === undefined ? "" : got.base64Encoded ? Buffer.from(got.body, "base64").toString() : got.body;
    if (!/hostSignIn: ?null/.test(js)) { await send("Fetch.continueRequest", { requestId: p.requestId }); return; }
    filled++;
    const headers = p.responseHeaders.filter((h) => !/^content-(length|encoding)$/i.test(h.name));
    await send("Fetch.fulfillRequest", { requestId: p.requestId, responseCode: p.responseStatusCode, responseHeaders: headers, body: Buffer.from(js.replace(/hostSignIn: ?null/, "get hostSignIn(){return window.__sbHostSignIn??null},set hostSignIn(f){}")).toString("base64") });
  };
  await send("Fetch.enable", { patterns: [{ urlPattern: "*/agents/*.js*", requestStage: "Response" }] });
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
  const go = async (url) => {
    await send("Page.navigate", { url });
    await sleep(300);
    await until(`document.readyState === 'complete' && !!document.querySelector('#editor .mb')`);
    await sleep(300);
  };

  const ID = H.transport.keys.id;
  const text = (q) => `(document.querySelector(${JSON.stringify(q)})?.innerText ?? "")`;
  const who = text("#who");
  const click = (q) => ev(`(document.querySelector(${JSON.stringify(q)})?.click(), true)`);


  const gone = async () => { await ev(`(localStorage.clear(), sessionStorage.clear(), localStorage.setItem("sb-ui", "next"), new Promise((r) => { const q = indexedDB.deleteDatabase("sagebrush-host-device-v1"); q.onsuccess = q.onerror = q.onblocked = () => r(true); }))`); };
  const pairUp = async () => { await until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await click("dialog[open] .sb-yes"); await until(`!!document.querySelector("#threads .thost .conn.on") && /on lab box/.test(${who})`, 15000); };
  await go(`${origin}/agents/?speed=20&setup=1`);
  await gone();
  exceptions = [];
  const page = "dialog.host-page-dlg[open]", list = `${text(`${page} .si`)}.replace(/\\s*\\n\\s*/g, " · ")`;
  const open = async () => { await click(`#threads .thost[data-key="host:${ID}"] .thost-name`); await click(`${page} .hp-h button`); };
  const close = () => ev(`(document.querySelector("${page}").close(), true)`);
  const rows = () => ev(`[...document.querySelectorAll("${page} .si-row")].map((r) => r.innerText.replace(/\\s*\\n\\s*/g, " | ").trim())`);
  // (the buttons of one: `of` says which, `items` and `choose` are about it)
  let at1 = "";
  const its = () => `[...(document.querySelector('${page} .si-acts [data-key="${at1}"]')?.closest(".si-acts").querySelectorAll("button") ?? [])]`;
  const items = () => ev(`${its()}.map((b) => b.textContent)`);
  const of = async (key) => { at1 = key; await until(`${its()}.length > 0`, 3000); };
  const choose = async (label) => { await until(`${its()}.some((b) => b.textContent === ${JSON.stringify(label)} && !b.disabled)`, 3000); await ev(`(${its()}.find((b) => b.textContent === ${JSON.stringify(label)}).click(), true)`); };
  const key = async (k) => { for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: k, code: k, windowsVirtualKeyCode: { Escape: 27, ArrowDown: 40, Enter: 13 }[k], ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}) }); await sleep(80); };
  const notes = `[...document.querySelectorAll("${page} .si-note")].map((x) => x.textContent).join("|")`;
  // (said where it can be seen: the text is the topmost thing at its own place in the window)
  const seenNote = () => ev(`(() => { const p = [...document.querySelectorAll("${page} .si-note")].find((x) => x.textContent), r = p?.getBoundingClientRect(); return !!r && r.height > 0 && r.top >= 0 && r.bottom <= innerHeight && document.elementFromPoint(r.left + 5, r.top + r.height / 2) === p; })()`);

  // ---- the host's sign-ins, as this test has them
  at["models.list"] = () => ({ result: { models: [{ id: "local", provider: "endpoint", model: "garden", name: "Garden", label: "Garden", where: "lab box", warnings: [] }] } });
  const own = (who) => ({ id: "default", signedIn: true, who, removable: false, inUse: false });
  let acc = { claude: [own("person@example.com, max")], codex: [own("ChatGPT")] }, extra = {};
  const asked = [];
  const answer = () => { for (const l of Object.values(acc)) for (const s of l) s.key ??= s.id; return ({ result: { agents: [{ agent: "claude", name: "Claude Code", installed: true, managed: true, accounts: acc.claude, ...extra }, { agent: "codex", name: "Codex", installed: true, managed: true, accounts: acc.codex }] } }); };
  // (as the host has it: signing out and removing name the sign-in's key. One given none here has its id as the key)
  const keyed = (p) => typeof p.key === "string" && (acc[p.agent].find((x) => x.id === p.id)?.key ?? p.id) === p.key, noKey = { error: { code: -32602, message: "key: a string" } };
  at["accounts.list"] = () => { asked.push(["list"]); return answer(); };
  at["host.facts"] = async (p) => { const x = await at["accounts.list"](p); return x.result ? { result: { ...x.result, devices: [] } } : x; };
  at["accounts.add"] = (p) => { asked.push(["add", p]); acc.claude.push({ id: p.name, signedIn: false, removable: true, inUse: false }); H.transport.notify("accounts.changed", {}); return { result: { id: p.name } }; };
  at["accounts.signout"] = (p) => { asked.push(["signout", p]); if (!keyed(p)) return noKey; const s = acc[p.agent].find((x) => x.id === p.id); s.signedIn = false; delete s.who; return { result: { signedOut: true } }; };
  at["accounts.remove"] = (p) => { asked.push(["remove", p]); if (!keyed(p)) return noKey; acc[p.agent] = acc[p.agent].filter((x) => x.id !== p.id); return { result: { removed: true } }; };
  const changes = () => asked.filter((x) => x[0] !== "list");

  await go(`${origin}/agents/?speed=20#${H.transport.pairing().query}`);
  await pairUp();
  ok("HA-hook", filled > 0, "(the terminal's place in the page's script is found)");
  await open();
  ok("HA-list", await seen(`/ChatGPT/.test(${list})`) && (await rows()).join(" / ") === "Claude Code | lab box's own | person@example.com, max | Sign out… / Codex | lab box's own | ChatGPT | Sign out…", "a host's window lists its sign-ins, and who as", await rows());

  // ---- the buttons
  await of("claude/default");
  ok("HA-own", (await items()).join() === "Sign out…", "the host's own can be signed out, not removed", await items());

  // ---- one added; this page has no terminal of the host's
  await ev(`(document.querySelector('${page} [data-key="add"]').focus(), document.querySelector('${page} [data-key="add"]').click(), true)`);
  ok("HA-add-focus", await ev(`document.activeElement.dataset.key === "add-name"`), "Add a sign-in: the name is ready to be typed");
  await send("Input.insertText", { text: "wo" });
  acc.codex[0].inUse = true; H.transport.notify("accounts.changed", {});
  ok("HA-typing", await seen(`/in use now/.test(${list})`, 5000) && await ev(`document.activeElement.dataset.key === "add-name" && document.activeElement.value === "wo"`), "something changed meanwhile: the list is drawn again, what's being typed stays", await ev(list));
  await send("Input.insertText", { text: "rk" });
  await key("Enter");
  ok("HA-added", await seen(`/work · not signed in/.test(${list}) && !document.querySelector("${page} .si-add")`, 5000) && JSON.stringify(changes()) === '[["add",{"agent":"claude","name":"work"}]]', "Enter adds it: listed, not signed in yet", [await rows(), changes()]);
  ok("HA-no-term", await seen(`/needs a terminal on lab box/.test(${notes})`, 3000), "with no terminal in this page yet, it says that signing in needs one", await ev(notes));
  for (const [w, h] of [[1024, 600], [390, 700]]) { await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await ev(`(document.querySelector("${page} .si-note").scrollIntoView({ block: "nearest" }), true)`); ok(`HA-no-term-${w}`, await seenNote(), `…where it can be seen, in a window of ${w} by ${h}`); }
  await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });

  // ---- signing in, with the terminal's part there
  await ev(`(window.__sbHostSignIn = (h, w, done) => { window.__si = { host: h.name, ...w }; window.__siDone = done; }, true)`);
  await of("claude/work");
  ok("HA-new-menu", (await items()).join() === "Remove…,Sign in…", "one not signed in: sign in, or remove", await items());
  await choose("Sign in…");
  ok("HA-signin", JSON.stringify(await ev(`window.__si ?? null`)) === '{"host":"lab box","agent":"claude","id":"work"}', "Sign in…: the terminal is asked for by the sign-in's agent and id, nothing else", await ev(`window.__si ?? null`));
  Object.assign(acc.claude[1], { signedIn: true, who: "lab@example.com, team" });
  await ev(`(window.__siDone(), true)`);
  ok("HA-signed-in", await seen(`/work · lab@example\\.com, team/.test(${list})`, 5000), "its terminal closed: shown signed in", await rows());

  // ---- the program couldn't say (it was too slow, or failed): not told as signed out
  acc.claude[1] = { ...acc.claude[1], signedIn: false, unknown: true, who: undefined }; H.transport.notify("accounts.changed", {});
  ok("HA-unknown", await seen(`/work · couldn't be checked just now/.test(${list})`, 5000) && !/not signed in/.test(await ev(list)), "whether it's signed in couldn't be checked: said so, not that it's signed out", await rows());
  await of("claude/work");
  ok("HA-unknown-menu", (await items()).join() === "Check again,Remove…,Sign in…", "…with a way to check again", await items());
  delete acc.claude[1].unknown; Object.assign(acc.claude[1], { signedIn: true, who: "lab@example.com, team" });
  const facts0 = at["host.facts"]; at["host.facts"] = () => new Promise(() => {}); // (what it last heard isn't enough: its programs are asked)
  await choose("Check again");
  ok("HA-unknown-again", await seen(`/work · lab@example\\.com, team/.test(${list})`, 5000), "…which asks the host again", await rows());
  at["host.facts"] = facts0;

  // ---- refused, signed out, removed
  const real = at["accounts.signout"];
  at["accounts.signout"] = () => ({ error: { code: -32003, message: '"work" is in use: a chat is working on it now' } });
  await of("claude/work"); await choose("Sign out…");
  ok("HA-refused", await seen(`/Not signed out: "work" is in use/.test(${notes})`, 5000) && /work · lab@/.test(await ev(list)), "the host refuses: said in its words, the list as it is", await ev(notes));
  ok("HA-refused-seen", await seenNote(), "…on top of the host's page, not behind it");
  at["accounts.signout"] = real;
  await until(`!document.querySelector("${page} .si.busy")`, 5000);
  await of("claude/work"); await choose("Sign out…");
  ok("HA-signout", await seen(`/work · not signed in/.test(${list})`, 5000) && JSON.stringify(changes().at(-1)) === '["signout",{"agent":"claude","id":"work","key":"work"}]', "signed out", [await rows(), changes().at(-1)]);
  await of("claude/work"); await choose("Remove…");
  ok("HA-remove", await seen(`!/work/.test(${list})`, 5000) && JSON.stringify(changes().at(-1)) === '["remove",{"agent":"claude","id":"work","key":"work"}]', "removed", [await rows(), changes().at(-1)]);

  // ---- a button while the list changes, and another sign-in added since under its name
  acc.claude.push({ id: "work", key: "k1", signedIn: true, removable: true, inUse: false });
  H.transport.notify("accounts.changed", {}); await until(`/work/.test(${list})`, 5000);
  await of("claude/work"); await ev(`(${its()}[1].focus(), true)`);
  acc.codex[0].inUse = false; H.transport.notify("accounts.changed", {});
  await until(`!/in use now/.test(${list})`, 5000);
  ok("HA-focus-stays", (await items()).join() === "Remove…,Sign out…" && await ev(`document.activeElement.dataset.key === "claude/work"`), "something else changed: the keyboard stays on its button", await items());
  await ev(`(window.__b = ${its()}[0], true)`); const n0 = asked.length; H.transport.notify("accounts.changed", {}); for (let i = 0; i < 60 && asked.length === n0; i++) await sleep(50); await sleep(200);
  ok("HA-same-buttons", asked.length > n0 && await ev(`window.__b.isConnected`), "asked again with nothing changed: the same buttons, so one being pressed isn't taken away");
  // (whether it can be checked changes: its buttons go with that, either way)
  acc.claude[1].signedIn = false; H.transport.notify("accounts.changed", {}); await until(`/work · not signed in/.test(${list})`, 5000);
  const flip = []; for (const unknown of [true, undefined]) {
    acc.claude[1].unknown = unknown; H.transport.notify("accounts.changed", {});
    await seen(`/work · ${unknown ? "couldn't be checked" : "not signed in"}/.test(${list})`, 5000); flip.push((await items()).join());
  }
  ok("HA-menu-unknown", JSON.stringify(flip) === JSON.stringify(["Check again,Remove…,Sign in…", "Remove…,Sign in…"]), "a sign-in that can't be checked any more, or can again: its buttons are what goes with it", flip);
  await ev(`(window.__b = ${its()}[0], true)`);
  acc.claude[1] = { ...acc.claude[1], key: "k2" }; H.transport.notify("accounts.changed", {});
  await until(`!window.__b.isConnected`, 5000);
  await of("claude/work"); await choose("Remove…");
  ok("HA-key", await seen(`!/work/.test(${list})`, 5000) && changes().at(-1)[1].key === "k2", "removing says which one was chosen", changes().at(-1));

  // ---- how much of each is used
  {
    const H1 = 3_600_000, now = Date.now(), lim = (i) => `[...document.querySelectorAll("${page} .si-row")][${i}]?.querySelector(".lim")`, says = (i) => `(${lim(i)}?.innerText ?? "").replace(/\\s+/g, " ").trim()`;
    acc.claude[0].usage = {}; acc.claude.push({ id: "work", signedIn: true, who: "zeta", removable: true, inUse: false, key: "u1", usage: {} }, { id: "out", signedIn: false, removable: true, inUse: false, usage: {} });
    H.transport.notify("accounts.changed", {});
    ok("HA-used-none", await seen(`${says(0)} === "5-hour Week Not known until its first message"`, 5000) && !/%/.test(await ev(list)) && await ev(`!${lim(2)} && !${lim(3)}`), "nothing reported yet: said so, not 0%; one signed out has no such line, nor has one whose host doesn't say", await rows());
    const places = `JSON.stringify([...document.querySelectorAll("${page} .si-row, ${page} .si-acts button")].map((x) => { const r = x.getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }))`;
    const before = await ev(places); await ev(`(window.__b = document.querySelector('${page} .si-acts [data-key="claude/work"]'), true)`);
    acc.claude[0].usage = { five: { used: 0.42, resets: now + 14 * 60_000 + 20_000 }, week: { used: 0.93, resets: now + 48 * H1 }, at: now - 4 * 60_000 };
    acc.claude[1].usage = { five: { used: 0.8, resets: now - 2 * H1 }, week: { used: 1, resets: now + 30 * H1 }, limited: now + 30 * H1, at: now - 3 * H1 };
    H.transport.notify("accounts.changed", {});
    ok("HA-used", await seen(`${says(0)} === "5-hour 42% resets in 14 minutes Week 93% resets in 2 days Updated 4 minutes ago"`, 5000), "each window's percentage, when it resets, and when that was heard, in words", await ev(says(0)));
    ok("HA-used-full", /^5-hour 0% reset 2 hours ago Week 100% resets in 30 hours At its limit until \w+ \d+:\d\d [AP]M Updated 3 hours ago$/.test(await ev(says(1))), "one at its limit says so and until when; a window whose reset has passed counts as 0", await ev(says(1)));
    ok("HA-used-still", await ev(places) === before && await ev(`window.__b.isConnected`), "…and nothing moved as the numbers came: the same rows and buttons, in the same places");
    // (the numbers move: they come with the notice, for the sign-in it names, and nothing is asked)
    {
      const n = asked.length, old = acc.claude[0].usage, tell = (l) => H.transport.notify("accounts.used", { accounts: l }), k0 = acc.claude[0].key, now5 = { five: { used: 0.43, resets: now + 14 * 60_000 + 20_000 }, week: old.week, at: now };
      tell([{ agent: "claude", id: "default", key: "another", usage: { five: { used: 0.99, resets: now + H1 } } }, { agent: "codex", id: "work", key: "u1", usage: { five: { used: 0.98, resets: now + H1 } } }, { agent: "claude", id: "default", key: k0, usage: now5 }]);
      const came = await seen(`/^5-hour 43% /.test(${says(0)})`, 5000); await sleep(500);
      ok("HA-used-told", came && asked.length === n && !/9[89]%/.test(await ev(list)) && /Week 100%/.test(await ev(says(1))), "a number moved: shown from the notice, of that sign-in alone, and nothing was asked", [asked.slice(n), await ev(list)]);
      tell([{ agent: "claude", id: "default", key: k0, usage: old }]); await seen(`/^5-hour 42% /.test(${says(0)})`, 5000);
      // (a limit is said as far as it's known: whose, and until when)
      const lim0 = async (more, re) => { tell([{ agent: "claude", id: "default", key: k0, usage: { ...old, limited: now + 30 * H1, ...more } }]); return seen(`${re}.test(${says(0)})`, 3000); };
      const opus = await lim0({ model: "opus" }, "/Opus at its limit until \\w+ \\d+:\\d\\d [AP]M/"), unsaid = await lim0({ unsaid: true }, "/ At its limit, it didn't say until when/");
      ok("HA-used-limit", opus && unsaid, "one model's limit has its name, and one whose end isn't known no time", [opus, unsaid, await ev(says(0))]);
      tell([{ agent: "claude", id: "default", key: k0, usage: old }]); await seen(`!/limit/.test(${says(0)})`, 5000);
      for (const odd of [undefined, "x", [null, 3, {}]]) H.transport.notify("accounts.used", odd === undefined ? {} : { accounts: odd });
      await sleep(300); ok("HA-used-odd", /^5-hour 42% /.test(await ev(says(0))) && asked.length === n, "…and a notice with nothing in it to use changes nothing", await ev(says(0)));
    }
    ok("HA-used-bar", await ev(`(() => { const b = ${lim(0)}.querySelectorAll(".lim-bar"), w = [...b].map((x) => x.firstChild.getBoundingClientRect().width / x.getBoundingClientRect().width); return Math.abs(w[0] - 0.42) < 0.02 && Math.abs(w[1] - 0.93) < 0.02; })()`), "the bars are as long as they say");
    const shot = async (name) => { if (process.env.PICS) writeFileSync(join(process.env.PICS, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
    await close(); await open(); await sleep(300);
    const top = `(() => { const l = document.querySelector("${page} .si-list"), r = l.getBoundingClientRect(); return [l.scrollTop, Math.min(...[...l.querySelector(".si-row").querySelectorAll("*")].map((x) => x.getBoundingClientRect()).filter((x) => x.height).map((x) => x.top)) - r.top]; })()`;
    ok("HA-used-top", await ev(`(([y, gap]) => y === 0 && gap >= 6)(${top})`), "opened: the list is at its top, the first line whole", await ev(top));
    for (const [w, h, look] of [[1280, 800, "light"], [390, 780, "dark"]]) {
      await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile: false }); await ev(`(document.documentElement.dataset.theme = "${look}", true)`); await sleep(200); await shot(`signins-${w}-${look}`);
      ok(`HA-used-${w}`, await ev(`[...document.querySelectorAll("${page} .lim *")].every((x) => { const r = x.getBoundingClientRect(), d = document.querySelector("${page}").getBoundingClientRect(); return !r.width || (r.left >= d.left && r.right <= d.right + 0.5 && x.scrollWidth <= x.clientWidth + 1); })`), `all of it can be read in a window of ${w}, ${look}`, await ev(`[...document.querySelectorAll("${page} .lim *")].filter((x) => x.scrollWidth > x.clientWidth + 1).map((x) => x.className + ": " + x.textContent)`));
    }
    await ev(`(delete document.documentElement.dataset.theme, true)`); await send("Emulation.setDeviceMetricsOverride", { width: 1600, height: 900, deviceScaleFactor: 1, mobile: false });
    acc.claude.length = 1; delete acc.claude[0].usage; H.transport.notify("accounts.changed", {}); await until(`!/zeta/.test(${list}) && !document.querySelector("${page} .lim")`, 5000);
  }

  // ---- in use: as a chat's turn begins and ends, with the page open, and opened in the middle of one
  {
    const inUse = `/in use now/.test(${list})`, c = H.chats.create("claude", "busy"), busyNow = () => { acc.claude[0].inUse = H.chats.isRunning(c.id); return answer(); };
    const plain = at["accounts.list"]; at["accounts.list"] = () => { asked.push(["list"]); return busyNow(); };
    const n = asked.length;
    hold("slow work"); H.chats.send(c.id, { id: "m1", text: "slow work" });
    const on = await seen(inUse); hold();
    ok("HA-use", on && await seen(`!${inUse}`), "a chat begins work: its sign-in is shown in use; it ends: no longer");
    ok("HA-use-asks", asked.length - n <= 4, "…the host asked only as that changes", asked.length - n);
    await close(); hold("slow work"); H.chats.send(c.id, { id: "m2", text: "slow work" }); await sleep(200); await open();
    const midway = await seen(inUse); hold();
    ok("HA-use-open", midway && await seen(`!${inUse}`), "…and so with the page opened in the middle");
    at["accounts.list"] = plain; acc.claude[0].inUse = false;
  }

  // ---- a message that waited runs on another sign-in: the chat at work throughout
  {
    const c = H.chats.create("claude", "two turns"), plain = at["accounts.list"], turns = () => H.chats.get(c.id).after(0, 1e9).filter((e) => e.method === "turn.event" && e.params.event.type === "turn_started").length;
    acc.claude.push({ id: "work", signedIn: true, who: "zeta", removable: true, inUse: false, key: "k3" });
    at["accounts.list"] = () => { const on = H.chats.isRunning(c.id) ? turns() : 0; acc.claude[0].inUse = on === 1; acc.claude[1].inUse = on === 2; acc.claude[1].chats = on === 2 ? [c.id] : []; return answer(); };
    hold("slow work one"); H.chats.send(c.id, { id: "q1", text: "slow work one" }); H.chats.send(c.id, { id: "q2", text: "slow work two" });
    ok("HA-queued-first", await seen(`/own · person@example\\.com, max · in use now/.test(${list}) && !/zeta · in use/.test(${list})`), "a chat works on the host's own, a message waiting behind it", await rows());
    hold("slow work two");
    ok("HA-queued-next", await seen(`/zeta · in use by two turns/.test(${list}) && !/max · in use/.test(${list})`) && H.chats.isRunning(c.id), "…which runs on another sign-in that now names the chat", await rows());
    hold();
    ok("HA-queued-end", await seen(`!/in use/.test(${list})`, 6000), "…and then neither", await rows());
    at["accounts.list"] = plain; acc.claude.length = 1; acc.claude[0].inUse = false; H.transport.notify("accounts.changed", {}); await until(`!/zeta/.test(${list})`, 5000);
  }

  // ---- another name typed while the first is being added
  {
    const real = at["accounts.add"]; let go; const held = new Promise((r) => (go = r));
    at["accounts.add"] = async (p) => { await held; return real(p); };
    const type = (v) => ev(`(document.querySelector("${page} [data-key='add-name']").value = ${JSON.stringify(v)}, true)`), submit = () => ev(`(document.querySelector("${page} .si-add").requestSubmit(), true)`);
    await click(`${page} [data-key="add"]`); await type("first"); await submit(); await type("second"); go();
    ok("HA-add-again", await seen(`/first · not signed in/.test(${list})`, 5000) && await ev(`document.querySelector("${page} [data-key='add-name']")?.value === "second"`), "the first is listed, and what was typed since is still there", await rows());
    at["accounts.add"] = real; await ev(`([...document.querySelectorAll("${page} .si-add button")].at(-1).click(), true)`);
    acc.claude.length = 1; H.transport.notify("accounts.changed", {}); await until(`!/first/.test(${list})`, 5000);
  }

  // ---- the list can't be asked for again
  {
    const plain = at["accounts.list"]; at["accounts.list"] = () => ({ error: { code: -32603, message: "the host couldn't do that" } });
    await of("codex/default"); await choose("Sign out…");
    ok("HA-stale", await seen(`/may be out of date: the host couldn't do that/.test(${notes})`, 5000) && await seenNote(), "signed out, but the list couldn't be asked for again: it says that what's shown may be out of date", await ev(notes));
    at["accounts.list"] = plain; H.transport.notify("accounts.changed", {});
    ok("HA-fresh", await seen(`!/out of date/.test(${notes}) && /own · not signed in/.test(${list})`, 5000), "…until it is", await ev(notes));
    Object.assign(acc.codex[0], { signedIn: true, who: "ChatGPT" });
  }

  // ---- adding: the keyboard, the programs to choose from, and an answer that comes late
  await click(`${page} [data-key="add"]`);
  await ev(`(document.querySelector('${page} .si-acts [data-key="codex/default"]').focus(), true)`);
  acc.codex[0].who = "ChatGPT Plus"; H.transport.notify("accounts.changed", {});
  ok("HA-add-keeps", await seen(`/ChatGPT Plus/.test(${list})`, 5000) && await ev(`document.activeElement.dataset.key === "codex/default" && !!document.querySelector("${page} .si-add")`), "drawn again with the add line open: the keyboard stays on the button it was on", await ev(`document.activeElement.outerHTML.slice(0, 160)`));
  extra = { managed: false }; H.transport.notify("accounts.changed", {});
  ok("HA-add-offers", await seen(`[...document.querySelectorAll("${page} .si-add option")].map((x) => x.value).join() === "codex"`, 5000), "a program that can't be changed any more isn't offered");
  extra = {}; H.transport.notify("accounts.changed", {});
  await until(`document.querySelectorAll("${page} .si-add option").length === 2`, 5000);
  {
    let go; const real = at["accounts.add"], held = new Promise((r) => (go = r));
    at["accounts.add"] = async (p) => { await held; return real(p); };
    const submit = `(document.querySelector("${page} .si-add").requestSubmit(), true)`, type = (v) => ev(`(document.querySelector('${page} [data-key="add-name"]').value = ${JSON.stringify(v)}, true)`);
    await ev(`(window.__si = null, true)`); await type("later"); await ev(submit); await until(`!!document.querySelector("${page} .si.busy")`, 3000);
    await ev(`([...document.querySelectorAll("${page} .si-add button")].find((b) => b.textContent === "Cancel").click(), true)`);
    await click(`${page} [data-key="add"]`); await type("second"); await ev(submit);
    ok("HA-busy", /still at the last change/.test(await ev(notes)), "another change while one is under way: said, and not lost", await ev(notes));
    go();
    ok("HA-add-late", await seen(`/later · not signed in/.test(${list})`, 5000) && await ev(`document.querySelector('${page} [data-key="add-name"]')?.value === "second" && !window.__si`), "an answer to one that was cancelled: it's listed, the new line keeps its words", await rows());
    at["accounts.add"] = real; acc.claude = acc.claude.filter((x) => x.id === "default");
    await ev(`([...document.querySelectorAll("${page} .si-add button")].find((b) => b.textContent === "Cancel").click(), true)`);
  }
  // (the default first, and never to be removed, whatever a host says)
  acc.claude = [{ id: "work", signedIn: true, removable: true }, { ...acc.claude[0], removable: true }]; H.transport.notify("accounts.changed", {});
  await until(`/work/.test(${list})`, 5000); await of("claude/default");
  ok("HA-default", (await rows())[0].startsWith("Claude Code | lab box's own") && (await items()).join() === "Sign out…", "the host's own is first and can't be removed, whatever the host says", [await rows(), await items()]);
  acc.claude = [acc.claude[1]];
  // (removed, its folder left behind)
  {
    // (another one was listed under that name until now, whose menu would go with it)
    acc.claude.push({ id: "work", signedIn: false, removable: true }); H.transport.notify("accounts.changed", {}); await until(`/work · not signed in/.test(${list})`, 5000);
    const real = at["accounts.remove"]; at["accounts.remove"] = (p) => ({ result: { ...real(p).result, folderLeft: true } });
    await of("claude/work"); await choose("Remove…");
    ok("HA-folder-left", await seen(`/Removed, but its folder on lab box couldn't be deleted/.test(${notes})`, 5000), "removed with its folder left on the host: said", await ev(notes));
    at["accounts.remove"] = real;
  }

  // ---- what a host says is only ever text
  acc.claude[0].who = `<img src=x onerror="window.__bad=1">`; acc.claude.push({ id: `<b id="bad">x</b>`, signedIn: true, removable: true });
  H.transport.notify("accounts.changed", {});
  ok("HA-text", await seen(`/<img src=x/.test(${list}) && /<b id=/.test(${list})`, 5000) && await ev(`!document.querySelector("#bad") && !window.__bad`), "names and addresses with markup in them are shown as text", await rows());
  acc.claude.length = 1; acc.claude[0].who = "person@example.com, max";
  await close();

  // ---- a program that isn't there, and one given to the host
  extra = { managed: false };
  await open(); await until(`/ChatGPT/.test(${list})`, 5000);
  ok("HA-given", await ev(`!document.querySelector('${page} .si-acts [data-key^="claude/"]') && !!document.querySelector('${page} .si-acts [data-key^="codex/"]')`), "a program given to the host as it started: shown, with nothing to change", await rows());
  await close();
  const programs = `[...document.querySelectorAll(".new-menu button[data-agent]")].map((b) => b.dataset.agent).sort().join()`;
  await click("#new");
  const both = await seen(`${programs} === "claude,codex"`, 2500);
  if (both) await click('.new-menu button[data-agent="codex"]'); else await click("#new");
  ok("HA-new-program", both && await seen(`/^Codex/.test(document.querySelector("#who").textContent) && !document.querySelector(".new-menu")`), "New chat offers both installed programs and one press starts a Codex chat");
  // The last choice saved on this computer, with the installed alternatives beside it.
  const lastOn = async (choice, expected, title) => {
    await ev(`(localStorage.setItem("sb-host-chat-choice-v1", ${JSON.stringify(JSON.stringify({ [ID]: choice }))}), true)`);
    await click("#new");
    const choices = await ev(`[...document.querySelectorAll(".new-menu button[data-agent]")].map((b) => b.dataset.agent)`);
    await click(".new-menu .on-host");
    return choices[0] === choice.agent && choices.sort().join() === expected && await seen(`${title}.test(${who})`, 2000);
  };
  ok("HA-new-codex", await lastOn({ agent: "codex" }, "claude,codex", "/^Codex/"), "the computer's own button keeps a saved choice of Codex");
  ok("HA-new-open", await lastOn({ agent: "open", model: "local" }, "claude,codex,open", "/^Open model.*Garden/"), "the computer's own button keeps an open model with both programs beside it");
  // (the program pressed beside it is the last choice from then on, before anything is sent)
  const offers = `[...document.querySelectorAll(".new-menu button[data-agent]")].map((b) => b.dataset.agent).join()`;
  await click("#new"); await until(`${offers}.startsWith("open,")`, 5000); await click('.new-menu button[data-agent="codex"]');
  await seen(`/^Codex/.test(${who}) && !document.querySelector(".new-menu")`, 5000);
  await click("#new");
  ok("HA-new-kept", await seen(`${offers} === "codex,claude"`, 3000), "a program pressed in New chat is the computer's own button the next time", await ev(offers));
  await click("#new");
  // (what is ready there is said between the press and the click: the program pressed is the one that's opened)
  const mouse = async (type, [x, y]) => send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: 1 });
  const finger = (type, at) => send("Input.dispatchTouchEvent", { type, touchPoints: at ? [{ x: at[0], y: at[1] }] : [] });
  const keyed1 = (type, key, code, vk) => send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode: vk, ...(key === " " && type === "keyDown" ? { text: " " } : {}), ...(key === "Shift" && type === "keyDown" ? { modifiers: 8 } : {}) });
  const choose1 = (choice) => ev(`(localStorage.setItem("sb-host-chat-choice-v1", ${JSON.stringify(JSON.stringify({ [ID]: choice }))}), true)`);
  const OPEN = { choice: { agent: "open", model: "local" }, before: "claude,codex", after: "open,claude,codex" }, SIGN = { choice: { agent: "codex" }, before: "claude,codex", after: "codex,claude" };
  /** `by`: down and up, given where; `on`: the program pressed; `what`: who the chat is with then ("": the list stays) */
  const pressing = async (id, words, { choice, before, after }, on, what, by) => {
    const models = at["models.list"], signed = acc.codex; let give; const held = new Promise((r) => { give = r; });
    if (choice.agent === "open") at["models.list"] = async (p) => { await held; return models(p); }; else acc.codex = [{ ...own("ChatGPT"), signedIn: false }];
    await choose1(choice); await go(`${origin}/agents/?speed=20`); await until(`!!document.querySelector("#threads .thost .conn.on")`);
    await click("#new");
    const first = await seen(`${offers} === "${before}"`, 5000), at1 = await ev(`(() => { const b = document.querySelector('.new-menu button[data-agent="${on}"]'), r = b.getBoundingClientRect(); b.focus(); return [r.left + 20, r.top + r.height / 2]; })()`);
    await by.down(at1);
    give(); at["models.list"] = models; acc.codex = signed; H.transport.notify("accounts.changed", {});
    const drawn = await seen(`${offers} === "${after}"`, 5000), during = await ev(offers);
    await by.up(at1);
    const done = what ? await seen(`${what}.test(${who}) && !document.querySelector(".new-menu")`, 3000) : (await sleep(700), await ev(`!!document.querySelector(".new-menu")`));
    // (nor is it another one a moment later, by a click that comes after)
    await sleep(600);
    ok(id, first && drawn && done && (!what || await ev(`${what}.test(${who})`)), words, [first, during, await ev(who)]);
    if (await ev('!!document.querySelector(".new-menu")')) await click("#new");
  };
  const MOUSE = { down: (p) => mouse("mousePressed", p), up: (p) => mouse("mouseReleased", p) }, FINGER = { down: (p) => finger("touchStart", p), up: () => finger("touchEnd") }, SPACE = { down: () => keyed1("keyDown", " ", "Space", 32), up: () => keyed1("keyUp", " ", "Space", 32) };
  const CLAUDE = "/^Claude Code/", CODEX = "/^Codex/";
  await pressing("HA-new-mouse", "a model list that comes while the mouse is down: the program pressed", OPEN, "claude", CLAUDE, MOUSE);
  await pressing("HA-new-shift", "…also with Shift let go during the press", OPEN, "claude", CLAUDE, { down: async (p) => { await keyed1("keyDown", "Shift", "ShiftLeft", 16); await mouse("mousePressed", p); await keyed1("keyUp", "Shift", "ShiftLeft", 16); }, up: MOUSE.up });
  await pressing("HA-new-gone", "…its button taken from its place meanwhile", SIGN, "codex", CODEX, MOUSE);
  await pressing("HA-new-away", "…let go elsewhere: nothing is chosen", OPEN, "claude", "", { down: MOUSE.down, up: async () => { await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: 1200, y: 600, button: "left", buttons: 1 }); await mouse("mouseReleased", [1200, 600]); } });
  await pressing("HA-new-space", "the space bar: the program that had the focus as it went down", OPEN, "claude", CLAUDE, SPACE);
  await pressing("HA-new-space-gone", "…its button taken from its place meanwhile", SIGN, "codex", CODEX, SPACE);
  await send("Emulation.setTouchEmulationEnabled", { enabled: true, maxTouchPoints: 1 });
  await pressing("HA-new-touch-models", "a finger: a model list that comes between down and click", OPEN, "claude", CLAUDE, FINGER);
  await pressing("HA-new-touch-sign-in", "…a sign-in that ends between down and click", SIGN, "claude", CLAUDE, FINGER);
  await pressing("HA-new-touch-gone", "…on the button that the sign-in takes from its place", SIGN, "codex", CODEX, FINGER);
  await send("Emulation.setTouchEmulationEnabled", { enabled: false });
  // (the answer drawn after the release and before the click: the events by themselves, for no test can hold a browser between the two)
  const event = (at, ...types) => ev(`(() => { for (const t of ${JSON.stringify(types)}) { const e = document.elementFromPoint(${at}), o = { bubbles: true, cancelable: true, clientX: ${at[0]}, clientY: ${at[1]}, button: 0 }; e.dispatchEvent(t === "click" ? new MouseEvent(t, { ...o, detail: 1 }) : new PointerEvent(t, { ...o, pointerId: 7, pointerType: "touch", isPrimary: true })); } return true; })()`);
  const BETWEEN = (ms) => ({ down: (p) => event(p, "pointerdown", "pointerup"), up: async (p) => { await sleep(ms); await event(p, "click"); } });
  await pressing("HA-new-between", "a sign-in that ends after the finger's release and before its click", SIGN, "claude", CLAUDE, BETWEEN(0));
  await pressing("HA-new-between-late", "…its click over half a second later, the page having been busy", OPEN, "claude", CLAUDE, BETWEEN(700));
  // (a thinking level put back to the default since, in another tab: an empty chat used again has none of it)
  const saved = (choice) => ev(`(localStorage.setItem("sb-host-chat-choice-v1", ${JSON.stringify(JSON.stringify({ [ID]: choice }))}), true)`);
  const max = `/\\bmax\\b/i.test(${text("#agent-opts")})`, main = async () => { await click("#new"); await until(`${offers}.startsWith("claude,")`, 5000); await click(".new-menu .on-host"); };
  for (const [id, open, from] of [["HA-new-level", () => click("#threads .thost .tnew-host"), "the computer's +"], ["HA-new-level-again", main, "its button in New chat"]]) {
    // (no blank chat here from before)
    await send("Page.navigate", { url: "about:blank" });
    const none = await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.removeItem("sb-host-new-v1"); sessionStorage.removeItem("sb-host-draft-v1"); } catch {}` });
    await go(`${origin}/agents/?speed=20`); await send("Page.removeScriptToEvaluateOnNewDocument", none); await until(`!!document.querySelector("#threads .thost .conn.on")`);
    await saved({ agent: "claude", effort: "max" }); await open();
    const had = await seen(max, 5000);
    await saved({ agent: "claude" }); await main();
    ok(id, had && await seen(`!${max} && /^Claude Code/.test(${who})`, 3000), `a blank chat opened with ${from} and used again takes the thinking level of now`, [had, await ev(text("#agent-opts"))]);
  }
  await ev('(localStorage.removeItem("sb-host-chat-choice-v1"), true)');
  extra = { installed: false, accounts: [] };
  await open();
  ok("HA-not-installed", await seen(`/not installed: a chat with it offers to install it/.test(${list})`, 5000), "a program that isn't installed: said, and what installs it", await rows());
  await close(); await click("#new");
  ok("HA-new-one", await seen(`${programs} === "codex"`, 2500), "with only Codex installed the computer offers just Codex in New chat");
  await click("#new"); extra = {};

  // (loaded anew, nothing of the host known here; the 20 seconds an answer may take are half a one from here on)
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const f = window.setTimeout; window.setTimeout = (g, ms, ...a) => f(g, ms === 20000 ? 500 : ms, ...a); }` });
  const unknown = async () => {
    await send("Page.navigate", { url: "about:blank" });
    const gone = await send("Page.addScriptToEvaluateOnNewDocument", { source: `try { localStorage.removeItem("sb-host-facts-v1"); } catch {}` });
    await go(`${origin}/agents/?speed=20`); await send("Page.removeScriptToEvaluateOnNewDocument", gone);
    await until(`!!document.querySelector("#threads .thost .conn.on")`);
  };
  // ---- asked again before each answer comes: one of them is shown all the same
  {
    const plain = at["accounts.list"]; let n = 0, most = 0, on = true;
    at["accounts.list"] = async () => { most = Math.max(most, ++n); await sleep(700); n--; return answer(); };
    await sleep(300);
    void (async () => { while (on) { H.transport.notify("accounts.changed", {}); await sleep(200); } })();
    await open();
    ok("HA-asked-again", await seen(`/ChatGPT/.test(${list})`, 4000), "something changes on the host faster than it answers: its sign-ins are shown, not Asking… for good", await ev(list));
    acc.codex[0].who = "ChatGPT Pro";
    ok("HA-asked-again-new", await seen(`/ChatGPT Pro/.test(${list})`, 4000), "…and what they are since", await rows());
    ok("HA-asked-once", most === 1, "…asked for one after the other, not all at once", most);
    on = false; acc.codex[0].who = "ChatGPT"; await seen(`/ChatGPT$/m.test(${list})`, 4000); await sleep(900);
    // (signed out here while the list is on its way: what that one says is from before)
    let go; const held = new Promise((r) => (go = r)), old = structuredClone(answer());
    at["accounts.list"] = async () => { at["accounts.list"] = plain; await held; return old; };
    H.transport.notify("accounts.changed", {}); await sleep(200);
    await of("codex/default"); await choose("Sign out…");
    const out = await seen(`/own · not signed in/.test(${list})`, 5000);
    await ev(`(() => { const l = document.querySelector("${page} .si"); window.__back = 0; new MutationObserver(() => { if (/ChatGPT/.test(l.innerText)) window.__back++; }).observe(l, { childList: true, characterData: true, subtree: true }); return true; })()`);
    go(); await sleep(500);
    ok("HA-asked-before", out && (await ev("window.__back")) === 0 && /own · not signed in/.test(await ev(list)), "an answer from before something was done here, come after: not shown", await rows());
    Object.assign(acc.codex[0], { signedIn: true, who: "ChatGPT" }); at["accounts.list"] = plain;
    await close();
  }

  // ---- no answer: said in the end, with a way to ask again; and asked again as the connection comes back
  {
    const plain = at["accounts.list"], never = () => new Promise(() => {}), again = `[...document.querySelectorAll("${page} .si-list button")].find((b) => b.textContent === "Try again")`;
    // (nothing of this host is known in this browser yet: what was last heard is shown at once otherwise)
    at["accounts.list"] = never; await unknown(); await open();
    const first = await ev(list);
    ok("HA-no-answer", /Asking…/.test(first) && await seen(`/lab box hasn't answered yet/.test(${list}) && !!${again}`, 4000), "no answer: said after a while, with Try again", [first, await ev(list)]);
    H.transport.notify("accounts.changed", {}); await sleep(200);
    ok("HA-no-answer-stays", /hasn't answered yet/.test(await ev(list)), "…which stays while it's asked again by itself", await ev(list));
    await ev(`(${again}.focus(), ${again}.click(), true)`);
    ok("HA-try-again", /Asking…/.test(await ev(list)) && await ev(`document.activeElement === ${again}`) && await seen(`/hasn't answered yet/.test(${list})`, 4000), "pressed: asked again, the keyboard still on it, and said again if nothing comes", await ev(list));
    at["accounts.list"] = () => ({ error: { code: -32603, message: "the host couldn't do that" } });
    await ev(`(${again}.click(), true)`);
    ok("HA-try-failed", await seen(`/Couldn't be shown: the host couldn't do that/.test(${list}) && !!${again}`, 4000), "the host refuses: said, with Try again too", await ev(list));
    at["accounts.list"] = plain; await ev(`(${again}.click(), true)`);
    ok("HA-try-answered", await seen(`/ChatGPT/.test(${list}) && !${again}`, 4000), "…and then the list", await rows());
    await close();
  }

  // ---- an answer with nothing to show in it: said, and it stays said while what changes on the host has it asked again
  {
    const plain = at["accounts.list"], again = `[...document.querySelectorAll("${page} .si-list button")].find((b) => b.textContent === "Try again")`;
    const none = `/Couldn't be shown: lab box answered in a way this page doesn't know/.test(${list}) && !!${again}`;
    for (const [id, says, reply, what] of [
      ["empty", none, { result: { agents: [] } }, "a list with nothing in it"],
      ["old", `/Update the host on lab box/.test(${list})`, { error: { code: -32601, message: "no such method" } }, "a host from before these verbs"],
    ]) {
      let on = true;
      at["accounts.list"] = async () => { await sleep(400); return reply; };
      void (async () => { while (on) { H.transport.notify("accounts.changed", {}); await sleep(150); } })();
      await unknown(); await open();
      const said = await seen(says, 4000);
      await ev(`(() => { const l = document.querySelector("${page} .si-list"); window.__asking = 0; new MutationObserver(() => { if (/Asking…/.test(l.innerText)) window.__asking++; }).observe(l, { childList: true, characterData: true, subtree: true }); return true; })()`);
      await sleep(1500);
      ok(`HA-useless-${id}`, said && await ev(says) && (await ev("window.__asking")) === 0, `${what}, the host asked again and again: said all the same, and it stays`, [said, await ev(list), await ev("window.__asking")]);
      on = false; await close(); await sleep(500);
    }
    // (a program, but no sign-in of it: a line for nothing)
    at["accounts.list"] = () => ({ result: { agents: [{ agent: "claude", installed: true, managed: false }] } }); await open();
    ok("HA-useless-row", await seen(none, 4000), "a list no line comes of: said too, with Try again", await ev(list));
    at["accounts.list"] = plain; await ev(`(${again}.click(), true)`);
    ok("HA-useless-then", await seen(`/ChatGPT/.test(${list}) && !${again}`, 4000), "…and then the list", await rows());
    await close();
  }

  // ---- signed out, and no answer after it: said under the list, with a way to ask again
  {
    const plain = at["accounts.list"], again = `[...document.querySelectorAll("${page} .si button")].find((b) => b.textContent === "Try again")`; let calls = 0;
    await open(); await seen(`/ChatGPT/.test(${list})`, 4000);
    at["accounts.list"] = () => { calls++; return new Promise(() => {}); };
    await of("codex/default"); await choose("Sign out…");
    ok("HA-old-list", await seen(`/may be out of date: lab box hasn't answered yet/.test(${notes}) && !!${again}`, 5000) && await ev(`/ChatGPT/.test(${list})`), "signed out, and the list not heard since: said after a while, with Try again", await ev(notes));
    const was = calls;
    await ev(`(${again}.focus(), ${again}.click(), ${again}.click(), true)`); await sleep(200);
    ok("HA-old-again", calls === was + 1 && await ev(`document.activeElement === ${again}`) && await seen(`/hasn't answered yet/.test(${notes})`, 4000), "pressed twice: asked once more, and said again if nothing comes", [calls - was, await ev(notes)]);
    at["accounts.list"] = plain; await ev(`(${again}.click(), true)`);
    ok("HA-old-then", await seen(`/own · not signed in/.test(${list}) && !${again} && !/out of date|Asking/.test(${notes})`, 4000) && await ev(`document.querySelector("${page} .si").contains(document.activeElement)`), "…and then the list, the keyboard still in it", [await rows(), await ev(notes)]);
    Object.assign(acc.codex[0], { signedIn: true, who: "ChatGPT" });
    await close();
  }

  // ---- a chat made without a title, by something else than this page: named by what's written in it
  {
    const c = H.chats.create("claude"), row = `document.querySelector('#threads .thread[data-thread="${c.id}"]')?.innerText ?? ""`;
    // (one nobody has written in isn't listed)
    await sleep(500); const before = (await ev(row)) === "";
    H.chats.send(c.id, { id: "u1", text: "\n hello from a script\nand more" });
    ok("HA-untitled", before && await seen(`/hello from a script/.test(${row})`, 5000), "a chat without a title is listed once something is written in it, by its first words", await ev(row));
    // (a host from before it named them)
    for (let i = 0; i < 100 && H.chats.isRunning(c.id); i++) await sleep(100);
    const list0 = H.chats.list; H.chats.list = function () { return list0.call(this).map((x) => (x.id === c.id ? { ...x, title: "" } : x)); };
    H.transport.notify("chat.list", { chats: H.chats.list() }); const bare = await seen(`/New chat/.test(${row})`, 5000);
    await ev(`(document.querySelector('#threads .thread[data-thread="${c.id}"]').click(), true)`);
    ok("HA-untitled-old", bare && await seen(`/hello from a script/.test(${row})`, 8000), "…also where its host doesn't name it, once it's been opened here", await ev(row));
    ok("HA-untitled-tab", await seen(`document.title === "hello from a script · Sagebrush"`, 3000), "…and the browser's tab with it", await ev("document.title"));
    H.chats.list = list0;
  }

  // ---- a host from before these verbs
  at["accounts.list"] = () => ({ error: { code: -32601, message: 'no method "accounts.list"' } });
  await open();
  ok("HA-old-host", await seen(`/Update the host on lab box/.test(${list})`, 5000) && await ev(`/connected/.test(document.querySelector("${page} .hp-state").textContent) && !!document.querySelector('${page} [data-key="add"].off')`), "an older host: said to update it, the rest of its page as it was", await ev(list));
  await close();
  // ---- the host goes before it has answered, and comes back: asked again by itself
  at["accounts.list"] = () => new Promise(() => {}); await unknown(); await open(); await seen(`/hasn't answered yet/.test(${list})`, 4000);
  const atPort = H.transport.loopbackPort; H.stop();
  ok("HA-gone", await seen(`/Shown when lab box is connected/.test(${list}) && !/Try again/.test(${list})`, 8000), "the host goes: its sign-ins are shown once it's connected", await ev(list));
  at["accounts.list"] = () => answer(); H2 = startHost({ ...hostOpts, port: atPort });
  ok("HA-back", await seen(`/ChatGPT/.test(${list})`, 20000), "…and so they are, unasked", await ev(list));
  await close();
  ok("HA-errors", exceptions.length === 0, "no page exceptions", exceptions.slice(0, 3));

  console.log(`${checks - fails}/${checks} passed${fails ? "" : ", all passed"}`);
  code = fails ? 1 : 0;
} catch (e) {
  console.log("FAIL (stopped): " + String(e?.stack ?? e).slice(0, 600));
} finally {
  try { H.stop(); } catch {}
  chrome.kill("SIGKILL");
  server?.kill("SIGKILL");
  await sleep(200);
  rmSync(profile, { recursive: true, force: true });
  if (process.env.KEEP !== "1") rmSync(home, { recursive: true, force: true });
}
process.exit(code);
