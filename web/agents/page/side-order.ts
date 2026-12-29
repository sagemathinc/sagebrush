// The order the person gave the sidebar's sections by dragging them: one for Agents (its hosts, projects and this browser's
// chats) and for Files (the same hosts, My files or This browser), so a host moved in one is moved in the other. Each shows
// what it has of the list; what only the other one has keeps its place in it.
import { HOSTS_ARRANGED, SIDE_ORDER_KEY } from "../../workspace/hostlink/sign-out";

let was: string | null = null, list: string[] = [];
export function sideOrder(): string[] {
  let now: string | null = null;
  try { now = localStorage.getItem(SIDE_ORDER_KEY); } catch {}
  if (now !== was) {
    was = now; list = [];
    try { const v = JSON.parse(now ?? "[]"); if (Array.isArray(v)) list = v.filter((x): x is string => typeof x === "string"); } catch {}
  }
  return list;
}
/** Where a section stands: one not in the list yet above the others if it's a project, else below. */
const at = (key: string, order = sideOrder()) => { const i = order.indexOf(key); return i >= 0 ? i : key.startsWith("project:") ? -1 : 1e9; };
export const bySideOrder = (a: string, b: string) => at(a) - at(b);

/** `from` put where `to` is: above it when it comes from below, else below it. `shown`: the list's sections, as drawn. */
export function moveSection(from: string, to: string, shown: string[], first?: string) {
  const order = [...sideOrder()], fresh = shown.filter((k) => !order.includes(k));
  const all = [...fresh.filter((k) => at(k, order) < 0), ...order, ...fresh.filter((k) => at(k, order) > 0)];
  // Files can show the current chat's computer first. Drag from the order the person sees.
  if (first && shown[0] === first) {
    const at = all.indexOf(first), start = all.findIndex((k) => shown.includes(k));
    if (at > start) all.splice(start, 0, ...all.splice(at, 1));
  }
  const i = all.indexOf(from), j = all.indexOf(to);
  if (i < 0 || j < 0 || i === j) return;
  all.splice(i, 1); all.splice(j, 0, from);
  // Keep the new order here even if the write fails. A later change to the stored value takes precedence.
  list = all;
  try {
    const value = JSON.stringify(all);
    localStorage.setItem(SIDE_ORDER_KEY, value);
    was = value;
  } catch {}
  dispatchEvent(new Event(HOSTS_ARRANGED));
}
/** `f` whenever the order is changed, here or in another tab. */
export function onSideOrder(f: () => void) {
  addEventListener(HOSTS_ARRANGED, f);
  addEventListener("storage", (e) => { if (e.key === SIDE_ORDER_KEY || e.key === null) f(); });
}
