// An .html file of the person's, drawn as the page it is (issue #28155), in the frame of /page-frame/ (web/page-frame/index.html):
// the file is a stranger there, without an address to reach and without this site's storage. A script could
// still send something out, so it waits for the person: one press, for exactly this text and while it's shown here. What that
// means is in the window that Security opens. The bar with both stands over the page, which can't draw over it.
import { focusBack } from "../../workspace/focus-back";
import { dialogOver } from "../chat-clone";
import { CLOSE_MENUS } from "./close-menus";
import { KEEP_TYPED } from "./keep-typed";
const el = (tag: string, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });

export const RUN = "Run Scripts", STOP = "Stop Scripts", SECURITY = "Security";
export const LEFT_OUT = "Some files weren't loaded.";
/** …of one with nothing to see in the file itself */
export const BLANK = "This page needs its scripts.";
const CANNOT = "It couldn't be shown as a page here. This is its source.";
/** …of one that was stopped while the person wrote elsewhere (below) */
export const TOOK = "This page took the keyboard while you were typing, so its scripts were stopped.";
export const SECRET = "Its scripts were stopped as you went to type elsewhere.";
export const BESIDE = "Its scripts can't run while a whiteboard, a LaTeX file or the terminal of Linux is open beside it.";
export const STILL = "Its scripts may still be running. Close the browser to end them.";
/** …of one with scripts, in a browser where they don't run (below) */
export const NOT_IN_THIS = "Scripts don't run in this browser.";
/** Whether scripts can be offered in this browser: in Chrome and its relatives and in Safari's engine, where the keyboard, below,
 *  has been tried. Any other, and one that says it's one of these and has what only Firefox's has: no. */
export const scriptsHere = (): boolean => /^(Google Inc\.|Apple Computer, Inc\.)$/.test(navigator.vendor) && !("mozInnerScreenX" in window) && !CSS.supports("-moz-appearance", "none");
/** Whether it has any script: without one there is nothing to run */
export const hasScripts = (html: string): boolean => /<script[\s>/]|\son[a-z]+\s*=|javascript:/i.test(html);

const ICON = { run: "M7 4.5v15l12.5-7.5z", stop: "M6 6h12v12H6z" };
const icon = (d: string) => { const NS = "http://www.w3.org/2000/svg", s = document.createElementNS(NS, "svg"), p = document.createElementNS(NS, "path"); s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); p.setAttribute("d", d); s.append(p); return s; };
/** The window that Security opens. `can`: whether this file's scripts can be run here at all; `apart`: in a process of their own. Each line is what the frame
 *  does (web/page-frame/index.html, web/csp-policy.mts pageFramePolicy; tried by test-html-page.mjs): change them together. */
function security(can: boolean, apart: boolean, here: boolean) {
  const from = document.activeElement as HTMLElement | null, title = "HTML files in Sagebrush", box = el("div", "cl-box html-page-why"), ok = el("button", "", "Close") as HTMLButtonElement, foot = el("div", "cl-foot");
  const none = () => { removeEventListener(CLOSE_MENUS, none); if (!dlg.isConnected) return; dlg.remove(); focusBack(() => from, { preventScroll: true }); };
  const dlg = dialogOver(title, none), list = (...l: string[]) => { const u = el("ul"); u.append(...l.map((t) => el("li", "", t))); return u; };
  ok.type = "button"; ok.onclick = none; foot.append(ok);
  box.append(el("h2", "", title),
    el("p", "", "Sagebrush shows this file in a frame of its own, kept apart from the rest of Sagebrush."),
    el("h3", "", "What the page can't do, even while its scripts run"),
    list("Read your other files, your chats, your keys or your account", "Act as you in Sagebrush, or use it to reach your computers", "Load files from the internet. A page that needs files from elsewhere can look incomplete."),
    el("h3", "", "What it could do once you run its scripts"),
    list("Send out what's in this file, what you type into the page, and your internet address. We block the usual ways, but not every way a browser has."),
    el("p", "", "Any page can look like something else, such as a sign-in page. Don't type a password into it."),
    el("p", "", can ? `Scripts stay off until you press ${RUN}. They stop when you press ${STOP}, when the file changes, or when you close it. ${apart ? "If one keeps running, close the browser." : "One that never ends can make Sagebrush stop answering, also in its other tabs. Closing those tabs or the browser ends it. What you've typed in this tab and not sent is stored before they start."}` : here ? "Scripts don't run here." : NOT_IN_THIS),
    el("p", "", "Downloading the file and opening it in your browser isn't safer. There its scripts normally run right away and can use the internet."), foot);
  dlg.append(box);
  document.body.append(dlg);
  dlg.showModal();
  addEventListener(CLOSE_MENUS, none);
  ok.focus({ preventScroll: true });
}

/** asks: whether running its scripts may be offered at all (never for what somebody else sent). source: shown in its place
 *  where the frame can't be trusted, or never answers */
export function htmlPage(o: { asks: boolean; source: () => HTMLElement }) {
  const root = el("div", "html-page"), bar = el("div", "html-page-bar"), room = el("div", "html-page-room"), said = el("span", "html-page-said"), act = el("button", "mode-toggle html-page-run") as HTMLButtonElement, why = el("button", "mode-toggle html-page-sec", SECURITY) as HTMLButtonElement;
  act.type = why.type = "button";
  why.setAttribute("aria-haspopup", "dialog");
  // (a mouse says when the person is in the file, below)
  const hover = matchMedia("(hover: hover)");
  said.setAttribute("role", "status");
  bar.append(act, said, why);
  const cover = el("div");
  cover.style.cssText = "position:absolute;inset:0";
  room.style.position = "relative";
  root.append(bar, room);
  // (apart: this frame has a process of its own, as it says itself: that depends on the browser, and on what the site's server
  // sends. Without one a script that never ends holds this page too, which Security says)
  let apart = false;
  let text: string | null = null, runs = false, note = "", looks = 0, frame: HTMLIFrameElement | null = null, timer = 0, given: Window | null = null, ended = false, blank = false, whole = () => {};
  const drop = () => { clearTimeout(timer); clearInterval(looks); free(); cover.remove(); frame?.remove(); frame = null; };
  const instead = (why: string) => { drop(); runs = false; said.textContent = why; act.hidden = true; room.replaceChildren(o.source()); };
  const here = scriptsHere();
  const say = (more = "") => { said.textContent = !runs && note ? note : !here && o.asks && text !== null && hasScripts(text) ? NOT_IN_THIS : more; };
  const buttons = () => { act.replaceChildren(icon(runs ? ICON.stop : ICON.run), runs ? STOP : RUN); act.hidden = !runs && !(here && o.asks && text !== null && hasScripts(text)); };
  why.onclick = () => security(here && o.asks, apart, here);
  // (after: how long the frame has to answer, and what is said if it doesn't)
  function draw(after = 15_000, why = CANNOT) {
    drop(); blank = false;
    if (text === null || ended) return;
    const f = document.createElement("iframe"), html = text;
    // (this frame runs our own few lines; the file is in one of its own inside, which has scripts only if `scripts`)
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("allow", "");
    f.referrerPolicy = "no-referrer";
    f.title = "The page in this file";
    f.src = "/page-frame/";
    // (loaded, and still no word from it: not our page, say with no connection)
    f.onload = () => { if (frame === f && given !== f.contentWindow) { clearTimeout(timer); timer = window.setTimeout(late, 4_000); } };
    frame = f;
    apart = false;
    const late = () => { if (frame === f) instead(why); };
    buttons();
    say();
    room.replaceChildren(f);
    whole = () => { clearTimeout(timer); timer = window.setTimeout(late, after); };
    whole();
  }
  // (the words that our frame says, and from its window alone: the file inside can write to this page as well)
  const heard = (e: MessageEvent) => {
    const w = frame?.contentWindow;
    if (!w || e.source !== w || text === null) return;
    const d = e.data as { sb?: unknown; is?: unknown; left?: unknown; blank?: unknown; apart?: unknown } | null;
    if (typeof d !== "object" || d?.sb !== "page-frame") return;
    // (it has the file from here on: the whole time for that, a large one takes long)
    if (d.is === "ready" && given !== w) { given = w; whole(); apart = d.apart === true; w.postMessage({ sb: "page-frame", html: text, scripts: runs }, "*"); }
    else if (d.is === "shown") {
      clearTimeout(timer);
      blank = d.blank === true && !runs;
      say(blank ? BLANK : d.left === true ? LEFT_OUT : "");
    }
    else if (d.is === "left") instead("The page tried to go somewhere else, so it's closed. This is its source.");
    else if (d.is === "open" || d.is === "cannot") instead(CANNOT);
  };
  window.addEventListener("message", heard);
  // ---- the keyboard, while its scripts run: what the person writes elsewhere in this tab is never the page's. As they write, a
  // clear cover lies over it: a press on that is theirs, and only that lets the page have the keyboard again. If it has the
  // focus with the cover on, it took it: its scripts stop, and what they wrote in has the focus again. Another frame of ours (a
  // whiteboard's) tells nothing of a press in it: so while the page may have the keyboard, a pointer goes through those to this page.
  const focused = () => { let a = document.activeElement; while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement; return a as HTMLElement | null; };
  const writes = (e: HTMLElement | null) => !!e && e !== frame && (e.isContentEditable || /^(INPUT|TEXTAREA|IFRAME)$/.test(e.tagName));
  const WRITTEN = '.board-frame, .tex-frame, iframe[title="Linux in this tab"]';
  // (a password, a code, a link that lets somebody in: what no browser is to remember. A terminal asks for those too, and
  //  doesn't say when. What's written in a frame of its own, a whiteboard or a LaTeX file, can't be given the keyboard back at
  //  the same word: so they stop first there too)
  const secret = (e: unknown) => (e instanceof Element && !!e.closest(".xterm")) || (e instanceof HTMLIFrameElement && e.matches(WRITTEN)) || (e instanceof HTMLInputElement || e instanceof HTMLTextAreaElement) && (e.type === "password" || (e.type !== "search" && e.autocomplete === "off"));
  let beside = false, pressed: { x: number; y: number } | null = null;
  const others = () => [...document.getElementsByTagName("iframe")].filter((f) => f !== frame);
  function free() { for (const f of others()) if (f.style.pointerEvents === "none") f.style.pointerEvents = ""; }
  /** its scripts stop, for what is said; what the person writes in keeps the keyboard */
  const halt = (why: string, give = true) => {
    let back = give ? was : null;
    runs = false; note = why;
    // (not taken away with the keyboard in it: the browser would give that to this page a moment later, whatever they pressed by then)
    if (document.activeElement === frame) { frame!.blur(); window.focus(); }
    draw(5_000, STILL);
    // (what the page asked for just before can still take the focus away from where they go now: then that has it again. And a
    //  field can be another one a moment later, as the chat's box is while it opens for writing: then the one where they
    //  pressed. Looked at for a second, as long as nothing else has the keyboard and they press nowhere)
    const at = pressed, t0 = performance.now();
    const again = () => {
      if (ended || runs || pressed !== at || performance.now() - t0 > 1000) return;
      const a = focused();
      if (writes(a)) back = a;
      else if (!a || a === document.body || a === frame) {
        const now = back?.isConnected ? back : give && at && (document.elementFromPoint(at.x, at.y)?.closest("[contenteditable], textarea, input") as HTMLElement | null);
        if (now) { window.focus(); now.focus({ preventScroll: true }); }
      }
      setTimeout(again, 15);
    };
    again();
  };
  /** the other frames that are written in and on the screen */
  const open = () => others().filter((f) => { const r = f.getBoundingClientRect(); return secret(f) && r.width > 0 && r.right > 0 && r.left < innerWidth && r.bottom > 0 && r.top < innerHeight && f.checkVisibility({ visibilityProperty: true }); });
  const covering = () => {
    if (!frame || !runs) return;
    // (a whiteboard or a LaTeX file opened meanwhile: stopped as it comes, long before the first press in it)
    if (open().length) return halt(SECRET, false);
    const a = focused();
    if (a === frame) { if (cover.isConnected) halt(TOOK); else for (const f of others()) f.style.pointerEvents = "none"; return; }
    if (writes(a)) was = a;
    if (secret(a)) return halt(SECRET);
    if (writes(a) || beside) { if (!cover.isConnected) { free(); frame.tabIndex = -1; room.append(cover); } }
    else { if (cover.isConnected) { cover.remove(); frame.removeAttribute("tabindex"); } for (const f of others()) f.style.pointerEvents = "none"; }
  };
  cover.addEventListener("pointerdown", (e) => {
    if (!e.isTrusted || !frame) return;
    e.preventDefault();
    beside = false; cover.remove(); frame.removeAttribute("tabindex");
    focused()?.blur();
    was = null; frame.focus();
    covering();
  });
  const pointed = (e: PointerEvent) => {
    if (!e.isTrusted) return;
    if (e.type === "pointerdown") pressed = { x: e.clientX, y: e.clientY };
    if (!frame || !runs) return;
    const now = others().some((f) => { const r = f.getBoundingClientRect(); return r.width > 0 && e.clientX >= r.left && e.clientX < r.right && e.clientY >= r.top && e.clientY < r.bottom; });
    if (now === beside) return;
    beside = now;
    // (over another frame: what's typed from here on can be for that one)
    if (now && document.activeElement === frame) { frame.blur(); window.focus(); }
    covering();
  };
  for (const t of ["pointermove", "pointerdown"] as const) window.addEventListener(t, pointed, true);
  // (it never gets the keyboard by itself: only by a press in it, or with Tab)
  let over = false, tabbed = 0, was: HTMLElement | null = null;
  room.addEventListener("pointerenter", () => { over = true; });
  room.addEventListener("pointerleave", () => { over = false; });
  const key = (e: KeyboardEvent) => { if (e.key === "Tab") { tabbed = e.timeStamp; pressed = null; } };
  const had = (e: FocusEvent) => { const at = e.composedPath()[0]; if (!(at instanceof HTMLElement) || at === frame) return; was = at; if (runs && secret(was)) halt(SECRET); else covering(); };
  const quit = () => setTimeout(covering);
  const lost = () => { covering(); setTimeout(() => {
    if (!frame || document.activeElement !== frame || over || performance.now() - tabbed < 500 || !hover.matches) return;
    frame.blur();
    window.focus();
    if (was?.isConnected) was.focus({ preventScroll: true });
  }); };
  window.addEventListener("keydown", key, true);
  window.addEventListener("focusin", had, true);
  window.addEventListener("focusout", quit, true);
  window.addEventListener("blur", lost);
  act.onclick = (e) => {
    // (a press of the person's, never a script's; the second of a double click is none)
    if (!e.isTrusted || e.detail > 1 || text === null || !(runs || here)) return;
    // (a browser with many pages open can put the new frame in the process that the stopped scripts still hold: not waited for long)
    if (runs) { runs = false; note = ""; draw(5_000, STILL); return; }
    if (open().length) { note = BESIDE; return say(); }
    window.dispatchEvent(new Event(KEEP_TYPED));
    if (writes(focused())) focused()!.blur();
    runs = true; note = "";
    draw();
    // (between two other frames no event tells of it)
    looks = window.setInterval(covering, 25);
  };
  return {
    el: root,
    /** The file's text now. Another than the one it was: without scripts again */
    show(t: string) { if (t === text && frame) return; if (t !== text) { runs = false; note = ""; } text = t; draw(); },
    end() { ended = true; drop(); window.removeEventListener("message", heard); window.removeEventListener("keydown", key, true); window.removeEventListener("focusin", had, true); window.removeEventListener("focusout", quit, true); for (const t of ["pointermove", "pointerdown"] as const) window.removeEventListener(t, pointed, true); window.removeEventListener("blur", lost); },
  };
}
