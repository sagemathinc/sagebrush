// Which of the account's browsers were removed, asked of the site itself: this host hears of a removal although it was off
// when it happened, before the removed one can come in by the relay (a phone that's lost, say). What's asked for is the
// account's key chain (account-lists.ts): its browsers sign it and the site can't make it, so the site can only hold a newer
// one back. Asked with the relay token, as a browser says hello by the relay, a minute after the last answer at the earliest,
// at least each half hour while the relay is connected, and each five minutes while a browser is, by any way (straight, or on
// this computer's own port), also when the relay isn't.
//   - Removed there: refused here for good, with what it let in here (sessions.ts refuse). Only what the chain says is removed
//     counts, never that one isn't in it: a first chain may be true but old.
//   - No answer, or a fault of the site's: those this host knew before that go on; one it never let in waits. It's asked
//     again, soon at first, till there's an answer, and that ends the connections of those removed.
//   - The site refuses the relay token (taken away, say before the browser was removed), or answers with nothing that can be read: the
//     same for who comes in, but it's a fault with its own words (`fault`), as this host hears of no removal till that's mended.
//   - An answer that isn't one to go by (it doesn't check, forks, or is older than the last one here), or a chain that the
//     person began anew: nobody comes in by the relay, and it's said why. That stays so after a restart. A link made at this
//     computer itself is the way on: its code lets a browser in, and what this host knew of that account's chain is let go. (Keys begun anew are
//     also gone by once any browser of the new ones is known here, however it came in.)
//   - An answer about another account, or by another name of the site's, than this address gave this token before: the same.
//     A relay token is one account's for good. (Were it taken, a removal would go unsaid.) Of a token's first answer that can't
//     be told: if this host knows browsers of accounts, and none of the one answered for, its state says so ("other").
//   - A site that has no such thing (an older one, a relay run by itself): as before, till it has answered once.
// A browser on this same computer isn't asked about here: it's refused once a chain said so.
import { createHash } from "node:crypto";
import { e2eCore } from "../../../web/workspace/e2e/core-ready.ts";
import { parse } from "../../../web/workspace/e2e/core/envelope.mjs";
import { b64u, unb64u, verifySig } from "../relay/wire.ts";
import { accountOf, fingerprint, type Sessions } from "../sessions.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { type AccountLists, LIST_MAX } from "./account-lists.ts";
import type { AccountNamed } from "./vouch.ts";

/** What the site says. same: the last entry this host has is still the last; none: that account has no chain; unknown: it
 *  doesn't know the question; silent: nothing to go by, for now. */
export type Answer = { list: { site: string; account: string; entries: string[] } } | { same: true } | { none: true; site: string; account: string } | { unknown: true } | { silent: string; fault?: Fault };
/** Why there's nothing to go by, where that isn't only a site that can't be reached: it refuses this host's relay token; or it
 *  answers, and not with a list this host can read. */
export type Fault = "token" | "answer";
type Whose = { site: string; account: string; /** when it last answered so that it can be gone by */ heard?: number };
type Shut = { why: "bad" | "anew"; account: string; at: number; /** answered for this one, where `account` was before */ other?: Whose };
type ChainFile = { /** sites that answered once */ answered: string[]; /** whose token each is, as its site first answered: by the address asked and the token's hash */ whose?: (Whose & { at: string; token: string })[]; shut?: Shut };
const isWhose = (w: Whose) => typeof w?.site === "string" && typeof w.account === "string";
export const CHAIN: StateFormat<ChainFile> = {
  name: "account chain", version: 1, initial: () => ({ answered: [] }),
  check(d) {
    const f = d as ChainFile, s = f?.shut;
    if (!Array.isArray(f?.answered) || !f.answered.every((x) => typeof x === "string") || s !== undefined && (!["bad", "anew"].includes(s.why) || typeof s.account !== "string" || !Number.isFinite(s.at) || s.other !== undefined && !isWhose(s.other)) || f.whose !== undefined && (!Array.isArray(f.whose) || !f.whose.every((w) => isWhose(w) && typeof w.at === "string" && typeof w.token === "string"))) throw new Error("answered: sites; whose: each token's account; shut: why, whose and since when");
    return f;
  },
};

/** The address to ask, for a relay that's a site's (…/relay), else null. */
export function chainUrl(relayBase: string): string | null {
  const u = new URL(relayBase);
  if (u.pathname.replace(/\/+$/, "") !== "/relay") return null;
  return `${u.protocol === "wss:" ? "https:" : "http:"}//${u.host}/api/relay/v1/chain`;
}
const NOT_SO = "the site's answer isn't one Sagebrush understands";
/** An answer's text, read only as far as `max` bytes: null, and the rest not taken, if there's more. */
async function upTo(r: Response, max: number): Promise<string | null> {
  if (!r.body) return "";
  const parts: Uint8Array[] = [], from = r.body.getReader();
  for (let n = 0; ;) {
    const { done, value } = await from.read();
    if (done) return Buffer.concat(parts).toString("utf8");
    if ((n += value.length) > max) { await from.cancel().catch(() => {}); return null; }
    parts.push(value);
  }
}
/** Ask a site, page by page. `head`: the last entry this host has. */
export async function askSite(url: string, token: string, head: string | undefined, ms: number): Promise<Answer> {
  const signal = AbortSignal.timeout(ms), entries: string[] = [];
  let its = "", next = 0, chars = 0;
  try {
    for (;;) {
      const first = !entries.length;
      const r = await fetch(url, { method: "POST", redirect: "error", signal, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ from: next, ...(first && head ? { head } : {}) }) });
      if (r.status === 404 || r.status === 405) { await r.body?.cancel().catch(() => {}); return { unknown: true }; }
      if (!r.ok) { await r.body?.cancel().catch(() => {}); return r.status === 401 || r.status === 403 ? { silent: `the site refuses this computer's relay token (${r.status})`, fault: "token" } : { silent: `the site answered ${r.status}` }; }
      const text = await upTo(r, LIST_MAX.chars - chars);
      if (text === null) return { silent: "the site's answer is too long", fault: "answer" };
      let v: any; try { v = JSON.parse(text); } catch { return { silent: NOT_SO, fault: "answer" }; }
      // (its own form: a sign-in page or a proxy in front of it says nothing)
      if (v?.chain !== 1) return { silent: NOT_SO, fault: "answer" };
      if (first && head && v.same === true) return { same: true };
      const { account, aud, base, head: end } = v;
      if (typeof account !== "string" || typeof aud !== "string") return { silent: NOT_SO, fault: "answer" };
      if (first && end === null) return { none: true, site: aud, account };
      if (!Number.isSafeInteger(base) || base < 0 || !Number.isSafeInteger(end?.seq) || !Array.isArray(v.entries) || !v.entries.length || !v.entries.every((x: unknown) => typeof x === "string")) return { silent: NOT_SO, fault: "answer" };
      // (begun anew between two pages: asked again)
      const who = JSON.stringify([account, aud, base]);
      if (first) { its = who; next = base; } else if (who !== its) return { silent: "the site's answer changed as it was read" };
      entries.push(...v.entries); next += v.entries.length; chars += text.length;
      if (entries.length > LIST_MAX.entries || chars > LIST_MAX.chars) return { silent: "the site's answer is too long", fault: "answer" };
      if (next > end.seq) return { list: { site: aud, account, entries } };
    }
  } catch { return { silent: signal.aborted ? "the site didn't answer in time" : "the site can't be reached" }; }
}

const names = (l: { name: string; key: string }[]) => l.map((d) => `${d.name || "a browser"} (${fingerprint(d.key)})`).join(", ");
/** How long one asking takes at most. */
export const CHAIN_MS = 20_000;
/** An answer this old is asked for again as a browser says hello; that long is an answer waited for then; and this often
 *  it's asked anyway while the relay is connected. */
const FRESH_MS = 60_000, WAIT_MS = 4000, EVERY_MS = 30 * 60_000, WITH_MS = 5 * 60_000, AGAIN_MS = [10_000, 30_000, 60_000, 120_000, 300_000];
/** The relay says that the list has changed: asked at once, but for this no more often than so, whatever the relay sends. */
const LOOK_MS = 10_000;
export type Why = "chain-unsure" | "chain-bad" | "chain-anew";
export type ChainState = { state: "off" | "ok" | "other" | "silent" | "shut"; why?: string; since?: number; fault?: Fault; /** when the site last answered so that it can be gone by; none: never yet, for this token */ heard?: number };

export class AccountChain {
  private f: ChainFile;
  /** the last answer to go by: when, and whose chain it was (`generation` none: that account has none) */
  private last: { at: number; site: string; account: string; generation?: string; epoch?: number; /** the browsers on it now, by the names it has for them */ by?: Map<string, string>; chain?: Chain } | null = null;
  /** no answer since; how often it was asked again */
  private silent: { since: number; why: string; n: number; fault?: Fault } | null = null;
  private off = false;
  private asking: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private up = false;
  private stopped = false;
  /** when it's asked next by itself; 0: not */
  private next = 0;
  /** when the last question began; and when it's to be asked again for a browser let in on an older one, else 0 */
  private began = -Infinity;
  private due = 0;
  /** the relay said that there's something new, and no question has begun since; and when one last began for that */
  private news = false;
  private looked = -Infinity;
  constructor(private o: {
    path: string;
    /** the site, as its answers are kept by */
    at: string;
    /** the relay token's hash: whose it is stays so */
    token: string;
    ask(head: string | undefined): Promise<Answer>;
    lists: AccountLists; sessions: Sessions; log(s: string): void;
    /** the browsers' connections that didn't come from this computer end */
    cut(why: Why): void;
    /** a browser is connected now, by any way */
    here?(): boolean;
    now?: () => number; waitMs?: number;
  }) { this.f = readState(o.path, CHAIN); }
  private now() { return (this.o.now ?? Date.now)(); }
  private write(f: ChainFile) { writeState(this.o.path, CHAIN, f); this.f = f; }

  /** The relay is connected, or not any more. (Connected: asked at once, since nobody told this host of a change while it was away; and
   *  once more after a question that's under way, whose answer may be from before) */
  relay(up: boolean) { this.up = up; if (up && this.asking) this.news = true; else if (up) void this.ask(); else if (!this.asking) this.later(WITH_MS); }
  /** A browser has come, by any way: from now on it's asked more often, and at once if that's due. (Never put off: one may come again and again) */
  came() {
    if (this.asking) return;
    const now = this.now(), at = this.silent ? now + AGAIN_MS[0] : Math.max(now, this.began + WITH_MS);
    if (this.next === 0 || this.next > at) this.later(at - now);
  }
  /** The relay says that the account's list has changed: asked at once; while a question is under way, once more after it,
   *  as its answer may be from before. (It only says "ask": what counts is the list, which is checked as ever) */
  look() { this.news = true; if (!this.asking) this.later(LOOK_MS); }
  /** Whether a browser that's on the account's list now has signed `text`. The list is asked for first, whatever was known before; null: it can't be
   *  told now. `text` gets the account as the list names it, so nobody else's name for it counts.
   *  `by`: the name of the one that says it signed, and the epoch it says the list is in: both have to be so */
  async signed(text: (account: string) => string, sig: string, by?: { signer: string; epoch: number }): Promise<boolean | null> {
    // (one that's under way may have begun before the browser was removed)
    if (this.asking) await this.asking;
    await this.ask();
    const l = this.known();
    if (this.f.shut || this.silent || this.off || !l || !this.last) return null;
    const said = text(this.last.account);
    const one = by && this.last.by?.get(by.signer);
    if (by && (by.epoch !== this.last.epoch || !one || !l.now.includes(one))) return false;
    return (one ? [one] : l.now).some((k) => { const pub = unb64u(k, 32); return !!pub && verifySig(pub, said, sig); });
  }
  /** The account's chain, as it was read and checked here last; null: it can't be told now. (After `signed` it's the one that was asked for then) */
  chain(): Chain | null { return this.f.shut || this.silent || this.off || !this.whole() ? null : this.last!.chain!; }
  /** What is kept in a file is its end alone, and a browser may have brought a newer one (account-lists.ts): then the whole of it is asked for */
  private whole() { const c = this.last?.chain; return !!c && c.hashes.at(-1) === this.known()?.head; }
  stop() { this.up = false; this.stopped = true; clearTimeout(this.timer); }
  state(): ChainState {
    if (this.f.shut) return { state: "shut", why: this.f.shut.why, since: this.f.shut.at, ...this.heard() };
    if (this.silent && !this.off) return { state: "silent", why: this.silent.why, since: this.silent.since, ...(this.silent.fault ? { fault: this.silent.fault } : {}), ...this.heard() };
    if (this.off || !this.last) return { state: "off" };
    const l = this.last;
    return { state: this.o.sessions.onlyOthers(new Set(this.of(l.site, l.account).map((x) => x.account))) ? "other" : "ok", ...this.heard() };
  }
  private heard() { const heard = this.last?.at ?? this.whose()?.heard; return heard === undefined ? {} : { heard }; }
  /** (kept, so that it's known after a restart; the answers come minutes apart) */
  private noted(at: number) { const w = this.whose(); if (w) this.write({ ...this.f, whose: this.f.whose!.map((x) => (x === w ? { ...w, heard: at } : x)) }); }
  private later(ms: number) {
    clearTimeout(this.timer); this.next = 0;
    // (what the relay said isn't put off by anything else)
    if (this.news) ms = Math.min(ms, LOOK_MS, Math.max(0, this.looked + LOOK_MS - this.now()));
    if (!this.stopped && (this.up || this.o.here?.())) { this.next = this.now() + ms; this.timer = setTimeout(() => void this.ask(), ms); this.timer.unref?.(); }
  }

  /** Ask, one at a time. */
  ask(): Promise<void> {
    return (this.asking ??= (async () => {
      this.began = this.now(); this.due = this.next = 0;
      if (this.news) { this.news = false; this.looked = this.began; }
      try {
        const head = this.f.shut || !this.whole() ? undefined : this.known()?.head;
        await this.take(await this.o.ask(head).catch((): Answer => ({ silent: "the site can't be reached" })));
      } catch (e) { this.wait(`Sagebrush's own folder: ${(e as { code?: string })?.code ?? "it failed"}`); }
      finally { this.asking = null; this.later(this.silent && !this.off ? AGAIN_MS[Math.min(this.silent.n - 1, AGAIN_MS.length - 1)] : this.due ? Math.max(0, this.due - this.now()) : this.o.here?.() ? WITH_MS : EVERY_MS); }
    })());
  }
  /** The last list taken of the account answered for last. */
  private known() { const l = this.last; return l?.generation === undefined ? undefined : this.o.lists.all().find((x) => x.account === accountOf({ site: l.site, account: l.account, generation: l.generation! })); }
  private wait(why: string, fault?: Fault) {
    const was = this.silent;
    if (fault && was?.fault !== fault) this.o.log(fault === "token" ? `${why}, so it doesn't hear which of your browsers you remove from your account: remove them on this computer too (sagebrush-host browsers), or give it a new relay token. The ones it knows go on, and no new one is let in over the relay`
      : `which of your browsers were removed can't be read from the site's answer (${why}), so this computer doesn't hear of one you remove. The ones it knows go on, and no new one is let in over the relay. It's asked again`);
    else if (!was) this.o.log(`which of your browsers were removed can't be asked now (${why}): the ones this computer knows go on, and no new one is let in over the relay. It's asked again`);
    this.silent = { since: was?.since ?? this.now(), why, n: (was?.n ?? 0) + 1, ...(fault ? { fault } : {}) };
  }
  private shut(why: Shut["why"], account: string, says: string, other?: Whose) {
    const was = this.f.shut;
    if (was?.why !== why || was.account !== account || was.other?.site !== other?.site || was.other?.account !== other?.account) {
      this.write({ ...this.f, shut: { why, account, at: this.now(), ...(other ? { other } : {}) } });
      this.o.log(`no browser is let in over the relay: ${says}. To go on, make a new link on this computer and open it in your browser`);
    }
    this.silent = null;
    this.o.cut(why === "bad" ? "chain-bad" : "chain-anew");
  }

  private async take(a: Answer) {
    const at = this.now();
    if ("unknown" in a && !this.f.answered.includes(this.o.at)) { this.off = true; this.silent = null; return; }
    if ("silent" in a || "unknown" in a) { this.off = false; return "silent" in a ? this.wait(a.silent, a.fault) : this.wait("the site doesn't know the question any more", "answer"); }
    this.off = false;
    if (!this.f.answered.includes(this.o.at)) this.write({ ...this.f, answered: [...this.f.answered, this.o.at].slice(-20) });
    if ("same" in a) { this.last = { ...this.last!, at }; this.silent = null; this.noted(at); return; }
    const its: Whose = "none" in a ? { site: a.site, account: a.account } : { site: a.list.site, account: a.list.account }, first = this.whose();
    if (first && (first.site !== its.site || first.account !== its.account)) return this.shut("bad", first.account, "the site answered for another account than it did before for the same relay token", its);
    if ("none" in a) {
      // (one that had a chain keeps it: this is an older state of the site's than what this host saw)
      if (this.of(a.site, a.account).length) return this.shut("bad", a.account, "the site says that your account has no list of browsers, and this computer has seen one");
      // (it answers for the right account again)
      if (this.f.shut?.other) this.open();
      if (!first) this.keepWhose(its);
      this.last = { at, site: a.site, account: a.account }; this.silent = null; this.noted(at);
      return;
    }
    const { site, account, entries } = a.list, had = this.of(site, account);
    let state: Awaited<ReturnType<typeof replayed>>;
    try { state = await replayed(site, account, entries); }
    catch (e) {
      // (an entry that a newer Sagebrush wrote: nothing is wrong with it, but this one can't read on)
      if ((e as { code?: string })?.code === "unsupported_op") return this.wait("your list of browsers was written by a newer Sagebrush: update this one", "answer");
      return this.shut("bad", account, "the site's list of your browsers doesn't check");
    }
    const id = accountOf({ site, account, generation: state.generation }), was = had.find((l) => l.account === id);
    if (was) {
      try { e2eCore().checkPin(state, { seq: was.seq, hash: was.head, generation: was.generation }); }
      catch { return this.shut("bad", account, "the site's list of your browsers is older than the one this computer has seen, or another one"); }
    } else if (had.some((l) => this.o.sessions.hasOf(l.account)) && !this.o.sessions.hasOf(id)) return this.shut("anew", account, "your account's keys were begun anew, and it knows your browsers by the old ones");
    const all = [...state.devices.values()], key = (d: { sign: Uint8Array }) => b64u(d.sign), now = new Set(all.filter((d) => d.removed === null).map(key)), out = all.filter((d) => d.removed !== null).map(key).filter((k) => !now.has(k));
    // (first those that go, in a file: this list isn't kept before they're refused)
    const S = this.o.sessions, off = new Set(out), under = S.list().devices.filter((d) => d.identity && off.has(d.identity)).flatMap((d) => S.letIn(d.key));
    const gone = this.o.sessions.refuseRemoved(out, now, this.o.lists.elsewhere(id));
    if (gone.length) this.o.log(`removed from your account, and refused here from now on: ${names(gone)}`);
    // (let in by one of those, and on the account's list itself: it stays, and the person hears of it)
    const stay = [...new Map(under.filter((d) => !gone.some((g) => g.key === d.key)).map((d) => [d.key, d])).values()];
    if (gone.length && stay.length) this.o.log(`let in by what was removed, and still paired, as your account has them: ${names(stay)}. If one isn't yours, remove it from your account too`);
    this.o.lists.keep({ account: id, generation: state.generation, seq: state.seq, head: state.head, recovery: b64u(state.recovery.sign), now: [...now] });
    if (!first) this.keepWhose(its);
    if (this.f.shut) this.open();
    if (this.silent) this.o.log("the site answers again which of your browsers were removed");
    this.last = { at, site, account, generation: state.generation, epoch: state.epoch.n, by: new Map(all.filter((d) => d.removed === null).map((d) => [d.id, key(d)])), chain: { base: state.base, hashes: state.hashes, adds: addsFrom(state.ops, state.base) } }; this.silent = null; this.noted(at);
  }
  private open() { const { shut: _, ...rest } = this.f; this.write(rest); this.o.log("your list of browsers is one to go by again: they're let in over the relay"); }
  /** Whose this token is, as this site first said. */
  private whose() { return this.f.whose?.find((w) => w.at === this.o.at && w.token === this.o.token); }
  private keepWhose({ site, account }: Whose) { this.write({ ...this.f, whose: [...(this.f.whose ?? []).filter((w) => w.at !== this.o.at || w.token !== this.o.token), { at: this.o.at, token: this.o.token, site, account }].slice(-20) }); }
  /** What was taken here of that account's chains. */
  private of(site: string, account: string) { return this.o.lists.all().filter((l) => l.account === accountOf({ site, account, generation: l.generation })); }

  /** A browser says hello over the relay: asked first, unless that was just done; then why it doesn't come in, or null.
   *  `may`: it could come in (sessions.ts mayEnter). For another the site isn't asked: anybody could use up what it answers. */
  async refuses(key: string, of: AccountNamed | undefined, identity: string | undefined, may: boolean): Promise<Why | null> {
    if (!may) return this.verdict(key, of, identity);
    const came = this.now();
    if (!this.off) await this.fresh(came - FRESH_MS);
    let r = this.verdict(key, of, identity);
    // (a chain that began since the last answer: by a newer one, then)
    if (r === "chain-anew" || r === "chain-bad") { await this.fresh(came); r = this.verdict(key, of, identity); }
    // (let in on an answer from before it came: a removal since then is heard of within a minute)
    if (r === null && !this.off && !this.silent && this.began <= came && !this.due) { this.due = came + FRESH_MS; if (!this.asking) this.later(FRESH_MS); }
    return r;
  }
  /** …with an answer from after `since`, if there's one soon. */
  private async fresh(since: number) {
    if (this.last && !this.silent && this.last.at > since) return;
    // (no answer a moment ago: nobody waits for the next one, which is on its way by itself)
    if (this.silent && !this.asking && this.up) return;
    await Promise.race([this.ask(), new Promise((r) => setTimeout(r, this.o.waitMs ?? WAIT_MS).unref?.())]);
    // (too slow for this one: it's as no answer, till it comes)
    if (this.asking && !this.silent) this.wait("the site didn't answer in time");
  }
  private verdict(key: string, of: AccountNamed | undefined, identity: string | undefined): Why | null {
    if (this.f.shut) return this.f.shut.why === "bad" ? "chain-bad" : "chain-anew";
    if (this.off) return null;
    if (this.silent) return this.o.sessions.knew(key, identity, this.silent.since) ? null : "chain-unsure";
    const l = this.last;
    if (!l || !of || of.site !== l.site || of.account !== l.account) return null;
    return l.generation === undefined ? "chain-bad" : l.generation === of.generation ? null : "chain-anew";
  }
  /** The account that a device here is of (sessions.ts Device.account), by its names: only the one whose chain was heard. */
  named(account: string): AccountNamed | null {
    const l = this.last, of = l?.generation === undefined ? null : { site: l.site, account: l.account, generation: l.generation };
    return of && accountOf(of) === account ? of : null;
  }
  /** Whether the account's own list, asked for now, has this browser. null: no answer, or none that can be gone by. */
  async has(of: AccountNamed, identity: string): Promise<boolean | null> {
    // (an answer under way was asked for before: it may be from before a removal)
    const wait = async (f: () => Promise<void>) => { let t: ReturnType<typeof setTimeout> | undefined; try { await Promise.race([f(), new Promise((r) => { t = setTimeout(r, this.o.waitMs ?? WAIT_MS); })]); } finally { clearTimeout(t); } };
    if (this.asking) await wait(() => this.asking ?? Promise.resolve());
    if (this.asking) return null;
    const since = this.now(); await wait(() => this.ask());
    const l = this.last;
    if (this.asking || this.off || this.silent || this.f.shut || !l || l.at < since ) return null;
    if (l.generation !== of.generation || l.site !== of.site || l.account !== of.account) return false;
    return !!this.known()?.now.includes(identity);
  }
  /** One came in by a code made at this computer: what was known of its account's chain is let go (unless the answers were
   *  for another account), and it's asked for anew. */
  pairedByCode(of: AccountNamed | undefined) {
    const s = this.f.shut;
    if (!s || !of) return;
    // (the token's account is that browser's, says who is at this computer: it's the one before, or the one answered for now)
    if (s.other && of.account === s.other.account && of.site === s.other.site) this.keepWhose(s.other);
    else if (of.account !== s.account) return;
    if (!s.other) this.o.lists.forget(this.of(of.site, of.account).filter((l) => l.generation !== of.generation || s.why === "bad").map((l) => l.account));
    const { shut: _, ...rest } = this.f; this.write(rest);
    this.last = null;
    void this.ask();
  }
}

/** A chain's state, checked whole: from its first entry, or from the one that began it anew, whose earlier ones are gone. */
async function replayed(site: string, account: string, entries: string[]) {
  const ctx = { aud: site, account }, bytes = entries.map((x) => new TextEncoder().encode(x)), first = parse(bytes[0], ctx) as { body: { op: string; generation: string; seq: number }; signed: Uint8Array };
  const anchor = first.body.op === "reset" ? { account, aud: site, generation: first.body.generation, seq: first.body.seq, hash: createHash("sha256").update(first.signed).digest("base64url") } : null;
  const state = (await e2eCore().replayFrom(bytes, ctx, { anchor, pin: null })) as { generation: string; base: number; seq: number; head: string; hashes: readonly string[]; devices: ReadonlyMap<string, { sign: Uint8Array; removed: number | null }>; recovery: { sign: Uint8Array } };
  // (each was checked just now, with who signed it: one that was let in, and not removed by then)
  return { ...state, ops: bytes.map((b) => (parse(b, ctx) as { body: Op }).body) };
}
type Op = { op: string; device?: { kind?: string } };
/** The account's chain: the hash of each entry from number `base` on, and the first number after which every entry only lets one more browser in */
export type Chain = { base: number; hashes: readonly string[]; adds: number };
/** By a list of what's allowed, which is one: whatever else an entry does, or doesn't say, counts as a change of the keys */
export function addsFrom(ops: readonly Op[], base: number): number {
  let n = ops.length - 1;
  while (n > 0 && ops[n].op === "add" && ops[n].device?.kind === "browser") n--;
  return base + n;
}
