// "Stop everything" (link/stopping.ts): every program this host started stands still, with all that's under it, and goes on
// where it was. Whatever is under the host's own process counts, whoever started it there, so that nothing has to be listed
// to be found; and what its agents, jobs, scripts, terminals and notebooks started, also when that let go of them: it's
// known by the mark in its environment (marks.ts). Not what's
// `spared`: the process of the direct connections, over which a browser says "Start again", and terminals and notebooks that
// only browsers the person had answered for used.
// It is no wall against a hostile program: one that let go and has no mark, as it took it out, isn't found, nor what another
// service of this computer runs for one (systemd, cron, at, a container, another user's).
// What stands still is written down, for the host that starts after this one: a program that outlives a host would stand
// still for good. It goes on when that one goes on.
// One that stood still already (Ctrl+Z, a debugger) isn't touched, then or after.
import { rmSync } from "node:fs";
import { readState, type StateFormat, writeState } from "../state-file.ts";
import { family, type Table, table } from "./left.ts";

export type FreezeOptions = {
  /** others that are to stand still, by when each started: those of them that still run */
  known?: () => Map<number, string>;
  /** …those with a mark of this host's (marks.ts) */
  marked?: () => Map<number, string>;
  /** …and what goes on, with what's under it, and what has the same mark */
  spared?: () => Iterable<number>;
  log?: (s: string) => void;
  /** where it's written down */
  path?: string;
  /** (tests) */
  root?: number;
};

const ROUNDS = 40;
const FROZEN: StateFormat<[number, string][]> = {
  name: "frozen", version: 1, initial: () => [],
  check: (d) => { if (!Array.isArray(d) || !d.every((x) => Array.isArray(x) && Number.isSafeInteger(x[0]) && x[0] > 1 && typeof x[1] === "string" && x[1])) throw new Error("not a list of processes"); return d as [number, string][]; },
};

export function freezer(o: FreezeOptions = {}) {
  const root = o.root ?? process.pid;
  /** what's frozen, those above before those under them, by when each started */
  const held = new Map<number, string>();
  const bad = (what: string, e: unknown) => o.log?.(`[stop] ${what}: ${(e as Error).message}`);
  if (o.path) try { for (const [p, at] of readState(o.path, FROZEN)) held.set(p, at); } catch (e) { bad("what stood still before Sagebrush started isn't known", e); }
  const note = () => { if (o.path) try { if (held.size) writeState(o.path, FROZEN, [...held]); else rmSync(o.path, { force: true }); } catch (e) { bad("what stands still couldn't be written down", e); } };
  const sig = (p: number, s: "SIGSTOP" | "SIGCONT"): "ok" | "gone" | "no" => { try { process.kill(p, s); return "ok"; } catch (e) { return (e as NodeJS.ErrnoException).code === "ESRCH" ? "gone" : "no"; } };
  const those = (t: Table, but: Iterable<number>) => {
    const spared = new Set<number>([root]), out = new Set<number>(), marks = o.marked?.() ?? new Map<number, string>(), free = [...(o.spared?.() ?? [])];
    for (const p of [...free, ...but]) for (const x of family(t, p)) spared.add(x);
    const add = (p: number) => { for (const x of family(t, p)) if (!spared.has(x)) out.add(x); };
    for (const p of t.under.get(root) ?? []) if (!spared.has(p)) add(p);
    // (never what the host itself runs under, should an agent have started it)
    const mine = family(t, root);
    for (const [p, at] of o.known?.() ?? []) if (t.started.get(p) === at && !mine.has(p) && !family(t, p).has(root)) add(p);
    const its = new Set(free.flatMap((p) => marks.get(p) ?? []));
    for (const [p, m] of marks) if (t.started.has(p) && !its.has(m) && !out.has(p) && !mine.has(p) && !family(t, p).has(root)) add(p);
    return out;
  };
  return {
    /** Everything stands still when this returns, but for as many as it says: those that this user may not stop, and those
     *  that kept starting others. Again: what's new since. `but`: not these yet, nor what's
     *  under them. */
    freeze(but: Iterable<number> = []): number {
      /** those that may not be stopped; and those that stand still by themselves, or were gone by then */
      const no = new Set<number>(), own = new Set<number>();
      let more: number[] = [];
      for (let i = 0; i < ROUNDS; i++) {
        const t = table();
        for (const [p, at] of held) if (t.started.get(p) !== at) held.delete(p);
          // (something woke it: the system does, where the shell above it ended)
          else if (!i && !t.halted.has(p)) sig(p, "SIGSTOP");
        more = [...those(t, but)].filter((p) => !held.has(p) && !no.has(p) && !own.has(p));
        if (!more.length) break;
        for (const p of more) {
          if (t.halted.has(p)) { own.add(p); continue; }
          const r = sig(p, "SIGSTOP");
          if (r === "ok") held.set(p, t.started.get(p)!); else (r === "no" ? no : own).add(p);
        }
      }
      note();
      if (no.size) o.log?.(`[stop] ${no.size} process${no.size === 1 ? "" : "es"} here can't be stopped by this user`);
      return no.size + more.length;
    },
    /** They go on: those under another before it, so that a shell never finds its program standing still. */
    thaw() {
      if (!held.size) return;
      let t: Table | null = null;
      try { t = table(); } catch (e) { o.log?.(`[stop] the processes couldn't be listed: ${(e as Error).message}`); }
      for (const [p, at] of [...held].reverse()) if (!t || t.started.get(p) === at) sig(p, "SIGCONT");
      held.clear(); note();
    },
    get size() { return held.size; },
  };
}
