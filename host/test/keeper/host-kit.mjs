// A real host in a process of its own (a-host.mjs), to be killed and started again, and what a page shows of it.
import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline";

export const nap = (ms) => new Promise((r) => setTimeout(r, ms));
export const until = async (f, ms = 15_000, what = String(f)) => { for (const t = Date.now(); ; await nap(15)) { const r = await f(); if (r) return r; if (Date.now() - t > ms) throw new Error(`waited too long: ${what.slice(0, 200)}`); } };

/** One host's folder, and the host on it, started again as often as it's asked to. */
export function world(home, name, keeper, more = {}) {
  const dir = join(home, name);
  mkdirSync(dir, { recursive: true }); mkdirSync(`${dir}-home`, { recursive: true });
  let p = null, n = 0, wait = new Map(), over = null;
  const w = {
    dir, get alive() { return p !== null; }, get pid() { return p?.pid; },
    /** false: it was killed before it was up. */
    async up(env = {}) {
      p = spawn(process.execPath, [new URL("a-host.mjs", import.meta.url).pathname], { stdio: ["pipe", "pipe", "pipe"], env: { ...process.env, HOME: `${dir}-home`, DIR: dir, KEEPER: keeper ?? "", STUB_LOG: `${dir}.stub`, STUB_REQUESTS: `${dir}.req`, ...more, ...env } });
      p.stdin.on("error", () => {});
      const me = p, mine = (wait = new Map());
      let err = "";
      p.stderr.on("data", (b) => { err = (err + b).slice(-3000); });
      over = new Promise((r) => p.on("exit", (code, sig) => { if (p === me) p = null; for (const f of mine.values()) f({ gone: true }); w.err = err; r(sig ?? code); }));
      const up = new Promise((r) => mine.set(0, r));
      createInterface({ input: p.stdout }).on("line", (l) => { let x; try { x = JSON.parse(l); } catch { return; } const f = mine.get(x.n); mine.delete(x.n); f?.(x); });
      const x = await up;
      if (x.gone && (await over) !== "SIGKILL") throw new Error(`the host didn't start: ${err}`);
      return !x.gone;
    },
    /** null: the host was killed meanwhile. */
    async do(what, x = {}) {
      if (!p) return null;
      const id = ++n, r = new Promise((f) => wait.set(id, f));
      p.stdin.write(`${JSON.stringify({ n: id, do: what, ...x })}\n`);
      const a = await r;
      if (a.e) throw new Error(a.e);
      return a.gone ? null : a.r;
    },
    kill() { p?.kill("SIGKILL"); return over; }, down: () => over,
    leave: async () => { await w.do("leave"); return over; },
    log: () => (existsSync(`${dir}.log`) ? readFileSync(`${dir}.log`, "utf8") : ""),
    /** each message its agent took */
    asked: () => (existsSync(`${dir}.req`) ? readFileSync(`${dir}.req`, "utf8").trim().split("\n").map((l) => JSON.parse(l).text) : []),
    /** Every agent that runs ("agent"), or its keeper ("began"), is killed; once it's gone. */
    async end(which) {
      const run = join(dir, "run"), pids = () => (existsSync(run) ? readdirSync(run) : []).flatMap((d) => { try { if (existsSync(join(run, d, "ended"))) return []; const p = Number(readFileSync(join(run, d, which), "utf8").split(" ")[which === "agent" ? 0 : 2]); process.kill(p, 0); return p > 1 ? [p] : []; } catch { return []; } });
      for (const p of pids()) try { process.kill(p, "SIGKILL"); } catch {}
      await until(() => !pids().length, 10_000, `the end of ${which}`);
    },
    /** what's in run/, but for the host's mark there */
    left: () => (existsSync(join(dir, "run")) ? readdirSync(join(dir, "run")).filter((f) => !f.startsWith(".sagebrush-keepers")) : []),
    /** what went on before it was on the disk itself (a-host.mjs) */
    early: () => (existsSync(`${dir}.early`) ? readFileSync(`${dir}.early`, "utf8").trim().split("\n") : []),
  };
  return w;
}

/** The agents' folders in a host's that don't say that they are this one's (`of`), though the agent was started: none, ever. */
export function strays(dir) {
  const run = join(dir, "run"), s = statSync(dir, { bigint: true });
  return (existsSync(run) ? readdirSync(run) : []).filter((d) => {
    const agent = join(run, d, "agent"); if (!existsSync(agent)) return false;
    let about; try { about = readFileSync(join(run, d, "about"), "utf8"); } catch { return existsSync(agent); }
    try { const { of } = JSON.parse(about); return of.dev !== String(s.dev) || of.ino !== String(s.ino) || typeof of.dir !== "string"; } catch { return true; }
  });
}

/** Every agent left under a keeper in a host's folder ends, with all it started. */
export function endAll(keeper, dir) {
  const run = join(dir, "run");
  for (const n of existsSync(run) ? readdirSync(run) : []) try { spawnSync(keeper, ["end", `SB_KEEPER=${JSON.parse(readFileSync(join(run, n, "about"), "utf8")).mark}`], { timeout: 20_000 }); } catch {}
}

/** What a page shows of a conversation: its events without what's another each time (numbers, times, ids), a message's words
 *  as they stand in the end, whatever pieces they came in. */
export function shown(events) {
  const names = new Map(), call = (id, kind) => { if (id === undefined || id === null) return id; const k = String(id).replace(/msg\d+-/g, "msg-"); return kind === "turn" ? (names.has(id) || names.set(id, `turn ${names.size + 1}`), names.get(id)) : k; };
  const out = [], used = new Map(), onWay = new Set();
  // (one the host hadn't said it took when it was killed: it's said to be dropped at its start, and the page, which was told
  //  nothing, sends it again with the same id and shows it once)
  const again = new Set(events.filter((e, i) => e.method === "chat.message" && events.slice(i + 1).some((x) => x.method === "chat.message" && x.params.id === e.params.id)));
  const lost = new Set([...again].flatMap((m) => { const d = events.find((x) => x.seq > m.seq && x.method === "chat.receipt" && x.params.id === m.params.id); if (d?.params.state === "dropped" && d.params.reason === "restart") return [m, d];
    // (nor one of the host's own, which was on its way when it was killed: its watch gives it again)
    const d2 = m.params.author === "host" && d?.params.state === "dispatching" && events.find((x) => x.seq > d.seq && x.method === "chat.receipt" && x.params.id === m.params.id);
    return d2 && d2.params.state === "dropped" && d2.params.reason === "restart" ? [m, d, d2] : []; }));
  // (…and the turn such a one had begun, whose agent never had it)
  const turns = new Set([...lost].filter((m) => m.method === "chat.message" && m.params.author === "host").flatMap((m) => { const again = events.find((x) => x.seq > m.seq && x.method === "chat.message" && x.params.id === m.params.id); return events.filter((x) => x.seq > m.seq && x.seq < again.seq && x.params.event?.type === "turn_started" && x.params.messages.join() === m.params.id).map((x) => x.params.turn_id); }));
  for (const e of events) {
    const { method, params } = e;
    if (method === "turn.event" && turns.has(params.turn_id)) continue;
    // (nor is where its agent's record stood shown)
    if (lost.has(e) || method === "chat.given") continue;
    // (the turn that has begun names it already)
    if (method === "chat.receipt" && params.state === "started" && events.some((x) => x.seq < e.seq && x.params.turn_id === params.turn_id && x.params.messages?.includes(params.id))) continue;
    // (a message on its way as its host was killed is on its way once more: that's noted, and what its agent was asked says whether it went)
    if (method === "chat.receipt" && !params.reason && (params.state === "queued" || params.state === "dispatching")) {
      const ids = params.ids ?? [params.id];
      if (ids.every((x) => onWay.has(x))) continue;
      if (params.state === "dispatching") for (const x of ids) onWay.add(x);
    }
    const { conversation: _c, at: _at, kept: _k, sum: _s, mark: _m, t: _t, ...p } = params;
    // (a turn is one once it has begun: a message names the one it was to begin, and one that waited begins another)
    if (method === "chat.message") delete p.turn_id; else if ("turn_id" in p) p.turn_id = call(p.turn_id, "turn");
    if (p.event) {
      const { duration_ms: _d, place: _p, ...e } = p.event;
      if (e.message !== undefined && e.type !== "turn_error") e.message = call(e.message);
      if (e.call !== undefined) e.call = call(e.call);
      // (what a turn used is its last word on that, whatever it had said on the way)
      if (e.type === "turn_usage") { used.set(p.turn_id, { method, ...p, event: e }); continue; }
      if (e.type === "turn_finished" && used.has(p.turn_id)) out.push(used.get(p.turn_id));
      const last = out.at(-1)?.event;
      if (e.type === "text_delta" && last?.type === "text_delta" && last.message === e.message && last.revision === e.revision) { last.text += e.text; continue; }
      p.event = e;
    }
    out.push({ method, ...p });
  }
  return out;
}
/** Whether the words of an agent's messages came whole, each once and in order: the first piece where they don't. */
export function differ(a, b) { for (let i = 0; i < Math.max(a.length, b.length); i++) if (JSON.stringify(a[i]) !== JSON.stringify(b[i])) return { i, was: b[i], is: a[i], before: b.slice(Math.max(0, i - 2), i) }; return null; }
