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
  root.append(bar, room);
  let text: string | null = null, runs = false, frame: HTMLIFrameElement | null = null, timer = 0, given: Window | null = null, ended = false, told = "", whole = () => {};
  const drop = () => { clearTimeout(timer); frame?.remove(); frame = null; };
  const instead = (why: string) => { drop(); runs = false; said.textContent = why; act.hidden = true; room.replaceChildren(o.source()); };
  const say = (more = "") => { told = more; const now = !act.hidden && !runs ? OFF : more; said.textContent = now ? `${NOT_OURS}. ${now}` : NOT_OURS; };
  const buttons = () => { act.textContent = runs ? "Stop its scripts" : RUN; act.hidden = !runs && !(o.asks && text !== null && hasScripts(text) && scriptsTried() && hover.matches); };
  // (after: how long the frame has to answer, and what is said if it doesn't)
  function draw(after = 15_000, why = CANNOT) {
    drop();
    if (text === null || ended) return;
    const f = document.createElement("iframe"), html = text, scripts = runs;
    // (this frame runs our own few lines; the file is in one of its own inside, which has scripts only if `scripts`)
    f.setAttribute("sandbox", "allow-scripts");
    f.setAttribute("allow", "");
    f.referrerPolicy = "no-referrer";
    f.title = "The page in this file";
    f.src = "/page-frame/";
    // (loaded, and still no word from it: not our page, say with no connection)
    f.onload = () => { if (frame === f && given !== f.contentWindow) { clearTimeout(timer); timer = window.setTimeout(late, 4_000); } };
    frame = f;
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
    const d = e.data as { sb?: unknown; is?: unknown; left?: unknown; blank?: unknown } | null;
    if (typeof d !== "object" || d?.sb !== "page-frame") return;
    // (it has the file from here on: the whole time for that, a large one takes long)
    if (d.is === "ready" && given !== w) { given = w; whole(); w.postMessage({ sb: "page-frame", html: text, scripts: runs }, "*"); }
    else if (d.is === "shown") {
      clearTimeout(timer);
      say(d.blank === true && !runs ? (o.asks && !scriptsTried() ? BLANK_BROWSER : BLANK_HERE) : d.left === true ? LEFT_OUT : "");
    }
    else if (d.is === "left") instead("The page tried to go somewhere else, so it's closed. This is its source.");
    else if (d.is === "open" || d.is === "cannot") instead(CANNOT);
  };
  window.addEventListener("message", heard);
  // (it never gets the keyboard by itself: only by a press in it, or with Tab)
  let over = false, tabbed = 0, was: HTMLElement | null = null;
  room.addEventListener("pointerenter", () => { over = true; });
  room.addEventListener("pointerleave", () => { over = false; });
  const key = (e: KeyboardEvent) => { if (e.key === "Tab") tabbed = e.timeStamp; };
  const had = (e: FocusEvent) => { if (e.target instanceof HTMLElement && e.target !== frame) was = e.target; };
  const lost = () => setTimeout(() => {
    if (!frame || document.activeElement !== frame || over || performance.now() - tabbed < 500 || !(runs || hover.matches)) return;
    frame.blur();
    window.focus();
    if (was?.isConnected) was.focus({ preventScroll: true });
  });
  window.addEventListener("keydown", key, true);
  window.addEventListener("focusin", had, true);
  window.addEventListener("blur", lost);
  // (a mouse plugged in or out)
  const moused = () => { if (frame && !runs) { buttons(); say(told); } };
  hover.addEventListener("change", moused);
  act.onclick = (e) => {
    // (a press of the person's, never a script's; the second of a double click is none)
    if (!e.isTrusted || e.detail > 1 || text === null) return;
    // (a browser with many pages open can put the new frame in the process that the stopped scripts still hold: not waited for long)
    if (runs) { runs = false; draw(5_000, STILL); return; }
    if (!hover.matches) return moused();
    runs = true;
    draw();
  };
  return {
    el: root,
    /** The file's text now. Another than the one it was: without scripts again */
    show(t: string) { if (t === text && frame) return; if (t !== text) runs = false; text = t; draw(); },
    end() { ended = true; drop(); window.removeEventListener("message", heard); window.removeEventListener("keydown", key, true); window.removeEventListener("focusin", had, true); window.removeEventListener("blur", lost); hover.removeEventListener("change", moused); },
  };
}
