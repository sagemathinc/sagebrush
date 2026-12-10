// ci: none (a real model: run nightly on the lane VM, never in CI)
// Task mode with a real model, as a person does it: start sagebrush-agent on this computer, open the link it prints,
// Connect, Allow (tasks ticked), type the task in the message box, Task… → Run in background; the proposal arrives;
// review it; Ask for changes; round 2; Merge; the notebook has both changes. Timed at each step.
//
//   AGENT="npx -y https://agents.sagebrush.cloud/agents/sagebrush-agent-<ver>.tgz" CDP=9333 \
//     [ORIGIN=https://dev.sagebrush.space] node task-dev-smoke.mjs
//
// The Claude Code sign-in is the environment's own (CLAUDE_CONFIG_DIR); nothing here reads or passes credentials.
import { spawn } from "node:child_process";

const ORIGIN = process.env.ORIGIN ?? "https://dev.sagebrush.space";
const CDP = Number(process.env.CDP ?? 9333);
const STEP_MS = Number(process.env.STEP_MS ?? 240_000);
const DOC = "Welcome.ipynb";
const t0 = Date.now(), at = {};
const mark = (k) => { at[k] ??= Date.now() - t0; };
const results = [];
const ok = (c, msg, extra) => { results.push(!!c); console.log((c ? "ok   " : "FAIL ") + msg + (!c && extra !== undefined ? " " + JSON.stringify(extra).slice(0, 400) : "")); return !!c; };

async function tab() {
  const t = await (await fetch(`http://127.0.0.1:${CDP}/json/new?about:blank`, { method: "PUT" })).json();
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
  let n = 0; const pend = new Map();
  ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise((r) => { const id = ++n; pend.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.result?.value;
  const until = async (js, ms = STEP_MS) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(js).catch(() => false)) return true; await new Promise((r) => setTimeout(r, 250)); } return false; };
  return { send, ev, until, close: async () => { ws.close(); await fetch(`http://127.0.0.1:${CDP}/json/close/${t.id}`).catch(() => {}); } };
}
// (page helpers: a visible button by its text, last one wins (the dialog's))
const H = `window.__b = (t, root = document) => [...root.querySelectorAll("button")].filter((b) => b.offsetParent && b.textContent.trim() === t).pop();
  window.__dlg = () => [...document.querySelectorAll("dialog")].filter((d) => d.open).pop();`;

// ---- the agent
const agent = spawn("bash", ["-c", `${process.env.AGENT ?? "sagebrush-agent"} --origin ${ORIGIN} --port 0`], { env: (({ ANTHROPIC_BASE_URL, ANTHROPIC_API_KEY, ...e }) => e)(process.env), stdio: ["ignore", "pipe", "pipe"] });
const link = await new Promise((resolve) => {
  let out = "";
  const done = setTimeout(() => resolve(null), 180_000);
  agent.stdout.on("data", (d) => { out += d; const m = out.match(/https:\/\/\S+\/agents\/\?pair=[A-Z0-9]+&port=\d+/); if (m) { clearTimeout(done); resolve(m[0]); } });
  agent.on("exit", () => { clearTimeout(done); resolve(null); });
});
mark("link");
let P = null;
try {
  if (!ok(!!link, "the agent printed its link")) throw new Error("no link");
  P = await tab();
  await P.send("Page.navigate", { url: link });
  ok(await P.until(`${H} !!__b("Connect", __dlg())`, 60_000), "the link opens Connect");
  await P.ev(`${H} __b("Connect", __dlg()).click()`);
  ok(await P.until(`${H} !!__b("Allow")`, 30_000), "Allow this agent?");
  // (Everything; tasks ticked where the dialog asks)
  await P.ev(`${H} (() => { const d = [...document.querySelectorAll(".sbag-dlg")].at(-1); const t = [...d.querySelectorAll("label")].find((l) => /^(Tasks|Delegate tasks)$/.test(l.textContent.trim()))?.querySelector("input"); if (t && !t.checked) t.click(); __b("Allow", d).click(); return true; })()`);
  ok(await P.until(`document.querySelector("#connect")?.textContent === "Connected"`, 30_000), "connected"); mark("connected");
  // (tasks on: already, from the Allow dialog, or by the switch and its confirmation)
  if (await P.ev(`/: off$/.test(document.querySelector("#delegate-switch")?.textContent ?? "")`)) {
    await P.ev(`document.querySelector("#delegate-switch").click()`);
    await P.until(`${H} !!__b("Turn on", __dlg())`, 10_000);
    await P.ev(`${H} __b("Turn on", __dlg()).click()`);
  }
  ok(await P.until(`/: on$/.test(document.querySelector("#delegate-switch")?.textContent ?? "")`, 30_000), "tasks on");
  // ---- the task: typed in the message box, then Task…
  const TASK = `In ${DOC}, add one markdown cell at the very end titled "Smoke ${new Date().toISOString().slice(0, 16)}" that lists the squares of 1 to 5. Change nothing else.`;
  await P.ev(`(document.querySelector("#editor textarea") ?? document.querySelector("#editor .mb-block"))?.click?.(), document.querySelector("#editor textarea")?.focus(), true`);
  await P.send("Input.insertText", { text: TASK });
  await P.ev(`document.querySelector("#delegate").click()`);
  ok(await P.until(`!!document.querySelector("dialog.sheet[open]")`, 10_000), "the task dialog");
  await P.ev(`(() => { const d = document.querySelector("dialog.sheet[open]"); const has = [...d.querySelectorAll(".docs li")].some((l) => l.dataset.path === ${JSON.stringify(DOC)}); if (!has) { const i = d.querySelector("#delegate-add"); i.value = ${JSON.stringify(DOC)}; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); } d.querySelector("button[type=submit]").click(); return true; })()`);
  ok(await P.until(`!!document.querySelector("#task-view")?.offsetParent`, 30_000), "the task started: its view"); mark("started");
  ok(await P.until(`document.querySelector("#task-view .chip")?.textContent === "Proposal ready"`), "Proposal ready"); mark("proposal");
  const unknown = await P.ev(`[...document.querySelectorAll("#task-view summary")].filter((s) => /propose/.test(s.textContent) && /unknown/.test(s.textContent)).length`);
  ok(unknown === 0, "the propose step finished (not unknown)");
  // ---- review, Ask for changes, round 2
  await P.ev(`document.querySelector("#task-view .proposal-card").click()`);
  ok(await P.until(`/Smoke \\d{4}-/.test(document.querySelector("dialog.proposal[open]")?.textContent ?? "")`, 30_000), "the proposal's diff shows the new cell (its asked-for title)");
  await P.ev(`${H} __b("Ask for changes", __dlg()).click()`);
  await P.until(`!!document.querySelector("#delegate-note")`, 10_000);
  await P.ev(`(() => { const t = document.querySelector("#delegate-note"); t.value = "Also list the cubes of 1 to 5 in the same cell."; t.dispatchEvent(new Event("input")); return true; })()`);
  await P.ev(`${H} __b("Send to the task", __dlg()).click()`);
  // (the new round's own heading, not the "working on round 2" note the send leaves)
  ok(await P.until(`document.querySelector("dialog.proposal[open] .sbpv h3")?.textContent === "Proposal, round 2"`), "round 2 replaces the proposal in place"); mark("round2");
  ok(await P.until(`/\\b125\\b/.test(document.querySelector("dialog.proposal[open]")?.textContent ?? "")`, 30_000), "round 2's diff has the asked-for change (5 cubed, 125)");
  // ---- merge
  await P.until(`${H} !__b("Merge", __dlg())?.getAttribute("aria-disabled")`, 30_000);
  await P.ev(`${H} __b("Merge", __dlg()).click()`);
  ok(await P.until(`document.querySelector("#task-view .chip")?.textContent === "Merged"`, 60_000), "Merged"); mark("merged");
} catch (e) {
  ok(false, "the run", String(e));
} finally {
  await P?.close();
  agent.kill("SIGINT");
}
console.log(JSON.stringify({ origin: ORIGIN, ms: at }));
const failed = results.filter((x) => !x).length;
console.log(failed ? `${failed} failed` : "all passed");
process.exit(failed ? 1 : 0);
