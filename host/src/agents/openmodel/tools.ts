// An open model's tools on this host. Claude Code and Codex bring their own (read, edit, run); an open model has
// these, plus the host's own tools for agents (tools/table.ts: ask_person and the rest), called in this process for
// its conversation, as an agent's MCP server would call them.
//
// The isolation profile is said plainly (docs/openmodels.md). An open model is strict unless the person turned run on
// for it (models.ts `run`); a host may refuse run to all of them (--open-models-strict).
//   - run on, on a shared host (profile 1): the tools act as this host's user, as Claude Code's and Codex's do: any
//     file the user can read or write, and run runs bash in the working folder. An agent on a shared host is as
//     trusted as the person's own shell. The FILE tools never reach the host's own folder, and the keys and the host's
//     own secrets are kept out of run's environment and scrubbed from what the model is shown; but run is bash as the
//     same user: it CAN read the host's folder (its keys, the stored model keys) and send them anywhere, past any
//     scrubbing (base64 is enough). Scrubbing only stops accidental display; it is not a boundary.
//   - strict (the default): the file tools work inside the working folder only (no "..", no link out of it, no
//     dotfiles), and there's no run. Strict mode (or separate users, later) is the boundary.
// A notebook (.ipynb) is read and written as MyST Markdown text (notebook-text.ts), never its JSON: LaTeX in a
// Markdown string inside the notebook's JSON inside a tool call's JSON is two levels of escaping, which models get wrong.
import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, writeSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { homedir, tmpdir } from "node:os";
import { createHash } from "node:crypto";
import type { ToolTable } from "../../tools/table.ts";
import { regularBytes } from "../../files/regular.ts";
import { noMemory, placeFor } from "../../share.ts";
import { wasKilled } from "../tools.ts";
import { agentEnv } from "../turn.ts";
import { editKeepsCells, looksLikeJson, notebookFromText, notebookText, readOnlyRanges, roundTrips } from "./notebook-text.ts";
import type { ToolOut, ToolSpec, Tools } from "./pi.ts";
import { errText } from "./words.ts";

const S = { type: "string" }, I = { type: "integer" };
export const FILE_TOOLS: ToolSpec[] = [
  { name: "ls", args: { path: S }, required: [], doc: "a folder's entries (default: your working folder)" },
  { name: "read", args: { path: S, offset: I, limit: I }, required: ["path"], doc: "a file's text with line numbers, and its revision (sha256:…); offset and limit are lines. A notebook (.ipynb) is given as Markdown with ```{code-cell} fences" },
  { name: "write", args: { path: S, content: S, expected_revision: S }, required: ["path", "content"], doc: "a whole file: a new one, or (with expected_revision, the one read gave) a replacement. A notebook (.ipynb): its Markdown form as read gives it, never .ipynb JSON" },
  { name: "edit", args: { path: S, old_string: S, new_string: S, expected_revision: S }, required: ["path", "old_string", "new_string"], doc: "change part of a file: old_string (exact, once in the file) replaced by new_string. In a notebook, in its Markdown form" },
];
export const RUN_TOOL: ToolSpec = { name: "run", args: { command: S, seconds: { type: "number" } }, required: ["command"], doc: "run a bash command in your working folder, as this host's user: its output and exit code. There's no time limit: give seconds for one of your own when a command may not end, and start a server in the background (&, its output to a file). You see a long output's beginning and end; the whole is kept in a file" };

/** The most of an answer the model reads (characters), where its context isn't known: a run's output and what one read shows
 *  fit under it, their notes too. */
export const ANSWER = 10_000;
/** The most of a run's output kept in a file. */
export const KEPT_MAX = 64 * 1024 * 1024;
export const FILE_MAX = 64 * 1024 * 1024, NOTEBOOK_MAX = 16 * 1024 * 1024, WRITE_MAX = 1024 * 1024;
const revOf = (b: Buffer | string) => `sha256:${createHash("sha256").update(b).digest("hex").slice(0, 16)}`;

/** A path's real form: the deepest part that exists, its real path (a link anywhere on the way followed), the rest. */
function realOf(abs: string): string {
  let probe = abs, rest = "";
  while (!existsSync(probe)) { const up = dirname(probe); if (up === probe) break; rest = join(probe.slice(up.length + 1), rest); probe = up; }
  return join(realpathSync(probe), rest);
}
const inside = (root: string, p: string) => { const rel = relative(root, p); return rel === "" || !(rel.startsWith("..") || isAbsolute(rel)); };

/** A path as the model gave it, as an absolute one: no link followed, nothing refused yet (pathFor does). */
export function absOf(raw: unknown, cwd: string): string {
  if (typeof raw !== "string" || !raw.trim() || raw.length > 4096 || raw.includes("\0")) throw new Error("path: a file's path");
  let p = raw.trim();
  if (p === "~" || p.startsWith("~/")) p = join(homedir(), p.slice(1));
  return isAbsolute(p) ? resolve(p) : resolve(cwd, p);
}

/** A path as the model gave it, resolved: "~/x" in the user's home, a relative one in the working folder. The host's
 *  own folder (its keys, devices and conversations) is refused to these file tools in every mode (run, on a shared
 *  host, is not bound by this: see the top of this file). In strict mode: only inside the working
 *  folder (its real path: a link out of it is refused), and nothing in it whose name starts with "." (a .bashrc,
 *  .git/hooks, .ssh: what other programs run or trust). */
export function pathFor(raw: unknown, cwd: string, strict: boolean, hostDir?: string): string {
  const abs = absOf(raw, cwd);
  const real = realOf(abs);
  if (hostDir && (inside(resolve(hostDir), abs) || (existsSync(hostDir) && inside(realpathSync(hostDir), real)))) throw new Error("that is the agent host's own folder: not for its agents' tools");
  if (!strict) return abs;
  const root = realpathSync(cwd);
  if (!inside(root, real)) throw new Error("strict mode: only files in the working folder");
  if (relative(root, real).split(sep).some((part) => part.startsWith("."))) throw new Error("strict mode: no file or folder whose name starts with \".\"");
  return real;
}

export type OpenToolsOptions = {
  cwd: string;
  strict: () => boolean;
  /** the conversation (what it's told of a host tool can depend on it) */
  chat?: string;
  /** the host's tools for agents, called for this conversation */
  table?: ToolTable;
  /** the reaches this model is allowed (the tags of tools/table.ts `uses` it may get: "gh", "chats", "run"); a host tool
   *  is offered only if every one of its tags is here (an unknown tag never is). Default: none, so only the host tools
   *  that reach nothing beyond the conversation. */
  allow?: ReadonlySet<string>;
  /** every secret to keep out of run's environment and of what the model is shown */
  secrets: () => string[];
  /** a command's process started, or ended (the host keeps which run: agents/left.ts) */
  onProcess?: (pid: number | undefined, runs: boolean) => void;
  /** the most of an answer the model reads, in characters (pi.ts resultMax); unset: ANSWER */
  answer?: number;
  /** how a kept output is written (tests: a full disk) */
  writes?: typeof writeSync;
  /** the host's own folder: never reached by the file tools (run, on a shared host, can) */
  hostDir?: string;
};

/** The tools an open model is told of, for one conversation. */
export function toolSpecs(o: OpenToolsOptions): ToolSpec[] {
  const allow = o.allow ?? new Set<string>();
  // (a tool that doesn't say what it reaches (no `uses`) is never offered: a forgotten tag fails closed)
  const host = (o.table?.withUses(o.chat) ?? []).filter((t) => t.uses !== null && t.uses.every((u) => allow.has(u))).map((t) => {
    const s = t.inputSchema as { properties?: Record<string, unknown>; required?: string[] };
    return { name: t.name, args: s.properties ?? {}, required: s.required ?? [], doc: t.description };
  });
  return [...FILE_TOOLS, ...(o.strict() ? [] : [RUN_TOOL]), ...host.filter((h) => !FILE_TOOLS.some((f) => f.name === h.name) && h.name !== "run")];
}

/** The tools for `chat`. Every call answers (a failure is a result the model reads), never a throw. */
export function openTools(chat: string, o: OpenToolsOptions): Tools {
  const names = () => new Set(toolSpecs(o).map((t) => t.name));
  return {
    async call(name, args, signal): Promise<ToolOut> {
      if (!names().has(name)) return { text: `There is no tool ${String(name).slice(0, 64)} here${name === "run" && o.strict() ? " (strict mode: no commands)" : ""}.`, isError: true };
      try {
        switch (name) {
          case "ls": return ls(pathFor(args.path ?? ".", o.cwd, o.strict(), o.hostDir));
          case "read": return read(pathFor(args.path, o.cwd, o.strict(), o.hostDir), args, (o.answer ?? ANSWER) - 1000);
          case "write": return write(pathFor(args.path, o.cwd, o.strict(), o.hostDir), args);
          case "edit": return edit(pathFor(args.path, o.cwd, o.strict(), o.hostDir), args);
          case "run": return await run(chat, String(args.command ?? ""), args.seconds, o, signal);
          default: return await o.table!.call(chat, name, args);
        }
      } catch (e) { return { text: errText(e), isError: true }; }
    },
  };
}

function ls(p: string): ToolOut {
  const st = statSync(p);
  if (!st.isDirectory()) return { text: `${p} isn't a folder`, isError: true };
  const entries = readdirSync(p, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const shown = entries.slice(0, 500).map((d) => (d.isDirectory() ? `${d.name}/` : d.isSymbolicLink() ? `${d.name}@` : d.name));
  return { text: `${p}:\n${shown.join("\n") || "(empty)"}${entries.length > 500 ? `\n… ${entries.length - 500} more` : ""}` };
}

const isNotebook = (p: string) => /\.ipynb$/i.test(p);
const nameOf = (p: string) => p.split(sep).pop()!;
/** A notebook's text form, if it gives back exactly its cells (notebook-text.ts roundTrips); else null: the notebook is
 *  read and edited as its JSON, so no cell or output is ever lost to the text form. */
function notebookForm(p: string, raw: string): string | null {
  const t = notebookText(nameOf(p), raw);
  return t !== null && roundTrips(nameOf(p), raw, t) ? t : null;
}
/** The file as the model sees it: a notebook's text form (when it round-trips), else the file's text. */
function textForm(p: string, bytes: Buffer): { text: string; note?: string } {
  if (isNotebook(p)) {
    const raw = bytes.toString("utf8"), t = notebookForm(p, raw);
    if (t !== null) return { text: t };
    if (notebookText(nameOf(p), raw) !== null) return { text: raw, note: "this notebook's Markdown form would lose some of its cells, so it's given as its .ipynb JSON: edit it as JSON" };
  }
  return { text: bytes.toString("utf8") };
}
/** Text as UTF-8, or null (a file in another encoding, or binary: edited only whole, never by a replacement in it).
 *  A byte order mark stays in the text (ignoreBOM), so it's written back: the file's bytes change only where edited. */
function utf8(bytes: Buffer): string | null {
  if (bytes.subarray(0, 8000).includes(0)) return null;
  try { return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes); } catch { return null; }
}

/** Its bytes, of a file as large as is read here. */
function bytesOf(p: string): Buffer {
  const b = regularBytes(p, isNotebook(p) ? NOTEBOOK_MAX : FILE_MAX);
  if (!b) throw new Error(`${p} isn't a regular file, or is too big to read here`);
  return b;
}
function read(p: string, a: Record<string, unknown>, most: number): ToolOut {
  const st = statSync(p);
  if (st.isDirectory()) return ls(p);
  if (!st.isFile()) return { text: `${p} isn't a regular file`, isError: true };
  if (st.size > FILE_MAX || (isNotebook(p) && st.size > NOTEBOOK_MAX)) return { text: `${p} is ${st.size} bytes: too big to read here${isNotebook(p) ? "" : "; look at part of it with run (head, sed -n)"}`, isError: true };
  const bytes = bytesOf(p);
  if (bytes.subarray(0, 8000).includes(0)) return { text: `${p} is a binary file (${bytes.length} bytes)`, isError: true };
  const form = textForm(p, bytes);
  const lines = form.text.split("\n");
  const from = Math.max(1, Number.isSafeInteger(a.offset) ? Number(a.offset) : 1);
  const n = Math.min(2000, Math.max(1, Number.isSafeInteger(a.limit) ? Number(a.limit) : 2000));
  let out = "", i = from;
  for (; i < from + n && i <= lines.length; i++) {
    const l = lines[i - 1], line = `${String(i).padStart(5)}\t${l.length > 2000 ? l.slice(0, 2000) + " [… line cut]" : l}\n`;
    if (out && out.length + line.length > most) break;
    out += line;
  }
  const more = i <= lines.length ? `\n[lines ${i}-${lines.length} not shown: read with offset ${i}]` : "";
  return { text: `${p} (revision ${revOf(bytes)}, ${lines.length} lines${form.note ? `; ${form.note}` : ""})\n${out}${more}` };
}

/** Written whole beside it, then renamed in: a failure leaves the old file as it was. */
function put(p: string, text: string) {
  mkdirSync(dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.${Date.now()}.part`;
  const mode = existsSync(p) ? lstatSync(p).mode & 0o777 : 0o644;
  writeFileSync(tmp, text, { mode });
  renameSync(tmp, p);
}
function checkRevision(p: string, a: Record<string, unknown>, replacing: boolean): ToolOut | null {
  const exists = existsSync(p);
  // (a revision given for a file that's gone: it was removed after it was read; never made again by a stale write)
  if (!exists && typeof a.expected_revision === "string") return { text: `${p} doesn't exist any more (it was removed after you read it): write it without expected_revision to make it anew`, isError: true };
  if (exists && !lstatSync(p).isFile()) return { text: `${p} isn't a regular file`, isError: true };
  if (exists && statSync(p).size > (isNotebook(p) ? NOTEBOOK_MAX : FILE_MAX)) return { text: `${p} is too big to change here`, isError: true };
  if (exists && replacing && typeof a.expected_revision !== "string") return { text: `${p} exists: read it first, then write with expected_revision`, isError: true };
  const now = exists && typeof a.expected_revision === "string" ? revOf(bytesOf(p)) : a.expected_revision;
  if (now !== a.expected_revision) return { text: `${p} changed since you read it (revision ${now}): read it again`, isError: true };
  return null;
}
/** A notebook's .ipynb JSON as given: a real notebook (cells, nbformat 4), or a reason it isn't. */
function notebookJson(p: string, text: string): string | null {
  let v: any;
  try { v = JSON.parse(text); } catch { return "isn't valid JSON"; }
  if (!v || typeof v !== "object" || Array.isArray(v) || !Array.isArray(v.cells) || !Number.isInteger(v.nbformat) || v.nbformat < 4) return "isn't a notebook's JSON (cells, nbformat 4)";
  return notebookText(nameOf(p), text) === null ? "isn't a notebook this host can read" : null;
}
function write(p: string, a: Record<string, unknown>): ToolOut {
  if (typeof a.content !== "string") return { text: "content: the file's text", isError: true };
  if (a.content.length > WRITE_MAX) return { text: `content: at most ${WRITE_MAX} characters`, isError: true };
  const bad = checkRevision(p, a, true);
  if (bad) return bad;
  const old = existsSync(p) ? bytesOf(p).toString("utf8") : null;
  let text = a.content;
  if (isNotebook(p)) {
    // (JSON that parses: a notebook's own, checked; anything else is the Markdown form (even one that starts with "{"))
    let json = false;
    if (looksLikeJson(a.content)) { try { JSON.parse(a.content); json = true; } catch {} }
    if (json) { const why = notebookJson(p, a.content); if (why) return { text: `${p}: that ${why}; write the notebook in its Markdown form`, isError: true }; }
    else {
      if (old !== null && notebookText(nameOf(p), old) !== null && notebookForm(p, old) === null) return { text: `${p}: this notebook's Markdown form would lose some of its cells: write it as its .ipynb JSON`, isError: true };
      text = notebookFromText(nameOf(p), a.content, old);
    }
  }
  put(p, text);
  return { text: `${old === null ? "Wrote" : "Replaced"} ${p} (revision ${revOf(text)})` };
}
function edit(p: string, a: Record<string, unknown>): ToolOut {
  if (typeof a.old_string !== "string" || !a.old_string || typeof a.new_string !== "string") return { text: "old_string and new_string: the text to change, and what it becomes", isError: true };
  if (!existsSync(p)) return { text: `${p} doesn't exist`, isError: true };
  const bad = checkRevision(p, a, false);
  if (bad) return bad;
  const raw = utf8(bytesOf(p));
  if (raw === null) return { text: `${p} isn't UTF-8 text (another encoding, or binary): edit would change bytes it shouldn't; write it whole, or change it with run`, isError: true };
  // (a notebook is edited in its text form when that round-trips, then written back as .ipynb, its unchanged cells'
  //  outputs kept; otherwise as its JSON, which is then checked to still be a notebook)
  const nb = isNotebook(p) ? notebookForm(p, raw) : null;
  const form = nb ?? raw;
  const at = form.indexOf(a.old_string);
  if (at < 0) return { text: `old_string isn't in ${p}: read it again`, isError: true };
  if (form.indexOf(a.old_string, at + 1) >= 0) return { text: `old_string is in ${p} more than once: give more of it`, isError: true };
  if (nb !== null && readOnlyRanges(nb).some(([s, e]) => at < e && at + a.old_string.length > s)) return { text: `that's in a read-only part of ${p} (its head line, or a cell's last outputs): change the cell's code, and run it`, isError: true };
  const next = form.slice(0, at) + a.new_string + form.slice(at + a.old_string.length);
  let text = next;
  // (an edit changes only the cells it touches: one that would merge or drop another (an unclosed ``` fence in
  //  Markdown takes in the cells after it) is refused, so no cell or output is lost to it)
  const kept = nb === null ? null : editKeepsCells(nameOf(p), nb, at, at + a.old_string.length, next);
  if (nb !== null && !kept) return { text: `${p}: that edit would merge or drop cells it doesn't touch (a \`\`\` fence left open in Markdown takes in the cells after it): close the fence, or edit those cells too: nothing changed`, isError: true };
  if (nb !== null) text = notebookFromText(nameOf(p), next, raw, kept!);
  else if (isNotebook(p) && notebookText(nameOf(p), raw) !== null) { const why = notebookJson(p, next); if (why) return { text: `${p}: after that edit the notebook ${why}: nothing changed`, isError: true }; }
  put(p, text);
  return { text: `Edited ${p} (revision ${revOf(text)})` };
}

/** run: bash in the working folder, as this host's user, its environment the agents' (no host secret, no key). */
// ---- long outputs, whole: a folder of this chat's in the system's place for passing files (nothing of theirs goes among the
//      person's), the last KEPT_LAST of them, gone with the chat, and when the host's program ends (one that was killed: at
//      the next one's first)
const KEPT_LAST = 10, KEPT_IN = "sagebrush-output-";
const keptIn = new Map<string, { dir: string; n: number }>();
let sweeps = false;
const alive = (pid: number) => { try { process.kill(pid, 0); return true; } catch (e) { return (e as { code?: string }).code === "EPERM"; } };
/** What a host that was killed left there: only this user's folders, named for a program that isn't there any more. */
function sweepOutputs() {
  try {
    for (const n of readdirSync(tmpdir())) {
      const pid = Number(new RegExp(`^${KEPT_IN}(\\d+)-`).exec(n)?.[1]), dir = join(tmpdir(), n);
      if (!(pid > 0) || alive(pid)) continue;
      try { const st = lstatSync(dir); if (st.isDirectory() && st.uid === process.getuid?.()) rmSync(dir, { recursive: true, force: true }); } catch {}
    }
  } catch {}
}
/** A chat is deleted, or starts afresh: its kept outputs go. */
export function dropOutputs(chat: string) {
  const k = keptIn.get(chat);
  keptIn.delete(chat);
  if (k) try { rmSync(k.dir, { recursive: true, force: true }); } catch {}
}
const diskFull = (e: unknown) => ["ENOSPC", "EDQUOT"].includes(String((e as { code?: string })?.code));
/** (`string`: why there's none) */
function keepOutput(chat: string): { path: string; fd: number } | string {
  try {
    if (!sweeps) { sweeps = true; sweepOutputs(); process.once("exit", () => { for (const x of keptIn.values()) rmSync(x.dir, { recursive: true, force: true }); }); }
    let k = keptIn.get(chat);
    if (!k || !existsSync(k.dir)) keptIn.set(chat, (k = { dir: mkdtempSync(join(tmpdir(), `${KEPT_IN}${process.pid}-`)), n: k?.n ?? 0 }));
    const path = join(k.dir, `output-${++k.n}.txt`);
    rmSync(join(k.dir, `output-${k.n - KEPT_LAST}.txt`), { force: true });
    return { path, fd: openSync(path, "wx", 0o600) };
  } catch (e) { return diskFull(e) ? "the disk is full" : "it couldn't be written to a file"; }
}
/** `s` without half a character at its end (or, `front`, at its beginning). */
const whole = (s: string, front = false) => (front ? s.replace(/^[\uDC00-\uDFFF]/, "") : s.replace(/[\uD800-\uDBFF]$/, ""));

function run(chat: string, command: string, seconds: unknown, o: OpenToolsOptions, signal: AbortSignal): Promise<ToolOut> {
  if (!command.trim()) return Promise.resolve({ text: "command: a bash command", isError: true });
  if (command.length > 32_000) return Promise.resolve({ text: "command: at most 32,000 characters", isError: true });
  // (none given: only Stop ends it. One longer than a timer can wait is none)
  const ms = seconds === undefined || seconds === null ? Infinity : Number(seconds) * 1000;
  if (!(ms > 0)) return Promise.resolve({ text: "seconds: a number above 0 (or leave it out: there's no time limit)", isError: true });
  if (signal.aborted) return Promise.resolve({ text: "[stopped]", isError: true });
  const half = Math.floor(((o.answer ?? ANSWER) - 2000) / 2);
  const secrets = o.secrets();
  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(agentEnv())) if (typeof v === "string" && !secrets.some((s) => s.length >= 8 && v.includes(s))) env[k] = v;
  return new Promise((done) => {
    // (its first `half` characters and its last, however long it runs; past those, all of it goes to a file too)
    let head = "", tail = "", total = 0, settled = false;
    let out = "", file: { path: string; fd: number } | undefined, lost = "", wrote = 0, full = false;
    const keep = (t: string) => {
      if (!file || full) return;
      const b = Buffer.from(t);
      if (wrote + b.length > KEPT_MAX) { full = true; return; }
      try { for (let i = 0; i < b.length;) { const n = (o.writes ?? writeSync)(file.fd, b, i); i += n; wrote += n; } } catch (e) { full = true; lost = diskFull(e) ? "the disk is full" : "the rest couldn't be written"; }
    };
    const utf = new TextDecoder(), utfErr = new TextDecoder();
    const place = placeFor(["bash", "-c", command], env, o.cwd);
    let p: ChildProcess, why: string | undefined;
    try { p = spawn(place.argv[0], place.argv.slice(1), { cwd: o.cwd, env, stdio: ["ignore", "pipe", "pipe"], detached: true }); }
    catch (e) { place.over(); return done({ text: errText(e), isError: true }); }
    o.onProcess?.(p.pid, true);
    p.on("exit", () => o.onProcess?.(p.pid, false));
    const add = (t: string) => {
      if (!t) return;
      // (a chat deleted meanwhile keeps nothing more)
      if (!file && !lost && !signal.aborted && total + t.length > 2 * half) { const f = keepOutput(chat); if (typeof f === "string") lost = f; else { file = f; keep(head + tail); } }
      keep(t);
      total += t.length;
      const take = t.slice(0, half - head.length);
      head += take; tail = (tail + t.slice(take.length)).slice(-half);
    };
    // (a character cut between two pieces is put together again)
    p.stdout!.on("data", (b: Buffer) => add(utf.decode(b, { stream: true }))); p.stderr!.on("data", (b: Buffer) => add(utfErr.decode(b, { stream: true })));
    // (the whole process group: a command's children end with it)
    const kill = () => { try { process.kill(-p.pid!, "SIGKILL"); } catch { try { p.kill("SIGKILL"); } catch {} } };
    const timer = ms < 2 ** 31 ? setTimeout(() => { out += `\n[stopped: the ${ms / 1000} s limit]`; kill(); }, ms) : undefined;
    const onAbort = () => { out += "\n[stopped]"; kill(); };
    signal.addEventListener("abort", onAbort, { once: true });
    const finish = (r: ToolOut) => { if (settled) return; settled = true; clearTimeout(timer); if (file) try { closeSync(file.fd); } catch {} signal.removeEventListener("abort", onAbort); place.over(); done(r); };
    p.on("error", (e) => finish({ text: errText(e), isError: true }));
    // (on exit, not on close: a child that left the process group can hold the pipes open for ever; what comes within
    //  a moment after is kept, then the pipes are let go)
    p.on("exit", (code, sig) => setTimeout(() => {
      try { p.stdout?.destroy(); p.stderr?.destroy(); } catch {}
      const cut = total - head.length - tail.length;
      if (!out && (sig === "SIGKILL" || code === 137 || wasKilled(tail || head)) && place.outOfMemory()) { why = noMemory("it"); out = `\n[${why}]`; }
      const where = !file ? `; the whole couldn't be kept${lost ? `: ${lost}` : ""}` : full ? `; ${lost ? `${lost}: only ` : ""}its first ${(wrote / 1e6).toFixed(1)} MB are in ${file.path}` : `; the whole output is in ${file.path}`;
      const text = cut > 0 ? `${whole(head)}\n[… ${cut} characters left out here${where} …]\n${whole(tail, true)}${out}` : head + tail + out;
      finish({ text: `${text.trim() || "(no output)"}\n[exit ${code ?? sig ?? "killed"}]`, ...(code !== 0 ? { isError: true } : {}), ...(why ? { why } : {}) });
    }, 200));
  });
}
