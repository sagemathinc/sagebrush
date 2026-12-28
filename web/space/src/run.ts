// Running code in the space: Sagebrush's own engine (Python, Sage, MATLAB, Magma) in a Web Worker, started on
// demand.  The notebook component and the worker come from the page's own origin (serve.mjs fetches them from
// Sagebrush's site; deployed under that site, they are simply there).  A 3D plot's scene becomes a real object.
import * as THREE from "three";
import { LOOK, NOT_RUN } from "./look.ts";
import { LIMITS } from "./read.ts";

// (one engine per language: a MATLAB object doesn't see the names a Sage or Python one left behind, such as Sage's
//  `norm`, which MATLAB's norm(...) would otherwise find first)
const kernels = new Map();
export function engine(mode = "python") {
  let kernelP = kernels.get(mode);
  if (!kernelP) {
    kernelP = newKernel();
    kernelP.catch(() => kernels.delete(mode));
    kernels.set(mode, kernelP);
  }
  return kernelP;
}

export async function newKernel(signal?: AbortSignal) {
  if (LOOK) throw new Error(NOT_RUN);
  const url = new URL("/sagebrush-notebook.js", location.href).href;
  const m = await import(url);
  signal?.throwIfAborted();
  const k = new m.WorkerKernel({ createWorker: () => new Worker("/sagebrush-worker.js", { type: "module" }) });
  k.start();
  return k;
}

// In this viewer only, the worker's display hook also sends a PNG for a numeric array. Use the same colormap
// and encoder as imshow. No scraping (possibly truncated) printed rows, or transferring a matrix to the page.
const arrayDisplay = (matlab, texture) => `def _space_install():
    import builtins as b
    def picture(v):
        if type(v).__name__ != 'ndarray' and not (isinstance(v, (list, tuple)) and v and isinstance(v[0], (list, tuple))):
            return False
        import numpy as np
        from _graphics import image_rgba, png_url
        try:
            a = np.asarray(v)
        except (TypeError, ValueError):
            return False
        if a.ndim not in (2, 3) or not a.size or a.dtype.kind not in 'buifc':
            return False
        if a.ndim == 3 and a.shape[2] not in (3, 4):
            return False
        if a.shape[0] * a.shape[1] * 4 > ${LIMITS.bytes}:
            raise MemoryError("texture exceeds the space byte budget")
        if a.ndim == 2:
            f = np.abs(a) if a.dtype.kind == 'c' else a.astype(float)
            finite = f[np.isfinite(f)]
            lo, hi = (finite.min(), finite.max()) if finite.size else (0, 1)
            px = image_rgba(f, globals().get('cmap', 'viridis'), lo, hi)
        else:
            rgb = np.clip(a * 255 if a.dtype.kind == 'f' else a, 0, 255)
            px = np.full((*a.shape[:2], 4), 255, dtype=np.uint8)
            px[:, :, :a.shape[2]] = rgb
        data = png_url(px).split(',', 1)[1]
        class Picture:
            def _repr_png_(self):
                return data
        b.__pyjs_display__(Picture())
        return True
${matlab ? `    import _matlab as m
    plain = m.display
    def hook(name, v):
        # Undo the reversed axes of the MATLAB runtime at its display boundary.
        shown = picture(v.T if type(v).__name__ == 'ndarray' else v)
        if not shown or not m._space_texture:
            plain(name, v)
    m._space_texture = ${texture ? "True" : "False"}
    m.display = hook` : `    plain = b.__pyjs_displayhook__
    def hook(v):
        plain(v)
        picture(v)
    b.__pyjs_displayhook__ = hook`}
_space_install()
del _space_install`;

const installed = new WeakMap();
/** Auto previews and built-ins have their own disposable interpreter. A space never gets to submit its text
 * to that interpreter or leave names behind for a person's Run. */
type RunOptions = {
  update?: (r: any) => void; start?: () => void; signal?: AbortSignal; kernel?: any; texture?: boolean;
  /** The wall clock in ms (30 s unless given). null: none, for a run with a Stop beside it. */
  budgetMs?: number | null;
  surface?: { setup: string; first: number; target: number; show: (points: number, scene: string) => Promise<void> };
  preview?: { code: string; show: (png: string) => Promise<unknown> };
};

// One wall clock for startup, setup, preview and execution. A program can catch an
// interrupt, so at the deadline terminate its worker, even if it hasn't yielded. A run
// without a deadline ends at Stop: the kernel's interrupt, which itself restarts a
// worker that ignores it for 2 s.
const RUN_MS = 30000;
export async function run(code, mode, on: RunOptions = {}): Promise<any> {
  let kernel, timer, cancel;
  const ms = on.budgetMs === undefined ? RUN_MS : on.budgetMs;
  const deadline = new AbortController();
  const signal = on.signal ? AbortSignal.any([on.signal, deadline.signal]) : deadline.signal;
  const interruption = new Promise((resolve) => {
    // An import cannot be interrupted. Release the caller now, and let
    // newKernel's signal check prevent a late import from starting a worker.
    // The same goes for Stop during startup: there is no worker to interrupt yet.
    if (on.signal) {
      cancel = () => (on.surface || !kernel) && resolve({ stopped: "stopped", error: true, displays: [], out: "" });
      if (on.signal.aborted) cancel();
      else on.signal.addEventListener("abort", cancel, { once: true });
    }
    if (ms !== null) timer = setTimeout(() => {
      const stopped = `Time limit (${ms / 1000} s) · interpreter restarted`;
      resolve({ stopped, timedOut: true, error: true, displays: [], out: "" });
      deadline.abort();
      if (!on.surface) kernel?.restart(stopped);
    }, ms);
  });
  try {
    const work = async () => {
      // A surface owns its interpreter for all passes. Close it on either kind
      // of abort. Only shared interpreters need a replacement worker.
      if (on.surface) {
        const { setup, first, target, show } = on.surface;
        kernel = await newKernel(signal);
        const close = () => { kernel?.close(); kernel = null; };
        signal.addEventListener("abort", close, { once: true });
        try {
          signal.throwIfAborted();
          const ready = await execute(kernel, setup, "python", {});
          if (ready.error || ready.stopped) return ready;
          for (let n = Math.min(first, target); ; n = Math.min(n * 2, target)) {
            signal.throwIfAborted();
            const grid = "plot_points = " + n + "\nfrom sage_plot3d import _space_grid\n_space_grid(" + n + ")\ndel _space_grid\n";
            const r = await execute(kernel, grid + code, mode, {});
            signal.throwIfAborted();
            if (r.error || r.stopped) return r;
            const scene = r.displays.at(-1)?.[SCENE];
            if (!scene) throw Error("Finish with a 3D plot");
            await show(n, scene);
            if (n === target) return r;
          }
        } finally {
          signal.removeEventListener("abort", close);
          close();
        }
      }
      kernel = await (on.kernel ?? engine(mode));
      return compute(kernel, code, mode, { ...on, signal }, deadline.signal);
    };
    return await Promise.race([work(), interruption]);
  } finally {
    if (cancel) on.signal.removeEventListener("abort", cancel);
    clearTimeout(timer);
  }
}

async function compute(k, code, mode, on: RunOptions, deadline: AbortSignal) {
  const stop = () => { if (!deadline.aborted) k.interrupt(); };
  on.signal?.addEventListener("abort", stop);
  const stopped = { stopped: "stopped", error: true, displays: [], out: "" };
  try {
    if (on.signal?.aborted) return stopped;
    const texture = !!(on.texture || on.kernel);
    const prev = installed.get(k);
    if (prev?.generation !== k.generation) {
      if (mode === "matlab") await k.warm(mode);
      if (on.signal?.aborted) return stopped;
      const setup = await execute(k, arrayDisplay(mode === "matlab", texture), "python", {});
      if (setup.error || setup.stopped) return setup;
      installed.set(k, { generation: k.generation, texture });
    } else if (mode === "matlab" && prev.texture !== texture) {
      const toggle = await execute(k, `import _matlab; _matlab._space_texture = ${texture ? "True" : "False"}`, "python", {});
      if (toggle.error || toggle.stopped) return toggle;
      prev.texture = texture;
    }
    if (on.preview && !on.signal?.aborted) {
      const draft = await execute(k, on.preview.code, mode, {});
      if (draft.error || draft.stopped) return draft;
      const png = draft.displays.at(-1)?.["image/png"];
      if (png) await on.preview.show(png);
    }
    if (on.signal?.aborted) return stopped;
    return await execute(k, code, mode, on);
  } finally {
    on.signal?.removeEventListener("abort", stop);
  }
}

function execute(k, code, mode, on) {
  return new Promise<any>((resolve) => {
    const r = { out: "", error: false, displays: [], ms: 0, stopped: null };
    const tell = () => on.update?.(r);
    k.execute(code, { mode }, {
      start() { on.start?.(); },
      out(text, isError) { r.out += text; if (isError) r.error = true; tell(); },
      display(bundle) {
        if (typeof bundle["text/plain"] === "string" && Object.keys(bundle).length === 1) r.out += bundle["text/plain"] + "\n";
        else r.displays.push(bundle);
        tell();
      },
      interact() {},
      clear() { r.out = ""; r.displays = []; tell(); },
      done(ms) { r.ms = ms; resolve(r); },
      stopped(message) { r.stopped = message; r.error = true; resolve(r); },
      skipped() { r.stopped = "not run"; resolve(r); },
    });
  });
}

export const SCENE = "application/vnd.sagebrush.scene3d+json";

// a Sagebrush 3D scene (lib/sage_plot3d.py _scene: meshes, lines, points) as three.js objects, fitted into a box of
// `size` across, its lowest point at z = 0
export function sceneObject(scene, size = 4.6, centered = false) {
  const g = new THREE.Group(), inner = new THREE.Group();
  const lo = scene.lo ?? [0, 0, 0], hi = scene.hi ?? [1, 1, 1];
  const span = Math.max(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2], 1e-9);
  const s = size / span;
  inner.scale.setScalar(s);
  inner.position.set(-(lo[0] + hi[0]) / 2 * s, -(lo[1] + hi[1]) / 2 * s, centered ? -(lo[2] + hi[2]) / 2 * s : -lo[2] * s + 0.15);
  for (const o of scene.objects ?? []) {
    const pos = new THREE.Float32BufferAttribute(o.pos ?? [], 3);
    if (o.type === "mesh") {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", pos);
      if (o.idx) geo.setIndex(o.idx);
      if (o.colors) geo.setAttribute("color", new THREE.Float32BufferAttribute(o.colors.map((v) => v / 255), 3));
      geo.computeVertexNormals();
      const mat = new THREE.MeshStandardMaterial({ color: o.colors ? 0xffffff : o.color ?? "#4a7fd0", vertexColors: !!o.colors, side: THREE.DoubleSide,
        roughness: 0.55, metalness: 0.05, transparent: (o.opacity ?? 1) < 1, opacity: o.opacity ?? 1, flatShading: !!o.flat });
      inner.add(new THREE.Mesh(geo, mat));
    } else if (o.type === "lines") {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", pos);
      inner.add(new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: o.color ?? "#333333" })));
    } else if (o.type === "points") {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", pos);
      inner.add(new THREE.Points(geo, new THREE.PointsMaterial({ color: o.color ?? "#333333", size: (o.size ?? 6) / 60, sizeAttenuation: true })));
    }
  }
  g.add(inner);
  return g;
}
