// Whether this browser may not know of the person's hosts yet, and what's said then. On its own, as hosts.ts needs it too: what
// connects the hosts mustn't bring the rest of the page along (test-agents-start-order.mjs).
import { signedInHere } from "../../workspace/signed-in";
import { hostsUntold, tellHosts } from "./host-follow";
import { hostAgents } from "./state";

/** What a browser says that has no host, while another one of the person's hasn't said whether it has any: they may have none. */
export const UNTOLD = "If you added computers in another browser, open Sagebrush there once: they come from there.";
export const untold = (): boolean => hostsUntold() && !hid();
/** The person has put that away, everywhere on the page: whose word it is, since another account may be in this browser later. */
const HID = "sb-untold-hid";
let hidHere = "";
const hid = () => { const who = signedInHere(); try { return !!who && (hidHere === who || localStorage.getItem(HID) === who); } catch { return false; } };
export function hideUntold() { hidHere = signedInHere() ?? ""; try { localStorage.setItem(HID, hidHere); } catch {} tellHosts(); }
export const howToUpdate = (id: string) => () => hostAgents?.panel(id, "updates");
