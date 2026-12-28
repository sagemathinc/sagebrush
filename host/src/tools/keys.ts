// The keys of the agents that may run on while their host is away (the host's option --keepers): each agent process has
// its own, made as it starts, and the key alone says which conversation a call is from (endpoint.ts).
//   - The key itself is only in what its agent is started with. The host writes down its SHA-256, and whose it is: a copy
//     of <dir>/state/tool-keys.json (0600) lets nobody in.
//   - One ends with its conversation (`forget`), with its agent (`over`), and all at once (`endAll`). One is taken
//     back by its hash, which the agent's driver keeps, whatever its start came to. Of a conversation whose agents' ends
//     weren't told, only the newest few stay.
//   - It's on disk before the agent has it. With the file's version raised, a host takes none of those made before.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { readState, writeState, type StateFormat } from "../state-file.ts";

/** A key. (It begins as this product's other keys do: secrets.ts masks it by that wherever it's written, also after the
 *  host that made it, which could know it by its value, is gone) */
export const KEY_RE = /^sbr_tool_[A-Za-z0-9_-]{43}$/;
/** Of one conversation: each end is told, so that's never reached but by a fault. */
const MOST = 8;
type Kept = { hash: string; chat: string; made: number };
type State = { keys: Kept[]; /** the socket the agents that have them were told of */ socket: string | null };
const isKept = (k: any): k is Kept => !!k && typeof k === "object" && /^[0-9a-f]{64}$/.test(k.hash) && typeof k.chat === "string" && Number.isFinite(k.made);
/** Is this file such a one, of any version? */
export function isKeysFile(file: string): boolean { try { const d = JSON.parse(readFileSync(file, "utf8")); return Number.isSafeInteger(d?.v) && Array.isArray(d.data?.keys) && "socket" in d.data; } catch { return false; } }
export const KEYS_STATE: StateFormat<State> = {
  name: "agents' keys", version: 1, initial: () => ({ keys: [], socket: null }),
  check: (d: any) => {
    if (!d || typeof d !== "object" || !Array.isArray(d.keys) || !d.keys.every(isKept) || !(d.socket === null || typeof d.socket === "string")) throw new Error("not {keys, socket}");
    return d as State;
  },
};
const hashOf = (key: string) => createHash("sha256").update(key).digest("hex");

export function openKeys(file: string, log: (s: string) => void = () => {}) {
  let st: State;
  // (one that can't be read lets nobody in: the agents that run have no tools until they're started again)
  try { st = readState(file, KEYS_STATE); } catch (e) { log(`[tools] the running agents' keys can't be read, so they're refused: ${(e as Error).message}`); st = KEYS_STATE.initial(); }
  const save = (next: State) => { writeState(file, KEYS_STATE, next); st = next; };
  /** Those that `stays` doesn't keep end now, also if that can't be written; whose they were. */
  const end = (stays: (k: Kept) => boolean): Kept[] => {
    const gone = st.keys.filter((k) => !stays(k));
    if (!gone.length) return gone;
    const next = { ...st, keys: st.keys.filter(stays) };
    st = next;
    try { save(next); } catch (e) { log(`[tools] keys that ended couldn't be taken off the disk: ${(e as Error).message}`); }
    return gone;
  };
  return {
    socket: () => st.socket,
    setSocket(socket: string) { if (st.socket !== socket) save({ ...st, socket }); },
    /** A new one, for an agent of this conversation that's about to start; and which older ones ended with that. */
    give(chat: string): { key: string; gone: string[] } {
      const key = `sbr_tool_${randomBytes(32).toString("base64url")}`, its = st.keys.filter((k) => k.chat === chat), gone = its.slice(0, Math.max(0, its.length - (MOST - 1)));
      save({ ...st, keys: [...st.keys.filter((k) => !gone.includes(k)), { hash: hashOf(key), chat, made: Date.now() }] });
      return { key, gone: gone.map((k) => k.hash) };
    },
    /** Whose it is. (By its hash: how long that takes says nothing of a key) */
    whose(key: string): { chat: string; hash: string } | null {
      if (!KEY_RE.test(key)) return null;
      const hash = hashOf(key), k = st.keys.find((x) => x.hash === hash);
      return k ? { chat: k.chat, hash } : null;
    },
    /** One ends, whichever it is of its conversation's. */
    takeBack(chat: string, hash: string): boolean { return end((k) => k.chat !== chat || k.hash !== hash).length > 0; },
    /** Only a conversation's newest `n` stay: 0, none of its agents runs. */
    over(chat: string, n = 0): string[] { const its = st.keys.filter((k) => k.chat === chat), stay = n > 0 ? its.slice(-n) : []; return end((k) => k.chat !== chat || stay.includes(k)).map((k) => k.hash); },
    /** Only these conversations' stay (a host's start: whose agents run). */
    only(chats: ReadonlySet<string>) { end((k) => chats.has(k.chat)); },
    endAll() { end(() => false); },
    all: (): readonly { hash: string; chat: string }[] => st.keys,
  };
}
export type Keys = ReturnType<typeof openKeys>;
