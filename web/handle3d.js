// Handles: elements of an object that a hand moves in a 3D picture. A handle runs over a lattice, at + i u + j v (or
// along a line, at + i u) with whole numbers i, j in a range, or over a list of places. What it tells the page is those
// whole numbers, or the place's number in the list, so that whoever asked for it (Python) has the point exactly.
//
//   {"type":"handle","id":"p","value":[-44,104],"at":[0,0,0],"u":[0.01,0,0],"v":[0,0.01,0],"range":[[-190,190],[-190,190]],"color":"#ffd9a0","label":"p"}
//   {"type":"handle","id":"v","value":[3],"points":[[0,0,0],[1,0,0],...]}
//
// With "names":["a","b","c"], three of the scene's values are where it is: a formula with $a, $b, $c follows the hand at
// every frame, without anybody's answer.
//
// Each is an element over the canvas, 48 px wide for a thumb, moved by a drag, or by the arrow keys once it has the
// keyboard (Shift: ten steps). While one is held it is where the hand has put it, whatever scene comes meanwhile.
//
// web/viewer3d.js holds a copy of what follows, written there by scripts/gen-viewer3d.mjs: run that after a change
// here. No "<" followed by "/" (it goes into a <script>).
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  const LIMITS = { handles: 64, places: 20000, whole: 1e9 };
  const whole = (n) => Number.isInteger(n) && Math.abs(n) <= LIMITS.whole;
  const point = (p) => Array.isArray(p) && p.length === 3 && p.every((x) => typeof x === "number" && Number.isFinite(x) && Math.abs(x) <= 1e30);
  /** What is wrong with a handle of a scene, or "". */
  function check(o, known) {
    if (typeof o.id !== "string" || !/^[^\u0000-\u001f]{1,64}$/.test(o.id)) return "has a handle without a name";
    if (!Array.isArray(o.value) || !o.value.every(whole)) return "has a malformed handle";
    if (o.names !== undefined && !(Array.isArray(o.names) && o.names.length === 3 && o.names.every((n) => known?.has(n)))) return "has a handle with an unknown value";
    if (o.points !== undefined) {
      if (!Array.isArray(o.points) || !o.points.length || !o.points.every(point) || o.value.length !== 1) return "has a malformed handle";
      if (o.points.length > LIMITS.places) return "has a handle with more than " + LIMITS.places + " places";
      return o.value[0] >= 0 && o.value[0] < o.points.length ? "" : "has a handle outside its places";
    }
    const n = o.v === undefined ? 1 : 2;
    if (![o.at, o.u, ...(n === 2 ? [o.v] : [])].every(point) || o.value.length !== n || !Array.isArray(o.range) || o.range.length !== n) return "has a malformed handle";
    if (!o.range.every((r) => Array.isArray(r) && r.length === 2 && r.every(whole) && r[0] <= r[1])) return "has a malformed handle";
    const c = n === 2 ? [o.u[1] * o.v[2] - o.u[2] * o.v[1], o.u[2] * o.v[0] - o.u[0] * o.v[2], o.u[0] * o.v[1] - o.u[1] * o.v[0]] : o.u;
    if (!(Math.hypot(...c) > 0)) return "has a malformed handle";
    return o.value.every((k, i) => k >= o.range[i][0] && k <= o.range[i][1]) ? "" : "has a handle outside its range";
  }
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const add = (a, b, k = 1) => [a[0] + k * b[0], a[1] + k * b[1], a[2] + k * b[2]];
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b), clamp = (x, [a, b]) => Math.min(b, Math.max(a, x));
  const place = (o, k) => (o.points ? o.points[k[0]] : k.reduce((p, n, i) => add(p, i ? o.v : o.u, n), o.at));

  // `box`: the element over the canvas, of its size. display(p): a point of the plot in display coordinates; ray(x, y):
  // the line of sight there; screen(d): where a display point is seen, [x, y, depth]; moved(): draw again;
  // tell(id, value, done), or null for a picture nobody answers in.
  function make(box, { display, ray, screen, moved, tell }) {
    const all = new Map(); // id -> { o, k (where it is), el, held, sent }
    function element(h) {
      const el = document.createElement("div"), pearl = document.createElement("div");
      el.className = "sb3d-handle";
      el.style.cssText = "position:absolute;width:48px;height:48px;margin:-24px 0 0 -24px;touch-action:none;outline:none;pointer-events:" + (tell ? "auto;cursor:grab" : "none");
      pearl.style.cssText = "position:absolute;left:15px;top:15px;width:18px;height:18px;border-radius:50%;box-sizing:border-box;border:1px solid rgba(255,255,255,.85);transition:transform .15s";
      el.appendChild(pearl);
      h.pearl = pearl;
      if (tell) {
        el.tabIndex = 0;
        el.setAttribute("role", "slider");
        const ring = (on) => { pearl.style.transform = on ? "scale(1.35)" : ""; };
        el.addEventListener("focus", () => ring(true));
        el.addEventListener("blur", () => ring(false));
        let grab = null;
        el.addEventListener("pointerdown", (e) => {
          if (e.button || h.held) return;
          e.stopPropagation(); e.preventDefault();
          el.focus({ preventScroll: true });
          el.setPointerCapture(e.pointerId);
          const b = box.getBoundingClientRect(), s = screen(display(place(h.o, h.k)));
          grab = [e.pointerId, e.clientX - b.left - s[0], e.clientY - b.top - s[1]];
          h.held = true;
          el.style.cursor = "grabbing";
        });
        el.addEventListener("pointermove", (e) => {
          if (!h.held || grab?.[0] !== e.pointerId) return;
          const b = box.getBoundingClientRect();
          go(h, nearest(h, e.clientX - b.left - grab[1], e.clientY - b.top - grab[2]));
        });
        const drop = (e) => {
          if (!h.held || grab?.[0] !== e.pointerId) return;
          h.held = false; grab = null;
          clearTimeout(h.rest);
          el.style.cursor = "grab";
          rest(h);
        };
        el.addEventListener("pointerup", drop);
        el.addEventListener("pointercancel", drop);
        el.addEventListener("lostpointercapture", drop);
        el.addEventListener("dblclick", (e) => e.stopPropagation());
        el.addEventListener("keydown", (e) => {
          const way = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
          if (!way || e.ctrlKey || e.metaKey || e.altKey) return;
          e.preventDefault(); e.stopPropagation();
          // (as if held, until no key has come for a while)
          go(h, step(h, way, e.shiftKey ? 10 : 1));
          clearTimeout(h.rest);
          h.rest = setTimeout(() => { if (!h.held) rest(h); }, 400);
        });
      }
      return el;
    }
    // the place nearest to where the hand is, the pixel (x, y)
    function nearest(h, x, y) {
      const { o, k } = h;
      if (o.points) {
        let best = Infinity, at = k[0];
        o.points.forEach((p, i) => {
          const s = screen(display(p)), d = s[2] < 1 ? Math.hypot(s[0] - x, s[1] - y) + (i === k[0] ? 0 : 1e-3) : Infinity;
          if (d < best) { best = d; at = i; }
        });
        return [at];
      }
      const { o: eye, dir } = ray(x, y), a = display(o.at), u = sub(display(add(o.at, o.u)), a), w = sub(eye, a);
      if (!o.v) { // (the point of the line nearest to the line of sight)
        const b = dot(u, dir), c = dot(u, u), low = c - b * b;
        return low > 1e-4 * c ? [clamp(Math.round((dot(u, w) - b * dot(dir, w)) / low), o.range[0])] : k;
      }
      const v = sub(display(add(o.at, o.v)), a), n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      const flat = dot(n, dir) / Math.hypot(...n), t = -dot(n, w) / dot(n, dir);
      if (Math.abs(flat) < 0.03 || !(t > 0)) return k; // (the plane seen from its edge: no hand is that steady)
      const p = add(w, dir, t), uu = dot(u, u), uv = dot(u, v), vv = dot(v, v), d = uu * vv - uv * uv;
      return [clamp(Math.round((dot(p, u) * vv - dot(p, v) * uv) / d), o.range[0]), clamp(Math.round((dot(p, v) * uu - dot(p, u) * uv) / d), o.range[1])];
    }
    // n steps the way an arrow points: along u or v, whichever goes most that way as seen now
    function step(h, way, n) {
      const { o, k } = h;
      if (o.points) return [clamp(k[0] + n * (way[0] || -way[1]), [0, o.points.length - 1])];
      const here = screen(display(place(o, k)));
      let best = 0, to = k;
      for (const i of k.keys()) for (const s of [1, -1]) {
        const next = [...k];
        next[i] += s;
        const q = screen(display(place(o, next))), d = [q[0] - here[0], q[1] - here[1]], along = (d[0] * way[0] + d[1] * way[1]) / (Math.hypot(...d) || 1);
        if (along > best + 1e-9) { best = along; to = [...k]; to[i] = clamp(k[i] + s * n, o.range[i]); }
      }
      return to;
    }
    // (each move is told, and once more when the hand rests, even if the last was answered already)
    function rest(h) {
      if (h.open) tell(h.o.id, h.k, true);
      h.open = false;
    }
    function go(h, k) {
      if (same(k, h.k)) return;
      h.k = k;
      h.sent = h.open = true;
      moved();
      tell(h.o.id, k, false);
    }
    const words = (p) => p.map((x) => +x.toPrecision(6)).join(", ");
    return {
      /** The handles of a scene. One that is held, or whose last place this scene doesn't know yet, stays where it is. */
      show(list) {
        const ids = new Set(list.map((o) => o.id));
        for (const [id, h] of all) if (!ids.has(id)) { clearTimeout(h.rest); h.el.remove(); all.delete(id); }
        for (const o of list) {
          let h = all.get(o.id);
          if (!h) { h = { o, k: o.value }; h.el = element(h); all.set(o.id, h); box.appendChild(h.el); }
          const { value: _, color: _c, ...now } = o, { value: _v, color: _d, ...was } = h.o;
          if (!h.sent || same(o.value, h.k) || !same(now, was)) { h.k = o.value; if (!h.held) h.sent = false; }
          h.o = o;
          const c = o.color || "#ffd9a0";
          h.pearl.style.background = `radial-gradient(circle at 32% 26%, #fff, ${c} 50%, #6a5560)`;
          h.pearl.style.boxShadow = `0 0 13px ${c}`;
          h.el.setAttribute("aria-label", o.label || o.id);
        }
      },
      /** Puts each where it is seen now. */
      draw() {
        for (const h of all.values()) {
          const p = place(h.o, h.k), [x, y, z] = screen(display(p));
          h.el.style.display = z > -1 && z < 1 ? "" : "none";
          h.el.style.left = x + "px"; h.el.style.top = y + "px";
          h.el.setAttribute("aria-valuetext", words(p));
        }
      },
      /** The values they give the formulas of the scene, by name. */
      values() {
        const out = Object.create(null);
        for (const h of all.values()) if (h.o.names) place(h.o, h.k).forEach((x, i) => { out[h.o.names[i]] = x; });
        return out;
      },
      /** Where they are on the screen, for whatever has to keep off them: [x, y, radius] each. */
      places: () => [...all.values()].filter((h) => h.el.style.display !== "none").map((h) => [parseFloat(h.el.style.left), parseFloat(h.el.style.top), 14]),
      get held() { return [...all.values()].some((h) => h.held); },
    };
  }
  window.SagebrushHandles3d = { LIMITS, check, make };
})();
