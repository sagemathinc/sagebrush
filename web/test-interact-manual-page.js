// rewritten from public sources: Sage 10.10 printed answers.
import { createNotebook } from "./notebook/notebook.js";
import { draw, interactsOf } from "./latex/interact.ts";

const spec = {
  id: 1, name: "manual", controls: [
    { name: "z", label: "z", kind: "selector", value: 0, options: ["1", "2", "3"] },
    { name: "auto_update", label: "", kind: "button", text: "Run Interact", value: 0, manual: true },
  ],
};
const calls = [];
const kernel = {
  generation: 1,
  on() {},
  interact(id, values, sink) {
    calls.push([id, values.z, values.auto_update]);
    sink.start();
    sink.out("ran");
    sink.done(0);
  },
};
function check(root, event) {
  const select = root.querySelector("select");
  const button = root.querySelector("button");
  if (button.textContent !== "Run Interact") throw Error("missing manual button");
  calls.length = 0;
  for (const index of [1, 2]) {
    select.selectedIndex = index;
    select.dispatchEvent(new Event(event, { bubbles: true }));
    if (calls.length !== index - 1) throw Error("ran on edit");
    button.click();
  }
  if (JSON.stringify(calls) !== "[[1,1,1],[1,2,2]]") throw Error(JSON.stringify(calls));
}

try {
  const root = document.body.appendChild(document.createElement("div"));
  const notebook = createNotebook(root, { mode: "sage", kernel });
  const output = root.appendChild(document.createElement("div"));
  notebook.output.interact(output, spec);
  check(output, "change");
  const preview = document.body.appendChild(document.createElement("div"));
  const at = preview.appendChild(document.createElement("div"));
  at.className = "sageinteract-at";
  at.dataset.ia = JSON.stringify(interactsOf([{ spec }]));
  const ids = Object.assign(new Set([1]), { gen: 1 });
  draw(preview, { kernel, serial: f => f() }, ids);
  check(preview, "input");
  document.body.textContent = "manual controls passed";
} catch (e) {
  document.body.textContent = String(e.stack);
}
