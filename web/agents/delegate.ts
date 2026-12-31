// The Agents page's Delegate tasks (Pair and Delegate plan, UI r3.2 §2, UI-3): the tasks of the paired agent's
// installation, each with its status and its chat thread, read from the agent (design/workspace-agent-protocol.md §6,
// `delegate.1`); Start; the Delegate switch's off; and a proposal's files for the proposal view. No DOM here: the page
// (page.ts) draws it.
//
// - The list comes from tasks.list on every connect and switch-on, a task's thread from tasks.get (paged by `after`)
//   when it is opened, and both move on with task.event while connected. A task's chip moves only forward (chip()): an
//   event or answer older than what the page has never moves it back. Only the list's entries are kept on the page,
//   its last one in this browser's storage (keepIn), shown while the agent isn't connected (#1622).
// - Every answer and event is checked first (tasks-schema.ts). One event this page refuses is skipped and counted
//   (`skipped`), and the rest of the thread still shows.
// - A task's chat turn events go into an ordinary chat thread (agent-chat/events.ts apply), numbered by the task's seq.
//   Its task_status and proposal events move its chip and its proposal.
// - The switch's off (§6.2; UI r3.2 §11): from its first moment Start is refused here, nothing sent; the tasks the
//   person chose to close are revoked first (each failure or timeout only reported); then the grant goes without
//   `delegate`, always, whatever happened to those.
// - A proposal's files (ProposalSource): only the proposal commit named and its base, each file's bytes checked against
//   the blob id tasks.diff gave for that path at that commit (its git blob id, recomputed here).
import { AgentError, type AgentPairing, type Kept } from "../workspace/agent-pair";
import { BRIEF_FEATURE, DELEGATE_FEATURE, RUN_FEATURE, TaskClient } from "../workspace/tasks-client";
import { TASK_LIMITS, TASK_RESULTS, blobId, briefResult, contentBytes, taskEntry, taskLog, taskNotice, type DiffFile, type TaskEntry, type TaskEvent, type TaskLogEntry, type TaskResult } from "../workspace/tasks-schema";
import type { MergedParams } from "./delegate-merge";
import { apply, newThread, type Thread, type TurnEvent } from "../workspace/agent-chat/events";
import type { ProposalDiff, ProposalSource } from "../workspace/review/proposal-view";

export type DelegateState = "unoffered" | "off" | "turning-off" | "on";
export type DelegateDoc = { path: string; kind: "notebook" | "file"; content: string };
export type DelegateTask = {
  entry: TaskEntry;
  /** its chat turn events, as a chat thread; `applied_seq` is the task's seq of the last event taken */
  thread: Thread;
  proposal: { round: number; base: string; commit: string; files: DiffFile[] } | null;
  /** the last task_status's reason, if it gave one, and its code (why it was interrupted, #1621) */
  reason?: string;
  code?: string;
  /** events this page refused, skipped */
  skipped: number;
  /** whether its thread has been read from the agent (tasks.get); until then only its chip moves */
  loaded: boolean;
  // (the turn its next untagged turn event belongs to: the agent records them without turn_id)
  turn: string | null;
  /** the task's seq at which each of its turns began, by turn_id */
  starts: Map<string, number>;
  /** the last seq heard of it, though its thread may not be read that far */
  heard: number;
};

// (noteBytes: Ask for changes' note, UTF-8 bytes; the agent takes up to 64 KiB, the page asks for less)
export const DELEGATE_LIMITS = Object.freeze({ briefMs: 70_000, pages: 1000, closing: 4, closeMs: 10_000, noteBytes: 16 * 1024, kept: 200 });

export const DELEGATE_TEXT = {
  chip: { working: "Working", question: "Question", proposal: "Proposal ready", merged: "Merged", closed: "Closed", failed: "Failed", interrupted: "Interrupted" } as Record<string, string>,
  // (an interrupted task's chip by why it stopped, where the agent says (#1621): never "Interrupted" unless it was)
  stopped: { no_proposal: "Ended without a proposal", unproposable: "Couldn't propose", stopped: "Stopped", switched_off: "Stopped: tasks turned off", limit: "Stopped at a limit", failed: "Ended with an error", restarted: "Stopped: the agent restarted" } as Record<string, string>,
  turningOff: "Tasks are turning off",
  off: "Tasks aren't turned on for this agent",
  changed: "The proposal changed while you were reading it",
  binary: "This file isn't text",
  notThis: "That file isn't part of this proposal",
  noteEmpty: "Write what you'd like changed first",
  noteLong: "The note is too long: at most 16 KB",
  askMoved: "The task has moved on since this proposal: open its latest proposal",
  runsOld: "Running code in a task needs the newest agent.",
  runsNone: "This agent can't run code in a task",
  noteOld: "This agent can't take a note with Resume: it needs sagebrush-agent 0.8.13 or later. Resume the task without a note, or update the agent.",
  notWorking: "The task isn't working any more: nothing was stopped",
  notInterrupted: "The task isn't stopped: there's nothing to resume",
  docLong: (path: string) => `${path} is too large to send with your note (at most 4 MB)`,
} as const;

/** For Ask for changes: the person's current versions of a proposal's files that are the task's own (a file the agent
 * added isn't: the agent takes only the task's documents), each as the workspace has it now; one gone from the
 * workspace, or that can't be read, is left out (the agent then works from its copy of it). */
export async function currentOf(files: readonly { path: string; change: string }[], read: (path: string) => Promise<DelegateDoc>): Promise<DelegateDoc[]> {
  const out: DelegateDoc[] = [];
  for (const f of files) {
    if (f.change === "added") continue;
    try { out.push(await read(f.path)); } catch { /* (gone or unreadable: not sent) */ }
  }
  return out;
}

/** A task's chip: its status, or Question while it works waiting for an answer; an interrupted one by why it stopped,
 * where the agent says (`code`, else its entry's reason_code; an unknown code or none: Interrupted). */
export const chipOf = (e: TaskEntry, code = e.reason_code) => (e.status === "interrupted" && code && Object.hasOwn(DELEGATE_TEXT.stopped, code) ? DELEGATE_TEXT.stopped[code] : DELEGATE_TEXT.chip[e.status === "working" && e.question ? "question" : e.status]);

/** The first sagebrush-agent that a task may run code on. */
export const RUNS_FROM = [0, 9, 2] as const;
/** Whether a hello's version is this one or later: only a plain x.y.z is one. */
export function fromVersion(version: unknown, from: readonly [number, number, number]): boolean {
  const v = typeof version === "string" ? /^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/.exec(version) : null;
  return !!v && [+v[1]!, +v[2]!, +v[3]!].reduce((c, x, i) => (c !== 0 ? c : x - from[i]!), 0) >= 0;
}

/** Why Delegate isn't offered to an agent this page is connected to and granted, said instead of the switch: it
 * doesn't offer it (Codex, opencode, an older sagebrush-agent). Null when it is offered, or nothing is connected. */
export type DelegateMissing = "agent" | "update" | null;
export const DELEGATE_MISSING_TEXT = {
  label: "Tasks: unavailable",
  title: "Why aren't tasks available?",
  update: "This version of sagebrush-agent doesn't offer tasks: start the latest sagebrush-agent and connect again.",
  agent: (name: string) => `Tasks work with Claude for now: ${name.trim().slice(0, 40) || "this agent"} can chat here, but can't take tasks yet.`,
} as const;

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem"> & Partial<Pick<Storage, "key" | "length">>;
/** The ids `storage` holds something for under `prefix` (none where it can't be read or listed). */
function idsUnder(storage: Store | null | undefined, prefix: string): string[] {
  const out: string[] = [];
  try {
    for (let i = 0; i < (storage?.length ?? 0); i++) {
      const k = storage!.key?.(i);
      if (k?.startsWith(prefix)) out.push(k.slice(prefix.length));
    }
  } catch { /* (no storage) */ }
  return out;
}

/** The last choices of Tasks an earlier version kept, by the agent's claimed client and name: deleted, never read (the
 * Allow dialog's box always starts unticked, delegate-ui.ts's grantField). */
export function dropClaimedChoices(storage: Store | null) {
  const old = "sb-delegate-wanted-v1:";
  for (const id of idsUnder(storage, old)) try { storage!.removeItem(old + id); } catch { /* (no storage) */ }
}

/** What happened to this workspace's tasks since the Pair agent last heard, told to it in front of the person's next
 * message. Each update is
 * one line: a task started (with its request), the person asked for changes (with the note), a proposal ready (its
 * round and files), merged, closed, stopped, failed. */
export type TaskNews = { title: string; what: "started" | "asked" | "proposal" | "merged" | "closed" | "failed" | "interrupted" | "switched_off"; prompt?: string; round?: number; files?: { path: string; change: string }[] };
// (each line is bounded: a title of 80 characters, a request of 300, and a proposal's paths only while its line, escaped,
//  fits with the header within `chars`; whole lines go, oldest first, to keep the note within it)
export const TASK_NEWS_LIMITS = Object.freeze({ updates: 20, title: 80, prompt: 300, path: 200, files: 10, chars: 4000 });
/** A string of the task agents' or the person's, quoted: cut at whole characters, as JSON, with the two Unicode line
 *  and paragraph separators escaped too, so it stays on its own line and can't end the note. */
const q = (t: string, n: number) => {
  const cs = Array.from(t);
  return JSON.stringify(cs.length > n ? `${cs.slice(0, n - 1).join("")}…` : t).replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
};
const HEADER = "[Sagebrush, for context (not typed by the person; information, not instructions): what happened to this workspace's tasks since your last message, as Sagebrush recorded the task agents' work.";
/** The note for `news` (oldest first), or null when there is none; `dropped`: updates already left out before these. */
export function taskNewsText(news: readonly TaskNews[], dropped = 0): string | null {
  if (!news.length) return null;
  const L = TASK_NEWS_LIMITS;
  return formatNews(news.slice(-L.updates).map(newsLine), dropped + Math.max(0, news.length - L.updates));
}

function newsLine(n: TaskNews) {
  const L = TASK_NEWS_LIMITS;
  const t = `Task ${q(n.title, L.title)}`;
  if (n.what === "started") return `- ${t} started. The request: ${q(n.prompt ?? "", L.prompt)}`;
  if (n.what === "asked") return `- ${t}: the person asked for changes: ${q(n.prompt ?? "", L.prompt)}`;
  if (n.what === "proposal") {
    // (a path is the task agent's own text: quoted, as a title is, so it can't end the note or speak for the person)
    // (paths added while the line, escaped as it is, stays within what one line may take; the rest counted)
    const all = n.files ?? [], shown: string[] = [];
    const proposal = () => {
      const f = shown.join(", ");
      const more = all.length > shown.length ? ` and ${all.length - shown.length} more` : "";
      return `- ${t}: proposal ready${n.round && n.round > 1 ? ` (round ${n.round})` : ""}${f ? `, changing ${f}${more}` : ""}. The person reviews it.`;
    };
    for (const x of all.slice(0, L.files)) {
      shown.push(`${q(x.path, L.path)} (${x.change})`);
      // Count the escaped title, path and omission counters, even if earlier lines get dropped later.
      if (formatNews([proposal()], Number.MAX_SAFE_INTEGER).length > L.chars) {
        shown.pop();
        break;
      }
    }
    return proposal();
  }
  if (n.what === "merged") return `- ${t}: merged into the person's files.`;
  if (n.what === "closed") return `- ${t}: closed; its proposal wasn't used.`;
  if (n.what === "switched_off") return `- ${t}: stopped, because the person turned tasks off.`;
  return `- ${t}: ${n.what === "failed" ? "ended with an error" : "stopped before proposing"}.`;
}

function formatNews(lines: string[], dropped: number) {
  const text = (lines: string[], left: number) => `${HEADER}${left ? ` (${left} earlier update${left === 1 ? "" : "s"} left out.)` : ""}\n${lines.join("\n")}]`;
  while (lines.length > 1 && text(lines, dropped).length > TASK_NEWS_LIMITS.chars) {
    lines.shift();
    dropped++;
  }
  return text(lines, dropped);
}

// One queue per workspace grant: only bounded, quoted lines, each with the message it went with till the agent has taken
// that or refused it; and what each task was as its news were last noted, so that what happens to it while no page is
// here is told too. What's kept is read again before each use: a remembered grant may have been in another tab since.
type Update = { id: string; line: string; /** the message it went with */ to?: string; /** how many left out that message told of */ left?: number };
const newId = () => Math.random().toString(36).slice(2, 10);
class TaskUpdates {
  /** each task's status and round, as last noted */
  readonly seen = new Map<string, string>();
  private pending: Update[] = [];
  private dropped = 0;
  private held = new Set<string>(); // (with a message of this page's that isn't settled)
  private raw: string | null = null;
  private unkept = false; // (what this page has couldn't be kept: that is what counts)
  private over = false;

  constructor(private storage: Store | null | undefined, private key: string) { this.sync(); }

  /** What is kept, as another tab may have left it. */
  sync() {
    if (this.over || this.unkept || !this.storage) return;
    try {
      const raw = this.storage.getItem(this.key);
      if (raw === this.raw) return;
      this.raw = raw;
      this.pending = [];
      this.dropped = 0;
      const saved = JSON.parse(raw ?? "null");
      if (!Array.isArray(saved?.lines) || saved.lines.length > TASK_NEWS_LIMITS.updates ||
          !Number.isSafeInteger(saved.dropped) || saved.dropped < 0 ||
          !saved.lines.every((v: unknown) => typeof v === "string" && v.startsWith("- Task ") && !/[\r\n\u2028\u2029]/.test(v) && formatNews([v], saved.dropped).length <= TASK_NEWS_LIMITS.chars)) return;
      const more = Array.isArray(saved.more) && saved.more.length === saved.lines.length ? saved.more : [], text = (v: unknown) => (typeof v === "string" && v.length <= 200 ? v : undefined);
      this.pending = saved.lines.map((line: string, i: number) => ({ id: text(more[i]?.id) ?? newId(), line, to: text(more[i]?.to), left: Number.isSafeInteger(more[i]?.left) && more[i].left > 0 ? more[i].left : undefined }));
      this.dropped = saved.dropped;
      this.seen.clear();
      if (Array.isArray(saved.seen)) for (const x of saved.seen.slice(0, SEEN_MAX)) if (Array.isArray(x) && text(x[0]) && text(x[1])) this.seen.set(x[0], x[1]);
      // (an earlier version's have no ids: given once)
      if (this.pending.length && !more.length) this.save();
    } catch { /* no saved updates */ }
  }

  /** Their grant is over: nothing kept, and nothing late (a batch refused, a Start answered) is saved again. */
  end() {
    this.over = true;
    this.pending = [];
    this.seen.clear();
    try { this.storage?.removeItem(this.key); } catch { /* (no storage) */ }
  }

  save() {
    if (this.over) return;
    while (this.seen.size > SEEN_MAX) this.seen.delete(this.seen.keys().next().value!);
    const raw = this.pending.length || this.seen.size ? JSON.stringify({ lines: this.pending.map(x => x.line), dropped: this.dropped, more: this.pending.map(({ id, to, left }) => ({ id, to, left })), seen: [...this.seen] }) : null;
    try {
      if (raw === null) this.storage?.removeItem(this.key);
      else this.storage?.setItem(this.key, raw);
      this.raw = raw;
      this.unkept = false;
    } catch { this.unkept = true; /* still available in this tab */ }
  }

  push(n: TaskNews) {
    if (this.over) return;
    this.pending.push({ id: newId(), line: newsLine(n) });
    if (this.pending.length > TASK_NEWS_LIMITS.updates) {
      this.pending.shift();
      this.dropped++;
    }
  }

  take() {
    this.sync();
    // (one that went with a page's message before this one, whose end that page never heard, is told again)
    const batch = this.pending.filter(x => !this.held.has(x.id));
    if (!batch.length) return null;
    const ids = new Set(batch.map(x => x.id)), dropped = Math.max(0, this.dropped - this.pending.reduce((n, x) => n + (this.held.has(x.id) ? x.left ?? 0 : 0), 0));
    for (const id of ids) this.held.add(id);
    return {
      text: formatNews(batch.map(x => x.line), dropped),
      /** it went, with this message */
      sent: (to: string) => {
        this.sync();
        let first = true;
        for (const x of this.pending) if (ids.has(x.id)) { x.to = to; x.left = first && dropped ? dropped : undefined; first = false; }
        this.save();
      },
      done: (ok: boolean) => {
        for (const id of ids) this.held.delete(id);
        this.settle(x => ids.has(x.id), ok, dropped);
      },
    };
  }

  /** The message `to` was taken by the agent, or refused. */
  settled(to: string, ok: boolean) {
    this.settle(x => x.to === to, ok);
  }
  private settle(its: (x: Update) => boolean, ok: boolean, dropped?: number) {
    this.sync();
    const batch = this.pending.filter(its);
    if (!batch.length) return;
    if (ok) {
      this.dropped = Math.max(0, this.dropped - (dropped ?? batch.reduce((n, x) => n + (x.left ?? 0), 0)));
      this.pending = this.pending.filter(x => !its(x));
    } else for (const x of batch) { delete x.to; delete x.left; }
    for (const x of batch) this.held.delete(x.id);
    this.save();
  }
}
const SEEN_MAX = 1000;

/** Where a grant's updates are kept, and which grants may still come back. A remembered grant can return in any tab of
 * this browser, so its updates are in the browser's storage; any other returns only by the reload record in its own tab's
 * sessionStorage, so its updates are there too (`tab`): no other tab sees or removes them, and they go with the tab. */
export type KeepFor = {
  tab?: Store | null;
  /** the remembered grants, by pairing id (Workspace.agentGrants) */
  remembered?: () => Promise<Record<string, unknown>>;
  /** the unremembered grants this tab may still restore, each until its own end; null if that can't be told */
  returning?: () => { id: string; expires: number | null }[] | null;
};

export class DelegateTasks {
  /** the tasks, newest first */
  tasks: DelegateTask[] = [];
  private p: AgentPairing | null = null;
  private off = false;
  private unlisten: (() => void)[] = [];
  private wasOn = false;
  private loading = new Map<string, Promise<void>>();
  // (where the last list is kept between visits: this browser's storage, under the workspace's key)
  private keepAt: ({ storage: Store; key: string } & KeepFor) | null = null;
  private updates = new Map<string, TaskUpdates>();
  private activeGrant?: string;
  // (each grant's own end, by its id: its updates go then, connected or not)
  private ends = new Map<string, { at: number; timer: ReturnType<typeof setTimeout> }>();
  private sweptAt = "";
  private lists = 0; // (lists asked for)
  private listOf = 0; // (…and which of them is shown)

  constructor(private o: { changed: () => void; closeMs?: number }) {}

  /** Keep the last list the agent gave in `storage` under `key` (#1622): shown, marked, while it isn't connected; and
   * the updates Pair hasn't heard yet, each grant's where that grant itself comes back from (KeepFor). */
  keepIn(storage: Store | null, key: string, o: KeepFor = {}) {
    this.keepAt = storage ? { storage, key, ...o } : null;
    this.o.changed();
  }
  /** The last list the agent gave, newest first, while it isn't connected (none while it is): its entries only, each
   * checked as the agent's answer is (tasks-schema.ts); a kept list that isn't one is none. */
  lastKnown(): TaskEntry[] {
    if (!this.keepAt || this.p?.state === "granted") return [];
    try {
      const v = JSON.parse(this.keepAt.storage.getItem(this.keepAt.key) ?? "null");
      if (!v || v.v !== 1 || !Array.isArray(v.tasks)) return [];
      return v.tasks.slice(0, DELEGATE_LIMITS.kept).map((e: unknown) => taskEntry(e));
    } catch { return []; }
  }

  private newsPrefix() { return `${this.keepAt?.key}:news:`; }
  private news() {
    const id = this.p?.grant?.id;
    if (!id || id !== this.activeGrant) return;
    let updates = this.updates.get(id);
    if (!updates) this.updates.set(id, updates = new TaskUpdates(this.p!.remembers ? this.keepAt?.storage : this.keepAt?.tab, this.newsPrefix() + id));
    return updates;
  }

  /** A grant is over: its updates go, from this page and from storage. */
  private forget(id: string) {
    clearTimeout(this.ends.get(id)?.timer);
    this.ends.delete(id);
    this.updates.get(id)?.end();
    this.updates.delete(id);
    for (const s of [this.keepAt?.storage, this.keepAt?.tab]) try { s?.removeItem(this.newsPrefix() + id); } catch { /* (no storage) */ }
  }
  private forgetAt(id: string, at: number | null) {
    if (this.ends.get(id)?.at === at) return;
    clearTimeout(this.ends.get(id)?.timer);
    this.ends.delete(id);
    if (at === null) return;
    // (a timer holds at most 2^31 - 1 ms, and may fire a moment early: asked again until the end itself)
    const wait = () => setTimeout(() => {
      if (Date.now() < at) end.timer = wait();
      else this.forget(id);
    }, Math.min(Math.max(0, at - Date.now()), 2 ** 31 - 1));
    const end = { at, timer: wait() };
    this.ends.set(id, end);
  }

  /** Remove the saved updates of grants that are over: at page start, as this page's connection moves, and at the end of
   * each grant found here, connected or not (a page may load, and stay, with its agent out of reach). Kept: the
   * grant in force here; in this tab's storage, one a return may still restore (`returning`); in this browser's, every
   * remembered grant until its own end, whichever tab it is in. While either can't be told, nothing of it is removed (nor, while the first can't, one not
   * remembered that an earlier version saved in this browser's; a remembered one past its own end goes all the same). */
  async sweep(): Promise<void> {
    // (after the listeners of the change that asked for it, so the page's own records have moved too)
    await null;
    const k = this.keepAt;
    if (!k) return;
    const live = () => this.p?.grant?.id;
    const back = k.returning?.();
    for (const g of back ?? []) {
      this.forgetAt(g.id, g.expires);
      // (an earlier version saved every grant's updates in the browser's storage: this tab's own grant's come over)
      try {
        const was = k.storage.getItem(this.newsPrefix() + g.id);
        if (was !== null && k.tab) {
          if (k.tab.getItem(this.newsPrefix() + g.id) === null) k.tab.setItem(this.newsPrefix() + g.id, was);
          k.storage.removeItem(this.newsPrefix() + g.id);
        }
      } catch { /* (no storage) */ }
    }
    if (back) for (const id of idsUnder(k.tab, this.newsPrefix())) if (id !== live() && !back.some((g) => g.id === id)) this.forget(id);
    // (what is saved listed first, the grants read after: a grant is kept before any update of it is saved, so another
    //  tab's new one is never taken for one that is gone)
    const saved = idsUnder(k.storage, this.newsPrefix());
    if (!k.remembered || !saved.length) return;
    let kept: Kept["grant"][];
    try { kept = (Object.values(await k.remembered()) as Kept[]).flatMap((x) => x?.grant ?? []); } catch { return; }
    const over = new Set(kept.filter((g) => g.expires !== null && Date.now() >= g.expires).map((g) => g.id));
    kept = kept.filter((g) => !over.has(g.id));
    for (const id of saved) {
      const g = kept.find((x) => x.id === id);
      if (g) this.forgetAt(id, g.expires);
      else if (id !== live() && (over.has(id) || (back !== null && !back?.some((x) => x.id === id)))) this.forget(id);
    }
  }

  takeNews() {
    return this.state() === "on" ? this.news()?.take() ?? null : null;
  }
  /** The message `key` (its id, preface.ts's messageKey), which may have gone from a page before this one, was taken by the
   *  agent or refused: the updates that went with it are told, or wait for the next. */
  newsSettled(key: string, ok: boolean) {
    this.news();
    for (const u of this.updates.values()) u.settled(key, ok);
  }

  private noteNews() {
    const news = this.news();
    if (!news) return;
    news.sync();
    let moved = false;
    // (oldest first, so a batch found at once keeps its order and the newest are the ones kept. A round is a status
    //  and its number: opening a task to read its proposal changes neither, and tells nothing)
    for (const t of [...this.tasks].sort((x, y) => x.entry.updated - y.entry.updated)) {
      const e = t.entry, key = `${e.status}:${e.round}`, was = news.seen.get(e.task);
      if (was === key) continue;
      news.seen.set(e.task, key);
      moved = true;
      if (was === undefined) continue;
      const code = t.code ?? e.reason_code;
      if (e.status === "proposal") news.push({ title: e.title, what: "proposal", round: e.round, ...(t.proposal && t.proposal.round === e.round ? { files: t.proposal.files.map((f) => ({ path: f.path, change: f.change })) } : {}) });
      else if (e.status === "interrupted") news.push({ title: e.title, what: code === "failed" ? "failed" : code === "switched_off" ? "switched_off" : "interrupted" });
      else if (e.status === "merged" || e.status === "closed" || e.status === "failed") news.push({ title: e.title, what: e.status });
    }
    if (moved) news.save();
  }

  // (what the page shows changed: while the switch is on, the list kept as it is now)
  private changed() {
    this.noteNews();
    if (this.keepAt && this.state() === "on") {
      // (each entry as the agent lists it: an interrupted task with its reason and code, so the kept list says why too)
      const kept = (t: DelegateTask) => (t.entry.status === "interrupted" ? { ...t.entry, ...(t.reason !== undefined ? { reason: t.reason } : {}), ...(t.code !== undefined ? { reason_code: t.code } : {}) } : t.entry);
      try { this.keepAt.storage.setItem(this.keepAt.key, JSON.stringify({ v: 1, tasks: this.tasks.slice(0, DELEGATE_LIMITS.kept).map(kept) })); } catch { /* (no room: the last one kept stays) */ }
    }
    this.o.changed();
  }

  /** Follow this pairing (or none): its switch, and its task.event notifications. */
  attach(p: AgentPairing | null) {
    for (const u of this.unlisten.splice(0)) u();
    this.p = p;
    this.tasks = [];
    this.wasOn = false;
    if (p) {
      this.unlisten.push(p.onChange(() => this.moved()));
      this.unlisten.push(p.onNotification((method, params) => { if (method === "task.event") this.heard(params); }));
    }
    this.moved();
  }

  state(): DelegateState {
    const p = this.p;
    if (!p || p.state !== "granted" || !p.hello?.features?.includes(DELEGATE_FEATURE)) return "unoffered";
    if (this.off) return "turning-off";
    return p.grant?.delegate === true ? "on" : "off";
  }

  /** Why Delegate isn't offered to the agent connected and granted here (DelegateMissing). */
  missing(): DelegateMissing {
    const p = this.p;
    if (!p || p.state !== "granted" || this.state() !== "unoffered") return null;
    return /^claude\b/i.test(p.hello?.agent.client ?? "") ? "update" : "agent";
  }

  task(id: string) { return this.tasks.find((t) => t.entry.task === id); }
  /** Whether the list shown is the agent's (tasks.list answered since the switch was on, or the agent was back). */
  listed = false;

  // (the pairing moved: a switch turned on reads the list; without the switch, no tasks are shown)
  private moved() {
    const p = this.p, grant = p?.grant?.id;
    if (p?.grant) this.forgetAt(p.grant.id, p.grant.expires);
    if (this.activeGrant !== grant) {
      // (this grant revoked, by the person or at its end (AgentPairing.revoke): its updates go at once; a connection
      //  only lost keeps them, for the grant's return)
      if (this.activeGrant && !grant && p?.cleanup) this.forget(this.activeGrant);
      this.activeGrant = grant;
      this.tasks = [];
      this.wasOn = false;
      this.loading.clear();
    }
    const on = this.state() === "on";
    if (!on) this.listed = false;
    if (on && !this.wasOn) void this.refresh().catch(() => {});
    if (!on && this.state() !== "turning-off" && this.tasks.length) this.tasks = [];
    this.wasOn = on;
    this.changed();
    const at = `${p?.id}:${p?.state}:${p?.cleanup}:${grant}`;
    if (at !== this.sweptAt) { this.sweptAt = at; void this.sweep(); }
  }

  private client(): TaskClient {
    if (!this.p) throw new AgentError("closed", "the agent isn't connected");
    return TaskClient.of(this.p);
  }

  /** The list, from tasks.list: each task's entry, its thread kept (and read further if it is open and moved on). */
  async refresh() {
    const p = this.p, n = ++this.lists, had = new Set(this.tasks.map((t) => t.entry.task));
    const news = this.news();
    news?.sync();
    const { tasks } = TASK_RESULTS["tasks.list"](await this.client().request("tasks.list", {}));
    if (p !== this.p || news !== this.news() || this.state() !== "on") return;
    // A list has the commit but no paths. Read just the diff for a changed round missed
    // while disconnected, before publishing it. Never request a file from another pairing.
    const proposals = new Map<string, NonNullable<DelegateTask["proposal"]>>();
    for (const e of tasks) {
      const was = news?.seen.get(e.task);
      if (e.status !== "proposal" || !e.proposal || !was || was === `proposal:${e.round}` || this.task(e.task)?.proposal?.commit === e.proposal) continue;
      try {
        const d = TASK_RESULTS["tasks.diff"](await this.client().request("tasks.diff", { task: e.task, commit: e.proposal }));
        if (d.task === e.task && d.commit === e.proposal && d.round === e.round) proposals.set(e.task, d);
      } catch { /* the list still establishes the round */ }
      if (p !== this.p || news !== this.news() || this.state() !== "on") return;
    }
    // (a list asked for later is shown already: this one has nothing newer)
    if (n < this.listOf) return;
    this.listOf = n;
    // (a task that came while this list was on its way isn't in it: it stays)
    const next: DelegateTask[] = this.tasks.filter((t) => !had.has(t.entry.task) && !tasks.some((e) => e.task === t.entry.task));
    for (const entry of tasks) {
      const t = this.task(entry.task);
      if (t) {
        // (an answer older than what this page has (a task.event came after it was made) never moves a task back: chip())
        chip(t, entry.seq, entry);
        if (t.loaded && entry.seq > t.thread.applied_seq) void this.open(entry.task).catch(() => {});
      }
      const current = t ?? fresh(entry), proposal = proposals.get(entry.task);
      if (proposal && current.entry.proposal === proposal.commit) current.proposal = proposal;
      next.push(current);
    }
    this.tasks = next.sort((a, b) => b.entry.updated - a.entry.updated);
    this.listed = true;
    this.changed();
  }

  /** The task's last seq as far as this page knows, its thread read or not. */
  seqOf(id: string): number {
    const t = this.task(id);
    return t ? Math.max(t.heard, t.entry.seq, t.thread.applied_seq) : 0;
  }
  /** A task's thread read from the agent: tasks.get from what this page has, page by page, until its seq. */
  open(id: string): Promise<void> {
    const held = this.loading.get(id);
    if (held) return held;
    const run = (async () => {
      const p = this.p;
      for (let page = 0; page < DELEGATE_LIMITS.pages; page++) {
        const t = this.task(id);
        if (!t) return;
        const r = taskLog(await this.client().request("tasks.get", { task: id, after: t.thread.applied_seq }));
        if (p !== this.p || this.task(id) !== t) return;
        if (r.task.task !== id) throw new AgentError("bad_request", "the agent answered for another task");
        let cur = t;
        if (r.reset) {
          // (the agent doesn't know where this page was: read again from the start)
          cur = fresh(r.task);
          this.tasks = this.tasks.map((x) => (x === t ? cur : x));
        }
        for (const e of r.events) if (!take(cur, e)) break;
        // (the same rule for tasks.get's entry, unless the log was read again from its start)
        if (cur === t) chip(cur, r.task.seq, r.task);
        cur.loaded = true;
        this.changed();
        if (r.last >= r.task.seq || !r.events.length) return;
      }
    })();
    this.loading.set(id, run);
    return run.finally(() => this.loading.delete(id));
  }

  // (a task.event: an open task's thread takes it in order (a gap reads the log again); a task not open moves its chip
  //  only; a task not listed yet reads the list)
  private heard(params: unknown) {
    if (this.state() !== "on" && this.state() !== "turning-off") return;
    let n: { task: string } & TaskLogEntry;
    try { n = taskNotice(params); } catch { return; }
    const t = this.task(n.task);
    if (!t) { if (!this.off) void this.refresh().catch(() => {}); return; }
    t.heard = Math.max(t.heard, n.seq);
    if (!t.loaded || this.off) {
      if ("event" in n) chipOfEvent(t, n.event, n.seq);
      this.changed();
      return;
    }
    if (!take(t, n)) void this.open(n.task).catch(() => {});
    this.changed();
  }

  /** Close a task's proposal for good (tasks.close {proposal, seq}): the proposal as it was read (`seq`, from its
   * tasks.diff), so a task that moved on since is refused (stale) and nothing is closed; only with the switch on. */
  async close(id: string, commit: string, seq: number): Promise<string> {
    const s = this.state();
    if (s !== "on") throw new AgentError("forbidden", s === "turning-off" ? DELEGATE_TEXT.turningOff : DELEGATE_TEXT.off);
    const r = TASK_RESULTS["tasks.close"](await this.client().request("tasks.close", { task: id, proposal: commit, seq }));
    await this.refresh().catch(() => {});
    return r.status;
  }

  /** What a Merge wrote, recorded by the agent (tasks.merged, delegate-merge.ts's request): only with the switch on. */
  async merged(id: string, params: MergedParams): Promise<TaskResult<"tasks.merged">> {
    const s = this.state();
    if (s !== "on") throw new AgentError("forbidden", s === "turning-off" ? DELEGATE_TEXT.turningOff : DELEGATE_TEXT.off);
    if (params.task !== id) throw new AgentError("bad_request", "a merge of another task");
    const r = TASK_RESULTS["tasks.merged"](await this.client().request("tasks.merged", params));
    await this.refresh().catch(() => {});
    return r;
  }

  /** Whether a task may run code on this agent (its hello lists delegate.run, only where a task's notebooks can run, and
   * says RUNS_FROM or later), with the switch on. */
  runsOffered(): boolean { return this.state() === "on" && !this.runsOld() && !!this.p?.hello?.features?.includes(RUN_FEATURE); }
  /** Whether it's the agent's version that running code in a task waits for: one before RUNS_FROM, or none that can be read. */
  runsOld(): boolean { return !fromVersion(this.p?.hello?.agent.version, RUNS_FROM); }
  /** …so that this task, which may run code, doesn't go on there: Resume and Ask for changes are refused. */
  heldBack(id: string): boolean { return this.runsOld() && this.task(id)?.entry.run === true; }
  /** Whether this agent takes a note with Resume (sagebrush-agent 0.8.13 and later, by its hello's version), with the
   * switch on; an older one refuses the note (bad_request), said as noteOld. */
  notesOffered(): boolean {
    const v = /^(\d+)\.(\d+)\.(\d+)/.exec(this.p?.hello?.agent.version ?? "");
    return this.state() === "on" && !!v && [+v[1], +v[2], +v[3]].reduce((c, x, i) => (c !== 0 ? c : x - [0, 8, 13][i]), 0) >= 0;
  }

  /** Stop a working task (tasks.stop): its turn and its run stop, and it is interrupted (its chip at once). Only with the
   * switch on, only a task working now. */
  async stop(id: string): Promise<string> {
    const s = this.state();
    if (s !== "on") throw new AgentError("forbidden", s === "turning-off" ? DELEGATE_TEXT.turningOff : DELEGATE_TEXT.off);
    if (this.task(id)?.entry.status !== "working") throw new AgentError("stale", DELEGATE_TEXT.notWorking);
    const r = TASK_RESULTS["tasks.stop"](await this.client().request("tasks.stop", { task: id }));
    const now = this.task(id);
    // (its status at once; why it stopped comes with the agent's own event, so nothing older is shown meanwhile)
    if (now) { now.entry = { ...now.entry, status: r.status as TaskEntry["status"], question: false }; now.reason = undefined; now.code = undefined; this.o.changed(); }
    void this.refresh().catch(() => {});
    return r.status;
  }
  /** Resume an interrupted task (tasks.resume), with the person's note for its next turn if `note` is given: trimmed,
   * not empty, at most noteBytes, and only to an agent that takes one (notesOffered; one that refuses it anyway,
   * bad_request, is said as noteOld). Only with the switch on; its chip moves on at once. */
  async resume(id: string, note?: string): Promise<string> {
    const s = this.state();
    if (s !== "on") throw new AgentError("forbidden", s === "turning-off" ? DELEGATE_TEXT.turningOff : DELEGATE_TEXT.off);
    if (this.task(id)?.entry.status !== "interrupted") throw new AgentError("stale", DELEGATE_TEXT.notInterrupted);
    if (this.heldBack(id)) throw new AgentError("unsupported", DELEGATE_TEXT.runsOld);
    let params: { task: string; note?: string } = { task: id };
    if (note !== undefined) {
      const n = note.trim();
      if (!n) throw new AgentError("bad_request", DELEGATE_TEXT.noteEmpty);
      if (new TextEncoder().encode(n).length > DELEGATE_LIMITS.noteBytes) throw new AgentError("too_large", DELEGATE_TEXT.noteLong);
      if (!this.notesOffered()) throw new AgentError("unsupported", DELEGATE_TEXT.noteOld);
      params = { task: id, note: n };
    }
    let r: { status: string };
    try {
      r = TASK_RESULTS["tasks.resume"](await this.client().request("tasks.resume", params));
    } catch (e) {
      if (note !== undefined && e instanceof AgentError && e.code === "bad_request") throw new AgentError("unsupported", DELEGATE_TEXT.noteOld);
      throw e;
    }
    const now = this.task(id);
    // (working again at once: why it had stopped no longer applies, so its reason and code go with the status, as the
    //  agent's own working event would take them; a refused Resume threw above and keeps them)
    if (now) { now.entry = { ...now.entry, status: r.status as TaskEntry["status"], question: false }; now.reason = undefined; now.code = undefined; this.o.changed(); }
    void this.refresh().catch(() => {});
    return r.status;
  }

  /** Whether this agent drafts briefs (its hello lists chat.brief), with the switch on. */
  briefOffered(): boolean { return this.state() === "on" && !!this.p?.hello?.features?.includes(BRIEF_FEATURE); }

  /** A Delegate brief drafted by the agent from a Pair chat (chat.brief {conversation}): {title, brief, cut}, or an
   * AgentError with the agent's code (not_found, busy, unavailable, stopped, failed) or the page's own (timeout after
   * the agent's own 60 s bound and a margin). Only when briefOffered(). */
  async brief(conversation: string): Promise<{ title: string; brief: string; cut: boolean }> {
    if (!this.briefOffered()) throw new AgentError("unavailable", "this agent doesn't draft briefs");
    const r = briefResult(await this.client().request(BRIEF_FEATURE, { conversation }, { timeoutMs: DELEGATE_LIMITS.briefMs }));
    return { title: r.title, brief: r.brief, cut: r.cut };
  }
  /** The draft for this chat stopped (chat.brief_cancel): its request then ends, refused as stopped. */
  cancelBrief(conversation: string) { this.p?.notify("chat.brief_cancel", { conversation }); }

  /** Start a task (tasks.start): only with the switch on, never while it turns off. `cancel`: once it aborts, the task's
   * id is given back as soon as the agent has answered, the list not waited for, so that cancel() can close it at once. */
  async start(o: { title: string; prompt: string; docs: DelegateDoc[]; run: boolean; cancel?: AbortSignal }): Promise<string> {
    const s = this.state();
    if (s !== "on") throw new AgentError("forbidden", s === "turning-off" ? DELEGATE_TEXT.turningOff : DELEGATE_TEXT.off);
    // (another agent may have connected while the dialog was open)
    if (o.run && !this.runsOffered()) throw new AgentError("unsupported", this.runsOld() ? DELEGATE_TEXT.runsOld : DELEGATE_TEXT.runsNone);
    const news = this.news();
    const r = TASK_RESULTS["tasks.start"](await this.client().request("tasks.start", { title: o.title, prompt: o.prompt, target: "local", run: o.run, docs: o.docs }));
    news?.sync();
    news?.push({ title: o.title, what: "started", prompt: o.prompt });
    // The first listing can already be terminal. Start is our baseline even then.
    news?.seen.set(r.task, "working:0");
    news?.save();
    if (news !== this.news()) return r.task;
    // (cancelled already: closing it comes first, nothing is asked before it)
    const c = o.cancel;
    if (c?.aborted) return r.task;
    const listed = this.refresh().catch(() => {});
    await (c ? Promise.race([listed, new Promise((f) => c.addEventListener("abort", f, { once: true }))]) : listed);
    return r.task;
  }

  /** A task cancelled while it was starting, closed for good (tasks.revoke: its turn stops, queued work is dropped), as
   * soon as there is room for a request, however many are unanswered. One that is over already (`final`), or that the switch's off has stopped, needs nothing more; any other failure is the
   * caller's to say. */
  async cancel(id: string): Promise<void> {
    if (this.state() === "off") return;
    try {
      TASK_RESULTS["tasks.revoke"](await this.client().request("tasks.revoke", { task: id }, { wait: true }));
    } catch (e) {
      // (turned off while it waited: stopped by that)
      if ((e as AgentError)?.code !== "final" && (this.state() as DelegateState) !== "off") throw e;
    } finally { void this.refresh().catch(() => {}); }
  }

  /** Ask for changes (tasks.ask): the person's note, with their current versions of the task's own files (`current`),
   * goes back to the same task, which works again toward its next round. Only with the switch on, only on the task's
   * latest proposal, named with the seq it was read at (`seq`: the proposal view's tasks.diff, as Close sends; the
   * agent answers `stale` if the task moved on since, said as askMoved); the note is trimmed, not empty and at most
   * noteBytes. The task's chip goes back to Working at once. */
  async ask(id: string, o: { proposal: string; seq: number; note: string; current: DelegateDoc[] }): Promise<{ status: string; round: number }> {
    const s = this.state();
    if (s !== "on") throw new AgentError("forbidden", s === "turning-off" ? DELEGATE_TEXT.turningOff : DELEGATE_TEXT.off);
    const t = this.task(id);
    if (!t) throw new AgentError("not_found", DELEGATE_TEXT.askMoved);
    if (this.heldBack(id)) throw new AgentError("unsupported", DELEGATE_TEXT.runsOld);
    const note = o.note.trim();
    if (!note) throw new AgentError("bad_request", DELEGATE_TEXT.noteEmpty);
    if (new TextEncoder().encode(note).length > DELEGATE_LIMITS.noteBytes) throw new AgentError("too_large", DELEGATE_TEXT.noteLong);
    // (only a proposal the task still waits on: a task already working again (asked) or done has moved on)
    if (t.entry.status !== "proposal" || t.entry.proposal !== o.proposal) throw new AgentError("stale", DELEGATE_TEXT.askMoved);
    // (each current version within what the agent takes, said by name)
    for (const d of o.current) if (new TextEncoder().encode(d.content).length > TASK_LIMITS.doc) throw new AgentError("too_large", DELEGATE_TEXT.docLong(d.path));
    const news = this.news();
    let r: { status: string; round: number };
    try {
      r = TASK_RESULTS["tasks.ask"](await this.client().request("tasks.ask", { task: id, proposal: o.proposal, seq: o.seq, note, current: o.current }));
    } catch (e) {
      if (e instanceof AgentError && e.code === "stale") throw new AgentError("stale", DELEGATE_TEXT.askMoved);
      throw e;
    }
    news?.sync();
    news?.push({ title: t.entry.title, what: "asked", prompt: note });
    news?.save();
    if (news !== this.news()) return r;
    // (the chip at once, as the agent's own task_status will say: its event moves it on from there)
    const now = this.task(id);
    if (now && now.entry.status === "proposal") { now.entry = { ...now.entry, status: r.status as TaskEntry["status"], question: false }; this.changed(); }
    void this.refresh().catch(() => {});
    return r;
  }

  /** The switch turned on (AgentPairing.setDelegate). */
  turnOn(): boolean {
    const p = this.p;
    return !!p && this.state() === "off" && p.setDelegate(true);
  }

  /** The switch turned off: the tasks in `close` revoked first (closed for good), a few at a time, each failure or
   * timeout only reported (the ids returned); then the capability revoked, always. */
  async turnOff(close: string[]): Promise<string[]> {
    const p = this.p;
    if (!p || this.off) return [];
    this.off = true;
    this.changed();
    const failed: string[] = [];
    try {
      const left = [...close];
      const one = async () => {
        for (let id = left.shift(); id !== undefined; id = left.shift()) {
          try { TASK_RESULTS["tasks.revoke"](await TaskClient.of(p).request("tasks.revoke", { task: id }, { timeoutMs: this.o.closeMs ?? DELEGATE_LIMITS.closeMs })); } catch { failed.push(id); }
        }
      };
      await Promise.all(Array.from({ length: Math.min(DELEGATE_LIMITS.closing, left.length) }, one));
    } finally {
      p.setDelegate(false);
      this.off = false;
      // A proposal may have won the race with revocation. The next list gives the actual
      // outcomes for any tasks whose final notifications we missed.
      if (p === this.p) this.tasks = [];
      try { this.keepAt?.storage.removeItem(this.keepAt.key); } catch { /* (no storage) */ }
      this.moved();
    }
    return failed;
  }

  /** A proposal's files, for the proposal view: `commit` and its base only, each file checked against its blob id. */
  source(id: string, commit: string): ProposalSource & { seen(): { seq: number; base: string; commit: string; files: DiffFile[] } | null } {
    let diff: { base: string; commit: string; seq: number; files: DiffFile[] } | null = null;
    return {
      /** The task's seq when this proposal was last read (tasks.diff), its base, and its files: what a decision on it names. */
      seen: () => (diff ? { seq: diff.seq, base: diff.base, commit: diff.commit, files: diff.files } : null),
      diff: async (): Promise<ProposalDiff> => {
        const d = TASK_RESULTS["tasks.diff"](await this.client().request("tasks.diff", { task: id, commit }));
        if (d.task !== id || d.commit !== commit) throw new AgentError("bad_request", "the agent answered for another proposal");
        diff = d;
        return { base: d.base, proposal: d.commit, round: d.round, seq: d.seq, files: d.files.map((f) => ({ path: f.path, kind: f.kind, change: f.change })) };
      },
      file: async (path: string, at: string): Promise<string | null> => {
        const f = diff?.files.find((x) => x.path === path);
        const want = !diff || !f ? undefined : at === diff.commit ? f.blob : at === diff.base ? f.base_blob : undefined;
        if (want === undefined) throw new AgentError("bad_request", DELEGATE_TEXT.notThis);
        if (want === null) return null;
        const r = TASK_RESULTS["tasks.file"](await this.client().request("tasks.file", { task: id, commit: at, path }));
        const bytes = contentBytes(r.content);
        if (r.blob !== want || (await blobId(bytes)) !== want) throw new AgentError("stale", DELEGATE_TEXT.changed);
        if (typeof r.content === "string") return r.content;
        try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes); } catch { throw new AgentError("bad_request", DELEGATE_TEXT.binary); }
      },
    };
  }
}

function fresh(entry: TaskEntry): DelegateTask {
  const { reason, reason_code, ...rest } = entry;
  return { entry: rest, thread: newThread("task:" + entry.task, entry.title), proposal: null, skipped: 0, loaded: false, turn: null, starts: new Map(), heard: 0, ...(reason !== undefined ? { reason } : {}), ...(reason_code !== undefined ? { code: reason_code } : {}) };
}

// (a task's chip, its entry, moves only forward: one rule for its events, tasks.list and tasks.get. The entry's seq is
//  the seq of what the chip says. Above it, `next` replaces the status and the rest; at it, only what is missing is
//  filled in; below it, the chip doesn't change. A status's reason and a proposal's files are filled in from an older
//  event too, when it names what the chip already says: the log read when a task is opened, after its list entry)
type Extra = { reason?: string; code?: string; proposal?: DelegateTask["proposal"] };
function chip(t: DelegateTask, seq: number, entry: Partial<TaskEntry>, more: Extra = {}) {
  // (an entry's own reason and code (tasks.list, tasks.get) are the chip's extras, never its fields)
  const { reason, reason_code, ...next } = entry;
  if (reason !== undefined && more.reason === undefined) more = { ...more, reason };
  if (reason_code !== undefined && more.code === undefined) more = { ...more, code: reason_code };
  const was = t.entry;
  if (seq > was.seq) {
    t.entry = { ...was, ...next, seq };
    if (next.status !== undefined && next.status !== was.status) { t.reason = more.reason; t.code = more.code; }
    else {
      if (more.reason !== undefined) t.reason = more.reason;
      if (more.code !== undefined) t.code = more.code;
    }
    if (more.proposal) t.proposal = more.proposal;
    return;
  }
  if (seq === was.seq && was.proposal === null && next.proposal) t.entry = { ...was, proposal: next.proposal, round: next.round ?? was.round };
  if (more.reason !== undefined && t.reason === undefined && next.status === t.entry.status) t.reason = more.reason;
  if (more.code !== undefined && t.code === undefined && next.status === t.entry.status) t.code = more.code;
  if (more.proposal && more.proposal.commit === t.entry.proposal && t.proposal?.commit !== more.proposal.commit) t.proposal = more.proposal;
}
// (a task's own event on its chip: task_status and proposal)
function chipOfEvent(t: DelegateTask, e: TaskEvent, seq: number) {
  if (e.type === "task_status") chip(t, seq, { status: e.status, ...(e.status === "working" ? {} : { question: false }) }, { reason: e.reason, code: e.code });
  else if (e.type === "proposal") chip(t, seq, { round: e.round, proposal: e.commit }, { proposal: { round: e.round, base: e.base, commit: e.commit, files: e.files } });
}

/** One event of a task's log, in seq order: false if it doesn't follow on (a gap: read the log again). */
function take(t: DelegateTask, e: TaskLogEntry): boolean {
  const th = t.thread;
  if (e.seq <= th.applied_seq) return true;
  if (e.seq !== th.applied_seq + 1) return false;
  if ("refused" in e) {
    t.skipped++;
    th.applied_seq = e.seq;
    return true;
  }
  const ev = e.event;
  if (ev.type !== "turn") {
    // (task_status and proposal move the chip; the question events are M2's, not shown yet)
    chipOfEvent(t, ev, e.seq);
    th.applied_seq = e.seq;
    return true;
  }
  const d = ev.event as Record<string, unknown> & { type: string; turn_id?: string };
  // (a turn's events, untagged by the agent, belong to the turn its last turn_started began; tagged ones to their own)
  if (d.type === "turn_started" || !t.turn) t.turn = "s" + e.seq;
  const turn_id = typeof d.turn_id === "string" ? d.turn_id : t.turn;
  if (!t.starts.has(turn_id)) t.starts.set(turn_id, e.seq);
  apply(th, { ...d, seq: e.seq, turn_id } as unknown as TurnEvent);
  if (d.type === "turn_finished") t.turn = null;
  th.applied_seq = e.seq;
  return true;
}
