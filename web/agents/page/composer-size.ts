// The next UI: how tall the message box is (as CoCalc's). As tall as its text, up to about half the window; the grip in
// the middle of its top edge makes it smaller, to see more of the chat while writing (its text scrolls in it), or taller.
// That's for the message being written: once it's sent, or another chat is shown, the box is as tall as its text again,
// as after a double click (or Enter) on the grip.
import { scrollToEnd } from "./render";

const LEAST = 28, STEP = 24;
type Size = { max: number; min: number };
let reset = () => {};
/** The box fits its text again: its message is sent, or another chat's is in it. */
export const fitComposer = () => reset();
export function mountComposerSize(composer: HTMLElement, box: HTMLElement) {
  const grip = Object.assign(document.createElement("div"), { id: "composer-grip", tabIndex: 0, title: "Drag to make the message box smaller or taller (double-click: as tall as its text)" });
  for (const [k, v] of [["role", "separator"], ["aria-orientation", "horizontal"], ["aria-label", "Height of the message box"], ["aria-valuemin", String(LEAST)]]) grip.setAttribute(k, v);
  composer.prepend(grip);
  const most = () => Math.max(LEAST, Math.round(innerHeight * 0.75));
  let size: Size | null = null;
  const show = () => {
    // (a window made small since: never more of it than `most`)
    box.style.maxHeight = `${size ? Math.min(size.max, most()) : Math.max(LEAST, Math.round(innerHeight * 0.45))}px`;
    box.style.minHeight = size ? `${Math.min(size.min, most())}px` : "";
    grip.setAttribute("aria-valuemax", String(most()));
    grip.setAttribute("aria-valuenow", String(Math.round(box.clientHeight)));
  };
  const set = (h: number | null) => {
    const log = document.getElementById("log"), end = !!log && log.scrollHeight - log.scrollTop - log.clientHeight < 80;
    if (h === null) size = null;
    else {
      const want = Math.round(Math.min(most(), Math.max(LEAST, h)));
      // (what its text needs: at most that tall is a limit, taller than that stays tall when it's empty too)
      box.style.minHeight = "";
      box.style.maxHeight = `${LEAST}px`;
      size = { max: want, min: want > box.scrollHeight ? want : LEAST };
    }
    show();
    if (end) scrollToEnd(true);
  };
  // (the caret stays in the box)
  grip.onmousedown = (e) => e.preventDefault();
  grip.onpointerdown = (e) => {
    if (e.button) return;
    const y0 = e.clientY, h0 = box.clientHeight, was = size;
    let moved = false;
    grip.setPointerCapture(e.pointerId);
    grip.classList.add("on");
    grip.onpointermove = (m) => { if (!moved && Math.abs(m.clientY - y0) < 3) return; moved = true; set(h0 + y0 - m.clientY); };
    grip.onpointerup = grip.onpointercancel = (u) => {
      grip.onpointermove = grip.onpointerup = grip.onpointercancel = null;
      grip.classList.remove("on");
      if (!moved) return;
      if (u.type === "pointercancel") { size = was; show(); }
    };
  };
  grip.ondblclick = () => set(null);
  grip.onkeydown = (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
    if (e.key === "ArrowUp") set(box.clientHeight + STEP); else if (e.key === "ArrowDown") set(box.clientHeight - STEP); else if (e.key === "Enter") set(null); else return;
    e.preventDefault();
  };
  addEventListener("resize", show);
  reset = () => { if (size) set(null); };
  show();
}
