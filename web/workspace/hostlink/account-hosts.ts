// The person's hosts, the same in each of the account's browsers: the account's own record (../e2e/account-record.ts) kept
// in step with what this browser has (account-local.ts), and what this browser signs so that a host knows it, and lets the
// others in (host/src/link/vouch.ts). In the Cloud chunk; the page tells it what its connections say (`Connections`).
//
// - Taken over first, then written: what's there is put in place here, and only then is it the version this browser took
//   last; what this browser adds goes up after. A page closed anywhere between does the same again.
// - One tab at a time (a lock); each reads afresh what this browser has.
// - Every account has a record from the start, so having one says nothing. It's written again after a browser came in (which
//   waits for that), and after one was removed.
// - Vouchers: for each host that knows this browser, and each of the account's browsers that it doesn't know. Not by itself
//   for one that came in with the recovery code, or was let in, at any remove, by one that did: whoever finds the code has
//   that much. The browser that approved it by its six digits signs for it, nobody else does, and another's voucher for it is
//   taken out as the list is read; else it's paired at each host by that host's link.
// - What the account's browsers sign with is in the list too, so what the person wrote or named in one, a project say, is
//   theirs in the others without comparing codes. Not of one in by the recovery code.
// - Who added a host or a signing key is that browser's own signed word in the entry, checked here by the key chain, never
//   what the list says. A host added by one in by the recovery code stays in the list, and isn't kept, opened or
//   given anything here until it's paired here too.
// - What a host says it knows is what drops a voucher or makes a new one, so two browsers don't undo each other's.
import { channelText, VOUCHED_KINDS, voucherText, type AccountNamed, type Identity } from "../../../host/src/link/vouch.ts";
import { emptyList, fromEarlier, fromRemoved, goneNone, hostEntryText, NewerList, readList, sameList, signerEntryText, withGone, writeList, type AccountList, type ListedHost, type ListedSigner, type ListedVoucher } from "../account-list";
import type { Chunk, Device } from "../my-files-keys";
import type { AccountRecord, RecordRead } from "../e2e/account-record";
import { adopt, aloneHosts, baseOf, followed, goneBefore, leaveAccount, setAlone, setIn, setNo, setNot, setTold, noteTook, setShort, shortBy, shortOf, toldShort, settle, toldOf, toWrite, written } from "./account-local";
import { copyHidden, forgetKept, forgetSent, HOSTS_ARRANGED, HOSTS_FORGOTTEN, HOSTS_KEY, linkEpoch, ownerNow } from "./sign-out";
import { keepOnlyHosts } from "./chat-cache";
import { forgetHostRecord, hostRecords, HOSTS_CHANGED } from "./hosts";
import { idbStore, resetDeviceKey } from "./device-key";
import { BROWSERS_RUN, forgotSaid, type HostSaid, type Dropped } from "./drop-at";
import { signKey } from "./sign-key";
import { unb64u } from "../../../host/src/relay/wire.ts";

const DAY = 86_400_000;
export const ACCOUNT_HOSTS = {
  /** the record looked at this often while the page is seen, and at the most so often as it's looked at again */
  lookMs: 60_000, soonMs: 10_000,
  /** …while this browser waits for its first one, in its first minute and after */
  waitMs: 2_000, waitLongMs: 15_000,
  /** what changed here goes up after this long */
  settleMs: 400,
  /** another try after one that failed */
  againMs: 20_000,
  /** a first list that hasn't come after this long is spoken of */
  sayMs: 5_000,
  /** a voucher as old as this is made anew for a browser that hasn't come yet (a host takes one for 14 days) */
  renewMs: 7 * DAY, voucherMs: 14 * DAY, /** how long a browser is new to the list (shortBy) */ newMs: 30 * DAY,
  /** how long a dialog waits for the hosts that are connected, and for the record */
  tellMs: 6_000, writeMs: 10_000,
};

/** What a host answered as it was told which browsers the account removed; "away": not connected. */
export type Told = "told" | /** it still lets one of them in */ "stays" | /** it answered with an error before it could be told */ "failed" | "older" | "away"
  /** told, and it has browsers that never said who they are: one of them may be a removed one */
  | "unsure";
/** The page's connections to its hosts (agents/page/host-follow.ts). */
export interface Connections {
  /** Tell each host that is connected which browsers the account has removed. */
  tell(removed: string[]): Promise<Map<string, Told>>;
  /** Ask `host` to drop these browsers of the account, this one last; `forget`: the host is forgotten, not the browsers. */
  drop(host: ListedHost, identities: string[], forget: boolean, removed?: string[]): Promise<Dropped>;
  /** What a host that is connected answers to device.list; null: it isn't, or gave no answer. */
  list(host: string): Promise<unknown>;
  /** End one pairing there, by its key: "removed" only by the host's own answer that it did; "no": it had none of that key. */
  end(host: string, key: string): Promise<"removed" | "no" | "refused" | "away">;
}
/** A browser or app that a host lets in, as the host has it (times in ms). `by`: the code of the one that let it in there;
 *  `whose`: one the account has, one it removed, one that never said who it is, or none of the account's. */
export type PairedOne = { key: string; code: string; name: string; current: boolean; added: number; lastUsed: number; by: string; whose: "yours" | "removed" | "unnamed" | "other"; /** its place in the account */ id: string | null };
/** `on`: it answered now; `refuses`: it answered that it lets none of those in that were removed last. */
export type PairedAt = { host: string; name: string; on: boolean; refuses: boolean; ones: PairedOne[] };
type Browser = { id: string; name: string; kind: string; key: string; by: string | null; code: boolean; added: number; removed: boolean; /** …and when: its place in the key chain */ out: number; at: number | null };
/** A browser of the account in by the recovery code, which the person is told of. */
export type Asked = { id: string; name: string; at: number | null; /** who let it in, if it didn't come in with the code itself */ by: string | null; /** the hosts it can't use yet */ hosts: string[]; /** hosts it added, which aren't used here */ added: string[]; /** …all of them, and itself: what was told */ ids: string[] };
/** A host that only an earlier version of the list has: the person is asked whether it's theirs. */
export type FoundHost = { id: string; name: string; at: number; /** the browser that added it, by its own signature; null: nobody can tell */ by: string | null; /** …which was removed since */ gone: boolean; /** that one is the person's now, and its word counts: only then is the host used by their yes. Any other is used once it's paired anew at that computer */ sure: boolean; /** a browser that was removed, which the host may still let in, as far as is known here: its name, or "" */ lets: string | null; /** it may be one they took out: the list doesn't know of all that were, back to when it was paired */ long: boolean };
type Keys = { readonly current: Device | null; chunk(): Promise<Chunk>; id(): Promise<string>; onChange(f: () => void): () => void };
type Options = {
  account: string; keys: Keys;
  /** whether this browser's hosts are the signed-in account's by now */
  ours(): Promise<boolean>;
  now?: () => number;
  /** the key this browser signs with what the person says to all their agents */
  signer?: () => Promise<string>;
  /** (tests: a stand-in for the account's record) */
  record?: (d: Device) => Pick<AccountRecord, "read" | "write">;
};

const b64u = (b: Uint8Array) => btoa(String.fromCharCode(...b)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const vouched = (kind: string) => (VOUCHED_KINDS as readonly string[]).includes(kind);
/** A browser's name as a voucher has it. */
const named = (s: string) => [...s.replace(/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]+/gu, " ").trim()].slice(0, 80).join("");
const within = <T>(p: Promise<T>, ms: number, or: T): Promise<T> => Promise.race([p, new Promise<T>((r) => setTimeout(() => r(or), ms))]);
const whyOf = (e: unknown) => (e as { why?: string } | null)?.why;

export class AccountHosts {
  /** the account's list as last read or written; null: not read yet */
  list: AccountList | null = null;
  /** hosts the account has no room for; hosts it has another key for */
  left: string[] = [];
  otherKey: string[] = [];
  /** this browser has no list yet: none of the others has written one since it came in */
  waiting = false;
  /** the list is from before this browser came in with the recovery code */
  old = false;
  /** a newer Sagebrush wrote the list: it's neither read nor written here */
  newer = false;
  /** hosts whose program is from before this */
  readonly older = new Set<string>();
  private devices: Browser[] = [];
  private device: Device | null = null;
  private of: AccountNamed | null = null;
  private readonly subs = new Set<() => void>();
  private conns: Connections | null = null;
  /** the browsers each host that is connected says it knows, by their keys */
  private readonly knows = new Map<string, ReadonlySet<string>>();
  /** the browsers to sign for at every host, whatever is known of them there: just approved, or let in */
  private readonly fresh = new Set<string>();
  /** the entries' signatures looked at so far: whether each is good */
  private readonly checked = new Map<string, boolean>();
  private orOlder = false;
  /** The account has a list that was last changed by a browser that was removed, and it can't be read here: it stays till there is
   *  a host to write in its place. */
  unread = false;
  /** …and the person said that a new one is to take its place */
  private anew = false;
  /** The list was changed by a browser that was removed since, after this browser had last read it, or before it was new here: what
   *  that one left out isn't known. Till the person was told so, over a reload too. */
  get suspect(): boolean { return this.here && shortOf(this.o.account); }
  toldSuspect() { if (this.here) { toldShort(this.o.account); this.tell(); } }
  private running: Promise<void> | null = null;
  private more = false;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lookedAt = 0;
  private waitedSince = 0;
  private readonly now: () => number;

  constructor(private readonly o: Options) {
    this.now = o.now ?? Date.now;
    o.keys.onChange(() => { if (o.keys.current?.device.id !== this.device?.device.id) { this.device = null; this.soon(0); } });
    if (typeof window === "undefined") return;
    for (const e of [HOSTS_CHANGED, HOSTS_ARRANGED]) window.addEventListener(e, () => this.soon());
    // (a sign-out, or somebody else signed in: nothing more goes up from here for this one)
    window.addEventListener(HOSTS_FORGOTTEN, () => { this.list = null; this.left = []; this.otherKey = []; this.knows.clear(); this.codes.clear(); this.fresh.clear(); this.tell(); });
    window.addEventListener("storage", (e) => { if (e.key === HOSTS_KEY) this.soon(); });
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && this.now() - this.lookedAt > ACCOUNT_HOSTS.soonMs) this.soon(0); });
    window.addEventListener("online", () => this.soon(0));
    if (o.keys.current) this.soon(0);
  }
  connect(c: Connections) { this.conns = c; }
  onChange(f: () => void): () => void { this.subs.add(f); return () => this.subs.delete(f); }
  private tell() { for (const f of [...this.subs]) try { f(); } catch (e) { console.warn("hosts:", e); } }
  /** Whether the account is the one signed in here, for certain: else nothing of its hosts is said, shown or signed. */
  private get here(): boolean { return ownerNow() === this.o.account && !copyHidden(); }
  /** This browser is one of the account's, and what it signs with is here. */
  get ready(): boolean { return this.here && !!this.device && !!this.of; }
  /** No host is here, and one of the person's other browsers hasn't said yet whether it has any: it wasn't opened since
   *  they tell each other. (Each one that was has the key it signs with in the list.) */
  get untold(): boolean {
    if (!this.here || this.listed.length || hostRecords().length) return false;
    if (this.waiting) return this.now() - this.waitedSince > ACCOUNT_HOSTS.sayMs;
    return !!this.list && this.others().some((x) => !this.list!.signers.some((s) => s.by === x.id));
  }
  /** Whether this browser follows the account's list by now. */
  get follows(): boolean { return this.here && this.list !== null; }
  /** The account's hosts, also those that wait for the person's word; none while it isn't certain that it's signed in. */
  private get listed(): ListedHost[] { return this.here ? this.list?.hosts ?? [] : []; }
  /** …the ones this browser uses. */
  private get hosts(): ListedHost[] { const not = followed(this.o.account)?.not ?? []; return this.listed.filter((h) => !not.includes(h.id)); }

  // ---- in step
  /** Looked at in a moment. */
  soon(ms = ACCOUNT_HOSTS.settleMs) {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; void this.sync(); }, ms);
  }
  private later() {
    if (this.timer || typeof document === "undefined" || !this.o.keys.current) return;
    const waited = this.waiting && this.now() - this.waitedSince > 60_000;
    this.timer = setTimeout(() => {
      this.timer = null;
      if (document.visibilityState === "visible" && navigator.onLine !== false) void this.sync(); else this.later();
    }, this.waiting ? (waited ? ACCOUNT_HOSTS.waitLongMs : ACCOUNT_HOSTS.waitMs) : this.failed ? ACCOUNT_HOSTS.againMs : ACCOUNT_HOSTS.lookMs);
  }
  private failed = false;
  /** In step with the account, now; asked again meanwhile: once more after. */
  sync(): Promise<void> {
    if (this.running) { this.more = true; return this.running; }
    return (this.running = (async () => {
      do {
        this.more = false;
        this.lookedAt = this.now();
        try {
          const run = async () => { this.failed = !(await this.once()); };
          if (typeof navigator !== "undefined" && navigator.locks) await navigator.locks.request("sagebrush-account-hosts", run); else await run();
        } catch (e) {
          this.failed = true;
          if (e instanceof NewerList) this.newer = true;
          else if (whyOf(e) === "waiting") this.wait(true);
          else console.warn("hosts:", e);
        }
      } while (this.more);
      // (in the same step as the look at `more`: one asked for after it is a run of its own)
      this.running = null; this.tell(); this.later();
    })());
  }
  private wait(on: boolean) { if (on && !this.waiting) this.waitedSince = this.now(); this.waiting = on; }

  private async read(d: Device) {
    const l = await d.devices({ removed: true, asLoaded: true }), view = await d.chain();
    this.devices = l.map(({ device: x, at }) => ({ id: x.id, name: x.name, kind: x.kind, key: b64u(x.sign), by: x.by, code: x.code, added: x.added, removed: x.removed !== null, out: x.removed ?? 0, at }));
    this.of = { site: d.site, account: d.account, generation: view.generation };
    this.device = d;
  }
  private browser(id: string) { return this.devices.find((x) => x.id === id); }
  /** The account's other browsers now, the ones that may use its hosts. */
  private others() { return this.devices.filter((x) => !x.removed && vouched(x.kind) && x.id !== this.device?.device.id); }
  /** Whether what a browser signs is the person's word here: one of the account's now, and not one in by the recovery code. */
  private counts(id: string) { const x = this.browser(id); return !!x && !x.removed && vouched(x.kind) && this.mayUse(x); }
  /** Look at what these entries' browsers signed. */
  private async check(...lists: (AccountList | null)[]) {
    const of = this.of!, all = lists.flatMap((l) => (l ? [...[...l.hosts, ...l.found].map((h) => [h, hostEntryText(of, h)] as const), ...l.signers.map((s) => [s, signerEntryText(of, s)] as const)] : []));
    for (const [e, text] of all) {
      const key = this.browser(e.by)?.key, id = `${key} ${e.sig} ${text}`;
      if (!key || !e.sig || this.checked.has(id)) continue;
      const { verifyStrict } = await this.o.keys.chunk();
      this.checked.set(id, await verifyStrict(unb64u(key, 32)!, new TextEncoder().encode(text), unb64u(e.sig, 64) ?? new Uint8Array()));
    }
  }
  /** The browser of the account, removed since or not, that signed this entry of its own; null: nobody known. */
  private signerOf(e: ListedHost | ListedSigner): Browser | null {
    const x = this.browser(e.by), text = this.of && ("id" in e ? hostEntryText(this.of, e) : signerEntryText(this.of, e));
    return x && this.checked.get(`${x.key} ${e.sig} ${text}`) ? x : null;
  }
  /** `l` with this browser's own entries signed: the hosts it has itself, and the key it signs with, `key`; nothing else
   *  that the list may say is its. */
  private async signed(d: Device, l: AccountList, key?: string): Promise<AccountList> {
    const of = this.of!, f = followed(this.o.account), has = new Map(hostRecords().map((r) => [r.id, r.key])), sign = async (text: string) => b64u(await d.device.sign(new TextEncoder().encode(text)));
    const mine = (e: ListedHost | ListedSigner) => e.by === d.device.id && !this.signerOf(e) && ("id" in e ? !!f?.hosts[e.id] && has.get(e.id) === e.key : e.key === key);
    const out = {
      ...l, hosts: await Promise.all(l.hosts.map(async (h) => (mine(h) ? { ...h, sig: await sign(hostEntryText(of, h)) } : h))),
      signers: await Promise.all(l.signers.map(async (s) => (mine(s) ? { ...s, sig: await sign(signerEntryText(of, s)) } : s))),
    };
    await this.check(out);
    return out;
  }
  /** Whether this browser signs for `x`, and takes its word: not in by the recovery code, or approved in this browser by its
   *  digits. */
  private mayUse(x: Browser) { return !x.code || x.by === this.device?.device.id; }
  /** Whether a voucher is one that may be: for a browser in by the recovery code, only by the one that approved it. */
  private stands(v: ListedVoucher) { const to = this.browser(v.to); return !!to && (!to.code || to.by === v.by); }

  /** Whether this browser could (whose its hosts are may not be known yet). */
  private async once(): Promise<boolean> {
    const d = this.o.keys.current, epoch = linkEpoch(), { account } = this.o;
    if (!d) return false;
    // (whose the hosts here are comes first; and a sign-out at any point ends this. The keys may be read again meanwhile,
    //  which gives the same browser anew)
    const ours = async () => (await this.o.ours()) && this.here && linkEpoch() === epoch && this.o.keys.current?.device.id === d.device.id;
    if (!(await ours())) return false;
    const rec = this.o.record?.(d) ?? (await this.record(d)), me = d.device.id;
    for (let i = 0; i < 6; i++) {
      const r = await rec.read({ orOlder: this.orOlder });
      await this.read(d);
      if (!(await ours())) return false;
      if (r.usable === false && r.why === "waiting") { this.wait(true); return true; }
      // (what this browser took last tells what changed here only while it still has what it took)
      const noted = r.base ? readList(r.base) : null, took = baseOf(account, noted, null, me) ?? noted;
      // (with what this browser itself noted as gone, before the list said so)
      const last = withGone(took ?? { ...emptyList(), gone: goneNone() }, goneBefore(account));
      if (r.usable === false && r.why === "removed" && !r.base && !this.orOlder) {
        // (nobody else is there who could write it)
        if (!this.others().length) { this.orOlder = true; continue; }
        this.wait(true); return true;
      }
      // (one from before what this browser has seen: written over with what it took last; what is only there is asked about)
      const its = r.usable ? readList(r.data) : r.usable === false && r.why === "older" && r.there ? readList(r.there) : null;
      // (…and one that a browser wrote which was removed since: only its hosts, to be asked about)
      const refused = r.usable === false && r.why === "removed" && r.there ? listOr(r.there) : null, lost = r.usable === false && r.why === "removed" && !refused;
      if (refused) await this.check(refused);
      const all = its && r.usable ? its : its ? fromEarlier(last, its) : refused ? fromRemoved(last, refused, (h) => this.signerOf(h)?.removed === false) : last, silent = !(r.usable ? its! : took ?? last).gone, base = baseOf(account, noted, all, me);
      await this.check(base, all);
      const before = new Set(hostRecords().map((h) => h.id)), key = await (this.o.signer ?? (async () => (await signKey()).key))().catch(() => undefined);
      if (!(await ours())) return false;
      // (a signing key without its browser's own word goes, but this browser's own, which is signed below)
      const own = (l: AccountList) => ({ ...l, signers: l.signers.filter((s) => this.signerOf(s) || (s.by === me && s.key === key)) }), there = own(all);
      const my = this.browser(me);
      const s = settle(account, base && own(base), there, me, this.now(), { key, counts: (id) => this.counts(id), adder: (h) => this.signerOf(h), mayAdopt: my?.code === false, silent, gone: last.gone });
      await this.swept(before);
      // (noted before it counts as taken: after a page that closed in between, it's the first again)
      if (r.usable && r.signer !== me) noteTook(account, r.signer, r.version, !r.base, this.now());
      if (r.usable) { if (r.old) this.old = true; await r.took(); }
      this.wait(false);
      this.newer = false;
      const fresh = [...this.fresh].filter((id) => this.browser(id));
      let want: AccountList = await this.signed(d, { ...s.list, vouchers: await this.vouchers(d, s.list), signers: s.list.signers.filter((x) => this.browser(x.by)?.removed === false), wrote: Object.fromEntries(Object.entries(s.list.wrote).filter(([id]) => this.browser(id)?.removed === false)) }, key);
      const due = !r.usable || !r.current || !sameList(want, readList(r.data)) || this.others().some((x) => x.added > r.at);
      // (nothing takes the place of a list that couldn't be read by itself, whatever this browser has: another one may open it)
      const leave = lost && !this.anew;
      if (refused && r.usable === false && r.why === "removed" && !(r.base && sameBytes(r.base, r.there!))) setShort(account, r.version);
      shortBy(account, (id) => this.browser(id)?.removed !== false, this.now(), ACCOUNT_HOSTS.newMs);
      if (due && !leave) {
        // (its number noted here first: a page that closes before the answer knows by it, later, what became of it)
        want = toWrite(account, want, me);
        const wrote = await rec.write((now) => (same(now, r) ? writeList(want) : null), { orOlder: this.orOlder });
        if (!wrote) continue;
        written(account, want);
        await wrote.took();
      }
      this.list = want; this.left = s.left; this.otherKey = s.otherKey; this.unread = leave;
      if (!leave) this.anew = false;
      for (const id of fresh) this.fresh.delete(id);
      return true;
    }
    throw new Error("the account's other browsers are changing its computers; tried again later");
  }
  /** The hosts among `before` that are gone from here: the key each knew this browser by goes, and what was kept of its chats. */
  private async swept(before: Set<string>) {
    const now = new Set(hostRecords().map((h) => h.id)), gone = [...before].filter((id) => !now.has(id));
    if (!gone.length) return;
    void keepOnlyHosts(now);
    for (const id of gone) await idbStore(id).clear().catch((e) => console.warn("hosts:", e));
    if (!now.size) await resetDeviceKey().catch(() => {});
  }
  private async record(d: Device) { const m = await this.o.keys.chunk(); return new m.AccountRecord(d, d.site, m.keptRecord); }

  // ---- letting the others in
  private async vouchers(d: Device, l: AccountList): Promise<ListedVoucher[]> {
    const f = followed(this.o.account), now = this.now(), others = this.others(), me = d.device.id;
    const current = new Set([me, ...others.map((x) => x.id)]), out: ListedVoucher[] = [];
    const known = (host: string, x: Browser) => this.knows.get(host)?.has(x.key);
    for (const v of l.vouchers) {
      const to = this.browser(v.to);
      if (to && this.stands(v) && current.has(v.to) && current.has(v.by) && now - v.at < ACCOUNT_HOSTS.voucherMs && known(v.host, to) !== true) out.push(v);
    }
    for (const h of l.hosts) {
      if (!f?.hosts[h.id]?.in || f.hosts[h.id].other) continue;
      for (const x of others) {
        const had = out.findIndex((v) => v.host === h.id && v.to === x.id);
        if (!this.mayUse(x) || known(h.id, x) === true) continue;
        // (only where the host said it doesn't know it, or for one just approved: another browser may know more)
        if (!(this.fresh.has(x.id) && !(had >= 0 && out[had].by === me)) && !(known(h.id, x) === false && (had < 0 || now - out[had].at > ACCOUNT_HOSTS.renewMs))) continue;
        const v = { host: h.id, to: x.id, by: me, at: now, sig: b64u(await d.device.sign(new TextEncoder().encode(voucherText({ of: this.of!, host: h.id, hostKey: h.key, identity: x.key, kind: x.kind as "browser", name: named(x.name), by: this.browser(me)!.key, at: now })))) };
        if (had >= 0) out[had] = v; else out.push(v);
      }
    }
    return out;
  }
  /** What this browser says of itself to the host `h` as it connects with the channel key `channel`; undefined while it
   *  can't yet. */
  async identity(h: { id: string; key: string }, channel: Uint8Array): Promise<Identity | undefined> {
    const d = this.device, of = this.of, me = d && this.browser(d.device.id);
    if (!this.here || !d || !of || !me || me.removed || !vouched(me.kind)) return undefined;
    const kind = me.kind as "browser", sig = b64u(await d.device.sign(new TextEncoder().encode(channelText(of, h, b64u(channel), me.key, kind))));
    const v = this.list?.vouchers.find((x) => x.host === h.id && x.to === me.id), by = v && this.browser(v.by);
    return { of, key: me.key, sig, ...(v && by ? { voucher: { of, host: h.id, hostKey: h.key, identity: me.key, kind, name: named(me.name), by: by.key, at: v.at, sig: v.sig } } : {}) };
  }
  /** This browser's voucher for a host, by its signature: another one is worth another try. */
  voucherFor(host: string): string { return this.list?.vouchers.find((v) => v.host === host && v.to === this.device?.device.id)?.sig ?? ""; }
  /** The browsers the account has removed, by their keys, the last removed last: what each host is told, all of them. */
  removedKeys(): string[] { return this.devices.filter((x) => x.removed && vouched(x.kind)).sort((a, b) => a.out - b.out).map((x) => x.key); }

  /** A host let this browser in (`on` false: it doesn't know it). */
  accepted(host: string, on: boolean) { setIn(this.o.account, host, on); }
  /** A host says which browsers it knows. */
  heard(host: string, keys: string[]) {
    const was = this.knows.get(host), now = new Set(keys);
    if (was && was.size === now.size && keys.every((k) => was.has(k))) return;
    this.knows.set(host, now);
    this.tell();
    const l = this.list, wrong = l && this.others().some((x) => { const v = l.vouchers.some((y) => y.host === host && y.to === x.id); return now.has(x.key) ? v : !v && this.mayUse(x); });
    if (wrong) this.soon();
  }

  /** A host isn't connected any more: what it said may be over by now. */
  unheard(host: string) { this.knows.delete(host); }

  // ---- what the dialogs ask for (my-files-keys-ui.ts)
  /** The names of the account's hosts. */
  names(): string[] { return this.hosts.map((h) => h.name); }
  /** …of those that need an update before another browser can use them. */
  olderNames(): string[] { return this.hosts.filter((h) => this.older.has(h.id)).map((h) => h.name); }
  /** `id` was approved in this browser: signed for at every host, and the record written again, which it waits for. Whether
   *  that is done; if not, it's tried again by itself. */
  async approved(id: string): Promise<boolean> {
    this.fresh.add(id);
    return within(this.wrote(), ACCOUNT_HOSTS.writeMs, false);
  }
  private async wrote(): Promise<boolean> {
    // (one under way may have read the browsers before this: `sync` looks once more after it)
    await this.sync();
    return !this.failed && this.follows && !this.unread;
  }
  /** In by the recovery code: the list as it is, though it may be old; and written again, before any other browser is
   *  removed, after which its last version may not be readable. */
  async recovered(): Promise<void> {
    this.orOlder = true;
    await within(this.wrote(), ACCOUNT_HOSTS.writeMs, false);
  }
  /** The hosts that the browser `id` added, in its own word. */
  addedBy(id: string): ListedHost[] { return this.listed.filter((h) => this.signerOf(h)?.id === id); }
  /** `id` and whatever it let in, at any remove, the removed ones too. */
  cameBy(id: string): string[] {
    const from = (x: Browser | undefined): boolean => !!x && (x.id === id || (x.by !== null && from(this.browser(x.by))));
    return this.devices.filter(from).map((x) => x.id);
  }
  /** Which hosts know the browser `id` as the account's, by what they said: they refuse it for certain once told. */
  knownAt(id: string): string[] { const key = this.browser(id)?.key; return key ? this.hosts.filter((h) => this.knows.get(h.id)?.has(key)).map((h) => h.id) : []; }
  /** The hosts that answered, after the last removal here, that they let none of those browsers in. */
  readonly refuses = new Set<string>();
  /** After the browsers `ids` were removed: the record without them, and the hosts told. In words, for the dialog. `sure`:
   *  the hosts that knew who it was (`knownAt`, before it was removed). */
  async removed(ids: string[], sure: string[] = []): Promise<HostSaid[]> {
    this.refuses.clear();
    await within(this.wrote(), ACCOUNT_HOSTS.writeMs, false);
    const hosts = this.hosts, asked = this.found().map((h) => ({ text: `“${h.name}” hasn't been told yet: Files asks you whether it's yours.`, bad: true as const }));
    if (!hosts.length) return asked;
    // (the account's browsers couldn't be read since: what the hosts would be told now is from before, so nothing is said to be done)
    if (!ids.every((id) => this.browser(id)?.removed)) return [{ text: `${and(hosts.map((h) => h.name))} ${hosts.length === 1 ? "hasn't been told yet, and still lets" : "haven't been told yet, and still let"} it in until then. That's tried again by itself.`, bad: true }, ...asked];
    const told = this.conns ? await within(this.conns.tell(ids.map((id) => this.browser(id)!.key)), ACCOUNT_HOSTS.tellMs, new Map<string, Told>()) : new Map<string, Told>();
    const now = (h: ListedHost) => { const t = told.get(h.id) ?? "away"; return t === "unsure" && sure.includes(h.id) ? "told" : t; };
    const of = (t: Told) => hosts.filter((h) => now(h) === t).map((h) => h.name), know = of("told"), older = of("older"), away = of("away"), unsure = of("unsure"), stays = of("stays"), failed = of("failed");
    for (const x of hosts) if (now(x) === "told") this.refuses.add(x.id);
    return [
      ...(know.length ? [{ text: `${and(know)} answered that ${know.length === 1 ? "it doesn't" : "they don't"} let it in any more.` }] : []),
      ...(stays.length ? [{ text: `${and(stays)} refused, and still ${stays.length === 1 ? "lets" : "let"} in a browser you removed. On ${stays.length === 1 ? "that computer" : "each of those computers"}, list its browsers and remove that one by its code:`, bad: true as const, run: BROWSERS_RUN }] : []),
      ...(failed.length ? [{ text: `${and(failed)} answered with an error, so ${failed.length === 1 ? "it hasn't" : "they haven't"} been told yet, and may still let it in. That's tried again by itself.`, bad: true as const }] : []),
      ...(unsure.length ? [{ text: `${and(unsure)} may still know it from before. If it's listed under “Paired with” in ${unsure.length === 1 ? "that computer's window" : "those computers' windows"}, remove it there.` }] : []),
      ...(away.length ? [{ text: `${and(away)} ${away.length === 1 ? "isn't connected, and still lets" : "aren't connected, and still let"} it in, for example on the same network, with ${away.length === 1 ? "its" : "their"} terminals and agents. ${away.length === 1 ? "It learns" : "They learn"} of the removal once online again, or, with a Sagebrush older than 0.1.39 there, once one of your browsers reaches ${away.length === 1 ? "it" : "them"}.` }] : []),
      ...(older.length ? [{ text: `${and(older)} ${older.length === 1 ? "needs" : "need"} an update to be told.` }] : []),
      ...asked,
    ];
  }
  /** Whom each host ever said it lets in, by their codes there: one that's gone since is still named as the one that let another in. */
  private readonly codes = new Map<string, Map<string, PairedOne>>();
  /** Whom each of the account's hosts lets in, as it answers now. */
  async paired(): Promise<PairedAt[]> {
    const text = (v: unknown, max: number) => (typeof v === "string" ? named(v).slice(0, max) : ""), num = (v: unknown) => (typeof v === "number" && v > 0 ? v : 0);
    return Promise.all(this.hosts.map(async (x): Promise<PairedAt> => {
      const l = (await within(this.conns?.list(x.id).catch(() => null) ?? Promise.resolve(null), ACCOUNT_HOSTS.tellMs, null)) as { devices?: unknown } | null, on = Array.isArray(l?.devices);
      const ones = (on ? (l!.devices as Record<string, unknown>[]) : []).filter((d) => d && typeof d.key === "string" && d.kind !== "host").map((d): PairedOne => {
        const of = typeof d.identity === "string" ? this.devices.find((b) => b.key === d.identity) : null;
        return { key: d.key as string, code: text(d.fingerprint, 40), name: of?.name || text(d.name, 80), current: d.current === true, added: num(d.added), lastUsed: num(d.lastUsed), by: text(d.addedBy, 40), whose: of === null ? "unnamed" : !of ? "other" : of.removed ? "removed" : "yours", id: of?.id ?? null };
      });
      const known = this.codes.get(x.id) ?? new Map<string, PairedOne>();
      this.codes.set(x.id, known);
      for (const d of ones) if (d.code) known.set(d.code, d);
      return { host: x.id, name: x.name, on, refuses: this.refuses.has(x.id), ones };
    }));
  }
  /** The one that had this code at that host, also one that's gone since. */
  codeAt(host: string, code: string): PairedOne | null { return this.codes.get(host)?.get(code) ?? null; }
  /** End one pairing at one host. */
  endAt(host: string, key: string) { return within(this.conns?.end(host, key).catch(() => "away" as const) ?? Promise.resolve("away" as const), ACCOUNT_HOSTS.tellMs, "away" as const); }
  /** The browsers in by the recovery code that the person wasn't told of yet, with what they can't use and what they added. */
  asks(): Asked[] {
    if (!this.here) return [];
    const f = followed(this.o.account), told = new Set(toldOf());
    return this.others().filter((x) => !this.mayUse(x)).flatMap((x): Asked[] => {
      const hosts = this.hosts.filter((h) => f?.hosts[h.id]?.in && this.knows.has(h.id) && !this.knows.get(h.id)!.has(x.key)).map((h) => h.name);
      const its = this.addedBy(x.id).filter((h) => f?.not.includes(h.id)), added = its.map((h) => h.name), ids = [x.id, ...its.map((h) => h.id)];
      return (hosts.length || added.length) && ids.some((id) => !told.has(id)) ? [{ id: x.id, name: x.name, at: x.at, by: (x.by && this.browser(x.by)?.name) || null, hosts, added, ids }] : [];
    });
  }
  /** Those in the list that nobody's word stands for any more, as the browser that added them was removed since, or isn't known. */
  private get orphans(): ListedHost[] { const not = followed(this.o.account)?.not ?? []; return this.listed.filter((h) => not.includes(h.id) && this.signerOf(h)?.removed !== false); }
  /** The hosts that wait for the person's word: those that only an earlier version of the list has, and those. */
  found(): FoundHost[] {
    const l = this.here ? this.list : null, here = new Set(hostRecords().map((h) => h.id)), any = this.devices.some((x) => x.removed && vouched(x.kind));
    return [...(l?.found ?? []), ...this.orphans].filter((h) => !here.has(h.id)).map((h) => { const x = this.signerOf(h); return { id: h.id, name: h.name, at: h.at, by: x?.name ?? null, gone: !!x?.removed, sure: this.sure(h), lets: x?.removed ? x.name : any ? "" : null, long: h.at <= (l!.gone?.hostsTo ?? 0) }; });
  }
  /** Whether the person's yes is enough to use it: a browser of theirs, whose word counts here, signed for it. */
  private sure(h: ListedHost) { const x = this.signerOf(h); return !!x && (x.id === this.device?.device.id || this.counts(x.id)); }
  /** A list that can't be read here is there, and the person said that a new one takes its place: what this browser has. */
  async begin(): Promise<boolean> {
    if (!this.unread) return true;
    this.anew = true;
    return within(this.wrote(), ACCOUNT_HOSTS.writeMs, false);
  }
  /** One of them is the person's (`yes`): used, in all their browsers, if that's enough (`sure`; else nothing is done); or taken out. */
  async answer(id: string, yes: boolean): Promise<boolean> {
    const kept = this.orphans.find((x) => x.id === id), h = kept ?? (this.here && this.list?.found.find((x) => x.id === id)), me = this.device?.device.id;
    if (!h || !me) return false;
    if (!yes) (kept ? setNot : setNo)(this.o.account, id); else if (!this.sure(h) || !adopt(this.o.account, h, me)) return false;
    return within(this.wrote(), ACCOUNT_HOSTS.writeMs, false);
  }
  /** The person was told of it, and leaves it as it is: it gets nothing by that. */
  told(x: Asked) { if (this.here) setTold(x.ids); }
  /** Forget these hosts, in all the account's browsers. What each said to that; the hosts are forgotten here whatever it was.
   *  `without`: browsers removed just now, which the account as last read may still have. */
  async forget(ids: string[], without: string[] = []): Promise<Map<string, Dropped>> {
    const said = new Map<string, Dropped>(), out = new Set([...this.removedKeys(), ...without.flatMap((id) => this.browser(id)?.key ?? [])]);
    const before = new Set(hostRecords().map((h) => h.id));
    for (const h of this.listed.filter((x) => ids.includes(x.id))) {
      said.set(h.id, await within(this.conns?.drop(h, this.devices.filter((x) => !out.has(x.key) && vouched(x.kind)).map((x) => x.key), true, [...out]) ?? Promise.resolve<Dropped>("away"), ACCOUNT_HOSTS.tellMs, "away"));
      // (by the person's own hand: what they typed for it goes too)
      forgetKept(h.id, false, undefined, true); forgetSent(h.id); forgetHostRecord(h.id); setNot(this.o.account, h.id);
    }
    await this.swept(before);
    await within(this.wrote(), ACCOUNT_HOSTS.writeMs, false);
    return said;
  }
  /** …and that in words. */
  async forgetSaid(ids: string[], without: string[] = []): Promise<HostSaid[]> {
    const names = new Map(this.listed.map((h) => [h.id, h.name])), went = await this.forget(ids, without);
    return [...went].map(([id, how]) => forgotSaid(names.get(id) ?? "a computer", how));
  }
  /** The name of the browser that added a host, for the list; null: this one, or not known. */
  adder(host: string): string | null { const h = this.hosts.find((x) => x.id === host), by = h && this.signerOf(h); return by && by.id !== this.device?.device.id ? by.name : null; }
  /** The hosts of this browser alone, and one put in the account. */
  alone(): string[] { return aloneHosts().map((h) => h.id); }
  keep(id: string) { const r = hostRecords().find((h) => h.id === id); if (r) { setAlone(r, false); this.tell(); this.soon(0); } }

  // ---- the end
  /** This browser is about to be forgotten by the person's word: each host reached drops it, and its own record goes. */
  async leave(): Promise<void> {
    const me = this.device && this.browser(this.device.device.id)?.key;
    if (me && this.conns) for (const h of this.list?.hosts ?? []) if (this.knows.has(h.id)) await within<Dropped>(this.conns.drop(h, [me], false), 2000, "away");
    await this.gone();
  }
  /** This browser isn't one of the account's any more: what it had of the account's hosts goes. `removed`: as its key chain says,
   *  read by this browser, and by one that was there for a while (e2e/removed-by.ts); then also what was typed here for them. Else
   *  that waits here, out of sight, for the account. */
  async gone(removed = false): Promise<void> {
    this.device = null; this.list = null;
    const before = new Set(hostRecords().map((h) => h.id));
    leaveAccount(this.o.account, removed);
    await this.swept(before);
    await this.o.keys.chunk().then(async (m) => m.forgetRecord(await this.o.keys.id())).catch((e) => console.warn("hosts:", e));
    this.tell();
  }
  stop() { if (this.timer) clearTimeout(this.timer); this.timer = null; }
}
/** A list, if it is one. (One of a newer kind is no list that can't be read: nothing takes its place) */
const listOr = (b: Uint8Array): AccountList | null => { try { return readList(b); } catch (e) { if (e instanceof NewerList) throw e; return null; } };
const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((x, i) => x === b[i]);
/** Whether the record is still what it was as it was read. */
const same = (a: RecordRead, b: RecordRead) => (a.usable === true ? b.usable && a.version === b.version : b.usable === false && a.why === b.why && (a.why !== "removed" || (b.why === "removed" && a.version === b.version)));
export const and = (l: string[]) => (l.length < 2 ? l.join("") : `${l.slice(0, -1).join(", ")} and ${l.at(-1)}`);
