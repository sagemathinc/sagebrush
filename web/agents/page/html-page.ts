// An .html file of the person's, drawn as the page it is (issue #28155), in the frame of /page-frame/ (web/page-frame/index.html):
// the file is a stranger there, without an address to reach and without this site's storage. A script could
// still send something out, so it waits for the person: one press, for exactly this text and while it's shown here, and the
// bar says so beside the button. The bar stands over the page, which can't draw over it, and says that it isn't Sagebrush.
const el = (tag: string, cls = "", text = "") => Object.assign(document.createElement(tag), { className: cls, textContent: text });

export const NOT_OURS = "A page from this file, not from Sagebrush";
export const RUN = "Run its scripts";
/** …beside the button that runs them, before it is pressed */
export const OFF = "Its scripts are off: they could send out what's in it, what you type, and your internet address.";
export const LEFT_OUT = "Some files this page asks for weren't loaded.";
/** …of one with nothing to see in the file itself, where there's no button to run its scripts */
export const BLANK_HERE = "This page draws itself with a script, and scripts don't run here.";
/** …in another browser, or on a phone */
export const BLANK_BROWSER = "This page draws itself with a script. Here that works in Chrome or Edge on a computer.";
const CANNOT = "It couldn't be shown as a page here. This is its source.";
/** …of one that was stopped while the person wrote elsewhere (below) */
export const TOOK = "This page took the keyboard while you were typing, so its scripts were stopped.";
export const SECRET = "Its scripts were stopped as you went to type elsewhere.";
export const BESIDE = "Its scripts can't run while a whiteboard, a LaTeX file or the terminal of Linux is open beside it.";
export const STILL = "Its scripts may still be running. Close the browser to end them.";
/** Where a file's scripts were tried against servers that count: Chrome and what is built on it, on a computer. Elsewhere they
 *  stay off; on a phone or a tablet this page and the frame may be one process, which a script without an end would hold. From
 *  137 on the frame has a process of its own (Document-Isolation-Policy, web/csp.ts), so such a script holds nothing else here */
export const scriptsTried = (nav: { userAgentData?: { brands?: { brand: string; version?: string }[]; mobile?: boolean; platform?: string } } = navigator as never): boolean => {
  const u = nav.userAgentData;
  return !!u?.brands?.some((b) => b.brand === "Chromium" && Number(b.version) >= 137) && u.mobile === false && !!u.platform && u.platform !== "Android";
};
/** Whether it has any script: without one there is nothing to run */
export const hasScripts = (html: string): boolean => /<script[\s>/]|\son[a-z]+\s*=|javascript:/i.test(html);

/** asks: whether running its scripts may be offered at all (never for what somebody else sent). source: shown in its place
 *  where the frame can't be trusted, or never answers */
export function htmlPage(o: { asks: boolean; source: () => HTMLElement }) {
  const root = el("div", "html-page"), bar = el("div", "html-page-bar"), room = el("div", "html-page-room"), said = el("span", "html-page-said", NOT_OURS), act = el("button", "mode-toggle") as HTMLButtonElement;
  act.type = "button";
  // (scripts are offered beside a mouse: the pointer says when the person is in the file, below)
  const hover = matchMedia("(hover: hover)");
  said.setAttribute("role", "status");
  bar.append(said, act);
  const cover = el("div");
  cover.style.cssText = "position:absolute;inset:0";
  room.style.position = "relative";
  root.append(bar, room);
  // (apart: this frame has a process of its own, as it says itself: that depends on what the site's server sends. Else a script
  // without an end would hold this page. Not known of a new one until it has said so)
  let apart = false;
  let text: string | null = null, runs = false, frame: HTMLIFrameElement | null = null, timer = 0, given: Window | null = null, ended = false, told = "", note = "", looks = 0, whole = () => {};
  const drop = () => { clearTimeout(timer); clearInterval(looks); free(); cover.remove(); frame?.remove(); frame = null; };
  const instead = (why: string) => { drop(); runs = false; said.textContent = why; act.hidden = true; room.replaceChildren(o.source()); };
  const say = (more = "") => { told = more; const now = !runs && note ? note : !act.hidden && !runs ? OFF : more; said.textContent = now ? `${NOT_OURS}. ${now}` : NOT_OURS; };
  const buttons = () => { act.textContent = runs ? "Stop its scripts" : RUN; act.hidden = !runs && !(o.asks && text !== null && hasScripts(text) && scriptsTried() && hover.matches && apart); };
  // (after: how long the frame has to answer, and what is said if it doesn't)
  function draw(after = 15_000, why = CANNOT) {
    drop();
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
    if (d.is === "ready" && given !== w) {
      given = w; whole(); apart = d.apart === true;
      if (!apart && runs) { runs = false; free(); cover.remove(); }
      buttons(); say(told);
      w.postMessage({ sb: "page-frame", html: text, scripts: runs }, "*");
    }
    else if (d.is === "shown") {
      clearTimeout(timer);
      say(d.blank === true && !runs ? (o.asks && !scriptsTried() ? BLANK_BROWSER : BLANK_HERE) : d.left === true ? LEFT_OUT : "");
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
    if (!frame || document.activeElement !== frame || over || performance.now() - tabbed < 500 || !(runs || hover.matches)) return;
    frame.blur();
    window.focus();
    if (was?.isConnected) was.focus({ preventScroll: true });
  }); };
  window.addEventListener("keydown", key, true);
  window.addEventListener("focusin", had, true);
  window.addEventListener("focusout", quit, true);
  window.addEventListener("blur", lost);
  // (a mouse plugged in or out)
  const moused = () => { if (frame && !runs) { buttons(); say(told); } };
  hover.addEventListener("change", moused);
  act.onclick = (e) => {
    // (a press of the person's, never a script's; the second of a double click is none)
    if (!e.isTrusted || e.detail > 1 || text === null) return;
    // (a browser with many pages open can put the new frame in the process that the stopped scripts still hold: not waited for long)
    if (runs) { runs = false; note = ""; draw(5_000, STILL); return; }
    if (!hover.matches) return moused();
    if (open().length) { note = BESIDE; return say(told); }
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
    end() { ended = true; drop(); window.removeEventListener("message", heard); window.removeEventListener("keydown", key, true); window.removeEventListener("focusin", had, true); window.removeEventListener("focusout", quit, true); for (const t of ["pointermove", "pointerdown"] as const) window.removeEventListener(t, pointed, true); window.removeEventListener("blur", lost); hover.removeEventListener("change", moused); },
  };
}
