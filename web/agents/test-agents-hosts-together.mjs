// ci: web-hosts.1 order=60 runner=bun chrome
// The person's hosts work together with no page open (host/docs/global.md), as the page has to do with it, in headless
// Chrome with two assembled hosts and the real relay: pairing the second is all it takes, and it's signed once; with the
// page gone what an agent on one writes is on the other; a host's window says who it's connected to, and turns it off and on;
// forgetting a host ends it. And signed out of the only browser there is, both hosts started again: still together.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-hosts-together.mjs
//   SHOTS=<a folder that is there>: a picture of the window
import { spawn } from "node:child_process";
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startHost } from "../../host/test/host-yes.mjs";
import { startRelay } from "../../host/src/relay/relay.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { check, freePort, tempHome, until } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const { ok, done } = check("agents-hosts-together");
let dist, who = "acct-1";
const port = await startServe(() => (dist = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return who ? Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null }) : new Response("{}", { status: 401 });
  if (u.pathname === "/auth/logout") { who = ""; return Response.json({ ok: true }); }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, rport = await freePort(), url = `ws://127.0.0.1:${rport}`, home = tempHome("sb-agents-together-");
const relay = startRelay({ origin: url, port: rport, admit: () => ({ account: "me" }) });
const ports = {}, register = VerbTable.prototype.register;
let holds = false;
VerbTable.prototype.register = function (v) { register.call(this, v.name === "global.take" ? { ...v, handler: (...a) => { if (holds) throw new Error("not now"); return v.handler(...a); } } : v); };
const mk = (name) => { const H = startHost({ dir: join(home, name), name, home, work: join(home, `${name}-w`), port: ports[name] ?? 0, origins: [origin], relay: { url }, site: origin, given: { claude: null, codex: null }, log: () => {}, peers: { awayMs: 3000, retryMs: 1000 } }); ports[name] = H.transport.loopbackPort; return H; };
let H1 = mk("lite"), H2 = mk("dev");
const together = () => [H1, H2].every((H) => H.peers.list().hosts.some((x) => x.connected));
const apart = () => [H1, H2].every((H) => !H.peers.list().hosts.some((x) => x.connected));
const write = (H, description) => H.memory.write({ kind: "fact", description, scope: "global" }, { by: "agent", conversation: "aaaaaaaaaaaaaaaa" });
const has = (H, d) => [...H.global.all()].some((k) => k.rec.data.description === d);
const said = (H) => [...H.global.all()].filter((k) => k.rec.kind === "host");

const B = await browser();
try {
  const P = await B.tab(), seen = async (expr, ms = 15_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  // (over the loopback port: this page's own policy lets it reach no other site's relay)
  const pair = async (H, p = P) => {
    const q = new URLSearchParams(String(H.transport.pairing().query)); q.delete("relay");
    await p.navigate(`${origin}/agents/?speed=20&n=${Math.random()}#${q}`);
    await p.until(`!!document.querySelector("dialog[open] .sb-yes")`);
    await p.ev(`(document.querySelector("dialog[open] .sb-yes").click(), true)`);
    await p.until(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .conn.on')`, 20_000);
  };
  const D = `document.querySelector("dialog.host-page-dlg[open]")`, line = `(${D}?.querySelector(".hp-together small")?.textContent ?? "")`, box = `${D}.querySelector(".hp-together input")`;
  const open = async (H) => { await P.until(`!!document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .thost-name')`); await P.ev(`(document.querySelector('#threads .thost[data-key="host:${H.transport.keys.id}"] .thost-name').click(), true)`); await P.until(`!!${D}`); await P.ev(`(${D}.querySelector(".hp-details").open = true)`); };
  await P.navigate(`${origin}/agents/?speed=20&setup=1`);
  await P.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
  // (it can't give what it has yet: nothing is said of it before the page has all it says of hosts)
  write(H1, "Here before any page"); H1.global.make("note", "heronaaa-00000001", { kind: "fact", description: "Another", body: "" }, { host: "somehost", name: "x" });
  holds = true;
  await pair(H1); await sleep(2000);
  ok(!said(H1).length, "HT-late: a host that hasn't given what it has: the page says nothing of it yet", said(H1));
  holds = false;
  await P.navigate(`${origin}/agents/?speed=20&n=late`);
  await until(() => said(H1).length === 1);
  ok(said(H1).length === 1 && H1.peers.list().on && !H1.peers.list().hosts.length, "HT-one: paired with one host: the page says once that it works with others, and there is none", said(H1));
  await pair(H2);
  ok(await until(together, 20_000), "HT-both: the second is paired: they're connected with each other", [H1.peers.list(), H2.peers.list()]);
  await P.navigate(`${origin}/agents/?speed=20&n=again`);
  await P.until(`document.querySelectorAll("#threads .thost .conn.on").length === 2`, 20_000); await sleep(1500);
  ok(said(H1).length === 2 && said(H2).length === 2, "HT-once: the page loaded again says nothing anew", said(H1).map((k) => k.rec.data));
  await open(H1);
  ok(await seen(`${line} === "Connected to dev."`) && await P.ev(`${box}.checked && !${box}.disabled`), "HT-window: its window says so", await P.ev(line));
  // (the box is in the middle of the first line, which starts where the next ones do and as high as "Other hosts")
  const at = await P.ev(`(() => { const dd = ${D}.querySelector(".hp-together"), words = document.createRange(), name = document.createRange(); words.selectNodeContents(dd.querySelector("span")); name.selectNodeContents(dd.previousElementSibling); const l = [...words.getClientRects()], b = dd.querySelector("input").getBoundingClientRect(), n = name.getBoundingClientRect(); return { box: Math.round(10 * (b.top + b.height / 2 - l[0].top - l[0].height / 2)) / 10, left: l.map((r) => Math.round(r.left - l[0].left)), after: Math.round(l[0].left - b.right), name: Math.round(10 * (n.top - l[0].top)) / 10 }; })()`);
  ok(Math.abs(at.box) <= 1 && at.left.length > 1 && at.left.every((x) => x === 0) && at.after === 8 && Math.abs(at.name) <= 1, "HT-tick: the box and its words line up, on every line", at);
  ok(await P.ev(`/share notes and the board with your other computers, and write to agents there that have the same tag/.test(${D}.querySelector(".hp-together label").textContent)`), "HT-window-what: …and what the switch is for, agents' messages too");
  if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, "together.png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64"));

  // ---- no page
  await P.send("Page.navigate", { url: "about:blank" });
  await until(() => H1.transport.connections() === 1 && H2.transport.connections() === 1);
  write(H1, "The heron pump was replaced"); write(H2, "The otter pump wasn't");
  ok(await until(() => has(H2, "The heron pump was replaced") && has(H1, "The otter pump wasn't")), "HT-no-page: with no page open, what an agent on one writes is on the other, both ways");

  // ---- off and on
  await P.navigate(`${origin}/agents/?speed=20&n=off`);
  await open(H1); await P.until(`${line} === "Connected to dev."`);
  await P.ev(`(${box}.click(), true)`);
  ok(await until(apart) && !H1.peers.list().on && H2.peers.list().on, "HT-off: turned off in its window: the connections end", [H1.peers.list(), H2.peers.list()]);
  ok(await seen(`${line} === "" && !${box}.checked && !${box}.disabled`), "HT-off-said: …and the window has it so", await P.ev(line));
  await P.navigate(`${origin}/agents/?speed=20&n=still`);
  await P.until(`document.querySelectorAll("#threads .thost .conn.on").length === 2`, 20_000); await sleep(1500);
  ok(apart() && !H1.peers.list().on, "HT-off-stays: the page loaded again doesn't turn it on");
  await open(H1); await P.until(`!${box}.disabled`); await P.ev(`(${box}.click(), true)`);
  ok(await until(together, 15_000) && await seen(`${line} === "Connected to dev."`), "HT-on: on again", [H1.peers.list(), await P.ev(line)]);

  // ---- signed out, here where the only browser is; both start again
  const nos = () => said(H1).filter((k) => !k.rec.data.linked).length, before = nos();
  await P.navigate(`${origin}/agents/?speed=20&n=out`);
  await P.until(`document.querySelectorAll("#threads .thost .conn.on").length === 2 && !!document.querySelector("#acctslot .sbacct-btn")`, 20_000);
  await P.ev(`(document.querySelector("#acctslot .sbacct-btn").click(), true)`);
  await P.until(`[...document.querySelectorAll(".sbacct-menu button, #acctslot [role=menuitem]")].some((b) => b.textContent === "Sign out")`);
  await P.ev(`([...document.querySelectorAll(".sbacct-menu button, #acctslot [role=menuitem]")].find((b) => b.textContent === "Sign out").click(), true)`);
  await P.until(`!!document.querySelector("dialog.sbacct-ask[open]")`);
  await P.ev(`(window.__out = true, [...document.querySelectorAll("dialog.sbacct-ask[open] button")].find((b) => b.textContent === "Sign out").click(), true)`);
  ok(await seen(`(localStorage.getItem("sb-hosts-v1") ?? "[]") === "[]"`) && await until(() => who === "", 15_000), "HT-out: signed out: this browser has no host any more");
  // (signed out, the page loads itself again: only then is it left, or the two navigations cross, and the test's may get no answer)
  await P.until(`!window.__out && document.readyState === "complete"`);
  await P.send("Page.navigate", { url: "about:blank" });
  ok(together() && nos() === before, "HT-out-together: the two work together still");
  H1.stop(); H2.stop(); await until(() => relay.stats().hosts === 0);
  H1 = mk("lite"); H2 = mk("dev");
  write(H1, "Written after all that");
  ok(await until(() => together() && has(H2, "Written after all that"), 15_000), "HT-out-again: both started again, with no browser anywhere: together, and a note crosses", [H1.peers.list(), H2.peers.list()]);

  // ---- another browser of theirs, which knows only one of the two, forgets it
  who = "acct-1";
  await pair(H1); await pair(H2);
  ok(await until(together, 15_000), "(both paired again, and together)", [H1.peers.list(), H2.peers.list()]);
  const C = await browser();
  try {
    const P2 = await C.tab();
    C.handlers.add((m) => { if (m.sessionId === P2.sessionId && m.method === "Page.javascriptDialogOpening") void P2.send("Page.handleJavaScriptDialog", { accept: true }); });
    await P2.navigate(`${origin}/agents/?speed=20&setup=1`);
    await P2.ev(`(localStorage.clear(), localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), true)`);
    await pair(H2, P2); await until(() => H2.global.words().some((id) => H1.global.get(id) === undefined), 1500);
    await P2.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
    await P2.until(`!!document.querySelector('dialog.sb-hosts-dlg [data-id="${H2.transport.keys.id}"] .sb-forget')`);
    ok(together(), "(…and still, as a second browser is paired with one of them)");
    await P2.ev(`(document.querySelector('dialog.sb-hosts-dlg [data-id="${H2.transport.keys.id}"] .sb-forget').click(), true)`);
    ok(await until(apart, 15_000) && !H2.peers.list().on, "HT-forgot-only: forgotten in a browser that knows no other: it works with the others no more", [H1.peers.list(), H2.peers.list()]);
    await sleep(3000);
    ok(apart(), "HT-forgot-stays: …nor a moment later");
  } finally { await C.close(); }
  // (paired once more in the first, which was never told whose browser that was)
  await pair(H2);
  ok(await until(together, 15_000), "HT-pair-again: …and paired again in the first browser: together again", [H1.peers.list(), H2.peers.list()]);

  // ---- a host forgotten
  await P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
  await P.until(`!!document.querySelector('dialog.sb-hosts-dlg [data-id="${H2.transport.keys.id}"] .sb-forget')`);
  await P.ev(`(document.querySelector('dialog.sb-hosts-dlg [data-id="${H2.transport.keys.id}"] .sb-forget').click(), true)`);
  ok(await until(() => apart() && !H1.peers.list().hosts.length, 15_000) && H1.peers.list().on, "HT-forgot: one forgotten: the other works with it no more", [H1.peers.list(), H2.peers.list()]);
  ok(!P.errors.length, "HT-errors: no error on the page", P.errors);
} catch (e) { ok(false, `it ran to its end: ${e.stack}`); }
await B.close(); H1.stop(); H2.stop(); relay.stop(); site.stop(true); dist.kill();
done();
