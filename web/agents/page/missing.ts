// Whether all that the person has on their hosts, and from their other browsers, can be here by now; and if not, why, in
// words: a list with nothing in it says "nothing yet" only when that's known (the bookmarks, the notes, the board).
import { signedInHere } from "../../workspace/signed-in";
import { accountHosts, tellHosts } from "./host-follow";
import { linkOf, ourHosts } from "./host-live";
import { awayWords, needsUpdate } from "./host-state";
import { hostAgents } from "./state";

/** What a browser says that has no host, while another one of the person's hasn't said whether it has any: they may have none. */
export const UNTOLD = "If you added hosts in another browser, open Sagebrush there once: they come from there.";
export const untold = (): boolean => !!accountHosts()?.untold && !hid();
/** The person has put that away, everywhere on the page: whose word it is, since another account may be in this browser later. */
const HID = "sb-untold-hid";
let hidHere = "";
const hid = () => { const who = signedInHere(); try { return !!who && (hidHere === who || localStorage.getItem(HID) === who); } catch { return false; } };
export function hideUntold() { hidHere = signedInHere() ?? ""; try { localStorage.setItem(HID, hidHere); } catch {} tellHosts(); }
export const howToUpdate = (id: string) => () => hostAgents?.panel(id, "updates");

export type Missing = { text: string; /** there's something to do about it: said beside a list that has something too */ do?: true; /** …the way to it */ how?: () => void };
/** What may not be here, a line for each reason; none: nothing is missing. */
export function missing(): Missing[] {
  const l = ourHosts();
  if (!l) return [{ text: "Looking for your hosts…" }];
  if (untold()) return [{ text: UNTOLD, do: true }];
  return l.flatMap((r): Missing[] => {
    const L = linkOf(r);
    if (L.client) return [];
    if (needsUpdate(L)) return [{ text: awayWords(r.name, L), do: true, how: howToUpdate(r.id) }];
    return [{ text: L.no ? awayWords(r.name, L) : L.down === undefined ? `Connecting to ${r.name}…` : `${r.name} is offline: what's only there shows when it's back.` }];
  });
}
