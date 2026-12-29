// ci: none (imported first by the suites that need it, not one itself)
// navigator.locks as a browser has it, where there is none: one holder, or several that share; first come, first served.
const by = new Map();
const next = (l) => { while (l.wait.length && (l.wait[0].shared ? !l.alone : !l.alone && !l.shared)) { const w = l.wait.shift(); if (w.shared) l.shared++; else l.alone = true; w.go(); } };
const locks = {
  request(name, o, run) {
    if (typeof o === "function") { run = o; o = {}; }
    const l = by.get(name) ?? { shared: 0, alone: false, wait: [] }, shared = o.mode === "shared"; by.set(name, l);
    return new Promise((done, no) => {
      const w = { shared, go: () => { Promise.resolve().then(() => run({ name })).then(done, no).finally(() => { if (shared) l.shared--; else l.alone = false; next(l); }); } };
      o.signal?.addEventListener("abort", () => { const i = l.wait.indexOf(w); if (i >= 0) { l.wait.splice(i, 1); no(o.signal.reason); next(l); } });
      l.wait.push(w); next(l);
    });
  },
};
if (!globalThis.navigator?.locks) Object.defineProperty(globalThis.navigator ?? (globalThis.navigator = {}), "locks", { value: locks, configurable: true });
