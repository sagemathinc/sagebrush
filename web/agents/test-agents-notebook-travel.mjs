// ci: web-artifacts-hosts.1 order=11 runner=bun chrome
// Run all and Run stale belong to the live notebook, never to the past version being read in TimeTravel.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-notebook-travel.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { CODE, file, ok, suite } from "./notebook-behind-rig.mjs";

await suite(async ({ show, ev, until, press, cell, kernels, key }) => {
  await show();
  const pane = "#artifacts .pane-host:not([hidden])", past = pane + " .hnb-tt:not([hidden])";
  const q = (sel) => `document.querySelector(${JSON.stringify(sel)})`;
  await ev(`(() => { const t = ${cell("first")}.querySelector("textarea"); t.focus(); t.value = "x = 2"; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
  await until(`/Saved/.test(${q(pane + " .hnb-saved")}.textContent)`);
  // A search already in flight must not offer to insert examples into the hidden live notebook.
  const search = q(pane + ' [data-nb="docsearch"]'), results = `document.getElementById(${search}.getAttribute("aria-controls"))`;
  const look = `${search}.dispatchEvent(new Event("input", { bubbles: true }))`;
  await ev(`(${search}.value = "print", ${look})`);
  await until(`!${results}.hidden`);
  await ev(`(${search}.value = "range", ${look}, [...document.querySelectorAll('${pane} [aria-controls]')].map((b) => document.getElementById(b.getAttribute("aria-controls"))?.querySelector('[data-nb="timetravel"]')).find(Boolean).click(), true)`);
  const older = q(past + ' [aria-label="Older version"]');
  await until(`${older}?.disabled === false`);
  ok("NT-search", await ev(`${results}.hidden`), "late function results stay closed while reading a version");
  await press(older);
  await until(`${q(past + " .cell textarea")}?.value === ${JSON.stringify(CODE.first)}`);
  await press(q("#artifacts .tab.on"));
  const shown = () => ev(`[...document.querySelectorAll('${pane} .nb-root')].filter(n => n.offsetWidth).map(n => n.querySelector(".cell textarea")?.value)`);
  const editors = await shown();
  ok("NT-view", editors.length === 1 && editors[0] === CODE.first, "selecting the tab leaves just the older notebook visible", editors);
  // More starts with two disabled commands in TimeTravel. Use the actual toolbar and Space.
  const more = q(pane + ' [data-nb="morebtn"]'), menu = `document.getElementById(${more}.getAttribute("aria-controls"))`;
  const open = async () => {
    await ev(`(${more}.focus(), true)`);
    await key(" ", "Space", 32);
  };
  const first = `${menu}.querySelector('[data-nb="restart"]')`, last = `${menu}.querySelector('[data-group="help"]')`;
  const focused = (item) => ev(`document.activeElement === ${item}`);
  await open();
  ok("NT-more", await focused(first), "Space puts focus on the first available command");
  await key("Escape", "Escape", 27);
  ok("NT-escape", await ev(`${menu}.hidden`) && await focused(more), "Escape closes More and returns focus");
  if (await ev(`${menu}.hidden`)) await open();
  for (const [k, vk, from, to] of [["ArrowUp", 38, first, last], ["ArrowDown", 40, last, first], ["Home", 36, last, first], ["End", 35, first, last]]) {
    await ev(`(${from}.focus(), true)`);
    await key(k, k, vk);
    ok("NT-" + k, await focused(to), k + " goes to the available command at the other end");
  }
  await key("Escape", "Escape", 27);
  // Temporarily switch off the remaining commands too.
  await ev(`(() => {
    const buttons = ${menu}.querySelectorAll("button:enabled");
    for (const b of buttons) { b.dataset.forTest = ""; b.disabled = true; }
  })()`);
  await open();
  ok("NT-empty", await focused(menu), "More itself takes focus when all commands are disabled");
  await key("Escape", "Escape", 27);
  ok("NT-empty-escape", await ev(`${menu}.hidden`) && await focused(more), "Escape still closes More and returns focus");
  await ev(`for (const b of ${menu}.querySelectorAll("[data-for-test]")) { b.disabled = false; delete b.dataset.forTest; }`);
  const run = q(pane + ' [data-nb="runall"]'), stale = q(pane + ' [data-nb="runstale"]');
  await press(stale);
  await press(run);
  ok("NT-past", await ev(`${run}.disabled && ${stale}.disabled`) && !(await kernels()), "neither Run button starts the hidden notebook");
  await press(q(past + ' [aria-label="Close TimeTravel"]'));
  const live = await shown();
  ok("NT-back", live.length === 1 && live[0] === "x = 2" && await ev(`!${run}.disabled`), "Close brings back the live cell and Run all");
  // the language: of the version looked at, also while the notebook's own is changed elsewhere; closed, the notebook's
  const lang = q(pane + ' [data-nb="mode"]') + ".value", langs = [await ev(lang)];
  await ev(`(document.getElementById(${more}.getAttribute("aria-controls")).querySelector('[data-nb="timetravel"]').click(), true)`);
  await until(`${older}?.disabled === false`);
  await press(older);
  await until(`${q(past + " .cell textarea")}?.value === ${JSON.stringify(CODE.first)}`);
  const doc = JSON.parse(readFileSync(file, "utf8"));
  doc.metadata.kernelspec = { name: "sagemath", display_name: "SageMath", language: "sage" };
  doc.cells[0].source = "x = 3";
  writeFileSync(file, JSON.stringify(doc));
  await until(`[...document.querySelectorAll('${pane} .cell textarea')].some((t) => t.value === "x = 3")`);
  langs.push(await ev(lang));
  await press(q(past + ' [aria-label="Close TimeTravel"]'));
  langs.push(await ev(lang));
  ok("NT-language", langs.join() === "python,python,sage", "the menu says the older version's language while the file's is changed, and the notebook's once it's closed", langs);
});
