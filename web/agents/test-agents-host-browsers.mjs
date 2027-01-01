// ci: web-runner-sync.1 order=63 runner=bun chrome
// The browsers a host is paired with, in its own window (page/host-browsers.ts), in headless Chromium against the
// assembled host: each other one has Remove, this one is marked and has none; it asks first, saying what it does; the one
// removed is disconnected and refused; the list follows a change made elsewhere; a host that can't be reached, refuses or
// is from before says so.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-host-browsers.mjs
//   SHOTS=<a folder that is there>: pictures of it, wide and on a phone
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/test/host-yes.mjs";
import { VerbTable } from "../../host/src/verbs.ts";
import { keyOf, newDevice, pairedClient } from "../../host/test/client.mjs";
import { check, tempHome } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url));
const { ok, done } = check("agents-host-browsers");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let server;
const site = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const home = tempHome("sb-agents-hostbrow-"), STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const at = {}, calls = [], call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) { calls.push(name); return (await at[name]?.(raw, () => call0.call(this, name, raw, ctx))) ?? call0.call(this, name, raw, ctx); };
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lite", home, work: join(home, "work"), port: 0, origins: [site], site, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {} });
const ID = H.transport.keys.id, to = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: ID, hostKey: H.transport.keys.noise.raw };
const pair = async (name) => { const device = newDevice(); return { device, c: (await pairedClient({ ...to, device }, { kind: "browser", name, code: H.pairingLink().code })).client }; };

const B = await browser({ args: ["--window-size=1280,900"] });
try {
  const P = await B.tab(), asked = [];
  /** done as the page asks, before it has its answer */
  let meanwhile = null;
  let yes = true;
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") { asked.push(m.params.message); meanwhile?.(); meanwhile = null; void P.send("Page.handleJavaScriptDialog", { accept: yes }); } });
  const seen = async (expr, ms = 8000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, name = `document.querySelector('#threads .thost[data-key="host:${ID}"] .thost-name')`;
  const rows = () => P.ev(`[...(${D}?.querySelectorAll(".hp-b") ?? [])].map((r) => r.querySelector("span").firstChild.textContent + (r.querySelector("button") ? " [" + r.querySelector("button").textContent + "]" : ""))`);
  const note = () => P.ev(`${D}.querySelector(".hp-paired-note").textContent`), n = (k) => seen(`${D}?.querySelectorAll(".hp-b").length === ${k}`);
  const press = (who) => P.ev(`(() => { const b = [...${D}.querySelectorAll(".hp-b")].find((r) => r.textContent.startsWith(${JSON.stringify(who)})).querySelector("button"); b.focus(); b.click(); return true; })()`);
  const open = async () => { await P.ev(`(${name}.click(), true)`); await P.until(`!!${D}`); await P.ev(`(${D}.querySelector(".hp-details").open = true)`); };
  const shot = async (f) => { if (!process.env.SHOTS) return; await sleep(150); writeFileSync(join(process.env.SHOTS, `${f}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };

  await P.navigate(`${site}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  await P.navigate(`${site}/agents/?speed=20&n=1#${H.transport.pairing().query}`);
  await P.until(`!!document.querySelector("dialog[open] .sb-yes")`);
  await P.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
  await P.until(`!!document.querySelector("#threads .thost .conn.on")`, 15_000);
  const X = await pair("Firefox on a laptop"), Y = await pair("Safari on a phone"), Z = await pair("Edge on Windows");
  await open(); await n(4);
  const l = await rows();
  ok(l.length === 4 && /\(this browser\)$/.test(l[0]) && l.slice(1).every((x) => /, last used .* \[Remove\]$/.test(x)), "HB-list: this browser first, marked as such and without a button; each other one has Remove", l);
  await shot("wide");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(200);
  ok(await P.ev(`(() => { const d = ${D}, r = [...d.querySelectorAll(".hp-b button")].map((b) => b.getBoundingClientRect()); return d.scrollWidth <= d.clientWidth && r.every((x) => x.right <= innerWidth && x.width > 0); })()`), "HB-phone: on a phone nothing is cut off");
  await shot("phone"); await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(200);

  // ---- two of one name, one of them added by another browser: told apart in the list, on the button and in the question
  const devs = () => H.transport.sessions.list().devices, codeOf = (name) => devs().find((d) => d.name === name)?.fingerprint;
  {
    const T = await pair("Twin browser"), raw = keyOf(newDevice());
    const w = await T.c.call("device.add", { key: raw, name: "Twin browser", kind: "browser" }), yes2 = await T.c.call("device.add", { key: raw, confirm: w.result?.fingerprint });
    await n(6);
    const twins = devs().filter((d) => d.name === "Twin browser"), said = await P.ev(`[...${D}.querySelectorAll(".hp-b")].filter((r) => /^Twin/.test(r.textContent)).map((r) => [r.querySelector("small").textContent, r.querySelector("button").getAttribute("aria-label")])`);
    ok(yes2.result?.state === "added" && twins.length === 2 && twins.every((t) => said.some(([s, b]) => s.startsWith(t.fingerprint) && b.includes(t.fingerprint))) && said.filter(([s]) => s.endsWith(`, added by Twin browser (${twins.find((t) => !t.addedBy).fingerprint})`)).length === 1, "HB-twins: two browsers of one name each have their code, and the one added by the other says so", { said, w, yes2 });
    await shot("twins");
    yes = false;
    const its = twins.find((t) => t.addedBy);
    await P.ev(`([...${D}.querySelectorAll(".hp-b button")].find((b) => b.getAttribute("aria-label").includes("${its.fingerprint}")).click(), true)`);
    ok(asked.at(-1)?.includes(`code ${its.fingerprint},`), "HB-twins-asked: …and the question names the one meant", asked.at(-1));
    // (the one that let it in: whom it let in, and that it stays, is said before the press, and after)
    const first = twins.find((t) => !t.addedBy), pressIt = () => P.ev(`([...${D}.querySelectorAll(".hp-b button")].find((b) => b.getAttribute("aria-label").includes("${first.fingerprint}")).click(), true)`), stays = `It let in Twin browser (${its.fingerprint}): that one stays paired until you remove it too.`;
    ok(!asked.at(-1)?.includes("let in"), "HB-let-in-none: one that let in nobody: nothing said of it", asked.at(-1));
    await pressIt();
    ok(asked.at(-1)?.endsWith(` Agents' work goes on. ${stays}`) && devs().some((d) => d.key === first.key), "HB-let-in: whom a browser let in is said before it's removed", asked.at(-1));
    yes = true; await pressIt(); await n(5);
    ok((await note()) === `Removed Twin browser. ${stays}` && devs().some((d) => d.key === its.key) && !devs().some((d) => d.key === first.key), "HB-let-in-stays: …and after, and that one is still there", await note());
    await shot("letin");
    H.transport.sessions.removeHere(its.key);
    await n(4);
    // (one of those it let in can't connect any more; and as the page asks, one goes and another comes)
    const S = H.transport.sessions, W = await pair("Hall screen"), wk = keyOf(W.device), letIn = (name) => { const k = keyOf(newDevice()); S.requestAdd(wk, k, { name }); S.confirmAdd(wk, k, S.list().waiting.find((w) => w.key === k).fingerprint); return k; };
    const kids = { goes: letIn("Goes soon"), idle: letIn("Long unused") }, codeIn = (k) => [...S.list().devices, ...S.list().left].find((d) => d.key === k)?.fingerprint;
    S.devices.get(kids.idle).lastUsed -= 91 * 86_400_000; S.list();
    const [wc, cg, ci] = [wk, kids.goes, kids.idle].map(codeIn);
    // (the list is asked for again when a device comes or goes)
    S.removeHere(letIn("nobody")); await seen(`/Long unused, last used/.test(${D}.innerText)`);
    meanwhile = () => { S.removeHere(kids.goes); kids.comes = letIn("Came late"); };
    await P.ev(`([...${D}.querySelectorAll(".hp-b button")].find((b) => b.getAttribute("aria-label").includes("${wc}")).click(), true)`);
    ok(await seen(`/^Removed Hall screen/.test(${D}.querySelector(".hp-paired-note").textContent)`) && asked.at(-1).includes(`It let in Goes soon (${cg}): that one stays paired until you remove it too. It also let in Long unused, last used `) && new RegExp(`so it has to be paired again \\(${ci}\\)\\.$`).test(asked.at(-1)), "HB-let-in-idle: one it let in that can't connect any more is said to be so", asked.at(-1));
    const after = await note();
    ok(after.includes(`It let in Came late (${codeIn(kids.comes)}): that one stays paired until you remove it too. It also let in Long unused, last used `) && !after.includes("Goes soon"), "HB-let-in-now: once it's removed, those are named that the host says stay", after);
    for (const k of [kids.comes, kids.idle]) S.removeHere(k);
    await n(4); asked.length = 0; calls.length = 0;
  }

  // ---- a phone that's lost: it goes with all that it let in, but for this browser and what this one let in
  {
    const S = H.transport.sessions, W = await pair("Lost phone"), wk = keyOf(W.device), letIn = (by, name) => { const k = keyOf(newDevice()); S.requestAdd(by, k, { name }); S.confirmAdd(by, k, S.list().waiting.find((w) => w.key === k).fingerprint); return k; };
    const its = () => P.ev(`[...${D}.querySelectorAll(".hp-its")].map((b) => b.closest(".hp-b").querySelector("span").firstChild.textContent.split(",")[0] + ": " + b.textContent)`);
    await n(5); const none = await its(), one = letIn(wk, "Its first"); await n(6); const first = await its(), two = letIn(one, "Its second"); await n(7);
    ok(!none.length && first.join() === "Lost phone: Remove with the one it let in" && (await its()).sort().join() === "Its first: Remove with the one it let in,Lost phone: Remove with the 2 it let in", "HB-its: a second button, only where one let in others, with how many", [none, first, await its()]);
    await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true }); await sleep(200);
    ok(await P.ev(`(() => { const d = ${D}; return d.scrollWidth <= d.clientWidth && [...d.querySelectorAll(".hp-b button")].every((b) => { const x = b.getBoundingClientRect(); return x.right <= innerWidth && x.width > 0; }); })()`), "HB-its-phone: on a phone nothing is cut off");
    await shot("its-phone"); await P.send("Emulation.clearDeviceMetricsOverride"); await sleep(200); await shot("its");
    const go = () => P.ev(`([...${D}.querySelectorAll(".hp-its")].find((b) => b.closest(".hp-b").textContent.startsWith("Lost phone")).click(), true)`), here = (k) => devs().some((d) => d.key === k);
    yes = false; await go();
    ok(/^Remove Lost phone, .* from lite, and with it all that it let in: Its (first|second), .* and Its (first|second), .*\? They're disconnected at once .*Agents' work goes on\. This browser stays\.$/.test(asked.at(-1)) && [wk, one, two].every(here), "HB-its-asked: it asks first, naming each; no: nothing changes", asked.at(-1));
    yes = true; await go();
    ok(await n(4) && /^Removed Lost phone, and with it Its (first|second)[^()]* \([A-Z2-7-]{19}\) and Its (first|second)[^()]* \([A-Z2-7-]{19}\)\. If it's lost, remove it from your account too: this was for lite alone\.$/.test(await note()) && ![wk, one, two].some(here), "HB-its-removed: yes: all of them are gone, and it says which", await note());
    // (a host from before doesn't know it: no such button)
    const G = await pair("Another phone"), gk = keyOf(G.device); letIn(gk, "Its own"); await n(6);
    at["device.list"] = at["host.facts"] = async (raw, real) => { const r = await real(); delete r.result.its; return r; };
    await P.ev(`(${D}.close(), true)`); await open(); await sleep(600);
    ok((await rows()).length === 6 && !(await its()).length, "HB-its-older: a host from before that: no such button", await its());
    delete at["device.list"]; delete at["host.facts"];
    // (what the host knows of the account's own list of browsers, where that's not as it should be; each of them is in it)
    const chain = async (c) => { at["device.list"] = at["host.facts"] = async (raw, real) => { const r = await real(); r.result.chain = c; r.result.devices = r.result.devices.map((d) => ({ ...d, identity: d.identity ?? "x" })); return r; }; await P.ev(`(${D}.close(), true)`); await open(); await sleep(600); return P.ev(`${D}.querySelector(".hp-chain")?.textContent ?? ""`); };
    const fine = await chain({ state: "ok" }), mute = await chain({ state: "silent", why: "x", since: Date.now() - 3600e3 }); await shot("chain-silent");
    ok(fine === "" && /^lite asks the site which of your browsers you removed, and has had no answer since .+\. The browsers below can still connect\. A new one can't until the site answers\.$/.test(mute), "HB-chain-silent: the site gives no answer: said above the browsers, and who can still connect", [fine, mute]);
    const token = await chain({ state: "silent", why: "x", since: Date.now() - 60e3, fault: "token", heard: Date.now() - 3600e3 }), odd = await chain({ state: "silent", why: "x", since: Date.now() - 60e3, fault: "answer" }); await shot("chain-fault");
    ok(/^The site refuses the relay token on lite, so lite doesn't hear .+\. The last it heard was .+\. Remove them here too, or give lite a new token: the command sagebrush-host browsers, run on it, says how\./.test(token) && /^lite asks the site .+, and can't use its answer\. Remove them here too\./.test(odd), "HB-chain-fault: the site refuses the token, or its answer can't be used: said as what it is, not as no answer", [token, odd]);
    const other = await chain({ state: "other" });
    ok(/^The relay token on lite belongs to another account than the browsers below\. .*lite isn't told: remove it here too, or give lite a token of your own account\.$/.test(other), "HB-chain-other: the site answers for another account than these browsers': said so", other);
    const bad = await chain({ state: "shut", why: "bad", since: 1 }), anew = await chain({ state: "shut", why: "anew", since: 1 });
    ok(/^The site's list of your browsers isn't one lite can rely on, so no browser .* make a new link on lite itself and open it in your browser\.$/.test(bad) && /^Your account's keys were begun anew, .* make a new link on lite itself/.test(anew), "HB-chain-shut: nobody gets in from elsewhere: why, and the way on", [bad, anew]);
    // (one that hasn't said which of the account's browsers it is: removed from the account, it would still get in)
    const whose = async (state, named) => { at["device.list"] = at["host.facts"] = async (raw, real) => { const r = await real(); r.result.chain = { state }; r.result.devices = r.result.devices.map(({ identity: _, ...d }) => (named(d) ? { ...d, identity: "x" } : d)); return r; }; await P.ev(`(${D}.close(), true)`); await open(); await sleep(600); return P.ev(`[...${D}.querySelectorAll(".hp-chain")].map((p) => p.textContent).join("|")`); };
    const all = await whose("ok", () => true), lost = await whose("ok", (d) => d.name !== "Another phone"), me = await whose("ok", (d) => !d.current), off = await whose("off", () => false), both = await whose("other", (d) => !/^(Another phone|Its own)$/.test(d.name));
    ok(all === "" && off === "" && /^lite can't tell which of your account's browsers this one is: Another phone \([A-Z2-7-]{19}\)\. If you remove it from your account, lite still lets it in\. Open Sagebrush in it, signed in to your account and approved there, and lite knows\. Or remove it here: with a new link made on lite it can be paired again\.$/.test(lost), "HB-nameless: a browser without a name in the account: said which, and the way on; none, or a host that doesn't ask: nothing", [all, off, lost]);
    ok(/: this browser\. .*Sign in to your account here, and lite knows\.$/.test(me) && /^The relay token .*\|lite can't tell which of your account's browsers these are: .*, .*Open Sagebrush in each of them/.test(both), "HB-nameless-more: this browser itself, and more than one", [me, both]);
    delete at["device.list"]; delete at["host.facts"];
    for (const d of devs()) if (/^(Another phone|Its own)$/.test(d.name)) S.removeHere(d.key);
    await n(4); await P.ev(`(${D}.close(), true)`); await open(); await sleep(300); asked.length = 0; calls.length = 0;
  }

  // ---- asked first
  yes = false; await press("Firefox");
  ok(/^Remove Firefox on a laptop, last used .*, paired .*, code [A-Z2-7-]{19}, from lite\? It's disconnected at once and has to be paired again to come back; notebooks and terminals only it uses there end, a shared terminal stays open\. Agents' work goes on\.$/.test(asked[0] ?? "") && asked[0].includes(codeOf("Firefox on a laptop")) && !calls.includes("device.remove") && (await rows()).length === 4, "HB-asks: Remove asks first, and says what it does; no: nothing is done", asked);
  yes = true; await press("Firefox");
  ok(await n(3) && !(await rows()).some((x) => /Firefox/.test(x)) && (await note()) === "Removed Firefox on a laptop." && (await Promise.race([X.c.closed, sleep(3000)]))?.code === 4403, "HB-removed: yes: it's out of the list and disconnected", { rows: await rows(), note: await note() });
  ok((await pairedClient({ ...to, device: X.device }, { kind: "browser" })).reply?.error?.data?.reason === "removed", "HB-refused: …and not let in again");
  // (the list of the test's own order: the last used first)
  {
    const on = () => P.ev(`document.activeElement?.closest(".hp-b")?.querySelector("span").firstChild.textContent ?? document.activeElement?.className ?? ""`), extra = [];
    for (const [i, name] of ["Third", "Second", "First"].entries()) { await sleep(20); extra.push(await pair(name)); await n(4 + i); }
    // (by its last use, a browser just paired can stand anywhere among them: so the one removed is one of these that has
    //  another after it as it's pressed, looked up and pressed in one go)
    const { order, gone, after } = await P.ev(`(() => { const r = [...${D}.querySelectorAll(".hp-b")], order = r.map((x) => x.querySelector("span").firstChild.textContent.split(",")[0]), i = ["Second", "Third"].map((x) => order.indexOf(x)).find((i) => i > 0 && i < r.length - 1), b = r[i].querySelector("button"); b.focus(); b.click(); return { order, gone: order[i], after: order[i + 1] }; })()`);
    const five = await n(5) && await seen(`document.activeElement?.closest(".hp-b")`);
    const then = await on();
    await pair("Newcomer"); const six = await n(6) && (await rows()).some((x) => x.startsWith("Newcomer")) && await seen(`document.activeElement?.closest(".hp-b")`);
    ok(five && six && then.startsWith(after) && (await on()).startsWith(after), "HB-keys: the keyboard is on the next one's Remove, and stays on it as another browser is paired", { order, gone, after, five, then, six, now: await on() });
    // (gone already as the question is answered)
    const key = devs().find((d) => d.name === "First").key;
    at["device.remove"] = async () => { H.transport.sessions.removeHere(key); };
    await press("First"); await seen(`${D}.querySelector(".hp-paired-note").textContent !== ""`);
    ok((await note()) === "Nothing was changed: First isn't in lite's list any more as it was shown here. Look at the list as it is now.", "HB-already: one that went elsewhere while the question was open: said so, and never that this removed it", await note());
    delete at["device.remove"];
    for (const x of [gone === "Third" ? "Second" : "Third", "Newcomer"]) H.transport.sessions.removeHere(devs().find((d) => d.name === x).key);
    await n(3);
  }

  // ---- one removed somewhere else (another browser, or the host's own command): out of the list here
  H.transport.sessions.removeHere(H.transport.sessions.list().devices.find((d) => d.name === "Safari on a phone").key);
  ok(await n(2) && !(await rows()).some((x) => /Safari/.test(x)), "HB-elsewhere: one removed elsewhere goes from the open window", await rows());

  // ---- refused, no answer; a host from before
  at["device.remove"] = async () => ({ error: { code: -32000, message: "its disk is full" } });
  await press("Edge"); await seen(`${D}.querySelector(".hp-paired-note").textContent !== ""`);
  ok((await note()) === "Not removed: its disk is full." && (await rows()).length === 2 && await seen(`!${D}.querySelector(".hp-b button").disabled`), "HB-why: the host refuses: said why, and it can be pressed again", await note());
  delete at["device.remove"];
  at["device.list"] = at["host.facts"] = async (raw, real) => { const r = await real(); delete r.result.ends; return r; };
  await P.ev(`(${D}.close(), true)`); await open(); await sleep(600); yes = false; await press("Edge");
  ok(/paired again to come back; what it runs there goes on, for lite is of an older version: update it first to have that end too\. Agents' work goes on\.$/.test(asked.at(-1)), "HB-older: a host from before this ends connections only: said, with what helps", asked.at(-1));
  delete at["device.list"]; delete at["host.facts"];
  const kept = await P.ev(`JSON.stringify(Object.values(JSON.parse(localStorage.getItem("sb-host-facts-v1"))).map((x) => x.devices))`);
  ok(/lastUsed/.test(kept) && !/"key"|"code"|added/.test(kept), "HB-kept: what names them to the host isn't kept in this browser", kept);

  // ---- not connected: as last known, with nothing to press
  H.stop();
  ok(await seen(`${D}?.querySelectorAll(".hp-b").length === 2 && !${D}.querySelector(".hp-b button")`, 15_000), "HB-off: the host not connected: the list as last known, without Remove", await rows());
  ok(!P.errors.length, "HB-errors: no error in the page", P.errors);
} catch (e) { ok(false, "stopped early", String(e?.stack ?? e).slice(0, 600)); }
finally { try { H.stop(); } catch {} server.kill(); await B.close(); }
done();
