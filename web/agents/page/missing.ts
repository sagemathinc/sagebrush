// Whether all that the person has on their hosts can be here by now; and if not, why, in words: a list with nothing in it
// says "nothing yet" only when that's known (the bookmarks).
import { linkOf, ourHosts, whyAway } from "./host-live";

/** `do`: said beside a list that has something too, as there's something to do about it. */
export type Missing = { text: string; do?: true; /** …the way to it */ how?: () => void };
/** What may not be here, a line for each reason; none: nothing is missing. */
export function missing(): Missing[] {
  const l = ourHosts();
  if (!l) return [{ text: "Looking for your hosts…" }];
  return l.flatMap((r): Missing[] => {
    const L = linkOf(r);
    if (L.client) return [];
    return [{ text: L.away || L.down === undefined ? `Connecting to ${r.name}…` : `${r.name} isn't connected: ${whyAway(r.name, L.down)}. What's only there shows when it's back.` }];
  });
}
