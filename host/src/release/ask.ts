// Asking the host that runs on a folder, from the command line on the same computer: where its admin endpoint is
// (admin.ts), what of it is trusted, and each answer checked before anything in it is printed or acted on.
//   - The endpoint is a Unix socket in a folder only this user can enter: <dir>/state, or, where that path is too long
//     for a socket (about 104 bytes on macOS, 108 on Linux) or its file system has none, $XDG_RUNTIME_DIR/sagebrush-host,
//     then ~/.sagebrush-host-run. Never a TCP port: while a host restarts, any user of the computer could take its port
//     and answer for it (a pairing link of their own, say). <dir>/state/admin.json (0600) names the socket, with a token
//     new at each start as a second check.
//   - Before the socket is used: admin.json is this user's own file and nobody else can read or write it; the socket is a
//     socket of this user's, and the folder it's in is a real folder (no symlink) of this user's that nobody else can
//     enter.
//   - A host from before this wrote a TCP port there instead. It's never asked anything: all that's believed is what this
//     user's own files say, that there is one, its process and its version (bin/current).
//   - An answer: its numbers are numbers in range, its versions versions, its link an http(s) link of the shape
//     link/pair-link.ts makes, and its texts are cut to a length with no control characters in them.
import type { ChainState } from "../link/account-chain.ts";
import type { AgentLine, Made as MadeAgent } from "../agents/make-agents.ts";
import type { SentAll } from "../messages/from-program.ts";
import type { TakenIn } from "../agentfile/files.ts";
import type { Made } from "../agentfile/make.ts";
import { chmodSync, lstatSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, type Stats } from "node:fs";
import { homedir, uptime } from "node:os";
import { dirname, isAbsolute, join } from "node:path";
import { VERSION_RE, layout, linkVersion } from "./upgrade.ts";

const uid = () => process.getuid?.() ?? 0;
const lstat = (p: string): Stats | null => { try { return lstatSync(p); } catch { return null; } };
/** A real folder of this user's that nobody else can enter. */
export const isPrivateFolder = (p: string) => { const s = lstat(p); return !!s && s.isDirectory() && s.uid === uid() && (s.mode & 0o077) === 0; };
/** A folder made private, or false: a symlink, another user's, or one that can't be. */
export function makePrivateFolder(p: string): boolean {
  try {
    mkdirSync(p, { recursive: true, mode: 0o700 });
    const s = lstatSync(p);
    if (!s.isDirectory() || s.uid !== uid()) return false;
    if (s.mode & 0o077) chmodSync(p, 0o700);
  } catch { return false; }
  return isPrivateFolder(p);
}
/** The longest socket path every system here takes (macOS: 104 bytes, its last a zero). */
export const SOCKET_MAX = 103;
const SOCKET_RE = /^admin-[0-9a-f]{8}\.sock$/;
/** The folders a host's socket may go in, the first choice first. */
export function socketFolders(dir: string, env: Record<string, string | undefined> = process.env, home = homedir()): string[] {
  const run = env.XDG_RUNTIME_DIR;
  return [join(dir, "state"), ...(run && isAbsolute(run) && isPrivateFolder(run) ? [join(run, "sagebrush-host")] : []), join(home, ".sagebrush-host-run")];
}
/** Does nothing listen there any more (a socket file whose host was killed, a port let go)? */
export const nobodyAt = (at: { unix: string } | { hostname: string; port: number }) => new Promise<boolean>((done) => {
  const gone = (e: any) => done(e?.code === "ECONNREFUSED" || e?.code === "ENOENT");
  Bun.connect({ ...at, socket: { open(s: { end(): void }) { s.end(); done(false); }, data() {}, connectError(_s: unknown, e: any) { gone(e); } } } as any).catch(gone);
});
/** Sockets in `folder` that nothing listens on any more (their host was killed), removed. */
export async function clearStaleSockets(folder: string, mine: string) {
  let names: string[] = [];
  try { names = readdirSync(folder).filter((n) => SOCKET_RE.test(n)); } catch {}
  for (const n of names) {
    const p = join(folder, n);
    if (p === mine || !lstat(p)?.isSocket()) continue;
    if (await nobodyAt({ unix: p })) try { unlinkSync(p); } catch {}
  }
}

/** A process of this user's that's alive (another user's isn't this user's host). */
const mineAlive = (pid: number) => { try { process.kill(pid, 0); return true; } catch { return false; } };
/** Written before this computer's last start, left by a power cut: the pid in it is some other program's by now. */
export const beforeBoot = (file: string) => statSync(file).mtimeMs < Date.now() - uptime() * 1000 - 5000;
type AdminFile = { socket?: unknown; port?: unknown; token?: unknown; pid?: unknown };
/** admin.json, if it's this user's own private file. */
function adminFile(dir: string): AdminFile | null {
  const f = layout(dir).admin, s = lstat(f);
  if (!s?.isFile() || s.uid !== uid() || (s.mode & 0o077) !== 0) return null;
  try { const a = JSON.parse(readFileSync(f, "utf8")); return a && typeof a === "object" ? a : null; } catch { return null; }
}
/** A host from before the socket, running on `dir`: known from this user's own files alone, and never asked. */
export function oldHost(dir: string): { pid: number; version: string | null } | null {
  const a = adminFile(dir);
  if (!a || a.socket !== undefined || !Number.isInteger(a.port) || !Number.isSafeInteger(a.pid) || (a.pid as number) < 2) return null;
  try { if (beforeBoot(layout(dir).admin)) return null; } catch { return null; }
  return mineAlive(a.pid as number) ? { pid: a.pid as number, version: linkVersion(layout(dir).current) } : null;
}

// ---- the answers
export type HostStatus = {
  version: string; dir: string; pid: number; service: boolean; installed: boolean; status: string; started: number; turns: number;
  /** its loopback port, once it's up */
  port?: number;
  /** not up yet: why, and the port it waits for (main.ts) */
  waiting?: { why: string; port?: number };
  /** notebooks on it that hold variables a restart would lose */
  notebooks?: number;
  /** what's sent while a restart waits is kept for after it, and the turns that "now" stops go on then */
  keeps?: true;
  ready?: string; draining?: { to: string; when: "idle" | "now"; waiting: number; paused?: boolean; stopped?: true }; note?: { text: string };
};
/** `off`: the relay the link names, by its address, doesn't bring anyone here now, and why (link/relaylink.ts RelayOff) */
export type PairAnswer = { link: string; expires: number; relay: boolean; port?: number; off?: { at: string; why: string; token: boolean; down: boolean } };
/** Text from an answer, or a file, on one line for a terminal: no control characters, and not endless. */
export const plain = (s: unknown, max = 600) => String(s ?? "").replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]+/gu, " ").trim().slice(0, max);
const bad = (what: string): never => { throw new Error(`Sagebrush's answer has no usable ${what}`); };
const int = (x: unknown, what: string, min = 0, max = Number.MAX_SAFE_INTEGER) => (Number.isSafeInteger(x) && (x as number) >= min && (x as number) <= max ? (x as number) : bad(what));
const version = (x: unknown) => (typeof x === "string" && VERSION_RE.test(x) ? x : bad("version"));
const map = (x: unknown): Record<string, unknown> => (x && typeof x === "object" && !Array.isArray(x) ? (x as Record<string, unknown>) : bad("fields"));
const portOf = (x: unknown) => int(x, "port", 1, 65535);
const LINK_RE = /^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9a-f:]+\])(?::\d{1,5})?\/agents\/#pair=[A-Z2-7]{16,64}&host=[A-Za-z0-9._%+-]{1,200}&key=[A-Za-z0-9_-]{43}(?:&relay=[A-Za-z0-9._%*+-]{1,2000})?(?:&port=(\d{1,5}))?$/;
export function checkStatus(x: unknown): HostStatus {
  const a = map(x), d = a.draining === undefined ? null : map(a.draining), w = a.waiting === undefined ? null : map(a.waiting);
  return {
    version: version(a.version), dir: plain(a.dir), pid: int(a.pid, "process", 1), service: a.service === true, installed: a.installed === true, status: plain(a.status),
    started: int(a.started, "start time"), turns: int(a.turns, "number of turns"),
    ...(a.port === undefined ? {} : { port: portOf(a.port) }),
    ...(w ? { waiting: { why: plain(w.why), ...(w.port === undefined ? {} : { port: portOf(w.port) }) } } : {}),
    ...(a.keeps === true ? { keeps: true as const } : {}),
    ...(a.ready === undefined ? {} : { ready: version(a.ready) }),
    ...(d ? { draining: { to: version(d.to), when: d.when === "now" ? ("now" as const) : ("idle" as const), waiting: int(d.waiting, "number of turns"), paused: d.paused !== false, ...(d.stopped === true ? { stopped: true as const } : {}) } } : {}),
    ...(a.notebooks === undefined ? {} : { notebooks: int(a.notebooks, "number of notebooks") }),
    ...(a.note === undefined ? {} : { note: { text: plain(map(a.note).text) } }),
  };
}
export function checkPair(x: unknown): PairAnswer {
  const a = map(x), link = typeof a.link === "string" ? a.link : bad("link"), m = LINK_RE.exec(link);
  if (!m) bad("link");
  const port = a.port === undefined ? undefined : portOf(a.port);
  if ((m![1] === undefined ? undefined : Number(m![1])) !== port) bad("port");
  const off = a.off === undefined ? null : map(a.off);
  return { link, expires: int(a.expires, "expiry"), relay: a.relay === true, ...(port ? { port } : {}), ...(off ? { off: { at: plain(off.at, 200), why: plain(off.why, 200), token: off.token === true, down: off.down === true } } : {}) };
}
export type Done = { ok: true; to?: string; waiting?: number; notebooks?: number; stopped?: true } | { ok: false; error: string };
export function checkDone(x: unknown): Done {
  const a = map(x);
  if (a.ok !== true) return { ok: false, error: plain(a.error) || "no reason given" };
  return { ok: true, ...(a.to === undefined ? {} : { to: version(a.to) }), ...(a.waiting === undefined ? {} : { waiting: int(a.waiting, "number of turns") }), ...(a.notebooks === undefined ? {} : { notebooks: int(a.notebooks, "number of notebooks") }), ...(a.stopped === true ? { stopped: true as const } : {}) };
}
export type PairedBrowser = { code: string; name: string; kind: string; added: number; lastUsed: number; /** signed out, since then */ out?: number; /** let go, as it wasn't used */ idle?: true; /** nobody has said yet that it's the person's: it can do nothing here */ unanswered?: true; /** …and it asks no more, till it's told to ask again */ asksNoMore?: true; /** let in by a link made on this computer */ link?: true; /** …or by the one with this code */ by?: string };
export type LetInNow = { ok: true; name: string; kind: string; code: string } | { ok: false; error: string };
export function checkAnswered(x: unknown): LetInNow {
  const a = map(x);
  if (a.ok !== true) return { ok: false, error: plain(a.error) || "no reason given" };
  return { ok: true, name: plain(a.name, 80), kind: plain(a.kind, 20), code: typeof a.code === "string" && CODE_RE.test(a.code) ? a.code : bad("code") };
}
export const CODE_RE = /^[A-Z2-7]{4}(?:-[A-Z2-7]{4}){3}$/;
export function checkBrowsers(x: unknown): PairedBrowser[] {
  const l = map(x).browsers;
  return (Array.isArray(l) ? l : bad("browsers")).map((v) => {
    const b = map(v);
    return { code: typeof b.code === "string" && CODE_RE.test(b.code) ? b.code : bad("code"), name: plain(b.name, 80), kind: plain(b.kind, 20), added: int(b.added, "time"), lastUsed: int(b.lastUsed, "time"), ...(b.unanswered === true ? { unanswered: true as const } : {}), ...(b.asksNoMore === true ? { asksNoMore: true as const } : {}), ...(b.out === undefined ? {} : { out: int(b.out, "time") }), ...(b.idle === true ? { idle: true as const } : {}), ...(b.link === true ? { link: true as const } : typeof b.by === "string" && CODE_RE.test(b.by) ? { by: b.by } : {}) };
  });
}
/** What the host hears from the site of browsers that were removed: how it is with that, since when, and when it last did. */
export function checkChain(x: unknown): ChainState {
  const a = map(x), state = (["off", "ok", "other", "silent", "shut"] as const).find((s) => s === a.state) ?? bad("state");
  return { state, ...(a.why === undefined ? {} : { why: plain(a.why, 200) }), ...(a.since === undefined ? {} : { since: int(a.since, "time") }), ...(a.fault === "token" || a.fault === "answer" ? { fault: a.fault } : {}), ...(a.heard === undefined ? {} : { heard: int(a.heard, "time") }) };
}
/** Of an agent's file (agentfile/): what was made, or what it became. This user's own host said it, over its own socket. */
export type FileAnswer = { ok: true; made?: Made; taken?: TakenIn } | { ok: false; error: string };
export function checkFile(x: unknown): FileAnswer {
  const a = map(x), n = (o: Record<string, unknown>, ks: string[]) => { for (const k of ks) if (!Number.isSafeInteger(o[k]) || (o[k] as number) < 0) bad(k); };
  if (a.ok !== true) return { ok: false, error: plain(a.error, 1000) || "no reason given" };
  if (a.taken !== undefined) { const t = map(a.taken); n(t, ["messages", "files", "dropped"]); return { ok: true, taken: { conversation: plain(t.conversation, 16), title: plain(t.title, 200), ...(t.handle === undefined ? {} : { handle: plain(t.handle, 40) }), ...(t.unnamed === undefined ? {} : { unnamed: plain(t.unnamed, 300) }), messages: t.messages as number, files: t.files as number, dropped: t.dropped as number } }; }
  const m = map(a.made); n(m, ["size", "messages", "files", "keys"]);
  return { ok: true, made: { title: plain(m.title, 200), size: m.size as number, messages: m.messages as number, files: m.files as number, keys: m.keys as number, context: Number.isSafeInteger(m.context) ? (m.context as number) : null, left_out: (Array.isArray(m.left_out) ? m.left_out : []).slice(0, 50).map((s: unknown) => plain(s, 300)) } };
}
/** (a host from before says none of these of those a browser let in) */
export type LetIn = Pick<PairedBrowser, "code" | "name" | "kind" | "out" | "idle"> & { lastUsed?: number };
const wayIn = (b: Record<string, unknown>) => ({ ...(b.lastUsed === undefined ? {} : { lastUsed: int(b.lastUsed, "time") }), ...(b.out === undefined ? {} : { out: int(b.out, "time") }), ...(b.idle === true ? { idle: true as const } : {}) });
/** …and of a browser removed: what it had let in, still here (none said by a host from before that). */
export function checkRemoved(x: unknown): Done & { letIn?: LetIn[] } {
  const r = checkDone(x), l = map(x).letIn;
  return r.ok && Array.isArray(l) && l.length ? { ...r, letIn: l.map((v) => { const b = map(v); return { code: typeof b.code === "string" && CODE_RE.test(b.code) ? b.code : bad("code"), name: plain(b.name, 80), kind: plain(b.kind, 20), ...wayIn(b) }; }) } : r;
}
/** Agents made from a list, and the list of them (agents/make-agents.ts). */
export type AgentsAnswer = { ok: true; agents?: MadeAgent[]; list?: AgentLine[] } | { ok: false; error: string };
export function checkAgents(x: unknown): AgentsAnswer {
  const a = map(x), rows = (l: unknown) => (Array.isArray(l) ? l.map(map) : bad("list")), one = <T extends string>(v: unknown, of: readonly T[], what: string): T => (of.includes(v as T) ? (v as T) : bad(what));
  if (a.ok !== true) return { ok: false, error: String(a.error ?? "").split("\n").slice(0, 25).map((s) => plain(s, 1000)).join("\n") || "no reason given" };
  return {
    ok: true,
    ...(a.agents === undefined ? {} : { agents: rows(a.agents).map((m) => ({ name: plain(m.name, 40), did: one(m.did, ["made", "finished", "there", "failed"] as const, "outcome"), ...(m.conversation === undefined ? {} : { conversation: plain(m.conversation, 16) }), ...(m.why === undefined ? {} : { why: plain(m.why, 1000) }), ...(m.began === true ? { began: true as const } : {}) })) }),
    ...(a.list === undefined ? {} : { list: rows(a.list).map((c) => ({ conversation: plain(c.conversation, 16), name: plain(c.name, 40), title: plain(c.title, 200), on: plain(c.on, 40), model: plain(c.model, 64), folder: plain(c.folder, 1024), tags: (Array.isArray(c.tags) ? c.tags : []).map((t: unknown) => plain(t, 40)), state: one(c.state, ["working", "asking", "waiting", "idle"] as const, "state") })) }),
  };
}
/** A program's message to agents here (messages/from-program.ts). */
export function checkSent(x: unknown): SentAll {
  const a = map(x);
  if (a.ok !== true) return { ok: false, error: plain(a.error, 2000) || "no reason given" };
  return { ok: true, ...(a.low === true ? { low: true as const } : {}), sent: (Array.isArray(a.sent) ? a.sent : bad("list")).map(map).map((s: Record<string, unknown>) => ({ name: plain(s.name, 40), is: s.is === "sent" || s.is === "held" || s.is === "failed" ? s.is : bad("outcome"), ...(s.why === undefined ? {} : { why: plain(s.why, 300) }) })) };
}
/** What's chosen for the subscriptions there. */
export function checkSubscriptions(x: unknown): { ok: true; move: boolean; ask: boolean } | { ok: false; error: string } {
  const a = map(x);
  if (a.ok !== true) return { ok: false, error: plain(a.error) || "it couldn't be done" };
  return typeof a.move === "boolean" && typeof a.ask === "boolean" ? { ok: true, move: a.move, ask: a.ask } : bad("choice");
}
/** Everything on that computer stopped, or going on. `left`: programs that couldn't be stopped; `nothing`: it wasn't stopped;
 *  `newer`: it was stopped again meanwhile; `site`: the site couldn't be asked whether there's a stop. */
export type StopSaid = { ok: true; paused: boolean; already?: true; left?: number; nothing?: true; newer?: true; site?: true } | { ok: false; error: string };
export function checkStop(x: unknown): StopSaid {
  const a = map(x);
  if (a.ok !== true) return { ok: false, error: plain(a.error) || "no reason given" };
  const is = <K extends string>(k: K) => (a[k] === true ? { [k]: true } as { [P in K]: true } : {});
  return { ok: true, paused: typeof a.paused === "boolean" ? a.paused : bad("state"), ...is("already"), ...is("nothing"), ...is("newer"), ...is("site"), ...(a.left === undefined ? {} : { left: int(a.left, "number of programs") }) };
}
const CHECKS = { pause: checkStop, resume: checkStop, subscriptions: checkSubscriptions, agentfile: checkFile, agents: checkAgents, send: checkSent, browsers: checkBrowsers, chain: checkChain, answer: checkAnswered, remove: checkRemoved, status: checkStatus, check: checkStatus, pair: checkPair, restart: checkDone, upgrade: checkDone };
type Answers = { [K in keyof typeof CHECKS]: ReturnType<(typeof CHECKS)[K]> };

/** The host running on `dir`, asked; null: none answers there, or not as one would. */
export async function adminCall<K extends keyof Answers>(dir: string, path: K, body: unknown = {}, timeoutMs = 30_000): Promise<Answers[K] | null> {
  const a = adminFile(dir), p = a?.socket;
  if (!a || typeof p !== "string" || typeof a.token !== "string" || !isAbsolute(p)) return null;
  const s = lstat(p);
  if (!s?.isSocket() || s.uid !== uid() || !isPrivateFolder(dirname(p))) return null;
  try {
    const res = await fetch(`http://sagebrush-host/admin/${path}`, { unix: p, method: "POST", headers: { authorization: `Bearer ${a.token}`, "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(timeoutMs) } as RequestInit);
    return res.ok ? (CHECKS[path](await res.json()) as Answers[K]) : null;
  } catch { return null; }
}
