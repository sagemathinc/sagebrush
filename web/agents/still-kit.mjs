// (tests) What moves in the page, and when: a recorder put in a page before its own script. Each frame it compares the
// box of every part that's shown with the frame before, scrolling taken out of it, and keeps the browser's own layout
// shifts beside it. A part drawn anew (the same text in the same kind of element, the old one gone in that frame) is
// the same part. Used by test-agents-still.mjs.
export const RECORDER = `(() => {
  if (window.__still) return;
  const S = window.__still = { moves: [], shifts: [] }, had = new Map();
  const PARTS = "button, select, a, summary, input, [role=tab], [role=status], nav.side, main, #artifacts, .pane-body, .pane-bar > *, #log, #log > *, #log .msg, #log .msg > *, .composer, #editor, .top, .sep, .ft-row, .trow, .thost, #threads > *, .cell, .cell > *, .cell .out > *, .nb-root, .tab-wrap, .tab, section, dialog, dialog *, h1, h2, h3, #conn-bar, #agent-opts, #agent-opts *, #home > *, .hnb-line > *, .top *, [data-still]";
  const name = (e) => { if (!e) return "?"; if (e.nodeType === 3) return "text in " + name(e.parentElement); const c = typeof e.className === "string" ? e.className.trim().split(/\\s+/).filter(Boolean).slice(0, 3).join(".") : ""; return e.nodeName.toLowerCase() + (e.id ? "#" + e.id : "") + (c ? "." + c : "") + " " + JSON.stringify((e.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 28)); };
  const same = (e) => e.nodeName + "|" + e.id + "|" + (e.textContent ?? "").replace(/\\s+/g, " ").trim().slice(0, 60);
  const r1 = (x) => Math.round(x * 10) / 10;
  const box = (e) => { const r = e.getBoundingClientRect(); if (!r.width || !r.height || !e.checkVisibility({ visibilityProperty: true })) return null; let x = r.x, y = r.y; for (let p = e.parentElement; p; p = p.parentElement) { x += p.scrollLeft; y += p.scrollTop; } return [r1(x), r1(y), r1(r.width), r1(r.height)]; };
  // (each frame as it's drawn: read after what the page's own ResizeObservers changed in it, which a frame's callbacks
  //  come before. Observers are told in the order they were made, and one of the page's may be made later in this same
  //  frame: so the look is a second round's, which comes after every observer of the first)
  const after = (e, f) => { const o = new ResizeObserver(() => { o.disconnect(); f(); }); o.observe(e); };
  const frame = () => {
    requestAnimationFrame(frame);
    if (document.body) after(document.documentElement, () => after(document.body, look));
  };
  const look = () => {
    const t = performance.now(), moved = new Map(), now = new Map(), fresh = [];
    for (const e of document.querySelectorAll(PARTS)) {
      const b = box(e), a = had.get(e);
      if (!b) continue;
      now.set(e, b);
      if (!a) fresh.push(e);
      if (a) { const d = b.map((x, i) => x - a[i]); if (d.some((x) => Math.abs(x) > 0.6)) moved.set(e, d); }
    }
    if (fresh.length && fresh.length < 400) {
      const gone = new Map();
      for (const [e, b] of had) if (!now.has(e) && !e.isConnected) { const k = same(e); gone.set(k, gone.has(k) ? null : b); }
      if (gone.size) for (const e of fresh) { const k = same(e), a = gone.get(k); if (!a) continue; gone.delete(k); const d = now.get(e).map((x, i) => x - a[i]); if (d.some((x) => Math.abs(x) > 0.6)) { moved.set(e, d); had.set(e, a); } }
    }
    for (const [e, d] of moved) {
      // (carried along by a part around it that moved as much: that part is the one to name)
      let p = e.parentElement; while (p && !moved.has(p)) p = p.parentElement;
      const q = p && moved.get(p);
      if (q && Math.abs(q[0] - d[0]) < 0.7 && Math.abs(q[1] - d[1]) < 0.7 && Math.abs(d[2]) < 0.7 && Math.abs(d[3]) < 0.7) continue;
      S.moves.push({ t, e, what: name(e), from: had.get(e), to: now.get(e) });
    }
    had.clear(); for (const [e, b] of now) had.set(e, b);
  };
  requestAnimationFrame(frame);
  S.take = () => {
    const by = new Map();
    for (const m of S.moves) { const k = by.get(m.e); if (k) { k.steps.push([m.from, m.to]); k.to = m.to; k.n++; k.at.push(Math.round(m.t)); k.last = m.t; k.what = name(m.e); } else by.set(m.e, { what: m.what, from: m.from, to: m.to, steps: [[m.from, m.to]], n: 1, at: [Math.round(m.t)], last: m.t }); }
    const out = { moves: [...by.values()].map((m) => ({ ...m, last: Math.round(m.last) })), shifts: S.shifts.splice(0) };
    S.moves.length = 0;
    return out;
  };
  try { new PerformanceObserver((l) => { for (const e of l.getEntries()) S.shifts.push({ t: Math.round(e.startTime), v: r1(e.value * 1000) / 1000, input: e.hadRecentInput, of: e.sources.slice(0, 5).map((s) => name(s.node) + " " + [s.previousRect, s.currentRect].map((r) => [r.x, r.y, r.width, r.height].map(Math.round).join(",")).join(" -> ")) }); }).observe({ type: "layout-shift", buffered: true }); } catch {}
})();`;
