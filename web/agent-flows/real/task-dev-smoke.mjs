// ci: none (a real model: run nightly on the lane VM, never in CI; its checks are tested by test-real-smoke.mjs)
// A background task with a real model, as a person does it: start sagebrush-agent on this computer, open the link it
// prints, Connect, Allow, turn tasks on, type the task in the message box and start it as a task; the proposal arrives;
// review it; Ask for changes; round 2; Merge; the saved notebook has both changes. Timed at each step.
//
//   AGENT="npx -y https://agents.sagebrush.cloud/agents/sagebrush-agent-<ver>.tgz" [CHROME=chromium] \
//     [ORIGIN=https://dev.sagebrush.space] node task-dev-smoke.mjs
//
// STEP_MS: how long each round may take; BUDGET_MS: the whole run's deadline. The Claude Code sign-in is the
// environment's own (CLAUDE_CONFIG_DIR); nothing here reads or passes credentials.
// The page is read by its ids, classes and states, not its labels: those are being renamed (Delegate to Tasks).
import { randomBytes } from "node:crypto";
import { launchAgent, linkIn, openBrowser, savedCells, scenario } from "./smoke.mjs";

const ORIGIN = process.env.ORIGIN ?? "https://dev.sagebrush.space";
const STEP_MS = Number(process.env.STEP_MS ?? 240_000);
const BUDGET_MS = Number(process.env.BUDGET_MS ?? 2 * STEP_MS + 180_000);
/** How long the propose call and its turn have to finish once the proposal shows. */
const SETTLE_MS = Math.min(30_000, STEP_MS);
const DOC = "Welcome.ipynb";
// (this run's own title, in letters only: no earlier run's cell has it, and it holds none of the numbers looked for)
const TITLE = "Smoke " + [...randomBytes(12)].map((b) => String.fromCharCode(97 + (b % 26))).join("");
const SQUARES = [1, 4, 9, 16, 25], CUBES = [1, 8, 27, 64, 125];
const lists = (text, numbers) => numbers.every((n) => new RegExp(`(?<!\\d)${n}(?!\\d)`).test(text));
const VIEW = `document.querySelector("#task-view")`, DIALOG = `document.querySelector("dialog.proposal[open]")`;
let info = { model: null, tools: [], tokens: null };

async function body({ ok, must, mark, ending }) {
  const page = await openBrowser();
  ending(page.close);
  // (the person has used the site: its Welcome notebook is in their workspace)
  await page.navigate(ORIGIN + "/");
  must(await page.until(`window.sagebrush.workspace.read("/${DOC}").then(() => true)`, 60_000), `the person's workspace has ${DOC}`);

  // ---- the agent
  const agent = launchAgent("bash", () => ["-c", `${process.env.AGENT ?? "sagebrush-agent"} --origin ${ORIGIN} --port 0`]);
  ending(agent.close);
  const link = await new Promise((resolve) => {
    let out = "";
    agent.child.stdout.setEncoding("utf8").on("data", (d) => { out = (out + d).slice(-20_000); const l = linkIn(out, ORIGIN, "/agents/"); if (l) resolve(l); });
    void agent.exited.then(() => resolve(null));
  });
  must(link, "the agent printed its link", agent.stderr().slice(-300));
  mark("link");

  // ---- Connect, Allow, tasks on (from the Allow dialog, or by the switch and its confirmation)
  await page.navigate(link);
  const primary = `[...document.querySelectorAll(".sbag-box")].at(-1)?.querySelector("button.primary")`;
  must(await page.until(`!!(${primary})`, 60_000), "the link opens Connect");
  await page.ev(`(${primary}.click(), true)`);
  must(await page.until(`!!document.querySelector(".sbag-box .folders")`, 30_000), "Allow this agent?");
  await page.ev(`([...document.querySelectorAll(".sbag-box")].at(-1).querySelectorAll("button.primary")).forEach((b) => b.click()), true`);
  must(await page.until(`document.querySelector("#connect")?.textContent === "Connected"`, 30_000), "connected");
  mark("connected");
  const on = `document.querySelector("#delegate-switch")?.getAttribute("aria-pressed")`;
  must(await page.until(`${on} != null && !!document.querySelector("#delegate-switch").offsetParent`, 30_000), "the page offers tasks with this agent");
  if (!(await page.until(`${on} === "true"`, 3000))) {
    await page.ev(`(${on} === "false" && document.querySelector("#delegate-switch").click(), true)`);
    await page.until(`!!document.querySelector("dialog.delegate-dlg[open] button[value=ok]") || ${on} === "true"`, 10_000);
    await page.ev(`(${on} === "false" && document.querySelector("dialog.delegate-dlg[open] button[value=ok]")?.click(), true)`);
  }
  must(await page.until(`${on} === "true"`, 30_000), "tasks on");

  // ---- the task: typed in the message box (its textarea is there once a real click on its block starts it), then started
  const task = `In ${DOC}, add one markdown cell at the very end titled "${TITLE}" that lists the squares of 1 to 5. Change nothing else.`;
  must(await page.until(`!!document.querySelector("#editor .mb-block, #editor textarea")`, 30_000), "the message box");
  if (await page.ev(`!!document.querySelector("#editor textarea")`)) await page.ev(`(document.querySelector("#editor textarea").focus(), true)`);
  else {
    const p = await page.ev(`(() => { const r = document.querySelector("#editor .mb-block").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    for (const type of ["mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, ...p, button: "left", clickCount: 1 });
  }
  await page.until(`!!document.activeElement?.closest("#editor")`, 10_000);
  await page.send("Input.insertText", { text: task });
  must(await page.until(`document.querySelector("#editor textarea")?.value === ${JSON.stringify(task)} && document.querySelector("#delegate").getAttribute("aria-disabled") === null`, 10_000), "the task is typed in the message box");
  await page.ev(`(document.querySelector("#delegate").click(), true)`);
  must(await page.until(`!!document.querySelector("dialog.sheet[open]")`, 10_000), "the task dialog");
  await page.ev(`(() => { const d = document.querySelector("dialog.sheet[open]"); if (![...d.querySelectorAll(".docs li")].some((l) => l.dataset.path === ${JSON.stringify(DOC)})) { const i = d.querySelector("#delegate-add"); i.value = ${JSON.stringify(DOC)}; i.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter" })); } d.querySelector("button[type=submit]").click(); return true; })()`);
  const started = await page.until(`!document.querySelector("dialog.sheet[open]") && !!${VIEW}?.offsetParent`, 30_000);
  must(started, "the task started: its view", started || (await page.ev(`document.querySelector("dialog.sheet[open] .msg")?.textContent`)));
  mark("started");

  // ---- a round: its proposal, and the call and the turn that made it, finished
  const chip = `${VIEW}?.querySelector(".task-head .chip")`;
  const turns = () => page.ev(`(() => { const v = ${VIEW}, name = (d) => { const s = d.querySelector("summary").cloneNode(true); s.querySelectorAll("code, .meta").forEach((x) => x.remove()); return s.textContent.replace(/^\\W+/, "").trim(); };
    return { tools: [...v.querySelectorAll("details.tool")].map((d) => ({ name: name(d), status: d.classList[1] })), going: v.querySelectorAll(".spinner, .status.working").length, error: v.querySelector(".turn-error")?.textContent ?? null, interrupted: [...v.querySelectorAll(".turn > .status")].some((s) => s.textContent === "Interrupted"),
      model: v.querySelector(".who-info")?.textContent ?? null, tokens: [...v.querySelectorAll(".status.done summary")].map((s) => s.textContent).filter((t) => /tokens/.test(t)) }; })()`);
  const finished = async (round) => {
    let t = null, good = false;
    for (const end = Date.now() + SETTLE_MS; !good && Date.now() < end; await new Promise((r) => setTimeout(r, 200))) {
      t = await turns();
      const proposes = t.tools.filter((x) => /propose/.test(x.name));
      good = proposes.at(-1)?.status === "ok" && proposes.filter((x) => x.status === "ok").length >= round && !t.going && !t.error && !t.interrupted;
    }
    info = { model: t.model, tools: t.tools.map((x) => x.name), tokens: t.tokens };
    must(good, `round ${round}: its propose call succeeded, and its turn finished`, t);
  };
  // (this run's own cell in the diff shown, as the proposal has it: its kept and added lines)
  const cell = `[...(${DIALOG}?.querySelectorAll(".sbpv .cell.add, .sbpv .cell.chg") ?? [])].map((c) => [...c.querySelectorAll(".l, .l\\\\+")].map((l) => l.textContent).join("\\n")).filter((t) => t.includes(${JSON.stringify(TITLE)}))`;
  const cellShown = async () => { await page.until(`(${cell}).length > 0`, 30_000); return page.ev(cell); };

  await page.until(`!!${chip} && !${chip}.classList.contains("working")`, STEP_MS);
  must(await page.ev(`${chip}.classList.contains("proposal")`), "a proposal is ready", await page.ev(`${chip}?.textContent`));
  mark("proposal");
  await finished(1);
  await page.ev(`(${VIEW}.querySelector(".proposal-card").click(), true)`);
  const first = await cellShown();
  must(first.length === 1 && lists(first[0], SQUARES), "the proposal's diff has the new cell, with the squares", first);

  // ---- Ask for changes, round 2 (its own heading, not the "working on round 2" note the send leaves)
  const act = (name) => `${DIALOG}?.querySelector('button[data-act="${name}"]')`;
  must(await page.until(`${act("ask")}?.getAttribute("aria-disabled") === null`, 30_000), "Ask for changes is offered");
  await page.ev(`(${act("ask")}.click(), true)`);
  must(await page.until(`!!document.querySelector("#delegate-note")`, 10_000), "its note");
  await page.ev(`(() => { const t = document.querySelector("#delegate-note"); t.value = "Also list the cubes of 1 to 5 in the same cell."; t.dispatchEvent(new Event("input")); t.closest(".ask-block").querySelector("button.primary").click(); return true; })()`);
  must(await page.until(`${DIALOG}?.querySelector(".sbpv h3")?.textContent.endsWith("round 2")`, STEP_MS), "round 2 replaces the proposal in place", await page.ev(`${chip}?.textContent`));
  mark("round2");
  await finished(2);
  const second = await cellShown();
  must(second.length === 1 && lists(second[0], SQUARES) && lists(second[0], CUBES), "round 2's diff has the asked-for cubes, in the new cell, beside the squares", second);

  // ---- Merge: said by the page, and there in the saved notebook
  must(await page.until(`${act("merge")}?.getAttribute("aria-disabled") === null`, 30_000), "Merge is offered");
  await page.ev(`(${act("merge")}.click(), true)`);
  must(await page.until(`${chip}?.classList.contains("merged")`, 60_000), "the page says it is merged", await page.ev(`${DIALOG}?.querySelector("[role=status]")?.textContent`));
  mark("merged");
  const saved = (await savedCells(page, ORIGIN, "/" + DOC)).filter((c) => c.code.includes(TITLE));
  ok(saved.length === 1 && saved[0].type === "markdown" && lists(saved[0].code, SQUARES) && lists(saved[0].code, CUBES), "the saved notebook has the new cell once, with the squares and the cubes", saved);
}

await scenario({ ms: BUDGET_MS, body, summary: () => ({ origin: ORIGIN, ...info }) });
