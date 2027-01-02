// The Agents page: desktop notifications, off until the person turns them on (in Settings, or on the line beside the first
// question). They tell of what waits for the person: a question, an approval, and a turn whose agent marked it high.
// - The browser shows them itself, from an open tab: nothing of them goes to a server, and there is no push service.
// - One of the tabs (whoever holds a lock) speaks for all: one notification, that of all that waits, with a number. What
//   was told once isn't told again (kept by its key in this browser). One that comes while a tab of this page is in front
//   counts as told.
// - It goes as what it says is answered, taken back or seen, also elsewhere: the computers' lists say so.
// - What it says may stand on a locked screen: never a text with a key in it, and with "Hide the text" no text at all.
// - At a sign-out, or as another account comes, the choice goes with the computers (hostlink/sign-out.ts): the next person
//   is asked anew.
import { hasCredential } from "../../../host/src/secrets";
import { inShort } from "../../workspace/hostlink/host-chats";
import { HOSTS_FORGOTTEN, linkEpoch, NOTICES_KEY, NOTICES_OFFERED, NOTICES_TOLD } from "../../workspace/hostlink/sign-out";
import { over } from "./left";

export type Waits = { /** the same in every tab, and for good */ key: string; chat: string; who: string; kind: "ask" | "may" | "turn"; text: string; /** since when */ at: number; /** the question's id */ q?: string };
export interface Source {
  /** each computer's, and whether it is connected and has said how it is now */
  hosts(): { id: string; sure: boolean; its: Waits[] }[];
  /** those of the chats that run in this tab */
  own(): Waits[];
  /** the chat in sight, if this tab is */
  shown(): string;
  open(chat: string, question?: string): void;
}
let S: Source | null = null;

export const NOTICES = {
  on: "Tell me on the desktop when an agent asks",
  hide: "Hide the text",
  hidden: "An agent asks you something",
  offered: "On",
  unanswered: "Your browser didn't allow it, so it stays off.",
  phone: "Not on phones or tablets.",
  none: "This browser can't show notifications.",
} as const;
const safari = () => /^((?!chrome|chromium|android).)*safari/i.test(navigator.userAgent);
const refused = () => `Your browser blocks notifications for this site. ${safari() ? "Allow them in Safari's settings, under Websites." : "Allow them at the icon left of the address."}`;

/** Whether this browser shows them from a page. (Android's has the name and refuses; an iPhone's has it only for an app
 *  on the home screen, and there too only by push.) */
const can = () => typeof Notification === "function" && !!navigator.locks && typeof BroadcastChannel === "function" && !touch();
const touch = () => /Android|iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
type Choice = { on?: true; hide?: true };
function choice(): Choice {
  try { const v = JSON.parse(localStorage.getItem(NOTICES_KEY) ?? "{}"); return { ...(v?.on === true ? { on: true } : {}), ...(v?.hide === true ? { hide: true } : {}) }; } catch { return {}; }
}
const isOn = () => can() && Notification.permission === "granted" && !!choice().on;
const heard = new Set<() => void>();
function choose(c: Choice): boolean {
  try { if (c.on || c.hide) localStorage.setItem(NOTICES_KEY, JSON.stringify(c)); else localStorage.removeItem(NOTICES_KEY); } catch { return false; }
  changed();
  return true;
}
function changed() { apply(); if (up.length) draw(false); for (const f of heard) f(); }
/** what the last press came to, while it isn't simply on or off */
let said = "";
/** Turned on, at the person's press alone: the browser asks them first, if it hasn't. */
async function turnOn(): Promise<void> {
  said = "";
  const epoch = linkEpoch();
  let p: NotificationPermission = "denied";
  try { p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission; } catch {}
  // (signed out, or another account came, while the browser asked: this press was the one's before)
  if (linkEpoch() !== epoch) { for (const f of heard) f(); return; }
  if (p === "granted") {
    // (what waits already is on the page before them)
    remember(all().map((x) => x.key));
    if (choose({ ...choice(), on: true })) return;
  }
  if (p !== "denied") said = NOTICES.unanswered;
  for (const f of heard) f();
}
function turnOff() { said = ""; const { on: _, ...c } = choice(); choose(c); }
/** For Settings: the two choices, and what there is to say of them now. */
export const noticeChoice = {
  can,
  now: isOn, set: (on: boolean) => { if (on) void turnOn(); else turnOff(); },
  hidden: () => !!choice().hide, hide: (on: boolean) => { const { hide: _, ...c } = choice(); choose(on ? { ...c, hide: true } : c); },
  says: () => (touch() ? NOTICES.phone : !can() ? NOTICES.none : Notification.permission === "denied" ? refused() : said),
  on: (f: () => void) => { heard.add(f); return () => void heard.delete(f); },
};

/** The line beside the first question there ever is in this browser, while it is open: `key`, that question's. */
let line: { key: string; el: HTMLElement } | null = null;
export function offer(key: string): HTMLElement | null {
  if (line) return line.key === key ? line.el : null;
  let was: string | null = "";
  try { was = localStorage.getItem(NOTICES_OFFERED); } catch {}
  if (!can() || Notification.permission === "denied" || (was === null ? choice().on : was !== key)) return null;
  try { localStorage.setItem(NOTICES_OFFERED, key); } catch { return null; }
  const el = document.createElement("div"), b = Object.assign(document.createElement("button"), { type: "button", className: "ask-tell", textContent: NOTICES.on }), x = Object.assign(document.createElement("button"), { type: "button", className: "ask-tell-no", textContent: "✕", title: "No, thanks" });
  el.className = "ask-desk";
  el.setAttribute("role", "status");
  x.setAttribute("aria-label", "No, thanks");
  b.onclick = () => { b.disabled = true; void turnOn().then(() => el.replaceChildren(isOn() ? NOTICES.offered : noticeChoice.says())); };
  x.onclick = () => { el.remove(); el.replaceChildren(); el.hidden = true; try { localStorage.setItem(NOTICES_OFFERED, "no"); } catch {} };
  el.append(b, x);
  line = { key, el };
  return el;
}

// ---- what waits, and what was told
/** the turns marked high that have ended since this page was loaded and nobody has looked at, by key */
const turns = new Map<string, Waits>();
/** …and what an agent said of its running turn, by turn */
const marks = new Map<string, { high: boolean; subject: string }>();
/** The computers' events: what an agent says of its turn, and the turn's end. */
export function heardEvent(event: unknown, who: (chat: string) => string | null) {
  const e = event as { method?: unknown; params?: any } | null, p = e?.params, chat = p?.conversation;
  if (typeof chat !== "string") return;
  // (the person wrote there, from wherever they are: they've seen it)
  if (e!.method === "chat.message" && p.author === "person") return void seenIn(chat);
  const ev = p.event, turn = p.turn_id;
  if (e!.method !== "turn.event" || typeof turn !== "string" || !ev || typeof ev !== "object") return;
  if (ev.type === "turn_meta") marks.set(turn, { high: typeof ev.priority === "string" ? ev.priority === "high" : !!marks.get(turn)?.high, subject: typeof ev.subject === "string" ? ev.subject : marks.get(turn)?.subject ?? "" });
  if (ev.type !== "turn_finished") return;
  const m = marks.get(turn), name = who(chat);
  marks.delete(turn);
  if (m?.high && name !== null && ev.outcome === "completed") { turns.set(`${chat}/t${turn}`, { key: `${chat}/t${turn}`, chat, who: name, kind: "turn", text: m.subject, at: Date.now() }); look(); }
}
/** A chat was looked at, or is gone from this page: its turns need nobody any more. */
export function seenIn(chat: string) { drop([...turns.values()].filter((x) => x.chat === chat).map((x) => x.key)); }
/** The computer of these chats let this browser go: their turns that this tab knows of are told of no more, in no tab. By their
 *  keys: another tab may have a newer one of the same chat, the computer paired again meanwhile. */
export function goneWith(chats: string[]) {
  const gone = [...turns.values()].filter((x) => chats.includes(x.chat)).map((x) => x.key);
  if (gone.length) channel?.postMessage({ gone });
  drop(gone);
}
function drop(keys: unknown[]) { let any = false; for (const k of keys) if (typeof k === "string" && turns.delete(k)) any = true; if (any) look(); }
type Host = ReturnType<Source["hosts"]>[number];
/** what the other tabs say, by tab: what their own chats wait for, and the computers they are connected to. The last that spoke is last. */
const others = new Map<string, { its: Waits[]; hosts: Host[] }>();
/** The computers, as this tab knows them; one it isn't connected to now, as another tab that is does. */
function hostsNow(): Host[] {
  const theirs = new Map([...others.values()].flatMap((o) => o.hosts).map((h) => [h.id, h]));
  return (S?.hosts() ?? []).map((h) => (h.sure ? h : theirs.get(h.id) ?? h));
}
/** All that waits, the longest first. */
function all(): Waits[] {
  if (!S) return [];
  const l = [...hostsNow().filter((h) => h.sure).flatMap((h) => h.its), ...S.own(), ...[...others.values()].flatMap((o) => o.its)], asks = new Set(l.map((x) => x.chat));
  // (a question asked in such a turn says it already)
  return [...new Map([...l, ...[...turns.values()].filter((x) => !asks.has(x.chat))].map((x) => [x.key, x])).values()].sort((a, b) => a.at - b.at);
}
type Record_ = { told: Record<string, number>; up: string[]; /** when one last made a sound */ rang: number };
/** what couldn't be written (a full storage): it holds in this page, so nothing is told over and over */
let unwritten: Record_ | null = null;
function record(): Record_ {
  let r: Record_ = { told: {}, up: [], rang: 0 };
  try { const v = JSON.parse(localStorage.getItem(NOTICES_TOLD) ?? "{}"); r = { told: v?.told && typeof v.told === "object" ? { ...v.told } : {}, up: Array.isArray(v?.up) ? v.up.filter((x: unknown) => typeof x === "string") : [], rang: Number(v?.rang) || 0 }; } catch {}
  return unwritten ? { told: { ...r.told, ...unwritten.told }, up: unwritten.up, rang: Math.max(r.rang, unwritten.rang) } : r;
}
const KEPT_MS = 60 * 86_400_000;
/** These are told; and which are on the screen now, for the tab that speaks next. */
function remember(keys: string[], shown = record().up, rings = false) {
  const { told, rang } = record(), now = Date.now(), open = new Set(all().map((x) => x.key));
  for (const k of keys) told[k] = now;
  for (const [k, at] of Object.entries(told)) if (!(now - at < KEPT_MS) && !open.has(k)) delete told[k];
  const r: Record_ = { told, up: shown, rang: rings ? now : rang };
  try { localStorage.setItem(NOTICES_TOLD, JSON.stringify(r)); unwritten = null; } catch { unwritten = r; }
}

// ---- the tabs
const me = Math.random().toString(36).slice(2), LOCK = "sb-notices";
let channel: BroadcastChannel | null = null, wants: AbortController | null = null, letGo: (() => void) | null = null;
const inFront = () => document.visibilityState === "visible" && document.hasFocus();
const answered = new Set<() => void>();
/** What another tab says waits, as far as it has the form of such a thing (that tab may be an older or a newer page). */
function formed(l: unknown): Waits[] {
  const str = (x: unknown): x is string => typeof x === "string";
  return (Array.isArray(l) ? l : []).flatMap((x) => (x && str(x.key) && str(x.chat) && str(x.who) && str(x.text) && ["ask", "may", "turn"].includes(x.kind) && Number.isFinite(x.at) && (x.q === undefined || str(x.q)) ? [{ key: x.key, chat: x.chat, who: x.who, kind: x.kind, text: x.text, at: x.at, ...(x.q === undefined ? {} : { q: x.q }) }] : []));
}
function hear(m: any) {
  if (m?.front === "?") { if (inFront()) channel?.postMessage({ front: "yes" }); }
  else if (m?.front === "yes") for (const f of answered) f();
  else if (typeof m?.seen === "string") seenIn(m.seen);
  else if (Array.isArray(m?.gone)) drop(m.gone);
  else if (m?.own === "?") tellOwn(true);
  else if (typeof m?.own === "string") {
    const its = formed(m.its), hosts = (Array.isArray(m.hosts) ? m.hosts : []).flatMap((h: any) => (typeof h?.id === "string" && h.sure === true && Array.isArray(h.its) ? [{ id: h.id, sure: true, its: formed(h.its) }] : []));
    others.delete(m.own);
    if (its.length || hosts.length) others.set(m.own, { its, hosts });
    look();
  }
}
/** Whether a tab of this page is in front: this one, or another that says so. */
const anyFront = () => (inFront() ? Promise.resolve(true) : new Promise<boolean>((r) => { const yes = () => end(true), end = (y: boolean) => { answered.delete(yes); clearTimeout(t); r(y); }, t = setTimeout(() => end(inFront()), 300); answered.add(yes); channel?.postMessage({ front: "?" }); }));
let ownSaid = "", seenSaid = "";
function tellOwn(again = false) {
  const its = S?.own() ?? [], hosts = (S?.hosts() ?? []).filter((h) => h.sure), now = JSON.stringify([its, hosts]);
  if (!channel || (now === ownSaid && !again)) return;
  ownSaid = now;
  channel.postMessage({ own: me, its, hosts });
}
/** The chat in sight has been seen: also by the tab that speaks. */
function tellSeen() {
  const chat = inFront() ? S?.shown() ?? "" : "";
  if (chat) seenIn(chat);
  if (chat && chat !== seenSaid) channel?.postMessage({ seen: chat });
  seenSaid = chat;
}
/** On, or off, as it is chosen now: the channel, and the wait for the lock. Not in a document that the browser kept and shows
 *  again (page/left.ts): that one waits for the site and loads afresh, tells nothing and writes nothing meanwhile. */
function apply() {
  if (!S || over) return;
  if (!isOn()) {
    stop();
    // (turned off: nothing of it is kept. At a sign-out the tab that spoke may have written it once more)
    if (!choice().on) { unwritten = null; try { localStorage.removeItem(NOTICES_TOLD); } catch {} }
    return;
  }
  if (!channel) { channel = new BroadcastChannel(LOCK); channel.onmessage = (e) => hear(e.data); ownSaid = ""; seenSaid = ""; }
  if (!wants) {
    wants = new AbortController();
    queue(wants);
  }
  noticed();
}
/** This tab's turn to speak is waited for. */
function queue(w: AbortController) {
  void navigator.locks.request(LOCK, { signal: w.signal }, () => (w.signal.aborted ? undefined : new Promise<void>((r) => { letGo = r; void begin(w); }))).catch(() => {});
}
/** Whether another tab is connected to all the computers that this one is, and to more: that one speaks instead, as it heard
 *  what their agents said and can open what is pressed. (Never both ways, so no two tabs hand it to and fro.) */
function givesWay(): boolean {
  const mine = (S?.hosts() ?? []).filter((h) => h.sure).map((h) => h.id), known = new Set((S?.hosts() ?? []).map((h) => h.id));
  if (!wants || ![...others.values()].some((o) => { const its = new Set(o.hosts.map((h) => h.id).filter((id) => known.has(id))); return its.size > mine.length && mine.every((id) => its.has(id)); })) return false;
  // (what is on the screen stays on record: the next to speak shows it on)
  up = []; carried.clear(); shut();
  letGo?.(); letGo = null;
  // (one that crashed can't say that it's gone: whoever speaks next asks them all anew, and only those that live answer)
  others.clear();
  queue(wants);
  return true;
}
function stop() {
  wants?.abort(); wants = null;
  up = []; carried.clear(); shut();
  letGo?.(); letGo = null;
  if (channel) { channel.postMessage({ own: me, its: [], hosts: [] }); channel.close(); channel = null; }
  others.clear();
}
/** This tab speaks from now on: what another had on the screen goes on there, said again without a sound. */
async function begin(w: AbortController) {
  const was = record().up;
  channel?.postMessage({ own: "?" });
  if (was.length && !(await anyFront())) for (const k of was) carried.add(k);
  if (wants === w) look();
}

// ---- the notification
let up: Waits[] = [], note: Notification | null = null, telling = false;
const carried = new Set<string>();
function look() {
  if (!letGo || !S || givesWay()) return;
  const now = new Map(all().map((x) => [x.key, x])), hosts = hostsNow(), had = up.map((x) => x.key).join();
  // (one of a computer that isn't connected may wait still: it stays till that has said)
  const away = new Set(hosts.filter((h) => !h.sure).flatMap((h) => h.its.map((x) => x.chat)));
  up = up.flatMap((x) => { const y = now.get(x.key); return y ? [y] : x.kind !== "turn" && away.has(x.chat) ? [x] : []; });
  for (const k of [...carried]) { const x = now.get(k); if (x) { carried.delete(k); up.push(x); } }
  if (up.map((x) => x.key).join() !== had) { remember([], up.map((x) => x.key)); draw(false); }
  // (a question asked in such a turn tells of it too: nothing more is said once that is closed)
  const asked = new Set([...now.values()].filter((x) => x.kind !== "turn").map((x) => x.chat)), same = [...turns.values()].filter((x) => asked.has(x.chat));
  if (same.length) { for (const x of same) turns.delete(x.key); remember(same.map((x) => x.key)); }
  const { told } = record();
  if (!telling && [...now.keys()].some((k) => !Object.hasOwn(told, k))) { telling = true; void tell(wants).finally(() => { telling = false; }); }
}
/** What's new is told: after a moment, so that several at once are one. */
async function tell(w: AbortController | null) {
  await new Promise((r) => setTimeout(r, 700));
  const front = await anyFront();
  if (wants !== w || !letGo) return;
  // (no longer allowed, in the browser's own settings: nothing was said, so nothing is told)
  if (!isOn()) return changed();
  const { told } = record(), fresh = all().filter((x) => !Object.hasOwn(told, x.key));
  if (!front) up.push(...fresh);
  const come = !front && fresh.length > 0, since = Date.now() - record().rang, rings = come && !(since >= 0 && since < QUIET_MS);
  remember(fresh.map((x) => x.key), up.map((x) => x.key), rings);
  if (come) draw(true, rings);
}
/** the least time between two sounds: one that comes sooner is shown at once, without one */
const QUIET_MS = 10_000;
// (in a command as in words; an argument's parts may stand in quotes, or in a list)
const NAMED = /(?:pass(?:word|wd|phrase|code)|\bpass|pwd|secret|token|api[-_ ]?key|credentials?)[\w-]*["']?\s*(?:[:=]|\bis\b)\s*\S|:\/\/[^\s/@]*:[^\s/@]+@|\B--?(?:pass(?:word|wd|phrase|code)?|pwd|token|secret|api-?key)[\s"',]+\S|\bauthorization\b/i;
/** a name and a password in one: curl -u ann:…, --user=ann:… */
const PAIR = /(?:^|[\s"'`(\[,])(?:-[a-z]*u|--(?:proxy-)?user(?:name)?)[\s"',=]*(?:[^\s:]*|(?<=["'])[^"'\n:]*):\S/i;
/** programs that take a password after a letter: mysql -p…, sshpass -p … */
const LETTER = /(?:\b(?:mysql\w*|mariadb[\w-]*|mycli|sshpass|7za?|7zr|unzip|zip|docker|podman|helm|redis-cli|ldap\w+|rabbitmqadmin|mongo\w*)\b)[\s\S]*[\s"'`,]-(?:p|a|w)[\s"',=]*[^\s"',]/i;
const LONG = 1000;
const secret = (t: string) => hasCredential(t) || NAMED.test(t) || PAIR.test(t) || LETTER.test(t);
/** Words as they may stand on a locked screen: none where a key or a password shows in them, or may be cut off at their end. */
export function sayable(text: string): string {
  // (a long one isn't looked through, so nothing of it is said)
  if (text.length > LONG || secret(text)) return "";
  return inShort({ text: text.replace(/[\w+/=.-]{12,}…$/, "…") });
}
export function wordsFor(l: Waits[], hide: boolean): { title: string; body: string } {
  if (hide) return { title: l.length > 1 ? `${NOTICES.hidden} (${l.length})` : NOTICES.hidden, body: "" };
  const names = [...new Set(l.map((x) => sayable(x.who) || "An agent"))];
  if (l.length > 1) return { title: `${l.length} things wait for you`, body: names.length > 3 ? `${names.slice(0, 2).join(", ")} and ${names.length - 2} more` : names.join(", ") };
  return { title: `${names[0]} ${l[0].kind === "ask" ? "asks" : l[0].kind === "may" ? "waits for your yes" : "needs you"}`, body: sayable(l[0].text) };
}
function shut() { const n = note; note = null; n?.close(); }
/** `anew`: it comes up again though one is there; `rings`: with a sound */
function draw(anew: boolean, rings = false) {
  if (!letGo) return;
  if (!up.length) return shut();
  const { title, body } = wordsFor(up, !!choice().hide), old = note;
  let n: Notification;
  try { n = new Notification(title, { body, tag: LOCK, icon: "/icons/icon-192.png", silent: !rings, ...(anew ? { renotify: true } : {}) } as NotificationOptions); } catch { return; }
  note = n;
  // (the same tag puts the new one in the old one's place)
  if (old) old.onclose = old.onclick = null;
  n.onclick = () => {
    const x = up[0];
    window.focus();
    done(n);
    if (x) S?.open(x.chat, x.q);
  };
  n.onclose = () => done(n);
}
/** The person pressed it, or put it away: what it said isn't said again. */
function done(n: Notification) { if (note !== n) return; up = []; remember([], []); shut(); }

let soon = 0;
/** Something may have changed: looked at once, a moment later. */
export function noticed() {
  if (!channel || soon) return;
  soon = window.setTimeout(() => { soon = 0; tellOwn(); tellSeen(); look(); }, 50);
}
export function mountNotices(s: Source) {
  S = s;
  if (!can()) return;
  apply();
  window.addEventListener("storage", (e) => { if (e.key === NOTICES_KEY || e.key === null) changed(); });
  // (whoever was signed in is gone, or another is here: nothing of theirs stays on the screen)
  window.addEventListener(HOSTS_FORGOTTEN, () => { turns.clear(); marks.clear(); line?.el.remove(); line = null; changed(); });
  window.addEventListener("focus", noticed);
  // (allowed or refused in the browser's own settings meanwhile)
  document.addEventListener("visibilitychange", () => { if (isOn() !== !!channel) changed(); noticed(); });
  // (it goes with its tab: another shows it again, if there is one)
  window.addEventListener("pagehide", () => { if (channel) stop(); });
}
