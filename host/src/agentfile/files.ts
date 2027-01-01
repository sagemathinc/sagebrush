// An agent's files on a running host: one made of a conversation, one taken in, both read and written by a process of their
// own (worker.ts). For the command line (cli.ts, over the admin socket), whose file is a path on this computer, and for the
// person's paired pages (verbs/agentfile.ts), whose file passes in pieces through <host>/incoming: gone once it's fetched or
// taken in, an hour after its last piece, or as the host starts (take.ts).
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, openSync, readSync, rmSync, statfsSync, statSync, writeSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { chatId, type Chats } from "../chats/chats.ts";
import { scrubCredentials } from "../secrets.ts";
import type { Messages } from "../messages/messages.ts";
import { FORMAT_VERSION, line, LIMITS, type Program } from "./format.ts";
import type { Made } from "./make.ts";
import type { Look } from "./read.ts";
import { type Import, sourceOf, type Taken } from "./take.ts";
import { inWorker } from "./worker.ts";

/** What the person says of a file: whose it is, and how its agent goes on. */
export type How = { mine: boolean; moved?: boolean; asMine?: boolean; name?: string; again?: boolean };
export type Here = { title: string; handle?: string; at: number };
export type Seen = Look & { here: Here[] };
export type TakenIn = Taken & { messages: number; files: number; dropped: number };
const HOUR = 3_600_000, AT_ONCE = 4, MB = 1e6;

/** Where a file came from, for people. */
export const placeOf = (f: { kind: string; name?: string }) => `${f.kind === "cocalc" ? "CoCalc" : f.kind === "sagebrush" ? "Sagebrush" : "another place"}${f.name ? ` (${f.name})` : ""}`;
/** What an agent's file ends in: a zip, which says so to every computer. (`.sbagent` alone, as earlier ones: taken in too.) */
export const ENDING = ".sbagent.zip";
/** A file's name from a title. */
export const nameFor = (title: string) => `${line(title, 60).replace(/[^\p{L}\p{N}_]+/gu, "-").replace(/^-+|-+$/g, "") || "agent"}${ENDING}`;

export type AgentFiles = ReturnType<typeof openAgentFiles>;
export function openAgentFiles(o: {
  dir: string; chats: Chats; messages: Messages; imports: Import; host: string; hostId: string; version: string;
  /** the folder with the files attached to the chats here, and the values never to be in a file */
  attachments: string; known: () => string[]; log: (s: string) => void;
}) {
  const root = join(o.dir, "incoming"), held = new Map<string, { path: string; up: boolean; timer?: ReturnType<typeof setTimeout> }>();
  const drop = (id: string) => { const h = held.get(id); if (!h) return; clearTimeout(h.timer); held.delete(id); for (const p of [h.path, `${h.path}.part`]) rmSync(p, { force: true }); };
  const keep = (id: string) => { const h = held.get(id)!; clearTimeout(h.timer); h.timer = setTimeout(() => drop(id), HOUR); h.timer.unref?.(); };
  const place = (kind: "up" | "out") => {
    if (held.size >= AT_ONCE) throw new Error("other agents' files are on their way just now: try again when they're done");
    const id = chatId((x) => held.has(x)), path = join(root, `${kind}-${id}.sbagent`);
    mkdirSync(root, { recursive: true, mode: 0o700 }); held.set(id, { path, up: kind === "up" }); keep(id);
    return { id, path };
  };
  const at = (id: string, up: boolean) => { const h = held.get(id); if (!h || h.up !== up) throw new Error("that file isn't here any more: start again"); keep(id); return h.path; };
  const room = (n: number) => { const s = statfsSync(existsSync(root) ? root : o.dir), free = s.bavail * s.bsize; if (free < n + 200 * MB) throw new Error(`there's too little room on the disk: ${Math.round(free / MB)} MB free, and this needs ${Math.round((n + 200 * MB) / MB)} MB`); };

  /** A conversation by its id, its agent's name, or its title. */
  function find(what: string): string {
    const l = o.chats.list(), h = what.replace(/^@/, ""), by = l.filter((c) => c.id === what), named = by.length ? by : l.filter((c) => o.messages.handleOf(c.id) === h), all = named.length ? named : l.filter((c) => o.chats.titleOf(c.id) === what);
    if (all.length !== 1) throw new Error(all.length ? `${all.length} chats here are called that: say which by its id, ${all.map((c) => c.id).join(", ")}` : "there's no such chat here: give its agent's name, its title or its id");
    return all[0].id;
  }
  async function make(chat: string, w: { other: boolean; context: boolean }, out: string): Promise<Made> {
    o.imports.clean();
    const c = o.chats.get(chat);
    if (!c) throw new Error("no such conversation");
    const { agent, model, effort } = c.meta, known = o.known(), name = o.messages.handleOf(chat);
    let titleFrom: string | undefined;
    const title = line(o.chats.titleOf(chat, (s, id) => { titleFrom = id; return scrubCredentials(s, known); })) || "Chat";
    if (agent === "open") throw new Error("an open model's chat can't be exported yet: only Claude Code's and Codex's");
    if (o.chats.isRunning(chat)) throw new Error("it's working just now, and what it's doing wouldn't be in the file: wait until it's done, or stop it");
    if (existsSync(out)) throw new Error("there's a file of that name already");
    const { made } = await inWorker({ make: { out, chat: c.dir, ...w, titleFrom, attachments: o.attachments, known, ...(o.chats.stopHeld(chat) ? { held: true } : {}), keys: title === (line(o.chats.titleOf(chat)) || "Chat") ? 0 : 1, by: `sagebrush-host ${o.version}`, agent: { program: agent as Program, title, ...(name ? { name } : {}), ...(model ? { model } : {}), ...(effort ? { effort } : {}) }, from: { name: o.host, id: createHash("sha256").update(`${o.hostId} ${chat}`).digest("hex") } } });
    o.log(`[export] ${chat}: ${made!.messages} messages, ${made!.files} files${w.other ? ", for someone else" : ""}`);
    return made!;
  }
  async function look(path: string): Promise<Seen> { o.imports.clean(); const l = (await inWorker({ look: path })).look!; return { ...l, here: o.imports.here(sourceOf(l.manifest)) }; }
  async function take(path: string, how: How): Promise<TakenIn> {
    const l = await look(path), m = l.manifest, a = m.agent;
    room(l.bytes * 2);
    const p = o.imports.begin({ program: a.program, title: a.title, name: a.name ?? "", ...(how.name ? { handle: how.name } : {}), moved: !!how.moved, theirs: !how.mine, asMine: !!how.asMine, source: sourceOf(m), again: !!how.again, model: a.model, effort: a.effort, from: placeOf(m.from), made: m.made, kind: m.from.kind });
    try {
      const u = (await inWorker({ unpack: path, place: p, known: o.known() })).unpacked!;
      return { ...(await o.imports.finish(p.conversation, u)), messages: u.messages, files: u.files, dropped: u.dropped };
    } catch (e) { o.imports.cancel(p.conversation); throw e; }
  }

  return {
    find, make, look, take, drop,
    // ---- a page's, in pieces
    async out(chat: string, w: { other: boolean; context: boolean }) {
      const { id, path } = place("out");
      try { const m = await make(chat, w, path); return { id, name: nameFor(m.title), ...m }; } catch (e) { drop(id); throw e; }
    },
    read(id: string, offset: number, max: number) {
      const fd = openSync(at(id, false), "r");
      try { const { size } = fstatSync(fd), b = Buffer.alloc(Math.max(0, Math.min(max, size - offset))), n = readSync(fd, b, 0, b.length, offset); return { data: b.subarray(0, n), size }; } finally { closeSync(fd); }
    },
    put(id: string | null, offset: number, data: Uint8Array) {
      if (id === null) { o.imports.clean(); room(data.length); }
      const h = id === null ? place("up") : { id, path: at(id, true) }, fd = openSync(h.path, "a", 0o600);
      try {
        const { size } = fstatSync(fd);
        if (size !== offset) throw new Error("a piece of the file is missing: start again");
        if (size + data.length > LIMITS.file) throw new Error(`the file is too large: at most ${LIMITS.file / MB} MB can be read`);
        for (let n = 0; n < data.length;) n += writeSync(fd, data, n);
        return { id: h.id, size: size + data.length };
      } catch (e) { if (id === null) drop(h.id); throw e; } finally { closeSync(fd); }
    },
    lookAt: (id: string) => look(at(id, true)),
    async takeIn(id: string, how: How) { const t = await take(at(id, true), how); drop(id); return t; },
    format: FORMAT_VERSION,
  };
}
