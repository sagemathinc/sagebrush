// Editing the outer space. History holds file data only. The renderer owns separate, mutable
// nodes (textures, cached file contents and cyclic links never go through JSON).
import * as THREE from "three";
import { render as markdown } from "../../markdown.ts";
import { cayley } from "./cayley.ts";
import { editor } from "./code.ts";
import { copyOwn, type WriteSpace } from "./files.ts";
import { checkSpace, jsonSize, LIMITS } from "./read.ts";
import { defaults, defaultBindings, preset } from "./patterns.ts";
import { sizeOf } from "./sizes.ts";
import { SIGN, standY } from "./ground.ts";

type Point = [number, number];
const snap = (x: number) => Math.abs(x - Math.round(x)) < 0.23 ? Math.round(x) : Math.round(x * 100) / 100;

const resultFields = ["output", "outputError", "displays", "png", "svg", "scene", "surface"];
export function hasOutput(n) {
  return resultFields.some(k => n[k] != null);
}
export function clearOutput(n) {
  delete n.ranAt;
  for (const k of resultFields) delete n[k];
}

// Keep the implicit programs in history without adding boards to the layout or
// taking a field name from the file. Once edited, write ordinary code objects.
const programs = Symbol("default programs");
function fileData(doc, withOutput = n => n) {
  if (!doc[programs]) return doc;
  const { [programs]: extra, ...data } = doc;
  if (!data.textures) return data;
  const bound = new Set(Object.values(data.textures));
  const sources = extra.filter(n => bound.has(n.id) || n.text !== preset(n).text || n.lang !== preset(n).lang);
  return { ...data, nodes: [...data.nodes, ...sources.map(withOutput)] };
}

export function editSpace(root: HTMLElement, view) {
  const part = <T extends HTMLElement = HTMLButtonElement>(name: string) => root.querySelector<T>(`[data-c="${name}"]`)!;
  const toggle = part("edit"), tools = part("tools"), hint = part("hint"), saved = part("saved"), kinds = part("kinds");
  const pick = part<HTMLSelectElement>("pick"), dialog = part<HTMLDialogElement>("compose"), form = dialog.querySelector("form")!;
  const name = part<HTMLInputElement>("name"), lang = part<HTMLSelectElement>("language"), preview = part("preview");
  const draft = part("draft"), problem = part("problem"), apply = part("apply");
  const canvas: HTMLCanvasElement = view.canvas, camera: THREE.PerspectiveCamera = view.camera;
  let active = false, linking = false, saving = false, conflict = false, changed = false;
  let doc, clean, write: WriteSpace | undefined, file = "", index = -1, edge = -1;
  let loading = false, pending: (() => void) | undefined;
  // A copy gets a new image cache key. Carry the latest result of each default
  // across that change, only for the exact program revision that produced it.
  const pictures = new Map();
  function withPicture(n) {
    const last = pictures.get(n.id);
    return last?.program === n ? { ...n, ...last.image } : n;
  }
  const dirty = () => doc !== clean || changed || !!pending;
  const node = () => doc?.nodes[index];
  const edges = () => doc.edges ?? [];
  const point = (i: number): Point => [view.objects[i].position.x, view.objects[i].position.z];
  const status = () => {
    // The frame may have received several revisions while this draft was open.
    // Finish the current undo, dialog close or save before installing the latest one.
    if (pending && doc === clean && !changed && !saving) queueMicrotask(() => {
      if (doc === clean && !changed && !saving) pending?.();
    });
    saved.textContent = saving ? "Saving…" : dirty() ? "● Unsaved" : write ? "✓ Saved" : "Read only";
    saved.classList.toggle("dirty", dirty());
    toggle.classList.toggle("dirty", dirty());
    toggle.textContent = loading ? "loading…" : active ? "Done" : dirty() ? "Edit · Unsaved" : "Edit";
    toggle.setAttribute("aria-pressed", String(active));
    part("undo").disabled = !past.length;
    part("redo").disabled = !future.length;
    part("save").textContent = write ? "Save" : "Save a copy";
    part("save").disabled = loading || saving || (!!write && !dirty());
    part("copy").hidden = !write || !conflict;
    part("copy").disabled = loading || saving;
  };
  const warn = (s: string) => { hint.textContent = s; };
  addEventListener("beforeunload", (e) => { if (dirty() || saving) { e.preventDefault(); e.returnValue = true; } });

  // One mesh around the selected face and a ring at its foot, independent of the theme.
  const outline = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry()), new THREE.LineBasicMaterial({ depthTest: false }));
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.9, 1.05, 48).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  // A live lead from the source to the pointer. Over a target it locks onto its centre.
  const lead = new THREE.Line(new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3()]),
    new THREE.LineDashedMaterial({ color: 0xffb222, dashSize: 0.35, gapSize: 0.16, depthTest: false }));
  lead.computeLineDistances();
  lead.frustumCulled = false;
  lead.renderOrder = 4;
  const grid = new THREE.GridHelper(16, 16, 0x17b798, 0x6995a0);
  grid.material.transparent = true;
  grid.material.opacity = 0.55;
  outline.renderOrder = 3;
  const mark = (blocked = false) => {
    if (!active || !node()) return;
    const o = view.objects[index], [w, h, d] = sizeOf(node());
    outline.position.copy(o.position);
    outline.scale.set(w + 0.13, h + 0.13, d + 0.13);
    const x = o.position.x, z = o.position.z, y = view.groundAt(x, z);
    ring.position.set(x, y + 0.13, z);
    grid.position.set(Math.round(x), y + 0.04, Math.round(z));
    const color = blocked ? 0xff5429 : linking ? 0xffb222 : 0x00c59d;
    ring.material.color.setHex(color);
    outline.material.color.setHex(color);
  };
  const past = [], future = [];
  let bytes = 0;
  function menu(open: boolean) {
    kinds.hidden = !open;
    part("add").setAttribute("aria-expanded", String(open));
    if (open) part("note").focus();
  }
  function refresh(message = "") {
    status();
    view.scene.remove(outline, ring, grid, lead);
    if (!active) return;
    menu(false);
    const n = node(), e = edges()[edge];
    part("text").disabled = !n || !["note", "code", "plot3d", "math"].includes(n.kind) || !!n.cell;
    part("link").disabled = !n || doc.nodes.length < 2;
    part("link").setAttribute("aria-pressed", String(linking));
    part("link").textContent = linking ? "Cancel link" : "Link";
    part("delete").disabled = !n && !e;
    part("delete").textContent = e ? "Unlink" : "Delete";
    pick.value = e ? "e" + edge : n ? "n" + index : "";
    if (n) { view.scene.add(outline, ring); mark(); }
    view.highlight(n?.id ?? null);
    warn(message || (conflict ? "File changed elsewhere. Keep your work in a copy." : linking ? "Pick a second board to connect" :
      e ? "Selected link · Delete to unlink" : n ? "Drag to move · Arrows to nudge · Enter for text" : "Aim to add · Pick a board or a link"));
  }
  function choices() {
    const labels = new Map(doc.nodes.map((n) => [n.id, n.title || n.id]));
    const group = (label, list, prefix, title) => {
      const el = Object.assign(document.createElement("optgroup"), { label });
      list.forEach((item, i) => el.append(new Option(title(item), prefix + i)));
      if (list.length) pick.append(el);
    };
    pick.replaceChildren(new Option("Pick object / link", ""));
    group("Objects", doc.nodes, "n", (n) => labels.get(n.id));
    group("Links", edges(), "e", (e) => `${labels.get(e.from) ?? e.from} → ${labels.get(e.to) ?? e.to}`);
  }
  function select(i = -1, e = -1) {
    if (linking && i >= 0) {
      const from = node().id, to = doc.nodes[i].id;
      linking = false;
      if (from === to || edges().some((l) => l.from === from && l.to === to))
        return refresh(from === to ? "Choose two different boards" : "Already linked");
      return commit({ ...doc, edges: [...edges(), { from, to }] }, i, "Link created");
    }
    index = i; edge = e; linking = false;
    refresh();
  }
  pick.onchange = () => {
    const v = pick.value;
    select(v.startsWith("n") ? +v.slice(1) : -1, v.startsWith("e") ? +v.slice(1) : -1);
    pick.blur();
  };

  // Drawer runs live on displayed copies. Remember the newest run seen on each
  // history node, so undo and redo bring back what was on screen for that
  // revision, even after a save rewrote a later one. A fresh edit makes new
  // nodes: it keeps only the run on screen, for the same object id and program.
  let runs = new WeakMap<object, any>();
  function record() {
    doc.nodes.forEach((n, i) => {
      const shown = view.nodes[i];
      if (!view.runnable(n) || shown?.id !== n.id || typeof shown.ranAt !== "number") return;
      if ((runs.get(n)?.ranAt ?? -Infinity) >= shown.ranAt) return;
      const run = { ranAt: shown.ranAt };
      for (const f of resultFields) if (shown[f] != null) run[f] = shown[f];
      runs.set(n, run);
    });
  }
  function withRuns(next) {
    record();
    const current = new Map();
    for (const n of doc.nodes) if (runs.has(n)) current.set(n.id, n);
    let carried = false;
    const nodes = next.nodes.map(n => {
      const same = current.get(n.id);
      const candidates = [runs.get(n), same && same.text === n.text && same.lang === n.lang && same.code === n.code && same.mode === n.mode ? runs.get(same) : undefined];
      const run = candidates.reduce((a, c) => c && (!a || c.ranAt > a.ranAt) ? c : a, undefined);
      if (!run || (n.ranAt != null && run.ranAt <= n.ranAt)) return n;
      const saved = { ...n };
      clearOutput(saved);
      Object.assign(saved, run);
      carried = true;
      return saved;
    });
    return carried ? { ...next, nodes } : next;
  }
  function show(next, i, message) {
    const prev = doc, displayed = withRuns(next);
    doc = next;
    index = i; edge = -1; linking = false;
    view.render(displayed, prev);
    if (doc.edges !== prev.edges || doc.nodes.length !== prev.nodes.length || doc.nodes.some((n, j) => n.title !== prev.nodes[j]?.title)) choices();
    refresh(message);
  }
  function commit(next, i, message, draw = true, request?: symbol) {
    if (loading) return false;
    try { checkSpace(view.display(fileData(next))); }
    catch (e) {
      const error = (e as Error).message;
      if (dialog.open) problem.textContent = error;
      else if (active) warn(error);
      else view.refused(error);
      return false;
    }
    // Only consecutive edits of this request belong together. A manual edit
    // or a save between worker runs must keep its own undo boundary.
    const previous = past.at(-1);
    const merge = request && previous?.request === request && doc !== clean && !saving;
    const before = merge ? previous.before : doc;
    // Arrays share their unchanged objects. Budget the old references and the values retired
    // by this step against the reader's byte budget, keeping at least the last undo.
    const kept = new Set([...next.nodes, ...(next.edges ?? [])]);
    const cost = [...before.nodes, ...(before.edges ?? [])].reduce((sum, x) => sum + 8 + (kept.has(x) ? 0 : jsonSize(x)), 0)
      + (before.tours !== next.tours ? jsonSize(before.tours) : 0)
      + (before.textures !== next.textures ? jsonSize(before.textures) : 0)
      + (before[programs] !== next[programs] ? jsonSize(before[programs]) : 0);
    if (merge) bytes -= past.pop().cost;
    past.push({ before, after: next, from: merge ? previous.from : index, to: i, cost, request });
    bytes += cost;
    while (past.length > 1 && bytes > LIMITS.bytes) bytes -= past.shift().cost;
    future.length = 0;
    if (draw) show(next, i, message);
    else { record(); doc = next; status(); }
    return true;
  }
  function replace(i, patch, message, draw = true, request?: symbol) {
    const nodes = doc.nodes.slice();
    // Discard old displays before merging any output computed for the new program.
    const old = nodes[i];
    nodes[i] = { ...old };
    const changed = old.kind === "math"
      ? ("code" in patch && patch.code !== old.code) || ("mode" in patch && patch.mode !== old.mode)
      : ("text" in patch && patch.text !== old.text) || ("lang" in patch && patch.lang !== old.lang);
    if (view.runnable(old) && (changed || "output" in patch)) clearOutput(nodes[i]);
    Object.assign(nodes[i], patch);
    return commit({ ...doc, nodes }, i, message, draw, request);
  }
  function undo(redo = false) {
    const step = (redo ? future : past).pop();
    if (!step) return;
    (redo ? past : future).push(step);
    bytes += (redo ? 1 : -1) * step.cost;
    if (redo) show(step.after, step.to, "Redone");
    else show(step.before, step.from, "Undone");
  }
  part("undo").onclick = () => undo();
  part("redo").onclick = () => undo(true);
  part("link").onclick = () => { linking = !linking; refresh(); };
  part("delete").onclick = () => {
    if (edge >= 0) return commit({ ...doc, edges: edges().filter((_, i) => i !== edge) }, -1, "Link removed");
    const id = node().id;
    const next = { ...doc, nodes: doc.nodes.filter((_, i) => i !== index).map((n) => {
      if (n.near !== id) return n;
      const { near, ...rest } = n;
      return rest;
    }), edges: edges().filter((e) => e.from !== id && e.to !== id) };
    if (next.selected === id) next.selected = null;
    if (Array.isArray(next.tours)) next.tours = next.tours.map((t) => Array.isArray(t?.steps) ? { ...t, steps: t.steps.filter((s) => s.node !== id) } : t);
    if (next.textures) next.textures = Object.fromEntries(Object.entries(next.textures)
      .filter(([target, source]) => source !== id && target !== "face:" + id));
    commit(next, -1, "Object removed · Undo to restore");
  };

  // Work in the horizontal plane. Allow space for each post and for a path between faces.
  function free(n, x, z, skip = -1) {
    const [w, , d] = sizeOf(n);
    return !view.nodes.some((other, j) => {
      if (j === skip) return false;
      const [a, b] = point(j), [ow, , od] = sizeOf(other);
      return Math.abs(x - a) < (w + ow) / 2 + 0.6 && Math.abs(z - b) < (d + od) / 2 + 2;
    });
  }
  // Titles can fill gaps. Identity must survive deletion, history eviction and reopening.
  function newId(kind: string) {
    return kind + "-" + Array.from(crypto.getRandomValues(new Uint32Array(4)), x => x.toString(16).padStart(8, "0")).join("");
  }
  function add(kind: string) {
    let k = 1;
    const prefix = kind === "note" ? "Note " : "Code ";
    const titles = new Set(doc.nodes.map((n) => n.title));
    while (titles.has(prefix + k)) k++;
    const n = kind === "math"
      ? { id: newId(kind), kind, title: "Cayley cubic", code: cayley, mode: "sage", resolution: 40, budget: 20 }
      : { id: newId(kind), kind, title: prefix + k, text: "", ...(kind === "code" ? { lang: "python" } : {}) };
    placeNew(n);
  }
  function placeNew(n, position?: [number, number, number], request?: symbol) {
    if (position && (position.length !== 3 || !position.every(Number.isFinite))) throw Error("Invalid position");
    const dir = camera.getWorldDirection(new THREE.Vector3()), eye = camera.getWorldPosition(new THREE.Vector3());
    const t = dir.y < -0.05 ? Math.max(8, (SIGN - eye.y) / dir.y) : 12;
    const x = snap(eye.x + t * dir.x), z = snap(eye.z + t * dir.z);
    // Square spiral from the sight, trying the closest spots first.
    let a = position?.[0] ?? x, b = position?.[2] ?? z, dx = 0, dz = 3;
    for (let length = 1; !free(n, a, b); length++) {
      for (let side = 0; side < 2 && !free(n, a, b); side++) {
        for (let step = 0; step < length && !free(n, a, b); step++) {
          if (a + dx === a && b + dz === b) return warn("Move closer to the origin to add here.");
          a += dx; b += dz;
        }
        [dx, dz] = [dz, -dx];
      }
    }
    const at = position && !doc.room ? { position: [a, position[1], b] } : { groundPosition: [snap(a), snap(b)], position: [a, 0, b] };
    const nodes = [...doc.nodes, { ...n, ...at }];
    return commit({ ...doc, nodes }, nodes.length - 1, "Placed · Text to write, drag to move", true, request);
  }
  part("add").onclick = () => menu(!!kinds.hidden);
  part("note").onclick = () => add("note");
  part("math").onclick = () => add("math");
  part("code").onclick = () => add("code");

  function move([x, z]: Point) {
    if (!free(node(), x, z, index)) return warn("Occupied · Try another direction");
    replace(index, { groundPosition: [x, z] }, `Placed  ·  X ${x}   Z ${z}`);
  }
  const arrows: Record<string, Point> = { arrowup: [0, -1], arrowdown: [0, 1], arrowleft: [-1, 0], arrowright: [1, 0] };
  let drag = null;
  function stopDrag(drop: boolean) {
    if (!drag) return;
    const { id, next } = drag;
    drag = null;
    if (canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
    view.preview(null);
    view.scene.remove(grid);
    if (drop && next) move(next);
    else refresh();
  }
  canvas.addEventListener("pointerdown", (e) => {
    if (loading || !active || e.button !== 0) return;
    if (drag) { e.stopImmediatePropagation(); return; }
    const hit = view.pick(e);
    const i = hit ? view.nodes.indexOf(hit) : -1;
    const link = i < 0 ? view.edgeAt(e) : -1;
    if (i >= doc.nodes.length || link >= edges().length) { select(); return; }
    if (i < 0 && link < 0) { select(); return; }
    e.stopImmediatePropagation();
    (document.activeElement as HTMLElement)?.blur();
    const begin = i >= 0 && !linking;
    select(i, link);
    if (!begin) return;
    canvas.setPointerCapture(e.pointerId);
    const [x, z] = point(i);
    const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0).setY(0).normalize();
    const scale = 2 * camera.position.distanceTo(view.objects[i].position) * Math.tan(camera.fov * Math.PI / 360) / innerHeight;
    drag = { id: e.pointerId, x, z, px: e.clientX, py: e.clientY, right, scale };
  }, true);
  canvas.addEventListener("pointerleave", () => view.scene.remove(lead));
  canvas.addEventListener("pointermove", (e) => {
    if (linking) {
      const target = view.pick(e), source = view.objects[index].position;
      const end = target ? view.objects[view.nodes.indexOf(target)].position : view.pointer(source.distanceTo(camera.position));
      const a = lead.geometry.attributes.position;
      a.setXYZ(0, source.x, source.y, source.z);
      a.setXYZ(1, end.x, end.y, end.z);
      a.needsUpdate = true;
      const distances = lead.geometry.attributes.lineDistance;
      distances.setX(1, source.distanceTo(end));
      distances.needsUpdate = true;
      if (!lead.parent) view.scene.add(lead);
      if (target) warn(target === view.nodes[index] ? "Pick a different board" : "Link to " + target.title);
      else warn("Pick a second board to connect");
    }
    if (!drag || e.pointerId !== drag.id) return;
    e.stopImmediatePropagation();
    const { x, z, px, py, right, scale } = drag, dx = e.clientX - px, dy = e.clientY - py;
    if (Math.hypot(dx, dy) < 4 && !drag.next) return;
    // Screen right and depth along the ground, including at eye level where a ray is parallel.
    const a = snap(x + (dx * right.x - dy * right.z) * scale), b = snap(z + (dx * right.z + dy * right.x) * scale);
    const blocked = !free(node(), a, b, index);
    if (!blocked) {
      drag.next = [a, b];
      view.preview(index, a, view.groundAt(a, b) + standY(sizeOf(node())[1]), b);
    }
    if (!grid.parent) view.scene.add(grid);
    mark(blocked);
    warn(blocked ? "Occupied · Slide around the board" : `X ${a}   Z ${b}  ·  Release to place`);
  }, true);
  for (const type of ["pointerup", "pointercancel", "lostpointercapture"] as const) canvas.addEventListener(type, (e) => {
    if (drag?.id !== e.pointerId) return;
    e.stopImmediatePropagation();
    stopDrag(type === "pointerup");
  }, true);

  function dismiss() {
    dialog.close();
    if (active) tools.focus({ preventScroll: true });
    changed = false;
    status();
  }
  part("cancel").onclick = dismiss;
  dialog.oncancel = (e) => {
    e.preventDefault();
    if (!saving && (!changed || confirm("Discard this draft?"))) dismiss();
  };
  dialog.addEventListener("keydown", (e) => e.stopPropagation());
  dialog.oninput = () => { changed = true; status(); };
  function compose(copy = false) {
    const n = node(), note = n?.kind === "note", math = n?.kind === "math", shown = view.nodes[index];
    part("kind").textContent = copy ? "Save a copy in your files" : note ? "Markdown" : "Code";
    name.setAttribute("aria-label", copy ? "File name" : "Title");
    name.value = copy ? (file.split("/").pop() || "My space").replace(/\.space\.json$/i, "") + " copy" : n.title ?? n.id;
    problem.textContent = "";
    apply.textContent = copy ? "Create" : "Apply";
    preview.hidden = copy || !note;
    lang.hidden = copy || note;
    draft.replaceChildren();
    draft.classList.remove("editor");
    dialog.showModal();
    let value = () => "";
    if (!copy && note) {
      const ta = Object.assign(document.createElement("textarea"), { className: "source", rows: 8, value: n.text ?? "" });
      ta.setAttribute("aria-label", "Markdown");
      draft.append(ta);
      const paint = () => {
        const md = preview.querySelector(".md")!;
        md.innerHTML = markdown(ta.value, { texParens: true, remote: false });
        view.typeset(md);
      };
      ta.oninput = paint;
      paint();
      value = () => ta.value;
      ta.focus();
    } else if (!copy) {
      lang.replaceChildren(...(math ? ["sage", "python"] : view.languages).map((l) => new Option(l, l)));
      lang.value = view.language(shown);
      const ed = editor(draft, { value: math ? shown.code : shown.text, lang: lang.value, onRun: () => form.requestSubmit(), onChange: () => { changed = true; status(); } });
      draft.querySelector("textarea")!.setAttribute("aria-label", "Code");
      lang.onchange = () => { ed.lang = lang.value; };
      value = () => ed.value;
      ed.focus();
    } else name.select();
    form.onsubmit = (e) => {
      e.preventDefault();
      if (loading) return;
      if (copy) { void persist(name.value.trim()); return; }
      const patch = { title: name.value,
        ...(value() !== ((math ? shown.code : shown.text) ?? "") ? { [math ? "code" : "text"]: value() } : {}),
        ...(!note && lang.value !== view.language(shown) ? { [math ? "mode" : "lang"]: lang.value } : {}) };
      if (Object.entries(patch).every(([key, v]) => n[key] === v) || replace(index, patch, "Text updated")) dismiss();
    };
  }
  part("text").onclick = () => compose();
  part("copy").onclick = () => compose(true);

  async function persist(copy?: string) {
    if (saving || loading) return;
    const savingDoc = doc;
    saving = true;
    apply.disabled = part("cancel").disabled = true;
    status();
    try {
      const snapshot = withRuns(savingDoc);
      const data = fileData(snapshot, withPicture);
      checkSpace(view.display(data));
      if (copy !== undefined) {
        const made = await copyOwn(copy, data);
        file = made.path;
        write = made.writer();
        view.copied(made);
        pending = undefined;
        dismiss();
      } else await write!(data);
      conflict = false;
      // History and the clean marker share this document. Update just the
      // revision written, even if another edit arrived during the write.
      savingDoc.nodes = snapshot.nodes;
      clean = savingDoc;
      if (doc === clean) view.saved();
      warn("Saved · " + file);
    } catch (e) {
      const error = (e as Error).message;
      if (copy !== undefined) problem.textContent = error;
      else { conflict = (e as any).code === "conflict" || view.embedded; warn("Couldn't save · " + error); }
    } finally {
      saving = false;
      apply.disabled = part("cancel").disabled = false;
      status();
    }
  }
  part("save").onclick = () => write ? void persist() : compose(true);

  function mode(on: boolean) {
    stopDrag(false);
    // Clear an editor highlight while it is still private. On conflict recovery,
    // posting it as a selection would race the next save on the new revision.
    if (!on) view.highlight(null);
    active = on;
    root.classList.toggle("editing", on);
    tools.hidden = part("sight").hidden = !on;
    linking = false;
    view.mode(on);
    if (on) { choices(); tools.focus({ preventScroll: true }); }
    else pick.replaceChildren();
    refresh();
  }
  toggle.onclick = () => mode(!active);
  addEventListener("keydown", (e) => {
    if (loading) return;
    const k = e.key.toLowerCase(), mod = e.ctrlKey || e.metaKey;
    if (dialog.open) {
      if (mod && (k === "s" || k === "enter")) { e.preventDefault(); e.stopImmediatePropagation(); form.requestSubmit(); }
      return;
    }
    if (e.altKey || e.isComposing || /^(INPUT|TEXTAREA)$/.test(document.activeElement?.tagName ?? "")) return;
    if (!active && mod && k === "s" && dirty() && !toggle.hidden) {
      e.preventDefault();
      e.stopImmediatePropagation();
      mode(true);
      part("save").click();
      return;
    }
    if (!mod && k === "i" && !toggle.hidden && !view.presenting && document.activeElement?.tagName !== "SELECT") {
      e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) mode(!active); return;
    }
    if (!active || (k === "escape" && !part("helpcard").hidden)) return;
    if (drag) { if (k === "escape") stopDrag(false); e.stopImmediatePropagation(); return; }
    const focus = document.activeElement;
    if (focus === pick && !mod && k !== "escape") { e.stopImmediatePropagation(); return; }
    if (mod && k === "z") undo(e.shiftKey);
    else if (mod && k === "s") part("save").click();
    else if (mod) return;
    else if (k === "escape") {
      if (!kinds.hidden) menu(false);
      else if (linking) { linking = false; refresh(); }
      else if (node() || edge >= 0) select();
      else mode(false);
    } else if (k === "n") menu(!!kinds.hidden);
    else if (k === "l") part("link").click();
    else if (k === "delete" || k === "backspace") { if (!e.repeat) part("delete").click(); }
    else if ((k === "enter" || k === " ") && focus?.tagName === "BUTTON" && focus.matches(":focus-visible")) { e.stopImmediatePropagation(); return; }
    else if (k === "enter") part("text").click();
    else if (arrows[k] && node()) {
      const [x, z] = point(index), [dx, dz] = arrows[k];
      move([snap(x + dx), snap(z + dz)]);
    } else if (!["b", "f", "p", "/"].includes(k)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
  }, true);

  // Agent changes use the same document as the tools above. Never redirect an open
  // draft or drag to an object that just arrived, or edit the parent from a room.
  function editable() {
    if (loading) throw Error("Wait for the space to load");
    if (!doc || toggle.hidden) throw Error("Return to an editable space first");
    if (dialog.open || drag) throw Error("Finish the current edit first");
  }
  return {
    insert(data, position?: [number, number, number], request?: symbol) {
      editable();
      const id = newId(data.kind);
      if (!placeNew({ ...data, id }, position, request)) throw Error("Cannot place this object within the space limits");
      return id;
    },
    update(id: string, patch, request?: symbol) {
      editable();
      const i = doc.nodes.findIndex((n) => n.id === id), n = doc.nodes[i];
      if (!n) throw new RangeError("Object no longer in the space");
      if (n.cell || !(patch.lang ? ["code", "plot3d"].includes(n.kind) : n.kind === "note")) throw Error("Wrong object kind");
      if (!replace(i, patch, "Object updated", true, request)) throw Error("Change exceeds the space limits");
    },
    get active() { return active; },
    get dirty() { return dirty() || saving; },
    get saving() { return saving; },
    get loading() { return loading; },
    busy(on: boolean) {
      loading = on;
      if (on) stopDrag(false);
      tools.inert = dialog.inert = part("overlay").inert = part("patterns").inert = on;
      toggle.disabled = part("add").disabled = part("note").disabled = part("code").disabled = part("math").disabled = apply.disabled = on;
      part("add").textContent = on ? "loading…" : "+ Add";
      apply.textContent = on ? "loading…" : preview.hidden && lang.hidden ? "Create" : "Apply";
      status();
    },
    get edge() { return active ? edge : -1; },
    get document() { return doc; },
    get programs() {
      return (doc[programs] ?? []).map((n, i) => ({ ...withPicture(n), _file: clean[programs][i] }));
    },
    picture(n) {
      const program = doc[programs]?.find(p => p.id === n.id);
      if (!program || program.text !== n.text || program.lang !== n.lang) return;
      if (n.text === preset(n).text && n.lang === preset(n).lang) return;
      pictures.set(n.id, { program, image: { ranAt: n.ranAt, ...(n.png ? { png: n.png } : { svg: n.svg }) } });
    },
    get original() { return clean.textures ?? defaultBindings(clean[programs]); },
    reset(data, path, writer?: WriteSpace) {
      pending = undefined;
      if (active) mode(false);
      if (dialog.open) dismiss();
      pictures.clear();
      // The page API may pass the same objects again; runs never cross a reopen.
      runs = new WeakMap();
      doc = clean = data.textures == null ? { ...data, [programs]: defaults(view.display(data).nodes) } : { ...data };
      file = path; write = writer;
      index = edge = -1;
      past.length = future.length = bytes = 0;
      conflict = false;
      status();
    },
    // A reopened example lives only in this browser. A workspace file instead
    // keeps recovered edits dirty until they are actually written to that file.
    recovered() {
      clean = doc;
      past.length = future.length = bytes = 0;
      status();
    },
    available(on: boolean) {
      if (!on && active) mode(false);
      toggle.hidden = !on;
    },
    external(reload: () => void) {
      pending = reload;
      conflict = true;
      status();
      warn("File changed elsewhere. Keep your work in a copy.");
    },
    bindings(textures) {
      return commit({ ...doc, textures }, index, "", false);
    },
    // Changes from the existing Run drawer. A run alone is kept in the browser as before.
    code(i, n, modeChanged = false) {
      if (loading) return false;
      if (!doc || toggle.hidden) return;
      if (doc.nodes[i]?.kind === "math") {
        return replace(i, modeChanged ? { mode: n.mode } : { code: n.code }, "", false);
      }
      const patch = modeChanged ? { lang: n.lang } : { text: n.text };
      if (i < 0) {
        const j = doc[programs]?.findIndex(p => p.id === n.id) ?? -1;
        if (j < 0) return;
        const extra = doc[programs].slice();
        extra[j] = { ...extra[j], ...patch };
        return commit({ ...doc, [programs]: extra, textures: doc.textures ?? defaultBindings(extra) }, index, "", false);
      }
      // Generated directory objects come after the file's. Never write another object.
      if (!doc.nodes[i]) return true;
      if (doc.nodes[i].id !== n.id) return false;
      return replace(i, patch, "", false);
    },
  };
}
