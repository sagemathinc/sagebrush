// A key that did something and moved the focus, held down still: what it repeats isn't for what has the focus now.
const TYPES = ["keydown", "keyup"] as const;
function held(e: KeyboardEvent) {
  if (e.type === "keydown" && e.repeat) { e.preventDefault(); e.stopImmediatePropagation(); return; }
  for (const t of TYPES) removeEventListener(t, held, true);
}
/** Until the key is let go, or another is pressed, its repeats do nothing. */
export function untilLetGo() { for (const t of TYPES) addEventListener(t, held, true); }
