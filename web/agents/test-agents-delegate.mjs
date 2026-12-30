// ci: web-runner-sync.1 order=30 runner=bun chrome
// ci: web-artifacts.2 order=20 runner=bun chrome env=AGENTS_LATEX=1
// Delegate on the Agents page (Pair and Delegate plan, UI-3), end to end in headless Chromium: the built page
// (SAGEBRUSH_AGENTS=1), served by web/serve.py, paired as a person pairs it (a ?pair= link, Connect, the grant dialog)
// with the stand-in Delegate host (test-delegate-host.mjs). What it shows: nothing of Delegate until the agent offers
// it; the switch on only after its confirmation, and the host told; the Tasks list with chips; a task's view (its
// thread, its proposal's card) in place of the chat, and back; the proposal view from the host, each file checked;
// its actions: a newer round in place, Ask for changes (the note kept per task, sent with the current versions, then
// the next round replacing it) and Close;
// Delegate… (the sheet: the composer's text, the documents, May run code) and Start; the switch off, with the running
// tasks closed first when ticked, Delegate… disabled while it turns off, then the host told. A proposal's .tex: its
// diff, and (AGENTS_LATEX=1, the LaTeX test build) the document rendered read only beside Before; without the LaTeX
// editor in this build, its diff only. A proposal's .md: its diff, and the text rendered by the page's own Markdown
// renderer (a remote picture click-to-load), As proposed and Before.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-delegate.mjs
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";
import { RUNS_FROM } from "./delegate.ts";
import { delegateHost } from "./test-delegate-host.mjs";
import { startHost } from "../../host/src/main.ts";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const hostUntil = async (f, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await sleep(25); } return false; };

let server;
const sitePort = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = `http://127.0.0.1:${sitePort}`;

// (an agent of 0.8.13 or later, which takes a note with Resume; and a session as sagebrush-agent gives one, 43
//  characters, so the page keeps it for a return: the #1622 rows)
// (it says that it runs a task's code, but it's an older one: not offered)
const H = delegateHost({ version: "0.8.13", features: ["delegate.1", "chat.resume", "delegate.run"], session: "S".repeat(43) });
const nb = JSON.stringify({ cells: [{ cell_type: "code", id: "c1", metadata: {}, source: ["1+1"], outputs: [] }], metadata: {}, nbformat: 4, nbformat_minor: 5 });
const A = await H.addTask({ title: "Factor the polynomial", base: { "work/a.ipynb": nb, "work/notes.txt": "one\n" }, proposal: { "work/a.ipynb": nb.replace("1+1", "2+2"), "work/notes.txt": "one\ntwo\n" } });
const B = await H.addTask({ title: "Plot it" });
H.emit(B.task, { type: "turn_started" });
H.emit(B.task, { type: "message_revised", message: "m1", revision: 1 });
H.emit(B.task, { type: "text_delta", message: "m1", revision: 1, text: "Plotting the first terms." });

const Br = await browser({ plain: true });
try {
  const P = await Br.tab();
  // (SHOTS=<dir>: a picture of the page at each step, for a person to look at)
  const shot = async (name) => { if (process.env.SHOTS) writeFileSync(join(process.env.SHOTS, name + ".png"), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  const ui = () => P.ev(`(() => { const q = (s) => document.querySelector(s); const vis = (s) => !!q(s) && !q(s).hidden && !!q(s).offsetParent; return { sw: vis('#delegate-switch') ? q('#delegate-switch').textContent : null, btn: vis('#delegate'), btnOff: q('#delegate')?.getAttribute('aria-disabled') ?? null, tasks: vis('#tasks') ? [...document.querySelectorAll('#tasks .task')].map((b) => b.querySelector('.t').textContent + ' · ' + b.querySelector('.chip').textContent) : null, view: vis('#task-view'), log: vis('#log'), dialogs: [...document.querySelectorAll('dialog[open]')].map((d) => d.querySelector('h3')?.textContent ?? d.className) }; })()`);

  const wantedKeys = () => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith('sb-delegate-wanted'))`);

  // ---- paired: the switch shown, off; nothing of the tasks
  await P.navigate(`${site}/agents/?ui=old&pair=123-456&port=${H.port}`);
  await P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect')`, 30000);
  ok((await ui()).sw === null && !(await ui()).btn, "before the grant: no Tasks switch, no Task…");
  await P.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect').click()`);
  await P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`, 30000);
  // (the Allow dialog asks for Delegate tasks too, for an agent that offers them; unticked while this browser hasn't chosen)
  const allowAsk = await P.ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1); const l = [...d.querySelectorAll('label')].find((l) => l.textContent === 'Tasks'); return l ? { ticked: l.querySelector('input').checked, note: l.nextElementSibling?.textContent ?? '' } : null; })()`);
  ok(allowAsk && !allowAsk.ticked && /work in the background on its own copy/.test(allowAsk.note) && /read every task of this agent installation/.test(allowAsk.note), "the Allow dialog: Delegate tasks, unticked (nothing chosen yet), with what it allows", allowAsk);
  await P.ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1); const all = [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith('Everything')).querySelector('input'); all.checked = true; all.dispatchEvent(new Event('change')); [...d.querySelectorAll('label')].filter((l) => l.textContent === 'Tasks').forEach((l) => { l.querySelector('input').checked = false; }); [...d.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click(); })()`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected'`);
  await P.until(`!!document.querySelector('#delegate-switch')?.offsetParent`);
  // (the grant reaches the host on its own message, which can come after the page shows the switch)
  await hostUntil(() => !!H.grant);
  let u = await ui();
  ok(u.sw === "Tasks: off" && u.btn && u.tasks === null && H.grant && !H.grant.delegate, "granted, an agent that offers Delegate: the switch shown, off; Delegate… shown; no tasks; the grant has no delegate", u);
  ok(H.got.filter((m) => m.method?.startsWith("tasks.")).length === 0, "nothing asked of the host's tasks while the switch is off");

  // ---- on: only after its confirmation
  await P.ev(`document.querySelector('#delegate-switch').click()`);
  await P.until(`!!document.querySelector('dialog.delegate-dlg[open]')`);
  await shot("1-switch-on");
  const onText = await P.ev(`document.querySelector('dialog.delegate-dlg[open]').textContent`);
  ok(/Allow tasks on this computer\?/.test(onText) && /read every existing task of this agent installation/.test(onText), "the switch's confirmation says what it allows", onText);
  await P.ev(`[...document.querySelectorAll('dialog.delegate-dlg[open] button')].find((b) => b.textContent === 'Cancel').click()`);
  await sleep(200);
  ok((await ui()).sw === "Tasks: off" && !H.grant.delegate, "Cancel: still off, nothing sent");
  await P.ev(`document.querySelector('#delegate-switch').click()`);
  await P.until(`!!document.querySelector('dialog.delegate-dlg[open]')`);
  await P.ev(`[...document.querySelectorAll('dialog.delegate-dlg[open] button')].find((b) => b.textContent === 'Turn on').click()`);
  await hostUntil(() => H.grant?.delegate === true);
  await P.until(`document.querySelectorAll('#tasks .task').length === 2`);
  u = await ui();
  ok(H.grant.delegate === true && u.sw === "Tasks: on", "Turn on: the host told (delegate: true), the switch on", u.sw);
  ok((await wantedKeys()).length === 0, "Turn on: no choice kept, under the agent's name or otherwise");
  await shot("2-tasks");
  ok(u.tasks?.join() === "Plot it · Working,Factor the polynomial · Proposal ready", "the Tasks list, newest first, each with its chip", u.tasks);

  // ---- a task's view: in place of the chat, its thread and its proposal's card; back to the chats
  // Blurring a multi-paragraph draft while pressing a task must not replace the button before mouse-up.
  await P.draft("First paragraph\n\nSecond paragraph");
  const at = await P.ev(`(() => {
    const r = document.querySelector('#tasks .task[data-task="${B.task}"]').getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  ok((await ui()).view, "the first click on a task opens it when a multi-paragraph draft loses focus");
  await P.until(`!!document.querySelector('#task-view .turn')`);
  u = await ui();
  const bText = await P.ev(`document.querySelector('#task-view').textContent`);
  ok(u.view && !u.log && /Plotting the first terms\./.test(bText), "a task opened: its view in place of the chat, its thread from the host", { u, bText: bText.slice(0, 200) });
  // (A1, #1546: with a task's view shown the composer's footer row isn't, so the agent's access is in the row above it,
  //  still in view; back in the chats it is the footer's icon again)
  const where = () => P.ev(`(() => { const b = document.querySelector('.sbag-bar'); return { above: !!b?.parentElement?.matches('.composer-wrap > [data-sbag-slot]'), footer: !!b?.parentElement?.matches('.composer .row > [data-sbag-footer]'), seen: !!b && b.getBoundingClientRect().width > 0 && b.offsetParent !== null }; })()`);
  await P.until(`!!document.querySelector('.sbag-bar')?.parentElement?.matches('.composer-wrap > [data-sbag-slot]')`, 5000).catch(() => {});
  const inTask = await where();
  ok(inTask.above && inTask.seen, "A1: a task's view shown: the agent's access is in the row above the composer, still in view", inTask);
  const tags = await P.ev(`[...document.querySelectorAll('#task-view .turn .demo')].map((e) => e.textContent)`);
  ok(tags.length > 0 && tags.every((t) => t === "on your computer"), "a task's turns are the agent's on this computer, never labelled demo", tags);
  H.emit(B.task, { type: "text_delta", message: "m1", revision: 1, text: " Done." });
  await P.until(`document.querySelector('#task-view').textContent.includes('first terms. Done.')`);
  ok(true, "the open task's next event (task.event) shown at once");
  await P.ev(`document.querySelector('#tasks .task[data-task="${A.task}"]').click()`);
  await P.until(`!!document.querySelector('#task-view .proposal-card')`);
  await shot("3-task");
  const card = await P.ev(`[...document.querySelectorAll('#task-view .proposal-card > span')].map((e) => e.textContent)`);
  ok(card[0] === `Proposal: 2 files changed · base ${A.base.slice(0, 7)} · proposal ${A.proposal.slice(0, 7)}` && card[1] === "Review and merge…", "a task with a proposal: its card, the files changed and both commits, and says it opens the review, where Merge is", card);
  await P.ev(`document.querySelector('#task-view .proposal-card').click()`);
  await P.until(`!!document.querySelector('dialog.proposal[open] .sbpv .file')`, 20000);
  const rows = await P.ev(`[...document.querySelectorAll('dialog.proposal[open] .sbpv .file')].map((r) => r.textContent.slice(0, 60))`);
  ok(rows.length === 2 && rows.some((r) => r.includes("work/notes.txt")) && rows.some((r) => r.includes("work/a.ipynb")), "the proposal view from the host (tasks.diff): its files", rows);
  const fileAsks = () => H.got.filter((m) => m.method === "tasks.file").map((m) => m.params.path + "@" + (m.params.commit === A.base ? "base" : m.params.commit === A.proposal ? "proposal" : "?"));
  await P.ev(`[...document.querySelectorAll('dialog.proposal[open] .sbpv .file')].find((r) => r.textContent.includes('work/notes.txt')).querySelector('.path').click()`);
  await P.until(`document.querySelector('dialog.proposal[open]').textContent.includes('two')`, 20000).catch(() => {});
  ok(fileAsks().includes("work/notes.txt@base") && fileAsks().includes("work/notes.txt@proposal") && (await P.ev(`document.querySelector('dialog.proposal[open]').textContent.includes('two')`)), "a file opened: both sides read (tasks.file, base and proposal), its diff shown", fileAsks());
  await shot("4-proposal");
  // (its actions: Merge, Ask for changes and Close, all on)
  const acts = await P.ev(`[...document.querySelectorAll('dialog.proposal[open] button[data-act]')].map((b) => [b.dataset.act, b.textContent, b.getAttribute('aria-disabled')])`);
  ok(JSON.stringify(acts) === JSON.stringify([["merge", "Merge", null], ["ask", "Ask for changes", null], ["close", "Close", null]]) && !/comes in the next update/.test(await P.ev(`document.querySelector('dialog.proposal[open]').textContent`)), "the proposal's actions: Merge, Ask for changes and Close, none said to come later", acts);
  // (a newer round of the task, while its proposal is open: it replaces the one shown, in place)
  const r2 = await H.propose(A.task, { "work/notes.txt": "one\ntwo\nthree\n" });
  await P.until(`document.querySelector('dialog.proposal[open] .sbpv h3')?.textContent === 'Proposal, round 2'`, 20000);
  const round2 = await P.ev(`({ status: document.querySelector('dialog.proposal[open] .proposal-actions [role=status]').textContent, files: [...document.querySelectorAll('dialog.proposal[open] .sbpv .file')].map((r) => r.querySelector('.path').textContent) })`);
  ok(/round 2/.test(round2.status) && round2.files.join() === "work/notes.txt" && H.got.some((m) => m.method === "tasks.diff" && m.params.commit === r2), "a new round while the proposal is open: it replaces the one shown, in the same dialog, said so", round2);
  // ---- Ask for changes (S3 P2): the note, with the person's current versions of the task's own files, to the same task
  await H.call("workspace.create", { path: "/work/notes.txt", content: { text: "alpha\n" } });
  const KEY = `sb-delegate-ask-v1:${A.task}`;
  const askBtn = `document.querySelector('dialog.proposal[open] button[data-act="ask"]')`;
  const block = `document.querySelector('dialog.proposal[open] .ask-slot .ask-block')`;
  await P.ev(`${askBtn}.click()`);
  await P.until(`!!${block} && !${block}.hidden`);
  const ask0 = await P.ev(`({ files: ${block}.querySelector('.ask-files').textContent, focused: document.activeElement?.id })`);
  ok(ask0.files === "When available, your current versions of these files go with your note: work/notes.txt. A file that can't be read here is left out, and the task uses its own copy of it." && ask0.focused === "delegate-note", "Ask for changes: its block under the actions, the note focused, naming the files whose current versions go with it", ask0);
  // (the unsent note kept per task: the dialog closed and the proposal opened again, it's still there)
  await P.ev(`(() => { const t = document.querySelector('dialog.proposal[open] #delegate-note'); t.value = 'Also number the lines.'; t.dispatchEvent(new Event('input')); })()`);
  ok((await P.ev(`localStorage.getItem(${JSON.stringify(KEY)})`)) === "Also number the lines.", "the unsent note is kept in this browser, per task");
  await P.ev(`document.querySelector('dialog.proposal[open] .x').click()`);
  await P.ev(`document.querySelector('#task-view .proposal-card').click()`);
  await P.until(`!!${askBtn} && !!document.querySelector('dialog.proposal[open] .sbpv .file')`, 20000);
  await P.ev(`${askBtn}.click()`);
  await P.until(`!!${block} && !${block}.hidden`);
  ok((await P.ev(`document.querySelector('dialog.proposal[open] #delegate-note').value`)) === "Also number the lines.", "the proposal opened again: the note is still there");
  // (an empty note: said so, nothing sent)
  await P.ev(`(() => { const t = document.querySelector('dialog.proposal[open] #delegate-note'); t.value = '   '; t.dispatchEvent(new Event('input')); ${block}.querySelector('button.primary').click(); })()`);
  await sleep(200);
  ok((await P.ev(`${block}.querySelector('.msg').textContent`)) === "Write what you'd like changed first" && !H.got.some((m) => m.method === "tasks.ask"), "an empty note: said so, nothing sent");
  // (the task moved on since the proposal was read (an event of its, the proposal still the latest): the agent answers
  //  stale; the page says so, reads the proposal again, and keeps the note to send again)
  H.emit(A.task, { type: "turn", event: { type: "turn_started" } });
  const diffs0 = H.got.filter((m) => m.method === "tasks.diff").length;
  await P.ev(`(() => { const t = document.querySelector('dialog.proposal[open] #delegate-note'); t.value = '  Also number the lines.\\n'; t.dispatchEvent(new Event('input')); ${block}.querySelector('button.primary').click(); })()`);
  const said = await P.until(`/moved on since you opened this/.test(document.querySelector('dialog.proposal[open] .proposal-actions [role=status]').textContent)`, 5000).then(() => true, () => false);
  const reread = await hostUntil(() => H.got.filter((m) => m.method === "tasks.diff").length > diffs0, 5000);
  // (and the page has the re-read: the view drawn again, its actions back under it)
  await P.until(`!!document.querySelector('dialog.proposal[open] .sbpv .file') && !!document.querySelector('dialog.proposal[open] .proposal-actions')?.isConnected`, 10000).catch(() => {});
  await sleep(100);
  const st = await P.ev(`({ said: ${JSON.stringify(said)}, reread: ${JSON.stringify(reread)}, note: document.querySelector('dialog.proposal[open] #delegate-note')?.value, ro: document.querySelector('dialog.proposal[open] #delegate-note')?.readOnly, send: ${block}.querySelector('button.primary').getAttribute('aria-disabled') })`);
  ok(st.said && st.reread && H.asks.length === 0 && st.note === "  Also number the lines.\n" && st.ro === false && st.send === null, "the task moved on since it was read: refused (stale), said so, the proposal read again, the note kept to send again", st);
  // (sent while held at the host: Close can't be pressed meanwhile)
  H.hold.add("tasks.ask");
  const seqShown = A.log.length;
  await P.ev(`${block}.querySelector('button.primary').click()`);
  await hostUntil(() => H.held.some((m) => m.method === "tasks.ask"));
  ok((await P.ev(`document.querySelector('dialog.proposal[open] button[data-act="close"]').getAttribute('aria-disabled')`)) === "true", "while Ask for changes is being sent: Close disabled");
  // (and the note can't be edited meanwhile: typing changes nothing, so nothing typed after Send is lost)
  const pend = await P.ev(`(() => { const t = document.querySelector('dialog.proposal[open] #delegate-note'); const before = t.value; t.focus(); document.execCommand('insertText', false, ' extra'); return { ro: t.readOnly, same: t.value === before, label: ${block}.querySelector('button.primary').textContent }; })()`);
  ok(pend.ro && pend.same && pend.label === "Sending…", "while it is being sent: the note is read only (typing changes nothing), Send says Sending…", pend);
  H.hold.clear();
  H.release();
  await hostUntil(() => H.asks.length === 1);
  const asked = H.asks[0], askSent = H.got.findLast((m) => m.method === "tasks.ask")?.params;
  ok(asked?.note === "Also number the lines." && askSent?.proposal === r2 && askSent?.seq === seqShown && JSON.stringify(asked.current) === JSON.stringify([{ path: "work/notes.txt", kind: "file", content: "alpha\n" }]), "Ask for changes sent: tasks.ask for the round shown, at the seq it was read at, the note trimmed, the current version of the task's file", { askSent, asked });
  await P.until(`${block}?.textContent.startsWith('Asked.') || !!document.querySelector('dialog.proposal[open] .ask-slot .asked')`);
  await P.until(`document.querySelector('#tasks .task[data-task="${A.task}"] .chip')?.textContent === 'Working'`);
  const after = await P.ev(`({ text: document.querySelector('dialog.proposal[open] .ask-slot').textContent, ask: ${askBtn}.getAttribute('aria-disabled'), close: document.querySelector('dialog.proposal[open] button[data-act="close"]').getAttribute('aria-disabled'), kept: localStorage.getItem(${JSON.stringify(KEY)}) })`);
  ok(/^Asked\. The task is working on round 3/.test(after.text) && after.ask === "true" && after.close === "true" && after.kept === null, "after it: \"Asked\", the chip back to Working, Ask and Close disabled while the task works, the kept note gone", after);
  // (round 3, from the agent: it replaces round 2 in the same dialog; the old round's Ask block goes)
  const r3 = await H.propose(A.task, { "work/notes.txt": "1 one\n2 two\n3 three\n" });
  await P.until(`document.querySelector('dialog.proposal[open] .sbpv h3')?.textContent === 'Proposal, round 3'`, 20000);
  const round3 = await P.ev(`({ slot: document.querySelector('dialog.proposal[open] .ask-slot').children.length, ask: ${askBtn}.getAttribute('aria-disabled') })`);
  ok(round3.slot === 0 && round3.ask === null, "round 3 replaces round 2 in the same dialog: the Ask block gone, Ask for changes offered again", round3);
  // (while an older note is still being sent, the proposal closed and opened again: every action stays off there,
  //  Ask for changes included, as the send is under way for the task, not for one dialog. A newer draft written
  //  meanwhile elsewhere (another tab of this browser, which keeps its own drafts in the same storage): the older
  //  send's success doesn't remove it, and it stays across the next round replacing this one)
  H.hold.add("tasks.ask");
  await P.ev(`${askBtn}.click()`);
  await P.until(`!!${block} && !${block}.hidden`);
  await P.ev(`(() => { const t = document.querySelector('dialog.proposal[open] #delegate-note'); t.value = 'Round 3 note'; t.dispatchEvent(new Event('input')); ${block}.querySelector('button.primary').click(); })()`);
  await hostUntil(() => H.held.some((m) => m.method === "tasks.ask"));
  await P.ev(`document.querySelector('dialog.proposal[open] .x').click()`);
  await P.ev(`document.querySelector('#task-view .proposal-card').click()`);
  await P.until(`!!${askBtn} && !!document.querySelector('dialog.proposal[open] .sbpv .file')`, 20000);
  await sleep(300);
  const reopened = await P.ev(`[...document.querySelectorAll('dialog.proposal[open] button[data-act]')].map((b) => b.getAttribute('aria-disabled'))`);
  await P.ev(`${askBtn}.click()`);
  await sleep(200);
  ok(reopened.every((a) => a === "true") && !(await P.ev(`!!${block}`)), "the proposal opened again while the note is sent: Merge, Ask for changes and Close all off, Ask opens nothing", reopened);
  await P.ev(`localStorage.setItem(${JSON.stringify(KEY)}, "A newer draft")`);
  H.hold.clear();
  H.release();
  await hostUntil(() => H.asks.length === 2);
  await P.until(`document.querySelector('#tasks .task[data-task="${A.task}"] .chip')?.textContent === 'Working'`);
  await sleep(300);
  ok(H.asks[1]?.note === "Round 3 note" && (await P.ev(`localStorage.getItem(${JSON.stringify(KEY)})`)) === "A newer draft", "a newer draft, written elsewhere while the older note was being sent: the older send's success leaves it kept", { sent: H.asks[1]?.note, kept: await P.ev(`localStorage.getItem(${JSON.stringify(KEY)})`) });
  const r4 = await H.propose(A.task, { "work/notes.txt": "1 one\n2 two\n3 three\n4 four\n" });
  await P.until(`document.querySelector('dialog.proposal[open] .sbpv h3')?.textContent === 'Proposal, round 4'`, 20000);
  await P.ev(`${askBtn}.click()`);
  await P.until(`!!${block} && !${block}.hidden`);
  ok((await P.ev(`document.querySelector('dialog.proposal[open] #delegate-note').value`)) === "A newer draft", "round 4 replaces round 3: the newer draft is still there for it");
  // (Close: asked first, then the task closed at the host with the proposal shown and its seq; the dialog goes)
  await P.ev(`document.querySelector('dialog.proposal[open] button[data-act="close"]').click()`);
  await P.until(`[...document.querySelectorAll('dialog.delegate-dlg[open] h3')].some((h) => h.textContent === 'Close this proposal?')`);
  ok(!H.got.some((m) => m.method === "tasks.close"), "Close asks first: nothing sent yet");
  await P.ev(`[...document.querySelectorAll('dialog.delegate-dlg[open] button')].find((b) => b.textContent === 'Close the task').click()`);
  await hostUntil(() => H.tasks.get(A.task).status === "closed");
  const closeSent = H.got.find((m) => m.method === "tasks.close")?.params;
  ok(closeSent?.proposal === r4 && closeSent?.seq === A.log.length - 1, "Close: tasks.close for the round shown, at the seq it was read at", { closeSent, log: A.log.length });
  await P.until(`!document.querySelector('dialog.proposal[open]') && document.querySelector('#tasks .task[data-task="${A.task}"] .chip')?.textContent === 'Closed'`);
  ok(true, "closed: the dialog goes, and the task's chip says Closed");
  ok(await P.ev(`document.querySelector('#task-view .proposal-card .done.closed')?.textContent === 'Closed: not used' && !document.querySelector('#task-view .proposal-card .cta')`), "closed card: Closed: not used, no review action");
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  u = await ui();
  ok(!u.view && u.log, "Back to chats: the chat shown again", u);
  await P.until(`!!document.querySelector('.sbag-bar')?.parentElement?.matches('.composer .row > [data-sbag-footer]')`, 5000).catch(() => {});
  const back = await where();
  ok(back.footer && back.seen, "A1: back in the chats: the access is the composer footer's icon again", back);

  // ---- a proposal's .tex: its diff, and the document rendered (the LaTeX page module's read-only preview), As proposed
  //  and Before; in a build without the LaTeX editor, its diff only
  const TEX0 = "\\documentclass{article}\n\\begin{document}\n\\section{Introduction}\nHello.\n\\end{document}\n";
  const C = await H.addTask({ title: "Add a results section", status: "proposal", base: { "work/paper.tex": TEX0 }, proposal: { "work/paper.tex": TEX0.replace("\\end{document}", "\\section{Results}\nIt works.\n\\end{document}") } });
  await P.until(`!!document.querySelector('#tasks .task[data-task="${C.task}"]')`);
  await P.ev(`document.querySelector('#tasks .task[data-task="${C.task}"]').click()`);
  await P.until(`!!document.querySelector('#task-view .proposal-card')`);
  await P.ev(`document.querySelector('#task-view .proposal-card').click()`);
  await P.until(`!!document.querySelector('dialog.proposal[open] .sbpv pre.diff')`, 20000);
  // (whether this web/dist has the LaTeX editor, the build's own answer: it is on wherever it is built (no host list,
  //  #18147), so a default build renders the document too; AGENTS_LATEX=1 insists that it has it)
  const latexHere = existsSync(join(here, "..", "dist", "sagebrush-latex.js"));
  if (process.env.AGENTS_LATEX === "1" && !latexHere) throw new Error("AGENTS_LATEX=1 but this web/dist has no sagebrush-latex.js");
  if (latexHere) {
    // (P.until only waits (it resolves to the time it took, 0 when already true): each check reads the page itself)
    const texShown = () => P.ev(`document.querySelector('dialog.proposal[open] .tex-rendered .tex-preview')?.textContent ?? ''`);
    await P.until(`/Results/.test(document.querySelector('dialog.proposal[open] .tex-rendered .tex-preview')?.textContent ?? '')`, 60000).catch(() => {});
    const drawn = /Results/.test(await texShown());
    await shot("4b-proposal-tex");
    const tv = await P.ev(`(() => { const r = document.querySelector('dialog.proposal[open] .tex-rendered'); const run = r?.querySelector('.tex-run'); return { buttons: [...r.querySelectorAll(':scope > p button')].map((b) => b.textContent + ":" + b.getAttribute('aria-pressed')), plus: [...document.querySelectorAll('dialog.proposal[open] .l\\\\+')].map((x) => x.textContent), run: !!run && !run.hidden && !!run.offsetParent, typing: [...r.querySelectorAll('textarea')].filter((t) => !t.readOnly && t.offsetParent).length }; })()`);
    ok(drawn && tv.plus.includes("+ \\section{Results}") && JSON.stringify(tv.buttons) === JSON.stringify(["As proposed:true", "Before:false"]), "a proposal's .tex: its line diff, and the document as proposed rendered under it (its new section), Before offered", { drawn, tv });
    ok(!tv.run && tv.typing === 0, "the rendered document is read only: no Run, nothing to type in", tv);
    await P.ev(`[...document.querySelectorAll('dialog.proposal[open] .tex-rendered button')].find((b) => b.textContent === 'Before').click()`);
    await P.until(`(() => { const t = document.querySelector('dialog.proposal[open] .tex-rendered .tex-preview')?.textContent ?? ''; return /Introduction/.test(t) && !/Results/.test(t); })()`, 60000).catch(() => {});
    const beforeText = await texShown();
    ok(/Introduction/.test(beforeText) && !/Results/.test(beforeText), "Before: the document as it was rendered in its place (no Results section)", beforeText.slice(0, 200));
  } else {
    await sleep(500);
    ok(await P.ev(`!document.querySelector('dialog.proposal[open] .tex-rendered') && !document.querySelector('dialog.proposal[open] .file .msg')`), "a proposal's .tex in a build without the LaTeX editor: its diff only, nothing said");
  }
  await P.ev(`document.querySelector('dialog.proposal[open] .x').click()`);
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);

  // ---- a proposal's .md: its diff, and the text rendered by this page's own Markdown renderer (the chat's: a remote
  //  picture is click-to-load, never fetched), As proposed and Before
  const MD0 = "# Notes\n\nOld text.\n";
  const M = await H.addTask({ title: "Write up the results", status: "proposal", base: { "work/notes.md": MD0 }, proposal: { "work/notes.md": "# Results\n\nIt **works**.\n\n![plot](https://example.com/plot.png)\n" } });
  await P.until(`!!document.querySelector('#tasks .task[data-task="${M.task}"]')`);
  await P.ev(`document.querySelector('#tasks .task[data-task="${M.task}"]').click()`);
  await P.until(`!!document.querySelector('#task-view .proposal-card')`);
  await P.ev(`document.querySelector('#task-view .proposal-card').click()`);
  // (P.until gives the time it waited, 0 when already true: the verdict is the page's, read below)
  await P.until(`document.querySelector('dialog.proposal[open] .md-rendered h1')?.textContent === 'Results'`, 20000).catch(() => {});
  const mdDrawn = await P.ev(`document.querySelector('dialog.proposal[open] .md-rendered h1')?.textContent === 'Results'`);
  await shot("4c-proposal-md");
  const mv = await P.ev(`(() => { const r = document.querySelector('dialog.proposal[open] .md-rendered'); return { buttons: [...r.querySelectorAll(':scope > p button')].map((b) => b.textContent + ":" + b.getAttribute('aria-pressed')), strong: r.querySelector(':scope > div strong')?.textContent ?? null, remote: [...r.querySelectorAll('img')].filter((i) => /example\\.com/.test(i.getAttribute('src') ?? '')).length, plus: [...document.querySelectorAll('dialog.proposal[open] .l\\\\+')].map((x) => x.textContent) }; })()`);
  ok(mdDrawn && mv.strong === "works" && mv.plus.includes("+ # Results") && JSON.stringify(mv.buttons) === JSON.stringify(["As proposed:true", "Before:false"]), "a proposal's .md: its line diff, and under it the text as proposed, rendered by the page's Markdown renderer (heading, bold), Before offered", { mdDrawn, mv });
  ok(mv.remote === 0, "a remote picture in the proposed Markdown isn't fetched (the chat's click-to-load)", mv);
  await P.ev(`[...document.querySelectorAll('dialog.proposal[open] .md-rendered button')].find((b) => b.textContent === 'Before').click()`);
  await P.until(`document.querySelector('dialog.proposal[open] .md-rendered h1')?.textContent === 'Notes'`, 10000).catch(() => {});
  const mb = await P.ev(`(() => { const r = document.querySelector('dialog.proposal[open] .md-rendered'); return { h1: [...r.querySelectorAll(':scope > div h1')].map((x) => x.textContent), buttons: [...r.querySelectorAll(':scope > p button')].map((b) => b.textContent + ":" + b.getAttribute('aria-pressed')) }; })()`);
  ok(JSON.stringify(mb.h1) === JSON.stringify(["Notes"]) && JSON.stringify(mb.buttons) === JSON.stringify(["As proposed:false", "Before:true"]), "Before: the text as it was, rendered in its place", mb);
  await P.ev(`document.querySelector('dialog.proposal[open] .x').click()`);
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);

  // ---- Task…: the task is the message box's text (William, Dec 10 2026); off while it's empty; a dialog with no
  //      editor says what will happen, with the documents and, folded, the options; Run in background
  await H.call("workspace.create", { path: "/work/notes.txt", content: { text: "alpha\n" } });
  const available = async (enabled) => P.ev(`(() => {
    const b = document.querySelector('#delegate');
    return !b.hidden && b.getAttribute('aria-disabled') === ${enabled ? "null" : "'true'"} &&
      (b.title === "Type the task in the message box first") === ${!enabled};
  })()`);
  await P.ev(`document.querySelector('#note').click()`);
  await P.draft("Draft for first chat");
  ok(await available(true), "Task enabled while typing");
  await P.ev(`document.querySelector('#new').click()`);
  await P.until(`document.querySelectorAll('#threads .thread').length === 2`);
  ok((await P.composer()) === "" && await available(false), "new chat: Task immediately disabled with the empty draft hint");
  await P.draft("   ");
  ok(await available(false), "whitespace keeps Task disabled");
  await P.ev(`document.querySelector('#threads .thread:not(.on)').click()`);
  // (an empty new chat may leave the list once left)
  await P.until(`document.querySelector('#threads .thread.on')?.textContent.includes('First paragraph')`);
  ok((await P.composer()) === "Draft for first chat" && await available(true), "restored draft: Task enabled and hint updated without hover or focus");
  await P.ev(`document.querySelector('#note').click()`);
  ok((await P.composer()) === "" && await available(false), "Note clears the composer and disables Task immediately");
  await P.ev(`document.querySelector('#delegate').click()`);
  await sleep(200);
  ok((await P.ev(`document.querySelector('#delegate').textContent`)) === "Task…" && !(await P.ev(`!!document.querySelector('dialog.sheet[open]')`)) && /Type the task in the message box first/.test(await P.ev(`document.body.textContent`)), "Task… with an empty message box: no dialog, says to type the task first");
  await P.draft("    Tidy these notes\nand number the sections.");
  await P.ev(`document.querySelector('#delegate').click()`);
  await P.until(`!!document.querySelector('dialog.sheet[open]')`);
  await shot("5-sheet");
  const buttons = await P.ev(`[...document.querySelectorAll('dialog.sheet[open] menu button')].map((b) => getComputedStyle(b).borderRadius + ' ' + getComputedStyle(b).borderStyle)`);
  ok(buttons.join() === "8px solid,8px solid", "the dialog's buttons: the page's own look", buttons);
  const sheet = await P.ev(`(() => { const d = document.querySelector('dialog.sheet[open]'), r = d.querySelector('#delegate-run'); return { editors: d.querySelectorAll('textarea').length, title: d.querySelector('h3').textContent, about: d.querySelector('.about').textContent, task: d.querySelector('#delegate-task').textContent, folded: !d.querySelector('details.options').open, runOff: r.disabled && !r.checked, runNote: r.closest('.field').querySelector('small').textContent, threadRuns: !!document.querySelector('.sbag-bar .chip')?.title.includes('may run code'), where: d.textContent.includes('This computer'), submit: d.querySelector('button[type=submit]').textContent }; })()`);
  ok(sheet.editors === 0 && sheet.title === "Run this as a task?" && /in the background/.test(sheet.about) && /Your files don't change until you merge/.test(sheet.about) && sheet.task === "    Tidy these notes\nand number the sections." && sheet.submit === "Run in background", "the dialog: no editor, says it runs in the background and comes back as a proposal, shows the whole task; Run in background", sheet);
  ok(sheet.folded && sheet.where && sheet.threadRuns && sheet.runOff && sheet.runNote === "Running code in a task needs the newest agent. Stop yours where it runs, then start it again with the newest command.", "the options folded: Where (this computer) and May run code, off and disabled for an older agent, with how to update it", sheet);
  ok((await P.ev(`!document.querySelector('dialog.sheet[open] .runs-here') && !document.querySelector('dialog.sheet[open]').textContent.includes('It may run code')`)), "an agent that can't run a task's code: nothing says it may");
  await P.ev(`document.querySelector('dialog.sheet[open] button[type=submit]').click()`);
  await sleep(200);
  ok(/No documents/.test(await P.ev(`document.querySelector('dialog.sheet[open] .msg').textContent`)) && !H.got.some((m) => m.method === "tasks.start"), "Run with no documents: says so, nothing sent");
  // (a document that isn't in the workspace: said so, with what to do, nothing sent)
  await P.ev(`(() => { const i = document.querySelector('#delegate-add'); i.value = 'work/absent.md'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); document.querySelector('dialog.sheet[open] button[type=submit]').click(); })()`);
  await P.until(`/isn't in this workspace yet/.test(document.querySelector('dialog.sheet[open] .msg')?.textContent ?? '')`, 5000).catch(() => {});
  const absent = await P.ev(`document.querySelector('dialog.sheet[open] .msg').textContent`);
  ok(absent === "work/absent.md isn't in this workspace yet: create it first (Files…), or choose a file that's there." && !H.got.some((m) => m.method === "tasks.start"), "Run with a document that isn't in the workspace: said so, with what to do; nothing sent", absent);
  await P.ev(`[...document.querySelectorAll('dialog.sheet[open] .docs li')].find((l) => l.dataset.path === 'work/absent.md').querySelector('button').click()`);
  await P.ev(`(() => { const i = document.querySelector('#delegate-add'); i.value = 'work/notes.txt'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); document.querySelector('dialog.sheet[open] button[type=submit]').click(); })()`);
  await hostUntil(() => H.got.some((m) => m.method === "tasks.start"));
  const start = H.got.find((m) => m.method === "tasks.start")?.params;
  ok(start && start.title === "Tidy these notes" && start.prompt === "    Tidy these notes\nand number the sections." && start.target === "local" && start.run === false && start.docs.length === 1 && start.docs[0].path === "work/notes.txt" && start.docs[0].kind === "file" && start.docs[0].content === "alpha\n", "Run in background: tasks.start with the message box's text as the task, its first line as the title, its document's text from the workspace, target local, May run code off", start);
  await P.until(`!document.querySelector('dialog.sheet[open]') && !!document.querySelector('#task-view')?.offsetParent`);
  ok((await P.ev(`document.querySelector('#task-view h2').textContent`)) === "Tidy these notes" && (await P.composer()) === "", "started: the new task's view shown, the composer emptied");
  const askedNow = () => P.ev(`[...document.querySelectorAll('#task-view > .asked, #task-view > .turn')].map((e) => e.matches('.asked') ? e.textContent : 'TURN')`);
  ok(JSON.stringify(await askedNow()) === JSON.stringify(["    Tidy these notes\nand number the sections."]), "started: the whole request in the task's view, as typed", await askedNow());
  // (its buttons are the page's, in the column with the rest)
  const look = await P.ev(`(() => { const b = document.querySelector('#delegate-steer'), s = getComputedStyle(b), x = (e) => Math.round(e.getBoundingClientRect().x); return { radius: s.borderRadius, border: s.borderStyle, x: x(b), head: x(document.querySelector('#task-view .task-head')) }; })()`);
  ok(look.radius === "8px" && look.border === "solid" && look.x === look.head, "a working task's button: the page's own look, in line with the heading", look);

  // ---- Stop and tell Claude… (a working task): Stop, then Resume with the person's note (tasks.stop, tasks.resume
  //      {task, note}); an empty note is said and nothing sent; an agent that refuses notes (before 0.8.13) is said so,
  //      and the stopped task is resumed plainly
  const tid = start.task ?? [...H.tasks.values()].find((t) => t.title === "Tidy these notes")?.task;
  const steerUi = () => P.ev(`(() => { const q = (s) => document.querySelector(s); const shown = (s) => !!q(s) && !q(s).hidden && !!q(s).offsetParent; return { stop: shown('#delegate-steer'), resume: shown('#delegate-resume'), resumeNote: shown('#delegate-resume-note'), form: shown('#task-view .steer-form'), send: q('#task-view .steer-form .primary')?.textContent ?? null, msg: q('#task-view .steer .msg')?.textContent ?? '', chip: q('#task-view .task-head .chip')?.textContent ?? null }; })()`);
  let sv = await steerUi();
  ok(sv.stop && !sv.resume && !sv.form && sv.chip === "Working", "a working task: Stop and tell Claude… offered", sv);
  await P.ev(`document.querySelector('#delegate-steer').click()`);
  sv = await steerUi();
  ok(sv.form && sv.send === "Stop and send" && !sv.stop, "Stop and tell Claude…: the note box, its button Stop and send", sv);
  const s0 = H.got.length;
  await P.ev(`document.querySelector('#task-view .steer-form .primary').click()`);
  await sleep(200);
  sv = await steerUi();
  ok(/Write what you'd like changed first/.test(sv.msg) && !H.got.slice(s0).some((m) => m.method === "tasks.stop" || m.method === "tasks.resume"), "an empty note: said, and nothing sent (the task isn't stopped)", sv);
  // (typed, then the view drawn again by the task's own events: what is typed stays)
  await P.ev(`(() => { const t = document.querySelector('#delegate-steer-note'); t.value = 'Use the second dataset instead.'; t.dispatchEvent(new Event('input')); })()`);
  H.emit(tid, { type: "turn_started" });
  await sleep(300);
  ok((await P.ev(`document.querySelector('#delegate-steer-note')?.value`)) === "Use the second dataset instead.", "what is typed in the note stays while the task's view is drawn again");
  await P.ev(`document.querySelector('#task-view .steer-form .primary').click()`);
  await hostUntil(() => H.resumes.length === 1);
  await P.until(`document.querySelector('#task-view .task-head .chip')?.textContent === 'Working' && document.querySelector('#task-view .steer-form').hidden`, 10000).catch(() => {});
  const sOrder = H.got.slice(s0).filter((m) => m.method === "tasks.stop" || m.method === "tasks.resume").map((m) => m.method + (m.params.note !== undefined ? ":" + m.params.note : ""));
  ok(JSON.stringify(sOrder) === JSON.stringify(["tasks.stop", "tasks.resume:Use the second dataset instead."]) && H.resumes[0].note === "Use the second dataset instead.", "Stop and send: the task stopped, then resumed with the note as typed; working again, the box closed", { order: sOrder, sv: await steerUi() });
  H.emit(tid, { type: "turn_started" });
  await P.until(`document.querySelectorAll('#task-view > .turn').length === 2`, 5000).catch(() => {});
  ok(JSON.stringify(await askedNow()) === JSON.stringify(["    Tidy these notes\nand number the sections.", "TURN", "Use the second dataset instead.", "TURN"]), "the note sent is in the task's view too, after the turn it stopped", await askedNow());
  await shot("3b-asked");
  // (an agent before 0.8.13: the note refused, said, and the task, stopped, resumed without it)
  H.noNotes = true;
  await P.ev(`document.querySelector('#delegate-steer').click()`);
  await P.ev(`(() => { const t = document.querySelector('#delegate-steer-note'); t.value = 'One more thing.'; })()`);
  await P.ev(`document.querySelector('#task-view .steer-form .primary').click()`);
  await P.until(`/sagebrush-agent 0.8.13 or later/.test(document.querySelector('#task-view .steer .msg')?.textContent ?? '')`, 10000).catch(() => {});
  sv = await steerUi();
  ok(/needs sagebrush-agent 0.8.13 or later/.test(sv.msg) && sv.chip === "Stopped" && H.resumes.length === 1, "an agent that refuses notes: said so plainly; the task stays stopped (its chip says Stopped), nothing resumed", sv);
  await P.ev(`document.querySelector('#task-view .steer-form button:not(.primary)').click()`);
  sv = await steerUi();
  ok(sv.resume && !sv.form, "the stopped task: Resume offered", sv);
  await P.ev(`document.querySelector('#delegate-resume').click()`);
  await hostUntil(() => H.resumes.length === 2);
  await P.until(`document.querySelector('#task-view .task-head .chip')?.textContent === 'Working'`, 10000).catch(() => {});
  ok(H.resumes[1].note === undefined && (await steerUi()).chip === "Working", "Resume: tasks.resume without a note; working again", H.resumes[1]);
  H.noNotes = false;
  // (the same before the task's earlier turns have been read: the note is still after the turn it stopped)
  {
    const F = await H.addTask({ title: "Read slowly" });
    H.emit(F.task, { type: "turn_started" });
    H.emit(F.task, { type: "message_revised", message: "f1", revision: 1 });
    H.emit(F.task, { type: "text_delta", message: "f1", revision: 1, text: "Using A." });
    await P.until(`!!document.querySelector('#tasks .task[data-task="${F.task}"]')`, 10000);
    H.hold.add("tasks.get");
    await P.ev(`document.querySelector('#tasks .task[data-task="${F.task}"]').click()`);
    await P.until(`document.querySelector('#task-view h2')?.textContent === 'Read slowly' && !document.querySelector('#delegate-steer').hidden`, 5000);
    const unread = await askedNow(), nr = H.resumes.length;
    await P.ev(`document.querySelector('#delegate-steer').click()`);
    await P.ev(`(() => { const t = document.querySelector('#delegate-steer-note'); t.value = 'Use B instead.'; t.dispatchEvent(new Event('input')); document.querySelector('#task-view .steer-form .primary').click(); })()`);
    await hostUntil(() => H.resumes.length === nr + 1);
    await P.until(`!!document.querySelector('#task-view > .asked')`, 5000);
    H.hold.clear();
    H.release();
    H.emit(F.task, { type: "turn_started" });
    await P.until(`document.querySelectorAll('#task-view > .turn').length === 2`, 5000).catch(() => {});
    ok(unread.length === 0 && (await askedNow()).join("|") === "TURN|Use B instead.|TURN", "a note sent before the task's history was read: after the turn it stopped, before the next", { unread, now: await askedNow() });
    H.emit(F.task, { type: "turn_finished", outcome: "completed" });
    H.emit(F.task, { type: "task_status", status: "interrupted", reason: "stopped by the person", code: "stopped" });
    await P.until(`document.querySelector('#task-view .task-head .chip')?.textContent !== 'Working'`, 5000);
    await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  }

  // (a task that may run code, begun before, on this older agent: a note to it is refused before the task is stopped)
  {
    const C = await H.addTask({ title: "Runs code", run: true }), n = H.got.length;
    await P.until(`!!document.querySelector('#tasks .task[data-task="${C.task}"]')`, 10000);
    await P.ev(`document.querySelector('#tasks .task[data-task="${C.task}"]').click()`);
    await P.until(`document.querySelector('#task-view h2')?.textContent === 'Runs code' && !document.querySelector('#delegate-steer').hidden`, 5000);
    await P.ev(`document.querySelector('#delegate-steer').click()`);
    await P.ev(`(() => { const t = document.querySelector('#delegate-steer-note'); t.value = 'Use C instead.'; t.dispatchEvent(new Event('input')); document.querySelector('#task-view .steer-form .primary').click(); })()`);
    await P.until(`!!document.querySelector('#task-view .steer .msg')?.textContent`, 5000).catch(() => {});
    const said = await steerUi(), kept = await P.ev(`document.querySelector('#delegate-steer-note').value`);
    ok(said.msg === "Running code in a task needs the newest agent." && said.chip === "Working" && kept === "Use C instead." && !H.got.slice(n).some((m) => m.method === "tasks.stop" || m.method === "tasks.resume"), "a note to a task that may run code, on an older agent: refused in words, the task not stopped, the note kept", { said, kept });
    H.emit(C.task, { type: "task_status", status: "interrupted", reason: "stopped by the person", code: "stopped" });
    await P.until(`document.querySelector('#task-view .task-head .chip')?.textContent !== 'Working'`, 5000);
    await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  }

  // ---- #1621: a task the agent left interrupted says why on its chip (its code), never "Interrupted" unless it was,
  //      its reason a quiet line; a turn that ended with an error shows Claude's own words as a message, and only the
  //      agent's error line as the error (sagebrush-agent's is_error turn, as 0.8.14 sends it)
  {
    const E = await H.addTask({ title: "More facts about E" });
    H.emit(E.task, { type: "turn_started" });
    H.emit(E.task, { type: "message_revised", message: "e1", revision: 1 });
    H.emit(E.task, { type: "text_delta", message: "e1", revision: 1, text: "I've added a section, More facts about E." });
    H.emit(E.task, { type: "turn_error", code: "is_error", message: "Claude ended the turn with an error" });
    H.emit(E.task, { type: "turn_finished", outcome: "error", code: "is_error" });
    H.emit(E.task, { type: "task_status", status: "interrupted", reason: "the agent's turn ended with an error, without a proposal", code: "failed" });
    await P.until(`!!document.querySelector('#tasks .task[data-task="${E.task}"]')`, 10000).catch(async (e) => { throw new Error(e.message + " the list: " + JSON.stringify(await P.ev(`({ sw: document.querySelector('#delegate-switch')?.textContent, tasks: [...document.querySelectorAll('#tasks .task')].map((b) => (b.dataset.task ?? '').slice(0, 6) + ':' + b.textContent) })`)) + " host lists: " + H.got.filter((m) => m.method === "tasks.list").length + " tasks: " + H.tasks.size); });
    const listChip = await P.ev(`document.querySelector('#tasks .task[data-task="${E.task}"] .chip').textContent`);
    await P.ev(`document.querySelector('#tasks .task[data-task="${E.task}"]').click()`);
    await P.until(`!!document.querySelector('#task-view .turn') && document.querySelector('#task-view h2')?.textContent === 'More facts about E'`, 10000);
    const v = await P.ev(`(() => { const q = (s) => document.querySelector(s); const err = q('#task-view .turn .turn-error'); return { chip: q('#task-view .task-head .chip')?.textContent, reason: q('#task-view .reason')?.textContent, reasonRed: !!q('#task-view .reason') && getComputedStyle(q('#task-view .reason')).color === getComputedStyle(err ?? q('#task-view .reason')).color && !!err, error: err?.textContent ?? null, prose: [...document.querySelectorAll('#task-view .turn .msg')].map((m) => m.textContent).join('|'), proseInError: !!err && err.textContent.includes("I've added a section") }; })()`);
    ok(listChip === "Ended with an error" && v.chip === "Ended with an error" && v.reason === "the agent's turn ended with an error, without a proposal" && !v.reasonRed, "an interrupted task with the agent's code: its chip says what happened (in the list and its view), its reason a quiet line, not red", { listChip, ...v });
    ok(v.prose.includes("I've added a section, More facts about E.") && !v.proseInError && v.error === "Error: Claude ended the turn with an error", "a turn that ended with an error: Claude's own words shown as a message, only the agent's error line as the error", v);
    await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  }

  // ---- #1622: coming back to the page, Delegate is on again and its tasks are listed; the agent not connected, the
  //      last list stays, marked, until it is back
  await P.ev(`document.querySelector('#task-view .task-head .link')?.click()`);
  const before = (await ui()).tasks;
  // (the same tasks with the same chips; their order is the agent's list's, newest first by its own clock)
  const same = (x, y) => JSON.stringify([...(x ?? [])].sort()) === JSON.stringify([...(y ?? [])].sort());
  const n0 = H.changes.length;
  await P.reload();
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelector('#delegate-switch')?.textContent === 'Tasks: on'`, 20000);
  await P.until(`document.querySelectorAll('#tasks .task').length === ${before?.length ?? -1}`, 10000).catch(() => {});
  u = await ui();
  ok(H.grant?.delegate === true && H.changes.length > n0 && H.changes.slice(n0).every((g) => g?.delegate === true) && u.sw === "Tasks: on" && same(u.tasks, before) && u.dialogs.length === 0, "#1622: a reload of the page reconnects with Delegate on again (no confirmation, never off in between, so no task is stopped), and its tasks are listed as before", { changes: H.changes.slice(n0).map((g) => g?.delegate ?? null), before, after: u.tasks, sw: u.sw, delegate: H.grant?.delegate });
  await P.ev(`document.querySelector('#tasks .task[data-task="${tid}"]').click()`);
  await P.until(`document.querySelectorAll('#task-view > .turn').length === 2`, 5000).catch(() => {});
  ok((await askedNow()).join("|") === "    Tidy these notes\nand number the sections.|TURN|Use the second dataset instead.|TURN", "after a reload: what was asked is still in the task's view", await askedNow());
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  await P.ev(`(localStorage.setItem('__sbnoretry', '1'), true)`);
  H.sock.close(1011, "gone");
  await P.until(`document.querySelector('#connect').textContent !== 'Connected'`, 10000);
  await P.until(`document.querySelector('#tasks')?.classList.contains('away') && !document.querySelector('#tasks').hidden`, 10000).catch(() => {});
  const away = await P.ev(`(() => { const t = document.querySelector('#tasks'); return { shown: !!t && !t.hidden && !!t.offsetParent, note: t?.querySelector('.away-note')?.textContent ?? null, rows: [...(t?.querySelectorAll('.task') ?? [])].map((b) => b.querySelector('.t').textContent + ' · ' + b.querySelector('.chip').textContent), buttons: t?.querySelectorAll('button.task').length ?? -1 }; })()`);
  ok(away.shown && away.note === "Agent not connected: these are the tasks it had when the page last heard from it." && same(away.rows, before) && away.buttons === 0, "#1622: the agent not connected: the last task list stays, marked so, each task shown but not opened", away);
  await P.ev(`(localStorage.removeItem('__sbnoretry'), true)`);
  await P.ev(`document.querySelector('#conn-act')?.click()`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === ${before?.length ?? -1}`, 20000);
  ok(!(await P.ev(`document.querySelector('#tasks').classList.contains('away')`)), "#1622: connected again: the list is the agent's own again, its tasks open");

  // ---- the next UI: the same switch, Task… and tasks (the list under its heading); a task opened from Home, where
  //      the chat isn't shown: its view in the chat's place
  await P.navigate(`${site}/agents/?ui=next&chat`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === ${before?.length ?? -1}`, 20000).catch(() => {});
  u = await ui();
  const heading = () => P.ev(`(() => { const h = document.querySelector('#tasks .tasks-h'); return !!h && h.offsetParent !== null; })()`);
  ok(u.sw === "Tasks: on" && u.btn && same(u.tasks, before) && (await heading()), "the next UI: the Tasks switch, Task… and the tasks are shown, under their heading", { u, before });
  await P.ev(`document.querySelector('#brand').click()`);
  await P.until(`document.body.classList.contains('file-main')`, 10000).catch(() => {});
  await P.ev(`document.querySelector('#tasks .task[data-task="${A.task}"]').click()`);
  await P.until(`!document.body.classList.contains('file-main') && !!document.querySelector('#task-view h2')?.offsetParent`, 10000).catch(() => {});
  const fromHome = await P.ev(`({ home: document.body.classList.contains('file-main'), title: document.querySelector('#task-view h2')?.offsetParent ? document.querySelector('#task-view h2').textContent : null, chat: /[?&]chat=/.test(location.search) })`);
  ok(!fromHome.home && fromHome.title === "Factor the polynomial" && fromHome.chat, "the next UI: a task clicked in Home opens in the chat's place", fromHome);
  // (its drafts, one a chat: Task… follows the text whoever sets it (typing, a paste's choice, the page bringing a draft
  //  back), each chat keeps its own, also with a paste's choices open or after a reload, and a task started from one
  //  chat's draft leaves the other's)
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  const chatShown = () => P.ev(`document.querySelector('#threads .thread.on')?.dataset.thread ?? null`);
  const toChat = async (id) => { await P.ev(`document.querySelector('#threads .thread[data-thread="${id}"]').click()`); await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(id)}`); };
  const kept = async () => { await sleep(500); return P.ev(`JSON.parse(localStorage.getItem('sagebrush-agents-drafts-v1') ?? '{}')`); };
  const code = "import math\ndef f(x):\n    return math.sin(x)\nprint(f(1))", fence = "```python\n" + code + "\n```";
  const paste = async () => {
    await P.ev(`(() => { const ta = document.querySelector('#editor textarea'), dt = new DataTransfer(); dt.setData('text/plain', ${JSON.stringify(code)}); ta.focus(); ta.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); })()`);
    await P.until(`!document.querySelector('.sp-bar').hidden`, 5000);
  };
  const barGone = () => P.ev(`document.querySelector('.sp-bar').hidden`);
  const one = await chatShown();
  await P.draft("Plot the zeros");
  const typed = await available(true);
  await P.ev(`document.querySelector('#new').click()`);
  await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread !== ${JSON.stringify(one)}`);
  const two = await chatShown();
  ok(typed && (await P.composer()) === "" && await available(false), "the next UI: Task… on with a draft typed, off in a new chat");
  await P.draft(" ");
  await P.ev(`(() => { const t = document.querySelector('#editor textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await paste();
  await P.ev(`document.querySelector('.sp-bar button[data-choice="lang"]').click()`);
  let d = await kept();
  ok(d[two] === fence && d[one] === "Plot the zeros" && await available(true), "the next UI: a paste made a code block is its chat's draft, and turns Task… on", d);
  await P.ev(`(() => { const t = document.querySelector('#editor textarea'); t.value = ''; t.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await paste();
  await toChat(one);
  d = await kept();
  ok((await P.composer()) === "Plot the zeros" && await barGone() && await available(true) && d[one] === "Plot the zeros" && d[two] === code, "the next UI: another chat shown with a paste's choices open: they go, and each chat has its own draft", d);
  await P.reload();
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelector('#delegate-switch')?.textContent === 'Tasks: on' && !!document.querySelector('#delegate')?.offsetParent`, 20000);
  const again = { chat: await chatShown(), text: await P.composer(), on: await available(true), kept: await kept() };
  ok(again.chat === one && again.text === "Plot the zeros" && again.on && again.kept[two] === code, "the next UI: after a reload the draft is back in its chat, and Task… is on", again);
  await P.ev(`document.querySelector('#delegate').click()`);
  await P.until(`!!document.querySelector('dialog.sheet[open]')`);
  await P.ev(`(() => { const i = document.querySelector('#delegate-add'); i.value = 'work/notes.txt'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' })); document.querySelector('dialog.sheet[open] button[type=submit]').click(); })()`);
  await P.until(`!document.querySelector('dialog.sheet[open]') && document.querySelector('#task-view h2')?.textContent === 'Plot the zeros'`);
  d = await kept();
  ok(!(one in d) && d[two] === code && (await P.composer()) === "" && await available(false), "the next UI: a task started from a chat's draft clears that draft only", d);
  await toChat(two);
  await P.ev(`document.querySelector('#editor .mb-block')?.click()`); // (as it's written, not as it's drawn: its lines are)
  ok((await P.composer()) === code && await available(true), "the next UI: the other chat's draft is back when it is shown", await P.composer());
  // (Back and Forward: a task's view is a step of its own, over the chat it was opened over; going back adds none)
  const step = async (n, what) => { await P.ev(`(history.go(${n}), true)`); const t = Date.now(); let at = await placeAt(); while (at.what !== what && Date.now() - t < 5000) { await sleep(50); at = await placeAt(); } await sleep(500); return placeAt(); };
  const placeAt = async () => { const x = await P.ev(`(() => { const q = new URLSearchParams(location.search), v = document.querySelector('#task-view'); return { n: history.length, home: document.body.classList.contains('file-main'), task: v.hidden ? null : v.querySelector('h2').textContent, chat: document.querySelector('#threads .thread.on')?.dataset.thread ?? null, url: q.has('home') ? 'home' : q.has('task') ? 'task ' + q.get('task') : 'chat ' + q.get('chat'), over: q.get('chat') }; })()`); const what = x.home ? "home" : x.task ? "task" : x.chat === one ? "one" : x.chat === two ? "two" : "?"; return { n: x.n, what, url: x.url === `task ${A.task}` ? (x.over === x.chat && x.chat === two ? "task" : "task over another chat") : x.url === `chat ${one}` ? "one" : x.url === `chat ${two}` ? "two" : x.url }; };
  const openA = `document.querySelector('#tasks .task[data-task="${A.task}"]').click()`;
  await P.ev(`document.querySelector('#brand').click()`);
  await P.until(`document.body.classList.contains('file-main')`);
  await toChat(one);
  await toChat(two);
  const len = (await placeAt()).n;
  await P.ev(openA);
  const path = [await placeAt()];
  for (const [n, what] of [[-1, "two"], [-1, "one"], [-1, "home"], [1, "one"], [1, "two"], [1, "task"], [-2, "one"], [2, "task"]]) path.push(await step(n, what));
  ok(path.every((x) => x.n === len + 1 && x.what === x.url) && path.map((x) => x.what).join() === "task,two,one,home,one,two,task,one,task", "the next UI: Back from a task goes to the chat it was opened over, then the places before, and Forward to it again, the history as long as it was", { len, path });
  await toChat(one);
  await sleep(500);
  const on = await placeAt(), backTo = await step(-1, "task");
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  await sleep(500);
  const closed = await placeAt();
  ok(on.n === len + 2 && on.url === "one" && backTo.what === "task" && closed.what === closed.url && closed.n === len + 2, "the next UI: a chat clicked from a task is one step, Back is the task, and Back to chats a step of its own", { len, on, backTo, closed });
  // (two tasks, one after the other, Back to chats, and the browser's Back at once: the last of them)
  {
    const other = await P.ev(`[...document.querySelectorAll('#tasks button.task')].find((b) => b.dataset.task !== "${A.task}").dataset.task`);
    await P.ev(openA); await sleep(500);
    await P.ev(`document.querySelector('#tasks .task[data-task="${other}"]').click()`); await sleep(500);
    await P.ev(`document.querySelector('#task-view .task-head .link').click()`); await sleep(60);
    const quick = await step(-1, "task"), at = await P.ev(`new URLSearchParams(location.search).get('task')`), shows = await P.ev(`document.querySelector('#tasks button.task.on')?.dataset.task`);
    ok(quick.what === "task" && at === other && shows === other, "the next UI: Back at once after Back to chats: the task just closed, not the one before it", { quick, at, shows, other });
    await toChat(two); await sleep(500);
  }
  // (the agent away: its last tasks can't be opened, and a click on one leaves the board as it is)
  {
    await P.ev(`(localStorage.setItem('__sbnoretry', '1'), true)`);
    H.sock.close(1011, "gone");
    await P.until(`!!document.querySelector('#tasks .task.away')`, 10000);
    await P.ev(`document.querySelector('#side-board').click()`);
    await P.until(`document.body.classList.contains('board-on')`); await sleep(300);
    await P.ev(`document.querySelector('#tasks .task.away').click()`); await sleep(400);
    const at = await P.ev(`({ board: document.body.classList.contains('board-on'), url: location.search })`);
    ok(at.board && /[?&]board/.test(at.url), "the next UI: the agent away, one of its tasks clicked over the board: the board stays, as the address says", at);
    await P.ev(`(localStorage.removeItem('__sbnoretry'), true)`);
    await P.ev(`document.querySelector('#conn-act')?.click()`);
    await P.until(`document.querySelector('#connect').textContent === 'Connected' && !!document.querySelector('#tasks button.task')`, 20000);
    await toChat(two); await sleep(500);
  }
  await P.ev(`document.querySelector('#editor .mb-block')?.click()`); // (as it's written, not as it's drawn: its lines are)
  ok(closed.what === "two" && (await P.composer()) === code, "the next UI: …and it's the chat the task was opened over, with its draft", closed);
  // (the board, and the chat under it clicked, with a task over that chat and without: Back is the board, at once or later,
  //  then what was there before it)
  for (const [over, wait] of [["task", 800], ["task", 0], ["two", 800], ["two", 0]]) {
    await toChat(one); await toChat(two); if (over === "task") await P.ev(openA); await sleep(500);
    const n0 = (await placeAt()).n;
    await P.ev(`document.querySelector('#side-board').click()`);
    await P.until(`document.body.classList.contains('board-on')`); await sleep(300);
    const atBoard = await P.ev(`location.search`);
    await P.ev(`document.querySelector('#threads .thread[data-thread="${two}"]').click()`);
    await P.until(`!document.body.classList.contains('board-on')`); await sleep(wait);
    const chat = wait ? await placeAt() : null;
    await P.ev(`(history.back(), true)`);
    const board = await P.until(`document.body.classList.contains('board-on') && /[?&]board/.test(location.search)`, 5000).then(() => true, () => false);
    const before = await step(-1, over);
    ok(/[?&]board/.test(atBoard) && (!chat || (chat.what === "two" && chat.url === "two" && chat.n === n0 + 2)) && board && before.url === over, `the next UI: ${over === "task" ? "a task" : "a chat"}, the board, and the chat under it clicked: Back ${wait ? "" : "at once "}is the board, then ${over === "task" ? "the task" : "the chat"}`, { n0, atBoard, chat, board, before });
    await step(2, "two");
  }
  // (a page loaded there, by a reload or Back from another page: the task again, once the agent has listed it)
  {
  await P.ev(openA);
  await P.until(`/[?&]task=/.test(location.search)`);
  const listed = () => P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length > 0`, 20000);
  const n1 = (await placeAt()).n;
  await P.reload();
  await listed(); await sleep(600);
  const reloaded = await placeAt();
  await P.send("Page.navigate", { url: `${site}/agents/connect.html` }); await sleep(600);
  await P.ev(`(history.back(), true)`).catch(() => {});
  await sleep(500); await listed(); await sleep(600);
  const cameBack = await placeAt();
  ok(reloaded.n === n1 && [reloaded, cameBack].every((x) => x.what === "task" && x.url === "task"), "the next UI: a page loaded at a task's address shows it over its chat once the agent has listed it", { n1, reloaded, cameBack });
  // (Tasks turned off, and Back to the task's entry: its chat, and the task once they're on again; written in meanwhile, the chat stays)
  const works = [...H.tasks.values()].filter((t) => t.status === "working");
  const turn = async (on) => { await P.ev(`document.querySelector('#delegate-switch').click()`); await P.until(`!!document.querySelector('dialog.delegate-dlg[open]')`); await P.ev(`[...document.querySelectorAll('dialog.delegate-dlg[open] button')].find((b) => b.textContent === ${JSON.stringify(on ? "Turn on" : "Turn off")}).click()`); await P.until(`document.querySelector('#delegate-switch').textContent === ${JSON.stringify(on ? "Tasks: on" : "Tasks: off")}`); await sleep(600); };
  for (const wrote of [false, true]) {
    await turn(false);
    const off = await placeAt(), at = await step(-1, "two");
    if (wrote) { await P.draft(" "); await sleep(200); }
    const then = await placeAt();
    await turn(true); await listed(); await sleep(300);
    const on = await placeAt();
    ok(off.what === "two" && off.url === "two" && at.what === "two" && on.n === at.n && (wrote ? then.url === "two" && on.what === "two" && on.url === "two" : on.what === "task" && on.url === "task"), wrote ? "the next UI: …written in the chat meanwhile: it stays shown, at its own address" : "the next UI: Tasks off, then Back to a task: its chat, and the task when they're on again", { off, at, then, on });
    if (wrote) { await P.ev(openA); await P.until(`/[?&]task=/.test(location.search)`); const again = await placeAt(); ok(again.n === on.n + 1 || again.url === "task", "the next UI: the task opened again is a step", { on, again }); }
  }
  // (a chat clicked from a task, the chat under it left only once its file is saved, which takes its time: one step still)
  await toChat(two);
  await H.call("workspace.create", { path: "/slow.txt", content: { text: "slow\n" } });
  const row = `document.querySelector('#side-files-body .ft-row[data-place="browser"][data-path="/slow.txt"]')`;
  await P.until(`!!${row}`, 10000); await P.ev(`${row}.click()`);
  // The pane labels Edit while the file is still loading. Only the visible button can open the editor.
  const pane = "#artifacts .pane-host:not([hidden])", field = `document.querySelector('${pane} .file-body textarea')`;
  const edit = `[...document.querySelectorAll('${pane} .mode-toggle')].find((b) => !b.hidden && b.offsetParent && /Edit/.test(b.textContent))`;
  await P.until(`!!${field} || !!${edit}`, 10000);
  await P.ev(`(${field} || ${edit}.click(), true)`); await P.until(`!!${field}`, 10000);
  await P.ev(openA); await P.until(`/[?&]task=/.test(location.search)`);
  await P.ev(`(navigator.locks.request("sagebrush-workspace", { mode: "exclusive" }, () => new Promise((r) => (window.__release = r))), true)`);
  await P.until(`typeof window.__release === "function"`);
  await P.ev(`(() => { const t = ${field}; t.focus(); t.setSelectionRange(0, 0); document.execCommand("insertText", false, "edited "); })()`);
  const n3 = (await placeAt()).n;
  await P.ev(`document.querySelector('#threads .thread[data-thread="${one}"]').click()`);
  await sleep(900);
  const waits = await placeAt();
  await P.ev(`(window.__release(), true)`);
  await P.until(`document.querySelector('#threads .thread.on')?.dataset.thread === ${JSON.stringify(one)}`); await sleep(500);
  const left = await placeAt(), backThere = await step(-1, "task");
  const slow = (await H.call("workspace.read", { path: "/slow.txt" })).result?.content?.text;
  ok(slow === "edited slow\n" && waits.n === n3 && left.n === n3 + 1 && left.url === "one" && backThere.what === "task" && backThere.url === "task", "the next UI: a chat clicked from a task and shown only later is one step, and Back is the task", { n3, waits, left, backThere, slow });
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`); await sleep(500);
  // (…and with another chat, or Home, chosen from the board over a task: that alone is the step after the board)
  for (const [to, sel] of [["one", `#threads .thread[data-thread="${one}"]`], ["home", "#brand"]]) for (const wait of [800, 0]) {
    await toChat(one); await toChat(two); await P.ev(openA); await sleep(500);
    await P.ev(`document.querySelector('#side-board').click()`);
    await P.until(`document.body.classList.contains('board-on')`); await sleep(300);
    await P.ev(`document.querySelector('${sel}').click()`);
    await P.until(to === "home" ? `location.search.includes('home')` : `new URLSearchParams(location.search).get('chat') === '${one}'`, 5000).catch(() => {}); await sleep(wait);
    const there = await P.ev(`location.search`);
    await P.ev(`(history.back(), true)`);
    const board = await P.until(`document.body.classList.contains('board-on') && /[?&]board/.test(location.search)`, 5000).then(() => true, () => false);
    await sleep(500); const still = await P.ev(`location.search`);
    const before = await step(-1, "task");
    ok(board && /[?&]board/.test(still) && before.url === "task", `the next UI: a task, the board, and ${to === "home" ? "Home" : "another chat"} chosen: Back ${wait ? "" : "at once "}is the board, then the task, no step between`, { there, board, still, before });
    await toChat(two);
  }
  for (const t of works) H.emit(t.task, { type: "task_status", status: "working" });
  }
  // (the same over a chat on one of the person's hosts: a task over it, the board, and that chat from the list)
  {
  const home = mkdtempSync(join(tmpdir(), "sb-delegate-host-")), stub = (n) => new URL(`../../host/test/stubs/${n}`, import.meta.url).pathname;
  const lab = startHost({ port: 0, dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [site], site, given: { claude: stub("claude"), codex: stub("codex") }, log: () => {} });
  try {
    await P.ev(`(location.hash = ${JSON.stringify(lab.transport.pairing().query)}, true)`);
    await P.until(`!!document.querySelector('dialog[open] .sb-yes')`, 10000); await P.ev(`document.querySelector('dialog[open] .sb-yes').click()`);
    await P.until(`/on lab box/.test(document.querySelector('#who').innerText)`, 15000); await sleep(300);
    await P.draft("hello lab"); await P.ev(`document.querySelector('#send').click()`);
    const its = await (async () => { for (let i = 0; i < 200; i++) { const c = await P.ev(`new URLSearchParams(location.search).get('chat')`); if (/^[a-z2-7]{16}$/.test(c ?? "")) return c; await sleep(50); } return null; })();
    await P.until(`document.querySelector('#stop').hidden && /hello lab/.test(document.querySelector('#log .turn')?.innerText ?? '')`, 20000);
    for (const wait of [800, 0]) {
      await toChat(two); await toChat(its); await P.ev(openA); await P.until(`/[?&]task=/.test(location.search)`); await sleep(500);
      await P.ev(`document.querySelector('#side-board').click()`);
      await P.until(`document.body.classList.contains('board-on')`); await sleep(300);
      await P.ev(`document.querySelector('#threads .thread[data-thread="${its}"]').click()`);
      await P.until(`!document.body.classList.contains('board-on')`); await sleep(wait);
      await P.ev(`(history.back(), true)`);
      const board = await P.until(`document.body.classList.contains('board-on') && /[?&]board/.test(location.search)`, 3000).then(() => true, () => false);
      const before = { ...(await step(-1, "task")), at: await P.ev(`location.search`) };
      ok(!!its && board && before.what === "task" && before.at.includes(`chat=${its}`) && /[?&]task=/.test(before.at), `the next UI: a task over a host's chat, the board, and that chat: Back ${wait ? "" : "at once "}is the board, then the task`, { its, board, before });
    }
    await toChat(two);
    await P.ev(`(localStorage.removeItem('sb-hosts-v1'), dispatchEvent(new Event('sb-hosts-forgotten')), true)`);
    await P.until(`!document.querySelector('#threads .thost')`, 10000);
  } finally { await lab.stop(); rmSync(home, { recursive: true, force: true }); }
  }
  await toChat(two);
  H.tasks.delete([...H.tasks.values()].find((t) => t.title === "Plot the zeros").task);
  await P.navigate(`${site}/agents/?ui=classic`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === ${before?.length ?? -1}`, 20000);
  ok(await heading(), "the classic page: the tasks under their heading, as before");

  // ---- many finished tasks: the chats keep their room; the finished behind a line, the rest under a heading that folds
  await P.navigate(`${site}/agents/?ui=next&chat`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === ${before?.length ?? -1}`, 20000);
  const old = [];
  for (let i = 1; i <= 14; i++) old.push(await H.addTask({ title: `Old task ${i}`, status: i % 2 ? "merged" : "closed" }));
  await P.until(`document.querySelectorAll('#tasks button.task').length === ${(before?.length ?? 0) + 14}`, 10000).catch(() => {});
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 717, deviceScaleFactor: 1, mobile: false });
  const room = () => P.ev(`(() => { const r = (q) => { const e = document.querySelector(q); return e ? Math.round(e.getBoundingClientRect().height) : null; }; const t = document.querySelector('#threads .thread.on').getBoundingClientRect(); const at = document.elementFromPoint(t.x + 20, t.y + t.height / 2); return { threads: r('#threads'), tasks: r('#tasks'), section: r('#side-agents'), chat: !!at?.closest('#threads .thread.on'), rows: [...document.querySelectorAll('#tasks button.task')].filter((b) => b.checkVisibility()).length, line: document.querySelector('#tasks summary')?.textContent, head: document.querySelector('#tasks .tasks-h').textContent }; })()`);
  const over = [...H.tasks.values()].filter((t) => t.status === "merged" || t.status === "closed").length;
  const shut = await room();
  await shot("7-many");
  await P.ev(`document.querySelector('#tasks summary')?.click()`);
  const opened1 = await room();
  await shot("7-many-open");
  ok(shut.chat && opened1.chat && opened1.threads >= 60 && opened1.tasks >= 100 && shut.line === `${over} finished` && shut.rows === H.tasks.size - over && opened1.rows === H.tasks.size, "many finished tasks: behind a line that opens, and the chats keep their room either way", { shut, opened1, over });
  await P.ev(`document.querySelector('#tasks .tasks-h').click()`);
  const foldedNow = await room();
  await P.reload();
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === ${(before?.length ?? 0) + 14}`, 20000);
  const foldedStill = await room();
  await P.ev(`document.querySelector('#tasks .tasks-h').click()`);
  ok(foldedNow.rows === 0 && foldedNow.head === `Tasks (${H.tasks.size})` && foldedStill.rows === 0 && (await room()).head === "Tasks", "the Tasks heading folds its list to a line with their number, also after a reload, and opens it again", { foldedNow, foldedStill });
  // (an open file beside the chat, the agent working: Send on the row's one line, at its right end; Task… an icon)
  for (const path of ["/work", "/work/notes.txt"]) {
    const q = `#side-files .ft-row[data-place="browser"][data-path="${path}"]`;
    await P.until(`!!document.querySelector(${JSON.stringify(q)})`, 10000).catch(() => {});
    if (!(await P.ev(`!!document.querySelector('#side-files .ft-row[data-path="/work/notes.txt"]')`)) || path !== "/work") await P.ev(`document.querySelector(${JSON.stringify(q)})?.click()`);
  }
  await P.until(`document.body.classList.contains('has-artifact')`, 10000).catch(() => {});
  const rowNow = (queued = "") => P.ev(`(() => { const qd = document.querySelector('#queued'); qd.textContent = ${JSON.stringify(queued)}; document.body.style.setProperty('--sb-side-w', '272px'); document.body.style.setProperty('--sb-pane-w', '588px'); const s = document.querySelector('#stop'); s.hidden = false; const m = document.querySelector('#send-mode'), was = m.textContent; m.textContent = 'Send now'; const r = (q) => document.querySelector(q).getBoundingClientRect(), row = r('.composer .row'), send = r('#send'), d = document.querySelector('#delegate'); const out = { width: Math.round(r('.composer').width), oneLine: Math.abs((r('#stop').y + r('#stop').height / 2) - (send.y + send.height / 2)) < 3, right: Math.round(row.right - send.right), task: Math.round(r('#delegate').width), name: d.ariaLabel, queued: qd.scrollWidth <= qd.clientWidth }; return out; })()`);
  const rowAt = await rowNow();
  await shot("8-row");
  ok(rowAt.width < 400 && rowAt.oneLine && rowAt.right === 0 && rowAt.task === 34 && rowAt.name === "Task…", "a file open and the agent working: Stop, Task… (its icon, still named) and Send on one line, Send at its right end", rowAt);
  const rowQ = await rowNow("1 queued");
  await shot("8-queued");
  ok(rowQ.width < 400 && rowQ.oneLine && rowQ.right === 0 && rowQ.queued, "…and with a message queued: the same line, its number in full", rowQ);
  for (const t of old) H.tasks.delete(t.task);
  // (the Agents section made small by its handle, one finished task: the chats stay in sight)
  const others = [...H.tasks];
  H.tasks.clear();
  await H.addTask({ title: "Only one", status: "closed" });
  await P.reload();
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === 1`, 20000);
  await P.ev(`(() => { const h = document.querySelector('#side-split'); for (let i = 0; i < 20 && document.querySelector('#side-agents').getBoundingClientRect().height > 194; i++) h.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true })); })()`);
  const small = await P.ev(`(() => { const r = (q) => document.querySelector(q).getBoundingClientRect(), t = document.querySelector('#threads .thread').getBoundingClientRect(), s = r('#threads'); return { section: r('#side-agents').height, threads: s.height, tasks: r('#tasks').height, chat: !!document.elementFromPoint(t.x + 20, Math.min(t.y + t.height / 2, s.bottom - 2))?.closest('#threads') }; })()`);
  await shot("7-small");
  ok(small.section <= 194 && small.threads >= 37 && small.chat && small.tasks < 104, "a small Agents section with one finished task: the chats keep their room, the finished line takes only its own", small);
  await P.ev(`(localStorage.removeItem('sb-side-agents-h'), true)`);
  H.tasks.clear();
  for (const [k, t] of others) H.tasks.set(k, t);
  await P.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await P.navigate(`${site}/agents/?ui=classic`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelectorAll('#tasks button.task').length === ${before?.length ?? -1}`, 20000);

  // ---- the switch off: the running tasks closed first (ticked), Delegate… disabled while it turns off, then the host told
  await P.ev(`document.querySelector('#delegate-switch').click()`);
  await P.until(`!!document.querySelector('#delegate-also-close')`);
  await shot("6-off");
  const offText = await P.ev(`document.querySelector('dialog.delegate-dlg[open]').textContent`);
  const running = [...H.tasks.values()].filter((t) => t.status === "working").map((t) => t.title);
  ok(running.length === 2 && running.every((t) => offText.includes(t)) && (await P.ev(`document.querySelector('#delegate-also-close').checked`)) === false, "Turn off's confirmation: the running tasks named, \"Also close\" unticked", { offText, running });
  H.hold.add("tasks.revoke");
  await P.ev(`(() => { document.querySelector('#delegate-also-close').click(); [...document.querySelectorAll('dialog.delegate-dlg[open] button')].find((b) => b.textContent === 'Turn off').click(); })()`);
  await hostUntil(() => H.held.length === 2);
  u = await ui();
  ok(u.sw === "Tasks: turning off…" && u.btnOff === "true" && H.grant.delegate === true, "while it turns off: the switch says so, Delegate… disabled; the revokes sent first, the switch still on at the host", u);
  H.hold.clear();
  H.release();
  await hostUntil(() => H.grant?.delegate === undefined);
  await P.until(`document.querySelector('#delegate-switch').textContent === 'Tasks: off'`);
  u = await ui();
  const order = H.got.filter((m) => m.method === "tasks.revoke" || m.method === "grant.changed").map((m) => m.method === "grant.changed" ? (m.params.delegate ? "on" : "off") : "revoke").slice(-3);
  ok((await P.ev(`document.querySelector('#tasks').getBoundingClientRect().height`)) === 0, "off: no room kept beside the chats for the tasks not shown");
  ok(order.join() === "revoke,revoke,off" && u.tasks === null && !u.view && u.log, "off: the chosen tasks closed, then the host told (no delegate); no tasks shown, back to the chats", { order, u });
  ok([...H.tasks.values()].filter((t) => running.includes(t.title)).every((t) => t.status === "closed"), "the ticked tasks are closed at the host");
  // ---- an agent that runs a task's code (delegate.run, from RUNS_FROM on): May run code offered, and ticked by default
  //      where the thread may run code (#1612's ruling)
  H.version = RUNS_FROM.join(".");
  // (a choice kept by an earlier version under this agent's claimed client and name: never used, and deleted)
  await P.ev(`localStorage.setItem('sb-delegate-wanted-v1:claude-code:Claude Code', '1')`);
  await P.navigate(`${site}/agents/?ui=classic&pair=123-456&port=${H.port}`);
  await P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect')`, 30000);
  await P.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect').click()`);
  await P.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`, 30000);
  ok((await P.ev(`[...[...document.querySelectorAll('.sbag-dlg')].at(-1).querySelectorAll('label')].find((l) => l.textContent === 'Tasks')?.querySelector('input').checked`)) === false && (await wantedKeys()).length === 0, "a new pairing with the same name and client: Tasks unticked in the Allow dialog, the old choice deleted");
  await P.ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1); const all = [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith('Everything')).querySelector('input'); all.checked = true; all.dispatchEvent(new Event('change')); [...d.querySelectorAll('label')].filter((l) => l.textContent === 'Tasks').forEach((l) => { l.querySelector('input').checked = false; }); [...d.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click(); })()`);
  await P.until(`document.querySelector('#connect').textContent === 'Connected' && !!document.querySelector('#delegate-switch')?.offsetParent`);
  await P.ev(`document.querySelector('#delegate-switch').click()`);
  await P.until(`!!document.querySelector('dialog.delegate-dlg[open]')`);
  await P.ev(`[...document.querySelectorAll('dialog.delegate-dlg[open] button')].find((b) => b.textContent === 'Turn on').click()`);
  await P.until(`document.querySelector('#delegate-switch').textContent === 'Tasks: on'`);
  // The old UTF-16 cut left a lone surrogate and tasks.list rejected the new task.
  const prompt = "x".repeat(78) + "😀z";
  await P.draft(prompt);
  await P.ev(`document.querySelector('#delegate').click()`);
  await P.until(`!!document.querySelector('dialog.sheet[open]')`);
  const runs = await P.ev(`(() => { const r = document.querySelector('dialog.sheet[open] #delegate-run'); return { disabled: r.disabled, checked: r.checked, note: r.closest('.field').querySelector('small').textContent, threadRuns: !!document.querySelector('.sbag-bar .chip')?.title.includes('may run code') }; })()`);
  ok(runs.threadRuns && !runs.disabled && runs.checked && runs.note === "Fixed for this task once it starts.", "an agent that offers delegate.run: May run code can be chosen, and starts ticked as the thread may run code", runs);
  // (and said outside Options while ticked: seen with Options folded, at a desktop's and a phone's size, following the
  //  box as a person clicks it, and in the accessibility tree: a status, and the focused button's description)
  const LINE = "It may run code on this computer.";
  const line = () => P.ev(`(() => { const d = document.querySelector('dialog.sheet[open]'), e = d.querySelector('.runs-here'), r = e.getBoundingClientRect(), b = d.getBoundingClientRect(), s = d.querySelector('button[type=submit]').getBoundingClientRect(); const at = r.height ? document.elementFromPoint(r.x + 5, r.y + r.height / 2) : null; return { text: e.textContent, inOptions: !!e.closest('details'), folded: !d.querySelector('details.options').open, seen: at === e && r.top >= 0 && r.bottom <= innerHeight && r.right <= innerWidth && b.right <= innerWidth, startSeen: s.top >= 0 && s.bottom <= innerHeight, wide: d.scrollWidth <= d.clientWidth, w: innerWidth, h: innerHeight }; })()`);
  const ax = async () => {
    const { nodes } = await P.send("Accessibility.getFullAXTree");
    const live = nodes.filter((n) => n.role?.value === "status" && !n.ignored);
    const kids = (n) => (n.childIds ?? []).flatMap((id) => { const c = nodes.find((x) => x.nodeId === id); return c ? [c.name?.value ?? "", ...kids(c)] : []; });
    const start = nodes.find((n) => n.role?.value === "button" && n.name?.value === "Run in background");
    return { status: live.some((n) => kids(n).includes(LINE)), described: start?.description?.value ?? "" };
  };
  // (the browser brings its accessibility tree up to date a moment after the page: waited for, at most 5 s)
  const axIs = async (f) => { const t = Date.now(); let a = await ax(); while (!f(a) && Date.now() - t < 5000) { await sleep(50); a = await ax(); } return a; };
  const press = async (sel) => {
    const at = await P.ev(`(() => { const e = document.querySelector('dialog.sheet[open] ${sel}'); e.scrollIntoView({ block: 'nearest' }); const r = e.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, ...at, button: "left", clickCount: 1 });
  };
  await P.send("Accessibility.enable");
  for (const [name, size] of [["desktop", null], ["phone", { width: 390, height: 844 }], ["small phone", { width: 320, height: 568 }]]) {
    if (size) await P.send("Emulation.setDeviceMetricsOverride", { ...size, deviceScaleFactor: 2, mobile: true });
    if (size) { await P.ev(`document.querySelector('dialog.sheet[open] button[value=cancel]').click()`); await P.ev(`document.querySelector('#delegate').click()`); await P.until(`!!document.querySelector('dialog.sheet[open]')`); }
    const shut = await line();
    ok(shut.text === LINE && !shut.inOptions && shut.folded && shut.seen && shut.startSeen && shut.wide && (!size || shut.w === size.width), name + ": May run code ticked, Options folded: the dialog says so in view, above the button", shut);
    await shot("runs-here-" + name.replace(" ", "-"));
    const tree = await axIs((a) => a.status && a.described === LINE);
    ok(tree.status && tree.described === LINE && await P.ev(`document.activeElement?.textContent === 'Run in background'`), name + ": a status for a screen reader, and the focused button's description", tree);
    await press("details.options summary");
    await press("#delegate-run");
    const off = await line(), offTree = await axIs((a) => !a.status && !a.described);
    ok(off.text === "" && !(await P.ev(`document.querySelector('#delegate-run').checked`)) && !offTree.status && !offTree.described, name + ": unticked: the line goes", { off, offTree });
    await press("#delegate-run");
    const on = await line();
    ok(on.text === LINE && (await axIs((a) => a.status)).status && await P.ev(`document.querySelector('#delegate-run').checked`), name + ": ticked again: the line is back", on);
  }
  await P.send("Emulation.clearDeviceMetricsOverride");
  await P.send("Accessibility.disable");
  ok(await P.ev(`document.querySelector('dialog.sheet[open] #delegate-task').textContent`) === prompt, "the dialog shows all 80 code points from the composer");
  await P.ev(`(() => {
    document.querySelector('#delegate-add').value = 'work/notes.txt';
    document.querySelector('dialog.sheet[open] button[type=submit]').click();
  })()`);
  await P.until(`!document.querySelector('dialog.sheet[open]')`);
  const listed = await P.ev(`document.querySelector('#tasks .task.on .t')?.textContent`);
  const opened = await P.ev(`document.querySelector('#task-view')?.offsetParent && document.querySelector('#task-view h2')?.textContent`);
  const sent = H.got.findLast((m) => m.method === "tasks.start")?.params;
  ok(sent?.prompt === prompt && sent.title === prompt && listed === prompt && opened === prompt, "emoji at the boundary: full prompt and title sent, listed and opened", { listed, opened });
  // ---- Cancel while the task starts: none is left running, and the person's place and next draft stay as they are
  await P.ev(`document.querySelector('#task-view .task-head .link').click()`);
  const starts = () => H.got.filter((m) => m.method === "tasks.start").length;
  const revoked = () => H.got.filter((m) => m.method === "tasks.revoke").map((m) => m.params.task);
  const toastSays = () => P.ev(`document.querySelector('#toast').hidden ? '' : document.querySelector('#toast').textContent`);
  const saidIs = async (re, ms = 5000) => { const t = Date.now(); let x = await toastSays(); while (!re.test(x) && Date.now() - t < ms) { await sleep(25); x = await toastSays(); } return x; };
  const run = async (then = "") => {
    await P.ev(`document.querySelector('#delegate').click()`);
    await P.until(`!!document.querySelector('dialog.sheet[open]')`);
    await P.ev(`(() => { const d = document.querySelector('dialog.sheet[open]'); d.querySelector('#delegate-add').value = 'work/notes.txt'; d.querySelector('button[type=submit]').click(); ${then} })()`);
  };
  const cancelIt = `document.querySelector('dialog.sheet[open] button[value=cancel]').click();`;
  const placeNow = () => P.ev(`({ view: !document.querySelector('#task-view').hidden, chat: document.querySelector('#threads .thread.on')?.dataset.thread })`);
  // (the message box's text, in place of what is there)
  const write = async (text) => { await P.draft(""); await P.ev(`document.querySelector('#editor textarea').select()`); await P.draft(text); };
  await write("Original task");
  const n1 = starts();
  await run(cancelIt);
  await sleep(500);
  ok(starts() === n1 && !(await placeNow()).view && (await P.composer()) === "Original task", "Cancel before the documents were read: nothing sent, the draft kept", { n1, now: starts() });
  for (const other of [false, true]) {
    await write("Original task");
    H.hold.add("tasks.start");
    await run();
    ok(await hostUntil(() => H.held.some((m) => m.method === "tasks.start")), "start is pending before Cancel");
    if (other) await P.ev(cancelIt);
    else for (const type of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
    const saidThen = await saidIs(/^Cancelling/);
    if (other) {
      await P.ev(`document.querySelector('#new').click()`);
      await P.until(`!!document.querySelector('#editor textarea') && !document.querySelector('#editor textarea').value`);
    }
    const next = other ? "Original task" : "Unrelated unsent draft";
    await write(next);
    const place = await placeNow(), id = H.held.find((m) => m.method === "tasks.start").id, r0 = revoked().length;
    H.hold.delete("tasks.start");
    H.release();
    await hostUntil(() => revoked().length > r0, 5000);
    // (the agent's answer once more: an answer to nothing now)
    const task = [...H.tasks.values()].findLast((t) => t.title === "Original task");
    H.sock.send(JSON.stringify({ jsonrpc: "2.0", id, result: { task: task.task, base: task.base, seq: 0 } }));
    const saidAfter = await saidIs(/^Cancelled/);
    await sleep(300);
    const at = await placeNow(), name = (other ? "Cancel, then another chat" : "Escape, then this chat") + ": a late start ";
    ok(revoked().slice(r0).join() === task.task && task.status === "closed", name + "is closed at the agent, once", { status: task.status, revoked: revoked().slice(r0) });
    ok(saidThen === "Cancelling “Original task”…" && saidAfter === "Cancelled. “Original task” had already reached the agent: it's stopped there.", name + "is said in words", { saidThen, saidAfter });
    ok((await P.composer()) === next && !at.view && at.chat === place.chat, name + "leaves the person's draft and place alone", { place, at });
  }
  // (the same task run again while the cancelled one is still unanswered: only the first is closed)
  H.hold.add("tasks.start");
  await run();
  await hostUntil(() => H.held.length === 1);
  await P.ev(cancelIt);
  await run();
  await hostUntil(() => H.held.length === 2);
  const r1 = revoked().length;
  H.hold.delete("tasks.start");
  H.release();
  await P.until(`!document.querySelector('dialog.sheet[open]') && !document.querySelector('#task-view').hidden`, 5000).catch(() => {});
  await hostUntil(() => revoked().length > r1, 5000);
  await sleep(300);
  const pair = [...H.tasks.values()].filter((t) => t.title === "Original task").slice(-2);
  ok(pair.map((t) => t.status).join() === "closed,working" && (await P.ev(`document.querySelector('#tasks .task.on')?.dataset.task`)) === pair[1].task && (await P.composer()) === "", "cancelled and run again meanwhile: the first closed, the second running and shown", pair.map((t) => t.status));
  await P.ev(`document.querySelector('#task-view .task-head .link')?.click()`);
  // (the agent can't close it: said, with what stops it)
  await write("Original task");
  H.hold.add("tasks.start");
  H.fail.set("tasks.revoke", "busy");
  await run();
  await hostUntil(() => H.held.length === 1);
  await P.ev(cancelIt);
  H.hold.delete("tasks.start");
  H.release();
  const saidNot = await saidIs(/couldn't be stopped/);
  ok(/^“Original task” had already reached the agent, and couldn't be stopped: busy\. Turning Tasks off stops it\.$/.test(saidNot), "a cancelled task the agent didn't close: said, with what stops it", saidNot);
  H.fail.clear();
  // (the connection ended before any answer: whether it started isn't known, and that is what's said, cancelled or not)
  for (const cancelled of [true, false]) {
    H.hold.add("tasks.start");
    await run();
    await hostUntil(() => H.held.length === 1);
    if (cancelled) await P.ev(cancelIt);
    await P.ev(`(localStorage.setItem('__sbnoretry', '1'), true)`);
    H.sock.close(1011, "gone");
    const words = cancelled ? await saidIs(/may have started/) : await P.until(`/may have started/.test(document.querySelector('dialog.sheet[open] .msg')?.textContent ?? '')`, 5000).then(() => P.ev(`document.querySelector('dialog.sheet[open] .msg').textContent`), () => null);
    ok(words === (cancelled ? "The agent didn't answer, so “Original task” may have started before you cancelled. If it's listed under the chats, turning Tasks off stops it." : "The agent didn't answer, so the task may have started all the same. Look for it under the chats before you run it again."), (cancelled ? "cancelled, and " : "") + "never answered: said that it may have started", words);
    ok((await P.composer()) === "Original task", "never answered: the draft kept");
    if (!cancelled) await P.ev(cancelIt);
    H.hold.clear();
    H.held.length = 0;
    await P.ev(`(localStorage.removeItem('__sbnoretry'), true)`);
    await P.ev(`document.querySelector('#conn-act')?.click()`);
    await P.until(`document.querySelector('#connect').textContent === 'Connected' && document.querySelector('#delegate-switch')?.textContent === 'Tasks: on'`, 20000);
  }
  // The page hook supplies context to Pair, while the person's bubble stays as typed.
  await P.ev(`document.querySelector('#send').click()`);
  await hostUntil(() => H.got.some(m => m.method === "chat.message"));
  const message = H.got.findLast(m => m.method === "chat.message")?.params;
  const disclosure = await P.ev(`document.querySelector('#log .user details.told pre')?.textContent`);
  ok(disclosure?.includes('Task "Original task" started.') && message?.text === disclosure + "\n\nOriginal task" &&
    await P.ev(`document.querySelector('#log .user .bubble')?.textContent.trim() === 'Original task'`), "Pair receives the folded task updates separately from the typed bubble");

  // ---- saved task updates go with their grant, in two tabs with a grant each
  const news = (T) => T.ev(`(() => { const ids = (s) => Object.keys(s).filter((k) => k.startsWith('sb-delegate-tasks-v1:') && k.includes(':news:')).map((k) => k.split(':news:')[1]); return { tab: ids(sessionStorage), browser: ids(localStorage), choices: Object.keys(localStorage).filter((k) => k.startsWith('sb-delegate-wanted')) }; })()`);
  const newsIs = async (T, f, ms = 10000) => { const t = Date.now(); let n = await news(T); while (!f(n) && Date.now() - t < ms) { await sleep(50); n = await news(T); } return n; };
  const startTask = async (T, text) => {
    await T.draft(text);
    await T.ev(`document.querySelector('#delegate').click()`);
    await T.until(`!!document.querySelector('dialog.sheet[open]')`);
    await T.ev(`(() => { document.querySelector('#delegate-add').value = 'work/notes.txt'; document.querySelector('dialog.sheet[open] button[type=submit]').click(); })()`);
    await T.until(`!document.querySelector('dialog.sheet[open]') && document.querySelector('#task-view h2')?.textContent === ${JSON.stringify(text)}`);
  };
  const connected = (T) => T.until(`document.querySelector('#connect').textContent === 'Connected' && !!document.querySelector('#delegate-switch')?.offsetParent`, 30000);
  const revoke = (T) => T.ev(`(() => { document.querySelector('.sbag-bar .chip').click(); document.querySelector('.sbag-bar .menu button.danger').click(); })()`);
  await startTask(P, "Secret in the first tab");
  const mine = await newsIs(P, (n) => n.tab.length === 1);
  ok(mine.tab.length === 1 && !mine.browser.length, "a grant not remembered: its saved updates in its tab's storage only", mine);

  const H2 = delegateHost({ version: "0.8.13", session: "T".repeat(43) });
  const Q = await Br.tab();
  await Q.navigate(`${site}/agents/?pair=123-456&port=${H2.port}`);
  await Q.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect')`, 30000);
  await Q.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect').click()`);
  await Q.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`, 30000);
  await Q.ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1), box = (t) => [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith(t)).querySelector('input'); for (const t of ['Tasks', 'Remember this agent']) if (!box(t).checked) box(t).click(); [...d.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click(); })()`);
  await connected(Q);
  await Q.until(`document.querySelector('#delegate-switch').textContent === 'Tasks: on'`);
  await startTask(Q, "Secret in the second tab");
  const theirs = await newsIs(Q, (n) => n.browser.length === 1);
  ok(theirs.browser.length === 1 && !theirs.tab.length && !theirs.choices.length, "a second tab, its grant remembered: its updates in this browser's storage, and no choice of Tasks kept", theirs);

  // (each reloads: both grants come back, so both keep theirs; one no grant is left for is removed at page start)
  await P.ev(`(() => { const k = Object.keys(localStorage).find((k) => k.includes(':news:')); localStorage.setItem(k.split(':news:')[0] + ':news:' + 'e'.repeat(32), localStorage.getItem(k)); sessionStorage.setItem(k.split(':news:')[0] + ':news:' + 'f'.repeat(32), localStorage.getItem(k)); })()`);
  await P.navigate(`${site}/agents/`);
  await connected(P);
  const p1 = await newsIs(P, (n) => n.browser.length === 1 && n.tab.length === 1);
  ok(p1.tab.join() === mine.tab.join() && p1.browser.join() === theirs.browser.join() && H.grant?.delegate === true, "back on the page: this tab's grant and the other tab's keep their updates; updates no grant is left for are removed", p1);
  await Q.navigate(`${site}/agents/`);
  await connected(Q);
  const q1 = await news(Q);
  ok(q1.browser.join() === theirs.browser.join() && (await Q.ev(`document.querySelector('#delegate-switch').textContent`)) === "Tasks: off" && !H2.grant?.delegate && !(await Q.ev(`!!document.querySelector('.sbag-dlg')`)), "the remembered agent back: its updates kept, no dialog, and Tasks off until the person turns it on", q1);

  // (gone into the back/forward cache, a page removes nothing, as its connection ends or later: what this tab may restore
  //  is the next page's to say, which does, shown again and loaded afresh)
  await P.ev(`(() => { const k = Object.keys(sessionStorage).find((k) => k.includes(':news:')); sessionStorage.setItem(k.split(':news:')[0] + ':news:' + 'f'.repeat(32), '{}'); window.__left = true; dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })); })()`);
  await sleep(500);
  const cached = await news(P);
  ok(cached.tab.length === 2 && cached.tab.includes(mine.tab[0]) && cached.browser.join() === theirs.browser.join() && await P.ev(`window.__left === true`), "a page that is over: every saved update kept", cached);
  await P.ev(`(dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })), true)`);
  await P.until(`!window.__left && document.readyState === 'complete'`, 30000);
  await connected(P);
  const anew = await newsIs(P, (n) => n.tab.length === 1);
  ok(anew.tab.join() === mine.tab.join() && anew.browser.join() === theirs.browser.join(), "...and the page loaded afresh removes the one no grant is left for", anew);

  await revoke(P);
  const p2 = await newsIs(P, (n) => !n.tab.length);
  ok(!p2.tab.length && p2.browser.join() === theirs.browser.join(), "revoked in the first tab: its updates gone, the second tab's kept", p2);
  await P.navigate(`${site}/agents/?again`);
  await P.until(`!!document.querySelector('#connect')`);
  await sleep(500);
  ok((await news(P)).browser.join() === theirs.browser.join(), "the first tab opened again with no grant: the second tab's still kept");
  await revoke(Q);
  const q2 = await newsIs(Q, (n) => !n.browser.length);
  ok(!q2.browser.length && !q2.choices.length, "revoked in the second tab: its updates gone", q2);
  const left = await P.ev(`JSON.stringify([Object.entries(localStorage), Object.entries(sessionStorage)].flat().filter(([k]) => k.includes(':news:')))`);
  ok(left === "[]", "no saved update is left in either storage", left);
  ok(Q.errors.length === 0, "no page errors in the second tab", Q.errors);
  H2.stop();

  // ---- a page loaded, and left open, with its agent out of reach: the updates go at the grant's own end (each in a
  //      fresh browser, on the test's clock: timers of a minute and more fire only as it moves)
  for (const name of ["not remembered", "remembered", "lost before the reload"]) {
    const remember = name === "remembered", B3 = await browser({ plain: true }), H3 = delegateHost({ version: "0.8.13", session: "U".repeat(43) }), H4 = delegateHost();
    const toAllow = async (T) => {
      await T.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Connect')`, 30000);
      await T.ev(`[...document.querySelectorAll('.sbag-dlg button')].find((b) => b.textContent === 'Connect').click()`);
      await T.until(`[...document.querySelectorAll('.sbag-dlg button')].some((b) => b.textContent === 'Allow')`, 30000);
    };
    try {
      const T0 = 1_800_000_000_000, R = await B3.tab({ clock: true });
      await R.navigate(`${site}/agents/?ui=old`);
      await R.ev(`localStorage.setItem('__sbclock', '${T0}')`);
      await R.navigate(`${site}/agents/?ui=classic&pair=123-456&port=${H3.port}`);
      await toAllow(R);
      await R.ev(`(() => { const d = [...document.querySelectorAll('.sbag-dlg')].at(-1), box = (t) => [...d.querySelectorAll('label')].find((l) => l.textContent.startsWith(t)).querySelector('input'); box('Tasks').click(); if (${remember}) box('Remember this agent').click(); [...d.querySelectorAll('button')].find((b) => b.textContent === 'Allow').click(); })()`);
      await connected(R);
      await H3.call("workspace.create", { path: "/work/notes.txt", content: { text: "alpha\n" } });
      await startTask(R, "Secret of an hour");
      const where = remember ? "browser" : "tab", end = H3.grant.expires;
      const one = await newsIs(R, (n) => n[where].length === 1);
      ok(one[where].length === 1 && end === T0 + 3600_000, name + ": saved, its grant for an hour", { one, end });
      if (name === "lost before the reload") {
        // (stopped under the page: the connection is lost first, and a reload then has no record to come back by)
        H3.stop();
        await R.until(`document.querySelector('#conn-act')?.checkVisibility() && document.querySelector('#conn-act').textContent === 'Reconnect'`, 20000);
        ok((await news(R)).tab.join() === one.tab.join(), name + ": Reconnect offered, the page still open: kept");
        await R.navigate(`${site}/agents/?ui=classic`);
        const gone = await newsIs(R, (n) => !n.tab.length);
        ok(!gone.tab.length, name + ": nothing can restore the grant now: removed at page start", gone);
        continue;
      }
      // (else the agent stops while the person is on another page)
      await R.send("Page.navigate", { url: `${site}/agents/connect/` });
      await R.until(`location.pathname === '/agents/connect/' && document.readyState === 'complete'`, 20000);
      H3.stop();
      await R.navigate(`${site}/agents/?ui=classic`);
      if (remember) await sleep(3000); else await R.until(`document.querySelector('#conn-act')?.checkVisibility() && document.querySelector('#conn-act').textContent === 'Reconnect'`, 20000);
      await R.ev(`window.__sbAdvance(${end - 1})`);
      await sleep(300);
      const before = await news(R);
      ok(before[where].join() === one[where].join() && (await R.ev(`document.querySelector('#connect').textContent`)) !== "Connected", name + ": the page loaded with the agent out of reach, a moment before the end: kept", before);
      const saved = await R.ev(`JSON.stringify([...Object.entries(sessionStorage), ...Object.entries(localStorage)].find(([k]) => k.includes(':news:')))`);
      await R.ev(`window.__sbAdvance(${end})`);
      const after = await newsIs(R, (n) => !n[where].length, 3000);
      ok(!after[where].length, name + ": the end reached with the page open and nothing connected: removed", after);
      if (!remember) {
        // (put back, as if no timer had fired: the next change of the connection finds the grant over by its record)
        await R.ev(`(() => { const e = ${saved}; sessionStorage.setItem(e[0], e[1]); document.querySelector('#connect').click(); })()`);
        await R.until(`!!document.querySelector('.sbag-dlg input[type=text]')`);
        await R.ev(`document.querySelector('.sbag-dlg input[type=text]').value = '${site}/agents/?pair=123-456&port=${H4.port}'`);
        await toAllow(R);
        const over = await newsIs(R, (n) => !n.tab.length, 3000);
        ok(!over.tab.length, name + ": past its end, Reconnect still offered: removed as the connection next changes", over);
      }
      ok(R.errors.length === 0, name + ": no page errors", R.errors);
    } finally { await B3.close(); H3.stop(); H4.stop(); }
  }
  ok(P.errors.length === 0, "no page errors", P.errors);
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await Br.close();
  H.stop();
  server.kill();
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
