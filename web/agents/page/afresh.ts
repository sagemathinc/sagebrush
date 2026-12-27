// The Agents page (web/agents/page.ts): the current version of a page shown again from the browser's back/forward cache,
// loaded in its place. The site is asked for the page first, and the reload made only on its answer: a reload without a
// network ends on the browser's own error page, with nothing left to read. Until then the page says what it's doing and
// can be read, scrolled and copied from, and takes nothing typed, pasted or pressed: it would be lost.
import { markCameBack } from "../../workspace/agent-pair";

const RETRY_MS = 5000, SLOW_MS = 10_000, GIVE_UP_MS = 60_000;
const LOADING = "Loading the current version of this page…";
const SLOW = "Still loading the current version of this page: the site is slow to answer. This is the page as you left it, to read until then.";
const UNREACHED = "The current version of this page can't be loaded: there's no network, or the site doesn't answer. This is the page as you left it, to read and copy from. Nothing can be typed or sent here; the current version loads by itself once the site answers, or when you reload it by hand.";
const FAILED = "The current version of this page can't be loaded: the site answered with an error. This is the page as you left it, to read and copy from. Nothing can be typed or sent here; the site is asked again every few seconds, or reload the page by hand.";

/** What the page says of itself, at its top; `trouble`: more than a wait. */
export function say(text: string, trouble = true) {
  const m = document.getElementById("older-copy")!;
  m.classList.toggle("wait", !trouble);
  if (m.textContent !== text) m.textContent = text;
  m.hidden = false;
}

// ---- what a person does, held back: "all" of it, or only what puts "text" in (the buttons work: Copy)
type Hold = "" | "all" | "text";
let hold: Hold = "";
const locked = new Map<HTMLInputElement | HTMLTextAreaElement, boolean>();
const TYPED = ["beforeinput", "compositionstart", "paste", "cut", "drop"], PRESSED = ["click", "auxclick", "dblclick", "submit", "pointerdown", "mousedown", "touchstart", "keyup", "keypress"];
function onEvent(e: Event) {
  if (!hold) return;
  const el = e.composedPath()[0] as Element | undefined, in1 = (sel: string) => (el instanceof Element || (el as Node | undefined)?.nodeType === 1) && !!el!.closest(sel);
  if (e.type === "keydown") {
    const k = e as KeyboardEvent, puts = !k.ctrlKey && !k.metaKey && !k.altKey && ((k.key.length === 1 && k.key !== " ") || /^(Enter|Backspace|Delete)$/.test(k.key));
    if (hold === "text" && in1("button, a, summary")) return;
    // (scrolling, selecting, copying and the browser's own keys go on; the page's shortcuts don't)
    if (puts) e.preventDefault();
    return e.stopImmediatePropagation();
  }
  if (TYPED.includes(e.type)) { e.preventDefault(); return e.stopImmediatePropagation(); }
  if (hold === "text") return;
  e.stopImmediatePropagation();
  // (a press still selects text, and opens a <details> or a link in a tab of its own)
  if (/click|submit/.test(e.type) ? !in1("summary, a[target=_blank]") : /down$/.test(e.type) && in1("select")) e.preventDefault();
}
const listened = new WeakSet<object>();
function listen(w: Window) {
  if (listened.has(w)) return;
  listened.add(w);
  for (const t of ["keydown", ...TYPED, ...PRESSED]) w.addEventListener(t, onEvent, { capture: true, passive: false });
}
/** The documents of this page: its own and those of the site's own frames in it (a board, the LaTeX editor). */
function documents(): Document[] {
  const out = [document];
  for (const f of document.querySelectorAll("iframe")) try { if (f.contentDocument && f.contentWindow) out.push(f.contentDocument); } catch {}
  return out;
}
/** From here on what a person does here is held back as `h` says, or (""), no longer. (The frames' own too only while
 * all of it is: until then one may be asking whether to leave.) */
export function setHold(h: Hold) {
  hold = h;
  for (const [el, was] of locked) el.readOnly = was;
  locked.clear();
  if (!h) return;
  for (const d of h === "all" ? documents() : [document]) {
    if (d.defaultView) listen(d.defaultView);
    // (what an input method composes can't be refused as it comes: read only instead)
    for (const el of d.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("input, textarea")) { locked.set(el, el.readOnly); el.readOnly = true; }
  }
}

// ---- the load

let begun = false;
export const loading = () => begun;
/** This page's reload was called off by the person (at the browser's question, or by Stop): what it says then. `asked`:
 * something in it asks before it goes. */
let calledOff = (_asked: boolean) => { setHold(""); say("This is an older copy of the page: loading the current version was stopped. Reload to get it. Chats and drafts changed here aren't saved."); };
export function onCalledOff(f: typeof calledOff) { calledOff = f; }

/** Whether anything in the page asks before it goes. (No beforeunload listener of our own: a page that has one is
 * reloaded differently.) */
export function asks(): boolean {
  return documents().some((d) => { const e = new Event("beforeunload", { cancelable: true }); d.defaultView?.dispatchEvent(e); return e.defaultPrevented; });
}

/** The browser's reload; `off`: called off by the person, at its question (`asked`: something in the page asks) or by Stop.
 * What it gives back drops that. */
export function reload(off: (asked: boolean) => void): () => void {
  const asked = asks();
  let done = false;
  const end = () => { if (!done) { done = true; off(asked); } };
  // (called off, never merely slow: the browser says which. One that doesn't: something asked, and the page is still
  //  here a while after the question was closed, which holds up its timers)
  const nav = (globalThis as { navigation?: EventTarget }).navigation;
  nav?.addEventListener("navigate", (e) => (e as Event & { signal: AbortSignal }).signal.addEventListener("abort", end), { once: true });
  location.reload();
  if (!nav && asked) setTimeout(end, 3000);
  return () => { done = true; };
}

/** The current version of the page, in this one's place, once the site answers, and `kept` says then that nothing would
 * be lost with this one (else it stays). */
export function loadAfresh(kept?: () => Promise<boolean>) {
  if (begun) return;
  begun = true;
  setHold("all");
  let answered = false, retry: ReturnType<typeof setTimeout> | 0 = 0, failed = false, round = 0, hidden = false;
  // (not for the moment it mostly takes)
  const soon = setTimeout(() => say(LOADING, false), document.getElementById("older-copy")!.hidden ? 300 : 0);
  const slow = setTimeout(() => { if (!failed) say(SLOW, false); }, SLOW_MS);
  const ask = async () => {
    if (retry) clearTimeout(retry);
    retry = 0;
    let ok = false, why = UNREACHED;
    try {
      const r = await fetch(location.href, { cache: "no-store", redirect: "manual", signal: AbortSignal.timeout(GIVE_UP_MS) });
      // (a redirect, to a sign-in say, is the browser's to follow; and a sign-in page may be the answer itself)
      ok = r.ok || r.type === "opaqueredirect" || r.status === 401 || r.status === 403;
      why = FAILED;
      void r.body?.cancel().catch(() => {});
    } catch {}
    if (answered) return;
    if (ok) return go();
    failed = true;
    clearTimeout(soon); clearTimeout(slow);
    say(why);
    if (!retry) retry = setTimeout(ask, RETRY_MS);
  };
  const online = () => void ask();
  addEventListener("online", online);
  // (left again while it waited, or as its reload was under way, which that ended, and shown again from the cache: from
  //  the start)
  let drop = () => {};
  const left = () => { hidden = true; };
  // (only if it was left since: this return's own pageshow may still be to come, the page visible before it)
  const shown = (e: PageTransitionEvent) => { if (!e.persisted || !hidden) return; hidden = false; round++; drop(); answered = false; addEventListener("online", online); void ask(); };
  addEventListener("pagehide", left);
  addEventListener("pageshow", shown);
  const end = (asked: boolean) => { drop(); begun = false; clearTimeout(soon); clearTimeout(slow); removeEventListener("online", online); removeEventListener("pagehide", left); removeEventListener("pageshow", shown); calledOff(asked); };
  const go = async () => {
    answered = true;
    const now = round;
    removeEventListener("online", online);
    if (retry) clearTimeout(retry);
    if (failed) say(LOADING, false);
    failed = false;
    if (kept) {
      const all = await kept();
      if (now !== round) return; // (left and shown again meanwhile: asked anew)
      if (!all) return end(true);
    }
    // (a grant's age counts when the new page starts)
    try { markCameBack(sessionStorage, location.origin + location.pathname); } catch {} // (no sessionStorage: no record)
    drop = reload(end);
  };
  void ask();
}
