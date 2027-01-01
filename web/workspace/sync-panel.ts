// The Storage panel's Sync section (sync client step 5, plan-step5-sync-ui r4 §1): the switch, turning sync on and
// off, what the sync left aside, and "Delete my synced data…".
//
// - GET /api/sync/v1/status decides the switch; the page never probes with POST enable.  not_allowlisted: hidden, unless
//   this browser synced before (then said, with the account signed in); plan_has_no_sync, plan_unavailable (or its older
//   name, cocalc_unreachable: the same, asked again), deleted: shown disabled with the server's sentence, else the code in plain words (REASON_WORDS), never the code itself;
//   not_on_this_site (a self-hosted site): the server's sentence and no switch;
//   deleting: "Deleting…"; a status that can't be read: "unknown", never taken as off or on.
// - One PanelPoll per open panel: at most one request in flight and one timer; the server's delay clamped to
//   [PANEL.minMs, PANEL.maxMs], else a backoff of 2 s doubling to 60 s, ±20 %; closing aborts the request, clears the
//   timer and drops any late answer (DB3-STEP5-1).
// - Delete is offered only where the server enforces the account precondition (its status carries `limit_bytes`,
//   which the same server change adds): the coordinator's decision, Oct 24.  The confirmation is bound to the
//   account and generation it was shown for, and it is there for an account that may not sync any more; every outcome is in the table of r2/r3 §1.4, and nothing is ever POSTed
//   again without a click.
// - Sync is end-to-end encrypted, always. "Turn on sync…" is one button: for an account with no encryption keys yet it
//   sets them up (the encryption section's own flow, sync-e2e-panel.ts: this browser's keys, the recovery code) and then
//   turns sync on; with this browser's keys here, it turns sync on. In a browser with no keys for an account that has
//   some, that section says how to set it up; on a site without encrypted sync there is no button, only that.
import type { Workspace } from "./api";
import { req } from "./db";
import { refusalsOf, switchToIf } from "./sync-outbox";
import { readLife, sameLife, syncedHere, syncOffIf, type LifeMark } from "./sync-pins";
import { STARTED_OVER, SyncOwner } from "./sync-owner";
import { accountHash } from "../sync-protocol/protocol";
import { openHistoryDb } from "../notebook/stores.js";
import { readDebt, unackedDocs } from "../journal/rows.js";
import { CLIENT, type Refusal } from "./sync-client";
import { listedSummary, type Listed } from "./sync-view";
import { MY_FILES_REASON } from "./my-files-bind";
import { OLD_SYNC_REASON, UNREADABLE_MESSAGE, UNREADABLE_REASON, OldSyncError } from "./sync-old";
import { MAY_BE_BACK, RESET_BUTTON, RESET_CONFIRM, RESET_DONE } from "./sync-reset";
import { learnMore } from "../docs-link";
import { signInUrl } from "../share-client/upload";
import { syncConfirmDocs } from "./doc-sync-switch";
import { e2eSection, TURN_ON_CONFIRM } from "./sync-e2e-panel";
import { here as e2eHere } from "./e2e-here";
import { DOWNGRADED, NOT_HERE, SYNC_E2E_HOOK, type E2EChunk } from "./sync-e2e";

export const PANEL = {
  /** the server's delay, clamped to this range */
  minMs: 1000,
  maxMs: 600_000,
  /** without a usable delay: from `first`, doubling to `max`, ±`jitter` */
  backoff: { first: 2000, max: 60_000, jitter: 0.2 },
};

export type Status = { available: boolean; reason?: string; state: string; generation?: number; retry_after?: number; message?: string; limit_bytes?: number | null; used_bytes?: number; account?: string };
/** A status answer; `life`, the lifecycle of this browser it was read under (the panel's reads: an answer read across
 * a lifecycle change is "stale", never applied: the correctness review's CORR-PR130-3). */
/** `used`: whether this browser synced before for the account asked as (for any, when that isn't known).  `verified`: the server named the account it computed the answer for (its echo) and it is the session's; an old
 * server names none: the answer is shown, but its limit is not taken and no delete is offered from it.  "mismatch":
 * the echo names another account: never applied, asked again after the poll's backoff (no immediate retry). */
export type Answer = { ok: true; status: Status; account: string | null; email?: string | null; life?: LifeMark; used?: boolean; verified: boolean } | { ok: false; used?: boolean; why: "network" | "http" | "stale" | "mismatch"; code?: number; retryAfter?: number };

/** The server's delay as the panel takes it: a finite safe integer of ms, clamped; anything else, none. */
export function clampDelay(ms: unknown): number | undefined {
  if (typeof ms !== "number" || !Number.isSafeInteger(ms) || ms < 0) return undefined;
  return Math.min(PANEL.maxMs, Math.max(PANEL.minMs, ms));
}

/** One open panel's status requests: one in flight at most, one timer at most; close() ends both and every late
 * answer.  `random` and `after` are the clock's (tests: a fake one). */
export class PanelPoll {
  private ac: AbortController | null = null;
  private timer: (() => void) | null = null;
  private gen = 0;
  private wait: number = PANEL.backoff.first;
  closed = false;
  /** (tests) requests made */
  requests = 0;
  constructor(private askOnce: (signal: AbortSignal) => Promise<Answer>, private onAnswer: (a: Answer) => void, private random: () => number = Math.random, private after: (ms: number, f: () => void) => () => void = (ms, f) => { const t = setTimeout(f, ms); return () => clearTimeout(t); }) {}
  get busy() { return !!this.ac; }
  get armed() { return !!this.timer; }
  /** One request now, unless one is in flight (single-flight) or the panel closed. */
  request() {
    if (this.closed || this.ac) return;
    this.timer?.();
    this.timer = null;
    const ac = new AbortController(), g = this.gen;
    this.ac = ac;
    this.requests++;
    this.askOnce(ac.signal).then((a) => {
      if (this.ac === ac) this.ac = null;
      if (g !== this.gen || this.closed) return;
      this.onAnswer(a);
    }, () => { if (this.ac === ac) this.ac = null; });
  }
  /** The next request after the server's delay (clamped) or the backoff's; one timer at most.  Returns the wait. */
  later(serverMs?: number): number | undefined {
    if (this.closed) return undefined;
    this.timer?.();
    const d = clampDelay(serverMs) ?? this.nextBackoff();
    this.timer = this.after(d, () => { this.timer = null; this.request(); });
    return d;
  }
  /** A timer of the panel's own (a Retry's wait, §1.4): it replaces the poll's, one at most. */
  wake(ms: number, f: () => void) {
    if (this.closed) return;
    this.timer?.();
    this.timer = this.after(ms, () => { this.timer = null; if (!this.closed) f(); });
  }
  /** A good answer: the backoff starts again from its first step. */
  good() { this.wait = PANEL.backoff.first; }
  private nextBackoff() {
    const j = PANEL.backoff.jitter, d = Math.round(this.wait * (1 - j + 2 * j * this.random()));
    this.wait = Math.min(PANEL.backoff.max, this.wait * 2);
    return d;
  }
  close() {
    this.closed = true;
    this.gen++;
    this.ac?.abort();
    this.ac = null;
    this.timer?.();
    this.timer = null;
  }
}

type Fetch = typeof fetch;
/** The server's reason codes for sync being off or not available, in plain words: the foot says "Sync off: <words>",
 * the panel the same as a sentence; the code itself only in the foot's tooltip.  A reason in words already (the
 * client's own: "sign in first") is said as it is; a code not in the table, generic words. */
export const REASON_WORDS: Record<string, string> = {
  not_allowlisted: "not available for this account",
  not_on_this_site: "this site doesn't sync files",
  plan_has_no_sync: "your plan doesn't include sync",
  plan_unavailable: "this account's plan can't be checked right now",
  cocalc_unreachable: "this account's plan can't be checked right now",
  deleted: "this account was deleted",
  unavailable: "not available right now",
};
const CODE = /^[a-z0-9]+(_[a-z0-9]+)*$/;
export function reasonWords(reason: string): { text: string; code?: string } {
  if (Object.hasOwn(REASON_WORDS, reason)) return { text: REASON_WORDS[reason], code: reason };
  return CODE.test(reason) && !/^[a-z]+$/.test(reason) ? { text: REASON_WORDS.unavailable, code: reason } : { text: reason };
}
const sentence = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
const fmt = (n: number) => (n < 1024 ? `${n} B` : n < 2 ** 20 ? `${(n / 1024).toFixed(1)} KB` : n < 2 ** 30 ? `${(n / 2 ** 20).toFixed(1)} MB` : `${(n / 2 ** 30).toFixed(2)} GB`);
function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: Record<string, unknown> = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) (el as any)[k] = v;
  el.append(...kids);
  return el;
}
const btn = (text: string, onclick: () => void, cls = "") => { const b = h("button", { textContent: text, className: cls }); b.onclick = onclick; return b; };

function retryOf(r: Response, body: { retry_after?: unknown } | null): number | undefined {
  if (typeof body?.retry_after === "number") return body.retry_after;
  const v = r.headers.get("retry-after");
  return v && /^\d+$/.test(v) ? Number(v) * 1000 : undefined;
}
/** One status, with the session's account (its hash, from /api/share/me) read with it: the panel's confirmations
 * are bound to both.  The account is read before the status and again after it (its body read): a session that
 * changed across the read (another tab signed in as another account) makes the answer "stale", never applied, and
 * it is asked again (the correctness review's CORR-PR130-4). */
export async function askStatus(f: Fetch, signal: AbortSignal): Promise<Answer> {
  try {
    let email: string | null = null;
    const who = async () => {
      const me = await f("/api/share/me", { credentials: "same-origin", signal });
      const b = me.ok ? ((await me.json()) as { account_id?: unknown; email?: unknown }) : null;
      email = typeof b?.email === "string" && b.email ? b.email : null;
      return typeof b?.account_id === "string" ? b.account_id : null;
    };
    const id = await who();
    const r = await f("/api/sync/v1/status", { credentials: "same-origin", signal });
    if (!r.ok) return { ok: false, why: "http", code: r.status, retryAfter: retryOf(r, null) };
    const status = (await r.json()) as Status;
    if ((await who()) !== id) return { ok: false, why: "stale" };
    const account = id !== null ? await accountHash(id) : null;
    // (the server's echo: the account it computed this answer for, from the same request's session; a session that
    // went to another account and back across the read (A, B, A) is caught here, the correctness review's CORR-PR130-4)
    if (typeof status.account === "string" && status.account !== account) return { ok: false, why: "mismatch" };
    return { ok: true, status, account, email, verified: typeof status.account === "string" && account !== null };
  } catch {
    return { ok: false, why: "network" };
  }
}

/** The panel's line for old sync state here: short; what to do (OLD_SYNC_MESSAGE's words) is in the docs,
 * /docs/storage#sync-off. */
export const OLD_SYNC_LINE = "Sync is off here: this browser synced with an older version of Sagebrush.";

export type SectionHost = { say(text: string): void; fail(e: unknown): void; usage(): Promise<{ files: { count: number; bytes: number } }>; confirm?: (text: string) => boolean; prompt?: (text: string) => string | null };

/** What sync is, under the button that turns it on. */
export const SYNC_LINE = "Sync your files and notebooks between your own devices. They're encrypted in this browser before they're sent, so the server can't read them.";
/** What Delete my synced data deletes. (No amount: the plan's counts what the account shares too, which stays.) */
/** (the server deletes only after a sign-in confirmed just now: this note has its link) */
const CONFIRM_FIRST = "Nothing was deleted yet: confirm it's you, then delete again.";
const SYNCED = "your synced files and notebooks, with their history, from the server, for all your browsers";
/** For an account that may not sync now, and synced before. */
const KEPT_LINE = "Files and notebooks you synced before are still on the server.";
/** For an account with no keys yet that has something on the server: maybe files synced before they were encrypted, which start
 * over. (True in any browser: what is there may be only what the account shares, and what this one synced another account's.) */
export const OLDER_BROWSERS = "If you synced files before sync was encrypted, they are in the browsers you used then. To have them everywhere, turn sync on in one of those first.";
/** Whether sync is set up for the account, as the panel last read its key chain: `none`, no keys yet; `here`, this
 * browser has keys for it; `elsewhere`, only other devices do; `unavailable`, the site has no encrypted sync. */
type Setup = "asking" | "unavailable" | "none" | "here" | "elsewhere" | "withheld" | "unknown";
// (while the account has no keys the encryption section has one button, the setup's, which this panel's own button
// presses: not shown twice. What it says of a setup that failed is shown, and so is what the setup needs first, with its
// link: signing in again)
let styled = false;
function style() {
  if (styled) return;
  styled = true;
  document.head.append(h("style", { textContent: ".sync-e2e.setup > :not(.error, .warn, .warn + p) { display: none; }" }));
}

/** The Sync section, drawn into `into`; dispose() (the panel's close) ends its poll and its subscription. */
/** What the details read gives: the listed paths and the refusals of namespace `ns` (a seam for tests). */
/** (and the refusals' seen mark: the n of the newest one shown when their list was last opened, 0 if never) */
type DetailsRead = (ns: string) => Promise<[Listed | undefined, Refusal[] | undefined, number?]>;
/** The notebooks with edits the server hasn't acknowledged (their ids), or `over` when there are too many to count
 * (a seam for tests). */
/** (`place`: where this page's notebooks sync, SyncOwner.docPlace) */
export type ReadUnacked = (place?: string) => Promise<{ ids: string[]; behind?: string[]; unsure?: string[]; over: boolean }>;
/** Records that this device's refusals up to number `n` were looked at (a seam for tests). */
type MarkSeen = (ns: string, n: number) => Promise<void>;
export function syncSection(w: Workspace, into: HTMLElement, host: SectionHost, opts: { fetch?: Fetch; random?: () => number; after?: (ms: number, f: () => void) => () => void; readDetails?: DetailsRead; markSeen?: MarkSeen; readUnacked?: ReadUnacked } = {}): { dispose: () => void; poll: PanelPoll; refresh: () => void } {
  const f: Fetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  const confirmFn = host.confirm ?? ((t: string) => confirm(t)), promptFn = host.prompt ?? ((t: string) => prompt(t));
  const owner = SyncOwner.of(w);
  const sec = h("div", { className: "sync" });
  // (until sync's status is read: said, never a blank section)
  sec.append(h("h4", { textContent: "Sync" }), h("p", { className: "note", textContent: "Checking sync…" }));
  // (end-to-end encryption's own section, beside sync's: this browser's keys, and the account's devices)
  style();
  const e2eBox = h("div", { className: "sync-e2e" });
  into.append(sec, e2eBox);
  let last: { status: Status; account: string | null; email?: string | null; verified: boolean } | null = null;
  // (whether this browser synced before for the account shown: only then is sync offered here, and one that is off for
  // the account said, not hidden. My files is the sync of a browser that never did)
  let usedHere = false;
  const offered = () => usedHere || !!SYNC_E2E_HOOK.client;
  // (a deletion being followed: its account and generation, until status says off)
  let deleting: { generation: number; account: string } | null = null;
  let note = "";
  let retryAt = 0;
  let setup: Setup = "asking";
  // (the setup's question, answered yes, said what turning sync on uploads: not asked again when sync is then turned on)
  let uploads = "", agreed = false;
  // (a reset of this browser's sync running: its button disabled meanwhile)
  let resetting = false;
  // (each draw's generation: a details read started by an older draw, or after close, never touches the panel:
  // the hardening review's CORR-PR130-1)
  let renderGen = 0;
  const readDetails: DetailsRead = opts.readDetails ?? ((ns) => new Promise((ok, no) => {
    const meta = w.ws.transaction("meta").objectStore("meta");
    Promise.all([req(meta.get(`sync:${ns}:listed`)), refusalsOf(w.ws, ns), req(meta.get(`sync:${ns}:refusedSeen`))]).then((v) => ok(v as any), no);
  }));
  const markSeen: MarkSeen = opts.markSeen ?? ((ns, n) => raiseSeen(w.ws, ns, n));
  const readUnacked: ReadUnacked = opts.readUnacked ?? unackedNotebooks;
  // (every status read bound to the lifecycle it started under: one that a lifecycle change overtook is dropped and
  // asked again, never applied (the correctness review's CORR-PR130-3))
  const boundStatus = async (signal: AbortSignal): Promise<Answer> => {
    const before = await readLife(w);
    const a = await askStatus(f, signal);
    if (!sameLife(await readLife(w), before)) return { ok: false, why: "stale" };
    const used = await syncedHere(w, a.ok ? a.account : null);
    return a.ok ? { ...a, life: before, used } : { ...a, used };
  };
  const poll = new PanelPoll(boundStatus, (a) => answered(a), opts.random, opts.after);
  const e2e = e2eSection(e2eBox, {
    chain: async () => {
      // (no setup under way: one that was agreed to and came to nothing is over, and what turns sync on next asks)
      if (!e2e.busy()) agreed = false;
      const account = last?.account;
      let c: { status: number; entries?: unknown } = { status: 0 };
      try {
        // (tests of the client without keys: taken as set up here, with no encryption section)
        if (SYNC_E2E_HOOK.client) return (c = { status: 404 });
        const r = await f("/api/sync/v1/e2e/chain?from=0", { credentials: "same-origin" });
        const b = r.status === 200 ? ((await r.json().catch(() => null)) as { entries?: unknown } | null) : null;
        return (c = { status: r.status, entries: b?.entries });
      } finally {
        const now = SYNC_E2E_HOOK.client ? "here" : await setupOf(c, account ?? null);
        // (read for another account than the one shown now: that one's own read answers)
        if (last && last.account === account && !poll.closed) {
          if (now === "unknown") poll.later();
          if (now !== setup) {
            setup = now;
            draw();
          }
        }
      }
    },
    chunk: () => import(/* @vite-ignore */ new URL("/sagebrush-e2e.js", location.href).href) as Promise<E2EChunk>,
    // (the account the server confirmed for this answer, only: never a guess)
    hash: async () => (last?.verified ? last.account : null),
    // (an account's earlier sync, from before encryption, never stands in the way of the setup)
    sync: () => ({ on: false, used: false }),
    offer: offered,
    enable: (expect) => enableOnce(expect),
    reason: () => owner.own.reason,
    reconcile: () => void owner.reconcile(),
    confirm: (text) => {
      if (text !== TURN_ON_CONFIRM) return confirmFn(text);
      return (agreed = confirmFn(uploads ? `${text}\n\n${uploads}` : text));
    },
    prompt: (text, value) => (host.prompt ? host.prompt(text) : prompt(text, value)),
  });
  const unsub = owner.onChange(() => { if (last && !poll.closed) draw(); });

  function answered(a: Answer) {
    if (a.ok === false && a.why === "stale") return poll.request();
    if (a.ok === false) {
      last = null;
      setup = "asking";
      // (sync's status unknown or signed out: nothing of encryption's section is kept from an earlier answer)
      e2e.clear();
      const signedOut = a.why === "http" && a.code === 401;
      // (never synced here: sync isn't offered here, so there is nothing to sign in for, or to check)
      usedHere = a.used === true;
      if (!offered()) {
        sec.replaceChildren();
        if (!signedOut) poll.later(a.retryAfter);
        return;
      }
      // (signed out: sign-in itself, back to this page, never through the share dialog)
      sec.replaceChildren(h("h4", { textContent: "Sync" }), signedOut
        ? h("p", { className: "note" }, h("a", { className: "btn", href: signInUrl(location.pathname + location.search + location.hash), textContent: "Sign in" }), " to use sync")
        : h("p", { className: "note", textContent: "Can't check sync right now" }));
      // (unknown is never off or on: asked again later; a 401 is said and left)
      if (!signedOut) poll.later(a.retryAfter);
      return;
    }
    // (while the account's keys can't be read, each try waits longer than the one before)
    if (setup !== "unknown") poll.good();
    if (last?.account !== a.account) {
      setup = "asking";
      agreed = false;
    }
    last = { status: a.status, account: a.account, email: a.email ?? null, verified: a.verified };
    usedHere = a.used === true;
    const st = a.status;
    // (the plan's limit is the account's: kept for this browser's sync only if its namespace is that account's, so no
    // other account's limit is ever published under it)
    if ("limit_bytes" in st && limitIsOurs(a)) owner.limit = { limit_bytes: st.limit_bytes ?? null, used_bytes: st.used_bytes ?? 0 };
    // (a deletion followed to its end only on verified answers: an unverified one never completes or drops it)
    if (deleting && a.verified) {
      if (a.account !== deleting.account) {
        deleting = null;
        note = "Signed in as another account: this deletion isn't followed here any more";
      } else if (st.state === "off") {
        deleting = null;
        note = "Your synced data was deleted. This browser's copy is unchanged.";
      } else if (st.state !== "deleting" && (st.generation ?? 0) > deleting.generation) {
        deleting = null;
        note = "Sync was turned on again since";
      }
    }
    draw();
    // (the account's keys couldn't be read last time: read again)
    if (setup === "unknown" && st.available && !e2e.busy()) void e2e.refresh();
    if (deleting || st.state === "deleting") poll.later(st.retry_after);
    else if (!st.available && (st.reason === "plan_unavailable" || st.reason === "cocalc_unreachable")) poll.later(st.retry_after);
  }

  function draw() {
    if (!last) return;
    const st = last.status;
    renderGen++;
    // (encryption's section read again only when what it depends on changes (the verified account, sync's state, the
    // owner's reason, this browser's use), not on every progress redraw; emptied while sync is unavailable)
    if (!st.available) e2e.clear();
    else e2e.update(JSON.stringify([last.verified ? last.account : null, st.state, owner.own.reason ?? null, usedHere]));
    e2eBox.classList.toggle("setup", setup === "none" || setup === "withheld");
    sec.replaceChildren();
    // (off the allowlist: nothing at all, unless this browser synced before for that account: then what changed, and as whom)
    if (!st.available && st.reason === "not_allowlisted") {
      if (!usedHere) return;
      sec.append(h("h4", { textContent: "Sync" }));
      sec.append(h("p", { className: "note" }, `${st.message ?? `Sync is off here: ${REASON_WORDS.not_allowlisted}`}${last.email ? ` (signed in as ${last.email})` : ""}. `.replace(/\.\. $/, ". "), learnMore("storage#sync-off")));
      return;
    }
    // (a site that syncs nobody's files, a self-hosted one: that is said, and there's nothing to turn on)
    if (!st.available && st.reason === "not_on_this_site") {
      sec.append(h("h4", { textContent: "Sync" }), h("p", { className: "note", textContent: st.message ?? sentence(REASON_WORDS.not_on_this_site) }));
      return;
    }
    // (never synced here: nothing is offered. What the account synced from other browsers is said, and can be deleted, also
    // by an account that may not sync any more)
    const why = owner.view().s.reason, offer = offered();
    const blocked = why === OLD_SYNC_REASON || why === UNREADABLE_REASON;
    const running = owner.client !== null || owner.view().s.state !== "off";
    const on = st.state !== "off";
    if (!offer && !blocked && !running && (why !== MY_FILES_REASON || !st.available) && !note && !deleting && !on) return;
    sec.append(h("h4", { textContent: "Sync" }));
    if (note) sec.append(h("p", { className: "note" }, note, ...(note === CONFIRM_FIRST ? [" ", h("a", { className: "btn", href: "/auth/login?reauth=1&return=" + encodeURIComponent(location.pathname), target: "_blank", rel: "noopener", textContent: "Confirm it's you" })] : [])));
    // (one short line, and what it means or what to do in the docs: /docs/storage, web/docs/storage.md)
    const line = (text: string, doc: string, cls = "note") => sec.append(h("p", { className: cls }, text + " ", learnMore(doc)));
    // (EXACT-ONLY: old sync state here: sync can't be turned on, and the page says what to do; its sync data
    // unreadable (R-DET-1): off the same, without advice to clear anything.  Older sync data has a way out here, the
    // reset (sync-reset.ts, SyncOwner.resetHere); unreadable data has none (reload), so no reset is offered for it)
    if (blocked) {
      const sw = btn("Turn on sync…", () => {});
      sw.disabled = true;
      sec.append(sw);
      line(why === OLD_SYNC_REASON ? OLD_SYNC_LINE : UNREADABLE_MESSAGE, "storage#sync-off");
      if (why === OLD_SYNC_REASON) {
        const r = btn(RESET_BUTTON, () => void resetOnce());
        r.disabled = resetting;
        sec.append(r);
      }
      return;
    }
    if (deleting || st.state === "deleting") {
      const sw = btn("Deleting your synced data…", () => {});
      sw.disabled = true;
      sec.append(sw);
      return;
    }
    if (!st.available) {
      if (offer) {
        const sw = btn("Turn on sync…", () => {});
        sw.disabled = true;
        sec.append(sw);
        line(st.message ?? (st.reason ? sentence(reasonWords(st.reason).text) : "Sync isn't available"), "storage#sync");
      }
      if (on) {
        line(KEPT_LINE, "storage#sync-delete");
        offerDelete(st);
      }
      return;
    }
    const v = owner.view();
    const here = running;
    if (!on || !here) {
      const elsewhere = "Sync is on for your account, not in this browser.";
      const older = () => { if (st.state === "active" && setup === "none" && st.used_bytes !== 0) sec.append(h("p", { className: "note", textContent: OLDER_BROWSERS })); };
      // (My files has this browser's files, so there is no sync to turn on here: where it is, instead)
      if (why === MY_FILES_REASON) sec.append(h("p", { className: "note" }, `${MY_FILES_REASON}. `, h("a", { href: "/agents/", textContent: "Open the Agents page" })));
      else if (!offer) {
        if (on) line(elsewhere, "storage#sync");
        older();
      }
      else if (setup === "asking") sec.append(h("p", { className: "note", textContent: "Checking sync…" }));
      else if (setup === "unknown") sec.append(h("p", { className: "note", textContent: "Can't check sync right now" }));
      else if (setup === "unavailable") line(`Sync is ${NOT_HERE}.`, "storage#sync");
      else if (setup === "withheld") sec.append(h("p", { className: "note", textContent: DOWNGRADED }));
      else if (setup === "elsewhere") {
        sayOver(sec);
        line(elsewhere, "storage#sync");
      }
      else {
        sayOver(sec);
        older();
        sec.append(btn("Turn on sync…", () => void (setup === "none" ? setUpOnce() : enableOnce())));
        line(setup === "here" && on ? elsewhere : SYNC_LINE, "storage#sync");
      }
    } else {
      // (the foot: its count of refused changes not yet looked at is added by the details' read, below; what sync does
      // and doesn't do yet is the docs', behind the link after the switch)
      sec.append(h("p", { className: "sync-foot", textContent: `Sync is on: ${foot(v.s)}` }), btn("Turn off sync here", () => void off()), " ", learnMore("storage#sync"));
    }
    const lim = owner.limit;
    if (lim && lim.limit_bytes !== null) sec.append(h("p", { className: "note", textContent: `Your plan's storage: ${fmt(lim.used_bytes)} of ${fmt(lim.limit_bytes)} used` }));
    if (on) {
      // (the details' own container, replaced by the read that belongs to this draw, and only by it)
      const box = h("div", { className: "sync-details" });
      sec.append(box);
      void details(renderGen, box);
    }
    if (on) offerDelete(st);
  }

  /** Delete my synced data, for an account that has some. */
  function offerDelete(st: Status) {
    // (only where the server enforces the account precondition (its status carries limit_bytes))
    // (and only from an answer whose account the server named and the session confirmed: never from an old server's)
    if (!("limit_bytes" in st) || !st.generation || !last?.verified) return;
    const d = btn("Delete my synced data…", () => void del(), "danger");
    if (Date.now() < retryAt) {
      d.disabled = true;
      d.textContent = `Try again in ${Math.ceil((retryAt - Date.now()) / 1000)} s`;
    }
    // (apart from what turns sync on, and said for itself: it isn't the way to turn it off)
    const box = h("div", { className: "sync-delete" }, h("p", { className: "note", textContent: `Deletes ${SYNCED}. Your browsers' own copies stay.` }), d);
    box.style.marginTop = "1.5em";
    sec.append(box);
  }

  /** The details of draw `gen`, into its own container: after each await, nothing is done unless that draw is still
   * the newest, the panel open, and the lifecycle the one it read (no stale, duplicate or late blocks); a failed read
   * is said in the container, never left unhandled. */
  async function details(gen: number, box: HTMLElement) {
    const current = () => gen === renderGen && !poll.closed && box.isConnected;
    try {
      const life = await owner.durable();
      if (!life || !current()) return;
      const [listed, refused, seenMark] = await readDetails(life.ns);
      if (!current()) return;
      const now = await owner.durable();
      if (!current() || !now || now.ns !== life.ns || now.epoch !== life.epoch) return;
      const parts: HTMLElement[] = [];
      if (listed?.count) parts.push(h("details", {}, h("summary", { textContent: listedSummary(listed) }), ...listed.paths.slice(0, 20).map(([p, why]) => h("div", { textContent: why === "renamed" ? `${p}: renamed: another device has one with this name` : `${p} (${why})` }))));
      // (changes the server refused that nobody has looked at yet: counted in the foot, which points here; opening
      // this list, which shows every one kept (the last 100), marks them looked at, and the count goes)
      const seen = Number.isSafeInteger(seenMark) ? seenMark! : 0;
      // (the notebooks' words as last read, for the foot redrawn when the refusals are marked seen)
      let lastNb: Notebooks | undefined;
      const unseen = unseenRefusals(refused, seen);
      if (refused?.length) {
        const shown = refused.slice(-CLIENT.refusalsKept);
        const what = `${refused.length} change${refused.length === 1 ? "" : "s"} the server refused (${shown.length} shown of ${refused.length} kept`;
        const summary = h("summary", { textContent: what + (unseen ? `, ${unseen} new)` : ")") });
        const rows = h("div", { className: "sync-refused-rows" }, ...shown.map((r) => h("div", { textContent: `${r.path || "(no path)"}: ${refusalWords(r)}` })));
        rows.style.maxHeight = "12em";
        rows.style.overflowY = "auto";
        const list = h("details", { className: "sync-refused" }, summary, rows);
        // (marked in place, the list left open: the foot and the summary lose the count once the mark is kept)
        if (unseen) list.addEventListener("toggle", () => {
          if (!list.open || !current()) return;
          // (up to the newest shown: every row is drawn, so opening means each was shown)
          const newest = Math.max(0, ...shown.map((r) => r.n).filter((n): n is number => Number.isSafeInteger(n)));
          markSeen(life.ns, newest).then(() => {
            if (!current()) return;
            summary.textContent = what + ")";
            const f = sec.querySelector(".sync-foot");
            if (f) f.textContent = `Sync is on: ${foot(owner.view().s, Date.now(), 0, lastNb)}`;
          }, () => {});
        });
        parts.push(list);
      }
      box.replaceChildren(...parts);
      // (notebooks (2c-3), as the sidebar's line reads them too (readNotebooks))
      // (read again while notebooks go up after Files is synced: nothing else says when they are done)
      for (let had = false; ; had = true) {
        const nb = await readNotebooks(owner, readUnacked);
        if (!current()) return;
        lastNb = nb;
        const footEl = sec.querySelector(".sync-foot");
        if ((unseen || nb || had) && footEl) footEl.textContent = `Sync is on: ${foot(owner.view().s, Date.now(), unseen, nb)}`;
        if (owner.view().s.state !== "synced" || !nb?.waiting) return;
        await new Promise((r) => setTimeout(r, NB_AGAIN_MS));
        if (!current()) return;
      }
    } catch {
      if (current()) box.replaceChildren(h("p", { className: "note", textContent: "This browser's sync details can't be read now" }));
    }
  }
  /** syncOff as a compare-and-set against the lifecycle the action saw (the correctness review's CORR-PR130-1): a late answer never
   * turns off a newer lifecycle.  Returns whether it applied; when it didn't, the note says so. */
  async function offIf(mark: LifeMark, kind: "off" | "deleting"): Promise<boolean> {
    const applied = await syncOffIf(w, mark, kind === "deleting" ? "deleted" : undefined);
    if (applied) owner.nudge(kind);
    else note = (note ? note + ". " : "") + "This browser's sync changed meanwhile (another tab), so it was left as it is";
    return applied;
  }

  // (one Turn on at a time: a click while one is asking (its status request, its confirm) does nothing)
  let enabling = false;
  /** Whether sync is set up for the account shown, from its key chain as the server answered. */
  async function setupOf(c: { status: number; entries?: unknown }, account: string | null): Promise<Setup> {
    if (c.status === 404) return "unavailable";
    if (c.status !== 200 || !Array.isArray(c.entries)) return "unknown";
    // (no keys there, though this browser has some of the account's: nothing to set up, whatever the server says)
    try {
      const sealed = !!account && (await e2eHere.sealed(account));
      return c.entries.length === 0 ? (sealed ? "withheld" : "none") : sealed ? "here" : "elsewhere";
    } catch { return "unknown"; }
  }
  /** Turn on, for an account with no keys yet: the encryption section's own setup (its one button here), whose question
   * also says what will be uploaded; it then turns sync on (deps.enable). */
  async function setUpOnce() {
    if (!offered() || enabling || e2e.busy() || !last) return;
    enabling = true;
    agreed = false;
    try { uploads = await uploadWords(last.status); } finally { enabling = false; }
    if (setup === "none" && !poll.closed) [...e2eBox.querySelectorAll("button")].find((b) => b.textContent === "Turn on encrypted sync…")?.click();
    // (its question answered yes, and then its next one with Cancel: over)
    if (!e2e.busy()) agreed = false;
  }
  /** Whether sync is off here because what was synced as it was is cleared (SyncOwner), until it is turned on again. */
  const startedOver = () => owner.view().s.message === STARTED_OVER;
  // (what may be back is said wherever a browser that synced before joins again, also one that had sync off)
  const rejoins = () => owner.view().s.rejoins === true;
  const sayOver = (to: HTMLElement) => {
    if (startedOver()) to.append(h("p", { textContent: STARTED_OVER }));
    if (rejoins()) to.append(h("p", { className: "note", textContent: MAY_BE_BACK }));
  };
  /** What turning sync on uploads, in words. */
  async function uploadWords(st: Status): Promise<string> {
    const use = await host.usage(), supported = "limit_bytes" in st;
    const lim = supported && st.limit_bytes !== null && st.limit_bytes !== undefined ? `\nYour plan's storage: ${fmt(st.used_bytes ?? 0)} of ${fmt(st.limit_bytes)} used.` : "";
    const warn = supported ? "" : "\nIf another tab signs in as another account meanwhile, check the account here afterwards.";
    // (sync used here before (its off lease kept, #375): the files may include ones fetched from other devices, which
    // are uploaded again as they are (sync-docs' ruling (5)); said, not counted: the coordinator's ruling (b); not beside
    // "0 data files")
    const fetched = owner.view().s.used && use.files.count > 0 ? " (files fetched from your other devices included)" : "";
    const docs = await syncConfirmDocs(location.origin, f);
    return `${use.files.count} data file${use.files.count === 1 ? "" : "s"} (${fmt(use.files.bytes)}) will be encrypted and uploaded${fetched}. ${docs}${rejoins() ? `\n${MAY_BE_BACK}` : ""}${lim}${warn}`;
  }
  /** `expect`: the account the caller turns sync on for (the E2E section's setup); nothing is sent for any other */
  async function enableOnce(expect?: string) {
    // (also what the encryption section's own flows end with: this browser's keys are set up, sync stays off)
    if (!offered() || enabling) return;
    enabling = true;
    try { await enable(expect); } finally { enabling = false; }
  }
  async function enable(expect?: string) {
    const st = last?.status, bound = last?.account ?? null;
    if (!st) return;
    // (asked for one account, and another is the verified one now: nothing turned on. The request below names `bound`,
    //  and the server refuses it for any other signed-in account, so a switch after this point is refused too)
    if (expect !== undefined && (bound !== expect || !last?.verified)) return poll.request();
    // (EXACT-ONLY: old sync state here, read afresh: nothing asked of the server; the owner's view says it. Before the
    // lifecycle is read: a sync from before end-to-end encryption is cleared by this look, which moves it on)
    if ((await owner.checkOld()).old) return poll.request();
    // (the lifecycle this action saw: the answer is applied here only if it is still the one)
    const mark = await readLife(w);
    const supported = "limit_bytes" in st;
    // (the setup asked already, with the same words: once)
    const asked = agreed && expect !== undefined;
    agreed = false;
    if (!asked && !confirmFn(`Turn on sync?\n${await uploadWords(st)}`)) return;
    // (without the server's precondition: the account read again just before, and the enable not sent if it moved)
    if (!supported) {
      const again = await askStatus(f, new AbortController().signal);
      if (!again.ok || again.account !== bound) {
        note = "You're now signed in as another account; check again";
        return poll.request();
      }
    }
    let r: Response;
    try {
      r = await f("/api/sync/v1/enable", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify(supported && bound ? { account: bound } : {}) });
    } catch {
      note = "Couldn't reach the server: nothing was turned on";
      return poll.request();
    }
    const body = (await r.json().catch(() => ({}))) as { generation?: number; error?: string; message?: string };
    if (r.status === 409 && body.error === "account_mismatch") {
      note = "You're now signed in as another account; check again";
      return poll.request();
    }
    if (!r.ok || !Number.isSafeInteger(body.generation) || !bound) {
      note = body.message ?? body.error ?? `Sync couldn't be turned on (${r.status})`;
      return poll.request();
    }
    let lease;
    const again = rejoins();
    try {
      lease = await switchToIf(w, `${bound}:${body.generation}:${w.device}`, mark);
    } catch (e) {
      if (!(e instanceof OldSyncError)) throw e;
      void owner.checkOld();
      return poll.request();
    }
    if (!lease) {
      note = "Sync was turned on for your account, but this browser's sync changed meanwhile (another tab), so it was left as it is";
      return poll.request();
    }
    note = again ? MAY_BE_BACK : "";
    owner.nudge("on");
    host.say("Sync turned on");
    poll.request();
  }

  async function off() {
    if (await offIf(await readLife(w), "off")) host.say("Sync turned off here: this browser's copy stays as it is");
    poll.request();
  }

  // (one reset at a time: asked with RESET_CONFIRM, then SyncOwner.resetHere (it refuses unreadable data, and does
  // nothing where nothing is blocked); afterwards RESET_DONE in the note and the panel drawn afresh: Turn on offered)
  async function resetOnce() {
    if (resetting || !confirmFn(RESET_CONFIRM)) return;
    resetting = true;
    draw();
    try {
      await owner.resetHere();
      note = RESET_DONE;
    } catch (e) {
      host.fail(e);
    } finally {
      resetting = false;
    }
    if (!poll.closed) draw();
  }

  async function del() {
    const st = last?.status, account = last?.account;
    if (!st || !account || !st.generation || Date.now() < retryAt) return;
    const mark = await readLife(w);
    // (what is on the server alone goes for good. Said in every browser: none knows for sure that it has everything)
    const typed = promptFn(`Delete your synced data? This deletes ${SYNCED}. It can't be undone. Your browsers' own copies stay, but this browser may not have everything: what none of your browsers has is lost. Look in the others first.\n\nType "delete" to confirm.`);
    if (typed !== "delete") return;
    const generation = st.generation;
    let r: Response;
    try {
      r = await f("/api/sync/v1/delete", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/json" }, body: JSON.stringify({ confirm: "delete", generation, account }) });
    } catch {
      return lost(generation, account, mark);
    }
    const body = (await r.json().catch(() => ({}))) as { state?: string; error?: string; message?: string; retry_after?: number };
    if (r.status === 409 && body.error === "account_mismatch") {
      note = "Signed in as another account: nothing was deleted";
      return poll.request();
    }
    if (r.status === 429) {
      const d = clampDelay(retryOf(r, body)) ?? PANEL.backoff.first;
      retryAt = Date.now() + d;
      note = "The server asks to wait before deleting";
      // (the button enabled again when the wait ends: never an automatic POST)
      poll.wake(d, () => { retryAt = 0; draw(); });
      return draw();
    }
    if (r.status === 401 && body.error === "fresh_auth_required") {
      note = CONFIRM_FIRST;
      return draw();
    }
    if (!r.ok) {
      note = body.message ?? body.error ?? `The deletion was refused (${r.status})`;
      return draw();
    }
    if (body.state === "deleting") {
      note = "";
      await offIf(mark, "deleting");
      deleting = { generation, account };
      draw();
      poll.later(PANEL.minMs);
      return;
    }
    if (body.state === "stale") {
      note = "Sync was turned on again since; confirm again to delete the current data";
      return poll.request();
    }
    if (body.state === "none") {
      note = "There's no synced data to delete";
      await offIf(mark, "off");
      return poll.request();
    }
    return lost(generation, account, mark);
  }
  /** A delete whose answer was lost: one read-only status decides; nothing is POSTed again without a click. */
  async function lost(generation: number, account: string, mark: LifeMark) {
    const a = await boundStatus(new AbortController().signal);
    if (poll.closed) return;
    note = "Couldn't confirm the deletion";
    // (applied only to the lifecycle the action saw, or to this action's own change of it: when the compare-and-set
    // refuses (another tab changed it meanwhile), or the read was overtaken, the answer is stale: dropped, and the
    // status asked afresh (the correctness review's CORR-PR130-3))
    const stale = () => {
      note = "Couldn't confirm the deletion. This browser's sync changed meanwhile (another tab), so it was left as it is";
      poll.request();
    };
    let own = false;
    // (only a verified answer (its echo the session's account) may turn sync off here or follow the deletion: an
    // answer without an echo (an old, mixed or rolled-back server) is shown, nothing done (the correctness review's CORR-PR130-5))
    if (a.ok && !a.verified && a.account === account) note = "Couldn't confirm the deletion: the server didn't say which account its status is for; Delete again to send it once more";
    if (a.ok && a.verified && a.account === account) {
      if (a.status.state === "deleting") {
        if (!(own = await offIf(mark, "deleting"))) return stale();
        deleting = { generation, account };
      } else if (a.status.state === "off") {
        note = "There's no synced data to delete";
        if (!(own = await offIf(mark, "off"))) return stale();
      } else if ((a.status.generation ?? 0) > generation) note = "Sync was turned on again since; confirm again to delete the current data";
      else note = "Couldn't confirm the deletion: Delete again to send it once more";
    }
    if (!own && (a.ok === false ? a.why === "stale" : !a.life || !sameLife(a.life, mark))) return stale();
    if (poll.closed) return;
    answered(own && a.ok ? { ...a, life: undefined } : a);
  }
  /** Whether a status answer's limit may be this browser's: sync off here (shown only), or on for that account. */
  function limitIsOurs(a: Answer & { ok: true }): boolean {
    // (an answer whose account the server didn't name (an old server) is shown, its limit not taken)
    if (!a.verified) return false;
    if (!a.life || !a.life.ns || a.life.off) return true;
    return !!a.account && a.life.ns.startsWith(a.account + ":");
  }

  poll.request();
  return { dispose: () => { poll.close(); renderGen++; unsub(); e2e.dispose(); }, poll, refresh: () => poll.request() };
}

/** The Files sidebar's sync line ("" hides it): the foot's words while sync is on (with the notebooks', `nb`: readNotebooks); once sync was used here and is
 * off, "Sync off" (and why: "Sync off: your synced data was deleted"); never used here, nothing. */
export function sidebarLine(s: { state: string; waiting?: number; unsent?: number; unsentMore?: boolean; reason?: string; message?: string; used?: boolean; lastSynced?: number; stays?: { n: number; large: number }; full?: boolean }, now = Date.now(), nb?: Notebooks): string {
  if (s.state !== "off") return foot(s, now, 0, nb);
  // (sync on here but not running now: what hasn't gone up is said, never nothing)
  if (hasUnsent(s)) return unsentWords(s);
  // (the server's own sentence when it gave one, else the reason in the table's words)
  if (s.message) return s.message;
  return s.reason ? `Sync off: ${reasonWords(s.reason).text}` : s.used ? "Sync off" : "";
}
/** The foot's tooltip: the server's reason code, when the line says it in words. */
export function sidebarTitle(s: { state: string; reason?: string }, nb?: Notebooks): string | undefined {
  // (the line is cut short there)
  if (s.state === "synced" && nb?.stopped) return `${stoppedWords(nb.stopped)}: ${nb.stopped === 1 ? "its" : "their"} changes stay in this browser (opens the Storage panel)`;
  if (s.state === "synced" && !nb?.waiting && (nb?.behind || nb?.unsure)) return `${behindWords(nb)} (Opens the Storage panel)`;
  if (s.state === "synced" && nb?.unknown) return "It isn't known whether every notebook's edits have gone up (opens the Storage panel)";
  if (s.state === "synced" && nb?.waiting && nb.full) return "Your plan's storage is full: these edits stay in this browser, and go up once there is room (opens the Storage panel)";
  const code = s.state === "off" && s.reason ? reasonWords(s.reason).code : undefined;
  return code ? `Sync off (${code}): opens the Storage panel` : undefined;
}
/** Notebooks for the foot (2c-3): how many have edits waiting to go up, how many this page's document sync stopped
 * (they won't go up), and whether the waiting ones couldn't be counted (then said without a number); how many of the
 * waiting ones the server had no room for (`full`), how many lack edits that only another device has (`behind`), and how many may (`unsure`). */
export type Notebooks = { waiting: number; stopped: number; unknown?: boolean; full?: number; behind?: number; unsure?: number };
/** How soon the notebooks still going up once Files is synced are counted again. */
export const NB_AGAIN_MS = 3000;
/** The foot's words for a snapshot (r2 §2.3); while sync is on, the notebooks' (`nb`: edits waiting, said while
 * offline or syncing, and those that can't sync), and how many changes the server refused that nobody has looked at
 * yet, pointing to their list (the panel's "changes the server refused", below the foot). */
export function foot(s: { state: string; waiting?: number; unsent?: number; unsentMore?: boolean; reason?: string; lastSynced?: number; stays?: { n: number; large: number }; full?: boolean }, now = Date.now(), refused = 0, nb?: Notebooks): string {
  let base = footOf(s, now, nb);
  if (s.state === "off" || base === "Sync off") return base;
  const k = nb?.stopped ?? 0;
  // (first where the rest is synced: the sidebar's line is cut short, and must not read as if all were)
  if (k > 0) base = s.state === "synced" ? `${stoppedWords(k)} · ${base.replace(/^Synced/, "the rest synced")}` : `${base} · ${stoppedWords(k)}`;
  if (refused > 0) base += ` · ${refused} change${refused === 1 ? "" : "s"} couldn't sync (see "the server refused" below)`;
  return base;
}
const stoppedWords = (k: number) => `${k} notebook${k === 1 ? "" : "s"} can't sync`;
/** Said while a notebook lacks what another device synced before the account was encrypted: only that device can send it. */
const behindWords = ({ behind = 0, unsure = 0 }: Notebooks) => `Edits made on another device before encryption ${behind ? "aren't" : "may not be"} here yet${(behind || unsure) === 1 ? "" : ` (${behind || unsure} notebooks)`}. Open Sagebrush there once.`;
// (what waits, files' changes and notebooks' edits, in words: "2 changes and edits in 3 notebooks"; "" for nothing)
function waitingWords(n: number, nb?: Notebooks): string {
  const parts: string[] = [];
  if (n > 0) parts.push(`${n} change${n === 1 ? "" : "s"}`);
  if (nb?.unknown) parts.push("notebook edits");
  else if ((nb?.waiting ?? 0) > 0) parts.push(`edits in ${nb!.waiting} notebook${nb!.waiting === 1 ? "" : "s"}`);
  return parts.join(" and ");
}
const hasUnsent = (s: { unsent?: number; unsentMore?: boolean }) => (s.unsent ?? 0) > 0 || !!s.unsentMore;
/** This browser's changes not sent, in words ("3 changes not sent"; "1,000 or more changes not sent"; not all read
 * yet, none found so far: "some changes not sent"). */
export function unsentWords(s: { unsent?: number; unsentMore?: boolean }): string {
  const u = s.unsent ?? 0;
  if (s.unsentMore && u === 0) return "some changes not sent";
  return s.unsentMore ? `${u.toLocaleString("en-US")} or more changes not sent` : `${u.toLocaleString("en-US")} change${u === 1 ? "" : "s"} not sent`;
}
function footOf(s: { state: string; waiting?: number; unsent?: number; unsentMore?: boolean; reason?: string; lastSynced?: number; stays?: { n: number; large: number }; full?: boolean }, now: number, nb?: Notebooks): string {
  // (what hasn't gone up: the client's waiting records, or this browser's count of changes not sent, the larger)
  const u = s.unsent ?? 0, n = Math.max(s.waiting ?? 0, u);
  const notSent = hasUnsent(s) ? ` · ${unsentWords(s)}` : "";
  if (s.full) return "too many changes waiting to sync";
  switch (s.state) {
    // (never "Synced" while a change of this browser hasn't gone up, or a notebook's edits: Files is done first; nor while
    // edits are, or may be, on another device alone)
    case "synced": {
      if (hasUnsent(s)) return unsentWords(s);
      if (nb?.waiting) return nb.full ? `Storage full: ${waitingWords(0, nb)} wait` : `Syncing ${waitingWords(0, nb)}…`;
      if (nb?.behind || nb?.unsure) return behindWords(nb);
      if (nb?.unknown) return `Notebooks not checked · files synced${s.lastSynced ? ` ${ago(now - s.lastSynced)}` : ""}`;
      // (nor plainly while a file's version stays in this browser)
      const k = s.stays, not = k?.n ? `, ${k.n} file${k.n === 1 ? "" : "s"} not${k.large === k.n ? " (too large)" : k.large ? "" : " (not sent)"}` : "";
      return `Synced${not}${s.lastSynced ? ` · ${ago(now - s.lastSynced)}` : ""}`;
    }
    case "syncing": return `Syncing ${waitingWords(n, nb)}`.trimEnd() + "…";
    case "offline": return `Offline: ${waitingWords(n, nb) || `${n} changes`} wait`;
    case "paused": return `Paused: ${s.reason ?? "waiting"}${notSent}`;
    case "connecting": case "waiting": return `Connecting…${notSent}`;
    default: return "Sync off";
  }
}
// (the history database, kept open for the count, closed if another page upgrades it; and the last count, kept until
// the namespace's debt row changes: a T1's charge, an acknowledgement or a dropped notebook changes it)
let unackedDb: Promise<IDBDatabase> | null = null;
let unackedLast: { key: string; ids: string[]; behind?: string[]; unsure?: string[]; over: boolean } | null = null;
/** The notebooks' words for the foot (2c-3), for `owner`'s view now: those its document sync stopped, which won't send,
 * and, while offline or syncing, or synced on a page that syncs notebooks' contents (`docPlace`), those with edits waiting; the count read never holds the foot back: a failed or too
 * large one says "notebook edits".  Nothing to say: undefined.  Read by the panel's foot and the sidebar's line. */
export async function readNotebooks(owner: { view(): { s: { state: string } }; stoppedDocs(): string[]; keptDocs?(): Promise<string[]>; fullDocs?(): string[]; docPlace?(): string | undefined }, read: ReadUnacked = unackedNotebooks): Promise<Notebooks | undefined> {
  const s0 = owner.view().s, stopped = owner.stoppedDocs();
  const place = owner.docPlace?.();
  if (s0.state !== "offline" && s0.state !== "syncing" && !(s0.state === "synced" && place !== undefined)) return stopped.length ? { waiting: 0, stopped: stopped.length } : undefined;
  const said = (waiting: string[], behind: number, unsure: number) => {
    const full = waiting.length ? new Set(owner.fullDocs?.() ?? []) : null, n = full ? waiting.filter((id) => full.has(id)).length : 0;
    return s0.state === "synced" && !waiting.length && !stopped.length && !behind && !unsure ? undefined : { waiting: waiting.length, stopped: stopped.length, ...(n ? { full: n } : {}), ...(behind ? { behind } : {}), ...(unsure ? { unsure } : {}) };
  };
  try {
    const u = await read(place);
    const halted = new Set([...stopped, ...((await owner.keptDocs?.()) ?? [])]);
    return u.over ? { waiting: 0, stopped: stopped.length, unknown: true } : said(u.ids.filter((id) => !halted.has(id)), (u.behind ?? []).filter((id) => !halted.has(id)).length, (u.unsure ?? []).filter((id) => !halted.has(id)).length);
  } catch {
    return { waiting: 0, stopped: stopped.length, unknown: true };
  }
}
/** The notebooks with edits the server hasn't acknowledged: the debt row read first (cheap), the registry and slots
 * (one transaction) only when it changed since the last count. */
async function unackedNotebooks(place?: string): Promise<{ ids: string[]; behind?: string[]; unsure?: string[]; over: boolean }> {
  unackedDb ??= openHistoryDb({ onVersionChange: () => { void unackedDb?.then((db) => db.close()); unackedDb = null; } }).catch((e: unknown) => { unackedDb = null; throw e; });
  const db = await unackedDb;
  const d = await readDebt(db);
  // (`n`: raised by what changes the count and leaves the debt as it is, as a notebook that goes again whole)
  const keyOf = (v: { count: number; bytes: number; n?: number }) => `${v.count}:${v.bytes}:${v.n ?? 0}:${place ?? ""}`;
  if (!d.count && !d.n && place === undefined) return { ids: [], over: false };
  if (unackedLast?.key === keyOf(d)) return unackedLast;
  const r = await unackedDocs(db, { place });
  unackedLast = { key: keyOf(r.debt), ids: r.ids, behind: r.behind, unsure: r.unsure, over: r.over };
  return unackedLast;
}
/** Raises namespace `ns`'s refusals' seen mark to `n` in the workspace database `db`; never lowers it: read and raised in
 * one transaction, so a panel that read an older list, in this tab or another, never takes it back. */
export function raiseSeen(db: IDBDatabase, ns: string, n: number): Promise<void> {
  return new Promise((ok, no) => {
    const tx = db.transaction("meta", "readwrite"), st = tx.objectStore("meta"), k = `sync:${ns}:refusedSeen`;
    const g = st.get(k);
    g.onsuccess = () => { const cur = Number.isSafeInteger(g.result) ? g.result : 0; if (Number.isSafeInteger(n) && n > cur) st.put(n, k); };
    tx.oncomplete = () => ok();
    tx.onerror = tx.onabort = () => no(tx.error);
  });
}
/** Why a change didn't sync, in the panel's list: a file's version that stays in this browser said in words. */
function refusalWords(r: Refusal): string {
  if (r.id !== undefined && r.code === "too_large") return `too large to sync yet${r.limit ? ` (files of up to ${fmt(r.limit)} sync)` : ""}. It stays in this browser; your other devices keep the version before it, if there was one`;
  if (r.id !== undefined && r.code === "not_sent") return "this version's contents couldn't be read here, or the server didn't take them. Save the file again to sync it; your other devices keep the version before it, if there was one";
  if (r.id !== undefined) return `the server refused this version (${r.code}). It stays in this browser: save the file again to try once more; your other devices keep the version before it, if there was one`;
  return `the server refused this change (${r.code})`;
}
/** How many of `refused` came after the seen mark `seen` (the n of the newest shown when the list was last opened).
 * An entry without a number (kept before refusals were numbered) isn't counted as new. */
export function unseenRefusals(refused: Refusal[] | undefined, seen: number): number {
  return (refused ?? []).filter((r) => Number.isSafeInteger(r?.n) && r.n! > seen).length;
}
function ago(ms: number) {
  const m = Math.floor(ms / 60_000);
  return m < 1 ? "just now" : m < 60 ? `${m} min ago` : `${Math.floor(m / 60)} h ago`;
}
