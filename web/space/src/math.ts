// Each Run owns an interpreter. In particular a custom program can't change the next
// object's globals, and closing a slow one doesn't interrupt a notebook or a texture.
import { cayley } from "./cayley.ts";
import { EDIT, KEPT, keepEdit } from "./keep.ts";
import { LOOK } from "./look.ts";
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
// Check every stored mesh before handing its arrays to three.js. Converting to
// typed arrays would silently coerce bad coordinates and truncate indices.
function validScene(scene) {
  if (!Array.isArray(scene?.objects)) return false;
  let surface = false;
  for (const m of scene.objects) {
    const { pos, idx, colors } = m;
    if (!Array.isArray(pos) || pos.length % 3 || !pos.every((x) => Number.isFinite(x) && Number.isFinite(Math.fround(x)))) return false;
    if (m.type !== "mesh") continue;
    if (!Array.isArray(idx) || idx.length % 3 || (!idx.length && pos.length) ||
        !idx.every((i) => Number.isInteger(i) && i >= 0 && i < pos.length / 3)) return false;
    if (colors != null && (!Array.isArray(colors) || colors.length !== pos.length || !colors.every(Number.isFinite))) return false;
    if (idx.length) surface = true;
  }
  return surface;
}
function cached(key, target): Result | undefined {
  if (!key) return;
  const hit = memory.get(key);
  if (hit) return hit;
  try {
    const text = localStorage.getItem(key);
    if (text === null) return;
    const value = JSON.parse(text);
    if (Number.isSafeInteger(value?.points) && value.points >= 3 && value.points <= target &&
        typeof value.scene === "string" && value.scene.length <= KEPT.bytes && validScene(JSON.parse(value.scene))) return value;
  } catch {}
  // Invalid entries must not win the finest-pass comparison on a later Run.
  try { localStorage.removeItem(key); } catch {}
}
// Touch both LRU lists on a hit. Scenes can be larger than an individual code edit,
// but still share the total keep budget.
function remember(key, value: Result) {
  if (!key || value.scene.length > KEPT.bytes) return;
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
    # Keep the pass size private even when the program assigns plot_points.
    points = None
    def set_grid(n):
        nonlocal points
        points = n
    p._space_grid = set_grid
    def grid(fn):
        def draw(*a, **kw):
            if fn.__name__ == 'implicit_plot3d' and len(a) == 6:
                a = a[:5]
            kw['plot_points'] = points
            return fn(*a, **kw)
        return draw
    for name in ('implicit_plot3d', 'plot3d', 'parametric_plot3d'):
        draw = grid(getattr(p, name))
        setattr(p, name, draw)
        globals()[name] = draw
_space_install()
del _space_install`;

export function mathObjects({ show, status }) {
  let states = new Map();
  let gone = false, bytes = 0;
  let queue = Promise.resolve(), preview: Promise<string | null>;
  // An editor redraw replaces the scene nodes, but unchanged surfaces still
  // own their workers, pending restores and share of the scene byte budget.
  function redraw(objects, move) {
    const next = new Map();
    for (const o of objects) {
      const nd = o.userData.node;
      if (nd.kind !== "math" || nd.cell) continue;
      const state = states.get(nd.id);
      const old = state?.o.userData.node;
      if (old && old.code === nd.code && (old.mode ?? "sage") === (nd.mode ?? "sage") &&
          resolution(old) === resolution(nd) && seconds(old) === seconds(nd)) {
        if (state.o.userData.plot) move(state.o, o);
        state.o = o;
        next.set(nd.id, state);
      } else {
        const fresh = { o, points: 0, bytes: 0, message: LOOK ? "" : "Press Run", job: null, changed: false };
        next.set(nd.id, fresh);
        void restore(nd, fresh);
      }
    }
    for (const [id, state] of states) {
      if (next.get(id) === state) continue;
      cancel(state.o.userData.node);
      bytes -= state.bytes;
    }
    states = next;
  }
  function say(state, message) {
    state.message = message;
    if (!gone) status(state.o.userData.node, state.bytes && !state.points ? "Earlier surface · " + message : message, !!state.job);
  }
  function display(state, result: Result) {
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
      const target = resolution(nd);
      const restoreBest = () => {
        const hit = cached(key, target);
        if (hit && hit.points > state.points && display(state, hit)) {
          remember(key, hit);
          say(state, hit.points + " points · cached");
        }
        return state.points === target;
      };
      if (restoreBest()) return;
      if (nd.code !== cayley || (nd.mode ?? "sage") !== "sage") return;
      if (state.points < 10 && target >= 10) {
        preview ??= fetch("/space/cayley.json").then((r) => r.ok ? r.text() : null).catch(() => null);
        const scene = await preview;
        if (!valid()) return;
        if (scene && display(state, { points: 10, scene })) {
          say(state, "10 points");
          if (target === 10) {
            remember(key, { points: 10, scene });
            return;
          }
        }
      }
      if (LOOK) return;
      queue = queue.then(async () => {
        // Another starter may have finished a finer pass while we waited.
        if (valid() && !restoreBest()) await compute(nd, true);
      }).catch((e) => { if (valid()) say(state, e.message); });
    } catch (e) { if (valid()) say(state, e.message); }
  }
  function cancel(nd) {
    const state = states.get(nd.id);
    if (!state) return;
    state.changed = true;
    state.job?.abort();
  }
  // (asked to run what the starter is refining already: its end is the answer; stopping it stops both)
  function compute(nd, automatic = false) {
    const state = states.get(nd.id);
    if (state?.job && !gone && !automatic) return state.running;
    const running = start(nd, automatic);
    if (state?.job) state.running = running;
    return running;
  }
  async function start(nd, automatic) {
    const state = states.get(nd.id);
    if (gone || !state || state.job) return { ok: false, stopped: true };
    state.changed = true;
    const code = nd.code, mode = nd.mode ?? "sage";
    if (automatic && (code !== cayley || mode !== "sage")) return { ok: false, stopped: true };
    const job = state.job = new AbortController();
    const target = resolution(nd);
    let message = "", budget = false;
    try {
      const key = keyFor(nd);
      const progress = () => say(state, state.points ? state.points + " points · refining…" : "Starting…");
      progress();
      const r = await run(code, mode, {
        signal: job.signal, budgetMs: seconds(nd) * 1000,
        surface: {
          setup: install, first: automatic && state.points ? state.points * 2 : 10, target,
          async show(points, scene) {
            const id = await key;
            if (gone || job.signal.aborted || state.job !== job || points < state.points) return;
            const result = { points, scene };
            // A small component can fall between every sample of the first grid.
            if (display(state, result)) {
              if ((cached(id, target)?.points ?? 0) <= points) remember(id, result);
            } else if (points === target) throw Error("Expected a nonempty surface");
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
      if (state.job === job) {
        state.job = null;
        say(state, budget ? `stopped at ${state.points} points (budget)` : job.signal.aborted ? "Stopped" : message);
      }
    }
    return { ok: false, stopped: budget || job.signal.aborted };
  }
  return {
    compute, cancel, redraw,
    refresh(nd) {
      const state = states.get(nd.id);
      if (state) say(state, state.message);
    },
    edited(nd) {
      cancel(nd);
      const state = states.get(nd.id);
      state.job = null;
      state.points = 0;
      say(state, "Press Run");
    },
    close() {
      gone = true;
      for (const state of states.values()) cancel(state.o.userData.node);
    },
  };
}
