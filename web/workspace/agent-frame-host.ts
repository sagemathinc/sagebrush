// The Agents page's side of /linux/frame (web/cloud/linux/src/frame-client.js on master): Claude and Codex in the
// browser run in Linux in a frame on the Linux origin (launch gate O1, #16718), and this page talks to that frame over
// one MessagePort. This module is the port protocol, version 1, and the grant: what the guest may touch. It knows
// nothing of the page's UI (web/agents/page/linux-frame.ts draws the chooser, the menus and the panel).
//
// Handshake, exact origins both ways, never "*":
//   frame -> this page:  { hello: { v: 1 } }, accepted only from the frame element's own window, at exactly the Linux
//                        origin given (from the build's map, linux-origin.ts), never from any other window or origin;
//   this page -> frame:  { connect: { v: 1 } } with one port, posted to that window with the Linux origin as its target,
//                        so the browser hands the port to nothing else. A second hello from the same frame means it
//                        loaded again (a crash, a navigation): its turns are ended, and a new port is handed over.
// Then every message is a plain object with exactly one key, its value checked by that key's rule (types, sizes, the
// keys it may have). A message that fails is answered { refused: { why } } and never acted on.
//
// The guest runs Claude Code with --dangerously-skip-permissions and Codex with no approvals: inside its Linux it does
// what it likes. What it can reach of the person's files is exactly what this module lets through, so every call is
// untrusted input and is checked here, whatever the frame checked:
//   - only a tool the grant names (grant().tools);
//   - only for a chat with a turn this page started and that is still running, by that chat's agent (the actor must be
//     agent:claude-in-browser for a Claude turn, agent:codex-in-browser for a Codex one);
//   - its arguments a plain object of bounded size; its answer bounded too (text, or a PNG/JPEG image);
//   - a call still running when its turn ends is aborted, and a call is answered only on the port it came from;
//   - a turn's prompt is at most 1 MiB (the frame's own limit): a longer one ends here, said, never sent.
// A message's pictures (message-pictures.ts: this browser's attachments that the message itself names, read and drawn
// again by the page) go with its turn or steer: at most 8, each a PNG or JPEG of at most 2 MiB of base64, 8 MiB together,
// checked here as the frame checks them. Only to a frame that says it takes them ({ takes: { pictures: true } }, before
// its ready); to an older one the message goes with a line saying where the agent can look at them. A turn or steer waits
// for its pictures (and its turn for that ready): nothing of it is sent before, and Stop meanwhile means it never is.
// A picture Codex drew comes with its call's end ({ drew: { turn, call, bytes } }, right before it): `drew` judges and keeps
// it, in this browser's files, and the chat's event gets where it is and its size, never its bytes, once it's there.
// Nothing that begins something there or goes to an agent leaves while `may` says no (somebody is signing out: the page's
// rule, page/linux-may.ts): it waits here, and a frame that knows of it ({ tells: { steers: true } }, before its ready)
// is told to give its agents nothing new meanwhile either. A steer is delivered once that frame has said that its agent
// was given it, and isn't if the frame goes first; a frame that doesn't say is sent none (the message waits its turn).
// The answers themselves come from the page's own tools (`call`): the address-based file tools and the run verbs.
//
// My files in that Linux (/cloud): a frame that can mount it says { mount: { can: true } }, and is told { mount: { on } }
// when the page offers it (`cloud.on()`), with a line about it in the grant's instructions. From then on each operation of
// the mounted file system comes as { file: { id, op, args, body? } } (FILE_OPS below, each argument checked) and is
// answered { filed: { id, value | bytes | code, message } }. Linux is one machine for every chat here, so an operation
// can't say whose it is: it is answered only while a turn of this port runs (not one the person stopped), and `cloud.op`
// is given all of those, for what every one of them may.

import { CLOUD_ROOT } from "./cloud-at";
import { modelsOf, paidOf } from "./agent-chat/usage";
import { DRAWN_MAX } from "./drawn";
import { cleanPictures, leftNote, olderNote, SHORT_NOTE, type MessagePictures, type Picture } from "./message-pictures";

export const FRAME_PROTOCOL = 1;
export type AgentId = "claude" | "codex";
export const ACTOR: Readonly<Record<AgentId, string>> = Object.freeze({ claude: "agent:claude-in-browser", codex: "agent:codex-in-browser" });
export type ToolSchema = { name: string; description: string; inputSchema: Record<string, unknown> };
export type ToolGrant = { tools: ToolSchema[]; instructions: string };
export type ToolContent = { type: "text"; text: string } | { type: "image"; data: string; mimeType: "image/png" | "image/jpeg" };
export type ToolResult = { content: ToolContent[]; isError?: boolean };
export type FrameCall = { chat: string; agent: AgentId; actor: string; name: string; args: Record<string, unknown> };
export type CodexModel = { slug: string; name: string; efforts: string[]; isDefault: boolean; defaultEffort: string | null };
export type Draft = Record<string, unknown> & { type: string };
export type FrameTurn = { interrupt(): void; answer(): void; /** false: it can't take one now. Else whether its agent was given it: false once the turn ended or the frame went first */
  steer(text: string, pictures?: Promise<MessagePictures> | null): false | Promise<boolean>; done: Promise<void> };

/** How the page's terminals look now: a frame that knows of it ({ dressed: {} } is its answer) draws its terminal so, with no
 *  head or colours of its own; an older one refuses it, and looks as it always has. */
export type FrameLook = { light: boolean; /** xterm's names for them, each #rrggbb */ colors: Record<string, string> };

/** Linux's memory there, in MiB: the sizes offered; what the Linux that runs was asked for (0: a size for the device) and
 *  has (null: none runs yet). */
export type FrameMemory = { sizes: number[]; asked: number; runs: number | null };

type PortLike = { postMessage(m: unknown): void; onmessage: ((e: { data: unknown; ports?: readonly unknown[] }) => void) | null; close?(): void };
type ChannelLike = { port1: PortLike; port2: unknown };
type WindowLike = { postMessage(m: unknown, targetOrigin: string, transfer?: unknown[]): void };
/** An operation of the file system mounted at /cloud, checked; and its answer. */
export type FileOp = { op: string; args: Record<string, unknown>; body?: Uint8Array };
export type FileAnswer = { value: unknown } | { bytes: Uint8Array } | { code: string; message: string };
/** A turn running in the frame now. */
export type AtWork = { chat: string; agent: AgentId; actor: string };
export interface FrameHostOptions {
  /** the page's window: where the frame's hello arrives */
  win: { addEventListener(t: "message", f: (e: MessageEvent) => void): void; removeEventListener(t: "message", f: (e: MessageEvent) => void): void };
  /** the frame element (its contentWindow is the one window whose hello counts) */
  frame: { readonly contentWindow: WindowLike | null };
  /** the Linux origin, exactly */
  origin: string;
  /** what the guest may use now: the tools listed to its MCP servers, and the lines its instructions get about them */
  grant(): ToolGrant;
  /** the look for its terminal, if the page has one for it */
  look?(): FrameLook | null;
  /** the memory the person chose for Linux, in MiB (0: a size for the device); an older frame refuses it */
  memory?(): number;
  /** what the frame says of it (an older one never does) */
  sized?(m: FrameMemory): void;
  /** it draws itself so now */
  dressed?(): void;
  /** a checked call's answer (never throws for a refusal: an isError result) */
  call(c: FrameCall, signal: AbortSignal): Promise<ToolResult>;
  ready?(v: { claude: string; codex: string }): void;
  status?(s: { text: string; frac: number | null; short: string }): void;
  show?(on: boolean): void;
  catalog?(codex: CodexModel[]): void;
  /** Whether anything new may go to the frame now: a turn, a word to one, its terminal. What may not waits here (release),
   *  and never goes if the frame is closed first. Asked at each, also as a frame is ready; absent: always */
  may?(): boolean;
  /** a message went without a picture, and is so long that its agent couldn't be told */
  unsaid?(chat: string): void;
  /** the site says to the frame that it can't be used now: another account is signed in, this one may not, nobody is
   *  (said before its turns end, so nothing that waits is sent there; `text`: in words) */
  off?(why: "other" | "off" | "out", text: string): void;
  /** Linux is there, and what is made in it is kept in this browser; or (false) it goes with the page */
  lasts?(on: boolean): void;
  /** the frame went away with turns running (they are ended) */
  lost?(): void;
  /** a message the frame refused (this page sent something it didn't take) */
  refused?(why: string): void;
  /** a message from the frame this page refused (for tests and the console) */
  dropped?(why: string): void;
  /** My files at /cloud there: whether it's offered now; the line the agents are told; an operation, by the turns at work
   *  (one or more); the person pressed Stop (its programs may be
   *  ended in the middle of a file from now on); and a turn's end (`cut`: it was stopped, or failed), with the turns still
   *  at work, and whether another is being stopped */
  cloud?: { on(): boolean; says: string; op(f: FileOp, who: AtWork[]): Promise<FileAnswer>; stopping(): void; ended(cut: boolean, left: AtWork[], stopping: boolean): void };
  /** a picture Codex drew in its turn in `chat`: kept, and where it is and its size; or why it isn't, in words */
  drew?(chat: string, bytes: Uint8Array): Promise<{ path: string; w: number; h: number } | { why: string }>;
  /** for tests: how long a picture may take to be kept */
  drewMs?: number;
  /** for tests: the channel to hand over */
  channel?(): ChannelLike;
}
export interface FrameHost {
  /** a turn of `agent` in `chat`; its events go to `emit` (checked first), ended once. `accepted`: told once, when the
   *  frame shows its agent took the prompt (steerable, or its first text, tool call or usage, or completed); never for a
   *  turn that ended before that (its agent failed to start, it was stopped while queued). `pictures`: the message's,
   *  being read; the turn is sent once they are */
  turn(t: { chat: string; agent: AgentId; model: string; effort: string; prompt: string; pictures?: Promise<MessagePictures> | null; /** text of the page's to go after the prompt, once it's there and if there's room */ more?: Promise<string>; /** whether that may still go: asked as the turn is sent, which may be long after */ still?: () => boolean }, emit: (d: Draft) => void, accepted?: (/** whether `more` went with it */ more: boolean) => void): FrameTurn;
  /** the chat's agent forgets (a new session or thread at its next turn) */
  clear(chat: string): void;
  /** boot Linux if needed and show its terminal */
  terminal(): void;
  /** what `may` says has changed: what waited goes, or the frame is told to give its agents nothing new meanwhile */
  release(): void;
  /** send the grant again (it changed) */
  regrant(): void;
  /** send the look again (it changed) */
  relook(): void;
  /** send the memory chosen again (it changed): it's for the next start */
  resize(): void;
  /** Linux there written to its disk and ended, for another tab to have it: true once the frame says so. False: it couldn't
   *  be written, or the frame didn't say (an older one doesn't know this), and nothing was given up. */
  leave(): Promise<boolean>;
  /** closed, as `close`: at once nothing goes there and nothing it says or asks is heard. But its Linux may write its disk
   *  and end first: the answer comes then, or after END_MS, and only then is the frame to be taken away (that ends its Linux
   *  whatever it does). False: it hasn't said that its disk is written */
  end(why?: string): Promise<boolean>;
  /** whether the frame took the port */
  connected(): boolean;
  /** the chats with a turn running in the frame now */
  running(): string[];
  /** `why`: what the turns that end with it say */
  close(why?: string): void;
}

// ---- the rules
const isObj = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v) && Object.getPrototypeOf(v) === Object.prototype;
const oneKey = (m: unknown): string | null => { if (!isObj(m)) return null; const k = Object.keys(m); return k.length === 1 ? k[0] : null; };
const keysAre = (o: unknown, need: string[], may: string[] = []): o is Record<string, unknown> => isObj(o) && need.every((k) => Object.hasOwn(o, k)) && Object.keys(o).every((k) => need.includes(k) || may.includes(k));
const str = (v: unknown, max: number): v is string => typeof v === "string" && v.length <= max;
const int = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0 && (v as number) < 2 ** 31;
export const okChat = (id: unknown): id is string => typeof id === "string" && /^[\w.-]{1,100}$/.test(id);
export const okArg = (v: unknown): v is string => typeof v === "string" && /^[A-Za-z0-9._-]{1,64}$/.test(v);
const TOOL_NAME = /^[a-z][a-z0-9_]{0,63}$/;
const VERSION = /^\d{1,4}\.\d{1,4}\.\d{1,6}$/;
export const MAX_TEXT = 4 << 20;
/** a turn's prompt, at most (the frame refuses a longer one, or an empty one, as `malformed turn`, naming no turn) */
export const MAX_PROMPT = 1 << 20;
const CUT = "\n[cut at 4 MiB]";
const MAX_IMAGE = 2 << 20;
const jsonSize = (v: unknown) => { try { return JSON.stringify(v).length; } catch { return Infinity; } };
const ACTORS = new Map(Object.entries(ACTOR).map(([a, x]) => [x, a as AgentId]));

/** A turn event from the frame, rebuilt from its checked fields alone; null if it isn't one the frame may send. */
export function cleanDraft(d: unknown): Draft | null {
  if (!isObj(d) || typeof d.type !== "string") return null;
  const n = (v: unknown) => int(v);
  switch (d.type) {
    case "turn_started": return keysAre(d, ["type"]) ? { type: "turn_started" } : null;
    case "turn_info":
      return keysAre(d, ["type"], ["model", "effort"]) && (d.model === undefined || okArg(d.model)) && (d.effort === undefined || okArg(d.effort))
        ? { type: "turn_info", ...(d.model !== undefined ? { model: d.model } : {}), ...(d.effort !== undefined ? { effort: d.effort } : {}) } : null;
    case "thinking_delta": return keysAre(d, ["type", "text"]) && str(d.text, 1 << 20) ? { type: "thinking_delta", text: d.text } : null;
    case "message_revised": return keysAre(d, ["type", "message", "revision"]) && str(d.message, 256) && n(d.revision) ? { type: "message_revised", message: d.message, revision: d.revision } : null;
    case "text_delta": return keysAre(d, ["type", "message", "revision", "text"]) && str(d.message, 256) && n(d.revision) && str(d.text, MAX_TEXT) ? { type: "text_delta", message: d.message, revision: d.revision, text: d.text } : null;
    case "tool_call_started":
      return keysAre(d, ["type", "call", "tool"], ["name", "summary"]) && str(d.call, 256) && str(d.tool, 256) && (d.name === undefined || str(d.name, 256)) && (d.summary === undefined || str(d.summary, 256))
        ? { type: "tool_call_started", call: d.call, tool: d.tool, ...(d.name !== undefined ? { name: d.name } : {}), ...(d.summary !== undefined ? { summary: d.summary } : {}) } : null;
    case "tool_call_finished":
      return keysAre(d, ["type", "call", "status", "duration_ms"], ["summary", "body", "body_cut"]) && str(d.call, 256) && (d.status === "ok" || d.status === "error") && n(d.duration_ms) &&
        (d.summary === undefined || str(d.summary, 256)) && (d.body === undefined || str(d.body, 64 << 10)) && (d.body_cut === undefined || typeof d.body_cut === "boolean")
        ? { type: "tool_call_finished", call: d.call, status: d.status, duration_ms: d.duration_ms, ...(d.summary !== undefined ? { summary: d.summary } : {}), ...(d.body !== undefined ? { body: d.body } : {}), ...(d.body_cut === true ? { body_cut: true } : {}) } : null;
    case "turn_usage": {
      const u = d.usage;
      const ks = ["input_tokens", "output_tokens", "cache_read_tokens", "cache_write_tokens"];
      return keysAre(d, ["type", "usage"], ["models", "paid", "duration_ms"]) && keysAre(u, ["input_tokens", "output_tokens"], ["cache_read_tokens", "cache_write_tokens"]) && ks.every((k) => u[k] === undefined || n(u[k]))
        ? { type: "turn_usage", usage: Object.fromEntries(ks.filter((k) => u[k] !== undefined).map((k) => [k, u[k]])), ...(d.models !== undefined ? { models: modelsOf(d.models) } : {}), ...(paidOf(d.paid) ? { paid: paidOf(d.paid) } : {}), ...(n(d.duration_ms) ? { duration_ms: d.duration_ms } : {}) } : null;
    }
    case "turn_error": return keysAre(d, ["type", "code", "message"]) && okArg(d.code) && str(d.message, 2000) ? { type: "turn_error", code: d.code, message: d.message } : null;
    case "turn_finished": return keysAre(d, ["type", "outcome"]) && (d.outcome === "completed" || d.outcome === "interrupted" || d.outcome === "error") ? { type: "turn_finished", outcome: d.outcome } : null;
  }
  return null;
}
/** A tool's answer as the frame may be given it: bounded text, or a PNG or JPEG image as base64. */
export function cleanResult(r: ToolResult): ToolResult {
  const content = (Array.isArray(r?.content) ? r.content : []).slice(0, 8).flatMap((c): ToolContent[] => {
    if (c?.type === "text" && typeof c.text === "string") return [{ type: "text", text: c.text.length > MAX_TEXT ? c.text.slice(0, MAX_TEXT - CUT.length) + CUT : c.text }];
    if (c?.type === "image" && typeof c.data === "string" && c.data.length <= MAX_IMAGE && /^[A-Za-z0-9+/]+=*$/.test(c.data) && (c.mimeType === "image/png" || c.mimeType === "image/jpeg")) return [{ type: "image", data: c.data, mimeType: c.mimeType }];
    return [];
  });
  return { content: content.length ? content : [{ type: "text", text: r?.isError ? "refused" : "no answer" }], ...(r?.isError ? { isError: true } : {}) };
}
const refusal = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
/** Pictures drawn in one turn that are shown, at most. */
export const MAX_DRAWN = 50;
/** The operations below /cloud, and each argument's rule. */
export const MAX_FILE_PART = 4 << 20;
/** Operations asked and not yet answered, at most (Linux itself asks far fewer at once). */
export const MAX_FILE_OPS = 512;
const okMiB = (n: unknown): n is number => int(n) && n >= 1 && n <= 65536;
const okPath = (p: unknown): p is string => str(p, 4096) && !p.includes("\0") && (p === CLOUD_ROOT || (p.startsWith(`${CLOUD_ROOT}/`) && p.slice(1).split("/").every((x) => x !== "" && x !== "." && x !== "..")));
const okHandle = (h: unknown): h is number => int(h) && h > 0;
const okPos = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0;
const okBool = (b: unknown): b is boolean => typeof b === "boolean";
const FILE_OPS: Record<string, Record<string, (v: unknown) => boolean>> = {
  stat: { path: okPath }, list: { path: okPath }, open: { path: okPath, write: okBool, trunc: okBool }, create: { path: okPath },
  read: { h: okHandle, pos: okPos, max: (n) => okPos(n) && n <= MAX_FILE_PART }, fstat: { h: okHandle }, write: { h: okHandle, pos: okPos }, size: { h: okHandle, size: okPos },
  truncate: { path: okPath, size: okPos }, sync: { h: okHandle }, close: { h: okHandle },
  mkdir: { path: okPath }, remove: { path: okPath }, rename: { from: okPath, to: okPath },
};
const okFile = (f: unknown): boolean => {
  if (!keysAre(f, ["id", "op", "args"], ["body"]) || !int(f.id) || typeof f.op !== "string" || !Object.hasOwn(FILE_OPS, f.op)) return false;
  const rule = FILE_OPS[f.op], a = f.args;
  if (!keysAre(a, Object.keys(rule)) || !Object.keys(rule).every((k) => rule[k](a[k]))) return false;
  return f.op === "write" ? f.body instanceof Uint8Array && f.body.buffer instanceof ArrayBuffer && f.body.length <= MAX_FILE_PART : !Object.hasOwn(f, "body");
};
/** The rules for what the frame sends. */
const IN: Record<string, (v: any) => boolean> = {
  ready: (r) => keysAre(r, ["v", "claude", "codex"]) && r.v === FRAME_PROTOCOL && str(r.claude, 32) && VERSION.test(r.claude) && str(r.codex, 32) && VERSION.test(r.codex),
  takes: (t) => keysAre(t, ["pictures"]) && t.pictures === true,
  off: (x) => keysAre(x, ["why", "text"]) && (x.why === "other" || x.why === "off" || x.why === "out") && str(x.text, 300),
  status: (s) => keysAre(s, ["text", "frac", "short"]) && str(s.text, 2000) && str(s.short, 80) && (s.frac === null || (typeof s.frac === "number" && s.frac >= 0 && s.frac <= 1)),
  show: (s) => keysAre(s, ["on"]) && typeof s.on === "boolean",
  event: (e) => keysAre(e, ["turn", "draft"]) && int(e.turn) && isObj(e.draft),
  steerable: (s) => keysAre(s, ["turn", "on"]) && int(s.turn) && typeof s.on === "boolean",
  tells: (t) => keysAre(t, ["steers"]) && t.steers === true,
  steered: (s) => keysAre(s, ["turn", "n", "ok"]) && int(s.turn) && int(s.n) && typeof s.ok === "boolean",
  catalog: (c) => keysAre(c, ["codex"]) && Array.isArray(c.codex) && c.codex.length <= 40 && c.codex.every((m: unknown) =>
    keysAre(m, ["slug", "name", "efforts", "isDefault", "defaultEffort"]) && okArg(m.slug) && str(m.name, 60) && Array.isArray(m.efforts) && m.efforts.length <= 8 && (m.efforts as unknown[]).every(okArg) &&
    typeof m.isDefault === "boolean" && (m.defaultEffort === null || okArg(m.defaultEffort))),
  call: (c) => keysAre(c, ["id", "chat", "actor", "name", "args"]) && int(c.id) && okChat(c.chat) && typeof c.actor === "string" && ACTORS.has(c.actor) && typeof c.name === "string" && TOOL_NAME.test(c.name) && isObj(c.args) && jsonSize(c.args) <= MAX_TEXT + 65536,
  mount: (c) => keysAre(c, ["can"]) && c.can === true,
  file: okFile,
  refused: (r) => keysAre(r, ["why"]) && str(r.why, 200),
  memory: (m) => keysAre(m, ["sizes", "asked", "runs"]) && Array.isArray(m.sizes) && m.sizes.length >= 1 && m.sizes.length <= 8 && (m.sizes as unknown[]).every(okMiB) && (m.asked === 0 || okMiB(m.asked)) && (m.runs === null || okMiB(m.runs)),
  dressed: (d) => keysAre(d, []),
  lasts: (l) => keysAre(l, ["on"]) && typeof l.on === "boolean",
  left: (l) => keysAre(l, ["ok"]) && typeof l.ok === "boolean",
  drew: (d) => keysAre(d, ["turn", "call", "bytes"]) && int(d.turn) && str(d.call, 256) && d.bytes instanceof Uint8Array && d.bytes.buffer instanceof ArrayBuffer && d.bytes.length <= DRAWN_MAX,
};
/** How long the frame may take to write its disk, twice, and end Linux. */
const LEAVE_MS = 45_000;
/** How long the page keeps a frame it has closed, out of sight, for its Linux to write its disk and end. */
export const END_MS = 10_000;

/** Host the frame: wait for its hello, hand it a port, and serve it under the grant. */
export function hostFrame(o: FrameHostOptions): FrameHost {
  let port: PortLike | null = null;
  const pending: unknown[] = [];
  let nextTurn = 0;
  // (gen: the port the turn was sent on, numbered as ports are handed over; 0 while it waits for one. A call is answered
  //  only for a chat whose turn was sent on the port it came from)
  //  msg: the turn message itself, while it waits in `pending` for a port (taken out if the turn ends first)
  //  held: it waits for its pictures, so it isn't in `pending` yet; wake: ends its wait for a frame's ready;
  //  steers: the steers before, while one waits for its own; stopping: the person pressed Stop, so those waiting don't go
  //  drew: a picture that came, for the call about to end; keeping: those being kept, which the turn's end waits for
  type Running = { drew?: { call: string; bytes: Uint8Array }; drawn?: number; keeping?: Promise<void>; chat: string; agent: AgentId; emit: (d: Draft) => void; steerable: boolean; end: () => void; ac: AbortController; gen: number; msg: unknown; accepted?: (more: boolean) => void; more?: boolean; held?: boolean; wake?: () => void; steers?: Promise<void>; stopping?: boolean };
  // (whether the frame on this port takes pictures; and the turns with pictures waiting for its ready, which tells)
  let takes = false, readied = false;
  // (whether it says of each steer whether its agent was given it: to one that doesn't, none is sent, for nobody could
  //  say what became of it; and those it hasn't spoken of yet, by their numbers. `held`: it was told to give nothing new)
  let tells = false, held = false, steerNo = 0;
  const steers = new Map<number, (given: boolean) => void>();
  const steerless = () => { for (const f of [...steers.values()]) f(false); };
  const atReady = new Set<() => void>();
  // (whether the frame on this port can mount /cloud, whether it was told to, and its operations not yet answered)
  let canCloud = false, cloudOn = false, asked = 0;
  /** the file operations asked on this port and not answered yet */
  const onWay = new Set<number>();
  /** those who asked it to leave, till it says */
  let leaving: ((ok: boolean) => void) | null = null;
  let portGen = 0;
  const turns = new Map<number, Running>();
  /** a turn with the page's own text after its prompt: takes that away, if it may no longer go */
  const without = new WeakMap<object, () => void>();
  /** The one way out for what begins something there or goes to an agent. */
  const send = (m: unknown) => { pending.push(m); release(); };
  function release() {
    const may = o.may?.() ?? true;
    if (port && tells && held === may) { held = !may; port.postMessage({ hold: { on: held } }); }
    if (!port || !may) return;
    for (const m of pending.splice(0)) { without.get(m as object)?.(); port.postMessage(m); }
  }
  const stop = (id: number) => { port?.postMessage({ interrupt: { turn: id } }); };
  const relook = () => { const l = o.look?.(); if (port && l) port.postMessage({ look: { light: l.light, colors: { ...l.colors } } }); };
  const resize = () => { const mib = o.memory?.(); if (port && mib !== undefined) port.postMessage({ memory: { mib } }); };
  const drop = (why: string) => { o.dropped?.(why); if (port) port.postMessage({ refused: { why } }); };
  /** The frame took this turn's prompt: said once. */
  const took = (t: Running) => { const f = t.accepted; t.accepted = undefined; f?.(t.more === true); };
  /** A turn still waiting for a port: taken out of the queue (never sent); true if it was there. */
  const unqueue = (t: Running) => { if (t.held) { t.held = false; t.wake?.(); return true; } const i = pending.indexOf(t.msg); if (i < 0) return false; pending.splice(i, 1); return true; };
  /** The words and pictures that go to this frame: its pictures checked, and what the agent is told of those that don't. */
  const withPictures = (chat: string, text: string, m: MessagePictures): { text: string; pictures?: Picture[] } => {
    const { pictures, left } = cleanPictures(m);
    const note = leftNote(left) + (takes ? "" : olderNote(pictures)), said = [note, note && SHORT_NOTE].find((n) => text.length + n.length <= MAX_PROMPT);
    // (a message with no room for a word more goes as it is: the person is told instead)
    if (said === undefined) o.unsaid?.(chat);
    return { text: text + (said ?? ""), ...(takes && pictures.length ? { pictures } : {}) };
  };
  /** The turns at work on this port (one the person stopped isn't, from that moment). */
  const atWork = (): AtWork[] => [...turns.values()].filter((t) => t.gen && t.gen === portGen && !t.stopping).map((t) => ({ chat: t.chat, agent: t.agent, actor: ACTOR[t.agent] }));
  const ended = (t: Running, cut: boolean) => { if (t.gen) o.cloud?.ended(cut, atWork(), [...turns.values()].some((x) => x.gen === portGen && !!x.stopping)); };
  /** The grant, and whether /cloud is there, as they are now. */
  const tellGrant = (p: PortLike) => {
    const g = o.grant();
    cloudOn = canCloud && !!o.cloud?.on();
    p.postMessage({ grant: cloudOn ? { tools: g.tools, instructions: `${g.instructions} ${o.cloud!.says}`.trim() } : g });
    if (canCloud) p.postMessage({ mount: { on: cloudOn } });
  };
  /** Every running turn ended here (the frame went away): an error, and turn_finished, once each. */
  const endAll = (message: string) => {
    steerless();
    for (const [id, t] of [...turns]) {
      turns.delete(id);
      t.held = false; t.wake?.();
      t.ac.abort();
      t.emit({ type: "turn_error", code: "linux", message });
      t.emit({ type: "turn_finished", outcome: "error" });
      t.end();
      ended(t, true);
    }
  };
  const onHello = (e: MessageEvent) => {
    const w = o.frame.contentWindow;
    if (!w || e.source !== w || e.origin !== o.origin) return;
    if (oneKey(e.data) !== "hello" || !keysAre(e.data.hello, ["v"]) || e.data.hello.v !== FRAME_PROTOCOL) return;
    // (the frame loaded again: what ran in the one before is gone, and so is what still waited for it, a turn ended here or
    //  a word to one: this frame is never given those, only a terminal asked for)
    if (port) pending.push(...pending.splice(0).filter((m) => !["turn", "steer"].includes(oneKey(m)!)));
    if (port) { steerless(); if (turns.size) { endAll("Linux in this tab restarted; this turn stopped."); o.lost?.(); } try { port.close?.(); } catch {} port = null; }
    const ch = o.channel?.() ?? (new MessageChannel() as unknown as ChannelLike);
    const mine = ch.port1;
    ch.port1.onmessage = (e) => onPort(e, mine);
    w.postMessage({ connect: { v: FRAME_PROTOCOL } }, o.origin, [ch.port2]);
    port = ch.port1;
    portGen++;
    takes = readied = tells = held = canCloud = false;
    asked = 0; onWay.clear();
    // (turns asked for before any port: sent now, on this one; one waiting for its pictures, when it is sent)
    for (const t of turns.values()) if (!t.gen && !t.held) t.gen = portGen;
    tellGrant(port);
    // (before what was asked for: it's drawn so from the start)
    relook();
    if (o.memory?.()) resize();
    release();
  };
  o.win.addEventListener("message", onHello);

  async function onCall(c: { id: number; chat: string; actor: string; name: string; args: Record<string, unknown> }, from: PortLike) {
    const agent = ACTORS.get(c.actor)!;
    // (answered only on the port the call came from, while it is still this page's port: the frame numbers its calls
    //  afresh when it loads again, so an old call's answer on the new port would answer a new call of the same id)
    const answer = (r: ToolResult) => { if (port === from) from.postMessage({ result: { id: c.id, ...cleanResult(r) } }); };
    const t = [...turns.values()].find((x) => x.chat === c.chat);
    // (the grant: a running turn of this page's, of that chat, by that agent; a tool it names)
    if (!t || t.agent !== agent || !t.gen || t.gen !== portGen) return answer(refusal("Sagebrush's tools answer only during a turn of this chat's agent."));
    if (!o.grant().tools.some((x) => x.name === c.name)) return answer(refusal(`no tool ${c.name}`));
    let r: ToolResult;
    try { r = await o.call({ chat: c.chat, agent, actor: c.actor, name: c.name, args: c.args }, t.ac.signal); }
    catch (e) { r = refusal(String((e as Error)?.message ?? e).slice(0, 2000)); }
    if (t.ac.signal.aborted) r = refusal("The turn ended before this answered.");
    answer(r);
  }
  /** An operation below /cloud: answered on the port it came from, and only while some turn is at work, before and after. */
  async function onFile(f: { id: number } & FileOp, from: PortLike) {
    const no = (code: string, message: string): FileAnswer => ({ code, message });
    const over = no("EACCES", "My files are there only while an agent works on a turn.");
    const answer = (r: FileAnswer) => { if (port === from) from.postMessage({ filed: "bytes" in r ? { id: f.id, bytes: r.bytes } : "code" in r ? { id: f.id, code: r.code, message: r.message.slice(0, 2000) } : { id: f.id, value: r.value } }); };
    if (!cloudOn || !o.cloud?.on()) return answer(no("EACCES", "My files aren't open to Linux in this tab now."));
    const who = atWork();
    if (!who.length) return answer(over);
    if (asked >= MAX_FILE_OPS) return answer(no("EBUSY", "too many operations at once"));
    asked++; onWay.add(f.id);
    let r: FileAnswer;
    try { r = await o.cloud.op({ op: f.op, args: f.args, ...(f.body ? { body: f.body } : {}) }, who); }
    catch (e) { r = no("EIO", String((e as Error)?.message ?? e)); }
    if (port !== from) return;
    asked--; onWay.delete(f.id);
    answer(atWork().length ? r : over);
  }
  /** The end of a call that drew `bytes`, said once the picture is kept (or why it isn't: the step says so). */
  async function keep(id: number, t: Running, d: Draft, bytes: Uint8Array) {
    t.drawn = (t.drawn ?? 0) + 1;
    let late: ReturnType<typeof setTimeout> | undefined;
    const no = (e?: unknown) => ({ why: `drawn, but it couldn't be kept here${typeof (e as { code?: unknown } | null)?.code === "string" ? ` (${(e as { code: string }).code.slice(0, 40)})` : ""}` });
    const p = t.drawn > MAX_DRAWN ? { why: `drawn, but only ${MAX_DRAWN} of a turn's pictures are shown` }
      : await Promise.race([Promise.resolve().then(() => o.drew!(t.chat, bytes)).catch(no), new Promise<{ why: string }>((r) => { late = setTimeout(() => r(no()), o.drewMs ?? 10_000); })]);
    clearTimeout(late);
    if (turns.get(id) !== t) return;
    t.emit("why" in p ? { ...d, status: "error", summary: p.why, body: `${d.body ?? ""}\n\n── output ──\n${p.why}`.trim() } : { ...d, picture: p });
  }
  function onPort(e: { data: unknown; ports?: readonly unknown[] }, from: PortLike) {
    if (from !== port) return;
    const m = e.data, k = oneKey(m);
    if (!k || !Object.hasOwn(IN, k) || e.ports?.length || !IN[k]((m as Record<string, unknown>)[k])) return drop(k && Object.hasOwn(IN, k) ? `malformed ${k}` : "unknown message");
    const v = (m as Record<string, any>)[k];
    switch (k) {
      case "takes": takes = true; return;
      case "tells": tells = true; return release();
      case "steered": return steers.get(v.n)?.(v.ok);
      case "off": return o.off?.(v.why, v.text);
      case "ready": { readied = true; for (const f of [...atReady]) f(); return o.ready?.({ claude: v.claude, codex: v.codex }); }
      case "status": return o.status?.({ text: v.text, frac: v.frac, short: v.short });
      case "show": return o.show?.(v.on);
      case "catalog": return o.catalog?.(v.codex.map((x: CodexModel) => ({ slug: x.slug, name: x.name, efforts: [...x.efforts], isDefault: x.isDefault, defaultEffort: x.defaultEffort })));
      case "memory": return o.sized?.({ sizes: [...v.sizes], asked: v.asked, runs: v.runs });
      case "dressed": return o.dressed?.();
      case "lasts": return o.lasts?.(v.on);
      case "left": return leaving?.(v.ok);
      case "refused": return o.refused?.(v.why);
      case "steerable": { const t = turns.get(v.turn); if (t) { t.steerable = v.on; if (v.on) took(t); } return; }
      case "call": return void onCall(v, from);
      case "mount": canCloud = true; if (o.cloud) tellGrant(from); return;
      case "file": return void onFile(v, from);
      case "event": {
        const t = turns.get(v.turn);
        if (!t) return drop("event for no running turn");
        const d = cleanDraft(v.draft);
        if (!d) return drop("malformed event");
        if (d.type === "text_delta" || d.type === "tool_call_started" || d.type === "turn_usage" || (d.type === "turn_finished" && d.outcome === "completed")) took(t);
        const drew = t.drew;
        t.drew = undefined;
        if (drew && d.type === "tool_call_finished" && d.call === drew.call && d.status === "ok") {
          t.keeping = Promise.all([t.keeping, keep(v.turn, t, d, drew.bytes)]).then(() => {});
          return;
        }
        const say = () => {
          t.emit(d);
          if (d.type === "turn_finished") { turns.delete(v.turn); t.ac.abort(); t.end(); ended(t, d.outcome !== "completed"); }
        };
        // (its pictures first: a call that hasn't ended when its turn does never will)
        if (d.type === "turn_finished" && t.keeping) { t.steerable = false; void t.keeping.then(() => { if (turns.get(v.turn) === t) say(); }); } else say();
        return;
      }
      case "drew": {
        const t = turns.get(v.turn);
        if (!t || t.agent !== "codex" || !o.drew) return drop("a picture for no running turn of Codex's");
        t.drew = { call: v.call, bytes: v.bytes };
        return;
      }
    }
  }

  return {
    turn(t, emit, accepted) {
      const id = ++nextTurn;
      let end!: () => void;
      const done = new Promise<void>((r) => (end = r));
      // (a prompt the frame would refuse (it says only "malformed turn", naming no turn): ended here, said, never sent)
      if (typeof t.prompt !== "string" || !t.prompt || t.prompt.length > MAX_PROMPT) {
        emit({ type: "turn_started" });
        emit({ type: "turn_error", code: "too_long", message: t.prompt ? `This message is too long for the agent in your browser: at most ${MAX_PROMPT.toLocaleString("en-US")} characters, with any conversation given to it at a switch. Nothing was sent.` : "Nothing to send." });
        emit({ type: "turn_finished", outcome: "error" });
        end();
        return { interrupt() {}, answer() {}, steer: () => false, done };
      }
      const msg = { turn: { id, chat: t.chat, agent: t.agent, model: okArg(t.model) ? t.model : "", effort: okArg(t.effort) ? t.effort : "", prompt: t.prompt } };
      const me: Running = { chat: t.chat, agent: t.agent, emit, steerable: false, end, ac: new AbortController(), gen: port && !t.pictures && !t.more ? portGen : 0, msg, ...(t.pictures || t.more ? { held: true } : {}), ...(accepted ? { accepted } : {}) };
      // (one turn per chat here: one still running in the chat is stopped first, as the frame does; one still queued for a
      //  port is taken out, never sent)
      for (const [x, r] of turns) if (r.chat === t.chat) { turns.delete(x); r.ac.abort(); if (!unqueue(r)) stop(x); r.emit({ type: "turn_finished", outcome: "interrupted" }); r.end(); ended(r, true); }
      turns.set(id, me);
      if (!t.pictures && !t.more) send(msg);
      else void (t.pictures ?? Promise.resolve<MessagePictures>({ pictures: [], left: [] })).catch((): MessagePictures => ({ pictures: [], left: [] })).then(async (m) => {
        const more = (await t.more?.catch(() => "")) ?? "";
        // (its wait ends with it, so nothing keeps the pictures of a turn that was stopped)
        if (t.pictures && !readied && turns.get(id) === me && me.held) await new Promise<void>((r) => { const f = () => { atReady.delete(f); me.wake = undefined; r(); }; me.wake = f; atReady.add(f); });
        // (ended meanwhile (Stop, another turn in the chat, the frame gone): never sent)
        if (turns.get(id) !== me || !me.held) return;
        me.held = false;
        const { text, pictures } = withPictures(t.chat, t.prompt, m);
        me.more = !!more && text.length + more.length <= MAX_PROMPT;
        Object.assign(msg.turn, { prompt: me.more ? text + more : text }, pictures ? { pictures } : {});
        if (me.more && t.still) without.set(msg, () => { if (!t.still!()) { me.more = false; Object.assign(msg.turn, { prompt: text }); } });
        me.gen = port ? portGen : 0;
        send(msg);
      });
      return {
        interrupt() {
          if (turns.get(id) !== me) return;
          // (Stop before the frame connected: the turn taken out of the queue and ended here, never sent)
          if (unqueue(me)) { turns.delete(id); me.ac.abort(); emit({ type: "turn_finished", outcome: "interrupted" }); end(); return; }
          if (!me.stopping && me.gen) o.cloud?.stopping();
          me.stopping = true;
          stop(id);
          // (the frame says interrupted; if it doesn't (it's gone), the turn ends here anyway)
          setTimeout(() => { if (turns.get(id) === me) { turns.delete(id); me.ac.abort(); emit({ type: "turn_finished", outcome: "interrupted" }); end(); ended(me, true); } }, 5000);
        },
        answer() {},
        steer(text, pictures) {
          if (turns.get(id) !== me || !me.steerable || !tells || !(o.may?.() ?? true) || typeof text !== "string" || !text || text.length > MAX_PROMPT) return false;
          const n = ++steerNo;
          const given = new Promise<boolean>((r) => steers.set(n, (ok) => { steers.delete(n); r(ok); }));
          const sent = (s: { text: string; pictures?: Picture[] }) => send({ steer: { turn: id, n, ...s } });
          if (!pictures && !me.steers) { sent({ text }); return given; }
          // (after the steers before it; its turn stopped or ended meanwhile: not given)
          const go = async () => {
            const m = await pictures?.catch(() => null);
            if (turns.get(id) !== me || !me.steerable || me.stopping) return steers.get(n)?.(false);
            sent(m ? withPictures(me.chat, text, m) : { text });
          };
          const mine: Promise<void> = (me.steers ?? Promise.resolve()).then(go).finally(() => { if (me.steers === mine) me.steers = undefined; });
          me.steers = mine;
          return given;
        },
        done,
      };
    },
    // (what an agent forgets: at once, also while nothing may begin, for this frame may go before it may again)
    clear(chat) { if (okChat(chat)) { if (port) port.postMessage({ clear: { chat } }); else send({ clear: { chat } }); } },
    terminal() { send({ terminal: {} }); },
    release,
    relook,
    resize,
    leave() {
      // (nothing of its has begun)
      if (!port || leaving) return Promise.resolve(!leaving);
      const from = port;
      return new Promise<boolean>((r) => {
        const end = (ok: boolean) => { clearTimeout(t); leaving = null; r(ok && port === from); };
        const t = setTimeout(() => end(false), LEAVE_MS);
        leaving = end;
        from.postMessage({ leave: {} });
      });
    },
    regrant() { if (port) tellGrant(port); },
    connected: () => !!port,
    running: () => [...turns.values()].filter((t) => !t.stopping).map((t) => t.chat),
    end(why) {
      const from = port;
      // (its agents stop now, not as Linux ends)
      if (from) for (const [id, t] of turns) if (t.gen === portGen) stop(id);
      port = null;
      this.close(why);
      if (!from) return Promise.resolve(true);
      return new Promise<boolean>((r) => {
        const done = (ok: boolean) => { clearTimeout(t); from.onmessage = null; try { from.close?.(); } catch {} r(ok); };
        const t = setTimeout(() => done(false), END_MS);
        const shut = (id: number) => from.postMessage({ filed: { id, code: "EACCES", message: "Linux in this tab was closed." } });
        from.onmessage = ({ data }) => {
          const k = oneKey(data), v = k && (data as Record<string, any>)[k];
          if (k === "left" && IN.left(v)) done(v.ok);
          // (a program there that still asks for the person's files isn't left waiting: its disk's writing would wait too)
          else if (k === "file" && IN.file(v)) shut(v.id);
        };
        // (nor is it for those it asked before)
        for (const id of onWay) shut(id);
        onWay.clear();
        from.postMessage({ leave: {} });
      });
    },
    close(why = "Linux in this tab was closed.") { o.win.removeEventListener("message", onHello); leaving?.(false); endAll(why); try { port?.close?.(); } catch {} port = null; },
  };
}
