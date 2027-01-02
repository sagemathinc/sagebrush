// ci: web-runner order=531 runner=bun chrome
// The conversation pane in headless Chromium, on the stub backend (chat/try.ts): a turn streams in with its tool calls,
// a prompt is allowed once (signed), another allowed always (permissions widen, signed), a message from another agent
// shows who sent it and from where and takes a reply, a message written while the agent works is queued and then
// sent, and Stop is signed and shown as a receipt. `--serve` instead serves the page to look at.
//   CHROME=chromium bun web/agents/pilot/chat/test-chat.mjs [--serve]
import { spawn } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CHROME_START_MS, devtoolsPort, devtoolsTargets } from "../../../test-port.mjs";

const here = new URL(".", import.meta.url).pathname;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const J = JSON.stringify;
const site = mkdtempSync(join(tmpdir(), "pc-site-")), profile = mkdtempSync(join(tmpdir(), "pc-chrome-"));
const b = await Bun.build({ entrypoints: [join(here, "try.ts")], outdir: site, naming: "try.js", target: "browser", format: "esm" });
if (!b.success) { console.error(b.logs); process.exit(1); }
const agents = readFileSync(join(here, "..", "..", "index.html"), "utf8");
const style = agents.slice(agents.indexOf("<style>") + 7, agents.indexOf("</style>"));
const chatCss = style.split("\n").filter((l) => /^\s*(details\.tool|\.(user|turn|msg|tag|tool|out|diff|attention|att-|thinking|bubble|who|who-info|demo|meta|spinner|status|turn-error|avatar))\b/.test(l)).join("\n");
writeFileSync(join(site, "index.html"), `<!doctype html><meta charset="utf-8"><title>chat pane</title>
<style>:root{--bg:#f7f6f2;--line:#e2dfd6;--muted:#6b6458;--code:#f0eee8;--acc:#2f5d50}body{margin:0;font:14px/1.45 -apple-system,Segoe UI,Roboto,sans-serif;background:var(--bg)}
button{font:inherit;border:1px solid var(--line);background:#fff;border-radius:8px;padding:5px 12px;cursor:pointer}button.primary{background:var(--acc);color:#fff;border-color:var(--acc)}button.small{padding:3px 9px;font-size:13px}
textarea,select{font:inherit;border:1px solid var(--line);border-radius:8px;padding:5px 8px}
#bar{padding:8px 12px;display:flex;gap:10px;align-items:center;background:#fff;border-bottom:1px solid var(--line)}#pane{height:calc(100vh - 50px);display:flex;flex-direction:column;background:#fff;max-width:760px;margin:0 auto;border-left:1px solid var(--line);border-right:1px solid var(--line)}
${chatCss}</style><div id="bar">Agent <select id="agent"></select> Speed <select id="speed"><option value="1">1×</option><option value="5">5×</option><option value="20" selected>20×</option></select></div><div id="pane"></div><script type="module" src="/try.js"></script>`);
const files = { "/": "index.html", "/try.js": "try.js" };
const server = Bun.serve({ port: process.argv.includes("--serve") ? Number(process.env.PORT ?? 8791) : 0, hostname: "127.0.0.1", fetch: (req) => { const f = files[new URL(req.url).pathname]; return f ? new Response(Bun.file(join(site, f)), { headers: { "content-type": f.endsWith(".html") ? "text/html" : "text/javascript" } }) : new Response(null, { status: 404 }); } });
if (process.argv.includes("--serve")) { console.log(`chat pane: http://127.0.0.1:${server.port}/`); await new Promise(() => {}); }

let checks = 0; const fails = [];
const check = (ok, what, d) => { checks++; if (!ok) fails.push(what + (d === undefined ? "" : " " + J(d).slice(0, 300))); };
let chrome, ws;
try {
  chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=900,1100", "about:blank"], { stdio: "ignore", detached: true });
  // (the port once Chrome has written its whole line, then its targets once its listener answers: #13411)
  const port = await devtoolsPort(profile, CHROME_START_MS, { child: chrome });
  const targets = await devtoolsTargets(port);
  ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; setTimeout(() => no(new Error("socket")), 5000); });
  let n = 0; const pending = new Map(), errors = [];
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) pending.get(m.id)?.(m); if (m.method === "Runtime.exceptionThrown") errors.push(m.params.exceptionDetails?.exception?.description ?? m.params.exceptionDetails?.text); };
  const send = (method, params = {}, ms = 15000) => new Promise((ok, no) => { const id = ++n, t = setTimeout(() => { pending.delete(id); no(new Error("CDP timeout " + method)); }, ms); pending.set(id, (m) => { clearTimeout(t); pending.delete(id); ok(m.result ?? m.error); }); ws.send(J({ id, method, params })); });
  const ev = async (expression, ms = 15000) => { const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true }, ms); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 400)); return r.result?.value; };
  const until = async (expr, ms = 20000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(expr).catch(() => false)) return true; await sleep(100); } return false; };
  await send("Runtime.enable");
  await send("Page.navigate", { url: `http://127.0.0.1:${server.port}/` });
  check(await until("!!document.querySelector('.pc-stream')"), "the pane mounts");
  await ev("pilot.speed = 20");
  // (docs-writer: edits permission, so its command asks)
  check(await until("document.querySelectorAll('.pc-stream details.tool').length >= 2"), "a turn streams in with its tool calls");
  check(await until("!!document.querySelector('.pc-stream .attention.open [data-approve=\"1\"]')"), "its prompt offers Allow once");
  check(await ev("[...document.querySelectorAll('.pc-stream .attention.open button')].map(b => b.textContent).join('|')") === "Allow always|Allow once|Deny", "…Allow always, Allow once and Deny", await ev("[...document.querySelectorAll('.pc-stream .attention.open button')].map(b => b.textContent).join('|')"));
  await ev("document.querySelector('.pc-stream .attention.open [data-approve=\"1\"]').click()");
  check(await until("!!document.querySelector('.pc-sheet .pc-statement')"), "Allow once opens the signing sheet");
  const st = await ev("document.querySelector('.pc-statement').textContent");
  check(/^Allow once: Run git commit/.test(st) && /agent: docs-writer/.test(st) && /host: This computer/.test(st), "the sheet shows the exact statement", st);
  await ev("document.querySelector('.pc-go').click()");
  check(await until("!!document.querySelector('.pc-receipt.signed')"), "signed: a receipt in the thread");
  check(await until("document.querySelector('.pc-stream .attention.approved') !== null"), "…and the prompt allowed");
  check(await ev("pilot.audit.some(x => /^signed: Allow once/.test(x.action) && /sig /.test(x.detail))"), "…and the signature in the audit trail");
  check(await until("pilot.agents[0].status === 'idle'", 30000), "the turn finishes");
  // (a message written while it works is queued, then sent when the turn ends)
  await ev("(() => { const f = document.querySelector('.pc-compose'); f.pcSet('Also check the docs folder'); f.requestSubmit(); })()");
  await until("pilot.agents[0].status === 'working'");
  await ev("(() => { const f = document.querySelector('.pc-compose'); f.pcSet('And the changelog'); f.requestSubmit(); })()");
  check(await ev("document.querySelector('.pc-queue')?.textContent.includes('And the changelog')"), "written while it works: queued", await ev("document.querySelector('.pc-hint').textContent"));
  // (Allow always on the next prompt: permissions widen to trusted)
  check(await until("!!document.querySelector('.pc-stream .attention.open [data-approve=\"turn\"]')", 30000), "the next prompt");
  await ev("document.querySelector('.pc-stream .attention.open [data-approve=\"turn\"]').click()");
  await until("!!document.querySelector('.pc-go')");
  check(/permissions widen: may edit files, asks before commands → trusted/.test(await ev("document.querySelector('.pc-statement').textContent")), "Allow always says the permissions widen");
  await ev("document.querySelector('.pc-go').click()");
  check(await until("pilot.agents[0].permissions === 'trusted'"), "…and they do");
  check(await until("pilot.agents[0].thread.entries.some(e => e.kind === 'user' && e.text === 'And the changelog')", 30000), "the queued message is sent when the turn ends");
  // (a message from another agent: one line (who, its first line, when); a click shows all of it and where it went; the
  //  other agent's name opens that agent's chat)
  // At 20x even a short delay before the next CDP read can age the message by seconds.
  await ev("pilot.speed = 0");
  await ev("pilot.postMessage('test-fixer', 'docs-writer', 'I renamed parse() to parseList()\\n\\nPlease update the README example and the two snippets in docs/usage.md.')");
  check(await until("!!document.querySelector('.pc-msg.in')"), "a message from another agent is shown");
  const line = await ev("document.querySelector('.pc-msg.in .pc-line').textContent.replace(/\\s+/g, ' ').trim()");
  check(/test-fixer/.test(line) && /I renamed parse\(\) to parseList\(\) …/.test(line) && line.endsWith("just now") && !/docs\/usage/.test(line), "…as one line: who, the subject, when", line);
  check(await ev("!document.querySelector('.pc-msg.in .pc-reply') && !/Delivered|Recorded/.test(document.querySelector('.pc-msg.in').textContent)"), "…no Reply button, no delivery line");
  await ev("document.querySelector('.pc-msg.in .pc-subj').click()");
  check(await until("/docs\\/usage\\.md/.test(document.querySelector('.pc-msg.in .pc-msg-body')?.textContent ?? '') && /relay \\(across hosts\\)/.test(document.querySelector('.pc-msg.in .pc-meta').textContent)"), "a click shows the whole text, its route and ids");
  await ev("(() => { const m = pilot.messages.find(x => x.from === 'test-fixer'); m.state = 'queued'; m.waitReason = 'host_offline'; remount(); document.querySelector('.pc-msg.in .pc-subj').click(); })()");
  check(await until("/waiting: host offline/.test(document.querySelector('.pc-msg.in .pc-meta')?.textContent ?? '') && !!document.querySelector('.pc-msg.in .pc-state.q')"), "a backend's waiting state: a mark on the line, the reason inside");
  // (a quote token: an unverified chip in the subject line and in the body, its id intact through Markdown, never verified)
  await ev("(() => { const m = pilot.messages.find(x => x.from === 'test-fixer'); m.text = 'see quote:_abcdefghijklmnopqr_-A please\\nand quote:AbCdEfGhIjKlMnOpQrSt_- too'; remount(); document.querySelector('.pc-msg.in .pc-subj').click(); })()");
  check(await until("document.querySelector('.pc-msg.in .pc-subj .quote-ref')?.dataset.quote === '_abcdefghijklmnopqr_-A' && [...document.querySelectorAll('.pc-msg.in .pc-msg-body .quote-ref')].map(e => e.dataset.quote).join() === '_abcdefghijklmnopqr_-A,AbCdEfGhIjKlMnOpQrSt_-'"), "quote tokens: a chip in the subject and the body, ids intact");
  check(await ev("!document.querySelector('.pc-msg.in .pc-msg-body em') && !/verified quote|signed in, browser/.test(document.querySelector('.pc-msg.in').textContent)"), "…no Markdown emphasis out of an id, and never claimed verified");
  await ev("(() => { const m = pilot.messages.find(x => x.from === 'test-fixer'); delete m.state; delete m.waitReason; remount(); })()");
  await ev("window.__opened = null; window.addEventListener('pilot:open-agent', (e) => { window.__opened = e.detail.id; })");
  await ev("document.querySelector('.pc-msg.in .pc-who').click()");
  check(await ev("window.__opened === pilot.agents.find(a => a.name === 'test-fixer').id"), "the sender's name asks the shell to open that agent's chat");
  // (times: relative; a click shows them as clock times everywhere, and back)
  const rel = await ev("document.querySelector('.pc-msg.in time').textContent");
  await ev("document.querySelector('.pc-msg.in time').click()");
  check(await until(`document.querySelector('.pc-msg.in time').textContent !== ${JSON.stringify(rel)} && /\\d:\\d\\d/.test(document.querySelector('.pc-msg.in time').textContent)`), "a click on a time shows clock times", rel);
  await ev("document.querySelector('.pc-msg.in time').click()");
  check(await ev("document.querySelector('.pc-msg.in time').textContent === 'just now'"), "back to relative time for the new message");
  await ev("pilot.speed = 20");
  // (scrolled up while the agent writes: the pane keeps its place and offers New activity; at the bottom it follows)
  await ev("(() => { const f = document.querySelector('.pc-compose'); f.pcSet('One more pass over the docs'); f.requestSubmit(); })()");
  await until("pilot.agents[0].status === 'working'");
  await ev("document.querySelector('.pc-stream').scrollTop = 40");
  const tops = [];
  for (let i = 0; i < 12; i++) { await sleep(250); tops.push(await ev("document.querySelector('.pc-stream').scrollTop")); }
  check(tops.every((x) => x === 40), "scrolled up: the place kept while the turn streams", tops);
  check(await until("!document.querySelector('.pc-newer').hidden"), "…and New activity offered");
  await ev("document.querySelector('.pc-newer').click()");
  await sleep(1500);
  check(await ev("(() => { const s = document.querySelector('.pc-stream'); return s.scrollTop + s.clientHeight >= s.scrollHeight - 40; })()"), "at the bottom again: it follows");
  // (a long thread: the last 60 items drawn, "Show earlier" draws more above without moving what the reader sees)
  await ev("(() => { const b = pilot.agents[1]; for (let i = 0; i < 130; i++) b.thread.entries.push({ kind: 'user', id: 'bulk' + i, text: 'note ' + i, mode: 'note', time: pilot.now - (200 - i) * 1000 }); const s = document.getElementById('agent'); s.value = b.id; s.onchange(); })()");
  check(await until("document.querySelectorAll('.pc-stream .user').length <= 61 && !document.querySelector('.pc-more').hidden"), "a long thread: only its last items drawn, Show earlier offered", await ev("document.querySelectorAll('.pc-stream .user').length"));
  await ev("(() => { const s = document.querySelector('.pc-stream'); s.scrollTop = 0; })()");
  // (the first drawn item: where it is on screen before and after)
  const where = "(() => { const s = document.querySelector('.pc-stream'); const el = [...s.querySelectorAll('.user')].find(e => e.textContent.startsWith(window.__first)); return Math.round(el.getBoundingClientRect().top - s.getBoundingClientRect().top); })()";
  await ev("window.__first = document.querySelector('.pc-stream .user').textContent.split('Note')[0]");
  const y0 = await ev(where);
  await ev("document.querySelector('.pc-more').click()");
  await sleep(300);
  const y1 = await ev(where);
  check(await ev("document.querySelectorAll('.pc-stream .user').length > 61") && Math.abs(y1 - y0) <= 2, "Show earlier draws more above, the reader's place kept", { y0, y1 });
  await ev("(() => { const s = document.getElementById('agent'); s.value = pilot.agents[0].id; s.onchange(); })()");
  // (Pause, signed: the turn finishes, then it waits; what is written meanwhile is queued; Resume sends it)
  await until("pilot.agents[0].status === 'idle' || pilot.agents[0].status === 'working'", 30000);
  await ev("document.querySelector('[data-pc=\"pause\"]').click()");
  await until("!!document.querySelector('.pc-go')");
  await ev("document.querySelector('.pc-go').click()");
  check(await until("pilot.agents[0].status === 'paused'", 30000), "a signed Pause pauses it (after its turn)");
  await ev("(() => { const f = document.querySelector('.pc-compose'); f.pcSet('After the pause'); f.requestSubmit(); })()");
  check(await until("document.querySelector('.pc-queue')?.textContent.includes('After the pause') && /Paused/.test(document.querySelector('.pc-hint').textContent)"), "…what is written while paused is queued");
  check(await until("document.querySelector('[data-pc=\"pause\"]').textContent === 'Resume'"), "…and the button offers Resume");
  await ev("document.querySelector('[data-pc=\"pause\"]').click()");
  await until("!!document.querySelector('.pc-go')");
  await ev("document.querySelector('.pc-go').click()");
  check(await until("pilot.agents[0].thread.entries.some(e => e.kind === 'user' && e.text === 'After the pause')", 30000), "a signed Resume sends what was queued");
  // (Stop, signed; cancelling a sheet signs nothing)
  await ev("document.querySelector('[data-pc=\"stop\"]').click()");
  await until("!!document.querySelector('.pc-no')");
  await ev("document.querySelector('.pc-no').click()");
  check(await until("!!document.querySelector('.pc-receipt.declined')") && (await ev("pilot.agents[0].status")) !== "stopped", "Cancel signs nothing and does nothing");
  await ev("document.querySelector('[data-pc=\"stop\"]').click()");
  await until("!!document.querySelector('.pc-go')");
  await ev("document.querySelector('.pc-go').click()");
  check(await until("pilot.agents[0].status === 'stopped'"), "a signed Stop stops it");
  check(await until("document.querySelector('.pc-compose').hidden && /Stopped/.test(document.querySelector('.pc-hint').textContent)"), "…and the composer says why it's gone");
  // (switching agents and back keeps the receipts)
  await ev("(() => { const s = document.getElementById('agent'); s.value = pilot.agents[1].id; s.onchange(); s.value = pilot.agents[0].id; s.onchange(); })()");
  check(await until("document.querySelectorAll('.pc-receipt').length >= 4"), "receipts kept across a re-mount", await ev("document.querySelectorAll('.pc-receipt').length"));
  // (the Turns view: one item per turn, newest first, read when opened; j/k page, s stars, y archives, m marks unread)
  await ev("document.querySelector('[data-mode=turns]').click()");
  check(await until("document.querySelectorAll('.pc-reader .rd-item').length >= 2 && !document.querySelector('.pc-reader').hidden && document.querySelector('.pc-stream').hidden"), "Turns: an item per turn, instead of the log", await ev("document.querySelectorAll('.rd-item').length"));
  check(await ev("!!document.querySelector('.rd-item.sel') && !!document.querySelector('.rd-detail .turn') && !!document.querySelector('.rd-h').textContent"), "…the newest opens with its subject and turn");
  const key = (k) => ev(`document.dispatchEvent(new KeyboardEvent('keydown', { key: ${J(k)}, bubbles: true }))`);
  const selId = () => ev("document.querySelector('.rd-item.sel')?.dataset.rdId");
  const first = await selId(); await key("j"); const second = await selId();
  check(first && second && first !== second, "…j opens the older one", { first, second });
  check(await ev("document.querySelectorAll('.pc-reader [data-rd-view]').length === 2 && !!document.querySelector('[data-rd-view=all]') && !!document.querySelector('[data-rd-view=starred]')"), "…two views only: All and Starred (priority is a label, never a filter)");
  await ev("document.querySelector('.rd-detail').focus()"); await key("ArrowUp"); const up = await selId(); await key("ArrowDown"); const down = await selId();
  check(up === first && down === second, "…↑ and ↓ page like k and j, even with the open turn focused", { first, second, up, down });
  await key("s"); check(await until("!!document.querySelector('.rd-item.sel .rd-star')"), "…s stars it");
  await key("m"); check(await until("document.querySelector('.rd-item.sel').classList.contains('unread')"), "…m marks it unread, and it stays unread while open");
  await key("y"); check(await until(`!document.querySelector('[data-rd-id=${J(second)}]') && !!document.querySelector('.rd-item.sel')`), "…y archives it, and the next opens");
  await ev("document.querySelector('[data-rd-view=starred]').click()"); check(await until("document.querySelectorAll('.rd-item').length === 1"), "…Starred shows the starred one, archived or not");
  await ev("document.querySelector('[data-rd-view=all]').click()");
  await key("f"); const f0 = await selId(); await key("j");
  check(await until(`document.querySelector('.rd-full') && document.querySelector('.rd-item.sel')?.dataset.rdId !== ${J(f0)}`), "…f is full screen, and the keys still page there");
  await key("Escape"); check(await until("!document.querySelector('.rd-full')"), "…Esc leaves full screen");
  await ev("document.querySelector('[data-mode=log]').click()"); check(await until("!document.querySelector('.pc-stream').hidden && document.querySelector('.pc-reader').hidden"), "the chat log again, one click");
  // (questions: a bar and a card above the chat; the card kept while its set is unchanged; answered, the bar stays)
  await ev(`pilot.questions.ask(pilot.agents[0].id, "Which branch?", [{ id: "a", header: "Branch", text: "Where should it go?", kind: "single", options: [{ label: "main", recommended: true }, { label: "dev" }], other: false }])`);
  check(await until("!document.querySelector('.pc-qbar').hidden && /asks you 1 question/.test(document.querySelector('.pc-qbar').textContent) && !!document.querySelector('.pc-qpanel .qopt')"), "a question: the bar says so, and its card is above the chat");
  await ev("window.qcard = document.querySelector('.pc-qpanel').firstElementChild"); await sleep(400);
  check(await ev("document.querySelector('.pc-qpanel').firstElementChild === window.qcard"), "…its card is not redrawn while the set is unchanged (typing isn't interrupted)");
  await ev("document.querySelector('.pc-qpanel input[value=main]').click()");
  check(await until("!document.querySelector('.pc-qpanel [data-qsend]').disabled"), "…answered, Send is enabled");
  // (the agent is stopped here: not sent, the set still open, the answer kept; restarted, sent)
  await ev("document.querySelector('.pc-qpanel [data-qsend]').click()");
  check(await until("/Not sent: This agent is stopped/.test(document.querySelector('.pc-qbar').textContent) && pilot.questions.open(pilot.agents[0].id).length === 1 && !document.querySelector('.pc-qpanel [data-qsend]').disabled"), "…to a stopped agent: not sent, and the person is told why; the set stays open with the answer");
  await ev("pilot.agents[0].status = 'idle'; pilot.emit()");
  await ev("document.querySelector('.pc-qpanel [data-qsend]').click()");
  check(await until("/Answers sent/.test(document.querySelector('.pc-qbar').textContent) && pilot.agents[0].thread.entries.some((e) => e.kind === 'user' && /^Answers to .Which branch/.test(e.text) && /Branch: main/.test(e.text))"), "…sent: the agent is told the answer");
  check(await until("!document.querySelector('.pc-qbar').hidden && /answered/.test(document.querySelector('.pc-qbar').textContent)"), "…the bar stays for the answered card, so it can still be hidden");
  await ev("document.querySelector('.pc-qbar button').click()");
  check(await until("document.querySelector('.pc-qpanel').hidden"), "…and Hide hides it");
  await ev("document.querySelector('.pc-qbar button').click()");
  const shot = await send("Page.captureScreenshot", { format: "png" });
  if (shot?.data && process.env.SHOT) writeFileSync(process.env.SHOT, Buffer.from(shot.data, "base64"));
  check(errors.length === 0, "no page errors", errors);
} catch (e) { check(false, "threw: " + String(e?.stack ?? e).slice(0, 500)); }
finally { ws?.close(); if (chrome) try { process.kill(-chrome.pid, "SIGKILL"); } catch {} server.stop(true); rmSync(site, { recursive: true, force: true }); rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); }
console.log(fails.length ? `FAIL: ${fails.length} of ${checks}\n  ` + fails.join("\n  ") : `ok: ${checks} checks`);
process.exit(fails.length ? 1 : 0);
