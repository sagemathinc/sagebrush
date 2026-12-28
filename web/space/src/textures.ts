// Each space owns its bindings and maps. The encoded cache and one shared set of group tiles survive room changes.
import * as THREE from "three";
import { LOOK } from "./look.ts";
import { EDIT, KEPT, keepEdit } from "./keep.ts";
import { BUILD_COMMIT, LIMITS } from "./read.ts";
import { defaultBindings, preset, previewCode } from "./patterns.ts";
import { motif } from "./scenery.ts";
import { run, newKernel } from "./run.ts";

const memory = new Map<string, string>();
const prefix = EDIT + "pattern:";
function read(key) {
  try { return JSON.parse(localStorage.getItem(key) ?? "null"); } catch { return null; }
}
function keep(key, data) {
  try { return keepEdit(localStorage, key, { at: Date.now(), ...data }); } catch { return false; }
}
function remember(key, url) {
  if (url.length > KEPT.bytes) return;
  memory.delete(key);
  memory.set(key, url);
  let size = 0;
  for (const [k, v] of memory) size += k.length + v.length;
  while (memory.size > KEPT.entries || size > KEPT.bytes) {
    const [k, v] = memory.entries().next().value;
    memory.delete(k);
    size -= k.length + v.length;
  }
}
async function cacheKey(nd, name) {
  if (!crypto.subtle) return null;
  // Share the bundled programs. A user's code can refer to state left by another cell in this space.
  const p = preset(nd);
  const scope = p && nd.text === p.text && nd.lang === p.lang ? null : [name, nd.id];
  const bytes = new TextEncoder().encode(JSON.stringify([BUILD_COMMIT, scope, nd.lang, nd.text]));
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return prefix + Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("");
}

// The engine's lossless PNG can be larger than a keep entry. Let the browser compress it asynchronously.
async function compact(img, url) {
  if (url.length + 128 <= KEPT.entry || !window.OffscreenCanvas) return url;
  const c = new OffscreenCanvas(img.naturalWidth, img.naturalHeight);
  c.getContext("2d").drawImage(img, 0, 0);
  const blob = await c.convertToBlob();
  return new Promise<string>((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => resolve(url);
    reader.readAsDataURL(blob);
  });
}
function picture(nd) {
  if (typeof nd.png === "string" && nd.png) return "data:image/png;base64," + nd.png;
  if (typeof nd.svg === "string" && nd.svg) return "data:image/svg+xml;base64," + btoa(unescape(encodeURIComponent(nd.svg)));
  return null;
}

const surfaces = ["sky", "ground", "sides"];
const face = (id) => "face:" + id;
export function textures({ extra, postMat, flat, stored, original, change, space, name, objects, ground, sky, horizon, panel, open, runnable, refresh, sideColor, maxSize }) {
  const nodes = new Map<string, any>(space.nodes.map((n) => [n.id, n]));
  let key = prefix + "bindings:" + name;
  const saved = stored && read(key);
  let base = JSON.stringify(original ?? defaultBindings(extra));
  const sources = new Map(nodes);
  for (const n of extra) sources.set(n.id, n);
  function resolve(data) {
    const bindings = new Map<string, any>();
    if (!data || typeof data !== "object" || Array.isArray(data)) return bindings;
    for (const [target, id] of Object.entries(data)) {
      const nd = sources.get(id as string);
      if (nd && runnable(nd) && (surfaces.includes(target) || (target.startsWith("face:") && nodes.has(target.slice(5))))) bindings.set(target, nd);
    }
    return bindings;
  }
  // The saved bindings are the reset target, not the current history entry.
  let bindings = resolve(space.textures ?? defaultBindings(extra));
  const snapshot = (map = bindings) => Object.fromEntries([...map].map(([t, n]) => [t, n.id]));
  if (saved?.base === base) {
    const recovered = resolve(saved.bindings);
    if (change(snapshot(recovered), key)) bindings = recovered;
  }
  if (space.textures != null) space.textures = snapshot();
  const maps = new Map<string, any>(), jobs = new Map<any, AbortController>(), stats = new Map();
  let gone = false, batch = 0, muted = flat();
  function redraw() {
    const visible = (t) => flat() ? null : maps.get(t) ?? null;
    for (const [mesh, target] of [[sky, "sky"], [ground, "ground"]]) {
      const map = visible(target);
      if (mesh.material.map === map) continue;
      mesh.material.map = map;
      mesh.material.needsUpdate = true;
    }
    sky.visible = !!sky.material.map && ground.visible;
    horizon();
    const tile = visible("sides");
    const groups = tile && bindings.get("sides")?.pattern === "motifs" && tile.image.width === 4 * tile.image.height;
    for (const o of objects) {
      const u = o.userData, side = groups ? motif(u.node, tile.image) : tile, front = visible(face(u.node.id));
      if (u.side.map !== side) {
        u.side.map = side;
        u.post[0].material = side ? u.side : postMat;
        u.side.transparent = !!side && !groups;
        u.side.color.set(side && !groups ? 0xffffff : sideColor(u.node));
        u.side.needsUpdate = true;
      }
      if (u.pattern !== front) {
        u.pattern = front;
        u.level = -1;
      }
    }
    draw();
  }
  function drop(target) {
    maps.get(target)?.dispose();
    maps.delete(target);
  }
  const active = (nd) => [...bindings.values()].includes(nd);
  async function paint(nd, url, valid, cache = false) {
    if (!url || !valid()) return;
    if (typeof url !== "string" || url.length > LIMITS.bytes || !/^data:image\/(png|svg\+xml);base64,/.test(url)) throw Error("Invalid or oversized image");
    if (url.startsWith("data:image/png;")) {
      // PNG's IHDR dimensions are big-endian at offsets 16 and 20. Reject huge pictures before decoding.
      const header = atob(url.slice(url.indexOf(",") + 1, url.indexOf(",") + 33));
      const dim = (i) => ((header.charCodeAt(i) * 256 + header.charCodeAt(i + 1)) * 256 + header.charCodeAt(i + 2)) * 256 + header.charCodeAt(i + 3);
      if (dim(16) * dim(20) * 4 > LIMITS.bytes || Math.max(dim(16), dim(20)) > maxSize) throw Error("Image exceeds texture budget");
    }
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = cache && valid() ? await cacheKey(nd, name) : null;
    const w = img.naturalWidth, h = img.naturalHeight;
    if (!w || !h || w * h * 4 > LIMITS.bytes || Math.max(w, h) > maxSize) throw Error("Image exceeds texture budget");
    if (!valid()) return;
    // Count the maps already in use and all the destinations of this result before replacing any of them.
    let bytes = 0;
    for (const [target, source] of bindings) {
      const image = source === nd ? img : maps.get(target)?.image;
      if (image) bytes += image.naturalWidth * image.naturalHeight * 4;
    }
    if (bytes > LIMITS.bytes) throw Error("Textures exceed the space byte budget");
    for (const [target, source] of bindings) {
      if (source !== nd) continue;
      drop(target);
      const map = new THREE.Texture(img);
      map.colorSpace = THREE.SRGBColorSpace;
      if (target === "sky") {
        map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
        map.repeat.set(14, 7);
        map.offset.y = -3.135;
      } else if (target === "ground") {
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.repeat.set(180, 180);
      } else if (target === "sides") {
        map.name = nd.title;
        map.wrapS = map.wrapT = THREE.RepeatWrapping;
        map.magFilter = THREE.NearestFilter;
      }
      map.needsUpdate = true;
      maps.set(target, map);
    }
    // Undo may replace this viewer as soon as the image becomes visible. Publish it
    // synchronously with the map. Only the persistent copy needs recompression.
    if (k) remember(k, url);
    redraw();
    if (k) {
      const small = await compact(img, url).catch(() => url);
      if (!valid()) return;
      if (url.length > KEPT.bytes) remember(k, small);
      if (small.length + 128 <= KEPT.entry) keep(k, { url: small });
      return small;
    }
  }

  // Only exact bundled programs can start on load. Never evaluate a file's code or an edit from storage on open.
  async function restore(nd) {
    if (gone || !active(nd) || jobs.has(nd) || stats.has(nd)) return;
    let kernel;
    const job = new AbortController(), signal = job.signal;
    jobs.set(nd, job);
    const valid = () => !gone && !signal.aborted && active(nd);
    const start = performance.now();
    try {
      const k = await cacheKey(nd, name);
      if (!valid()) return;
      // (a version of the space has the picture it had)
      const hit = k && !(LOOK && !nd.outputError && picture(nd)) && (memory.get(k) ?? read(k)?.url);
      if (hit) {
        try {
          await paint(nd, hit, valid);
          if (valid()) { remember(k, hit); ready(nd, hit, "cached"); }
          return;
        } catch { memory.delete(k); } // A damaged keep entry can be regenerated.
      }
      const p = preset(nd);
      if (LOOK || !p || p.text !== nd.text || p.lang !== nd.lang) {
        const url = !nd.outputError && picture(nd);
        if (url) await paint(nd, url, valid);
        stats.set(nd, url ? "Saved output" : LOOK ? "" : "Press Run");
        return;
      }
      kernel = await newKernel();
      for (const preview of [true, false]) {
        stats.set(nd, preview ? "Preview" : "Refining");
        draw();
        const text = preview ? previewCode(nd) : p.text;
        const r = await run(text, p.lang, { signal, kernel });
        if (!valid()) return;
        const png = r.displays.at(-1)?.["image/png"];
        if (!png || r.error) throw Error(r.stopped || "Run to see the error");
        const url = picture({ png });
        const small = await paint(nd, url, valid, !preview);
        if (!valid()) return;
        if (!preview) ready(nd, small ?? url, Math.round(performance.now() - start) + " ms");
      }
    } catch (e) {
      if (valid()) stats.set(nd, e.message);
    } finally {
      kernel?.close();
      if (jobs.get(nd) === job) jobs.delete(nd);
      draw();
    }
  }
  function ready(nd, url, status) {
    stats.set(nd, status);
    if (url.startsWith("data:image/png;base64,")) nd.png = url.split(",")[1];
    refresh(nd, status);
  }
  function cancel(nd, message = "Stopped") {
    if (!active(nd) && !jobs.has(nd)) return;
    jobs.get(nd)?.abort();
    jobs.delete(nd);
    stats.set(nd, message);
    draw();
  }
  function bind(target, nd) {
    const old = bindings.get(target);
    if (old === nd) return;
    const next = snapshot();
    if (nd) next[target] = nd.id;
    else delete next[target];
    if (!change(next, key)) return false;
    drop(target);
    if (nd) bindings.set(target, nd);
    else bindings.delete(target);
    if (old && !active(old)) cancel(old);
    saveBindings();
  }
  function keepBindings() {
    const bindings = snapshot();
    // Undo to the saved bindings must also retire the draft a reload would read.
    if (JSON.stringify(bindings) === base) {
      try { localStorage.removeItem(key); } catch {}
    } else if (!keep(key, { base, bindings })) {
      panel.querySelector(".notice").textContent = "Storage full · export to keep changes";
    }
    return key;
  }
  function saveBindings() {
    if (space.textures != null) space.textures = snapshot();
    redraw();
    keepBindings();
  }
  const label = (t) => t.startsWith("face:") ? "Face · " + nodes.get(t.slice(5)).title : t[0].toUpperCase() + t.slice(1);
  const list = panel.querySelector(".layers");
  function draw() {
    if (gone) return;
    list.replaceChildren();
    for (const [target, nd] of bindings) {
      const row = document.createElement("div"), about = document.createElement("button"), remove = document.createElement("button");
      const name = document.createElement("strong"), detail = document.createElement("small");
      name.textContent = label(target);
      detail.textContent = [nd.title, stats.get(nd)].filter(Boolean).join(" · ");
      about.append(name, detail);
      about.title = "About this pattern";
      about.onclick = () => open(nd);
      const image = maps.get(target)?.image;
      if (image) {
        const thumb = image.cloneNode();
        thumb.alt = "";
        about.prepend(thumb);
      }
      remove.textContent = "×";
      remove.title = "Remove " + label(target);
      remove.onclick = () => bind(target, null);
      row.append(about, remove);
      list.append(row);
    }
    panel.querySelector(".notice").textContent = bindings.size ? "Pick a layer to edit its code" : "Open a code object and choose Use as texture.";
    if (flat()) panel.querySelector(".notice").textContent = "Low hides textures. Select Auto or High in Settings to see changes.";
    panel.querySelector(".halt").hidden = !jobs.size;
    panel.querySelector(".count").textContent = String(bindings.size);
  }
  function halt() {
    batch++;
    for (const nd of jobs.keys()) cancel(nd);
  }
  panel.querySelector(".halt").onclick = halt;
  panel.querySelector(".reset").onclick = () => {
    const reset = resolve(JSON.parse(base));
    if (!change(snapshot(reset), key)) return;
    halt();
    for (const t of maps.keys()) drop(t);
    bindings = reset;
    stats.clear();
    saveBindings();
    start();
  };
  function start() {
    const id = ++batch;
    draw();
    if (flat()) return;
    // Let the renderer paint the flat scene first. One worker at a time, even if many objects use a preset.
    requestAnimationFrame(() => requestAnimationFrame(async () => {
      for (const nd of new Set(bindings.values())) {
        if (gone || id !== batch) break;
        await restore(nd);
      }
    }));
  }
  start();
  return {
    snapshot, keepBindings, extra, sources: () => extra.filter(active),
    saved(scope) {
      name = scope;
      key = prefix + "bindings:" + name;
      base = JSON.stringify(snapshot());
    },
    quality() {
      if (muted === flat()) return;
      muted = flat();
      redraw();
      if (!muted) start();
      else batch++; // Finish caching the running program but queue no more.
    },
    get busy() { return jobs.size > 0; },
    cancel, active,
    get first() { return bindings.values().next().value; },
    mount(box, nd, go) {
      const select = box.querySelector(".surface");
      for (const t of [...surfaces, ...space.nodes.map((n) => face(n.id))]) select.add(new Option(label(t), t));
      select.value = [...bindings].find(([, n]) => n === nd)?.[0] ?? "ground";
      box.querySelector(".use").onclick = async () => {
        const target = select.value;
        if (bind(target, nd) === false) return;
        if ((nd.png || nd.svg) && !nd.outputError) await this.update(nd);
        else await go();
      };
    },
    preview(nd) {
      const code = active(nd) && previewCode(nd);
      if (!code) return null;
      const original = nd.text;
      return { code, show: (png) => paint(nd, picture({ png }), () => !gone && active(nd) && nd.text === original) };
    },
    async update(nd, ms?) {
      if (!active(nd)) return;
      cancel(nd, "Applying");
      const job = new AbortController();
      jobs.set(nd, job);
      const valid = () => !gone && !job.signal.aborted && active(nd);
      try {
        const url = picture(nd);
        if (!url) throw Error("Expected an image or array");
        const small = await paint(nd, url, valid, true);
        if (valid()) ready(nd, small ?? url, ms === undefined ? "Ready" : ms + " ms");
      } catch (e) {
        if (valid()) { stats.set(nd, e.message); refresh(nd, e.message); }
      } finally {
        if (jobs.get(nd) === job) jobs.delete(nd);
        draw();
      }
    },
    close() {
      gone = true;
      for (const job of jobs.values()) job.abort();
      for (const target of maps.keys()) drop(target);
      ground.material.map = null;
      ground.material.needsUpdate = true;
      sky.visible = false;
      sky.material.map = null;
      horizon();
    },
  };
}
