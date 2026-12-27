// (tests) A TCP way to a port of this machine that takes `ms` each way, keeps the order, and can be held (what comes is
// refused), cut (what's open is dropped) or frozen (what's open says nothing more and isn't closed, as when a network goes
// away). `rate`: so many bytes a second go each way at most, one connection's after the other's (0: any number). `down`,
// `up`: the bytes that went to who dialed, and from them.
export function slowWay(to, ms, rate = 0) {
  const state = { ms, rate, down: 0, up: 0, held: false, open: new Set() }, free = { down: 0, up: 0 };
  const flush = (s) => { if (!s.up || s.dead || !s.q?.length) return; const n = s.write(s.q); s.q = s.q.subarray(Math.max(0, n)); };
  // (each piece this long after it came, in the order they came: a timer takes the oldest)
  const later = (s, d) => {
    const way = s.dialed ? "down" : "up", part = state.rate ? 4096 : d.length;
    for (let i = 0; i < d.length; i += part) {
      const x = Buffer.from(d.subarray(i, i + part)), now = performance.now();
      free[way] = state.rate ? Math.max(now, free[way]) + (x.length * 1000) / state.rate : now;
      (s.wait ??= []).push(x);
      setTimeout(() => { const x = s.wait.shift(); state[way] += x.length; s.q = s.q?.length ? Buffer.concat([s.q, x]) : x; flush(s); }, free[way] - now + state.ms);
    }
  };
  const server = Bun.listen({ hostname: "127.0.0.1", port: 0, socket: {
    open(c) {
      if (state.held) { c.end(); return; }
      state.open.add(c); c.up = c.dialed = true; c.early = [];
      void Bun.connect({ hostname: "127.0.0.1", port: to, socket: { open(h) { h.up = true; h.peer = c; c.peer = h; for (const d of c.early) later(h, d); }, data(h, d) { later(c, d); }, drain: flush, close() { c.end(); }, connectError() { c.end(); } } }).catch(() => {});
    },
    data(c, d) { if (c.peer) later(c.peer, d); else c.early?.push(Buffer.from(d)); },
    drain: flush,
    close(c) { state.open.delete(c); c.peer?.end(); },
  } });
  return {
    port: server.port,
    get ms() { return state.ms; }, set ms(v) { state.ms = v; },
    set rate(v) { state.rate = v; }, get down() { return state.down; }, get up() { return state.up; },
    get size() { return [...state.open].filter((s) => !s.dead).length; },
    hold(on) { state.held = on; },
    cut() { for (const s of state.open) { s.peer?.terminate?.(); s.terminate?.(); } },
    freeze() { for (const s of state.open) { s.dead = true; if (s.peer) s.peer.dead = true; } },
    stop() { server.stop(true); },
  };
}
