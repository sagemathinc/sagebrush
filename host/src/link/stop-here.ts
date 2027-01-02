// What a stop does on this computer, and what goes on after it (link/stopping.ts):
//   - the agents' turns are cut off at once. Each goes on after, and its agent is told that the step it was at may have run
//     half way (chats.ts interruptAll, endings.ts);
//   - every other program this host started stands still where it is (agents/freeze.ts), but for terminals and notebooks that
//     only browsers the person had answered for well before used;
//   - what waits in the queue of an agent's jobs is dropped, and the agent hears so with its next turn;
//   - no closed folder is opened, and none that waited for it begins later: what was fetched of one goes, and it stays closed;
//   - no sensor runs, no watch looks, no folder is saved, no update installs itself, and no message goes, till it goes on.
// It's done once nothing that can be stopped still runs: only then may a page or the site say "stopped".
import { freezer } from "../agents/freeze.ts";
import type { Chats } from "../chats/chats.ts";
import type { GoesOn, Halts } from "./stopping.ts";

/** Why nothing begins here: said where one asks for it. */
export const STOPPED = "everything on this computer is stopped: Start again comes first";
/** how long the turns that are cut off have to end by themselves, before their programs stand still as they are; and how
 *  long after that what was only starting then is looked for */
const ENDS_MS = 8000, AGAIN_MS = 400;

type Its = { goOn(): void };
type Users = Its & { only(its: (key: string) => boolean): number[] };
export type StopHere = {
  chats: Pick<Chats, "halted" | "interruptAll" | "busy">;
  known?: () => Map<number, string>;
  /** the agents' own programs: what they need for their turns to end */
  agents?: () => Iterable<number>;
  terms: () => (Users & { running(): number }) | null | undefined; kernels: () => (Users & { count(): number }) | null | undefined;
  jobs: () => { running(): unknown[]; /** nothing of what waits starts later */ dropWaiting(): void } | null | undefined;
  sensors: () => Its | null | undefined; watches: () => Its | null | undefined; messages: () => Its | null | undefined; drive: () => Its | null | undefined;
  /** closed folders that are being opened, or wait for it: none begins later */
  opening?: () => { awayHalt(): void } | null | undefined;
  /** what carries this host's mark (agents/marks.ts) */
  marked?: () => Map<number, string>;
  /** the process that carries the direct connections */
  spared: () => number | undefined;
  /** where what stands still is written down */
  path?: string;
  /** a browser that the person had answered for well before this stop */
  trusted: (key: string) => boolean;
  log?: (s: string) => void;
  /** (tests) */
  endsMs?: number; againMs?: number; root?: number;
};

export function stopHere(o: StopHere): Halts {
  const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
  const free = () => [...(o.terms()?.only(o.trusted) ?? []), ...(o.kernels()?.only(o.trusted) ?? [])];
  const all = freezer({ known: o.known, marked: o.marked, spared: () => [...free(), ...(o.spared() ? [o.spared()!] : [])], log: o.log, root: o.root, path: o.path });
  let agents = 0;
  return {
    async freeze() {
      o.chats.halted = STOPPED;
      agents = Math.max(agents, o.chats.busy());
      o.chats.interruptAll("halt");
      // (what runs beside the agents doesn't wait for them; their own programs are needed for their turns to end)
      all.freeze(o.agents?.());
      try { o.jobs()?.dropWaiting(); } catch (e) { o.log?.(`[stop] what waited in the jobs' queue: ${(e as Error).message}`); }
      try { o.opening?.()?.awayHalt(); } catch (e) { o.log?.(`[stop] folders that were being opened: ${(e as Error).message}`); }
      for (const until = performance.now() + (o.endsMs ?? ENDS_MS); o.chats.busy() && performance.now() < until; ) await sleep(25);
      all.freeze();
      await sleep(o.againMs ?? AGAIN_MS);
      const left = all.freeze();
      o.log?.(`[stop] everything here is stopped: ${all.size} process${all.size === 1 ? "" : "es"} stand${all.size === 1 ? "s" : ""} still${left ? `, and ${left} couldn't be stopped` : ""}`);
      return left;
    },
    late() { all.thaw(); },
    go() {
      agents = 0;
      all.thaw();
      const each = (what: string, f: () => void) => { try { f(); } catch (e) { o.log?.(`[stop] not all goes on (${what}): ${(e as Error).message}`); } };
      each("agents", () => { o.chats.halted = null; });
      for (const [what, x] of [["terminals", o.terms()], ["notebooks", o.kernels()], ["messages", o.messages()], ["watches", o.watches()], ["sensors", o.sensors()], ["saved folder", o.drive()]] as const) each(what, () => x?.goOn());
      o.log?.("[stop] everything here goes on");
    },
    counts(): GoesOn {
      const terms = o.terms(), kernels = o.kernels(), running = { terminals: terms?.only(o.trusted).length ?? 0, notebooks: kernels?.only(o.trusted).length ?? 0 };
      return { agents, terminals: (terms?.running() ?? 0) - running.terminals, notebooks: (kernels?.count() ?? 0) - running.notebooks, jobs: o.jobs()?.running().length ?? 0, running };
    },
  };
}
