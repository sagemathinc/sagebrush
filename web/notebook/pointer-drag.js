// @ts-check
// A thing dragged in a list that scrolls, by pointer events: a notebook's cell (notebook.js), an agent in the Agents page's
// list (../agents/page/sidebar.ts).  Near the top or bottom edge of what it's in, that scrolls, faster the nearer the edge
// and beyond it, for as long as the pointer stays.  Not the browser's own drag and drop: under that one the wheel does
// nothing on some systems.  By touch, held for a moment first: a finger that moves at once scrolls.  Escape, the window
// left, or the thing gone ends it, and nothing is dropped.
const EDGE = 90, SLOW = 90, FAST = 1500; // (px from the edge; px a second at its start and at the edge)
const HOLD_MS = 400, MENU_MS = 550, STARTS = 5; // (by touch; px moved, else)

/**
 * @typedef {{ scroller: Element, top: number, bottom: number, left: number, right: number }} DragView what scrolls, the part
 *   of it that shows, and how far beside it the pointer may be
 * @typedef {object} DragOf
 * @property {HTMLElement} grip what was pressed: it has the pointer from then on
 * @property {() => DragView} view as things are now (asked again at each frame)
 * @property {() => HTMLElement} ghost what goes with the pointer, once the drag begins
 * @property {string} [cls] on <html> during the drag
 * @property {(x: number, y: number) => void} [held] by touch: held still for a moment, the drag begins only as the finger
 *   moves from there, and this is done first (its menu, say)
 * @property {() => void} [begin]
 * @property {(x: number, y: number, inside: boolean, view: DragView) => void} move at each move and each frame: to mark where it would land
 * @property {(x: number, y: number, inside: boolean) => (() => void) | undefined} drop let go there: what to do once the drag is over
 * @property {() => void} end over, however it ended (also a press that never became a drag)
 * @property {boolean} [wheel] the wheel scrolls the list wherever the pointer is, and nothing else
 */
/**
 * How fast a list scrolls with the pointer at `y`, in px a second (up: negative; 0: away from its edges).
 * @param {number} y
 * @param {{ top: number, bottom: number }} view the part of it that shows
 */
export function edgeSpeed(y, { top, bottom }) {
  const edge = Math.min(EDGE, (bottom - top) / 4), up = top + edge - y, down = y - (bottom - edge), d = Math.max(up, down);
  return d <= 0 ? 0 : (up > down ? -1 : 1) * (SLOW + (FAST - SLOW) * Math.min(1, d / edge) ** 2);
}
/**
 * A press that may become a drag.
 * @param {PointerEvent} e its pointerdown
 * @param {DragOf} of
 * @returns {() => void} ends it, with nothing dropped
 */
export function pointerDrag(e, { grip, view: look, ghost: drawn, cls, held, begin: begun, move, drop, end, wheel }) {
  const touch = e.pointerType === "touch", off = new AbortController(), id = e.pointerId, x0 = e.clientX, y0 = e.clientY;
  /** @type {(type: string, f: (e: any) => void, more?: AddEventListenerOptions) => void} */
  const listen = (type, f, more = {}) => window.addEventListener(type, f, { signal: off.signal, ...more });
  let x = x0, y = y0, frame = 0, was = 0, part = 0, stayed = false;
  /** @type {DragView} */ let view;
  /** @type {HTMLElement | null} */ let ghost = null;
  const inside = () => x >= view.left && x <= view.right;
  const mark = () => {
    if (ghost) ghost.style.transform = `translate(${x + 12}px, ${y + 8}px)`;
    move(x, y, inside(), view);
  };
  const speed = () => (inside() ? edgeSpeed(y, view) : 0);
  const stop = () => {
    if (off.signal.aborted) return;
    off.abort();
    clearTimeout(timer); cancelAnimationFrame(frame); ghost?.remove();
    if (cls) document.documentElement.classList.remove(cls);
    try { grip.releasePointerCapture(id); } catch {}
    end();
  };
  const step = (/** @type {number} */ now) => {
    if (!grip.isConnected) return stop();
    view = look(); // (a bar may have come to stay at the top as it scrolled)
    const v = speed();
    part = v ? part + v * Math.min(50, now - was) / 1000 : 0;
    was = now;
    const by = Math.trunc(part);
    part -= by;
    if (by) view.scroller.scrollBy({ top: by, behavior: "instant" });
    mark();
    frame = requestAnimationFrame(step);
  };
  const begin = () => {
    clearTimeout(timer);
    view = look();
    begun?.();
    ghost = document.body.appendChild(drawn());
    if (cls) document.documentElement.classList.add(cls);
    // (told of every move, wherever it goes; let go by the browser once what was pressed is gone)
    try { grip.setPointerCapture(id); } catch {}
    mark();
    was = performance.now();
    frame = requestAnimationFrame(step);
  };
  const timer = !touch ? 0 : held ? setTimeout(() => { stayed = true; held(x0, y0); }, MENU_MS) : setTimeout(begin, HOLD_MS);
  listen("pointermove", (e) => {
    if (e.pointerId !== id) return;
    // (its button let go where nothing told of it)
    if (!touch && !e.buttons) return stop();
    x = e.clientX; y = e.clientY;
    if (ghost) mark();
    else if (Math.hypot(x - x0, y - y0) >= (touch ? 10 : STARTS)) { if (touch && !stayed) stop(); else begin(); } // (a finger that moves at once scrolls)
  });
  listen("pointerup", (e) => {
    if (e.pointerId !== id) return;
    if (!ghost && !stayed) return stop();
    x = e.clientX; y = e.clientY;
    const then = ghost && grip.isConnected ? drop(x, y, inside()) : undefined;
    stop();
    // (no click of it: a finger's comes a moment later)
    const no = (/** @type {Event} */ e) => { if (e.isTrusted) { e.stopPropagation(); e.preventDefault(); } };
    addEventListener("click", no, { capture: true, once: true });
    const click = () => removeEventListener("click", no, { capture: true });
    if (touch) { setTimeout(click, 400); addEventListener("pointerdown", click, { capture: true, once: true }); } else setTimeout(click);
    then?.();
  });
  listen("keydown", (e) => { if (!ghost) return; e.preventDefault(); e.stopImmediatePropagation(); if (e.key === "Escape") stop(); }, { capture: true });
  // (a drag begun: the finger doesn't scroll, nor open the browser's own menu)
  listen("contextmenu", (e) => { if (ghost) e.preventDefault(); }, { capture: true });
  if (wheel) listen("wheel", (e) => {
    if (!ghost || e.ctrlKey) return; // (with Ctrl it zooms the page)
    e.preventDefault(); e.stopPropagation();
    view.scroller.scrollBy({ top: e.deltaY * (e.deltaMode === 1 ? 40 : e.deltaMode === 2 ? view.bottom - view.top : 1), behavior: "instant" });
    mark();
  }, { capture: true, passive: false });
  // (a finger has what it pressed from the start: that is let go as the grip takes it, and isn't the end)
  listen("pointercancel", (e) => { if (e.pointerId === id) stop(); });
  listen("lostpointercapture", (e) => { if (e.pointerId === id && e.target === grip) stop(); });
  listen("blur", stop);
  return stop;
}
