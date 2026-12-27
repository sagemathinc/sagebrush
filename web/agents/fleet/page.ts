// /agents/fleet/: the person's Autonomous fleet, read only (design: agent-autonomous-pages-fleet r2.1).
// - This device (#device): this browser's place in the device chain, its pin, a fork and Reset this device.
// - Hosts (#hosts): each host's verified certificate, the grant the person signed, and whether the host applied it.
// - A host (#host/<id>): the agents its verified grant lists, each with the host's unverified report beside it.
// - Submit a signed entry (#submit): a line the desktop app signed (a new fleet, a lease key), checked, shown, and sent
//   only when the person confirms (fleet-verify.ts checkEntry; fleet-key app flows d1).
// Every signed object is verified on this page (fleet-verify.ts) before anything about it is shown. The host's state is
// an unverified report (view.ts). This page signs nothing; its writes are Reset this device (fleet-device.ts),
// posting an entry the app signed, and this browser's own site key (fleet-site-key.ts: made here, bound by one of the
// person's devices on the keys page when the person clicks Allow; the binding is read only from the verified chain).
// - A host's actions (#host/<id>, Dec 12 path): Open notebook (the notebook page's ?host=<id>, whose channel
//   host-session.ts builds and verifies), for a host neither revoked nor gone, once this browser is allowed; and
//   Terminal (#terminal/<id>, #8130) when its verified grant turns notebooks and terminals on and is in force.
import { ENTRY_SKEW_MS, bindingFor, NotSubmittable, PinMoved, StorageFailed, checkEntry, fleetFingerprintShown, hostFingerprintShown, readChainPage, readLine, syncChain, verifyGrant, verifyGrantAck, verifyHostCert, verifyHostRevocation, type Chain, type FleetCtx, type HostCert, type Submittable } from "../../workspace/fleet-verify";
import { deviceKey, resetDevice } from "../../workspace/fleet-device";
import { BIND_CHANNEL, requestBind, siteKey, type BindAnswer } from "../../workspace/fleet-site-key";
import { ServiceError, fixtureSource, isLoopback, serviceSource, sourceKind, type HostRow, type OpRow, type Session, type Source } from "./client";
import * as V from "./view";
import { fleetSessionNow, pageRequester } from "../../auth-client/dialog";

const T = {
  title: "Your fleet",
  device: "This device",
  hosts: "Hosts",
  back: "← Hosts",
  loading: "Loading…",
  noFleet: "You have no fleet yet. Autonomous agents run on hosts you pair from the Sagebrush app.",
  unavailable: "The fleet service didn't answer. Nothing here was trusted. Try again in a moment.",
  signIn: "Sign in to see your fleet.",
  refused: (code: string) => `The fleet service refused (${code}). Nothing here was trusted.`,
  chainBad: (code: string) => `This device list didn't verify (${code}). Nothing in it was trusted.`,
  tier: "This browser",
  tierLine: "A browser device can narrow what a host may do; widening it needs the Sagebrush app.",
  enrolled: (name: string) => `Enrolled as “${name}”.`,
  notEnrolled: "This browser isn't one of this fleet's devices.",
  removed: "This device was removed from your fleet.",
  pin: (seq: number, short: string) => `Device list checked up to entry ${seq} (${short}).`,
  fork: "This device was shown two different device lists for your fleet. It trusts neither and signs nothing. To use this browser with your fleet again, reset it here, then add it again from another device.",
  reset: "Reset this device",
  resetConfirm: "Reset this device? Its key for this fleet is deleted here; nothing else changes.",
  resetDone: "This device was reset.",
  storage: "This browser couldn't save its fleet record. Nothing was trusted.",
  noHosts: "No hosts are paired with your fleet yet.",
  fleetFp: "This fleet's fingerprint",
  fleetFpUse: "To pair a host, type this into sagebrush-agent host pair --fleet on that host. It comes from this device's own checked device list.",
  hostBad: (code: string) => `Its certificate didn't verify (${code}). Nothing about this host is shown.`,
  revocationBad: (code: string) => `A revocation of this host was given but didn't verify (${code}). Nothing about this host is shown.`,
  tooLarge: "The fleet service sent more than this page reads. Nothing here was trusted.",
  revoked: "revoked",
  // (the service's own word that a host is gone, unsigned: shown grey, with why in its tooltip)
  expired: "expired",
  goneExpired: (at: string) => `The fleet service revoked this host on ${at}: it had made no signed request for more than 24 hours. Pairing it again needs your approval. (The service's word, not a signed revocation.)`,
  goneStopped: (at: string) => `This host revoked its own pairing when it stopped, on ${at}. (The service's word, not a signed revocation.)`,
  goneService: "The fleet service says this host's pairing is revoked. (The service's word, not a signed revocation.)",
  grantBad: (code: string) => `its grant didn't verify (${code})`,
  newerBad: (code: string) => `a newer grant didn't verify (${code})`,
  newerTier: "a newer grant, signed by a browser device, can't be checked under your fleet's current rule that widening needs the Sagebrush app",
  unresolved: "its newest grants couldn't be read: not checked",
  grantDeferred: "its grants are read when you open this host",
  notYet: "not yet in force",
  anchored: (gen: number) => `checked from grant ${gen}; earlier grants no longer count`,
  gen: (gen: number) => `grant ${gen}`,
  unknownHost: "There is no such host in your fleet.",
  agentsNone: "Its grant lists no agents.",
  root: "root: can change anything in its workspace scopes",
  mayWrite: "may change files",
  readOnly: "read only",
  reportFrom: (host: string, age: string) => `from host ${host}, received ${age}`,
  ops: "Narrowings you asked for",
  approx: "about",
  submit: "Submit a signed entry",
  submitHelp: "The Sagebrush desktop app signs some changes to your fleet on its own and shows each as one line starting with “entry”. Paste it here: this page checks it and shows what it is, and sends it only when you confirm.",
  check: "Check",
  send: "Submit",
  checking: "Checking…",
  sending: "Submitting…",
  genesis: "Create your fleet",
  genesisLine: "This makes the fleet, with the desktop app below as its first device.",
  leaseKey: "Pin a lease key",
  leaseLine: "Check that the id and key are exactly what the lease-seed command printed.",
  fp: "Fleet fingerprint",
  firstDevice: "First device",
  tierNative: "desktop app (native)",
  tierBrowser: "browser",
  deviceKeyId: "Device key",
  recoveryKeyId: "Recovery key",
  leaseId: "Lease key id",
  leaseKeyIs: "Lease key",
  signedBy: "Signed by",
  entryNo: "Entry",
  signed: "Signed",
  done: (seq: number) => `Submitted: it is entry ${seq} of your fleet's device list.`,
  mayExpire: "This entry is close to its time limit (5 minutes after it was made, or when your login stops counting as recent), so it may expire before it reaches the service. Submit it now. If the service refuses it, make a new one in the desktop app.",
  why: {
    bad_line: "That isn't a line from the desktop app: it starts with “entry ” and goes on as one long word.",
    not_submittable: "This page submits only a new fleet or a lease key.",
    bad_audience: "This entry is for another Sagebrush site.",
    has_fleet: "You already have a fleet, so a new one can't be created.",
    no_fleet: "You have no fleet yet: create it first.",
    another_fleet: "This entry is for another fleet.",
    entry_time: "This entry was made more than 5 minutes ago (or its time is ahead of the service's clock), so it can't be submitted. Make it again in the desktop app.",
    stale_auth: "This entry's login no longer counts as recent, so it can't be submitted. Confirm it's you, then make the entry again in the desktop app.",
    device_tier: "Only the desktop app, a signed build, can pin a lease key.",
  } as Record<string, string>,
  notVerified: (code: string) => `This entry didn't verify (${code}). Nothing was sent.`,
  changed: "Your fleet changed since this entry was checked. Check it again.",
  session: "Your login",
  account: (a: string) => `Signed in as account ${a}. Entries you submit go to this account's fleet.`,
  sessionLine: "Before the desktop app signs, it asks for this line. Copy it into the app:",
  sessionStale: "The desktop app can only make a fleet change with a recent login. Confirm it's you, then come back here.",
  confirmYou: "Confirm it's you",
  copy: "Copy",
  copied: "Copied",
  otherSession: "This entry was made for another login than this page's, so it can't be submitted here. Copy this page's line into the app and make the entry again.",
  accountChanged: "You're signed in to another account now, so this page was read again for it. Paste the entry and check it again.",
  serviceLoginChanged: "The service refused the entry: your login changed since it was checked (another account, or a newer login). Your fleet didn't change. Check it again.",
  destination: "Goes to",
  allowTitle: "Open your machines from this browser",
  allowLine: "To open a notebook, files or a terminal on your machines here, one of your devices allows this browser, on your Sagebrush keys page. It lasts 7 days.",
  allow: "Allow this browser…",
  allowing: "Waiting for your keys page…",
  allowed: (at: string) => `This browser can open your machines until ${at}.`,
  allowRefused: (why: string) => why === "closed" ? "The Keys window closed before you allowed it. Click Allow this browser… again." : `Not allowed (${why}). Nothing changed.`,
  allowChecking: "Not confirmed. Checking your fleet's device list…",
  allowUnconfirmed: "Not confirmed: your keys page didn't say whether it allowed this browser, and your fleet's device list doesn't show this browser so far. If you clicked Allow there, reload this page in a moment to check.",
  allowUnread: "Not confirmed: your keys page didn't say whether it allowed this browser, and your fleet's device list couldn't be checked. Reload this page in a moment to check.",
  allowedAnyway: "Your keys page didn't confirm it, but your fleet's device list shows that this browser was allowed. If you didn't mean to allow it, undo it by signing out of Sagebrush in this browser: that deletes its key.",
  allowElsewhere: "Not confirmed: you're signed in to another account now, so the fleet you asked for couldn't be checked. Sign in to the account you used before, then reload this page.",
  allowedEarlier: "That comes from an earlier request of this browser. Your last one isn't confirmed: your fleet's device list doesn't show it so far.",
  allowNotSeen: "Your keys page said yes, but your fleet's device list doesn't show it yet. Try again in a moment.",
  openNotebook: "Open notebook",
  terminal: "Terminal",
} as const;

// ---- the source, and the guard against late answers
const url = new URL(location.href);
// (the service's chain pages are read by the core's own reader, through fleet-verify.ts)
const src: Source = sourceKind(url) === "fixtures" ? fixtureSource() : serviceSource(readChainPage);
const fresh = V.freshness();
/** At most this many pages of a host's grants (16 each) are read; more than that is shown as unresolved. */
const GRANT_PAGES_MAX = 64;

// ---- DOM
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> & Record<string, unknown> = {}, ...kids: (Node | string | null)[]) => {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) (e as any)[k] = v;
  for (const k of kids) if (k !== null) e.append(k);
  return e;
};
const main = () => document.querySelector("#fleet") as HTMLElement;
const draw = (...kids: (Node | null)[]) => main().replaceChildren(...kids.filter((k): k is Node => k !== null));
const note = (text: string, cls = "note") => el("p", { className: cls, textContent: text });

/** An unverified report's box: labelled, muted, with its claimed source and age; never a verified mark. */
function reportBox(r: V.HostReport, ...rows: Node[]) {
  const head = r.kind === "report"
    ? T.reportFrom(r.source, r.age === null ? V.TEXT.unknown : V.ago(r.age)) + (r.stale ? ` (${V.TEXT.stale})` : "")
    : V.TEXT.notReported;
  return el("div", { className: "report" }, el("p", { className: "report-label", textContent: V.TEXT.unverified }), el("p", { className: "report-src", textContent: head }), ...rows);
}
const row = (k: string, v: string) => el("div", { className: "kv" }, el("span", { className: "k", textContent: k }), el("span", { className: "v", textContent: V.bounded(v) }));

// ---- the fleet, verified: the chain first, then each host's certificate, grant and acknowledgement
type HostView = Readonly<{
  host: string;
  cert: HostCert | null;
  certRefused: string | null;
  name: string;
  fingerprint: string;
  revoked: boolean;
  /** No verified revocation, but the service says the pairing is revoked: why, and when (unsigned). */
  gone: { why: "expired" | "stopped" | "service"; at: number | null } | null;
  grant: { gen: number; notBefore: number; notAfter: number | null; agents: readonly any[]; hostEngine: boolean } | null;
  grantRefused: string | null;
  /** The grants couldn't all be read (a page that failed to load, or more than this page reads): unresolved. */
  grantUnresolved: boolean;
  ackGen: number | null;
  /** The current grant narrows the verified one before it. */
  narrowing: boolean;
  /** What was refused when the host is: its certificate, or a revocation that didn't verify. */
  refusedWhat: "cert" | "revocation";
  /** The generation the walk was anchored at, when grants before it no longer count; else null. */
  anchoredAt: number | null;
  /** A host revoked or gone whose grants aren't read yet (its row, to read them when the host is opened); else null. */
  deferred: HostRow | null;
}>;
type HostDraft = { -readonly [K in keyof HostView]: HostView[K] };
type Loaded =
  | { kind: "no-fleet" }
  | { kind: "error"; text: string }
  | { kind: "fork"; ctx: FleetCtx }
  | { kind: "ok"; ctx: FleetCtx; chain: Chain; hosts: HostView[]; fleetFp: string | null };

/** What a service failure says: sign in, try again, or the refusal's own code. */
const serviceText = (e: ServiceError) => (e.code === "limit" ? T.tooLarge : e.code === "unauthenticated" || e.status === 401 ? T.signIn : e.code === "unavailable" || e.code === "rate" || e.status === 429 || e.status >= 500 ? T.unavailable : T.refused(e.code));
const codeOf = (e: unknown) => (e && typeof e === "object" && typeof (e as any).code === "string" && /^[a-z_]{1,40}$/.test((e as any).code) ? (e as any).code : "error");

async function verifiedChain(ctx: FleetCtx): Promise<{ chain: Chain; genesis: string }> {
  // (another tab pinned further meanwhile: read the list again, once)
  for (let i = 0; ; i++) {
    const entries = await src.chain();
    try { return { chain: await syncChain(ctx, entries), genesis: entries[0] }; } catch (e) { if (e instanceof PinMoved && i === 0) continue; throw e; }
  }
}

/** A grant's gen as its text says (unverified: only to page the lineage), or 0. */
function genOf(text: string): number {
  try { const g = JSON.parse(text)?.body?.gen; return Number.isSafeInteger(g) && g > 0 ? g : 0; } catch { return 0; }
}

/** A grant's own not_before_ms, read only as the clock its lifetime is checked at (the signature covers it); else now. */
function startOf(text: string): number {
  try { const nb = JSON.parse(text)?.body?.not_before_ms; if (Number.isSafeInteger(nb) && nb > 0) return nb; } catch {}
  return src.now();
}

async function verifyHost(ctx: FleetCtx, chain: Chain, h: HostRow): Promise<HostView> {
  const base = { host: h.host, cert: null, certRefused: null, name: "", fingerprint: "", revoked: false, gone: null, grant: null, grantRefused: null, grantUnresolved: false, ackGen: null, narrowing: false, anchoredAt: null, refusedWhat: "cert" as const, deferred: null };
  let cert: HostCert;
  try { cert = await verifyHostCert(ctx, chain, h.cert); } catch (e) { return { ...base, certRefused: codeOf(e) }; }
  const body = cert.body as { host: string; name: string };
  if (body.host !== h.host) return { ...base, certRefused: "not_granted" };
  const v: HostDraft = { ...base, cert, name: body.name, fingerprint: await hostFingerprintShown(cert) };
  // (a revocation the service names but that doesn't verify: the host is refused, never shown as unrevoked)
  if (h.revocation) {
    try { await verifyHostRevocation(ctx, chain, h.host, h.revocation); v.revoked = true; } catch (e) { return { ...base, certRefused: codeOf(e), refusedWhat: "revocation" }; }
  }
  // (the service's unsigned word that the pairing is gone: it can only mark a host as gone, never vouch for one)
  if (!v.revoked && h.revoked) v.gone = h.expired_ms !== null ? { why: "expired", at: h.expired_ms } : h.stopped_ms !== null ? { why: "stopped", at: h.stopped_ms } : { why: "service", at: null };
  // (a host revoked, or gone by the service's word, has its grants read only when it is opened: the list reads the
  //  grants of its live hosts only. The service lists up to 256 rows, at most 64 of them live, and answers a person's
  //  120 reads a minute, so a list that read every row's grants would leave its live hosts' unread, #5732.)
  if ((v.revoked || v.gone) && h.grant_gen !== null) { v.deferred = h; return v; }
  await readGrants(ctx, chain, cert, h, v);
  return v;
}

/** The host's grant lineage, verified, and its ack of the current grant, into `v`. */
async function readGrants(ctx: FleetCtx, chain: Chain, cert: HostCert, h: HostRow, v: HostDraft): Promise<void> {
  // (the host's accepted grants, read whole (oldest first), then verified as the host accepted them, from an ANCHOR: the
  //  newest grant that verifies on its own (against nothing: typically the regrant a device's removal makes, or any
  //  grant a native device signed). From there each next grant is verified against the previous VERIFIED one, so a
  //  narrowing a browser device signed verifies against what it narrows. Grants before the anchor no longer count (a
  //  removed device's grants stop counting, schemas §2.3) and aren't checked. The walk stops at the first refusal.)
  if (h.grant_gen !== null) {
    type Verified = { gen: number; bytes: Uint8Array; body: unknown };
    const check = async (text: string, cur: Verified | null) => {
      const g = (await verifyGrant(ctx, chain, cert, text, cur, startOf(text))) as { body: { gen: number }; widens: boolean };
      return { v: { gen: g.body.gen, bytes: new TextEncoder().encode(text), body: g.body } as Verified, widens: g.widens };
    };
    // (read BACKWARD from the newest, page by page, until a grant verifies on its own: the anchor)
    const texts: string[] = [];
    let cur: Verified | null = null, prevGen = 0, widened = true, anchor = -1, firstRefusal: string | null = null;
    let before: number | null = null;
    for (let page = 0; anchor < 0; page++) {
      if (page === GRANT_PAGES_MAX) { v.grantUnresolved = true; break; }
      let p: { grants: readonly string[]; head: number };
      try { p = await src.grantsPage(h.host, before); } catch { v.grantUnresolved = true; break; }
      if (!p.grants.length) break;
      texts.unshift(...p.grants);
      for (let i = p.grants.length - 1; i >= 0 && anchor < 0; i--) {
        try { cur = (await check(p.grants[i], null)).v; anchor = i; } catch (e) { firstRefusal ??= codeOf(e); }
      }
      // (the next page's `before`, read from this page's first grant's text only to page: every grant is verified)
      const first = genOf(p.grants[0]);
      if (!(first > 0 && (before === null || first < before))) break;
      before = first;
    }
    if (anchor < 0) { if (texts.length) v.grantRefused = firstRefusal; }
    else {
      // (said when there is history before the anchor: grants in its page before it, or a first grant above gen 1)
      v.anchoredAt = anchor > 0 || genOf(texts[0]) > 1 ? cur!.gen : null;
      for (let j = anchor + 1; j < texts.length; j++) {
        try { const r = await check(texts[j], cur); prevGen = cur!.gen; widened = r.widens; cur = r.v; } catch (e) { v.grantRefused = codeOf(e); break; }
      }
    }
    // (the service names a grant but none could be read and verified: not "no grant")
    if (!cur && !v.grantRefused) v.grantUnresolved = true;
    if (cur) {
      const b = cur.body as { gen: number; not_before_ms: number; not_after_ms: number | null; agents: any[]; host_engine?: unknown };
      v.grant = { gen: b.gen, notBefore: b.not_before_ms, notAfter: b.not_after_ms, agents: b.agents, hostEngine: b.host_engine === true };
      v.narrowing = prevGen > 0 && prevGen < b.gen && !widened;
      if (h.grant_gen > b.gen && !v.grantRefused) v.grantUnresolved = true;
    }
  }
  if (h.ack && v.grant) {
    try { v.ackGen = ((await verifyGrantAck(ctx, cert, h.ack, v.grant.gen)) as { gen: number }).gen; } catch {}
  }
}

async function load(): Promise<Loaded> {
  let f: { fleet: string; aud: string } | null;
  try { f = await src.fleet(); } catch (e) { return { kind: "error", text: e instanceof ServiceError ? serviceText(e) : T.unavailable }; }
  if (!f) return { kind: "no-fleet" };
  const ctx: FleetCtx = { aud: f.aud, fleet: f.fleet };
  let chain: Chain, genesis: string;
  try { ({ chain, genesis } = await verifiedChain(ctx)); } catch (e) {
    if (codeOf(e) === "chain_fork") return { kind: "fork", ctx };
    if (e instanceof ServiceError) return { kind: "error", text: serviceText(e) };
    // (the core refuses with a reason code; anything else came from this browser's own storage, which couldn't keep or
    //  read the pin: nothing was trusted either way)
    if (e instanceof StorageFailed || codeOf(e) === "error") return { kind: "error", text: T.storage };
    return { kind: "error", text: T.chainBad(codeOf(e)) };
  }
  let rows: HostRow[];
  try { rows = await src.hosts(); } catch (e) { return { kind: "error", text: e instanceof ServiceError ? serviceText(e) : T.unavailable }; }
  const hosts: HostView[] = [];
  for (const h of rows) hosts.push(await verifyHost(ctx, chain, h));
  // (the fleet's fingerprint, from this device's own verified chain: what a host being paired is given)
  const fleetFp = await fleetFingerprintShown(ctx, chain, genesis).catch(() => null);
  return { kind: "ok", ctx, chain, hosts, fleetFp };
}

/** The fleet and its verified chain only (no hosts or grants): what a Submit needs, in a few reads. */
async function loadChain(): Promise<{ ctx: FleetCtx; chain: Chain } | null> {
  const f = await src.fleet();
  if (!f) return null;
  const ctx: FleetCtx = { aud: f.aud, fleet: f.fleet };
  return { ctx, chain: (await verifiedChain(ctx)).chain };
}

// ---- the views
const tabs = (on: "device" | "hosts" | "submit", fleet = true) => el("nav", { className: "tabs" },
  ...(fleet ? [el("a", { href: "#device", className: on === "device" ? "on" : "", textContent: T.device }), " ",
    el("a", { href: "#hosts", className: on === "hosts" ? "on" : "", textContent: T.hosts }), " "] : []),
  el("a", { href: "#submit", className: on === "submit" ? "on" : "", textContent: T.submit }));

// ---- Submit a signed entry: read the line, verify it against the fleet as this page knows it, show it from its typed
//  fields, and post its exact bytes only when the person confirms, after checking it once more against a fresh load
const whyText = (code: string) => T.why[code] ?? T.notVerified(code);
/** The grey label for a host the service says is gone, its reason in the tooltip. */
const goneLabel = (h: HostView, tag: "span" | "p") => {
  if (!h.gone) return null;
  const at = h.gone.at === null ? "" : new Date(h.gone.at).toLocaleString();
  const title = h.gone.why === "expired" ? T.goneExpired(at) : h.gone.why === "stopped" ? T.goneStopped(at) : T.goneService;
  return el(tag, { className: "gone", textContent: h.gone.why === "expired" ? T.expired : T.revoked, title });
};
const when = (t: number) => { const m = Math.round((src.now() - t) / 60_000); return m <= 0 ? "just now" : `${m} min ago`; };
function summary(s: Submittable) {
  const tier = (t: string) => (t === "native" ? T.tierNative : T.tierBrowser);
  if (s.op === "genesis") return el("div", { className: "card entry", id: "entry" },
    el("h2", { textContent: T.genesis }), note(T.genesisLine),
    row(T.fp, s.fingerprint), row(T.firstDevice, `“${s.deviceName}”, ${tier(s.tier)}`), row(T.deviceKeyId, s.deviceKey), row(T.recoveryKeyId, s.recoveryId), row(T.signed, when(s.madeAt)));
  return el("div", { className: "card entry", id: "entry" },
    el("h2", { textContent: T.leaseKey }), note(T.leaseLine),
    row(T.leaseId, s.leaseId), row(T.leaseKeyIs, s.leaseKey), row(T.signedBy, `“${s.deviceName}”, ${tier(s.tier)}`), row(T.entryNo, String(s.seq)), row(T.signed, when(s.madeAt)));
}
/** The fleet this page knows (verified, pinned), or null when the person has none; a refusal otherwise. */
const mineOf = (l: Loaded) => (l.kind === "ok" ? { ctx: l.ctx, chain: l.chain } : l.kind === "no-fleet" ? null : (() => { throw new NotSubmittable(l.kind === "fork" ? "chain_fork" : "unavailable"); })());
/** Fresh enough to sign with: re-authenticated within the window, less half a minute for copying and signing. */
const recent = (s: Session) => s.reauthMs !== null && s.nowMs - s.reauthMs < s.freshMs - 30_000;
/** The session line the desktop app signs with (fleet-key flows d2 §5.1): its auth_time_ms is this reauth_ms. */
const sessionLine = (aud: string, s: Session) => `sb-session v1 ${aud} ${s.reauthMs}`;
const request = pageRequester(window, undefined, { session: async () => fleetSessionNow(await src.session()) });
/** `confirm`: the person asks to confirm it's them. */
function sessionCard(aud: string, s: Session | null, confirm: (b: HTMLButtonElement) => void) {
  if (!s) return el("div", { className: "card", id: "session" }, el("h2", { textContent: T.session }), note(T.signIn, "warn"));
  const body = recent(s)
    ? (() => {
        const line = sessionLine(aud, s);
        const b = el("button", { type: "button", id: "session-copy", textContent: T.copy });
        b.onclick = () => void navigator.clipboard?.writeText(line).then(() => { b.textContent = T.copied; setTimeout(() => (b.textContent = T.copy), 1200); }, () => {});
        return [note(T.sessionLine), el("code", { className: "fp", id: "session-line", textContent: line }), " ", b];
      })()
    : (() => {
        const b = el("button", { type: "button", id: "reauth", textContent: T.confirmYou });
        b.onclick = () => confirm(b);
        return [note(T.sessionStale, "warn"), b];
      })();
  return el("div", { className: "card", id: "session" }, el("h2", { textContent: T.session }), note(T.account(s.account)), ...body);
}
/**
 * The session, read now, with the service's clock run on from its now_ms two ways, each erring on its own safe side:
 * - `sess.nowMs` and `clock()` count from when this read was STARTED, so a late answer never makes a login look more
 *   recent than it is (the login line is withdrawn early, never late);
 * - `ageClock()` counts from when the answer ARRIVED, so a slow request never makes an entry look older than the
 *   service will find it (the service's now_ms already includes any delay before it answered; the service judges
 *   the entry's age itself at POST in any case).
 * `err` is why the read failed (a ServiceError, e.g. rate), when it did.
 */
async function readSession(): Promise<{ sess: Session | null; clock: () => number; ageClock: () => number; err?: unknown }> {
  const t0 = Date.now();
  let sess: Session;
  try { sess = await src.session(); } catch (err) { return { sess: null, clock: () => src.now(), ageClock: () => src.now(), err }; }
  const t1 = Date.now(), at = sess.nowMs;
  return { sess: { ...sess, nowMs: at + (t1 - t0) }, clock: () => at + (Date.now() - t0), ageClock: () => at + (Date.now() - t1) };
}
/** Said once by the next Submit view drawn (after the view was read again for another account). */
let flash: string | null = null;

async function submitView(l: Loaded, ticket: { n: number; key: string }) {
  const aud = await src.audience();
  const { sess: viewSess, clock: viewClock } = await readSession();
  const sess = viewSess;
  await testHold("session");
  // (drawn only if the person is still on this view)
  if (!fresh.current(ticket)) return;
  const box = el("textarea", { id: "entry-line", rows: 4, autocomplete: "off", spellcheck: false, ariaLabel: T.submit });
  const check = el("button", { type: "button", id: "entry-check", textContent: T.check });
  const out = el("div", { id: "entry-out" });
  const msg = el("p", { className: "msg", role: "status", id: "entry-msg" });
  const say = (text: string, cls = "note") => { msg.className = `msg ${cls}`; msg.textContent = text; };
  // (each Check draws only if nothing was typed or checked since it started)
  let checkN = 0;
  // (once an entry is submitted from this view, its fleet as loaded is out of date: Check reads the chain again)
  let submitted = false;
  const chainNow = () => loadChain().catch((e) => { throw codeOf(e) === "chain_fork" ? new NotSubmittable("chain_fork") : e; });
  box.oninput = () => { checkN++; out.replaceChildren(); say(""); };
  check.onclick = async () => {
    const n = ++checkN, text = box.value; // (the line as it was when Check was pressed)
    const current = () => n === checkN && fresh.current(ticket);
    out.replaceChildren(); say(T.checking);
    // (the login read again for this Check: an entry signed for a newer login is checked against that login)
    const { sess, clock, ageClock, err } = await readSession();
    await testHold("check");
    if (!current()) return;
    if (!sess && err instanceof ServiceError && err.code !== "unauthenticated" && err.status !== 401) return say(serviceText(err), "warn");
    // (another account than the one this view was read for: its fleet isn't this one, so the view is read again)
    if (sess && sess.account !== viewSess?.account) { loaded = null; flash = T.accountChanged; return void route(); }
    let s: Submittable;
    try { s = await checkEntry(readLine(text), aud, submitted ? await chainNow() : mineOf(l), ageClock(), clock(), sess?.freshMs); } catch (e) { return current() ? say(whyText(e instanceof NotSubmittable ? e.code : codeOf(e)), "warn") : undefined; }
    if (!current()) return;
    // (an entry goes only to the account and login it was made for: anything else is refused here, and the service
    //  compares the same two with the session of the posting request itself)
    if (!sess || sess.reauthMs === null || sess.reauthMs !== s.authTime) return say(sess ? T.otherSession : T.signIn, "warn");
    const expect = { account: sess.account, reauthMs: sess.reauthMs };
    // (refused above only when too old on the lenient clock (from the answer's arrival); too old on the cautious one
    //  (from the read's start) is shown but warned: a slow answer can't be placed before or after the service's
    //  sample, and the service judges the age itself at POST)
    if (clock() - s.authTime > sess.freshMs || clock() - s.madeAt > ENTRY_SKEW_MS) say(T.mayExpire, "warn");
    else say("");
    const send = el("button", { type: "button", id: "entry-send", textContent: T.send });
    send.onclick = async () => {
      send.disabled = check.disabled = true; say(T.sending);
      try {
        // (checked again against a fresh load at the click: what is posted is still what was shown, on the fleet as it
        //  is now)
        // (the chain only: hosts and grants aren't read again, so a Submit costs a few requests, not two per host)
        loaded = null;
        const again = await checkEntry(s.bytes, aud, await chainNow(), ageClock(), clock(), sess.freshMs);
        if (again.op !== s.op || (again.op === "lease-key" && s.op === "lease-key" && again.seq !== s.seq)) throw new NotSubmittable("changed");
        // (the login isn't read again here: the post names the account and login it was checked for, and the service
        //  compares them with the posting request's own session, refusing with session_changed. One request fewer)
        const r = await src.postEntry(s.bytes, expect);
        loaded = null;
        submitted = true;
        out.replaceChildren(); box.value = ""; check.disabled = false;
        say(T.done(r.seq));
      } catch (e) {
        say(e instanceof ServiceError ? (e.code === "fresh_auth_required" || e.code === "stale_auth" ? T.why.stale_auth : e.code === "session_changed" ? T.serviceLoginChanged : serviceText(e)) : e instanceof NotSubmittable && e.code === "changed" ? T.changed : whyText(codeOf(e)), "warn");
        send.disabled = check.disabled = false;
      }
    };
    out.replaceChildren(summary(s), ...(sess ? [row(T.destination, T.account(sess.account))] : []), send);
  };
  // (the login line goes when its login stops being recent: the card is drawn again then, as stale, if the person is
  //  still here. The time left is the service's own clock difference, run on this page's timer)
  let ageing: ReturnType<typeof setTimeout> | undefined;
  const card = (s: Session | null, clock: () => number): HTMLElement => {
    clearTimeout(ageing);
    if (s && recent(s)) {
      const left = s.reauthMs! + s.freshMs - 30_000 - clock();
      ageing = setTimeout(() => { if (fresh.current(ticket)) document.querySelector("#session")?.replaceWith(card({ ...s, nowMs: s.reauthMs! + s.freshMs }, clock)); }, Math.max(0, left));
    }
    return sessionCard(aud, s, async (b) => {
      b.disabled = true;
      // (confirmed already, in another tab or before a read that failed here: not asked again)
      let now = await readSession();
      if (!fresh.current(ticket)) return;
      if (!now.sess || (now.sess.account === s!.account && !recent(now.sess))) {
        const a = await request.confirm(s!.account, { action: "fleet.chain", max_age_ms: s!.freshMs, own_limit: false });
        if (!fresh.current(ticket)) return;
        if (a === "cancelled") { b.disabled = false; return; }
        if (a === "other-account") { loaded = null; flash = T.accountChanged; return void route(); }
        // (what was typed stays; an entry already checked was signed for the login before this one: it goes at once,
        //  before the new login is read, and is checked again)
        checkN++; out.replaceChildren(); say("");
        now = await readSession();
        if (!fresh.current(ticket)) return;
      } else { checkN++; out.replaceChildren(); say(""); }
      if (!now.sess) { say(now.err instanceof ServiceError ? serviceText(now.err) : T.unavailable, "warn"); b.disabled = false; return; }
      if (now.sess.account !== s!.account) { loaded = null; flash = T.accountChanged; return void route(); }
      document.querySelector("#session")?.replaceWith(card(now.sess, now.clock));
    });
  };
  draw(tabs("submit", l.kind === "ok" || l.kind === "fork"), card(sess, viewClock), el("div", { className: "card" }, el("h2", { textContent: T.submit }), note(T.submitHelp), box, el("div", {}, check)), out, msg);
  if (flash) { say(flash, "warn"); flash = null; }
}

/** Tests only, on a loopback page: an answer held before it is drawn (`what` names it), so a test can move on meanwhile. */
const testHold = async (what: string) => {
  const hold = isLoopback(location.hostname) && typeof (window as any).__fleetHold === "function" ? (window as any).__fleetHold : null;
  if (hold) await hold(what);
};

async function deviceView(l: Loaded, ticket: { n: number; key: string }) {
  if (l.kind === "fork") {
    const b = el("button", { type: "button", id: "reset", textContent: T.reset });
    const msg = el("p", { className: "msg", role: "status" });
    b.onclick = async () => {
      if (!confirm(T.resetConfirm)) return;
      b.disabled = true;
      try { await resetDevice(l.ctx.fleet); msg.textContent = T.resetDone; } catch { msg.textContent = T.storage; b.disabled = false; }
    };
    return draw(tabs("device"), note(T.fork, "warn"), b, msg);
  }
  if (l.kind !== "ok") return;
  const k = await deviceKey(l.ctx.fleet).catch(() => null);
  await testHold("device");
  // (drawn only if the person is still on this view)
  if (!fresh.current(ticket)) return;
  let status: string = T.notEnrolled;
  if (k) for (const d of (l.chain as any).devices.values() as Iterable<{ raw: Uint8Array; name: string; removed: number | null }>) {
    if (d.raw.length === k.publicRaw.length && d.raw.every((x, i) => x === k.publicRaw[i])) { status = d.removed === null ? T.enrolled(d.name) : T.removed; break; }
  }
  const seq = (l.chain as any).seq as number, head = (l.chain as any).hashes[seq] as string;
  const fp = l.fleetFp ? el("div", { className: "card fleet-fp" }, el("h2", { textContent: T.fleetFp }), el("code", { className: "fp", id: "fleet-fp", textContent: l.fleetFp }), note(T.fleetFpUse)) : null;
  draw(tabs("device"), el("div", { className: "card" }, el("h2", { textContent: T.tier }), note(T.tierLine), note(status), note(T.pin(seq, head.slice(0, 8)))), fp);
}

function grantLine(h: HostView): string {
  if (h.deferred) return T.grantDeferred;
  if (!h.grant) return h.grantRefused ? T.grantBad(h.grantRefused) : h.grantUnresolved ? T.unresolved : V.TEXT.grant.none;
  // (the last VERIFIED grant; a newer one that didn't verify, or couldn't be read, is said after it, and then nothing
  //  is "applied": the host may be on a grant this page couldn't check)
  const newer = h.grantRefused === "device_tier" ? T.newerTier : h.grantRefused ? T.newerBad(h.grantRefused) : h.grantUnresolved ? T.unresolved : null;
  // (the newest grant's lineage is checked at each grant's own start; whether it is CURRENT authority is its lifetime
  //  now: one not in force now is never "applied")
  const now = src.now(), inForce = now >= h.grant.notBefore && (h.grant.notAfter === null || now < h.grant.notAfter);
  const s = newer || !inForce ? (h.narrowing ? "narrowing" : "waiting") : V.grantState(h.grant.gen, h.ackGen, h.narrowing);
  const life = now < h.grant.notBefore ? T.notYet : V.lifetime(h.grant.notAfter, now);
  return [T.gen(h.grant.gen), life, V.TEXT.grant[s], newer, h.anchoredAt !== null ? T.anchored(h.anchoredAt) : null].filter(Boolean).join(" · ");
}

/** This browser's binding for the fleet, from the page's own verified chain (never from the keys page's message). */
async function bindingNow(l: Extract<Loaded, { kind: "ok" }>): Promise<{ not_after_ms: number; request?: string } | null> {
  // (a loopback test page's fixtures may state a binding; the service source has none to state)
  if (src.kind === "fixtures") { const f = await src.fixtureBinding?.().catch(() => null); if (f) return f; }
  try { return bindingFor(l.chain, await siteKey(l.ctx.fleet), Date.now()); } catch { return null; }
}
/** The keys page's refusals that come before anything is signed there: nothing changed. */
const NOT_SIGNED = new Set(["declined", "bad_key"]);
/** How long after an unconfirmed Allow the chain is read a second time: its write may still have been on the way. */
const RECHECK_MS = 3000;
/** The requests of this page's Allows that weren't confirmed: a binding the chain then shows for one says so (#7870). */
const unconfirmed = new Set<string>();
/** This page's latest Allow for each fleet, kept apart from the card that shows it: the view may be drawn again meanwhile (a report gone
 * stale, another machine opened), and the card then goes on from here. `earlier` is the request of the binding the chain
 * shows instead of this one's. */
const attempts = new Map<string, { text: string; busy: boolean; earlier: string | null }>();
function tellAllow(fleet: string, text: string, busy: boolean, earlier: string | null = null) {
  attempts.set(fleet, { text, busy, earlier });
  const btn = document.querySelector("#allow-btn") as HTMLButtonElement | null, msg = document.querySelector("#allow-msg");
  if (btn && msg && btn.dataset.fleet === fleet) { btn.disabled = busy; msg.textContent = text; }
}
/** What to say about a binding beside its end: that the keys page didn't confirm it, or that it isn't the latest request's. */
function bindingNotes(fleet: string, b: { request?: string }): string[] {
  if (b.request === undefined) return [];
  const a = attempts.get(fleet);
  return [...(unconfirmed.has(b.request) ? [T.allowedAnyway] : []), ...(a && a.earlier === b.request ? [a.text] : [])];
}
const allowedCard = (b: { not_after_ms: number }, notes: string[]) =>
  el("div", { className: "card", id: "allow" }, note(T.allowed(new Date(b.not_after_ms).toLocaleString())), ...notes.map((t) => note(t, "warn")));

type Seen = { chain: Chain; mine: boolean; earlier: string | null };
/** `fleet`'s device list, read and verified again, and nothing else (the machines' own reads may fail without a word on
 * this): whether it binds this browser's key for `request`, or else for which other request. "elsewhere" when the account
 * signed in now has another fleet or none; null when there's no telling (the list or this browser's key couldn't be read). */
async function seenFor(fleet: string, request: string): Promise<Seen | "elsewhere" | null> {
  try {
    const r = await loadChain();
    if (r?.ctx.fleet !== fleet) return "elsewhere";
    const key = await siteKey(fleet), now = Date.now(), mine = bindingFor(r.chain, key, now, request) !== null;
    return { chain: r.chain, mine, earlier: mine ? null : bindingFor(r.chain, key, now)?.request ?? null };
  } catch { return null; }
}

/** "Allow this browser…": ask the keys page, then believe only the fleet's own verified chain. */
async function allowBrowser(l: Extract<Loaded, { kind: "ok" }>) {
  const fleet = l.ctx.fleet;
  if (attempts.get(fleet)?.busy) return;
  tellAllow(fleet, T.allowing, true);
  const a = await requestBind(fleet).catch((): BindAnswer => ({ refused: "error" }));
  const refused = "refused" in a ? a.refused : null;
  if (a.request === undefined || (refused !== null && NOT_SIGNED.has(refused))) return tellAllow(fleet, T.allowRefused(refused ?? "error"), false);
  // (a window closed, a lost answer or a timeout proves nothing either: the write may have been kept (#7870))
  if (refused !== null) { unconfirmed.add(a.request); tellAllow(fleet, T.allowChecking, true); }
  // ('done' proves nothing: the chain is read again, and only a binding it holds for this key and request counts)
  let seen = await seenFor(fleet, a.request);
  if (refused !== null && !(seen && seen !== "elsewhere" && seen.mine)) {
    await new Promise((r) => setTimeout(r, RECHECK_MS));
    // (a second read that fails takes nothing from what the first one showed)
    seen = (await seenFor(fleet, a.request)) ?? (seen !== "elsewhere" && seen?.earlier ? seen : null);
  }
  if (seen && seen !== "elsewhere" && (seen.mine || seen.earlier !== null)) {
    // (the whole fleet read again; if that fails, the machines as they were beside the chain just verified: a machine
    //  list that can't be read never hides that this browser is allowed)
    const full = await load();
    loaded = Promise.resolve(full.kind === "error" ? { ...l, chain: seen.chain } : full);
    tellAllow(fleet, seen.mine ? "" : T.allowedEarlier, false, seen.earlier);
    // (a notebook waiting on this browser's Allow hears it, and checks the chain itself: the message is only a nudge)
    try { const bc = new BroadcastChannel(BIND_CHANNEL); bc.postMessage({ fleet }); bc.close(); } catch { /* (none) */ }
    // (the person may have gone to another view meanwhile, a terminal say: only a view that offers Allow is drawn anew)
    if (/^#(hosts$|host\/)/.test(location.hash)) void route();
    return;
  }
  // (the next view reads the fleet anew: the write may still land)
  loaded = null;
  tellAllow(fleet, seen === "elsewhere" ? T.allowElsewhere : refused === null && seen ? T.allowNotSeen : seen ? T.allowUnconfirmed : T.allowUnread, false);
}

/** The "Allow this browser" card: the binding's end when there is one, else the button (the keys page's #bind). */
async function allowCard(l: Extract<Loaded, { kind: "ok" }>) {
  const fleet = l.ctx.fleet, b = await bindingNow(l);
  if (b) return allowedCard(b, bindingNotes(fleet, b));
  const now = attempts.get(fleet);
  const btn = el("button", { type: "button", id: "allow-btn", textContent: T.allow, disabled: now?.busy === true });
  btn.dataset.fleet = fleet;
  btn.onclick = () => void allowBrowser(l);
  return el("div", { className: "card", id: "allow" }, el("h2", { textContent: T.allowTitle }), note(T.allowLine), btn,
    el("p", { className: "msg", role: "status", id: "allow-msg", textContent: now?.text ?? "" }));
}

async function hostsView(l: Loaded, ticket: { n: number; key: string }) {
  if (l.kind !== "ok") return;
  const allow = await allowCard(l);
  if (!fresh.current(ticket)) return;
  if (!l.hosts.length) return draw(tabs("hosts"), allow, note(T.noHosts));
  const list = el("ul", { className: "hosts" });
  for (const h of l.hosts) {
    if (h.certRefused) { list.append(el("li", { className: "host refused" }, el("span", { className: "name", textContent: h.host }), " ", note(h.refusedWhat === "revocation" ? T.revocationBad(h.certRefused) : T.hostBad(h.certRefused), "warn"))); continue; }
    list.append(el("li", { className: "host" },
      el("a", { href: `#host/${h.host}`, className: "name", textContent: V.bounded(h.name) }), " ",
      el("code", { className: "fp", textContent: h.fingerprint }), " ",
      h.revoked ? el("span", { className: "revoked", textContent: T.revoked }) : goneLabel(h, "span"),
      el("p", { className: "grant", textContent: grantLine(h) })));
    (list.lastElementChild as HTMLElement).dataset.host = h.host;
  }
  draw(tabs("hosts"), allow, list);
}

async function hostView(l: Loaded, id: string, ticket: { n: number; key: string }) {
  if (l.kind !== "ok") return;
  let h = l.hosts.find((x) => x.host === id && !x.certRefused);
  const back = el("a", { href: "#hosts", className: "back", textContent: T.back });
  if (!h) return draw(back, note(T.unknownHost));
  // (a revoked or gone host's grants, read now that it is opened, and kept with the loaded fleet; a read that came back
  //  unresolved (the service refused it, e.g. its rate limit) isn't kept: the host stays deferred and opening it again
  //  reads again, as a reload of the list would)
  if (h.deferred) {
    const v: HostDraft = { ...h, deferred: null };
    await readGrants(l.ctx, l.chain, h.cert!, h.deferred, v);
    if (!v.grantUnresolved) l.hosts[l.hosts.indexOf(h)] = v;
    h = v;
  }
  // (the host's report and ops: unverified, read after the verified facts are on screen, and drawn only if the person
  //  is still on this host)
  const [raw, ops] = await Promise.all([src.state(id).catch(() => null), src.ops(id).catch(() => null)]);
  await testHold("state");
  if (!fresh.current(ticket)) return;
  // (the report's age is taken when it is drawn, not when it was asked for)
  const now = src.now();
  const r = V.readHostReport(raw, id, now);
  const head = el("div", { className: "card" },
    el("h2", { textContent: V.bounded(h.name) }), el("code", { className: "fp", textContent: h.fingerprint }),
    h.revoked ? el("p", { className: "revoked", textContent: T.revoked }) : goneLabel(h, "p"),
    el("p", { className: "grant", textContent: grantLine(h) }),
    reportBox(r, row("health", V.healthShown(r)), ...(r.kind === "report" && !r.stale && r.reasons.length ? [row("reasons", r.reasons.join(", "))] : [])));
  const agents = el("ul", { className: "agents" });
  for (const a of h.grant?.agents ?? []) {
    const rep = V.agentShown(r, a.agent);
    const words = rep ? [
      row("run", rep.run),
      ...rep.fences.map((f) => row("fenced", V.fenceWords(f))),
      row("lease", rep.lease === "live" && rep.leaseEnds !== null ? `${rep.lease}, ${rep.leaseLapsed ? "ended" : `ends ${T.approx} ${new Date(rep.leaseEnds).toLocaleTimeString()}`}` : rep.lease),
      ...(V.restoreWords(rep.restore, rep.run, rep.fences) ? [row("restore", V.restoreWords(rep.restore, rep.run, rep.fences)!)] : []),
    ] : [];
    const li = el("li", { className: "agent" },
      el("h3", { textContent: V.bounded(a.name ?? a.agent) }),
      row("client", String(a.client ?? "")),
      ...(Array.isArray(a.tags) && a.tags.length ? [row("tags", a.tags.join(", "))] : []),
      // (a verified scope is exactly { path, access: "read" | "write" })
      ...(Array.isArray(a.workspace) ? a.workspace.map((s: any) => row("workspace", `${s.path} (${s.access === "write" ? T.mayWrite : s.access === "read" ? T.readOnly : V.TEXT.unknown})`)) : []),
      a.root ? note(T.root, "warn") : null,
      reportBox(r, ...words));
    li.dataset.agent = a.agent;
    agents.append(li);
  }
  if (!agents.childElementCount) agents.append(el("li", { textContent: T.agentsNone }));
  const opList = el("ul", { className: "ops" });
  for (const o of ops ?? []) opList.append(el("li", { textContent: `${V.bounded(String(o.kind))}: ${V.bounded(String(o.state))}` }));
  // (a host revoked, or gone by the service's word, offers nothing to open)
  const live = !h.revoked && !h.gone;
  // (with no binding yet, this machine's page offers the Allow itself: a fresh browser reaches it from the card)
  //  (and says what the list view says of an Allow that wasn't confirmed, or isn't the latest)
  const bound = live ? await bindingNow(l) : null, notes = bound ? bindingNotes(l.ctx.fleet, bound) : [];
  const actions = live ? (bound
    ? el("div", { className: "card", id: "host-actions" },
        el("a", { href: `/?host=${encodeURIComponent(h.host)}`, target: "_blank", rel: "noopener", id: "open-notebook", textContent: T.openNotebook }),
        // (a terminal on the machine (#terminal/<host>, #8130): offered only under a verified grant that turns its
        //  notebooks and terminals on, in force now; the host refuses a terminal without one anyway)
        terminalOn(h) ? el("a", { href: `#terminal/${encodeURIComponent(h.host)}`, id: "open-terminal", textContent: T.terminal }) : null)
    : await allowCard(l)) : null;
  if (!fresh.current(ticket)) return;
  draw(back, head, bound && notes.length ? allowedCard(bound, notes) : null, actions, agents, ...(ops && ops.length ? [el("h3", { textContent: T.ops }), reportBox(r, opList)] : []));
  // (a fresh report goes stale while the page stays open: the view is read again just after its bound, so it never
  //  goes on showing a report older than that as fresh)
  if (r.kind === "report" && !r.stale && r.age !== null) {
    setTimeout(() => { if (fresh.current(ticket)) void route(); }, V.STALE_MS - r.age + 250);
  }
}

/** Whether the host's verified grant turns its notebooks and terminals on and is in force now. */
function terminalOn(h: { grant: { notBefore: number; notAfter: number | null; hostEngine: boolean } | null }): boolean {
  const g = h.grant, now = src.now();
  return !!g && g.hostEngine && now >= g.notBefore && (g.notAfter === null || now < g.notAfter);
}

// ---- a terminal on one of your machines (#terminal/<fingerprint>, the machine card's Terminal): host.js (host-session.ts,
//  its own script) verifies the host and builds the channel exactly as for the notebook's kernel; this page only hosts it
let terminalView: { close(): void; focus(): void } | null = null;
async function terminalPage(ref: string, ticket: { n: number; key: string }) {
  const box = el("div", { id: "host-terminal" });
  draw(el("a", { href: "#hosts", className: "back", textContent: T.back }), box);
  const mod = await import(new URL("/agents/fleet/host.js", location.href).href);
  if (!fresh.current(ticket)) return;
  terminalView = mod.mountTerminalFor(box, ref);
  terminalView!.focus();
}

// ---- routing: each change of view takes a ticket; a load's answer is drawn only for the newest ticket
let loaded: Promise<Loaded> | null = null;
async function route() {
  const hash = location.hash.slice(1);
  // (leaving a terminal ends it)
  terminalView?.close(); terminalView = null;
  if (hash.startsWith("terminal/")) {
    // (a malformed escape is an unknown host, never a blank page)
    let ref = "";
    try { ref = decodeURIComponent(hash.slice(9)); } catch { /* (stays "", which no host matches) */ }
    return void terminalPage(ref, fresh.take({ account: "", fleet: "", host: ref }));
  }
  // (#allow: opened by a notebook running on one of your machines, to allow this browser: the hosts view with its Allow
  //  card, whose popup this page (COOP same-origin-allow-popups) can hold and the notebook page can't)
  if (hash === "allow") { location.replace("#hosts"); return; }
  const id = hash.startsWith("host/") ? hash.slice(5) : null;
  const ticket = fresh.take({ account: "", fleet: "", host: id ?? hash });
  draw(note(T.loading));
  const l = await (loaded ??= load());
  if (!fresh.current(ticket)) return;
  if (l.kind === "error") return draw(note(l.text, "warn"));
  if (hash === "submit") return void submitView(l, ticket);
  if (l.kind === "no-fleet") return draw(tabs("device", false), note(T.noFleet));
  if (id !== null) return hostView(l, id, ticket);
  if (hash === "hosts") return hostsView(l, ticket);
  return deviceView(l, ticket);
}
window.addEventListener("hashchange", () => void route());
document.title = T.title + " · Sagebrush";
void route();
