// The Agents page's hosts (P1): pairing this browser with one of the person's hosts from the link the host shows in its
// own terminal or panel, and the hosts this browser is paired with (web/workspace/hostlink). Chats on hosts come in a
// later slice; until then the list is behind the "Agent hosts (preview)" switch (localStorage sb-hosts-preview = 1),
// while a pairing link always works.
//
// - The link's fields are in its fragment (never sent to a server); they are taken out of the address bar as soon as
//   this module runs, before anything else can read or report the URL.
// - Pairing is never automatic: the person confirms, told plainly that a pairing link comes only from the host's own
//   terminal or panel, never from a message.
import { knowOwner } from "../../workspace/account";
import { askNote } from "../../workspace/hostlink/loopback";
import { forgetHost, hostRecords, pairFromLink, type HostRecord } from "../../workspace/hostlink/hosts";
import { allowedRelay, ownRelay, pageRelays, readPairing, scrubbed, siteServesRelay, type Pairing } from "../../workspace/hostlink/pair-url";
import { HOSTS_FORGOTTEN, linkEpoch, ownerAsked, ownerLeft } from "../../workspace/hostlink/sign-out";
import { esc, toast } from "./dom";
import { hooks } from "./hooks";

declare const __SB_RELAYS__: string[] | undefined;
declare const __SB_RELAY_SELF_HOSTS__: string[] | undefined;
/** The relays this page may use: the origins this site's build names (the same exact origins as its policy's
 *  connect-src), and this page's own origin on the hosts the build names for that (DEV's: the site serves the hosted
 *  relay under /relay, and 'self' already admits it). */
export const RELAYS: readonly string[] = pageRelays(typeof __SB_RELAYS__ === "undefined" ? [] : __SB_RELAYS__,
  typeof __SB_RELAY_SELF_HOSTS__ === "undefined" ? [] : __SB_RELAY_SELF_HOSTS__, typeof location === "undefined" ? undefined : location);
/** RELAYS, and the site's own relay too when `relay` is that one and the site says it serves it (a self-hosted site's
 *  answer to the page: siteServesRelay). Asked when a relay is about to be used, so the link has long left the address
 *  bar; while the answer is on its way the person sees the pairing under way, and the code is only in this module. */
async function relaysFor(relay: string | undefined): Promise<readonly string[]> {
  const own = ownRelay(location);
  if (!own || relay !== own || allowedRelay(relay, RELAYS) || !(await siteServesRelay(location))) return RELAYS;
  return [...RELAYS, own];
}
/** The relay's admission: the account's sign-in token for it, when the site has one. TODO: nothing sets it yet, so a
 *  relay admits this page only by its session, on the relay's own origin (web/cloud/hostrelay/README.md, "Known gap"). */
export const hostLinkAuth: { token?: () => Promise<string | undefined> } = {};

const WARNING = "Only use a pairing link from your host's own terminal or panel. Never use one that someone sent you in a message, an email or a chat: whoever made that link would get your browser instead of you getting theirs.";

// (the link, read and taken out of the address bar at once)
const found = typeof location === "undefined" ? { none: true as const } : readPairing(location.href);
if (typeof location !== "undefined" && !("none" in found)) {
  try { history.replaceState(history.state, "", scrubbed(location.href)); } catch { /* (the code is single use and short-lived either way) */ }
}

const UNSURE = "This browser couldn't make sure whose hosts these are. Close this site's other tabs, then try again.";
const CHANGED = "Another tab of this site changed this browser's hosts just now, so nothing was paired. Try again.";

function dialog(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "arts-dlg sb-hosts-dlg";
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  return d;
}

function hostsList(d: HTMLDialogElement) {
  const box = d.querySelector(".sb-hosts-list") as HTMLElement | null;
  if (!box) return;
  const list = hostRecords();
  // (whose they are comes first: the last person here may have been somebody else)
  if (list.length) {
    const known = knowOwner();
    if (ownerAsked()) {
      box.textContent = "Looking…";
      void known.then((w) => { if (!d.isConnected) return; if (w === "unsure") box.textContent = UNSURE; else hostsList(d); });
      return;
    }
  }
  box.innerHTML = list.length
    ? list.map((h) => `<div class="arts-item" data-id="${esc(h.id)}"><span>🖥</span><span><b>${esc(h.name)}</b><br><small class="muted">${esc(h.relay ? `through ${h.relay}` : `on this computer, port ${h.port}`)}</small></span><button type="button" class="sb-forget">Forget</button></div>`).join("")
    : `<p class="muted">This browser isn't paired with any host yet.</p>`;
  for (const b of box.querySelectorAll<HTMLButtonElement>(".sb-forget")) {
    b.onclick = async () => {
      const id = (b.closest("[data-id]") as HTMLElement).dataset.id!;
      const h = list.find((x) => x.id === id) as HostRecord;
      b.disabled = true; b.textContent = "Forgetting…";
      // (a sign-out while the site is asked for its relays: that host went with the rest, and nothing is dialed after)
      const at = linkEpoch(), relays = await relaysFor(h.relay);
      if (linkEpoch() !== at) return;
      const r = await forgetHost(h, { relays, token: hostLinkAuth.token });
      hostsList(d);
      toast(r.removedAtHost ? `Forgot ${h.name}: it no longer accepts this browser.` : `Forgot ${h.name} here. ${r.blocked ? "Your browser is blocking this site from reaching apps on this device" : "It couldn't be reached"}, so remove this browser on the host too.`, 4000);
    };
  }
}

// (a sign-out, in this tab or another, forgot every host: an open Hosts list shows that)
if (typeof window !== "undefined") {
  window.addEventListener(HOSTS_FORGOTTEN, () => { for (const d of document.querySelectorAll<HTMLDialogElement>("dialog.sb-hosts-dlg")) hostsList(d); });
}

/** The hosts this browser is paired with, each with Forget. */
export function openHostsDialog() {
  const d = dialog();
  d.innerHTML = `<h3>Your hosts</h3><div class="arts-list sb-hosts-list"></div><p class="muted small">To add a host, run <code>sagebrush host</code> on it and open the pairing link it shows.</p><div class="row"><button type="button" class="sb-close">Close</button></div>`;
  (d.querySelector(".sb-close") as HTMLButtonElement).onclick = () => d.close();
  hostsList(d);
  d.showModal();
}

function askToPair(link: Pairing) {
  const d = dialog();
  // (until the code is sent, Cancel and Escape stop the pairing. After that the host may have paired this browser, so
  //  the dialog stays to say how it ended: a second Escape closes it all the same in Chrome, and it is shown again)
  const stop = new AbortController();
  let sent = false;
  // (stopped at the press itself: Chrome holds the dialog's close event back while the tab is hidden)
  d.addEventListener("cancel", (e) => { if (sent) e.preventDefault(); else stop.abort(); });
  d.addEventListener("close", () => { if (sent) { document.body.append(d); d.showModal(); } else stop.abort(); });
  const note = askNote(link);
  const via = link.relay ? `through the relay ${link.relay}` : `on this computer (port ${link.port})`;
  d.innerHTML = `<h3>Pair this browser with a host?</h3>
    <p>The link names a host reached ${esc(via)}.</p>
    <p class="sb-hosts-warn"><b>${esc(WARNING)}</b></p>${note && `
    <p class="sb-hosts-ask">${esc(note)}</p>`}
    <p class="muted small">Once paired, the host knows this browser by a key that stays in this browser and can't be copied out of it.</p>
    <p class="sb-hosts-msg" role="status"></p>
    <div class="row"><button type="button" class="sb-no">Cancel</button> <button type="button" class="sb-yes primary">Pair</button></div>`;
  const msg = d.querySelector(".sb-hosts-msg") as HTMLElement;
  const no = d.querySelector(".sb-no") as HTMLButtonElement;
  no.onclick = () => { stop.abort(); d.close(); };
  const yes = d.querySelector(".sb-yes") as HTMLButtonElement;
  // (a sign-out, in this tab or another, forgot this browser's hosts: the link goes with them, asked about or under way,
  //  so the next person here has nothing to press. Taken out here, not left to its close event: a tab in the background
  //  gets that only once it's looked at. A code already sent leaves nothing to wait for: the host's answer isn't kept)
  let dropped = false;
  const drop = () => { dropped = true; sent = false; stop.abort(); d.close(); d.remove(); toast("Sign out was chosen in this browser, so this pairing was stopped. To pair, open a new link from the host.", 5000); };
  // (the hosts of somebody who used this browser before are forgotten as the page learns who is signed in now: this link
  //  is that person's own, and Pair waits for it. Asked as the link is shown, so it's known whose link this is)
  void knowOwner();
  const forgotten = (e: Event) => { if ((e as CustomEvent).detail !== "other") drop(); };
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  d.addEventListener("close", () => { if (!d.isConnected || dropped) window.removeEventListener(HOSTS_FORGOTTEN, forgotten); });
  yes.onclick = async () => {
    yes.disabled = true; yes.textContent = "Pairing…"; msg.textContent = "";
    let r: Awaited<ReturnType<typeof pairFromLink>>;
    const whose = await knowOwner(true), settled = whose === "out" ? await ownerLeft() : whose !== "unsure";
    if (dropped || stop.signal.aborted) return;
    if (!settled) { msg.textContent = UNSURE; yes.disabled = false; yes.textContent = "Try again"; return; }
    // (as in Forget: stopped, or signed out, while the site is asked for its relays, and nothing is begun after)
    const at = linkEpoch(), relays = await relaysFor(link.relay);
    if (dropped || stop.signal.aborted) return;
    // (another tab let the last account's hosts go meanwhile (ownerLeft), no sign-out: whose they are is asked again)
    if (linkEpoch() !== at) { msg.textContent = CHANGED; yes.disabled = false; yes.textContent = "Try again"; return; }
    try { r = await pairFromLink(link, { relays, token: hostLinkAuth.token, name: browserName(), signal: stop.signal, onCode: () => { sent = true; no.disabled = true; } }); }
    catch (e) { r = { ok: false, message: String((e as Error)?.message ?? e).slice(0, 300) }; }
    finally { sent = false; no.disabled = false; }
    if (dropped || stop.signal.aborted) return;
    if (r.ok === false) { msg.textContent = r.message; yes.disabled = false; yes.textContent = "Try again"; return; }
    d.close();
    toast(`Paired with ${r.record.name}. The host's log shows this browser as ${r.fingerprint}.`, 5000);
  };
  d.showModal();
}

function refused(message: string) {
  const d = dialog();
  d.innerHTML = `<h3>This pairing link can't be used</h3><p>${esc(message)}</p><p class="muted small">${esc(WARNING)}</p><div class="row"><button type="button" class="sb-close">Close</button></div>`;
  (d.querySelector(".sb-close") as HTMLButtonElement).onclick = () => d.close();
  d.showModal();
}

/** A name the host lists this browser by (the person can tell their browsers apart in the host's device list). */
function browserName(): string {
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const b = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /Mac OS X/.test(ua) ? "macOS" : /Windows/.test(ua) ? "Windows" : /Android/.test(ua) ? "Android" : /iPhone|iPad/.test(ua) ? "iOS" : /Linux/.test(ua) ? "Linux" : "";
  return os ? `${b} on ${os}` : b;
}

const preview = () => { try { return localStorage.getItem("sb-hosts-preview") === "1"; } catch { return false; } };

// (the header's Hosts button, behind the preview switch; once)
hooks.headerRender.push(() => {
  if (!preview() || document.getElementById("sb-hosts-btn")) return;
  const at = document.querySelector(".top .top-actions") as HTMLElement | null;
  if (!at) return;
  const b = document.createElement("button");
  b.id = "sb-hosts-btn"; b.type = "button"; b.className = "ghost"; b.textContent = "Hosts";
  b.title = "The hosts this browser is paired with";
  b.onclick = openHostsDialog;
  at.append(b);
});

// (the link this page was opened with, once the page is up)
const show = (f: ReturnType<typeof readPairing>) => { if ("refused" in f) refused(f.refused); else if ("pairing" in f) askToPair(f.pairing); };
if (typeof document !== "undefined" && !("none" in found)) {
  // (a sign-out in another tab while this page was still loading: the link is dropped, as an open dialog's is)
  // (not somebody else's hosts forgotten as this person's page loads: the link stays theirs)
  let left = false;
  const leave = (e: Event) => { if ((e as CustomEvent).detail !== "other") left = true; };
  window.addEventListener(HOSTS_FORGOTTEN, leave);
  const up = () => { window.removeEventListener(HOSTS_FORGOTTEN, leave); if (!left) show(found); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", up, { once: true }); else queueMicrotask(up);
}
// (a pairing link opened in a tab already on this page changes only the fragment: no load, so it's read here, taken
//  out of the address bar at once the same way, and asked about)
if (typeof window !== "undefined") {
  window.addEventListener("hashchange", () => {
    const f = readPairing(location.href);
    if ("none" in f) return;
    try { history.replaceState(history.state, "", scrubbed(location.href)); } catch {}
    show(f);
  });
}
