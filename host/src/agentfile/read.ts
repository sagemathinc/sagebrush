// Reading an agent's file (format.ts), in a process of its own: a long chat's log and session are read whole, which the host
// itself never does for a file. look() says what's in it and writes nothing; unpack() checks each file against the
// manifest and writes the chat as this host keeps one, into a folder of the host's that no conversation is in yet.
import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { open, ZipError, type ZipArchive } from "../../../web/zip/read.ts";
import { contextOf, linesOf, rolloutName, summaryOf } from "./context.ts";
import { checkManifest, type Event, eventOf, FILE_REF, known, LIMITS, line, type Manifest, Settle } from "./format.ts";

const dec = new TextDecoder();
export type Opened = { zip: ZipArchive; manifest: Manifest; bytes: number };
export async function openFile(path: string): Promise<Opened> {
  const st = statSync(path);
  if (!st.isFile()) throw new Error("that isn't a file");
  if (st.size > LIMITS.file) throw new Error(`the file is ${Math.round(st.size / 1e6)} MB: at most ${LIMITS.file / 1e6} MB can be read`);
  // (as it's needed, not read whole; Windows has no such reading)
  const bytes = st.size && process.platform !== "win32" ? Bun.mmap(path) : new Uint8Array(readFileSync(path));
  let zip: ZipArchive;
  try { zip = open(bytes, { accept: known, caps: { entries: LIMITS.entries, perEntry: (n) => (n === "manifest.json" ? LIMITS.manifest : LIMITS.one), total: LIMITS.unpacked }, required: ["manifest.json", "log.jsonl"] }); }
  catch (e) { throw new Error(e instanceof ZipError ? `it can't be read as an agent's file: ${e.message}` : (e as Error).message); }
  let x: unknown;
  try { x = JSON.parse(dec.decode(await zip.read("manifest.json"))); } catch { throw new Error("its manifest can't be read"); }
  const manifest = checkManifest(x), names = zip.entries.map((e) => e.name).filter((n) => n !== "manifest.json"), lacks = Object.keys(manifest.files).filter((n) => !zip.has(n)), odd = names.filter((n) => !Object.hasOwn(manifest.files, n));
  if (lacks.length || odd.length) throw new Error(`it isn't whole: ${lacks.length ? `${JSON.stringify(line(lacks[0], 80))} is missing` : `${JSON.stringify(line(odd[0], 80))} isn't one its manifest names`}`);
  return { zip, manifest, bytes: zip.entries.reduce((n, e) => n + e.size, 0) };
}
async function member(o: Opened, name: string): Promise<Uint8Array> {
  const b = await o.zip.read(name).catch((e) => { throw new Error(`${JSON.stringify(line(name, 80))} in it can't be read: ${e.message}`); }), want = o.manifest.files[name];
  if (b.length !== want.size || createHash("sha256").update(b).digest("hex") !== want.sha256) throw new Error(`${JSON.stringify(line(name, 80))} isn't what its manifest says: the file is damaged or was changed`);
  return b;
}
/** The events a host keeps, each at a time no later than now and never before the one before it. */
function* events(text: string, now: number, dropped: { n: number }): Generator<Event> {
  let t = 0;
  for (const x of linesOf(text)) { const e = eventOf(x); if (!e) { dropped.n++; continue; } e.t = t = Math.min(now, Math.max(t, e.t)); yield e; }
}

export type Look = { manifest: Manifest; bytes: number; messages: number; first: string; last: string; /** its context: how many messages, and whether it starts at a summary */ context: { messages: number; compacted: boolean } | null };
export async function look(o: Opened, now = Date.now()): Promise<Look> {
  let messages = 0, first = "", last = "";
  for (const e of events(dec.decode(await member(o, "log.jsonl")), now, { n: 0 })) if (e.method === "chat.message") { messages++; if (e.params.author === "person") { last = line(String(e.params.text).replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt) => `(a picture${alt ? `: ${alt}` : ""})`), 160); first ||= last; } }
  const c = `context/${o.manifest.agent.program}.jsonl`, x = o.zip.has(c) ? contextOf(o.manifest.agent.program, dec.decode(await member(o, c)), { id: "x", cwd: "/", now }) : null;
  return { manifest: o.manifest, bytes: o.bytes, messages, first, last, context: x && { messages: x.messages, compacted: x.compacted } };
}

const pad = (n: number) => String(n).padStart(12, "0"), CHUNK = 500;
/** Where it goes, as the host said (take.ts): `chat`: the folder to be the conversation's; `files`: the folder that will
 *  have what came with it (until then it's in <chat>/files): the one with what's attached to the chats here, as only
 *  that's shown in a message (web/agents/page/pictures.ts). */
export type Place = { conversation: string; session: string; chat: string; cwd: string; files: string; provider?: string; /** another person made it: their messages are never taken for this one's */ theirs?: boolean; /** its context isn't to be gone on with, only quoted */ quoted?: boolean };
export type Unpacked = { events: number; messages: number; dropped: number; files: number; context: boolean; /** where its agent last started afresh */ cleared?: number; /** the summary its context began with, where that is only quoted */ summary?: string };
export async function unpack(o: Opened, to: Place, now = Date.now()): Promise<Unpacked> {
  const put = (p: string, b: string | Uint8Array) => { mkdirSync(dirname(p), { recursive: true, mode: 0o700 }); writeFileSync(p, b, { flag: "wx", mode: 0o600 }); };
  // (each under a name nothing else there has: all of one chat's begin the same)
  const names = new Map<string, string>(), used = new Set<string>();
  for (const n of Object.keys(o.manifest.files)) if (n.startsWith("files/")) {
    const flat = n.slice(6).replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(-80), free = (i: number): string => { const s = `${to.conversation.slice(0, 6)}${i > 1 ? `-${i}` : ""}-${flat}`; return used.has(s) ? free(i + 1) : s; };
    const name = free(1); used.add(name); names.set(n, name); put(join(to.chat, "files", name), await member(o, n));
  }
  // (the log, numbered anew, in closed chunks: whole before the host opens it)
  const settle = new Settle(), dropped = { n: 0 }, refs = /agentfile:files\/([^\s)>"\]`]+)/g;
  const here = (_: string, rest: string) => { let p = rest; try { p = decodeURIComponent(rest); } catch {} const n = names.get("files/" + p); return n ? join(to.files, n) : `${FILE_REF}${rest}`; };
  let seq = 0, cleared: number | undefined, chunk: string[] = [];
  const close = () => { if (chunk.length) put(join(to.chat, "chunks", `${pad(seq - chunk.length + 1)}-${pad(seq)}.jsonl`), chunk.join("\n") + "\n"); chunk = []; };
  const add = (e: Event) => {
    const p = e.params as { text?: unknown }; if (typeof p.text === "string" && p.text.includes(FILE_REF)) p.text = p.text.replace(refs, here);
    chunk.push(JSON.stringify({ seq: ++seq, t: e.t, method: e.method, params: { ...e.params, conversation: to.conversation } })); if (chunk.length === CHUNK) close();
  };
  for (const e of events(dec.decode(await member(o, "log.jsonl")), now, dropped)) { settle.see(e); if (to.theirs && e.method === "chat.message") e.params.theirs = true; add(e); if (e.method === "chat.cleared") cleared = seq; }
  for (const e of settle.end()) add(e);
  close();
  const { program } = o.manifest.agent, c = `context/${program}.jsonl`;
  const x = o.zip.has(c) ? contextOf(program, dec.decode(await member(o, c)), { id: to.session, cwd: to.cwd, now, provider: to.provider }) : null;
  const summary = to.quoted && x ? summaryOf(x.text) : undefined;
  if (x && !to.quoted) { put(join(to.chat, "agent", program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl"), x.text); if (program === "codex") put(join(to.chat, "agent", "codex-rollout.rel"), rolloutName(to.session, now)); }
  return { events: seq, messages: settle.messages, dropped: dropped.n, files: names.size, context: !!x && !to.quoted, ...(cleared ? { cleared } : {}), ...(summary ? { summary } : {}) };
}
