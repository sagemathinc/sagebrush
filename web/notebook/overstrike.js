// A stream's text as JupyterLab (4.6.7) shows it when it holds carriage returns or backspaces: one line being written,
// with a cursor in it.
// - A carriage return takes the cursor to the line's start; what follows writes over the line, one UTF-16 unit over
//   another. A newline ends the whole line wherever the cursor is, so "\r\n" is a line break, in one part or two.
// - A backspace takes out the character before the cursor and, where the cursor is inside the line, the one under it
//   too ("abcdef\rxy\bZ" is "xZef"); at the line's start it does nothing, and it never reaches the line before.
// The line is kept as two stacks, what is before the cursor and what is after it (its nearest last), so every character
// costs a constant, however long the line (test-overstrike.mjs counts the work).
const CONTROL = /[\r\b]/;
export const hasOverstrike = (text) => CONTROL.test(text);

export const newLine = () => ({ before: [], after: [] });

/** `text` taken into the line `o`. Returns the finished lines it completed (`done`, newlines included) and how the line
 * shown changes: its first `keep` units and its last `tail` ones stay, `mid` stands between them now. */
export function take(o, text) {
  const { before, after } = o;
  let done = "", keep = before.length, tail = after.length;
  const rest = () => { let s = ""; for (let i = after.length - 1; i >= 0; i--) s += after[i]; return s; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\r") {
      while (before.length) after.push(before.pop());
      keep = 0;
    } else if (c === "\n") {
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

// The line shown, in text nodes of at most 2 * PIECE units: a write changes the node it falls in, and the browser copies a
// text node whole on every change, so one long node would cost its length for each "\r50%".
export const PIECE = 1024;
const high = (c) => c >= 0xd800 && c < 0xdc00, low = (c) => c >= 0xdc00 && c < 0xe000;

/** The text of `el` (its text nodes alone, `length` units): all but its first `keep` units and its last `tail` become
 * `mid`. Returns its new length. */
export function rewrite(el, length, keep, tail, mid) {
  const doc = el.ownerDocument;
  let node = el.firstChild ?? el.appendChild(doc.createTextNode("")), at = keep, cut = length - keep - tail;
  // (the node `keep` falls in, at its end rather than at the next one's start; from the nearer end)
  if (keep <= length / 2) while (at > node.length) { at -= node.length; node = node.nextSibling; }
  else {
    node = el.lastChild;
    for (at = keep - (length - node.length); at < 0 || (at === 0 && node.previousSibling); at += node.length) node = node.previousSibling;
  }
  const here = Math.min(cut, node.length - at);
  if (here || mid) node.replaceData(at, here, mid);
  cut -= here;
  for (let next; cut > 0; ) {
    next = node.nextSibling;
    if (next.length <= cut) { cut -= next.length; next.remove(); }
    else { next.deleteData(0, cut); cut = 0; }
  }
  // (a character of two units is never left in two nodes: it would be drawn as two unknown ones)
  const next = node.nextSibling;
  if (next && node.length && high(node.data.charCodeAt(node.length - 1)) && low(next.data.charCodeAt(0))) {
    node.appendData(next.data[0]);
    if (next.length > 1) next.deleteData(0, 1); else next.remove();
  }
  if (node.length > 2 * PIECE) {
    const text = node.data, pieces = [];
    for (let i = 0, j; i < text.length; i = j) {
      j = Math.min(i + PIECE, text.length);
      if (j < text.length && high(text.charCodeAt(j - 1)) && low(text.charCodeAt(j))) j++;
      pieces.push(doc.createTextNode(text.slice(i, j)));
    }
    node.replaceWith(...pieces);
  } else if (!node.length && el.firstChild !== el.lastChild) node.remove();
  return length - (length - keep - tail) + mid.length;
}
