// The signer origin's page (the Dec 12 GPU path, piece 7): where this browser's fleet key is made and used, at
// https://keys(-dev).sagebrush.space/fleet/, an origin of its own, so no other page shares its storage or script.
//   - Not signed in to the signer: the sign-in link.
//   - No fleet yet: "Create my fleet" (createFleet: this browser's device key, the genesis and the recovery code), then
//     POST /api/fleet/v1/chain, and the recovery code shown once the server has the fleet.
//   - A fleet this browser holds a key for: "Pair a machine": the code typed, POST /pairings/lookup, the host's name and
//     its fingerprint (recomputed here from its keys) beside "compare with the GPU card", and only on the click,
//     approveHostPair (which checks the lookup again itself), then POST /pairings/approve, and at once, under the same
//     fresh sign-in, the machine's grant turning its notebooks and terminals on (grantHostEngine, POST
//     /hosts/<id>/grants): a host opens a kernel or a terminal only under such a grant. A machine of the fleet with no
//     grant yet is listed under the form with a button doing just that grant.
// Every signed write needs a sign-in under fresh_ms (GET /api/fleet/v1/session): the page names that session in the
// x-fleet-expect-* headers, and at the click asks for a new sign-in in a window of its own when it has run out
// (confirmed below), so what the page shows stays.
//   - Opened by the site's hosts page as /fleet/#bind: the browser-key binding (bindBrowserKey). Its messages go only to
//     the opener, at the exact site origin, and only a message from exactly that origin and that window, for this
//     browser's own fleet, is read; the person sees the site, the fleet, the key's fingerprint and the expiry, and
//     clicks Allow (the security review's B1, B3).
//   - Everything shown is set as text (textContent); the CSP requires Trusted Types, so an HTML sink would throw.
//   - It reads nothing from its URL but the #bind mode itself, and talks only to its own origin (connect-src 'self')
//     and, in bind mode, to its opener by postMessage.
import { advancePinOnChain, approveHostPair, bindBrowserKey, BIND_LIFE_MS, createFleet, deviceKey, fleetsHere, grantHostEngine, pin, resetUnfinished, type NewFleet, type PairLookup } from "../../../workspace/fleet-device.ts";
import { DURATIONS, fleetSessionNow, pageRequester } from "../../../auth-client/dialog.ts";
import { fleetCore } from "../../../workspace/fleet/install.ts";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const status = $("status"), signin = $("signin"), app = $("app");

/** Each signer origin's audience, exactly; any other host creates nothing. */
const AUDIENCE: Readonly<Record<string, string>> = Object.freeze({ "keys.sagebrush.space": "https://sagebrush.space", "keys-dev.sagebrush.space": "https://dev.sagebrush.space" });

type Session = { account: string; reauth_ms: number | null; now_ms: number; fresh_ms: number };
type Fleet = { fleet: string; aud: string };

const say = (text: string) => { status.textContent = text; };
// (the status line belongs to the person's latest action: each action (find a machine, approve it, turn one on) takes a
//  new token, and a flow's later lines land only while its token is still the latest, so an earlier approval's late
//  "Approved … on" never covers a newer "fingerprint doesn't match: not approved" (the SEC note on #14395))
let statusSeq = 0;
//  An action also clears the line, so a lookup that finds a machine (no line of its own) leaves no stale "Turning on…"
//  behind; showHost's refusals are the lookup's own lines, so they count as the newest action too.
const begin = (): ((text: string) => void) => { const mine = ++statusSeq; say(""); return (text: string) => { if (mine === statusSeq) say(text); }; };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const clear = () => { while (app.firstChild) app.firstChild.remove(); };
/** A create is under way: the server may have its genesis, and this browser doesn't keep its key yet. */
let pending = false;
addEventListener("beforeunload", (e) => { if (pending) e.preventDefault(); });
const msg = (e: unknown) => String((e as Error)?.message ?? e).slice(0, 200);

async function getJson<T>(path: string): Promise<{ status: number; body: T | null }> {
  const r = await fetch(path, { credentials: "same-origin", cache: "no-store" });
  let body: T | null = null;
  try { body = (await r.json()) as T; } catch { /* (no JSON body) */ }
  return { status: r.status, body };
}

/** A signed write: the session it was signed under named in the x-fleet-expect-* headers. */
async function post(path: string, s: Session, body: BodyInit): Promise<{ status: number; error: string | null }> {
  const r = await fetch(path, {
    method: "POST", credentials: "same-origin", cache: "no-store", body,
    headers: { "content-type": "application/json", "x-fleet-expect-account": s.account, "x-fleet-expect-reauth-ms": String(s.reauth_ms) },
  });
  let error: string | null = null;
  try { const j = (await r.json()) as { error?: unknown }; if (typeof j?.error === "string") error = j.error; } catch { /* (none) */ }
  return { status: r.status, error };
}

async function session(): Promise<Session | null> {
  const r = await getJson<Session>("/api/fleet/v1/session");
  if (r.status === 401) return null;
  if (r.status !== 200 || typeof r.body?.account !== "string") throw new Error(`the signer answered ${r.status}`);
  return r.body;
}

/** Whether the session's sign-in is recent enough for a signed write (with a margin for the time the person takes). */
const fresh = (s: Session) => s.reauth_ms !== null && s.now_ms - s.reauth_ms < s.fresh_ms - 30_000;

// (a session here lasts 8 hours at most, so nothing longer is offered. The window's own page can't say it is done: this
//  origin runs no script but the page's (keys.ts HEADERS). Coming back to this page asks the service.)
const request = pageRequester(window, undefined, {
  durations: DURATIONS.filter(([v]) => v === "" || v === "8h"),
  session: async () => { const s = await session(); return s && fleetSessionNow({ account: s.account, reauthMs: s.reauth_ms, nowMs: s.now_ms, freshMs: s.fresh_ms }); },
});
/** The session now, `account`'s and recent enough for a signed write, the person asked to sign in again when it isn't;
 * or why there is none. */
async function confirmed(account: string, action: string): Promise<Session | "cancelled" | "other-account"> {
  const now = await session();
  if (!now || now.account !== account) return "other-account";
  if (fresh(now)) return now;
  const a = await request.confirm(account, { action, max_age_ms: now.fresh_ms, own_limit: false });
  if (a !== "confirmed") return a;
  const then = await session();
  if (!then || then.account !== account) return "other-account";
  return fresh(then) ? then : "cancelled";
}

/** The fleet's chain from the server, verified from genesis; this device's pin moved to its head (a fork is refused,
 * and marks the fleet forked here: fleet-device.ts advancePinOnChain). */
type ChainState = { seq: number; head: string; devices: Map<string, { raw: Uint8Array; removed: number | null }>; bindings: Map<string, { device: string; seq_added: number; seq_ended: number | null; not_after_ms: number }> };
async function syncChain(f: Fleet): Promise<{ seq: number; hash: string; state: ChainState }> {
  const c = fleetCore();
  const hashes: string[] = [];
  let state: ChainState | null = null;
  for (let after = -1; ;) {
    const r = await fetch(`/api/fleet/v1/chain${after >= 0 ? `?after=${after}` : ""}`, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) throw new Error(`the fleet's chain couldn't be read (${r.status})`);
    // (core parseChainPage: the page's form checked, each entry's bytes, still unverified: verified here, from genesis)
    const page = c.parseChainPage(new Uint8Array(await r.arrayBuffer()), after) as { entries: Uint8Array[]; head: number };
    for (const entry of page.entries) {
      state = (await c.applyChainEntry(state, entry, { aud: f.aud, fleet: f.fleet })).state as ChainState;
      hashes[state.seq] = state.head;
    }
    after = state ? state.seq : -1;
    if (!page.entries.length || after >= page.head) break;
  }
  if (!state) throw new Error("the fleet's chain is empty");
  // (a chain shorter than this device's pin can't show the pin is on it: nothing is signed on it (the Codex review, #4))
  if ((await advancePinOnChain(f.fleet, hashes, { seq: state.seq, hash: state.head })) === "behind") throw new Error("Sagebrush's copy of your fleet is behind this browser's: try again in a minute");
  return { seq: state.seq, hash: state.head, state };
}

// ---- create

function createScreen(s: Session, aud: string | null, called = "This browser") {
  clear();
  app.append(el("h2", "Create your fleet"));
  app.append(el("p", "Your fleet is the set of machines you can open from Sagebrush. Creating it makes a key in this browser that never leaves it, and a recovery code for you to keep."));
  if (!aud) { app.append(el("p", "Fleets are created only at keys.sagebrush.space (or keys-dev.sagebrush.space for testing).")); return; }
  const label = el("label", "This browser's name ");
  const name = el("input");
  name.value = called;
  name.maxLength = 64;
  label.append(name);
  const go = el("button", "Create my fleet");
  app.append(label, go);
  go.onclick = async () => {
    go.disabled = true;
    try {
      // (the sign-in as it is now, not as the page found it (the Codex review, #5))
      const now = await confirmed(s.account, "fleet.chain");
      if (now === "other-account") { say("Not created: you're no longer signed in with this account. Reload the page."); return; }
      if (now === "cancelled") { say("Not created: creating a fleet needs a recent sign-in."); go.disabled = false; return; }
      s = now;
      const fleet = fleetCore().newId() as string;
      say("Creating your fleet…");
      // (judged and dated by the service's clock and this session's own window, both read just above: #13131)
      const made = await createFleet(fleet, { aud, authTimeMs: s.reauth_ms as number, name: name.value, now: s.now_ms, freshMs: s.fresh_ms });
      label.remove(); go.remove();
      await finishCreate(s, { fleet, aud }, made, name.value);
    } catch (e) {
      say(`Not created: ${msg(e)}`);
      go.disabled = false;
    }
  };
}

/** Send the genesis until the server has it (the security review's H1): the entry, the key and the recovery code stay
 * in this function's hands, so a failed POST (network, 5xx, a lost answer) offers "Try again" with the SAME entry (the
 * server takes an identical genesis as applied). Nothing is kept in this browser until the server has the fleet: then
 * commit() runs at once, before anything else is awaited or shown (the security review's note on #6730), and only then
 * is the code shown. A refused POST (a sign-in that ran out, fresh_auth_required) leaves nothing here. */
/** The server has the fleet: keep this browser's key (commit), then show the code. A commit that fails (storage full,
 * the database closed) kept nothing and may run again: the entry stays pending, with a button to save again, since
 * the server already holds this genesis and this key is its only device (the Codex review's final round). */
async function keep(made: NewFleet) {
  try { await made.commit(); } catch (e) {
    say(`Your fleet is created, but this browser couldn't save its key yet (${msg(e)}). Free up space if your browser asks, then save again. Don't close this page.`);
    const again = el("button", "Save this browser's key");
    app.append(again);
    again.onclick = async () => { again.remove(); say("Saving this browser's key…"); await keep(made); };
    return;
  }
  pending = false;
  showRecovery(made.recoveryCode);
}

/** `called`: the name typed for this browser, for the form if it is offered again. */
async function finishCreate(s: Session, f: Fleet, made: NewFleet, called: string) {
  // (until the server has the fleet and this browser keeps its key, leaving the page loses the entry and the code: the
  //  browser asks first (the Codex review, #2; the code is never stored, G4))
  pending = true;
  const { outcome, reauth } = await sendGenesis(s, made.entry);
  if (outcome === "ok") {
    return keep(made);
  }
  // (a sign-in that ran out on the way: nothing is kept, so the form is offered again)
  if (outcome === "refused") { pending = false; if (reauth) createScreen(s, f.aud, called); return; }
  const again = el("button", "Try again");
  app.append(again);
  // (a sign-in to renew while the server may hold this fleet: in a new tab, so this page keeps the entry and the code)
  const renewLink = () => {
    const p = el("p", "Your sign-in needs renewing. ");
    const a = el("a", "Sign in again (in a new tab), then click Try again");
    a.href = "/auth/login?return=%2Ffleet%2F&reauth=1";
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    p.append(a);
    return p;
  };
  let renew: HTMLElement | null = reauth ? renewLink() : null;
  if (renew) app.append(renew);
  again.onclick = async () => {
    again.remove();
    renew?.remove();
    say("Sending your fleet again…");
    // (the session as it is now: a renewed sign-in is named in the headers; another account's sends nothing)
    let now: Session | null = null;
    try { now = await session(); } catch { /* (no answer: the same session, the POST says the rest) */ now = s; }
    // (another account, or none: the server may hold this fleet under the first, so the entry is kept, never dropped)
    if (!now || now.account !== s.account) {
      say("Not created yet: you're signed in with another account (or not at all). Sign in with the account you created this fleet with, then click Try again.");
      renew ??= renewLink();
      app.append(again, renew);
      return;
    }
    await finishCreate(now, f, made, called);
  };
}

/** What the server's chain says of this page's genesis: "ours" (its first entry is byte for byte the entry), "other"
 * (another genesis under the id), "none" (no chain for this account), or "unknown" (it couldn't be read). */
async function serverGenesis(entry: Uint8Array): Promise<"ours" | "other" | "none" | "unknown"> {
  try {
    const g = await fetch("/api/fleet/v1/chain", { credentials: "same-origin", cache: "no-store" });
    if (g.status === 404) return "none";
    if (!g.ok) return "unknown";
    const first = (fleetCore().parseChainPage(new Uint8Array(await g.arrayBuffer()), -1) as { entries: Uint8Array[] }).entries[0];
    if (!first) return "none";
    return first.length === entry.length && first.every((b, i) => b === entry[i]) ? "ours" : "other";
  } catch { return "unknown"; }
}

/** Whether a refusal says the sign-in ran out. (stale_auth: the service's name for it before fresh_auth_required; this
 * page and the service are deployed apart, so either may be the older one.) */
const ranOut = (error: string | null) => error === "fresh_auth_required" || error === "stale_auth";

/** POST the genesis: "ok" once the server has it; "refused" when it never will; "retry" when it may yet. Any answer
 * but 200 is checked against the server's chain first: an earlier send may have been applied with its answer lost, and
 * a later send of the same entry can then be refused for other reasons (a 409, or fresh_auth_required once the sign-in it names
 * has run out or been renewed: the service checks the sign-in before it compares the genesis). So the server's genesis
 * byte for byte this page's entry is "ok", whatever the answer (the security review's (1b); the final review). Only a
 * chain that is readably absent or another fleet's lets the answer stand; an unreadable one keeps "Try again", and the
 * entry is never dropped while the server may hold it. `reauth`: the answer names a sign-in to renew. */
async function sendGenesis(s: Session, entry: Uint8Array): Promise<{ outcome: "ok" | "refused" | "retry"; reauth: boolean }> {
  let r: { status: number; error: string | null };
  try { r = await post("/api/fleet/v1/chain", s, new Uint8Array(entry)); } catch (e) { say(`Not created yet: Sagebrush didn't answer (${msg(e)}).`); return { outcome: "retry", reauth: false }; }
  if (r.status === 200) return { outcome: "ok", reauth: false };
  const reauth = ranOut(r.error) || r.error === "session_changed";
  let held = await serverGenesis(entry);
  // (a chain read is the account the cookie holds at that moment: an answer of no fleet or another fleet counts only if
  //  the session read after it is still this account (the Codex review's final round); else nothing is concluded)
  if (held === "none" || held === "other") {
    let who: Session | null = null;
    try { who = await session(); } catch { /* (unreadable: nothing concluded) */ }
    if (!who || who.account !== s.account) { say("Not created yet: you're signed in differently than when this fleet was made. Sign in with the account you created it with, then click Try again."); return { outcome: "retry", reauth: true }; }
  }
  if (held === "ours") return { outcome: "ok", reauth: false };
  // (session_changed: the cookie may now be another account's, and the chain read is that account's, so its "other" or
  //  "none" says nothing of this fleet: the entry is kept for "Try again" (the security review))
  if (r.error === "session_changed" && held !== "unknown") { say("Not created yet: you're signed in differently than when this fleet was made. Sign in with the account you created it with, then click Try again."); return { outcome: "retry", reauth: true }; }
  if (held === "other") { say("Not created: the server holds another fleet under this id. Nothing was kept in this browser: reload the page to create your fleet again."); return { outcome: "refused", reauth: false }; }
  if (held === "unknown") { say(`Not created yet: Sagebrush answered ${r.error ?? r.status}, and your fleet's chain couldn't be read to check it.`); return { outcome: "retry", reauth }; }
  // (the server holds no chain for this account: the answer stands, and nothing of this fleet is anywhere)
  if (r.status >= 500 || r.status === 408 || r.status === 429 || r.status === 409 || r.error === "session_changed") { say(`Not created yet: Sagebrush answered ${r.error ?? r.status}.`); return { outcome: "retry", reauth }; }
  if (ranOut(r.error)) { say("Not created: the sign-in this fleet was made with has run out. Create it again: you'll be asked to sign in."); return { outcome: "refused", reauth: true }; }
  say(`Not created: the server refused the fleet (${r.error ?? r.status}).`);
  return { outcome: "refused", reauth: false };
}

/** This browser holds a key or a pin for a fleet this account doesn't have (GET /fleet is 404). The reset is offered
 * only when every such fleet's pin is still its genesis (seq 0, never advanced, no fork mark) or absent: a create that
 * may never have finished. A pin past seq 0 proves the server took that fleet, under some account: then the person is
 * told to sign in with that account, and nothing is offered that would delete its key (the security review's H1 (b)).
 * The reset takes two clicks, never automatic. */
async function unfinishedScreen(fleets: string[]) {
  clear();
  const pins = await Promise.all(fleets.map((f) => pin(f)));
  if (pins.some((p) => p && (p.seq > 0 || p.forked))) {
    app.append(el("h2", "A fleet of another account"));
    app.append(el("p", "This browser holds a key for a fleet of another Sagebrush account. Sign in with that account."));
    return;
  }
  app.append(el("h2", "An unfinished fleet"));
  app.append(el("p", "This browser holds a fleet key that this account doesn't have: either a create that never finished, or a fleet of another account. If you created a fleet with another account, sign in with it instead. Resetting deletes this browser's key; that fleet could then only be reopened with its recovery code."));
  const reset = el("button", "Reset this browser's unfinished fleet");
  app.append(reset);
  let armed = false;
  reset.onclick = async () => {
    if (!armed) { armed = true; reset.textContent = "Click again to reset"; return; }
    reset.disabled = true;
    try {
      // (checked again at the confirming click: another tab may have signed in to that fleet's account (the server's
      //  answer), or moved a pin (checked inside the one transaction that deletes, all fleets or none, #6804))
      const f = await getJson<Fleet>("/api/fleet/v1/fleet");
      if (f.status !== 404) { await main(); say("Not reset: this browser's fleet changed since the first click."); return; }
      try { await resetUnfinished(fleets); }
      catch (e) { await main(); say(`Not reset: ${msg(e)}`); return; }
      say("Reset.");
      await main();
    } catch (e) { say(`Not reset: ${msg(e)}`); reset.disabled = false; }
  };
}

function showRecovery(code: string) {
  clear();
  app.append(el("h2", "Your recovery code"));
  app.append(el("p", "Write this code down and keep it somewhere safe. It is shown only once, and it is the only way back into your fleet if this browser's key is lost."));
  app.append(el("p", code, "recovery"));
  const done = el("button", "I've saved it");
  app.append(done);
  say("Fleet created.");
  // (the code leaves the page when the person says it's kept: nothing else holds it)
  done.onclick = () => { clear(); say("Loading…"); void main(); };
}

// ---- approve

/** Pairings this page approved without hearing back: a later "not found" for one most likely means it went through. */
const unconfirmed = new Set<string>();
/** The codes looked up for each of those pairings (normalized: case, spaces and dashes ignored), so that only a lookup
 * of one of them that finds nothing waiting is said to have most likely gone through; any other code's "not found" is
 * just that (#6851). A pairing confirmed approved (200) drops all its codes: none of its earlier attempts stays
 * "unconfirmed" (the Codex review, #2). */
const unconfirmedCodes = new Map<string, Set<string>>();
const isUnconfirmedCode = (code: string) => [...unconfirmedCodes.values()].some((codes) => codes.has(code));
const normCode = (code: string) => code.toLowerCase().replace(/[\s-]/g, "");
const UNCONFIRMED = "Not confirmed: Sagebrush didn't answer. Look at the machine: if it says it's paired, you're done. Otherwise, approve again.";
const PROBABLY_DONE = "That pairing is no longer waiting: the approval you sent most likely went through. Look at the machine: it says whether it's paired. If it is, turn on its notebooks and terminals below.";

/**
 * Turn on a machine's notebooks and terminals: its certificate verified here against the fleet's chain (this page's own
 * sync, not the server's word), then grantHostEngine's one grant, posted under the session `s` (fresh: the caller checked).
 * Resolves a sentence for the person.
 */
async function turnOn(s: Session, f: Fleet, certText: string, gen: number): Promise<{ ok: boolean; text: string }> {
  const c = fleetCore();
  const certBytes = new TextEncoder().encode(certText);
  const st = await syncChain(f);
  let host: string, name: string;
  try {
    const v = (await c.verifyHostCert(certBytes, { aud: f.aud, fleet: f.fleet, chain: st.state })) as { body: { host: string; name?: unknown } };
    host = v.body.host; name = typeof v.body.name === "string" ? v.body.name : "your machine";
  } catch (e) { return { ok: false, text: `Notebooks and terminals not turned on: that machine's certificate doesn't verify (${msg(e)}).` }; }
  // (signed on the SERVICE's clock, the session's now_ms read just before: a browser clock ahead would date the grant in
  //  the service's future, refused as not yet valid (Codex #7863, #3))
  const g = await grantHostEngine(f.fleet, certBytes, { aud: f.aud, authTimeMs: s.reauth_ms as number, gen, now: s.now_ms });
  if (g.host !== host) return { ok: false, text: "Notebooks and terminals not turned on: the certificate changed." };
  let r: { status: number; error: string | null };
  try { r = await post(`/api/fleet/v1/hosts/${encodeURIComponent(host)}/grants`, s, g.grant as BodyInit); } catch { r = { status: 0, error: null }; }
  if (r.status === 200) return { ok: true, text: `Notebooks and terminals are on for ${name}.` };
  if (r.status === 0 || r.status >= 500) return { ok: false, text: `Sagebrush didn't answer while turning on notebooks and terminals for ${name}. Reload this page and try again.` };
  return { ok: false, text: `Notebooks and terminals not turned on for ${name}: the server refused (${r.error ?? r.status}).` };
}

/**
 * The machine lists' reads and the machines being turned on (the Codex review of a15b630a):
 * - each list's newest read: only it draws, so two reads in flight never draw a machine twice, and an older read's
 *   answer arriving last never overwrites a newer one (#1);
 * - `turning`: the hosts whose approval or grant is in flight, by host id (a list row being turned on, or null: Approve's
 *   own). A read never draws them again as "off": a list row in flight is kept as it is (#2);
 * - `settled`: counts approvals and grants finished. A read that started before one finished may predate it (a machine
 *   granted meanwhile still "off" in it), so its answer is dropped and the list read again.
 */
const listReads = new WeakMap<HTMLElement, number>();
const turning = new Map<string, HTMLElement | null>();
let settled = 0;
const settle = (host: string, mark: HTMLElement | null) => { if (turning.get(host) === mark) turning.delete(host); settled++; };

/** The fleet's machines that have no grant yet (paired before grants were given here): each with its button. */
async function machinesWithoutGrant(s: Session, f: Fleet, into: HTMLElement): Promise<void> {
  const n = (listReads.get(into) ?? 0) + 1, at = settled;
  listReads.set(into, n);
  const r = await getJson<{ hosts?: { host: string; cert: string; grant_gen: number | null; revoked: boolean; expired_ms: number | null }[] }>("/api/fleet/v1/hosts");
  if (listReads.get(into) !== n) return;
  if (settled !== at) return machinesWithoutGrant(s, f, into);
  const off = (r.status === 200 && Array.isArray(r.body?.hosts) ? r.body!.hosts! : []).filter((h) => !h.revoked && h.expired_ms === null && !h.grant_gen && typeof h.cert === "string" && !turning.has(h.host));
  // (cleared here, as the newest answer is drawn, never before the read)
  const busy = [...turning.values()].filter((row): row is HTMLElement => !!row && row.parentElement === into);
  while (into.firstChild) into.firstChild.remove();
  if (!off.length && !busy.length) return;
  const c = fleetCore();
  into.append(el("h2", "Machines with notebooks and terminals off"), ...busy);
  for (const h of off) {
    let name = "a machine";
    try { const b = c.parseCanonical(new TextEncoder().encode(h.cert))?.body; if (typeof b?.name === "string" && b.name) name = b.name; } catch { continue; }
    const row = el("div");
    const go = el("button", "Turn on notebooks and terminals");
    row.append(el("p", `${name}: notebooks and terminals are off.`), go);
    into.append(row);
    go.onclick = async () => {
      go.disabled = true;
      turning.set(h.host, row);
      const tell = begin();
      try {
        const now = await confirmed(s.account, "fleet.host_grant");
        if (now === "other-account") { tell("You're no longer signed in with this account. Reload the page."); return; }
        if (now === "cancelled") { tell("Not turned on: turning them on needs a recent sign-in."); go.disabled = false; return; }
        s = now;
        tell("Checking your fleet…");
        const t = await turnOn(now, f, h.cert, 1);
        tell(t.text);
        if (t.ok) row.remove(); else go.disabled = false;
      } catch (e) { tell(`Not turned on: ${msg(e)}`); go.disabled = false; }
      finally { settle(h.host, row); }
    };
  }
}

/** The machines-with-no-grant list in `into`, read and drawn again (a pairing that most likely went through shows up
 * there). The list on screen stays until the newest read's answer replaces it. */
function refreshMachines(s: Session, f: Fleet, into: HTMLElement) {
  void machinesWithoutGrant(s, f, into).catch(() => { /* (a convenience: the form works without it) */ });
}

function approveScreen(s: Session, f: Fleet) {
  clear();
  app.append(el("h2", "Pair a machine"));
  app.append(el("p", "Type the pairing code shown on the machine's card."));
  const label = el("label", "Pairing code ");
  const input = el("input");
  input.autocomplete = "off";
  input.spellcheck = false;
  input.maxLength = 32;
  label.append(input);
  const find = el("button", "Find the machine");
  const found = el("div");
  const machines = el("div");
  app.append(label, find, found, machines);
  refreshMachines(s, f, machines);
  // (the card's one button copies the code and opens this page: the field is focused, so the person pastes and presses
  //  Enter; the code still never travels in a URL)
  input.focus();
  input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !find.disabled) { e.preventDefault(); find.click(); } });
  find.onclick = async () => {
    find.disabled = true;
    while (found.firstChild) found.firstChild.remove();
    const tell = begin();
    try {
      // (the code in the POST body only, never in a URL)
      // (the code as sent, read once before the lookup: the field may be edited while it runs (the Codex review, #1))
      const typed = input.value, code = normCode(typed);
      const r = await fetch("/api/fleet/v1/pairings/lookup", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: typed }) });
      if (r.status === 404) {
        // ("most likely went through" only for a code whose approval's answer was lost, #6851)
        const likely = isUnconfirmedCode(code);
        tell(likely ? PROBABLY_DONE : "No machine is waiting for that code. Check it, or start the pairing again on the machine.");
        // (the list read again on every "not found": a machine approved elsewhere, another tab's lost answer included,
        //  gets its "Turn on notebooks and terminals" row even when this page never saw that code (TESTS review))
        refreshMachines(s, f, machines);
        return;
      }
      if (!r.ok) { tell(`The lookup failed (${r.status}).`); return; }
      await showHost(s, f, (await r.json()) as PairLookup, found, code, () => refreshMachines(s, f, machines), tell);
    } catch (e) {
      tell(`The lookup failed: ${msg(e)}`);
    } finally { find.disabled = false; }
  };
}

/** The waiting host: its name and its fingerprint recomputed from its keys, beside "compare with the GPU card", then
 * the Approve button. Nothing is signed before the click; approveHostPair checks the lookup again itself. */
async function showHost(s: Session, f: Fleet, lookup: PairLookup, into: HTMLElement, code: string, refresh: () => void = () => {}, found: (text: string) => void = say) {
  const c = fleetCore();
  let full: Uint8Array;
  try { full = await c.hostFingerprint(lookup.host, c.unb64(lookup.sign_key, 32), c.unb64(lookup.enc_key, 32)); } catch { found("That machine's keys aren't valid: not approved."); return; }
  if (c.b64(full) !== lookup.fingerprint) { found("That machine's fingerprint doesn't match its keys: not approved."); return; }
  into.append(el("p", "Machine: " + String(lookup.name)));
  into.append(el("p", "Fingerprint: " + c.showFingerprint(full), "fingerprint"));
  into.append(el("p", "Compare this fingerprint with the one on the GPU card. Approve only if they are the same."));
  const ok = el("button", "Approve this machine");
  into.append(ok);
  ok.onclick = async () => {
    ok.disabled = true;
    const tell = begin();
    let marked = false;
    const done = () => { if (marked) { marked = false; settle(lookup.host, null); } };
    const redraw = () => { done(); refresh(); };
    try {
      // (the sign-in as it is now (the Codex review, #5))
      const now = await confirmed(s.account, "fleet.pair_approve");
      if (now === "other-account") { tell("Not approved: you're no longer signed in with this account. Reload the page."); return; }
      if (now === "cancelled") { tell("Not approved: approving needs a recent sign-in."); ok.disabled = false; return; }
      s = now;
      tell("Checking your fleet…");
      await syncChain(f);
      const a = await approveHostPair(f.fleet, lookup, { aud: f.aud, authTimeMs: s.reauth_ms as number });
      const td = new TextDecoder();
      // (from the approval's POST until its grant's answer, no list read draws this machine as "off" (the Codex review
      //  of a15b630a, #2); settled before the list is read again)
      turning.set(lookup.host, null); marked = true;
      let r: { status: number; error: string | null };
      try { r = await post("/api/fleet/v1/pairings/approve", s, JSON.stringify({ pairing: lookup.pairing, approval: td.decode(a.approval), cert: td.decode(a.cert) })); } catch { r = { status: 0, error: null }; }
      if (r.status === 200) {
        unconfirmed.delete(lookup.pairing); unconfirmedCodes.delete(lookup.pairing);
        tell(`Approved: ${a.name} is now one of your machines. Turning on its notebooks and terminals…`);
        // (at once, under the same fresh sign-in: the new host's first grant, gen 1)
        let t: { ok: boolean; text: string };
        try { t = await turnOn(s, f, td.decode(a.cert), 1); } catch (e) { t = { ok: false, text: `Notebooks and terminals not turned on: ${msg(e)}` }; }
        tell(t.ok ? `Approved: ${a.name} is now one of your machines, with notebooks and terminals on.` : `Approved: ${a.name} is now one of your machines. ${t.text}`);
        // (not turned on: the list offers the button to try again)
        if (t.ok) done(); else redraw();
        return;
      }
      // (no answer: the server may have paired it (the Codex review, #7); the machine's own screen says)
      if (r.status === 0 || r.status >= 500 || r.status === 408) { unconfirmed.add(lookup.pairing); (unconfirmedCodes.get(lookup.pairing) ?? unconfirmedCodes.set(lookup.pairing, new Set()).get(lookup.pairing)!).add(code); tell(UNCONFIRMED); ok.disabled = false; redraw(); return; }
      // (most likely approved by the lost one: the machine's "Turn on notebooks and terminals" is offered in the list (Codex #7863, #4))
      if (unconfirmed.has(lookup.pairing) && (r.status === 404 || r.error === "approval_used" || r.error === "replay")) { tell(PROBABLY_DONE); redraw(); return; }
      tell(`Not approved: the server refused (${r.error ?? r.status}).`); ok.disabled = false;
    } catch (e) {
      tell(`Not approved: ${msg(e)}`);
      ok.disabled = false;
    } finally { done(); }
  };
}

// ---- bind (PR 4): the site's hosts page asks this device to bind the site page's own key

const BIND_FIELDS = "fleet,key,request,type";
/** Bind mode: the opener is the site's hosts page, at exactly AUDIENCE[host] (the site origin is the audience). */
function bindMode(s: Session, f: Fleet) {
  clear();
  const site = AUDIENCE[location.hostname];
  const opener = window.opener as Window | null;
  if (!site || !opener) { app.append(el("p", "Open this from your hosts page in Sagebrush.")); return; }
  app.append(el("h2", "Let Sagebrush open your machines"));
  app.append(el("p", "Waiting for your hosts page…"));
  const onMessage = (ev: MessageEvent) => {
    // (B1: exactly the site origin and exactly the window that opened this one; anything else is ignored, unread)
    if (ev.origin !== site || ev.source !== opener) return;
    const d = ev.data as Record<string, unknown> | null;
    if (!d || typeof d !== "object" || Object.keys(d).sort().join() !== BIND_FIELDS || d.type !== "sagebrush.bind.request") return;
    if (typeof d.fleet !== "string" || d.fleet !== f.fleet || typeof d.key !== "string" || typeof d.request !== "string") return;
    // (one request per page: the first well-formed one is the one shown)
    window.removeEventListener("message", onMessage);
    void allowScreen(s, f, site, opener, d.key, d.request);
  };
  window.addEventListener("message", onMessage);
  opener.postMessage({ type: "sagebrush.bind.ready" }, site);
}

/** How long after an unconfirmed Allow the chain is read a second time: its write may still have been on the way. */
const RECHECK_MS = 3000;

/** What the fleet's own chain, read and verified, says of `binding`: "held"; "ended" (kept, and replaced or withdrawn
 * since, by another window's Allow say); "absent"; or why the chain couldn't be read (then nothing is known). */
async function chainHolds(f: Fleet, binding: string): Promise<"held" | "ended" | "absent" | { unread: string }> {
  try {
    const b = (await syncChain(f)).state.bindings.get(binding);
    return !b ? "absent" : b.seq_ended === null ? "held" : "ended";
  } catch (e) { return { unread: msg(e) }; }
}

const ALLOWED = "Allowed. You can close this window.";
/** POST the signed binding: whether the fleet's chain took it, and what to tell the person. Any answer but 200 is
 * checked against the chain first, as sendGenesis does: the server may have kept the binding and its answer been lost, so
 * "Not allowed" is said only for a refusal, never for an answer that didn't come (#7870). */
async function sendBinding(s: Session, f: Fleet, made: { entry: Uint8Array; binding: string }): Promise<{ taken: boolean; text: string }> {
  let r: { status: number; error: string | null };
  try { r = await post("/api/fleet/v1/chain", s, new Uint8Array(made.entry)); } catch { r = { status: 0, error: null }; }
  if (r.status === 200) return { taken: true, text: ALLOWED };
  // (a 409 other than the sign-in's says the chain moved: perhaps by this very entry, sent twice by the browser)
  const refused = r.status >= 400 && r.status < 500 && r.status !== 408 && (r.status !== 409 || r.error === "session_changed");
  say("Not confirmed. Checking your fleet's device list…");
  const taken = (h: Awaited<ReturnType<typeof chainHolds>>) => h === "held" || h === "ended";
  const first = await chainHolds(f, made.binding);
  let held = first;
  if (!taken(held) && !refused) {
    await new Promise((go) => setTimeout(go, RECHECK_MS));
    held = await chainHolds(f, made.binding);
  }
  if (held === "held") return { taken: true, text: ALLOWED };
  if (held === "ended") return { taken: true, text: "Allowed, but your fleet has replaced or ended this permission since. Your hosts page shows whether this browser can open your machines. You can close this window." };
  // (a 409 counts as a refusal only if both reads were verified and neither had the binding)
  if (refused || (r.status === 409 && first === "absent" && held === "absent")) return { taken: false, text: `Not allowed: the server refused (${r.error ?? r.status}).` };
  return { taken: false, text: `Not confirmed: Sagebrush didn't say whether it allowed this browser, and your fleet's device list ${held === "absent" ? "doesn't show it so far" : `couldn't be checked (${held.unread})`}. Reload your hosts page in a moment: it shows whether this browser can open your machines.` };
}

/** The Allow screen (B3): the site by its origin, the fleet, the key's fingerprint and when the binding ends; a click,
 * and a fresh sign-in when it has run out. Nothing is signed before the click. */
async function allowScreen(s: Session, f: Fleet, site: string, opener: Window, key: string, request: string) {
  const c = fleetCore();
  const reply = (m: Record<string, unknown>) => opener.postMessage(m, site);
  clear();
  let shown: string;
  try { const raw = c.unb64(key, 32); c.checkPublicKey(raw); c.unb64(request, 32); shown = c.showFingerprint(await c.sha256(raw)); }
  catch { say("The hosts page sent a key that isn't valid: nothing was bound."); reply({ type: "sagebrush.bind.refused", reason: "bad_key" }); return; }
  app.append(el("h2", "Let Sagebrush open your machines"));
  app.append(el("p", `${site} asks to open the machines of your fleet from this browser: their notebooks, files and terminals.`));
  app.append(el("p", "Fleet: " + f.fleet));
  app.append(el("p", "Key fingerprint: " + shown, "fingerprint"));
  // (the end shown is the end signed: the binding is made at the time shown (the Codex review, #3))
  let shownAt = Date.now();
  // (a sign-in since the end was shown: told by the service's own reauth_ms changing, never by comparing the service's
  //  clock with this browser's, which may differ by minutes (the Codex review's final round))
  let shownReauth = s.reauth_ms;
  const until = el("p", "Until: " + new Date(shownAt + BIND_LIFE_MS).toLocaleString());
  until.dataset.end = String(shownAt + BIND_LIFE_MS);
  app.append(until);
  app.append(el("p", "Compare the fingerprint with the one your hosts page shows. Allow only if they are the same."));
  // (a fresh sign-in in a tab of its own: this window keeps the request and its opener, and Allow reads the session
  //  again at the click (the Codex review, #1, #2))
  const reauth = el("p", "Allowing needs a recent sign-in. ");
  const a = el("a", "Sign in again (in a new tab), then click Allow");
  a.href = "/auth/login?return=%2Ffleet%2F&reauth=1";
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  reauth.append(a);
  reauth.hidden = fresh(s);
  const allow = el("button", "Allow"), deny = el("button", "Don't allow");
  app.append(reauth, allow, deny);
  deny.onclick = () => { reply({ type: "sagebrush.bind.refused", reason: "declined" }); say("Not allowed."); allow.disabled = deny.disabled = true; };
  allow.onclick = async () => {
    allow.disabled = deny.disabled = true;
    try {
      const now = await session();
      if (!now || now.account !== s.account) throw new Error("you're no longer signed in with this account");
      if (!fresh(now)) { reauth.hidden = false; say("Sign in again first, then click Allow."); allow.disabled = deny.disabled = false; return; }
      s = now;
      // (more than a minute since the end was shown, or a sign-in since: the end is shown anew before anything is signed)
      if (Date.now() - shownAt > 60_000 || s.reauth_ms !== shownReauth) {
        shownAt = Date.now();
        shownReauth = s.reauth_ms;
        until.textContent = "Until: " + new Date(shownAt + BIND_LIFE_MS).toLocaleString();
        until.dataset.end = String(shownAt + BIND_LIFE_MS);
        say("The end time was updated. Check it, then click Allow again.");
        allow.disabled = deny.disabled = false;
        return;
      }
      say("Checking your fleet…");
      const synced = await syncChain(f);
      // (this device's id in the chain, by its own key; its newest live binding is the one a rebind supersedes)
      const mine = await deviceKey(f.fleet);
      if (!mine) throw new Error("this browser has no key for the fleet");
      const device = [...synced.state.devices].find(([, d]) => d.removed === null && d.raw.length === 32 && d.raw.every((b, i) => b === mine.publicRaw[i]))?.[0];
      if (!device) throw new Error("this browser isn't a device of the fleet");
      const live = [...synced.state.bindings].filter(([, b]) => b.device === device && b.seq_ended === null && b.not_after_ms > Date.now()).sort((x, y) => y[1].seq_added - x[1].seq_added)[0]?.[0];
      const made = await bindBrowserKey(f.fleet, { key, request }, { aud: f.aud, authTimeMs: s.reauth_ms as number, now: shownAt, ...(live ? { supersedes: live } : {}) });
      const sent = await sendBinding(s, f, made);
      // ("failed" tells the site nothing certain: it reads the chain itself)
      if (!sent.taken) { say(sent.text); reply({ type: "sagebrush.bind.refused", reason: "failed" }); return; }
      reply({ type: "sagebrush.bind.done", fleet: f.fleet, binding: made.binding, not_after_ms: made.notAfterMs });
      say(sent.text);
    } catch (e) {
      say(`Not allowed: ${msg(e)}`);
      reply({ type: "sagebrush.bind.refused", reason: "failed" });
    }
  };
}

/** #bind, not signed in: sign in in a new tab, then Continue here (this window keeps the request's opener). */
function bindSignIn() {
  clear();
  signin.hidden = true;
  say("Not signed in.");
  app.append(el("h2", "Let Sagebrush open your machines"));
  const p = el("p", "First sign in to Sagebrush keys. ");
  const a = el("a", "Sign in (opens a new tab)");
  a.href = "/auth/login?return=%2Ffleet%2F";
  a.target = "_blank";
  a.rel = "noopener noreferrer";
  p.append(a);
  const go = el("button", "I've signed in: continue");
  app.append(p, el("p", "Then come back to this window and click:"), go);
  go.onclick = async () => {
    go.disabled = true;
    say("Loading…");
    await main();
    // (still on this screen: the session or the fleet couldn't be read (main said why); Continue works again, in this
    //  same window, once Sagebrush answers (Codex #7869, round 1))
    if (go.isConnected) go.disabled = false;
  };
}

async function main() {
  try {
    const s = await session();
    if (!s) {
      // (opened as #bind by the hosts page and not signed in here: the sign-in goes in a tab of its own, so this window
      //  keeps its #bind and its opener (a sign-in in this window would lose both, and the hosts page would see it
      //  close); Continue reads the session again in place)
      if (location.hash === "#bind" && window.opener) { bindSignIn(); return; }
      say("Not signed in.");
      signin.hidden = false;
      clear();
      return;
    }
    signin.hidden = true;
    say("Signed in.");
    const f = await getJson<Fleet>("/api/fleet/v1/fleet");
    if (f.status === 404) {
      // (a fleet this browser began and the server never took: the reset is offered first)
      const here = await fleetsHere();
      if (here.length) { await unfinishedScreen(here); return; }
      // (the audience is this signer's own, exactly: no other host creates a fleet, the security review's (1))
      createScreen(s, AUDIENCE[location.hostname] ?? null);
      return;
    }
    if (f.status !== 200 || typeof f.body?.fleet !== "string") throw new Error(`the fleet couldn't be read (${f.status})`);
    const fl: Fleet = { fleet: f.body.fleet, aud: f.body.aud };
    if (!(await deviceKey(fl.fleet)) || !(await pin(fl.fleet))) {
      clear();
      app.append(el("p", "Your fleet exists, but this browser isn't one of its devices. Open this page in the browser you created the fleet in."));
      return;
    }
    // (the #bind mode, the only thing read from the URL: opened by the site's hosts page to bind its key)
    if (location.hash === "#bind") { bindMode(s, fl); return; }
    approveScreen(s, fl);
  } catch (e) {
    say(`This page couldn't reach Sagebrush: ${msg(e)}`);
  }
}

void main();
