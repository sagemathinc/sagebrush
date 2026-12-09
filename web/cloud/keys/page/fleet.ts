// The signer origin's page (the Dec 12 GPU path, piece 7): where this browser's fleet key is made and used, at
// https://keys(-dev).sagebrush.space/fleet/, an origin of its own, so no other page shares its storage or script.
//   - Not signed in to the signer: the sign-in link.
//   - No fleet yet: "Create my fleet" (createFleet: this browser's device key, the genesis and the recovery code), then
//     POST /api/fleet/v1/chain, and the recovery code shown once the server has the fleet.
//   - A fleet this browser holds a key for: "Pair a machine": the code typed, POST /pairings/lookup, the host's name and
//     its fingerprint (recomputed here from its keys) beside "compare with the GPU card", and only on the click,
//     approveHostPair (which checks the lookup again itself), then POST /pairings/approve.
// Every signed write needs a sign-in under fresh_ms (GET /api/fleet/v1/session): the page names that session in the
// x-fleet-expect-* headers, and offers a fresh sign-in when it has run out.
//   - Everything shown is set as text (textContent); the CSP requires Trusted Types, so an HTML sink would throw.
//   - It reads nothing from its URL, and talks only to its own origin (connect-src 'self').
import { advancePinOnChain, approveHostPair, createFleet, deviceKey, pin, type PairLookup } from "../../../workspace/fleet-device.ts";
import { fleetCore } from "../../../workspace/fleet/install.ts";

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const status = $("status"), signin = $("signin"), app = $("app");

type Session = { account: string; reauth_ms: number | null; now_ms: number; fresh_ms: number };
type Fleet = { fleet: string; aud: string };

const say = (text: string) => { status.textContent = text; };
const el = <K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = ""): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (text) e.textContent = text;
  if (cls) e.className = cls;
  return e;
};
const clear = () => { while (app.firstChild) app.firstChild.remove(); };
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

function reauthLink(why: string) {
  const p = el("p", why + " ");
  const a = el("a", "Sign in again");
  a.href = "/auth/login?return=%2Ffleet%2F&reauth=1";
  p.append(a);
  return p;
}

/** The fleet's chain from the server, verified from genesis; this device's pin moved to its head (a fork is refused,
 * and marks the fleet forked here: fleet-device.ts advancePinOnChain). */
async function syncChain(f: Fleet): Promise<{ seq: number; hash: string }> {
  const c = fleetCore();
  const hashes: string[] = [];
  let state: { seq: number; head: string } | null = null;
  for (let after = -1; ;) {
    const r = await fetch(`/api/fleet/v1/chain${after >= 0 ? `?after=${after}` : ""}`, { credentials: "same-origin", cache: "no-store" });
    if (!r.ok) throw new Error(`the fleet's chain couldn't be read (${r.status})`);
    // (core parseChainPage: the page's form checked, each entry's bytes, still unverified: verified here, from genesis)
    const page = c.parseChainPage(new Uint8Array(await r.arrayBuffer()), after) as { entries: Uint8Array[]; head: number };
    for (const entry of page.entries) {
      state = (await c.applyChainEntry(state, entry, { aud: f.aud, fleet: f.fleet })).state as { seq: number; head: string };
      hashes[state.seq] = state.head;
    }
    after = state ? state.seq : -1;
    if (!page.entries.length || after >= page.head) break;
  }
  if (!state) throw new Error("the fleet's chain is empty");
  await advancePinOnChain(f.fleet, hashes, { seq: state.seq, hash: state.head });
  return { seq: state.seq, hash: state.head };
}

// ---- create

function createScreen(s: Session, aud: string) {
  clear();
  app.append(el("h2", "Create your fleet"));
  app.append(el("p", "Your fleet is the set of machines you can open from Sagebrush. Creating it makes a key in this browser that never leaves it, and a recovery code for you to keep."));
  if (!fresh(s)) { app.append(reauthLink("Creating a fleet needs a recent sign-in.")); return; }
  const label = el("label", "This browser's name ");
  const name = el("input");
  name.value = "This browser";
  name.maxLength = 64;
  label.append(name);
  const go = el("button", "Create my fleet");
  app.append(label, go);
  go.onclick = async () => {
    go.disabled = true;
    try {
      const fleet = fleetCore().newId() as string;
      say("Creating your fleet…");
      const made = await createFleet(fleet, { aud, authTimeMs: s.reauth_ms as number, name: name.value });
      if (await sendGenesis(s, { fleet, aud }, made.entry)) showRecovery(made.recoveryCode);
      else go.disabled = false;
    } catch (e) {
      say(`Not created: ${msg(e)}`);
      go.disabled = false;
    }
  };
}

/** POST the genesis. On a conflict (the fleet already has a chain), the server's own chain is verified from genesis
 * against this device's pin (the security review's (1b)): only if its seq 0 is this device's genesis is the fleet ours;
 * otherwise the person is told and offered nothing automatic (a reset is theirs to choose). */
async function sendGenesis(s: Session, f: Fleet, entry: Uint8Array): Promise<boolean> {
  const r = await post("/api/fleet/v1/chain", s, new Uint8Array(entry));
  if (r.status === 200) return true;
  if (r.status === 409) {
    try {
      await syncChain(f);
      return true;
    } catch {
      say("Not created: the server holds another fleet under this id. Reset this browser's key for it, then try again.");
      return false;
    }
  }
  say(`Not created: the server refused the fleet (${r.error ?? r.status}).`);
  return false;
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
  done.onclick = () => { void main(); };
}

// ---- approve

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
  app.append(label, find, found);
  find.onclick = async () => {
    find.disabled = true;
    while (found.firstChild) found.firstChild.remove();
    try {
      // (the code in the POST body only, never in a URL)
      const r = await fetch("/api/fleet/v1/pairings/lookup", { method: "POST", credentials: "same-origin", cache: "no-store", headers: { "content-type": "application/json" }, body: JSON.stringify({ code: input.value }) });
      if (r.status === 404) { say("No machine is waiting for that code. Check it, or start the pairing again on the machine."); return; }
      if (!r.ok) { say(`The lookup failed (${r.status}).`); return; }
      await showHost(s, f, (await r.json()) as PairLookup, found);
    } catch (e) {
      say(`The lookup failed: ${msg(e)}`);
    } finally { find.disabled = false; }
  };
}

/** The waiting host: its name and its fingerprint recomputed from its keys, beside "compare with the GPU card", then
 * the Approve button. Nothing is signed before the click; approveHostPair checks the lookup again itself. */
async function showHost(s: Session, f: Fleet, lookup: PairLookup, into: HTMLElement) {
  const c = fleetCore();
  let full: Uint8Array;
  try { full = await c.hostFingerprint(lookup.host, c.unb64(lookup.sign_key, 32), c.unb64(lookup.enc_key, 32)); } catch { say("That machine's keys aren't valid: not approved."); return; }
  if (c.b64(full) !== lookup.fingerprint) { say("That machine's fingerprint doesn't match its keys: not approved."); return; }
  into.append(el("p", "Machine: " + String(lookup.name)));
  into.append(el("p", "Fingerprint: " + c.showFingerprint(full), "fingerprint"));
  into.append(el("p", "Compare this fingerprint with the one on the GPU card. Approve only if they are the same."));
  if (!fresh(s)) { into.append(reauthLink("Approving needs a recent sign-in.")); return; }
  const ok = el("button", "Approve this machine");
  into.append(ok);
  ok.onclick = async () => {
    ok.disabled = true;
    try {
      say("Checking your fleet…");
      await syncChain(f);
      const a = await approveHostPair(f.fleet, lookup, { aud: f.aud, authTimeMs: s.reauth_ms as number });
      const td = new TextDecoder();
      const r = await post("/api/fleet/v1/pairings/approve", s, JSON.stringify({ pairing: lookup.pairing, approval: td.decode(a.approval), cert: td.decode(a.cert) }));
      if (r.status === 200) say(`Approved: ${a.name} is now one of your machines.`);
      else { say(`Not approved: the server refused (${r.error ?? r.status}).`); ok.disabled = false; }
    } catch (e) {
      say(`Not approved: ${msg(e)}`);
      ok.disabled = false;
    }
  };
}

async function main() {
  try {
    const s = await session();
    if (!s) {
      say("Not signed in.");
      signin.hidden = false;
      clear();
      return;
    }
    signin.hidden = true;
    say("Signed in.");
    const f = await getJson<Fleet>("/api/fleet/v1/fleet");
    if (f.status === 404) {
      // (the audience is this signer's own: keys.sagebrush.space signs for PROD, any other (keys-dev) for DEV)
      createScreen(s, location.hostname === "keys.sagebrush.space" ? "https://sagebrush.space" : "https://dev.sagebrush.space");
      return;
    }
    if (f.status !== 200 || typeof f.body?.fleet !== "string") throw new Error(`the fleet couldn't be read (${f.status})`);
    const fl: Fleet = { fleet: f.body.fleet, aud: f.body.aud };
    if (!(await deviceKey(fl.fleet)) || !(await pin(fl.fleet))) {
      clear();
      app.append(el("p", "Your fleet exists, but this browser isn't one of its devices. Open this page in the browser you created the fleet in."));
      return;
    }
    approveScreen(s, fl);
  } catch (e) {
    say(`This page couldn't reach Sagebrush: ${msg(e)}`);
  }
}

void main();
