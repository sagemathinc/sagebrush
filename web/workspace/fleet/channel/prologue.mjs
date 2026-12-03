// The browser channel's Noise prologue (O11 §7.2), shared by the host's accept.mjs and a browser's client: it imports
// nothing from node:, so a browser bundle can take it.

import { enc, refuse } from "../core/bytes.mjs";
import { canonText } from "../core/canonical.mjs";

export const PROLOGUE_KEYS = Object.freeze(["fleet", "aud", "session", "host", "agent", "browser_gen", "host_gen", "resume_n"]);
const exactKeys = (o, keys) => o !== null && typeof o === "object" && !Array.isArray(o)
  && Object.keys(o).length === keys.length && keys.every((k) => Object.hasOwn(o, k));

/** The prologue's bytes (O11 §7.2): canon({ proto, fleet, aud, session, host, agent, browser_gen, host_gen, resume_n }). */
export function prologueBytes(p) {
  if (!exactKeys(p, PROLOGUE_KEYS)) refuse("bad_form", "the prologue's fields");
  return enc(canonText({ proto: "sagebrush-browser/1", ...p }));
}
