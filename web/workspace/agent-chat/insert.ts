// Text a button or a menu puts into the field being written, as typing does, so Ctrl+Z takes it back. The browser tells of it
// with the event it has for a typed letter: `inserting` tells the two apart.
let on = false;
export function insertText(text: string): boolean {
  const was = on;
  on = true;
  try { return document.execCommand("insertText", false, text); } catch { return false; } finally { on = was; }
}
export const inserting = () => on;
