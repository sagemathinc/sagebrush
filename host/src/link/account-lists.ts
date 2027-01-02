// The list of an account's browsers, as a host takes it from one of them (device.refuse): the account's key chain
// (web/workspace/e2e/core/chain.mjs), which its browsers sign and the site can't make. The host has no key of the account
// and needs none: a browser's identity names the chain by its generation, the hash of its first entry, and every later
// entry is signed by a browser the chain had by then, or by the account's recovery key. So a list is taken only if
//   - it's whole, from that first entry on, and every signature in it holds;
//   - it's the chain of the calling browser's account, and that browser is on it now;
//   - it goes on from the last one this host took of that account: neither shorter than that one, nor another at its place.
//     The first one of an account has nothing to go on from, and may be true but old, or cut short, which this host can't
//     tell. So that one is taken only from a browser let in by a code typed at the host, and never refused there.
// And only a device the person answered for brings any (sessions.ts). A list protects nobody from a removal: anyone may have
// an account and a list of their own, and would be the one that couldn't be removed.
// Any other says nothing. (So does one written by a newer Sagebrush in a way this host doesn't know, and one that starts
// at a reset of the account's keys: its generation is a name, not a hash that this host could check it by.)
// The file (account-lists.json, versioned: state-file.ts) has the place, the browsers and the recovery key's public half of the last list of each account.
import { e2eCore } from "../../../web/workspace/e2e/core-ready.ts";
import { b64u } from "../relay/wire.ts";
import { readState, writeState, type StateFormat } from "../state-file.ts";
import { type AccountNamed } from "./vouch.ts";

/** `account`: which one (sessions.ts accountOf); `seq` and `head`: its last entry; `now`: its browsers, by their identities;
 *  `recovery`: the public half of the account's recovery key as of that entry, which signs a reset of the account's keys
 *  (none: not known, and no reset can be told to go on from this one). */
type Taken = { account: string; generation: string; seq: number; head: string; recovery?: string; now: string[] };
type ListsFile = { lists: Taken[] };
const KEY = /^[A-Za-z0-9_-]{43}$/;
const isTaken = (x: any): x is Taken => !!x && KEY.test(x.account) && KEY.test(x.generation) && Number.isSafeInteger(x.seq) && x.seq >= 0 && KEY.test(x.head) && (x.recovery === undefined || KEY.test(x.recovery)) && Array.isArray(x.now) && x.now.every((k: unknown) => typeof k === "string" && KEY.test(k));
export const LISTS: StateFormat<ListsFile> = {
  name: "account lists",
  version: 1,
  initial: () => ({ lists: [] }),
  check(d) {
    const f = d as ListsFile;
    if (!Array.isArray(f?.lists) || !f.lists.every(isTaken)) throw new Error("lists: each account's last one");
    return f;
  },
};
/** Accounts whose last list is kept. */
const KEPT = 100;
/** The most entries, and characters, of a list that is looked at: well more than a chain may have (web/sync/e2e-chain.ts), also
 *  one day, as this host may be older than the site. A longer one is refused, and with it what was asked. */
export const LIST_MAX = { entries: 4096, chars: 8 << 20 };

type State = { generation: string; base: number; seq: number; head: string; hashes: readonly string[]; devices: ReadonlyMap<string, { sign: Uint8Array; removed: number | null }>; recovery: { sign: Uint8Array } };

export class AccountLists {
  private f: ListsFile;
  constructor(private path: string) { this.f = readState(path, LISTS); }
  /** The account's browsers by the last list taken here, or null when none ever was. */
  last(account: string | undefined): ReadonlySet<string> | null { const l = this.f.lists.find((l) => l.account === account); return l ? new Set(l.now) : null; }
  /** All that were taken, and one more that link/account-chain.ts has checked; and some let go. */
  all(): readonly Taken[] { return this.f.lists; }
  keep(t: Taken) {
    const had = this.f.lists.find((l) => l.account === t.account);
    if (had?.head === t.head) return;
    this.write([...this.f.lists.filter((l) => l.account !== t.account), t].slice(-KEPT));
  }
  forget(accounts: string[]) { if (accounts.length) this.write(this.f.lists.filter((l) => !accounts.includes(l.account))); }
  private write(lists: Taken[]) { writeState(this.path, LISTS, { lists }); this.f = { lists }; }
  /** The browsers on the last lists of the other accounts here. */
  elsewhere(account: string | undefined): ReadonlySet<string> { return new Set(this.f.lists.flatMap((l) => (l.account === account ? [] : l.now))); }
  /** Look at the list `entries` of the account `of` (`account`: accountOf) from its browser `me` (`byCode`: let in by a code
   *  typed at the host, and never refused there): its browsers now, or null when it isn't one to go by. Nothing is
   *  changed by that: `keep` takes it as the last one, if it goes on from the last one there is by then (`goesOn`). */
  async look(of: AccountNamed, account: string, me: { identity: string; byCode: boolean }, entries: string[]): Promise<{ now: ReadonlySet<string>; goesOn(): boolean; keep(): void } | null> {
    let state: State;
    const had = () => this.f.lists.find((l) => l.account === account);
    if (!me.byCode && !had()) return null;
    try {
      const was = had(), bytes = entries.map((x) => new TextEncoder().encode(x));
      state = (await e2eCore().replayFrom(bytes, { aud: of.site, account: of.account }, { pin: was ? { seq: was.seq, hash: was.head, generation: was.generation } : null })) as State;
    } catch { return null; }
    if (state.base !== 0 || state.generation !== of.generation || state.hashes[0] !== of.generation) return null;
    const now = [...state.devices.values()].filter((d) => d.removed === null).map((d) => b64u(d.sign));
    if (!now.includes(me.identity)) return null;
    // (another may have been taken while this one was looked at, or since: this one is to go on from that one still)
    const goesOn = () => { const l = had(); return !l || (l.seq <= state.seq && state.hashes[l.seq] === l.head); };
    if (!goesOn()) return null;
    return { now: new Set(now), goesOn, keep: () => {
      if (!goesOn() || had()?.seq === state.seq) return;
      this.write([...this.f.lists.filter((l) => l.account !== account), { account, generation: state.generation, seq: state.seq, head: state.head, recovery: b64u(state.recovery.sign), now }].slice(-KEPT));
    } };
  }
}
