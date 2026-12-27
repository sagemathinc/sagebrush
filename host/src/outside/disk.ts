// What the program of an agent outside keeps on its computer (docs/outside.md, Its program), in a folder that only its user
// can enter:
//   host-keys.json      its keys, as a host's (link/keys.ts): whoever can read this is the agent
//   agent.json          its name, the relay, and the browser whose word it goes by
//   known.json          the signed records it has, and what each host last said
//   asking.json         while it asks to be let in (join.ts)
//   in/<n>.json         a message to it (or a notice of this program's own), from before its host is told that it's here
//   out/<n>.json        a message of its own, from before it goes until it's known what became of it, and a while after
// One file a message, each written whole and flushed before what it says is done: whatever stops the program, it goes on from
// what the files say, and a disk that's full stops only what's new.
import { mkdirSync, readdirSync, rmSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import type { Rec } from "../global/records.ts";
import type { Heard } from "../messages/away.ts";
import { isThere, readState, type StateFormat, writeState } from "../state-file.ts";

export type Me = { name: string; computer: string; relay: { url: string; token?: string }; /** the signing key of the browser that let it in */ root: string; since: number; /** when it disconnected itself: what came before can be read still */ left?: number };
/** What a host last said. twice: when it saw this agent's key used from another place. */
export type HostSaid = { id: string; name: string; place: string; ticket?: string; twice?: number; agents?: { handle: string; recipient?: string; projects: string[]; busy: boolean }[]; at: number };
export type Known = { records: { rec: Rec; /** its signer was the person's as it came */ person: boolean }[]; hosts: Record<string, HostSaid>; projects: { id: string; name: string }[]; called: string; /** the notices given that aren't to be given again */ said: string[] };
export type In = {
  n: number; id: string; /** the host it's from, by its id; "" for this program's own notices */ host: string; from: string; text: string;
  /** when it was sent, by its host's clock, and when it came, by this one's */ at: number; came: number;
  /** its own messages that this answers */ answers?: string[];
  /** its host knows that it's here */ told?: true; read?: number; /** …and that it's read */ readTold?: true;
};
export type Out = {
  n: number; id: string; /** the same for all that one send made */ lot: string; host: string; to: string; recipient?: string; place: string; text: string; at: number; expires?: number;
  /** waits: it isn't there, as far as is known (went: it may be); there: its host has it; over: nothing more is to be heard of it */
  state: "waits" | "there" | "over"; went?: true; /** why it waits */ why?: string; became?: Heard; /** why it wasn't delivered; unsure: nobody can say */ no?: string; unsure?: true;
};

const str = (x: unknown) => typeof x === "string", num = (x: unknown) => typeof x === "number" && Number.isFinite(x), maybe = (x: unknown, f: (x: unknown) => boolean) => x === undefined || f(x), yes = (x: unknown) => maybe(x, (y) => y === true);
const format = <T>(name: string, ok: (d: any) => boolean, initial: () => T = () => { throw new Error(`no ${name}`); }): StateFormat<T> => ({ name, version: 1, initial, check: (d) => { if (!d || typeof d !== "object" || !ok(d)) throw new Error("fields that aren't one's"); return d as T; } });
export const ME = format<Me>("agent outside", (d) => str(d.name) && str(d.computer) && !!d.relay && str(d.relay.url) && maybe(d.relay.token, str) && str(d.root) && num(d.since) && maybe(d.left, num));
const KNOWN = format<Known>("what hosts said", (d) => Array.isArray(d.records) && d.records.every((r: any) => !!r?.rec) && !!d.hosts && typeof d.hosts === "object" && Object.values(d.hosts).every((h: any) => !!h && str(h.id) && str(h.name) && str(h.place)) && Array.isArray(d.projects) && str(d.called) && Array.isArray(d.said) && d.said.every(str), () => ({ records: [], hosts: {}, projects: [], called: "", said: [] }));
const IN = format<In>("message to an agent outside", (d) => num(d.n) && ["id", "host", "from", "text"].every((k) => str(d[k])) && num(d.at) && num(d.came) && maybe(d.answers, Array.isArray) && yes(d.told) && maybe(d.read, num) && yes(d.readTold));
const OUT = format<Out>("message of an agent outside", (d) => num(d.n) && ["id", "lot", "host", "to", "place", "text"].every((k) => str(d[k])) && num(d.at) && maybe(d.recipient, str) && maybe(d.expires, num) && ["waits", "there", "over"].includes(d.state) && yes(d.went) && yes(d.unsure) && maybe(d.why, str) && maybe(d.no, str));

/** of each way, those kept once nothing more is to be done about them */
export const KEPT = 1000;

export const isAgentFolder = (dir: string) => isThere(join(dir, "agent.json"));
/** Let in: written last, so a folder with it is whole. */
export function writeMe(dir: string, me: Me, known: Pick<Known, "records"> & Partial<Known>) { mkdirSync(dir, { recursive: true, mode: 0o700 }); writeState(join(dir, "known.json"), KNOWN, { ...KNOWN.initial(), ...known }); writeState(join(dir, "agent.json"), ME, me); }

/** Its folder. Throws where its own files can't be read. */
export function openDisk(dir: string, log: (s: string) => void) {
  const name = (n: number) => `${String(n).padStart(9, "0")}.json`;
  let last = 0;
  for (const d of [dir, join(dir, "in"), join(dir, "out")]) {
    mkdirSync(d, { recursive: true, mode: 0o700 });
    // (half written as the program was stopped)
    for (const f of readdirSync(d)) if (/^\..*\.tmp$/.test(f)) rmSync(join(d, f), { force: true });
  }
  let me = readState(join(dir, "agent.json"), ME);
  let known = readState(join(dir, "known.json"), KNOWN);
  function all<T extends { n: number }>(way: "in" | "out", f: StateFormat<T>): Map<number, T> {
    const m = new Map<number, T>();
    for (const x of readdirSync(join(dir, way)).sort()) {
      const n = Number(/^(\d{9,})\.json$/.exec(x)?.[1] ?? 0);
      if (!n) continue;
      last = Math.max(last, n);
      // (one that can't be read is left as it is, and said)
      try { const v = readState(join(dir, way, x), f); if (v.n === n) m.set(n, v); } catch (e) { log((e as Error).message); }
    }
    return m;
  }
  const ins = all("in", IN), outs = all("out", OUT), ids = new Set([...ins.values()].map((m) => `${m.host} ${m.id}`));
  function trim<T extends { n: number }>(way: "in" | "out", m: Map<number, T>, over: (v: T) => boolean) {
    if (m.size <= KEPT) return;
    const l = [...m.values()].filter(over);
    for (const v of l.slice(0, Math.max(0, l.length - KEPT))) try { unlinkSync(join(dir, way, name(v.n))); m.delete(v.n); if (way === "in") { const x = v as unknown as In; ids.delete(`${x.host} ${x.id}`); } } catch (e) { log((e as Error).message); return; }
  }
  // (nothing changes in memory unless it's on disk)
  return {
    get me() { return me; },
    /** its key goes: whoever finds the folder after this can't be the agent */
    leave(at: number) { const next = { ...me, left: at }; writeState(join(dir, "agent.json"), ME, next); me = next; rmSync(join(dir, "host-keys.json"), { force: true }); },
    get known() { return known; },
    know(k: Partial<Known>) { const next = { ...known, ...k }; writeState(join(dir, "known.json"), KNOWN, next); known = next; },
    ins, outs, next: () => ++last, has: (host: string, id: string) => ids.has(`${host} ${id}`),
    in(v: In) { writeState(join(dir, "in", name(v.n)), IN, v); ins.set(v.n, v); ids.add(`${v.host} ${v.id}`); },
    out(v: Out) { writeState(join(dir, "out", name(v.n)), OUT, v); outs.set(v.n, v); },
    // (a message its host may still bring stays: that's how it's known as the same one)
    tidy() { trim("in", ins, (m) => !!m.read && (m.host === "" || (!!m.told && !!m.readTold))); trim("out", outs, (m) => m.state === "over"); },
  };
}
export type Disk = ReturnType<typeof openDisk>;
