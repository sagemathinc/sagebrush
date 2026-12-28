// What became of the agents' tool calls, for an agent's tool server (server.ts) that asks again because its host went away
// between doing something and saying so. Each call has an id, `<the server's own name>.<n>`; a server asks one thing at a
// time, so only its last call can be asked again, and only that is kept, in <dir>/calls/<conversation>/ (0600, in 0700).
//   - A tool that only looks (table.ts `again: "reads"`) is run again; what it answered is never written down.
//   - Any other: that it began is on disk before it's run, and its answer before that is given.
//       answered            -> the same answer
//       running             -> its answer, once it's there
//       began, no answer    -> the host died in it. One that finds by the call's id what it did (`again: "once"`) is run
//                              again with that id, and does what's missing of it; for the rest nobody knows, and the agent
//                              is told so.
//   - A call is its key's (keys.ts): another agent that knows its id has nothing of it.
// "On disk" is handed to the system, not synced: a power cut ends the agents too, and nobody asks again.
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { begins, isFile, isMark, isMarked, isRealFolder, mark, takeAway } from "../keeper/whose.ts";
import type { ToolResult, ToolTable } from "./table.ts";

/** What a tool is told of the call it answers: an id that's this call's alone, the same if it's run again; and whether it
 *  may have been run before (its host was stopped in it); when it was first asked. */
export type Call = { id: string; again: boolean; at: number };
export const CALL_RE = /^([a-z0-9]{16})\.([1-9][0-9]{0,11})$/;
type Kept = { n: number; asks: string; at?: number; answer?: ToolResult };
const sha = (s: string) => createHash("sha256").update(s).digest("hex");
const CHAT_RE = /^[A-Za-z0-9_-]{1,80}$/;
/** What's written here, in a folder with the host's mark: a conversation's folder, and in it what became of a call, also
 *  half written. */
export const CHAT_FOLDER = /^[a-z2-7]{16}$/;
export const isCallFile = (name: string, path: string) => /^[0-9a-f]{16}-[a-z0-9]{16}\.json(\.tmp)?$/.test(name) && isFile(path) && isMarked(dirname(dirname(path)))
  && /^\{"n":\d{1,12},"asks":"[0-9a-f]{64}"/.test(begins(path, 100)) && (name.endsWith(".tmp") || isKept(path));
function isKept(path: string): boolean { try { return Object.keys(JSON.parse(readFileSync(path, "utf8"))).every((k) => ["n", "asks", "at", "answer"].includes(k)); } catch { return false; } }
/** Of the calls written down in `dir`, only those stay that `stays` says; what isn't a call's is left as it is. */
export function tidyCalls(dir: string, stays: (chat: string, file: string) => boolean, log?: (s: string) => void) {
  if (!isMarked(dir)) return;
  try {
    const chats = readdirSync(dir).filter((c) => CHAT_FOLDER.test(c) && isRealFolder(join(dir, c)));
    for (const c of chats) takeAway(join(dir, c), (f, p) => isCallFile(f, p) && !stays(c, f), log);
    // (the mark, once nothing of the host's is left)
    if (!readdirSync(dir).some((c) => CHAT_FOLDER.test(c) && isRealFolder(join(dir, c)) && readdirSync(join(dir, c)).some((f) => isCallFile(f, join(dir, c, f))))) takeAway(dir, isMark, log);
  } catch (e) { log?.((e as Error).message); }
}
/** An id for what a call makes, `bytes` bytes in hex: random without a call, and the call's own with one. */
export const madeBy = (call: Call | undefined, what: string, bytes: number, random: () => string): string => (call ? sha(`${call.id}\0${what}`).slice(0, 2 * bytes) : random());

export const unknown = (tool: string) => `This host was stopped while it did this (${tool}), so it isn't known whether it was done. It wasn't done again: look, before you do.`;

export function openCalls(o: { dir: string; tools: ToolTable; log?: (s: string) => void; /** tests: at each step */ at?: (step: string) => void }) {
  const log = o.log ?? (() => {}), at = o.at ?? (() => {}), running = new Map<string, { n: number; asks: string; at?: number; answer: Promise<ToolResult> }>();
  let stopped = false;
  const tell = (s: string) => log(`[tools] ${s}`);
  const folder = (chat: string) => { if (!CHAT_RE.test(chat)) throw new Error("not a conversation's id"); return join(o.dir, chat); };
  const read = (file: string): Kept | null => { try { const k = JSON.parse(readFileSync(file, "utf8")); return Number.isSafeInteger(k?.n) && typeof k.asks === "string" ? k : null; } catch { return null; } };
  const write = (file: string, k: Kept) => { const tmp = `${file}.tmp`; writeFileSync(tmp, JSON.stringify(k), { mode: 0o600 }); renameSync(tmp, file); };

  /** One call with an id. A number: an HTTP status, why it isn't taken. */
  async function call(chat: string, key: string, id: string, name: unknown, args: unknown): Promise<ToolResult | number> {
    const m = CALL_RE.exec(id);
    if (!m) return 400;
    const n = Number(m[2]), dir = folder(chat), at16 = `${key.slice(0, 16)}-${m[1]}`, file = join(dir, `${at16}.json`), who = `${chat}/${at16}`;
    const asks = sha(JSON.stringify([name, args ?? null])), now = running.get(who), had = now ?? read(file);
    if (had && (n < had.n || (n === had.n && asks !== had.asks))) return 409;
    if (now?.n === n) return now.answer;
    const kept = had as Kept | null, again = kept?.n === n;
    if (again && kept!.answer) return kept!.answer;
    const how = o.tools.again(name), first = again ? kept!.at ?? Date.now() : Date.now(), it: Call = { id: sha(`${key}\0${id}`), again, at: first };
    const answer = (async (): Promise<ToolResult> => {
      if (how !== "reads") {
        try { mkdirSync(dir, { recursive: true, mode: 0o700 }); if (!isMarked(o.dir)) mark(o.dir); if (!again) { at("begin"); write(file, { n, asks, at: first }); } }
        // (nothing is done that couldn't be known of afterwards)
        catch (e) { log(`[tools] ${chat}: ${(e as Error).message}`); return { text: `Not done: this host can't write to its disk now (${(e as Error).message}). Try again later.`, isError: true }; }
      }
      at("began");
      const r = again && how === undefined ? { text: unknown(String(name).slice(0, 64)), isError: true } : await o.tools.call(chat, name, args, it);
      at("done");
      // (what a host that's stopping says isn't the answer: the next one gives it)
      if (stopped) return new Promise<never>(() => {});
      if (how !== "reads" && running.get(who)?.n === n) {
        try { write(file, { n, asks, answer: r }); } catch (e) { log(`[tools] ${chat}: what became of a call couldn't be written down: ${(e as Error).message}`); }
      }
      at("kept");
      return r;
    })();
    running.set(who, { n, asks, answer });
    try { return await answer; } finally { if (running.get(who)?.answer === answer) running.delete(who); }
  }
  return {
    call,
    /** A conversation is gone, and what its agents were told with it. */
    forget(chat: string) { tidyCalls(o.dir, (c) => c !== chat, tell); },
    /** Only what belongs to a key that still lets someone in. */
    only(keys: readonly { hash: string; chat: string }[]) {
      const live = new Set(keys.map((k) => `${k.chat}/${k.hash.slice(0, 16)}`));
      tidyCalls(o.dir, (chat, f) => live.has(`${chat}/${f.slice(0, 16)}`), tell);
    },
    stop() { stopped = true; },
  };
}
export type Calls = ReturnType<typeof openCalls>;
