// A stand-in for a host's conversations (chats/chats.ts), for suites of the messages between agents: test-message-hosts.mjs,
// test-outside-messages.mjs.
/** The conversations of a host, as chats.ts has them: one turn at a time each, and a queue. lazy: whether a turn that begins
 *  has yet to be given its message. */
export function mkChats(now, lazy = () => false) {
  const all = new Map(), give = (x) => { const m = x.fresh; x.fresh = null; if (m) { x.had.set(m.id, now()); x.log.push(m); x.turns.set(m.id, "runs"); } }, over = (x, how) => { for (const [id, t] of x.turns) if (t === "runs") x.turns.set(id, how); }, began = (x, m) => { x.busy = true; x.fresh = m; if (!lazy()) give(x); };
  const next = (x, how = "ended") => { give(x); over(x, how); x.busy = false; const m = x.queue.shift(); if (m) began(x, m); }, isFresh = (x, id) => x.fresh?.id === id;
  return {
    all, add(c, busy = false) { all.set(c, { busy, had: new Map(), fell: new Map(), fresh: null, queue: [], log: [], turns: new Map(), notices: [], about: [] }); return c; },
    /** (chats.ts notice) */
    notice(c, text, about, again) { const x = all.get(c); if (!x) return true; if (x.full) return false; if (again && x.about.includes(about)) return true; x.notices.push(text); x.about.push(about); return true; },
    get: (c) => (all.has(c) && !all.get(c).shut ? { meta: { title: c } } : null), exists: (c) => all.has(c), titleOf: () => "a title",
    send(c, m) { const x = all.get(c); if (!x || x.shut) throw new Error("no such conversation"); if (x.full) throw new Error("the disk is full"); if (x.had.has(m.id) || isFresh(x, m.id) || x.queue.some((q) => q.id === m.id)) return "duplicate"; x.fell.delete(m.id); if (x.busy) { x.queue.push(m); return "queued"; } began(x, m); return "started"; },
    became(c, id) { const x = all.get(c); if (x?.shut) return undefined; if (!x) return null; return x.queue.some((q) => q.id === id) ? "queued" : isFresh(x, id) ? "starting" : x.had.has(id) ? "had" : x.fell.get(id) ?? null; },
    messageState(c, id) { const x = all.get(c); return !x ? null : x.queue.some((q) => q.id === id) ? { state: "queued" } : x.had.has(id) ? { state: "started", at: x.had.get(id) } : x.fell.has(id) ? { state: "dropped" } : null; },
    /** the person's Stop; a turn's own end; the host starts again */
    stop(c) { const x = all.get(c); for (const m of [x.fresh ?? [], x.queue].flat()) x.fell.set(m.id, "stopped"); over(x, "stopped"); x.fresh = null; x.queue = []; x.busy = false; },
    finish: (c, how) => next(all.get(c), how),
    isRunning: (c) => !!all.get(c)?.busy, turnOf: (c, id) => all.get(c)?.turns.get(id), givenNow: (c) => [...(all.get(c)?.turns ?? [])].flatMap(([id, t]) => (t === "runs" ? id : [])),
    restart() { for (const x of all.values()) { for (const m of [x.fresh ?? [], x.queue].flat()) x.fell.set(m.id, "dropped"); over(x, "cut"); x.fresh = null; x.queue = []; x.busy = false; } },
    remove(c) { const x = all.get(c); all.delete(c); return x.had.keys(); },
    texts: (c) => all.get(c).log.map((m) => m.text), waiting: (c) => all.get(c).queue.map((m) => m.text), notices: (c) => all.get(c).notices,
  };
}
