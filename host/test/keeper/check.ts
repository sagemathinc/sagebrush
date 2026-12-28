// Every order of events, with a death of the host's side or of a keeper before and after each single action: the host's
// own src/keeper/side.ts and the keeper's own keeper/src/step.rs (as wasm) in a small world of files, connections and
// agents. Nothing is sampled: all states that can come about are visited.
//   bun check.ts <case> <keeper.wasm> [side.ts]      prints one line of JSON; exit 1 and the way there if a rule is broken
// The rules (checked in every state; `end` those where nothing more can happen without a new fault):
//   log      the log has each line of an agent's output once, in order, nothing else
//   once     no message reaches an agent's session twice
//   one      never two living agents for one conversation
//   named    nothing runs that no folder names
//   disk     a keeper never says there is more output than is on disk
//   there    output that is still needed is never deleted
//   room     a keeper never holds more output than its ring takes, and never reads when that's full
//   last     of an agent that ended by itself the log has all it ever said
//   floor    nothing is said to a keeper below `now`
//   end      every message reached the session; every line is in the log; a turn cut off was told to go on, once; one
//            folder at most, its keeper not below a floor; and from every state there is a way to such an end
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
const [name, wasmFile, sideFile] = process.argv.slice(2);
const S: typeof import("../../src/keeper/side.ts") = await import(resolve(sideFile ?? new URL("../../src/keeper/side.ts", import.meta.url).pathname));
const { instance } = await WebAssembly.instantiate(readFileSync(wasmFile), {});
const X = instance.exports as any;

type Case = {
  agents: number; msgs: number;
  /** how often each may happen: the host dies, a keeper dies, a connection breaks, an agent ends by itself, a full disk
   *  refuses, ending fails, a start fails, a keeper is given up before it did anything (it's only slow), a floor is raised, the host's number is set back (a copy put back) */
  host?: number; keeper?: number; cut?: number; exit?: number; full?: number; endFails?: number; startFails?: number; slow?: number; now?: number; replace?: number; back?: number; power?: number;
  /** the disk stands still (for as long as one likes), and what's killed meanwhile isn't gone before it goes on; a day passes without a host */
  still?: number; day?: number;
  /** the person wants it started again; it takes messages in the middle of a turn, and one end is all of theirs */
  asked?: number; steer?: boolean;
  /** the host can't do something: no room, no right to */
  trouble?: number;
  /** units of output (two to a line) a keeper holds, and has on disk before it waits for a host */
  ring?: number; kept?: number;
  /** output comes to the keeper in halves of lines too */
  halves?: boolean;
  /** the agent goes on living when its keeper is dead (macOS; on Linux the kernel ends it) */
  orphans?: boolean;
  /** no agent ever starts */
  never?: boolean;
  /** messages come one by one at any time, not all at the beginning */
  late?: boolean;
};
const CASES: Record<string, Case> = {
  plain: { agents: 1, msgs: 3 },
  halves: { agents: 1, msgs: 2, halves: true, exit: 1 },
  host3: { agents: 1, msgs: 2, host: 3 },
  msgs3: { agents: 1, msgs: 3, host: 2 },
  host2late: { agents: 1, msgs: 2, host: 2, late: true },
  both: { agents: 1, msgs: 2, host: 2, keeper: 1, orphans: true },
  both3: { agents: 1, msgs: 3, host: 1, keeper: 2, orphans: true },
  bothLinux: { agents: 1, msgs: 2, host: 2, keeper: 2 },
  cut: { agents: 1, msgs: 2, host: 1, cut: 2, keeper: 1 },
  exit: { agents: 1, msgs: 2, host: 2, exit: 2 },
  full: { agents: 1, msgs: 2, host: 1, full: 2, exit: 1 },
  now: { agents: 1, msgs: 2, host: 2, now: 1, orphans: true },
  now2: { agents: 1, msgs: 2, host: 1, now: 2, orphans: true, late: true },
  nowFails: { agents: 1, msgs: 2, host: 1, now: 1, endFails: 2, keeper: 1, orphans: true },
  replace: { agents: 1, msgs: 2, host: 2, replace: 1, late: true },
  floors: { agents: 1, msgs: 2, host: 1, replace: 1, now: 1, exit: 1 },
  back: { agents: 1, msgs: 2, host: 2, back: 1 },
  starts: { agents: 1, msgs: 2, host: 2, startFails: 2 },
  slow: { agents: 1, msgs: 2, host: 1, slow: 2 },
  still: { agents: 1, msgs: 2, still: 1, ring: 2, host: 1, exit: 1 },
  still2: { agents: 1, msgs: 1, still: 2, ring: 3, halves: true, host: 1, keeper: 1 },
  stillNow: { agents: 1, msgs: 2, still: 1, ring: 2, now: 1, keeper: 1, orphans: true },
  stillFull: { agents: 1, msgs: 2, still: 1, ring: 1, full: 1, cut: 1, halves: true },
  kept: { agents: 1, msgs: 2, host: 2, kept: 2, ring: 2 },
  day: { agents: 1, msgs: 2, host: 2, day: 1 },
  trouble: { agents: 1, msgs: 2, trouble: 2, host: 1 },
  trouble2: { agents: 1, msgs: 1, trouble: 2, keeper: 1, slow: 1, now: 1, orphans: true },
  steer: { agents: 1, msgs: 2, steer: true, host: 1, keeper: 1, orphans: true },
  steer3: { agents: 1, msgs: 3, steer: true, exit: 1 },
  asked: { agents: 1, msgs: 2, asked: 1, host: 2, orphans: true },
  asked2: { agents: 1, msgs: 1, asked: 2, host: 1, keeper: 1, now: 1, late: true },
  power: { agents: 1, msgs: 2, power: 1, host: 1 },
  power2: { agents: 1, msgs: 1, power: 2, exit: 1 },
  never: { agents: 1, msgs: 2, host: 2, keeper: 1, never: true },
  // (two agents share only the host's life, its number, and the few places for ending: a dying host and a floor together, for two, is more than 48 GB)
  two: { agents: 2, msgs: 1, host: 1 },
  twoDie: { agents: 2, msgs: 1, keeper: 1, orphans: true },
  twoNow: { agents: 2, msgs: 1, now: 1 },
};
const C = CASES[name];
if (!C) { console.log(Object.keys(CASES).join(" ")); process.exit(name ? 2 : 0); }

// ---- the world: plain data, so that a state is its JSON
type Conn = { id: number; gen: number; h: boolean; k: boolean; toK: [string, number, string?][]; toH: any; bye: number };
type Keeper = { gen: number; st: number[]; acts: [number, number][]; evs: [number, number, number, number][]; disk: [number, number, string?][]; buf: string[]; part: string; tmp: string; feed: number; listens: boolean; dead: boolean };
type Agent = { gen: number; stdin: string[]; out: string[]; doing: string; alive: boolean };
type Folder = { ver: number; began: string; sock: boolean; ended: string | null; first: number; out: string[]; ins: string[] };
type One = { wants: number; log: any[]; k: any; synced: number; gone: string[]; fold: Record<number, Folder>; sess: string[]; K: Keeper[]; A: Agent[]; C: Conn[]; made: Record<number, string[]>; goes: string[]; dud: number; still: boolean };
type HostSide = { s: any; acts: any[]; evs: any[]; conn: number };
type World = { epoch: number; now: number; rep: number; ver: number; H: null | { epoch: number; sides: HostSide[] }; ag: One[]; b: Record<string, number> };
const FAULTS = ["host", "keeper", "cut", "exit", "full", "endFails", "startFails", "slow", "now", "replace", "back", "power", "still", "day", "asked", "trouble"] as const;

const want = (i: number) => `m${i + 1}`;
const first = (): World => ({
  epoch: 1, now: 0, rep: 0, ver: 1, H: null, b: Object.fromEntries(FAULTS.map((f) => [f, (C as any)[f] ?? 0])),
  ag: Array.from({ length: C.agents }, () => ({ wants: C.late ? 0 : C.msgs, log: C.late ? [] : Array.from({ length: C.msgs }, (_, i) => ({ t: "want", id: want(i) })), k: S.nothingKnown(), synced: 0, gone: [], fold: {}, sess: [], K: [], A: [], C: [], made: {}, goes: [], dud: 0, still: false })),
});
class Broken extends Error {}
const bad = (rule: string, s: string) => { throw new Broken(`${rule}: ${s}`); };
const floors = (w: World) => ({ keeper: { replace: w.rep, now: w.now }, programs: {} });

// A state is copied for each thing that may happen next. A side's state, a log, a keeper's words are never changed, only
// replaced: they're shared, and stand in the key as a number each.
const copy = (w: World): World => ({
  ...w, b: { ...w.b }, H: w.H && { ...w.H, gate: { has: (w.H as any).gate?.has ?? -1, ask: [...((w.H as any).gate?.ask ?? [])] }, sides: w.H.sides.map((h) => ({ s: h.s, acts: [...h.acts], evs: [...h.evs], conn: h.conn })) } as World["H"],
  ag: w.ag.map((o) => ({
    wants: o.wants, log: o.log, k: o.k, synced: o.synced, gone: o.gone, sess: o.sess, goes: o.goes, dud: o.dud, still: o.still, made: { ...o.made }, fold: Object.fromEntries(Object.entries(o.fold).map(([g, f]) => [g, { ...f, out: [...f.out], ins: [...f.ins] }])),
    K: o.K.map((k) => ({ ...k, acts: [...k.acts], evs: [...k.evs], disk: [...k.disk], buf: [...k.buf] })), A: o.A.map((a) => ({ ...a, stdin: [...a.stdin], out: [...a.out] })), C: o.C.map((c) => ({ ...c, toK: [...c.toK] })),
  })),
});
const numbers = new Map<string, number>(), known = new WeakMap<object, number>();
const num = (x: object) => { let n = known.get(x); if (n === undefined) { const t = JSON.stringify(x); n = numbers.get(t); if (n === undefined) numbers.set(t, (n = numbers.size)); known.set(x, n); } return n; };
const nums = (l: object[]) => { let t = ""; for (const x of l) t += num(x) + ","; return t; };
const keyOf = (w: World) => {
  let t = `${w.epoch},${w.now},${w.rep},${w.ver}|`;
  for (const f of FAULTS) t += w.b[f] + ",";
  if (w.H) { t += `|${w.H.epoch}`; const g = (w.H as any).gate; if (g) t += `,${g.has},${g.ask}`; for (const h of w.H.sides) t += `|${num(h.s)};${nums(h.acts)};${nums(h.evs)};${h.conn}`; }
  for (const o of w.ag) {
    t += `#${o.wants},${num(o.log)},${num(o.k)},${o.synced},${o.gone};${o.sess};${o.goes};${o.dud},${o.still}`;
    for (const g in o.made) t += `|${g}:${o.made[g].length ? num(o.made[g]) : ""}`;
    for (const g in o.fold) { const f = o.fold[g]; t += `|${g}:${f.ver},${f.began},${f.sock},${f.ended},${f.first},${f.out},${f.ins}`; }
    for (const k of o.K) t += `|K${k.gen},${num(k.st)};${k.acts.join(";")}|${k.evs.join(";")}|${k.disk.join(";")}|${k.buf},${k.part},${k.tmp},${k.feed},${k.listens},${k.dead}`;
    for (const a of o.A) t += `|A${a.gen},${a.stdin};${a.out};${a.doing},${a.alive}`;
    for (const c of o.C) t += `|C${c.id},${c.gen},${c.h},${c.k},${c.bye};${c.toK.join(";")};${c.toH ? num(c.toH) : ""}`;
  }
  return t;
};

// ---- the keeper's own step
const at = X.mem() / 4, W = 27;
const words = () => new Uint32Array(X.memory.buffer);
/** Lines the host reads at a time. */
const PIECE = 2;
const RING = C.ring ?? (C.halves ? 3 : 100);
X.start(RING, 3, C.kept ?? 1000);
const K0 = [...words().slice(at, at + W)];
if (C.day) K0[25] = 1;
const NOBODY = 0xffffffff;
function kstep(k: Keeper, ev: [number, number, number, number]) {
  const m = words();
  for (let i = 0; i < W; i++) m[at + i] = k.st[i];
  X.step(...ev);
  k.st = [...m.slice(at, at + W)];
  for (let i = 0; i < m[at + W]; i++) k.acts.push([m[at + W + 1 + 2 * i], m[at + W + 2 + 2 * i]]);
}
/** What came of its actions, as main.rs does it: once all of a step are done, one after the other. (A death between an
 *  action and the pure step on its result is the same as one just after the step: nothing outside has changed.) */
function kgo(o: One, k: Keeper) { while (o.K.includes(k) && !k.dead) if (k.disk[0]?.[0] === 11 && !o.still) k.disk.shift(); else if (k.acts.length && (UNSEEN.includes(k.acts[0][0]) || DISK.includes(k.acts[0][0]))) kdo(o, k); else if (!k.acts.length && k.evs.length) kstep(k, k.evs.shift()!); else break; }
/** Actions nobody else can see done or not done (Skip, CloseStdin; what is handed to the disk): with the one after. So is
 *  telling how things are: that a keeper died before it told so is a death of its own kind, below. */
const UNSEEN = [7, 12, 16], HALF = "half";
function hgo(w: World, i: number) { const h = w.H?.sides[i]; while (h) if (!h.acts.length && h.evs.length) hear(w, i, h.evs.shift()); else if (h.acts.length && quiet(h.acts[0])) hact(w, i, false); else break; }
/** The host's that change nothing and read what only the host changes. */
const quiet = (a: any) => a.a === "list" || a.a === "session" || (a.a === "wait" && a.why !== "starting");
const phase = (k: Keeper) => k.st[0], writer = (k: Keeper) => k.st[2], taken = (k: Keeper) => k.st[6];
const wantsOut = (k: Keeper) => (k.st[26] & 1) !== 0, wantsRetry = (k: Keeper) => (k.st[26] & 2) !== 0, wantsWrite = (k: Keeper) => (k.st[26] & 4) !== 0;
const killKeeper = (o: One, k: Keeper) => {
  // (one that is with a disk that stands still: its agent is ended, and it does nothing more but this last thing. Its
  // socket and connections are there till then, and nobody answers)
  if (o.still && k.disk.length && !k.dead) { k.dead = true; k.acts = []; k.evs = []; k.disk = k.disk.slice(0, 1); k.feed = 0; }
  else o.K = o.K.filter((x) => x !== k);
  // (what it had sent is still in the host's socket)
  if (!o.K.includes(k)) for (const c of o.C) if (c.gen === k.gen) { c.k = false; c.toK = []; }
  for (const a of o.A) if (a.gen === k.gen && !(C.orphans && a.alive)) a.alive = false;
  o.A = o.A.filter((a) => a.alive || a.gen !== k.gen);
  tidy(o);
};
const tidy = (o: One) => { o.C = o.C.filter((c) => c.h || (c.k && (c.toK.length || true))); };
const alive = (o: One, gen: number) => o.K.find((k) => k.gen === gen && !k.dead);

/** Actions the disk thread does, one after the other, whenever it gets to it (a disk that stands still is one that
 *  doesn't get to it for a long time). */
const DISK = [6, 8, 9, 11, 13, 15, 18];
/** One action of a keeper: for the disk it's only handed over. */
function kdo(o: One, k: Keeper) { if (DISK.includes(k.acts[0][0])) { const [a, v] = k.acts.shift()!; k.disk.push(a === 6 ? [a, v, k.part] : [a, v]); if (a === 6) k.part = ""; } else kact(o, k, k.acts.shift()!, false); }
/** The action itself. `f`: a full disk refuses it. */
function kact(o: One, k: Keeper, [a, v, id]: [number, number, string?], f: boolean, startFails = false) {
  const d = o.fold[k.gen], res = (kind: number, x = 0) => k.evs.push([kind, x, 0, 0]), c = o.C.find((c) => c.gen === k.gen && c.id === v);
  switch (a) {
    case 0: { const ok = !!d && !d.sock; if (ok) { d.sock = true; k.listens = true; } res(1, +ok); break; }
    case 1: { const ok = !!d && d.began === "none"; if (ok) d.began = "keeper"; res(2, +ok); break; }
    case 2: {
      if (startFails || C.never) { res(3, 0); break; }
      // (macOS: a child whose keeper is dead before it is the agent doesn't become it)
      o.A.push({ gen: k.gen, stdin: [], out: [], doing: "", alive: true }); o.made[k.gen] = [];
      res(3, 1); break;
    }
    case 3: if (c) { c.bye = k.st[1]; c.k = false; c.toK = []; } if (writer(k) === v) res(9, v); break;
    case 4: bad("sense", "a keeper was told something senseless"); break;
    case 5: if (c) { c.k = false; c.toK = []; } if (writer(k) === v) res(9, v); break;
    // (a message of which only half came is never whole: its sender's end is the next thing heard)
    // (nor is one that was given up meanwhile: main.rs numbers them)
    case 6: k.tmp = id!; if (id !== HALF && !k.disk.some((x) => x[0] === 8)) res(10, +!f); break;
    case 7: k.part = ""; break;
    case 8: k.tmp = ""; break;
    case 9: if (f || !d) { res(11, 0); break; } if (d.ins.length >= v) d.ins[v - 1] = k.tmp; else d.ins.push(k.tmp); k.tmp = ""; res(11, 1); break;
    case 10: k.feed = v; break;
    case 11: break;
    case 12: break;
    case 13: { if (f || !d) { res(15, 0); break; } const n = k.buf.length; d.out.push(...k.buf); k.buf = []; res(15, n); break; }
    case 14: { const g = o.A.find((x) => x.gen === k.gen); if (g?.out.length) { const n = Math.min(g.out.length, RING - k.buf.length); k.buf.push(...g.out.splice(0, n)); res(14, n); } else res(16); break; }
    case 15: { if (!d) { res(17, 0); break; } const n = Math.min(v, d.first + d.out.length - 1) - d.first; if (n > 0) { d.out.splice(0, n); d.first += n; } res(17, d.first); break; }
    case 16: for (const c of o.C) if (c.gen === k.gen && c.k && c.h && c.id === writer(k)) c.toH = { taken: taken(k), first: k.st[12], size: k.st[13], refusals: k.st[18], closed: !!k.st[11] }; break;
    case 17: for (const g of o.A) if (g.gen === k.gen) g.alive = false; break;
    case 18: if (f || !d) { res(19, 0); break; } d.ended = String(k.st[19]); res(19, 1); break;
    case 19: killKeeper(o, k); break;
  }
}

/** One action of the host for agent i. */
function hact(w: World, i: number, endFails: boolean) {
  const h = w.H!.sides[i], o = w.ag[i], a = h.acts.shift(), d = a.gen ? o.fold[a.gen] : undefined, res = (e: any) => h.evs.push(e), about = (v: number) => ({ keeper: v, program: "p", version: "1" });
  const c = o.C.find((c) => c.h && c.id === h.conn), k = c && alive(o, c.gen);
  switch (a.a) {
    case "list": { const g = Object.keys(o.fold).map(Number); if (g.length > 1) bad("one", "two folders"); res({ e: "listed", gen: g[0] ?? null }); break; }
    case "make": if (d) { res({ e: "made", ok: false }); break; } o.fold[a.gen] = { ver: w.ver, began: "none", sock: false, ended: null, first: 0, out: [], ins: [] }; res({ e: "made", ok: true, about: about(w.ver) }); break;
    case "spawn": o.K.push({ gen: a.gen, st: [...K0], acts: [], evs: [[0, 0, 0, 0]], disk: [], buf: [], part: "", tmp: "", feed: 0, listens: false, dead: false }); res({ e: "spawned" }); break;
    case "look": if (!d) bad("there", "the folder looked at is gone"); res({ e: "looked", began: d!.began, about: about(d!.ver) }); break;
    case "void": if (d!.began === "none") d!.began = "void"; res({ e: "voided" }); break;
    case "connect": {
      const k = o.K.find((k) => k.gen === a.gen);
      if (!k?.listens) { res({ e: "connected", ok: "no" }); break; }
      let id = 0; while (o.C.some((c) => c.id === id)) id++;
      o.C.push({ id, gen: a.gen, h: true, k: true, toK: [], toH: null, bye: 0 }); h.conn = id;
      res({ e: "connected", ok: "yes" }); break;
    }
    case "hello": if (c?.k) { if (h.s.floors.keeper.now > o.fold[c.gen].ver) bad("floor", "hello to a keeper below `now`"); c.toK.push(["hello", a.epoch]); } break;
    case "write": if (c?.k) { if (h.s.floors.keeper.now > o.fold[c.gen].ver) bad("floor", "a message to a keeper below `now`"); c.toK.push(["write", a.n, a.id]); } break;
    case "kept": o.synced = o.log.length; if (c?.k) c.toK.push(["kept", a.to]); break;
    case "hangup": if (c) { c.h = false; c.toH = null; tidy(o); } h.conn = -1; break;
    case "ended": res({ e: "endedIs", how: d!.ended }); break;
    case "endAll": {
      // the keeper, then the agent: two steps, so that the host may die between them
      const k = alive(o, a.gen);
      if (endFails) { res({ e: "allEnded", ok: false }); break; }
      if (k) { killKeeper(o, k); h.acts.unshift(a); break; }
      o.A = o.A.filter((x) => x.gen !== a.gen);
      res({ e: "allEnded", ok: true }); break;
    }
    case "remove": delete o.fold[a.gen]; res({ e: "removed" }); break;
    case "read": {
      if (d!.first > a.from) bad("there", `output from ${a.from} on is wanted and begins at ${d!.first}`);
      const units = d!.out.slice(Math.max(0, a.from - d!.first), a.last ? undefined : Math.max(0, a.to - d!.first)), lines: any[] = [];
      // a line is two halves, "x[" and "x]"
      let from = a.from;
      while (units.length >= 2) { const [x, y] = units.splice(0, 2); if (x.slice(0, -1) !== y.slice(0, -1) || !x.endsWith("[") || !y.endsWith("]")) bad("log", `a line from the middle: ${x} ${y}`); from += 2; const t = x.slice(0, -1); lines.push({ end: from, text: t, ...(t[0] === "z" ? { done: t.slice(1).split("+") } : {}) }); if (lines.length === PIECE) break; }
      res({ e: "got", lines, more: lines.length === PIECE }); break;
    }
    case "session": res({ e: "sessionIs", seen: a.ids.filter((x: string) => o.sess.includes(x)) }); break;
    case "log": if (a.e.t === "send" && o.log.some((e) => e.t === "line" && e.done?.includes(a.e.id))) bad("once", `${a.e.id} is given again, and was dealt with`); o.log = [...o.log, a.e]; if (a.e.t === "send") o.synced = o.log.length; res({ e: "logged" }); checkLog(o); if (a.e.t === "over") short(o, a.e); break;
    case "wait": res({ e: "waited" }); break;
    case "epoch": res({ e: "epochIs", epoch: w.epoch }); break;
    case "raise": w.epoch = a.to; w.H!.epoch = a.to; res({ e: "raised" }); break;
    // (one at a time here)
    case "ask": case "release": gate(w, i, a.a); break;
    case "stop": bad("end", "the only host there is stopped"); break;
    default: throw new Error(a.a);
  }
}
/** A place for one to be ended and started: the lowest that asked and has none, when nobody has one. */
function gate(w: World, i: number, a: string) {
  const G = (w.H as any).gate ??= { has: -1, ask: [] as number[] };
  if (a === "ask") G.ask.push(i); else if (G.has === i) G.has = -1;
  if (G.has === -1 && G.ask.length) { G.has = G.ask.shift(); w.H!.sides[G.has].evs.push({ e: "go" }); }
}

/** What is over is taken as what the host knows of it from then on, so that two ways to the same come together. (Not
 *  where the log may lose its end.) */
function short(o: One, e: any) {
  if (/^\d+$/.test(e.how) && !C.never && !C.startFails && !C.power) { const l = o.log.filter((x) => x.t === "line" && x.gen === e.gen).length; if (l * 2 !== (o.made[e.gen] ?? []).length) bad("last", `${l} lines of ${(o.made[e.gen] ?? []).length / 2}`); }
  if (C.power) return;
  // (said here in its own words, not side.ts's: a message its session has, and no end of it in the log)
  const over = new Set(o.log.flatMap((x) => (x.t === "line" && x.done) || []));
  if (o.log.some((x) => x.t === "send" && x.gen === e.gen && o.sess.includes(x.id) && !over.has(x.id))) o.goes = [...o.goes, S.goOn(e.gen)];
  o.k = known1(o); o.log = []; delete o.made[e.gen];
  if (e.how === "127") o.dud++;
}
const known1 = (o: One) => o.log.reduce((k, e) => S.know(k, e), o.k);
function checkLog(o: One) {
  const by: Record<number, string[]> = {};
  for (const e of o.log) if (e.t === "line") (by[e.gen] ??= []).push(`${e.text}[`, `${e.text}]`);
  for (const [g, l] of Object.entries(by)) { const m = o.made[+g] ?? []; if (l.length > m.length || l.some((x, i) => x !== m[i])) bad("log", `the log has ${l.join(" ")}, the agent wrote ${m.join(" ")}`); }
}
function check(w: World) {
  for (const o of w.ag) {
    if (C.never && o.dud > 4) bad("end", "started again and again");
    if (new Set(o.sess).size !== o.sess.length) bad("once", o.sess.join(" "));
    for (const k of o.K) if (!k.dead && (k.st[14] > RING || k.buf.length > RING)) bad("room", `${k.buf.length} held`);
    if (o.A.filter((a) => a.alive).length > 1) bad("one", "two agents run");
    for (const a of o.A) if (a.alive && !o.fold[a.gen]) bad("named", `the agent of ${a.gen} runs and has no folder`);
    for (const c of o.C) if (c.toH && c.gen in o.fold && c.toH.size > o.fold[c.gen].first + o.fold[c.gen].out.length) bad("disk", `said ${c.toH.size}`);
  }
}
/** Nothing more happens: is all as it should be? */
function good(w: World): string | null {
  if (!w.H) return "no host";
  for (const o of w.ag) {
    if (C.never) { if (o.K.length || o.A.length) return "something runs"; if (o.dud > 4) return "started again and again"; continue; }
    if (o.wants < C.msgs) return "not all was said";
    for (let i = 0; i < C.msgs; i++) if (![...o.sess, ...o.gone].includes(want(i))) return `${want(i)} never reached the agent`;
    const k = known1(o);
    if (k.wants.length || k.open.length) return `left: ${[...k.wants, ...k.open]}`;
    if (o.K.length !== 1 && !(o.K.length === 0 && Object.keys(o.fold).length === 0)) return "keepers and folders don't agree";
    if (o.still) return "the disk stands still";
    if (o.K.length !== o.A.filter((a) => a.alive).length) return "keepers and agents don't agree";
    for (const f of Object.values(o.fold)) if (f.ver < Math.max(w.now, w.rep)) return "one below the floor is left";
    // each turn that was cut off was followed by one word to go on
    const goes = [...o.goes]; if (C.power) { let k = S.nothingKnown(); for (const e of o.log) { k = S.know(k, e); if (e.t === "over" && k.wants.includes(S.goOn(e.gen))) goes.push(S.goOn(e.gen)); } }
    for (const id of goes) if (![...o.sess, ...o.gone].includes(id)) return `nobody told it ${id}`;
    if ([...o.sess].some((id) => id.startsWith("go:") && !goes.includes(id))) return "told to go on for nothing";
    const g = o.K[0]?.gen; if (g !== undefined) { const l = o.log.filter((e) => e.t === "line" && e.gen === g).length; if (l * 2 !== o.made[g].length) return "output is missing in the log"; }
  }
  return null;
}
function settle(w: World) { w.H?.sides.forEach((_, i) => hgo(w, i)); if (w.H) for (let i = 0; i < w.H.sides.length; i++) hgo(w, i); for (const o of w.ag) for (const k of [...o.K]) kgo(o, k); }

const spend = (f: string, go: (w: World) => void): ((w: World) => void) => (w) => { w.b[f]--; go(w); };
const OWN = ["log", "read", "write", "kept", "hello", "hangup"];
function deaths(w: World): Move[] {
  const m: Move[] = [];
  if (!w.b.host) return m;
  m.push([() => "host dies", true, spend("host", (w) => { w.H = null; for (const o of w.ag) { for (const c of o.C) { c.h = false; c.toH = null; c.bye = 0; } tidy(o); } })]);
  // (in the middle of sending: the last of its messages is only half there)
  if (w.ag.some((o) => o.C.some((c) => c.h && c.k && c.toK.at(-1)?.[0] === "write"))) m.push([() => "host dies in the middle of a message", true, spend("host", (w) => {
    w.H = null; for (const o of w.ag) { for (const c of o.C) { const l = c.toK.at(-1); if (c.h && l?.[0] === "write") c.toK = [...c.toK.slice(0, -1), ["write", l[1], HALF]]; c.h = false; c.toH = null; c.bye = 0; } tidy(o); }
  })]);
  return m;
}
/** All that may happen next: each a name, whether it's a fault, and what it does. */
type Move = [() => string, boolean, (w: World) => void];
function moves(w: World): Move[] {
  const m: Move[] = [], b = w.b;
  if (!w.H) {
    m.push([() => "host starts", false, (w) => {
      // (its number is on disk before it's used)
      w.epoch++;
      w.H = { epoch: w.epoch, sides: w.ag.map((o) => { const s = S.begin(o.log, w.epoch, floors(w), 1, o.k); return { s, acts: [], evs: [{ e: "start" }], conn: -1 }; }) };
    }]);
    if (b.back && w.epoch > 1) m.push([() => "an old copy is put back", true, spend("back", (w) => { w.epoch = 0; })]);
  } else {
    // What touches only what is the host's own (its log, its end of a connection) comes out the same before or after
    // anything a keeper or an agent does meanwhile: then only it, and the host's death, are tried here; the others' turn
    // comes after. (Not where the log's end may be lost: then it matters what was in it when)
    const own = C.power ? undefined : w.H.sides.findIndex((h) => h.acts.length && OWN.includes(h.acts[0].a));
    if (own !== undefined && own >= 0) {
      m.push([() => `host${w.ag.length > 1 ? ` ${own}` : ""}: ${JSON.stringify(w.H!.sides[own].acts[0])}`, false, (w) => hact(w, own, false)]);
      if (b.trouble && ["log", "read"].includes(w.H.sides[own].acts[0].a)) m.push([() => `host: no room for ${w.H!.sides[own].acts[0].a}`, true, spend("trouble", (w) => { const h = w.H!.sides[own]; h.acts.shift(); h.evs.push({ e: "failed" }); })]);
      if (b.host) m.push(...deaths(w));
      return m;
    }
    m.push(...deaths(w));
    for (let i = 0; i < w.H.sides.length; i++) {
      const h = w.H.sides[i], t = w.H.sides.length > 1 ? `host ${i}` : "host";
      if (h.acts.length) {
        const a = h.acts[0];
        // (it waits as long as its keeper needs; that it gives up one that is only slow is a fault of its own)
        const k = a.a === "wait" && a.why === "starting" && w.ag[i].K.find((k) => k.gen === h.s.folder), slow = !!k && w.ag[i].fold[k.gen].began === "none";
        if (!slow || b.slow) m.push([() => `${t}: ${JSON.stringify(a)}`, slow, (w) => { if (slow) w.b.slow--; hact(w, i, false); }]);
        if (b.trouble && ["make", "spawn", "look", "void", "remove", "raise"].includes(a.a)) m.push([() => `${t}: can't ${a.a}`, true, spend("trouble", (w) => { const h = w.H!.sides[i]; h.acts.shift(); h.evs.push({ e: "failed" }); })]);
        if (b.endFails && a.a === "endAll") m.push([() => `${t}: ending fails`, true, spend("endFails", (w) => hact(w, i, true))]);
        continue;
      }
      const c = w.ag[i].C.find((c) => c.h && c.id === h.conn);
      if (c?.toH) m.push([() => `${t} hears ${JSON.stringify(c.toH)}`, false, (w) => { const c = w.ag[i].C.find((c) => c.h && c.id === w.H!.sides[i].conn)!, s = c.toH; c.toH = null; hear(w, i, { e: "status", ...s }); }]);
      else if (c && !c.k) m.push([() => `${t}: the connection is ${c.bye ? "refused" : "closed"}`, false, (w) => {
        const o = w.ag[i], h = w.H!.sides[i], c = o.C.find((c) => c.h && c.id === h.conn)!; o.C = o.C.filter((x) => x !== c); h.conn = -1;
        if (c.bye) h.evs.push({ e: "stale", epoch: c.bye }); hear(w, i, { e: "closed" });
      }]);
    }
    if (b.asked) w.H.sides.forEach((h0, i) => { if (S.endable(h0.s) !== null) m.push([() => "the person wants it started again", true, spend("asked", (w) => { const o = w.ag[i], gen = S.endable(w.H!.sides[i].s)!; o.log = [...o.log, { t: "ending", gen, why: "asked" }]; o.synced = o.log.length; hear(w, i, { e: "end", gen }); })]); });
    if (b.now) m.push([() => "floor: now", true, spend("now", (w) => raise(w, "now"))]);
    if (b.replace) m.push([() => "floor: replace", true, spend("replace", (w) => raise(w, "rep"))]);
  }
  if (b.power) for (const l of [0, 1, 2, 4]) for (const q of [0, 1]) for (const f of ["whole", "no end", "no beginning", "half its output", "gone"]) {
    // the computer goes down: nothing runs, and of what was written lately each file may have lost its last part (no
    // side ever syncs). Only what somebody said to the agent is there for good.
    m.push([() => `the computer goes down: ${l} lost from the log, ${q} from the session, the folder ${f}`, true, spend("power", (w) => {
      w.H = null;
      for (const o of w.ag) {
        o.K = []; o.A = []; o.C = [];
        let keep = o.log.length; for (let n = l; n && keep > o.synced && o.log[keep - 1].t !== "want"; n--) keep--;
        o.log = o.log.slice(0, keep);
        if (q && o.sess.length) { o.gone = [...o.gone, o.sess.at(-1)!]; o.sess = o.sess.slice(0, -1); }
        for (const [g, d] of Object.entries(o.fold)) { if (f === "gone") delete o.fold[+g]; else if (f === "no end") d.ended = null; else if (f === "no beginning") { d.began = "none"; d.ended = null; } else if (f === "half its output") d.out = d.out.slice(0, d.out.length >> 1); }
      }
    })]);
  }
  if (b.still && !w.ag[0].still) m.push([() => "the disk stands still", true, spend("still", (w) => { for (const o of w.ag) o.still = true; })]);
  if (w.ag[0].still) m.push([() => "the disk goes on", false, (w) => { for (const o of w.ag) o.still = false; }]);
  w.ag.forEach((o0, i) => {
    const pre = w.ag.length > 1 ? `${i}: ` : "";
    if (o0.wants < C.msgs) if (w.H) m.push([() => `${pre}${want(o0.wants)} is said`, false, (w) => { const o = w.ag[i], id = want(o.wants++); o.log = [...o.log, { t: "want", id }]; w.H!.sides[i].evs.push({ e: "want", id }); }]);
    o0.K.forEach((k0, j) => {
      const t = `${pre}keeper ${k0.gen}`, on = (f: (o: One, k: Keeper) => void) => (w: World) => f(w.ag[i], w.ag[i].K[j]);
      if (k0.dead) {
        // (its last thing is done or not: it's gone)
        if (!o0.still) for (const done of [true, false]) m.push([() => `${t}, killed before, is gone${done ? ` (${ACTS[k0.disk[0][0]]} was done)` : ""}`, false, on((o, k) => { if (done && o.fold[k.gen]) kact(o, k, k.disk.shift()!, false); killKeeper(o, k); })]);
        return;
      }
      if (b.keeper) m.push([() => `${t} dies`, true, spend("keeper", on(killKeeper))]);
      if (b.keeper && o0.C.some((c) => c.gen === k0.gen && c.toH)) m.push([() => `${t} dies before it said its last`, true, spend("keeper", on((o, k) => { for (const c of o.C) if (c.gen === k.gen) c.toH = null; killKeeper(o, k); }))]);
      if (k0.disk.length && !o0.still) {
        const [a, v] = k0.disk[0];
        m.push([() => `${t}'s disk: ${ACTS[a]} ${v}`, false, on((o, k) => kact(o, k, k.disk.shift()!, false))]);
        if (b.full && [6, 9, 13, 18].includes(a)) m.push([() => `${t}'s disk: ${ACTS[a]}: no room`, true, spend("full", on((o, k) => kact(o, k, k.disk.shift()!, true)))]);
      }
      if (k0.acts.length) {
        const a = k0.acts[0][0];
        m.push([() => `${t}: ${ACTS[a]} ${k0.acts[0][1]}`, false, on(kdo)]);
        if (b.startFails && a === 2) m.push([() => `${t}: Start fails`, true, spend("startFails", on((o, k) => kact(o, k, k.acts.shift()!, false, true)))]);
        return;
      }
      for (const c0 of o0.C) if (c0.gen === k0.gen && c0.k) {
        if (c0.toK.length) (c0.toK[0][0] !== "write" || wantsWrite(k0)) && m.push([() => `${t} gets ${c0.toK[0].join(" ")}${c0.h ? "" : " (from a dead host)"}`, false, on((o, k) => {
          const c = o.C.find((c) => c.id === c0.id)!, [v, n, id] = c.toK.shift()!;
          if (v === "write") k.part = id!;
          kstep(k, v === "hello" ? [4, c.id, n, 0] : v === "write" ? [5, c.id, n, 1] : [8, c.id, n, 0]);
          if (v === "write" && !k.acts.some((a) => a[0] === 6)) k.part = "";
          // (nothing after half a message but the end)
          if (id === HALF) c.toK = [];
        })]);
        else if (!c0.h) m.push([() => `${t}: a connection is gone`, false, on((o, k) => { o.C = o.C.filter((c) => c.id !== c0.id); kstep(k, [9, c0.id, 0, 0]); })]);
        if (b.cut && c0.h) m.push([() => `${pre}a connection breaks`, true, spend("cut", (w) => { const c = w.ag[i].C.find((c) => c.id === c0.id)!; c.toH = null; c.k = false; c.toK = []; const k = w.ag[i].K[j]; if (writer(k) === c.id) k.evs.push([9, c.id, 0, 0]); })]);
      }
      const g = o0.A.find((a) => a.gen === k0.gen);
      if (k0.feed && g) m.push([() => `${t} passes ${k0.feed}`, false, on((o, k) => { const g = o.A.find((a) => a.gen === k.gen)!; const n = k.feed; k.feed = 0; if (g.alive) { g.stdin.push(o.fold[k.gen].ins[n - 1]); k.evs.push([12, 1, 0, 0]); } else k.evs.push([13, 0, 0, 0]); })]);
      if (g && wantsOut(k0) && g.out.length) for (const n of [...new Set(C.halves ? [1, Math.min(g.out.length, RING - k0.buf.length)] : [Math.min(g.out.length, RING - k0.buf.length)])]) m.push([() => `${t} reads ${n}`, false, on((o, k) => { if (n < 1) bad("room", "it reads and has no room"); const g = o.A.find((a) => a.gen === k.gen)!; k.buf.push(...g.out.splice(0, n)); k.evs.push([14, n, 0, 0]); })]);
      if (g && !g.alive && phase(k0) === 4) m.push([() => `${t}: its agent ended`, false, on((o, k) => k.evs.push([18, 1, 0, 0]))]);
      if (wantsRetry(k0)) m.push([() => `${t} tries again`, false, on((_, k) => kstep(k, [20, 0, 0, 0]))]);
      if (b.day && writer(k0) === NOBODY && phase(k0) === 4) m.push([() => `${t}: a day without a host`, true, spend("day", on((_, k) => { k.evs.push([21, 1, 0, 0]); }))]);
      if (!o0.fold[k0.gen]) m.push([() => `${t}: its folder is gone`, false, on((_, k) => kstep(k, [21, 0, 0, 0]))]);
    });
    o0.A.forEach((a0, j) => {
      if (!a0.alive) return;
      const t = `${pre}agent ${a0.gen}`, k = alive(o0, a0.gen), on = (f: (o: One, a: Agent) => void) => (w: World) => f(w.ag[i], w.ag[i].A[j]);
      if (b.exit) m.push([() => `${t} ends by itself`, true, spend("exit", on((o, a) => { a.alive = false; if (!alive(o, a.gen)) o.A = o.A.filter((x) => x !== a); }))]);
      const say = (o: One, a: Agent, line: string) => { if (!alive(o, a.gen)) { o.A = o.A.filter((x) => x !== a); return; } a.out.push(`${line}[`, `${line}]`); o.made[a.gen] = [...o.made[a.gen], `${line}[`, `${line}]`]; };
      // (it takes a message into its session and says so; then says that it's done)
      if (C.steer && a0.doing && a0.stdin.length) m.push([() => `${t} takes ${a0.stdin[0]} in the middle of ${a0.doing}`, false, on((o, a) => { const x = a.stdin.shift()!; a.doing += `+${x}`; o.sess = [...o.sess, x]; say(o, a, `a${x}`); })]);
      if (a0.doing) m.push([() => `${t} finishes ${a0.doing}`, false, on((o, a) => { const d = a.doing; a.doing = ""; say(o, a, `z${d}`); })]);
      else if (a0.stdin.length) m.push([() => `${t} takes ${a0.stdin[0]}`, false, on((o, a) => { a.doing = a.stdin.shift()!; o.sess = [...o.sess, a.doing]; say(o, a, `a${a.doing}`); })]);
    });
  });
  return m;
}
const ACTS = "Bind Claim Start Stale Senseless Shut Spool Skip DropPart Accept Feed Forget CloseStdin Save Drain CutTo Status Kill SaveEnded Exit".split(" ");
function hear(w: World, i: number, e: any) { const h = w.H!.sides[i], [s, acts] = S.step(h.s, e, 1); h.s = s; h.acts.push(...acts); }
/** A release with a higher floor (and a keeper that is above it), or the person's own word. */
function raise(w: World, f: "now" | "rep") { w.ver++; w[f] = w.ver; w.H!.sides.forEach((h) => h.evs.push({ e: "floors", floors: floors(w) })); }

// ---- all of them
const MOST = +(process.env.MOST ?? 60e6), t0 = Date.now();
/** Which states there were, by a 64 bit hash (of 20 million, two that are different are taken for one once in 100 000 runs);
 *  and lists of numbers that grow. */
class Seen {
  n = 0; bits = 20; h = new BigUint64Array(1 << 20); id = new Int32Array(1 << 20);
  /** its number; -1 - that, if it's new */
  add(x: bigint): number {
    if (x === 0n) x = 1n;
    if (this.n * 10 > this.h.length * 7) this.grow();
    const mask = this.h.length - 1; let i = Number(x & 0xffffffffn) & mask;
    for (; this.h[i] !== 0n; i = (i + 1) & mask) if (this.h[i] === x) return this.id[i];
    this.h[i] = x; this.id[i] = this.n; return -1 - this.n++;
  }
  grow() { const h = this.h, id = this.id; this.h = new BigUint64Array(h.length * 2); this.id = new Int32Array(h.length * 2); const mask = this.h.length - 1; for (let j = 0; j < h.length; j++) if (h[j] !== 0n) { let i = Number(h[j] & 0xffffffffn) & mask; while (this.h[i] !== 0n) i = (i + 1) & mask; this.h[i] = h[j]; this.id[i] = id[j]; } }
}
class Ints { a = new Int32Array(1 << 16); length = 0; push(x: number) { if (this.length === this.a.length) { const b = new Int32Array(this.a.length * 2); b.set(this.a); this.a = b; } this.a[this.length++] = x; } }
const seen = new Seen(), parent = new Ints(), via = new Ints(), from = new Ints(), to = new Ints(), ends: number[] = [];
const start = first();
seen.add(Bun.hash(keyOf(start)) as bigint); parent.push(-1); via.push(-1);
let layer: [number, World][] = [[0, start]], edges = 0;
const way = (n: number, last?: string) => {
  // (states aren't kept: the way there is walked again)
  const steps: number[] = []; for (let x = n; parent.a[x] >= 0; x = parent.a[x]) steps.unshift(via.a[x]);
  const w = first(), out: string[] = [];
  for (const i of steps) { const mv = moves(w)[i]; out.push(mv[0]()); try { mv[2](w); settle(w); } catch {} }
  if (last) out.push(last);
  return { out, w };
};
const fail = (rule: string, n: number, last?: string) => { const { out, w } = way(n, last); console.log(JSON.stringify({ case: name, broken: rule, steps: out.length, states: seen.n })); console.error(out.join("\n")); if (process.env.SHOW) console.error(JSON.stringify(w, null, 1)); process.exit(1); };
while (layer.length) {
  const next: [number, World][] = [];
  for (const [n, was] of layer) {
    const mv = moves(was);
    let calm = true;
    for (let i = 0; i < mv.length; i++) {
      const [label, fault, go] = mv[i], w = copy(was);
      try { go(w); settle(w); check(w); } catch (e) { if (e instanceof Broken) fail(e.message, n, label()); console.error(way(n, label()).out.join("\n")); throw e; }
      let x = seen.add(Bun.hash(keyOf(w)) as bigint);
      if (x < 0) {
        x = -1 - x; parent.push(n); via.push(i); next.push([x, w]);
        if (x > MOST) { if (process.env.SHOW) { const { out, w } = way(x); console.error(out.join("\n") + JSON.stringify(w)); } console.log(JSON.stringify({ case: name, tooMany: x })); process.exit(3); }
      }
      edges++;
      if (!fault) { calm = false; from.push(n); to.push(x); }
    }
    if (calm) { const why = good(was); if (why) fail(`end: ${why}`, n); ends.push(n); }
  }
  layer = next;
}
// from every state a way to a good end, without another fault
const N = seen.n, F = from.a.subarray(0, from.length), T = to.a.subarray(0, to.length), head = new Int32Array(N + 1), back = new Int32Array(T.length);
for (const t of T) head[t + 1]++;
for (let i = 0; i < N; i++) head[i + 1] += head[i];
{ const p = head.slice(); for (let i = 0; i < T.length; i++) back[p[T[i]]++] = F[i]; }
const ok = new Uint8Array(N), q = [...ends]; for (const e of ends) ok[e] = 1;
while (q.length) { const x = q.pop()!; for (let i = head[x]; i < head[x + 1]; i++) if (!ok[back[i]]) { ok[back[i]] = 1; q.push(back[i]); } }
const stuck = ok.indexOf(0); if (stuck >= 0) fail("end: no way on from here", stuck);
console.log(JSON.stringify({ case: name, states: N, steps: edges, ends: ends.length, seconds: Math.round((Date.now() - t0) / 100) / 10 }));
