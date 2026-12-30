// The ledger's server: a Worker of its own in front of the one Durable Object (ledger-do.mjs).  It has one route, POST / with a
// relay's message (ledger.mjs), and answers only who has its key (door.mjs).
//
// LEDGER_KEY: the key, 32 to 1,024 random bytes, base64, sent as "Authorization: Bearer".  LEDGER_KEY_NEXT: a second one that is
// good as well, for changing the key without stopping a relay (README.md).  With neither, or with one that is malformed, there
// is no route.  LEDGER_LIMITS: ledger-do.mjs's.  Nothing here is logged.
import { knock, no } from "./door.mjs";
export { RelayLedger } from "./ledger-do.mjs";

/** The most bytes of a message.  asks.mjs's stay far below it: at most 100 connections and 1,000 that closed. */
const MOST = 256 * 1024;

export default {
  async fetch(req, env) {
    const { refused, message } = await knock(req, { keys: [env.LEDGER_KEY, env.LEDGER_KEY_NEXT], most: MOST });
    if (refused) return refused;
    let answer;
    // (its error isn't passed on: the relay says only the number)
    try { answer = await env.LEDGER.get(env.LEDGER.idFromName("all")).tell(message); } catch { return no(503); }
    return answer ? Response.json(answer, { headers: { "cache-control": "no-store" } }) : no(400);
  },
};
