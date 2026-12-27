// The Agents page's hosts (P1): pairing this browser with one of the person's hosts from the link the host shows in its
// own terminal or panel, and the hosts this browser is paired with (web/workspace/hostlink), each with its chats
// (host-chats.ts), and how to add one. The way in is shown where the site has the hosts' installer, once this browser has
// a host, or with localStorage sb-hosts-preview = 1; a pairing link always works.
//
// - The link's fields are in its fragment (never sent to a server); they are taken out of the address bar as soon as
//   this module runs, before anything else can read or report the URL.
// - Pairing is never automatic: the person confirms, told plainly that a pairing link comes only from the host's own
//   terminal or panel, never from a message.
import { browserName } from "../../workspace/browser-name";
import { signInUrl } from "../../share-client/upload";
import { knowOwner } from "../../workspace/account";
import { askNote } from "../../workspace/hostlink/loopback";
import { cantPair, forgetHost, hostRecords, HOSTS_CHANGED, pairFromLink, type HostRecord } from "../../workspace/hostlink/hosts";
import { allowedRelay, ownRelay, pageRelays, readPairing, scrubbed, siteServesRelay, type Pairing } from "../../workspace/hostlink/pair-url";
import { installLine } from "../../workspace/hostlink/install-line";
import { asYou } from "../../workspace/hostlink/deployment";
import { forgetKept, HOSTS_FORGOTTEN, HOSTS_KEY, hostsHidden, inDoubt, linkEpoch, ownerAsked, ownerLeft, ownerSettled, type Whose } from "../../workspace/hostlink/sign-out";
import { keepOnlyHosts } from "../../workspace/hostlink/chat-cache";
import { hostFiles } from "../../workspace/file-cache";
import { esc, toast } from "./dom";
import { hooks } from "./hooks";
import { commandLine, RELEASE, tokenRoom } from "./host-install";
import { setAlone } from "../../workspace/hostlink/account-local";
import { accountHosts, onAccountHosts } from "./host-follow";
import { UNTOLD, untold } from "./missing";
import { linkOf } from "./host-live";
import { justPaired, sayTogether } from "./global";
import { versionLine } from "./host-update";
import { chooseNext, uiNext } from "./ui-flag";
import { hostAgents } from "./state";
import { leftSaid } from "./kept-files";
import { icon } from "../../workspace/icons";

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
export async function relaysFor(relay: string | undefined): Promise<readonly string[]> {
  const own = ownRelay(location);
  if (!own || relay !== own || allowedRelay(relay, RELAYS) || !(await siteServesRelay(location))) return RELAYS;
  return [...RELAYS, own];
}
/** The relay's admission: the account's sign-in token for it, when the site has one. TODO: nothing sets it yet, so a
 *  relay admits this page only by its session, on the relay's own origin (web/cloud/hostrelay/README.md, "Known gap"). */
export const hostLinkAuth: { token?: () => Promise<string | undefined> } = {};

const WARNING = "Only add it if you got this link from your own host. A link from someone else would give them your browser.";

// (the link, read and taken out of the address bar at once)
const found = typeof location === "undefined" ? { none: true as const } : readPairing(location.href);
if (typeof location !== "undefined" && !("none" in found)) {
  try { history.replaceState(history.state, "", scrubbed(location.href)); } catch { /* (the code is single use and short-lived either way) */ }
}

/** How a host is reached, in the person's words; `asking`: before it's paired, when another site's address says nothing to
 *  them. */
export function reachedBy(h: { relay?: string; port?: number }): string {
  if (!h.relay) return `on this device, port ${h.port}`;
  const at = new URL(h.relay).host;
  return `through ${at === location.host ? "this site" : at}, encrypted end to end`;
}

/** What this browser kept of the chats of hosts it no longer lists goes: whether it's known to be gone. */
const keepListed = () => keepOnlyHosts(new Set(hostRecords().map((x) => x.id)));

const UNSURE = "This browser couldn't make sure whose hosts these are. Close this site's other tabs, then try again.";

function dialog(): HTMLDialogElement {
  const d = document.createElement("dialog");
  d.className = "arts-dlg sb-hosts-dlg";
  d.addEventListener("close", () => d.remove());
  document.body.append(d);
  return d;
}

const inAccount = (id: string) => !!accountHosts()?.list?.hosts.some((h) => h.id === id);
/** What forgetting a host means, as a question: of the account's, in every browser of the person's. */
export const forgetAsks = (h: HostRecord) => `Forget ${h.name} in ${inAccount(h.id) ? "all your browsers" : "this browser"}? Its chats and files stay on it; to reach it again, pair it with a new link from it.${leftSaid(h.id)}`;
/** What there is to say of a host and the person's other browsers, and what they can do about it. */
function aboutOthers(h: HostRecord): { text: string; keep?: true } | null {
  const F = accountHosts();
  if (!F) return null;
  if (F.alone().includes(h.id)) return { text: "Only in this browser: it was paired while you were signed out.", keep: true };
  if (F.left.includes(h.id)) return { text: FULL };
  if (F.otherKey.includes(h.id)) return { text: "Your other browsers know it by another key. If you installed it anew, forget it, then open a new link from it." };
  if (F.older.has(h.id)) return linkOf(h).refused ? null : { text: "It needs an update before your other browsers can use it." };
  const by = F.adder(h.id);
  return by ? { text: `Added in ${by}` } : null;
}
const APART = " Your other hosts may still work with it: turn that off in its window in another browser.";
const FULL = "Your account keeps 40 hosts. This one stays in this browser only. Forget one to keep it.";
// (said as it happens, once for each; once every module is here: this one and host-follow.ts need each other)
queueMicrotask(() => {
  const said = new Set<string>();
  onAccountHosts(() => { for (const id of accountHosts()?.left ?? []) if (!said.has(id)) { said.add(id); toast(FULL, 8000); } });
});

/** Told of a host forgotten by the person, once it is. */
export const onForgot = new Set<(h: HostRecord) => void>();
/** Forget a host, and say how it went. False, and nothing said, when a sign-out came meanwhile: that host went with the
 *  rest, and nothing is dialed after. */
export async function forget(h: HostRecord): Promise<boolean> {
  const at = linkEpoch(), relays = await relaysFor(h.relay);
  if (linkEpoch() !== at) return false;
  // (nor does it work with their other hosts any more: said while it's still known here)
  const apart = hostRecords().length < 2 || !uiNext() || (await sayTogether(h, false));
  if (linkEpoch() !== at) return false;
  if (inAccount(h.id)) {
    const reached = !!linkOf(h).client;
    await accountHosts()!.forget([h.id]);
    if (linkEpoch() !== at) return false;
    for (const f of onForgot) f(h);
    toast((reached ? `Forgot ${h.name}: it no longer accepts your browsers.` : `Forgot ${h.name} in your browsers. It couldn't be reached, so remove them on the host too.`) + (apart ? "" : APART), apart ? 4000 : 8000);
    return true;
  }
  const r = await forgetHost(h, { relays, token: hostLinkAuth.token });
  // (what this browser kept of its chats and its files too, whichever UI this is and whichever showed them)
  let gone = true;
  if (!hostRecords().some((x) => x.id === h.id)) { forgetKept(h.id); gone = await keepListed(); void hostFiles().keepOnly(new Set(hostRecords().map((x) => x.id))); }
  // (signed out, or somebody else's page by now: its name isn't for them)
  if (linkEpoch() !== at) return false;
  const said = r.removedAtHost ? `Forgot ${h.name}: it no longer accepts this browser.` : `Forgot ${h.name} here. ${r.blocked ? "Your browser is blocking this site from reaching apps on this device" : "It couldn't be reached"}, so remove this browser on the host too.`;
  const more = `${gone ? "" : " The copies of its chats here go when the Agents page is next opened."}${apart ? "" : APART}`;
  toast(said + more, more ? 8000 : 4000);
  if (!hostRecords().some((x) => x.id === h.id)) for (const f of onForgot) f(h);
  return true;
}

/** A hosts window's way to say anew how a host is added. */
const addingTo = new WeakMap<HTMLDialogElement, () => void>();
const others = (h: HostRecord) => { const o = aboutOthers(h); return o ? `<br><small class="muted sb-host-others">${esc(o.text)}${o.keep ? ` <button type="button" class="sb-keep">Keep it in your account</button>` : ""}</small>` : ""; };
function hostsList(d: HTMLDialogElement) {
  const box = d.querySelector(".sb-hosts-list") as HTMLElement | null;
  if (!box) return;
  // (signed out: they're an account's, page/signed-out.ts)
  const hid = hostsHidden(), list = hid ? [] : hostRecords(), first = hid ? "hidden" : String(!list.length);
  // (what it's for, and the way to add one: said anew once there turn out to be none, or the last one is forgotten)
  if (d.dataset.first !== first) {
    d.dataset.first = first;
    (d.querySelector("h3") as HTMLElement).textContent = hid || list.length ? "Your hosts" : "Add a host";
    const what = d.querySelector(".sb-hosts-what") as HTMLElement;
    what.textContent = hid || list.length ? "" : "A host is your own Linux machine or Mac, where agents run."; what.hidden = !what.textContent;
    addingTo.get(d)?.();
  }
  if (hid) { box.replaceChildren(Object.assign(document.createElement("p"), { className: "muted", textContent: inDoubt() ? "Checking who is signed in here…" : "You are signed out. Sign in to see the hosts this browser is paired with." })); return; }
  // (whose they are comes first: the last person here may have been somebody else)
  if (list.length) {
    const known = knowOwner();
    if (ownerAsked()) {
      box.textContent = "Looking…";
      void known.then((w) => { if (!d.isConnected) return; if (w === "unsure" && hostRecords().length) box.textContent = UNSURE; else hostsList(d); });
      return;
    }
  }
  // (none here: there may be some that this browser hasn't been told of)
  if (!list.length && untold()) { box.replaceChildren(Object.assign(document.createElement("p"), { className: "sb-hosts-untold", textContent: UNTOLD })); return; }
  box.innerHTML = list.length
    ? list.map((h) => `<div class="arts-item" data-id="${esc(h.id)}"><span class="sb-host-ic"></span><span><b>${esc(h.name)}</b><br><small class="muted">${esc(reachedBy(h))}</small>${others(h)}</span><span class="sb-host-acts"><button type="button" class="sb-chats">${hostAgents ? "Open" : "Chats"}</button> <button type="button" class="sb-forget">Forget</button></span></div>`).join("")
    : "";
  for (const b of box.querySelectorAll<HTMLButtonElement>(".sb-keep")) b.onclick = () => { accountHosts()?.keep((b.closest("[data-id]") as HTMLElement).dataset.id!); hostsList(d); };
  // (each one's version, once it has said it: a host that isn't connected isn't dialed for that)
  for (const h of list) box.querySelector(`[data-id="${CSS.escape(h.id)}"] small`)?.after(versionLine(linkOf(h), d));
  for (const e of box.querySelectorAll(".sb-host-ic")) e.append(icon("computer"));
  // (a host's chats: a module of their own, loaded when first opened)
  for (const b of box.querySelectorAll<HTMLButtonElement>(".sb-chats")) {
    b.onclick = () => { const id = (b.closest("[data-id]") as HTMLElement).dataset.id!; d.close(); if (hostAgents) { hostAgents.panel(id); return; } void import("./host-chats").then((m) => m.openHostChats(id)); };
  }
  for (const b of box.querySelectorAll<HTMLButtonElement>(".sb-forget")) {
    b.onclick = async () => {
      const id = (b.closest("[data-id]") as HTMLElement).dataset.id!;
      const h = list.find((x) => x.id === id) as HostRecord;
      // (text typed in its files that isn't there yet would go too: asked first)
      if ((inAccount(h.id) || leftSaid(h.id)) && !confirm(forgetAsks(h))) return;
      b.disabled = true; b.textContent = "Forgetting…";
      if (await forget(h)) hostsList(d);
    };
  }
}

/** Another tab changed the hosts: those it forgot go from the list, the others' rows stay as they are (a Forget under
 *  way, the focus, a version line). One added there shows when the list is opened again, or at once if this one is empty. */
function dropGone(d: HTMLDialogElement) {
  const box = d.querySelector(".sb-hosts-list") as HTMLElement | null, here = new Set(hostRecords().map((h) => h.id));
  for (const row of box?.querySelectorAll<HTMLElement>("[data-id]") ?? []) if (!here.has(row.dataset.id!)) row.remove();
  // (being asked whose they are: drawn when that's answered)
  if (box && !box.querySelector("[data-id]") && !(here.size && ownerAsked())) hostsList(d);
}

// (a sign-out, in this tab or another, forgot every host: an open Hosts list shows that. And when another tab changed the
//  hosts: this tab may hear of its sign-out before its own view of the storage has it, and have drawn the old list)
if (typeof window !== "undefined") {
  const each = (f: (d: HTMLDialogElement) => void) => { for (const d of document.querySelectorAll<HTMLDialogElement>("dialog.sb-hosts-dlg")) f(d); };
  window.addEventListener(HOSTS_FORGOTTEN, () => each(hostsList));
  window.addEventListener("storage", (e) => { if (e.key === null || e.key === HOSTS_KEY) each(dropGone); });
}

/** The relay a host added here is to be reached through: the one on this page's own origin, where the build or the site
 *  says there is one, else the first the build names; undefined when this page has none. */
async function relayHere(): Promise<string | undefined> {
  const own = ownRelay(location);
  return own && (allowedRelay(own, RELAYS) || (await siteServesRelay(location))) ? own : RELAYS[0];
}
/** How to add one: the line that installs it there, as one of this page's; or, plainly, that it can't be done from here.
 *  What the site has to say first (its relay, the person's tokens) is waited for with "…", in the room that what is
 *  most likely to come takes: that is laid out at once, unseen, so the dialog doesn't grow under the person's hand.
 *  `stop`: the dialog closed, or this is asked anew: nothing more is shown, and a token goes. `left`: the person just
 *  signed out, so the site isn't asked for their tokens. */
async function howToAdd(box: HTMLElement, none: boolean, stop: AbortSignal, left = false) {
  const p = (cls: string, ...kids: (Node | string)[]) => { const e = document.createElement("p"); e.className = cls; e.append(...kids); return e; };
  const tag = (name: string, text: string) => Object.assign(document.createElement(name), { textContent: text });
  const own = ownRelay(location);
  // (hosts are paired browser by browser: in another one of the person's, nothing has to be installed again)
  const already = () => { const d = document.createElement("details"); d.className = "sb-hosts-already"; d.append(tag("summary", "Already added it elsewhere?"), p("", ...(accountHosts() ? ["It comes here by itself once Sagebrush is open in the browser that has it. Else run "] : ["Run "]), tag("code", "~/.sagebrush-host/bin/current pair"), " on it, and open the link in this browser.")); return d; };
  const parts = (relay: string | undefined, t: { make: HTMLElement; list: HTMLElement } | null) => !RELEASE
    ? [p("", "Hosts can't be added from this site yet: it doesn't offer their installer."), already(), ...(t ? [t.make, t.list] : [])]
    // (before the line: what a host installed by it lets its agents do)
    : [p("sb-hosts-reach", ...asYou("on it").flatMap((x, i) => (i ? [tag("br", ""), x] : [x]))), p("", tag("b", none ? "Run this in a terminal there:" : "To add another, run this in a terminal there:")), commandLine(installLine(RELEASE, { site: location.origin, relay, askToken: !!t })), ...(t ? [t.make] : []),
      p("muted small", relay
        ? `Then open the pairing link it shows in this browser.${t ? "" : " Put your relay token in SB_RELAY_TOKEN there first."}`
        : "Then open the pairing link it shows, in a browser on that same machine."), already(), ...(t ? [t.list] : [])];
  const room = document.createElement("div");
  room.className = "sb-hosts-room";
  room.inert = true;
  room.append(...parts(own ?? RELAYS[0], own ? tokenRoom() : null));
  box.replaceChildren(p("sb-hosts-wait muted", "…"), room);

  const relay = await relayHere();
  if (stop.aborted) return;
  // (a relay token of the person's, for this site's own relay: made here, where an account may use it)
  const got = !relay || relay !== own ? null : left ? "out" : await import("./relay-tokens").then((m) => m.relayTokens(!!RELEASE), () => null);
  if (got && typeof got === "object") { if (stop.aborted) got.close(); else stop.addEventListener("abort", got.close, { once: true }); }
  if (stop.aborted) return;
  // (never less than the room it had)
  box.style.minHeight = `${box.getBoundingClientRect().height}px`;
  // (a host over this site's relay would be refused at the end of its installation: said before, with no line to run)
  if (typeof got !== "string") { box.replaceChildren(...parts(relay, got)); return; }
  const why = got === "closed" ? p("", "Hosts over this site are not open to your account yet.")
    : p("sb-hosts-signin", RELEASE ? "Sign in to add a host. " : "Sign in to make a relay token for a host. ", Object.assign(tag("button", "Sign in"), { type: "button", className: "primary", onclick: () => location.assign(signInUrl(location.pathname + location.search)) }));
  box.replaceChildren(...(RELEASE ? [] : parts(relay, null)), why);
}

/** How to add a host, and the hosts this browser is paired with, each with Chats and Forget. */
export function openHostsDialog() {
  const d = dialog();
  d.innerHTML = `<h3></h3><p class="sb-hosts-what"></p><div class="arts-list sb-hosts-list"></div><div class="sb-hosts-add"></div><div class="row"><button type="button" class="sb-close">Close</button></div>`;
  (d.querySelector(".sb-close") as HTMLButtonElement).onclick = () => d.close();
  const off = onAccountHosts(() => { const now = list(); if (now !== was) { was = now; hostsList(d); } });
  const list = () => JSON.stringify([untold(), hostRecords().map((h) => [h.id, h.name, aboutOthers(h)])]);
  let was = list();
  d.addEventListener("close", off, { once: true });
  // (a sign-out, or somebody else signed in, in this tab or another: what's here was for the last person)
  let stop = new AbortController();
  let out = false;
  const how = (left = out) => { out = left; stop.abort(); stop = new AbortController(); void howToAdd(d.querySelector(".sb-hosts-add") as HTMLElement, !hostRecords().length, stop.signal, left); };
  addingTo.set(d, how);
  // (closed already: in a tab in the background the close event may come late, and nothing is asked for it)
  const forgotten = (e: Event) => { if (d.open) how((e as CustomEvent).detail !== "other"); else stop.abort(); };
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  d.addEventListener("close", () => { window.removeEventListener(HOSTS_FORGOTTEN, forgotten); stop.abort(); }, { once: true });
  hostsList(d);
  d.showModal();
  (d.querySelector(".sb-close") as HTMLButtonElement).focus({ preventScroll: true });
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
  d.innerHTML = `<h3></h3>
    <p class="sb-hosts-which"></p>
    <p class="sb-hosts-warn"><b>${esc(WARNING)}</b></p>${note && `
    <p class="sb-hosts-ask">${esc(note)}</p>`}
    <p class="sb-hosts-msg" role="status"></p>
    <div class="row"><button type="button" class="sb-no">Cancel</button> <button type="button" class="sb-yes primary">Add</button></div>`;
  d.querySelector("h3")!.id = "sb-pair-t";
  d.setAttribute("aria-labelledby", "sb-pair-t");
  // (its name is this browser's own, for the host with this very key, never the link's to say: any other is asked about in
  //  full. Only once it's known whose the hosts here are. How it's reached is in sight if that's through another site)
  const by = `It's reached ${reachedBy(link)}.`, elsewhere = !!link.relay && new URL(link.relay).host !== location.host;
  const which = d.querySelector(".sb-hosts-which") as HTMLElement, warn = d.querySelector(".sb-hosts-warn") as HTMLElement;
  const name = (first = false) => {
    const known = ownerSettled() && !hostsHidden() ? hostRecords().find((x) => x.id === link.host && x.key === link.key)?.name : undefined;
    (d.querySelector("h3") as HTMLElement).textContent = known ? `Add ${known} again?` : "Add this host?";
    which.textContent = `${known ? "It's here already. Add it again if it can't connect." : "You'll see its name once it's added."}${elsewhere ? ` ${by}` : ""}`;
    if (!elsewhere) which.title = by;
    // (once shown it stays: the buttons don't move under the pointer)
    warn.hidden = !!known && (first || !!warn.hidden);
  };
  name(true);
  const msg = d.querySelector(".sb-hosts-msg") as HTMLElement;
  const no = d.querySelector(".sb-no") as HTMLButtonElement;
  no.onclick = () => { stop.abort(); d.close(); };
  const yes = d.querySelector(".sb-yes") as HTMLButtonElement;
  // (a sign-out, in this tab or another, forgot this browser's hosts: the link goes with them, asked about or under way,
  //  so the next person here has nothing to press. Taken out here, not left to its close event: a tab in the background
  //  gets that only once it's looked at. A code already sent leaves nothing to wait for: the host's answer isn't kept)
  let dropped = false;
  // (ended already: in a tab in the background the close event may come late, after this)
  const drop = () => { if (!d.open && !sent) return; dropped = true; sent = false; stop.abort(); d.close(); d.remove(); toast("Sign out was chosen in this browser, so this pairing was stopped. To pair, open a new link from the host.", 5000); };
  // (the hosts of somebody who used this browser before are forgotten as the page learns who is signed in now: this link
  //  is that person's own, and Pair waits for it. Asked as the link is shown, so it's known whose link this is)
  // (a link through this site's own relay, which lets in only who is signed in here: said, with the way to sign in, as the
  //  link is shown and again if Pair is pressed all the same. In a tab of its own, as this link is in no address bar any
  //  more, and never in the address the sign-in returns to.
  //  Not for one that couldn't pair signed in either: Pair says why)
  const ours = !!link.relay && link.relay === ownRelay(location) && !hostLinkAuth.token;
  const signedOut = (whose: Whose) => whose === "out" && ours && !cantPair(link);
  let advice = false;
  const saySignIn = () => {
    const a = Object.assign(document.createElement("a"), { href: signInUrl(location.pathname + location.search), target: "_blank", rel: "noopener", textContent: "Sign in" });
    msg.replaceChildren("You're not signed in here, and this host is reached through this site. ", a, " (it opens a new tab), then come back to this one to add it.");
    advice = true;
  };
  // (asked anew for such a link, as the page may have been open for long, and as the person comes back from signing in)
  const ask = () => void knowOwner(ours).then((whose) => {
    name();
    if (!d.open || yes.disabled) return;
    if (signedOut(whose)) { if (!msg.textContent) saySignIn(); }
    else if (advice && whose === "in") { advice = false; msg.textContent = ""; yes.textContent = "Add"; }
  });
  ask();
  const again = () => { if (advice && !yes.disabled && document.visibilityState === "visible") ask(); };
  addEventListener("focus", again); document.addEventListener("visibilitychange", again);
  d.addEventListener("close", () => { if (!d.isConnected || dropped) { removeEventListener("focus", again); document.removeEventListener("visibilitychange", again); } });
  // (somebody else is signed in: the last person's name for it goes at once)
  const forgotten = (e: Event) => { if ((e as CustomEvent).detail !== "other") drop(); else name(); };
  window.addEventListener(HOSTS_FORGOTTEN, forgotten);
  d.addEventListener("close", () => { if (!d.isConnected || dropped) window.removeEventListener(HOSTS_FORGOTTEN, forgotten); });
  yes.onclick = async () => {
    yes.disabled = true; yes.textContent = "Adding…"; msg.textContent = ""; advice = false;
    const unread = !!warn.hidden;
    let r: Awaited<ReturnType<typeof pairFromLink>>;
    let relays: readonly string[] | null = null, out = false;
    // (another tab said who is signed in while the site was asked for its relays, and the link is still this person's:
    //  asked again whose it is, a few times)
    for (let i = 0; i < 3 && !relays; i++) {
      const whose = await knowOwner(true);
      if (dropped || stop.signal.aborted) return;
      if (signedOut(whose)) { saySignIn(); yes.disabled = false; yes.textContent = "Try again"; return; }
      if (whose === "out" && hostsHidden()) { msg.textContent = "You are signed out, and this browser is paired with an account's hosts. Sign in first, or remove their chats from this browser (at the top of the page). Then open the link again."; yes.disabled = false; yes.textContent = "Try again"; return; }
      // (the site has named another account once, and not said more: it isn't certain whose this would be)
      if (whose === "none" && inDoubt()) { msg.textContent = "The site gave no clear answer about who is signed in here. Try again in a moment."; yes.disabled = false; yes.textContent = "Try again"; return; }
      out = whose === "out";
      const settled = whose === "out" ? await ownerLeft() : whose !== "unsure";
      if (dropped || stop.signal.aborted) return;
      if (!settled) break;
      // (as in Forget: stopped, or signed out, meanwhile, and nothing is begun after)
      const at = linkEpoch(), found = await relaysFor(link.relay);
      if (dropped || stop.signal.aborted) return;
      if (linkEpoch() === at) relays = found;
    }
    if (!relays) { msg.textContent = UNSURE; yes.disabled = false; yes.textContent = "Try again"; return; }
    name();
    // (the warning came into sight only since the press: it's read first, then pressed again)
    if (unread && !warn.hidden) { yes.disabled = false; yes.textContent = "Add"; return; }
    try { r = await pairFromLink(link, { relays, token: hostLinkAuth.token, name: browserName(), signal: stop.signal, onCode: () => { sent = true; no.disabled = true; } }); }
    catch (e) { r = { ok: false, message: String((e as Error)?.message ?? e).slice(0, 300) }; }
    finally { sent = false; no.disabled = false; }
    if (dropped || stop.signal.aborted) return;
    if (r.ok === false) { msg.textContent = r.message; yes.disabled = false; yes.textContent = "Try again"; return; }
    // (nobody's in particular: it joins the account of whoever signs in here only at their word)
    setAlone(r.record, out);
    d.close();
    justPaired(r.record);
    if (!uiNext() && !preview()) return pairedInClassic(r.record.name);
    toast(`Paired with ${r.record.name}.`, 2500);
    // (the next UI: on to a new chat there, under the host's own heading)
    hostAgents?.create(r.record.id);
  };
  d.showModal();
}

/** Paired in a tab that has the classic page, which shows no host: the next UI from the next load on, and now in a tab of
 *  its own. This one stays, with all that's open and running in it. */
function pairedInClassic(host: string) {
  chooseNext();
  const d = dialog();
  d.setAttribute("aria-labelledby", "sb-paired-t");
  const h = Object.assign(document.createElement("h3"), { id: "sb-paired-t", textContent: `Paired with ${host}` });
  const p = Object.assign(document.createElement("p"), { textContent: "Hosts are in the new Agents page. This tab stays as it is until you load it again." });
  const button = (className: string, textContent: string, onclick: () => void) => Object.assign(document.createElement("button"), { type: "button", className, textContent, onclick });
  const stay = button("sb-stay", "Stay here", () => d.close());
  const next = button("sb-next primary", "Open the new page", () => { d.close(); window.open(`${location.pathname}?ui=next`, "_blank", "noopener"); });
  next.autofocus = true;
  const row = Object.assign(document.createElement("div"), { className: "row" });
  row.append(stay, " ", next);
  d.append(h, p, row);
  // (the hosts here forgotten, by a sign-out in any tab or for somebody else signed in: the name goes at once, not left to
  //  a close event, which a tab in the background gets late)
  const gone = () => { window.removeEventListener(HOSTS_FORGOTTEN, gone); d.close(); d.remove(); };
  window.addEventListener(HOSTS_FORGOTTEN, gone);
  d.addEventListener("close", () => window.removeEventListener(HOSTS_FORGOTTEN, gone));
  d.showModal();
}

/** A host's pairing link the person pasted somewhere else: asked about as if it had been opened, `first` done before.
 *  False when it isn't one. */
export function pairPasted(text: string, first: () => void): boolean {
  const f = readPairing(text.trim());
  // (a ?pair= link without a host in it is an agent's own)
  if ("none" in f || !/[?#&]host=/.test(text)) return false;
  first();
  show(f);
  return true;
}

function refused(message: string) {
  const d = dialog();
  d.innerHTML = `<h3>This pairing link can't be used</h3><p>${esc(message)}</p><div class="row"><button type="button" class="sb-close">Close</button></div>`;
  (d.querySelector(".sb-close") as HTMLButtonElement).onclick = () => d.close();
  d.showModal();
}

/** Whether this page offers a way to its hosts, and to add one (below): where the site has their installer (host-install.ts
 *  RELEASE), or this browser is paired with one. */
export const hostsOffered = () => preview() || (uiNext() && (!!RELEASE || !!hostRecords().length));
const preview = () => { try { return localStorage.getItem("sb-hosts-preview") === "1"; } catch { return false; } };

// (the way in, behind the preview switch, each once. The next UI: "+ Host" beside the Files heading, where a host's files
//  then are, and "Add a host" among Home's buttons where the page has a Home; the classic UI: Hosts in the header)
function entry(id: string, at: Element | null, text: string, title: string, cls = "") {
  const there = document.getElementById(id) as HTMLButtonElement | null;
  if (!at || there?.onclick) return;
  const b = there ?? document.createElement("button");
  b.id = id; b.type = "button"; b.className = cls; b.textContent = text; b.title = title;
  b.onclick = openHostsDialog;
  // (Home's is in the page's markup, first-paint.js: it holds its place from the start)
  if (there) b.hidden = false; else at.append(b);
}
const ways = () => {
  // (a chat with no agent of the person's: the way to one, in the header's popover)
  const row = document.querySelector("#who-info .who-connect");
  if (row && hostsOffered() && !row.querySelector(".who-host")) {
    const way = (text: string, go: () => void) => {
      const b = Object.assign(document.createElement("button"), { type: "button", className: "who-host", textContent: text });
      b.onclick = () => { (document.getElementById("who-info") as HTMLElement).hidden = true; document.getElementById("who")?.setAttribute("aria-expanded", "false"); document.getElementById("who")?.focus(); go(); };
      row.append(b, " ");
    };
    // (the ones there are first: a chat of this browser's can't move to one)
    const rest = [...row.childNodes];
    for (const h of hostAgents?.ours() ?? []) way(`New chat on ${h.name}`, () => hostAgents?.create(h.id));
    way("Add a host…", openHostsDialog);
    row.append(...rest);
  }
  // (Home's is in the page's markup, shown by first-paint.js already: it holds its place from the start)
  const home = document.getElementById("sb-hosts-home") as HTMLButtonElement | null;
  if (home) { home.hidden = !uiNext() || !hostsOffered(); home.onclick = openHostsDialog; }
  // (in the next UI, also once a host is paired (its link works without the switch): it's shown, so it can be managed)
  if (!hostsOffered()) return;
  if (!uiNext()) return entry("sb-hosts-btn", document.querySelector(".top .top-actions"), "Hosts", "The hosts this browser is paired with", "ghost");
  entry("sb-hosts-btn", document.querySelector("#side-files .sec-hrow"), "+ Host", "Add a host, and the ones you have", "sb-hosts-plus");
};
hooks.headerRender.push(ways);
// (a first host that comes from the account's list, with nothing done here)
if (typeof window !== "undefined") window.addEventListener(HOSTS_CHANGED, ways);

// (copies that couldn't be deleted as their host was forgotten go at the page's next start: here in the classic UI, by
//  host-agents.ts in the next one, which reads them)
if (typeof document !== "undefined" && !uiNext()) void keepListed();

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
