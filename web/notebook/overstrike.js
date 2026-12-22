// A stream's text as JupyterLab (4.6.7) shows it when it holds carriage returns or backspaces: one line being written,
// with a cursor in it.
// - A carriage return not before a newline takes the cursor to the line's start; what follows writes over the line, one
//   UTF-16 unit over another. Before a newline it is part of the line break, also when the newline comes in a later part.
// - A backspace takes out the character before the cursor and, where the cursor is inside the line, the one under it
//   too ("abcdef\rxy\bZ" is "xZef"); at the line's start it does nothing, and it never reaches the line before.
// The line is kept as two stacks, what is before the cursor and what is after it (its nearest last), so every character
// costs a constant, however long the line (test-overstrike.mjs counts the work).
const CONTROL = /[\r\b]/;
export const hasOverstrike = (text) => CONTROL.test(text);

export const newLine = () => ({ before: [], after: [], cr: false });

/** `text` taken into the line `o`. Returns the finished lines it completed (`done`, newlines included) and how the line
 * shown changes: its first `keep` units and its last `tail` ones stay, `mid` stands between them now. */
export function take(o, text) {
  const { before, after } = o;
  let done = "", keep = before.length, tail = after.length;
  const rest = () => { let s = ""; for (let i = after.length - 1; i >= 0; i--) s += after[i]; return s; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (o.cr) {
      o.cr = false;
      if (c !== "\n") {
        while (before.length) after.push(before.pop());
        keep = 0;
      }
    }
    if (c === "\r") o.cr = true;
    else if (c === "\n") {
      done += before.join("") + rest() + "\n";
      before.length = after.length = keep = tail = 0;
    } else {
      if (c === "\b") {
        if (!before.length) continue;
        before.pop();
        after.pop();
      } else {
        before.push(c);
        after.pop();
      }
      // (a unit pushed at `keep` is new; one popped below it is gone)
      if (before.length < keep) keep = before.length;
      if (after.length < tail) tail = after.length;
    }
  }
  let mid = before.slice(keep).join("");
  for (let i = after.length - 1; i >= tail; i--) mid += after[i];
  return { done, keep, tail, mid };
}
