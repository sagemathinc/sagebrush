// ci: web-artifacts-hosts.1 order=11 runner=bun chrome
// Run all and Run stale belong to the live notebook, never to the past version being read in TimeTravel.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-travel.mjs
import { CODE, ok, suite } from "./notebook-behind-rig.mjs";

await suite(async ({ show, ev, until, press, cell, kernels }) => {
  await show();
  const pane = "#artifacts .pane-host:not([hidden])", past = pane + " .hnb-tt:not([hidden])";
  const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
  await ev(`(() => { const t = ${cell("first")}.querySelector("textarea"); t.focus(); t.value = "x = 2"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await until(`/Saved/.test(${q(pane + " .hnb-saved")}.textContent)`);
  await press(`[...document.querySelectorAll('${pane} [aria-controls]')].map((b) => document.getElementById(b.getAttribute("aria-controls"))?.querySelector('[data-nb="timetravel"]')).find(Boolean)`);
  const older = q(past + ' [aria-label="Older version"]');
  await until(`${older}?.disabled === false`);
  await press(older);
  await until(`${q(past + " .cell textarea")}?.value === ${JSON.stringify(CODE.first)}`);
  await press(q("#artifacts .tab.on"));
  const run = q(pane + ' [data-nb="runall"]'), stale = q(pane + ' [data-nb="runstale"]');
  await press(stale);
  await press(run);
  ok("NT-past", await ev(`${run}.disabled && ${stale}.disabled`) && !(await kernels()), "neither Run button starts the hidden notebook");
  await press(q(past + ' [aria-label="Close TimeTravel"]'));
  ok("NT-back", await ev(`!${run}.disabled && ${q(pane + " .nb-root .cell textarea")}.value === "x = 2"`), "Close brings back the live cell and Run all");
});
