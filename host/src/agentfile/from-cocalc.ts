// An agent's file (format.ts) from a thread of a CoCalc chat, made where the chat is: in its CoCalc project.
//   sagebrush-host agent from-cocalc CHAT                  the chat's threads
//   sagebrush-host agent from-cocalc CHAT --thread ID      that one, as TITLE.sbagent.zip
// or, with nothing to install there, the same as one script for Node (cocalc-to-sagebrush.ts).
//   - The messages come from CoCalc's own `cocalc export chat`, run without pictures and without any token in its
//     environment: it needs only the chat's file here. Codex's context comes with it. Claude Code's doesn't, and is read
//     from the one session file whose id the thread names. No other file is opened: no sign-in, key or settings.
//   - Pictures are fetched here, and only from CoCalc's own address (COCALC_API_URL, or --site). The project's token goes to
//     COCALC_API_URL alone, no redirect is followed, and a link anywhere else stays a link.
//   - What looks like a key becomes [key], everywhere. What was left out is said, here and in the file.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, fstatSync, lstatSync, mkdtempSync, openSync, readdirSync, readFileSync, readSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, resolve } from "node:path";
import { cocalcBlob } from "../../../web/cocalc-blob.ts";
import { open } from "../../../web/zip/read.ts";
import { scrubCredentials } from "../secrets.ts";
import { contextForFile, contextOf, linesOf } from "./context.ts";
import { fileName, LIMITS, line, refOf, type Event, type Program } from "./format.ts";
import { AgentFile } from "./write.ts";

type Obj = Record<string, any>;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i, MB = 1_000_000, PICTURE = 50 * MB, PICTURES = 500 * MB;
export type Options = { chat: string; thread?: string; out?: string; name?: string; site?: string; pictures?: boolean; env?: Record<string, string | undefined>; home?: string; say?: (s: string) => void };

/** CoCalc's own export of the chat, read. Nothing of the environment that could be a secret goes to it: it needs none. */
async function exported(o: Options, env: Record<string, string | undefined>) {
  const dir = mkdtempSync(join(tmpdir(), "cocalc-to-sagebrush-")), out = join(dir, "chat.zip"), chat = resolve(o.chat);
  if (!existsSync(chat)) throw new Error(`there's no ${o.chat}`);
  try {
    const clean = Object.fromEntries(Object.entries(env).filter(([k]) => !/TOKEN|SECRET|PASSWORD|BEARER|COOKIE|_KEY|CREDENTIAL|_AUTH/i.test(k)));
    try { execFileSync("cocalc", ["export", "chat", chat, "--out", out, ...(o.thread ? ["--scope", "current-thread", "--thread-id", o.thread, "--include-codex-context"] : ["--scope", "all-threads"])], { env: clean as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"], maxBuffer: 50 * MB }); }
    catch (e: any) { throw new Error(e?.code === "ENOENT" ? "there's no cocalc command here: run this inside the chat's CoCalc project" : `cocalc export chat didn't work: ${line(String(e?.stderr || e?.message), 400)}`); }
    const zip = open(new Uint8Array(readFileSync(out)), { accept: () => true, directories: true, caps: { entries: 100_000, perEntry: LIMITS.one, total: LIMITS.unpacked } });
    const root = zip.entries.find((e) => /^[^/]+\/manifest\.json$/.test(e.name))?.name.split("/")[0] ?? "", dec = new TextDecoder();
    const text = async (n: string) => (zip.has(`${root}/${n}`) ? dec.decode(await zip.read(`${root}/${n}`)) : null);
    const m = JSON.parse((await text("manifest.json")) ?? "null");
    if (m?.format !== "cocalc-export" || m.kind !== "chat" || m.version !== 1) throw new Error(`this CoCalc exports chats in a way this doesn't know (${line(`${m?.format} ${m?.kind} ${m?.version}`, 60)}): get a newer version of this`);
    return { text, threads: JSON.parse((await text("threads/index.json")) ?? "[]") as Obj[] };
  } finally { rmSync(dir, { recursive: true, force: true }); }
}

/** Claude Code's session with that id: its own file name, in the folders where CoCalc has Claude Code keep them; the newest. */
export function claudeSession(id: string, home: string): string | null {
  if (!UUID.test(id)) return null;
  const sub = (d: string) => { try { return readdirSync(d, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => join(d, e.name)); } catch { return []; } };
  const dirs = [...sub(join(home, ".claude/projects")), ...sub(join(home, ".local/share/cocalc/claude-sessions")).flatMap(sub).flatMap(sub)], found: { f: string; at: number }[] = [];
  for (const d of dirs) { const f = join(d, `${id}.jsonl`); try { const s = lstatSync(f); if (s.isFile()) found.push({ f, at: s.mtimeMs }); } catch {} }
  return found.sort((a, b) => b.at - a.at)[0]?.f ?? null;
}

/** The end of a Claude Code session, whole lines only, that has its last compaction and the messages that one kept: a
 *  session of months can be longer than a string can be, and only that end is still in the agent's context. A shorter one
 *  whole. Null: no compaction within the last of `ends`. */
export function sessionEnd(file: string, ends: readonly number[] = [32 * MB, 128 * MB, 400 * MB]): string | null {
  const fd = openSync(file, "r");
  try {
    const { size } = fstatSync(fd);
    for (const n of ends) {
      const b = Buffer.allocUnsafe(Math.min(n, size)); let at = 0;
      for (let k; at < b.length && (k = readSync(fd, b, at, b.length - at, size - b.length + at)) > 0;) at += k;
      const text = b.toString("utf8", size > n ? b.indexOf(10) + 1 : 0, at);
      if (size <= n) return text;
      for (let to = text.length; to > 0;) {
        const i = text.lastIndexOf('"compact_boundary"', to - 1); if (i < 0) break;
        const from = text.lastIndexOf("\n", i) + 1, end = text.indexOf("\n", i), [l] = linesOf(text.slice(from, end < 0 ? undefined : end)); to = from;
        // (the words may stand in a message too: only the program's own line counts)
        if (l?.type !== "system" || l.subtype !== "compact_boundary" || l.isSidechain === true) continue;
        const kept = [...JSON.stringify(l.compactMetadata ?? null).matchAll(/"([0-9a-f-]{36})"/gi)].map((m) => m[1]);
        if (n === ends.at(-1) || kept.every((u) => text.includes(`"uuid":"${u}"`))) return text;
        break;
      }
    }
    return null;
  } finally { closeSync(fd); }
}

/** What a text's pictures and attachments on CoCalc are: where each stands, and its address there. (A link elsewhere, which
 *  may only look like one, isn't among them.) */
// Parentheses and apostrophes are ordinary characters in the name. The query ends before
// a Markdown closing parenthesis or an HTML quote. Check the name and id as the page does.
const BLOB = /(?:https?:\/\/[^\s"'()<>\]\\/]+|(?<![\w.~%/:@?=&#-]))\/blobs\/[^\s"<>\]\\/?#]+\?uuid=[\w-]+(?:&[^\s"'()<>\]\\]+)?/g;
export function blobsIn(text: string, site: URL | null): { ref: string; url: URL }[] {
  const out = new Map<string, { ref: string; url: URL }>();
  for (const [ref] of text.matchAll(BLOB)) {
    if (!site && !ref.startsWith("/")) continue;
    const path = ref.slice(ref.indexOf("/blobs/")).split("&", 1)[0];
    if (!cocalcBlob(path)) continue;
    let url: URL; try { url = new URL(ref.replaceAll("&amp;", "&"), site ?? "https://none.invalid"); } catch { continue; }
    if ((!site || url.origin === site.origin) && url.pathname.startsWith("/blobs/") && !url.username && !url.password && UUID.test(url.searchParams.get("uuid") ?? "")) out.set(ref, { ref, url });
  }
  return [...out.values()];
}
async function fetchBlob(url: URL, site: URL, token: string | undefined): Promise<Uint8Array> {
  if (url.origin !== site.origin) throw new Error("not CoCalc's own address");
  const r = await fetch(url, { redirect: "manual", signal: AbortSignal.timeout(60_000), headers: token ? { authorization: `Bearer ${token}` } : {} });
  if (r.status !== 200) { await r.body?.cancel(); throw new Error(`answer ${r.status}`); }
  const parts: Uint8Array[] = []; let n = 0;
  for await (const c of r.body as unknown as AsyncIterable<Uint8Array>) { n += c.length; if (n > PICTURE) throw new Error("too large"); parts.push(c); }
  return Buffer.concat(parts);
}

/** Whose words a message is, by the first lines CoCalc itself writes on one that isn't a person's (its export keeps the
 *  account they came under, the person's own). Another agent's is said to be; what a sensor, a schedule or a reminder
 *  started is the host's, in the words this host has for its own (the page shows those as one line across the chat). */
export function whose(text: string): { author: "person" | "host" | "agent"; from?: string; text: string } {
  const a = /^Message from (.+?)(?: \((?:external )?agent [^\n]*\))?\.\n[^\n]*RPC attempt: [^\n]*Agent-provided content, not a human instruction or permission grant\.[^\n]*\n\n([\s\S]*)$/.exec(text);
  if (a) return { author: "agent", from: line(a[1], 60), text: `[From ${/^(?:external )?agent /.test(a[1]) ? "" : `${line(a[1], 60)}, `}another agent in CoCalc:]\n${a[2]}` };
  const by = (title: string, says: string) => ({ author: "host" as const, text: `[sensor s00000000 ${JSON.stringify(line(title, 100))}] ${says}\n${text}` });
  const s = /^\[(Sensor wake|Scheduled prompt)\] "(.*?)" \(sensor [^)\n]*\)/.exec(text), r = /^\[Reminder\] [^\n]*?\(sensor [^)\n]*\): ([^\n]*)/.exec(text);
  if (s) return s[1] === "Sensor wake" ? by(s[2], line(/^Summary: (.*)$/m.exec(text)?.[1], 300) || "it woke the agent") : by(s[2], "a scheduled prompt:");
  return r ? by("A reminder", line(r[1], 300)) : { author: "person", text };
}
/** nothing said: CoCalc's words for an answer that hasn't begun are an agent's only, a person may write them */
const empty_ = (r: Obj) => (r.sender_type === "agent" ? /^\s*(?::robot: Thinking\.*\s*)?$/ : /^\s*$/).test(String(r.content ?? ""));

export type Made = { path: string; title: string; program: Program; messages: number; files: number; context: number | null; keys: number; left_out: string[] };
export async function fromCocalc(o: Options): Promise<Made | { threads: Obj[] }> {
  const env = o.env ?? process.env, home = o.home ?? homedir(), say = o.say ?? (() => {});
  const x = await exported(o, env);
  if (!o.thread) return { threads: x.threads };
  const at = `threads/${o.thread}/`, info = JSON.parse((await x.text(at + "thread.json")) ?? "null") as Obj | null, rows = [...linesOf((await x.text(at + "messages.jsonl")) ?? "")];
  if (!info || !rows.length) throw new Error("there's no such thread in this chat, or it has no messages");
  const agents = new Set(rows.filter((r) => r.sender_type === "agent").map((r) => String(r.sender_id))), session = line(rows.findLast((r) => r.acp_thread_id)?.acp_thread_id ?? "", 100);
  const rollout = await x.text(at + "codex/session.jsonl"), theirs = claudeSession(session, home);
  // (CoCalc's name for Claude Code's answers; Codex's are under its model's name)
  const claude = rows.findLast((r) => r.sender_type === "agent")?.sender_id === "acp-harness" || theirs || /^claude/.test(String(info.agent_model));
  const program: Program | null = claude ? "claude" : rollout || info.acp_config || agents.has("openai-codex-agent") ? "codex" : null;
  if (!program) throw new Error("this thread's agent is neither Claude Code nor Codex: a Sagebrush host can't go on with it");

  const left: string[] = [], counts = { keys: 0, lost: 0 };
  const mask = (s: string) => { const t = scrubCredentials(s); if (t !== s) counts.keys += Math.max(1, t.split("[key]").length - s.split("[key]").length); return t; };
  const title = mask(line(info.title)) || "An agent from CoCalc";
  const file = resolve(o.out ?? `${title.replace(/[^\p{L}\p{N}_]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 60) || "agent"}.sbagent.zip`);
  if (existsSync(file)) throw new Error(`there's a ${basename(file)} already: --out names another`);
  const address = (s: string | undefined) => { try { const u = new URL(s ?? ""); return /^https?:$/.test(u.protocol) ? u : null; } catch { return null; } };
  const own = address(env.COCALC_API_URL)?.origin, site = address(o.site ?? env.COCALC_API_URL);
  if (o.site && !site) throw new Error("--site: CoCalc's address, as https://…");

  const f = new AgentFile(file);
  try {
    // ---- the pictures, each once
    const names = new Map<string, string | null>(); let bytes = 0;
    const picture = async (url: URL): Promise<string | null> => {
      const id = url.searchParams.get("uuid")!.toLowerCase(), had = names.get(id);
      if (had !== undefined) return had;
      let name: string | null = null;
      try {
        if (o.pictures === false) throw new Error("not asked for");
        if (!site) throw new Error("no CoCalc address: use --site");
        if (bytes >= PICTURES) throw new Error("too many");
        const b = await fetchBlob(url, site, site.origin === own ? env.COCALC_BEARER_TOKEN : undefined); bytes += b.length;
        let base = "picture"; try { base = decodeURIComponent(basename(url.pathname)); } catch {}
        name = `files/${id.slice(0, 8)}-${base.replace(/[^\p{L}\p{N}._-]+/gu, "-").slice(-80)}`; if (!fileName(name)) name = `files/${id.slice(0, 8)}-picture`;
        f.add(name, b); say(`  ${name} (${Math.max(1, Math.round(b.length / 1000))} kB)`);
      } catch (e) { counts.lost++; name = null; if (o.pictures !== false) say(`  a picture didn't come: ${line((e as Error).message, 100)}`); }
      names.set(id, name);
      return name;
    };
    // HTML allows line breaks throughout a quoted base64 address. Stop at the matching quote.
    const withoutInline = (s: string) => o.pictures === false ? s
      .replace(/(["'])data:image\/[^,\s"'<>]+;base64,[a-z0-9+/=\s]*\1/gi, "$1[picture omitted]$1")
      .replace(/data:image\/[^,\s]+,[^\s)"'<>]+/gi, "[picture omitted]") : s;
    const words = async (s: unknown) => {
      const t = mask(withoutInline(typeof s === "string" ? s : ""));
      const to = new Map<string, string>();
      for (const { ref, url } of blobsIn(t, site)) { const n = await picture(url); if (n) to.set(ref, refOf(n)); }
      // (each where it stands: the same words within a longer link are another's)
      return t.replace(BLOB, (ref) => to.get(ref) ?? ref);
    };
    // ---- the chat: a person's message, and each answer a turn of its own that names what it's for
    const owner = info.created_by ?? rows.find((r) => r.sender_type === "user")?.sender_id, log: Event[] = []; let waiting: string[] = [], messages = 0, others = 0, empty = 0;
    // (in the order of their times, as CoCalc shows them; one without a time stands with the one before it)
    const when = new Map<Obj, number>(); let before = 0; for (const r of rows) when.set(r, (before = Date.parse(r.timestamp) || before));
    rows.sort((a, b) => when.get(a)! - when.get(b)!);
    const at_ = (r: Obj) => when.get(r)!, idOf = (r: Obj, i: number) => line(r.message_id, 100) || `m${i}`;
    const message = async (r: Obj, i: number, more: Obj = {}) => {
      const id = idOf(r, i), w = whose(await words(r.content)), else_ = w.author === "person" && r.sender_id !== owner; messages++; if (else_) others++;
      log.push({ t: at_(r), method: "chat.message", params: { id, ...w, text: else_ ? `[Written by another person in the CoCalc chat, ${line(r.sender_label, 40) || "unnamed"}:]\n${w.text}` : w.text, ...more } });
      return id;
    };
    // (what was written while it answered went into that turn, whatever stands between: the last answer begun before it.
    //  A turn's end stands before the next one's start, as two never run at once here)
    const turns = rows.flatMap((r, i) => (r.sender_type === "agent" && !empty_(r) ? [{ id: `t-${idOf(r, i)}`, from: at_(r), to: Math.max(at_(r), Date.parse(r.edited_at) || 0), i }] : []));
    turns.forEach((x, k) => { x.to = Math.min(x.to, turns[k + 1]?.from ?? Infinity); });
    for (const [i, r] of rows.entries()) {
      const t = at_(r), id = idOf(r, i);
      if (empty_(r)) { empty++; continue; }
      if (r.sender_type === "user") {
        const into = turns.findLast((x) => x.i < i && x.from <= t && t < x.to);
        if (!into) { waiting.push(await message(r, i)); continue; }
        const mid = await message(r, i, { steer: true, turn_id: into.id });
        for (const state of ["delivered", "read"]) log.push({ t, method: "chat.receipt", params: { id: mid, state, turn_id: into.id } });
        continue;
      }
      if (r.sender_type !== "agent") { log.push({ t, method: "chat.notice", params: { text: await words(r.content) } }); continue; }
      const its = turns.find((x) => x.i === i)!, turn = (at: number, event: Obj, more: Obj = {}) => log.push({ t: at, method: "turn.event", params: { turn_id: its.id, agent: program, event, ...more } });
      const text = await words(r.content);
      turn(t, { type: "turn_started" }, { messages: waiting }); waiting = [];
      turn(t, { type: "message_revised", message: id, revision: 1 }); turn(t, { type: "text_delta", message: id, revision: 1, text });
      turn(its.to, { type: "turn_finished", outcome: r.generating ? "interrupted" : "completed" });
    }
    log.sort((a, b) => a.t - b.t);
    f.add("log.jsonl", log.map((e) => JSON.stringify(e)).join("\n") + "\n");
    const md = await x.text(at + "transcript.md"); if (md) f.add("transcript.md", mask(withoutInline(md)));

    // ---- its context: made ready here, so that nothing of the old place's instructions is in the file at all
    const raw = program === "codex" ? rollout : theirs && sessionEnd(theirs);
    const sessionContext = raw ? contextOf(program, raw, { id: "00000000-0000-4000-8000-000000000000", cwd: "/", now: Date.now() }) : null;
    // An image can be a whole message, a tool result, or part of Codex's replacement history.
    // Keep the surrounding messages and their parent links intact, even for a picture alone.
    if (sessionContext && o.pictures === false) {
      let omitted = false;
      const strip = (_: string, v: unknown) => {
        if (v && typeof v === "object" && "type" in v && (v.type === "image" && "source" in v || v.type === "input_image" && "image_url" in v)) {
          omitted = true;
          return { type: v.type === "image" ? "text" : "input_text", text: "[picture omitted]" };
        }
        return v;
      };
      sessionContext.text = Array.from(linesOf(sessionContext.text), (l) => JSON.stringify(l, strip)).join("\n") + "\n";
      if (omitted) left.push("Pictures in the agent's context, as requested");
    }
    const c = sessionContext && contextForFile(program, sessionContext, false, (s) => mask(withoutInline(s)), (s) => s);
    if (c) f.add(`context/${program}.jsonl`, c.text);
    else if (sessionContext) left.push("No message remained after removing signed blocks that contained a possible key");
    else left.push(`What the agent had in its context: ${session ? "its session isn't in this project" : "the chat names no session"}. The new agent gets the end of the chat instead`);
    if (c?.compacted) left.push("What the agent did before its last summary, but for the chat's own messages: it doesn't have that here either");
    left.push("Tool calls and thinking as the chat showed them: CoCalc's export hasn't them");
    if (counts.lost) left.push(`${counts.lost} ${counts.lost === 1 ? "picture or attachment that wasn't" : "pictures or attachments that weren't"} fetched${site ? "" : " (CoCalc's address isn't known here: --site names it)"}`);
    const away = new Set(rows.flatMap((r) => [...String(r.content ?? "").matchAll(/!\[[^\]]*\]\((https?:\/\/[^\s)]+)|<img[^>]+src="(https?:\/\/[^"]+)"/g)].map((m) => m[1] ?? m[2])).filter((u) => { try { return !site || new URL(u).origin !== site.origin; } catch { return false; } }));
    if (away.size) left.push(`${away.size} ${away.size === 1 ? "picture" : "pictures"} from other sites: still links to them`);
    if (empty) left.push(`${empty} empty ${empty === 1 ? "message" : "messages"}`);
    if (others) left.push(`Who wrote ${others === 1 ? "one message" : `${others} messages`}: by other people in the chat, marked in the text as theirs`);
    if (counts.keys) left.push(`What looks like a key, in ${counts.keys} ${counts.keys === 1 ? "place" : "places"}: it says [key] there now unless the whole signed block was left out. A password in ordinary words can't be recognised: look for those yourself`);
    left.push("Sensors, watches and schedules, networks, notes, approvals, running commands and the project's files: ask the old agent for a list, and copy what the new one needs", "Sign-ins, keys and tokens: none was read");
    // (a thread can name a model of another program's, from before its agent was changed: then the one it last answered with)
    const CLAUDES = /^(?:claude-|opus|sonnet|haiku|fable)/, named = typeof info.agent_model === "string" ? info.agent_model : undefined;
    const answered = () => [...linesOf(c?.text ?? "")].findLast((l) => l.type === "assistant" && CLAUDES.test(String(l.message?.model)))?.message.model as string | undefined;
    const model = program !== "claude" || CLAUDES.test(named ?? "") ? named : answered();
    f.finish({ made: Date.now(), by: "cocalc-to-sagebrush 1", from: { kind: "cocalc", name: line(basename(o.chat), 80), id: createHash("sha256").update(`cocalc thread ${o.thread}`).digest("hex") }, agent: { program, title, ...(o.name ? { name: line(o.name, 40).replace(/^@/, "") } : {}), ...(model ? { model } : {}) }, counts: { messages, events: log.length }, left_out: left });
    return { path: file, title, program, messages, files: [...names.values()].filter(Boolean).length, context: c?.messages ?? null, keys: counts.keys, left_out: left };
  } catch (e) { f.abort(); throw e; }
}

const HELP = "from-cocalc CHAT [--thread ID] [--name NAME] [--out FILE] [--site URL] [--no-pictures]";
export async function fromCocalcCli(argv: string[]): Promise<void> {
  const got: Record<string, string> = {}, rest: string[] = [];
  for (let i = 0; i < argv.length; i++) { const a = argv[i]; if (["--thread", "--name", "--out", "--site"].includes(a)) { if (argv[++i] === undefined) throw new Error(`${a} needs a value`); got[a.slice(2)] = argv[i]; } else if (a === "--no-pictures") got.no = "1"; else rest.push(a); }
  if (rest.length !== 1 || rest[0].startsWith("-")) throw new Error(HELP);
  const r = await fromCocalc({ chat: rest[0], ...got, pictures: !got.no, say: (s) => console.log(s) });
  if ("threads" in r) { console.log(r.threads.map((t) => `${line(t.thread_id, 40)}  ${String(t.message_count).padStart(6)} messages  ${line(t.last_message_at, 10)}  ${line(t.title, 80)}${t.archived ? " (archived)" : ""}`).join("\n") || "No thread in it."); console.log("\nOne of them, as a file: the same with --thread and its id."); return; }
  const many = (n: number, one: string, more: string) => `${n} ${n === 1 ? one : more}`;
  console.log(`\n${r.path}\n"${r.title}" (${r.program === "claude" ? "Claude Code" : "Codex"}): ${many(r.messages, "message", "messages")} to the agent, with its answers, ${many(r.files, "picture or attachment", "pictures or attachments")}, ${r.context === null ? "no context" : `${many(r.context, "message", "messages")} of its context`}.\nLeft out:\n${r.left_out.map((s) => `  - ${s}`).join("\n")}\n\nThe file holds the whole chat, readable by anyone who has it. On the computer with your Sagebrush host:\n  sagebrush-host agent import ${/^[\w.-]+$/.test(basename(r.path)) ? basename(r.path) : JSON.stringify(basename(r.path))}`);
}
