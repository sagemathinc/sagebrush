// The numbers of a board's JSON that JavaScript would write otherwise. A whiteboard in this browser is kept as JavaScript
// values: a number they can't hold (12345678901234567890) is another one there, and who brings such a file is told.

/** The numbers of a JSON text that JavaScript would write as another text, by their places. */
export function otherNumbers(text: string): [number, number][] {
  // The text is known to be JSON. Walk past strings (including escaped quotes) without
  // putting a long note or picture on the regular expression engine's stack.
  const other: [number, number][] = [];
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '"') {
      while (++i < text.length && text[i] !== '"') if (text[i] === "\\") i++;
      continue;
    }
    if (text[i] !== "-" && (text[i] < "0" || text[i] > "9")) continue;
    const start = i;
    while (i + 1 < text.length && /[\d.eE+-]/.test(text[i + 1])) i++;
    const t = text.slice(start, i + 1);
    if (JSON.stringify(Number(t)) !== t) other.push([start, i + 1]);
  }
  return other;
}
/** The value of a number's text: its digits without zeros at either end, and where the point is. */
const valueOf = (x: string) => {
  const [base, exp] = x.toLowerCase().split("e"), [whole, fraction = ""] = base.replace("-", "").split("."), digits = (whole + fraction).replace(/^0+/, "");
  let end = digits.length;
  while (end && digits[end - 1] === "0") end--;
  return end ? `${base[0] === "-" ? "-" : ""}${digits.slice(0, end)}@${Number(exp ?? 0) - fraction.length + digits.length}` : "0";
};
/** Whether a number's text is another number once it is JavaScript's (9007199254740993, 1e400; not 1.50). */
export const isRounded = (t: string) => { const n = Number(t); return !Number.isFinite(n) || valueOf(t) !== valueOf(String(n)); };
/** A number of a board's text that is another once it is a JavaScript number (12345678901234567890, not 1.50), or null: a
 *  whiteboard kept in the browser is kept as those. */
export function roundedNumber(text: string): string | null {
  for (const [from, to] of otherNumbers(text)) { const t = text.slice(from, to); if (isRounded(t)) return t; }
  return null;
}
/** What to say of a board's text as it's brought into this browser: the first number that is another one here; "" if none is. */
export function roundedSaid(text: string): string {
  const n = roundedNumber(text);
  if (n === null) return "";
  const v = Number(n), what = Number.isFinite(v) ? `can't be kept exactly in this browser, where it is ${v}` : "is too large for this browser and isn't kept here";
  // (a very long one by its start and its end, where its exponent is)
  return `its number ${n.length > 60 ? `${n.slice(0, 40)}…${n.slice(-16)}` : n} ${what}. The file it came from isn't changed`;
}
