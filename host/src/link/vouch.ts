// What a browser signs for a host, with its account's own key for it (Ed25519, web/workspace/e2e): its identity here. A
// host knows a browser by a channel key made for that host alone; the identity is what stays when that key is made anew,
// and what one browser can name to say "this one is ours too". Nothing else on a site signs any of these.
//   - the channel statement: "this channel key, at this host, is mine". Said at hello, by the browser that has the
//     channel key: of no use to anybody else.
//   - the voucher: "let this other browser in at this host", signed by one the host knows. It names the host by its id
//     and its key, so it's of no use at another; the new browser's identity, which has to say hello itself; and when.
//   - the yes to closing folders: "these folders of this question, and no others, may be closed here, once". It names the
//     host as the voucher does, the question and its sum, and the list as the person left it.
// Each names the account it is for: the site, the account's id there and its key chain's generation (`of`). A host keeps
// which one a browser is of, and takes a voucher only within one: somebody else's browser on the same host lets in none
// of yours, nor one of the same person's other account.
// Each text is a label of its own, a line break, and a JSON list of strings and one integer in a fixed order: no two
// statements read alike, and nothing else signed with that key begins so (the labels are in web/workspace/e2e/labels.ts
// with all the others, whose suite checks that none begins another).
// No Node or Bun module: the page makes these with the same file (sessions.ts checks them).
import { ID_RE, unb64u } from "../relay/wire.ts";

export const CHANNEL_LABEL = "sagebrush.e2e.host-channel.v1", VOUCHER_LABEL = "sagebrush.e2e.host-voucher.v1", FOLDERS_YES_LABEL = "sagebrush.e2e.host-folders-yes.v1";
/** The clients that can have an identity, or be vouched for: the ones a person sits at. */
export const VOUCHED_KINDS = ["browser", "app"] as const;
export type VouchedKind = (typeof VOUCHED_KINDS)[number];

/** A host as a statement names it: its relay id, and its channel (Noise) key, base64url. */
export type HostNamed = { id: string; key: string };
/** An account as a statement names it: its site, its id there, and its key chain's generation. */
export type AccountNamed = { site: string; account: string; generation: string };
export type VoucherBody = { of: AccountNamed; host: string; hostKey: string; identity: string; kind: VouchedKind; name: string; by: string; at: number };
export type Voucher = VoucherBody & { sig: string };
/** What a hello carries: the browser's identity, its signature over channelText, and a voucher if the host may not know it. */
export type Identity = { of: AccountNamed; key: string; sig: string; voucher?: Voucher };

export const channelText = (of: AccountNamed, host: HostNamed, channel: string, identity: string, kind: VouchedKind) => `${CHANNEL_LABEL}\n${JSON.stringify([of.site, of.account, of.generation, host.id, host.key, channel, identity, kind])}`;
export const voucherText = (v: VoucherBody) => `${VOUCHER_LABEL}\n${JSON.stringify([v.of.site, v.of.account, v.of.generation, v.host, v.hostKey, v.identity, v.kind, v.name, v.by, v.at])}`;

/** The person's yes to one folder of a question (drive/away-asks.ts): what of it isn't stored, and what they said yes to. */
export type FolderYes = { folder: string; leave: string[]; agreed: string[] };
/** One spelling for one list: the folders in the question's order, the rest sorted. Its SHA-256, hex, is what's signed. */
export const folderYesList = (yes: FolderYes[]) => JSON.stringify(yes.map((y) => [y.folder, [...y.leave].sort(), [...y.agreed].sort()]));
export type FoldersYes = { of: AccountNamed; host: string; hostKey: string; id: string; sha: string; /** SHA-256 of folderYesList */ list: string; by: string; at: number; /** of this press alone, made by the page: YES_ID_RE */ yes: string; /** how long the closed folders can be opened again after the plan ends, as the page said it to the person: isDays */ days: number };
/** A press, as the page names it: 32 hex digits, random. */
export const YES_ID_RE = /^[0-9a-f]{32}$/;
/** A promise in whole days: at least one; more than a hundred years is no promise. */
export const isDays = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 36_500;
export const foldersYesText = (y: FoldersYes) => `${FOLDERS_YES_LABEL}\n${JSON.stringify([y.of.site, y.of.account, y.of.generation, y.host, y.hostKey, y.id, y.sha, y.list, y.by, y.at, y.yes, y.days])}`;

const SITE = /^https?:\/\/[a-z0-9.:[\]-]{1,200}$/, ACCOUNT = /^[a-z2-7]{26}$/, GENERATION = /^[A-Za-z0-9_-]{26,43}$/;
const NAME = /^[^\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]{0,80}$/u;
const only = (o: object, keys: string[]) => Object.keys(o).every((k) => keys.includes(k));
const isObj = (o: unknown): o is Record<string, unknown> => !!o && typeof o === "object" && !Array.isArray(o);
/** One of an account's own keys for a browser, or a channel key: 32 bytes in base64url, one spelling for each. */
export const isKey = (s: unknown): s is string => unb64u(s, 32) !== null;
export const isVouchedKind = (k: unknown): k is VouchedKind => (VOUCHED_KINDS as readonly unknown[]).includes(k);

/** `x` as an account a statement names, by its form alone, or null. */
export const readAccount = (x: unknown): AccountNamed | null => (isAccount(x) ? x : null);
const isAccount = (x: unknown): x is AccountNamed => isObj(x) && only(x, ["site", "account", "generation"])
  && typeof x.site === "string" && SITE.test(x.site) && typeof x.account === "string" && ACCOUNT.test(x.account) && typeof x.generation === "string" && GENERATION.test(x.generation);
export const sameAccount = (a: AccountNamed, b: AccountNamed) => a.site === b.site && a.account === b.account && a.generation === b.generation;

/** `x` as a voucher, by its form alone, or null. */
export function readVoucher(x: unknown): Voucher | null {
  if (!isObj(x) || !only(x, ["of", "host", "hostKey", "identity", "kind", "name", "by", "at", "sig"])) return null;
  const ok = isAccount(x.of) && typeof x.host === "string" && ID_RE.test(x.host) && isKey(x.hostKey) && isKey(x.identity) && isVouchedKind(x.kind)
    && typeof x.name === "string" && NAME.test(x.name) && isKey(x.by) && Number.isSafeInteger(x.at) && (x.at as number) >= 0 && unb64u(x.sig, 64) !== null;
  return ok ? (x as unknown as Voucher) : null;
}
/** `x` as what a hello says of a browser's identity, by its form alone, or null. */
export function readIdentity(x: unknown): Identity | null {
  if (!isObj(x) || !only(x, ["of", "key", "sig", "voucher"]) || !isAccount(x.of) || !isKey(x.key) || unb64u(x.sig, 64) === null) return null;
  if (x.voucher === undefined) return { of: x.of, key: x.key, sig: x.sig as string };
  const voucher = readVoucher(x.voucher);
  return voucher && { of: x.of, key: x.key, sig: x.sig as string, voucher };
}
