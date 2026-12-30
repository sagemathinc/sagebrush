// Whether all that the person has on their hosts can be here by now; and if not, why, in words: a list with nothing in it
// says "nothing yet" only when that's known (the bookmarks).
import { globalNow } from "./global";
import { linkOf, ourHosts, whyAway } from "./host-live";
import { updateWords } from "./host-state";
import { openMemoryWindow } from "./memory";
import { hostAgents } from "./state";
import { untold } from "./untold";

export const HOW_TO_UPDATE = "How to update";
/** The computer's own window, at how it's updated. */
export const howToUpdate = (id: string) => () => hostAgents?.panel(id, "updates");

/** `do`: said beside a list that has something too, as there's something to do about it. */
export type Missing = { text: string; do?: true; /** …the way to it, and what its button says */ how?: { says: string; run: () => void } };
/** What their other browsers signed and the person hasn't said is theirs: it's here, but isn't shown as theirs till they do. */
function unsaid(): Missing[] {
  const l = globalNow()?.copy.strangers() ?? [], n = l.reduce((a, x) => a + x.count, 0), one = l.length === 1;
  if (!n) return [];
  const how = { says: "Open Memory", run: () => void openMemoryWindow().then(() => document.querySelector("dialog.win .mem-browser")?.scrollIntoView({ block: "nearest" })) };
  return [{ text: `${one ? "Another browser" : `${l.length} other browsers`} signed ${n === 1 ? "something" : `${n} things`} here as you. If ${one ? "it's" : "they're"} yours, say so in Memory.`, do: true, how }];
}
/** What may not be here, a line for each reason; none: nothing is missing. */
export function missing(): Missing[] {
  return [...unsaid(), ...away()];
}
function away(): Missing[] {
  const l = ourHosts();
  if (!l) return [{ text: "Looking for your hosts…" }];
  if (untold()) return [{ text: untold(), do: true }];
  return l.flatMap((r): Missing[] => {
    const L = linkOf(r);
    if (L.client) return [];
    if (updateWords(L)) return [{ text: updateWords(L), do: true, how: { says: HOW_TO_UPDATE, run: howToUpdate(r.id) } }];
    return [{ text: L.away || L.down === undefined ? `Connecting to ${r.name}…` : `${r.name} isn't connected: ${whyAway(r.name, L.down)}. What's only there shows when it's back.` }];
  });
}
