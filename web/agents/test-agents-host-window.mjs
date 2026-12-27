// ci: web-runner order=184 runner=bun chrome
// A host's own window (page/host-page.ts) never moves, in headless Chromium against the assembled host: where the window,
// its lines and its buttons are is read at every frame from the first one until every answer is in, with a slow host, one
// from before host.facts and one that's off; with no sign-in, one, and five; at a wide size and a phone's. It opens on
// what was last known, which a sign-out forgets; the list of sign-ins and the updates are shown in its place, as large.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-window.mjs
//   SHOTS=<folder>: pictures of it, wide and on a phone
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { ok, done } = check("agents-host-window");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;

const home = tempHome("sb-agents-hostwin-"), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
// (the host's calls: `at` one of them, answered before the host sees it)
const at = {}, call0 = VerbTable.prototype.call;
// (and what it says it is, in its answer to hello: null, as a host from before it said so)
let deployed;
VerbTable.prototype.call = async function (name, raw, ctx) {
  const r = (await at[name]?.(raw)) ?? await call0.call(this, name, raw, ctx);
  if (name === "hello" && r.result && deployed !== undefined) { r.result = { ...r.result }; if (deployed === null) delete r.result.deployment; else r.result.deployment = deployed; }
  return r;
};
const start = (port) => startHost({ dir: join(home, ".sagebrush-host"), name: "lite", home, work: join(home, "work"), port, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
let H = start(0);
const ID = H.transport.keys.id, port = H.transport.loopbackPort, EMAIL = "ada.lovelace@analytical-engine.example.org";

// ---- what the host answers, and how late
const NONE = { error: { code: -32601, message: "no such method" } };
let mode = {}, acc = [], asked = [];
const signIn = (id, who) => ({ id, key: `k-${id}`, signedIn: !!who, ...(who ? { who } : {}), removable: id !== "default", inUse: false });
const agents = () => [{ agent: "claude", name: "Claude Code", installed: acc.length > 0, managed: true, accounts: acc }, { agent: "codex", name: "Codex", installed: true, managed: true, accounts: [signIn("default", acc.length > 1 ? "ChatGPT" : "")] }];
const devices = () => [{ name: "Chrome on Linux", current: true, lastUsed: Date.now() }, { name: "Safari on an iPhone", lastUsed: Date.UTC(2026, 10, 3, 12) }, { name: "Firefox on Linux", lastUsed: Date.UTC(2026, 9, 3, 12) }, { name: "Edge on Windows", lastUsed: Date.UTC(2026, 8, 3, 12) }];
const after = (ms, f) => async () => { await sleep(mode.slow ? ms : 0); return f(); };
at["host.facts"] = async () => { asked.push("facts"); return mode.old ? NONE : after(900, () => ({ result: { agents: agents(), devices: devices() } }))(); };
at["accounts.list"] = async () => { asked.push("list"); return after(1200, () => ({ result: { agents: agents() } }))(); };
at["device.list"] = after(500, () => ({ result: { devices: devices(), waiting: [] } }));
at["host.status"] = after(700, () => (mode.old ? NONE : { result: { version: "0.1.11", service: false, installed: true, url: true, status: "idle", turns: 0 } }));

const B = await browser({ args: ["--window-size=1280,900"] });
try {
  const P = await B.tab();
  const seen = async (expr, ms = 8000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, name = `document.querySelector('#threads .thost[data-key="host:${ID}"] .thost-name')`;
  const shot = async (n) => { if (!process.env.SHOTS) return; mkdirSync(process.env.SHOTS, { recursive: true }); await sleep(150); writeFileSync(join(process.env.SHOTS, `${n}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const size = (w, h, mobile = false) => P.send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 2, mobile });
  const go = async (more = "") => { await P.navigate(`${site}/agents/?speed=20&n=${Math.random()}${more}`); };
  const on = () => P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  // (every frame's places: the window, its lines and its buttons, those with nothing to press now too, as numbers)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__watch = (press) => {
    const seen = window.__seen = { places: new Set(), texts: new Set(), first: null, frames: 0, on: true };
    const look = () => {
      const d = document.querySelector("dialog.host-page-dlg[open]");
      if (d) {
        const at = (e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map((v) => Math.round(v * 10) / 10).join(","); };
        const main = d.querySelector(".hp-main");
        seen.places.add([at(d), ...[...d.querySelectorAll(".hp-head button"), ...main.querySelectorAll(".hp-row, .hp-now, .hp-act, .hp-v, .hp-reach, .row, .row button, summary")].map(at)].join(" "));
        const t = main.innerText; seen.first ??= t; seen.texts.add(t); seen.frames++;
      }
      if (seen.on) requestAnimationFrame(look);
    };
    press(); look();
  };` });
  const rows = () => P.ev(`[...${D}.querySelectorAll(".hp-main .hp-row")].map((r) => [...r.querySelectorAll(".hp-k, .hp-v, button:not(.off)")].map((x) => x.textContent).join(" | "))`);
  const watch = async (settled, ms = 8000) => { await P.ev(`(window.__watch(() => ${name}.click()), true)`); const s = await seen(settled, ms); await sleep(700); return { s, ...(await P.ev(`(window.__seen.on = false, { places: window.__seen.places.size, two: [...window.__seen.places].slice(0, 2), texts: window.__seen.texts.size, frames: window.__seen.frames, first: window.__seen.first })`)) }; };
  const close = () => P.ev(`(${D}?.close(), true)`);
  const forgetFacts = () => P.ev(`(localStorage.removeItem("sb-host-facts-v1"), true)`);
  const settled = (re) => `${re}.test(${D}?.querySelector(".hp-main")?.innerText.replace(/\\s+/g, " ") ?? "")`;

  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await go(`#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await on();

  const CASES = [["no sign-in", [], /not installed: its first chat installs it/], ["one", [signIn("default", `${EMAIL}, max`)], /ada\.lovelace/], ["one, signed out", [signIn("default", "")], /Claude Code not signed in/], ["five", [signIn("default", `${EMAIL}, max`), signIn("work", "w@example.com, team"), signIn("lab", ""), signIn("a", "a@example.com, pro"), signIn("b", "b@example.com, pro")], /5 sign-ins, 4 signed in/]];
  for (const [w, h, where] of [[1280, 900, "wide"], [390, 844, "phone"]]) {
    await size(w, h, where === "phone");
    for (const kind of ["slow", "old"]) for (const [what, list, re] of CASES) {
      mode = {}; acc = list;
      // (nothing known here yet: loaded anew, without what an answer before left)
      await forgetFacts(); mode = { slow: true, [kind]: true }; await go(); await forgetFacts(); await on();
      // (a phone's list of chats is behind a button)
      const r = await watch(settled(re));
      ok(r.s && r.places === 1 && r.texts > 1 && r.frames > 20, `HW-still: ${where}, a ${kind === "slow" ? "slow host" : "host from before host.facts"}, ${what}: filled in, and nothing in the window moved`, { ...r, rows: await rows().catch(() => null) });
      const line = await P.ev(`(() => { const b = [...${D}.querySelectorAll(".hp-main > .row button")].map((x) => x.getBoundingClientRect()), d = ${D}; return new Set(b.map((x) => x.top)).size === 1 && d.scrollHeight <= d.clientHeight && d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth; })()`);
      if (kind === "slow") ok(line, `HW-fits: ${where}, ${what}: the buttons on one line, nothing cut off or scrolled`, await rows());
      if (kind === "slow" && what !== "one, signed out") await shot(`${where}-${what.replace(/\W+/g, "-")}`);
      await close();
    }
  }
  await size(1280, 900);

  // ---- what's said, and the presses in it
  mode = {}; acc = [signIn("default", `${EMAIL}, max`)]; await go(); await on(); await watch(settled(/ada/));
  const said = await rows();
  ok(said.join(" / ") === `connected / Sign-ins | Manage… / Claude Code | ${EMAIL}, max | Sign out / Codex | not signed in | Sign in / Version | 0.1.11, doesn't update itself | Updates…`, "HW-lines: a line each: how it is, who each program is signed in as with what can be pressed, the version", said);
  ok(await P.ev(`!${D}.querySelector(".hp-details").open && !/${ID}|relay|Paired|Forget/.test(${D}.innerText) && !/computer/i.test(${D}.textContent)`), "HW-few: its id, how it's reached, its pairings and Forget are under Details, closed", await P.ev(`${D}.innerText`));
  await close();

  // ---- what its agents can reach
  const reach = () => P.ev(`[...${D}.querySelectorAll(".hp-reach p")].filter((e) => getComputedStyle(e).visibility !== "hidden").map((e) => e.innerText).join(" + ")`);
  const YOU = "Agents run as you on this host: they can read and change your files.\nThey don't ask first, unless you choose another mode in a chat.";
  for (const [w, h, where] of [[1280, 900, "wide"], [390, 844, "phone"]]) {
    await size(w, h, where === "phone");
    for (const [name, what, says] of [["account", undefined, YOU], ["older", null, YOU], ["newer", "own-machine", "This host runs agents in a way this page doesn't know.\nReload the page to update it."], ["odd", { a: 1 }, "This host runs agents in a way this page doesn't know.\nReload the page to update it."]]) {
      deployed = what; mode = { slow: true }; await forgetFacts(); await go(); await forgetFacts(); await on();
      const r = await watch(settled(/0\.1\.11, doesn't update itself/)), s = await reach();
      ok(r.places === 1 && s === says, `HW-reach-${name}: ${where}: what its agents can reach, in two lines, and nothing moved`, { places: r.places, s });
      if (what !== null) await shot(`${where}-reach-${name}`);
      await close();
    }
  }
  deployed = undefined; mode = {}; await size(1280, 900); await go(); await on(); await seen(`/"deployment":"account"/.test(localStorage.getItem("sb-host-facts-v1"))`);

  // ---- opened on what was last known, the host slow to answer; what's new is put in its place
  mode = { slow: true }; await go(); await on(); acc = [signIn("default", "grace@example.com, pro")];
  let r = await watch(settled(/grace@example/));
  ok(r.first.includes(EMAIL) && r.s && r.places === 1, "HW-last-known: whole in its first frame, from what was last known; then corrected in place", r);
  await close();
  const n = asked.length; await watch(settled(/grace/));
  ok(asked.length - n === 1, "HW-one-call: one call for all of it", asked.slice(n));

  // ---- the longer parts: in its place, as large
  const box = () => P.ev(`(() => { const r = ${D}.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); })()`), whole = await box();
  acc = CASES[3][1]; H.transport.notify("accounts.changed", {}); await seen(settled(/5 sign-ins/));
  await P.ev(`(${D}.querySelector(".hp-h button").focus(), ${D}.querySelector(".hp-h button").click(), true)`);
  ok(await box() === whole && await P.ev(`${D}.querySelector("h3").textContent === "Sign-ins on lite" && ${D}.querySelectorAll(".si-row").length === 6 && [...${D}.querySelectorAll(".si-acts button")].filter((b) => /^Sign (in|out)…$/.test(b.textContent)).length === 6`), "HW-list: Manage… shows every sign-in, each with its Sign in or Sign out, in a window as large", [whole, await box()]);
  await shot("wide-manage");
  const add = () => P.ev(`(() => { const r = ${D}.querySelector(".si-foot").getBoundingClientRect(); return [r.x, r.y].map(Math.round).join(); })()`), a0 = await add();
  acc = acc.slice(0, 2); H.transport.notify("accounts.changed", {}); await seen(`${D}.querySelectorAll(".si-row").length === 3`);
  ok(await add() === a0, "HW-add-still: Add a sign-in stays where it is as the list gets shorter", [a0, await add()]);
  await size(390, 844, true); await sleep(200); await shot("phone-manage"); await size(1280, 900); await sleep(200);
  await P.ev(`(${D}.querySelector(".hp-back").click(), true)`);
  ok(await box() === whole && await P.ev(`${D}.querySelector("h3").textContent === "lite" && document.activeElement === ${D}.querySelector(".hp-h button") && getComputedStyle(${D}.querySelector(".si")).visibility === "hidden"`), "HW-back: back to where it was, the keyboard on the button it left");
  await P.ev(`(${D}.querySelector(".hp-ver button").click(), true)`);
  ok(await box() === whole && /started by hand/.test(await P.ev(`${D}.innerText`)), "HW-updates: the version, and how it's updated, the same way", await P.ev(`${D}.innerText`));
  await shot("wide-updates");
  await P.ev(`(${D}.querySelector(".hp-back").click(), true)`);

  // ---- details: only longer, and only at its end
  const tops = () => P.ev(`[...${D}.querySelectorAll(".hp-row, .row button, summary")].slice(0, 9).map((e) => Math.round(e.getBoundingClientRect().top)).join()`), t0 = await tops();
  await P.ev(`(${D}.querySelector("summary").click(), true)`); await sleep(100);
  ok(await tops() === t0 && new RegExp(`${ID}[^]*Chrome on Linux \\(this browser\\)[^]*Forget this host`).test(await P.ev(`${D}.innerText`)), "HW-details: opened, everything above stays where it is", [t0, await tops()]);
  await shot("wide-details");
  await close();

  // ---- the host off: known before, and never
  mode = {}; acc = CASES[1][1]; await go(); await on(); await seen(`localStorage.getItem("sb-host-facts-v1")?.includes("${EMAIL}")`); H.stop();
  await P.until(`!document.querySelector("#threads .thost .conn.on")`, 15_000);
  r = await watch(settled(/offline/), 20_000);
  ok(r.s && r.places === 1 && r.first.includes(EMAIL) && await P.ev(`[...${D}.querySelectorAll(".hp-row button")].some((b) => b.textContent === "Try now" && !b.classList.contains("off")) && ${D}.querySelector(".hp-row:nth-of-type(3) .hp-act").disabled`), "HW-off: a host that's off: what was last known, Reconnect in its place, nothing moved", { ...r, rows: await rows() });
  ok((await rows())[1].startsWith("Sign-ins when last connected") && /this page connects by itself/.test(await P.ev(`${D}.querySelector(".hp-now").textContent`)), "HW-off-then: …said to be from when it was last connected, and what to do", await rows());
  ok(await reach() === YOU, "HW-off-reach: …what its agents can reach too", await reach());
  await shot("wide-off");
  await close(); await forgetFacts(); await go(); await forgetFacts();
  await size(390, 844, true); await sleep(300);
  r = await watch(settled(/offline/), 20_000);
  ok(r.s && r.places === 1 && /not known/.test((await rows())[2]), "HW-off-new: …and nothing known of it, on a phone", { ...r, rows: await rows() });
  ok(await reach() === "", "HW-off-new-reach: …nor said what its agents can reach", await reach());
  await close(); await size(1280, 900);
  // (and back, with the window open)
  await watch(settled(/offline/), 20_000);
  await P.ev(`(window.__watch(() => {}), true)`);
  H = start(port); await P.ev(`([...${D}.querySelectorAll("button")].find((b) => b.textContent === "Try now").click(), true)`);
  ok(await seen(settled(/^connected/), 20_000) && await seen(settled(/ada\.lovelace/)) && await P.ev(`window.__seen.places.size === 1`), "HW-back-on: it comes back while the window is open: filled in, in place", { places: await P.ev(`window.__seen.places.size`), rows: await rows() });
  await close();

  // ---- a sign-out: nothing of it is left here
  ok((await P.ev(`JSON.stringify(localStorage)`)).includes(EMAIL), "(who it's signed in as is kept here)");
  await P.ev(`(localStorage.removeItem("sb-hosts-v1"), new BroadcastChannel("sagebrush-hosts-forget").postMessage("signed out"), true)`);
  await sleep(800); H.transport.notify("accounts.changed", {}); await sleep(400);
  ok(!(await P.ev(`JSON.stringify(localStorage) + JSON.stringify(sessionStorage)`)).includes(EMAIL), "HW-signed-out: a sign-out: no address is left in this browser");
  ok(!P.errors.length, "HW-errors: no error in the page", P.errors);
} catch (e) { ok(false, "stopped early", String(e?.stack ?? e).slice(0, 600)); }
finally { try { H.stop(); } catch {} server.kill(); await B.close(); }
done();
