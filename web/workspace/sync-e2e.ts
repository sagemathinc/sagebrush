// How this page's sync starts, decided before the client does. Sync is end-to-end encrypted, always: there is no other kind,
// so whatever the server answers, no client is ever started without this account's keys:
// - the server's E2E routes off (404): sync isn't available on this site; no sync, said so;
// - the account's key chain empty: sync isn't set up for the account ("setup"): no client; the Sync panel's "Turn on
//   sync…" sets it up. With this browser's own E2E state for the account (a device or a pin: e2e-here.ts) the server
//   should have a chain, so then it is no sync, with the reason (the downgrade check);
// - a chain, and this browser has a device for the account, verified under its pin: sealed sync, with the device's
//   keys and the sealing kit (sagebrush-e2e.js, fetched only then), which seals the index, file contents (e2e PR 3b)
//   and notebooks' patches (doc-keys.ts) alike (CONTENT_SEALED; while it was false, no sync, with the reason);
// - a chain, and no device here (another browser turned it on, or this one was reset): no sync here, and a reason to
//   show. Never plain sync into an account whose index is sealed.
// - in with the recovery code, and which of the account's other browsers stay isn't said yet (My files asks): no sync here
//   until it is, the reason, and a retry: a lost browser that isn't removed could still open what is sent;
// - a chain, and this browser's setup from another device past its last step but not yet on the chain: no sync here
//   yet, the reason, and a retry (each load reconciles it, H2);
// - the chain or this browser's E2E state unreadable (offline, a 5xx), or this device's chain refused (forked): no sync here either,
//   with a reason.
import type { ClientOptions, SyncClient } from "./sync-client";
import type { Workspace } from "./api";
import { e2eAccountOf, here as idbHere, type Here } from "./e2e-here";
import { onOthersUnsaid, othersUnsaid } from "./e2e/others-stay";

export type E2EStart =
  | { kind: "setup" }
  | { kind: "sealed"; e2e: NonNullable<ClientOptions["e2e"]>; recoveryUnconfirmed: boolean }
  /** `until`: calls back once what it waits for may be over, sooner than the next try, if there is one; returns how to stop */
  | { kind: "blocked"; reason: string; retry: boolean; until?: (f: () => void) => () => void };

/** What the page's E2E chunk gives (e2e-start.ts). */
export type E2EChunk = typeof import("./e2e-start");

export const NO_DEVICE = "This account's sync is end-to-end encrypted. To sync here, set up this browser from another of your devices or with your recovery code (Storage panel).";
export const UPDATE_NEEDED = "This page can't read your account's encryption keys: a newer version of Sagebrush may have changed them. Reload the page, or update Sagebrush, to keep syncing here. If this message stays, tell us.";
export const FORKED = "This browser was shown a different history of your account's keys than before, so it stopped syncing to keep your files safe. Reset this device to set it up again.";
export const UNREADABLE = "Sync couldn't check your account's end-to-end keys; it will try again.";
export const KEY_LOST = "This browser can't read its key for your files, so nothing is synced in this tab. Every file here is kept.";
export const CONTENTS_PENDING = "This account is end-to-end encrypted, and this browser can't sync encrypted file contents yet, so sync is off here for now. Your files stay in this browser.";
/** Whether the sync client seals file contents (blobs) and notebooks' patches as well as the index: until it does, no
 * page starts a client for an end-to-end account (startSync refuses one too). */
export const CONTENT_SEALED = true;
/** This browser's setup from another device reached its last step, and the other device's add isn't on the chain yet. */
export const SETUP_PENDING = "This browser is finishing its setup from your other device. Keep Sagebrush open there, or choose Start over in the Storage panel.";
/** In with the recovery code: My files asks which of the other browsers stay. */
export const OTHERS_UNSAID = "Sync starts here once you've said which of your other browsers stay.";
export const WRONG_ACCOUNT = "The server answered with another account's encryption keys, so this browser stopped syncing to keep your files safe.";
export const DOWNGRADED = "The server has no encryption keys for this account, but this browser does, so it stopped syncing to keep your files safe. Your files stay in this browser.";
/** The server offers no encrypted sync (its routes answer 404), so none at all: as the foot says it, "Sync off: …". */
export const NOT_HERE = "not available on this site";
/** The account's sync isn't set up: the foot's reason, when this browser has sync on for it. */
export const SETUP_NEEDED = "not set up for this account yet; turn it on in the Storage panel";
/** (tests of the client that sends files as they are, until that code goes) `client`: what makes the owner's client,
 * with no keys and nothing asked about them; the Sync panel then takes the account as set up here. Never set by a page. */
export const SYNC_E2E_HOOK: { client?: (w: Workspace, opts: ClientOptions) => SyncClient } = {};

const chunkUrl = () => new URL("/sagebrush-e2e.js", location.href).href;

export type StartDeps = {
  /** the signed-in account's hash (the sync namespace's first part) */
  hash: string;
  /** reads a sync API path (the page's same-origin fetch by default) */
  get?: (path: string) => Promise<{ status: number; json: () => Promise<unknown> }>;
  /** loads the E2E chunk */
  chunk?: () => Promise<E2EChunk>;
  /** this browser's E2E state */
  here?: Here;
  /** which other browsers stay, still to be said or not (e2e/others-stay.ts) */
  others?: { unsaid: (account: string) => Promise<boolean>; on: typeof onOthersUnsaid };
  /** (tests) whether file contents are sealed: CONTENT_SEALED */
  contentSealed?: boolean;
};

/** Whether a 200 answer to the chain's route is one: a page of the site served for a route it lacks isn't. */
export const isChain = (b: unknown): b is { account: string; entries: unknown[] } => !!b && Array.isArray((b as { entries?: unknown }).entries) && typeof (b as { account?: unknown }).account === "string";

/** Decide how this page's sync starts. */
export async function e2eStart({
  hash,
  get = (p) => fetch(p, { credentials: "same-origin" }),
  chunk = () => import(/* @vite-ignore */ chunkUrl()) as Promise<E2EChunk>,
  here = idbHere,
  others = { unsaid: othersUnsaid, on: onOthersUnsaid },
  contentSealed = CONTENT_SEALED,
}: StartDeps): Promise<E2EStart> {
  const unreadable = { kind: "blocked", reason: UNREADABLE, retry: true } as const;
  let sealedHere: boolean;
  try {
    sealedHere = await here.sealed(hash);
  } catch {
    return unreadable;
  }
  let r: { status: number; json: () => Promise<unknown> };
  try {
    r = await get("/api/sync/v1/e2e/chain?from=0");
  } catch {
    return unreadable;
  }
  // (with keys here, one that had encrypted sync has withdrawn it: said as such)
  if (r.status === 404) return { kind: "blocked", reason: sealedHere ? DOWNGRADED : NOT_HERE, retry: false };
  if (r.status !== 200) return unreadable;
  const body = await r.json().catch(() => null);
  if (!isChain(body)) return unreadable;
  // (the chain answer's E2E account is the one this page derives for the signed-in account (the account binding): another would
  // put a device where this browser's own check (e2e-here.ts) never looks)
  let expect: string;
  try {
    expect = e2eAccountOf(hash);
  } catch {
    return unreadable;
  }
  if (body.account !== expect) return { kind: "blocked", reason: WRONG_ACCOUNT, retry: false };
  // (no chain, as the server says: to be set up, only for an account this browser has no keys for)
  if (body.entries.length === 0) return sealedHere ? { kind: "blocked", reason: DOWNGRADED, retry: false } : { kind: "setup" };
  let m: E2EChunk;
  try {
    m = await chunk();
  } catch {
    return unreadable;
  }
  // (approved, or in with the recovery code, later: said once My files is done asking; or since the keys were looked for, so
  //  they are once more, now that it's heard)
  const noDevice = { kind: "blocked", reason: NO_DEVICE, retry: false, until: (f: () => void) => {
    const stop = others.on(expect, (unsaid) => { if (!unsaid) f(); });
    m.DeviceKeys.load(expect).then((k) => { if (k) f(); }, () => {});
    return stop;
  } } as const;
  try {
    const keys = await m.DeviceKeys.load(expect);
    if (!keys) return noDevice;
    // (looked for once the keys are there: the mark is older than they are)
    if (await others.unsaid(expect)) return { kind: "blocked", reason: OTHERS_UNSAID, retry: true, until: (f) => {
      const said = (unsaid: boolean) => { if (!unsaid) f(); }, stop = others.on(expect, said);
      // (it may have been said since it was looked for)
      others.unsaid(expect).then(said, () => {});
      return stop;
    } };
    if (!contentSealed) return { kind: "blocked", reason: CONTENTS_PENDING, retry: false };
    const kit = { sealOps: m.sealOps, sopsItem: m.sopsItem, envHashOf: m.envHashOf, verifyRow: m.verifyRow, PULL_START: m.PULL_START, SealedHalt: m.SealedHalt, sealFile: m.sealFile, openFile: m.openFile, sealedSize: m.sealedSize };
    // (this device's approvals of new browsers that reached their append before a reload: finished in the background)
    void keys.resumeEnrollments?.().catch(() => {});
    return { kind: "sealed", e2e: { keys, kit, docCek: { mint: m.mintDocCek, unwrap: m.unwrapDocCek } }, recoveryUnconfirmed: keys.recoveryUnconfirmed };
  } catch (e) {
    const code = (e as { code?: string })?.code;
    if (code === "wrong_account") return { kind: "blocked", reason: WRONG_ACCOUNT, retry: false };
    if (code === "enroll_pending") return { kind: "blocked", reason: SETUP_PENDING, retry: true };
    if (code === "unsupported_op") return { kind: "blocked", reason: UPDATE_NEEDED, retry: false };
    if (code === "no_device") return noDevice;
    if (code === "key_lost") return { kind: "blocked", reason: KEY_LOST, retry: false };
    if (code === "forked" || code === "chain_fork" || code === "chain_reset" || code === "chain_unanchored") return { kind: "blocked", reason: FORKED, retry: false };
    return unreadable;
  }
}
