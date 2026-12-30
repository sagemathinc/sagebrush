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

// (each page's interact of one spec, drawn by `make`, with a kernel that keeps every request until told)
const held = [], sent = [];
const slow = {
  generation: 1,
  on() {},
  interact(id, values, sink) { sent.push(JSON.stringify(values)); held.push(sink); sink.start(); },
};
const turn = () => new Promise((r) => setTimeout(r, 0));
const finish = async () => { held.shift()?.done(0); await turn(); await turn(); };
let nextId = 2;
const pages = {
  notebook(controls) {
    const root = document.body.appendChild(document.createElement("div"));
    const nb = createNotebook(root, { mode: "sage", kernel: slow });
    const output = root.appendChild(document.createElement("div"));
    nb.output.interact(output, { id: nextId++, name: "f", controls });
    return output;
  },
  latex(controls) {
    const id = nextId++, preview = document.body.appendChild(document.createElement("div"));
    const at = preview.appendChild(document.createElement("div"));
    at.className = "sageinteract-at";
    at.dataset.ia = JSON.stringify(interactsOf([{ spec: { id, name: "f", controls } }]));
    draw(preview, { kernel: slow, serial: (f) => f() }, Object.assign(new Set([id]), { gen: 1 }));
    return preview;
  },
};
const run = { name: "auto_update", label: "", kind: "button", text: "Run Interact", value: 0, manual: true };
const slider = (name, min, max, step, value, more = {}) => ({ name, label: name, kind: "slider", min, max, step, value, ints: false, ...more });
const button = (box) => [...box.querySelectorAll("button")].find((b) => b.textContent === "Run Interact");
const put = (el, x) => { el.value = String(x); for (const e of ["input", "change"]) el.dispatchEvent(new Event(e, { bubbles: true })); };
function same(what, want) {
  const got = sent.splice(0).map((v) => JSON.parse(v));
  if (JSON.stringify(got) !== JSON.stringify(want)) throw Error(what + ": sent " + JSON.stringify(got) + ", not " + JSON.stringify(want));
}
// slider(0, 10, 2, 3), (0, 2*pi) and others between two steps: a control nobody moved sends its start as Python gave it
async function untouched(page, make) {
  for (const [c, more] of [
    [slider("z", 0, 10, 2, 3, { ints: true })],
    [slider("z", 0, 2 * Math.PI, 0.1, Math.PI)],
    [{ ...slider("z", 0, 1, 0.25, [0.1, 0.9]), kind: "range" }],
    [{ name: "z", label: "z", kind: "selector", value: 60, options: Array.from({ length: 70 }, (_, i) => "o" + i) }],
  ]) {
    const box = make([c, slider("w", 0, 1, 0.1, 0.35), run]);
    button(box).click(); await turn();
    same(page + " untouched", [{ z: c.value, w: 0.35, auto_update: 1 }]);
    await finish();
    // (another control moved: this one still at its start)
    put([...box.querySelectorAll("input[type=range]")].at(-1), 0.5);
    button(box).click(); await turn();
    same(page + " another moved", [{ z: c.value, w: 0.5, auto_update: 2 }]);
    await finish();
  }
  // (one handle of a range moved: the other at its start, and never passed)
  const box = make([{ ...slider("z", 0, 1, 0.25, [0.1, 0.9]), kind: "range" }, run]);
  const [lo, hi] = box.querySelectorAll("input[type=range]");
  put(hi, 0.5); button(box).click(); await turn();
  same(page + " a range's upper handle", [{ z: [0.1, 0.5], auto_update: 1 }]);
  await finish();
  put(lo, 1); button(box).click(); await turn();
  // (the notebook stops a handle at the other; the preview takes the two in order)
  same(page + " a range's lower handle past the upper", [{ z: page === "latex" ? [0.5, 1] : [0.5, 0.5], auto_update: 2 }]);
  await finish();
}
// z = [1, 2, 3]: clicks at 1 and at 2 while the first runs, then 3 chosen and not submitted
async function queued(page, make) {
  const box = make([{ name: "z", label: "z", kind: "selector", value: 0, options: ["1", "2", "3"] }, run]);
  const select = box.querySelector("select");
  button(box).click(); await turn();
  put(select, 1); button(box).click();
  put(select, 0); button(box).click();
  put(select, 2); await turn();
  same(page + " while the first runs", [{ z: 0, auto_update: 1 }]);
  await finish(); await finish(); await finish();
  same(page + " queued clicks", [{ z: 1, auto_update: 2 }, { z: 0, auto_update: 3 }]);
  if (held.length) throw Error(page + ": a run nobody asked for");
  button(box).click(); await turn();
  same(page + " a later click", [{ z: 2, auto_update: 4 }]);
  // (a Stop drops the clicks waiting)
  button(box).click(); held.shift().stopped("stopped"); await turn(); await turn();
  same(page + " after a Stop", []);
  button(box).click(); await turn();
  same(page + " a click after a Stop", [{ z: 2, auto_update: 6 }]);
  await finish();
}

async function main() {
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
  const wrong = [];
  for (const [page, make] of Object.entries(pages)) for (const t of [untouched, queued]) {
    try { await t(page, make); } catch (e) { wrong.push(e.message); }
    held.length = sent.length = 0;
  }
  if (wrong.length) throw Error(wrong.join("; "));
  document.body.textContent = "manual controls passed";
}
main().catch((e) => { document.body.textContent = String(e.stack); });
