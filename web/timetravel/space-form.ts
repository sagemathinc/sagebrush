// A space's file (.space.json) as a history keeps it (log.ts): its text, without the object that is selected in it, which is
// where someone is in the space and not a change of it.
import { TEXT, type Form } from "./log";

const spaceOf = (text: string): Record<string, unknown> | null => { try { const s = JSON.parse(text); return s && typeof s === "object" && !Array.isArray(s) ? s : null; } catch { return null; } };
/** (a text written some other way than the 3D view's stays as it is: nothing of it is lost) */
function unpicked(text: string): string {
  const s = spaceOf(text);
  if (!s || !("selected" in s) || JSON.stringify(s) !== text) return text;
  const { selected: _, ...rest } = s;
  return JSON.stringify(rest);
}
// (a version is compared with several, one after another)
const plain = new Map<string, string>();
function plainOf(text: string): string {
  let p = plain.get(text);
  if (p === undefined) {
    const s = spaceOf(text), { selected: _, ...rest } = s ?? {};
    p = s ? JSON.stringify(rest) : text;
    if (plain.size > 3) plain.delete(plain.keys().next().value!);
    plain.set(text, p);
  }
  return p;
}
export const SPACE: Form = { ...TEXT, put: (c, text) => TEXT.put(c, unpicked(text)), same: (a, b) => a === b || plainOf(a) === plainOf(b) };
