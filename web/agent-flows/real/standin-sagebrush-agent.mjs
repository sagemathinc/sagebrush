// ci: none (a stand-in started by test-real-smoke.mjs, not a suite itself)
// A scripted stand-in for sagebrush-agent, for the checks of task-dev-smoke.mjs: no model. It pairs and answers the
// page's tasks.* as web/agents/test-delegate-host.mjs does, prints a pairing link as the agent does, and works on a task
// by script. SMOKE_FAULT: how the run goes wrong (none: it goes well).   bun standin-sagebrush-agent.mjs --origin ORIGIN
import { delegateHost } from "../../agents/test-delegate-host.mjs";
import { blobId } from "../../workspace/tasks-schema.ts";
import { leaveBehind } from "./standin-package.mjs";

const FAULT = process.env.SMOKE_FAULT ?? "", DOC = "Welcome.ipynb";
const origin = process.argv[process.argv.indexOf("--origin") + 1];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
leaveBehind();
const H = delegateHost();
if (FAULT === "lost-merge" || FAULT === "merge-drops-cells") H.hold.add("tasks.merged");
console.log(`Open ${origin}/agents/?pair=123456&port=${H.port}`);

const squares = "1, 4, 9, 16, 25", cubes = "1, 8, 27, 64, 125";
const YESTERDAY = `## Smoke of an earlier run\n\nSquares: ${squares}\n\nCubes: ${cubes}`;
const withCells = (ipynb, ...texts) => {
  const j = JSON.parse(ipynb);
  texts.forEach((t, i) => j.cells.push({ cell_type: "markdown", id: `smoke${i}`, metadata: {}, source: [t] }));
  return JSON.stringify(j, null, 1);
};
const turn = (id, event) => H.emit(id, event);
/** A turn that ends in a proposal; `tool`: how its propose call ends ("ok", "error", or "running": it doesn't). */
async function round(id, n, ipynb, tool = "ok") {
  const outcome = FAULT === `turn-error-${n}` ? "error" : "completed";
  turn(id, { type: "turn_started" });
  turn(id, { type: "turn_info", model: "scripted-stand-in" });
  await sleep(300);
  turn(id, { type: "tool_call_started", call: "p" + n, tool: "tool", name: "propose", summary: "" });
  await H.propose(id, { [DOC]: ipynb });
  if (tool === "running") return;
  turn(id, { type: "tool_call_finished", call: "p" + n, status: tool, duration_ms: 5 });
  turn(id, { type: "turn_usage", usage: { input_tokens: 1, output_tokens: 1 } });
  turn(id, { type: "turn_finished", outcome });
}

for (let seeded = false; !H.tasks.size; await sleep(50)) {
  // (yesterday's run, merged into the person's notebook before this one)
  if (FAULT === "earlier-run" && H.grant && !seeded) {
    seeded = true;
    const r = (await H.call("workspace.read", { path: "/" + DOC })).result;
    const w = await H.call("workspace.write", { path: "/" + DOC, base: r.rev, content: { json: { ...r.content.json, cells: [...r.content.json.cells, { type: "markdown", code: YESTERDAY }] } } });
    if (w.error) console.error("the earlier run's cell was not written: " + JSON.stringify(w.error));
  }
}
const [t] = H.tasks.values();
const start = H.got.find((m) => m.method === "tasks.start").params;
const title = start.prompt.match(/"(Smoke [^"]+)"/)[1];
for (const f of Object.values(t.commits.get(t.base))) f.blob = await blobId(new TextEncoder().encode(f.content));
const base = t.commits.get(t.base)[DOC].content;
if (FAULT === "no-proposal") await sleep(3_600_000);
const one = `## ${title}\n\nSquares: ${squares}`;
// (an earlier run's cell proposed again, or in the notebook already: what a check of the whole preview would find)
const earlier = FAULT === "earlier-cell-proposed" ? [YESTERDAY] : [];
// (a first proposal, then another in the same turn: the one the person reviews is "round 2" already)
if (FAULT === "proposes-twice") {
  turn(t.task, { type: "turn_started" });
  for (const p of ["a", "b"]) {
    turn(t.task, { type: "tool_call_started", call: p, tool: "tool", name: "propose", summary: "" });
    await H.propose(t.task, { [DOC]: withCells(base, p === "a" ? `## ${title}` : one) });
    turn(t.task, { type: "tool_call_finished", call: p, status: "ok", duration_ms: 5 });
    await sleep(500);
  }
  turn(t.task, { type: "turn_finished", outcome: "completed" });
} else await round(t.task, 1, withCells(base, ...earlier, FAULT === "cubes-at-once" ? `${one}\n\nCubes: ${cubes}` : one), { "propose-running": "running", "propose-error": "error" }[FAULT]);
while (!H.asks.length) await sleep(50);
if (FAULT === "proposes-twice") await sleep(3000); // (at work on what was asked)
const missing = FAULT === "earlier-run" || FAULT === "earlier-cell-proposed";
await round(t.task, 2, withCells(base, ...earlier, missing ? one : `${one}\n\nCubes: ${cubes}`));
if (FAULT === "lost-merge" || FAULT === "merge-drops-cells") {
  // (the page wrote the merge and says so once this answers; the notebook put back as it was first, or with the new cell
  //  alone)
  while (!H.held.length) await sleep(20);
  const r = (await H.call("workspace.read", { path: "/" + DOC })).result;
  const w = await H.call("workspace.write", { path: "/" + DOC, base: r.rev, content: { json: { ...r.content.json, cells: r.content.json.cells.filter((c) => String(c.code).includes(title) === (FAULT === "merge-drops-cells")) } } });
  if (w.error) console.error("the notebook was not changed: " + JSON.stringify(w.error));
  H.release();
}
