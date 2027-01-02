// ci: web-runner order=530 runner=bun chrome
// The agent-hosts pilot's shell in headless Chromium, on its mock fleet: every page and the flows the person uses.
// The mock's own selftest runs first. Then:
//   - the paths under /agents/, and an old path redirected;
//   - the team scenario at 20x: agents, turns, a "needs you" mark;
//   - a question set answered; a one-click approval; a dead service restarted from Needs you;
//   - an artifact opened, with its versions;
//   - the selection copied as Markdown;
//   - a paste parsed inertly (an <img onerror> doesn't run);
//   - Stop asking first; a network removed only with its name typed;
//   - storage trimmed;
//   - the 70-agent scenario: the hosts page shows at most 15 agents, and every page draws.
//   CHROME=chromium bun web/agents/pilot/test-pilot.mjs
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort, devtoolsTargets } from "../../test-port.mjs";
import { buildSite, siteFile } from "./serve.ts";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
let checks = 0; const fails = [];
const check = (ok, what, d) => { checks++; if (!ok) fails.push(what + (d === undefined ? "" : " " + J(d).slice(0, 300))); };

// (the mock's own flows first: the contract the shell is written against)
const self = spawnSync(process.execPath, [join(here, "mock", "selftest.ts")], { encoding: "utf8" });
check(self.status === 0, "the mock fleet's selftest passes", (self.stdout + self.stderr).split("\n").slice(-5).join(" | "));

const site = mkdtempSync(join(tmpdir(), "pilot-site-")), profile = mkdtempSync(join(tmpdir(), "pilot-chrome-"));
await buildSite(site);
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async (req) => { const f = Bun.file(siteFile(site, new URL(req.url).pathname)); return (await f.exists()) ? new Response(f) : new Response("not found", { status: 404 }); } });
const base = `http://127.0.0.1:${server.port}`;

let chrome, ws;
try {
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1280,900", "about:blank"], { stdio: "ignore", detached: true });
  // (the port once Chrome has written its whole line, then its targets once its listener answers: #13411)
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await devtoolsTargets(port);
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; setTimeout(() => no(new Error("socket")), 5000); });
  let n = 0; const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text); };
  const send = (method, params = {}, ms = 30000) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms); pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); }); ws.send(J({ id, method, params })); });
  const ev = async (expression, ms = 30000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
  const open = async (path) => { await send("Page.navigate", { url: base + path }); await until("!!window.pilot && document.getElementById('app').children.length > 0"); };
  const go = (r) => ev(`(pilotGo(${J(r)}), true)`);
  await send("Runtime.enable");
  await send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin: base }).catch(() => {});

  // ---- paths
  await open("/hosts");
  check(await ev("location.pathname") === "/agents/hosts", "an old path is redirected under /agents/", await ev("location.pathname"));
  check(await ev("document.querySelectorAll('[data-region=hosts] .card.host').length") >= 2, "the hosts page shows its hosts");

  // ---- team mode: agents work, turns stream; the agent pane and the needs-you mark
  // A slow first tick at 20x can cover both assignments before any wall-clock timer runs.
  const assignments = await ev(`(() => {
    pilot.scenario('team');
    pilot.speed = 20;
    pilot.fleet.clock.advance(3000);
    return pilot.messages.filter(m => m.from !== 'you').map(m => [m.to, m.via, m.state, m.waitReason]);
  })()`);
  check(new Set(assignments.map(([to]) => to)).size === 2 && assignments.every(([, via, state]) => via === "local" && state === "acked"), "team mode: both workers acknowledge their first assignments locally", assignments);
  check(await until("pilot.agents.length >= 5 && pilot.messages.length > 10"), "team mode: agents start and message each other", await ev("({ agents: pilot.agents.length, messages: pilot.messages.length })"));
  // Keep this revision selected through Copy and Quote. A new version redraws the viewer, including the selection.
  await ev("pilot.speed = 0; true");
  await go({ view: "chat", agent: "coordinator" });
  check(await until("!!document.querySelector('.pc-stream .turn .pc-turnhead')"), "a turn in the chat log has its subject heading");
  check(await until("document.querySelectorAll('.pc-stream .artifact-card').length > 0"), "the coordinator's turns made artifacts (plan.md)");

  // ---- an artifact: the viewer, its versions, Markdown rendered
  await ev("document.querySelector('.pc-stream .artifact-card').click(), true");
  check(await until("!!document.querySelector('dialog.artv[open] .artv-body h1')"), "an artifact card opens the viewer, Markdown rendered");
  // (the selection as Markdown: the browser's copy of a heading and a table)
  const copied = await ev(`(() => { const b = document.querySelector('.artv-body'), r = document.createRange(); r.setStartBefore(b.querySelector('h2')); r.setEndAfter(b.querySelector('table')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); const dt = new DataTransfer(); document.dispatchEvent(new ClipboardEvent('copy', { clipboardData: dt, bubbles: true, cancelable: true })); return dt.getData('text/plain'); })()`);
  check(/^## Steps/.test(copied) && /\| Step \| Agent \| State \|\n\| --- \| --- \| --- \|/.test(copied) && /- \[[x ]\] /.test(copied), "copying rendered Markdown gives Markdown (heading, task list, table)", copied);
  await ev("document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })), true");
  check(await until("!document.querySelector('.selbar').hidden"), "a selection shows Reply, Quote and Copy");
  // (a scroll of the chat log behind the viewer leaves the bar shown; a scroll of the viewer hides it)
  check(await ev("(() => { const log = document.querySelector('.pc-stream'); log.dispatchEvent(new Event('scroll')); return !document.querySelector('.selbar').hidden; })()"), "another pane scrolling (the chat log behind the viewer) leaves the bar shown");
  check(await ev("(() => { const v = document.querySelector('dialog.artv[open] .artv-body'); v.dispatchEvent(new Event('scroll')); const hidden = document.querySelector('.selbar').hidden; document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return hidden; })()"), "a scroll of the viewer holding the selection hides the bar");
  check(await until("!document.querySelector('.selbar').hidden"), "and the next mouseup shows it again");
  // (a scroller inside the viewer holding the selection, as a wide code block scrolled sideways: hides it too)
  const sel0 = "(() => { const b = document.querySelector('.artv-body'), r = document.createRange(); r.setStartBefore(b.querySelector('h2')); r.setEndAfter(b.querySelector('table')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); return true; })()";
  await ev("(() => { const td = document.querySelector('.artv-body table td'), r = document.createRange(); r.selectNodeContents(td); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })); return true; })()");
  await until("!document.querySelector('.selbar').hidden");
  check(await ev("(() => { document.querySelector('.artv-body table').dispatchEvent(new Event('scroll')); return document.querySelector('.selbar').hidden; })()"), "a scroll of an element inside the viewer that holds the selection hides the bar");
  await ev(sel0);
  await ev("document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true })), true");
  await until("!document.querySelector('.selbar').hidden");
  await ev("document.querySelector('.selbar [data-sel=quote]').click(), true");
  check(await until("!document.querySelector('dialog.artv[open]') && /^> ## Steps/.test(document.querySelector('.pc-box .mb')?.innerText ?? '')"), "Quote puts the selection into the composer as a quote");
  await ev("pilot.speed = 1; true");

  // ---- a paste: formatted text becomes Markdown, and nothing in it runs
  await ev(`(() => { window.__pwned = 0; const ed = document.querySelector('.pc-box .pe'); ed.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); const dt = new DataTransfer(); dt.setData('text/html', '<p><b>bold</b> and <img src=x onerror="window.__pwned=1"></p>'); dt.setData('text/plain', 'bold'); document.querySelector('.pc-box textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
  await sleep(500);
  check(await ev("window.__pwned") === 0, "a pasted <img onerror> doesn't run");
  check(await until("/\\*\\*bold\\*\\*/.test(document.querySelector('.pc-box textarea')?.value ?? document.querySelector('.pc-box .mb').innerText)"), "pasted formatting arrives as Markdown");

  // ---- questions: the mark, the card, answering
  await ev("pilot.scenario('questions'), true");
  check(await until("/need/.test(document.querySelector('.needs-pill')?.textContent ?? '')"), "the top bar says something needs you");
  await go({ view: "chat", agent: "docs-writer" });
  check(await until("document.querySelectorAll('.pc-qpanel .qcard section.q').length === 3 && document.querySelectorAll('.pc-qpanel .qbox .mb').length === 3"), "the question card: three questions, each with its own answer box");
  await ev(`(() => { const c = document.querySelector('.pc-qpanel .qcard'); for (const s of c.querySelectorAll('section.q')) { const i = s.querySelector('input'); i.click(); } return true; })()`);
  check(await until("!document.querySelector('.pc-qpanel [data-qsend]').disabled"), "answering every question enables Send");
  await ev("document.querySelector('.pc-qpanel [data-qsend]').click(), true");
  check(await until("pilot.questions.sets[0].state === 'answered' && /Answers to/.test(pilot.messages.find((m) => m.from === 'you' && /Answers to/.test(m.text))?.text ?? '')"), "the answers go to the agent, naming the revision");

  // ---- Needs you on the fleet's records: a one-click approval, and a dead service restarted
  await ev(`pilot.fleet.act("question.ask", { agent: pilot.agents.find((a) => a.name === "test-fixer").id, title: "Approve the dev host", text: "n2-standard-32 <b>about $1.20 an hour</b>", approval: true }), true`);
  await go({ view: "hosts" });
  check(await until("!!document.querySelector('[data-region=needs] [data-appr$=\":Approve\"]') && /<b>about \\$1.20/.test(document.querySelector('[data-region=needs]').textContent)"), "an approval shows in Needs you with one-click buttons, its text escaped");
  await ev("document.querySelector('[data-region=needs] [data-appr$=\":Approve\"]').click(), true");
  check(await until("pilot.questions.sets.find((s) => s.title === 'Approve the dev host')?.state === 'answered' && pilot.fleet.messages.some((m) => /- Approve the dev host: Approve/.test(m.body)) && !document.querySelector('[data-region=needs] [data-appr]')"), "Approve answers it (signed), the agent is told, and it leaves Needs you");
  await ev("pilot.scenario('job-dies'), true");
  check(await until("!!document.querySelector('[data-region=needs] [data-rec$=\":restart\"]')"), "a dead service is a record in Needs you");
  await ev("document.querySelector('[data-region=needs] [data-rec$=\":restart\"]').click(), true");
  check(await until("!document.querySelector('[data-region=needs] [data-rec]') && pilot.fleet.records.some((r) => r.kind === 'service' && r.state === 'resolved')"), "Restart resolves its record");
  await go({ view: "chat", agent: "docs-writer" });

  // ---- Stop asks first
  await ev("pilot.speed = 5; true");
  await ev("pilot.send(pilot.agents.find((a) => a.name === 'docs-writer').id, 'Please tidy the README.'), true");
  check(await until("!!document.querySelector('.panehead [data-act^=stop]')"), "Stop shows in the header while a turn runs");
  await ev("document.querySelector('.panehead [data-act^=stop]').click(), true");
  check(await until("/^Interrupt /.test(document.querySelector('dialog[open] h3')?.textContent ?? '')"), "Stop asks first, and says it interrupts the turn");
  await ev("document.querySelector('dialog[open] #cf-no').click(), true");
  await ev("pilot.speed = 1; true");

  // ---- every page draws
  for (const [path, sel] of [["/agents/all", "table.agents.all tbody tr"], ["/agents/usage?range=7d", "table.agents tbody tr"], ["/agents/artifacts", ".art-row"], ["/agents/memory", ".note"], ["/agents/networks", "svg.netg"], ["/agents/storage", "table.stor tbody tr"], ["/agents/audit", "#al tbody tr"], ["/agents/search?q=parse", "a.hit"]]) {
    await ev(`(history.pushState(null, '', ${J(path)}), dispatchEvent(new PopStateEvent('popstate')), true)`);
    check(await until(`document.querySelectorAll(${J(sel)}).length > 0`), `${path} draws`, await ev("document.querySelector('main')?.innerText.slice(0, 120)"));
  }

  // ---- a network is removed only with its name typed
  await go({ view: "networks" });
  await ev("document.querySelector('[data-net-del]').click(), true");
  check(await until("document.querySelector('dialog[open] #cf-ok')?.disabled === true"), "removing a network: the button waits for its name");
  await ev("document.querySelector('dialog[open] #cf-no').click(), true");

  // ---- storage: trimming frees space
  await go({ view: "storage" });
  const before = await ev("pilot.storageOf(pilot.agents[0].id).total");
  await ev("document.querySelector('[data-stor=trim]').click(), true");
  await until("!!document.querySelector('#tr-go') && !document.querySelector('#tr-go').disabled");
  await ev("document.querySelector('#tr-go').click(), true");
  check(await until(`pilot.storageOf(pilot.agents[0].id).total < ${before}`), "trimming old tool output and thinking frees space");

  // ---- review findings (#2805), each a row:
  // (network ids stay unique after a removal: Remove on a new network asks for its own name)
  check(await ev(`(() => { const ids = (n) => pilot.networks.find((x) => x.name === n)?.id; pilot.addNetwork("one", [], "all"); pilot.addNetwork("two", [], "all"); pilot.removeNetwork(ids("one")); pilot.addNetwork("three", [], "all"); return ids("two") !== ids("three"); })()`), "a network's id isn't reused after a removal");
  // (resuming a paused network leaves an archived member archived)
  check(await ev(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); const a = pilot.agents.find((x) => x.name === "tester"); pilot.addNetwork("probe", [a.id], "all"); const n = pilot.networks.find((x) => x.name === "probe"); pilot.archive(a.id); await w(800); pilot.setNetworkPaused(n.id, true); await w(300); pilot.setNetworkPaused(n.id, false); await w(800); return pilot.agent(a.id).status === "archived"; })()`), "resuming a network doesn't revive an archived member");
  // (removing the team's network stops its members messaging each other: held, never delivered)
  check(await ev(`(async () => { const w = (ms) => new Promise((r) => setTimeout(r, ms)); for (const n of pilot.networks.filter((x) => x.name === "team")) pilot.removeNetwork(n.id); const c = pilot.agents.find((x) => x.name === "coordinator"), i = pilot.agents.find((x) => x.name === "implementer"); pilot.postMessage("coordinator", "implementer", "still there?"); await w(800); const m = pilot.messages.find((x) => x.text === "still there?"); return !!m && m.state === "queued" && m.waitReason === "no_network" && !pilot.canMessage(c.id, i.id); })()`), "without a network, a message between agents is held");
  // (an import that isn't a chat export is refused whole)
  check(await ev(`pilot.importChat({ entries: [{}] }, 10) !== null && pilot.importChat({ format: "sagebrush-chat-export", entries: [{ kind: "turn" }] }, 10) !== null && pilot.importChat({ format: "sagebrush-chat-export", entries: [], messages: { a: 1 } }, 10) !== null && pilot.chatStore.archives.length === 0`), "an import that isn't a chat export is refused");
  // (deleted history is gone from messages, search and export; trimming removes tool output from the chat itself)
  check(await ev(`(() => { const a = pilot.agents.find((x) => x.name === "docs-writer"); pilot.trimChat([a.id], pilot.now + 1, { tools: true, thinking: true }); const ex = pilot.exportChat(a.id); const toolsLeft = ex.entries.filter((e) => e.kind === "turn").flatMap((e) => Object.values(e.tools)).filter((t) => t.output && t.output !== "(output trimmed)").length; pilot.trimChat([a.id], pilot.now + 1, { tools: true, thinking: true, all: true }); const ex2 = pilot.exportChat(a.id); return toolsLeft === 0 && ex2.entries.length === 0 && ex2.messages.length === 0 && !pilot.messages.some((m) => m.to === "docs-writer" || m.from === "docs-writer"); })()`), "trimming and deleting change the chat itself: export, messages and search");

  // ---- the 70-agent scenario
  await open("/agents/hosts");
  await ev("pilot.scenario('sagebrush-dev'), true");
  check(await until("pilot.agents.length >= 70", 60000), "the 70-agent scenario starts its agents", await ev("pilot.agents.length"));
  await go({ view: "hosts" });
  check(await until("document.querySelectorAll('[data-region=agents] tr[data-go]').length === 15"), "the hosts page lists at most 15 agents, with a link to all");
  const t0 = Date.now(); await go({ view: "all" }); await until("document.querySelectorAll('table.agents.all tbody tr').length >= 70");
  check(Date.now() - t0 < 5000, "all agents draws in time", Date.now() - t0);

  check(errors.length === 0, "no page errors", errors);
} catch (e) { check(false, "threw: " + String(e?.stack ?? e).slice(0, 500)); }
finally { ws?.close(); if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.stop(true); rmSync(site, { recursive: true, force: true }); rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
