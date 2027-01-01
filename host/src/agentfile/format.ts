// An agent as one file, name.sbagent.zip (or name.sbagent, as the first ones were): what's in it, and what of it a host takes. A zip:
//   manifest.json          what it is (Manifest below), with each other file's size and SHA-256
//   log.jsonl              the chat, a line per event as a host's log has them (chats/log.ts) without number or
//                          conversation: {t, method, params}
//   context/claude.jsonl   what the agent still had in its context (context.ts): the program's own session from its last
//   context/codex.jsonl    compaction on, only the messages, none of the instructions of where it ran
//   files/…                files that came with the chat; a text names one agentfile:files/…
//   transcript.md          the chat for people (not read here)
// Whoever wrote it, it's read as a stranger's: only the names above, each as its manifest says, only the events and fields
// below, within the limits. A later version is refused in words, never half read.
// (Nothing of Bun's here, nor in context.ts: a script that makes such a file elsewhere has them too.)
import { HANDLE_RE } from "../memory/read.ts";
import { Questions } from "../chats/questions.ts";

export const FORMAT = "sagebrush-agent", FORMAT_VERSION = 1;
export const LIMITS = { file: 2_000_000_000, entries: 60_000, unpacked: 4_000_000_000, one: 1_000_000_000, line: 8_000_000, manifest: 20_000_000 } as const;
/** how a text in the log names a file that came with it */
export const FILE_REF = "agentfile:files/";

/** The same, of the file `files/…`: nothing in it ends an address in Markdown, HTML or code. */
export const refOf = (name: string) => FILE_REF + encodeURIComponent(name.slice(6)).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);

export type Program = "claude" | "codex";
export type Manifest = {
  format: typeof FORMAT; version: number;
  /** when it was made, by what, and from where ("cocalc", "sagebrush"; the place's own name) */
  made: number; by: string; /** (`id`: which chat there, as a sum that says nothing of it: two files of one chat have the same) */ from: { kind: string; name?: string; id?: string };
  agent: { program: Program; title: string; name?: string; model?: string; effort?: string; project?: string };
  /** (messages: those to the agent, without its answers) */
  counts: { messages: number; events: number };
  /** what the maker left out, a sentence each, for the person */
  left_out: string[];
  files: Record<string, { size: number; sha256: string }>;
};

/** Text on one line, no control or invisible characters, not endless. */
export const line = (s: unknown, max = 200) => (typeof s === "string" ? s.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim().slice(0, max) : "");
const num = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0;
const OPT_RE = /^[A-Za-z0-9][A-Za-z0-9._:\/-]{0,63}$/;
export const NAME_BYTES = 200;
/** A name a file may have: what a zip may have (web/zip/read.ts), and no hidden file or folder (a .git or .claude would be
 *  read by programs as settings), nothing a command could take for an option, no part too long for a disk. */
export const fileName = (n: string) => n.startsWith("files/") && n.length <= 1000 && n.split("/").slice(1).every((s) => !!s && !/^[.\-~ ]|[ .]$|[\u0000-\u001f\u007f\\:*?"<>|]/.test(s) && new TextEncoder().encode(s).length <= NAME_BYTES);
export const known = (n: string) => ["manifest.json", "log.jsonl", "context/claude.jsonl", "context/codex.jsonl", "transcript.md"].includes(n) || fileName(n);

export function checkManifest(x: any): Manifest {
  const no = (what: string): never => { throw new Error(`its manifest has no usable ${what}`); };
  if (!x || typeof x !== "object" || x.format !== FORMAT) throw new Error("it isn't an agent's file (no manifest of one)");
  if (!num(x.version) || x.version < 1) no("version");
  if (x.version > FORMAT_VERSION) throw new Error(`a newer Sagebrush made it (version ${x.version} of the file; this one reads up to ${FORMAT_VERSION}): upgrade Sagebrush first`);
  const a = x.agent, files: Manifest["files"] = {};
  if (!a || !["claude", "codex"].includes(a.program)) no("agent (Claude Code or Codex)");
  if (!x.files || typeof x.files !== "object" || !x.files["log.jsonl"]) no("list of files");
  for (const [n, f] of Object.entries<any>(x.files)) { if (!known(n) || n === "manifest.json" || !num(f?.size) || !/^[0-9a-f]{64}$/.test(f?.sha256)) no(`file ${JSON.stringify(line(n, 80))}`); files[n] = { size: f.size, sha256: f.sha256 }; }
  const opt = (s: unknown) => (typeof s === "string" && OPT_RE.test(s) ? s : undefined), some = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined && v !== "")) as T;
  return {
    format: FORMAT, version: x.version, made: num(x.made) ? x.made : 0, by: line(x.by, 80), from: some({ kind: line(x.from?.kind, 20) || "elsewhere", name: typeof x.from?.name === "string" && x.from.name.length <= 80 && /^[\p{L}\p{Nd}._-]+(?: [\p{L}\p{Nd}._-]+)*$/u.test(x.from.name) ? x.from.name : undefined, id: /^[0-9a-f]{64}$/.test(x.from?.id) ? x.from.id as string : undefined }),
    agent: some({ program: a.program, title: line(a.title), name: typeof a.name === "string" && HANDLE_RE.test(a.name) ? a.name : undefined, model: opt(a.model), effort: opt(a.effort), project: line(a.project, 80) || undefined }),
    counts: { messages: num(x.counts?.messages) ? x.counts.messages : 0, events: num(x.counts?.events) ? x.counts.events : 0 },
    left_out: (Array.isArray(x.left_out) ? x.left_out : []).slice(0, 50).map((s: unknown) => line(s, 300)).filter(Boolean), files,
  };
}

export type Event = { t: number; method: string; params: Record<string, unknown> };
// (what of each event is kept, by its fields' types: no wake, command, account or anything that asks for something here;
//  no turn_usage, which this host never spent)
type Kind = "s" | "n" | "b" | "o" | "l";
const EVENTS: Record<string, Record<string, Kind>> = {
  "chat.message": { id: "s", author: "s", from: "s", text: "s", steer: "b", answers: "s", named: "s", turn_id: "s", theirs: "b" },
  "chat.receipt": { id: "s", state: "s", reason: "s", turn_id: "s" },
  "chat.notice": { text: "s" },
  "chat.cleared": {},
  "chat.back": { to: "s", at: "n" },
  // (its provider's filter had stopped it, and nobody had seen to that: only the person's words are given to it, there too)
  "chat.held": { turn: "s" },
  "chat.ask": { id: "s", text: "s", title: "s", options: "l", multiple: "b", turn_id: "s" },
  "chat.dismiss": { question: "s", by: "s", theirs: "b" },
  "turn.event": { turn_id: "s", agent: "s", event: "o", messages: "l" },
};
const TURN: Record<string, Record<string, Kind>> = {
  turn_started: { notTaken: "s" }, turn_info: { model: "s", effort: "s" }, message_revised: { message: "s", revision: "n" }, text_delta: { message: "s", revision: "n", text: "s" }, message_truncated: { message: "s", revision: "n" },
  thinking_delta: { text: "s" }, tool_call_started: { call: "s", tool: "s", name: "s", summary: "s", input: "s" },
  tool_call_finished: { call: "s", status: "s", summary: "s", duration_ms: "n", body: "s", body_cut: "b", diff: "o", picture: "o" }, turn_meta: { subject: "s", priority: "s" },
  turn_error: { code: "s", message: "s" }, turn_finished: { outcome: "s", refused: "b" },
};
const IS: Record<Kind, (v: unknown) => boolean> = { s: (v) => typeof v === "string", n: (v) => typeof v === "number" && Number.isFinite(v), b: (v) => typeof v === "boolean", o: (v) => !!v && typeof v === "object" && !Array.isArray(v), l: Array.isArray };
const pick = (o: Record<string, unknown>, k: Record<string, Kind>) => Object.fromEntries(Object.entries(k).filter(([f, is]) => IS[is](o[f])).map(([f]) => [f, o[f]]));
const ID = (v: unknown) => typeof v === "string" && v.length > 0 && v.length <= 200 && !/[\p{Cc}]/u.test(v);
/** One event as this host keeps it, or null: not one it knows, or without what it needs. */
export function eventOf(x: any): Event | null {
  const k = x && typeof x === "object" && Object.hasOwn(EVENTS, x.method) ? EVENTS[x.method] : null;
  if (!k || !IS.o(x.params) || !num(x.t)) return null;
  // (a line that names the person's sign-ins is for them on their own host, and in no file)
  if (x.method === "chat.notice" && x.params.signIns !== undefined) return null;
  const p = pick(x.params, k) as Record<string, any>, m = x.method;
  if (["id", "turn_id", "answers", "question"].some((f) => p[f] !== undefined && !ID(p[f]))) return null;
  if (m === "chat.message" && (!ID(p.id) || typeof p.text !== "string" || !["person", "agent", "host"].includes(p.author))) return null;
  if (m === "chat.receipt" && !ID(p.id) || m === "chat.notice" && typeof p.text !== "string" || m === "chat.ask" && typeof p.text !== "string") return null;
  // (a sensor's own run, which its chat's agent knows nothing of: that it is one, not what it was told)
  if (m === "chat.message" && p.author === "host" && x.params.fresh) p.fresh = true;
  if (p.from !== undefined && !HANDLE_RE.test(p.from)) delete p.from;
  if (p.options) p.options = p.options.filter((o: any) => typeof o?.label === "string").slice(0, 8).map((o: any) => pick(o, { label: "s", description: "s" }));
  if (m === "turn.event") {
    const ev = p.event, t = ev && Object.hasOwn(TURN, ev.type) ? TURN[ev.type] : null;
    if (!t || !ID(p.turn_id)) return null;
    p.event = { type: ev.type, ...pick(ev, t) };
    if (p.event.picture) { p.event.picture = pick(p.event.picture, { path: "s", w: "n", h: "n" }); if (!p.event.picture.path) delete p.event.picture; }
    if (p.event.diff) p.event.diff = pick(p.event.diff, { path: "s", before: "s", after: "s" });
    if (ev.type === "turn_finished" && !["completed", "interrupted", "error"].includes(ev.outcome)) p.event.outcome = "completed";
    if (ev.type === "turn_finished" && ev.kind === "filter") p.event.refused = true;
    if (p.messages) { if (ev.type === "turn_started") p.messages = p.messages.filter(ID); else delete p.messages; }
    if (!["claude", "codex", "open"].includes(p.agent)) delete p.agent;
  }
  return { t: x.t, method: m, params: p };
}

/** The chat as the person sees it (web/workspace/hostlink/host-chats.ts): a message they took back isn't in it, nor what was
 *  only for that one; one sent again stands where it went last; of a text the agent revised, only its last words, whole,
 *  where it began. Used where a file is made and again where one is read. `unsent`: the messages that never reached the
 *  agent; `fresh`: those that a sensor's own runs answered, and their turns. */
export function asSeen(all: Iterable<Event>): { events: Event[]; unsent: Map<string, "waiting" | "dropped">; fresh: Set<string> } {
  type Said = { i: number; e: Event; rev: number; text: string[]; cut: boolean };
  const l = [...all], gone = new Set<number>(), at = new Map<string, number[]>(), unsent = new Map<string, "waiting" | "dropped">, fresh = new Set<string>(), said = new Map<string, Said>(), thinks = new Map<string, string[]>(), thought = new Map<number, string[]>();
  const turns = new Map<string, { events: number[]; for: Set<string>; did: boolean }>(), turnOf = (id: string) => turns.get(id) ?? turns.set(id, { events: [], for: new Set(), did: false }).get(id)!;
  const drop = (id: string) => { for (const i of at.get(id) ?? []) gone.add(i); at.delete(id); unsent.delete(id); };
  l.forEach((e, i) => {
    const p = e.params as Record<string, any>, id = p.id as string;
    if (e.method === "chat.message") {
      drop(id); at.set(id, [i]);
      if (p.turn_id) turnOf(p.turn_id).for.add(id);
      if (p.fresh) { fresh.add(id); if (p.turn_id) fresh.add(p.turn_id); }
    } else if (e.method === "chat.receipt") {
      const its = at.get(id);
      if (!its) return void gone.add(i);
      its.push(i);
      if (p.state === "dropped" && p.reason === "withdrawn") drop(id);
      else if (p.state === "dropped") unsent.set(id, "dropped");
      // A host held for an update can export while messages still wait for their turn.
      else if (["queued", "held", "dispatching"].includes(p.state)) unsent.set(id, "waiting");
      else if (["started", "delivered", "possibly_delivered", "read"].includes(p.state)) unsent.delete(id);
    } else if (e.method === "turn.event") {
      const ev = p.event, t = turnOf(p.turn_id), key = `${p.turn_id}\n${ev.message}`, had = said.get(key), rev = Number(ev.revision) || 0;
      t.events.push(i);
      if (ev.type === "turn_started") for (const m of p.messages ?? []) { t.for.add(m); unsent.delete(m); if (fresh.has(m)) fresh.add(p.turn_id); }
      if (!["turn_started", "turn_info", "turn_finished", "turn_meta"].includes(ev.type)) t.did = true;
      if (ev.type === "thinking_delta") {
        // (its pieces as one, up to the next thing the turn does)
        const x = thinks.get(p.turn_id), words = ev.text ?? "";
        if (x) { x.push(words); gone.add(i); } else { const x = [words]; thinks.set(p.turn_id, x); thought.set(i, x); }
        return;
      }
      thinks.delete(p.turn_id);
      if (ev.type === "message_revised" || ev.type === "text_delta") {
        const words = ev.type === "text_delta" ? [ev.text ?? ""] : [];
        if (!had) said.set(key, { i, e, rev, text: words, cut: false });
        else { gone.add(i); if (ev.type === "message_revised" || rev > had.rev) Object.assign(had, { rev, text: words, cut: false }); else if (rev === had.rev) had.text.push(...words); }
      } else if (ev.type === "message_truncated") { gone.add(i); if (had) had.cut = true; }
    }
  });
  for (const t of turns.values()) if (!t.did && t.for.size && ![...t.for].some((m) => at.has(m))) for (const i of t.events) gone.add(i);
  const whole = new Map([...said.values()].map((s) => [s.i, s]));
  const events = l.flatMap((e, i): Event[] => {
    if (gone.has(i)) return [];
    const s = whole.get(i), th = thought.get(i);
    if (th) return [{ ...e, params: { ...e.params, event: { ...(e.params as any).event, text: th.join("") } } }];
    if (!s) return [e];
    const { message } = (e.params as any).event, say = (event: Record<string, unknown>): Event => ({ ...e, params: { ...e.params, event: { ...event, ...(message === undefined ? {} : { message }), revision: 1 } } });
    return s.text.join("") ? [say({ type: "message_revised" }), say({ type: "text_delta", text: s.text.join("") }), ...(s.cut ? [say({ type: "message_truncated" })] : [])] : [];
  });
  return { events, unsent, fresh };
}

/** What a log read elsewhere needs at its end, so that nothing in it waits or runs here: a turn that never ended is cut
 *  off, a message no turn is known to have had is not sent, a question still open is taken back. */
export class Settle {
  private ran = new Map<string, boolean>(); private own = new Map<string, string>(); private open = new Set<string>(); private unread = new Set<string>();
  private qs = new Questions(); private t = 0;
  messages = 0;
  see(e: Event) {
    const p = e.params as Record<string, any>, id = p.id as string;
    this.t = Math.max(this.t, e.t); this.qs.apply(e);
    if (e.method === "chat.message") { this.messages++; this.ran.set(id, false); if (p.turn_id) this.own.set(p.turn_id, id); }
    else if (e.method === "chat.receipt" && this.ran.has(id)) {
      if (["started", "delivered", "possibly_delivered"].includes(p.state)) this.ran.set(id, true); else if (["queued", "dispatching", "dropped"].includes(p.state)) this.ran.set(id, p.state === "dropped");
      if (p.state === "delivered") this.unread.add(id); else this.unread.delete(id);
    } else if (e.method === "turn.event") {
      const type = p.event.type;
      if (type === "turn_finished") this.open.delete(p.turn_id); else this.open.add(p.turn_id);
      for (const m of p.messages ?? []) if (this.ran.has(m)) this.ran.set(m, true);
      const m = this.own.get(p.turn_id); if (m !== undefined && type !== "turn_started" && type !== "turn_info") this.ran.set(m, true);
    }
  }
  /** the questions asked in it */
  get asked() { return this.qs.asked(); }
  end(): Event[] {
    const out: Event[] = [], add = (method: string, params: Record<string, unknown>) => { const e = { t: this.t, method, params }; this.qs.apply(e); out.push(e); };
    for (const turn_id of this.open) add("turn.event", { turn_id, event: { type: "turn_finished", outcome: "interrupted" } });
    for (const id of this.unread) add("chat.receipt", { id, state: "read" });
    for (const [id, ran] of this.ran) if (!ran) add("chat.receipt", { id, state: "dropped" });
    for (const q of this.qs.open()) add("chat.dismiss", { question: q.id, by: "agent" });
    return out;
  }
}
