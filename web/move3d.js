// Moving around a 3D drawing: the movement of the 3D viewer (web/viewer3d.js), for a page with any other drawing too
// (three.js, WebGL of its own, a 2D canvas). It draws nothing and needs no library: it turns the mouse, touches, keys
// and a gamepad into a camera, and calls the page's draw() when that changed.
//
//   drag turns (a flick spins) · right-, middle- or shift-drag and two fingers pan · wheel and pinch zoom to the
//   pointer · double click goes to the point under it, beside the drawing home · 0 home · W A S D, Space/E, Q/C move
//   (Shift faster) · arrows turn · + - zoom · T turntable · F fly (the mouse looks, the wheel sets the speed)
//
//   const move = SagebrushMove3d.attach(canvas, { draw, pick });
//   move.redraw();                              // the first picture
//
// attach(el, options): el is the element drawn in, nothing to press inside it. All options but draw may be left out:
//   draw()        draw the view: called in an animation frame, once for all that changed since the last
//   size()        [width, height] of the drawing, CSS pixels (el's own)
//   fov           the angle of view from top to bottom, degrees (30), or a function that says so
//   ortho         true: parallel projection. Half the height seen is camera().dist * tan(fov / 2)
//   pick(x, y)    the drawing's point [x, y, z] at a pixel of el, or null (ray(x, y) helps). Without it a double click
//                 goes home
//   home          the view to begin with and go home to, { az, el, zoom, t }: the eye looks at t from azimuth az and
//                 elevation el (degrees; z is up), at the distance dist / zoom. Read again each time one goes home
//   dist          the eye's distance at zoom 1 (5.2, for a drawing within [-1, 1]^3). Speeds go with it
//   zooms         the least and greatest zoom ([0.3, 40])
//   reach         how far from 0 the keys may take each coordinate of t (30, for dist 5.2)
//   wheel         true, or a function that says so: the wheel zooms also when el hasn't the focus (else, unless Ctrl
//                 is held, the page scrolls)
//   mode(what)    told that "fly", "turntable", "speed" or "lock" (the mouse held or let go) changed
//
// What it returns:
//   view, start   { az, el, zoom, t } now, and at home: copies, there after release() too
//   set(view)     be there at once (any of the four); doesn't draw
//   glide(view, ms)  go there smoothly; focus(point) goes to look at a point, home() home
//   camera()      { eye, dist, d, f, r, u }: the eye, its distance to t, and unit vectors: d from t to the eye, f
//                 forward, r right, u up
//   ray(x, y)     { o, dir } of the line of sight through a pixel of el, from o, dir a unit vector
//   fly, setFly(on), turntable, setTurntable(on), speed (flying), locked (the mouse is held)
//   redraw()      draw in the next frame (after a new size, new data)
//   release()     takes every listener off again, stops, and gives el its cursor, tab index and touch-action back
//
// Who asks for less motion (prefers-reduced-motion) is taken to a place at once, and a flick doesn't spin.
//
// A three.js camera, in draw():
//   const { eye } = move.camera(), [w, h] = [canvas.clientWidth, canvas.clientHeight];
//   camera.up.set(0, 0, 1); camera.position.set(...eye); camera.lookAt(...move.view.t);
//   camera.fov = 30; camera.aspect = w / h; camera.updateProjectionMatrix(); renderer.render(scene, camera);
//
// web/viewer3d.js holds a copy of what follows (it is one plain script everywhere it is used), written there by
// scripts/gen-viewer3d.mjs: run that after a change here. No "<" followed by "/" (it goes into a <script>).
(function () {
  "use strict";
  if (typeof window === "undefined") return;
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const unit = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
  const clampEl = (e) => Math.max(-89, Math.min(89, e));
  const ease = (x) => x * x * (3 - 2 * x);
  const dirOf = (az, el) => {
    const a = (az * Math.PI) / 180, e = (el * Math.PI) / 180;
    return [Math.cos(e) * Math.cos(a), Math.cos(e) * Math.sin(a), Math.sin(e)];
  };
  const calm = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;

  function attach(el, { draw, size = () => [el.clientWidth, el.clientHeight], fov = 30, ortho = false, pick = () => null, home: start = {},
    dist: D = 5.2, zooms: [ZMIN, ZMAX] = [0.3, 40], reach = 30 * D / 5.2, wheel = false, mode = () => {} }) {
    // Orbiting turns about the target t, looking (fly mode) turns about
    // the eye, and moving shifts both.
    const homeView = () => ({ az: -60, el: 25, zoom: 1, t: [0, 0, 0], ...start });
    let view = homeView();
    const half = () => Math.tan(((typeof fov === "function" ? fov() : fov) * Math.PI) / 180 / 2), U = D / 5.2;
    const zoomed = (z) => Math.min(ZMAX, Math.max(ZMIN, z));
    let raf = 0, lastT = 0, fly = false, spin = null, auto = false, tween = null, speed = 1, released = false;
    let vel = [0, 0, 0];
    const keys = new Set(), offs = [];
    const on = (target, type, fn, o) => { target.addEventListener(type, fn, o); offs.push(() => target.removeEventListener(type, fn, o)); };
    const locked = () => document.pointerLockElement === el;

    function camera() {
      const dist = D / view.zoom, d = dirOf(view.az, view.el);
      const eye = [view.t[0] + dist * d[0], view.t[1] + dist * d[1], view.t[2] + dist * d[2]];
      const f = [-d[0], -d[1], -d[2]], r = unit(cross(f, [0, 0, 1])), u = cross(r, f);
      return { eye, dist, d, f, r, u };
    }
    const redraw = () => { if (!raf && !released && el.isConnected) raf = requestAnimationFrame(tick); };
    // turn about the eye (fly) or about the target (orbit)
    function look(daz, del) {
      const { eye, dist } = camera();
      view.az += daz; view.el = clampEl(view.el + del);
      const d = dirOf(view.az, view.el);
      view.t = [eye[0] - dist * d[0], eye[1] - dist * d[1], eye[2] - dist * d[2]];
    }
    function orbit(daz, del) { view.az += daz; view.el = clampEl(view.el + del); }
    function pan(dx, dy) {
      const c = camera(), s = (2 * c.dist * half()) / size()[1];
      view.t = view.t.map((x, i) => x - (dx * c.r[i] - dy * c.u[i]) * s);
    }
    function ray(x, y) {
      const c = camera(), [W, H] = size(), th = half(), px = (2 * x / W - 1) * th * (W / H), py = (1 - 2 * y / H) * th;
      if (ortho) {
        // (parallel rays: from the point of the eye's plane under the cursor)
        const s = c.dist * th;
        return { o: [0, 1, 2].map((i) => c.eye[i] + (px / th) * s * c.r[i] + (py / th) * s * c.u[i] - 20 * U * c.f[i]), dir: c.f };
      }
      return { o: c.eye, dir: unit([0, 1, 2].map((i) => c.f[i] + px * c.r[i] + py * c.u[i])) };
    }
    function set(to) {
      view = { ...view, ...to };
      view.t = [...view.t];
      tween = null; vel = [0, 0, 0]; spin = null;
    }
    function glide(to, ms = 550) {
      const from = { ...view, t: [...view.t] };
      to = { ...from, ...to };
      to.az = from.az + (((to.az - from.az) % 360 + 540) % 360 - 180);
      set(calm() ? to : {});
      if (!calm()) tween = { from, to, t0: performance.now(), ms };
      redraw();
    }
    // orbit about p from where the eye is, moving in a little
    function focus(p) {
      const { eye } = camera(), d = sub(eye, p), L = Math.hypot(...d) || 1;
      const el = (Math.asin(Math.max(-1, Math.min(1, d[2] / L))) * 180) / Math.PI;
      const az = (Math.atan2(d[1], d[0]) * 180) / Math.PI;
      glide({ az, el: clampEl(el), zoom: zoomed(D / (L * 0.7)), t: p });
    }
    function home() { glide(homeView()); }

    function tick(now) {
      raf = 0;
      const dt = lastT ? Math.min(0.1, (now - lastT) / 1000) : 0;
      lastT = now;
      let busy = false;
      if (tween) {
        const x = Math.min(1, (now - tween.t0) / tween.ms), k = ease(x), a = tween.from, b = tween.to;
        view.az = a.az + (b.az - a.az) * k; view.el = a.el + (b.el - a.el) * k;
        view.zoom = Math.exp(Math.log(a.zoom) + (Math.log(b.zoom) - Math.log(a.zoom)) * k);
        view.t = [0, 1, 2].map((i) => a.t[i] + (b.t[i] - a.t[i]) * k);
        if (x >= 1) tween = null; else busy = true;
      }
      // movement input: right, up, forward
      const inp = [0, 0, 0];
      const k = (c) => keys.has(c) ? 1 : 0;
      inp[0] = k("KeyD") - k("KeyA");
      inp[1] = k("KeyE") + k("Space") - k("KeyQ") - k("KeyC");
      inp[2] = k("KeyW") - k("KeyS");
      let lookX = k("ArrowLeft") - k("ArrowRight"), lookY = k("ArrowUp") - k("ArrowDown");
      const gp = fly && navigator.getGamepads ? [...navigator.getGamepads()].find((g) => g && g.connected) : null;
      if (gp) {
        const ax = (i) => (Math.abs(gp.axes[i] || 0) > 0.15 ? gp.axes[i] : 0), bt = (i) => gp.buttons[i]?.value || 0;
        inp[0] += ax(0); inp[2] -= ax(1); inp[1] += bt(7) - bt(6);
        lookX -= ax(2) * 1.5; lookY -= ax(3) * 1.5;
        if (bt(0) > 0.5 || bt(10) > 0.5) inp.forEach((v, i) => (inp[i] = v * 3));
        busy = true; // keep polling while flying with a gamepad
      }
      if (lookX || lookY) {
        (fly ? look : orbit)(lookX * 100 * dt, lookY * 70 * dt);
        busy = true;
      }
      const fast = keys.has("ShiftLeft") || keys.has("ShiftRight") ? 4 : 1;
      const c = camera(), v = speed * fast * (fly ? U : c.dist / 5.2 * 1.5);
      const want = [0, 1, 2].map((i) => (inp[0] * c.r[i] + inp[2] * c.f[i]) * v + (i === 2 ? inp[1] * v : 0));
      const s = 1 - Math.exp(-dt * 9);
      vel = vel.map((x, i) => x + (want[i] - x) * s);
      if (Math.hypot(...vel) > 1e-4 * U || inp.some((x) => x)) {
        view.t = view.t.map((x, i) => Math.max(-reach, Math.min(reach, x + vel[i] * dt)));
        busy = true;
      } else vel = [0, 0, 0];
      if (spin) {
        orbit(spin[0] * dt, spin[1] * dt);
        const damp = Math.exp(-dt * 2.5);
        spin = [spin[0] * damp, spin[1] * damp];
        if (Math.hypot(...spin) < 3) spin = null; else busy = true;
      }
      if (auto) { orbit(-14 * dt, 0); busy = true; }
      draw();
      if (busy) redraw(); else lastT = 0;
    }

    const cursor = () => { el.style.cursor = fly ? "crosshair" : "grab"; };
    function setFly(on) {
      fly = on;
      cursor();
      if (!fly && locked()) document.exitPointerLock();
      spin = null; auto = false;
      mode("fly");
      redraw();
    }
    function setTurntable(on) { auto = on; mode("turntable"); redraw(); }

    // ---- pointers: one rotates (or looks), two pan and pinch; right/shift pans
    const ptrs = new Map();
    let two = null, drag = null;
    const pair = () => {
      const [p, q] = [...ptrs.values()];
      return { d: Math.hypot(p[0] - q[0], p[1] - q[1]), m: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] };
    };
    on(el, "contextmenu", (e) => e.preventDefault());
    on(el, "pointerdown", (e) => {
      el.focus({ preventScroll: true });
      tween = null; spin = null;
      if (fly && e.pointerType === "mouse" && !locked() && el.requestPointerLock) {
        try { const r = el.requestPointerLock(); if (r && r.catch) r.catch(() => {}); } catch (err) { /* not allowed here */ }
      }
      if (locked()) return;
      el.setPointerCapture(e.pointerId);
      ptrs.set(e.pointerId, [e.clientX, e.clientY]);
      if (!fly) el.style.cursor = "grabbing";
      drag = { pan: e.button === 2 || e.button === 1 || e.shiftKey, v: [0, 0], at: performance.now() };
      if (ptrs.size === 2) two = pair();
    });
    on(el, "pointermove", (e) => {
      if (locked()) {
        look(-e.movementX * 0.14, -e.movementY * 0.14);
        redraw();
        return;
      }
      const last = ptrs.get(e.pointerId);
      if (!last) return;
      const now = [e.clientX, e.clientY], dx = now[0] - last[0], dy = now[1] - last[1];
      ptrs.set(e.pointerId, now);
      if (ptrs.size === 2 && two) {
        const q = pair(), r = q.d / (two.d || 1);
        pan(q.m[0] - two.m[0], q.m[1] - two.m[1]);
        if (fly) { const c = camera(); view.t = view.t.map((x, i) => x + c.f[i] * Math.log(r) * 2 * speed * U); }
        else view.zoom = zoomed(view.zoom * r);
        two = q;
      } else if (ptrs.size === 1 && drag) {
        if (drag.pan && !fly) pan(dx, dy);
        else if (fly) look(dx * 0.25, dy * 0.25);
        else {
          orbit(-dx * 0.5, dy * 0.5);
          const t = performance.now(), ms = Math.max(1, t - drag.at);
          drag.v = [0.7 * drag.v[0] + 0.3 * (-dx * 0.5 * 1000 / ms), 0.7 * drag.v[1] + 0.3 * (dy * 0.5 * 1000 / ms)];
          drag.at = t;
        }
      }
      redraw();
    });
    const up = (e) => {
      if (!ptrs.has(e.pointerId)) return;
      ptrs.delete(e.pointerId);
      if (ptrs.size < 2) two = null;
      if (!ptrs.size) {
        if (drag && !drag.pan && !fly && performance.now() - drag.at < 60 && Math.hypot(...drag.v) > 40 && !calm()) { spin = drag.v; redraw(); }
        drag = null;
        cursor();
      }
    };
    on(el, "pointerup", up);
    on(el, "pointercancel", up);
    on(el, "wheel", (e) => {
      if (document.activeElement !== el && !e.ctrlKey && !(typeof wheel === "function" ? wheel() : wheel)) return; // let the page scroll
      e.preventDefault();
      if (fly) { speed = Math.min(20, Math.max(0.05, speed * Math.exp(-e.deltaY * 0.002))); mode("speed"); return; }
      // zoom about the point under the cursor (on the plane through the
      // target; a parallel ray starts 20 further back, ray() above)
      const b = el.getBoundingClientRect(), { o, dir } = ray(e.clientX - b.left, e.clientY - b.top), c = camera();
      const q = o.map((x, i) => x + dir[i] * ((c.dist + (ortho ? 20 * U : 0)) / Math.max(1e-6, dot(dir, c.f))));
      const z = zoomed(view.zoom * Math.exp(-e.deltaY * 0.0015)), s = view.zoom / z;
      view.t = view.t.map((x, i) => q[i] + (x - q[i]) * s);
      view.zoom = z;
      tween = null;
      redraw();
    }, { passive: false });
    on(el, "dblclick", (e) => {
      if (fly) return;
      const b = el.getBoundingClientRect(), p = pick(e.clientX - b.left, e.clientY - b.top);
      if (p) focus(p); else home();
    });
    on(el, "keydown", (e) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const c = e.code;
      if (c === "KeyF") setFly(!fly);
      else if (c === "KeyT") setTurntable(!auto);
      else if (c === "Digit0" || c === "Numpad0" || c === "Home") home();
      else if (e.key === "+" || e.key === "=") view.zoom = Math.min(ZMAX, view.zoom * 1.15);
      else if (e.key === "-") view.zoom = Math.max(ZMIN, view.zoom / 1.15);
      else if (c === "Escape" && fly && !locked()) setFly(false);
      else if (/^(Key[WASDEQC]|Space|Arrow(Left|Right|Up|Down)|Shift(Left|Right))$/.test(c)) { keys.add(c); tween = null; }
      else return;
      e.preventDefault();
      redraw();
    });
    on(el, "keyup", (e) => { keys.delete(e.code); });
    on(el, "blur", () => keys.clear());
    on(document, "pointerlockchange", () => mode("lock"));
    on(window, "gamepadconnected", () => { if (fly) redraw(); });

    const before = [el.style.cursor, el.style.touchAction, el.getAttribute("tabindex")];
    cursor();
    el.style.touchAction = "none";
    if (before[2] === null) el.tabIndex = 0;
    function release() {
      if (released) return;
      released = true;
      for (const off of offs) off();
      cancelAnimationFrame(raf);
      if (locked()) document.exitPointerLock();
      for (const id of ptrs.keys()) if (el.hasPointerCapture(id)) el.releasePointerCapture(id);
      [el.style.cursor, el.style.touchAction] = before;
      if (before[2] === null) el.removeAttribute("tabindex");
    }
    const copy = (v) => ({ ...v, t: [...v.t] });
    return { get view() { return copy(view); }, get start() { return copy(homeView()); }, set, glide, focus, home, camera, ray, redraw, release,
      get fly() { return fly; }, setFly, get turntable() { return auto; }, setTurntable, get speed() { return speed; }, get locked() { return locked(); } };
  }

  window.SagebrushMove3d = { attach };
})();
