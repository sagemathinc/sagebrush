// The page's side of a pairing with an agent on this computer (design/workspace-agent-protocol.md): a WebSocket
// to sagebrush-mcp on the loopback address, the hello with the code the agent gave, then, once the person has
// granted it something, the workspace verbs the agent calls, each checked here before it reaches the workspace.
//
// The server checks the origin, the code and the framing; it treats the grant as opaque (§2.3, 7).  So this page
// is the only guard on what the agent may touch, and every call passes, in order:
//   1. the frame: at most 8 KiB before the hello has paired, 12 MiB after, measured before it is parsed; strict
//      JSON (no key twice in an object) — else the socket closes (1009, 1007);
//   2. the verb and its params against schema.json (agent-schema.ts);
//   3. the grant (agent-grant.ts): folders, write, expiry;
//   4. the limits: 8 calls in flight, 100 a second (a burst of 200), 8 MiB of contents;
//   5. the workspace, through forAgent: every change credited to agent:<name>.
// Nothing the server sends is ever evaluated. After the hello the page sends it notifications, and, through own()
// (tasks-client.ts, Delegate's tasks.* only), its own requests, whose answers are matched by id.

import { checkCall, badValue, AGENT_LIMITS } from "./agent-schema";
import { editProblem, type NotebookEdit } from "./notebook-edit";
import { authorize, grantFolders, grantProblem, newGrantId, norm, GRANT_ID, type Grant, type TrashEntry } from "./agent-grant";
import { BRANCHES, within } from "./paths";
import { entryUrl } from "./entry-url";
import { IMAGE_BYTES_MAX, isRaster } from "./image-store";
import { MADE_CHANNEL, type TexMade, type TexMayRun, type TexMayRunYes } from "./agent-made-tex";

/** What the hello's result says (the agent's own claims, shown as such). Over a runner (`link`), the agent's
 * agent.ready says it, with `child`: this agent process's identity, bound into every permission digest. */
export type Hello = { protocol: 1; agent: { name: string; client: string; version?: string }; wants: { folders?: string[]; write?: boolean; run?: boolean }; session?: string; features?: string[]; child?: string; log?: { instance: string } };
/** What a page may offer beyond the workspace's verbs, said in its hello and in the agent's: "notebook.edit", an
 * agent's edit of an open notebook by cell (web/workspace/notebook-edit.ts, A12 step 1); "permission.digest", an Allow
 * that carries the digest of the action shown (agent-canon.ts); "run.context", a run verb's call that carries the chat and
 * the turn it came from (`conversation`, `turn_id`), added by the agent's server after the model's arguments, never the
 * model's own (run_notebook in the notebook open on the page runs there only for that chat's running turn);
 * "chat.resume", an agent that keeps each conversation's log and replays what a page missed (its hello's `log` names
 * the run its numbers belong to); "edit.turn", a notebook.edit that carries the turn it came from (`turn_id`, the
 * agent's server's), applied only while that turn is the chat's running one; "chat.steer", an agent that takes a message
 * into its running turn (Steer, step 3); "egress.turn", a web card (the agent's fetch, the built-in search) that also
 * offers "for this turn", its own action and digest (agent-egress.ts);
 * "delegate.1", an agent that takes Delegate's tasks.* requests (pair-delegate-plan-r3.3 §2.5; the page's side is
 * tasks-client.ts); "chat.brief", an agent that drafts a Delegate task's brief from a Pair chat (Delegate briefs);
 * "workspace.image", an agent that takes a raster image's read as `{entry, rev, image: {base64}}` (imageOut). */
export const FEATURES = ["notebook.edit", "permission.digest", "run.context", "chat.resume", "edit.turn", "chat.steer", "egress.turn", "delegate.1", "chat.brief", "delegate.run", "workspace.image"] as const;
/** The `log` an agent's hello or agent.ready names: its run, as the agent's random hex id; anything else, none. */
export const logOf = (v: unknown): { instance: string } | undefined => {
  const i = (v as { instance?: unknown } | null)?.instance;
  return typeof i === "string" && /^[0-9a-f]{8,64}$/.test(i) ? { instance: i } : undefined;
};
/** The pairing's other end on one of the person's computers (agent-relay.ts's AgentLeg), in place of the loopback
 * socket, with its own frame bound, queue and reply slots: what the pairing asks of it. */
export type AgentLink = {
  /** the leg as the pairing's socket; `ended` hears why it ended first */
  socket(ended: (e: { kind: string; why: string }) => void): WebSocket;
  /** an agent.ready: who the agent is (undefined: not one; false: one in an unknown form) */
  ready(msg: any): { agent: Hello["agent"]; features: string[]; child: string; log?: { instance: string } } | false | undefined;
  send(text: string): "ok" | "full" | "over" | "closed";
  /** a reply's place, taken as a call arrives (false: too many owed, the leg ends) */
  owe(): boolean;
  /** an owed reply: the first of `tries` within the leg's bound, else its limit error */
  answer(id: string, tries: unknown[]): void;
  disconnect(): Promise<void>;
};
/** The verbs, as Workspace.forAgent gives them. */
export type AgentVerbs = {
  list(folder: string, opts?: { recursive?: boolean }): Promise<any[]>;
  stat(p: string): Promise<any | undefined | null>;
  read(p: string): Promise<{ entry: any; content: any; rev: number }>;
  write(p: string, content: unknown, opts?: { base?: number }): Promise<{ entry: any; rev: number }>;
  create(p: string, opts?: { content?: unknown; mode?: string }): Promise<any>;
  mkdir(p: string): Promise<any>;
  rename(from: string, to: string): Promise<any>;
  duplicate(p: string, to?: string): Promise<any>;
  remove(p: string): Promise<any>;
  restore(p: string, expect?: any): Promise<any>;
  history(p: string): Promise<any[]>;
  version(p: string, i: number): Promise<Uint8Array>;
  /** The workspace's check at use of a change made elsewhere (notebook.edit): the branches' rule, asked holding its
   * lock, which is kept until the returned release is called (or a few seconds pass). */
  holdChange?(p: string): Promise<() => void>;
  /** The real revision of a number `read` gave at a path (Workspace.forAgent, given.ts). */
  realRev?(p: string, n: number): number;
};
/** git_branch, the page's (git-branch.ts, through Workspace.branchHost), on the pages that offer it: its parameters'
 * and grant checks, and the branch made for the grant `owner`. */
export type GitBranch = {
  params(p: unknown): string | null;
  problem(p: unknown, g: Grant | null, now: number): string | null;
  run(a: { actor: string; name: string; owner: string; folders: string[]; live: () => boolean }): Promise<unknown>;
};
/** The run verbs (chat plan PR 4a: run_notebook, run_file, run_stop), on the pages that offer them (run-holder.ts): the
 * pairing only hands them the call and its side of it (`side`), so a page without runs carries none of their checks. */
export type RunSide = {
  grant: Grant | null; agent: string; actor: string; now(): number;
  /** whether this pairing's grant is in force and is `g` (current()) */
  current(g: Grant | null): boolean;
  live: { state(): PairState; grant(): Grant | null; closeReason(): string };
  onChange(cb: () => void): () => void;
  reply(result: unknown): void; fail(code: string, message: string): void;
  /** the chat and the turn the call came from (run.context), both or neither: as the agent's server said them */
  context?: { conversation: string; turnId: string };
};
export type RunVerbs = { serve(method: string, params: unknown, side: RunSide): Promise<void> };
/** run.context's ids: at most this long (notebook.edit's conversation's bound) */
const RUN_CONTEXT_LENGTH = 128;
export const RUN_VERBS = ["workspace.run_notebook", "workspace.run_file", "workspace.run_stop", "workspace.latex_build"] as const;
/** Where the page keeps grants (Workspace.agentGrants / putAgentGrant). */
export type GrantStore = { agentGrants(): Promise<Record<string, unknown>>; putAgentGrant(id: string, g: unknown | null): Promise<void> };
/** A grant as kept: the grant, and the session secret if the person ticked "Remember this agent". */
export type Kept = { grant: Grant; session?: string; port: number };

export type PairState = "connecting" | "paired" | "granted" | "closed";

const PRE_HELLO_MAX = 8 * 1024;
const enc = new TextEncoder();

/** `text` parsed as strict JSON: what JSON.parse takes, and no object with a key twice (compared as decoded). */
export function parseStrict(text: string): unknown {
  const v = JSON.parse(text);
  // (a scan of the text for each object's keys, strings skipped: JSON.parse said the text is well formed)
  const stack: (Set<string> | null)[] = [];
  let expectKey = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (text[j] !== '"') j += text[j] === "\\" ? 2 : 1;
      const top = stack[stack.length - 1];
      if (top && expectKey) {
        const k = JSON.parse(text.slice(i, j + 1)) as string;
        if (top.has(k)) throw new SyntaxError(`a JSON object repeats the key ${JSON.stringify(k.slice(0, 64))}`);
        top.add(k);
        expectKey = false;
      }
      i = j;
    } else if (c === "{") { stack.push(new Set()); expectKey = true; }
    else if (c === "[") { stack.push(null); }
    else if (c === "}" || c === "]") { stack.pop(); }
    else if (c === "," && stack[stack.length - 1]) expectKey = true;
  }
  return v;
}

/** The bytes of a frame, or more than `max` if it is surely over (a UTF-16 unit is at least one UTF-8 byte). */
const frameBytes = (s: string, max: number) => (s.length > max ? s.length : enc.encode(s).length);

/** An agent name as forAgent takes it: agent:<letters, digits, _ . ->, at most 64. */
export function actorOf(name: string, client: string): string {
  const n = (String(name || client || "agent").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "") || "agent").slice(0, 64);
  return "agent:" + n;
}

/** An entry as an agent sees it: its path, kind and what a person sees of it, nothing internal (ids, refs). With
 * `origin`, and when it has a page of its own (a notebook, a board, a .tex or code file), also `url`: that page on this
 * site, as the file browser opens it (entry-url.ts), for the agent to give the person a link. It comes from this very
 * entry, the one the verb returned under the grant: no other read. */
function entryOut(e: any, origin?: string) {
  if (!e) return null;
  const out: Record<string, unknown> = { path: e.path, kind: e.kind, created: e.created, updated: e.updated };
  for (const k of ["mode", "size", "rev"]) if (e[k] !== undefined) out[k] = e[k];
  // (a board's copy made without some of its pictures: how many, so the agent knows the copy is incomplete)
  if (typeof e.picturesLeft === "number" && e.picturesLeft > 0) out.picturesLeft = e.picturesLeft;
  if (e.trashed) out.trashed = { from: e.trashed.from, at: e.trashed.at };
  const u = origin && !e.trashed ? entryUrl(e) : null;
  if (u) out.url = origin + u;
  return out;
}

const b64 = (u: Uint8Array) => { let s = ""; for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode(...u.subarray(i, i + 0x8000)); return btoa(s); };
const unb64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

/** Contents' size in bytes, the same in both directions: a document's JSON text in UTF-8, a text's UTF-8 bytes,
 * a data file's bytes (base64's decoded length). */
export function contentBytes(c: { json: unknown } | { text: string } | { bytes: Uint8Array }): number {
  if ("json" in c) return enc.encode(JSON.stringify(c.json)).length;
  if ("text" in c) return enc.encode(c.text).length;
  return c.bytes.length;
}
const tooBig = (n: number, what: string) => new AgentError("limit", `${what}: ${n} bytes of contents, at most ${AGENT_LIMITS.maxContentBytes} in one call`);
/** Contents on the wire: a document as {json}; a data file as {text} if it is UTF-8, else {base64}; over 8 MiB
 * refused with their size (never cut). */
function contentOut(kind: string, c: unknown, what: string) {
  const MAX = AGENT_LIMITS.maxContentBytes;
  if (kind === "notebook" || kind === "board") { const n = contentBytes({ json: c }); if (n > MAX) throw tooBig(n, what); return { json: c }; }
  if (typeof c === "string") { const n = contentBytes({ text: c }); if (n > MAX) throw tooBig(n, what); return { text: c }; }
  const u = c instanceof Uint8Array ? c : c instanceof ArrayBuffer ? new Uint8Array(c) : null;
  if (!u) throw new AgentError("storage", "contents in an unknown form");
  if (u.length > MAX) throw tooBig(u.length, what);
  try { return { text: new TextDecoder("utf-8", { fatal: true }).decode(u) }; } catch { return { base64: b64(u) }; }
}
// (an image as an agent with "workspace.image" may see it: the rules shared by every place images are kept, at most
//  IMAGE_BYTES_MAX bytes, so its base64 is at most 5,000,000 characters, the agent's own cap, which it checks again)
export { IMAGE_BYTES_MAX, isRaster };
/** A file's contents as bytes, if they are a raster image's; else null (text, a document, other bytes). */
const imageBytes = (c: unknown): Uint8Array | null => { const u = c instanceof Uint8Array ? c : c instanceof ArrayBuffer ? new Uint8Array(c) : null; return u && isRaster(u) ? u : null; };
const isImageBytes = (c: unknown) => imageBytes(c) !== null;
/** A file's bytes, if they are a raster image (else null, read as before): over IMAGE_BYTES_MAX refused with its size
 * before any encoding. Nothing of the bytes goes into an error. */
function imageOut(c: unknown, what: string): { base64: string } | null {
  const u = imageBytes(c);
  if (!u) return null;
  if (u.length > IMAGE_BYTES_MAX) throw new AgentError("limit", `${what}: an image of ${u.length} bytes, at most ${IMAGE_BYTES_MAX} for an agent to see`);
  return { base64: b64(u) };
}
/** Contents from the wire (8 MiB at most, refused with their size, never cut). */
function contentIn(c: any, what: string): unknown {
  const v = "json" in c ? { json: c.json } : "text" in c ? { text: c.text as string } : { bytes: unb64(c.base64) };
  const n = contentBytes(v);
  if (n > AGENT_LIMITS.maxContentBytes) throw tooBig(n, what);
  return "json" in v ? v.json : "text" in v ? v.text : v.bytes;
}

/** A document an agent created through its pairing: `op` this creation's own id, `ref` a notebook's or board's document
 * id (its identity wherever it moves), `grant` the grant it was created under; a file's `fid` and the revision it was
 * left at, `rev` (a .tex's, for its run once by itself: agent-made-tex.ts). */
export type Created = { op: string; path: string; kind: "notebook" | "board" | "file"; ref?: string; grant: string; updated?: number; fid?: string; rev?: number };
const isTex = (c: Created | null): c is Created & { fid: string; rev: number } => !!c && c.kind === "file" && /\.tex$/i.test(c.path) && typeof c.fid === "string" && typeof c.rev === "number";

export class AgentError extends Error {
  constructor(public code: string, message: string, public extra: Record<string, unknown> = {}) { super(message); }
}

/** The pairing.  `verbsFor(actor)` gives the workspace's verbs credited to `actor` (Workspace.forAgent). */
// (what is said when the grant changed under a call: nothing of what it read, and, for a change, no claim either way)
/** A grant as the server is told it (grant.changed): `delegate` only when on, so an agent that doesn't know it reads
 * the same grant as before. */
const changed = (g: Grant) => ({ id: g.id, agent: g.agent, client: g.client, folders: g.folders, write: g.write, run: g.run, expires: g.expires, ...(g.delegate ? { delegate: true } : {}) });
export const CHANGED_WHILE_RUNNING = "the grant changed or expired while this ran: nothing of it is said (a change may or may not have been made)";

export class AgentPairing {
  state: PairState = "connecting";
  hello: Hello | null = null;
  grant: Grant | null = null;
  changes = 0;
  /** What this agent created last through this pairing (workspace.create, answered under the grant in force): the page's
   * Open for it */
  created: Created | null = null;
  /** The .tex this agent last built (latex_build, done, under the grant in force), at the revision it built, if that
   * revision is still the file's when the build answered: its run once by itself, as a creation's (agent-made-tex.ts) */
  built: Created | null = null;
  closeReason = "";
  // (the editors' channel (agent-made-tex.ts), and the made .tex revisions whose one run has been answered yes)
  private texChan: BroadcastChannel | null = null;
  private texSpent = new Set<string>();
  private sock: WebSocket;
  private verbs: AgentVerbs | null = null;
  private inFlight = 0;
  private tokens: number;
  private refill: number;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private listeners = new Set<() => void>();
  private notified = new Set<(method: string, params: unknown) => void>();
  private pairingId = "";
  private remember = false;
  private helloSent: Promise<Hello>;
  // (A14: the session secret this pairing holds, from the hello or the reload record it was restored from; its
  //  generation, so an older pairing's end can't touch a newer one's record; the record it would restore from after
  //  an involuntary loss, kept in memory only)
  private sessionSecret: string | undefined;
  private readonly gen = ++pairingGen;
  lostRecord: ReloadRecord | null = null;
  /** Why the agent refused this page's hello, where it says (sagebrush-agent 0.8.12 and later, data.reason): another
   * page is paired, a session it doesn't know (it restarted, or another code paired since), or a wrong, spent or
   * expired code; null where it didn't say. */
  refusedFor: "busy" | "unknown-session" | "bad-code" | null = null;
  /** Whether its grant was remembered (kept in IndexedDB with its session, not in a reload record). */
  get remembers(): boolean { return this.remember; }
  private revoked = false;
  /** Access is already off; only removal of the remembered local material remains. */
  cleanup: "revoking" | "pending" | null = null;
  private cleanupJob: Promise<boolean> | null = null;
  private cleanupRetry: ReturnType<typeof setTimeout> | null = null;
  private cleanupWait = 1000;
  // (the page's own requests (Delegate's, tasks-client.ts): who hears their answers)
  private ownAnswers: ((msg: any, bytes: number) => boolean) | null = null;

  /** Over a runner: the leg, the computer's name, and why the leg ended (for the page's words). */
  readonly link: AgentLink | null = null;
  readonly computer: string = "";
  linkEnd: { kind: string; why: string } | null = null;

  constructor(
    readonly port: number,
    how: { code: string } | { session: string; pairingId: string; agent: { name: string; client: string } } | { link: AgentLink; computer: string },
    private opts: { verbsFor: (actor: string, host: { owner: () => string | null; name: string; live: () => boolean }) => AgentVerbs; gitBranch?: GitBranch; gitVerbs?: RunVerbs; store: GrantStore; trashEntry: (p: string) => Promise<TrashEntry | null | undefined>; page: { origin: string; path: string }; now?: () => number; WebSocketImpl?: typeof WebSocket; runVerbs?: RunVerbs; notebookEdit?: (edit: NotebookEdit, may: () => boolean, hold?: () => Promise<() => void>, turnId?: string, by?: { actor: string; name: string }) => Promise<unknown>; onCreated?: (c: Created, p: AgentPairing) => void; egressTurn?: boolean; reload?: { storage: ReloadStorage | null; scope: ReloadScope; leaving: () => boolean } },
  ) {
    if ("link" in how) { this.link = how.link; this.computer = how.computer; }
    else if (!Number.isInteger(port) || port < 1 || port > 65535) throw new AgentError("invalid", "a port is 1 to 65535");
    // (the editors' channel, once the pairing is admitted: agent-made-tex.ts)
    if (typeof BroadcastChannel === "function") { this.texChan = new BroadcastChannel(MADE_CHANNEL); this.texChan.onmessage = (e) => this.texAsked(e.data); }
    const now = this.now();
    this.tokens = AGENT_LIMITS.burst;
    this.refill = now;
    if (this.link) this.sock = this.link.socket((e) => { this.linkEnd = e; });
    else { const WS = opts.WebSocketImpl ?? WebSocket; this.sock = new WS(`ws://127.0.0.1:${port}/sagebrush`); }
    if ("pairingId" in how) { this.pairingId = how.pairingId; this.sessionSecret = how.session; }
    this.helloSent = new Promise<Hello>((resolve, reject) => {
      this.sock.onopen = () => {
        if ("link" in how) return; // (the leg made its own hello; the agent's agent.ready answers here)
        const params: Record<string, unknown> = { protocol: 1, page: opts.page };
        if ("code" in how) params.code = String(how.code).trim().replace(/[\s-]+/g, "");
        else params.session = how.session;
        this.sock.send(JSON.stringify({ jsonrpc: "2.0", id: "p1", method: "hello", params }));
      };
      this.sock.onerror = () => {};
      this.sock.onclose = (e) => {
        const why = this.closeReason || e.reason || (e.code === 1006 ? "the connection failed (is the agent's sagebrush-mcp running, and is this browser allowed to reach it?)" : `closed (${e.code})`);
        this.end(why);
        reject(new AgentError("refused", why));
      };
      this.sock.onmessage = (e) => {
        if (this.state === "closed") return; // (nothing after the end)
        if (typeof e.data !== "string") return this.close(1003, "only text frames");
        const max = this.state === "connecting" ? PRE_HELLO_MAX : AGENT_LIMITS.maxFrameBytes;
        const bytes = frameBytes(e.data, max);
        if (bytes > max) return this.close(1009, `a message over ${max} bytes`);
        let msg: any;
        try { msg = parseStrict(e.data); } catch (err) { return this.close(1007, "not strict JSON: " + (err as Error).message); }
        if (!msg || typeof msg !== "object" || Array.isArray(msg) || msg.jsonrpc !== "2.0") return this.close(1002, "not JSON-RPC 2.0");
        // (over a runner: the agent's agent.ready, on each attach, says who it is and its child, the identity its
        //  permission digests bind; the first one pairs)
        const ready = this.link?.ready(msg);
        if (ready === false) return this.close(1002, "an agent.ready in an unknown form");
        if (ready) {
          if (this.state !== "connecting") { this.hello = { ...this.hello!, log: undefined, ...ready }; this.emit(); return; }
          this.hello = { protocol: 1, wants: { folders: ["/"], write: true }, ...ready };
          this.pairingId = newGrantId(12);
          this.state = "paired";
          this.emit();
          return resolve(this.hello);
        }
        if (this.state === "connecting") {
          if (this.link) return this.close(1002, "a message before the agent was ready");
          if (msg.id !== "p1") return this.close(1002, "the first answer must be the hello's");
          if (msg.error) {
            const m = String(msg.error?.data?.message ?? msg.error?.message ?? "refused").slice(0, 300);
            const why = msg.error?.data?.reason;
            if (why === "busy" || why === "unknown-session" || why === "bad-code") this.refusedFor = why;
            this.end("the agent refused: " + m);
            return reject(new AgentError(String(msg.error?.data?.code ?? "refused"), m));
          }
          const r = msg.result;
          if (!r || r.protocol !== 1 || !r.agent || typeof r.agent.name !== "string") return this.close(1002, "a hello result in an unknown form");
          this.hello = { protocol: 1, agent: { name: String(r.agent.name).slice(0, 80), client: String(r.agent.client ?? "").slice(0, 40), version: r.agent.version ? String(r.agent.version).slice(0, 40) : undefined }, wants: { folders: Array.isArray(r.wants?.folders) ? r.wants.folders.slice(0, 50).map(String) : undefined, write: !!r.wants?.write, run: !!r.wants?.run }, session: typeof r.session === "string" ? r.session : undefined, log: logOf(r.log), features: Array.isArray(r.features) ? r.features.filter((f: unknown): f is string => typeof f === "string" && (FEATURES as readonly string[]).includes(f)) : [], ...(typeof r.child === "string" && /^[A-Za-z0-9_-]{1,128}$/.test(r.child) ? { child: r.child } : {}) };
          // (A14: a restore's session must be answered by the agent it was given to, name and client; else closed)
          if ("agent" in how && how.agent && (this.hello.agent.name !== how.agent.name || this.hello.agent.client !== how.agent.client)) {
            // (said first: a socket whose close is heard at once (Bun 1.3's) would otherwise answer it as a plain close)
            reject(new AgentError("identity", "another agent answered this page's session"));
            return this.close(1000, "another agent answered this page's session");
          }
          if (!this.pairingId) this.pairingId = newGrantId(12);
          if (this.hello.session) this.sessionSecret = this.hello.session;
          this.state = "paired";
          this.emit();
          return resolve(this.hello);
        }
        if (typeof msg.method === "string" && msg.id === undefined) {
          // (a notification: the chat on the same connection, §4; only once paired, given to the page's listeners)
          for (const cb of this.notified) cb(msg.method, msg.params);
          return;
        }
        if (typeof msg.method === "string" && typeof msg.id === "string") return void this.call(msg.id, msg.method, msg.params);
        // (an answer to one of the page's own requests, if its client knows the id; any other answer is dropped)
        if (msg.method === undefined && typeof msg.id === "string" && this.ownAnswers?.(msg, bytes)) return;
        // (any other answer: to no request the page has pending (not one of own()'s ids), dropped)
      };
    });
  }

  private now() { return this.opts.now ? this.opts.now() : Date.now(); }
  /** The hello's result, once paired. */
  paired(): Promise<Hello> { return this.helloSent; }
  get id() { return this.pairingId; }
  onChange(cb: () => void) { this.listeners.add(cb); return () => void this.listeners.delete(cb); }
  /** The server's notifications (the chat, §4): what it says is data for the page to show, never run. */
  onNotification(cb: (method: string, params: unknown) => void) { this.notified.add(cb); return () => void this.notified.delete(cb); }
  /** A notification to the server (the chat, §4): only while granted, and within the frame bound (else false). */
  notify(method: string, params: unknown): boolean {
    return this.notifyWhy(method, params) === "ok";
  }
  /** The same, saying why one wasn't sent: "full" (over a runner: the queue has no room now), "over" (its message
   * alone is over the connection's bound), "closed" (not granted). */
  notifyWhy(method: string, params: unknown): "ok" | "full" | "over" | "closed" {
    if (this.state !== "granted") return "closed";
    const text = JSON.stringify({ jsonrpc: "2.0", method, params });
    if (this.link) return this.link.send(text);
    return this.sendBounded({ jsonrpc: "2.0", method, params }) ? "ok" : "over";
  }
  private emit() { for (const cb of this.listeners) cb(); }
  /** For the page's own requests (tasks-client.ts, its only user): send one message, while granted and on the loopback
   * pairing only, within the frame bound; and hear the answers, each with its frame's UTF-8 bytes as received (`hear`
   * returns true for an id it knows). */
  own(hear: (msg: any, bytes: number) => boolean): { send(m: unknown): "ok" | "closed" | "over" | "link" } {
    this.ownAnswers = hear;
    return { send: (m) => (this.link ? "link" : this.state !== "granted" ? "closed" : this.sendBounded(m) ? "ok" : "over") };
  }

  /** The person's grant: sent to the server, kept (with the session secret if `remember`), and in force from now.
   * `id`: the id of the grant this resumes (a remembered one, or the reload record's); else this pairing's grant's,
   * if it has one; else a new one (Q1: made here, never the agent's). `delegate`: a return to the page given its grant
   * again with the Delegate switch on, as it was (#1622): in the same grant, so the agent never sees it off between,
   * which would stop its tasks' turns; only for an agent on this computer that offers Delegate, as setDelegate. */
  async allow(g: { folders: string[]; write: boolean; run?: boolean; delegate?: boolean; expires: number | null; id?: string }, remember: boolean) {
    if (this.state !== "paired" && this.state !== "granted") throw new AgentError("invalid", "not paired");
    const h = this.hello!, now = this.now();
    const id = typeof g.id === "string" && GRANT_ID.test(g.id) ? g.id : this.grant?.id ?? newGrantId();
    // (the Delegate switch is apart from Pair's grant (§6.2): a new grant from the person keeps it as it was)
    const grant: Grant = { id, agent: h.agent.name, client: h.agent.client, folders: grantFolders(g.folders), write: !!g.write, run: g.run === true, expires: g.expires, ...(this.grant?.delegate || (g.delegate === true && !this.link && h.features?.includes("delegate.1")) ? { delegate: true as const } : {}), created: this.grant?.created ?? now, lastUsed: now };
    this.grant = grant;
    this.remember = remember;
    this.verbs = this.verbsOf(grant);
    // (what this page offers beyond the verbs, sent before its grant (A2-1): a notification, which a server that
    //  doesn't know it ignores, §1 rule 4)
    // (permission.digest: every Allow carries the digest of the action shown, from any page that pairs)
    this.send({ jsonrpc: "2.0", method: "page.features", params: { features: [...(this.opts.notebookEdit ? ["notebook.edit", "edit.turn"] : []), "permission.digest", "tasks.reason", ...(this.opts.runVerbs ? ["run.context"] : []), ...(this.opts.egressTurn ? ["egress.turn"] : [])] } });
    this.send({ jsonrpc: "2.0", method: "grant.changed", params: changed(grant) });
    await this.keep();
    // (S4: while it waited, the grant may have been revoked, the pairing closed or the grant replaced: then nothing
    //  of this allow() goes on, no record, no timer, no "granted")
    if ((this.state as AgentPairing["state"]) === "closed" || this.grant !== grant) return;
    this.keepForReload();
    if (this.timer) clearTimeout(this.timer);
    if (grant.expires !== null) this.timer = setTimeout(() => void this.revoke("the grant expired"), Math.max(0, grant.expires - now));
    this.state = "granted";
    this.emit();
  }
  private async keep() {
    if (!this.grant || !this.pairingId) return;
    // (only a remembered grant outlives the page: "until this page closes" is never kept. The session kept is the one in
    //  force: the hello's after a code, the remembered one after a reconnect, whose hello carries none; the hello's alone
    //  lost it on the first reconnect, and the next had nothing to send (T1, found by git-proto at b72938d8a))
    if (this.remember && this.grant.expires !== null) {
      const { delegate: _, ...grant } = this.grant;
      await this.opts.store.putAgentGrant(this.pairingId, { grant, session: this.sessionSecret, port: this.port } satisfies Kept);
      // A delayed keep must not put key material back after Revoke's delete committed.
      if (this.revoked) await this.revoke();
    }
  }

  /** The reload record (A14): written for an unremembered grant only (a remembered one is kept in IndexedDB, above),
   * with the grant exactly as allowed; never for a pairing without a session secret. */
  private keepForReload() {
    const r = this.opts.reload, g = this.grant, h = this.hello;
    if (!r || !g || !h || this.remember || !this.pairingId || !this.sessionSecret || this.gen !== pairingGen) return;
    putReloadRecord(r.storage, { v: 1, pairingId: this.pairingId, session: this.sessionSecret, port: this.port, agent: { name: h.agent.name, client: h.agent.client }, grant: { folders: g.folders, write: g.write, ...(g.run ? { run: true } : {}), ...(g.delegate ? { delegate: true } : {}), expires: g.expires, id: g.id }, workspace: r.scope.workspace, page: r.scope.page });
  }
  /** The record removed from storage, if it is this pairing's (its id) and this is the newest pairing (its gen). */
  private dropReload() {
    const r = this.opts.reload;
    if (!r || this.gen !== pairingGen) return;
    let held: ReloadRecord | null = null;
    try { held = parseReloadRecord(r.storage?.getItem(RELOAD_KEY) ?? null); } catch { held = null; }
    if (!held || held.pairingId === this.pairingId) putReloadRecord(r.storage, null);
  }

  /** "May run code" turned off by the person, mid-session (chat plan PR 4): the grant in force replaced by the same one
   * without it, so a call or run made under the old one finds it changed (current()) and ends; told to the server and
   * kept as the grant is. Never turned on here: only a new grant does that. */
  async noRun() {
    const g = this.grant;
    if (this.state !== "granted" || !g || !g.run) return;
    const next = this.regrant({ ...g, run: false });
    await this.keep();
    if (this.grant === next) this.keepForReload();
  }

  /** The Delegate switch (§6.2), turned on or off by the person: the grant in force replaced by the same one with or
   * without `delegate: true`, told to the server at once (whose every tasks.* call checks it; off stops the tasks'
   * turns there). On only for an agent on this computer whose hello offers delegate.1. False if nothing was sent. */
  setDelegate(on: boolean): boolean {
    const g = this.grant;
    if (this.state !== "granted" || !g || !!g.delegate === on || (on && (this.link || !this.hello?.features?.includes("delegate.1")))) return false;
    const { delegate: _, ...rest } = g;
    this.regrant(on ? { ...rest, delegate: true } : rest);
    // (in this page's reload record too, so a return to the page turns it on again (#1622); a remembered grant never
    //  keeps it, keep())
    this.keepForReload();
    return true;
  }
  // (the grant in force replaced by `next`: a call or run made under the old one finds it changed (current()) and ends)
  private regrant(next: Grant): Grant {
    this.grant = next;
    this.verbs = this.verbsOf(next);
    this.send({ jsonrpc: "2.0", method: "grant.changed", params: changed(next) });
    this.emit();
    return next;
  }

  // (`live`: this very grant in force now, as each call asks after its waits (current()): the workspace asks it holding
  //  its lock, right before a change)
  private verbsOf(grant: Grant): AgentVerbs {
    const verbs: AgentVerbs = this.opts.verbsFor(actorOf(this.hello!.agent.name, this.hello!.agent.client), { owner: () => grant.id, name: grant.agent, live: () => this.current(grant, verbs) });
    return verbs;
  }

  /** Dropped: the socket closed and nothing else (no grant change sent, nothing forgotten): an attempt another pairing
   * has superseded, which must not touch what the person has since chosen. */
  drop(why = "superseded") { this.close(1000, why); }

  /** Access ends at once. True means the local delete committed; false means revoked, with cleanup pending. */
  async revoke(why = "revoked"): Promise<boolean> {
    if (this.cleanupJob) return this.cleanupJob;
    const id = this.pairingId;
    this.revoked = true;
    this.lostRecord = null;
    this.dropReload();
    this.grant = null;
    this.verbs = null;
    this.sessionSecret = undefined;
    if (this.hello) delete this.hello.session;
    this.remember = false;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    if (this.link) {
      // (over a runner: the leg's drain says grant.changed {} and {"unpair":true}, in order, then closes; the pairing
      //  is over at once, so nothing new is sent or applied meanwhile)
      this.closeReason ||= why;
      const drained = this.link.disconnect();
      this.end(why);
      await drained;
      return true;
    }
    this.cleanup = "revoking";
    if (this.sock.readyState === 1) this.send({ jsonrpc: "2.0", method: "grant.changed", params: {} });
    this.close(1000, why);
    // The closed socket must not retain the hello's session through its open/message closures.
    this.sock.onopen = null;
    this.sock.onmessage = null;
    this.emit();
    return this.cleanGrant(id);
  }

  /** Retry local cleanup only: no new connection, grant, or server-side action. */
  retryCleanup(): Promise<boolean> {
    if (!this.revoked || !this.cleanup) return Promise.resolve(this.revoked);
    return this.cleanupJob ?? this.cleanGrant(this.pairingId);
  }

  private cleanGrant(id: string): Promise<boolean> {
    if (this.cleanupRetry) { clearTimeout(this.cleanupRetry); this.cleanupRetry = null; }
    this.cleanup = "revoking";
    this.emit();
    const job = (async () => {
      try {
        if (id) await this.opts.store.putAgentGrant(id, null);
        this.cleanup = null;
        this.cleanupWait = 1000;
      } catch {
        // Never call this an active session: the server was revoked and all usable in-memory material dropped.
        this.cleanup = "pending";
        this.cleanupRetry = setTimeout(() => { this.cleanupRetry = null; void this.retryCleanup(); }, this.cleanupWait);
        this.cleanupWait = Math.min(this.cleanupWait * 2, 30000);
      }
      this.emit();
      return this.cleanup === null;
    })();
    this.cleanupJob = job;
    void job.finally(() => { if (this.cleanupJob === job) this.cleanupJob = null; });
    return job;
  }

  private send(m: unknown) { if (this.link) { this.link.send(JSON.stringify(m)); return; } if (this.sock.readyState === 1) this.sock.send(JSON.stringify(m)); }
  /** Close the socket for `why`, with the protocol's code `code` (1002 framing, 1003 not text, 1007 not strict JSON,
   * 1009 too big).  A page's WebSocket may send only 1000 or 3000-4999, with a reason of at most 123 UTF-8 bytes, so
   * the code goes as 4000 + code (1000 stays 1000); if the browser refuses even that, a plain close(), so the socket
   * never stays open. */
  private close(code: number, why: string) {
    this.closeReason ||= why;
    this.grant = null;
    this.verbs = null;
    const wire = code === 1000 ? 1000 : 4000 + (code % 1000);
    let reason = why;
    while (enc.encode(reason).length > 123) reason = reason.slice(0, -1);
    try { this.sock.close(wire, reason); } catch { try { this.sock.close(); } catch {} }
    this.end(why);
  }
  private end(why: string) {
    if (this.state === "closed") return;
    try { this.texChan?.close(); } catch {}
    this.texChan = null;
    this.closeReason ||= why;
    // (A14: an involuntary loss, while the page stays: the record leaves storage, so a later reload doesn't try a
    //  session that just failed, and stays in memory for the bar's one [Reconnect]; a revoke dropped it already; the
    //  page leaving (a reload) keeps it, for the restore)
    const r = this.opts.reload;
    if (r && !this.revoked && !r.leaving() && this.gen === pairingGen) {
      let held: ReloadRecord | null = null;
      try { held = parseReloadRecord(r.storage?.getItem(RELOAD_KEY) ?? null); } catch { held = null; }
      if (held && held.pairingId === this.pairingId) { this.lostRecord = held; putReloadRecord(r.storage, null); }
    }
    this.state = "closed";
    this.grant = null;
    this.verbs = null;
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.emit();
  }

  /** Send one message if it is within the frame bound; else false (nothing sent, nothing cut). */
  private sendBounded(m: unknown): boolean {
    const s = JSON.stringify(m);
    if (frameBytes(s, AGENT_LIMITS.maxFrameBytes) > AGENT_LIMITS.maxFrameBytes) return false;
    if (this.sock.readyState === 1) this.sock.send(s);
    return true;
  }
  private tooBigFrame(id: string) {
    this.sendBounded({ jsonrpc: "2.0", id, error: { code: -32000, message: "the answer would be over the frame bound", data: { code: "limit", message: `the answer would be over ${AGENT_LIMITS.maxFrameBytes} bytes as a message` } } });
  }
  /** An answer, never over the frame bound: one that would be is replaced by a limit error (nothing cut). */
  private reply(id: string, result: unknown) {
    if (this.link) return this.link.answer(id, [{ jsonrpc: "2.0", id, result }]);
    if (!this.sendBounded({ jsonrpc: "2.0", id, result })) this.tooBigFrame(id);
  }
  /** An error, never over the frame bound either: a conflict's current contents are dropped first (said why),
   * and if it is still too big, a bare limit error. */
  private fail(id: string, code: string, message: string, extra: Record<string, unknown> = {}) {
    const msg = (x: Record<string, unknown>) => ({ jsonrpc: "2.0", id, error: { code: -32000, message, data: { code, message, ...x } } });
    const smaller = () => { const { current: _c, ...rest } = extra; return msg({ ...rest, currentOmitted: `its current contents would make the answer over ${AGENT_LIMITS.maxFrameBytes} bytes as a message: read it` }); };
    if (this.link) return this.link.answer(id, "current" in extra ? [msg(extra), smaller()] : [msg(extra)]);
    if (this.sendBounded(msg(extra))) return;
    if ("current" in extra && this.sendBounded(smaller())) return;
    this.tooBigFrame(id);
  }
  /** Whether `g` (and `verbs`) are still this pairing's grant, in force now: checked after every wait, before anything
   * is said or done on it. */
  private current(g: Grant | null, verbs: AgentVerbs | null) {
    return this.state === "granted" && g !== null && verbs !== null && this.grant === g && this.verbs === verbs && grantProblem(g, this.now()) === null;
  }

  /** One call from the server: checked, then done, then answered (never thrown). */
  private async call(id: string, method: string, params: unknown) {
    if (!/^s[0-9]{1,15}$/.test(id)) return this.close(1002, "a request id the server doesn't make");
    // (over a runner: its reply's place, taken as it arrives, accepted or refused; past the leg's REPLY_SLOTS the leg
    //  ends, failing closed)
    if (this.link && !this.link.owe()) return;
    // (the limits first: a flood is refused before any work)
    const now = this.now();
    this.tokens = Math.min(AGENT_LIMITS.burst, this.tokens + ((now - this.refill) * AGENT_LIMITS.perSecond) / 1000);
    this.refill = now;
    if (this.inFlight >= AGENT_LIMITS.inFlight) return this.fail(id, "limit", `${AGENT_LIMITS.inFlight} calls are already in flight`, { retryAfterMs: 250 });
    if (this.tokens < 1) return this.fail(id, "limit", `more than ${AGENT_LIMITS.perSecond} calls a second`, { retryAfterMs: Math.ceil(((1 - this.tokens) * 1000) / AGENT_LIMITS.perSecond) });
    this.tokens -= 1;
    if (method === "notebook.edit") return void this.edit(id, params);
    if ((RUN_VERBS as readonly string[]).includes(method)) return void this.runVerb(id, method, params);
    // (git_branch: only where the page offers it; its name said as the agent was told it, board's C1)
    const branchy = method === "workspace.git_branch", gb = this.opts.gitBranch;
    if (branchy && !gb) return this.fail(id, "invalid", "not a verb: \"workspace.git_branch\"");
    // (git_commit, git_status, git_wait: only where the page offers branches)
    // (git_commit, git_status, git_wait (git-verbs.ts's GIT_METHODS): served as the run verbs are, by the page's own module
    //  (git-verbs.ts's gitServe), where it offers branches; elsewhere they are no verb, said below)
    if (this.opts.gitVerbs && /^workspace\.git_(commit|status|wait)$/.test(method)) return void this.runVerb(id, method, params, this.opts.gitVerbs, method === "workspace.git_commit");
    const bad = branchy ? gb!.params(params) : checkCall(method, params);
    if (bad) return this.fail(id, "invalid", bad);
    // (the slot is taken before anything is awaited, and given back on every way out: authorization's own reads count)
    this.inFlight++;
    const g = this.grant, verbs = this.verbs;
    try {
      const auth: { expect?: TrashEntry } = {};
      const no = branchy ? gb!.problem(params, g, now) : await authorize(method, params, g, now, this.opts.trashEntry, auth);
      // (while it was authorized, the grant may have been revoked or have expired: it must be the same one, and
      // still in force now, before anything is said, the refusal too, and before the workspace is touched)
      if (!this.current(g, verbs)) return this.fail(id, "invalid", grantProblem(this.grant, this.now()) ?? "the grant changed while this was checked");
      if (no) return this.fail(id, "invalid", no);
      let made: any = null;
      const result = method === "workspace.git_branch" ? await this.branch(g!, verbs!, (params as any).name) : await this.run(verbs!, method.slice("workspace.".length), params as any, auth.expect, (e) => (made = e));
      // (after the last wait, before anything is said: the same grant, in force now, or nothing of what it read)
      if (!this.current(g, verbs)) return this.fail(id, "invalid", CHANGED_WHILE_RUNNING);
      g!.lastUsed = this.now();
      this.reply(id, result);
      // (a document this agent created, answered under this very grant: the page's to open, after the answer)
      if (made) this.madeHere(made, g!);
    } catch (err: any) {
      // (the same check before any error is said: after a change, nothing more is read or said)
      if (!this.current(g, verbs)) return this.fail(id, "invalid", CHANGED_WHILE_RUNNING);
      if (err instanceof AgentError) return this.fail(id, err.code, err.message, err.extra);
      const code = typeof err?.code === "string" && ["invalid", "exists", "missing", "conflict", "limit", "storage"].includes(err.code) ? err.code : "invalid";
      const extra: Record<string, unknown> = {};
      if (code === "conflict" && method === "workspace.write") {
        // (the current contents, if within the content bound: else the conflict is said without them, and why)
        // (an image, to an agent that takes images: never as text in an error; it reads it as one)
        try { const r = await verbs!.read((params as any).path); if (this.images() && isImageBytes(r.content)) extra.currentOmitted = "its current contents are an image: read it"; else extra.current = { entry: entryOut(r.entry), rev: r.rev, content: contentOut(r.entry.kind, r.content, (params as any).path) }; }
        catch (e2: any) { if (e2 instanceof AgentError && e2.code === "limit") extra.currentOmitted = e2.message; }
        // (that read was a wait too: checked again before it is said)
        if (!this.current(g, verbs)) return this.fail(id, "invalid", CHANGED_WHILE_RUNNING);
      }
      this.fail(id, code, String(err?.message ?? err).slice(0, 500), extra);
    } finally {
      this.inFlight--;
    }
  }

  /** Whether this pairing edits notebooks by cell: the page offers it and the agent said it uses it (its hello). */
  private edits() { return !!this.opts.notebookEdit && !!this.hello?.features?.includes("notebook.edit"); }
  /** Whether this pairing's agent takes a raster image's read as an image (its hello's "workspace.image"). */
  private images() { return !!this.hello?.features?.includes("workspace.image"); }

  /** An agent's edit of a notebook (notebook-edit.ts): its grammar, then the grant as for a write of its path, then the
   * page's own apply (the open notebook's host); the same grant checked after every wait, as for the verbs. */
  private async edit(id: string, params: unknown) {
    if (!this.edits()) return this.fail(id, "invalid", "not a verb: \"notebook.edit\"");
    // (edit.turn, when both ends said it: every edit says its turn, a short id, taken out before the edit's grammar is
    //  checked; one without it, or with another value, is refused, nothing applied; an agent that didn't say it: as before)
    let turnId: string | undefined;
    if (this.hello?.features?.includes("edit.turn") && params && typeof params === "object" && !Array.isArray(params)) {
      const { turn_id, ...rest } = params as Record<string, unknown>;
      if (typeof turn_id !== "string" || !turn_id || turn_id.length > RUN_CONTEXT_LENGTH) return this.fail(id, "invalid", "edit: turn_id is the turn's id");
      turnId = turn_id;
      params = rest;
    }
    const bad = badValue(params) ?? editProblem(params);
    if (bad) return this.fail(id, "invalid", bad);
    const e = params as NotebookEdit;
    this.inFlight++;
    const g = this.grant, verbs = this.verbs, now = this.now();
    try {
      const no = await authorize("workspace.write", { path: e.path }, g, now, this.opts.trashEntry);
      if (!this.current(g, verbs)) return this.fail(id, "invalid", grantProblem(this.grant, this.now()) ?? "the grant changed while this was checked");
      if (no) return this.fail(id, "invalid", no);
      // (the branches' rule (chat plan PR 3, P3-2), for a notebook in /Branches, the only place it says anything: the
      //  page asks it right before its own synchronous apply, holding the workspace's lock across both (`hold`), so
      //  nothing moves the branch between the check and the change; an edit elsewhere never waits on the lock)
      const np = norm(e.path);
      let hold: (() => Promise<() => void>) | undefined;
      if (np !== null && within(np, BRANCHES)) {
        if (!verbs?.holdChange) throw new AgentError("invalid", "this page can't check a notebook's branch");
        hold = () => verbs.holdChange!(np);
      }
      // (with the check of this very grant, for the page to make right before it changes anything: the correctness review's C1)
      const result = await this.opts.notebookEdit!(np !== null && verbs?.realRev ? { ...e, base: verbs.realRev(np, e.base) } : e, () => this.current(g, verbs), hold, turnId, { actor: actorOf(g!.agent, g!.client), name: g!.agent });
      if (!this.current(g, verbs)) return this.fail(id, "invalid", CHANGED_WHILE_RUNNING);
      g!.lastUsed = this.now();
      this.changes++;
      this.emit();
      this.reply(id, result);
    } catch (err: any) {
      if (!this.current(g, verbs)) return this.fail(id, "invalid", CHANGED_WHILE_RUNNING);
      if (err instanceof AgentError) return this.fail(id, err.code, err.message, err.extra);
      this.fail(id, "invalid", String(err?.message ?? err).slice(0, 500));
    } finally {
      this.inFlight--;
    }
  }

  /** A run verb (chat plan PR 4a): the page's (run-holder.ts), for this grant, with its slot taken as any call's; or a
   * git verb, the same way (git-verbs.ts's gitServe), where the page offers branches. `counted`: a success is one of the
   * agent's changes (git_commit's), counted and told as the workspace's verbs' are. */
  private async runVerb(id: string, method: string, params: unknown, rv = this.opts.runVerbs, counted = false) {
    if (!rv) return this.fail(id, "invalid", `not a verb: ${JSON.stringify(method)}`);
    const h = this.hello!;
    // (run.context, when both ends said it: the chat and turn taken out of the call before its params are checked;
    //  each a short string, else the call is refused; one without the other is neither)
    let context: RunSide["context"];
    if (rv === this.opts.runVerbs && h.features?.includes("run.context") && params && typeof params === "object" && !Array.isArray(params) && ("conversation" in params || "turn_id" in params)) {
      const { conversation, turn_id, ...rest } = params as Record<string, unknown>;
      const id1 = (v: unknown) => v === undefined || (typeof v === "string" && v.length > 0 && v.length <= RUN_CONTEXT_LENGTH);
      if (!id1(conversation) || !id1(turn_id)) return this.fail(id, "invalid", "run context: conversation and turn_id are the chat's and the turn's ids");
      if (typeof conversation === "string" && typeof turn_id === "string") context = { conversation, turnId: turn_id };
      params = rest;
    }
    this.inFlight++;
    try {
      // (latex_build: the .tex as it was before, for its run once by itself if the build is done and it is unchanged; only
      //  under the grant in force now (current), and one that could ever let it (Everything and May run code:
      //  mayRunCreated), else nothing is read. Inside the try: every way out gives the call's slot back)
      const g0 = this.grant, v0 = this.verbs;
      const texPath = method === "workspace.latex_build" && typeof (params as any)?.path === "string" && this.current(g0, v0) && g0!.run === true && g0!.folders.length === 1 && g0!.folders[0] === "/" ? (params as any).path as string : null;
      const before = texPath ? await v0!.stat(texPath).catch(() => null) : null;
      await rv.serve(method, params, {
        grant: this.grant, agent: h.agent.name, actor: actorOf(h.agent.name, h.agent.client), now: () => this.now(),
        current: (g) => this.current(g, this.verbs),
        live: { state: () => this.state, grant: () => this.grant, closeReason: () => this.closeReason },
        onChange: (cb) => this.onChange(cb),
        ...(context ? { context } : {}),
        reply: (r) => { if (counted) { this.changes++; this.emit(); } this.reply(id, r); if (before && (r as any)?.ok === true && (r as any).ended === "done") void this.builtHere(before, g0, v0); }, fail: (c, m) => this.fail(id, c, m),
      });
    } finally {
      this.inFlight--;
    }
  }

  /** A .tex this agent built: its run once by itself, if it is still the revision it was before the build, under the
   * same grant, in force now (a write meanwhile, the person's or the agent's: not this build's, nothing). */
  private async builtHere(e: any, g: Grant | null, v: AgentVerbs | null) {
    if (!g || !v || e?.kind !== "file" || typeof e.fid !== "string" || typeof e.rev !== "number" || !/\.tex$/i.test(e.path ?? "")) return;
    const now = await v.stat(e.path).catch(() => null);
    if (!now || now.fid !== e.fid || now.rev !== e.rev || !this.current(g, v)) return;
    this.built = Object.freeze({ op: newGrantId(12), path: e.path, kind: "file" as const, grant: g.id ?? "", fid: e.fid, rev: e.realRev ?? e.rev });
    this.texTell(this.built);
  }
  /** Said to the editors: this agent made this .tex at this revision (one showing it asks). */
  private texTell(c: Created) {
    if (isTex(c)) try { this.texChan?.postMessage({ t: "tex-made", fid: c.fid, rev: c.rev } satisfies TexMade); } catch {}
  }
  /** An editor's question (agent-made-tex.ts): yes, once, if the file at that revision is the .tex this agent last
   * created or built, and it may run by itself now (mayRunCreated: the same conditions as a created notebook's). */
  private texAsked(m: unknown) {
    const q = m as TexMayRun;
    if (!q || q.t !== "tex-may-run" || typeof q.id !== "string" || typeof q.fid !== "string" || typeof q.rev !== "number") return;
    const c = [this.built, this.created].find((x) => isTex(x) && x.fid === q.fid && x.rev === q.rev);
    // (spent by the file's revision: its creation and a build at the same revision are one chance, not two)
    const at = q.fid + "@" + q.rev;
    if (!c || this.texSpent.has(at) || !this.mayRunCreated(c)) return;
    this.texSpent.add(at);
    try { this.texChan?.postMessage({ t: "tex-may-run", id: q.id.slice(0, 64), ok: true } satisfies TexMayRunYes); } catch {}
  }

  /** git_branch (chat plan PR 3): the page's, for this grant, while it is the one in force. */
  private async branch(g: Grant, verbs: AgentVerbs, name: string): Promise<unknown> {
    const h = this.hello!;
    const out = await this.opts.gitBranch!.run({ actor: actorOf(h.agent.name, h.agent.client), name, owner: g.id, folders: g.folders, live: () => this.current(g, verbs) });
    this.changes++;
    this.emit();
    return out;
  }

  /** A document created by this agent: kept for the bar's Open, and told to the page (onCreated). Never a folder, a
   * branch's worktree or the Trash: only what the person would open from Files. */
  private madeHere(e: any, g: Grant) {
    if (!e || typeof e.path !== "string" || !/^(notebook|board|file)$/.test(e.kind) || within(norm(e.path) ?? "/", BRANCHES) || /^\/Trash(\/|$)/.test(e.path)) return;
    this.created = Object.freeze({ op: newGrantId(12), path: e.path, kind: e.kind, ...(typeof e.ref === "string" ? { ref: e.ref } : {}), grant: g.id ?? "", ...(typeof e.updated === "number" ? { updated: e.updated } : {}),
      ...(e.kind === "file" && typeof e.fid === "string" && typeof e.rev === "number" ? { fid: e.fid, rev: e.realRev ?? e.rev } : {}) });
    this.emit();
    this.texTell(this.created!);
    try { this.opts.onCreated?.(this.created, this); } catch (err) { console.warn("agent: the page's open of a created document failed:", err); }
  }

  /** Whether `c` may run once by itself now, asked as the page admits that run (the conditions decided Nov 18 2026): it is
   * the last document this pairing created (or, a .tex, the last it built: Nov 19 2026), under the grant still in force,
   * and that grant has May run code and Everything. Any narrower grant never: the page's interpreter reads the whole
   * workspace, beyond the grant's folders. */
  mayRunCreated(c: Created): boolean {
    const g = this.grant;
    return this.state === "granted" && (this.created === c || this.built === c) && !!g && g.id === c.grant && g.run === true && g.folders.length === 1 && g.folders[0] === "/" && grantProblem(g, this.now()) === null;
  }

  private async run(v: AgentVerbs, verb: string, p: any, expect?: TrashEntry, made?: (e: unknown) => void): Promise<unknown> {
    const sized = (c: any) => contentIn(c, p.path ?? "contents");
    const changed = <T,>(x: T) => { this.changes++; this.emit(); return x; };
    // (the address of a single entry's page in its answer (entryOut): stat, read, write, create, rename, duplicate and
    //  restore; not list's entries, nor a folder's, a removed one's or a data file's, which have no page of their own)
    const url = this.opts.page.origin;
    switch (verb) {
      case "list": {
        const all = await v.list(p.folder, p.recursive ? { recursive: true } : {});
        const from = p.cursor === undefined ? 0 : /^[0-9]{1,9}$/.test(p.cursor) ? Number(p.cursor) : NaN;
        if (!Number.isFinite(from)) throw new AgentError("invalid", "not a cursor this page gave");
        const page = all.slice(from, from + AGENT_LIMITS.maxList).map((e) => entryOut(e));
        return from + page.length < all.length ? { entries: page, more: true, cursor: String(from + page.length) } : { entries: page };
      }
      case "stat": return { entry: entryOut(await v.stat(p.path), url) };
      case "read": {
        const r = await v.read(p.path);
        if (r.entry.kind === "folder") throw new AgentError("invalid", `${p.path} is a folder: list it`);
        // (a raster image, to an agent that said it takes one: exactly {entry, rev, image}, nothing more; an older
        //  agent would pass that on as text, so it reads the file as before)
        const image = this.images() ? imageOut(r.content, p.path) : null;
        if (image) {
          if (!Number.isSafeInteger(r.rev) || r.rev < 0) throw new AgentError("storage", `${p.path}: a revision in an unknown form`);
          return { entry: entryOut(r.entry, url), rev: r.rev, image };
        }
        // (a notebook's ref, for an edit by cell: the document read, so an edit never reaches another put at its path)
        return { entry: entryOut(r.entry, url), rev: r.rev, content: contentOut(r.entry.kind, r.content, p.path), ...(this.edits() && r.entry.kind === "notebook" && typeof r.entry.ref === "string" ? { ref: r.entry.ref } : {}) };
      }
      case "write": {
        // (an agent that edits notebooks by cell never rewrites one whole: that would drop its outputs, A12)
        if (this.edits() && /\.ipynb$/i.test(String(p.path))) throw new AgentError("invalid", `${p.path} is a notebook: change it with workspace_edit_notebook (by cell, its outputs kept), not a whole write`);
        const r = await v.write(p.path, sized(p.content), p.base !== undefined ? { base: p.base } : {}); return changed({ entry: entryOut(r.entry, url), rev: r.rev }); }
      case "create": { const e = await v.create(p.path, { ...(p.content ? { content: sized(p.content) } : {}), ...(p.mode ? { mode: p.mode } : {}) }); made?.(e); return changed({ entry: entryOut(e, url) }); }
      case "mkdir": return changed({ entry: entryOut(await v.mkdir(p.path)) });
      case "rename": return changed({ entry: entryOut(await v.rename(p.from, p.to), url) });
      case "duplicate": return changed({ entry: entryOut(await v.duplicate(p.path, p.to), url) });
      case "remove": return changed({ entry: entryOut(await v.remove(p.path)) });
      // (only the very entry authorized: Workspace.restore checks it holding its lock, so one put in its place meanwhile isn't restored)
      case "restore": if (!expect) throw new AgentError("invalid", "restore without its authorized entry"); return changed({ entry: entryOut(await v.restore(p.path, expect), url) });
      case "history": {
        const all = await v.history(p.path);
        const from = p.cursor === undefined ? 0 : /^[0-9]{1,9}$/.test(p.cursor) ? Number(p.cursor) : NaN;
        if (!Number.isFinite(from)) throw new AgentError("invalid", "not a cursor this page gave");
        const page = all.slice(from, from + AGENT_LIMITS.maxHistory).map((x: any) => ({ t: x.t, size: x.size, sha256: x.sha256, by: x.by }));
        return from + page.length < all.length ? { versions: page, more: true, cursor: String(from + page.length) } : { versions: page };
      }
      case "version": return { content: contentOut("file", await v.version(p.path, p.index), `${p.path} version ${p.index}`) };
    }
    throw new AgentError("invalid", `not a verb: ${verb}`);
  }
}

// ---- the reload record (A14 plan r3.1 + r3.2): an unremembered grant survives a reload of the same page
// One record in sessionStorage per page, closed and bounded: the pairing, its session secret, the agent it was, and the
// grant exactly. It newly keeps an unremembered bearer secret for the page's life (remembered ones are in IndexedDB,
// longer). It is never in a URL, the chat, a toast, diagnostics or an export. A copy in another tab (window.open, a
// duplicated or restored tab) is independent: a consume here doesn't reach it, so each page's own checks decide.

export const RELOAD_KEY = "sb-agent-reload-v1";
// (the newest pairing's number on this page: only the newest writes or drops the record, A14 r3.1 §3)
let pairingGen = 0;
/** A return (a reload, or a navigation back to the same page in this browsing context) is silent until the grant's own
 * end, never extended (ruled Nov 22 2026, #1620, SEC's bound); a grant with no end (while the page is open) for at most
 * this long after the page left (R1-b; A5 item 2, ruled Nov 20 2026: one constant). */
export const RETURN_MS = 10 * 60 * 1000;
const RELOAD_MAX = 4096;

export type ReloadRecord = {
  v: 1; pairingId: string; session: string; port: number;
  agent: { name: string; client: string };
  grant: { folders: string[]; write: boolean; run?: boolean; delegate?: boolean; expires: number | null; id?: string };
  workspace: string; page: string; leftAt?: number;
  /** the page left was shown again from the back/forward cache, and is being loaded afresh (markCameBack) */
  back?: true;
};
/** The page a record belongs to: its workspace's store and its own address (R1-d). */
export type ReloadScope = { workspace: string; page: string };
type ReloadStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const isStr = (v: unknown, max: number): v is string => typeof v === "string" && v.length > 0 && v.length <= max;
const keysAre = (o: object, want: string[], optional: string[] = []) => {
  const k = Object.keys(o);
  return want.every((w) => k.includes(w)) && k.every((x) => want.includes(x) || optional.includes(x));
};

/** A record as kept, or null for anything else: the exact keys, each in its bounds (finite numbers only), its
 * folders as grantFolders gives them back. Fails closed: a record that isn't exactly this is no record. */
export function parseReloadRecord(raw: string | null): ReloadRecord | null {
  // (the bound in UTF-8 bytes, as stored, not UTF-16 code units: a non-ASCII record is counted as it is, S3)
  if (typeof raw !== "string" || raw.length > RELOAD_MAX || enc.encode(raw).length > RELOAD_MAX) return null;
  let v: any;
  try { v = parseStrict(raw); } catch { return null; }
  if (!v || typeof v !== "object" || Array.isArray(v)) return null;
  if (!keysAre(v, ["v", "pairingId", "session", "port", "agent", "grant", "workspace", "page"], ["leftAt", "back"])) return null;
  if (v.v !== 1 || typeof v.pairingId !== "string" || !/^[0-9a-f]{24}$/.test(v.pairingId)) return null;
  if (typeof v.session !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(v.session)) return null;
  if (!Number.isInteger(v.port) || v.port < 1 || v.port > 65535) return null;
  const a = v.agent, g = v.grant;
  if (!a || typeof a !== "object" || Array.isArray(a) || !keysAre(a, ["name", "client"])) return null;
  if (!isStr(a.name, 80) || typeof a.client !== "string" || a.client.length > 40) return null;
  if (!g || typeof g !== "object" || Array.isArray(g) || !keysAre(g, ["folders", "write", "expires"], ["id", "run", "delegate"])) return null;
  // ("May run code", and the Delegate switch on: present only as true; a record without one is a grant without it)
  if ("run" in g && g.run !== true) return null;
  if ("delegate" in g && g.delegate !== true) return null;
  if ("id" in g && !(typeof g.id === "string" && GRANT_ID.test(g.id))) return null;
  if (!Array.isArray(g.folders) || g.folders.length < 1 || g.folders.length > 64 || !g.folders.every((f: unknown) => isStr(f, 512))) return null;
  if (typeof g.write !== "boolean") return null;
  if (g.expires !== null && !(typeof g.expires === "number" && Number.isFinite(g.expires))) return null;
  let folders: string[];
  try { folders = grantFolders(g.folders); } catch { return null; }
  if (folders.length !== g.folders.length || folders.some((f, i) => f !== g.folders[i])) return null;
  if (!isStr(v.workspace, 256) || !isStr(v.page, 256)) return null;
  if ("leftAt" in v && !(typeof v.leftAt === "number" && Number.isFinite(v.leftAt))) return null;
  if ("back" in v && v.back !== true) return null;
  return v as ReloadRecord;
}

/** What a page may do with a parsed record:
 *  - "silent": reconnect now, with no gesture: a reload, or a navigation back to the same page in this browsing context
 *    (leaving for Files and coming back), until the grant's own end (one with no end: within RETURN_MS of leaving), the
 *    same scope (R1-a..e; A5 item 2, design r3, SEC-cleared Nov 20 2026; the grant's window, ruled Nov 22 2026). A copy
 *    of the record in a duplicated, restored or window.open tab is taken once there too: the agent's one live page
 *    decides between them;
 *  - "click": keep it in memory for one [Reconnect]: a reload, the same scope, not expired, only past that window;
 *  - "discard": never usable: another workspace or page, the grant over, a record with no leftAt (as a copy taken
 *    while its page lived has) or one in the future, any other navigation type, or a navigation back past that window
 *    (a page shown again from the back/forward cache and loaded afresh, r.back, is one):
 *    those need a new Allow unless the grant was remembered. */
export function reloadDecision(r: ReloadRecord, o: { scope: ReloadScope; navType: string; now: number }): "silent" | "click" | "discard" {
  if (r.workspace !== o.scope.workspace || r.page !== o.scope.page) return "discard";
  if (r.grant.expires !== null && !(o.now < r.grant.expires)) return "discard";
  if (r.leftAt === undefined || !(o.navType === "reload" || o.navType === "navigate" || o.navType === "back_forward")) return "discard";
  const age = o.now - r.leftAt;
  // (a leftAt in the future is no time the page left: never used, SEC's bound)
  if (!(age >= 0)) return "discard";
  if (r.grant.expires !== null || age <= RETURN_MS) return "silent";
  return o.navType === "reload" && !r.back ? "click" : "discard";
}

/** What taking the record found (S1): "none", no storage or no entry (genuinely absent); "bad", an entry this page
 * may not use: unreadable, not removable (consumed before any attempt, R1-c, or not at all), or not exactly a
 * record; "ok", the record, already removed. A "bad" take is never silently replaced by another grant. */
export type ReloadTake = { kind: "none" } | { kind: "bad" } | { kind: "ok"; record: ReloadRecord };
/** The record, taken: read, removed at once (before any attempt, R1-c, this page only), then parsed. Fails closed: an
 * entry that can't be read or removed is "bad", never used. */
export function takeReloadRecord(s: ReloadStorage | null, scope?: ReloadScope): ReloadTake {
  if (!s) return { kind: "none" };
  let raw: string | null = null;
  try { raw = s.getItem(RELOAD_KEY); } catch { return { kind: "bad" }; }
  if (raw === null) return { kind: "none" };
  // (another page's record (the Agents page's, while the person is on a board): left alone, for that page to take when
  //  they go back to it; A5. This page's own, or one that can't be read: taken, as before)
  if (scope) {
    const r = parseReloadRecord(raw);
    if (r && r.page !== scope.page) return { kind: "none" };
  }
  try { s.removeItem(RELOAD_KEY); } catch { return { kind: "bad" }; }
  const record = parseReloadRecord(raw);
  return record ? { kind: "ok", record } : { kind: "bad" };
}
/** The record written (or, with null, removed). Only a record the reader would take back exactly is written (its
 * shape and its byte bound, S3); anything else is not stored, and any older entry goes: the live grant itself is
 * never cut to fit. */
export function putReloadRecord(s: ReloadStorage | null, r: ReloadRecord | null): void {
  if (!s) return;
  const raw = r ? JSON.stringify(r) : null;
  const fits = raw !== null && parseReloadRecord(raw) !== null;
  try { if (fits) s.setItem(RELOAD_KEY, raw!); else s.removeItem(RELOAD_KEY); } catch { /* (no storage: no restore) */ }
}
/** On pagehide: the time the page left, on the record it holds: a valid record of this page's own scope (workspace and
 * page) only. Another page's record (the Agents page's, while the person is on a board) is left byte for byte as it
 * is: a page passed through on the way never renews another page's window (A5). */
export function markReloadLeft(s: ReloadStorage | null, now: number, scope: ReloadScope): void {
  if (!s) return;
  let r: ReloadRecord | null = null;
  try { r = parseReloadRecord(s.getItem(RELOAD_KEY)); } catch { return; }
  if (r && r.workspace === scope.workspace && r.page === scope.page) putReloadRecord(s, { ...r, leftAt: now });
}
/** Back to a page kept in the back/forward cache, which then loads afresh: that load's navigation type is "reload",
 * for which a record past RETURN_MS is still one click, but the person came Back, for which it is over. So this page's
 * record says so, and the new page decides by the record's age as it starts, however long the load took. The old one
 * goes first, so a refused write leaves none. */
export function markCameBack(s: ReloadStorage | null, page: string): void {
  if (!s) return;
  let r: ReloadRecord | null = null;
  try { r = parseReloadRecord(s.getItem(RELOAD_KEY)); } catch { return; }
  if (!r || r.page !== page || r.leftAt === undefined || r.back) return;
  putReloadRecord(s, null);
  putReloadRecord(s, { ...r, back: true });
}
