// Each Run owns an interpreter. In particular a custom program can't change the next
// object's globals, and closing a slow one doesn't interrupt a notebook or a texture.
import { cayley } from "./cayley.ts";
import { EDIT, KEPT, keepEdit } from "./keep.ts";
import { BUILD_COMMIT, LIMITS, utf8Bytes } from "./read.ts";
import { run } from "./run.ts";

declare const __SB_SPACE_ENGINE__: string[];
export const seconds = (nd) => Math.min(nd.budget ?? 20, 60);
const resolution = (nd) => nd.resolution ?? 40;
type Result = { points: number; scene: string };
const memory = new Map<string, Result>();
const limits = { ...KEPT, entry: KEPT.bytes };

async function keyFor(nd) {
  if (!crypto.subtle) return null;
  const data = JSON.stringify([BUILD_COMMIT, __SB_SPACE_ENGINE__, nd.code, nd.mode ?? "sage", resolution(nd)]);
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(data));
  return EDIT + "mesh:" + Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}
function cached(key): Result | undefined {
  if (!key) return;
  try { return memory.get(key) ?? JSON.parse(localStorage.getItem(key) ?? "null"); } catch {}
}
// Touch both LRU lists on a hit. Scenes can be larger than an individual code edit,
// but still share the total keep budget. Keep the finest pass on a short rerun.
function remember(key, value: Result) {
  if (!key || value.scene.length > KEPT.bytes || (cached(key)?.points ?? 0) > value.points) return;
  memory.delete(key);
  memory.set(key, value);
  let bytes = 0;
  for (const [k, v] of memory) bytes += k.length + utf8Bytes(v.scene);
  while (memory.size > KEPT.entries || bytes > KEPT.bytes) {
    const [k, v] = memory.entries().next().value;
    memory.delete(k);
    bytes -= k.length + utf8Bytes(v.scene);
  }
  try { keepEdit(localStorage, key, { ...value, at: Date.now() }, limits); } catch {}
}

// Set the grid on the actual functions, including keyword calls and aliases. Only
// request the scene, avoiding a second projection and rasterization for the SVG.
const install = `def _space_install():
    import sage_plot3d as p
    import json
    def bundle(self, **kw):
        return {p.SCENE_MIME: json.dumps(self._scene(), separators=(',', ':'))}
    p.Graphics3d._repr_mimebundle_ = bundle
    def grid(fn):
        def draw(*a, **kw):
            if fn.__name__ == 'implicit_plot3d' and len(a) == 6:
                a = a[:5]
            kw['plot_points'] = plot_points
            return fn(*a, **kw)
        return draw
    for name in ('implicit_plot3d', 'plot3d', 'parametric_plot3d'):
        draw = grid(getattr(p, name))
        setattr(p, name, draw)
        globals()[name] = draw
_space_install()
del _space_install`;

export function mathObjects({ objects, show, status }) {
  const states = new Map();
  let gone = false, bytes = 0;
  let queue = Promise.resolve(), preview: Promise<string | null>;
  for (const o of objects) {
    const nd = o.userData.node;
    if (nd.kind !== "math" || nd.cell) continue;
    const state = { o, points: 0, bytes: 0, message: "Press Run", job: null, changed: false };
    states.set(nd, state);
    void restore(nd, state);
  }
  function say(nd, state, message) {
    state.message = message;
    if (!gone) status(nd, state.bytes && !state.points ? "Earlier surface · " + message : message, !!state.job);
  }
  function display(nd, state, result: Result) {
    const size = utf8Bytes(result.scene);
    if (bytes - state.bytes + size > LIMITS.bytes) throw Error("Meshes exceed the space byte budget");
    const scene = JSON.parse(result.scene);
    if (!scene.objects?.some((m) => m.type === "mesh" && m.pos?.length && m.idx?.length)) return false;
    show(state.o, scene);
    bytes += size - state.bytes;
    state.bytes = size;
    state.points = result.points;
    return true;
  }
  async function restore(nd, state) {
    const valid = () => !gone && !state.changed;
    try {
      const key = await keyFor(nd);
      if (!valid()) return;
      const hit = cached(key);
      if (hit && typeof hit.scene === "string" && Number.isSafeInteger(hit.points) && hit.points > 0 && hit.points <= resolution(nd)) {
        try {
          if (!display(nd, state, hit)) throw Error("Empty cache entry");
          remember(key, hit);
          say(nd, state, hit.points + " points · cached");
          return;
        } catch { memory.delete(key); }
      }
      if (nd.code !== cayley || (nd.mode ?? "sage") !== "sage") return;
      if (resolution(nd) >= 10) {
        preview ??= fetch("/space/cayley.json").then((r) => r.ok ? r.text() : null).catch(() => null);
        const scene = await preview;
        if (!valid()) return;
        if (scene && display(nd, state, { points: 10, scene })) {
          remember(key, { points: 10, scene });
          say(nd, state, "10 points");
          if (resolution(nd) === 10) return;
        }
      }
      queue = queue.then(async () => {
        if (!valid()) return;
        const hit = cached(key);
        if (hit?.points === resolution(nd) && display(nd, state, hit)) {
          say(nd, state, hit.points + " points · cached");
          return;
        }
        await compute(nd, true);
      }).catch((e) => { if (valid()) say(nd, state, e.message); });
    } catch (e) { if (valid()) say(nd, state, e.message); }
  }
  function cancel(nd) {
    const state = states.get(nd);
    if (!state) return;
    state.changed = true;
    state.job?.abort();
  }
  async function compute(nd, automatic = false) {
    const state = states.get(nd);
    if (gone || !state || state.job) return { ok: false, stopped: true };
    state.changed = true;
    const code = nd.code, mode = nd.mode ?? "sage";
    if (automatic && (code !== cayley || mode !== "sage")) return { ok: false, stopped: true };
    const job = state.job = new AbortController();
    const target = resolution(nd);
    let message = "", budget = false;
    try {
      const key = keyFor(nd);
      const progress = () => say(nd, state, state.points ? state.points + " points · refining…" : "Starting…");
      progress();
      const r = await run(code, mode, {
        signal: job.signal, budgetMs: seconds(nd) * 1000,
        surface: {
          setup: install, first: automatic && state.points ? 20 : 10, target,
          async show(points, scene) {
            const id = await key;
            if (gone || job.signal.aborted || state.job !== job || points < state.points) return;
            const result = { points, scene };
            // A small component can fall between every sample of the first grid.
            if (display(nd, state, result)) remember(id, result);
            else if (points === target) throw Error("Expected a nonempty surface");
            if (points < target) progress();
          },
        },
      });
      budget = !!r.timedOut;
      if (r.error || r.stopped) throw Error(r.out || r.stopped);
      message = target + " points";
      return { ok: true, stopped: false };
    } catch (e) { message = e.message; }
    finally {
      state.job = null;
      say(nd, state, budget ? `stopped at ${state.points} points (budget)` : job.signal.aborted ? "Stopped" : message);
    }
    return { ok: false, stopped: budget || job.signal.aborted };
  }
  return {
    compute, cancel,
    refresh(nd) {
      const state = states.get(nd);
      if (state) say(nd, state, state.message);
    },
    edited(nd) {
      cancel(nd);
      const state = states.get(nd);
      state.points = 0;
      say(nd, state, "Press Run");
    },
    close() {
      gone = true;
      for (const nd of states.keys()) cancel(nd);
    },
  };
}
