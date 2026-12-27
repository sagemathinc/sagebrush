// An agent outside asks to be let in (docs/outside.md, Connecting). Its program shows a link (link.ts) and is reachable for a
// quarter of an hour, as a host is: once the person has pressed Allow, the relay takes its key, and their page connects to
// it, says the link's code, and gives it what it goes by from then on: that browser's signing key, and the records. It's the
// only time anything connects to this program, and there's one call it answers.
//   asking.json   what was asked, till it's answered or too late: a program started anew goes on with the same link
import { randomBytes } from "node:crypto";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { everTheirs, linkedHosts } from "../global/hostword.ts";
import { outsideAgents } from "../global/outside.ts";
import { check, type Kept, type Signed, trustedKeys } from "../global/records.ts";
import { idOf, signedRight } from "../global/store.ts";
import type { HostKeys } from "../link/keys.ts";
import { ERR } from "../protocol.ts";
import { b32lower, b64u, joinText, relayOrigin } from "../relay/wire.ts";
import { isThere, readState, type StateFormat, writeState } from "../state-file.ts";
import { startTransport } from "../transport.ts";
import { CLIENT_KINDS, obj, VerbError, VerbTable } from "../verbs.ts";
import { isAgentFolder, openDisk, writeMe } from "./disk.ts";
import { askingLink, LINK_MS, relayOf, wordOf } from "./link.ts";

type Asked = { name: string; computer: string; site: string; code: string; at: number; until: number };
const ASKED: StateFormat<Asked> = { name: "an agent outside asking", version: 1, initial: () => { throw new Error("nothing was asked"); }, check: (d: any) => { if (!d || !["name", "computer", "site", "code"].every((k) => typeof d[k] === "string") || ![d.at, d.until].every(Number.isSafeInteger)) throw new Error("fields that aren't one's"); return d; } };
const fileOf = (dir: string) => join(dir, "asking.json");
export const isAsking = (dir: string) => isThere(fileOf(dir));
/** how often the relay is asked whether the person has let it in: well within what it takes from one address */
const EVERY_MS = 4000;

/** Ask anew, or go on with what was asked (`o` left out). null: there's nothing asked that isn't too late. */
export function openJoin(dir: string, keys: HostKeys, h: { log: (s: string) => void; now?: () => number; everyMs?: number; /** let in: the folder says so */ joined: () => void; late: () => void }, o?: { name: string; computer: string; site: string }) {
  const now = h.now ?? Date.now, forget = () => { for (const f of ["asking.json", "sessions.json"]) rmSync(join(dir, f), { force: true }); };
  let a: Asked;
  if (o) { a = { ...o, code: b32lower(randomBytes(16)).toUpperCase(), at: now(), until: now() + LINK_MS }; mkdirSync(dir, { recursive: true, mode: 0o700 }); forget(); }
  else {
    try { a = readState(fileOf(dir), ASKED); } catch (e) { h.log((e as Error).message); forget(); return null; }
    // (it was let in, and killed before it could take the question away)
    if (a.until <= now() || (isAgentFolder(dir) && openDisk(dir, h.log).me.since >= a.at)) { forget(); return null; }
  }
  const mine = { key: b64u(keys.noise.raw), sign: b64u(keys.signPub) }, link = askingLink(a.site, { ...a, ...mine, sig: keys.sign(joinText(relayOrigin(a.site), a.until)) });
  if (o) writeState(fileOf(dir), ASKED, a);
  const verbs = new VerbTable(h.log);
  let over = false;
  verbs.register({
    name: "outside.meet", peers: CLIENT_KINDS,
    params: (raw) => { const q = obj(raw); if (typeof q.root !== "string" || !Array.isArray(q.records) || q.records.length > 5000) throw new Error("root and records"); return { root: q.root, records: q.records as unknown[] }; },
    handler: ({ root, records }) => {
      const seen = new Set<string>(), all: Kept[] = records.flatMap((x) => { const c = check(x); if (!c.ok || !["browser", "host", "outside", "project"].includes(c.rec.kind) || !signedRight(c.rec)) return []; const id = idOf(c.rec); return seen.has(id) ? [] : (seen.add(id), [{ id, rec: c.rec, person: false, since: 0 }]); });
      const person = trustedKeys([root], all), w = { keys: person, left: person, ever: everTheirs([root], all) }, me = outsideAgents(all, w, now()).get(mine.key);
      if (!me) throw new VerbError(ERR.NOT_ALLOWED, "none of these records lets this agent in", { reason: "unknown" });
      // (what hosts said of an earlier key of its isn't true of this one)
      let known: { hosts?: ReturnType<typeof openDisk>["known"]["hosts"]; said?: string[] } = {};
      if (isAgentFolder(dir)) { const d = openDisk(dir, h.log); known = { said: d.known.said, ...(d.me.left ? {} : { hosts: d.known.hosts }) }; }
      writeMe(dir, { name: me.name, computer: me.computer, relay: { url: relayOf(a.site) }, root, since: now() }, { records: all.map((k) => ({ rec: k.rec, person: person.has((k.rec.by as Signed).key) })), ...known });
      if (!over) { over = true; h.log(`let in as ${me.name}`); setTimeout(() => { stop(); forget(); h.joined(); }, 300); }
      return { name: me.name, hosts: linkedHosts(all, w).size };
    },
  });
  const t = startTransport({ stateDir: dir, verbs, host: { name: a.name }, relay: { url: relayOf(a.site), everyMs: h.everyMs ?? EVERY_MS }, sessions: { code: { code: a.code, expires: a.until }, now }, log: (s) => { if (!/didn't admit/.test(s)) h.log(s); } });
  const timer = setTimeout(() => { if (over) return; over = true; stop(); forget(); h.log("nobody let it in in time"); h.late(); }, Math.max(0, a.until - now()));
  const stop = () => { clearTimeout(timer); t.stop(); };
  return { name: a.name, link, word: wordOf({ ...mine, code: a.code }), until: a.until, /** the relay has taken its key: the person pressed Allow */ get allowed() { return !!t.link?.up; }, stop };
}
export type Join = NonNullable<ReturnType<typeof openJoin>>;
