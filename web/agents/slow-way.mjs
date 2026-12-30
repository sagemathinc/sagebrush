// (tests) A TCP way to a port of this machine that takes `ms` each way, keeps the order, and can be held (what comes is
// refused), cut (what's open is dropped) or frozen (what's open says nothing more and isn't closed, as when a network goes
// away). `rate`: so many bytes a second at most, each way of each connection (none: as fast as it goes).
export function slowWay(to, ms) {
  const state = { ms, rate: 0, held: false, open: new Set() };
  const flush = (s) => { if (!s.up || s.dead || !s.q?.length) return; const n = s.write(s.q); s.q = s.q.subarray(Math.max(0, n)); };
  // (each piece this long after it came, in the order they came: a timer takes the oldest)
  const later = (s, d) => {
    (s.wait ??= []).push(Buffer.from(d));
    const now = performance.now();
    if (state.rate) s.free = Math.max(now, s.free ?? 0) + (d.length / state.rate) * 1000;
    setTimeout(() => { s.q = Buffer.concat([s.q ?? Buffer.alloc(0), s.wait.shift()]); flush(s); }, state.ms + Math.max(0, (s.free ?? 0) - now));
  };
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    open(c) {
      if (state.held) { c.end(); return; }
      state.open.add(c); c.up = true; c.early = [];
      void Bun.connect({ hostname: "127.0.0.1", port: to, socket: { open(h) { h.up = true; h.peer = c; c.peer = h; for (const d of c.early) later(h, d); }, data(h, d) { later(c, d); }, drain: flush, close() { c.end(); } } });
    },
    data(c, d) { if (c.peer) later(c.peer, d); else c.early?.push(Buffer.from(d)); },
    drain: flush,
    close(c) { state.open.delete(c); c.peer?.end(); },
  } });
  return {
    port: server.port,
    get ms() { return state.ms; }, set ms(v) { state.ms = v; },
    get rate() { return state.rate; }, set rate(v) { state.rate = v; },
    get size() { return [...state.open].filter((s) => !s.dead).length; },
    hold(on) { state.held = on; },
    cut() { for (const s of state.open) { s.peer?.terminate?.(); s.terminate?.(); } },
    freeze() { for (const s of state.open) { s.dead = true; if (s.peer) s.peer.dead = true; } },
    stop() { server.stop(true); },
  };
}
