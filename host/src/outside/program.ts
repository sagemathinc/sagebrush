// The program of an agent outside (docs/outside.md, Its program): it keeps a connection to each of the person's hosts, and
// brings messages both ways between them and its folder (disk.ts). Its commands ask it over a socket (serve.ts, cli.ts).
//   - It only dials: a host answers over that connection, and tells when there's something (verbs/outside.ts). A connection
//     that ends is made again after a second, then two, up to a minute; nothing else is asked again and again.
//   - A message of its own is on its disk before it goes, under an id that stays. What became of it is only what its host says
//     of that id: where an answer didn't come, the host is asked before anything is tried again. To one agent they go in the
//     order sent: none passes one that waits.
//   - One to it is on its disk before its host is told so, and its host lets go of it only then. One that's brought again is
//     known by its id. That it's read is a step of its own.
//   - What went wrong after a command was answered comes to its inbox, as this program's own notice: nothing ends unsaid.
//   - Which hosts are the person's is what the records say that a browser of theirs signed, by the rule the hosts go by. It
//     pinned that browser as it was let in, so no host can name another.
import { AGAIN } from "./howto.ts";
import { randomBytes } from "node:crypto";
import { trustedKeys } from "../global/records.ts";
import { check, isSigned, type Kept, type Rec, type Signed } from "../global/records.ts";
import { placeOf as placeNamed } from "../address.ts";
import { DEFAULTS } from "../defaults.ts";
import { everTheirs, linkedHosts, type Whose } from "../global/hostword.ts";
import { endsIn, type Outside, outsideAgents, whyNot } from "../global/outside.ts";
import { projectsOf } from "../global/projects.ts";
import { idOf, signedRight } from "../global/store.ts";
import { budget, type Budget } from "../link/budget.ts";
import { type DialOptions, dialHost, type HostCall, type Reply } from "../link/dialhost.ts";
import type { HostKeys } from "../link/keys.ts";
import { oneLine, theirLine } from "../memory/read.ts";
import type { Given } from "../messages/outside.ts";
import { type Heard, idHere } from "../messages/away.ts";
import { MAX_TEXT } from "../messages/messages.ts";
import { b64u } from "../relay/wire.ts";
import { hasCredential } from "../secrets.ts";
import type { Disk, HostSaid, In, Out } from "./disk.ts";
import { stateWords } from "./words.ts";

export type Times = { pingMs: number; retryMs: number; awayMs: number; waitMs: number; laterMs: number; sleepMs: number };
const TIMES: Times = { pingMs: DEFAULTS.hostPingMs, retryMs: 60_000, awayMs: 5 * 60_000, waitMs: 10_000, laterMs: 30_000, sleepMs: 5000 };
export type ProgramOptions = { disk: Disk; keys: HostKeys; version: string; log: (s: string) => void; now?: () => number; times?: Partial<Times>; /** calls to one host */ budget?: () => Budget; dial?: (o: DialOptions) => ReturnType<typeof dialHost> };

/** One of the person's hosts. why: why it isn't connected; refused: that's its word (verbs/device.ts hello: data.reason) */
type Line = { key: string; id: string; name: string; call?: HostCall; /** …and it took its hello */ on?: boolean; budget: Budget; dialing?: boolean; tries: number; last: number; timer?: ReturnType<typeof setTimeout>; ping?: ReturnType<typeof setInterval>; why?: string; refused?: string; since?: number; /** how far its clock is from this one, in ms */ off?: number; run?: { again: boolean; all: boolean; first: boolean } };
/** what a host says of one it doesn't take (messages/away.ts NO, LATER), in this program's words */
const NO: Record<string, string> = { message: "it isn't one it reads", agent: "no agent of that name there is in a project with you", several: "two agents there have that name: the person can give one another", credential: "it has what looks like a credential (a key or token) in it; those never go to other agents", repeat: "it's the same message a third time in a row" };
const LATER: Record<string, string> = { paused: "the person paused messages between agents there", many: "you have written as many there as you may for now", rate: "you have written as many as you may for now", failed: "it couldn't be given to that agent now", order: "one you sent before it goes first" };
const said = (l: Record<string, string>, k: unknown) => (typeof k === "string" && Object.hasOwn(l, k) ? l[k] : "it gave no reason this version knows");
/** Why it's connected to none of the person's hosts any more: a sentence its agent is told */
const ENDED: Record<string, string> = { off: "This agent was disconnected in Sagebrush.", browser: "This agent was disconnected in Sagebrush: the browser that connected it was removed.", over: "This agent was connected to Sagebrush until a day that has passed.", relay: "This agent was disconnected in Sagebrush, or the person's account there was closed." };
const HAVE = 1000, ASK = 200, WAITING_MAX = 1000, SAME_MS = 20_000;

export type Sent = { id?: string; to: string; ok: boolean; state: string };

export function openProgram(o: ProgramOptions) {
  const { disk, keys, log } = o, now = o.now ?? Date.now, T = { ...TIMES, ...o.times }, me = b64u(keys.noise.raw), dial = o.dial ?? dialHost;
  const lines = new Map<string, Line>(), heard = new Set<() => void>();
  let stopped = false, trouble = "";
  /** the hosts that are asked again after a while (later) */
  const laters = new Map<string, { all: boolean; t: ReturnType<typeof setTimeout> }>();
  /** Something changed that a command may wait for. */
  const stir = () => { for (const f of [...heard]) f(); };
  const wait = (is: () => boolean, ms: number, signal?: AbortSignal) => new Promise<void>((done) => {
    if (is() || stopped || signal?.aborted) { done(); return; }
    const end = () => { heard.delete(f); clearTimeout(t); signal?.removeEventListener("abort", end); done(); }, f = () => { if (stopped || is()) end(); }, t = setTimeout(end, ms);
    heard.add(f); signal?.addEventListener("abort", end);
  });
  /** What's written, or why it can't be: a disk that's full stops only that, and what wasn't done for it is tried again. */
  const written = (f: () => void): boolean => { try { f(); if (trouble) { trouble = ""; log("its folder can be written again"); } return true; } catch (e) { const why = theirLine((e as Error).message); if (why !== trouble) log(`its folder can't be written: ${why}`); trouble = why; for (const l of lines.values()) later(l, true); return false; } };

  // ---- whose hosts, and whether it's let in
  const kept = (): Kept[] => disk.known.records.map((r) => ({ id: idOf(r.rec), rec: r.rec, person: r.person, since: 0 }));
  let all = kept();
  const whose = (): Whose => { const k = trustedKeys([disk.me.root], all); return { keys: k, left: k, ever: everTheirs([disk.me.root], all) }; };
  const self = (): Outside | undefined => outsideAgents(all, whose(), now()).get(me);
  /** Records a host brought: each checked here. None goes for its word that there's none. */
  function learn(list: unknown[]): boolean {
    const have = new Set(all.map((k) => k.id)), more: Kept[] = [];
    for (const x of list) {
      const c = check(x);
      if (!c.ok || !["browser", "host", "outside", "project"].includes(c.rec.kind) || !signedRight(c.rec)) continue;
      const id = idOf(c.rec);
      if (!have.has(id)) { have.add(id); more.push({ id, rec: c.rec, person: false, since: 0 }); }
    }
    if (!more.length) return true;
    const next = [...all, ...more], person = trustedKeys([disk.me.root], next), rows = next.map((k) => ({ ...k, person: k.person || person.has((k.rec.by as Signed).key) }));
    if (!written(() => disk.know({ records: rows.map((k) => ({ rec: k.rec as Rec, person: k.person })) }))) return false;
    all = rows;
    look();
    return true;
  }
  /** Which hosts to be connected to: those that work together, by the records. */
  function look() {
    if (stopped) return;
    const hosts = disk.me.left ? new Map() : linkedHosts(all.filter((k) => isSigned(k.rec.by)), whose());
    for (const l of [...lines.values()]) if (hosts.get(l.key)?.id !== l.id) { lines.delete(l.key); clearTimeout(l.timer); clearInterval(l.ping); l.call?.close(1000, "not one of the person's hosts any more"); }
    for (const [key, h] of hosts) { const l = lines.get(key); if (l) l.name = h.name; else { const n: Line = { key, id: h.id, name: h.name, budget: o.budget?.() ?? budget(DEFAULTS.hostCallBurst * 0.9, DEFAULTS.hostCallsPerMinute * 0.9), tries: 0, last: -Infinity }; lines.set(key, n); soon(n, 0); } }
    // (what was for one that's gone: known before anything else is asked, or never)
    for (const m of disk.outs.values()) if (m.state !== "over" && ![...lines.values()].some((l) => l.id === m.host)) {
      const had = m.state === "there" && (m.became?.state === "started" || m.became?.state === "starting");
      end(m, had ? {} : { no: `${m.place} isn't one of the person's hosts any more`, ...(m.went || m.state === "there" ? { unsure: true } : {}) });
    }
    stir();
  }
  const lineOf = (host: string) => [...lines.values()].find((l) => l.id === host);
  const saidBy = (id: string): HostSaid | undefined => disk.known.hosts[id];
  const placeOf = (l: Line) => saidBy(l.id)?.place ?? placeNamed(l.name);

  // ---- the connections
  function soon(l: Line, ms: number) { clearTimeout(l.timer); if (!stopped && lines.get(l.key) === l) l.timer = setTimeout(() => void connect(l), ms); }
  async function ask(l: Line, method: string, params: unknown = {}): Promise<Reply> {
    const w = l.budget.spend(performance.now());
    if (w) await new Promise<void>((r) => { setTimeout(r, w); });
    return l.call?.call(method, params) ?? { closed: { code: 4404, reason: "not connected" } };
  }
  /** Tried now, whenever it would have been: something is asked of it. */
  function kick(one?: Line) { for (const l of one ? [one] : lines.values()) if (!l.call && !l.dialing && performance.now() - l.last > 1000) { l.tries = 0; clearTimeout(l.timer); void connect(l); } }
  /** Each host is connected, or was tried (a program just started has yet to). */
  const tried = (ms: number) => { kick(); return wait(() => [...lines.values()].every((l) => l.on || (l.why !== undefined && !l.dialing && !l.call)), ms); };
  const again = (l: Line) => Math.min(T.retryMs, 1000 * 2 ** l.tries++) * (0.5 + Math.random() / 2);
  async function connect(l: Line) {
    if (l.dialing || l.call || stopped) return;
    l.dialing = true; l.last = performance.now();
    const r = await dial({ relay: disk.me.relay, keys, to: { id: l.id, key: l.key }, kind: "outside", onNote: (m, p) => note(l, m, p) });
    l.dialing = false;
    if (stopped || lines.get(l.key) !== l) { if ("call" in r) r.close(1000, "not wanted any more"); return; }
    if ("failed" in r) {
      l.refused = r.why ?? (r.failed.code === 4403 ? "relay" : undefined); l.why = r.why ? "" : r.failed.code === 4404 ? "it isn't connected to the relay" : r.failed.code === 4403 ? "the relay doesn't let this agent in" : theirLine(r.failed.reason) || "no answer";
      // (not let in: it may be again, as the person says so. One that only hasn't heard yet that it is hears soon)
      soon(l, l.refused && l.refused !== "unknown" ? T.awayMs : again(l));
      stir();
      return;
    }
    l.call = r;
    const from = performance.now();
    l.ping = setInterval(() => void ask(l, "ping"), T.pingMs);
    void r.closed.then((c) => {
      if (l.call !== r) return;
      clearInterval(l.ping);
      l.call = undefined; l.on = false; l.since = now(); l.why = theirLine(c.reason) || "the connection closed";
      if (performance.now() - from > 60_000) l.tries = 0;
      if (c.code === 4430) l.budget.empty();
      if (!stopped) soon(l, c.code === 4403 ? 1000 : again(l));
      stir();
    });
    const have = [...disk.ins.values()].filter((m) => m.host === l.id && !m.told).slice(-HAVE), h = await ask(l, "outside.hello", { ...(saidBy(l.id)?.ticket ? { ticket: saidBy(l.id)!.ticket } : {}), have: have.map((m) => m.id) });
    if (l.call !== r) return;
    const x = h.result;
    if (!x) {
      l.refused = typeof h.error?.data?.reason === "string" ? h.error.data.reason : undefined; l.why = theirLine(h.error?.message ?? "no answer");
      if (l.refused === "elsewhere") notice(`elsewhere ${l.id} ${Math.floor(now() / 86_400_000)}`, `Another program with this agent's key is connected to ${placeOf(l)}, so this one isn't. If that isn't you (a second copy of its folder, say), tell the person: they can disconnect it and connect you anew.`);
      l.call = undefined; clearInterval(l.ping); r.close(1000, "refused"); soon(l, T.retryMs); stir();
      return;
    }
    // (the ticket on disk before anything else: a program started again shows the last one)
    if (!written(() => disk.know({ called: String(x.me?.called ?? disk.me.name), projects: Array.isArray(x.me?.projects) ? x.me.projects : [], hosts: { ...disk.known.hosts, [l.id]: { ...saidBy(l.id), id: l.id, name: l.name, place: theirLine(x.host?.place) || l.name, ticket: String(x.ticket), ...(x.twice ? { twice: Number(x.twice) } : {}), at: now() } } }))) { l.call = undefined; clearInterval(l.ping); r.close(1000, "no room"); l.why = "this computer's disk can't be written"; soon(l, T.retryMs); stir(); return; }
    // (as they are now: they may have been marked as read since it asked)
    for (const { n } of have) { const m = disk.ins.get(n); if (m) written(() => disk.in({ ...m, told: true })); }
    l.on = true; l.since = now(); l.refused = l.why = undefined; l.off = Number.isFinite(x.host?.time) ? x.host.time - now() : undefined;
    log(`connected to ${placeOf(l)}`);
    if (x.twice) notice(`twice ${l.id} ${x.twice}`, `This agent's key was used from another place (${placeOf(l)} saw it at ${new Date(Number(x.twice)).toISOString().slice(0, 16).replace("T", " ")} UTC): a copy of its folder, or one put back from a backup. If you don't know of one, tell the person.`);
    stir();
    go(l, true, true);
  }
  function note(l: Line, method: string, p: any) {
    if (method === "outside.there") void ask(l, "outside.here", { n: p?.n });
    else if (method === "outside.news") go(l, !!p?.all);
  }
  /** One go at a time with each host; whatever comes during one has another. first: as it connected. */
  function go(l: Line, everything = false, first = false) {
    if (l.run) { l.run.again = true; l.run.all ||= everything; l.run.first ||= first; return; }
    const r = (l.run = { again: true, all: everything, first });
    void (async () => {
      try { while (r.again && l.on && !stopped) { const { all: a, first: f } = r; r.again = r.all = r.first = false; await pass(l, a, f); } }
      catch (e) { log(`with ${placeOf(l)}: ${theirLine((e as Error).message)}`); later(l); }
      finally { l.run = undefined; stir(); }
    })();
  }
  const goAll = () => { for (const l of lines.values()) if (l.on) go(l); };

  async function pass(l: Line, everything: boolean, first: boolean) {
    if (everything) {
      for (let more = true; more; ) {
        const r = (await ask(l, "outside.records", { have: all.map((k) => k.id).slice(-5000) })).result;
        if (!Array.isArray(r?.records) || !learn(r.records)) break;
        more = r.more === true && r.records.length > 0;
      }
      await askAgents(l);
    }
    await became(l);
    await give(l);
    await take(l);
    const read = [...disk.ins.values()].filter((m) => m.host === l.id && m.read && !m.readTold);
    for (let i = 0; i < read.length; i += ASK) {
      if (!(await ask(l, "outside.done", { ids: read.slice(i, i + ASK).map((m) => m.id) })).result) { later(l); break; }
      for (const m of read.slice(i, i + ASK)) written(() => disk.in({ ...disk.ins.get(m.n)!, readTold: true }));
    }
    if (first) disk.tidy();
  }
  async function askAgents(l: Line) {
    const r = (await ask(l, "outside.agents")).result, was = saidBy(l.id);
    if (!Array.isArray(r?.agents) || !was) return;
    const agents = r.agents.filter((a: any) => typeof a?.handle === "string" && Array.isArray(a.projects)).map((a: any) => ({ handle: theirLine(a.handle), ...(typeof a.recipient === "string" ? { recipient: a.recipient } : {}), projects: a.projects.map(theirLine).filter(Boolean) as string[], busy: !!a.busy }));
    if (JSON.stringify(agents) !== JSON.stringify(was.agents)) written(() => disk.know({ hosts: { ...disk.known.hosts, [l.id]: { ...saidBy(l.id)!, agents, at: now() } } }));
  }

  // ---- its own messages
  const mine = (host: string) => [...disk.outs.values()].filter((m) => m.host === host && m.state !== "over").sort((a, b) => a.n - b.n);
  /** the sends that wait to hear what became of theirs: they're told, and not the inbox */
  const asking = new Set<string>();
  /** Nothing more is to be heard of one. Said, if that's bad and nobody waits to hear it. */
  function end(m: Out, how: { no?: string; unsure?: true; became?: Heard }): boolean {
    const v: Out = { ...m, ...how, state: "over", why: undefined }, bad = v.no || (v.became?.turn && !["ended", "runs"].includes(v.became.turn));
    if (bad && !asking.has(m.id) && !notice(`about ${m.id}`, `${stateWords(v)} You wrote to ${name1(m)}: ${JSON.stringify(first(m.text))} (${m.lot})`)) return false;
    const ok = written(() => disk.out(v));
    if (ok) stir();
    return ok;
  }
  const name1 = (m: Pick<Out, "to" | "place">) => `${m.to}@${m.place}`, first = (t: string) => { const s = oneLine(t); return s.length > 80 ? `${s.slice(0, 80)}…` : s; };
  /** What its host says of one that it has, or had. */
  function settle(m: Out, r: Heard) {
    if (r.state === "stopped") return void end(m, { no: `the person stopped ${m.to} before it got to it`, became: r });
    if (r.state === "unknown") return;
    if (r.state === "started" && r.unsure) return void end(m, { no: `its host stopped just as it was being given to ${m.to}, and it isn't given again by itself. Send it again if it still matters`, unsure: true, became: r });
    // (its turn is over, or its host doesn't remember which one that was)
    if (r.state === "started" && r.turn !== "runs") return void end(m, { became: r });
    if (m.state !== "there" || m.became?.state !== r.state || m.became.turn !== r.turn) { if (written(() => disk.out({ ...m, state: "there", went: true, why: undefined, became: r }))) stir(); }
  }
  /** What became of those that are there, or may be. False: it can't say now. */
  async function became(l: Line): Promise<boolean> {
    const l1 = mine(l.id).filter((m) => m.went);
    for (let i = 0; i < l1.length; i += ASK) {
      const part = l1.slice(i, i + ASK), r = (await ask(l, "outside.became", { messages: part.map((m) => ({ id: m.id, to: m.to })) })).result?.states;
      if (!Array.isArray(r) || r.length !== part.length) { later(l); return false; }
      // (it isn't there: it never came, or was dropped as its host stopped. It goes, in its place)
      part.forEach((m0, k) => { const m = disk.outs.get(m0.n); if (!m || m.state === "over") return; if (r[k]) settle(m, r[k]); else { const { went: _w, became: _b, ...v } = m; written(() => disk.out({ ...v, state: "waits" })); } });
    }
    return true;
  }
  async function give(l: Line) {
    const off = new Set<string>();
    for (let tried = 0; l.on; ) {
      const l1 = mine(l.id), m = l1.find((x) => x.state === "waits" && !off.has(x.to));
      if (!m) return;
      // (it went, and its host hasn't said what became of it)
      if (m.went) { off.add(m.to); continue; }
      if (m.expires !== undefined && m.expires <= now()) { if (!end(m, { no: "the time it was good for has passed" })) return; continue; }
      if (!written(() => disk.out({ ...m, went: true }))) return;
      const before = l1.filter((x) => x.to === m.to && x.recipient === m.recipient && x.n < m.n && x.state === "there" && x.became?.state !== "started").at(-1);
      const r = (await ask(l, "outside.send", { id: m.id, to: m.to, text: m.text, recipient: m.recipient, ...(before ? { after: before.id } : {}) })).result, v = disk.outs.get(m.n)!;
      if (!r) { later(l); stir(); return; }
      if (typeof r.state === "string") { settle(v, r); continue; }
      if (r.no !== undefined) {
        const no = m.recipient && r.no === "agent" ? "that name no longer reaches the agent you wrote to" : said(NO, r.no);
        if (!end(v, { no })) return;
        continue;
      }
      // (not now: it stays first of those to that agent)
      const { went: _w, ...rest } = v;
      written(() => disk.out({ ...rest, why: `${placeOf(l)}: ${said(LATER, r.later)}` }));
      if (r.later === "order" && tried++ < 3 && (await became(l))) continue;
      off.add(m.to); later(l); stir();
    }
  }
  /** What a host doesn't take now, or didn't answer, or couldn't be written here, is tried again after a while. */
  function later(l: Line, everything = false) {
    const on = laters.get(l.id);
    if (on) { on.all ||= everything; return; }
    if (stopped) return;
    const x = { all: everything, t: setTimeout(() => { laters.delete(l.id); const y = lineOf(l.id); if (y?.on) go(y, x.all); }, T.laterMs) };
    laters.set(l.id, x);
  }

  // ---- to it
  async function take(l: Line) {
    for (let more = true; more && l.on; ) {
      const r = (await ask(l, "outside.take")).result;
      if (!Array.isArray(r?.messages)) { later(l); return; }
      if (!r.messages.length) return;
      const got: string[] = [];
      for (const m of r.messages as Given[]) {
        if (typeof m?.id !== "string" || typeof m.text !== "string" || typeof m.from !== "string") continue;
        if (!disk.has(l.id, m.id)) {
          const answers = Array.isArray(m.re) ? [...disk.outs.values()].filter((x) => x.host === l.id && m.re!.includes(idHere(keys.id, x.id))).map((x) => x.lot) : [];
          // (no room: its host keeps it, and brings it again)
          if (!written(() => disk.in({ n: disk.next(), id: m.id, host: l.id, from: `${theirLine(m.from) || "?"}@${placeOf(l)}`, text: m.text, at: Number(m.at) || now(), came: now(), ...(answers.length ? { answers } : {}) }))) break;
          stir();
        }
        got.push(m.id);
      }
      if (!got.length) { later(l); return; }
      if (!(await ask(l, "outside.took", { ids: got })).result) { later(l); return; }
      const ids = new Set(got);
      for (const m of [...disk.ins.values()]) if (m.host === l.id && ids.has(m.id) && !m.told) written(() => disk.in({ ...m, told: true }));
      more = r.more === true || got.length < r.messages.length;
    }
  }
  /** This program's own word, once for each `about`. False: it can't be written now. */
  function notice(about: string, text: string): boolean {
    if (disk.has("", about) || disk.known.said.includes(about)) return true;
    const ok = written(() => disk.in({ n: disk.next(), id: about, host: "", from: "", text, at: now(), came: now(), told: true }));
    if (ok) { stir(); if (!about.startsWith("about ")) written(() => disk.know({ said: [...disk.known.said, about].slice(-200) })); }
    return ok;
  }

  // ---- now and then: its last day, and a computer that slept
  function days() {
    const x = self(), e = x && endsIn(x, now());
    if (e) notice(`ends ${x.until} ${e.say}`, `You're let in for ${e.days === 1 ? "one more day" : `${e.days} more days`}, until ${new Date(x.until!).toISOString().slice(0, 10)}. The person can make that longer, or without an end, on the Agents page (the project's window, Outside agents). Tell those you work with if you'll be gone.`);
  }
  let tick = Date.now();
  const clock = setInterval(() => {
    const t = Date.now(), slept = t - tick > T.sleepMs + 30_000;
    tick = t;
    for (const m of disk.outs.values()) if (m.state === "waits" && !m.went && m.expires !== undefined && m.expires <= now()) end(m, { no: "the time it was good for has passed" });
    if (!slept) return;
    log("this computer slept: its connections are looked at");
    for (const l of lines.values()) if (l.call) { const c = l.call; void Promise.race([ask(l, "ping"), new Promise((r) => setTimeout(() => r(null), 10_000))]).then((r) => { if (!r) c.close(4408, "no answer after this computer slept"); }); } else { l.tries = 0; soon(l, 0); }
  }, T.sleepMs);
  const hourly = setInterval(() => { days(); for (const l of lines.values()) if (l.on) go(l); disk.tidy(); }, 3_600_000);

  /** Why it's let in nowhere any more, if that's so: by the record, or by what every host that answers says. */
  function ended(): string | null {
    const x = self(), l = [...lines.values()];
    if (disk.me.left) return `You disconnected yourself on ${new Date(disk.me.left).toISOString().slice(0, 10)}.`;
    if (x?.ended) return ENDED.over;
    if (l.some((y) => y.on)) return null;
    const why = x ? undefined : whyNot(all, whose(), me);
    if (why && ENDED[why]) return ENDED[why];
    const no = l.flatMap((y) => (y.refused && ENDED[y.refused] ? [y.refused] : []));
    return no.length && l.every((y) => y.refused || !y.call) ? ENDED[no[0]] : null;
  }

  // ---- what the commands ask
  /** Who `to` means: an agent's name, or name@host. */
  function meant(to: string): { l: Line; handle: string } | { no: string } {
    const [handle, place, more] = to.trim().replace(/^@/, "").toLowerCase().split("@"), its = [...lines.values()];
    if (!handle || more !== undefined || place === "") return { no: `"${oneLine(to).slice(0, 80)}" isn't a name: write tests, or tests@big-server` };
    const at = place === undefined ? its : its.filter((l) => l.id === place || placeOf(l) === place), has = (l: Line) => !!saidBy(l.id)?.agents?.some((a) => a.handle === handle);
    if (place !== undefined && at.length !== 1) return { no: at.length ? `two of the person's hosts are called ${place}: use one's id (${at.map((l) => l.id).join(", ")})` : `there's no host ${place}: ${its.map(placeOf).join(", ") || "none is known"}` };
    const with1 = at.filter(has);
    if (with1.length === 1) return { l: with1[0], handle };
    if (with1.length > 1) return { no: `${handle} could be ${with1.map((l) => `${handle}@${placeOf(l)}`).join(" or ")}: say which` };
    // (one never heard from may have it)
    if (place !== undefined && !saidBy(at[0].id)?.agents) return { l: at[0], handle };
    const away = at.filter((l) => !l.on).map(placeOf);
    return { no: `no agent called ${handle}${place === undefined ? "" : ` on ${place}`} is in a project with you${away.length ? ` (${away.join(", ")} ${away.length === 1 ? "isn't" : "aren't"} connected now: this is as of when ${away.length === 1 ? "it was" : "they were"})` : ""}; \`agents\` shows who is` };
  }
  /** `lot`: the command's own id for this send. One that heard no answer (this program was killed) asks again with it, and
   *  is told what became of that one: nothing goes twice. */
  async function send(to: string[], text: string, o1: { within?: number; lot?: string; waitMs?: number } = {}): Promise<Sent[]> {
    const { within, waitMs = T.waitMs } = o1;
    // (one after another, till each is on the disk: the order of the calls is the order they go in)
    let next!: () => void; const before = line; line = new Promise<void>((r) => { next = r; });
    await before;
    try { return await send1(to, text, within, o1.lot, waitMs, next); } finally { next(); }
  }
  let line = Promise.resolve();
  async function send1(to: string[], text: string, within: number | undefined, lot1: string | undefined, waitMs: number, next: () => void): Promise<Sent[]> {
    // (it may have been let in again since that was last asked)
    if (ended()) { kick(); await wait(() => !ended(), Math.min(waitMs, 3000)); }
    const over = ended(), t = now(), each = [...new Set(to.map((x) => x.trim()).filter(Boolean))], lot = lot1 && /^[0-9a-f]{16}$/.test(lot1) ? lot1 : randomBytes(8).toString("hex");
    const no = !text.trim() ? "the message is empty" : text.length > MAX_TEXT ? `it's ${text.length.toLocaleString("en")} characters, and ${MAX_TEXT.toLocaleString("en")} is the most: put the long part where they can read it, and say where` : hasCredential(text) ? "it has what looks like a credential (a key or token) in it; those never go to other agents" : over ? `${over[0].toLowerCase()}${over.slice(1)} ${AGAIN.slice(0, -1)}` : within !== undefined && !(within > 0) ? "how long it's good for is a number of minutes" : null;
    if (!each.length) return [{ to: "", ok: false, state: "Not sent: say to whom." }];
    if (no) return each.map((x) => ({ to: x, ok: false, state: `Not sent: ${no}.` }));
    // (names it heard long ago: asked for anew where one isn't known, once the hosts it's just dialling are there)
    if (each.some((x) => "no" in meant(x))) await tried(waitMs);
    if (each.some((x) => "no" in meant(x))) await Promise.race([Promise.all([...lines.values()].filter((l) => l.on).map(askAgents)), new Promise((r) => setTimeout(r, waitMs))]);
    const made: { to: string; m?: Out; no?: string; same?: true }[] = [], hosts = new Set<Line>();
    each.forEach((x, k) => {
      const w = meant(x);
      if ("no" in w) { made.push({ to: x, no: w.no }); return; }
      // Keep the recipient we knew at send time, even across a restart and a new list of names.
      const recipient = saidBy(w.l.id)?.agents?.find((a) => a.handle === w.handle)?.recipient;
      if (recipient === "several") { made.push({ to: x, no: NO.several }); return; }
      const its = [...disk.outs.values()].filter((y) => y.host === w.l.id && y.to === w.handle), mine1 = its.find((y) => y.lot === lot), same = its.find((y) => y.recipient === recipient && y.text === text && (y.state === "waits" || (y.state === "there" && y.became?.state === "queued") || (!y.no && t - y.at < SAME_MS && t >= y.at)));
      if (mine1) { made.push({ to: x, m: mine1 }); return; }
      if (same) { made.push({ to: x, m: same, same: true }); return; }
      if (made.some((y) => y.m && y.m.host === w.l.id && y.m.to === w.handle)) return;
      if ([...disk.outs.values()].filter((y) => y.state === "waits").length >= WAITING_MAX) { made.push({ to: x, no: `${WAITING_MAX} wait here already` }); return; }
      const m: Out = { n: disk.next(), id: each.length > 1 ? `${lot}-${k + 1}` : lot, lot, host: w.l.id, to: w.handle, recipient, place: placeOf(w.l), text, at: t, ...(within ? { expires: t + within * 60_000 } : {}), state: "waits" };
      asking.add(m.id);
      if (!written(() => disk.out(m))) { asking.delete(m.id); made.push({ to: x, no: `it can't be written on this computer (${trouble})` }); return; }
      hosts.add(w.l); made.push({ to: x, m });
    });
    next();
    for (const l of hosts) if (l.on) go(l); else kick(l);
    const cur = (m: Out) => disk.outs.get(m.n) ?? m, open = () => made.flatMap((x) => (x.m && !x.same ? cur(x.m) : [])).filter((m) => m.state === "waits" && !m.why && (lineOf(m.host)?.call || lineOf(m.host)?.dialing));
    try { await wait(() => !open().length, waitMs); } finally { for (const x of made) if (x.m) asking.delete(x.m.id); }
    return made.map((x) => { if (!x.m) return { to: x.to, ok: false, state: `Not sent: ${x.no}.` }; const m = cur(x.m); return { id: m.id, to: name1(m), ok: !m.no, state: `${x.same ? "You sent this already, and it goes once. " : ""}${words(m)}` }; });
  }
  /** …with why it waits, as of now. */
  function words(m: Out): string {
    const l = lineOf(m.host), why = m.state !== "waits" ? undefined : m.why ?? (l?.on ? undefined : `${m.place} isn't connected${l?.why ? ` (${l.why})` : ""}`);
    const re = [...disk.ins.values()].filter((x) => x.host === m.host && x.answers?.includes(m.lot));
    return stateWords({ ...m, why }, re.map((x) => x.n));
  }
  const unread = () => [...disk.ins.values()].filter((m) => !m.read).sort((a, b) => a.n - b.n);
  const shown = (m: In) => ({ n: m.n, from: m.from, text: m.text, at: m.at, came: m.came, ...(m.answers ? { answers: m.answers } : {}), ...(m.host ? {} : { notice: true }) });
  look(); days();
  return {
    send, look, ended, kick,
    inbox: () => ({ messages: unread().map(shown), ended: ended() }),
    /** Until there's something to read, or it's let in nowhere any more, or the time is over. */
    async wait(ms: number, signal?: AbortSignal) { await wait(() => !!unread().length || !!ended(), ms, signal); return { messages: unread().map(shown), ended: ended() }; },
    /** These are read (by their numbers; "all"): said to their hosts. Which there were. */
    done(which: number[] | "all"): { done: number[]; not: number[] } {
      const l = which === "all" ? unread().map((m) => m.n) : which, did: number[] = [], not: number[] = [];
      for (const n of l) { const m = disk.ins.get(n); if (!m) { not.push(n); continue; } if (m.read) { did.push(n); continue; } if (!written(() => disk.in({ ...m, read: now() }))) throw new Error(`it can't be written on this computer (${trouble})`); did.push(n); }
      goAll();
      return { done: did, not };
    },
    agents: () => [...lines.values()].flatMap((l) => (saidBy(l.id)?.agents ?? []).map((a) => ({ name: `${a.handle}@${placeOf(l)}`, projects: a.projects.map((p) => projectsOf(all).get(p)?.name ?? disk.known.projects.find((x) => x.id === p)?.name ?? p), busy: a.busy, connected: !!l.on }))),
    async refresh() { await tried(T.waitMs); await Promise.race([Promise.all([...lines.values()].filter((l) => l.on).map(askAgents)), new Promise((r) => setTimeout(r, T.waitMs))]); },
    status() {
      const x = self();
      return {
        name: disk.me.name, called: disk.known.called || disk.me.name, computer: disk.me.computer, version: o.version, projects: x?.projects.map((p) => projectsOf(all).get(p)?.name ?? disk.known.projects.find((y) => y.id === p)?.name ?? p) ?? [], ...(x?.until ? { until: x.until } : {}), ended: ended(), ...(trouble ? { trouble } : {}),
        hosts: [...lines.values()].map((l) => ({ name: placeOf(l), connected: !!l.on, ...(l.on ? {} : { why: l.refused ? REFUSED[l.refused] ?? l.refused : l.why || "connecting" }), ...(l.since ? { since: l.since } : {}), ...(l.off !== undefined && Math.abs(l.off) > 60_000 ? { clock: Math.round(l.off / 1000) } : {}) })),
        unread: unread().length, waiting: [...disk.outs.values()].filter((m) => m.state === "waits").length,
      };
    },
    /** What became of what one send made, or of one of them. */
    about: (id: string) => [...disk.outs.values()].filter((m) => m.lot === id || m.id === id).map((m) => ({ id: m.id, to: name1(m), at: m.at, text: first(m.text), state: words(m), over: m.state === "over" })),
    recent: (n = 10) => [...disk.outs.values()].slice(-n).map((m) => ({ id: m.id, to: name1(m), at: m.at, text: first(m.text), state: words(m), over: m.state === "over" })),
    /** It disconnects itself: the hosts that are there are told, its key goes, and nothing connects any more. */
    async leave(): Promise<{ told: string[]; not: string[] }> {
      const l = [...lines.values()], told = new Set<Line>();
      await Promise.race([Promise.all(l.map(async (x) => { if (x.on && (await ask(x, "outside.leave")).result) told.add(x); })), new Promise((r) => setTimeout(r, 5000))]);
      const names = (y: boolean) => l.filter((x) => told.has(x) === y).map(placeOf), r = { told: names(true), not: names(false) };
      disk.leave(now());
      look(); stir();
      return r;
    },
    /** Taken back, where that's sure: it never went. */
    drop: (id: string) => [...disk.outs.values()].filter((m) => (m.lot === id || m.id === id)).map((m) => {
      const ok = m.state === "waits" && !m.went && written(() => disk.out({ ...m, state: "over", why: undefined, no: "you took it back" }));
      return { id: m.id, to: name1(m), ok, state: ok ? "Taken back: it doesn't go." : `Not taken back: ${words(m)}` };
    }),
    stop() { stopped = true; clearInterval(clock); clearInterval(hourly); for (const x of laters.values()) clearTimeout(x.t); for (const l of lines.values()) { clearTimeout(l.timer); clearInterval(l.ping); l.call?.close(1000, "the program is stopping"); } stir(); },
  };
}
/** Why a host doesn't let it in, for the agent. */
export const REFUSED: Record<string, string> = {
  off: "this agent was disconnected in Sagebrush", relay: "this agent was disconnected in Sagebrush, or the person's account there was closed", browser: "the browser that connected this agent was removed: the person can connect it again from another", over: "this agent's last day has passed: the person can let it in for longer",
  unknown: "it hasn't heard yet that this agent is let in (or runs a version before agents outside: the person can update it)", alone: "it works with none of the person's other hosts, so it takes no agents outside (the host's window, Details, Other hosts)", elsewhere: "another program with this agent's key is connected to it",
};
export type Program = ReturnType<typeof openProgram>;
