// Reading an agent's file (format.ts), in a process of its own: a long chat's log and session are read whole, which the host
// itself never does for a file. look() says what's in it and writes nothing; unpack() checks each file against the
// manifest and writes the chat as this host keeps one, into a folder of the host's that no conversation is in yet.
import { createHash, randomUUID } from "node:crypto";
import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { open, ZipError, type ZipArchive } from "../../../web/zip/read.ts";
import { attachmentName } from "./attachment.ts";
import { contextOf, linesOf, rolloutName, summaryOf } from "./context.ts";
import { addText, noTexts } from "../xchat/texts.ts";
import { endOf } from "../xchat/xchat.ts";
import { asSeen, checkManifest, type Event, eventOf, FILE_REF, known, LIMITS, line, type Manifest, Settle } from "./format.ts";

const dec = new TextDecoder();
/** Where a text names a file that came with it. */
const REFS = /agentfile:files\/([^\s)>"'\]`]+)/g, plain = (rest: string) => { try { return decodeURIComponent(rest); } catch { return rest; } };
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
/** Text whose every line is whole: one that isn't was cut or changed as the file was made, and nothing is taken of it. */
async function lines(o: Opened, name: string): Promise<string> {
  const text = dec.decode(await member(o, name)); let n = 0, all = 0;
  for (const l of text.split("\n")) if (l.trim()) all++;
  for (const _ of linesOf(text)) n++;
  if (n !== all) throw new Error(`${JSON.stringify(name)} in it isn't whole: ${all - n} of its lines can't be read`);
  return text;
}
/** The events a host keeps, each at a time no later than now and never before the one before it. */
async function events(o: Opened, now: number): Promise<{ all: Event[]; dropped: number }> {
  let t = 0, n = 0, messages = 0; const all: Event[] = [], { counts } = o.manifest;
  for (const x of linesOf(await lines(o, "log.jsonl"))) { n++; if (x.method === "chat.message") messages++; const e = eventOf(x); if (!e) continue; e.t = t = Math.min(now, Math.max(t, e.t)); all.push(e); }
  if (n !== counts.events || messages !== counts.messages) throw new Error(`the chat in it isn't whole: ${messages} messages and ${n} events, and its manifest says ${counts.messages} and ${counts.events}`);
  return { all, dropped: n - all.length };
}

export type Look = { manifest: Manifest; bytes: number; messages: number; first: string; last: string; /** its context: how many messages, and whether it starts at a summary */ context: { messages: number; compacted: boolean } | null };
export async function look(o: Opened, now = Date.now()): Promise<Look> {
  // The log and session are checked as we read them below. Each read counts against the unpacked size.
  const c = `context/${o.manifest.agent.program}.jsonl`;
  for (const n of Object.keys(o.manifest.files)) if (n !== "log.jsonl" && n !== c) await member(o, n);
  let messages = 0, first = "", last = "";
  const { events: log, unsent } = asSeen((await events(o, now)).all);
  for (const { method, params } of log) {
    const event = params.event as { type?: string; text?: string } | undefined;
    if (method === "chat.message") {
      messages++;
      if (params.author !== "person" || unsent.has(params.id as string)) continue;
    } else if (method !== "turn.event" || event?.type !== "text_delta") continue;
    const text = method === "chat.message" ? params.text as string : event?.text;
    if (!text?.trim()) continue;
    last = line(text.replace(/!\[([^\]]*)\]\([^)]*\)/g, (_, alt) => `(a picture${alt ? `: ${alt}` : ""})`).replace(/`agentfile:files\/([^\s`]+)`/g, (_, f) => plain(f)).replace(REFS, (_, f) => plain(f)), 160);
    first ||= last;
  }
  const x = o.zip.has(c) ? contextOf(o.manifest.agent.program, await lines(o, c), { id: "x", cwd: "/", now }) : null;
  return { manifest: o.manifest, bytes: o.bytes, messages, first, last, context: x && { messages: x.messages, compacted: x.compacted } };
}

const pad = (n: number) => String(n).padStart(12, "0"), CHUNK = 500;
/** Where it goes, as the host said (take.ts): `chat`: the folder to be the conversation's; `files`: the folder that will
 *  have what came with it (until then it's in <chat>/files): the one with what's attached to the chats here, as only
 *  that's shown in a message (web/agents/page/pictures.ts). */
export type Place = { conversation: string; session: string; chat: string; cwd: string; files: string; provider?: string; /** another person made it: their messages are never taken for this one's */ theirs?: boolean; /** its context isn't to be gone on with, only quoted */ quoted?: boolean };
export type Unpacked = { /** it was held where it was made */ held?: true; events: number; messages: number; /** questions its agent asked */ asked: number; dropped: number; files: number; context: boolean; /** where its agent last started afresh */ cleared?: number; /** the summary its context began with, where that is only quoted */ summary?: string; /** the end of the chat, quoted (xchat.ts), for an agent that begins without that context */ end?: string };
export async function unpack(o: Opened, to: Place, known: readonly string[] = [], now = Date.now()): Promise<Unpacked> {
  // The host owns the staging folder. Make only its immediate children, so a cancelled
  // import cannot come back even if the host stopped between two writes.
  const put = (p: string, b: string | Uint8Array) => {
    const dir = dirname(p);
    if (!existsSync(dir)) mkdirSync(dir, { mode: 0o700 });
    const fd = openSync(p, "wx", 0o600);
    try { writeFileSync(fd, b); fsyncSync(fd); } finally { closeSync(fd); }
  };
  // (each under its own name, with a number where another file there has it)
  const names = new Map<string, string>(), used = new Set<string>();
  for (const n of Object.keys(o.manifest.files)) if (n.startsWith("files/")) {
    const name = attachmentName(n.slice(6), used, (f) => existsSync(join(to.files, f)));
    names.set(n, name); put(join(to.chat, "files", name), await member(o, n));
  }
  // (the log, numbered anew, in closed chunks: whole before the host opens it)
  const settle = new Settle(), { all, dropped } = await events(o, now), texts = noTexts();
  // The original host's delivery ids have no work to do here. Give each one a local id, including
  // every reference to it in the chat, before matching receipts and settling unfinished turns.
  const ids = new Map<string, string>();
  const local = (id: string) => {
    if (!id.startsWith("ap-")) return id;
    if (!ids.has(id)) ids.set(id, "file-" + randomUUID());
    return ids.get(id)!;
  };
  for (const { method, params } of all) {
    if (method === "chat.message" || method === "chat.receipt") params.id = local(params.id as string);
    if (Array.isArray(params.messages)) params.messages = params.messages.map(local);
  }
  // (a Markdown address with a space or a bracket in it has to stand in <>)
  const here = (match: string, rest: string, at: number, all: string, attached?: Set<string>) => {
    // Try the whole address first, including an older file's unescaped name. What follows a refOf
    // address belongs to the sentence (even a dot: attachmentName doesn't allow one at the end).
    let end = rest.length, n = names.get("files/" + plain(rest));
    if (!n) {
      end = /^[\w.~%-]*/.exec(rest)![0].replace(/\.+$/, "").length;
      if (end < rest.length) n = names.get("files/" + plain(rest.slice(0, end)));
    }
    if (!n) return match;
    const p = join(to.files, n);
    attached?.add(p);
    return (all[at - 1] === "(" && all[at - 2] === "]" && /[\s()]/.test(p) ? `<${p}>` : p) + rest.slice(end);
  };
  let seq = 0, held = false, cleared: number | undefined, chunk: string[] = [];
  const close = () => { if (chunk.length) put(join(to.chat, "chunks", `${pad(seq - chunk.length + 1)}-${pad(seq)}.jsonl`), chunk.join("\n") + "\n"); chunk = []; };
  const questions = new Map<string, string>();
  // Only record paths resolved from this file, after naming them here. eventOf drops any
  // list supplied by the file itself. Keep these with answers and incoming agent messages.
  const relocate = (p: { text?: unknown; attached?: string[] }, remember: boolean) => {
    if (typeof p.text !== "string" || !p.text.includes(FILE_REF)) return;
    const attached = remember ? new Set<string>() : undefined;
    p.text = p.text.replace(REFS, (m, rest, at, all) => here(m, rest, at, all, attached));
    if (attached?.size) p.attached = [...attached];
  };
  const add = (e: Event) => {
    relocate(e.params, e.method === "chat.message" && e.params.author === "agent");
    const ev = e.params.event as { type: string; text?: string; attached?: string[]; picture?: { path: string } } | undefined;
    if (ev) relocate(ev, ev.type === "text_delta");
    // (a picture it drew: only one that came with it)
    if (ev?.picture) { const p = ev.picture.path.replace(REFS, here); if (p !== ev.picture.path && !p.startsWith(FILE_REF)) ev.picture.path = p; else delete ev.picture; }
    const x = { seq: ++seq, t: e.t, method: e.method, params: { ...e.params, conversation: to.conversation } };
    // Questions are separate events. Keep them in the quotation too, so that an answer like “yes” makes sense.
    if (e.method === "chat.cleared") questions.clear();
    if (e.method === "chat.ask" && !texts.fresh.has(e.params.turn_id)) {
      if (typeof e.params.id === "string") questions.set(e.params.id, String(e.params.text));
      texts.texts.push({ seq, t: e.t, who: "the agent asked", text: String(e.params.text) });
    }
    const question = e.method === "chat.message" && typeof e.params.answers === "string" && questions.get(e.params.answers);
    addText(texts, question ? { ...x, params: { ...x.params, text: `${e.params.text}\n[In reply to “${question}”]` } } : x);
    chunk.push(JSON.stringify(x)); if (chunk.length === CHUNK) close();
  };
  // (each message says which turn it began, or the host would write that down for each one as it next starts: chats.ts open)
  const log = asSeen(all).events, began = new Set(log.map((e) => (e.method === "chat.receipt" && e.params.state === "started" ? `${e.params.id}\n${e.params.turn_id}` : ""))), own = new Map<unknown, unknown>();
  for (const e of log) {
    if (e.method === "chat.message" && (to.theirs || e.params.author !== "person") || e.method === "chat.dismiss" && to.theirs) e.params.theirs = true;
    if (e.method === "chat.held") held = true;
    settle.see(e);
    add(e);
    if (e.method === "chat.cleared") cleared = seq;
    if (e.method === "chat.message") own.set(e.params.id, e.params.turn_id ?? ""); else if (e.method === "chat.receipt" && e.params.state === "queued" && own.has(e.params.id)) own.set(e.params.id, "");
    if ((e.params.event as { type?: string })?.type === "turn_started") for (const id of (e.params.messages ?? []) as string[]) if (own.has(id) && own.get(id) !== e.params.turn_id && !began.has(`${id}\n${e.params.turn_id}`)) { const r = { t: e.t, method: "chat.receipt", params: { id, state: "started", turn_id: e.params.turn_id } }; settle.see(r); add(r); }
  }
  for (const e of settle.end()) add(e);
  close();
  const { program } = o.manifest.agent, c = `context/${program}.jsonl`;
  // The saved session uses the same names as the imported chat, even when the original files still exist.
  const raw = o.zip.has(c) ? await lines(o, c) : "";
  const refs = names.size && raw.includes(FILE_REF) ? (s: string) => s.replace(REFS, here) : undefined;
  const x = raw ? contextOf(program, raw, { id: to.session, cwd: to.cwd, now, provider: to.provider, refs }) : null;
  const summary = to.quoted && x ? summaryOf(x.text) : undefined;
  if (x && !to.quoted) { put(join(to.chat, "agent", program === "claude" ? "claude-transcript.jsonl" : "codex-rollout.jsonl"), x.text); if (program === "codex") put(join(to.chat, "agent", "codex-rollout.rel"), rolloutName(to.session, now)); }
  const context = !!x && !to.quoted, end = context ? "" : endOf(texts.texts, cleared ?? 0, 12, known);
  return { ...(held ? { held: true as const } : {}), events: seq, messages: settle.messages, asked: settle.asked, dropped, files: names.size, context, ...(end ? { end } : {}), ...(cleared ? { cleared } : {}), ...(summary ? { summary } : {}) };
}
