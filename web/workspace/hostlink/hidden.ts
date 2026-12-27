// The characters of a text that show as nothing, or turn the text after them around, by their names: what an agent asks
// reads as what is there. Those with work to do where they stand stay as they are: in an emoji (its joiners, its
// style, a flag's letters), in right-to-left writing (its direction marks), in scripts that join letters, and the
// variants of a sign that belong to it.
const STAY = [
  "\\u{1F3F4}[\\u{E0020}-\\u{E007E}]+\\u{E007F}", // (a flag of a part of a country)
  "(?<=[\\p{Emoji}\\u20e3])[\\ufe0e\\ufe0f]",
  "(?<=[\\p{Extended_Pictographic}\\p{Emoji_Modifier}\\ufe0f])\\u200d(?=\\p{Extended_Pictographic})",
  "(?<=(?![\\p{Script=Latin}\\p{Script=Greek}\\p{Script=Cyrillic}\\p{Script=Han}])[\\p{L}\\p{M}])[\\u200c\\u200d]",
  "(?<=\\p{Script=Han})[\\ufe00-\\ufe02\\u{E0100}-\\u{E01EF}]", "(?<=\\p{Sm})\\ufe00", "(?<=\\p{Script=Mongolian})[\\u180b-\\u180f]", "(?<=[\\u2801-\\u28ff])\\u2800",
  "[\\u0600-\\u0605\\u06dd\\u070f\\u0890\\u0891\\u08e2]", // (signs of Arabic and Syriac, which show)
  "\\r(?=\\n)",
];
// (as the other windows count them: agents/window/window.ts)
export const HIDDEN = "[\\u0000-\\u0008\\u000b-\\u001f\\u007f-\\u009f\\p{Cf}\\u{E0000}-\\u{E007F}\\ufe00-\\ufe0f\\u{E0100}-\\u{E01EF}\\u180b-\\u180f\\u034f\\u115f\\u1160\\u3164\\uffa0\\u2800\\u2028\\u2029]";
const PARTS = new RegExp(`${STAY.join("|")}|(${HIDDEN})`, "gu");
const RTL = /[\p{Script=Arabic}\p{Script=Hebrew}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}]/u;

/** A text's parts: as it is, or the name of a character in it that doesn't show ("U+202E"). */
export function parts(text: string): { text: string; hidden?: true }[] {
  const out: { text: string; hidden?: true }[] = [], rtl = RTL.test(text);
  let at = 0;
  for (const m of text.matchAll(PARTS)) {
    if (!m[1] || (rtl && /[\u200e\u200f\u061c]/.test(m[1]))) continue;
    if (m.index! > at) out.push({ text: text.slice(at, m.index) });
    out.push({ text: `U+${m[1].codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}`, hidden: true });
    at = m.index! + m[0].length;
  }
  if (at < text.length) out.push({ text: text.slice(at) });
  return out;
}
/** The same as one text, for a line that has no marks. */
export const writtenOut = (text: string) => parts(text).map((x) => x.text).join("");
/** The same to show: each such name marked, so that it isn't taken for those very letters. */
export const marked = (text: string): Node[] => parts(text).map((x) => (x.hidden ? Object.assign(document.createElement("mark"), { className: "unseen", title: "A character that doesn't show", textContent: x.text }) : document.createTextNode(x.text)));
/** They're marked in what is drawn already (Markdown: its links lead where they did). */
export function markIn(el: Element) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), all: Text[] = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) if (!n.parentElement?.closest(".math")) all.push(n as Text);
  for (const n of all) if (parts(n.data).some((x) => x.hidden)) n.replaceWith(...marked(n.data));
}
